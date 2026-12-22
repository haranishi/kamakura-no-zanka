"""昼の地図の外の地面と、遠い山並み。

地図のデータは山の方位・幅・高さの角度しか持たないので、稜線と尾根は乱数で起こす。序幕は球をつぶした丘のまま。
夕闇では影絵になって分からないが、昼は日が当たって丸い盆に見える。
"""
import math
from pathlib import Path
from random import Random
import runpy

STEPS, ROWS = 120, 16
AROUND = 720  # 1 周つながった山並みの刻み
# 手前の山ほど低い霞をまとうので、奥行き 0（いちばん手前）から 1 までを距離に直して、青みの差は空気に任せる。
NEAR_M, FAR_M = 9000., 22000.
KIND_DEPTH = dict(headland=0., island=.3, range=.6)
# 地図の外の地面。1 辺の点の数と、ふちからの距離。負の距離は地面の下へ差し込む分で、継ぎ目に空が覗くのを防ぐ。
SIDE = 64
# 最後の輪は、高い所からも地平線とのすき間が 1 画素に収まる遠さ。
RINGS = (-12., 0., 40., 130., 320., 700., 1400., 2600., 4800., 9000., 16000., 26000., 60000., 140000.)
# 地面の色から、霞んだ山の色へ移り終わる距離
FADE_M = 5000.


def field(seed):
    """0〜1 のなめらかな乱数の面。"""
    corners = {}

    def corner(x, y):
        if (x, y) not in corners:
            corners[x, y] = Random('%s:%d:%d' % (seed, x, y)).random()
        return corners[x, y]

    def value(x, y):
        a, b = math.floor(x), math.floor(y)
        u, v = ((t*t*(3-2*t)) for t in (x-a, y-b))
        low, high = (corner(a, c)*(1-u) + corner(a+1, c)*u for c in (b, b+1))
        return low*(1-v) + high*v
    return value


def ridge(item):
    """(東, 北, 上) の点と面。見る人から見た稜線のいちばん高い所が、データの角度になる。"""
    noise = field('%s:%s' % (item['bearing_deg'], item['width_deg']))
    depth = item.get('depth')
    away = NEAR_M + (FAR_M-NEAR_M)*(KIND_DEPTH[item['kind']] if depth is None else depth)
    rows = []
    for i in range(STEPS+1):
        t = i/STEPS
        crest = min(1., 7*t, 4*(1-t))*(.2 + .8*(.77*noise(5.7*t, 0.) + .23*noise(17.3*t, 9.)))
        for j in range(ROWS+1):
            s = 2*j/ROWS-1
            flank = (1-abs(s))**1.2
            # 谷は中腹で深く、稜線とふもとで消える。
            gully = 1-.9*abs(s)*flank*noise(26*t+.8*s, 20+2*s)
            rows.append((t, s, away*(1+.2*s), crest*flank*gully))
    peak = max(up/r for _, _, r, up in rows)
    top = math.tan(math.radians(item['height_deg']))/peak
    points = []
    for t, s, r, up in rows:
        turn = math.radians(item['bearing_deg']+(t-.5)*item['width_deg'])
        # ふもとは地平線の下まで下ろす。高い所から見下ろしても、山が宙に浮かない。
        points.append((r*math.sin(turn), r*math.cos(turn), top*(up-.5*s**4)))
    faces = []
    for i in range(STEPS):
        for j in range(ROWS):
            a = i*(ROWS+1)+j
            b = a+ROWS+1
            faces += [(a, b, a+1), (a+1, b, b+1)]
    return points, faces


def crest_deg(item, turn):
    """見る人から見た、その方角（ラジアン・時計回り）の稜線の仰角。"""
    heights = item.get('heights_deg')
    if not heights:
        return item['height_deg']
    at = (turn/math.tau - item.get('bearing_deg', 0.)/360) % 1. * len(heights)
    k = int(at)
    return heights[k % len(heights)]*(1-at+k) + heights[(k+1) % len(heights)]*(at-k)


def ring(item):
    """1 周つながった山並みの (東, 北, 上) の点と面。稜線の高さは heights_deg のとおり。
    away_m（m）があれば、その近さに置く。近い山は木立ちが見分けられるので、稜線を木の高さほど波立たせる。"""
    noise = field('ring:%s' % item['depth'])
    near = item.get('away_m')
    away = near or NEAR_M + (FAR_M-NEAR_M)*item['depth']
    points, faces = [], []
    for i in range(AROUND):
        turn = math.tau*i/AROUND
        e, n = math.sin(turn), math.cos(turn)
        top = away*math.tan(math.radians(crest_deg(item, turn)))
        if near:
            top += sum(rise*(noise(e*away/size, n*away/size+size)-.5) for size, rise in ((90., 24.), (24., 12.)))
        for j in range(ROWS+1):
            s = 2*j/ROWS-1
            flank = (1-abs(s))**1.2
            gully = 1-.9*abs(s)*flank*noise(24*e+.8*s, 24*n+2*s)
            r = away*(1+.2*s)
            points.append((r*e, r*n, top*flank*gully-max(.5*top, 600.)*s**4))
            if j < ROWS:
                a, b = i*(ROWS+1)+j, (i+1) % AROUND*(ROWS+1)+j
                faces += [(a, b, a+1), (a+1, b, b+1)]
    return points, faces


def low_hills(wet):
    """どの方角にも低い山を 1 周置く。山も森も無い方角では、地平線に霧の色だけの青い線が見えるため。wet は海へ開く方角（度）。"""
    noise, count = field('low'), 120
    heights = []
    for k in range(count):
        turn = math.tau*k/count
        gap = min([180.]+[abs((360*k/count-b+180) % 360-180) for b in wet])
        # 海の側では水面の下へ沈める。岬のように、だんだん低くする。
        heights.append(-.6+(1.05+.9*noise(5+4*math.sin(turn), 5+4*math.cos(turn)))*min(1., gap/20))
    return dict(kind='ring', depth=1., heights_deg=heights)


def ranges(items):
    """山並み全部の点と面、点ごとの (山の色へ移る割合, 霞の割合)。
    霞はふもとで 1、稜線で 0 にして、山が野の霞から立ち上がるようにする。近い山（away_m）は外の地面と同じ扱いで、霞の濃さは距離だけで決まる。"""
    points, faces, uv = [], [], []
    for item in items:
        more, tris = (ring if item['kind'] == 'ring' else ridge)(item)
        faces += [tuple(k+len(points) for k in tri) for tri in tris]
        points += more
        if item.get('away_m'):
            uv += [(min(1., item['away_m']/FADE_M), 1.)]*len(more)
            continue
        for e, n, up in more:
            top = math.tan(math.radians(crest_deg(item, math.atan2(e, n))))
            uv.append((1., (1-min(1., max(0., up/math.hypot(e, n)/top)))**2 if top > 0 else 1.))
    return points, faces, uv


def rim(land, inset=0.):
    """地図のふちを北西から右回りにたどる (東, 北)。"""
    west, south = land['origin_m']['east'], land['origin_m']['north']
    east, north = (start+(land['size']-1)*land.get('spacing_'+k+'_m', land.get('spacing_m'))
                   for start, k in ((west, 'east'), (south, 'north')))
    west, south, east, north = west+inset, south+inset, east-inset, north-inset
    corners = [(west, north), (east, north), (east, south), (west, south)]
    return [(a+(c-a)*i/SIDE, b+(d-b)*i/SIDE)
            for (a, b), (c, d) in zip(corners, corners[1:]+corners[:1]) for i in range(SIDE)]


def plain(ground, land, sea=None):
    """地図のふちから地平線まで続く地面の (東, 北, 高さ) と面。無いと、地面の切れ目の先に空の下半分が濃い青の帯になって見える。"""
    edge = [(e, n, ground(e, n)) for e, n in rim(land)]
    wet = [sea is not None and up <= sea+1. for *_, up in edge]
    dry = sorted(up for (*_, up), under in zip(edge, wet) if not under)
    # 外の高さは、ふちの低い側（川沿いや里）にそろえる。山の側は裏へ下りていく。
    base = dry[len(dry)//5] if dry else sea
    middle = [sum(p[k] for p in edge)/len(edge) for k in (0, 1)]
    noise = field('plain')
    points = []
    for out in RINGS:
        if out < 0:
            points += [(e, n, ground(e, n)-1.5) for e, n in rim(land, -out)]
            continue
        t = min(1., out/2600.)
        t = t*t*(3-2*t)
        for (e, n, up), under in zip(edge, wet):
            x, y = e-middle[0], n-middle[1]
            far = 1+out/math.hypot(x, y)
            e, n = middle[0]+x*far, middle[1]+y*far
            # 海の側は海底のまま沈めて、水面だけを見せる。
            goal = sea-30. if under else base
            roll = 0. if under else (noise(e/900., n/900.)-.5)*min(90., .05*out)
            z = up+(goal-up)*t+roll-(.3 if out == 0 else 0.)
            points.append((e, n, z if under or sea is None else max(z, sea+1.)))
    count, faces = 4*SIDE, []
    for k in range(len(RINGS)-1):
        for i in range(count):
            a, b = k*count+i, k*count+(i+1) % count
            faces += [(a, b, a+count), (b, b+count, a+count)]
    return points, faces


def underside(samples, land, cells=56):
    """地形のすぐ下を覆う粗い面の (東, 北, 高さ) と面。どこでも地形より 1.5m 以上低い。
    地形の区画の継ぎ目には髪の毛ほどのすき間があり、日陰では、下の明るい空が白い点線になって見える。"""
    n, origin = land['size'], land['origin_m']
    cells = min(cells, n-1)
    de, dn = (land.get('spacing_'+k+'_m', land.get('spacing_m')) for k in ('east', 'north'))
    cuts = [round(i*(n-1)/cells) for i in range(cells+1)]
    spans = list(zip(cuts, cuts[1:]))
    low = [[min(min(samples[r*n+a:r*n+b+1]) for r in range(p, q+1)) for a, b in spans] for p, q in spans]
    points, faces = [], []
    for i, row in enumerate(cuts):
        for j, col in enumerate(cuts):
            near = min(low[x][y] for x in (i-1, i) for y in (j-1, j) if 0 <= x < cells and 0 <= y < cells)
            points.append((origin['east']+row*de, origin['north']+col*dn, (near-32768)/128+origin.get('up', 0.)-1.5))
            if i < cells and j < cells:
                a, b = i*(cells+1)+j, (i+1)*(cells+1)+j
                faces += [(a, b, a+1), (b, b+1, a+1)]
    return points, faces


def far_land(MAP, scene, eye_m, sea_m):
    """外の地面と山並みを 1 つに、地形の下の面をもう 1 つにして保存する。原点は (0, 0, 目の高さ)。"""
    fill = runpy.run_path(str(Path(__file__).resolve().parents[2]/'Tools/map_fill.py'))
    land = scene['world']['landscape']
    points, faces = underside(fill['heights'](MAP.generated, land), land)
    below = save_mesh(MAP.data + '/Meshes/SM_Underside', [(e, n, up-eye_m) for e, n, up in points], [(0., 0.)]*len(points), faces)
    ground = fill['elevation'](MAP.generated, land)
    points, faces = plain(ground, land, sea_m)
    points = [(e, n, up-eye_m) for e, n, up in points]
    # U は、地面の色から山の色へ移る割合。V は、霞の割合。
    uv = [(min(1., max(0., out)/FADE_M), 1.) for out in RINGS for _ in range(4*SIDE)]
    wet = [math.degrees(math.atan2(e, n)) for e, n in rim(land) if sea_m is not None and ground(e, n) <= sea_m+1.]
    hills, tris, tint = ranges(((scene.get('atmosphere') or {}).get('horizon') or [])+[low_hills(wet)])
    faces += [tuple(k+len(points) for k in tri) for tri in tris]
    return save_mesh(MAP.data + '/Meshes/SM_FarLand', points+hills, uv+tint, faces), below


def save_mesh(path, points, uv, faces):
    """作り直しでは、同じ資産の中身だけを替える。UE は UV の無いメッシュを受け付けずに止まる。"""
    import unreal as u
    lib, options = u.EditorAssetLibrary, u.GeometryScriptCalculateNormalsOptions()
    buffers = u.GeometryScriptSimpleMeshBuffers()
    buffers.set_editor_property('vertices', [u.Vector(n*100, e*100, z*100) for e, n, z in points])
    buffers.set_editor_property('uv0', [u.Vector2D(*pair) for pair in uv])
    buffers.set_editor_property('triangles', [u.IntVector(*tri) for tri in faces])
    shape = u.DynamicMesh()
    u.GeometryScript_MeshEdits.append_buffers_to_mesh(shape, buffers, 0)
    u.GeometryScript_Normals.recompute_normals(shape, options)
    if u.GeometryScript_MeshQueries.get_num_triangle_i_ds(shape) != len(faces):
        raise RuntimeError('遠景の面が欠けています')
    if lib.does_asset_exist(path):
        mesh = lib.load_asset(path)
        _, outcome = u.GeometryScript_AssetUtils.copy_mesh_to_static_mesh(
            shape, mesh, u.GeometryScriptCopyMeshToAssetOptions(), u.GeometryScriptMeshWriteLOD())
    else:
        mesh, outcome = u.GeometryScript_NewAssetUtils.create_new_static_mesh_asset_from_mesh(
            shape, path, u.GeometryScriptCreateNewStaticMeshAssetOptions())
    if outcome != u.GeometryScriptOutcomePins.SUCCESS or not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
        raise RuntimeError('遠景を保存できません: ' + path)
    return mesh


# 通し版の霧と同じ形の式。遠い地面ほど、その方角の空の色に近づく。
HAZE = """
float d = .01*length(WPos-CamPos)*%.7f;
return UV.y*(1.-exp(-d*d));
"""
# 見ている方角の、地平線のすぐ上。空の取り込みは下半分が黒いので、真横は読まず、ぼかしもしない。
SKYWARD = """
float2 v = normalize(WPos.xy-CamPos.xy);
return normalize(float3(v, .035));
"""
# 近い山は空を背に高く立つので、雲の端が縦の線になって写る。真横を広くぼかして読む。半分は下の黒なので、2 倍する。
AROUND_SKY = """
return float3(normalize(WPos.xy-CamPos.xy), 0.);
"""
# 林と草地のまだら。1 色の地面は、高い所から見ると平らな帯になる。画素より細かい模様は、ならして消す。
PATCHES = """
float foot = .01*max(length(ddx(WPos.xy)), length(ddy(WPos.xy)));
float tone = 0.;
for (int i=0; i<3; i++) {
    float size = i==0 ? 380. : i==1 ? 120. : 34.;
    float2 c = .01*WPos.xy/size+17.3*i, w = frac(c);
    w = w*w*(3.-2.*w);
    float4 cx = floor(c.x)+float4(0,1,0,1), cy = floor(c.y)+float4(0,0,1,1);
    cx -= 289.*floor(cx/289.);
    cy -= 289.*floor(cy/289.);
    float4 h = frac(sin(cx*12.9898+cy*78.233)*43758.5453);
    float v = lerp(lerp(h.x,h.y,w.x),lerp(h.z,h.w,w.x),w.y);
    tone += (i==0 ? .5 : .35)*(smoothstep(.3,.7,v)-.5)*saturate(1.5-foot/size);
}
return lerp(Ground,Hill,UV.x)*exp2(1.7*tone*(1.-UV.x))*(1.-Haze);
"""


def far_material(MAP, look, near=False):
    """外の地面と山の色。ふちでは地図の地面に、遠くでは霞んだ空の色に合わせる。near は、近い山のある地図。"""
    import unreal as u
    lib, edit, prop = u.EditorAssetLibrary, u.MaterialEditingLibrary, u.MaterialProperty
    folder, name = MAP.data + '/Materials', 'M_FarLand'
    path = folder + '/' + name
    m = lib.load_asset(path) if lib.does_asset_exist(path) else u.AssetToolsHelpers.get_asset_tools().create_asset(
        name, folder, u.Material, u.MaterialFactoryNew())
    edit.delete_all_material_expressions(m)
    wires = []

    def node(kind, x, y, wired=(), **props):
        made = edit.create_material_expression(m, getattr(u, 'MaterialExpression'+kind), x, y)
        for key, value in props.items():
            made.set_editor_property(key, value)
        for pin, source in dict(wired).items():
            wires.append(edit.connect_material_expressions(source, '', made, pin))
        return made

    def custom(title, code, output, x, y, **wired):
        pins = []
        for pin in wired:
            pins.append(u.CustomInput())
            pins[-1].set_editor_property('input_name', pin)
        return node('Custom', x, y, wired, description=title, code=code, inputs=pins,
                    output_type=getattr(u.CustomMaterialOutputType, 'CMOT_FLOAT%d' % output))

    uv, here, eye = node('TextureCoordinate', -1000, 0), node('WorldPosition', -1000, 150), node('CameraPositionWS', -1000, 300)
    ground, hill = (node('Constant3Vector', -1000, y, constant=u.LinearColor(*look[k], 1.))
                    for k, y in (('ground_color', 450), ('hill_color', 600)))
    haze = custom('haze', HAZE % look['haze_per_m'], 1, -700, 150, UV=uv, WPos=here, CamPos=eye)
    land = custom('land', PATCHES, 3, -400, 0, UV=uv, WPos=here, Ground=ground, Hill=hill, Haze=haze)
    sky = node('SkyLightEnvMapSample', -400, 300, dict(
        Direction=custom('skyward', AROUND_SKY if near else SKYWARD, 3, -700, 300, WPos=here, CamPos=eye),
        Roughness=node('Constant', -700, 450, r=.6 if near else 0.)))
    # 空の読み取り値は、空の光の強さに比例する。その逆数を掛け、見上げた空と同じ明るさにする。
    glow = custom('glow', 'return Sky*Haze*%.6f;' % ((2. if near else 1.)/look['skylight_intensity']), 3, -200, 300, Sky=sky, Haze=haze)
    for source, slot in ((land, prop.MP_BASE_COLOR), (glow, prop.MP_EMISSIVE_COLOR),
                         (node('Constant', -200, 500, r=1.), prop.MP_ROUGHNESS), (node('Constant', -200, 600, r=0.), prop.MP_SPECULAR)):
        wires.append(edit.connect_material_property(source, '', slot))
    edit.recompile_material(m)
    if not all(wires) or not lib.save_loaded_asset(m, only_if_is_dirty=False):
        raise RuntimeError('遠景の材質を作れません: ' + path)
    return m
