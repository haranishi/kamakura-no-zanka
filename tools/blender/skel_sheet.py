"""骨だけの棒人形で動きを8コマの台紙にする（別の骨組みの FBX や、体が無い動きを見る用）。

使い方:
  Blender --background --factory-startup --python tools/blender/skel_sheet.py -- <出力フォルダ> <動き.fbx>… \
      [--frames 8] [--view side|front|q34] [--w 420] [--h 560] [--sword left|right|none] [--travel 0]

- 動き.fbx は骨つき FBX（体の面は要らない）。骨の頭→尾を左=青・右=赤・中心=灰の棒で描く。
- --sword left|right: その手を「刀の上側の手」として、もう一方の手→上側の手の向きへ、柄頭の 10cm 後ろから 78cm の棒を足す
  （CMU の 02_07 は左手が上側＝左構え。右構えへ直す前の素材を見るときは left）。
- 各動きの 1 コマ目と最後のコマの Hips の XZ（地面の面）の差・最大の高さなどを info.json に出す。
- 台紙は tools/blender/motion_sheet_stitch.py <出力フォルダ> で 1 枚にまとめる（Pillow が要る）。
"""
import bpy, sys, os, json, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
opts = {'--frames': 8, '--view': 'side', '--w': 420, '--h': 560, '--sword': 'none', '--travel': 0, '--floor': 1}
pos = []
i = 0
while i < len(argv):
    if argv[i] in opts:
        opts[argv[i]] = type(opts[argv[i]])(argv[i + 1]); i += 2
    else:
        pos.append(argv[i]); i += 1
OUT, CLIPS = pos[0], pos[1:]
os.makedirs(OUT, exist_ok=True)
NF, VIEW, W, H, SWORD = int(opts['--frames']), opts['--view'], int(opts['--w']), int(opts['--h']), opts['--sword']

# --factory-startup には既定の立方体（2 m）・光・カメラがあり、立方体が体の下半身を隠す。先に全部消す。
for o_ in list(bpy.data.objects):
    bpy.data.objects.remove(o_, do_unlink=True)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'FLAT'
scene.display.shading.color_type = 'MATERIAL'
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.film_transparent = False
scene.world = bpy.data.worlds.new('w'); scene.world.color = (0.80, 0.83, 0.88)
try:
    scene.view_settings.view_transform = 'Standard'
except Exception:
    pass


def mat(name, rgb):
    m = bpy.data.materials.new(name); m.diffuse_color = (*rgb, 1); return m


MAT = {'L': mat('L', (0.1, 0.35, 0.95)), 'R': mat('R', (0.95, 0.2, 0.15)), 'C': mat('C', (0.35, 0.35, 0.38)),
       'B': mat('B', (0.05, 0.05, 0.05)), 'F': mat('F', (0.25, 0.25, 0.25))}


def side_of(n):
    n = n.lower()
    if n.startswith('left') or n.startswith('l') and n[1:2].isupper() or n.startswith('l_') or n.endswith('.l') or n.endswith('_l'):
        return 'L'
    if n.startswith('right') or n.startswith('r') and n[1:2].isupper() or n.startswith('r_') or n.endswith('.r') or n.endswith('_r'):
        return 'R'
    return 'C'


def stick(p0, p1, r, m, parent_list):
    d = p1 - p0
    L = d.length
    if L < 1e-5:
        return
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=L, vertices=8)
    o = bpy.context.object
    o.data.materials.append(m)
    o.location = (p0 + p1) / 2
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.normalized().to_track_quat('Z', 'Y')
    parent_list.append(o)


cam_data = bpy.data.cameras.new('c'); cam_data.type = 'ORTHO'
cam = bpy.data.objects.new('c', cam_data); scene.collection.objects.link(cam); scene.camera = cam
# 床の線
bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, -0.002))
floor = bpy.context.object; floor.data.materials.append(MAT['F']); floor.scale = (1, 0.002, 1); floor.rotation_euler = (0, 0, 0)
floor.hide_render = not int(opts['--floor'])


def import_clip(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False, global_scale=1.0)
    new = [o for o in bpy.data.objects if o not in before]
    arm = next((o for o in new if o.type == 'ARMATURE'), None)
    for o in new:
        if o.type != 'ARMATURE':
            o.hide_render = True
    return arm, new


def fcurves_of(action):
    out = []
    if hasattr(action, 'fcurves') and action.fcurves is not None:
        try:
            out = list(action.fcurves)
        except Exception:
            out = []
    if not out and hasattr(action, 'layers'):
        for layer in action.layers:
            for strip in layer.strips:
                for cb in getattr(strip, 'channelbags', []):
                    out.extend(cb.fcurves)
    return out


report = {}
for ci, path in enumerate(CLIPS):
    name = os.path.splitext(os.path.basename(path))[0]
    arm, new = import_clip(path)
    if arm is None or arm.animation_data is None or arm.animation_data.action is None:
        print('[skel] 動きなし', name); continue
    act = arm.animation_data.action
    if hasattr(act, 'slots') and len(act.slots):
        try:
            arm.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
    fr = act.frame_range
    f0, f1 = int(round(fr[0])), int(round(fr[1]))
    fps = scene.render.fps / scene.render.fps_base
    n = f1 - f0 + 1
    # 全コマの骨の位置（世界）
    allpos = []
    for f in range(f0, f1 + 1):
        scene.frame_set(f); bpy.context.view_layer.update()
        mw = arm.matrix_world
        allpos.append({b.name: (mw @ b.head, mw @ b.tail) for b in arm.pose.bones})
    names = list(allpos[0].keys())
    hips = next((x for x in names if x.lower() in ('hips', 'pelvis')), names[0])
    lh = next((x for x in names if x.lower() in ('lefthand', 'l_hand', 'hand_l', 'hand.l')), None)
    rh = next((x for x in names if x.lower() in ('righthand', 'r_hand', 'hand_r', 'hand.r')), None)
    # 外形（自動で範囲）
    # 枠は骨の頭だけで決める（先端のない骨の尻尾が遠くへ伸びる素材があり、体が小さく端へ寄って写るため）。
    zs = [p[0].z for fr_ in allpos for p in fr_.values()]
    xs = [p[0].x for fr_ in allpos for p in fr_.values()]; ys = [p[0].y for fr_ in allpos for p in fr_.values()]
    # 刀の目印の先端の道筋（速さ）
    def blade_ends(fr_):
        if SWORD == 'none' or not lh or not rh:
            return None
        up, lo = (fr_[lh][0], fr_[rh][0]) if SWORD == 'left' else (fr_[rh][0], fr_[lh][0])
        d = (up - lo); d = d.normalized() if d.length > 1e-4 else Vector((0, -1, 0))
        return lo - d * 0.10, up + d * 0.78
    info = {'frames': n, 'fps': fps, 'seconds': round((n - 1) / fps, 3),
            'head_extent_m': {'x': [round(min(xs), 2), round(max(xs), 2)], 'y': [round(min(ys), 2), round(max(ys), 2)], 'z': [round(min(zs), 2), round(max(zs), 2)]},
            'hips_z_range_m': [round(min(p[hips][0].z for p in allpos), 3), round(max(p[hips][0].z for p in allpos), 3)],
            'hips_travel_m': round((allpos[-1][hips][0] - allpos[0][hips][0]).xy.length, 3)}
    if SWORD != 'none' and lh and rh:
        tips = [blade_ends(p)[1] for p in allpos]
        sp = [(tips[k] - tips[k - 1]).length * fps for k in range(1, n)]
        info['blade_tip_speed_max_m_s'] = round(max(sp), 2); info['blade_tip_speed_max_frame'] = 1 + sp.index(max(sp))
        info['hands_apart_m'] = [round(min((p[lh][0] - p[rh][0]).length for p in allpos), 3),
                                 round(max((p[lh][0] - p[rh][0]).length for p in allpos), 3)]
    if SWORD != 'none' and lh and rh:  # 刀の目印も枠に入れる
        for p_ in allpos:
            for q_ in blade_ends(p_):
                xs.append(q_.x); ys.append(q_.y); zs.append(q_.z)
    # カメラ
    cx = (max(xs) + min(xs)) / 2; cy = (max(ys) + min(ys)) / 2
    ext = max(max(zs) - min(zs), max(xs) - min(xs), max(ys) - min(ys)) + 0.8
    cam_data.ortho_scale = max(2.4, ext * H / W if H > W else ext)
    d = 6.0
    if VIEW == 'side':
        cam.location = (cx + d, cy, (max(zs) + min(zs)) / 2 + 0.05); cam.rotation_euler = (math.radians(90), 0, math.radians(90))
    elif VIEW == 'front':
        cam.location = (cx, cy - d, (max(zs) + min(zs)) / 2 + 0.05); cam.rotation_euler = (math.radians(90), 0, 0)
    else:
        cam.location = (cx + d * 0.7, cy - d * 0.7, (max(zs) + min(zs)) / 2 + 0.5); cam.rotation_euler = (math.radians(80), 0, math.radians(45))
    sub = os.path.join(OUT, '%02d_%s' % (ci, name)); os.makedirs(sub, exist_ok=True)
    # 8 コマ
    idxs = [round(k * (n - 1) / (NF - 1)) for k in range(NF)]
    for k, ix in enumerate(idxs):
        tmp = []
        fr_ = allpos[ix]
        for bn, (h, t) in fr_.items():
            s = side_of(bn)
            stick(h, t, 0.014 if s != 'C' else 0.02, MAT[s], tmp)
        be = blade_ends(fr_)
        if be:
            stick(be[0], be[1], 0.012, MAT['B'], tmp)
        scene.render.filepath = os.path.join(sub, 'f%02d.png' % k)
        bpy.ops.render.render(write_still=True)
        for o in tmp:
            bpy.data.objects.remove(o, do_unlink=True)
    with open(os.path.join(sub, 'info.json'), 'w', encoding='utf-8') as f:
        json.dump({'name': name, **info}, f, ensure_ascii=False, indent=1)
    report[name] = info
    print('[skel]', name, json.dumps(info, ensure_ascii=False)[:300])
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
with open(os.path.join(OUT, 'skel_report.json'), 'w', encoding='utf-8') as f:
    json.dump(report, f, ensure_ascii=False, indent=1)
print('SKEL_DONE', len(report))
