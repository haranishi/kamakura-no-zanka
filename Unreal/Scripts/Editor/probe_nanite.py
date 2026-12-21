import unreal
m = unreal.EditorAssetLibrary.load_asset('/Game/Zanka/Meshes/PH/island_tree_01/SM_island_tree_01')
ns = m.get_editor_property('nanite_settings')
props = {}
for k in dir(ns):
    if k.startswith('_') or callable(getattr(ns, k)):
        continue
    try:
        props[k] = str(ns.get_editor_property(k))
    except Exception:
        pass
RESULT = props
