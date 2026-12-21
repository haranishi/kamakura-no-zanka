# CMU の cgspeed 版 07_07・02_03・09_08 から SK_hero の歩き・ジョグ・走りを作る。
# 歩きを基に屈み歩きも作る。既存の走りと 09_01 は休めの照合と原因の測定用。
# Blender 5.3.1 の delegate_blender.blender_run で tools/blender/cmu_to_hero.py を指定。
# --scan なら体格と接地を表示するだけ。引数なしで hero/_new/ の同名ファイルを更新する。
# 既存の測定器も描画なしで実行する。基準に届かない項目は report.json の unmet に残す。
# 肘の位置は上腕と前腕の長さの比に依存し、回転だけでは CMU の比率にはできない。
# この主人公と平地用。腕と脚の長さは変えず、指や斜面、ゲーム内の速度変更は扱わない。
import json
import math
import runpy
import struct
import sys
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace

import bpy
import numpy as np
from mathutils import Vector, Quaternion, Matrix

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cmu_hero_check as check
import mz_common as mz
from mz_skel import CMU_TO_MESHY, CMU_DIR_CHILD, MESHY_DIR_CHILD

ROOT = HERE.parents[1]
HERO = ROOT / 'Unreal/Assets/Characters/hero'
CMU = ROOT / '.agent-harness/inputs/cmu'
OUT = HERO / '_new'
SKIN = HERO / 'SK_hero.fbx'
REFERENCE = HERO / '_old_web/A_hero_CMU_Run.fbx'  # Web 版由来の旧い走り（置き換え前の控え）。測定の基準
fbx = SimpleNamespace(**runpy.run_path(str(ROOT / 'Unreal/Scripts/Blender/export_characters_fbx.py')))
SIDES = ('Left', 'Right')
FPS = 30
HZ = 120
LANDING_LIFT = .007  # 踵・爪先の接地時だけ、足首が少し上がる（m）
SWING_CLEARANCE = .031  # 休めの足首からの遊脚の最低クリアランス（m）
MAX_REACH = .998  # 膝に約 7 度の曲げを残す
PAD = .0006  # 足裏の丸めとスキニングによる誤差分（m）
CROUCH_STRIDE = .68
CROUCH_DROP = .22
LEAN = 17


# 左の足首が低くなり、前進速度が落ちる箇所から次の同じ箇所まで（0始まり、両端込み）。
# 30 fps の接地は、かかとの着き始めから足首が上がり始めるまで。爪先だけの接地は除く。
TAKES = {
    'Run': ('09_08', 37, 128, ((0, 4), (12, 16))),
    'Jog': ('02_03', 54, 149, ((0, 5), (12, 17))),
    'Walk': ('07_07', 77, 217, ((0, 16), (17, 33))),
}
UP = Vector((0, 0, 1))
FRONT = Vector((1, 0, 0))
TO_HERO = Quaternion(UP, math.pi/2)
SOURCE = {t: s for s, t in CMU_TO_MESHY.items()}


def open_hero():
    fbx.reset(FPS)
    fbx.import_fbx(SKIN)
    return fbx.one(fbx.objects('ARMATURE'))


def length(p, names):
    return [(p[b] - p[a]).length for a, b in zip(names, names[1:])]


def proportions(rest):
    p = {n: b['head'] for n, b in rest.items()}
    return {s: dict(arm=length(p, [s+n for n in ('Arm', 'ForeArm', 'Hand')]),
                    leg=length(p, [s+n for n in ('UpLeg', 'Leg', 'Foot')])) for s in SIDES}


def yaw(d):
    return math.atan2(d.y, d.x)


def smooth(x):
    t = max(0., min(1., x))
    return t*t*(3-2*t)


def cycle(gait, rest):
    source, first, last, contacts = TAKES[gait]
    path = CMU / (source+'.bvh')
    arm = mz.import_bvh(path)
    if round(bpy.context.scene.render.fps / bpy.context.scene.render.fps_base) != HZ:
        raise ValueError('BVH rate')
    src = mz.rest_world(arm)
    n = round((last-first)*FPS/HZ)
    ratio = (n/FPS)/((last-first)/HZ)
    if abs(ratio-1) > .02 or last+1 > arm.animation_data.action.frame_range[1]:
        raise ValueError((gait, ratio, last))
    # BVH の 0 番は Blender の 1。時間を丸めるのは周期全体だけ。
    names, rots, pts = mz.sample_world(arm, np.linspace(first+1, last+1, n+1))
    raw = [dict(zip(names, row)) for row in pts]
    travel = raw[-1]['Hips'] - raw[0]['Hips']
    travel.z = 0
    heading = Quaternion(UP, -yaw(travel))
    dims = [proportions(r) for r in (rest, src)]
    hero_leg, src_leg = [sum(sum(x[s]['leg']) for s in SIDES)/2 for x in dims]
    speed = travel.length*hero_leg/src_leg/(n/FPS)
    heights = np.array([p['Hips'].z for p in raw])
    heights -= np.linspace(0, heights[-1]-heights[0], n+1)
    # 体格差に由来する肘の誤差の下限。計測器は肩からの距離を腕全長で割る。
    limits = {}
    for s in SIDES:
        h, b = [d[s]['arm'] for d in dims]
        limits[s] = dict(upper_fraction_hero=h[0]/sum(h), upper_fraction_src=b[0]/sum(b),
                         elbow_lower_bound_cm=100*abs(h[0]-sum(h)*b[0]/sum(b)))
    info = dict(bvh=path.name, sha256=digest(path), window=[first, last],
                bvh_hz=HZ, source_distance_m=travel.length, hero_leg_m=hero_leg, source_leg_m=src_leg,
                seconds_ratio=ratio, speed_m_s=speed, arm_proportions=limits)
    info['raw_speed_m_s'] = travel.length*HZ/(last-first)
    info['contact_selection'] = {}
    for side, (start, end) in zip(SIDES, contacts):
        foot = np.array([heading @ p[side+'Foot'] for p in raw])
        index = [start, end] + ([n] if start == 0 else [])
        info['contact_selection'][side] = dict(
            bvh_frames=[round(first+k*(last-first)/n, 2) for k in index],
            ankle_z_m=foot[index, 2].tolist(),
            forward_m_s=(np.gradient(foot[:, 0])*HZ*n/(last-first))[index].tolist())
    # 周期の前後 16% にだけ端のずれを半分ずつ配り、中央の動きを保つ。手足は次の IK で長さを戻す。
    xyz = [{k: heading @ (p[k]-p['Hips']) for k in names} for p in raw]
    att = [{k: heading @ q @ src[k]['rot'].inverted() @ TO_HERO.inverted()
            for k, q in zip(names, row)} for row in rots]
    poses = []
    for i in range(n):
        edge = .5*(1-smooth(min(i, n-i)/(.16*n)))
        sign = 1 if i < n/2 else -1
        p = {k: xyz[i][k]+(xyz[-1][k]-xyz[0][k])*(sign*edge) for k in names}
        turns = {}
        for key in SOURCE.values():
            delta = att[-1][key] @ att[0][key].inverted()
            turns[key] = Quaternion().slerp(delta if sign > 0 else delta.inverted(), edge) @ att[i][key]
        # 計測器と同じく、左右の股関節を結ぶ水平線を基準にする。
        hip = turns['Hips'] @ (rest['RightUpLeg']['head']-rest['LeftUpLeg']['head'])
        align = Quaternion(UP, yaw(hip)-yaw(p['RightUpLeg']-p['LeftUpLeg']))
        poses.append(SimpleNamespace(p={k: align @ v for k, v in p.items()}, turn=turns))
    return SimpleNamespace(gait=gait, n=n, poses=poses, src=src, rest=rest, dims=dims, contacts=contacts,
                           bob=heights[:-1]*hero_leg/src_leg, speed=speed, info=info)


def elbow_or_knee(end, pole, a, b):
    # 余弦定理。pole は元の関節の位置。軸への射影を抜くと、屈曲する側が決まる。
    dist = end.length
    axis = end.normalized()
    along = (a*a-b*b+dist*dist)/(2*dist)
    perp = pole-axis*pole.dot(axis)
    return axis*along + perp.normalized()*math.sqrt(max(0., a*a-along*along))


def aim(c, frame, name, direction):
    # CMU の休めからの回転でねじりを移し、最後に子関節の方向だけを最短回転で合わせる。
    src = SOURCE[name]
    base = mz.direction(c.rest, name, MESHY_DIR_CHILD)
    original = TO_HERO @ mz.direction(c.src, src, CMU_DIR_CHILD)
    swing = frame.turn[src] @ base.rotation_difference(original)
    return (swing @ base).rotation_difference(direction) @ swing


def arm_pose(c, frame, side, world):
    p = frame.p
    arm, fore, hand = [side+n for n in ('Arm', 'ForeArm', 'Hand')]
    a, b = c.dims[0][side]['arm']
    u = (p[fore]-p[arm]).normalized()
    v = (p[hand]-p[fore]).normalized()
    sa, sb = c.dims[1][side]['arm']
    goal = (u*sa+v*sb)*((a+b)/(sa+sb))
    # 継ぎ目補正後の目標から手首を 2.3 cm 以内、左右のずれを腕長の 2.8% 以内に保ち、
    # 上腕の向きが元に最も近くなる肘の位置を、腕の屈曲面の中で探す。
    radius = (goal-u*a).length
    low, high = 0., min(.023, abs(radius-b))
    for _ in range(9):
        tol = (low+high)/2
        elbow = elbow_or_knee(goal, u, a, b+math.copysign(tol, radius-b))
        wrist_err = (goal-elbow).normalized()*tol
        if abs(wrist_err.y) > (a+b)*.028:
            high = tol
        else:
            low = tol

    upper = aim(c, frame, arm, elbow)
    lower = aim(c, frame, fore, goal-elbow)
    world[arm] = upper @ c.rest[arm]['rot']
    world[fore] = lower @ c.rest[fore]['rot']
    # 手のひらは、CMU の前腕に対する手首の相対回転を保つ。
    wrist = frame.turn[fore].inverted() @ frame.turn[hand]
    world[hand] = lower @ wrist @ c.rest[hand]['rot']


def contact_frame(i, interval, n):
    a, b = interval
    return min((i-n, i, i+n), key=lambda j: abs(j-(a+b)/2))


def smooth_ring(x):
    return .25*np.roll(x, 1) + .5*x + .25*np.roll(x, -1)


def feet_and_height(c, crouch=False):
    # 腰の水平移動を消す。接地中は、前進を加えると足首の XY が一点に残るようにする。
    n = c.n
    preferred = np.zeros(n)
    weight = np.zeros(n)
    ceiling = np.full(n, np.inf)
    tracks = {}
    for side, interval in zip(SIDES, c.contacts):
        start, end = interval
        up, foot = side+'UpLeg', side+'Foot'
        a, b = c.dims[0][side]['leg']
        scale = (a+b)/sum(c.dims[1][side]['leg'])
        ground = c.rest[foot]['head'].z+PAD
        hips = [f.turn['Hips'] @ (c.rest[up]['head']-c.rest['Hips']['head']) for f in c.poses]
        # 足首へのベクトルを脚長比で写す。膝が曲がる平面は元の関節位置から後で求める。
        vec = [(f.p[foot]-f.p[up])*scale for f in c.poses]
        offsets = [h+d for h, d in zip(hips, vec)]
        anchor = sum((offsets[i] + FRONT*(c.speed*i/FPS) for i in range(start, end+1)),
                     Vector())/(end-start+1)
        track = []
        for i in range(n):
            t = contact_frame(i, interval, n)
            gap = max(start-t, t-end, 0)
            mix = 1-smooth(gap/2.)
            target = offsets[i].copy()
            pivot = anchor - FRONT*(c.speed*t/FPS)
            dx = (pivot.x-target.x)*mix
            target.x += dx if not gap else max(-.018, min(.018, dx))
            target.y += (pivot.y-target.y)*mix
            h = hips[i]
            if gap == 0:
                # 着地と離地だけ数 mm の上下を許し、足が伸び切る手前に腰を制限する。
                z = ground+(LANDING_LIFT if t in interval else 0.)
                xy2 = (target.x-h.x)**2+(target.y-h.y)**2
                drop = math.sqrt(max(0., vec[i].length_squared-xy2))
                preferred[i] += z-h.z+drop
                weight[i] += 1
                ceiling[i] = min(ceiling[i], z-h.z+math.sqrt(((a+b)*MAX_REACH)**2-xy2))
            track.append((h, target, gap, t))
        tracks[side] = track
    # 接地する足の高さから腰の基準を取り、浮いている間の上下動は元の腰から補う。
    valid = np.where(weight > 0)[0]
    bias = preferred[valid]/weight[valid]-c.bob[valid]
    heights = c.bob + np.interp(np.arange(n), valid, bias, period=n)
    # 歩行の両脚支持の切り替わりでは、遊脚も考慮し、伸び切らない範囲で腰を保つ。
    if c.gait == 'Walk':
        lifts = np.zeros(n)
        for s in SIDES:
            for i, (h, off, gap, t) in enumerate(tracks[s]):
                if 0 < gap <= 5:
                    lack = c.rest[s+'Foot']['head'].z+PAD+SWING_CLEARANCE-heights[i]-off.z
                    lifts[i] = max(lifts[i], min(.012, lack*.45))
        heights += smooth_ring(lifts)
    heights = np.minimum(smooth_ring(heights), ceiling)
    if crouch:
        # 通常歩行と同じ足の上下と腰の揺れを保つ。水平方向だけ歩幅を詰める。
        heights -= CROUCH_DROP
        for side in SIDES:
            for _, target, _, _ in tracks[side]:
                target.x *= CROUCH_STRIDE
                target.y += .024 if side == 'Left' else -.024
    return tracks, heights


def leg_pose(c, frame, side, data, height, interval, world, crouch=False):
    h, target, gap, t = data
    thigh, shin, foot, toe = [side+x for x in ('UpLeg', 'Leg', 'Foot', 'ToeBase')]
    a, b = c.dims[0][side]['leg']
    z = c.rest[foot]['head'].z+PAD
    if gap == 0:
        target.z = z+(LANDING_LIFT if t in interval else 0.)
    else:
        target.z = max(z+SWING_CLEARANCE, height+target.z+(CROUCH_DROP if crouch else 0.))
    ankle = target-h-UP*height
    # 脚を振り出す間は、足首の軌道に合わせつつ大腿の向きを保つ。
    # 体格差が大きい側ほど、長くなった大腿に沿って足先も補正する。
    if gap and not crouch and c.gait == 'Walk':
        d = (frame.p[shin]-frame.p[thigh]).normalized()
        e = (frame.p[foot]-frame.p[shin]).normalized()
        new_end = d*a + e*b
        # 関節角度をそのまま移した場合の足先と、元の足先との中間を取る。
        blend = smooth((gap-1)/3)*.65
        free = max(0., new_end.z+height+h.z-z-SWING_CLEARANCE)
        ankle = ankle.lerp(new_end, blend*smooth(free/.012))
        # 接地前は元の脛の傾きに応じて足先を前へ出す。
        if ankle.x > 0 and not free:
            ahead = .021*smooth(e.x/.25)*smooth((gap-1)/2)
            ankle.x += ahead
    # 離地直後、爪先の下に余裕を取ると、まだ後ろに伸びた脚が急に折れる。
    # 振り出し前は、膝の角度を保てる分だけ足首の軌道を後方に延ばす。
    if gap and not crouch and ankle.x < -.2 and gap <= 3:
        d = frame.p[foot]-frame.p[thigh]
        scale = (a+b)/sum(c.dims[1][side]['leg'])
        reach = min((a+b)*MAX_REACH, d.length*scale)
        back = -math.sqrt(max(0., reach**2-ankle.y**2-ankle.z**2))
        limit = .033 if c.gait == 'Walk' else .026
        ankle.x = max(d.x*scale-limit, min(ankle.x, back))
    if ankle.length > (a+b)*MAX_REACH:
        if gap == 0 and ankle.length > (a+b)*MAX_REACH+.00001:
            raise ValueError(('overextended leg', side, t))
        ankle.length = (a+b)*MAX_REACH
    pole = frame.p[shin]-frame.p[thigh]
    # 伸び切り付近で膝が後ろに反らないよう、前方の曲げ面に徐々に戻す。
    axis = ankle.normalized()
    forward = FRONT - axis*axis.x
    bend = pole-axis*pole.dot(axis)
    if crouch:
        bend = forward.normalized()*.14 + Vector((0, .02 if side == 'Left' else -.02, 0))
    elif bend.dot(forward.normalized()) < .025:
        bend += forward.normalized()*(.025-bend.dot(forward.normalized()))
    knee = elbow_or_knee(ankle, bend, a, b)
    world[thigh] = aim(c, frame, thigh, knee) @ c.rest[thigh]['rot']
    world[shin] = aim(c, frame, shin, ankle-knee) @ c.rest[shin]['rot']
    # 前後の端では踵または爪先が床に触れる角度に合わせる。
    walk = c.gait == 'Walk'
    angle = c.pitch[side][t % c.n] * (.78 if walk else .9)
    z_now = height+h.z+ankle.z
    if not gap:
        if t == interval[0]:
            angle = max(math.radians(-10), min(0., angle))
        else:
            angle = math.radians(10 if t == interval[1] else 0)
    elif t > interval[1]:
        # 蹴り出しは爪先を残し、足首が持ち上がったら元の動きに戻す。
        angle = max(angle, math.radians(24)*smooth((6-gap)/3.))
        angle = min(angle, math.radians(3 + gap*(13 if walk else 17)))
    else:
        angle *= smooth((gap+1)/3.)
    angle = clear_floor(c.soles[side], z_now, angle)
    foot_rot = Quaternion((0, 1, 0), angle) @ c.flat[side]
    world[foot] = foot_rot @ c.rest[foot]['rot']
    world[toe] = foot_rot @ c.rest[toe]['rot']


def clear_floor(sole, height, angle):
    # 休めの足底を足首まわりに回したとき、頂点が地面を通過しない最大角を求める。
    def low(r):
        return height + np.min(sole[:, 1]*math.cos(r)-sole[:, 0]*math.sin(r))
    if low(angle) >= .002:
        return angle
    a, b = 0., angle
    for _ in range(12):
        mid = (a+b)*.5
        if low(mid) < .002:
            b = mid
        else:
            a = mid
    return a


def setup_feet(c, mesh):
    _, _, xyz = mz.mesh_world_bounds([mesh])
    c.soles, c.flat, c.pitch = {}, {}, {}
    for side, (start, end) in zip(SIDES, c.contacts):
        foot, toe = side+'Foot', side+'ToeBase'
        origin = c.rest[foot]['head']
        direction = c.rest[toe]['head']-origin
        c.flat[side] = Quaternion(UP, -yaw(direction))
        vertices = xyz[(xyz[:, 1]*origin.y > 0) & (xyz[:, 2] < .18)]-np.array(origin)
        flat = vertices @ np.array(c.flat[side].to_matrix()).T
        c.soles[side] = flat[:, [0, 2]]
        angle = np.array([foot_pitch(f.p, foot, toe) for f in c.poses])
        c.pitch[side] = smooth_ring(smooth_ring(angle))-np.mean(angle[start+1:end])


def foot_pitch(p, foot, toe):
    d = p[toe]-p[foot]
    return math.atan2(-d.z, math.hypot(d.x, d.y))


def animate(c, crouch=False):
    tracks, heights = feet_and_height(c, crouch)
    result = []
    for i, f in enumerate(c.poses):
        world = {}
        for bone, src in SOURCE.items():
            world[bone] = f.turn[src] @ c.rest[bone]['rot']
        for side, interval in zip(SIDES, c.contacts):
            arm_pose(c, f, side, world)
            leg_pose(c, f, side, tracks[side][i], heights[i], interval, world, crouch)
        if crouch:
            for name in world:
                if name.startswith('Spine') or name.endswith('Shoulder'):
                    lean = LEAN
                elif name in ('neck', 'Head'):
                    lean = 9 if name == 'neck' else 3
                elif name.endswith(('ForeArm', 'Hand')):
                    lean = -6
                else:
                    continue
                world[name] = Quaternion((0, 1, 0), math.radians(lean)) @ world[name]
        result.append((world, Vector((0, 0, heights[i]))))
    return result + [result[0]]


def reference_defaults():
    # 最初のポーズで休めを上書きしない。既存の FBX の Model.Properties70 をそのまま使う。
    tree, _ = fbx.parse_fbx.parse(str(REFERENCE))
    result = {}
    for model in fbx.child(tree, b'Objects').elems:
        if model.id != b'Model':
            continue
        name = model.props[1]
        props = []
        for node in fbx.child(model, b'Properties70').elems:
            item = fbx.encode_bin.FBXElem(node.id)
            encode = {ord('S'):item.add_string, ord('D'):item.add_float64, ord('I'):item.add_int32}
            for kind, value in zip(node.props_type, node.props):
                encode[kind](value)
            props.append(item)
        result[struct.pack('<I', len(name))+name] = props
    return result


def strip_static_tracks(root):
    # Blender の全骨ベイクで加わる、非ルートの移動と全スケールの定数曲線を除く。
    objects = fbx.child(root, b'Objects')
    links = fbx.child(root, b'Connections')
    hips = fbx.one(e.props[0] for e in objects.elems if e.id == b'Model' and e.props[1][4:].startswith(b'Hips\0'))
    drop = {c.props[1] for c in links.elems if c.props[0][4:] == b'OP' and
            (c.props[3][4:] == b'Lcl Scaling' or (c.props[3][4:] == b'Lcl Translation' and c.props[2] != hips))}
    drop.update(c.props[1] for c in links.elems if c.props[2] in drop)
    removed = fbx.Counter(o.id for o in objects.elems if o.props[0] in drop)
    # 24 本分の拡縮と Hips 以外の 23 本分の移動。各ノードには XYZ の 3 曲線。
    if removed != {b'AnimationCurve':3*47, b'AnimationCurveNode':47}:
        raise ValueError(removed)
    links.elems[:] = [c for c in links.elems if not drop.intersection(c.props[1:3])]
    objects.elems[:] = [o for o in objects.elems if o.props[0] not in drop]
    defs = fbx.child(root, b'Definitions')
    for obj in [defs] + [e for e in defs.elems if e.id == b'ObjectType' and e.props[0][4:] in removed]:
        count = fbx.child(obj, b'Count')
        total, = struct.unpack('<i', count.props[0])
        total -= sum(removed.values()) if obj is defs else removed[obj.props[0][4:]]
        count.props[0] = struct.pack('<i', total)


def export(arm, dest, motion, rest):
    # SK は既に +X 前方で骨データは cm。物体の 0.01 をシーン単位に移す。
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.render.fps_base = 1
    scene.unit_settings.scale_length = .01
    scene.frame_start, scene.frame_end = 0, len(motion)-1
    arm.animation_data_clear()
    arm.matrix_world = Matrix.Identity(4)
    prev = {}
    for i, (world, origin) in enumerate(motion):
        for b in arm.pose.bones:
            name = b.name
            if name not in world:
                continue
            r = rest[name]['rot']
            if b.parent:
                parent = b.parent.name
                q = r.inverted() @ rest[parent]['rot'] @ world[parent].inverted() @ world[name]
            else:
                q = r.inverted() @ world[name]
                b.location = r.inverted() @ ((origin-rest[name]['head'])*100)
                b.keyframe_insert('location', frame=i)
            q.normalize()
            if name in prev and prev[name].dot(q) < 0:
                q.negate()
            prev[name] = q
            b.rotation_mode = 'QUATERNION'
            b.rotation_quaternion = q
            b.keyframe_insert('rotation_quaternion', frame=i)
    action = arm.animation_data.action
    action.name = dest.stem
    for fc in fbx.curves(action):
        for key in fc.keyframe_points:
            key.interpolation = 'LINEAR'
    scene.frame_set(0)
    names = [b.name for b in arm.data.bones]
    expected = fbx.poses(arm, names, len(motion), False)
    expected[:, :, :3, :] /= 100
    scene.frame_set(0)
    write = fbx.encode_bin.write

    def filtered_write(path, root, version):
        strip_static_tracks(root)
        write(path, root, version)

    fbx.encode_bin.write = filtered_write
    try:
        fbx.export_without_wrapper(reference_defaults(), dest, arm)
    finally:
        fbx.encode_bin.write = write
    return names, expected


def build(gait):
    crouch = gait == 'CrouchWalk'
    hero = open_hero()
    c = cycle('Walk' if crouch else gait, mz.rest_world(hero))
    setup_feet(c, fbx.one(fbx.objects('MESH')))
    motion = animate(c, crouch)
    path = OUT / ('A_hero_CMU_'+gait+'.fbx')
    names, expected = export(hero, path, motion, c.rest)
    speed = c.speed * (CROUCH_STRIDE if crouch else 1.)
    row, audit, profile = check.readback(fbx, REFERENCE, path, names, expected, c, FPS, speed)
    soles = check.skinned_heights(fbx, SKIN, path, c.n+1)
    audit.update(c.info, clip=path.name, fbx_sha256=digest(path), speed_m_s=speed,
                 frames=row['frames'], seconds=row['measured_seconds'], skinned_min_z_cm=min(soles))
    if gait == 'Run':
        audit['speed_note'] = '09_08 の腰の移動距離を脚長比で縮め、23/30 秒で割った。元の周期より約 1.1% 長い。'
    return path, row, audit, profile


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def main():
    args = mz.args_after_dashes()
    if args == ['--scan']:
        for gait in TAKES:
            hero = open_hero()
            cycle_data = cycle(gait, mz.rest_world(hero))
            print(gait, cycle_data.info)
        return
    if args:
        raise ValueError('Only --scan or no arguments are supported')
    checks = OUT / 'checks'
    checks.mkdir(parents=True, exist_ok=True)
    original = CMU / '09_01.bvh'
    old = check.diagnose(SKIN, REFERENCE, original, checks/'old_run.json')
    old['sha256'] = digest(original)
    rows, clips, profiles = [], {}, {}
    paths = []
    for gait in ('Run', 'Walk', 'Jog', 'CrouchWalk'):
        path, row, audit, profile = build(gait)
        audit['fidelity'], _ = check.fidelity(SKIN, path, CMU/audit['bvh'], audit['window'], checks/(gait+'.json'))
        if gait == 'CrouchWalk':
            audit['crouch'] = check.compare_crouch(profiles['Walk'], profile)
            audit['crouch'].update(stride_ratio=audit['speed_m_s']/clips['Walk']['speed_m_s'],
                                    source='CMU_Walk', note='元の直立歩行との距離は参考値。腰を下げて歩幅を縮めた。')
        profiles[gait] = profile
        rows.append(row)
        clips[gait] = audit
        paths.append(path)

    run = check.measure('motion_sheet', SKIN, checks, *paths, '--render', '0')
    if set(run['report_all']) != {p.stem for p in paths}:
        raise ValueError('Missing clip in motion_sheet')
    for path, row, (gait, audit) in zip(paths, rows, clips.items()):
        audit['motion_sheet'] = json.loads((checks/path.stem/'info.json').read_text())
        if audit['motion_sheet'] != run['report_all'][path.stem]:
            raise ValueError(('sheet result mismatch', gait))
        check.evaluate(audit, row)
        print(gait, 'unmet', audit['unmet'], 'min mesh z cm', round(audit['skinned_min_z_cm'], 4))
    report = dict(
        blender=bpy.app.version_string, passed=all(a['passed'] for a in clips.values()),
        clips=clips, baseline=old,
        sources=dict(skin=SKIN.name, skin_sha256=digest(SKIN), reference=REFERENCE.name,
                     reference_sha256=digest(REFERENCE), license='.agent-harness/inputs/cmu/CMU-motion-license.md',
                     motion='Carnegie Mellon University Graphics Lab, NSF EIA-0196217 / Bruce Hahne, CGspeed'),
        tools={name:digest(HERE/name) for name in ('motion_sheet.py', 'retarget_fidelity.py')},
        method=[
            'BVH は 0 始まりで両端を含む。左足首が下がり前進が減速する区間を採用した。接地は足首が固定される区間。',
            '脚の長さは左右の股関節から膝、足首までの合計の平均。腰の水平移動距離に脚長比を掛け、出力秒数で割った。',
            '旧走りの direction_test では元の上腕と前腕の向きを保ち、主人公の骨の長さを当てた手の位置を既存の FBX と比べた。',
            '肘の誤差の下限は腕全長に対する上腕の割合の差の絶対値に主人公の腕全長を掛けた値。肩からの距離は回転で変わらない。',
            'retarget_fidelity は 64 点、motion_sheet は --render 0。足首、腰、姿勢と変形後の最下点は再読込後の全キーで測定。',
            '屈み歩きは通常歩行からの変形。vs_bvh は直立歩行に対する比較で、屈みの判定は腰の差、上体の前傾差、膝と歩幅を使った。'
        ])
    for file, value in [('clips_new.json', rows), ('report.json', report)]:
        (OUT/file).write_text(json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False)+'\n', encoding='utf-8')
    print('CMU_HERO_MEASURED', len(rows), 'all_passed', report['passed'])


if __name__ == '__main__':
    main()
