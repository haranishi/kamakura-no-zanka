"""骨の位置を、動きの 1/60 秒ごとに書き出す（資産だけを読む。地図も画面も触らない）。足の固定の条件を、ゲームを起動せずに決めるために使う。
params: {"clips": [資産のパス, …], "bones": ["foot_l", "ball_l", …], "out": 出力(絶対パス。省略で Evidence/tmp/feet.json)}
出力は 動き → bones → 骨 → [[x, y, z], …]（体の座標 cm。+Y が前、+Z が上）。"""
import json
import os

import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
P = json.load(open(os.path.join(PROJ, 'Evidence', 'params.json'), encoding='utf-8'))
al, ml = unreal.AnimationLibrary, unreal.MathLibrary
STEP = 1.0 / 60.0


def comp(anim, path, t):
    tr = None
    for b in path:
        loc = al.get_bone_pose_for_time(anim, b, t, False)
        tr = loc if tr is None else ml.compose_transforms(tr, loc)
    return tr


out = {}
for clip in P['clips']:
    anim = unreal.load_asset(clip)
    if not anim:
        out[clip] = {'error': 'missing'}
        continue
    n = int(round(anim.get_play_length() / STEP)) + 1
    rec = {'seconds': anim.get_play_length(), 'bones': {}}
    for bone in P['bones']:
        path = al.find_bone_path_to_root(anim, bone)
        pts = []
        for i in range(n):
            tr = comp(anim, path, min(anim.get_play_length(), i * STEP))
            v = tr.translation
            pts.append([round(v.x, 3), round(v.y, 3), round(v.z, 3)])
        rec['bones'][bone] = pts
    out[clip] = rec
target = P.get('out') or os.path.join(PROJ, 'Evidence', 'tmp', 'feet.json')
os.makedirs(os.path.dirname(target), exist_ok=True)
json.dump(out, open(target, 'w', encoding='utf-8'))
RESULT = {'clips': len(out), 'out': target}
print('ZANKA_PY_DONE', RESULT)
