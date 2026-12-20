import unreal
mel = unreal.MaterialEditingLibrary
RESULT = {'mel': [n for n in dir(mel) if any(k in n for k in ('express', 'recompile', 'statistic', 'texture', 'layout'))]}
m = unreal.EditorAssetLibrary.load_asset('/Game/Zanka/Materials/Kit/M_Kit_Tiled')
RESULT['mat_props'] = [n for n in dir(m) if 'expr' in n.lower() or 'collection' in n.lower()]
for n in ('M_PH_Opaque', 'M_PH_Foliage', 'M_PH_FoliageT', 'M_Landscape_Zanka'):
    mm = unreal.EditorAssetLibrary.load_asset('/Game/Zanka/Materials/' + n)
    try:
        st = mel.get_statistics(mm)
        RESULT[n] = [st.num_pixel_shader_instructions, st.num_samplers]
    except Exception as e:
        RESULT[n] = str(e)
