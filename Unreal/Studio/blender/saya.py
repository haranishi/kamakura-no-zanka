"""残火の鎌倉の腰差し用 SM_Saya。黒漆、口金、鐺、紐穴のある栗形を一続きの閉曲面で作る。
寸法は m。口金中心から +Y に 0.75、刃は -Z、栗形は -X。棟区からの反りは 0.015。
使い方は delegate_blender.blender_run でこのファイルを指定。引数なしで FBX・検査記録・
画像を生成し、--inspect では再構築と既存 FBX の検査だけを行う。空のシーンから開始する。
限界：中空加工、下げ緒、UE 上の装着は含まない。刀の身幅 30 mm は Z 方向のため、
指定 Z 26 mm では収まらない。X 幅を維持し、Z は刃の両側に余裕を取る。切羽用に口を浅く座ぐる。
"""
import argparse
import hashlib
import json
from math import asin, cos, pi, sin
from pathlib import Path
import sys

sys.dont_write_bytecode = True
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
PROPS = ROOT / 'Assets/Authored/props'
IMAGES = ROOT / 'Evidence/props'
FBX = PROPS / 'SM_Saya.fbx'
MANIFEST = PROPS / 'saya_manifest.json'
KATANA = json.loads((PROPS / 'katana_manifest.json').read_text(encoding='utf-8'))
SEED = 1333  # 乱数を使わない固定意匠
MATERIALS = [
    dict(name='saya_' + name, base_color=rgb, metallic=0.0, roughness=rough)
    for name, rgb, rough in [
        ('lacquer', [.025, .022, .020], .22),
        ('koiguchi', [.060, .050, .045], .35),
        ('kojiri', [.060, .050, .045], .35),
        ('kurikata', [.060, .050, .045], .35),
    ]
]
SETTINGS = dict(apply_unit_scale=True, global_scale=1.0, apply_scale_options='FBX_SCALE_ALL',
                object_types={'MESH'}, use_mesh_modifiers=True, mesh_smooth_type='FACE',
                use_selection=True, bake_anim=False, add_leaf_bones=False, path_mode='STRIP')
# katana_manifest の鍔は厚さのみ。katana.py の鍔後端から前端を求め、FBX で検算する。
GUARD = .2623 + KATANA['measurements']['tsuba_thickness_y_m']
OFFSET = [0., -round(GUARD + .00195, 7), 0.]
MACHI = .3003 + OFFSET[1]
N = 40


def blade_arc_params():
    # katana.py の blade_arc_params と同じ弦長と矢高
    c, s = .7022, .015
    radius = (.25 * c * c + s * s) / (2. * s)
    theta = 2. * asin(.5 * c / radius)
    return radius, theta, radius * theta


R, THETA, ARC = blade_arc_params()
TIP = MACHI + R * sin(THETA)


def center(y):
    # katana.py の place_section と同じ峰円弧。峰から断面の半幅だけ刃側へ。
    # 切先のふくらでは急に細めず横手の半幅を保つ。指定 Y に対する角度を解く。
    if y <= MACHI:
        return 0.
    phi = asin((y - MACHI) / R)
    for _ in range(4):
        u = min(1., R * phi / (ARC - .030))
        half = .015 - .004 * u ** .92
        phi = asin((y - MACHI) / (R + half))
    return .015 + R * (1. - cos(phi)) - half * cos(phi)


def radii(y):
    t = y / .75
    x = .019 - .0035 * t - .0015 * t * t
    # はばきの高さ 36.8 mm を包む肩から、刀身の幅に合わせて細くする。
    u = min(1., max(0., (y - .003) / .04))
    z = .0171 - .0038 * max(0., (y - MACHI) / (TIP - MACHI))
    return x, z + .0021 * (1 - u * u * (3 - 2 * u))


def material(spec):
    mat = bpy.data.materials.new(spec['name'])
    mat.diffuse_color = (*spec['base_color'], 1.)
    mat.metallic, mat.roughness = spec['metallic'], spec['roughness']
    if mat.node_tree is None:
        mat.use_nodes = True
    inputs = mat.node_tree.nodes['Principled BSDF'].inputs
    inputs['Base Color'].default_value = mat.diffuse_color
    inputs['Metallic'].default_value = mat.metallic
    inputs['Roughness'].default_value = mat.roughness
    return mat


def build():
    verts, faces, attrs = [], [], []

    def vertex(p):
        verts.append(p)
        return len(verts) - 1

    def face(ids, slot, uv, smooth=True):
        for i in range(1, len(ids) - 1):
            corners = (0, i, i + 1)
            faces.append(tuple(ids[k] for k in corners))
            attrs.append((slot, [uv[k] for k in corners], smooth))

    # 口金と鐺の境界の小さな面取りも同じ断面列に含める（内部に蓋を作らない）。
    profile = [(0., .0001), (.001, .00045), (.0015, .0005), (.003, .0005),
               (.012, .0005), (.0169, .0005), (.0176, .00036), (.018, 0.)]
    body = [.020, .026, MACHI, .036, .043, .056, .076, .095, .105, .113, .127, .135,
            .145, .162, .18, .20, .22, .24, .26, .28, .30, .32, .34, .36, .375,
            MACHI + R * sin(THETA / 2), .40, .42, .44, .46, .48, .50, .52, .54,
            .56, .58, .60, .62, .64, .66, .68, .695, .708, .710]
    profile += [(y, 0.) for y in body]
    profile += [(.71045, .00034), (.711, .00042), (.718, .00042),
                (TIP, .00036), (.737, .00028)]
    rings = {}
    for y, dr in profile:
        rx, rz = radii(y)
        ring = []
        for i in range(N):
            a = 2 * pi * i / N
            # 丸みのある楕円。栗形の両脚だけ幅 12 mm に合わせる。
            if .105 <= y <= .135 and abs(i - N//2) <= 2:
                a = pi + (i - N//2) * asin(.006 / rz) / 2
            x = (rx + dr) * cos(a) * (1 + .18 * sin(a)**2)
            z = (rz + dr) * sin(a) + center(y)
            # 鍔から 2.5 mm 出る前切羽を逃がす。両脇の平面は Y=0。
            yy = .00056 if y == 0 and abs(x) < .014 else y
            if y in (.105, .135) and abs(i - N//2) <= 2:
                yy += (.120-y) * .26 * ((i-N//2)/2)**2
                z += center(yy) - center(y)
            ring.append(vertex((x, yy, z)))
        rings[y] = ring

    for k in range(1, 8):
        a = k * pi / 16
        y = .737 + .013 * sin(a)
        rx, rz = radii(.737)
        rings[y] = [vertex(((rx + .00028) * cos(a) * cos(b) * (1 + .18*sin(b)**2),
                            y, center(y) + (rz + .00028)*cos(a)*sin(b)))
                    for b in (2*pi*i/N for i in range(N))]

    def strip(ra, rb, slot, u0, u1, v0, v1, omit=()):
        n = len(ra)
        for i in range(n):
            if i in omit:
                continue
            j = (i + 1) % n
            va, vb = (v0 + (v1-v0)*k/n for k in (i, i+1))
            face((ra[i], rb[i], rb[j], ra[j]), slot,
                 [(u0, va), (u1, va), (u1, vb), (u0, vb)])

    ys = list(rings)
    for a, b in zip(ys, ys[1:]):
        slot = 1 if b <= .018 else 2 if a >= .710 else 0
        lo, hi, v0, v1 = [(.018, .710, .02, .65), (0., .018, .67, .77),
                          (.710, .75, .79, .89)][slot]
        ua, ub = (.02 + .96 * (y - lo) / (hi - lo) for y in (a, b))
        cut = range(18, 22) if a in (.105, .127) else ()
        strip(rings[a], rings[b], slot, ua, ub, v0, v1, cut)

    # 口の蓋を X ごとの短冊に分けて切羽の座面を平らに保つ。
    for i in range(N//2):
        ids = list(dict.fromkeys(rings[0][j % N] for j in (i, i+1, -i-1, -i)))
        face(ids, 1, [(.06+verts[j][0]*2, .95+verts[j][2]*2) for j in ids], False)
    end = vertex((0., .75, center(.75)))
    for i in range(N):
        face((rings[ys[-1]][i], end, rings[ys[-1]][(i+1)%N]), 2,
             [(.977, .79+.10*i/N), (.99, .79+.10*(i+.5)/N), (.977, .79+.10*(i+1)/N)])

    # 栗形の紐穴は Z に貫通。両脚の開口を連結し、底に重複面を残さない。
    def foot(a, b):
        return [rings[a][18]] + rings[b][18:23] + rings[a][22:18:-1]

    def arch(outer, inner, lift, width):
        loop = []
        for y, order in [(outer, [2]), (inner, [2, 1, 0, -1, -2]), (outer, [-2, -1, 0, 1])]:
            for j in order:
                f = j / 2
                yy = y + (.120-y) * .26 * f*f
                x = -radii(.120)[0] - lift + .00085*f*f
                loop.append(vertex((x, yy, center(yy) + f*width)))
        return loop

    loops = [foot(.105, .113), arch(.1054, .1136, .0016, .0059),
             arch(.107, .1148, .0033, .0056), arch(.11, .116, .0049, .0053),
             arch(.114, .1175, .0057, .005), arch(.120, .120, .006, .0049),
             arch(.126, .1225, .0057, .005), arch(.130, .124, .0049, .0053),
             arch(.133, .1252, .0033, .0056), arch(.1346, .1264, .0016, .0059),
             foot(.135, .127)]
    # 内周側の持ち上げ量を抑えて厚さを持たせる。
    for k, loop in enumerate(loops[1:-1]):
        for j in loop[1:6]:
            x, y, z = verts[j]
            verts[j] = (x + [.0005, .0014, .0023, .0028, .003, .0028, .0023, .0014, .0005][k], y, z)
    for k, (a, b) in enumerate(zip(loops, loops[1:])):
        strip(b, a, 3, .15+.08*(k+1), .15+.08*k, .92, .98)

    mesh = bpy.data.meshes.new('SM_Saya')
    mesh.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new('SM_Saya', mesh)
    bpy.context.collection.objects.link(obj)
    for m in MATERIALS:
        mesh.materials.append(material(m))
    layer = mesh.uv_layers.new(name='UV0')
    for p, (slot, uv, smooth) in zip(mesh.polygons, attrs):
        p.material_index = slot
        p.use_smooth = smooth
        for j, pair in zip(p.loop_indices, uv):
            layer.data[j].uv = pair
    # 脚の境界で本体と栗形の法線を分離し、漆面の映り込みを保つ。
    feet = {tuple(sorted((i,j))) for loop in (loops[0], loops[-1])
            for i,j in zip(loop, loop[1:] + loop[:1])}
    for edge in mesh.edges:
        if edge.key in feet:
            edge.use_edge_sharp = True
    mesh.update()
    bpy.context.view_layer.update()
    return obj


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = 'METRIC'
    bpy.context.scene.unit_settings.scale_length = 1.


def load_fbx(path):
    old = set(bpy.context.scene.objects)
    result = bpy.ops.import_scene.fbx(filepath=str(path), use_image_search=False)
    obj, = [o for o in bpy.context.scene.objects if o not in old and o.type == 'MESH']
    assert result == {'FINISHED'} and obj.name == path.stem
    assert obj.matrix_world.translation.length < 1e-6
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = Matrix.Identity(4)
    obj.data.update()
    return obj


def arrays(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    return (np.array([v.co[:] for v in mesh.vertices]),
            np.array([t.vertices[:] for t in mesh.loop_triangles]),
            np.array([t.material_index for t in mesh.loop_triangles]),
            [m.name for m in mesh.materials])


def uv_overlaps(uv):
    # U 方向の走査で候補を絞り、両三角形の全辺で分離軸を調べる。
    lo, hi = uv.min(axis=1), uv.max(axis=1)
    active, pairs = [], []
    for i in lo[:, 0].argsort():
        active = [j for j in active if hi[j, 0] > lo[i, 0] + 1e-7]
        pairs.extend((i, j) for j in active if min(hi[i, 1], hi[j, 1]) > max(lo[i, 1], lo[j, 1])+1e-7)
        active.append(i)
    if not pairs:
        return 0
    a, b = uv[np.array(pairs).T]
    hit = np.ones(len(a), dtype=bool)
    for p, q in [(a, b), (b, a)]:
        for k in range(3):
            edge = p[:, k] - p[:, k-1]
            axis = edge[:, ::-1] * [-1, 1]
            axis /= np.linalg.norm(axis, axis=1)[:, None]
            u, v = [np.sum(tri * axis[:, None], axis=2) for tri in (p, q)]
            hit &= np.minimum(u.max(1), v.max(1)) - np.maximum(u.min(1), v.min(1)) > 1e-7
    return int(hit.sum())


def measure(obj):
    xyz, tri, slots, names = arrays(obj)
    assert names == [m['name'] for m in MATERIALS]
    assert len(set(slots)) == 4 and 1500 <= len(tri) <= 6000
    uv = np.array([l.uv[:] for l in obj.data.uv_layers.active.data]).reshape(-1, 3, 2)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    volume = bm.calc_volume(signed=True)
    tree = BVHTree.FromPolygons(xyz, tri, all_triangles=True)
    checks = dict(non_manifold_edges=sum(not e.is_manifold for e in bm.edges),
                  inconsistent_edges=sum(not e.is_contiguous for e in bm.edges),
                  loose_vertices=sum(not v.link_faces for v in bm.verts),
                  non_manifold_vertices=sum(not v.is_manifold for v in bm.verts),
                  zero_area_triangles=sum(f.calc_area() < 1e-12 for f in bm.faces),
                  self_intersections=sum(i < j and not set(tri[i]).intersection(tri[j])
                                         for i, j in tree.overlap(tree)),
                  collapsed_uv=int((abs(np.linalg.det(uv[:, 1:] - uv[:, :1])) < 1e-12).sum()),
                  uv_out_of_0_1=int(((uv<0) | (uv>1)).sum()),
                  uv_overlap_global=uv_overlaps(uv))
    bm.free()
    print('CHECKS', checks, volume, flush=True)
    assert not any(checks.values()) and volume > 0
    shape = xyz[abs(xyz[:, 0]) < 1e-6]

    def middle(y):
        section = shape[abs(shape[:, 1]-y)<1e-6, 2]
        return np.array([y, .5 * (section.min() + section.max())])

    root, tip = middle(MACHI), middle(TIP)
    centers = [middle(y) for y in np.unique(shape[:,1]) if MACHI < y < TIP]
    sag = max(abs(np.linalg.det([tip-root, p-root])) for p in centers) / np.linalg.norm(tip-root)
    mouth = xyz[xyz[:, 1] <= .0180001]
    widths = []
    for y in [.0015, .5, .737]:
        ring = xyz[abs(xyz[:, 1]-y)<1e-6]
        widths.append(dict(y_m=y, x_m=round(float(np.ptp(ring[:, 0])), 6),
                           z_m=round(float(np.ptp(ring[:, 2])), 6)))
    kur = xyz[np.unique(tri[slots == 3])]
    dims = dict(total_length_m=round(float(np.ptp(xyz[:, 1])), 7),
                sori_sagitta_m=round(float(sag), 7),
                mouth_width_m=round(float(np.ptp(mouth[:, 0])), 7),
                cross_sections=widths, kurikata_center_y_m=round(float((kur[:,1].max()+kur[:,1].min())/2),6),
                kurikata_length_m=round(float(np.ptp(kur[:,1])),6),
                kurikata_lift_m=round(float(-kur[:,0].min()-radii(.12)[0]),6))
    assert abs(dims['total_length_m']-.75) < .01 and abs(sag-.015) < .003
    assert abs(dims['mouth_width_m']-.038) <= .002
    sha = hashlib.sha256()
    for data in [xyz, tri, slots, uv]:
        sha.update(data.astype('<f8').tobytes())
    return dict(vertices=len(xyz), triangles=len(tri), dimensions_m=np.ptp(xyz, axis=0).round(6).tolist(),
                bounds_m=np.array([xyz.min(0), xyz.max(0)]).round(6).tolist(),
                total_volume_cm3=round(volume*1e6, 4), material_slots=names,
                slot_triangles={n: int((slots==i).sum()) for i,n in enumerate(names)},
                uv_range=[uv.min((0,1)).tolist(), uv.max((0,1)).tolist()], checks=checks,
                measurements=dims, geometry_sha256=sha.hexdigest())


def surface_clearance(xyz, tri, points, blade, initial):
    """非交差三角形間の最短は頂点対面または辺対辺。両向きの頂点と辺内部を網羅。"""
    inner = BVHTree.FromPolygons(points, blade, all_triangles=True)
    best = min(initial, min(inner.find_nearest(p)[3] for p in xyz))

    def edges(vertices, faces):
        pairs = np.stack([faces, np.roll(faces, 1, axis=1)], axis=-1).reshape(-1,2)
        return vertices[np.unique(np.sort(pairs, axis=1), axis=0)]

    outside = edges(xyz, tri)
    low, high = outside.min(1) - best, outside.max(1) + best
    for p, q in edges(points, blade):
        near = outside[((low <= np.maximum(p,q)) & (high >= np.minimum(p,q))).all(axis=1)]
        if len(near) == 0:
            continue
        u, v, w = q-p, near[:,1] - near[:,0], p-near[:,0]
        a, b, c = u@u, v@u, (v*v).sum(1)
        d, e = w@u, (v*w).sum(1)
        det = a*c - b*b
        ok = det > 1e-14*a*c
        s = np.divide(b*e-c*d, det, out=np.zeros_like(det), where=ok)
        t = np.divide(a*e-b*d, det, out=np.zeros_like(det), where=ok)
        ok &= (0<s) & (s<1) & (0<t) & (t<1)
        if ok.any():
            diff = w[ok] + s[ok,None]*u - t[ok,None]*v[ok]
            best = min(best, float(np.linalg.norm(diff, axis=1).min()))
    return round(best * 1000, 5)


def fit(saya, katana):
    xyz, tri, _, _ = arrays(saya)
    pts, faces, mats, names = arrays(katana)
    pts += OFFSET
    katana.location = OFFSET
    outer = BVHTree.FromPolygons(xyz, tri, all_triangles=True)

    def part(name):
        return faces[mats == names.index('katana_' + name)]

    blade = part('blade')
    points = pts[np.unique(blade)]
    # 鞘内の点から +X に出る最初の面は外向き。最近接距離は全三角形への 3D 距離。
    inside = 0
    distances = []
    for p in points:
        q, normal, _, distance = outer.find_nearest(p)
        _, exit_normal, _, _ = outer.ray_cast(p, (1, .000137, .000271))
        inside += int(exit_normal is not None and exit_normal.x > 0 and (q-Vector(p)).dot(normal)>0)
        distances.append(distance)
    guard = pts[np.unique(part('tsuba'))]
    handle = np.concatenate([pts[np.unique(part(n))] for n in ('tsuka', 'same', 'kashira')])
    gap = xyz[:, 1].min() - guard[:, 1].max()
    hits = outer.overlap(BVHTree.FromPolygons(pts, faces, all_triangles=True))
    intersections = {n: sum(int(mats[j] == i) for _,j in hits) for i,n in enumerate(names)}
    # katana_habaki は切羽 2 枚と共用。口面を横切るはばき本体以外を区別。
    seppa_hits = sum(1 for _, j in hits if names[mats[j]] == 'katana_habaki'
                     and pts[faces[j], 1].max() < .0006)
    report = dict(seppa_intersections=seppa_hits,
                  surface_clearance_mm=surface_clearance(xyz, tri, pts, blade, min(distances)),
                  blade_vertices=len(points), inside=inside, outside=len(points)-inside,
                  min_clearance_mm=round(1000*min(distances), 5),
                  closest_vertex_m=points[np.argmin(distances)].round(7).tolist(),
                  tsuba_front_y_m=round(float(guard[:,1].max()-OFFSET[1]), 7),
                  tsuba_gap_mm=round(float(gap)*1000, 5), handle_gap_mm=round(float(-handle[:,1].max())*1000, 5),
                  intersection_pairs=intersections)
    print('FIT', json.dumps(report), flush=True)
    assert not seppa_hits and report['surface_clearance_mm'] >= 1.5
    assert inside == len(points) and min(distances) >= .0015
    assert 0 <= gap <= .002 and handle[:,1].max() < 0 and abs(report['tsuba_front_y_m']-GUARD)<1e-6
    assert all(count == 0 for name, count in intersections.items() if name != 'katana_habaki')
    return report


def export(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    props = bpy.ops.export_scene.fbx.get_rna_type().properties
    axes = {k: props[k].default for k in ('axis_forward', 'axis_up')}
    assert all(KATANA['export'][k] == v for k,v in axes.items())
    result = bpy.ops.export_scene.fbx(filepath=str(FBX), **SETTINGS)
    assert result == {'FINISHED'} and FBX.stat().st_size > 1000
    return dict(file=FBX.name, file_size_bytes=FBX.stat().st_size, **axes)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--inspect', action='store_true')
    inspect = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []).inspect
    reset()
    expected = measure(build())
    reset()
    obj = build()
    assert measure(obj)['geometry_sha256'] == expected['geometry_sha256']
    data = dict(schema='zanka-prop/1', name=obj.name, seed=SEED, blender=bpy.app.version_string,
                length_unit='m', origin='koiguchi rim center (0,0,0)',
                coordinates=dict(blade_dir='+Y', edge_dir='-Z', spine_dir='+Z', flat_normals='+-X'),
                provenance='Original procedural geometry from dimensions, no external assets.',
                materials=MATERIALS, katana_sheathed_offset_m=OFFSET,
                katana_sheathed_rotation_deg=[0,0,0], determinism_verified=True,
                design=dict(sori_m=.015, chord_m=.7022, koiguchi_length_m=.018, kojiri_length_m=.04,
                            kurikata_width_m=.012, seppa_seat_depth_m=.00056,
                            requested_z_m=[.026,.023,.020],
                            deviation='Z increased for 30 mm blade, clearance and habaki. X unchanged.',
                            fit_note='Solid envelope. Habaki crosses the closed mouth behind the seppa.'),
                **expected)
    if not inspect:
        data['export'] = export(obj)
    if FBX.exists():
        reset()
        obj = load_fbx(FBX)
        readback = measure(obj)
        for key in ('vertices', 'triangles', 'material_slots', 'slot_triangles', 'geometry_sha256'):
            assert expected[key] == readback[key], key
        for key in ('dimensions_m', 'bounds_m', 'uv_range'):
            assert np.allclose(expected[key], readback[key], atol=2e-6, rtol=0), key
        data['reimport_verified'] = readback
    katana = load_fbx(PROPS / 'SM_Katana.fbx')
    data['fit'] = fit(obj, katana)
    if not inspect:
        data['previews'] = render(obj, katana)
        MANIFEST.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    elif MANIFEST.exists():
        saved = json.loads(MANIFEST.read_text(encoding='utf-8'))
        assert FBX.exists() and saved['geometry_sha256'] == data['geometry_sha256']
        assert saved['katana_sheathed_offset_m'] == OFFSET and saved['fit'] == data['fit']
    print('SAYA_PASS', data['vertices'], data['triangles'], data['measurements'], data['geometry_sha256'],
          'reimport', 'reimport_verified' in data, flush=True)


def section(obj, y):
    """実際の FBX の辺と Y 平面との交点。中ほどでは両断面とも星形。"""
    points = []
    for e in obj.data.edges:
        a, b = (obj.matrix_world @ obj.data.vertices[i].co for i in e.vertices)
        if (a.y <= y) != (b.y <= y):
            p = a.lerp(b, (y-a.y)/(b.y-a.y))
            points.append((p.x, p.z))
    points = np.unique(np.round(points, 7), axis=0)
    rel = points - points.mean(0)
    return points[np.argsort(np.arctan2(rel[:,1], rel[:,0]))]


def diagram(camera, obj, katana):
    # 実断面を同倍率・同原点で重ねる。撮影専用の平面と内蔵フォント。
    def ink(name, color):
        m = bpy.data.materials.new(name)
        if m.node_tree is None:
            m.use_nodes = True
        nodes = m.node_tree.nodes
        emission = nodes.new('ShaderNodeEmission')
        emission.inputs[0].default_value = (*color, 1.)
        m.node_tree.links.new(emission.outputs[0], nodes['Material Output'].inputs[0])
        return m

    paper = ink('paper', (.72, .69, .62))
    black = ink('section', (.026, .023, .022))
    steel = ink('steel', (.56, .65, .77))
    shine = ink('facet', (1.35, 1.55, 1.76))
    ochre = ink('scale', (.36, .17, .065))

    def attach(mesh, mat, depth):
        ob = bpy.data.objects.new('diagram', mesh)
        bpy.context.collection.objects.link(ob)
        ob.parent = camera
        ob.location.z = -.3+depth*.001
        ob.visible_shadow = ob.visible_diffuse = ob.visible_glossy = False
        mesh.materials.append(mat)
        return ob

    def polygon(points, mat, depth):
        mesh = bpy.data.meshes.new('plane')
        mesh.from_pydata([(x,y,0) for x,y in points], [], [list(range(len(points)))])
        mesh.update()
        attach(mesh, mat, depth)

    def label(text, y, size, mat):
        font = bpy.data.curves.new('caption', 'FONT')
        font.body, font.size = text, size
        font.align_x, font.align_y = 'CENTER', 'CENTER'
        ob = attach(font, mat, 5)
        ob.location.x, ob.location.y = .095, y

    polygon([(.037,-.08),(.16,-.08),(.16,.08),(.037,.08)], paper, 0)
    outer, inner = section(obj, .375), section(katana, .375)
    origin = (outer.min(0)+outer.max(0))/2
    shift = [.095, .001]
    polygon((outer-origin)*2.32+shift, black, 1)
    blade = (inner-origin)*2.32+shift
    polygon(blade, steel, 2)
    polygon([p for p in blade if p[0] >= .095-1e-7], shine, 3)
    label('X-Z    /    Y = 375 mm', .052, .0056, black)
    polygon([(.0834,-.045),(.1066,-.045),(.1066,-.0444),(.0834,-.0444)], ochre, 3)
    label('10 mm', -.051, .0045, ochre)


def render(obj, katana):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 20
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = True
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.view_settings.view_transform = 'AgX'
    scene.world = bpy.data.worlds.new('Studio')
    if scene.world.node_tree is None:
        scene.world.use_nodes = True
    tree = scene.world.node_tree
    light_path = tree.nodes.new('ShaderNodeLightPath')
    mix = tree.nodes.new('ShaderNodeMixRGB')
    mix.inputs[1].default_value = (.105, .115, .14, 1.)
    mix.inputs[2].default_value = (.35, .395, .435, 1.)
    tree.links.new(light_path.outputs['Is Camera Ray'], mix.inputs[0])
    tree.links.new(mix.outputs[0], tree.nodes['Background'].inputs['Color'])

    # FBX 読み戻し時に失われる PBR 値を台帳から撮影用に復元。
    for ob, specs in [(obj, MATERIALS), (katana, KATANA['materials'])]:
        for slot, spec in zip(ob.material_slots, specs):
            slot.material = material(spec)

    def area(loc, energy, width, height, rgb):
        bpy.ops.object.light_add(type='AREA', location=loc)
        lamp = bpy.context.object
        lamp.data.shape = 'RECTANGLE'
        lamp.data.size, lamp.data.size_y = width, height
        lamp.data.energy, lamp.data.color = energy, rgb
        normal = (Vector(loc)-Vector((0,.35,.02))).normalized()
        y = normal.cross(Vector((0,1,0))).normalized()
        lamp.rotation_euler = Matrix((y.cross(normal), y, normal)).transposed().to_euler()

    area((-.42,.32,.7), 15, 1.55, .25, (1.,.89,.75))
    area((.46,.42,.36), 10, 1.35, .11, (.75,.86,1.))
    area((-.15,.38,-.48), 5, 1.20, .1, (.8,.88,1.))
    area((-.56,-.05,.04), 5, .43, .36, (1.,.95,.88))
    bpy.ops.object.camera_add()
    cam = scene.camera = bpy.context.object
    cam.data.type = 'ORTHO'
    cam.data.clip_start = .01
    outputs = []

    def shot(name, target, view, up, scale, size):
        n = Vector(view).normalized()
        right = Vector(up).cross(n).normalized()
        cam.location = Vector(target) + n*1.25
        cam.rotation_euler = Matrix((right, n.cross(right), n)).transposed().to_euler()
        cam.data.ortho_scale = scale
        scene.render.resolution_x, scene.render.resolution_y = size
        path = IMAGES / ('saya_'+name+'.png')
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(str(path), check_existing=False)
        assert tuple(img.size)==size and np.std(np.array(img.pixels[::4])) > .03
        bpy.data.images.remove(img)
        outputs.append(dict(file=path.name, width=size[0], height=size[1], bytes=path.stat().st_size))

    IMAGES.mkdir(parents=True, exist_ok=True)
    katana.hide_render = True
    shot('side', (0,.375,.029), (-1,0,0), (0,0,1), .822, (1920,400))
    shot('top', (0,.375,0), (0,0,1), (1,0,0), .822, (1920,320))
    katana.hide_render = False
    bpy.context.view_layer.update()
    diagram(cam, obj, katana)
    shot('fit', (0,-.008,0), (-1,.34,.48), (0,0,1), .306, (1836,774))
    return outputs


if __name__ == '__main__':
    main()
