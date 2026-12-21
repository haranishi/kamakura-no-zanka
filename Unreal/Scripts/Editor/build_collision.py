"""家・寺・木に当たり判定を足す（tasks 3.6）。景色は作り直さず、すでにある物へ足す。何度流しても同じ結果になる。

- 家（タグ Zanka:houses）: 部品（キット）の形に合わせた簡易判定を付け、BlockAll にする。門は凸分解（開口を塞ぎすぎない）。
- 寺（タグ Zanka:temple）: 凸分解の簡易判定。
- 木: 道（route）から TREE_RADIUS_M 以内の木だけ、見えない幹の円柱を別のアクター（タグ Zanka:collision）へ置く。
  全 1.3 万本に付けると物理が重い。遠い木は当たり判定なし（道から外れた奥へは行けない設計の前提）。
ue_py.sh で流す（描画なし）。結果は Evidence/tmp/build_collision_result.json。最後に ZANKA_PY_DONE を出す。
"""
import json
import math
import os
import traceback

import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
GEN = os.path.join(PROJ, 'Generated', 'kamakura-escape')
LEVEL = '/Game/Zanka/Maps/Kamakura_Escape'
TREE_RADIUS_M = 60.0          # 道からこの距離までの木に幹の判定を置く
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
    if ok:
        eal.save_loaded_asset(mesh)
    return ok


def block_all(comp):
    comp.set_collision_profile_name('BlockAll')
    comp.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    ll = dx * dx + dy * dy
    t = 0.0 if ll == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / ll))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def main():
    scene = json.load(open(os.path.join(GEN, 'scene.json'), encoding='utf-8'))
    result['loaded'] = bool(les.load_level(LEVEL))

    # ---- 家・寺: 部品ごとに簡易判定を付け、置いた部品を BlockAll にする
    shaped, houses_on = {}, 0
    for a in tagged('Zanka:houses'):
        comp = a.get_component_by_class(unreal.HierarchicalInstancedStaticMeshComponent)
        mesh = comp.static_mesh if comp else None
        if mesh is None:
            notes.append('家の部品が無い: ' + a.get_actor_label())
            continue
        name = mesh.get_name()
        if name not in shaped:
            shaped[name] = give_shape(mesh, name in GATES)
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
        if mesh.get_name() not in shaped:
            shaped[mesh.get_name()] = give_shape(mesh, True)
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
        notes.append('円柱の部品が読めない')
        return
    pts = [(r[0], r[1]) for r in scene['route']]
    trs = []
    for t in scene['trees']:
        d = min(seg_dist(t['east'], t['north'], pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) for i in range(len(pts) - 1))
        if d > TREE_RADIUS_M:
            continue
        r_cm = max(TRUNK_RADIUS_MIN_M, min(TRUNK_RADIUS_MAX_M, TRUNK_RADIUS_PER_HEIGHT * t['height_m'])) * 100.0
        base_z = t['up'] * 100.0 - 15.0
        # 円柱は直径 100cm・高さ 100cm・原点が中心。
        trs.append(unreal.Transform(location=unreal.Vector(t['north'] * 100.0, t['east'] * 100.0, base_z + TRUNK_HEIGHT_CM / 2.0),
                                    rotation=unreal.Rotator(roll=0.0, pitch=0.0, yaw=0.0),
                                    scale=unreal.Vector(2.0 * r_cm / 100.0, 2.0 * r_cm / 100.0, TRUNK_HEIGHT_CM / 100.0)))
    result['cylinder_shapes'] = simple_count(cyl)
    world = unreal.EditorLevelLibrary.get_editor_world()
    act = unreal.ZankaSceneTools.spawn_instanced_mesh_actor(world, cyl, trs, 'TreeTrunks_Collision', TAG, 0.0, False)
    if act is None:
        notes.append('幹のアクターを作れない')
    else:
        comp = act.get_component_by_class(unreal.HierarchicalInstancedStaticMeshComponent)
        block_all(comp)
        comp.set_visibility(False)                       # 見えない（当たりだけ）
        comp.set_editor_property('hidden_in_game', True)
        result['trunks'] = {'instances': len(trs), 'radius_m_limit': TREE_RADIUS_M}
    result['saved'] = bool(les.save_current_level())


try:
    main()
except Exception:
    notes.append('致命: ' + traceback.format_exc()[-900:])
out = os.path.join(PROJ, 'Evidence', 'tmp')
os.makedirs(out, exist_ok=True)
json.dump(result, open(os.path.join(out, 'build_collision_result.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ZANKA_COLLISION ' + json.dumps(result, ensure_ascii=False)[:1500])
print('ZANKA_PY_DONE')
