"""家と寺は簡易判定、歩ける範囲の木は見えない幹で衝突を判定する。"""
import json
from pathlib import Path
import runpy
import traceback

import unreal

ROOT = Path(unreal.Paths.project_dir()).resolve().parent
zk = runpy.run_path(str(ROOT / 'Scripts/Editor/zk_map.py'))
MAP = zk['Map'](ROOT)
collision = runpy.run_path(str(ROOT / 'Scripts/Editor/map_collision.py'))
TRUNK_HEIGHT_CM = 450.0       # 幹の判定の高さ（人の目線とカメラが当たる高さまで）
TRUNK_RADIUS_PER_HEIGHT = 0.0125
TRUNK_RADIUS_MIN_M, TRUNK_RADIUS_MAX_M = 0.15, 0.6
TAG = 'Zanka:collision'
GATES = ('SM_Gate_Yashiki', 'SM_Gate_Nagayamon')

les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
sme = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
eal = unreal.EditorAssetLibrary
notes = []
result = {'notes': notes}


def tagged(tag):
    return [a for a in eas.get_all_level_actors() if tag in [str(t) for t in a.tags]]


def simple_count(mesh):
    n = {}
    for key, fn in (('box', 'get_box_collision_count'), ('convex', 'get_convex_collision_count'),
                    ('sphere', 'get_sphere_collision_count'), ('capsule', 'get_capsule_collision_count')):
        f = getattr(sme, fn, None)
        if f is not None:
            try:
                n[key] = int(f(mesh))
            except Exception as e:  # noqa
                n[key] = 'err'
    return n


def give_shape(mesh, decompose):
    """簡易の当たり判定を作り直して保存する。作れたら True。"""
    sme.remove_collisions(mesh)
    if decompose:
        ok = bool(sme.set_convex_decomposition_collisions(mesh, 6, 24, 100000))
    else:
        ok = sme.add_simple_collisions(mesh, unreal.ScriptingCollisionShapeType.NDOP26) >= 0
    if ok and not eal.save_loaded_asset(mesh):
        raise RuntimeError('部品を保存できません: ' + mesh.get_name())
    return ok


def block_all(comp):
    comp.set_collision_profile_name('BlockAll')
    comp.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)


def has_shape(mesh):
    return sme.get_simple_collision_count(mesh) > 0 or sme.get_convex_collision_count(mesh) > 0


def shape_for(comp, decompose):
    mesh = comp.static_mesh
    if MAP.prologue:
        return give_shape(mesh, decompose)
    # 序幕で使う部品には書き込まない。当たりが未作成の部品だけ複製する。
    if has_shape(mesh):
        return True
    path = MAP.data + '/Meshes/' + mesh.get_name()
    if not eal.does_asset_exist(path):
        if not eal.duplicate_asset(mesh.get_path_name().split('.')[0], path):
            raise RuntimeError('部品を複製できません: ' + path)
    local = eal.load_asset(path)
    if not local or local.get_path_name().split('.')[0] != path:
        raise RuntimeError('地図の部品を開けません: ' + path)
    if not has_shape(local) and not give_shape(local, decompose):
        raise RuntimeError('簡易判定を作れません: ' + path)
    if comp.static_mesh != local and not comp.set_static_mesh(local):
        raise RuntimeError('当たりの付いた部品に替えられません: ' + path)
    return True


def main():
    scene = MAP.scene()
    world = MAP.open_level()
    result['loaded'] = True

    # ---- 家・寺: 部品ごとに簡易判定を付け、置いた部品を BlockAll にする
    shaped, houses_on = {}, 0
    for a in tagged('Zanka:houses'):
        comp = a.get_component_by_class(unreal.HierarchicalInstancedStaticMeshComponent)
        mesh = comp.static_mesh if comp else None
        if mesh is None:
            notes.append('家の部品が無い: ' + a.get_actor_label())
            continue
        name = mesh.get_name()
        if name not in shaped or not MAP.prologue:
            shaped[name] = shape_for(comp, name in GATES)
            if not shaped[name]:
                notes.append('簡易判定を作れない: ' + name)
        block_all(comp)
        houses_on += comp.get_instance_count()
    result['houses'] = {'instances': houses_on, 'shapes': {k: v for k, v in shaped.items()}}
    temple_on = []
    for a in tagged('Zanka:temple'):
        smc = a.get_component_by_class(unreal.StaticMeshComponent)
        mesh = smc.static_mesh if smc else None
        if mesh is None:
            continue
        if mesh.get_name() not in shaped or not MAP.prologue:
            shaped[mesh.get_name()] = shape_for(smc, True)
        block_all(smc)
        temple_on.append(a.get_actor_label())
    result['temple'] = temple_on

    # ---- 木: 前の幹の判定を消してから、道の近くの木だけ置き直す
    removed = 0
    for a in tagged(TAG):
        eas.destroy_actor(a)
        removed += 1
    result['removed_old_trunks'] = removed
    cyl = eal.load_asset('/Engine/BasicShapes/Cylinder.Cylinder')
    if cyl is None:
        raise RuntimeError('円柱の部品が読めません')
    trs = []
    for t in collision['collision_trees'](scene):
        r_cm = max(TRUNK_RADIUS_MIN_M, min(TRUNK_RADIUS_MAX_M, TRUNK_RADIUS_PER_HEIGHT * t['height_m'])) * 100.0
        base_z = t['up'] * 100.0 - 15.0
        # 円柱は直径 100cm・高さ 100cm・原点が中心。
        trs.append(unreal.Transform(location=unreal.Vector(t['north'] * 100.0, t['east'] * 100.0, base_z + TRUNK_HEIGHT_CM / 2.0),
                                    rotation=unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0),
                                    scale=unreal.Vector(2.0 * r_cm / 100.0, 2.0 * r_cm / 100.0, TRUNK_HEIGHT_CM / 100.0)))
    result['cylinder_shapes'] = simple_count(cyl)
    if trs:
        act = unreal.ZankaSceneTools.spawn_instanced_mesh_actor(world, cyl, trs, 'TreeTrunks_Collision', TAG, 0.0, False)
        if act is None:
            raise RuntimeError('幹のアクターを作れません')
        comp = act.get_component_by_class(unreal.HierarchicalInstancedStaticMeshComponent)
        block_all(comp)
        comp.set_visibility(False)                       # 見えない（当たりだけ）
        comp.set_editor_property('hidden_in_game', True)
    result['trunks'] = {'instances': len(trs)}
    if scene['route']:
        result['trunks']['radius_m_limit'] = collision['ROUTE_RADIUS_M']
    else:
        result['trunks'].update(spawn_m=collision['SPAWN_RADIUS_M'], road_m=collision['ROAD_RADIUS_M'],
                                limit=collision['MAX_TRUNKS'])
    result['saved'] = bool(les.save_current_level())
    if not result['saved']:
        raise RuntimeError('レベルを保存できません: ' + MAP.level)


RESULT = result
try:
    main()
except Exception:
    notes.append('致命: ' + traceback.format_exc()[-900:])
    raise
finally:
    out = ROOT / 'Evidence/tmp'
    out.mkdir(parents=True, exist_ok=True)
    (out / 'build_collision_result.json').write_text(json.dumps(result, ensure_ascii=False, indent=1, default=str), encoding='utf-8')
    print('ZANKA_COLLISION ' + json.dumps(result, ensure_ascii=False)[:1500])
    print('ZANKA_PY_DONE')
