"""葉・草・羊歯の材質に「色の掛け率 Tint」と「明るさ Brightness」を足した親材質 M_PH_FoliageT を作り、
既存の MI_* の親をそれに付け替えて、種類ごとに掛け率を入れる。夕方の橙の光で葉が赤茶に沈むのを、緑に寄せる。
params.json: tree_tint [r,g,b], plant_tint [r,g,b], tree_bright, plant_bright。何度でも流せる。"""
import json
import os
import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
_pp = os.path.join(PROJ, 'Evidence', 'params.json')
P = json.load(open(_pp, encoding='utf-8')) if os.path.exists(_pp) else {}
mel = unreal.MaterialEditingLibrary
eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
DEST = '/Game/Zanka/Materials'
NAME = 'M_PH_FoliageT'
full = '%s/%s' % (DEST, NAME)
notes = []
if eal.does_asset_exist(full):
    m = eal.load_asset(full)
else:
    m = atools.create_asset(NAME, DEST, unreal.Material, unreal.MaterialFactoryNew())

    def tp(pname, x, y, st):
        n = mel.create_material_expression(m, unreal.MaterialExpressionTextureSampleParameter2D, x, y)
        n.set_editor_property('parameter_name', pname)
        n.set_editor_property('sampler_type', st)
        return n

    S = unreal.MaterialSamplerType
    d = tp('BaseColor', -1100, -300, S.SAMPLERTYPE_COLOR)
    n = tp('Normal', -1100, 0, S.SAMPLERTYPE_NORMAL)
    r = tp('Rough', -1100, 300, S.SAMPLERTYPE_LINEAR_GRAYSCALE)
    a = tp('Alpha', -1100, 600, S.SAMPLERTYPE_LINEAR_GRAYSCALE)
    tint = mel.create_material_expression(m, unreal.MaterialExpressionVectorParameter, -1100, -600)
    tint.set_editor_property('parameter_name', 'Tint')
    tint.set_editor_property('default_value', unreal.LinearColor(1, 1, 1, 1))
    bright = mel.create_material_expression(m, unreal.MaterialExpressionScalarParameter, -1100, -450)
    bright.set_editor_property('parameter_name', 'Brightness')
    bright.set_editor_property('default_value', 1.0)
    m1 = mel.create_material_expression(m, unreal.MaterialExpressionMultiply, -800, -300)
    m2 = mel.create_material_expression(m, unreal.MaterialExpressionMultiply, -600, -300)
    mel.connect_material_expressions(d, 'RGB', m1, 'A')
    mel.connect_material_expressions(tint, '', m1, 'B')
    mel.connect_material_expressions(m1, '', m2, 'A')
    mel.connect_material_expressions(bright, '', m2, 'B')
    mel.connect_material_property(m2, '', unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(m2, '', unreal.MaterialProperty.MP_SUBSURFACE_COLOR)
    mel.connect_material_property(n, 'RGB', unreal.MaterialProperty.MP_NORMAL)
    mel.connect_material_property(r, 'R', unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(a, 'R', unreal.MaterialProperty.MP_OPACITY_MASK)
    m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED)
    m.set_editor_property('two_sided', True)
    m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    mel.recompile_material(m)
    eal.save_loaded_asset(m)

tree_t = P.get('tree_tint', [0.82, 1.18, 0.62])
plant_t = P.get('plant_tint', [0.80, 1.40, 0.50])
tree_b = P.get('tree_bright', 1.35)
plant_b = P.get('plant_bright', 1.9)
done = {'tree': [], 'plant': []}
for path in eal.list_assets(DEST + '/MI', recursive=False, include_folder=False):
    mi = eal.load_asset(path.split('.')[0])
    if not isinstance(mi, unreal.MaterialInstanceConstant):
        continue
    parent = mi.get_editor_property('parent')
    if parent is None or parent.get_name() not in ('M_PH_Foliage', NAME):
        continue
    nm = mi.get_name()
    is_plant = any(k in nm for k in ('grass', 'fern', 'shrub'))
    t, b = (plant_t, plant_b) if is_plant else (tree_t, tree_b)
    mi.set_editor_property('parent', m)
    mel.set_material_instance_vector_parameter_value(mi, 'Tint', unreal.LinearColor(t[0], t[1], t[2], 1.0))
    mel.set_material_instance_scalar_parameter_value(mi, 'Brightness', float(b))
    mel.update_material_instance(mi)
    eal.save_loaded_asset(mi)
    done['plant' if is_plant else 'tree'].append(nm)
RESULT = {'done': done, 'notes': notes}
