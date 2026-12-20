"""草・羊歯・低木の置き場所を、地表の層マスクから決める（撮影用の確実な置き方）。
地形の Landscape Grass が編集画面で組み上がらないことがあるため、静止画に写る範囲だけ階層インスタンスで撒く。
出力: Evidence/scatter_plants.json {"zones":[...], "variants": {"<id>:<文字>": [[北cm, 東cm, 向き度, 倍率], ...]}}
使い方: python3 Tools/scatter_plants.py  （乱数は固定。何度流しても同じ）"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT / 'Generated' / 'kamakura-escape'
scene = json.loads((GEN / 'scene.json').read_text(encoding='utf-8'))
sp = scene['world']['landscape']['spacing_m']
org = scene['world']['landscape']['origin_m']
M = {c['name']: np.asarray(Image.open(GEN / c['mask']).convert('L')).astype(np.float32) / 255.0 for c in scene['surface_classes']}

ZONES = [  # 名前, 東m, 北m, 半径m
    ('pass', -110.0, 142.0, 62.0),
    ('jochiji', -92.0, 0.0, 46.0),
]
# 撒く種類: 層, 1 m² あたりの本数（層の重み倍）, 倍率の範囲（分割メッシュは 1/100 の大きさなので ×100 は撮影側で掛ける）
RULES = [
    ('grass', 'grass_medium_01:b', 0.80, (1.6, 2.8)),
    ('grass', 'grass_medium_01:e', 0.80, (1.5, 2.6)),
    ('grass', 'grass_medium_01:j', 0.60, (1.4, 2.4)),
    ('grass', 'grass_medium_02:d', 0.55, (1.0, 1.8)),
    ('grass', 'grass_medium_02:e', 0.40, (0.9, 1.6)),
    ('grass', 'fern_02:a', 0.015, (0.9, 1.5)),
    ('forest', 'grass_medium_02:c', 0.45, (1.0, 1.8)),
    ('forest', 'grass_medium_01:e', 0.35, (1.4, 2.4)),
    ('forest', 'fern_02:b', 0.040, (0.9, 1.5)),
    ('forest', 'fern_02:c', 0.040, (0.9, 1.5)),
    ('forest', 'shrub_04:a', 0.018, (1.2, 2.2)),
    ('forest', 'shrub_04:b', 0.018, (1.2, 2.2)),
]
# 家・寺の中には撒かない（半径 m）
keep_out = [(h['east'], h['north'], 6.5) for h in scene.get('houses', [])]
for f in scene.get('facilities', []):
    if f.get('facility') == 'jochiji':
        keep_out.append((f['east'], f['north'], 13.0 if f.get('part') == 'hall' else 8.0))
KO = np.array(keep_out, dtype=np.float32) if keep_out else np.zeros((0, 3), np.float32)

rng = np.random.default_rng(1333)
out = {}
for zname, ze, zn, zr in ZONES:
    n_cells = int(zr)  # 1 m 格子
    es, ns = np.meshgrid(np.arange(-n_cells, n_cells + 1), np.arange(-n_cells, n_cells + 1), indexing='ij')
    es = (es + ze).ravel().astype(np.float32); ns = (ns + zn).ravel().astype(np.float32)
    inside = (es - ze) ** 2 + (ns - zn) ** 2 <= zr ** 2
    es, ns = es[inside], ns[inside]
    if len(KO):
        d2 = (es[:, None] - KO[None, :, 0]) ** 2 + (ns[:, None] - KO[None, :, 1]) ** 2
        free = (d2 > (KO[None, :, 2] ** 2)).all(axis=1)
        es, ns = es[free], ns[free]
    row = np.clip(np.round((es - org['east']) / sp).astype(int), 0, 1008)
    col = np.clip(np.round((ns - org['north']) / sp).astype(int), 0, 1008)
    # 草むらの濃淡: 緩やかな波を2つ重ねて、密に茂る所と疎な所を作る（等間隔に見えないように）
    n1 = 0.5 + 0.5 * np.sin(0.13 * es + 1.7) * np.sin(0.11 * ns + 0.4)
    n2 = 0.5 + 0.5 * np.sin(0.37 * es + 0.9 * np.sin(0.21 * ns)) * np.cos(0.29 * ns + 2.1)
    patch = np.clip(0.2 + 1.7 * (0.6 * n1 + 0.4 * n2), 0.1, 2.0).astype(np.float32)
    for layer, key, rate, (smin, smax) in RULES:
        w = M[layer][row, col]
        lam = rate * w * (patch if key.startswith('grass_medium') else 1.0) * (1.8 if key.startswith('grass_medium') else 1.0)
        cnt = rng.poisson(lam)
        idx = np.repeat(np.arange(len(es)), cnt)
        if not len(idx):
            continue
        e = es[idx] + rng.uniform(-0.5, 0.5, len(idx))
        n = ns[idx] + rng.uniform(-0.5, 0.5, len(idx))
        yaw = rng.uniform(0, 360, len(idx))
        sc = rng.uniform(smin, smax, len(idx))
        arr = np.stack([n * 100.0, e * 100.0, yaw, sc], axis=1).round(2).tolist()
        out.setdefault(key, []).extend(arr)
Path(ROOT / 'Evidence' / 'scatter_plants.json').write_text(json.dumps({'zones': ZONES, 'variants': out}), encoding='utf-8')
print({k: len(v) for k, v in out.items()}, 'total', sum(len(v) for v in out.values()))
