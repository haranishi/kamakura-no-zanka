"""scene.json の経路（峠 → 浄智寺前）を、歩く測定用の JSON（UE の cm）へ書き出す。

scene.json の route は [東, 北, 上, 幅] の m。UE は X=北、Y=東、Z=上の cm。
出力（地図ごとの Generated 以下）:
  route_roads_cm.json 経路のない地図。出発点から、道をぜんぶ歩く順。道が切れている所の先の点には "jump": true が付く。
  route_down_cm.json  開始点（spawn の route_index）から終点（浄智寺前）まで。{"points":[{x,y,z}],"start_yaw_deg":…}
  route_back_cm.json  終点から、出口の印（峠のさらに先・route の 0 番）まで戻る向き。出口は出発点より先にある。
"""
import heapq
import json
import math
import runpy
import sys
from pathlib import Path

if globals().get('__file__'):
    ROOT = Path(__file__).resolve().parents[1]
else:
    import unreal
    ROOT = Path(unreal.Paths.project_dir()).resolve().parent


def to_cm(p):
    east, north, up = p[0], p[1], p[2]
    return {'x': round(north * 100, 1), 'y': round(east * 100, 1), 'z': round(up * 100, 1)}


def yaw_of(a, b):
    return round(math.degrees(math.atan2(b['y'] - a['y'], b['x'] - a['x'])), 2)


def tour(roads, start, step=2., join=6.):
    """道の点をぜんぶ通る順。いつも、いま居る点から道なりにいちばん近い、まだ通っていない点へ進む。

    戻りの数は (点の [東, 北, 上], 前の点から道でつながっているか) の並び。"""
    points, links = [], []

    def link(a, b):
        d = math.dist(points[a][:2], points[b][:2])
        links[a].append((d, b))
        links[b].append((d, a))

    spans = []
    for road in roads:
        first = len(points)
        for a, b in zip(road, road[1:]):
            count = max(1, math.ceil(math.dist(a[:2], b[:2]) / step))
            points += [[x + (y - x) * i / count for x, y in zip(a[:3], b[:3])] for i in range(count)]
        points.append(list(road[-1][:3]))
        links += [[] for _ in range(len(points) - len(links))]
        spans.append((first, len(points)))
        for i in range(first, len(points) - 1):
            link(i, i + 1)
    # 別の道とは、端の点と、相手のいちばん近い点とを結ぶ。交わる道は、近い所どうしも結ぶ。
    for r, (first, last) in enumerate(spans):
        for q, (low, high) in enumerate(spans):
            if q == r:
                continue
            nearest = lambda i: min(range(low, high), key=lambda j: math.dist(points[i][:2], points[j][:2]))
            cross = min(range(first, last), key=lambda i: math.dist(points[i][:2], points[nearest(i)][:2])) if q > r else None
            for i in {first, last - 1, cross} - {None}:
                j = nearest(i)
                if math.dist(points[i][:2], points[j][:2]) <= join:
                    link(i, j)
    here = min(range(len(points)), key=lambda i: math.dist(points[i][:2], start[:2]))
    left = set(range(len(points))) - {here}
    order = [(points[here], False)]
    while left:
        far, back, queue = {here: 0.}, {}, [(0., here)]
        goal = None
        while queue:
            d, i = heapq.heappop(queue)
            if d > far[i]:
                continue
            if i in left:
                goal = i
                break
            for w, j in links[i]:
                if d + w < far.get(j, math.inf):
                    far[j], back[j] = d + w, i
                    heapq.heappush(queue, (d + w, j))
        if goal is None:
            goal = min(left, key=lambda i: math.dist(points[i][:2], points[here][:2]))
            order.append((points[goal], False))
            left.discard(goal)
        else:
            path = [goal]
            while path[-1] != here:
                path.append(back[path[-1]])
            order += [(points[i], True) for i in reversed(path[:-1])]
            left -= set(path)
        here = goal
    return order


def write_tour(selected, scene):
    spawn = next(s for s in scene['sites'] if s['id'] == 'spawn')
    start = [spawn['east'], spawn['north'], spawn['up']]
    order = tour([r['xyz_m'] for r in scene['roads']], start)
    points = [dict(to_cm(p), **({} if joined or i == 0 else {'jump': True})) for i, (p, joined) in enumerate(order)]
    length = sum(math.dist(a[:2], b[:2]) for (a, _), (b, joined) in zip(order, order[1:]) if joined)
    doc = {'points': points, 'length_m': round(length, 1), 'source': 'scene.json roads'}
    (selected.generated / 'route_roads_cm.json').write_text(json.dumps(doc, ensure_ascii=False))
    print('route_roads_cm.json', len(points), 'points', doc['length_m'], 'm  jumps', sum('jump' in p for p in points))


def main():
    zk = runpy.run_path(str(ROOT / 'Scripts/Editor/zk_map.py'))
    selected = zk['Map'](ROOT) if 'unreal' in sys.modules else zk['command_map'](ROOT, sys.argv[1:])
    scene = selected.scene()
    route = scene['route']
    if not route:
        write_tour(selected, scene)
        return
    spawn_idx = next(s['route_index'] for s in scene['sites'] if s['id'] == 'spawn')
    down = [to_cm(p) for p in route[spawn_idx:]]
    back = list(reversed([to_cm(p) for p in route]))   # route[0] が出口の印。出発点を通り越して出口まで。
    for name, pts in (('route_down_cm.json', down), ('route_back_cm.json', back)):
        length = sum(math.hypot(b['x'] - a['x'], b['y'] - a['y']) for a, b in zip(pts, pts[1:])) / 100
        doc = {'points': pts, 'start_yaw_deg': yaw_of(pts[0], pts[1]), 'length_m': round(length, 1),
               'source': 'scene.json route[%d:]' % spawn_idx if name.startswith('route_down') else 'reverse of scene.json route (ends at the exit marker)'}
        (selected.generated / name).write_text(json.dumps(doc, ensure_ascii=False))
        print(name, len(pts), 'points', doc['length_m'], 'm  yaw', doc['start_yaw_deg'], 'start', pts[0])


if __name__ == '__main__':
    main()
    if 'unreal' in sys.modules:
        print('ZANKA_PY_DONE')
