# retarget_fidelity.py — 写し替えの出来を数字で測る。元の BVH（CMU）と、主人公に当てた動き（FBX）を同じ体の座標で比べる。
#
# 何を：手・足・肘・膝の位置を「体の向きに合わせた座標（前・右・上）」で出し、肩（手の場合）か股関節（足の場合）からの
#       ずれを腕・脚の長さで割った形で比べる。主人公の体の大きさに直した cm の誤差で報告する。
#       位相（周期のどこから始まるか）は、誤差が最小になる位置を自動で探す。
#       「手が体の中心線を越える深さ」も出す（走りで両手が胸に巻き付く不具合を見つけるため）。
# 実行：Blender --background --factory-startup --python tools/blender/retarget_fidelity.py -- \
#         <SK_hero.fbx> <動き.fbx> <元.bvh> <BVHの開始コマ(0始まり)> <BVHの終了コマ> [--scale 0.056444] [--json 出力.json] [--samples 64]
# 出力：標準出力に日本語の要約、--json があれば全数値。終了コードは 0（測れた）／1（取り込めない）。
# 前提：Blender 5 系（Action はスロット付き）。体の座標＝前は「骨盤の左右の線」に直角な水平方向。

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
opts = {'--scale': 0.056444, '--json': None, '--samples': 64}
pos = []
i = 0
while i < len(argv):
    if argv[i] in opts:
        opts[argv[i]] = type(opts[argv[i]] if opts[argv[i]] is not None else '')(argv[i + 1])
        i += 2
    else:
        pos.append(argv[i]); i += 1
hero_fbx, clip_fbx, bvh_path = Path(pos[0]), Path(pos[1]), Path(pos[2])
bvh_a, bvh_b = int(pos[3]), int(pos[4])
NS = int(opts['--samples'])

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def fcurves_of(act):
    out = []
    for layer in act.layers:
        for strip in layer.strips:
            for bag in getattr(strip, 'channelbags', []):
                out.extend(bag.fcurves)
    return out


# ── 主人公（メッシュと骨）
bpy.ops.import_scene.fbx(filepath=str(hero_fbx))
hero = next(o for o in scene.objects if o.type == 'ARMATURE')
hero.animation_data_create()
BASE = (hero.location.copy(), hero.rotation_euler.copy(), hero.scale.copy())

# ── 主人公に当てる動き
before_act = set(bpy.data.actions.keys()); before_obj = set(bpy.data.objects.keys())
bpy.ops.import_scene.fbx(filepath=str(clip_fbx))
new_act = [bpy.data.actions[k] for k in bpy.data.actions.keys() if k not in before_act]
for k in [k for k in bpy.data.objects.keys() if k not in before_obj]:
    bpy.data.objects.remove(bpy.data.objects[k], do_unlink=True)
if not new_act:
    print('取り込めない: 動きが見つからない'); sys.exit(1)
act_h = max(new_act, key=lambda a: a.frame_range[1] - a.frame_range[0])
for layer in act_h.layers:
    for strip in layer.strips:
        for bag in getattr(strip, 'channelbags', []):
            for fc in [f for f in bag.fcurves if not f.data_path.startswith('pose.bones')]:
                bag.fcurves.remove(fc)
hero.animation_data.action = act_h
if len(act_h.slots):
    hero.animation_data.action_slot = act_h.slots[0]
h0, h1 = act_h.frame_range

# ── 元の BVH
before_obj = set(bpy.data.objects.keys())
bpy.ops.import_anim.bvh(filepath=str(bvh_path), global_scale=float(opts['--scale']), axis_forward='-Z', axis_up='Y',
                        use_fps_scale=False, update_scene_fps=False, update_scene_duration=False, rotate_mode='NATIVE')
src = [bpy.data.objects[k] for k in bpy.data.objects.keys() if k not in before_obj and bpy.data.objects[k].type == 'ARMATURE'][0]
hero.location, hero.rotation_euler, hero.scale = BASE

SIDES = {'L': 'Left', 'R': 'Right'}


def P(arm, name):
    return arm.matrix_world @ arm.pose.bones[name].head


def set_frames(hero_frame, src_frame):
    """二つの骨に別のコマ番号を当てて評価する（骨ごとに別の動きなので、片方ずつ動かして値を読む）。"""
    scene.frame_set(int(math.floor(hero_frame)), subframe=hero_frame - math.floor(hero_frame))
    hero_pos = {n: P(hero, n).copy() for n in NAMES}
    scene.frame_set(int(math.floor(src_frame)), subframe=src_frame - math.floor(src_frame))
    src_pos = {n: P(src, n).copy() for n in NAMES}
    return hero_pos, src_pos


NAMES = ['Hips', 'Head'] + [s + b for s in ('Left', 'Right') for b in ('UpLeg', 'Leg', 'Foot', 'ToeBase', 'Arm', 'ForeArm', 'Hand')]


def body_axes(p):
    up = Vector((0, 0, 1))
    right = p['RightUpLeg'] - p['LeftUpLeg']
    right.z = 0
    right = right.normalized() if right.length > 1e-6 else Vector((1, 0, 0))
    forward = up.cross(right).normalized()
    return forward, right, up


def coords(p, a, b, lengths):
    """a から b へのベクトルを（前・右・上）に分け、長さで割る。"""
    f, r, u = body_axes(p)
    d = p[b] - p[a]
    return Vector((d.dot(f), d.dot(r), d.dot(u))) / lengths


def seg_len(p, names):
    return sum((p[names[k + 1]] - p[names[k]]).length for k in range(len(names) - 1))


# 最初のコマで腕・脚の長さを決める
hp0, sp0 = set_frames(h0, 1 + bvh_a)
ARM = {s: ((hp0, seg_len(hp0, [S + 'Arm', S + 'ForeArm', S + 'Hand']))) for s, S in SIDES.items()}
LEN = {}
for tag, p in (('hero', hp0), ('src', sp0)):
    LEN[tag] = {}
    for s, S in SIDES.items():
        LEN[tag]['arm' + s] = seg_len(p, [S + 'Arm', S + 'ForeArm', S + 'Hand'])
        LEN[tag]['leg' + s] = seg_len(p, [S + 'UpLeg', S + 'Leg', S + 'Foot'])

EFFECTORS = []
for s, S in SIDES.items():
    EFFECTORS += [('hand' + s, S + 'Arm', S + 'Hand', 'arm' + s), ('elbow' + s, S + 'Arm', S + 'ForeArm', 'arm' + s),
                  ('foot' + s, S + 'UpLeg', S + 'Foot', 'leg' + s), ('knee' + s, S + 'UpLeg', S + 'Leg', 'leg' + s)]

# 各サンプルの座標を先に全部取る（位相を探すときに使い回す）
src_c, hero_c = [], []
for k in range(NS):
    u = k / NS
    hp, sp = set_frames(h0 + u * (h1 - h0), 1 + bvh_a + u * (bvh_b - bvh_a))
    src_c.append({e[0]: coords(sp, e[1], e[2], LEN['src'][e[3]]) for e in EFFECTORS})
    hero_c.append({e[0]: coords(hp, e[1], e[2], LEN['hero'][e[3]]) for e in EFFECTORS})
    # 肩と骨盤のねじれ（歩き・走りの逆回し）
    for tag, p, store in (('src', sp, src_c), ('hero', hp, hero_c)):
        f, r, up = body_axes(p)
        sh = p['RightArm'] - p['LeftArm']; sh.z = 0
        store[-1]['_shoulder_yaw_deg'] = math.degrees(math.atan2(sh.dot(f), sh.dot(r)))
        store[-1]['_hips_height_per_leg'] = (p['Hips'].z - min(p['LeftFoot'].z, p['RightFoot'].z)) / LEN[tag]['legL']


def err_cm(shift):
    """位相をずらしたときの、効果点ごとの誤差（cm）。"""
    out = {e[0]: [] for e in EFFECTORS}
    for k in range(NS):
        j = (k + shift) % NS
        for e in EFFECTORS:
            d = (hero_c[j][e[0]] - src_c[k][e[0]]).length * LEN['hero'][e[3]] * 100.0
            out[e[0]].append(d)
    return out


best = None
for shift in range(NS):
    errs = err_cm(shift)
    score = sum(sum(errs[n]) / NS for n in errs if n.startswith(('hand', 'foot')))
    if best is None or score < best[0]:
        best = (score, shift, errs)
_, shift, errs = best

report = {'hero_clip': clip_fbx.name, 'bvh': bvh_path.name, 'window': [bvh_a, bvh_b], 'phase_shift_fraction': shift / NS,
          'arm_len_m': {'hero': round(LEN['hero']['armL'], 4), 'src': round(LEN['src']['armL'], 4)},
          'leg_len_m': {'hero': round(LEN['hero']['legL'], 4), 'src': round(LEN['src']['legL'], 4)}, 'effectors': {}}
for e in EFFECTORS:
    n = e[0]
    report['effectors'][n] = {'mean_cm': round(sum(errs[n]) / NS, 2), 'max_cm': round(max(errs[n]), 2)}

# 手が体の中心線へ入り込む深さ（肩の幅に対する、右・左の座標の最小）。元と比べる。
def cross_depth(store, shiftn=0):
    # 左手は「右（−）側」が体の内側。左手の右座標（r）の最大値が大きいほど体を越えている。
    left = max(store[(k + shiftn) % NS]['handL'].y for k in range(NS))
    right = -min(store[(k + shiftn) % NS]['handR'].y for k in range(NS))
    return round(max(left, right), 3)


report['hand_midline_cross_armlen'] = {'src': cross_depth(src_c), 'hero': cross_depth(hero_c, shift)}
sy_s = [c['_shoulder_yaw_deg'] for c in src_c]; sy_h = [hero_c[(k + shift) % NS]['_shoulder_yaw_deg'] for k in range(NS)]
report['shoulder_line_yaw_range_deg'] = {'src': round(max(sy_s) - min(sy_s), 1), 'hero': round(max(sy_h) - min(sy_h), 1)}
hp_s = [c['_hips_height_per_leg'] for c in src_c]; hp_h = [c['_hips_height_per_leg'] for c in hero_c]
report['hips_height_over_leg'] = {'src': [round(min(hp_s), 3), round(max(hp_s), 3)], 'hero': [round(min(hp_h), 3), round(max(hp_h), 3)]}

print('[fidelity] %s ← %s %s 位相ずれ=%.3f' % (clip_fbx.name, bvh_path.name, [bvh_a, bvh_b], shift / NS))
for e in EFFECTORS:
    r = report['effectors'][e[0]]
    print('[fidelity]  %-7s 平均 %5.2f cm  最大 %5.2f cm' % (e[0], r['mean_cm'], r['max_cm']))
print('[fidelity]  手が体の中心線を越える深さ（腕の長さ比） 元 %.3f / 主人公 %.3f' % (report['hand_midline_cross_armlen']['src'], report['hand_midline_cross_armlen']['hero']))
print('[fidelity]  肩の線のひねり幅 元 %.1f° / 主人公 %.1f°' % (report['shoulder_line_yaw_range_deg']['src'], report['shoulder_line_yaw_range_deg']['hero']))
if opts['--json']:
    Path(opts['--json']).parent.mkdir(parents=True, exist_ok=True)
    Path(opts['--json']).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
print('FIDELITY_DONE')
