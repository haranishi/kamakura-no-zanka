"""scene.json の経路（峠 → 浄智寺前）を、歩く測定用の JSON（UE の cm）へ書き出す。

scene.json の route は [東, 北, 上, 幅] の m。UE は X=北、Y=東、Z=上の cm。
出力（Unreal/Generated/kamakura-escape/）:
  route_down_cm.json  開始点（spawn の route_index）から終点（浄智寺前）まで。{"points":[{x,y,z}],"start_yaw_deg":…}
  route_back_cm.json  終点から、出口の印（峠のさらに先・route の 0 番）まで戻る向き。出口は出発点より先にある。
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'Generated' / 'kamakura-escape'
scene = json.loads((OUT / 'scene.json').read_text())

route = scene['route']
spawn_idx = next(s['route_index'] for s in scene['sites'] if s['id'] == 'spawn')


def to_cm(p):
    east, north, up = p[0], p[1], p[2]
    return {'x': round(north * 100, 1), 'y': round(east * 100, 1), 'z': round(up * 100, 1)}


def yaw_of(a, b):
    return round(math.degrees(math.atan2(b['y'] - a['y'], b['x'] - a['x'])), 2)


down = [to_cm(p) for p in route[spawn_idx:]]
back = list(reversed([to_cm(p) for p in route]))   # route[0] が出口の印。出発点を通り越して出口まで。
for name, pts in (('route_down_cm.json', down), ('route_back_cm.json', back)):
    length = sum(math.hypot(b['x'] - a['x'], b['y'] - a['y']) for a, b in zip(pts, pts[1:])) / 100
    doc = {'points': pts, 'start_yaw_deg': yaw_of(pts[0], pts[1]), 'length_m': round(length, 1),
           'source': 'scene.json route[%d:]' % spawn_idx if name.startswith('route_down') else 'reverse of scene.json route (ends at the exit marker)'}
    (OUT / name).write_text(json.dumps(doc, ensure_ascii=False))
    print(name, len(pts), 'points', doc['length_m'], 'm  yaw', doc['start_yaw_deg'], 'start', pts[0])
