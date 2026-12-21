"""CSV プロファイラの出力（Saved/Profiling/CSV/*.csv）から、フレーム・ゲーム・描画・GPU の各時間を要約する（標準ライブラリだけ）。
使い方: python3 -I Tools/csv_summary.py [CSV のパス=最新] [最初に捨てる秒=3]
出力: 1 行の JSON（平均・中央値・95%点、ms）。シェーダーの準備などで遅い最初の数秒は捨てる。"""
import csv
import glob
import json
import os
import statistics
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'Zanka', 'Saved', 'Profiling', 'CSV')
path = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] != '-' else sorted(glob.glob(os.path.join(ROOT, '*.csv')), key=os.path.getmtime)[-1]
skip = float(sys.argv[2]) if len(sys.argv) > 2 else 3.0
raw = list(csv.reader(open(path, encoding='utf-8', errors='replace')))
hdr = raw[0]
need = ('FrameTime', 'GameThreadTime', 'RenderThreadTime', 'GPUTime')
idx = {n: hdr.index(n) for n in need if n in hdr}
rows = [r for r in raw[1:] if len(r) >= len(hdr) and r[idx['FrameTime']].replace('.', '', 1).isdigit()]
# 最初の skip 秒ぶんのフレームを捨てる
t = 0.0
kept = []
for r in rows:
    ft = float(r[idx['FrameTime']])
    t += ft / 1000.0
    if t >= skip:
        kept.append(r)
out = {'file': os.path.basename(path), 'frames': len(kept)}
for n, i in idx.items():
    v = sorted(float(r[i]) for r in kept)
    if v:
        out[n] = {'avg': round(statistics.mean(v), 2), 'p50': round(v[len(v) // 2], 2), 'p95': round(v[int(len(v) * .95)], 2)}
if 'FrameTime' in out:
    out['fps_avg'] = round(1000.0 / out['FrameTime']['avg'], 1)
print(json.dumps(out, ensure_ascii=False))
