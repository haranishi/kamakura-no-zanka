"""親材質の質感パラメータの既定の質感を、サンプラーの種類に合うものへ直す。

原因: 質感パラメータのノードに既定の質感を入れていないと、UE は既定の質感（色用）で検査し、
法線・マスク・白黒のノードで「Sampler type is Normal, should be Color」となって親材質がコンパイルに失敗する。
親が失敗すると、子の MI も標準の材質（市松）へ落ちる。
対処: 各 MI が実際に使っている質感のうち、サンプラーに合うものを親の既定として入れる。
"""
import unreal

eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
ST = unreal.MaterialSamplerType
MASTERS = ['/Game/Zanka/Materials/Kit/M_Kit_Tiled', '/Game/Zanka/Materials/M_PH_Opaque',
           '/Game/Zanka/Materials/M_PH_Foliage', '/Game/Zanka/Materials/M_PH_FoliageT']


def correct_sampler(t):
    cs = str(t.get_editor_property('compression_settings'))
    srgb = bool(t.get_editor_property('srgb'))
    if 'NORMALMAP' in cs:
        return ST.SAMPLERTYPE_NORMAL
    if 'MASKS' in cs:
        return ST.SAMPLERTYPE_MASKS
    if 'ALPHA' in cs:
        return ST.SAMPLERTYPE_ALPHA
    if 'GRAYSCALE' in cs:
        return ST.SAMPLERTYPE_GRAYSCALE if srgb else ST.SAMPLERTYPE_LINEAR_GRAYSCALE
    return ST.SAMPLERTYPE_COLOR if srgb else ST.SAMPLERTYPE_LINEAR_COLOR


masters = {p: eal.load_asset(p) for p in MASTERS}
# 親ごとの子 MI
children = {p: [] for p in MASTERS}
for a in eal.list_assets('/Game/Zanka/Materials', recursive=True, include_folder=False):
    mi = eal.load_asset(a)
    if isinstance(mi, unreal.MaterialInstanceConstant):
        par = mi.get_editor_property('parent')
        if par is not None:
            for p, m in masters.items():
                if par == m:
                    children[p].append(mi)

RESULT = {}
for p, m in masters.items():
    rep = {'children': len(children[p]), 'set': {}, 'missing': []}
    for e in mel.get_material_expressions(m):
        if not isinstance(e, unreal.MaterialExpressionTextureSampleParameter2D):
            continue
        name = str(e.get_editor_property('parameter_name'))
        want = e.get_editor_property('sampler_type')
        picked = None
        for mi in children[p]:
            t = mel.get_material_instance_texture_parameter_value(mi, name)
            if t is not None and correct_sampler(t) == want:
                picked = t
                break
        if picked is None:
            rep['missing'].append(name)
            continue
        e.set_editor_property('texture', picked)
        rep['set'][name] = picked.get_name()
    mel.recompile_material(m)
    eal.save_loaded_asset(m)
    for mi in children[p]:
        mel.update_material_instance(mi)
        eal.save_loaded_asset(mi)
    st = mel.get_statistics(m)
    rep['ps_instr'] = st.num_pixel_shader_instructions
    rep['samplers'] = st.num_samplers
    RESULT[p.split('/')[-1]] = rep
