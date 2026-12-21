# Unity 版「湊の残火」の CMU 02_07 完成 FBX から主人公の右構え・斬り・受けを作る。
# 入力は .agent-harness/inputs/sword の v2（受けは v1）と SK_hero。BVH は使わない。
# Blender 5.3.1 の delegate_blender.blender_run でこのファイルを指定。引数なしで _new に出力。
# --scan は入力を計測、--probe SwordGuardLow 等は試算、--verify は既存の出力を再検証。
# --render 0 固定。元の足首高では靴が床を割るため、靴底を基準に脚を解き、絶対誤差を残す。
# 平地用。足を運ぶ距離は別の曲線で渡す。手の骨までで、指と刀の取り付けは扱わない。
import argparse
import json
import math
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cmu_to_hero as base
from cmu_to_hero import (FPS, SIDES, UP, OUT, SKIN, SOURCE, check, digest, fbx, mz,
                         CMU_DIR_CHILD, MESHY_DIR_CHILD)

INPUT = base.ROOT / '.agent-harness/inputs/sword'
WALK = OUT / 'A_hero_CMU_Walk.fbx'
GUARD, CUT_A, CUT_B, PARRY = 'SwordGuardLow', 'SwordCutA_Step', 'SwordCutB_Step', 'SwordParry'
COUNTS = {GUARD: 73, CUT_A: 40, CUT_B: 37, PARRY: 17}
# -Y 前方の空間で X を反転してから、前を +X に回す。
MIRROR = Matrix(((0, -1, 0), (-1, 0, 0), (0, 0, 1)))


def swap(name):
    for a, b in (SIDES, SIDES[::-1], ('LHip', 'RHip'), ('RHip', 'LHip'),
                 ('LThumb', 'RThumb'), ('RThumb', 'LThumb')):
        if name.startswith(a):
            return b + name[len(a):]
    return name


def metadata():
    def load(file):
        return json.loads((INPUT / file).read_text(encoding='utf-8'))
    entries = load('combat-motion-v2-metrics.json')
    p = next(r for r in load('combat-motion-metrics.json') if r['clip'] == PARRY)
    original = next(r for r in load('v08-cmu-sword.json')['clips']
                    if Path(r['file']).stem == 'CMU_' + PARRY)
    p.update(file=Path(original['file']).name, sha256=original['sha256'])
    return {r['clip']: r for r in entries + [p]}


def bones_only(arm, action):
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                for curve in list(bag.fcurves):
                    if not curve.data_path.startswith('pose.bones'):
                        bag.fcurves.remove(curve)
    arm.animation_data_create()
    arm.animation_data.action = action
    arm.animation_data.action_slot = action.slots[0]


def read_source(meta):
    path = INPUT / meta['file']
    if digest(path) != meta['sha256']:
        raise ValueError(('Source SHA-256 mismatch', path.name))
    scene = fbx.reset(FPS)
    bpy.ops.import_scene.fbx(filepath=str(path), use_image_search=False, automatic_bone_orientation=False)
    arm = fbx.one(fbx.objects('ARMATURE'))
    action = fbx.one(bpy.data.actions)
    bones_only(arm, action)
    start, end = map(round, action.frame_range)
    n = end - start + 1
    if (start != 2 or n != COUNTS[meta['clip']] or n != meta['frames']
            or abs(scene.render.fps / scene.render.fps_base - FPS) > .001 or len(arm.data.bones) != 31):
        raise ValueError((path.name, start, end, scene.render.fps, scene.render.fps_base, len(arm.data.bones), meta['frames']))
    scene.frame_set(start)
    rest = mz.rest_world(arm)
    frames = []
    for t in range(start, end + 1):
        scene.frame_set(t)
        mw = arm.matrix_world
        p, tail, turn = {}, {}, {}
        for b in arm.pose.bones:
            name = swap(b.name)
            p[name] = MIRROR @ (mw @ b.head)
            tail[name] = MIRROR @ (mw @ b.tail)
            # 位置だけで定まらない骨軸まわりのひねりには休めからの差を使う。
            delta = mz.mat_rot(mw @ b.matrix) @ rest[b.name]['rot'].inverted()
            turn[name] = (MIRROR @ delta.to_matrix() @ MIRROR.transposed()).to_quaternion()
        frames.append(SimpleNamespace(p=p, tail=tail, turn=turn))
    mirrored = {swap(k): dict(head=MIRROR @ r['head'], tail=MIRROR @ r['tail']) for k, r in rest.items()}
    dims = base.proportions({k: dict(head=v) for k, v in frames[0].p.items()})
    return SimpleNamespace(name=meta['clip'], meta=meta, frames=frames, rest=mirrored, dims=dims,
                           first=start, fps=scene.render.fps/scene.render.fps_base,
                           arm_scale=list(arm.scale), source_legs=leg_length(dims))


def leg_length(dims):
    return sum(sum(dims[s]['leg']) for s in SIDES) / 2


def scaled_sources(hero_dims, wanted):
    entries = metadata()
    clips = {}
    for name in COUNTS:
        if name not in wanted and name != GUARD:
            continue
        c = read_source(entries[name])
        if not clips:
            scale = leg_length(hero_dims) / c.source_legs
        if abs(scale * c.source_legs - leg_length(hero_dims)) > 1e-5:
            raise ValueError(('Inconsistent leg lengths', name))
        c.scale = scale
        for frame in c.frames:
            for points in (frame.p, frame.tail):
                for v in points.values():
                    v *= scale
        p = c.frames[0].p
        if not (p['RightHand'].x > p['LeftHand'].x and p['RightHand'].z > p['LeftHand'].z
                and p['RightFoot'].x > p['LeftFoot'].x):
            raise ValueError(('Unexpected mirrored stance', name))
        if name in wanted:
            clips[name] = c
    return clips


def scan(h, clips):
    def xyz(v):
        return tuple(round(a, 5) for a in v)
    print('Blender', bpy.app.version_string, 'hero', h.dims)
    print('hero leg m', leg_length(h.dims), 'sole to ankle m',
          {s: -float(v[:, 2].min()) for s, v in h.soles.items()})
    for name, c in clips.items():
        p = c.frames[0].p
        print(name, len(c.frames), 'first', c.first, 'fps', c.fps, 'scale', c.scale, 'arm_scale',
              c.arm_scale, 'leg', c.source_legs, 'bones', len(p))
        print('source first m', {swap(k): xyz(MIRROR @ v / c.scale) for k, v in p.items()
                                 if k.endswith(('Hand', 'Foot', 'Hips'))})
        print('first mirrored +X m', {k: xyz(v) for k, v in p.items() if k.endswith(('Hand','Foot','Hips'))})
        for side in SIDES:
            for suffix in ('Foot', 'ToeBase'):
                arr = np.array([f.p[side+suffix] for f in c.frames])
                print(side+suffix, 'z cm', np.round([arr[:, 2].min()*100, arr[:, 2].max()*100], 3))
        print('hips xyz ranges m', np.round(np.ptp(np.array([f.p['Hips'] for f in c.frames]), axis=0), 5))


def hero_data():
    rig = base.open_hero()
    rest = mz.rest_world(rig)
    _, _, xyz = mz.mesh_world_bounds([fbx.one(fbx.objects('MESH'))])
    soles = {}
    for s in SIDES:
        ankle = rest[s+'Foot']['head']
        tip = rest[s+'ToeBase']['head']
        q = Quaternion(UP, -base.yaw(tip-ankle))
        pts = xyz[(xyz[:, 1]*ankle.y > 0) & (xyz[:, 2] < .18)]
        soles[s] = (pts - np.array(ankle)) @ np.array(q.to_matrix()).T
    return SimpleNamespace(rest=rest, dims=base.proportions(rest), soles=soles)


def span(h, a, b):
    return h.rest[b]['head'] - h.rest[a]['head']


def basis(up, left):
    z = up.normalized()
    x = left.cross(z).normalized()
    return Matrix((x, z.cross(x), z)).transposed().to_quaternion()


def pelvis(f):
    p = f.p
    # 股関節の左右軸と腰の前傾を分ける。両骨格で違う股関節の前後位置を全て傾きにすると、
    # 腰だけが大きく後ろに反り、骨盤から上体へ不自然な折れができる。
    lateral = p['LeftUpLeg'] - p['RightUpLeg']
    up = p['Hips'] - (p['LeftUpLeg'] + p['RightUpLeg']) / 2
    front = lateral.cross(up)
    normal = front.cross(lateral).normalized()
    back = (p['Spine'] - p['Hips']).normalized()
    return basis(back.lerp(normal, .45), lateral)


def norm(a):
    return np.linalg.norm(a, axis=-1, keepdims=True)


def unit(a):
    return a / np.maximum(norm(a), 1e-10)


def rotate(mat, point):
    return (mat @ point[..., None])[..., 0]


def damped_fit(residual, x, lower, upper, steps=24):
    # 全コマをまとめて解く。ヤコビ行列は変数をひとつずつ少し動かした差分。
    eye = np.eye(x.shape[1])
    damp = np.full((len(x), 1, 1), .02)
    for _ in range(steps):
        r = residual(x)
        j = np.stack([(residual(x + d*1e-5) - r)/1e-5 for d in eye], axis=-1)
        jt = j.swapaxes(1, 2)
        dx = np.linalg.solve(jt @ j + eye*damp, jt @ r[..., None])[..., 0]
        trial = (x-dx).clip(lower, upper)
        ok = norm(residual(trial)) < norm(r)
        x = np.where(ok, trial, x)
        damp = (damp * np.where(ok[..., None], .55, 4.)).clip(.0001, 500)
    return x


def regularize(x, weight):
    # 2 階差分に罰則を置き、伸び切り付近で IK の補正が瞬間的に切り替わるのを防ぐ。
    # 構えとの接続用に両端の値は変えない。
    identity = np.eye(len(x))
    diff = np.diff(identity, n=2, axis=0)
    lhs = identity + weight * diff.T @ diff
    lhs[[0, -1]] = identity[[0, -1]]
    return np.linalg.solve(lhs, x)


def pelvis_fit(h, frames, feet):
    # 靴底が高い分、同じ腰高では脚が曲がり過ぎる。足跡は固定し、骨盤の傾きと
    # 高さの一定の補正だけで膝のずれを減らす。体重移動と腰の上下動は残す。
    offsets = np.array([span(h, 'Hips', s+'UpLeg') for s in SIDES])
    ankle = np.array([[pos for pos, _, _ in feet[s]] for s in SIDES]).transpose(1, 0, 2)
    knee = np.array([[f.p[s+'Leg'] for s in SIDES] for f in frames])
    root = np.array([f.p['Hips'] for f in frames])
    a, b = np.array([h.dims[s]['leg'] for s in SIDES]).T[:, None, :, None]
    base_rot = np.array([pelvis(f).to_matrix() for f in frames])
    # 両足首の休めの高さの差の約 1/3 を腰で受ける。腰の許容差を超えない。
    diff = np.mean([feet[s][0][0].z-frames[0].p[s+'Foot'].z for s in SIDES])
    root[:, 2] += min(.018, max(0., diff/3))

    def rotation(x):
        roll, pitch, yaw = x.T
        # 微小な回転ベクトルを単位四元数に直す。
        q = np.stack((np.full_like(roll, 2), roll, pitch, yaw), axis=1)
        w, i, j, k = unit(q).T
        return base_rot @ np.array([[1-2*(j*j+k*k), 2*(i*j-w*k), 2*(i*k+w*j)],
                                    [2*(i*j+w*k), 1-2*(i*i+k*k), 2*(j*k-w*i)],
                                    [2*(i*k-w*j), 2*(j*k+w*i), 1-2*(i*i+j*j)]]).transpose(2, 0, 1)

    def cost(x):
        hip = root[:, None] + rotate(rotation(x)[:, None], offsets)
        axis = unit(ankle-hip)
        d = norm(ankle-hip)
        along = (a*a-b*b+d*d)/(2*d)
        offset = knee-hip
        guide = unit(offset-axis*np.sum(offset*axis, axis=-1, keepdims=True))
        pos = hip+axis*along+guide*np.sqrt(np.maximum(0, a*a-along*along))
        return np.column_stack(((pos-knee).reshape(len(x), -1), .105*x,
                                10*np.maximum(0, d-(a+b)*.995).reshape(len(x), -1)))

    x = regularize(damped_fit(cost, np.zeros_like(root), -.2, .2, steps=12), 8.)
    return list(map(Vector, root)), [Matrix(m.tolist()).to_quaternion() for m in rotation(x)]


def shoulder_fit(h, frames, roots, hips):
    # 胸の向き、左右の鎖骨、握り全体の平行移動。両手の距離と軸は未知数に含めない。
    p = {n: np.array([f.p[n] for f in frames]) for n in frames[0].p}
    spine = np.array([r + q @ span(h, 'Hips', 'Spine02') for r, q in zip(roots, hips)])
    chest = np.array([basis(f.p['Neck1']-f.p['Hips'], f.p['LeftArm']-f.p['RightArm']).to_matrix()
                      for f in frames])
    offsets = np.array([span(h, 'Spine02', s+'Shoulder') for s in SIDES])
    widths = np.array([span(h, s+'Shoulder', s+'Arm').length for s in SIDES])[None, :, None]
    a, b = np.array([h.dims[s]['arm'] for s in SIDES]).T[:, None, :, None]
    wrist, pole, shoulder = [np.stack([p[s+n] for s in SIDES], 1) for n in ('Hand','ForeArm','Arm')]
    # 伸び切った肘の軸を安定させるため、元の屈曲方向を残す。
    original = unit(wrist-shoulder)
    bend = pole-shoulder - original*np.sum((pole-shoulder)*original, axis=-1, keepdims=True)

    def evaluate(x):
        # 胴の前傾・横傾きと鎖骨の前後・上下で肩を決める。
        fx, fy = x[:, 0:1], x[:, 1:2]
        z = unit(np.concatenate((fx, fy, np.ones_like(fx)), axis=1))
        u = unit(np.column_stack((np.ones(len(x)), np.zeros(len(x)), -fx)))
        mat = chest @ np.stack((u, np.cross(z, u), z), axis=-1)
        inward, drop = x[:, 2:4], x[:, 4:6]
        clav = np.stack((np.sin(inward)*np.cos(drop), np.cos(inward)*np.cos(drop)*[1,-1],
                         -np.sin(drop)), axis=-1)
        start = spine[:, None] + rotate(mat[:, None], offsets+clav*widths)
        target = wrist + x[:, None, 6:]*.1
        return mat, start, target

    def residual(x):
        _, start, target = evaluate(x)
        d = norm(target-start)
        axis = unit(target-start)
        along = (a*a-b*b+d*d)/(2*d)
        radius = np.sqrt(np.maximum(.00001, a*a-along*along))
        guide = pole-start + .14*bend
        direction = unit(guide-axis*np.sum(guide*axis, axis=-1, keepdims=True))
        solved = start + axis*along + direction*radius
        # 末端と肘を同時に考慮する。長さの足りない腕にだけ強い制約を課す。
        errors = [(solved-pole), 12*np.maximum(0, d-(a+b)*.987),
                  .15*(start-shoulder), .115*x[:, :2], .055*x[:, 2:4], .067*x[:, 4:6],
                  .20*x[:, 6:], 4*np.maximum(0, norm(x[:, 6:])-.215)]
        return np.concatenate([v.reshape(len(x), -1) for v in errors], axis=1)

    x = np.zeros((len(frames), 9))
    x[:, 2:6] = .18
    # 胸と鎖骨を元の向きに置いた時点で、元の手に何 cm 足りないか。
    clavicle_base = np.stack([p[s+'Shoulder'] for s in SIDES], axis=1)
    initial = spine[:, None] + rotate(chest[:, None], offsets) + unit(shoulder-clavicle_base)*widths
    before = norm(wrist-initial)-a-b
    x[:, 6:] = .15*unit(unit(wrist-pole).sum(axis=1))
    limits = np.array([[-.28,.40],[-.28,.28]] + [[-.48,.8]]*2 + [[-.42,.62]]*2 + [[-.24,.24]]*3)
    x = regularize(damped_fit(residual, x, *limits.T), .12)
    mat, start, target = evaluate(x)
    info = dict(shortfall_before_cm=max(0., float(before.max()*100)),
                shortfall_before_final_projection_cm=max(0., float((norm(target-start)-a-b).max()*100)),
                max_clavicle_drop_deg=float(np.degrees(x[:, 4:6]).max()),
                max_clavicle_forward_deg=float(np.degrees(x[:, 2:4]).max()),
                max_chest_adjustment_deg=float(np.degrees(np.arctan(norm(x[:, :2]))).max()))
    result = []
    for i, f in enumerate(frames):
        # 両手を常に一緒に移動。最後の数 mm は両腕が届く領域に射影する。
        shift = Vector(x[i, 6:]*.1)
        for _ in range(12):
            for j, s in enumerate(SIDES):
                v = f.p[s+'Hand']+shift-Vector(start[i, j])
                excess = v.length - sum(h.dims[s]['arm'])*.994
                if excess > 0:
                    shift -= excess*v.normalized()
        result.append((Matrix(mat[i].tolist()).to_quaternion(), list(map(Vector, start[i])), shift))
    info['shortfall_after_cm'] = max(0., max(
        100*((f.p[s+'Hand']+shift-starts[j]).length - sum(h.dims[s]['arm']))
        for f, (_, starts, shift) in zip(frames, result) for j, s in enumerate(SIDES)))
    info['unshifted_shortfall_after_chest_cm'] = max(0., float((norm(wrist-start)-a-b).max()*100))
    return result, info


def yaw_rotation(theta):
    return Quaternion(UP, theta)


def foot_targets(h, c, side):
    foot, toe = side+'Foot', side+'ToeBase'
    v = span(h, foot, toe)
    flat = yaw_rotation(-base.yaw(v))
    offset = flat @ v
    initial = c.frames[0].p
    ref = initial[toe] - initial[foot]
    ref_yaw = base.yaw(ref)
    ball = initial[foot] + yaw_rotation(ref_yaw) @ offset
    # 足首から母趾球までの距離は主人公では短い。最初の足首の平面位置を合わせ、
    # その足跡に対する母趾球の移動と、母趾球まわりの踵の回転を写す。
    ball.z = offset.z - float(h.soles[side][:, 2].min()) + .0014
    for f in c.frames:
        d = f.p[toe] - f.p[foot]
        yaw = yaw_rotation(base.yaw(d))
        delta = base.foot_pitch(f.p, foot, toe) - base.foot_pitch(initial, foot, toe)
        lift = f.p[toe] - initial[toe]
        if c.name == PARRY:
            # v1 は XY のみ固定。足首を伸ばすための上下動を移すと足裏が沈む。
            lift.z = 0
            delta = 0
            yaw = yaw_rotation(ref_yaw)
        target = ball + lift
        # 母趾球を支点にしたときの靴の変形分。踵が上がるほど 3 mm まで逃がす。
        target.z += .003 * base.smooth(delta / .31)
        rot = yaw @ Quaternion((0, 1, 0), delta) @ flat
        # 踵が浮くと足の前側の頂点も一部引かれる。母趾球を支点につま先を少し戻す。
        tip = yaw @ Quaternion((0, 1, 0), -.22*delta) @ flat
        yield target - rot @ v, rot, tip


def point_bone(h, c, frame, name, direction):
    src = SOURCE[name]
    rest_dir = mz.direction(h.rest, name, MESHY_DIR_CHILD)
    original = mz.direction(c.rest, src, CMU_DIR_CHILD)
    start = frame.turn[src] @ rest_dir.rotation_difference(original)
    return (start @ rest_dir).rotation_difference(direction) @ start


def two_bone(h, c, f, turns, chain, start, end, guide):
    upper, lower, last = chain
    a, b = span(h, upper, lower).length, span(h, lower, last).length
    d = end-start
    if not abs(a-b) < d.length < a+b:
        raise ValueError(('Unreachable', upper, d.length, a+b))
    joint = base.elbow_or_knee(d, guide-start, a, b)
    turns[upper] = point_bone(h, c, f, upper, joint)
    turns[lower] = point_bone(h, c, f, lower, d-joint)


def solve(h, c):
    feet = {s: list(foot_targets(h, c, s)) for s in SIDES}
    roots, hips = pelvis_fit(h, c.frames, feet)
    upper, info = shoulder_fit(h, c.frames, roots, hips)
    motion = []
    for i, f in enumerate(c.frames):
        rot, shoulders, shift = upper[i]
        root = roots[i]
        turns = dict(Hips=hips[i], Spine02=rot, Spine01=rot, Spine=rot,
                     neck=f.turn['Neck'], Head=f.turn['Head'])
        spine = root + hips[i] @ span(h, 'Hips', 'Spine02')
        for s, shoulder in zip(SIDES, shoulders):
            thigh, shin, foot, toe = [s+n for n in ('UpLeg','Leg','Foot','ToeBase')]
            hip = root + hips[i] @ span(h, 'Hips', thigh)
            ankle, turns[foot], turns[toe] = feet[s][i]
            d = (ankle-hip).normalized()
            front = turns[foot] @ span(h, foot, toe)
            front.z = 0
            front = (front-d*front.dot(d)).normalized()
            pole = f.p[shin]
            pole = pole + front*max(0., .025-(pole-hip).dot(front))
            two_bone(h, c, f, turns, (thigh, shin, foot), hip, ankle, pole)
            clav, arm, fore, hand = [s+n for n in ('Shoulder','Arm','ForeArm','Hand')]
            joint = spine + rot @ span(h, 'Spine02', clav)
            turns[clav] = (rot @ span(h, clav, arm)).rotation_difference(shoulder-joint) @ rot
            axis = (f.p[hand]-f.p[arm]).normalized()
            u = f.p[fore]-f.p[arm]
            pole = f.p[fore] + .14*(u-axis*axis.dot(u))
            two_bone(h, c, f, turns, (arm, fore, hand), shoulder, f.p[hand]+shift, pole)
            turns[hand] = point_bone(h, c, f, hand, f.p[CMU_DIR_CHILD[hand]]-f.p[hand])
        world = {k: v @ h.rest[k]['rot'] for k, v in turns.items()}
        motion.append((world, root))
    return motion, info


def forward_kinematics(h, motion):
    rows = []
    for world, root in motion:
        p = {'Hips': root}
        for k in h.rest:
            parent = h.rest[k]['parent']
            if parent:
                q = world[parent] @ h.rest[parent]['rot'].inverted()
                p[k] = p[parent] + q @ span(h, parent, k)
        rows.append(p)
    return {n: np.array([p[n] for p in rows]) for n in h.rest}


def source_points(c):
    return {k: np.array([f.p[src] for f in c.frames]) for k, src in SOURCE.items()}


def compare(p, src):
    result = {}
    for k in ['Hips'] + [s+n for s in SIDES for n in ('Hand','ForeArm','Leg','Foot')]:
        err = 100*norm(p[k]-src[k])
        result[k] = dict(mean_cm=float(err.mean()), max_cm=float(err.max()), frame=int(err.argmax()))
    grip, target = [d['RightHand']-d['LeftHand'] for d in (p, src)]
    angle = np.degrees(np.arctan2(norm(np.cross(grip, target)), (grip*target).sum(axis=1, keepdims=True)))
    result['axis'] = dict(mean_deg=float(angle.mean()), max_deg=float(angle.max()))
    result['gap_max_cm'] = float(np.max(np.abs(norm(grip)-norm(target)))*100)
    return result


def sole_groups(mesh, h):
    mat = np.array(mesh.matrix_world)
    v = fbx.coords(mesh.data.vertices, 'co', 3) @ mat[:3, :3].T + mat[:3, 3]
    groups = {}
    for s in SIDES:
        a = h.rest[s+'Foot']['head']
        front = span(h, s+'Foot', s+'ToeBase')
        front.z = 0
        x = (v-np.array(a)) @ np.array(front.normalized())
        idx = (v[:, 1]*a.y > 0) & (v[:, 2] < .065)
        for k, part in [('heel', x<.025), ('ball', (x>=.025) & (x<.108)), ('toe', x>=.108)]:
            groups[s+'_'+k] = np.flatnonzero(idx & part)
    return groups


def measure_skin(h, motion=None, clip=None, count=0):
    body = base.open_hero()
    mesh = fbx.one(fbx.objects('MESH'))
    scene = bpy.context.scene
    groups = sole_groups(mesh, h)
    if clip:
        fbx.import_fbx(clip)
        bones_only(body, fbx.one(bpy.data.actions))
    else:
        count = len(motion)
    samples = {k: [] for k in groups}
    samples['mesh'] = []
    for i in range(count):
        if clip:
            scene.frame_set(i)
        else:
            world, root = motion[i]
            for k, q in world.items():
                bone = body.pose.bones[k]
                t = h.rest[k]['rot'].inverted()
                if bone.parent:
                    parent = bone.parent.name
                    t = t @ h.rest[parent]['rot'] @ world[parent].inverted()
                else:
                    bone.location = t @ ((root-h.rest[k]['head'])*100)
                bone.rotation_mode = 'QUATERNION'
                bone.rotation_quaternion = t @ q
            bpy.context.view_layer.update()
        obj = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
        xyz = fbx.coords(obj.data.vertices, 'co', 3)
        mat = np.array(obj.matrix_world)
        z = (xyz @ mat[2, :3] + mat[2, 3])*100
        samples['mesh'].append(float(z.min()))
        for k, idx in groups.items():
            samples[k].append(float(z[idx].min()))
    return samples


def floor_test(h, c, pose):
    # 反証用。構えで元の足首の XYZ を優先したときの靴底を実測する。ファイルには焼かない。
    world, root = pose
    frame = c.frames[0]
    test = world.copy()
    result = {}
    for side in SIDES:
        a, b, foot = [side+n for n in ('UpLeg', 'Leg', 'Foot')]
        turns = {}
        hip = root + (world['Hips'] @ h.rest['Hips']['rot'].inverted()) @ span(h, 'Hips', a)
        two_bone(h, c, frame, turns, (a,b,foot), hip, frame.p[foot], frame.p[b])
        test.update({k: q @ h.rest[k]['rot'] for k, q in turns.items()})
        result[side] = dict(source_ankle_cm=frame.p[foot].z*100,
                            hero_sole_to_ankle_cm=-float(h.soles[side][:, 2].min())*100)
    raw = measure_skin(h, [(test, root)])
    for s in SIDES:
        result[s]['min_skin_z_at_source_ankle_cm'] = min(v[0] for k,v in raw.items() if k.startswith(s))
    return result


def clip_info(c):
    m = c.meta
    travel = m.get('removedTravel', {})
    curve = [[t, x*c.scale] for t, x in travel.get('curve', [[0., 0.], [1., 0.]])]
    row = dict(name='CMU_'+c.name, seconds=(len(c.frames)-1)/FPS, frames=len(c.frames),
               fps=FPS, loop=c.name==GUARD, kind='guard' if c.name==GUARD else
               'parry' if c.name==PARRY else 'cut', mirrored=True, scale=c.scale,
               source_sha256=m['sha256'],
               travel=dict(total_m=travel.get('totalMeters', 0.)*c.scale, curve=curve))
    if c.name != GUARD:
        if c.name == PARRY:
            phase, index = m['blockSetPhase'], m['blockSetFrame']
        else:
            phase, index = m['contact']['inPlacePhase'], m['contact']['inPlaceFrame']
        row.update(blend_in=m['blendInSeconds'], blend_out=m['blendOutSeconds'],
                   contact_phase=phase, contact_seconds=(index-1)/FPS)
    return row


def blade_stats(p, src, scale):
    def track(data, length):
        vec = data['RightHand'] - data['LeftHand']
        tip = data['RightHand'] + length*unit(vec)
        speed = norm(np.diff(tip, axis=0))*FPS
        elevation = np.degrees(np.arctan2(vec[:, 2], norm(vec[:, :2])[:, 0]))
        return dict(peak_m_s=float(speed.max()), peak_frame=int(speed.argmax()+1),
                    initial_pitch_deg=float(elevation[0])), elevation

    hero, incl = track(p, .78)
    ref, target = track(src, .78)
    scaled, _ = track(src, .78*scale)
    return dict(hero=hero, source=ref, speed_ratio=hero['peak_m_s']/ref['peak_m_s'],
                frame_delta=hero['peak_frame']-ref['peak_frame'],
                pitch_max_difference_deg=float(np.max(abs(incl-target))),
                also_scaling_blade=scaled, ratio_also_scaling_blade=hero['peak_m_s']/scaled['peak_m_s'])


def diameter_cm(x):
    return float(100*norm(x[:, None]-x[None, :]).max())


def intervals(c, side):
    # v2 の足運びの設計時刻。丸めた位相では CutB の離地コマが 1 つずれる。
    if 'footworkSeconds' not in c.meta:
        return [(0, len(c.frames)-1)]
    start, end = c.meta['footworkSeconds']['slide' if side=='Right' else 'draw']
    spans = [(0, math.floor(start*FPS)), (math.ceil(end*FPS), len(c.frames)-1)]
    if sum(j-i+1 for i,j in spans) != c.meta['feet'][swap(side)]['plantedFrames']:
        raise ValueError(('contact count mismatch', c.name, side))
    return spans


def feet_stats(c, row, p, src):
    n = row['frames']
    phase, metres = np.array(row['travel']['curve']).T
    travel = np.zeros((n,3))
    travel[:,0] = np.interp(np.linspace(0,1,n), phase, metres)
    result = {}
    for s in SIDES:
        hip, knee, ankle, ball = [s+k for k in ('UpLeg','Leg','Foot','ToeBase')]
        parts = []
        for a,b in intervals(c, s):
            block = slice(a, b+1)
            actual = (p[ball]+travel)[block]
            reference = (src[ball]+travel)[block]
            # カプセル適用前には前進分だけ足が後退する。接地点の元軌跡との差と
            # 適用後の三次元の移動を別々に測る。v1 は母趾球の XY だけが固定。
            nd = 2 if c.name==PARRY else 3
            parts.append(dict(frames=[a,b], source_drift_cm=diameter_cm(reference[:, :nd]),
                              relative_drift_cm=diameter_cm((p[ball]-src[ball])[block, :nd]),
                              world_drift_cm=diameter_cm(actual), world_xy_cm=diameter_cm(actual[:,:2]),
                              ankle_world_cm=diameter_cm((p[ankle]+travel)[block]),
                              source_ankle_world_cm=diameter_cm((src[ankle]+travel)[block])))
        u = p[knee]-p[hip]
        v = p[ankle]-p[knee]
        direction = unit(u+v)
        forward = p[ball]-p[ankle]
        forward[:,2] = 0
        bend = u-direction*np.sum(direction*u, axis=1, keepdims=True)
        sign = np.where(np.sum(forward*bend, axis=1) >= 0, 1., -1.)
        flexion = sign*np.degrees(np.arctan2(norm(np.cross(u,v))[:,0], np.sum(u*v,axis=1)))
        # 足首の基準高をそろえた軌道の差も載せる。合否は元の絶対座標で判定する。
        delta = p[ankle]-src[ankle]
        corrected = delta.copy()
        corrected[:,2] -= delta[0,2]
        lower_bound = abs(norm(src[knee]-p[ankle])-norm(v))
        result[s] = dict(plants=parts, min_flexion_deg=float(flexion.min()),
                         reversed_frames=int((flexion<0).sum()),
                         initial_ankle_height_bias_cm=float(delta[0,2]*100),
                         ankle_trajectory_mean_cm=float(norm(corrected).mean()*100),
                         ankle_trajectory_max_cm=float(norm(corrected).max()*100),
                         knee_lower_bound_for_this_ankle_mean_cm=float(lower_bound.mean()*100))
    return result


def readback(path, c, h, expected=None):
    axes, defaults, links, lengths, tree = check.signature(fbx, path)
    ref_axes, ref_defaults, _, _, ref_tree = check.signature(fbx, WALK)
    scene = fbx.reset(FPS)
    units = fbx.import_fbx(path)
    arm = fbx.one(fbx.objects('ARMATURE'))
    action = fbx.one(bpy.data.actions)
    bones_only(arm, action)
    names = list(h.rest)
    start, end = action.frame_range
    goals = [(k, b'Lcl Rotation') for k in names] + [('Hips', b'Lcl Translation')]
    data = fbx.poses(arm, names, len(c.frames), False)
    actual = {k:data[:, i, :3,3] for i,k in enumerate(names)}
    rotations = data[:,:,:3,:3]
    steps = check.angle_deg(rotations[:-1], rotations[1:])
    i, j = np.unravel_index(steps.argmax(), steps.shape)
    info = dict(reference=WALK.name, axes=axes, units=units,
                axes_units_match=axes==ref_axes and units==fbx.inspect_fbx(WALK),
                bones=len(tree), meshes=len(fbx.objects('MESH')), names_match=set(tree)==set(ref_tree)==set(names),
                order_matches=list(defaults)==list(ref_defaults),
                hierarchy_matches=fbx.parents(arm)==tree==ref_tree=={k:v['parent'] for k,v in h.rest.items()},
                rest_matches=defaults==ref_defaults, rotations_and_hips_only=sorted(links)==sorted(goals),
                curves=len(lengths), keys_per_curve=sorted(set(lengths)),
                start_frame=float(start), end_frame=float(end), fps=scene.render.fps/scene.render.fps_base,
                max_step_deg=float(steps.max()), step_bone=names[j], step_frame=int(i+1),
                hips_max_step_deg=float(steps[:,names.index('Hips')].max()))
    if expected is not None:
        info['max_position_error_m'] = float(norm(data[:,:,:3,3]-expected[:,:,:3,3]).max())
        info['max_basis_error'] = float(np.abs(rotations-expected[:,:,:3,:3]).max())
    return actual, rotations, info


def seam(p, rotations, guard):
    base_p, base_rot = guard
    result = {}
    for i, label in [(0,'first'),(-1,'last')]:
        err = {k: float(np.linalg.norm(p[k][i]-base_p[k][0])*100) for k in
               ('LeftHand','RightHand','LeftFoot','RightFoot')}
        result[label] = dict(max_bone_deg=float(check.angle_deg(rotations[i], base_rot[0]).max()),
                             hips_height_delta_cm=float((p['Hips'][i,2]-base_p['Hips'][0,2])*100),
                             max_effector_cm=max(err.values()), effector_cm=err)
    return result


def flags(c, report):
    st, err, feet = report['structure'], report['fidelity'], report['feet']
    n = len(c.frames)
    blade = report['blade']
    good = dict(
        structure=st['bones']==24 and st['meshes']==0 and st['curves']==75 and
        all(st[k] for k in ('axes_units_match','names_match','order_matches','hierarchy_matches',
                            'rest_matches','rotations_and_hips_only')),
        timing=st['keys_per_curve']==[n] and abs(st['start_frame']) < .001 and
        abs(st['end_frame']-(n-1)) < .001 and abs(st['fps']-FPS)<.001,
        hips=err['Hips']['mean_cm']<=2,
        direction=err['axis']['mean_deg']<=3 and err['axis']['max_deg']<=6,
        grip=err['gap_max_cm']<=1.5, floor=report['skin_min_cm']['mesh']>=-.5,
        knee_bend=all(x['reversed_frames']==0 for x in feet.values()))
    if 'max_position_error_m' in st:
        good['roundtrip'] = st['max_position_error_m']<.0001 and st['max_basis_error']<.0001
    for k, limit in [('Hand',2.5), ('ForeArm',6), ('Leg',3.5), ('Foot',2.5)]:
        good[k] = all(err[s+k]['mean_cm']<=limit for s in SIDES)
    good['hand_peak'] = max(err[s+'Hand']['max_cm'] for s in SIDES)<=5
    plants = [r for foot in feet.values() for r in foot['plants']]
    good['plant'] = all(x['source_drift_cm']<=.02 and x['relative_drift_cm']<=1 and
                        x['world_drift_cm']<=1 for x in plants)
    good['world'] = all(x['world_drift_cm']<=1.5 for x in plants)
    if c.name != PARRY:
        ends = report['vs_guard'].values()
        if c.name == GUARD:
            good['seam'] = all(x['max_bone_deg']<=.5 and abs(x['hips_height_delta_cm'])<=.2 for x in ends)
            good['guard_pitch'] = blade['pitch_max_difference_deg']<=4
        else:
            good['seam'] = all(x['max_bone_deg']<=1 and x['max_effector_cm']<=1 for x in ends)
            good['tip'] = abs(blade['frame_delta'])<=1 and abs(1-blade['speed_ratio'])<=.15
    sheet = report['motion_sheet']
    good['motion_sheet'] = (sheet['frames']==n and abs(sheet['fps']-FPS)<.001 and
                            sheet['blade_tip_speed_max_frame']==blade['hero']['peak_frame'] and
                            abs(sheet['blade_tip_speed_max_m_s']-blade['hero']['peak_m_s'])<=.006)
    return good


def overview(r):
    # 両側のうち平均誤差が大きい側を表示。最大誤差は両側・全フレームの中で最大の値。
    errors, feet = r['fidelity'], r['feet']
    def worst(bone, key='mean_cm'):
        return max(errors[s+bone][key] for s in SIDES)

    return dict(passed=r['passed'], unmet=r['unmet'],
                hand_mean_cm=worst('Hand'), hand_max_cm=worst('Hand','max_cm'),
                gap_max_cm=errors['gap_max_cm'], blade_mean_deg=errors['axis']['mean_deg'],
                blade_peak_deg=errors['axis']['max_deg'], elbow_mean_cm=worst('ForeArm'),
                hip_mean_cm=errors['Hips']['mean_cm'], knee_mean_cm=worst('Leg'),
                ankle_mean_cm=worst('Foot'),
                ankle_height_aligned_mean_cm=max(f['ankle_trajectory_mean_cm'] for f in feet.values()),
                plant_max_cm=max(x['world_drift_cm'] for f in feet.values() for x in f['plants']),
                min_z_cm=r['skin_min_cm']['mesh'], min_flexion_deg=min(f['min_flexion_deg'] for f in feet.values()),
                max_vs_guard_deg=max(e['max_bone_deg'] for e in r['vs_guard'].values()),
                tip_frame_delta=r['blade']['frame_delta'], tip_speed_ratio=r['blade']['speed_ratio'])


def show_metrics(c, err, feet, blade, skin):
    print(c.name, 'mean cm', {k:round(v['mean_cm'],4) for k,v in err.items() if k not in ('gap_max_cm','axis')})
    print('axis/gap', err['axis'], err['gap_max_cm'], 'blade', blade)
    print('plants', [(s, e['min_flexion_deg'], [(q['frames'], q['world_drift_cm']) for q in e['plants']])
                     for s,e in feet.items()], 'skin cm', skin)


def inspect_motion(h, c, motion):
    p = forward_kinematics(h, motion)
    src = source_points(c)
    heights = measure_skin(h, motion)
    show_metrics(c, compare(p, src), feet_stats(c, clip_info(c), p, src), blade_stats(p,src,c.scale),
                 min(heights['mesh']))


def export_and_check(h, clips, directory, verify):
    base.REFERENCE = WALK
    rows = [clip_info(c) for c in clips.values()]
    if verify:
        saved = json.loads((OUT/'clips_sword.json').read_bytes())
        if rows != saved:
            raise ValueError('clips_sword.json differs from the source timing, travel or hashes')
        rows = saved
    reports = {}
    paths = []
    for c, row in zip(clips.values(), rows):
        motion, reach = solve(h, c)
        if c.name == GUARD:
            ready = motion[0]
            calibration = floor_test(h, c, ready)
        if c.name != PARRY:
            motion[0] = motion[-1] = ready
        path = directory / ('A_hero_'+row['name']+'.fbx')
        paths.append(path)
        if not verify:
            names, expected = base.export(base.open_hero(), path, motion, h.rest)
            if names != list(h.rest):
                raise ValueError('SK bone order changed')
        else:
            expected = None
        p, rot, structure = readback(path, c, h, expected)
        if c.name == GUARD:
            guard = p, rot
        src = source_points(c)
        skin = measure_skin(h, clip=path, count=row['frames'])
        raw = compare(p, src)
        feet = feet_stats(c, row, p, src)
        blade = blade_stats(p, src, c.scale)
        show_metrics(c, raw, feet, blade, min(skin['mesh']))
        reports[c.name] = dict(file=path.name, sha256=digest(path), source=c.meta['file'],
            source_sha256=c.meta['sha256'], source_leg_m=c.source_legs, source_start_frame=c.first,
            source_fps=c.fps, source_bones=len(c.rest), source_armature_scale=c.arm_scale,
            mirrored_frame0_m={k:v[0].tolist() for k,v in src.items() if k.endswith(('Hips','Hand','Foot'))},
            frames=row['frames'], seconds=row['seconds'], scale=c.scale, travel_m=row['travel']['total_m'],
            fidelity=raw, blade=blade, reach=reach, feet=feet, vs_guard=seam(p,rot,guard),
            skin_min_cm={k:min(v) for k,v in skin.items()},
            penetration_frames=[i for i,z in enumerate(skin['mesh']) if z < -.5],
            hips_span_xy_m=np.ptp(p['Hips'][:,:2], axis=0).tolist(),
            hips_net_xy_m=(p['Hips'][-1,:2]-p['Hips'][0,:2]).tolist(),
            structure=structure)
    with TemporaryDirectory() as scratch:
        sheet = check.measure('motion_sheet', SKIN, scratch, *paths, '--sword', '1', '--render', '0')
        for c, path in zip(clips.values(), paths):
            r = reports[c.name]
            out = sheet['report_all'][path.stem]
            r['motion_sheet'] = {k: out[k] for k in ('frames','fps','seconds','hips_z_range_m',
                                                      'blade_tip_speed_max_frame','blade_tip_speed_max_m_s')}
            r['checks'] = flags(c, r)
            r['unmet'] = [k for k,v in r['checks'].items() if not v]
            r['passed'] = not r['unmet']
            print(c.name, 'unmet', r['unmet'], 'max hip step', r['structure']['hips_max_step_deg'],
                  'seam', r['vs_guard']['first'] if c.name == PARRY else r['vs_guard']['last'])
    g = clips[GUARD]
    source_files = [INPUT/r.meta['file'] for r in clips.values()]
    source_files += [INPUT/n for n in ('combat-motion-metrics.json','combat-motion-v2-metrics.json',
                                      'v08-cmu-sword.json','cmu-swordplay-clips.md','cmu-swordplay-clips-v2.md')]
    report = dict(blender=bpy.app.version_string, passed=all(r['passed'] for r in reports.values()),
        scale=dict(formula='mean(hero thigh + shin) / mean(mirrored source thigh + shin, frame 2)',
                   hero_leg_m=leg_length(h.dims), source_leg_m=g.source_legs, value=g.scale,
                   hero_lengths_m=h.dims, source_lengths_m=g.dims),
        floor_test=calibration, summary={name:overview(r) for name,r in reports.items()},
        clips=reports, input_sha256={path.name:digest(path) for path in [SKIN, WALK]+source_files},
        credit='Carnegie Mellon University Graphics Lab, NSF EIA-0196217 / Bruce Hahne, CGspeed. CMU 02_07.',
        license='.agent-harness/inputs/cmu/CMU-motion-license.md',
        method=[
            'Unity 版の完成 FBX を 30 fps で全コマ読み、左右の名前を交換して (X,Y,Z) を (-Y,-X,Z) に移し、脚長比を掛けた。',
            '再読込した全コマの関節位置を元の絶対座標と比較。左右を個別に判定し、コマ番号は先頭 0。Leg は膝、Foot は足首、ForeArm は肘。',
            '腰に残した重心移動には前進曲線を含めない。靴底を優先し、足首の高さの差の 1/3 だけ腰を上げた。floor_test は元の足首を使う反例。',
            '膝の誤差の下限は、実際の足首から元の膝までの距離と主人公のすねの長さとの差。曲げの符号は膝が足先側にあるとき正。',
            'summary の平均は左右のうち誤差が大きい側。足首の初期高さの差を引いた軌道も併記した。合否は引く前の数値を使う。',
            'reach は胸と鎖骨を元の向きに合わせた段階、胸と鎖骨の補正後、両手を一緒に移した後の不足量を記録。握りの向きと間隔は固定。',
            '接地区間は元の slide と draw の外側で両端を含む。v1 は XY のみ固定。relative は母趾球の元軌跡との差の振れ幅、world は前進曲線を足した後の最大点間距離。',
            '母趾球は ToeBase。踵を上げる間は足首が回るため、足首の移動量も別記。足裏は SK_hero に動きを適用し、変形後の全頂点と部位別の最低点を測定。',
            '刃先は左手から右手へ右手の先 78 cm。両者とも同じ刀で毎コマの移動距離に 30 を掛け、移動先のコマを記録。刀自体にも縮尺を掛けた値を併記。',
            '継ぎ目は世界回転と末端位置を構えの先頭と比較。v1 の受けは元の立ち姿から刃を立てて止まるため、接続は測定のみ。'
        ])
    return rows, report, paths


def encode(value):
    return (json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False)+'\n').encode('utf-8')


def main():
    parser = argparse.ArgumentParser()
    options = parser.add_mutually_exclusive_group()
    options.add_argument('--scan', action='store_true')
    options.add_argument('--probe', choices=COUNTS, nargs='+')
    options.add_argument('--verify', action='store_true')
    options.add_argument('--test', action='store_true', help='一時フォルダで書き出しから再読込まで検証')
    parser.add_argument('--render', choices=['0'], default='0')
    args = parser.parse_args(mz.args_after_dashes())
    h = hero_data()
    clips = scaled_sources(h.dims, args.probe or COUNTS)
    if args.scan:
        scan(h, clips)
        return
    if args.probe:
        for c in clips.values():
            motion, reach = solve(h,c)
            print(c.name, reach)
            inspect_motion(h, c, motion)
        return
    with TemporaryDirectory() as temp:
        directory = OUT if args.verify else Path(temp)
        rows, report, paths = export_and_check(h, clips, directory, args.verify)
        print('floor_test', report['floor_test'])
        files = {p.name:p.read_bytes() for p in paths}
        files.update({'clips_sword.json':encode(rows), 'report_sword.json':encode(report)})
        if args.verify:
            saved = json.loads((OUT/'report_sword.json').read_bytes())
            for name, result in report['clips'].items():
                old = saved['clips'][name]
                if (any(result[k] != old[k] for k in ('sha256','source_sha256','unmet'))
                        or not all(np.isclose(value, saved['summary'][name][key], atol=.0001)
                                   for key, value in report['summary'][name].items() if isinstance(value, float))):
                    raise ValueError(('Report mismatch', name))
            print('Verified hashes and acceptance results')
        elif not args.test:
            # 先に全ファイルを確認する。既存の成果物は上書きしない。
            conflicts = [k for k in files if (OUT/k).exists()]
            if conflicts:
                raise FileExistsError(conflicts)
            for name, blob in files.items():
                with (OUT/name).open('xb') as dest:
                    dest.write(blob)
            print('Wrote', sorted(files))
        print('SWORD_MEASURED', len(rows), 'passed', report['passed'])


if __name__ == '__main__':
    main()
