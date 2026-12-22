"""Blender -b -P tools/blender/outfit_fit.py -- --char hero"""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from math import pi, sin, cos, tau

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from outfit_math import BONES, SEGMENTS, SCALE, SLOTS, face_slot, length_ratio, rotation

ROOT = HERE.parents[1] / "Unreal"
JOINTS = ROOT / "Generated/manny/joints.json"
TO_UE = Matrix.Diagonal((100., -100., 100.))


def world(p):
    return Vector((p[0], -p[1], p[2])) / 100.


def read_body(fbx, meta):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0
    bpy.ops.import_scene.fbx(filepath=str(fbx), use_anim=False, use_image_search=False,
                             use_custom_normals=False, ignore_leaf_bones=False,
                             automatic_bone_orientation=False)
    arm, = (o for o in scene.objects if o.type == 'ARMATURE')
    obj, = (o for o in scene.objects if o.type == 'MESH')
    parents = {b.name: b.parent.name if b.parent else None for b in arm.data.bones}
    if parents != meta['parents'] or set(parents) != set(meta['bones']):
        raise ValueError('FBX と JSON の骨が一致しません')
    if not obj.data.uv_layers or len(obj.data.materials) != 1:
        raise ValueError('UV と元の材質を確認してください')
    return arm, obj


def split_materials(obj):
    mesh = obj.data
    base = mesh.materials[0]
    base.name = SLOTS[0]
    for name in SLOTS[1:]:
        mat = base.copy()
        mat.name = name
        mesh.materials.append(mat)
    weights = np.zeros((len(obj.vertex_groups), len(mesh.vertices)))
    for v in mesh.vertices:
        for g in v.groups:
            weights[g.group, v.index] = g.weight
    if not np.allclose(weights.sum(axis=0), 1., atol=1e-5):
        raise ValueError('元の体の重みが不足しています')
    groups = obj.vertex_groups
    hands = np.maximum(weights[groups['LeftHand'].index], weights[groups['RightHand'].index])
    head = weights[groups['Head'].index]
    for f in mesh.polygons:
        f.material_index = SLOTS.index(face_slot(f.vertices, hands, head))


def align_pivots(arm, obj, bones, joints):
    # 自動リグの頭は顎、手首は袖の中、足首は脛にある。再バインド前に支点だけを直す。
    local = arm.matrix_world.inverted() @ obj.matrix_world
    vertices = np.array([local @ v.co for v in obj.data.vertices])
    cm = arm.matrix_world.to_scale().x * 100.
    floor = float(vertices[:, 2].min())
    bones['Head'].head.z = float(vertices[:, 2].max()) - (180.5 - joints['head'][2]) / cm
    for side, suffix in (('Left', 'l'), ('Right', 'r')):
        wrist = bones[side + 'Hand']
        axis = (wrist.tail - wrist.head).normalized()
        # 中指の末節から先の分を含め、手先まで約 18 cm。
        fingertip = float(np.max(vertices @ np.array(axis)))
        wrist.head += axis * (fingertip - wrist.head.dot(axis) - 18. / cm)
        foot, toe = bones[side + 'Foot'], bones[side + 'ToeBase']
        direction = toe.head - foot.head
        direction.z = 0.
        ankle, ball = Vector(joints['foot_' + suffix]), Vector(joints['ball_' + suffix])
        # 元の足の開きを残し、足首と拇趾球の高低差で草履が傾かないようにする。
        foot.head.z = floor + ankle.z / cm
        toe.head = foot.head + direction.normalized() * ((ball - ankle).xy.length / cm)
        toe.head.z = floor + ball.z / cm


def pose_body(arm, obj, joints):
    # 元の FBX の正面は +X。キットの書き出しで UE の Y だけが反転する。
    arm.matrix_world = Matrix.Rotation(-pi/2, 4, 'Z') @ Matrix.Scale(SCALE, 4) @ arm.matrix_world
    bpy.context.view_layer.update()
    inverse = arm.matrix_world.inverted()
    targets = {key: inverse @ world(joints[name]) for key, name in BONES.items()}
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    bones = arm.data.edit_bones
    for b in bones:
        b.use_connect = False
        b.inherit_scale = 'NONE'
    original = {b.name: b.head.copy() for b in bones}
    align_pivots(arm, obj, bones, joints)
    shifts = {b.name: (b.head - original[b.name]).length * arm.matrix_world.to_scale().x * 100 for b in bones
              if (b.head - original[b.name]).length > .001}
    for key, child in SEGMENTS.items():
        bones[key].tail = bones[child].head
    bpy.ops.object.mode_set(mode='OBJECT')

    rotations = {}
    for key, name in BONES.items():
        pose = arm.pose.bones[key]
        rest = pose.bone
        m = rest.matrix_local.to_3x3()
        direction = rest.tail_local - rest.head_local
        if key in SEGMENTS:
            target = targets[SEGMENTS[key]] - targets[key]
            scale = Matrix.Diagonal((1., length_ratio(direction, target), 1.))
            rotations[key] = Matrix(rotation(direction, target))
            m = rotations[key] @ m @ scale
        elif key.endswith('ToeBase'):
            m = rotations[key.replace('ToeBase', 'Foot')] @ m
        elif key.endswith('Hand'):
            # 指が一体のため、掌から指先までを中指の末節へ向ける。
            target = inverse @ world(joints['middle_03_' + name[-1]]) - targets[key]
            m = Matrix(rotation(direction, target)) @ m
        pose.matrix = Matrix.Translation(targets[key]) @ m.to_4x4()
        bpy.context.view_layer.update()

    evaluated = arm.evaluated_get(bpy.context.evaluated_depsgraph_get())
    errors, endpoints = {}, {}
    for key, name in BONES.items():
        actual = TO_UE @ (evaluated.matrix_world @ evaluated.pose.bones[key].head)
        errors[name] = (actual - Vector(joints[name])).length
        if key in SEGMENTS:
            tip = TO_UE @ (evaluated.matrix_world @ evaluated.pose.bones[key].tail)
            dest = Vector(joints[BONES[SEGMENTS[key]]])
            endpoints[name] = (tip - dest).length
    return dict(joint_errors_cm=errors, segment_end_errors_cm=endpoints, pivot_adjustments_cm=shifts,
                max_error_cm=max(errors.values()), scale=SCALE,
                missed={k: '評価後の骨の始点が目標から 1.5 cm 超' for k, v in errors.items() if v > 1.5})


def bake(obj, arm):
    deps = bpy.context.evaluated_depsgraph_get()
    evaluated = obj.evaluated_get(deps)
    mesh = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=deps)
    mesh.transform(evaluated.matrix_world)
    if len(mesh.vertices) != len(obj.data.vertices) or not np.array_equal(uv(mesh), uv(obj.data)):
        raise ValueError('変形で頂点数か UV が変わりました')
    obj.modifiers.clear()
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)
    obj.data = mesh
    obj.vertex_groups.clear()
    bpy.data.objects.remove(arm, do_unlink=True)
    mesh.update()
    # UV の継ぎ目で分かれた同じ位置の頂点にも、面積で平均した法線を使う。
    xyz = np.array([v.co for v in mesh.vertices])
    _, groups = np.unique(xyz.round(6), axis=0, return_inverse=True)
    groups = groups.ravel()
    face = np.array([f.vertices[:] for f in mesh.polygons])
    a, b, c = xyz[face].transpose(1, 0, 2)
    normals = np.zeros_like(xyz)
    area = np.cross(b - a, c - a)
    for corners in face.T:
        np.add.at(normals, groups[corners], area)
    normals /= np.maximum(1e-15, np.linalg.norm(normals, axis=1, keepdims=True))
    mesh.polygons.foreach_set('use_smooth', np.ones(len(face), dtype=bool))
    mesh.normals_split_custom_set_from_vertices(normals[groups].tolist())
    bpy.context.view_layer.update()


def uv(mesh):
    values = np.empty(2 * len(mesh.loops), dtype=np.float32)
    mesh.uv_layers.active.data.foreach_get('uv', values)
    return values


def export_and_check(obj, path, report):
    obj.name = path.stem
    obj.data.name = path.stem
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    settings = dict(apply_unit_scale=True, global_scale=1., apply_scale_options='FBX_SCALE_ALL',
                    axis_forward='-Z', axis_up='Y', object_types={'MESH'}, use_mesh_modifiers=True,
                    mesh_smooth_type='FACE', use_selection=True, bake_anim=False,
                    add_leaf_bones=False, path_mode='STRIP')
    if bpy.ops.export_scene.fbx(filepath=str(path), **settings) != {'FINISHED'}:
        raise RuntimeError(path.name)
    points = np.array([v.co for v in obj.data.vertices])
    uvs = uv(obj.data)
    slots = [f.material_index for f in obj.data.polygons]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(path), use_anim=False, use_image_search=False)
    imported, = bpy.context.scene.objects
    mesh = imported.data
    if imported.type != 'MESH' or imported.vertex_groups or tuple(m.name for m in mesh.materials) != SLOTS:
        raise ValueError('FBX の骨または材質枠が不正です')
    if slots != [f.material_index for f in mesh.polygons]:
        raise ValueError('FBX の材質割り当てが変わりました')
    delta = points - np.array([imported.matrix_world @ v.co for v in mesh.vertices])
    error = float(np.linalg.norm(delta, axis=1).max() * 100)
    uv_error = float(np.max(np.abs(uv(mesh) - uvs)))
    report['roundtrip'] = dict(max_position_cm=error, max_uv=uv_error)
    if error > .001 or uv_error > .00001:
        raise ValueError(report['roundtrip'])
    return imported


def inspect(mesh, joints):
    points = np.array([TO_UE @ v.co for v in mesh.vertices])
    slots = np.array([f.material_index for f in mesh.polygons])
    faces = np.array([f.vertices[:] for f in mesh.polygons])
    lo, hi = points.min(0), points.max(0)
    head = points[faces[slots == SLOTS.index('Head')].ravel()]
    inside = np.all((head.min(0) <= joints['head']) & (joints['head'] <= head.max(0)))
    centers = points[faces[slots == SLOTS.index('Hands')]].mean(axis=1)
    distances = {}
    for name, sign in (('hand_l', 1), ('hand_r', -1)):
        center = centers[centers[:, 0] * sign > 0].mean(axis=0)
        distances[name] = float(np.linalg.norm(center - joints[name]))
    return dict(vertices=len(points), faces=len(faces), slot_faces=dict(zip(SLOTS, np.bincount(slots).tolist())),
                bounds_cm=dict(min=lo.tolist(), max=hi.tolist()), height_cm=float(hi[2] - lo[2]),
                head_contains_joint=bool(inside), hand_center_errors_cm=distances)


def link(data, position):
    obj = bpy.data.objects.new(data.name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = position
    return obj


def overlay(records, camera):
    # 関節をカメラ手前に平行投影し、衣装の陰でも読めるようにする。
    coords = {j['name']: camera.matrix_world.inverted() @ world(j['p']) for j in records}
    vertices, faces, colors = [], [], []

    def polygon(points, color, z):
        faces.append(tuple(range(len(vertices), len(vertices) + len(points))))
        vertices.extend((p.x, p.y, z) for p in points)
        colors.append(color)

    for joint in records:
        name, parent = joint['name'], joint['parent']
        if name.startswith('ik_') or name in ('root', 'interaction', 'center_of_mass'):
            continue
        color = 1 if name.endswith('_l') else 2 if name.endswith('_r') else 0
        p, q = coords[name].xy, coords[parent].xy
        small = name not in BONES.values() and not name.startswith(('neck', 'spine'))
        for edge in (True, False):
            ink = 3 if edge else color
            w = (.0007 if small else .0019) + (.0009 if edge else 0)
            if parent != 'root' and 'twist' not in name and (p - q).length > .001:
                d = Vector((q.y - p.y, p.x - q.x)).normalized() * w
                polygon((p+d, q+d, q-d, p-d), ink, -.51 if edge else -.50)
            r = (.003 if small else .008) + (.0019 if edge else 0)
            polygon([p + r*Vector((cos(i*tau/20), sin(i*tau/20))) for i in range(20)],
                    ink, -.49 if edge else -.48)
    mesh = bpy.data.meshes.new('Manny')
    mesh.from_pydata(vertices, [], faces)
    for rgb in ((1., .85, .35), (.03, .8, 1.), (1., .25, .06), (.012, .015, .022)):
        mat = bpy.data.materials.new('Joint')
        nodes = mat.node_tree.nodes
        emission = nodes.new('ShaderNodeEmission')
        emission.inputs[0].default_value = (*rgb, 1.)
        mat.node_tree.links.new(emission.outputs[0], nodes['Material Output'].inputs[0])
        mesh.materials.append(mat)
    for face, color in zip(mesh.polygons, colors):
        face.material_index = color
    guide = link(mesh, (0, 0, 0))
    guide.parent = camera
    guide.visible_shadow = False
    guide.visible_diffuse = False
    guide.visible_glossy = False
    return guide


def previews(obj, records, texture, out):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 24
    scene.cycles.max_bounces = 1
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.denoising_use_gpu = False
    scene.render.resolution_x, scene.render.resolution_y = 900, 1200
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (.115, .14, .17)
    image = bpy.data.images.load(str(texture))
    for mat in obj.data.materials:
        nodes = mat.node_tree.nodes
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image
        shader = nodes['Principled BSDF']
        shader.inputs['Roughness'].default_value = .85
        mat.node_tree.links.new(tex.outputs['Color'], shader.inputs['Base Color'])
    center = Vector((0, 0, .9))
    for position in ((-1.5, -2., 2.6), (1.7, -1.1, 2.), (.8, 2., 2.5), (-1.7, 1., 1.)):
        light = link(bpy.data.lights.new('Softbox', 'AREA'), position)
        light.data.energy, light.data.size = 115., 2.2
        light.rotation_euler = (center - light.location).to_track_quat('-Z', 'Y').to_euler()
    camera = link(bpy.data.cameras.new('Ortho'), center)
    camera.data.type, camera.data.ortho_scale = 'ORTHO', 1.97
    scene.camera = camera
    for key, offset in (('front', (0, -3, 0)), ('side', (3, 0, 0)), ('back', (0, 3, 0))):
        camera.location = center + Vector(offset)
        camera.rotation_euler = (-Vector(offset)).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.view_layer.update()
        guide = overlay(records, camera)
        scene.render.filepath = str(out / f'fit_{key}.png')
        if bpy.ops.render.render(write_still=True) != {'FINISHED'}:
            raise RuntimeError(key)
        bpy.data.objects.remove(guide, do_unlink=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--char', choices=('hero', 'soldier'), required=True)
    char = parser.parse_args(sys.argv[sys.argv.index('--') + 1:]).char
    directory = ROOT / 'Assets/Characters' / char
    fbx = directory / f'SK_{char}.fbx'
    info = directory / f'{char}.json'
    arm, obj = read_body(fbx, json.loads(info.read_text(encoding='utf-8')))
    records = json.loads(JOINTS.read_text(encoding='utf-8'))['joints']
    joints = {j['name']: j['p'] for j in records}
    texture = directory / f'T_{char}_BaseColor.png'
    out = directory / '_fit'
    out.mkdir(exist_ok=True)
    split_materials(obj)
    report = pose_body(arm, obj, joints)
    bake(obj, arm)
    report.update(inspect(obj.data, joints))
    report['input_sha256'] = {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                              for p in (fbx, info, JOINTS, texture)}
    imported = export_and_check(obj, out / f'SM_{char}_fit.fbx', report)
    (out / 'fit_report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2,
                                                   allow_nan=False) + '\n', encoding='utf-8')
    previews(imported, records, texture, out)
    print(char, report['max_error_cm'], report['roundtrip'])


if __name__ == '__main__':
    main()
