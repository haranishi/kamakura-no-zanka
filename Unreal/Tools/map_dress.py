"""Blender と UE が同じ座標・足元・経路距離を使う。長さは m。"""
from collections import defaultdict
from math import atan, atan2, ceil, cos, degrees, dist, hypot, radians, sin, sqrt, tau
from random import Random

from map_fill import Footprints, projection, route_distance

STAGES = ("bridges", "pines", "torii", "berms", "tufts", "pavers", "lanterns", "gorinto",
          "jizo", "banners", "yards", "fences", "gardens", "tents", "beach_boats", "shore",
          "wet_banks", "rocks", "foam", "fields", "terrace", "racks", "straw", "understory", "burnt", "props")
FENCE_HEIGHT = {"bamboo": 1.2, "board": 1.5, "log": 1.}
FLOWERS = ("susuki", "kikyo", "ominaeshi", "yamayuri", "hamahirugao")
FIELD_MODELS = {"yoshi": "susuki", "utsugi": "shrub_01"}


def layers(scene):
    raw = scene.get("dressing") or {}
    dress = {k: raw.get(k) or [] for k in STAGES+("lanes",)}
    # 海辺の racks は港の道具で、稲架とは形が違う。
    if scene.get("world", {}).get("id") != "valley":
        dress["racks"] = []
    if scene.get("world", {}).get("id") != "kamakura-return":
        dress["burnt"] = []
    if (scene.get("atmosphere") or {}).get("sea") is None:
        dress.update(shore=[], beach_boats=[])
    return dress


def terrain_names(dress):
    names = ["SM_Dress_Bridge"+str(i) for i in range(len(dress["bridges"]))]
    for stage, key in (("berms", "Berms"), ("wet_banks", "Banks")):
        if dress[stage]:
            names.append("SM_Dress_"+key)
    return names


def near_view(points, view):
    if view.route:
        return near_route(points, view.route)
    if any(view.near(p) for p in points):
        return True
    for a, b in zip(points, points[1:]):
        if projection(view.spawn, a, b)[0] <= view.SPAWN:
            return True
        for cell in view.cover(a, b, 0):
            if any(near_route((a, b), road, view.ROAD) for road in view.cells.get(cell, ())):
                return True
    return False


def xyz(r):
    return r["east"], r["north"], r.get("pivot_up_m", r["up"])


# 川の岩を縦へ伸ばす限り（幅に対する高さ）。深い川で川床まで伸ばすと、水から出る先だけが背びれのように尖る。
ROCK_TALL = 1.2


def rock_body(r, bed):
    """岩の (底の高さ, 高さ)。水の上に出る高さは変えず、底だけを川床へ近づける。"""
    low = xyz(r)[2]
    top = low + r["height_m"]
    base = min(low, max(bed-.10*r["height_m"], top-ROCK_TALL*r["width_m"]))
    return base, top-base


def mix(a, b, t):
    return tuple(x+(y-x)*t for x, y in zip(a, b))


def prop_rotation(row):
    """Web の YXZ を、ローカル +X が東、+Y が南の UE の yaw, pitch, roll（度）に直す。"""
    x,z = row["tilt_x_rad"],row["tilt_z_rad"]
    # bearing+90 の手前で見ると、Web の X, Z 回転後の +X は (cz, sx*sz, cx*sz)。
    # UE は pitch → roll の順に軸を決めるので、両方傾くと yaw にも補正が要る。
    sx,cx,sz,cz = sin(x),cos(x),sin(z),cos(z)
    yaw = row["bearing"]+90.+degrees(atan2(sx*sz,cz))
    pitch = atan2(cx*sz,hypot(cz,sx*sz))
    roll = atan2(sx,cx*cz)
    return yaw,degrees(pitch),degrees(roll)


def span(a, b, transverse=0.):
    """UE のローカル +X を両端に通す。+Y（キット南）方向の勾配も残す。"""
    e, n, z = (y-x for x, y in zip(a, b))
    length = hypot(e, n)
    if not length:
        raise ValueError("水平の長さがない")
    pitch = atan2(z, length)
    return (mix(a, b, .5), degrees(atan2(e, n)), degrees(pitch),
            -degrees(atan(transverse*cos(pitch))), hypot(length, z))


def near_route(points, route, limit=60.):
    """長い橋の端だけが範囲に入る場合も拾う。"""
    if any(route_distance(p, route) <= limit for p in points):
        return True
    for a, b in zip(points, points[1:]):
        if any(projection(p, a, b)[0] <= limit for p in route):
            return True
        # 両方の線分が直径より長いときは、端点が遠くても交わり得る。
        def side(x, y, z):
            return (y[0]-x[0])*(z[1]-x[1])-(y[1]-x[1])*(z[0]-x[0])
        for p, q in zip(route, route[1:]):
            if side(a,b,p)*side(a,b,q) < 0 and side(p,q,a)*side(p,q,b) < 0:
                return True
    return False


def bridge_profile(row, ground):
    """道パッチの無い両岸だけ床板を持ち上げ、欄干・橋脚も同量ずらす。"""
    path = row["deck_m"]
    a, b = path[0], path[-1]
    length = dist(a[:2], b[:2])
    de, dn = (b[0]-a[0])/length, (b[1]-a[1])/length
    half = row["width_m"]/2
    # 斜めに横切る岸の頂部は橋の中心線や床板の継ぎ目から外れる。
    # 幅方向も約6 cm間隔で測り、隣り合う2断面を結んだ板の中間での食い込みも調べる。
    cells = ceil(2*half/.06)
    offsets = [(dn*u,-de*u) for u in (half*(2*i/cells-1) for i in range(cells+1))]

    def gap(p):
        e,n,h = p
        return max(ground(e+x,n+y) for x,y in offsets)+.045-h

    rise = [max(0.,gap(p)) for p in path]
    for i, (p, q) in enumerate(zip(path, path[1:])):
        steps = ceil(dist(p[:2],q[:2])/.06)
        extra = 0.
        for j in range(1,steps):
            t = j/steps
            extra = max(extra,gap(mix(p,q,t))-(1-t)*rise[i]-t*rise[i+1])
        rise[i] += extra
        rise[i+1] += extra
    # 取り付けの端は元の地面に寄せたまま、内部の勾配変化を抑える。
    for seq in (range(1,len(path)), range(len(path)-2,-1,-1)):
        for i in seq[:-1]:
            j = i-seq.step
            rise[i] = max(rise[i], rise[j]-.19*dist(path[i][:2],path[j][:2]))

    def raised(point):
        e,n,z = point
        f = projection(point, a, b)[3]*(len(path)-1)
        i = min(int(f), len(path)-2)
        return e,n,z+rise[i]+(f-i)*(rise[i+1]-rise[i])
    return [raised(p) for p in path], raised


def berm_surface(rows):
    """1枚に結合する断面列。両側で頂点の並びが逆になる。"""
    points, triangles, slots = [], [], []
    for row in rows:
        a,b = row["sections_m"]
        if len(a) != len(b) or len(a) < 2:
            raise ValueError("土手の断面数が違う")
        start = len(points)
        points.extend(a+b)
        for j in range(len(a)-1):
            p, q = start+j, start+j+len(a)
            for face in ((p,p+1,q), (q,p+1,q+1)):
                x,y,z = (points[i] for i in face)
                area = (y[0]-x[0])*(z[1]-x[1])-(y[1]-x[1])*(z[0]-x[0])
                triangles.append(face if area > 0 else face[::-1])
                slots.append("grass" if 2 <= j <= 4 else "soil")
    return points, triangles, slots


def bank_surface(rows, ground):
    """左右の岸から陸側へ帯を張る。曲がり角では隣の断面と外端を共有する。"""
    normals = defaultdict(list)
    for row in rows:
        a,b = row["xyz_m"]
        scale = (1 if row["side"] == "left" else -1)/dist(a[:2], b[:2])
        normal = (a[1]-b[1])*scale, (b[0]-a[0])*scale
        for p in (a,b):
            normals[row["side"],tuple(p[:2])].append(normal)

    def outward(row, p):
        x,y = map(sum, zip(*normals[row["side"],tuple(p[:2])]))
        length = hypot(x,y)
        return x/length, y/length

    points, faces = [], []
    for row in rows:
        a,b = row["xyz_m"]
        m,n = outward(row,a),outward(row,b)
        # 急な内曲がりでは両端の法線が交わる手前で止め、護岸の折り返しを防ぐ。
        width = row["width_m"]
        turn = m[0]*n[1]-m[1]*n[0]
        if turn:
            for x,y in (m,n):
                reach = ((b[0]-a[0])*y-(b[1]-a[1])*x)/turn
                if 0 < reach <= width:
                    width = .95*reach
        steps = ceil(dist(a[:2],b[:2])/.32)
        for i in range(steps+1):
            e,north,_ = mix(a,b,i/steps)
            x,y = mix(m,n,i/steps)
            for j in range(6):
                offset = width*j/5
                u,v = e+x*offset,north+y*offset
                # 帯の陸側はわずかに潜らせる。
                z = ground(u,v)+(.022 if j < 5 else -.018)
                p = len(points)
                points.append((u,v,z))
                if i and j:
                    for face in ((p-7,p-1,p),(p-7,p,p-6)):
                        faces.append(face if row["side"] == "left" else face[::-1])
    return points, faces, ["wet"]*len(faces)


def field_points(row, blocked, *, skip_full=False):
    """書き出しは株ごとの座標を持たない。10 m セルと群れの半径内で株を復元。"""
    ix, iz = row["cell"]
    rng = Random(f'{row["seed"]}/{ix}/{iz}/{row["kind"]}')
    e,n = row["east"],row["north"]
    radius = row["radius_m"]
    chosen = []
    gap = min(.35, radius/sqrt(row["count"])*.6)
    for _ in range(row["count"]):
        for trial in range(80):
            angle, r = rng.random()*tau, sqrt(rng.random())*radius
            x,y = e+cos(angle)*r,n+sin(angle)*r
            if not (0 <= x-10*ix <= 10 and 0 <= -y-10*iz <= 10):
                continue
            if blocked(x,y) or (trial < 50 and any(hypot(x-a,y-b)<gap for a,b in chosen)):
                continue
            break
        else:
            # 単独株や空地が無い群れでも、別区画へは移さない。
            x,y = e,n
            if blocked(x,y):
                if not chosen:
                    if skip_full:
                        return
                    raise ValueError("草花の区画に空きがない")
                x,y = chosen[-1]
        chosen.append((x,y))
        yield x,y,rng.random()*360,rng.uniform(.79,1.21)


def shore_point(row, bridges):
    """橋の上へ突き出す岸辺の草と石は、近い欄干の外へ寄せる。"""
    e,n,z = xyz(row)
    for bridge in bridges:
        a,b = bridge["deck_m"][0],bridge["deck_m"][-1]
        length = dist(a[:2],b[:2])
        x,y = (b[1]-a[1])/length,(a[0]-b[0])/length
        across = (e-a[0])*x+(n-a[1])*y
        along = (n-a[1])*x-(e-a[0])*y
        edge = bridge["width_m"]/2+row["width_m"]*.5+.14
        if -.3 <= along <= length+.3 and abs(across)<edge:
            offset = (edge if across>=0 else -edge)-across
            e,n = e+x*offset,n+y*offset
    return e,n


class Clearance(Footprints):
    """第1段の空間索引だけを共用する。既存の施設や川の除去判定は再実行しない。"""
    def __init__(self, dress):
        self.cells = defaultdict(list)
        for key in ("bridges", "berms", "fences", "lanes", "wet_banks"):
            for row in dress.get(key, ()):
                path = row["deck_m"] if key == "bridges" else row["xyz_m"]
                for a,b in zip(path,path[1:]):
                    w = row["depth_m"] if key == "fences" else row["width_m"]
                    e,n,_ = mix(a,b,.5)
                    if key == "wet_banks":
                        sign = 1 if row["side"] == "left" else -1
                        offset = sign*w/2/dist(a[:2],b[:2])
                        e,n = e+(a[1]-b[1])*offset,n+(b[0]-a[0])*offset
                    self.rectangle(e,n,w,dist(a[:2],b[:2]),span(a,b)[1])
        for row in dress.get("torii", ()):
            for e,n,_ in row["posts_m"]:
                radius = row["post_radius_m"]*1.35
                self.box(e,n,radius,radius,1.,0.)
        for key in ("pavers", "gardens", "tents", "beach_boats", "shore", "rocks",
                    "terrace", "racks", "straw", "burnt"):
            for row in dress.get(key, ()):
                pos = shore_point(row,dress.get("bridges", ())) if key=="shore" else xyz(row)[:2]
                self.rectangle(*pos,row["width_m"],row.get("depth_m",row["width_m"]),row["bearing"])
        for key, radius in (("lanterns",.4),("gorinto",.3),("jizo",.25),("yards",.61),("pines",.36),("banners",.1)):
            for row in dress.get(key, ()):
                r = radius*row.get("scale",1.)
                self.box(*xyz(row)[:2],r,r,1.,0.)

    def rectangle(self,e,n,width,depth,bearing):
        t = radians(bearing)
        self.box(e,n,width/2,depth/2,cos(t),sin(t))


def planting_blocked(scene, kit, cut):
    roads = Footprints(scene)
    sizes = {m["source_type"]:m["dimensions_m"] for m in kit["models"]}
    for h in scene.get("houses", []):
        w,d,_ = sizes[h["house_type"]]
        a = radians(h["bearing"])
        roads.box(h["east"],h["north"],w*h["scale"]["east"]/2,d*h["scale"]["north"]/2,cos(a),sin(a))
    # 第1段の除去対象から外れている浄智寺も、新しく植える株は避ける。
    for f in scene.get("facilities", []):
        if f["facility"] == "jochiji":
            a = radians(f["bearing"])
            roads.box(f["east"],f["north"],f["width_m"]/2,f["depth_m"]/2,cos(a),sin(a))
    for path in scene.get("roads", []):
        width = path["width_m"]
        for a,b in zip(path["xyz_m"],path["xyz_m"][1:]):
            e,n = mix(a,b,.5)[:2]
            roads.register(e,n,(dist(a[:2],b[:2])+width)/2,(a,b,width,width))
    route = scene.get("route") or []
    for a,b in zip(route,route[1:]):
        e,n = mix(a,b,.5)[:2]
        roads.register(e,n,(dist(a[:2],b[:2])+max(a[3],b[3]))/2,(a,b,a[3],b[3]))

    if (scene.get("dressing") or {}).get("understory"):
        paddy = scene.get("paddy") or {}
        radius = paddy.get("cell_m",1)/2
        for key in ("groups","stubble"):
            for group in paddy.get(key,()):
                for e,n in group["cells_m"]:
                    roads.box(e,n,radius,radius,1.,0.)

    def blocked(x,y):
        return cut.contains(x,y) or roads.contains(x,y)

    return blocked


def planting(scene, kit):
    dress = layers(scene)
    cut = Clearance(dress)
    if not dress["fields"]:
        return [],cut
    blocked = planting_blocked(scene,kit,cut)
    route = scene.get("route")
    # 植え替えても、株の位置を決める種は元の花のまま。
    groups = [(FIELD_MODELS.get(r["kind"], r["kind"]), list(field_points(r,blocked,skip_full=not route)))
              for r in dress["fields"]]
    for _,plants in groups:
        for x,y,_,_ in plants:
            cut.box(x,y,.09,.09,1.,0.)
    return groups,cut


def surface_sample(vertices, faces):
    """面上の高さ。土手と水面の元三角形を使い、浮きと埋まりを避ける。"""
    def sample(e,n):
        for i,j,k in faces:
            a,b,c = vertices[i],vertices[j],vertices[k]
            if not (min(a[0],b[0],c[0]) <= e <= max(a[0],b[0],c[0])
                    and min(a[1],b[1],c[1]) <= n <= max(a[1],b[1],c[1])):
                continue
            de,dn = e-a[0],n-a[1]
            x,y = b[0]-a[0],b[1]-a[1]
            u,v = c[0]-a[0],c[1]-a[1]
            area = x*v-y*u
            if not area:
                continue
            t,s = (de*v-dn*u)/area,(dn*x-de*y)/area
            if min(t,s,1-t-s) >= -1e-7:
                return a[2]+t*(b[2]-a[2])+s*(c[2]-a[2])
    return sample


def rapids(row, water):
    """川を横切る白波の帯を、水面に沿う小さな波へ分ける。1 枚の細い板のままだと、昼は水に張ったひもに見える。"""
    e,n,_ = xyz(row)
    s,c = sin(radians(row["bearing"])),cos(radians(row["bearing"]))
    rng = Random(repr((e,n)))
    # 流れに沿って長い瀬は、間をあけた何本もの波にする。
    lines,parts = max(1,round(row["length_m"]/2.4)),[]
    for line in range(lines):
        bend = rng.uniform(0,tau)
        side = -row["width_m"]/2
        while side < row["width_m"]/2:
            width,length = rng.uniform(.8,2.1),rng.uniform(.5,1.3)
            mid = side+width/2
            down = ((line+.5)/lines-.5)*row["length_m"]+.45*sin(.9*mid+bend)+rng.uniform(-.25,.25)
            x,y = e+mid*c+down*s,n-mid*s+down*c
            back,z,front = (water(x+d*s,y+d*c) for d in (-length/2,0.,length/2))
            if rng.random() < (.75 if lines==1 else .4) and None not in (back,z,front):
                parts.append(dict(row,east=x,north=y,pivot_up_m=z,width_m=width,length_m=length,slope=(front-back)/length))
            side += width*rng.uniform(.8,1.3)
    return parts


def grounded(row, ground):
    e,n,z = xyz(row)
    return e,n,ground(e,n)+(z-row["up"])


def boat_pose(row, ground):
    # 既存の kobune は船首が -X。北軸を bearing に向けると船首は bearing+180。
    e,n,z = grounded(row,ground)
    pitch,roll = row["tilt_x_rad"],-row["tilt_z_rad"]
    yaw = radians(row["bearing"])
    # 船底の基準点から少し沈め、同じ姿勢で積荷の基準点も移す。
    z -= .085
    forward = -.56*sin(pitch)*cos(roll)
    right = .56*sin(roll)
    cargo = (e+forward*sin(yaw)+right*cos(yaw),n+forward*cos(yaw)-right*sin(yaw),
             z+.56*cos(pitch)*cos(roll))
    return (e,n,z),cargo,(row["bearing"],degrees(pitch),degrees(roll))
