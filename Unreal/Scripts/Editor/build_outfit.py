"""Evidence/params.json の char、hands、suffix から Manny 用の体を作る。"""
import json
import math
from pathlib import Path
import re
import runpy

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
BASE = '/Game/Zanka/Characters'
MANNEQUINS = '/Game/Characters/Mannequins'
MANNY = MANNEQUINS + '/Meshes/SKM_Manny_Simple'
SKELETON = MANNEQUINS + '/Meshes/SK_Mannequin'
PHYSICS = MANNEQUINS + '/Rigs/PA_Mannequin'
SLOTS = ('Body', 'Hands', 'Head')
E = u.EditorAssetLibrary
ASSET = u.GeometryScript_AssetUtils
WEIGHTS = u.GeometryScript_BoneWeights
TOOLS = u.AssetToolsHelpers.get_asset_tools()


def load(path):
    asset = E.load_asset(path)
    if not asset:
        raise RuntimeError('資産がありません ' + path)
    return asset


def save(asset):
    if not E.save_loaded_asset(asset, only_if_is_dirty=False):
        raise RuntimeError('保存失敗 ' + asset.get_path_name())
    return asset


def ingest(file, path, options=None):
    if not file.is_file():
        raise FileNotFoundError(file)
    task = u.AssetImportTask()
    task.filename = str(file)
    task.destination_path, task.destination_name = path.rsplit('/', 1)
    task.automated, task.replace_existing, task.save = True, True, False
    if options is not None:
        task.options = options
    TOOLS.import_asset_tasks([task])
    paths = task.get_editor_property('imported_object_paths')
    if not any(str(p).split('.')[0].lower() == path.lower() for p in paths):
        raise RuntimeError(f'取込先が一致しません {file.name} → {path} ({list(paths)})')
    return load(path)


def import_static(file, path):
    options = u.FbxImportUI()
    options.set_editor_properties(dict(import_mesh=True, import_as_skeletal=False,
                                       mesh_type_to_import=u.FBXImportType.FBXIT_STATIC_MESH,
                                       automated_import_should_detect_type=False, override_full_name=True,
                                       import_materials=False, import_textures=False, import_animations=False))
    data = options.get_editor_property('static_mesh_import_data')
    data.set_editor_properties(dict(combine_meshes=True, generate_lightmap_u_vs=False,
                                    auto_generate_collision=False, build_nanite=False,
                                    import_uniform_scale=1., import_translation=u.Vector(0, 0, 0),
                                    import_rotation=u.Rotator(), convert_scene=True,
                                    convert_scene_unit=True, force_front_x_axis=False))
    mesh = ingest(file, path, options)
    settings = mesh.get_editor_property('nanite_settings')
    if settings.enabled:
        settings.set_editor_property('enabled', False)
        u.get_editor_subsystem(u.StaticMeshEditorSubsystem).set_nanite_settings(mesh, settings, True)
    if mesh.get_editor_property('nanite_settings').enabled:
        raise RuntimeError('Nanite を無効にできません ' + path)
    return mesh


def copy_mesh(asset, skeletal):
    lod = u.GeometryScriptMeshReadLOD()
    lod.lod_index = 0
    copy = ASSET.copy_mesh_from_skeletal_mesh if skeletal else ASSET.copy_mesh_from_static_mesh
    mesh, outcome = copy(asset, u.DynamicMesh(), u.GeometryScriptCopyMeshFromAssetOptions(), lod)
    if outcome != u.GeometryScriptOutcomePins.SUCCESS or not mesh or not mesh.get_triangle_count():
        raise RuntimeError(f'LOD 0 の読み込み失敗 {asset.get_name()} {outcome}')
    if skeletal:
        names = [m.material_slot_name for m in asset.get_editor_property('materials')]
    else:
        # 静的メッシュの面 ID はセクション順。枠の登録順と異なることがある。
        _, _, names, outcome = ASSET.get_section_material_list_from_static_mesh(asset, lod)
        if outcome != u.GeometryScriptOutcomePins.SUCCESS:
            raise RuntimeError('セクションを取得できません ' + asset.get_name())
    return mesh, [str(name) for name in names]


def xyz(v):
    return v.x, v.y, v.z


def geometry(mesh, names):
    if sorted(names) != sorted(SLOTS):
        raise ValueError(f'材質枠が違います {names} (期待値 {SLOTS})')
    query = u.GeometryScript_MeshQueries
    lists = u.GeometryScript_List
    _, positions, gaps = query.get_all_vertex_positions(mesh, False)
    points = {i: xyz(v) for i, v in enumerate(lists.convert_vector_list_to_array(positions))
              if not gaps or query.is_valid_vertex_id(mesh, i)}
    _, indices, _ = query.get_all_triangle_indices(mesh, False)
    faces = []
    for i, tri in enumerate(lists.convert_triangle_list_to_array(indices)):
        if tri.x < 0:
            continue
        slot, valid = u.GeometryScript_Materials.get_triangle_material_id(mesh, i)
        if not valid or not 0 <= slot < len(names):
            raise ValueError(f'面 {i} の材質 ID が不正です {slot}')
        faces.append((xyz(tri), names[slot]))
    if not points or len(faces) != mesh.get_triangle_count() or {m for _, m in faces} != set(SLOTS):
        raise ValueError(f'空の枠か欠落した面があります {len(points)} 頂点、{len(faces)} 面')
    return points, faces


def bounds(points):
    axes = list(zip(*points))
    return [min(a) for a in axes], [max(a) for a in axes]


def check_fit(points, faces, joints):
    lo, hi = bounds(points.values())
    height = hi[2] - lo[2]
    errors = []
    if abs(lo[2]) > 3.:
        errors.append(f'足元 Z={lo[2]:.3f} cm (0±3 cm)')
    if not 170. <= height <= 195.:
        errors.append(f'全高 {height:.3f} cm (170〜195 cm)')
    head = set()
    hands = set()
    centers = {'hand_l': [], 'hand_r': []}
    for tri, slot in faces:
        if slot == 'Hands':
            hands.update(tri)
            center = tuple(sum(a)/3 for a in zip(*(points[i] for i in tri)))
            centers['hand_l' if center[0] > 0 else 'hand_r'].append(center)
        elif slot == 'Head':
            head.update(tri)
    a, b = bounds(points[i] for i in head)
    offset = [x - min(max(x, s), t) for x, s, t in zip(joints['head'], a, b)]
    if any(offset):
        errors.append(f'head が Head の箱外 {math.hypot(*offset):.3f} cm (XYZ {offset})')
    distances = {}
    for name, values in centers.items():
        if not values:
            errors.append(f'{name} 側の面が 0 枚')
            continue
        center = [sum(axis)/len(values) for axis in zip(*values)]
        distance = distances[name] = math.dist(center, joints[name])
        if distance > 12.:
            errors.append(f'{name} から {distance:.3f} cm (上限 12 cm、重心 {center})')
    if errors:
        raise ValueError('取り込み時の位置ずれ ' + ' / '.join(errors))
    return hands, dict(bounds_cm=[lo, hi], height_cm=height, min_z_cm=lo[2],
                       head_bounds_cm=[a, b], head_outside_cm=math.hypot(*offset),
                       hand_center_errors_cm=distances)


def bone_info(mesh):
    _, valid = WEIGHTS.mesh_has_bone_weights(mesh)
    if not valid:
        raise RuntimeError('標準の重みがありません')
    _, info = WEIGHTS.get_all_bones_info(mesh)
    if not info:
        raise RuntimeError('骨がありません')
    return {bone.index: bone for bone in info}


def read_weights(mesh, vertex):
    _, items, valid = WEIGHTS.get_vertex_bone_weights(mesh, vertex)
    if not valid:
        raise ValueError(f'頂点 {vertex} に重みがありません')
    weights = [(w.bone_index, w.weight) for w in items]
    if not weights or any(i < 0 or not math.isfinite(w) or w < 0 for i, w in weights):
        raise ValueError(f'頂点 {vertex} の重みが不正です {weights}')
    return weights


def transfer_radius(source, target, points, faces):
    # 転写 API は直接写した点を返さない。法線判定を切り、同じ距離条件を別に測る。
    spatial = u.GeometryScript_MeshSpatial
    _, bvh = spatial.build_bvh_for_mesh(source)
    _, positions, _ = u.GeometryScript_MeshQueries.get_all_vertex_positions(target, True)
    _, nearest, _, _, missing = spatial.find_nearest_points_on_mesh(
        source, bvh, positions, u.GeometryScriptSpatialQueryOptions())
    near = u.GeometryScript_List.convert_vector_list_to_array(nearest)
    if missing or len(near) != len(points):
        raise RuntimeError(f'Manny 表面の最近点が不足しています ({missing} 件)')
    distances = {i: math.dist(points[i], xyz(v)) for i, v in zip(points, near)}
    # 独立した布片にも補間の基点を一つ以上残す。
    neighbors = {i: set() for i in points}
    for tri, _ in faces:
        for i in tri:
            neighbors[i].update(tri)
    diagonal = math.dist(*bounds(points.values()))
    radius = .03 * diagonal
    while neighbors:
        seed, adjacent = neighbors.popitem()
        pending = list(adjacent)
        closest = distances[seed]
        while pending:
            i = pending.pop()
            if i in neighbors:
                closest = min(closest, distances[i])
                pending.extend(neighbors.pop(i))
        radius = max(radius, closest + .001)
    return radius / diagonal, distances, dict(radius_cm=radius,
                                              direct_vertices=sum(d <= radius for d in distances.values()))


def transfer(source, target, points, faces, hands, mode):
    fraction, distances, stats = transfer_radius(source, target, points, faces)
    options = u.GeometryScriptTransferBoneWeightsOptions()
    options.transfer_method = u.TransferBoneWeightsMethod.INPAINT_WEIGHTS
    options.radius_percentage = fraction
    options.normal_threshold = -1.
    options.num_smoothing_iterations = 3
    options.smoothing_strength = .2
    debug = u.GeometryScriptDebug()
    WEIGHTS.transfer_bone_weights_from_mesh(source, target, options, debug=debug)
    for msg in debug.get_editor_property('messages'):
        if msg.message_type == u.GeometryScriptDebugMessageType.ERROR_MESSAGE:
            raise RuntimeError(str(msg.message))
        u.log_warning(str(msg.message))
    info = bone_info(target)
    indices = {str(b.name): i for i, b in info.items()}
    # 鉢巻の垂れや後ろ髪は背中に近く、写した重みのままだと腕を上げたときに肩へ引っ張られて尖る。
    # 首や頭の表面から離れた所だけを頭に付け、胴と共有する縁の頂点は動かさない。
    on = {slot: {i for tri, s in faces if s == slot for i in tri} for slot in ('Head', 'Body')}
    loose = {i: min(1., (distances[i] - 2.) / 2.) for i in on['Head'] - on['Body'] if distances[i] > 2.}
    used = set()
    max_count, max_error = 0, 0.
    for i, p in points.items():
        rigid = mode == 'rigid' and i in hands
        if rigid:
            wrist = indices['hand_l' if p[0] > 0 else 'hand_r']
            weights = [(wrist, 1.)]
        else:
            weights = read_weights(target, i)
            if i in loose:
                mixed = {b: w * (1. - loose[i]) for b, w in weights}
                mixed[indices['head']] = mixed.get(indices['head'], 0.) + loose[i]
                weights = list(mixed.items())
        total = sum(w for _, w in weights)
        if rigid or i in loose or len(weights) > 8 or abs(total - 1) > 1e-6 or min(w for _, w in weights) == 0:
            best = sorted(((b, w) for b, w in weights if w > 0), key=lambda x: -x[1])[:8]
            total = sum(w for _, w in best)
            if not total:
                raise ValueError(f'頂点 {i} の重みの合計が 0 です')
            values = [u.GeometryScriptBoneWeight(b, w / total) for b, w in best]
            _, valid = WEIGHTS.set_vertex_bone_weights(target, i, values)
            if not valid:
                raise ValueError(f'頂点 {i} の重みを書けません')
            weights = read_weights(target, i)
        error = abs(sum(w for _, w in weights) - 1)
        if (error > 1e-5 or len(weights) > 8 or any(b not in info for b, _ in weights)
                or (rigid and weights != [(wrist, 1.)])):
            raise ValueError(f'頂点 {i} の重みを確認してください {weights}')
        used.update(b for b, w in weights if w > 0)
        max_count, max_error = max(max_count, len(weights)), max(max_error, error)
    stats.update(vertices=len(points), used_bones=len(used), unweighted_vertices=0,
                 max_influences=max_count, max_sum_error=max_error, hand_vertices=len(hands), loose_head_vertices=len(loose),
                 direct_ratio=stats['direct_vertices']/len(points))
    return stats


def master_material(textures):
    path = BASE + '/Materials/M_Character'
    if E.does_asset_exist(path):
        return load(path)
    # import_characters は読み込むだけで全員を再取り込みするため、ORM 版だけを作る。
    lib = u.MaterialEditingLibrary
    master = TOOLS.create_asset('M_Character', BASE + '/Materials', u.Material, u.MaterialFactoryNew())
    master.set_editor_property('used_with_skeletal_mesh', True)
    samples = {}
    sampler = u.MaterialSamplerType
    for name, y, kind in (('BaseColor', -300, sampler.SAMPLERTYPE_COLOR),
                          ('Normal', 0, sampler.SAMPLERTYPE_NORMAL), ('ORM', 300, sampler.SAMPLERTYPE_MASKS)):
        node = lib.create_material_expression(master, u.MaterialExpressionTextureSampleParameter2D, -700, y)
        node.set_editor_properties(dict(parameter_name=name, sampler_type=kind, texture=textures[name]))
        samples[name] = node
    tint = lib.create_material_expression(master, u.MaterialExpressionVectorParameter, -700, -480)
    tint.set_editor_properties(dict(parameter_name='Tint', default_value=u.LinearColor(1., 1., 1., 1.)))
    mul = lib.create_material_expression(master, u.MaterialExpressionMultiply, -400, -300)
    if not (lib.connect_material_expressions(samples['BaseColor'], 'RGB', mul, 'A')
            and lib.connect_material_expressions(tint, '', mul, 'B')):
        raise RuntimeError('Tint を接続できません')
    prop = u.MaterialProperty
    for node, channel, output in ((mul, '', prop.MP_BASE_COLOR), (samples['Normal'], 'RGB', prop.MP_NORMAL),
                                  (samples['ORM'], 'R', prop.MP_AMBIENT_OCCLUSION),
                                  (samples['ORM'], 'G', prop.MP_ROUGHNESS),
                                  (samples['ORM'], 'B', prop.MP_METALLIC)):
        if not lib.connect_material_property(node, channel, output):
            raise RuntimeError(f'材質の出力を接続できません {output}')
    lib.recompile_material(master)
    return save(master)


def character_material(char, directory):
    folder = f'{BASE}/{char}'
    name = 'MI_' + char
    path = f'{BASE}/Materials/{name}'  # これまでの体と同じ材質を使う。無いときだけ作る
    if E.does_asset_exist(path):
        return load(path)
    meta = json.loads((directory / f'{char}.json').read_text(encoding='utf-8'))
    normal = meta.get('normal_format', meta.get('normalFormat', 'opengl'))
    textures = {}
    tc = u.TextureCompressionSettings
    for key, kind in (('BaseColor', tc.TC_DEFAULT), ('Normal', tc.TC_NORMALMAP), ('ORM', tc.TC_MASKS)):
        stem = f'T_{char}_{key}'
        dest = f'{folder}/Textures/{stem}'
        if E.does_asset_exist(dest):
            tex = load(dest)
        else:
            tex = ingest(directory / (stem + '.png'), dest)
            tex.set_editor_properties(dict(srgb=key == 'BaseColor', compression_settings=kind,
                                           lod_group=u.TextureGroup.TEXTUREGROUP_CHARACTER))
            if key == 'Normal':
                tex.set_editor_property('flip_green_channel', 'directx' not in str(normal).lower())
            save(tex)
        textures[key] = tex
    master = master_material(textures)
    instance = TOOLS.create_asset(name, BASE + '/Materials', u.MaterialInstanceConstant, u.MaterialInstanceConstantFactoryNew())
    instance.set_editor_property('parent', master)
    for key, tex in textures.items():
        if not u.MaterialEditingLibrary.set_material_instance_texture_parameter_value(instance, key, tex):
            raise RuntimeError('質感を設定できません ' + key)
    u.MaterialEditingLibrary.update_material_instance(instance)
    return save(instance)


def create_skeletal(mesh, names, material, path):
    skeleton, physics = load(SKELETON), load(PHYSICS)
    options = u.GeometryScriptCreateNewSkeletalMeshAssetOptions()
    options.materials = {name: material for name in names}
    options.use_mesh_bone_proportions = True
    options.use_original_vertex_order = False
    options.enable_recompute_normals = False
    options.enable_recompute_tangents = True
    if E.does_asset_exist(path):
        if not isinstance(load(path), u.SkeletalMesh) or not E.delete_asset(path):
            raise RuntimeError('同名の骨つきメッシュを置き換えられません ' + path)
    asset, outcome = u.GeometryScript_NewAssetUtils.create_new_skeletal_mesh_asset_from_mesh(
        mesh, skeleton, path, options)
    if not asset or outcome != u.GeometryScriptOutcomePins.SUCCESS:
        raise RuntimeError(f'骨つきメッシュ作成失敗 {path} {outcome}')
    if asset.get_editor_property('skeleton') != skeleton or asset.get_path_name().split('.')[0] != path:
        raise RuntimeError('作成先か骨格が違います ' + asset.get_path_name())
    materials = list(asset.get_editor_property('materials'))
    if len(materials) != len(names):
        raise RuntimeError(f'材質枠の数が違います {len(materials)}')
    for slot, name in zip(materials, names):
        slot.set_editor_property('material_slot_name', name)
        slot.set_editor_property('material_interface', material)
    asset.set_editor_property('materials', materials)
    asset.set_editor_property('physics_asset', physics)
    if asset.get_editor_property('physics_asset') != physics:
        raise RuntimeError('物理の資産を設定できません')
    return save(asset)


def build(params):
    char = params['char']
    mode, suffix = params.get('hands', 'transfer'), params.get('suffix', '')
    if char not in ('hero', 'soldier') or mode not in ('transfer', 'rigid') or not re.fullmatch(r'[a-zA-Z0-9_]*', suffix):
        raise ValueError('char、hands、suffix が不正です')
    directory = ROOT / 'Assets/Characters' / char
    # 出荷に入るのは Outfit の下だけ。途中の形と、比べるために作った体（suffix つき）は OutfitWork に分ける。
    work = f'{BASE}/OutfitWork/{char}'
    static_path = f'{work}/SM_{char}_Fit'
    path = f'{work if suffix else BASE + "/Outfit/" + char}/SKM_{char}_Manny{suffix}'
    records = json.loads((ROOT / 'Generated/manny/joints.json').read_text(encoding='utf-8'))['joints']
    joints = {j['name']: j['p'] for j in records}
    static = import_static(directory / '_fit' / f'SM_{char}_fit.fbx', static_path)
    target, names = copy_mesh(static, False)
    points, faces = geometry(target, names)
    hands, checks = check_fit(points, faces, joints)
    save(static)
    source, _ = copy_mesh(load(MANNY), True)
    bone_info(source)
    result = transfer(source, target, points, faces, hands, mode)
    material = character_material(char, directory)
    flash_added = runpy.run_path(str(ROOT / 'Scripts/Editor/hit_flash.py'))['add'](material)
    asset = create_skeletal(target, names, material, path)
    result.update(flash_added=flash_added, char=char, hands=mode, mesh=path, static_mesh=static_path, checks=checks,
                  asset=asset.get_path_name(), material=material.get_path_name(), slots=names,
                  physics_asset=PHYSICS, skeleton=SKELETON)
    return result


if __name__ == '__main__':
    try:
        RESULT = build(json.loads((ROOT / 'Evidence/params.json').read_text(encoding='utf-8')))
        print('ZANKA_PY_RESULT', json.dumps(RESULT, ensure_ascii=False, allow_nan=False))
    finally:
        print('ZANKA_PY_DONE')
