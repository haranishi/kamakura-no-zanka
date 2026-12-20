"""Convert the seven bundled Web characters. Run via delegate_blender.blender_run."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
import runpy
import struct
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace

import bpy
import numpy as np

fbx = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('export_characters_fbx.py'))))
SRC = fbx.UE.parent / 'dist/assets/characters'
IDS = 'hero villager_f villager_m child soldier officer archer'.split()
HERO = 'CMU_Run CMU_Jog Samurai_Walk Alert Katana_Draw_v2 Roll_Dodge'.split()
JOINTS = ['Hips', 'LeftFoot', 'RightFoot']
require = fbx.require
one = fbx.one


def load_glb(g, fps):
    scene = fbx.reset(fps)
    result = bpy.ops.import_scene.gltf(filepath=str(g.path), bone_heuristic='BLENDER',
                                       merge_vertices=False, disable_bone_shape=True,
                                       import_shading='NORMALS')
    require('FINISHED' in result, g.path.name)
    rig, mesh = one(fbx.objects('ARMATURE')), one(fbx.objects('MESH'))
    return scene, rig, mesh

def hierarchy(g):
    nodes = g.doc['nodes']
    joints = one(g.doc['skins'])['joints']
    parent = {c: p for p in joints for c in nodes[p].get('children', [])}
    tree = {nodes[j]['name']: nodes[parent[j]]['name'] if j in parent else None for j in joints}
    require(len(tree) == 24 and [n for n in tree if tree[n] is None] == ['Hips'], tree)
    return tree


def frame_count(g, anim, fps):
    # Compression leaves two endpoint keys on constant channels.
    times = [g.floats(i).ravel() for i in {s['input'] for s in anim['samplers']}]
    full = max(times, key=len)
    require(fbx.error(full * fps, np.arange(len(full))) < .0001, anim['name'])
    for t in times:
        require(np.array_equal(t, full) or np.array_equal(t, full[[0, -1]]), anim['name'])
    return len(full)


def at_phase(scene, frames, phase):
    t = (frames - 1) * phase
    scene.frame_set(int(t), subframe=t - int(t))


def sample(scene, rig, frames, source):
    points = {}
    for percent in (0, 33, 66):
        at_phase(scene, frames, percent / 100)
        world = rig.matrix_world
        if source:
            world = fbx.ROT @ world
        points[percent] = np.array([(world @ rig.pose.bones[j].matrix).translation for j in JOINTS])
    return points


def soles(scene, mesh, frames, phase):
    z = []
    for t in (0, phase):
        at_phase(scene, frames, t)
        z.append(float(fbx.bounds(mesh)[0, 2]))
    return z


def activate(rig, action):
    ad = rig.animation_data_create()
    ad.action = action
    ad.action_slot = one(action.slots)


def build(i, folder, g, tree, fps, contact):
    scene, rig, mesh = load_glb(g, fps)
    require(fbx.parents(rig) == tree, 'GLB hierarchy')
    rig.name = 'Armature'
    mesh.name = 'SK_' + i
    mesh.data.materials.clear()
    mesh.data.materials.append(bpy.data.materials.new('M_' + i))
    rig.animation_data_clear()
    names = list(tree)
    expected, samples = {}, {}
    require(len(bpy.data.actions) == len(g.doc['animations']), 'GLB actions')
    for anim in g.doc['animations']:
        name = anim['name']
        frames = frame_count(g, anim, fps)
        action = bpy.data.actions[name]
        require(fbx.error(np.array(action.frame_range), [0, frames - 1]) < .0001, name)
        activate(rig, action)
        expected[name] = fbx.poses(rig, names, frames, True)
        if i == 'hero' and name in HERO:
            samples[name] = sample(scene, rig, frames, True)
        if name == 'Casual_Walk':
            walk = soles(scene, mesh, frames, contact)
    require(i != 'hero' or set(samples) == set(HERO), 'missing hero samples')
    rig.animation_data_clear()
    # Clearing the action leaves the last evaluated pose in the FBX defaults.
    for bone in rig.pose.bones:
        bone.matrix_basis = fbx.Matrix.Identity(4)
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    rest = np.array([fbx.ROT @ rig.data.bones[n].matrix_local for n in names])
    original = fbx.coords(mesh.data.corner_normals, 'vector', 3)
    reference = dict(normals=original @ np.array(fbx.ROT)[:3, :3].T, rest=rest, weights=fbx.weights(mesh, names), walk=walk,
                     rest_z=float(fbx.bounds(mesh)[0, 2]))
    # Identical data-space transform to the Meshy 1127 exporter.
    scene.unit_settings.scale_length = .01
    mesh.data.transform(fbx.CM)
    mesh.data.normals_split_custom_set(reference['normals'])
    rig.data.transform(fbx.CM)
    bpy.context.view_layer.update()
    for action in bpy.data.actions:
        for fc in fbx.curves(action):
            if fc.data_path.endswith('.location'):
                for k in fc.keyframe_points:
                    k.co_ui.y *= 100
                fc.update()
    # Re-evaluate after transforming armature data. REST can still cache metre-space poses.
    rig.update_tag(refresh={'OBJECT', 'DATA'})
    scene.frame_set(0)
    for bone in rig.pose.bones:
        require(fbx.error(np.array(bone.matrix), np.array(bone.bone.matrix_local)) < .001,
                ('stale rest pose', bone.name))
    defaults = {}
    export_body(defaults, folder / f'SK_{i}.fbx', rig, mesh, unit_normals(g))
    rig.data.pose_position = 'POSE'
    for name, series in expected.items():
        activate(rig, bpy.data.actions[name])
        scene.frame_end = len(series) - 1
        scene.frame_set(0)
        fbx.export_without_wrapper(defaults, folder / f'A_{i}_{name}.fbx', rig)
    return reference, expected, samples


def normalized(g, key, component, width, dtype):
    a = g.doc['accessors'][g.attrs[key]]
    require(a['normalized'] and a['componentType'] == component, key)
    view = g.doc['bufferViews'][a['bufferView']]
    size = np.dtype(dtype).itemsize
    data = np.ndarray((a['count'], width), dtype, g.view(a['bufferView']),
                      a.get('byteOffset', 0), (view.get('byteStride', width * size), size))
    return np.maximum(data.astype(np.float32) / np.iinfo(dtype).max, -1)


def unit_normals(g):
    normals = normalized(g, 'NORMAL', 5120, 3, 'i1')[:, [2, 0, 1]]
    return normals / np.linalg.norm(normals, axis=1, keepdims=True)


def export_body(defaults, path, rig, mesh, normals):
    # Blender's split-normal encoding snaps some directions on narrow triangles.
    # Retain the decoded GLB normals directly in the FBX's indexed corner layer.
    indices = np.empty(len(mesh.data.loops), np.int32)
    mesh.data.loops.foreach_get('vertex_index', indices)
    write = fbx.encode_bin.write

    def with_normals(target, root, version):
        geo = one(e for e in fbx.child(root, b'Objects').elems if e.id == b'Geometry')
        layer = fbx.child(geo, b'LayerElementNormal')
        for name, data in [(b'Normals', normals.astype('<f8').flatten()), (b'NormalsIndex', indices)]:
            field = fbx.child(layer, name)
            field.props.clear()
            field.props_type.clear()
            if name == b'Normals':
                field.add_float64_array(data)
            else:
                field.add_int32_array(data)
        write(target, root, version)

    fbx.encode_bin.write = with_normals
    try:
        fbx.export_without_wrapper(defaults, path, rig, mesh)
    finally:
        fbx.encode_bin.write = write


def stored_normals(path):
    tree, _ = fbx.parse_fbx.parse(str(path))
    geo = one(e for e in fbx.child(tree, b'Objects').elems if e.id == b'Geometry')
    layer = fbx.child(geo, b'LayerElementNormal')
    require(fbx.child(layer, b'MappingInformationType').props[0] == b'ByPolygonVertex', 'mapping')
    data = np.asarray(fbx.child(layer, b'Normals').props[0]).reshape(-1, 3)
    return data[np.asarray(fbx.child(layer, b'NormalsIndex').props[0])]


def verify_body(i, folder, g, tree, fps, height, reference):
    scene = fbx.reset(fps)
    info = fbx.import_fbx(folder / f'SK_{i}.fbx')
    rig, mesh = one(fbx.objects('ARMATURE')), one(fbx.objects('MESH'))
    require(fbx.parents(rig) == tree and not bpy.data.actions, 'rest hierarchy')
    require(one(mesh.data.materials).name == 'M_' + i, 'material')
    require(one(m for m in mesh.modifiers if m.type == 'ARMATURE').object == rig, 'skin')
    scene.frame_set(0)
    box = fbx.bounds(mesh)
    measured = float(box[1, 2] - box[0, 2])
    diff = abs(measured / height - 1) * 100
    require(diff <= 2 and abs(info['raw_height_cm'] - measured * 100) < .001, ('height', info, measured))
    xyz = g.floats(g.attrs['POSITION'])[:, [2, 0, 1]]
    require(len(mesh.data.vertices) == len(xyz), 'vertex count')
    indices = np.empty(len(mesh.data.loops), np.int32)
    mesh.data.loops.foreach_get('vertex_index', indices)
    uv = normalized(g, 'TEXCOORD_0', 5123, 2, '<u2')[indices]
    uv[:, 1] = 1 - uv[:, 1]
    normals = unit_normals(g)[indices]
    rest = np.array([rig.data.bones[n].matrix_local for n in tree])
    checks = dict(position_m=fbx.error(xyz, fbx.coords(mesh.data.vertices, 'co', 3) / 100),
                  uv=fbx.error(uv, fbx.coords(mesh.data.uv_layers.active.data, 'uv', 2)),
                  normal=fbx.error(reference['normals'], fbx.coords(mesh.data.corner_normals, 'vector', 3)),
                  raw_normal=fbx.error(normals, stored_normals(folder / f'SK_{i}.fbx')),
                  weight=fbx.error(reference['weights'], fbx.weights(mesh, list(tree))),
                  rest_rotation=fbx.error(rest[:, :3, :3], reference['rest'][:, :3, :3]),
                  rest_head_m=fbx.error(rest[:, :3, 3] / 100, reference['rest'][:, :3, 3]),
                  rest_z_m=abs(float(box[0, 2]) - reference['rest_z']))
    print(i, 'body', measured, checks, flush=True)
    for key, value in checks.items():
        require(value < (.002 if key == 'normal' else .0001), (key, value))
    audit = dict(input_vertices=len(xyz), vertices=len(mesh.data.vertices), input_bones=len(tree),
                 bones=len(rig.data.bones), root='Hips', material=mesh.data.materials[0].name,
                 height_m=measured, height_error_percent=diff, fbx=info, max_error=checks,
                 input_rest_z_m=reference['rest_z'], rest_z_m=float(box[0, 2]))
    return rest, audit, dict(min=box[0].tolist(), max=box[1].tolist())


def verify_clips(i, folder, tree, fps, metadata, reference, expected, samples, rest, audit, contact):
    rows = []
    for name, values in expected.items():
        scene = fbx.reset(fps)
        info = fbx.import_fbx(folder / f'A_{i}_{name}.fbx')
        anim = one(fbx.objects('ARMATURE'))
        require(not fbx.objects('MESH') and fbx.parents(anim) == tree, name)
        require(fbx.error(rest, np.array([anim.data.bones[n].matrix_local for n in tree])) < .001,
                'animation reference pose')
        action = one(bpy.data.actions)
        a, b = action.frame_range
        frames = one({len(c.keyframe_points) for c in fbx.curves(action)})
        require(a == 0 and b == frames - 1 and frames == len(values), (name, a, b, frames))
        require(scene.render.fps / scene.render.fps_base == fps, 'fps')
        actual = fbx.poses(anim, list(tree), frames, False)
        pos = float(np.linalg.norm(actual[:, :, :3, 3] - values[:, :, :3, 3], axis=2).max())
        rot = fbx.error(actual[:, :, :3, :3], values[:, :, :3, :3])
        seam = fbx.error(actual[0], actual[-1])
        row = dict(name=name, **metadata[name])
        require(pos < .0001 and rot < .0001 and (not row['loop'] or seam < .0001),
                (name, pos, rot, seam))
        hips = actual[:, list(tree).index('Hips'), :3, 3]
        xy = hips[-1, :2] - hips[0, :2]
        row.update(frames=frames, input_frames=len(values), fps=fps, start_frame=int(a),
                   end_frame=int(b), bones=len(anim.data.bones), meshes=0, fbx=info,
                   measured_seconds=(frames - 1) / fps, hips_delta_xy_m=xy.tolist(),
                   hips_horizontal_displacement_m=float(np.linalg.norm(xy)),
                   hips_height_range_m=[float(hips[:, 2].min()), float(hips[:, 2].max())],
                   max_bone_position_error_m=pos, max_basis_error=rot, loop_max_delta=seam)
        if name in samples:
            out = sample(scene, anim, frames, False)
            tests = []
            for t, src in samples[name].items():
                errors = np.linalg.norm(src - out[t], axis=1)
                tests.append(dict(percent=t, glb_m=src.tolist(), fbx_m=out[t].tolist(),
                                  error_m=errors.tolist()))
            peak = max(max(test['error_m']) for test in tests)
            require(peak <= .01, (name, peak))
            row['world_check'] = dict(joints=JOINTS, samples=tests, max_error_m=peak)
        if name == 'Casual_Walk':
            fbx.import_fbx(folder / f'SK_{i}.fbx')
            body = one(o for o in fbx.objects('ARMATURE') if o != anim)
            activate(body, action)
            z = soles(scene, one(fbx.objects('MESH')), frames, contact)
            require(fbx.error(np.array(z), reference['walk']) < .0001, 'walk soles')
            audit.update(walk_z_m=z[0], left_contact_phase=contact, left_contact_z_m=z[1],
                         input_walk_z_m=reference['walk'][0], input_left_contact_z_m=reference['walk'][1])
        rows.append(row)
    return rows


def textures(i, folder, g):
    mat = one(g.doc['materials'])
    pbr = mat['pbrMetallicRoughness']
    require(mat['occlusionTexture']['index'] == pbr['metallicRoughnessTexture']['index'], 'ORM')
    result = {}
    with TemporaryDirectory(dir=folder) as tmp:
        for key, ref in [('BaseColor', pbr['baseColorTexture']), ('Normal', mat['normalTexture']),
                         ('ORM', mat['occlusionTexture'])]:
            fmt, data = g.image(ref)
            src = Path(tmp) / f'{key}.{fmt}'
            src.write_bytes(data)
            im = bpy.data.images.load(str(src), check_existing=False)
            space = 'sRGB' if key == 'BaseColor' else 'Non-Color'
            im.colorspace_settings.name = space
            size = list(im.size)
            require(min(size) > 0, key)
            path = folder / f'T_{i}_{key}.png'
            im.file_format = 'PNG'
            im.save(filepath=str(path))
            with path.open('rb') as f:
                hdr = f.read(24)
            require(hdr.startswith(b'\x89PNG') and list(struct.unpack('>2I', hdr[16:])) == size, key)
            png = bpy.data.images.load(str(path), check_existing=False)
            png.colorspace_settings.name = space
            before = np.empty(size[0] * size[1] * 4, np.float32)
            after = np.empty_like(before)
            im.pixels.foreach_get(before)
            png.pixels.foreach_get(after)
            require(np.array_equal(before, after), (key, fbx.error(before, after)))
            result[key] = dict(file=path.name, pixels=size, color_space=space, pixel_match=True)
            bpy.data.images.remove(im)
            bpy.data.images.remove(png)
    result['ORM']['channels'] = dict(R='occlusion', G='roughness', B='metallic')
    result['Normal'].update(format='OpenGL', green='+Y', ue_flip_green=True,
                            basis='glTF normalTexture / Blender tangent-space Normal Map')
    return result


def run(i, data, date):
    meta = data['characters'][i]
    fps = data['fps']
    g = fbx.GLB(SRC / f'{i}.glb')
    source = g.path.relative_to(fbx.UE.parent).as_posix()
    records = fbx.read(fbx.UE.parent / 'provenance/meshy-v19.json')['assets']
    require(g.sha == one(r['sha256'] for r in records if r['file'] == source), 'GLB sha256')
    tree = hierarchy(g)
    clips = data['clips']
    names = [a['name'] for a in g.doc['animations']]
    require(len(names) == len(set(names)) and set(names) <= set(meta['clips']) & set(clips), i)
    contact = clips['Casual_Walk']['contacts']['left'][0][0]
    folder = fbx.UE / 'Assets/Characters' / i
    folder.mkdir(parents=True, exist_ok=True)
    reference, expected, samples = build(i, folder, g, tree, fps, contact)
    sys.stdout.flush()
    rest, audit, box = verify_body(i, folder, g, tree, fps, meta['height'], reference)
    rows = verify_clips(i, folder, tree, fps, clips, reference, expected, samples, rest, audit, contact)
    maps = textures(i, folder, g)
    settings = dict(**fbx.OPTIONS, scene_scale_length=.01, data_scale=100, rotation_z_degrees=90,
                    front='+X', strip_identity_null=True, bake_anim=dict(SK=False, A=True),
                    normals='normalized GLB SNORM8, indexed by polygon vertex')
    entry = dict(id=i, name=meta['label'], input=source,
                 glb_sha256=g.sha, export_date=date)
    fbx.save(folder / f'{i}.json', dict(**entry, height_m=meta['height'], hipsHeight=meta['hipsHeight'],
             legLength=meta['legLength'], bbox_m=box, verification=audit, bones=list(tree),
             parents=tree, fps=fps, clips=rows, textures=maps, blender=bpy.app.version_string,
             settings=settings, clips_json_sha256=sha256((SRC / 'clips.json').read_bytes()).hexdigest()))
    entry.update(input_clips=len(names), clips=len(rows), input_bones=len(tree), bones=audit['bones'],
                 input_vertices=audit['input_vertices'], vertices=audit['vertices'],
                 input_frames=sum(r['input_frames'] for r in rows), frames=sum(r['frames'] for r in rows),
                 height_m=audit['height_m'], height_error_percent=audit['height_error_percent'],
                 rest_z_m=audit['rest_z_m'], left_contact_z_m=audit['left_contact_z_m'],
                 max_bone_position_error_m=max(r['max_bone_position_error_m'] for r in rows))
    if samples:
        entry['world_check_max_error_m'] = {r['name']: r['world_check']['max_error_m']
                                            for r in rows if 'world_check' in r}
    print('Verified', entry, flush=True)
    return entry


def main():
    ids = (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []) or IDS
    require(set(ids) <= set(IDS), ids)
    data = fbx.read(SRC / 'clips.json')
    date = datetime.now(timezone(timedelta(hours=9))).date().isoformat()
    entries = [run(i, data, date) for i in ids]
    if ids == IDS:
        fbx.save(fbx.UE / 'provenance/characters_web_dist.json',
                 dict(export_date=date, generation='Meshy API',
                      motion=['Meshy 動作ライブラリ', 'Meshy Text to Motion', 'CMU'],
                      sources=['provenance/meshy-v19.json', 'NOTICE.md'], assets=entries))
    print('Verified:', len(entries), sum(e['clips'] for e in entries))


if __name__ == '__main__':
    main()
