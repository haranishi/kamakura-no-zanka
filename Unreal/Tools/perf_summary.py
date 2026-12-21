"""perf_matrix.sh の生の記録（名前・回・命令・プローブ JSON・CSV 要約）から、候補ごとの表を作る（標準ライブラリだけ）。
使い方: python3 -I perf_summary.py <記録> <期待の幅> <期待の高さ>
解像度が期待と違う回は表から外し、外した旨を書く。中央値は回をまたいだ値。"""
import json
import statistics
import sys

raw, want_w, want_h = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
rows = {}
order = []
bad = []
for line in open(raw, encoding='utf-8'):
    name, rnd, cmds, path, csv_sum = line.rstrip('\n').split('\t', 4)
    if name not in rows:
        rows[name] = {'cmds': cmds, 'runs': []}
        order.append(name)
    try:
        p = json.load(open(path))
        c = json.loads(csv_sum)
    except Exception as e:  # 起動に失敗した回など
        bad.append(f'{name} 回{rnd}: 読めない（{type(e).__name__}）')
        continue
    if (p.get('width'), p.get('height')) != (want_w, want_h):
        bad.append(f"{name} 回{rnd}: 解像度ちがい {p.get('width')}x{p.get('height')}（外す）")
        continue
    rows[name]['runs'].append({'fps': p['avg_fps'], 'p50': p['p50_ms'], 'p95': p['p95_ms'], 'gpu': c.get('GPUTime', {}).get('avg', 0.0)})

def med(runs, key):
    return statistics.median(r[key] for r in runs)

print(f"{'候補':<16}{'回':>3}{'fps':>7}{'p50ms':>8}{'p95ms':>8}{'GPUms':>8}   fps の幅")
for name in order:
    runs = rows[name]['runs']
    if not runs:
        print(f'{name:<16}{0:>3}   （有効な回なし）')
        continue
    fps = [r['fps'] for r in runs]
    print(f"{name:<16}{len(runs):>3}{med(runs, 'fps'):>7.1f}{med(runs, 'p50'):>8.1f}{med(runs, 'p95'):>8.1f}{med(runs, 'gpu'):>8.1f}   {min(fps):.1f}〜{max(fps):.1f}")
for b in bad:
    print('注意:', b)
