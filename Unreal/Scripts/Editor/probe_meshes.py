"""取り込み済みの Poly Haven メッシュの大きさ・面数・スロットを調べる（読み取りのみ）。"""
import unreal
eal = unreal.EditorAssetLibrary
sms = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
out = {}
for path in eal.list_assets('/Game/Zanka/Meshes/PH', recursive=True, include_folder=False):
    if not path.split('/')[-1].startswith('SM_'):
        continue
    asset_path = path.split('.')[0]
    sm = eal.load_asset(asset_path)
    if not isinstance(sm, unreal.StaticMesh):
        continue
    b = sm.get_bounds()
    ext = b.box_extent
    try:
        tris = sms.get_number_triangles(sm, 0) if hasattr(sms, 'get_number_triangles') else None
    except Exception:
        tris = None
    try:
        nan = sm.get_editor_property('nanite_settings').get_editor_property('enabled')
    except Exception:
        nan = None
    out[asset_path.split('/')[-1]] = {
        'size_cm': [round(ext.x * 2), round(ext.y * 2), round(ext.z * 2)],
        'origin_cm': [round(b.origin.x), round(b.origin.y), round(b.origin.z)],
        'slots': [str(m.material_slot_name) for m in sm.static_materials],
        'tris': tris, 'nanite': nan}
RESULT = out
