"""動きの数字を測る（資産だけを読む。地図は触らない）: 長さ・根の骨の移動・右手と刀の切先の速さ。
params.json: {"dirs": ["/Game/Zanka/Anim/Manny/UAL1", …], "grip": [x,y,z,pitch,yaw,roll]（右手の骨から見た刀の位置。省略で既定）, "out": 出力(絶対パス)}
出力の1本ぶん: seconds / root_end_cm（終わりの根の位置。体の座標で +Y が前）/ root_path（0.1 秒ごとの前進 cm）/
  tip_peak_s・tip_peak_cm_s（切先が最も速い時刻と速さ）/ active_s（切先が最高速の半分を超えている区間）/ reach_fwd_cm（切先が根より前へ出る最大）。
ue_py.sh か命令箱で流す。体の座標は、メッシュの +Y が前。"""
import json
import os

import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
P = json.load(open(os.path.join(PROJ, 'Evidence', 'params.json'), encoding='utf-8'))
al, ml = unreal.AnimationLibrary, unreal.MathLibrary
reg = unreal.AssetRegistryHelpers.get_asset_registry()
g = P.get('grip', [-0.851, 5.176, -21.027, -6.026, -84.075, 78.334])
GRIP = unreal.Transform(unreal.Vector(g[0], g[1], g[2]), unreal.Rotator(pitch=g[3], yaw=g[4], roll=g[5]), unreal.Vector(1, 1, 1))
TIP, STEP = unreal.Vector(0, -100, 6), 1.0 / 30.0


def comp(anim, path, t):
    tr = None
    for b in path:                                  # 骨 → 親 → … → 根 の順に掛ける
        loc = al.get_bone_pose_for_time(anim, b, t, False)
        tr = loc if tr is None else ml.compose_transforms(tr, loc)
    return tr


def measure(anim):
    n = max(2, int(round(anim.get_play_length() / STEP)) + 1)
    path = al.find_bone_path_to_root(anim, 'hand_r')
    tips, roots = [], []
    for i in range(n):
        t = min(anim.get_play_length(), i * STEP)
        hand = comp(anim, path, t)
        tips.append(ml.transform_location(ml.compose_transforms(GRIP, hand), TIP))
        roots.append(al.get_bone_pose_for_time(anim, 'root', t, False).translation)
    speed = [0.0] + [(tips[i] - tips[i - 1]).length() / STEP for i in range(1, n)]
    peak = max(range(n), key=lambda i: speed[i])
    hot = [i for i in range(n) if speed[i] >= speed[peak] * 0.5]
    lo = hi = peak
    while lo - 1 in hot:
        lo -= 1
    while hi + 1 in hot:
        hi += 1
    r0 = roots[0]
    return {'seconds': round(anim.get_play_length(), 3),
            'root_end_cm': [round(v, 1) for v in (roots[-1].x - r0.x, roots[-1].y - r0.y, roots[-1].z - r0.z)],
            'root_path': [round(roots[min(n - 1, int(round(k * 0.1 / STEP)))].y - r0.y, 1) for k in range(int(anim.get_play_length() / 0.1) + 1)],
            'tip_peak_s': round(peak * STEP, 3), 'tip_peak_cm_s': round(speed[peak]),
            'active_s': [round(lo * STEP, 3), round(hi * STEP, 3)],
            'reach_fwd_cm': round(max(tips[i].y - roots[i].y for i in range(n)), 1),
            'tip_high_cm': round(max(v.z for v in tips), 1), 'tip_low_cm': round(min(v.z for v in tips), 1)}


out = {}
for d in P['dirs']:
    for ad in sorted(reg.get_assets_by_path(d, recursive=False), key=lambda a: str(a.asset_name)):
        if str(ad.asset_class_path.asset_name) != 'AnimSequence':
            continue
        try:
            out['%s/%s' % (d, ad.asset_name)] = measure(ad.get_asset())
        except Exception as exc:
            out['%s/%s' % (d, ad.asset_name)] = {'error': repr(exc)[:200]}
target = P.get('out') or os.path.join(PROJ, 'Evidence', 'tmp', 'clip_metrics.json')
os.makedirs(os.path.dirname(target), exist_ok=True)
json.dump(out, open(target, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
RESULT = {'clips': len(out), 'errors': sum(1 for v in out.values() if 'error' in v), 'out': target}
print('ZANKA_PY_DONE', RESULT)
