"""Export the seven Meshy humans and measure each binary FBX in a fresh scene."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from io_scene_fbx import parse_fbx, encode_bin
from collections import Counter
from mathutils import Matrix, Quaternion

UE = Path(__file__).resolve().parents[2]
SRC = Path.home() / "Projects/kamakura-w2c/meshy-1127"
V3 = SRC / "animate_v3"
IDS = "tokiyuki yorishige ooyoroi_musha naginata_hei tabisou tabi_onna nibakobi".split()
ROT = Matrix.Rotation(np.pi / 2, 4, 'Z')  # Blender -Y -> FBX +X
CM = ROT @ Matrix.Scale(100, 4)
OPTIONS = dict(global_scale=1.0, apply_unit_scale=True, apply_scale_options='FBX_SCALE_NONE',
               axis_forward='Y', axis_up='Z', primary_bone_axis='Y', secondary_bone_axis='X',
               use_selection=True, use_mesh_modifiers=False, use_armature_deform_only=True,
               add_leaf_bones=False, armature_nodetype='NULL', path_mode='STRIP',
               bake_anim_use_all_bones=True, bake_anim_use_nla_strips=False,
               bake_anim_use_all_actions=False, bake_anim_force_startend_keying=True,
               bake_anim_step=1.0, bake_anim_simplify_factor=0.0)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_bytes())


def save(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n",
                    encoding="utf-8")


class GLB:
    """Read embedded images and the original accessor values without any vertex merging."""
    def __init__(self, path):
        self.path = path
        data = path.read_bytes()
        self.sha = sha256(data).hexdigest()
        n = struct.unpack_from("<I", data, 12)[0]
        self.doc = json.loads(data[20:20+n])
        self.data = memoryview(data)[28+n:]
        self.attrs = self.doc['meshes'][0]['primitives'][0]['attributes']

    def view(self, idx):
        v = self.doc['bufferViews'][idx]
        start = v.get('byteOffset', 0)
        return self.data[start:start + v['byteLength']]

    def floats(self, idx):
        a = self.doc['accessors'][idx]
        require(a['componentType'] == 5126, 'expected floats')
        width = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)[a['type']]
        v = self.doc['bufferViews'][a['bufferView']]
        return np.ndarray((a['count'], width), '<f4', self.view(a['bufferView']),
                          a.get('byteOffset', 0), (v.get('byteStride', width * 4), 4))

    def image(self, ref):
        tex = self.doc['textures'][ref['index']]
        source = tex if 'source' in tex else tex['extensions']['EXT_texture_webp']
        im = self.doc['images'][source['source']]
        return im['mimeType'].split('/')[1], self.view(im['bufferView'])


def uv_check(original, rigged):
    a, b = [g.floats(g.attrs['TEXCOORD_0']) for g in (original, rigged)]
    n, m = [g.doc['accessors'][g.attrs['POSITION']]['count'] for g in (original, rigged)]
    require((n, m) == (len(a), len(b)), "missing UVs")
    count = int(np.all(a[:min(n, m)] == b[:min(n, m)], axis=1).sum())
    return dict(original_vertices=n, rigged_vertices=m, identical_uv_at_same_index=count,
                match=n == m == count)


def textures(g, prefix, suffix):
    mat = g.doc['materials'][0]
    pbr = mat['pbrMetallicRoughness']
    maps = [('BaseColor', pbr['baseColorTexture']), ('Normal', mat['normalTexture']),
            ('MetallicRoughness', pbr['metallicRoughnessTexture'])]
    result = {}
    with TemporaryDirectory(dir=prefix.parent) as tmp:
        for name, ref in maps:
            fmt, data = g.image(ref)
            src = Path(tmp) / (name + '.' + fmt)
            src.write_bytes(data)
            im = bpy.data.images.load(str(src), check_existing=False)
            im.colorspace_settings.name = 'sRGB' if name == 'BaseColor' else 'Non-Color'
            size = list(im.size)
            require(min(size) > 0, name)
            channels = [('Roughness', 1), ('Metallic', 2)] if name == 'MetallicRoughness' else [(name, None)]
            if name == 'MetallicRoughness':
                pixels = np.empty(size[0] * size[1] * 4, np.float32)
                im.pixels.foreach_get(pixels)
                rgba = pixels.reshape(-1, 4)
                packed = rgba[:, 1:3].copy()
            for key, channel in channels:
                path = prefix.with_name(prefix.name + key + suffix + '.png')
                if channel is not None:
                    rgba[:, :3] = packed[:, channel-1:channel]
                    rgba[:, 3] = 1
                    im.pixels.foreach_set(pixels)
                    im.update()
                if fmt == 'png' and channel is None:
                    path.write_bytes(data)
                else:
                    im.file_format = 'PNG'
                    im.save(filepath=str(path))
                with path.open('rb') as f:
                    hdr = f.read(24)
                require(hdr.startswith(b'\x89PNG') and list(struct.unpack('>2I', hdr[16:])) == size, key)
                result[key] = dict(file=path.name, pixels=size, color_space=im.colorspace_settings.name)
            bpy.data.images.remove(im)
    return result


def reset(fps, scale=1.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = scale
    scene.render.fps = fps
    scene.render.fps_base = 1
    scene.frame_start = 0
    scene.frame_end = 0
    return scene


def one(items):
    item, = items
    return item


def objects(kind):
    return [o for o in bpy.context.scene.objects if o.type == kind]


def curves(action):
    return one(one(one(action.layers).strips).channelbags).fcurves


def parents(rig):
    return {b.name: b.parent.name if b.parent else None for b in rig.data.bones}


def coords(items, field, width):
    dst = np.empty(len(items) * width, np.float32)
    items.foreach_get(field, dst)
    return dst.reshape(-1, width)


def bounds(mesh):
    ob = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    xyz = coords(ob.data.vertices, 'co', 3)
    mat = np.array(ob.matrix_world)
    world = xyz @ mat[:3, :3].T + mat[:3, 3]
    return np.array([world.min(axis=0), world.max(axis=0)])


def export(path, rig, mesh=None):
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    if mesh:
        mesh.select_set(True)
    types = {'ARMATURE', 'MESH'} if mesh else {'ARMATURE'}
    result = bpy.ops.export_scene.fbx(filepath=str(path), object_types=types,
                                      bake_anim=mesh is None, **OPTIONS)
    require('FINISHED' in result, path.name)


def inspect_fbx(path):
    tree, version = parse_fbx.parse(str(path))
    props = child(child(tree, b'GlobalSettings'), b'Properties70')
    units = {p.props[0].decode(): p.props[-1] for p in props.elems
             if p.props[0] in (b'UnitScaleFactor', b'OriginalUnitScaleFactor', b'UpAxis', b'TimeMode')}
    nodes = child(tree, b'Objects').elems
    models = [e for e in nodes if e.id == b'Model']
    require(all(e.props[2] != b'Null' for e in models), 'extra root')
    bones = {e.props[0]: e.props[1].split(b'\0')[0] for e in models if e.props[2] == b'LimbNode'}
    roots = [bones[c.props[1]] for c in child(tree, b'Connections').elems
             if c.props[2] == 0 and c.props[1] in bones]
    require(roots == [b'Hips'], 'extra root')
    require(sum(e.id == b'Geometry' for e in nodes) == int(path.name.startswith('SK_')), 'geometry')
    require(units['UnitScaleFactor'] == 1 and units['UpAxis'] == 2, units)
    require(sum(e.props[2] == b'LimbNode' for e in models) == 24, 'FBX bones')
    for e in nodes:
        if e.id == b'Geometry':
            xyz = np.asarray(child(e, b'Vertices').props[0]).reshape(-1, 3)
            units['raw_height_cm'] = float(np.ptp(xyz[:, 2]))
    return units


def poses(rig, names, frames, source):
    scene = bpy.context.scene
    series = []
    for frame in range(frames):
        scene.frame_set(frame)
        values = np.array([rig.matrix_world @ rig.pose.bones[name].matrix for name in names])
        if source:
            values = np.array(ROT) @ values
        else:
            values[:, :3, :3] *= 100
        series.append(values)
    return np.array(series)


def build(i, g, sk, clips, folder):
    fps, names = sk['fps'], sk['bones']
    scene = reset(fps)
    bpy.ops.import_scene.gltf(filepath=str(g.path), bone_heuristic='BLENDER', merge_vertices=False,
                              disable_bone_shape=True, import_shading='NORMALS')
    rig, mesh = one(objects('ARMATURE')), one(objects('MESH'))
    require(parents(rig) == {n: sk['rest'][n]['parent'] for n in names}, 'hierarchy')
    rig.name = 'Armature'
    mesh.name = 'SK_' + i
    mesh.data.materials.clear()
    mesh.data.materials.append(bpy.data.materials.new('M_' + i))
    rig.animation_data_clear()
    expected = {}
    ad = rig.animation_data_create()
    require(set(clips) == {a['name'] for a in g.doc['animations']}, 'clip names')
    for anim in g.doc['animations']:
        name = anim['name']
        times = one({s['input'] for s in anim['samplers']})
        t = g.floats(times).flatten()
        require(np.allclose(t * fps, np.arange(len(t)), atol=1e-4), name)
        action = bpy.data.actions[name]
        ad.action = action
        ad.action_slot = one(action.slots)
        expected[name] = poses(rig, names, len(t), True)
        if name == 'Walk':
            scene.frame_set(0)
            source_z = float(bounds(mesh)[0, 2])
    rig.animation_data_clear()
    rig.data.pose_position = 'REST'
    source_weights = weights(mesh, names)
    # Convert meter data and local translations together, keeping object scales at one.
    scene.unit_settings.scale_length = .01
    normals = coords(mesh.data.corner_normals, 'vector', 3)
    mesh.data.transform(CM)
    mesh.data.normals_split_custom_set(normals @ np.array(ROT)[:3, :3].T)
    rig.data.transform(CM)
    bpy.context.view_layer.update()
    for action in bpy.data.actions:
        for fc in curves(action):
            if fc.data_path.endswith('.location'):
                for k in fc.keyframe_points:
                    k.co_ui.y *= 100
                fc.update()
    rest = {}
    export_without_wrapper(rest, folder / f'SK_{i}.fbx', rig, mesh)
    rig.data.pose_position = 'POSE'
    ad = rig.animation_data_create()
    for name, series in expected.items():
        action = bpy.data.actions[name]
        ad.action = action
        ad.action_slot = one(action.slots)
        scene.frame_end = len(series) - 1
        scene.frame_set(0)
        export_without_wrapper(rest, folder / f'A_{i}_{name}.fbx', rig)
    return expected, source_z, source_weights


def import_fbx(path):
    units = inspect_fbx(path)
    bpy.ops.import_scene.fbx(filepath=str(path), anim_offset=0, use_image_search=False,
                             automatic_bone_orientation=False, ignore_leaf_bones=False)
    return units


def child(node, name):
    return one(e for e in node.elems if e.id == name)


def strip_null(root):
    """Remove only Blender's identity wrapper, its constant curves and its bind-pose entry."""
    def subtract(elem, count):
        value, = struct.unpack('<i', elem.props[0])
        elem.props[0] = struct.pack('<i', value - count)

    objects = child(root, b'Objects')
    links = child(root, b'Connections')
    models = [x for x in objects.elems if x.id == b'Model']
    wrapper = one(x for x in models if x.props[2][4:] == b'Null').props[0]
    hips = one(x for x in models if x.props[1][4:].startswith(b'Hips\0')).props[0]
    drop = {wrapper}
    for c in links.elems:
        if c.props[2] == wrapper:
            if c.props[1] == hips:
                c.props[2] = struct.pack('<q', 0)
            else:
                drop.add(c.props[1])
    drop.update(c.props[1] for c in links.elems if c.props[2] in drop)
    links.elems[:] = [c for c in links.elems if not drop.intersection(c.props[1:3])]
    removed = Counter(x.id for x in objects.elems if x.props[0] in drop)
    require(removed[b'Model'] == 1 and removed[b'NodeAttribute'] == 1, removed)
    objects.elems[:] = [x for x in objects.elems if x.props[0] not in drop]
    for pose in (x for x in objects.elems if x.id == b'Pose'):
        pose.elems.remove(one(x for x in pose.elems if x.id == b'PoseNode'
                              and child(x, b'Node').props[0] == wrapper))
        subtract(child(pose, b'NbPoseNodes'), 1)
    defs = child(root, b'Definitions')
    subtract(child(defs, b'Count'), sum(removed.values()))
    for obj in defs.elems:
        if obj.id == b'ObjectType' and obj.props[0][4:] in removed:
            subtract(child(obj, b'Count'), removed[obj.props[0][4:]])


def export_without_wrapper(rest, *args):
    write = encode_bin.write
    def write_scene(path, root, version):
        strip_null(root)
        # FBX otherwise uses the active pose as default transforms for animation-only files.
        # Keep the SK reference transforms here. The baked curves still start at frame zero.
        for model in child(root, b'Objects').elems:
            if model.id == b'Model' and model.props[2][4:] == b'LimbNode':
                props = child(model, b'Properties70')
                props.elems[:] = deepcopy(rest.setdefault(model.props[1], list(props.elems)))
        write(path, root, version)
    encode_bin.write = write_scene
    try:
        export(*args)
    finally:
        encode_bin.write = write


def weights(mesh, names):
    out = np.zeros((len(mesh.data.vertices), len(names)), dtype=np.float32)
    indices = [names.index(group.name) for group in mesh.vertex_groups]
    for v in mesh.data.vertices:
        for group in v.groups:
            out[v.index, indices[group.group]] = group.weight
    return out


def error(a, b):
    return float(np.max(np.abs(a - b)))


def verify(i, folder, sk, g, height, clips, expected, source_z, source_weights):
    names, fps = sk['bones'], sk['fps']
    hierarchy = {n: sk['rest'][n]['parent'] for n in names}
    require(len(names) == 24 and hierarchy['Hips'] is None, 'skeleton')
    scene = reset(fps)
    units = import_fbx(folder / f'SK_{i}.fbx')
    rig, mesh = one(objects('ARMATURE')), one(objects('MESH'))
    require(parents(rig) == hierarchy and not bpy.data.actions, 'rest hierarchy')
    require(one(mesh.data.materials).name == 'M_' + i, 'material')
    require(one(m for m in mesh.modifiers if m.type == 'ARMATURE').object == rig, 'skin')
    scene.frame_set(0)
    box = bounds(mesh)
    measured = float(box[1, 2] - box[0, 2])
    diff = abs(measured / height - 1) * 100
    require(diff <= 2 and abs(units['raw_height_cm'] - measured * 100) < .001, 'height')
    xyz = g.floats(g.attrs['POSITION'])[:, [2, 0, 1]]
    require(len(mesh.data.vertices) == len(xyz), 'vertices')
    indices = np.empty(len(mesh.data.loops), np.int32)
    mesh.data.loops.foreach_get('vertex_index', indices)
    uv = g.floats(g.attrs['TEXCOORD_0'])[indices]
    uv[:, 1] = 1 - uv[:, 1]
    normals = g.floats(g.attrs['NORMAL'])[indices][:, [2, 0, 1]]
    checks = dict(position_m=error(xyz, coords(mesh.data.vertices, 'co', 3) / 100),
                  uv=error(uv, coords(mesh.data.uv_layers.active.data, 'uv', 2)),
                  normal=error(normals, coords(mesh.data.corner_normals, 'vector', 3)),
                  weight=error(source_weights, weights(mesh, names)))
    rest = np.array([rig.data.bones[n].matrix_local for n in names])
    checks['rest_rotation'] = error(rest[:, :3, :3], np.array([
        ROT.to_3x3() @ Quaternion(sk['rest'][n]['rot']).to_matrix() for n in names]))
    checks['rest_head_m'] = error(rest[:, :3, 3] / 100, np.array([
        sk['rest'][n]['head'] for n in names]) @ np.array(ROT)[:3, :3].T)
    print(i, checks, 'height', measured, 'walk source', source_z)
    for key, value in checks.items():
        require(value < (.002 if key == 'normal' else .0001), (key, value))
    audit = dict(input_vertices=len(xyz), vertices=len(mesh.data.vertices), bones=len(rig.data.bones),
                 root='Hips', material=mesh.data.materials[0].name, armature_modifier=True,
                 height_m=measured, height_error_percent=diff, fbx=units,
                 rest_z_m=float(box[0, 2]), input_walk_z_m=source_z, max_error=checks)
    rows = []
    for name, values in expected.items():
        scene = reset(fps)
        path = folder / f'A_{i}_{name}.fbx'
        info = import_fbx(path)
        anim = one(objects('ARMATURE'))
        require(not objects('MESH') and parents(anim) == hierarchy, name)
        require(error(rest, np.array([anim.data.bones[n].matrix_local for n in names])) < .001,
                'animation reference pose')
        action = one(bpy.data.actions)
        a, b = action.frame_range
        counts = {len(c.keyframe_points) for c in curves(action)}
        frames = one(counts)
        require(a == 0 and b == frames - 1 and frames == len(values), (name, a, b, counts))
        require(scene.render.fps / scene.render.fps_base == fps, 'fps')
        actual = poses(anim, names, frames, False)
        pos = error(actual[:, :, :3, 3], values[:, :, :3, 3])
        rot = error(actual[:, :, :3, :3], values[:, :, :3, :3])
        loop = not clips[name]['once']
        seam = error(actual[0], actual[-1])
        print(i, name, frames, 'position', pos, 'orientation', rot, 'loop', seam)
        require(pos < .0001 and rot < .0001 and (not loop or seam < .0001), name)
        row = {k: clips[name][k] for k in ('label', 'speed', 'once', 'seconds')}
        require(abs(row['seconds'] - (frames - 1) / fps) < .0001, 'duration')
        rows.append(dict(name=name, **row, loop=loop, frames=frames, input_frames=len(values),
                         fps=fps, start_frame=int(a), end_frame=int(b), bones=len(anim.data.bones),
                         meshes=0, fbx=info, max_bone_position_error_m=pos,
                         max_basis_error=rot, loop_max_delta=seam))
        if name == 'Walk':
            import_fbx(folder / f'SK_{i}.fbx')
            body = one(o for o in objects('ARMATURE') if o != anim)
            ad = body.animation_data_create()
            ad.action = action
            ad.action_slot = one(action.slots)
            scene.frame_set(0)
            z = float(bounds(one(objects('MESH')))[0, 2])
            audit['walk_z_m'] = z
            print('walk z', z)
            require(abs(z - source_z) < .0001, 'Walk sole changed')
    return audit, dict(min=box[0].tolist(), max=box[1].tolist()), rows


def run(i, record, date):
    base = V3 / 'humans' / i
    g = GLB(base / f'{i}_anim.glb')
    original = GLB(SRC / 'models' / i / f'{i}.glb')
    declared = one(f['sha256'] for f in record['files']
                   if f['path'] == original.path.relative_to(SRC).as_posix())
    require(declared == original.sha, 'manifest sha256')
    sk_path = base / f'{i}_skeleton.json'
    sk = read(sk_path)
    clips = read(V3 / 'clips_humans.json')[i]['clips']
    height = read(V3 / 'humans/characters.json')[i]['height']
    folder = UE / 'Assets/Characters' / i
    folder.mkdir(parents=True, exist_ok=True)
    uv = uv_check(original, g)
    results = build(i, g, sk, clips, folder)
    audit, box, rows = verify(i, folder, sk, g, height, clips, *results)
    prefix = folder / f'T_{i}_'
    maps = dict(original=textures(original, prefix, ''))
    if not uv['match']:
        maps['rigged'] = textures(g, prefix, '_1k')
    entry = {key: record[key] for key in ('id', 'name', 'meshy_task_id', 'route', 'credits_3d')}
    entry['glb_sha256'] = {x.path.relative_to(SRC).as_posix(): x.sha for x in (original, g)}
    inputs = dict(entry['glb_sha256'])
    for path in [sk_path, V3 / 'clips_humans.json', V3 / 'humans/characters.json', SRC / 'manifest.json']:
        inputs[path.relative_to(SRC).as_posix()] = sha256(path.read_bytes()).hexdigest()
    settings = dict(**OPTIONS, scene_scale_length=.01, data_scale=100, rotation_z_degrees=90,
                    front='+X', strip_identity_null=True, bake_anim=dict(SK=False, A=True))
    save(folder / f'{i}.json', dict(id=i, height_m=height, verification=audit, bbox_m=box,
                                   uv=uv, clips=rows, bones=sk['bones'], fps=sk['fps'],
                                   parents={n: sk['rest'][n]['parent'] for n in sk['bones']},
                                   use_textures='original' if uv['match'] else 'rigged',
                                   textures=maps, input_sha256=inputs, meshy_task_id=entry['meshy_task_id'],
                                   blender=bpy.app.version_string, export_date=date, settings=settings))
    return entry


def main():
    date = datetime.now(timezone(timedelta(hours=9))).date().isoformat()
    assets = {a['id']: a for a in read(SRC / 'manifest.json')['assets']}
    ids = (sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []) or IDS
    require(set(ids) <= set(IDS), ids)
    entries = [run(i, assets[i], date) for i in ids]
    if ids == IDS:
        save(UE / 'provenance/characters_meshy_1127.json',
             dict(export_date=date, generation='Meshy 有料契約中の生成（2026-11-27）', assets=entries))
    print('Verified:', len(entries))


if __name__ == '__main__':
    main()
