"""出発点と序幕の寺前に固定シードで散布する。単位 m。出力は [北cm,東cm,yaw,倍率,roll,pitch]。"""
import json
import runpy
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
command_map = runpy.run_path(str(ROOT/'Scripts/Editor/zk_map.py'))['command_map']


def zones(scene, prologue):
    sites = {s['id']: s for s in scene['sites']}
    start = sites['spawn']
    if not prologue:
        return [('spawn', start['east'], start['north'], 62.)]
    # 序幕の散布中心に合わせ、峠の東西は10 m単位、南北は南側の2 m格子に丸める。
    temple = sites['stragglers']
    return [('pass', round(float(start['east']), -1), start['north']//2*2., 62.),
            ('jochiji', float(temple['east']), temple['north']//2*2., 46.)]


class Terrain:
    def __init__(self, target):
        self.target = target
        self.scene = scene = target.scene()
        self.zones = zones(scene, target.prologue)
        land = scene['world']['landscape']
        self.origin = land['origin_m']
        self.de, self.dn = (land.get('spacing_'+k+'_m', land.get('spacing_m')) for k in ('east','north'))
        folder = target.generated
        self.masks = {c['name']: np.asarray(Image.open(folder/c['mask']).convert('L')) / 255.
                      for c in scene['surface_classes']}
        raw = np.fromfile(folder/'height_r16.raw', '<u2').astype(float).reshape(self.masks['grass'].shape)
        self.height = (raw - 32768) / 128 + self.origin.get('up', 0.)
        self.gradient = np.gradient(self.height, self.de, self.dn)
        self.sizes = {}
        if not target.prologue and scene.get('houses'):
            kit = json.loads((target.root/'Assets/Authored/kit/kit_manifest.json').read_text())
            self.sizes = {m['source_type']: m['dimensions_m'][:2] for m in kit['models']}

    def field(self, grid, e, n):
        return sample(grid, (e-self.origin['east'])/self.de, (n-self.origin['north'])/self.dn)


def sample(grid, row, col, smooth=False):
    i, j = np.floor(row).astype(int), np.floor(col).astype(int)
    u, v = row - i, col - j
    if smooth:
        u, v = u*u*(3-2*u), v*v*(3-2*v)
    return ((1-u)*((1-v)*grid[i, j] + v*grid[i, j+1]) +
            u*((1-v)*grid[i+1, j] + v*grid[i+1, j+1]))


def buildings(terrain, e, n, zone):
    """キットの土台・階段までの距離。正面はローカル南。踏面の先にも通路を空ける。"""
    scene = terrain.scene
    _, ze, zn, r = zone
    gap = np.full(e.shape, np.inf)
    # Studio/blender/{build_kit,kit_houses,kit_temples,kit_joinery}.py。屋根の張り出しを引く。
    sizes = {'koya': (3.88, 3.604), 'machiya_b': (6.34, 13.23), 'machiya_c': (7.04, 13.93),
             'machiya_d': (6.74, 14.23), 'kura': (5.979, 6.364), 'kura_b': (7.679, 9.264),
             'fence': (10., .8), 'gate': (5.8, 4.2), 'hall': (13.121, 11.109), 'sanmon': (5.92, 3.566)}
    sizes = {**terrain.sizes, **sizes}
    for obj in scene.get('houses', []) + [f for f in scene.get('facilities', []) if f['facility'] == 'jochiji']:
        if np.hypot(obj['east']-ze, obj['north']-zn) > r+16:
            continue
        kind = obj.get('house_type') or ('hall' if obj['part'] == 'hall' else 'sanmon')
        w, d = sizes[kind]
        sc = obj.get('scale', {})
        a, b = w*sc.get('east', 1)/2, d*sc.get('north', 1)/2
        t = np.radians(obj['bearing'])
        dx, dy = e-obj['east'], n-obj['north']
        x = dx*np.cos(t) - dy*np.sin(t)
        y = dx*np.sin(t) + dy*np.cos(t)

        def rect(u, v, hw, hd):
            return np.hypot(np.maximum(abs(u)-hw, 0), np.maximum(abs(v)-hd, 0))

        pad = .19 if kind.startswith(('machiya', 'koya')) else .03
        gap = np.minimum(gap, rect(x, y, a+pad, b+pad))
        if kind in ('hall', 'sanmon'):
            width, run = (1.78, 1.61) if kind == 'hall' else (1.55, .86)
            gap = np.minimum(gap, rect(x, y, width, b+run+1.2))
            if kind == 'hall':
                gap = np.minimum(gap, rect(x, y, a+run+1.2, width))
        elif kind.startswith('kura'):
            gap = np.minimum(gap, rect(x, y+b, 1.55, 1.45))
        elif kind == 'koya':
            gap = np.minimum(gap, rect(x-a*2/3, y+b, .39, .65))
        elif kind.startswith('machiya'):
            front = -1 if kind == 'machiya_c' else 1
            gap = np.minimum(gap, rect(x-front*.75*a, y+b, .95, 1.))
            gap = np.minimum(gap, rect(x-.75*a, y-b, .95, 1.))
    return gap


def root_distance(terrain, zone):
    # 木のない所は 6m で打ち切る。序幕だけは、build_s1.py がカメラの近くの木を切る。
    scene = terrain.scene
    _, ze, zn, r = zone
    grid = np.full((int(8*r)+1,)*2, 6.)
    cut = scene['cameras'] if terrain.target.prologue else ()
    for tree in scene['trees']:
        e, n = tree['east'], tree['north']
        if np.hypot(e-ze, n-zn) > r+6 or any(np.hypot(e-c['east'], n-c['north']) < 4.5 for c in cut):
            continue
        i, j = 4*(e-ze+r), 4*(n-zn+r)
        rows = np.arange(max(0, int(i)-24), min(len(grid), int(i)+25))
        cols = np.arange(max(0, int(j)-24), min(len(grid), int(j)+25))
        ix = np.ix_(rows, cols)
        grid[ix] = np.minimum(grid[ix], np.hypot(rows[:, None]-i, cols-j)/4)
    return grid


def scatter(terrain, zone, rng, out):
    field, H, M = terrain.field, terrain.height, terrain.masks
    DE, DN = terrain.gradient
    name, ze, zn, r = zone
    roots = root_distance(terrain, zone)
    noise = [(s, weight, rng.uniform(-1, 1, (int(2*r/s)+4,)*2))
             for s, weight in [(2., .48), (8., .34), (30., .18)]]

    def patches(e, n):
        value = sum(w*sample(grid, (e-ze+r)/s+1, (n-zn+r)/s+1, True) for s, w, grid in noise)
        return np.clip((value+.33)*2.35, 0, 2.)**1.6

    # 連続座標の候補から層と生育条件で重み付き抽出。格子単位の抽選をしない。
    count = int(np.pi*r*r*16)
    theta = rng.uniform(0, 2*np.pi, count)
    radius = r*np.sqrt(rng.random(count))
    e, n = ze+radius*np.cos(theta), zn+radius*np.sin(theta)
    gap = buildings(terrain, e, n, zone)
    dist = roots[np.rint((e-ze+r)*4).astype(int), np.rint((n-zn+r)*4).astype(int)]
    grass, forest, wet, soil = [field(M[k], e, n) for k in ('grass', 'forest', 'wet', 'soil')]
    slope = np.hypot(field(DE, e, n), field(DN, e, n))
    # 3m 離れた四方の平均より低い場所。単なる急斜面とは区別する。
    toe = sum(field(H, e+u, n+v) for u, v in [(3,0),(-3,0),(0,3),(0,-3)])/4 - field(H, e, n)
    shade = np.exp(-((dist-1.35)/1.25)**2) + np.clip(toe*1.7, 0, 1) + 3*wet
    verge = 4*soil*(1-soil)
    patch = patches(e, n)
    cover = (grass + .29*forest + .3*wet)*(1-soil)
    free = (dist > .33) & (slope < 1.35)
    band = (gap < 1.55) * np.exp(-gap*1.3) * (.55+patch) * (1-soil*.68)
    near = (forest+.3*grass+wet)*(.06+shade)*(.15+patch)

    def pick(weight, amount):
        weights = weight*free
        if not terrain.target.prologue:
            amount = min(amount, np.count_nonzero(weights))
            if not amount:
                return np.array([], dtype=int)
        return rng.choice(count, amount, replace=False, p=weights/weights.sum())

    def emit(key, x, y, median, spread=.34):
        size = len(x)
        if not size and not terrain.target.prologue:
            return
        yaw = rng.uniform(0, 360, size)
        sc = median*np.clip(rng.lognormal(0, spread, size), .40, 1.85)
        # UE の X=北、Y=東。傾斜を株のローカル前・右へ射影してから回す。
        t = np.radians(yaw)
        de, dn = field(DE, x, y), field(DN, x, y)
        branch = key.startswith('dry_branches')
        factor = 1. if branch else .27
        angle = 0 if branch else 11
        pitch = factor*np.degrees(np.arctan(dn*np.cos(t)+de*np.sin(t))) + rng.uniform(-angle, angle, size)
        roll = factor*np.degrees(np.arctan(dn*np.sin(t)-de*np.cos(t))) + rng.uniform(-angle, angle, size)
        rows = np.column_stack([y*100, x*100, yaw, sc, roll.clip(-15, 15), pitch.clip(-15, 15)])
        out.setdefault(key, []).extend(rows.round(2).tolist())

    # 約3割は単独。残りは親を選び、群れごとに広がりと本数を変える。
    total = 38600 if name != 'jochiji' else 19300
    weights = patch*cover*(gap > .92)
    single = pick(weights, int(.31*total))
    parent = pick(weights, int(.14*total))
    children = rng.integers(3, 10, len(parent))
    idx = np.repeat(parent, children)
    sigma = np.repeat(rng.uniform(.16, .64, len(parent)), children)
    x = e[idx] + rng.normal(0, sigma)
    y = n[idx] + rng.normal(0, sigma)
    valid = np.hypot(x-ze, y-zn) < r
    x, y = x[valid], y[valid]
    valid = ((buildings(terrain,x,y,zone) > .92) & (patches(x,y) > .035) & (field(M['soil'], x,y) < .5) &
             (np.hypot(field(DE,x,y), field(DN,x,y)) < 1.35))
    chosen = rng.permutation(np.flatnonzero(valid))[:total-len(single)]
    x, y = np.r_[e[single], x[chosen]], np.r_[n[single], y[chosen]]
    # 林内では背の高い黄草を抑え、低い株を増やす。
    kind = rng.random(len(x)) + .18*field(M['forest'], x, y)
    groups = [('grass_medium_01:e', 1.65), ('grass_medium_01:b', 1.99), ('grass_medium_01:j', 1.86),
              ('grass_medium_02:d', 1.35), ('grass_medium_02:e', 1.13), ('grass_medium_02:c', 1.34)]
    types = np.digitize(kind, [.17, .41, .60, .77, .88])
    for i, (key, scale) in enumerate(groups):
        emit(key, x[types == i], y[types == i], scale)

    def add(mid, letters, amount, weight, clearance, scale, spread=.31):
        indices = pick(weight*(gap > clearance), amount)
        for letter, part in zip(letters, np.array_split(indices, len(letters))):
            emit(mid+':'+letter, e[part], n[part], scale, spread)

    p = name != 'jochiji'
    add('fern_02', 'abc', 640 if p else 460, near, 1.45, 1.07)
    add('shrub_04', 'ab', 190 if p else 114, near, .79, 1.49)
    add('fern_02', 'a', 5 if p else 145, band, .7, .86, .24)
    add('weed_plant_02', 'ab', 10 if p else 480, band, .39, 1.65)
    add('nettle_plant', 'ac', 6 if p else 255, band, .32, 1.65)
    add('weed_plant_02', 'ab', 200 if p else 100, verge+cover*patch, .75, 1.4)
    add('nettle_plant', 'ac', 124 if p else 65, near, .75, 1.55)
    add('grass_bermuda_01', 'de', 480 if p else 250, 2*verge+cover*patch, .43, 2.1)
    add('dry_branches_medium_01', 'ab', 64 if p else 33, (forest+3*verge)*(slope < .25), .9, .79, .17)
    add('tree_stump_02', ['whole'], 8 if p else 4, cover*(dist > 4)*(slope < .21)*(soil < .05), 2., .77, .14)


def write_footprints(terrain):
    # Landscape Grass の自動生成分も建物を避ける。UV は UE の X=北、Y=東。
    # 1 texel = 12.5 cm。両端を白に保ち、範囲外の clamp で草が消えないようにする。
    _, e0, n0, _ = terrain.zones[0]
    n0, e0 = (-50, -192) if terrain.target.prologue else (n0-128, e0-128)
    north = n0 + (np.arange(2048)+.5)/8
    east = e0 + (np.arange(2048)+.5)/8
    allowed = np.full((len(east), len(north)), 255, dtype=np.uint8)
    for zone in terrain.zones:
        _, ze, zn, r = zone
        rows = np.flatnonzero(abs(east-ze) < r)
        cols = np.flatnonzero(abs(north-zn) < r)
        e, n = np.meshgrid(east[rows], north[cols], indexing='ij')
        block = (np.hypot(e-ze, n-zn) < r) & (buildings(terrain, e, n, zone) < .13)
        allowed[np.ix_(rows, cols)] = np.where(block, 0, 255)
    out = terrain.target.procedural()
    out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(allowed).save(out/'T_PlantClearance.png')


def plan(terrain):
    variants = {}
    for i, zone in enumerate(terrain.zones):
        scatter(terrain, zone, np.random.default_rng(1333+i), variants)
    total = sum(map(len, variants.values()))
    if total > 63700:
        raise ValueError(f'散布上限超過: {total}')
    return dict(zones=terrain.zones, variants=variants)


if __name__ == '__main__':
    terrain = Terrain(command_map(ROOT, sys.argv[1:]))
    output = plan(terrain)
    write_footprints(terrain)
    path = terrain.target.scatter_file('plants')
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(output, allow_nan=False), encoding='utf-8')
    print(path.name, sum(map(len, output['variants'].values())))
