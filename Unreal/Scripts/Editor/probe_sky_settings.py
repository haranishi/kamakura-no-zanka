"""空の光（SkyLight）・雲・霧・後処理の、重さに効く設定を読む（読み取りのみ）。ue_py.sh で流す。結果は Evidence/tmp/probe_sky_settings.json。"""
import json
import os
import traceback

import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
res = {}


def grab(obj, names):
    out = {}
    for n in names:
        try:
            out[n] = str(obj.get_editor_property(n))
        except Exception as e:  # noqa
            out[n] = 'ERR ' + str(e)[:40]
    return out


try:
    les.load_level('/Game/Zanka/Maps/Kamakura_Escape')
    for a in eas.get_all_level_actors():
        cn = a.get_class().get_name()
        if cn == 'SkyLight':
            c = a.get_component_by_class(unreal.SkyLightComponent)
            res['SkyLight'] = grab(c, ['real_time_capture', 'source_type', 'cubemap_resolution', 'lower_hemisphere_is_black', 'cast_shadows', 'intensity', 'mobility'])
        elif cn == 'VolumetricCloud':
            c = a.get_component_by_class(unreal.VolumetricCloudComponent)
            res['Cloud'] = grab(c, ['layer_bottom_altitude', 'layer_height', 'view_sample_count_scale', 'reflection_view_sample_count_scale', 'shadow_view_sample_count_scale',
                                    'shadow_reflection_view_sample_count_scale', 'shadow_tracing_distance', 'stop_tracing_transmittance_threshold', 'tracing_start_max_distance', 'tracing_max_distance'])
        elif cn == 'ExponentialHeightFog':
            c = a.get_component_by_class(unreal.ExponentialHeightFogComponent)
            res['Fog'] = grab(c, ['volumetric_fog', 'volumetric_fog_distance', 'fog_density', 'volumetric_fog_scattering_distribution', 'volumetric_fog_extinction_scale'])
        elif cn == 'DirectionalLight':
            c = a.get_component_by_class(unreal.DirectionalLightComponent)
            res['Sun'] = grab(c, ['intensity', 'cast_shadows', 'atmosphere_sun_light', 'cast_cloud_shadows', 'cloud_shadow_strength', 'cast_volumetric_shadow'])
        elif cn == 'PointLight':
            c = a.get_component_by_class(unreal.PointLightComponent)
            res.setdefault('PointLights', []).append(grab(c, ['intensity', 'attenuation_radius', 'cast_shadows', 'mobility']))
        elif cn == 'SkyAtmosphere':
            c = a.get_component_by_class(unreal.SkyAtmosphereComponent)
            res['SkyAtmosphere'] = grab(c, ['aerial_perspective_view_distance_scale', 'transmittance_min_light_elevation_angle'])
        elif cn == 'PostProcessVolume':
            s = a.get_editor_property('settings')
            res['PostProcess'] = grab(s, ['override_dynamic_global_illumination_method', 'dynamic_global_illumination_method', 'reflection_method', 'override_lumen_scene_detail',
                                           'lumen_scene_detail', 'lumen_final_gather_quality', 'override_lumen_final_gather_quality', 'lumen_scene_lighting_quality', 'lumen_scene_lighting_update_speed',
                                           'lumen_final_gather_lighting_update_speed', 'lumen_max_trace_distance', 'override_lumen_max_trace_distance', 'auto_exposure_method',
                                           'override_auto_exposure_method', 'bloom_method', 'override_bloom_method', 'ambient_occlusion_intensity', 'override_motion_blur_amount', 'motion_blur_amount'])
except Exception:
    res['error'] = traceback.format_exc()
out = os.path.join(PROJ, 'Evidence', 'tmp')
os.makedirs(out, exist_ok=True)
json.dump(res, open(os.path.join(out, 'probe_sky_settings.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ZANKA_PY probe sky settings error=%s' % ('error' in res))
print('ZANKA_PY_DONE')
