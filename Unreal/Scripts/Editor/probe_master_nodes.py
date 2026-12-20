import unreal
eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
RESULT = {}
for path in ('/Game/Zanka/Materials/Kit/M_Kit_Tiled', '/Game/Zanka/Materials/M_PH_Opaque', '/Game/Zanka/Materials/M_PH_Foliage', '/Game/Zanka/Materials/M_PH_FoliageT'):
    m = eal.load_asset(path)
    rows = []
    for e in mel.get_material_expressions(m):
        row = {'class': e.get_class().get_name()}
        if isinstance(e, unreal.MaterialExpressionTextureSampleParameter2D):
            row['name'] = str(e.get_editor_property('parameter_name'))
            row['sampler'] = str(e.get_editor_property('sampler_type')).split('.')[-1]
            t = e.get_editor_property('texture')
            row['default'] = t.get_path_name() if t else None
        elif hasattr(e, 'parameter_name'):
            row['name'] = str(e.get_editor_property('parameter_name'))
        rows.append(row)
    RESULT[path.split('/')[-1]] = rows
