"""Tools/scatter_clutter.py の結果だけを置き換える。初回は import_models 後に
import_split {"split":["rock_moss_set_01","rock_moss_set_02","shrub_01","shrub_02","fir_sapling_medium"]}。
"""
import json
import math
from pathlib import Path
import runpy
import zlib

import unreal

ROOT = Path(unreal.Paths.project_dir()).resolve().parent
zk = runpy.run_path(str(ROOT/'Scripts/Editor/zk_map.py'))
MAP = zk['Map'](ROOT)
variants = json.loads(MAP.scatter_file('clutter').read_text(encoding='utf-8'))['variants']
TAG = 'Zanka:clutter'
PH = '/Game/Zanka/Meshes/PH/'
eal = unreal.EditorAssetLibrary
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
sms = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
world = MAP.placement_level()
land = MAP.landscape()
for prefixes, limit in [(('',), 2500), (('boulder_', 'rock_moss_'), 1200),
                        (('dead_tree_',), 40), (('shrub_', 'fir_'), 500)]:
    if not int(MAP.prologue) <= sum(len(v) for k,v in variants.items() if k.startswith(prefixes)) <= limit:
        raise ValueError(prefixes)


def mesh_path(mid, letter):
    return PH + (mid+'/SM_'+mid if letter == 'whole' else mid+'_split/SM_'+mid+'_'+letter)


def prepare(path):
    mesh = eal.load_asset(path)
    if not isinstance(mesh, unreal.StaticMesh):
        raise RuntimeError(path)
    if not MAP.prologue:
        return mesh
    changed = False
    # 苗木の枯れ枝スロットには専用画像が無い。枝の MI を共用し、葉の MI は保つ。
    if mesh.get_name().startswith('SM_fir_sapling_medium'):
        slots = [str(s.get_editor_property('material_slot_name')) for s in mesh.get_editor_property('static_materials')]
        bark = mesh.get_material(slots.index('fir_sapling_medium_branches'))
        dead = slots.index('fir_sapling_medium_branches_dead')
        if mesh.get_material(dead) != bark:
            mesh.set_material(dead, bark)
            changed = True
    area = unreal.NaniteShapePreservation.PRESERVE_AREA
    ns = mesh.get_editor_property('nanite_settings')
    if not ns.enabled or ns.shape_preservation != area:
        ns.set_editor_property('enabled', True)
        ns.set_editor_property('shape_preservation', area)
        sms.set_nanite_settings(mesh, ns, True)
        changed = True
    if changed and not eal.save_loaded_asset(mesh):
        raise RuntimeError('メッシュ保存失敗 ' + path)
    ns = mesh.get_editor_property('nanite_settings')
    if not ns.enabled or ns.shape_preservation != area:
        raise RuntimeError('Nanite 設定失敗 ' + path)
    return mesh


def height(x, y):
    h = zk['sample_height_cm'](land, x, y)
    if h is None:
        raise ValueError((x,y))
    return h


def transform(key, bounds, x, y, yaw, length, sink):
    plant = key.startswith(('shrub_', 'fir_'))
    trunk = key.startswith('dead_tree_')
    b, o = bounds.box_extent, bounds.origin
    # 分割 FBX の座標は単体モデルの 1/100。現物の寸法で正規化し、原点の偏りも戻す。
    k = length / (2*(b.z if plant else max(b.x,b.y)))
    z = height(x,y)
    if plant:
        rot = unreal.Rotator(yaw=yaw)
        return unreal.Transform(unreal.Vector(x,y,z-1.6), rot, unreal.Vector(k,k,k))

    a = math.radians(yaw)
    c, s = math.cos(a), math.sin(a)
    u, v = max(4., .80*b.x*k), max(4., .80*b.y*k)
    front, back = height(x+u*c,y+u*s), height(x-u*c,y-u*s)
    right, left = height(x-v*s,y+v*c), height(x+v*s,y-v*c)
    pitch = math.atan2(front-back, 2*u)
    roll = math.atan2((left-right)*math.cos(pitch), 2*v)
    rot = unreal.Rotator(roll=math.degrees(roll), pitch=math.degrees(pitch), yaw=yaw)
    if trunk:
        z = min(z, (front+back)/2)
    # 岩は中心を地表へ寄せ、法線方向に埋まりを変える。幹の長手は両端の勾配。
    origin = (unreal.Vector(x,y,z) - rot.get_forward_vector()*(o.x*k)
              - rot.get_right_vector()*(o.y*k) - rot.get_up_vector()*((o.z+(2*sink-1)*b.z)*k))
    return unreal.Transform(origin, rot, unreal.Vector(k,k,k))


paths = set()
for key in variants:
    mid, letter = key.split(':')
    if not MAP.prologue:
        paths.add(mesh_path(mid, letter))
        continue
    paths.add(mesh_path(mid, 'whole'))
    if letter != 'whole':
        paths.update(p.split('.')[0] for p in eal.list_assets(PH+mid+'_split', recursive=False, include_folder=False)
                     if p.split('/')[-1].startswith('SM_'))
meshes = {p: prepare(p) for p in sorted(paths)}
batches = {}
for key, rows in variants.items():
    mesh = meshes[mesh_path(*key.split(':'))]
    bounds = mesh.get_bounds()
    batches[key] = mesh, [transform(key, bounds, *row) for row in rows]

old = [a for a in eas.get_all_level_actors() if TAG in map(str,a.tags)]
created, placed = [], {}
try:
    for key, (mesh, transforms) in batches.items():
        actor = unreal.ZankaSceneTools.spawn_instanced_mesh_actor(
            world, mesh, transforms, 'Clutter_'+key.replace(':','_'), TAG, 9000.*MAP.cull_scale, True)
        if not actor:
            raise RuntimeError(key)
        created.append(actor)
        comp = actor.get_component_by_class(unreal.HierarchicalInstancedStaticMeshComponent)
        seed = (zlib.crc32(key.encode()) & 0x7fffffff) or 1
        comp.set_editor_property('instancing_random_seed', seed)
        placed[key] = comp.get_instance_count()
        if placed[key] != len(transforms) or comp.get_editor_property('instancing_random_seed') != seed:
            raise RuntimeError('本数・シード不一致 ' + key)
except Exception:
    for actor in created:
        eas.destroy_actor(actor)
    raise
for actor in old:
    if not eas.destroy_actor(actor):
        raise RuntimeError('旧散布を削除できない ' + actor.get_actor_label())
if not MAP.prologue and not unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level():
    raise RuntimeError('足元の配置を保存できません')
RESULT = dict(placed=placed, total=sum(placed.values()), nanite_area=len(meshes), replaced=len(old))
