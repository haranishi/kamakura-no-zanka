"""scene.json の経路（峠 → 浄智寺前）を、歩く測定用の JSON（UE の cm）へ書き出す。

scene.json の route は [東, 北, 上, 幅] の m。UE は X=北、Y=東、Z=上の cm。
出力（地図ごとの Generated 以下）:
  route_roads_cm.json 出発点から、道をぜんぶ歩き、門・鳥居・石段を一つずつ通る順。
                      道が切れている所の先の点には "jump": true が付く。
 物語の道筋がある地図（序幕）だけ:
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


class Footprint:
    """建物の足元の長方形。右と奥の向きで測る。"""

    def __init__(self, east, north, bearing, width, depth, up):
        self.centre, self.up = (east, north), up
        self.sin, self.cos = math.sin(math.radians(bearing)), math.cos(math.radians(bearing))
        self.wide, self.deep = width / 2, depth / 2

    def local(self, p):
        e, n = p[0] - self.centre[0], p[1] - self.centre[1]
        return e * self.cos - n * self.sin, e * self.sin + n * self.cos

    def world(self, across, along):
        return [self.centre[0] + across * self.cos + along * self.sin, self.centre[1] - across * self.sin + along * self.cos, self.up]

    def covers(self, p, margin=0.):
        across, along = self.local(p)
        return abs(across) < self.wide + margin and abs(along) < self.deep + margin

    def axis(self, margin=2.5):
        """正面・中心・奥。"""
        return [self.world(0., k * (self.deep + margin)) for k in (-1, 0, 1)]


def buildings(scene):
    """(くぐる物, 回り込む物)。大仏殿の跡と焼けた寺は柱の間を歩けるので、どちらにも入れない。

    屋敷の門は、通し版では家と同じ通れない箱なので、くぐる道を作らない。道をふさぐ逆茂木は、通し版と同じく脇を回る。"""
    geo = runpy.run_path(str(ROOT / 'Tools/map_fill.py'))
    gates, halls = [], []
    for f in scene.get('facilities', []):
        name, e, n, bearing, _ = geo['facility'](f, scene['roads'])
        foot = Footprint(e, n, bearing, f['width_m'], f['depth_m'], f['up'])
        if f['part'] in ('gate', 'romon', 'torii', 'stairs'):
            gates.append(foot)
        elif f['part'] == 'hall' and name not in ('SM_Fill_GreatHall', 'SM_Fill_Burnt'):
            halls.append(foot)
    for wall in (scene.get('sets') or {}).get('walls', []):
        if wall['kind'] == 'stakes':
            a, b = wall['xyz_m'][0], wall['xyz_m'][-1]
            halls.append(Footprint((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, math.degrees(math.atan2(a[1] - b[1], b[0] - a[0])),
                                   math.dist(a[:2], b[:2]), 1.1, (a[2] + b[2]) / 2))
    return gates, halls


def dense(road, step=1.):
    return [[x + (y - x) * i / count for x, y in zip(a[:3], b[:3])] for a, b in zip(road, road[1:])
            for count in (max(1, math.ceil(math.dist(a[:2], b[:2]) / step)),) for i in range(count)] + [list(road[-1][:3])]


def through(line, gate):
    """門の足元を横切る道を、門の正面からまっすぐ入って抜ける形に直す。

    門の向きは、元のデータで道と 30 度ほどずれている所がある。道の線のまま進むと、開いている門でも側壁に当たる。"""
    way, apart = gate.axis(), lambda p, q: math.dist(p[:2], q[:2])
    inside = [i for i, p in enumerate(line) if apart(p, way[1]) < apart(way[0], way[1])]
    before, after = line[:inside[0]], line[inside[-1] + 1:]
    forward = (apart(before[-1], way[0]) <= apart(before[-1], way[2]) if before else
               not after or apart(after[0], way[2]) <= apart(after[0], way[0]))
    way = way if forward else way[::-1]
    return before + way[0 if before else 1:3 if after else 2] + after


def around(line, hall, margin=1.5):
    """建物のまん中を通る道を、近いほうの脇から回り込む形に直す。"""
    inside = [i for i, p in enumerate(line) if hall.covers(p, margin)]
    before, after = line[:inside[0]], line[inside[-1] + 1:]
    if not before or not after:
        return before + after
    w, d = hall.wide + margin, hall.deep + margin
    ways = []
    for side in (-1, 1):
        # 入る側と出る側の角を、同じ脇で結ぶ。
        ends = [(side * w, math.copysign(d, hall.local(p)[1])) for p in (before[-1], after[0])]
        way = [hall.world(*q) for q in (ends if ends[0] != ends[1] else ends[:1])]
        ways.append((sum(math.dist(a[:2], b[:2]) for a, b in zip([before[-1], *way], [*way, after[0]])), way))
    return before + min(ways, key=lambda w: w[0])[1] + after


def walkable(road, gates, halls):
    line = dense(road)
    crossed = [(through, g) for g in gates if any(map(g.covers, line))] + [(around, h) for h in halls if any(map(h.covers, line))]
    for change, building in crossed:
        line = change(line, building)
    return line if crossed else road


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
    gates, halls = buildings(scene)
    order = tour([walkable(r['xyz_m'], gates, halls) for r in scene['roads']] + [g.axis() for g in gates], start)
    # 出発点が道から離れている地図では、道までの間も点でつなぐ。点が遠いと、進んでいても引っかかりに数えられる。
    first = order[0][0]
    order[:1] = [(p, True) for p in dense([start, first], 2.)[0 if start[:2] != first[:2] else 1:]]
    points = [dict(to_cm(p), **({} if joined or i == 0 else {'jump': True})) for i, (p, joined) in enumerate(order)]
    length = sum(math.dist(a[:2], b[:2]) for (a, _), (b, joined) in zip(order, order[1:]) if joined)
    doc = {'points': points, 'length_m': round(length, 1), 'source': 'scene.json roads and gates'}
    (selected.generated / 'route_roads_cm.json').write_text(json.dumps(doc, ensure_ascii=False))
    print('route_roads_cm.json', len(points), 'points', doc['length_m'], 'm  jumps', sum('jump' in p for p in points))


def main():
    zk = runpy.run_path(str(ROOT / 'Scripts/Editor/zk_map.py'))
    selected = zk['Map'](ROOT) if 'unreal' in sys.modules else zk['command_map'](ROOT, sys.argv[1:])
    scene = selected.scene()
    if scene.get('roads'):
        write_tour(selected, scene)
    route = scene['route']
    if not route:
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
