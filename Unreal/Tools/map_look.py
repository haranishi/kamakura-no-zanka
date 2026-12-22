"""地図の見渡し・歩く視点・目立つ場所を、窓を出さずに 1 回の起動でまとめて撮る。

使い方: python3 -I Tools/map_look.py <地図> <名前> [場所のid…] [--settle 秒=6] [--size 1280x720]
画は Zanka/Saved/Evidence/shot_<名前>_<視点>.png。場所は、道の上の手前 14m に立ち、そちらを向いて撮る。速さは測れない。
視点ごとに、材質の準備が終わるのを待ってから撮る（zanka.ready）。Mac が忙しいと 1 視点に 1 分近くかかる。
"""
import argparse
import json
import math
import os
from pathlib import Path
import runpy
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def yaw_to(a, b):
    """a から b への向き。北が 0、東が 90（UE のヨーと同じ）。点は (東, 北)。"""
    return math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) % 360


def stand(place, roads, back=14.):
    """場所から back m ほど離れた道の上の点。道が近くに無ければ、南へ back m。"""
    here = place['east'], place['north']
    points = [p[:2] for r in roads for p in r['xyz_m']]
    best = min(points, key=lambda p: abs(math.dist(p, here) - back), default=None)
    if best is None or math.dist(best, here) > 60:
        return here[0], here[1] - back
    return tuple(best)


def commands(scene, name, only=(), settle=6.):
    out, shots, t = [], [], 4.
    ready = lambda t: 'zanka.at %.1f zanka.ready' % (t + settle / 3)
    # 歩く視点のカメラは出発点の頭の高さにある。主人公を先に場所へ動かさないと、頭の中から撮ってしまう。
    for p in scene['places']:
        if only and p['id'] not in only:
            continue
        spot = stand(p, scene['roads'])
        out += ['zanka.at %.1f zanka.goto %.0f %.0f %.0f' % (
            t, spot[1] * 100, spot[0] * 100, yaw_to(spot, (p['east'], p['north']))), ready(t)]
        shots.append((t + settle, p['id']))
        t += settle + .5
    for c in scene['cameras']:
        if only and c['id'] not in only:
            continue
        fov = math.degrees(2 * math.atan(math.tan(math.radians(c['fov']) / 2) * 16 / 9))
        out += ['zanka.at %.1f zanka.view %.0f %.0f %.0f %.1f %.1f %.1f' % (
            t, c['north'] * 100, c['east'] * 100, c['height'] * 100, -c['pitch'], c['bearing'], fov), ready(t)]
        shots.append((t + settle, c['id']))
        t += settle + .5
    out += ['zanka.shot.at %.1f %s_%s' % (at, name, view) for at, view in shots]
    return out + ['zanka.at %.1f zanka.rec 0.05 %s_end' % (t + .5, name)], [view for _, view in shots]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('map')
    parser.add_argument('name')
    parser.add_argument('views', nargs='*')
    parser.add_argument('--settle', type=float, default=6.)
    parser.add_argument('--size', default='1280x720')
    args = parser.parse_args()
    zk = runpy.run_path(str(ROOT / 'Scripts/Editor/zk_map.py'))
    target = zk['Map'](ROOT, map_id=args.map)
    cmds, views = commands(target.scene(), args.name, args.views, args.settle)
    env = dict(os.environ, ZK_LAUNCH='offscreen', ZK_NOBOT='1', ZK_HUD='0', ZK_MAP=target.level, ZK_EXTRA_CMDS=','.join(cmds))
    env.setdefault('ZK_FIXED_FPS', '30')
    done = subprocess.run([str(ROOT / 'Tools/story_test.sh'), 'look_' + args.name, str(300 + 90 * len(views)), args.size, '2'], env=env,
                          capture_output=True, text=True)
    shots = ROOT / 'Zanka/Saved/Evidence'
    missing = [v for v in views if not (shots / ('shot_%s_%s.png' % (args.name, v))).is_file()]
    print('\n'.join(str(shots / ('shot_%s_%s.png' % (args.name, v))) for v in views if v not in missing))
    if missing or done.returncode:
        sys.exit('撮れなかった視点: %s\n%s' % (missing, (done.stdout + done.stderr)[-1500:]))


if __name__ == '__main__':
    main()
