"""複数の木が1つの FBX に入っているモデルを、別々の StaticMesh として取り込む（params.json の "split"）。
質感は import_models.py で作った MI_<id>_<部位> をスロット名から当てる。結果に各メッシュの大きさとスロットを返す。"""
import json
import os
import unreal

eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
PH = os.path.join(PROJ, 'Assets', 'ThirdParty', 'polyhaven')
params = json.load(open(os.path.join(PROJ, 'Evidence', 'params.json'), encoding='utf-8'))
out, notes = {}, []
for mid in params.get('split', []):
    fbx = os.path.join(PH, mid, mid + '_2k.fbx')
    dest = '/Game/Zanka/Meshes/PH/%s_split' % mid
    opts = unreal.FbxImportUI()
    opts.set_editor_property('import_mesh', True)
    opts.set_editor_property('import_textures', False)
    opts.set_editor_property('import_materials', False)
    opts.set_editor_property('import_as_skeletal', False)
    opts.set_editor_property('automated_import_should_detect_type', False)
    sm = opts.get_editor_property('static_mesh_import_data')
    sm.set_editor_property('combine_meshes', False)
    sm.set_editor_property('import_uniform_scale', 100.0)  # 相対頂点で取り込むと 1/100 になるので戻す
    if eal.does_directory_exist(dest):
        eal.delete_directory(dest)
    try:
        sm.set_editor_property('transform_vertex_to_absolute', False)  # 各メッシュの原点を元の部品の原点（幹の根元）に置く
        sm.set_editor_property('bake_pivot_in_vertex', False)
    except Exception as e:  # noqa
        notes.append('pivot 設定: ' + str(e)[:80])
    sm.set_editor_property('generate_lightmap_u_vs', False)
    try:
        sm.set_editor_property('build_nanite', True)
    except Exception as e:  # noqa
        notes.append('build_nanite: ' + str(e)[:80])
    t = unreal.AssetImportTask()
    t.set_editor_property('filename', fbx)
    t.set_editor_property('destination_path', dest)
    t.set_editor_property('automated', True)
    t.set_editor_property('replace_existing', True)
    t.set_editor_property('save', False)
    t.set_editor_property('options', opts)
    atools.import_asset_tasks([t])
    res = {}
    letters = iter('abcdefghijklmnopqrstuvwxyz')
    for p in sorted(eal.list_assets(dest, recursive=False, include_folder=False)):
        nm = p.split('.')[0].split('/')[-1]
        if not nm.startswith('SM_'):
            eal.rename_asset(p.split('.')[0], '%s/SM_%s_%s' % (dest, mid, next(letters)))
    for p in sorted(eal.list_assets(dest, recursive=False, include_folder=False)):
        a = eal.load_asset(p.split('.')[0])
        if not isinstance(a, unreal.StaticMesh):
            continue
        b = a.get_bounds()
        slots = [str(s.get_editor_property('material_slot_name')) for s in a.get_editor_property('static_materials')]
        for si, slot in enumerate(slots):
            part = slot[len(mid) + 1:] if slot.startswith(mid + '_') else slot
            mi = eal.load_asset('/Game/Zanka/Materials/MI/MI_%s_%s' % (mid, part))
            if mi is None:
                notes.append('MI 無し: %s / %s' % (a.get_name(), slot))
            else:
                a.set_material(si, mi)
        eal.save_loaded_asset(a)
        res[a.get_name()] = {'size_cm': [round(b.box_extent.x * 2, 2), round(b.box_extent.y * 2, 2), round(b.box_extent.z * 2, 2)],
                             'origin_cm': [round(b.origin.x, 1), round(b.origin.y, 1), round(b.origin.z, 1)], 'slots': slots}
    out[mid] = res
RESULT = {'split': out, 'notes': notes}
