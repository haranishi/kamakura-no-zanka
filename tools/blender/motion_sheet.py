# motion_sheet.py — 動きの目視確認用。キャラのメッシュに動き（FBX）を当て、1周期を数コマに分けて描く。
#
# 何を：歩き・走り・刀の動きが自然かを、UE を開かずに（画面なし・本人の作業を止めずに）見る。
#       コマごとの PNG と、足・腰の測定値（JSON）を出す。並べて見る台紙は motion_sheet_stitch.py が作る。
# 実行：Blender --background --factory-startup --python tools/blender/motion_sheet.py -- \
#         <SK_キャラ.fbx> <出力フォルダ> <動き.fbx> [<動き.fbx> ...] [--frames 8] [--view side|front|q34] [--w 480] [--h 560] [--render 1|0] [--sword 1|0] [--endpoint 1|0]
# 出力：<出力フォルダ>/<動きの名前>/f00.png … と、<出力フォルダ>/<動きの名前>/info.json
#       info.json = 秒数・フレーム数・腰の高さの範囲・腰の移動・足が接地している間の「体に対する足の後ろ向きの速さ」（歩幅と速さの整合）。
# 前提：メッシュと動きは同じ骨の名前（Meshy の骨・Hips/LeftUpLeg…）。動きは骨だけの FBX（A_<キャラ>_<動き>.fbx）。

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
opts = {'--frames': 8, '--view': 'side', '--w': 480, '--h': 560, '--render': 1, '--sword': 0, '--endpoint': 0}
pos = []
i = 0
while i < len(argv):
    if argv[i] in opts:
        opts[argv[i]] = type(opts[argv[i]])(argv[i + 1])
        i += 2
    else:
        pos.append(argv[i])
        i += 1
mesh_fbx, out_dir, clips = Path(pos[0]), Path(pos[1]), [Path(p) for p in pos[2:]]
NF, VIEW, W, H = int(opts['--frames']), opts['--view'], int(opts['--w']), int(opts['--h'])
RENDER = int(opts['--render']) != 0
SWORD = int(opts['--sword']) != 0

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(mesh_fbx))
scene = bpy.context.scene
arm = next(o for o in scene.objects if o.type == 'ARMATURE')
meshes = [o for o in scene.objects if o.type == 'MESH']
arm.animation_data_create()
UNIT = scene.unit_settings.scale_length
BASE_T, BASE_R, BASE_S = arm.location.copy(), arm.rotation_euler.copy(), arm.scale.copy()

# 地面（接地の見え方のため）と、前へ 50cm ごとの目印
mat = bpy.data.materials.new('ground'); mat.diffuse_color = (0.30, 0.32, 0.30, 1)
bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, -0.002))
ground = bpy.context.object; ground.data.materials.append(mat)

blade = None
if SWORD:
    bmat = bpy.data.materials.new('blade'); bmat.diffuse_color = (0.92, 0.93, 0.97, 1)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.012, depth=1.0, vertices=8)
    blade = bpy.context.object; blade.data.materials.append(bmat); blade.rotation_mode = 'QUATERNION'

scene.render.engine = 'BLENDER_WORKBENCH'
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.image_settings.file_format = 'PNG'
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'TEXTURE'
scene.display.shading.show_shadows = True
scene.display.shading.show_cavity = False
scene.world = bpy.data.worlds.new('w'); scene.world.color = (0.62, 0.66, 0.72)
scene.view_settings.view_transform = 'Standard'
cam_data = bpy.data.cameras.new('cam'); cam_data.type = 'ORTHO'; cam_data.clip_end = 200
cam = bpy.data.objects.new('cam', cam_data); scene.collection.objects.link(cam); scene.camera = cam


def fcurves_of(act):
    """Blender 5 のアクションは「層→帯→チャンネル束」の入れ子。旧版の act.fcurves が無いのでたどる。"""
    if hasattr(act, 'fcurves'):
        return list(act.fcurves)
    out = []
    for layer in act.layers:
        for strip in layer.strips:
            for bag in getattr(strip, 'channelbags', []):
                out.extend(bag.fcurves)
    return out


def pb(name):
    return arm.pose.bones.get(name)


def world(bone):
    return arm.matrix_world @ bone.head if bone else None


def forward_dir():
    """つま先の骨が足首より前にある向きを、水平の前向きとする（休止姿勢の LeftFoot→LeftToeBase）。"""
    foot, toe = pb('LeftFoot'), pb('LeftToeBase')
    if foot and toe:
        d = world(toe) - world(foot)
        d.z = 0
        if d.length > 1e-4:
            return d.normalized()
    return Vector((0, -1, 0))


def blade_ends():
    """左手(柄頭)→右手(鍔)の向きに、柄頭の 10cm 後ろから 78cm 先（切っ先）まで。"""
    a, b = world(pb('LeftHand')), world(pb('RightHand'))
    d = (b - a)
    d = d.normalized() if d.length > 1e-4 else Vector((0, -1, 0))
    return a - d * 0.10, b + d * 0.78


def place_blade():
    if blade is None:
        return
    p0, p1 = blade_ends()
    blade.location = (p0 + p1) / 2
    blade.scale = (1, 1, (p1 - p0).length)
    blade.rotation_quaternion = (p1 - p0).normalized().to_track_quat('Z', 'Y')


def pose_at(action, frame):
    scene.frame_set(int(math.floor(frame)), subframe=frame - math.floor(frame))
    bpy.context.view_layer.update()
    place_blade()


report_all = {}
for clip in clips:
    before = set(bpy.data.objects.keys()); before_act = set(bpy.data.actions.keys())
    scene.unit_settings.scale_length = UNIT
    bpy.ops.import_scene.fbx(filepath=str(clip))
    scene.unit_settings.scale_length = UNIT
    new_act = [bpy.data.actions[k] for k in bpy.data.actions.keys() if k not in before_act]
    imported = [bpy.data.objects[k] for k in bpy.data.objects.keys() if k not in before]
    if not new_act:
        print('[sheet] 動きが見つからない', clip)
        continue
    act = max(new_act, key=lambda a: a.frame_range[1] - a.frame_range[0])
    act.use_fake_user = True
    for o in imported:
        bpy.data.objects.remove(o, do_unlink=True)
    arm.animation_data.action = act
    # Blender 4.4 以降のアクションは「スロット」で対象を結ぶ。割り当てないと姿勢が動かない。
    if hasattr(arm.animation_data, 'action_slot') and len(act.slots):
        arm.animation_data.action_slot = act.slots[0]
    start, end = act.frame_range
    name = clip.stem
    cell_dir = out_dir / name
    cell_dir.mkdir(parents=True, exist_ok=True)

    # 物体そのものの動き（location/rotation/scale の物体階層の曲線）は外す。体の骨の曲線だけを使う。
    # 外さないと、動きの FBX が持つ物体の拡大率（例 1.0）が体（0.01）を上書きして 100 倍にずれる。
    for layer in act.layers:
        for strip in layer.strips:
            for bag in getattr(strip, 'channelbags', []):
                for fc in [f for f in bag.fcurves if not f.data_path.startswith('pose.bones')]:
                    bag.fcurves.remove(fc)
    arm.location = BASE_T; arm.rotation_euler = BASE_R; arm.scale = BASE_S
    missing = sorted({fc.data_path.split('"')[1] for fc in fcurves_of(act) if fc.data_path.startswith('pose.bones') and fc.data_path.split('"')[1] not in arm.pose.bones})
    if missing:
        print('[sheet] この動きは体にない骨を使う（別の骨の動き。写し替えが要る）:', clip.name, missing[:6])
        continue
    pose_at(act, start)
    # 全コマを走査して腰と足を測る
    pose_at(act, start)
    fwd = forward_dir()
    side = Vector((-fwd.y, fwd.x, 0))
    n = int(round(end - start)) + 1
    hips, lf, rf, tips = [], [], [], []
    for k in range(n):
        pose_at(act, start + k)
        tips.append(blade_ends()[1].copy()) if SWORD else None
        hips.append(world(pb('Hips')).copy())
        lf.append(world(pb('LeftFoot')).copy())
        rf.append(world(pb('RightFoot')).copy())
    fps = scene.render.fps / scene.render.fps_base
    sec = (end - start) / fps

    def rel(p, h):
        d = p - h
        return d.dot(fwd), d.z

    info = {'clip': name, 'frames': n, 'seconds': round(sec, 3), 'fps': fps,
            'hips_z_range_m': [round(min(h.z for h in hips), 4), round(max(h.z for h in hips), 4)],
            'hips_travel_m': round((hips[-1] - hips[0]).dot(fwd), 4),
            'hips_travel_lateral_m': round((hips[-1] - hips[0]).dot(side), 4)}
    if SWORD and n > 2:
        sp = [(tips[k] - tips[k - 1]).length * fps for k in range(1, n)]
        info['blade_tip_speed_max_m_s'] = round(max(sp), 2)
        info['blade_tip_speed_max_frame'] = 1 + sp.index(max(sp))
        info['blade_tip_path_m'] = round(sum(sp) / fps, 2)
    # 接地中（足首が自分の最低高さ+3cm 以内）の、体に対する足の後ろ向きの速さ = 地面を踏んで進む速さ。
    # さらに、体がその速さで進むと見たときの「接地中の足首の地面での動き」（cm）。小さいほど足が滑らない。
    run_speed = []
    for label, feet in (('left', lf), ('right', rf)):
        zmin = min(p.z for p in feet)
        back = [None] + [-(rel(feet[k], hips[k])[0] - rel(feet[k - 1], hips[k - 1])[0]) * fps for k in range(1, n)]
        speeds = [back[k] for k in range(1, n) if feet[k].z - zmin < 0.03 and feet[k - 1].z - zmin < 0.03]
        info['stance_back_speed_m_s_' + label] = round(sum(speeds) / len(speeds), 3) if speeds else None
        info['stance_frames_' + label] = len(speeds)
        run_speed += speeds
    v = sum(run_speed) / len(run_speed) if run_speed else None
    info['natural_speed_m_s'] = round(v, 3) if v else None
    if v:
        for label, feet in (('left', lf), ('right', rf)):
            zmin = min(p.z for p in feet)
            runs, cur = [], []
            for k in range(n):
                if feet[k].z - zmin < 0.03:
                    cur.append(k)
                else:
                    if len(cur) >= 3: runs.append(cur)
                    cur = []
            if len(cur) >= 3: runs.append(cur)
            drifts = []
            for run in runs:
                xs = [rel(feet[k], hips[k])[0] + v * (k / fps) for k in run]
                drifts.append((max(xs) - min(xs)) * 100.0)
            info['stance_drift_cm_' + label] = [round(d, 2) for d in drifts]
            info['stance_drift_max_cm_' + label] = round(max(drifts), 2) if drifts else None
    (cell_dir / 'info.json').write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding='utf-8')
    report_all[name] = info

    # カメラ: 腰の通り道の中央を向く。直交カメラ
    c = Vector((sum(h.x for h in hips) / n, sum(h.y for h in hips) / n, 0.9))
    extent = max((max(h.dot(fwd) for h in hips) - min(h.dot(fwd) for h in hips)), 0.0)
    view_dir = {'side': side, 'front': fwd, 'q34': (side + fwd).normalized()}[VIEW]
    cam.location = c + view_dir * 8 + Vector((0, 0, 0.0))
    direction = c - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    # 直交カメラの ortho_scale は、縦長の画では「縦に映る長さ（m）」。人物が収まり、腰が動く分だけ横も足りるようにする。
    cam_data.ortho_scale = max(2.25, (extent + 1.0) * H / W)

    for f in range(NF if RENDER else 0):
        # 既定は周期もの用に最後の 1 コマを外す（先頭と同じ姿勢のため）。--endpoint 1 で最後のコマまで均等に取る（skel_sheet.py と同じ並び）。
        pose_at(act, start + (end - start) * f / ((NF - 1) if int(opts['--endpoint']) else NF))
        scene.render.filepath = str(cell_dir / ('f%02d.png' % f))
        bpy.ops.render.render(write_still=True)
    print('[sheet]', name, 'seconds', info['seconds'], 'hipsZ', info['hips_z_range_m'], 'natural speed', info.get('natural_speed_m_s'),
          'stance drift max cm L/R', info.get('stance_drift_max_cm_left'), info.get('stance_drift_max_cm_right'))

(out_dir / 'sheet_report.json').write_text(json.dumps(report_all, ensure_ascii=False, indent=1), encoding='utf-8')
print('SHEET_DONE', len(report_all))
