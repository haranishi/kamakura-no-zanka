# 動きの通し動画のログ（ZANKA_REC_TRACE）を読み、速さ・向き・腰の高さ・足の動きを時系列で出す。
# 使い方: python3 reel_trace.py <story_ラベル.log> [--every 0.5] [--from 秒 --to 秒]
import re, sys, math, argparse
ap = argparse.ArgumentParser(); ap.add_argument('log'); ap.add_argument('--every', type=float, default=0.5)
ap.add_argument('--frm', type=float, default=0); ap.add_argument('--to', type=float, default=1e9); ap.add_argument('--csv')
a = ap.parse_args()
num = r'(-?[\d.]+)'
pat = re.compile(r'ZANKA_REC_TRACE t=' + num + r' dt=' + num + r' cap=(\d) p=' + num + ',' + num + ',' + num + r' v=' + num + ',' + num + ',' + num + r' yaw=' + num +
                 r' hips=' + num + ',' + num + ',' + num + r' head=' + num + ',' + num + ',' + num + r' lh=' + num + ',' + num + ',' + num + r' rh=' + num + ',' + num + ',' + num +
                 r' lf=' + num + ',' + num + ',' + num + r' rf=' + num + ',' + num + ',' + num)
rows = []
for line in open(a.log, errors='ignore'):
    m = pat.search(line)
    if m: rows.append([float(x) for x in m.groups()])
print('ticks', len(rows))
names = ['t','dt','cap','px','py','pz','vx','vy','vz','yaw','hx','hy','hz','headx','heady','headz','lhx','lhy','lhz','rhx','rhy','rhz','lfx','lfy','lfz','rfx','rfy','rfz']
if a.csv:
    open(a.csv, 'w').write(','.join(names) + '\n' + '\n'.join(','.join(str(v) for v in r) for r in rows))
last = -1e9
print('   t   speed  yaw    yawrate  hipsZ  headZ   leftFootWorldSpeed rightFootWorldSpeed')
prev = None
for r in rows:
    t = r[0]
    if prev:
        dt = t - prev[0]
        sp = math.hypot(r[6], r[7]); yawr = ((r[9] - prev[9] + 180) % 360 - 180) / dt
        lfs = math.hypot(r[22] - prev[22], r[23] - prev[23]) / dt; rfs = math.hypot(r[25] - prev[25], r[26] - prev[26]) / dt
        if a.frm <= t <= a.to and t - last >= a.every - 1e-6:
            print(f'{t:6.2f} {sp:6.1f} {r[9]:7.1f} {yawr:8.1f} {r[12]:6.1f} {r[15]:6.1f} {lfs:8.1f} {rfs:8.1f}')
            last = t
    prev = r
