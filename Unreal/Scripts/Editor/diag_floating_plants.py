"""カメラの近くの草が、地面から浮いていないかを調べる（下向きの線で地面を探し、離れ具合を数える）。"""
import json
import unreal

eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
world = unreal.EditorLevelLibrary.get_editor_world()
CAM = unreal.Vector(-44.0 * 100, -92.0 * 100, 15.0 * 100)  # 北, 東, 高さ (cm)
RAD = 9000.0
res = {'checked': 0, 'floating': 0, 'samples': []}
for a in eas.get_all_level_actors():
    if not a.get_actor_label().startswith('Plants_'):
        continue
    comp = a.get_component_by_class(unreal.HierarchicalInstancedStaticMeshComponent)
    if comp is None:
        continue
    n = comp.get_instance_count()
    for i in range(n):
        t = comp.get_instance_transform(i, True)
        loc = t.translation
        if (loc.x - CAM.x) ** 2 + (loc.y - CAM.y) ** 2 > RAD * RAD:
            continue
        res['checked'] += 1
        hit = unreal.SystemLibrary.line_trace_single(world, unreal.Vector(loc.x, loc.y, loc.z + 300), unreal.Vector(loc.x, loc.y, loc.z - 3000),
                                                     unreal.TraceTypeQuery.TRACE_TYPE_QUERY1, False, [], unreal.DrawDebugTrace.NONE, True)
        gap = None
        if hit:
            h = hit.to_tuple()
            gap = loc.z - h[4].z if hasattr(h[4], 'z') else None
        if gap is None or gap > 80.0:
            res['floating'] += 1
            if len(res['samples']) < 12:
                res['samples'].append([a.get_actor_label(), round(loc.x), round(loc.y), round(loc.z), None if gap is None else round(gap)])
print('ZANKA_PY_DONE', json.dumps(res, ensure_ascii=False))
RESULT = res
