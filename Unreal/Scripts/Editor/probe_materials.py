import unreal
eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
out = {}
for p in sorted(eal.list_assets('/Game/Zanka/Materials/MI', recursive=False, include_folder=False)):
    mi = eal.load_asset(p.split('.')[0])
    if not isinstance(mi, unreal.MaterialInstanceConstant):
        continue
    row = {}
    for pn in ('BaseColor', 'Normal', 'Rough', 'Alpha'):
        try:
            t = mel.get_material_instance_texture_parameter_value(mi, pn)
            row[pn] = t.get_name() if t else None
        except Exception as e:
            row[pn] = 'ERR'
    out[mi.get_name()] = row
RESULT = out
