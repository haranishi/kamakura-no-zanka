"""scatter_plants.json を HISM 化。分割 FBX は実寸の 1/100、単体の切り株は実寸。
再構築順は import_models → import_split（切り株以外）→ build_foliage_tint → build_plants。
"""
import json
import os
import zlib

import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
eal = unreal.EditorAssetLibrary
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
sms = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
with open(os.path.join(PROJ, 'Evidence', 'scatter_plants.json'), encoding='utf-8') as f:
    variants = json.load(f)['variants']
TAG = 'Zanka:plants'
PH = '/Game/Zanka/Meshes/PH/'
if not 0 < sum(map(len, variants.values())) <= 63700:
    raise ValueError('散布本数が範囲外')
world = unreal.EditorLevelLibrary.get_editor_world()
if world.get_path_name().split('.')[0] != '/Game/Zanka/Maps/Kamakura_Escape':
    raise RuntimeError('Kamakura_Escape を開いてから実行する')
land = next(a for a in eas.get_all_level_actors() if a.get_actor_label() == 'Landscape_Kamakura')


def ensure_nanite(path):
    mesh = eal.load_asset(path)
    if not isinstance(mesh, unreal.StaticMesh):
        raise RuntimeError('メッシュ無し ' + path)
    area = unreal.NaniteShapePreservation.PRESERVE_AREA
    ns = mesh.get_editor_property('nanite_settings')
    if not ns.get_editor_property('enabled') or ns.get_editor_property('shape_preservation') != area:
        ns.set_editor_property('enabled', True)
        ns.set_editor_property('shape_preservation', area)
        sms.set_nanite_settings(mesh, ns, True)
        eal.save_loaded_asset(mesh)
        ns = mesh.get_editor_property('nanite_settings')
        if not ns.get_editor_property('enabled') or ns.get_editor_property('shape_preservation') != area:
            raise RuntimeError('Nanite 面積保存を設定できない ' + path)
    return mesh


# 未使用の分割片と取り込み元も含め、新規メッシュを同じ設定で保存。
new_paths = set()
for mid in ('weed_plant_02', 'nettle_plant', 'grass_bermuda_01', 'dry_branches_medium_01', 'tree_stump_02'):
    new_paths.add(PH + mid + '/SM_' + mid)
    if mid != 'tree_stump_02':
        for path in eal.list_assets(PH + mid + '_split', recursive=False, include_folder=False):
            if path.split('/')[-1].startswith('SM_'):
                new_paths.add(path.split('.')[0])
meshes = {path: ensure_nanite(path) for path in sorted(new_paths)}
batches = {}
for key, items in variants.items():
    mid, letter = key.split(':')
    whole = letter == 'whole'
    path = PH + (mid + '/SM_' + mid if whole else mid + '_split/SM_' + mid + '_' + letter)
    mesh = meshes.get(path) or ensure_nanite(path)
    tfs = []
    for n_cm, e_cm, yaw, sc, roll, pitch in items:
        z = unreal.ZankaLandscapeBuilder.sample_height_cm(land, n_cm, e_cm)
        if z is None:
            raise RuntimeError('地表なし ' + key)
        k = sc if whole else 100. * sc
        # 枝と切り株の原点は地中。葉の根だけを浅く埋める。
        sink = 0. if mid in ('dry_branches_medium_01', 'tree_stump_02') else .7
        tfs.append(unreal.Transform(unreal.Vector(n_cm, e_cm, z-sink), unreal.Rotator(roll=roll, pitch=pitch, yaw=yaw),
                                    unreal.Vector(k, k, k)))
    batches[key] = (mesh, tfs)

# 新しい全バッチを検査してから古いアクターを入れ替える。
old = [a for a in eas.get_all_level_actors() if TAG in map(str, a.tags)]
placed, created = {}, []
try:
    for key, (mesh, tfs) in batches.items():
        shadow = key.split(':')[0] in ('shrub_04', 'tree_stump_02')
        label = 'Plants_' + key.replace(':', '_')
        actor = unreal.ZankaSceneTools.spawn_instanced_mesh_actor(
            world, mesh, tfs, label, TAG, 9000. if shadow else 7000., shadow)
        if not actor:
            raise RuntimeError('散布失敗 ' + key)
        created.append(actor)
        comp = actor.get_component_by_class(unreal.HierarchicalInstancedStaticMeshComponent)
        seed = (zlib.crc32(key.encode()) & 0x7fffffff) or 1
        comp.set_editor_property('instancing_random_seed', seed)
        placed[key] = comp.get_instance_count()
        if comp.get_editor_property('instancing_random_seed') != seed or placed[key] != len(tfs):
            raise RuntimeError('乱数または本数不一致 ' + key)
except Exception:
    for actor in created:
        eas.destroy_actor(actor)
    raise
for actor in old:
    if not eas.destroy_actor(actor):
        raise RuntimeError('旧植生を削除できない ' + actor.get_actor_label())
if not les.save_current_level():
    raise RuntimeError('保存失敗')
RESULT = {'placed': placed, 'total': sum(placed.values()), 'new_nanite_area': len(meshes), 'replaced': len(old)}
