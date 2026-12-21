"""当たり判定の確認用の点を書き出す（zanka.collide.test が読む）。標準ライブラリだけ。
道に近い木 24 本・道に近い家 6 軒・寺の建物を選ぶ。出力: Unreal/Evidence/collide_probes.json
使い方: python3 -I Unreal/Scripts/make_collide_probes.py
"""
import json
import math
import os

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
scene = json.load(open(os.path.join(ROOT, 'Generated', 'kamakura-escape', 'scene.json'), encoding='utf-8'))
pts = [(r[0], r[1]) for r in scene['route']]


def dist(e, n):
    best = 1e18
    for i in range(len(pts) - 1):
        (ax, ay), (bx, by) = pts[i], pts[i + 1]
        dx, dy = bx - ax, by - ay
        ll = dx * dx + dy * dy
        t = 0.0 if ll == 0 else max(0.0, min(1.0, ((e - ax) * dx + (n - ay) * dy) / ll))
        best = min(best, math.hypot(e - (ax + t * dx), n - (ay + t * dy)))
    return best


def probe(name, tag, e, n, up):
    return {'name': name, 'tag': tag, 'x': round(n * 100.0, 1), 'y': round(e * 100.0, 1), 'z': round(up * 100.0, 1)}


out = []
trees = sorted(scene['trees'], key=lambda t: dist(t['east'], t['north']))[:24]
out += [probe('tree_%s' % t['id'], 'Zanka:collision', t['east'], t['north'], t['up']) for t in trees]
houses = sorted(scene['houses'], key=lambda h: dist(h['east'], h['north']))[:6]
out += [probe('house_%d_%s' % (i, h['house_type']), 'Zanka:houses', h['east'], h['north'], h['up']) for i, h in enumerate(houses)]
for f in scene['facilities']:
    if f['node'].startswith('jochiji:'):
        out.append(probe('temple_%s' % f['part'], 'Zanka:temple', f['east'], f['north'], f['up']))
dst = os.path.join(ROOT, 'Evidence', 'collide_probes.json')
json.dump({'probes': out}, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(out), 'probes ->', dst)
