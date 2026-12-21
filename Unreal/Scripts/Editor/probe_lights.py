"""有向光（Sun・Fill）の強さ・色・向きを読む（読み取りのみ）。"""
import unreal
out = []
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    if a.get_class().get_name() == 'DirectionalLight':
        c = a.get_component_by_class(unreal.DirectionalLightComponent)
        r = a.get_actor_rotation()
        col = c.get_editor_property('light_color')
        out.append({'label': a.get_actor_label(), 'intensity': c.get_editor_property('intensity'), 'color': [col.r, col.g, col.b],
                    'pitch': round(r.pitch, 1), 'yaw': round(r.yaw, 1), 'shadows': c.get_editor_property('cast_shadows'), 'temp': c.get_editor_property('temperature')})
RESULT = out
print('ZANKA_PY_DONE', out)
