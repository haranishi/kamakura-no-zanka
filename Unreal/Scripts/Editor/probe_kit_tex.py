import unreal
eal = unreal.EditorAssetLibrary
RESULT = {}
for tid in ('brown_planks_03', 'grey_plaster_02', 'cobblestone_floor_03', 'reed_roof_03', 'grey_roof_tiles'):
    for suf in ('D', 'N', 'ARM'):
        t = eal.load_asset('/Game/Zanka/Textures/PH/%s/T_%s_%s' % (tid, tid, suf))
        RESULT['%s_%s' % (tid, suf)] = None if t is None else [str(t.get_editor_property('compression_settings')).split('.')[-1].rstrip('>'),
                                                              t.get_editor_property('srgb'), t.blueprint_get_size_x()]
