"""経路がない地図では、出発点と道の近くを歩行範囲とする。"""
from collections import defaultdict
import math

ROUTE_RADIUS_M = 60.
SPAWN_RADIUS_M = 150.
ROAD_RADIUS_M = 25.
MAX_TRUNKS = 4000


def near_segment(x, y, a, b, radius):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length2 = dx * dx + dy * dy
    t = 0. if not length2 else max(0., min(1., ((x - a[0]) * dx + (y - a[1]) * dy) / length2))
    return math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)) <= radius


def collision_trees(scene):
    route = scene['route']
    radius = ROUTE_RADIUS_M if route else ROAD_RADIUS_M
    lines = [route] if route else [r['xyz_m'] for r in scene['roads']]
    spawn = None if route else next(s for s in scene['sites'] if s['id'] == 'spawn')

    # 木ごとに全線分を調べると、大きな地図で数千万回の距離計算になる。
    def cell(v):
        return math.floor(v / (radius * 2))

    cells = defaultdict(list)
    for line in lines:
        if len(line) == 1:
            line = [line[0], line[0]]
        for a, b in zip(line, line[1:]):
            for i in range(cell(min(a[0], b[0]) - radius), cell(max(a[0], b[0]) + radius) + 1):
                for j in range(cell(min(a[1], b[1]) - radius), cell(max(a[1], b[1]) + radius) + 1):
                    cells[i, j].append((a, b))

    def distance2(t):
        return (t['east'] - spawn['east']) ** 2 + (t['north'] - spawn['north']) ** 2

    chosen = []
    for tree in scene['trees']:
        x, y = tree['east'], tree['north']
        if not route and distance2(tree) <= SPAWN_RADIUS_M ** 2:
            chosen.append(tree)
        elif any(near_segment(x, y, a, b, radius) for a, b in cells.get((cell(x), cell(y)), ())):
            chosen.append(tree)
    if not route and len(chosen) > MAX_TRUNKS:
        return sorted(chosen, key=distance2)[:MAX_TRUNKS]
    return chosen
