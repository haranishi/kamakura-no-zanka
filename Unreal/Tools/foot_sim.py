"""足を地面に留める規則を、動きの資産の数字だけで試す（ゲームを起動しない）。

使い方:
  1. エディタで骨の位置を書き出す: python3 -I Tools/ue_run.py Scripts/Editor/measure_feet.py --params '{"clips": ["/Game/…/A_Manny_Crouch_Fwd_Loop"], "bones": ["root", "foot_l", "foot_r", "ball_l", "ball_r"]}'
  2. python3 Tools/foot_sim.py <動きの名前の一部> <進む速さ cm/s> <再生の倍率>… [--dip <cm>]      例: foot_sim.py Crouch_Fwd 90 1.30 1.36 1.42
     --dip 10 は、立ち⇄屈みの混ぜで足が 10 cm 沈んだ直後から歩き出す形も試す（最低点を覚え直さない場合と比べる）。
     歩き続けた状態だけを試すと、切り替わった直後の滑りを見落とす。2026-12-22 に実機の 4.39／7.52 cm を模型が 0／1.5 cm と出し、
     この試し方を足して 4.30／6.50 cm と再現した。模型と実機が合わないときは、先に zanka.ik.debug 2 の毎コマの記録を読む。

出る数字（左右の足ごと。単位 cm）:
  測定       ZankaFootMetrics::Contacts と同じ測り方（足首が前後 1 秒の最低点 + 2cm 以内・毎秒 120cm 以下の間に、水平に動いた最大）。基準は 3cm。
  つま先      つま先が地面（最低点 + 1.2cm）にある間の、つま先の水平の動き。見た目の滑りに近い。
  ずれ       留めた足が、元の動きの位置から離れた最大。大きいほど脚の形が元の動きから変わる。
規則 heel_toe は ZankaFootIk::FPlant::Step と同じ（かかとが地面に近い間は足首、かかとが浮いたらつま先を水平に留める。高さは留めない）。
C++ のしきい値を変えるときは、ここの DEF も同じ値にして比べる。体の縮尺は SCALE。
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HZ = 60
SCALE = 0.92
DEF = dict(plant_speed=40., lock_lift=3., rel_speed=60., heel_band=2., ball_lock=1.5, ball_rel=6., ball_plant=60., ball_rel_speed=140.,
           blend=.1, window=1.5, fps=60)


def sample(rec, bone, t):
    """動きの時刻 t（秒・周回）の、根から見た位置（前, 横, 高さ）。"""
    bones = rec['bones']
    n = len(bones[bone]) - 1                    # 最後のコマは最初と同じ姿勢
    u = (t % rec['seconds']) / rec['seconds'] * n
    i = int(u)
    a = u - i
    p, q, r0, r1 = bones[bone][i], bones[bone][min(n, i + 1)], bones['root'][i], bones['root'][min(n, i + 1)]
    return tuple(((p[k] - r0[k]) * (1 - a) + (q[k] - r1[k]) * a) * SCALE for k in (1, 0, 2))


def contact_slide(points, low_band, start_frame):
    """最低点 + low_band 以内・毎秒 120cm 以下の区間ごとに、始まりの位置からの水平の最大の動き。"""
    worst, start = 0., None
    low_all = min(p[2] for p in points[start_frame:]) if low_band < 0 else None
    for k in range(start_frame, len(points) - HZ):
        low = low_all if low_all is not None else min(p[2] for p in points[max(0, k - HZ):k + HZ + 1])
        fast = math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]) * HZ > 120.
        if points[k][2] > low + abs(low_band) or fast:
            start = None
        elif start is None:
            start = k
        else:
            worst = max(worst, math.hypot(points[k][0] - points[start][0], points[k][1] - points[start][1]))
    return worst


def run(rec, rate, speed, rule='heel_toe', seconds=9., dip=0., dip_s=.25, reset=True, phase=0., **over):
    """dip > 0 なら、最初の dip_s 秒は止まったまま足が dip cm 沈み（姿勢の混ぜ）、その直後から測る。reset は混ぜの間に最低点を覚え直すか。
    phase は歩き出す時の動きの位置（周期に対する割合）。加速の無い模型なので、0 以外の値は歩き出しの滑りを大きめに出す。"""
    p = DEF | over
    fps = p['fps']
    pre = int(dip_s * fps) if dip else 0
    n = int(seconds * fps) + pre
    first = pre if dip else 3 * fps
    out = {}
    for side in 'lr':
        def at(bone, k):
            x, y, z = sample(rec, bone + side, max(0, k - pre) * rate / fps + phase * rec['seconds'])
            return speed * max(0, k - pre) / fps + x, y, z - (dip * math.sin(math.pi * k / pre) if k < pre else 0.)
        raw = [at('foot_', k) for k in range(n)]
        raw_ball = [at('ball_', k) for k in range(n)]
        locked, on_ball, weight, anchor, offset, window, moved, moved_ball, far = False, False, 0., (0., 0.), (0., 0.), [], [], [], 0.
        for k in range(n):
            x, y, z = raw[k]
            bx, by, bz = raw_ball[k]
            if k < pre and reset:
                window = []
            window = (window + [(z, bz)])[-int(p['window'] * fps):]
            lift, ball_lift = z - min(v[0] for v in window), bz - min(v[1] for v in window)
            v = math.hypot(x - raw[k - 1][0], y - raw[k - 1][1]) * fps if k else 0.
            vb = math.hypot(bx - raw_ball[k - 1][0], by - raw_ball[k - 1][1]) * fps if k else 0.
            if rule == 'heel_toe':
                heel = lift <= p['heel_band']
                point = (x, y) if heel else (bx, by)
                if locked:
                    if on_ball == heel:          # 支える点が替わった。足はその場のまま留め直す
                        anchor, on_ball = (point[0] + offset[0], point[1] + offset[1]), not heel
                    offset = (anchor[0] - point[0], anchor[1] - point[1])
                gone = v > p['rel_speed'] if heel else (ball_lift > p['ball_rel'] or vb > p['ball_rel_speed'])
                near = (v < p['plant_speed'] and lift <= p['lock_lift']) or (vb < p['ball_plant'] and ball_lift <= p['ball_lock'])
                if gone:
                    locked = False
                elif not locked and weight <= 0. and near:
                    anchor, offset, on_ball, locked = point, (0., 0.), not heel, True
                weight = 1. if locked else max(0., weight - 1. / fps / p['blend'])
            blend = 1. if locked else weight * weight * (3. - 2. * weight)
            ox, oy = offset[0] * blend, offset[1] * blend
            moved.append((x + ox, y + oy, z))
            moved_ball.append((bx + ox, by + oy, bz))
            if k >= first:
                far = max(far, math.hypot(ox, oy))
        step = fps // HZ
        # 実機の測定と同じく、測る区間だけを渡す（混ぜの間の沈みを最低点に入れない）。
        out[side] = (contact_slide(moved[first:][::step], 2., 1), contact_slide(moved_ball[first:][::step], -1.2, 1), far)
    return out


def main():
    args = sys.argv[1:]
    dip = float(args.pop(args.index('--dip') + 1)) if '--dip' in args else 0.
    args = [a for a in args if a != '--dip']
    name, speed, rates = args[0], float(args[1]), [float(v) for v in args[2:]]
    data = json.loads((ROOT/'Evidence'/'tmp'/'feet.json').read_text(encoding='utf-8'))
    rec = next(v for k, v in data.items() if name in k)
    line = '倍率 %.3f %-14s 測定 L %5.2f R %5.2f | つま先 L %5.2f R %5.2f | ずれ L %4.1f R %4.1f'
    for rate in rates:
        for rule in ('none', 'heel_toe'):
            r = run(rec, rate, speed, rule)
            print(line % (rate, rule, r['l'][0], r['r'][0], r['l'][1], r['r'][1], r['l'][2], r['r'][2]))
        for reset in (False, True) if dip else ():
            r = run(rec, rate, speed, 'heel_toe', seconds=4., dip=dip, reset=reset)
            print(line % (rate, '沈み→覚え直す' if reset else '沈み→そのまま', r['l'][0], r['r'][0], r['l'][1], r['r'][1], r['l'][2], r['r'][2]))


if __name__ == '__main__':
    main()
