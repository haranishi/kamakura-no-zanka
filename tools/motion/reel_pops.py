#!/usr/bin/env python3
"""動きの「飛び」を探す。zanka.rec の記録（ZANKA_REC_TRACE）から、体の点ごとに 1 コマの動きの変化（2 階差分）を出し、
大きなものを時刻つきで並べる。ぬるっとした動きは、この値が小さく途切れない。

使い方: reel_pops.py <story_ログ> [--top 12] [--from 秒] [--to 秒] [--points head,lh,rh,hips,lf,rf]
"""
import argparse
import math
import re

POINTS = ('hips', 'head', 'lh', 'rh', 'lf', 'rf')
PATTERN = re.compile(r'ZANKA_REC_TRACE t=([\d.]+) dt=([\d.]+) cap=\d+ p=(\S+) v=(\S+) yaw=(\S+) hips=(\S+) head=(\S+) lh=(\S+) rh=(\S+) lf=(\S+) rf=(\S+)')


def vec(text):
    return [float(x) for x in text.split(',')]


def load(path):
    rows = []
    for line in open(path, errors='replace'):
        m = PATTERN.search(line)
        if not m:
            continue
        rows.append({'t': float(m[1]), 'dt': float(m[2]), 'p': vec(m[3]), 'v': vec(m[4]), 'yaw': float(m[5]),
                     'hips': vec(m[6]), 'head': vec(m[7]), 'lh': vec(m[8]), 'rh': vec(m[9]), 'lf': vec(m[10]), 'rf': vec(m[11])})
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('log')
    ap.add_argument('--top', type=int, default=12)
    ap.add_argument('--from', dest='t0', type=float, default=0.0)
    ap.add_argument('--to', dest='t1', type=float, default=1e9)
    ap.add_argument('--points', default='head,lh,rh,hips')
    args = ap.parse_args()
    rows = load(args.log)
    names = [n for n in args.points.split(',') if n in POINTS]
    out = []
    for name in names:
        for i in range(1, len(rows) - 1):
            r = rows[i]
            if not (args.t0 <= r['t'] <= args.t1):
                continue
            a, b, c = rows[i - 1][name], r[name], rows[i + 1][name]
            if name in ('lf', 'rf'):
                # 足は世界の座標。体の移動を引いて、体に対する動きにする。
                pa, pb, pc = rows[i - 1]['p'], r['p'], rows[i + 1]['p']
                a = [a[k] - pa[k] for k in range(3)]
                b = [b[k] - pb[k] for k in range(3)]
                c = [c[k] - pc[k] for k in range(3)]
            dt = max(r['dt'], 1e-4)
            acc = [(a[k] - 2 * b[k] + c[k]) / (dt * dt) for k in range(3)]
            out.append((math.sqrt(sum(x * x for x in acc)), r['t'], name, math.sqrt(sum((b[k] - a[k]) ** 2 for k in range(3))) / dt))
    out.sort(reverse=True)
    print('点 / 時刻 / 加速度(cm/s²) / そのときの速さ(cm/s)')
    for acc, t, name, sp in out[:args.top]:
        print('%-5s t=%6.3f  acc=%9.0f  speed=%7.1f' % (name, t, acc, sp))
    # 点ごとの中央値と上位 1%
    for name in names:
        vals = sorted(a for a, _, n, _ in out if n == name)
        if vals:
            print('%-5s 中央値 %8.0f  99%% %8.0f  最大 %8.0f' % (name, vals[len(vals) // 2], vals[int(len(vals) * .99)], vals[-1]))


if __name__ == '__main__':
    main()
