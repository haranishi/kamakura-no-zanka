"""地物の形と位置。UE と Blender で共用する。座標は東・北・上の m。"""
from array import array
from collections import defaultdict
import math
from random import Random
import struct
import sys


def heights(folder, land):
    """地形の高さの生の値。行が東、列が北。"""
    samples = array("H", (folder / "height_r16.raw").read_bytes())
    if sys.byteorder != "little":
        samples.byteswap()
    if len(samples) != land["size"]**2 or (land["column"], land["row"]) != ("north", "east"):
        raise ValueError("地形の格子が違う")
    return samples


def elevation(folder, land):
    samples = heights(folder, land)
    n, origin = land["size"], land["origin_m"]
    de, dn = (land.get("spacing_"+k+"_m", land.get("spacing_m")) for k in ("east", "north"))

    def sample(east, north):
        row = min(n-1, max(0, (east-origin["east"])/de))
        col = min(n-1, max(0, (north-origin["north"])/dn))
        i, j = min(n-2, int(row)), min(n-2, int(col))
        u, v = row-i, col-j
        p = i*n+j
        raw = ((1-u)*((1-v)*samples[p]+v*samples[p+1]) +
               u*((1-v)*samples[p+n]+v*samples[p+n+1]))
        return (raw-32768)/128 + origin.get("up", 0.)
    return sample


def river_mesh(river):
    """左右の岸を共有する帯。V は下流への道のり。曲がっても横断面の全幅を保つ。"""
    path, width, water = (river[k] for k in ("xy_m", "width_m", "water_elev_m"))
    if len(path) < 2 or len(width) != len(path) or len(water) != len(path) or min(width) <= 0:
        raise ValueError("川の断面数または幅が不正")
    verts, faces, uv = [], [], []
    distance = 0.
    for i, ((e, n), w, z) in enumerate(zip(path, width, water)):
        a, b = path[max(0, i-1)], path[min(i+1, len(path)-1)]
        length = math.dist(a, b)
        if not length or (i and not math.dist(path[i-1], path[i])):
            raise ValueError("川の点が重複")
        de, dn = (b[0]-a[0])/length, (b[1]-a[1])/length
        if i:
            distance += math.dist(path[i-1], path[i])
            j = 2*i
            faces.extend(((j-2, j-1, j), (j, j-1, j+1)))
        for side in (1, -1):
            verts.append((e-side*dn*w/2, n+side*de*w/2, z))
            uv.append(((1-side)/2, distance/4))
    return verts, faces, uv


def crag_mesh(crag, ground):
    """四隅を結ぶ格子を地形へ落とし、傾いた地層の高さごとに露頭を切り出す。"""
    polygon = crag["xy_m"]
    if len(polygon) != 4:
        # 峠の五角形は重心と各辺の中点を結び、輪郭に沿う四角形に分ける。
        center = tuple(sum(axis)/len(polygon) for axis in zip(*polygon))
        mids = [tuple((x+y)/2 for x,y in zip(p,q)) for p,q in zip(polygon, polygon[1:]+polygon[:1])]
        verts, faces = [], []
        for i, p in enumerate(polygon):
            part = dict(crag, xy_m=[p, mids[i], center, mids[i-1]])
            points, tris = crag_mesh(part, ground)
            start = len(verts)
            faces.extend(tuple(j+start for j in face) for face in tris)
            verts.extend(points)
        return verts, faces
    a, b, c, d = polygon
    cell, step = crag["cell_m"], crag["step_m"]
    nx, ny = [max(1, round(math.dist(a, p)/cell)) for p in (b, d)]
    angle = math.radians(crag["grain_deg"])
    slope = math.tan(math.radians(crag["dip_deg"]))
    rng = Random(crag["id"])
    base = ground(*a)
    grid = {}
    for i in range(nx+1):
        for j in range(ny+1):
            u = (i+(rng.uniform(-.19, .19) if 0 < i < nx else 0))/nx
            v = (j+(rng.uniform(-.16, .16) if 0 < j < ny else 0))/ny
            e, n = ((1-v)*((1-u)*x+u*y)+v*((1-u)*t+u*z) for x,y,z,t in zip(a,b,c,d))
            dip = slope*((e-a[0])*math.cos(angle)-(n-a[1])*math.sin(angle))
            grid[i,j] = e, n, ground(e, n), dip
    verts, faces = [], []
    for i in range(nx):
        for j in range(ny):
            pts = [grid[p] for p in ((i,j),(i+1,j),(i+1,j+1),(i,j+1))]
            middle = [sum(p[k] for p in pts)/4 for k in range(4)]
            e, n, h, tilt = middle
            course = math.ceil((h-base-tilt)/step)
            z = base+course*step+crag["lift_m"]+crag.get("rise_m", 0)*j/ny
            low = min(p[2] for p in pts)-.65
            start = len(verts)
            # 腰を張らせて継ぎ目を閉じ、上端に狭い面取りを入れる。
            for scale, drop in ((1.03, None), (1.04, .28), (.87, .07), (.69, 0)):
                for x,y,_,dip in pts:
                    top = low if drop is None else max(low+.13, z+dip-drop+rng.uniform(-.048,.048))
                    verts.append((e+(x-e)*scale, n+(y-n)*scale, top))
            for ring in range(3):
                for k in range(4):
                    p, q = start+4*ring+k, start+4*ring+(k+1)%4
                    faces.extend(((p,q,q+4),(p,q+4,p+4)))
            faces.extend(tuple(start+k for k in f) for f in ((0,2,1),(0,3,2),(12,13,14),(12,14,15)))
    return verts, faces


def projection(point, a, b):
    dx, dy = b[0]-a[0], b[1]-a[1]
    t = max(0., min(1., ((point[0]-a[0])*dx+(point[1]-a[1])*dy)/(dx*dx+dy*dy or 1)))
    x, y = a[0]+t*dx, a[1]+t*dy
    return math.hypot(point[0]-x, point[1]-y), x, y, t


def route_distance(point, route):
    if len(route) == 1:
        return math.dist(point[:2], route[0][:2])
    return min((projection(point, p, q)[0] for p,q in zip(route, route[1:])), default=math.inf)


class ViewArea:
    SPAWN = 220.
    ROAD = 30.

    def __init__(self, scene):
        self.route = scene.get("route") or []
        self.cells = defaultdict(list)
        for road in scene.get("roads", []):
            path = road["xyz_m"]
            if len(path) == 1:
                path = path*2
            for a, b in zip(path, path[1:]):
                for cell in self.cover(a, b, self.ROAD):
                    self.cells[cell].append((a, b))
        if not self.route:
            s = next(s for s in scene["sites"] if s["id"] == "spawn")
            self.spawn = s["east"], s["north"]

    def cover(self, a, b, pad):
        def axis(x, y):
            return range(math.floor((min(x,y)-pad)/(2*self.ROAD)),
                         math.floor((max(x,y)+pad)/(2*self.ROAD))+1)
        for i in axis(a[0], b[0]):
            for j in axis(a[1], b[1]):
                yield i, j

    def road(self, point):
        """いちばん近い道までの距離。ROAD より遠ければ無限大。"""
        cell = next(self.cover(point, point, 0))
        nearest = min((projection(point, a, b)[0] for a,b in self.cells.get(cell, ())), default=math.inf)
        return nearest if nearest <= self.ROAD else math.inf

    def distance(self, point):
        if self.route:
            return route_distance(point, self.route)
        return min(math.dist(point[:2], self.spawn), self.road(point))

    def near(self, point, limit=60.):
        return self.distance(point) <= (limit if self.route else self.SPAWN)


def river_models(scene, prologue):
    return [("SM_Namerigawa" if prologue and i == 0 else "SM_River_"+str(i), river)
            for i, river in enumerate(scene.get("rivers", []))]


def works_for(scene):
    works = scene.get("works") or {}
    result = {k: works.get(k) or [] for k in ("rocks", "fences", "crags", "piers", "moorings")}
    if (scene.get("atmosphere") or {}).get("sea") is None:
        result.update(moorings=[], piers=[])
    return result


def night(scene):
    return (scene.get("atmosphere") or {}).get("time", "dusk") in ("dusk", "night")


def river_level(point, river):
    path = river["xy_m"]
    (dist, _, _, t), j = min((projection(point,a,b), i) for i,(a,b) in enumerate(zip(path,path[1:])))

    def between(key):
        a,b = river[key][j:j+2]
        return a+(b-a)*t
    if dist <= between("width_m")/2:
        return between("water_elev_m")


def fence_path(fence, ground, spacing=2.4):
    """急に折れる斜面だけ杭を増やす。両端の標高を上下の横木で共有する。"""
    def at(x, y):
        return x, y, ground(x,y)

    def split(a, b):
        mid = at((a[0]+b[0])/2, (a[1]+b[1])/2)
        if math.dist(a[:2],b[:2]) > .5 and abs(mid[2]-(a[2]+b[2])/2) > .12:
            yield from split(a, mid)
            yield from split(mid, b)
        else:
            yield b

    points = fence["xy_m"]
    p = at(*points[0])
    yield p
    for a,b in zip(points, points[1:]):
        count = math.ceil(math.dist(a,b)/spacing)
        for i in range(1,count+1):
            q = at(*(x+(y-x)*i/count for x,y in zip(a,b)))
            yield from split(p,q)
            p = q


def rail_transform(a, b, height):
    # 横木の原点は長さの1/4。UE のローカル Z を下の杭から次の杭へ向ける。
    x,y,z = (p+.25*(q-p) for p,q in zip(a,b))
    de,dn,dz = (q-p for p,q in zip(a,b))
    yaw = math.degrees(math.atan2(de,dn))
    pitch = math.degrees(math.atan2(dz,math.hypot(de,dn)))-90
    return (x,y,z+height), yaw, pitch, math.dist(a,b)/2.4


def facility(f, roads):
    e, n, bearing = f["east"], f["north"], f["bearing"]
    part, site = f["part"], f["facility"]
    if f.get("ruin") == "burnt" or f["node"].endswith(":burnt"):
        name = "SM_Fill_Burnt"
    elif part == "hall":
        if site == "daibutsuden":
            name = "SM_Fill_GreatHall"
        elif site in ("kenchoji", "jochiji"):
            name = "SM_Jochiji_Butsuden"
        else:
            name = "SM_Fill_Mai" if "舞殿" in f["node"] else "SM_Fill_Hall"
    elif part == "gate":
        name = "SM_Fill_Gate" if site == "daibutsuden" else "SM_Jochiji_Sanmon"
    else:
        name = {"romon": "SM_Fill_Romon", "torii": "SM_Fill_Torii",
                "stairs": "SM_Fill_Stairs", "buddha": "SM_daibutsu"}[part]
    # 道が中心を貫くときは道の入口側を使う。正面が南なので奥行き軸の逆を道に向ける。
    dist, x, y, _, road = min(((*projection((e,n), p, q), r["id"])
                               for r in roads for p,q in zip(r["xyz_m"], r["xyz_m"][1:])),
                              default=(math.inf, e, n, 0., None))
    if dist < .01:
        x, y = next(r for r in roads if r["id"] == road)["xyz_m"][0][:2]
    t = math.radians(bearing)
    if (x-e)*math.sin(t)+(y-n)*math.cos(t) > 0:
        bearing = (bearing+180) % 360
    if part == "stairs":
        e += math.sin(math.radians(bearing))*f["depth_m"]/2
        n += math.cos(math.radians(bearing))*f["depth_m"]/2
    return name, e, n, bearing, road


def rocks(group):
    """線は弧長で等分してから帯幅内を揺らす。円は面積で一様に選ぶ。"""
    rng = Random(group["id"])
    count = group["count"]
    if group["shape"] == "line":
        path = group["xy_m"]
        spans = [(p, q, math.dist(p, q)) for p,q in zip(path, path[1:]) if p != q]
        length = sum(s[2] for s in spans)
    for i in range(count):
        if group["shape"] == "disc":
            angle = rng.random()*math.tau
            radius = group["radius"]*math.sqrt(rng.random())
            e, n = group["x"]+radius*math.sin(angle), group["y"]+radius*math.cos(angle)
        elif group["shape"] == "line":
            along = (i+rng.random())*length/count
            for p,q,span in spans:
                if along <= span:
                    break
                along -= span
            cross = group["width"]*(rng.random()-.5)
            x,y = (q[0]-p[0])/span, (q[1]-p[1])/span
            e, n = p[0]+along*x-cross*y, p[1]+along*y+cross*x
        else:
            raise ValueError(group["shape"])
        yield e, n, rng.uniform(*group["size_m"]), rng.random()*360, rng.randrange(3)


class Footprints:
    """既存の散布を撒き直さず、足元にある株だけを探すための索引。"""
    def __init__(self, scene):
        self.cells = defaultdict(list)
        for f in scene.get("facilities", []):
            if f["facility"] == "jochiji":
                continue
            _, e, n, yaw, _ = facility(f, scene["roads"])
            t = math.radians(yaw)
            self.box(e, n, f["width_m"]/2, f["depth_m"]/2, math.cos(t), math.sin(t))
        piers = (scene.get("works") or {}).get("piers", [])
        if "atmosphere" in scene and scene["atmosphere"].get("sea") is None:
            piers = []
        for pier in piers:
            a,b = pier["xy_m"]
            length = math.dist(a,b)
            self.box((a[0]+b[0])/2, (a[1]+b[1])/2, pier["width_m"]/2, length/2,
                     (b[1]-a[1])/length, (b[0]-a[0])/length)
        for r in scene.get("rivers", []):
            for a,b,w,v in zip(r["xy_m"], r["xy_m"][1:], r["width_m"], r["width_m"][1:]):
                self.register((a[0]+b[0])/2, (a[1]+b[1])/2, (math.dist(a,b)+max(w,v))/2,
                              (a,b,w,v))

    def register(self, e, n, r, item):
        for i in range(math.floor((e-r-1)/8), math.floor((e+r+1)/8)+1):
            for j in range(math.floor((n-r-1)/8), math.floor((n+r+1)/8)+1):
                self.cells[i,j].append(item)

    def box(self, e, n, w, d, c, s):
        self.register(e, n, math.hypot(w,d), (e,n,w,d,c,s))

    def contains(self, e, n, pad=.1):
        for item in self.cells.get((math.floor(e/8), math.floor(n/8)), ()):
            if len(item) == 4:
                a,b,w,v = item
                dist,_,_,t = projection((e,n), a,b)
                if dist <= (w+(v-w)*t)/2+pad:
                    return True
            else:
                x,y,w,d,c,s = item
                if abs((e-x)*c-(n-y)*s) <= w+pad and abs((e-x)*s+(n-y)*c) <= d+pad:
                    return True
        return False


def write_clearance(filename, regions, pad, bounds=None):
    # 白い外周を保ち、長方形でも北が右・東が下の向きを変えない。
    e, n, de, dn = -512., -512., .5, .5
    if bounds:
        e, n = bounds["west"], bounds["south"]
        de, dn = (bounds["east"]-e)/2048, (bounds["north"]-n)/2048

    def pixels(i, start, step):
        lo, hi = (math.ceil((j*8-start)/step-.5) for j in (i, i+1))
        return range(max(0, lo), min(2048, hi))

    mask = bytearray([255])*(2048**2)
    for i, j in regions.cells:
        cols = pixels(j, n, dn)
        for y in pixels(i, e, de):
            for x in cols:
                if regions.contains(e+(y+.5)*de, n+(x+.5)*dn, pad):
                    mask[y*2048+x] = 0
    rgb = bytearray(3*len(mask))
    for i in range(3):
        rgb[i::3] = mask
    filename.write_bytes(struct.pack("<BBB9xHHBB", 0, 0, 2, 2048, 2048, 24, 32)+rgb)
