"""昼の地図の外の地面と、遠い山並み。

地図のデータは山の方位・幅・高さの角度しか持たないので、稜線と尾根は乱数で起こす。序幕は球をつぶした丘のまま。
夕闇では影絵になって分からないが、昼は日が当たって丸い盆に見える。
"""
import math
from pathlib import Path
from random import Random
import runpy

STEPS, ROWS = 120, 16
# 手前の山ほど低い霞をまとうので、奥行き 0（いちばん手前）から 1 までを距離に直して、青みの差は空気に任せる。
NEAR_M, FAR_M = 9000., 22000.
KIND_DEPTH = dict(headland=0., island=.3, range=.6)
# 地図の外の地面。1 辺の点の数と、ふちからの距離。負の距離は地面の下へ差し込む分で、継ぎ目に空が覗くのを防ぐ。
SIDE = 64
RINGS = (-12., 0., 40., 130., 320., 700., 1400., 2600., 4800., 9000., 16000., 26000.)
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


def ranges(items):
    points, faces = [], []
    for item in items:
        more, tris = ridge(item)
        faces += [tuple(k+len(points) for k in tri) for tri in tris]
        points += more
    return points, faces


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
    below = save_mesh(MAP.data + '/Meshes/SM_Underside', [(e, n, up-eye_m) for e, n, up in points], [0.]*len(points), faces)
    points, faces = plain(fill['elevation'](MAP.generated, land), land, sea_m)
    points = [(e, n, up-eye_m) for e, n, up in points]
    # U は、地面の色から霞んだ山の色へ移る割合。UE は UV の無いメッシュを受け付けずに止まるので、山の側にも入れる。
    fade = [min(1., max(0., out)/FADE_M) for out in RINGS for _ in range(4*SIDE)]
    hills, tris = ranges((scene.get('atmosphere') or {}).get('horizon') or [])
    faces += [tuple(k+len(points) for k in tri) for tri in tris]
    return save_mesh(MAP.data + '/Meshes/SM_FarLand', points+hills, fade+[1.]*len(hills), faces), below


def save_mesh(path, points, fade, faces):
    """作り直しでは、同じ資産の中身だけを替える。"""
    import unreal as u
    lib, options = u.EditorAssetLibrary, u.GeometryScriptCalculateNormalsOptions()
    buffers = u.GeometryScriptSimpleMeshBuffers()
    buffers.set_editor_property('vertices', [u.Vector(n*100, e*100, z*100) for e, n, z in points])
    buffers.set_editor_property('uv0', [u.Vector2D(t, 0.) for t in fade])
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


def far_material(MAP, look):
    """外の地面と山の色。ふちでは地図の地面に、遠くでは霞んだ山の色に合わせる。"""
    import unreal as u
    lib, edit, prop = u.EditorAssetLibrary, u.MaterialEditingLibrary, u.MaterialProperty
    folder, name = MAP.data + '/Materials', 'M_FarLand'
    path = folder + '/' + name
    m = lib.load_asset(path) if lib.does_asset_exist(path) else u.AssetToolsHelpers.get_asset_tools().create_asset(
        name, folder, u.Material, u.MaterialFactoryNew())
    edit.delete_all_material_expressions(m)

    def node(kind, y, **props):
        made = edit.create_material_expression(m, getattr(u, 'MaterialExpression'+kind), -400, y)
        for key, value in props.items():
            made.set_editor_property(key, value)
        return made
    mix = node('LinearInterpolate', 0)
    coord = node('ComponentMask', 300, r=True, g=False, b=False, a=False)
    wires = [edit.connect_material_expressions(node('TextureCoordinate', 400), '', coord, ''),
             edit.connect_material_expressions(coord, '', mix, 'Alpha'),
             edit.connect_material_property(mix, '', prop.MP_BASE_COLOR),
             edit.connect_material_property(node('Constant', 500, r=1.), '', prop.MP_ROUGHNESS),
             edit.connect_material_property(node('Constant', 600, r=0.), '', prop.MP_SPECULAR)]
    for pin, y, color in (('A', 0, look['ground_color']), ('B', 150, look['hill_color'])):
        wires.append(edit.connect_material_expressions(node('Constant3Vector', y, constant=u.LinearColor(*color, 1.)), '', mix, pin))
    edit.recompile_material(m)
    if not all(wires) or not lib.save_loaded_asset(m, only_if_is_dirty=False):
        raise RuntimeError('遠景の材質を作れません: ' + path)
    return m
