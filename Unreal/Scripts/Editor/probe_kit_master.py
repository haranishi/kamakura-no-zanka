"""建物キットの親材質がコンパイルできているか、どの質感の入口があるかを調べる。"""
import unreal
eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
RESULT = {}
for name in ('M_Kit_Tiled', 'M_Kit_Const', 'M_PH_Opaque'):
    m = eal.load_asset('/Game/Zanka/Materials/Kit/%s' % name) or eal.load_asset('/Game/Zanka/Materials/%s' % name)
    if m is None:
        RESULT[name] = None
        continue
    d = {'expressions': mel.get_num_material_expressions(m)}
    try:
        st = mel.get_statistics(m)
        d['ps_instr'] = st.num_pixel_shader_instructions
        d['vs_instr'] = st.num_vertex_shader_instructions
        d['samplers'] = st.num_samplers
    except Exception as e:
        d['stats_error'] = str(e)
    try:
        d['texture_params'] = [str(x) for x in mel.get_texture_parameter_names(m)]
        d['used_textures'] = [t.get_name() for t in mel.get_used_textures(m)] if hasattr(mel, 'get_used_textures') else None
    except Exception as e:
        d['param_error'] = str(e)
    RESULT[name] = d
# 質感の中身: 平均色と、市松かどうかのざっくり判定は別の道具で行う
for tid in ('brown_planks_03', 'grey_plaster_02', 'cobblestone_floor_03'):
    t = eal.load_asset('/Game/Zanka/Textures/PH/%s/T_%s_D' % (tid, tid))
    RESULT['tex_' + tid] = None if t is None else {'size': [t.blueprint_get_size_x(), t.blueprint_get_size_y()], 'srgb': t.get_editor_property('srgb'),
                                                  'compression': str(t.get_editor_property('compression_settings')), 'lod_group': str(t.get_editor_property('lod_group'))}
