"""Post ボリューム（上書きが入っている項目）と SkyLight・Fog・大気の主な値を読む（読み取りのみ）。"""
import unreal
out = {}
ppv = None
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    if a.get_actor_label() == 'Post':
        ppv = a
st = ppv.get_editor_property('settings')
ov = {}
for p in dir(st):
    if p.startswith('override_') and not p.startswith('_'):
        try:
            if st.get_editor_property(p):
                n = p[len('override_'):]
                ov[n] = str(st.get_editor_property(n))[:60]
        except Exception:
            pass
out['post_overrides'] = ov
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    cn = a.get_class().get_name()
    if cn == 'SkyLight':
        c = a.get_component_by_class(unreal.SkyLightComponent)
        out['skylight'] = {}
        for k in ['intensity', 'light_color', 'real_time_capture', 'lower_hemisphere_is_black', 'lower_hemisphere_color', 'source_type',
                  'occlusion_max_distance', 'min_occlusion', 'cast_shadows', 'indirect_lighting_intensity', 'volumetric_scattering_intensity']:
            try:
                out['skylight'][k] = str(c.get_editor_property(k))[:60]
            except Exception:
                pass
    if cn == 'ExponentialHeightFog':
        c = a.get_component_by_class(unreal.ExponentialHeightFogComponent)
        out['fog'] = {}
        for k in ['fog_density', 'fog_height_falloff', 'fog_inscattering_luminance', 'fog_max_opacity', 'start_distance']:
            try:
                out['fog'][k] = str(c.get_editor_property(k))[:60]
            except Exception:
                pass
    if cn == 'DirectionalLight':
        c = a.get_component_by_class(unreal.DirectionalLightComponent)
        out['dl_' + a.get_actor_label()] = {}
        for k in ['intensity', 'indirect_lighting_intensity', 'light_source_angle', 'cast_shadows', 'cast_cloud_shadows', 'cloud_shadow_strength']:
            try:
                out['dl_' + a.get_actor_label()][k] = str(c.get_editor_property(k))[:60]
            except Exception:
                pass
RESULT = out
print('ZANKA_PY_DONE')
