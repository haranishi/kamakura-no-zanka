"""動きの見本を撮る: 確認用の小さな地図に体を1体立たせ、動きごとに数コマを止めて撮る（エディタの中だけで進む・前面を奪わない）。
params.json: {"mesh": 体のパス, "clips": [動きのパス…], "frames": 1本あたりの枚数(6), "out_dir": 画の置き場(絶対パス),
  "cam": {"dist": 430, "yaw": 35, "height": 105, "fov": 40, "pitch": -4, "bone": 追う骨(省略可。指定すると骨から dist 離れて骨を見る), "dz": 10}, "size": "1280x720",
  "materials": [枠0の材質, 枠1の材質], "scale": 体の縮尺,
  "katana": {"mesh": 刀のパス, "mode": "two_hand" か "right_hand", "bones": {骨の名前の読み替え}, "grip_cm": 22, "rel": [x,y,z,pitch,yaw,roll]}（省略可）}
  two_hand   … 両手の位置から毎コマ置く（ゲームの ZankaCharacterSword.cpp と同じ式）。
  right_hand … 右手の骨に付ける。rel が無ければ、最初のコマの握りこぶしから位置を割り出し、done.json に書く。
命令はすぐ返り、撮影は毎フレームの呼び出しで進む。終わると out_dir/done.json を書く。並べるのは Tools/anim_sheet.py。"""
import json
import math
import os
import time

import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
P = json.load(open(os.path.join(PROJ, 'Evidence', 'params.json'), encoding='utf-8'))
eal = unreal.EditorAssetLibrary
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
MAP = P.get('map', '/Game/Zanka/Maps/AnimPreview')
OUT = P['out_dir']
os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT):
    if f.endswith('.png') or f == 'done.json':
        os.remove(os.path.join(OUT, f))


def ensure_map():
    if eal.does_asset_exist(MAP):
        les.load_level(MAP)
        return 'loaded'
    les.new_level(MAP)
    floor = eas.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
    floor.static_mesh_component.set_static_mesh(eal.load_asset('/Engine/BasicShapes/Plane'))
    floor.set_actor_scale3d(unreal.Vector(60, 60, 1))
    floor.set_actor_label('PreviewFloor')
    eas.spawn_actor_from_class(unreal.DirectionalLight, unreal.Vector(0, 0, 600), unreal.Rotator(pitch=-48, yaw=-140, roll=0))
    sky = eas.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0, 0, 700))
    sky.light_component.set_editor_property('real_time_capture', True)
    eas.spawn_actor_from_class(unreal.SkyAtmosphere, unreal.Vector(0, 0, 0))
    les.save_current_level()
    return 'created'


map_state = ensure_map()
unreal.ZankaSceneTools.set_perspective_viewport_realtime(True)
mesh = eal.load_asset(P['mesh'])
body = eas.spawn_actor_from_class(unreal.SkeletalMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(pitch=0, yaw=-90, roll=0))
body.set_actor_label('PreviewBody')
comp = body.skeletal_mesh_component
comp.set_skinned_asset_and_update(mesh)
comp.set_update_animation_in_editor(True)
for _i, _m in enumerate(P.get('materials', [])):      # 材質の差し替え（枠の順）
    comp.set_material(_i, eal.load_asset(_m))
if P.get('scale'):
    body.set_actor_scale3d(unreal.Vector(P['scale'], P['scale'], P['scale']))
held = None
K = P.get('katana')
ml = unreal.MathLibrary
BN = {'hand_l': 'hand_l', 'hand_r': 'hand_r', 'lowerarm_l': 'lowerarm_l', 'lowerarm_r': 'lowerarm_r', 'index': 'index_01_r', 'pinky': 'pinky_01_r',
      'middle': 'middle_01_r', 'middle_tip': 'middle_03_r'}
GRIP = {}
if K:
    BN.update(K.get('bones', {}))
    held = eas.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
    held.static_mesh_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    held.static_mesh_component.set_static_mesh(eal.load_asset(K['mesh']))
    held.set_actor_label('PreviewKatana')


FRONT = unreal.Vector(1, 0, 0)      # 体は +X を向けて立たせてある


def bone(name):
    return comp.get_socket_location(BN[name])


def unit(v):
    return ml.normal(v, 0.0001)


def place_two_hand():
    """刀の座標: +Y が柄頭側、刀身は -Y、峰は +Z。左手のひらの少し後ろを原点（柄頭）に、右手のひらへ向けて刀身を出す。"""
    palm = lambda h, a: bone(h) + unit(bone(h) - bone(a)) * 5.0
    left, right = palm('hand_l', 'lowerarm_l'), palm('hand_r', 'lowerarm_r')
    d = unit(right - left)
    t = min(1.0, max(0.0, (abs(d.z) - 0.6) / 0.25))
    ref = unit(unreal.Vector(0, 0, 1) * (1.0 - t) + FRONT * -t)
    spine = unit(ml.project_vector_on_to_plane(ref, d))
    held.set_actor_location_and_rotation(left - d * 3.0, ml.make_rot_from_yz(d * -1.0, spine), False, False)


def place_right_hand():
    """握りこぶしから割り出す: 刀身は小指の付け根→人差し指の付け根の向き、刃は手首→こぶしの向き。"""
    if K.get('rel'):
        r = K['rel']
        rel = unreal.Transform(unreal.Vector(r[0], r[1], r[2]), unreal.Rotator(pitch=r[3], yaw=r[4], roll=r[5]), unreal.Vector(1, 1, 1))
    else:
        b = unit(bone('index') - bone('pinky'))
        e = unit(ml.project_vector_on_to_plane(bone('middle') - bone('hand_r'), b))
        n = ml.cross_vector_vector(b, e)
        if ml.dot_vector_vector(n, bone('middle_tip') - bone('middle')) < 0:
            n = n * -1.0
        center = (bone('hand_r') + bone('middle')) * 0.5 + n * float(K.get('palm_cm', 3.0))
        world = unreal.Transform(center - b * float(K.get('grip_cm', 22.0)), ml.make_rot_from_yz(b * -1.0, e * -1.0), unreal.Vector(1, 1, 1))
        rel = ml.make_relative_transform(world, comp.get_socket_transform(BN['hand_r']))
    q = rel.rotation.rotator()
    GRIP['rel'] = [round(v, 3) for v in (rel.translation.x, rel.translation.y, rel.translation.z, q.pitch, q.yaw, q.roll)]
    held.attach_to_component(comp, BN['hand_r'], unreal.AttachmentRule.SNAP_TO_TARGET, unreal.AttachmentRule.SNAP_TO_TARGET,
                             unreal.AttachmentRule.KEEP_WORLD, False)
    held.set_actor_relative_location(rel.translation, False, False)
    held.set_actor_relative_rotation(q, False, False)


C = P.get('cam', {})
dist, yaw, height, fov, pitch = C.get('dist', 430.), C.get('yaw', 35.), C.get('height', 105.), C.get('fov', 40.), C.get('pitch', -4.)
loc = unreal.Vector(math.cos(math.radians(yaw)) * dist, math.sin(math.radians(yaw)) * dist, height)
unreal.ZankaSceneTools.set_perspective_viewport_camera(loc, unreal.Rotator(pitch=pitch, yaw=yaw + 180., roll=0), float(fov))

N = int(P.get('frames', 6))
jobs = []
for path in P['clips']:
    clip = eal.load_asset(path)
    if clip is None:
        continue
    length = clip.get_play_length()
    for i in range(N):
        t = length * i / max(1, N - 1) * 0.985
        jobs.append((clip, path.rsplit('/', 1)[-1], i, round(t, 3)))
S = {'i': 0, 'phase': 'pose', 'wait': 0, 'shots': [], 't0': time.time(), 'file': None, 'deadline': 0.}
SIZE = P.get('size', '1280x720')


def finish(note):
    unreal.unregister_slate_post_tick_callback(S['handle'])
    try:
        if held:
            eas.destroy_actor(held)
        eas.destroy_actor(body)
    except Exception:
        pass
    json.dump({'note': note, 'shots': S['shots'], 'seconds': round(time.time() - S['t0'], 1), 'map': map_state, 'grip': GRIP},
              open(os.path.join(OUT, 'done.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


def tick(delta):
    try:
        if S['i'] >= len(jobs):
            finish('ok')
            return
        clip, name, k, t = jobs[S['i']]
        if S['phase'] == 'pose':
            # エディタの世界では、再生の関数では姿勢が変わらない。詳細パネルと同じ「この動きの、この時刻」を性質として入れる。
            data = unreal.SingleAnimationPlayData()
            data.set_editor_property('anim_to_play', clip)
            data.set_editor_property('saved_position', t)
            data.set_editor_property('saved_playing', False)
            data.set_editor_property('saved_looping', False)
            comp.set_editor_property('animation_mode', unreal.AnimationMode.ANIMATION_SINGLE_NODE)
            comp.set_editor_property('animation_data', data)
            S['phase'], S['wait'] = 'settle', -int(P.get('warmup_ticks', 90)) if S['i'] == 0 else 0
        elif S['phase'] == 'settle':
            S['wait'] += 1
            if K and S['wait'] == int(P.get('settle_ticks', 6)) - 3:
                if K.get('mode') == 'two_hand':
                    place_two_hand()
                elif not GRIP:
                    place_right_hand()
            if C.get('bone') and S['wait'] == int(P.get('settle_ticks', 6)) - 2:      # 寄りの画: 骨を追って、その骨を見る
                at = comp.get_socket_location(C['bone'])
                eye = at + unreal.Vector(math.cos(math.radians(yaw)) * dist, math.sin(math.radians(yaw)) * dist, C.get('dz', 10.))
                unreal.ZankaSceneTools.set_perspective_viewport_camera(eye, ml.find_look_at_rotation(eye, at), float(fov))
            if S['wait'] >= int(P.get('settle_ticks', 6)):
                S['file'] = os.path.join(OUT, '%s__%02d.png' % (name, k))
                unreal.SystemLibrary.execute_console_command(None, 'HighResShot %s filename="%s"' % (SIZE, S['file']))
                S['phase'], S['deadline'] = 'shot', time.time() + 20.
        elif S['phase'] == 'shot':
            if os.path.exists(S['file']) and os.path.getsize(S['file']) > 20000:
                S['shots'].append({'clip': name, 'k': k, 't': t, 'file': os.path.basename(S['file'])})
                S['i'] += 1
                S['phase'] = 'pose'
            elif time.time() > S['deadline']:
                S['shots'].append({'clip': name, 'k': k, 't': t, 'file': None})
                S['i'] += 1
                S['phase'] = 'pose'
    except Exception as exc:
        finish('error: %r' % (exc,))


S['handle'] = unreal.register_slate_post_tick_callback(tick)
RESULT = {'started': True, 'jobs': len(jobs), 'map': map_state, 'out': OUT}
