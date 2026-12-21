"""草・羊歯・低木のインスタンスを、距離場の光（Lumen の遮り）に含めるかを切り替える。params.json の {"plants_sdf": true|false}。保存はしない（試験用）。"""
import json
import os
import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
P = json.load(open(os.path.join(PROJ, 'Evidence', 'params.json'), encoding='utf-8'))
val = bool(P.get('plants_sdf', False))
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
n = 0
for a in eas.get_all_level_actors():
    if a.get_actor_label().startswith('Plants_'):
        c = a.get_component_by_class(unreal.HierarchicalInstancedStaticMeshComponent)
        if c:
            c.set_editor_property('affect_distance_field_lighting', val)
            n += 1
RESULT = {'plants_components': n, 'affect_distance_field_lighting': val}
print('ZANKA_PY_DONE', RESULT)
