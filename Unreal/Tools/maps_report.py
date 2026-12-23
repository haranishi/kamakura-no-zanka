"""maps_test.sh の記録を読み、地図の道を最後まで走れたかを決める。

使い方: python3 -I Tools/maps_report.py <地図> <記録> <Generated の地図フォルダ> <かかった秒>
引っかかりのうち、通し版でも足が止まる所（急な坂と、道をふさぐ柵）だけは「通し版と同じ」に分ける。それ以外が 1 つでもあれば不合格。
町の人の体と重なっても不合格（人は主人公に道をあける。ZankaPeople）。人の動きの記録（ZANKA_PEOPLE_DONE）も見る。
"""
import json
import math
from pathlib import Path
import re
import runpy
import sys

# 通し版の kamakura-terrain.js と同じ値（KAMAKURA_MAX_WALK_SLOPE_DEG・KAMAKURA_SLOPE_WINDOW_M）。
LIMIT_DEG, WINDOW_M = 46., 3.9
BODY_CM = 50   # 町の人の体と重なり始める隔たり。
BOW_CM = 35   # 礼で前へ出た頭が、主人公の体に触れ始める隔たり。
GUARD_CM = 85   # 立つ兵の手と槍が、主人公の体に触れ始める隔たり。
NEAR_M = 6.   # 坂の手前で止まるので、止まった所から坂までの隔たりを見込む。
# 人の動き。1 コマ（1/60 秒）に進む長さは、いちばん速い子の走り（秒速 2.8m）の歩幅 1.6 倍と、よける動き（秒速 3m）を足しても 13cm。
JUMP_CM, FLOAT_CM = 15., 15.


def on_bridge(bridges, east, north):
    for b in bridges:
        t = math.radians(b['bearing'])
        de, dn = east - b['east'], north - b['north']
        if abs(de*math.sin(t) + dn*math.cos(t)) <= b['length_m']/2 + 1 and abs(de*math.cos(t) - dn*math.sin(t)) <= b['width_m']/2 + 1:
            return True
    return False


def steep(scene, height):
    """通し版の規則で足が止まる、道の上の点。橋の上は通し版も床を歩くので除く。[(東, 北, 道の名)]"""
    d, found = WINDOW_M/2, []
    for road in scene['roads']:
        for p, q in zip(road['xyz_m'], road['xyz_m'][1:]):
            count = max(1, math.ceil(math.dist(p[:2], q[:2])*2))
            for i in range(count):
                e, n = (a + (b-a)*i/count for a, b in zip(p[:2], q[:2]))
                rise = math.hypot(height(e+d, n) - height(e-d, n), height(e, n+d) - height(e, n-d))/WINDOW_M
                if math.degrees(math.atan(rise)) >= LIMIT_DEG and not on_bridge(scene.get('dressing', {}).get('bridges', []), e, n):
                    found.append((e, n, road['id']))
    return found


def crosses(a, b, c, d):
    """線分 ab と cd が交わるか。"""
    side = lambda p, q, r: (q[0]-p[0])*(r[1]-p[1]) - (q[1]-p[1])*(r[0]-p[0])
    return side(a, b, c)*side(a, b, d) <= 0 and side(c, d, a)*side(c, d, b) <= 0


def shared(line, scene, slopes):
    """この引っかかりが、通し版と同じ坂か柵によるものなら、その名。"""
    m = re.search(r'at=\((-?\d+),(-?\d+),-?\d+\) to=\((-?\d+),(-?\d+)\) hit=(Landscape|Fences)', line)
    if not m:
        return None
    here, goal = ((int(m[i+1])/100, int(m[i])/100) for i in (1, 3))   # [東, 北]
    if m[5] == 'Fences':
        fences = scene.get('works', {}).get('fences') or []
        return next((f['id'] + ' の柵' for f in fences for p, q in zip(f['xy_m'], f['xy_m'][1:]) if crosses(here, goal, p, q)), None)
    near = lambda p: min(math.dist(p[:2], here), math.dist(p[:2], goal))
    best = min(slopes, key=near, default=None)
    return best[2] + ' の坂' if best and near(best) <= NEAR_M else None


def crowd(text):
    """人の動きの記録から、(ひとことの集計, 悪い所の列)。人のいない地図では (None, [])。"""
    bad = re.findall(r'ZANKA_PEOPLE ((?:build failed|invalid data|update failed).*)', text)
    ready = re.search(r'ZANKA_PEOPLE ready people=(\d+) .*moving=(\d+)', text)
    done = re.search(r'ZANKA_PEOPLE_DONE (.*)', text)
    if not ready or not done:
        return None, bad + (['人の動きの記録が途中で終わった'] if ready else [])
    v = {k:float(x) for k, x in re.findall(r'(\w+)=(-?[\d.]+)', done[1])}
    checks = ((int(ready[2]) and not v['moved'], 'だれも歩いていない'), (v['overlap'], '人どうしの重なり %d 組' % v['overlap']),
              (v['shaken'], '左右に震えた人 %d' % v['shaken']), (v['stalled'], '立ち止まったままの人 %d' % v['stalled']),
              (v['jump_cm'] > JUMP_CM, '1 コマに %.1fcm 動いた' % v['jump_cm']), (v['float_cm'] > FLOAT_CM, '足もとのずれ %.1fcm' % v['float_cm']),
              (0 <= v['bow_cm'] < BOW_CM, '下げた頭が主人公に %dcm まで寄った' % v['bow_cm']),   # 近くで礼をしなければ負の数
              (0 <= v['guard_cm'] < GUARD_CM, '主人公が立つ兵に %dcm まで寄った' % v['guard_cm']))   # 兵に近づかなければ負の数
    return '人 %s・歩いた %d・会釈 %d' % (ready[1], v['moved'], v['greeted']), bad + [name for wrong, name in checks if wrong]


def judge(text, scene, height):
    spawn = next(s for s in scene['sites'] if s['id'] == 'spawn')
    where = re.search(r'ZANKA_WHERE pos=\((-?\d+),(-?\d+),(-?\d+)\)', text)
    off = math.dist((float(where[1])/100, float(where[2])/100), (spawn['north'], spawn['east'])) if where else math.inf
    done = bool(re.search(r'ZANKA_WALKBOT_DONE points=(\d+) stuck=(\d+)', text))
    stuck = re.findall(r'ZANKA_WALKBOT_STUCK (.*)', text)
    falls = re.findall(r'ZANKA_SAFE_RETURN (.*)', text)
    slopes = steep(scene, height) if stuck else []
    names = [shared(line, scene, slopes) for line in stuck]
    same, bad = [n for n in names if n], [line for line, n in zip(stuck, names) if not n]
    near = re.search(r'ZANKA_WALKBOT_DONE .*closest_cm=(\d+)', text)   # 人に近づかなかった地図では負の数
    people = int(near[1]) if near else None
    walkers, faults = crowd(text)
    return dict(ok=off < 3 and done and not bad and not falls and not faults and (people is None or people >= BODY_CM),
                off=off, done=done, stuck=bad, falls=falls, same=same, people=people, walkers=walkers, faults=faults)


def main():
    name, log, folder, took = sys.argv[1:]
    folder = Path(folder)
    scene = json.loads((folder/'scene.json').read_text(encoding='utf-8'))
    height = runpy.run_path(str(Path(__file__).with_name('map_fill.py')))['elevation'](folder, scene['world']['landscape'])
    r = judge(Path(log).read_text(encoding='utf-8', errors='replace'), scene, height)
    note = '  通し版でも通れない所 %d（%s）' % (len(r['same']), '・'.join(sorted(set(r['same'])))) if r['same'] else ''
    note += '  人との隔たり %dcm' % r['people'] if r['people'] is not None else ''
    note += '  %s' % r['walkers'] if r['walkers'] else ''
    print('%-16s %s  出発点とのずれ %.1fm  %s  引っかかり %d  落下 %d%s  （%s 秒）' % (
        name, '合格' if r['ok'] else '不合格', r['off'],
        '道の終わりまで進んだ' if r['done'] else '道の終わりまで進んでいない', len(r['stuck']), len(r['falls']), note, took))
    for line in (r['faults'] + r['stuck'] + r['falls'])[:8]:
        print('    ', line)
    sys.exit(not r['ok'])


if __name__ == '__main__':
    main()
