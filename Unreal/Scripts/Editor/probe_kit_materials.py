"""建物キットの材質インスタンスが、どの質感を参照しているかを調べる（空なら既定の市松が出る）。"""
import unreal
eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
RESULT = {}
for a in eal.list_assets('/Game/Zanka/Materials/Kit', recursive=False, include_folder=False):
    mi = eal.load_asset(a)
    if not isinstance(mi, unreal.MaterialInstanceConstant):
        RESULT[a.split('/')[-1]] = 'master'
        continue
    d = {'parent': mi.get_editor_property('parent').get_name() if mi.get_editor_property('parent') else None}
    for p in ('BaseColor', 'Normal', 'ARM'):
        t = mel.get_material_instance_texture_parameter_value(mi, p)
        d[p] = t.get_path_name() if t else None
    RESULT[mi.get_name()] = d
tex = [a.split('.')[0].split('/')[-1] for a in eal.list_assets('/Game/Zanka/Textures/PH', recursive=True, include_folder=False)]
RESULT['texture_count'] = len(tex)
RESULT['has_planks_03'] = [t for t in tex if 'brown_planks_03' in t]
