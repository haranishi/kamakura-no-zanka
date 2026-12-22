"""足元の散布を決める。出力は北・東cm、方位、長辺cm（植物は高さ）、埋める割合。
地表高と局所的な傾斜は build_clutter.py で実際の Landscape から求める。
"""
import json
import math
import sys
from collections import Counter

import numpy as np

from scatter_plants import ROOT, Terrain, buildings, command_map, root_distance, sample

ROCKS = ['boulder_01:whole'] + ['rock_moss_set_0%d:%s' % (i, c)
                                 for i, letters in [(1, 'abcdef'), (2, 'abcdefg')] for c in letters]


def roads(scene, e, n):
    """道幅と歩行経路の両方を確保する。曲がり角は端点からの距離。"""
    gap = np.full_like(e, 10.)
    lines = [(road['xyz_m'], road['width_m']) for road in scene['roads']]
    for line, width in lines + [(scene['route'], None)]:
        for p, q in zip(line, line[1:]):
            u, v = q[0]-p[0], q[1]-p[1]
            half = (width or max(p[3], q[3])) / 2
            near = (abs(e-p[0]-u/2) < abs(u)/2+half+5) & (abs(n-p[1]-v/2) < abs(v)/2+half+5)
            if not near.any():
                continue
            dx, dy = e[near]-p[0], n[near]-p[1]
            t = np.clip((dx*u+dy*v)/max(u*u+v*v, 1.e-9), 0, 1)
            gap[near] = np.minimum(gap[near], np.hypot(dx-t*u, dy-t*v)-half)
    return gap


def scatter(terrain, zone, rng, variants):
    scene, field, H, M = terrain.scene, terrain.field, terrain.height, terrain.masks
    DE, DN = terrain.gradient
    name, ze, zn, r = zone
    shore = name == 'shore'
    count = 5000 if shore else 54000
    theta = rng.uniform(0, 2*np.pi, count)
    radius = r*np.sqrt(rng.random(count))
    e, n = ze+radius*np.cos(theta), zn+radius*np.sin(theta)
    wall, path = buildings(terrain, e, n, zone), roads(scene, e, n)
    roots = root_distance(terrain, zone)
    tree = roots[np.rint((e-ze+r)*4).astype(int), np.rint((n-zn+r)*4).astype(int)]
    forest, wet, soil = [field(M[k], e, n) for k in ('forest', 'wet', 'soil')]
    slope = np.hypot(field(DE, e, n), field(DN, e, n))
    toe = sum(field(H, e+x, n+y) for x, y in [(3,0),(-3,0),(0,3),(0,-3)])/4 - field(H, e, n)
    # 木の根元、斜面下の窪みと林縁を優先。人の立つ場所には寄せない。
    base = np.exp(-((tree-1.15)/.85)**2)
    edge = 4*forest*(1-forest)
    focus = np.ones(count)
    clear = np.minimum(np.minimum(wall-.11, path-.04), tree-.40)
    for site in scene['sites']:
        d = np.hypot(e-site['east'], n-site['north'])
        focus += 11*np.exp(-(d/7)**2)
        for npc in site.get('npcs', []):
            clear = np.minimum(clear, np.hypot(e-npc['east'], n-npc['north'])-1.2)
    # 林床の空白を残し、密度の高い部分でも同じ形を隣に置かない。
    patches = rng.random((int(r)+3,)*2)
    patch = .06 + sample(patches, (e-ze+r)/2, (n-zn+r)/2, True)**3
    free = (slope < .95) & (soil < .42) & (clear > .05)
    if shore:
        free &= (wet > .5) & (field(H, e, n) > .28)
    placed = []
    margins = []
    counts = Counter()

    def place(kind, number, weight, keys, median, low, high, spread, footprint):
        # 指数分布の到着順を使った重み付き非復元抽出。
        ix = np.flatnonzero(free & (weight > 0))
        order = ix[np.argsort(rng.exponential(size=len(ix)) / weight[ix])]
        for i in order:
            length = np.clip(rng.lognormal(math.log(median), spread), low, high)
            rad = footprint * length
            if clear[i] < rad:
                continue
            x, y = float(e[i]), float(n[i])
            close = set()
            for px, py, pr, key in placed:
                d = (px-x)**2 + (py-y)**2
                if d < (pr+rad+.035)**2:
                    break
                if d < 2.2**2:
                    close.add(key)
            else:
                choices = [k for k in keys if k not in close]
                if not choices:
                    continue
                key = choices[rng.integers(len(choices))]
                yaw = rng.uniform(0, 360)
                if kind == 'trunk':
                    # 長軸に段差のある所では、両端を地面へ合わせても中央が浮く。
                    a = math.radians(yaw)
                    de, dn = length*.42*math.sin(a), length*.42*math.cos(a)
                    z = field(H, x, y)
                    if abs(field(H,x+de,y+dn)+field(H,x-de,y-dn)-2*z) > .055*length:
                        continue
                sink = rng.uniform(.39, .60) if keys is ROCKS else .50
                row = [round(float(v), 3) for v in (100*y, 100*x, yaw, 100*length, sink)]
                variants.setdefault(key, []).append(row)
                placed.append((x, y, rad, key))
                margins.append((min(10., wall[i])-rad, path[i]-rad))
                counts[kind] += 1
                if counts[kind] == number:
                    return
        # 林のない出発点では倒木の候補を無理に補わない。
        if terrain.target.prologue:
            raise ValueError((name, kind, counts[kind], number))

    p = name in ('pass', 'spawn')
    if not shore:
        woods = (forest > .68)*(slope < .42)*patch
        place('trunk', 15 if p else 10, woods, ['dead_tree_trunk:whole', 'dead_tree_trunk_02:whole'],
              2.16, 1.3, 3.65, .28, .56)
        place('stump', 5 if p else 4, (tree > 4)*(slope < .3)*(forest+.15),
              ['tree_stump_01:whole'], .8, .52, 1.1, .22, .79)
        brush = (base+edge)*(slope < .65)*patch
        place('fir', 16 if p else 9, brush, ['fir_sapling_medium:'+c for c in 'abc'],
              1.47, .91, 2.13, .28, .56)
        place('shrub_02', 62 if p else 39, brush, ['shrub_02:'+c for c in 'abc'],
              .66, .40, .90, .26, 1.29)
        place('shrub_01', 101 if p else 68, brush, ['shrub_01:'+c for c in 'abcdfhi'],
              .34, .18, .57, .29, .68)
    near = (2.4*np.exp(-np.maximum(path,0)/.66) + 3.5*np.exp(-wall/.87) +
            .55*base + 1.4*np.clip(toe*2.,0,1) + wet + .05*forest)
    place('stone', 24 if shore else (570 if p else 410), near*patch*focus, ROCKS,
          .265 if not shore else .19, .07, .86, .65, .78)
    if p:
        # 峠の凸部では草丈より高い石も露出する。道のきわの小石と抽選を分ける。
        crest = np.clip(-toe-.09,0,1)*(slope < .78)
        # clut2 の見晴らしで自動草が岩を貫いて見えた株。草を動かさず足元を空ける。
        if name == 'pass':
            clear = np.minimum(clear, np.hypot(e-(ze-.20), n-(zn-6.45))-.22)
        place('outcrop', 68, crest*focus*patch, ROCKS, .67, .38, 1.23, .35, .85)
        place('stone_chip', 18, crest*focus**5, ROCKS, .32, .16, .53, .32, .80)
    if not shore:
        # 人が立ち寄る場所の路肩や土台の際。大きな石の間に小さな粒を残す。
        rim = np.minimum(path, wall)
        gravel = (rim < 1.5) * np.exp(-np.maximum(rim, 0)/.54) * focus**4
        place('pebble', 64 if p else 20, gravel*patch, ROCKS, .15, .06, .29, .45, .78)
    return dict(counts=counts, min_clearance_m=np.min(margins, axis=0).round(3).tolist() if margins else [])


def plan(terrain):
    zones = list(terrain.zones)
    if terrain.target.prologue and terrain.scene['atmosphere'].get('sea') is not None:
        beach = next(p for p in terrain.scene['places'] if p['id'] == 'yuigahama')
        zones.append(('shore', beach['east']-69., beach['north']-7., 9.))
    variants = {}
    checks = {z[0]: scatter(terrain, z, np.random.default_rng(2381+i), variants) for i,z in enumerate(zones)}
    total = sum(map(len, variants.values()))
    if total > 2500:
        raise ValueError(total)
    return dict(zones=zones, checks=checks, variants=variants)


if __name__ == '__main__':
    terrain = Terrain(command_map(ROOT, sys.argv[1:]))
    output = plan(terrain)
    path = terrain.target.scatter_file('clutter')
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(output, allow_nan=False), encoding='utf-8')
    print(path.name, sum(map(len, output['variants'].values())))
