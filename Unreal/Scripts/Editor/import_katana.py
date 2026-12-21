"""刀の小道具（Blender で作った Assets/Authored/props/SM_Katana.fbx）を UE へ取り込む。
材質は katana_manifest.json の 6 枠ぶん、単色の MI（親は建物キットの M_Kit_Const）を作って当てる。
結果: /Game/Zanka/Meshes/Props/SM_Katana と /Game/Zanka/Materials/Props/MI_Katana_*。実行は ue_py.sh。
最後に ZANKA_PY_DONE と、メッシュの実寸（cm）・枠・原点を ZANKA_KATANA として表示する。"""
import json
import os

import unreal

eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
mel = unreal.MaterialEditingLibrary
PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
PROPS = os.path.join(PROJ, 'Assets', 'Authored', 'props')
MESH_DEST = '/Game/Zanka/Meshes/Props'
MAT_DEST = '/Game/Zanka/Materials/Props'
MASTER = '/Game/Zanka/Materials/Kit/M_Kit_Const'
notes = []

manifest = json.load(open(os.path.join(PROPS, 'katana_manifest.json'), encoding='utf-8'))
master = eal.load_asset(MASTER)
if master is None:
    notes.append('親材質が無い: ' + MASTER + '（先に建物キットを取り込むこと）')

for m in manifest['materials']:
    name = 'MI_' + m['name'].replace('katana_', 'Katana_')
    path = MAT_DEST + '/' + name
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    mi = atools.create_asset(name, MAT_DEST, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mi.set_editor_property('parent', master)
    r, g, b = m['base_color']
    mel.set_material_instance_vector_parameter_value(mi, 'Color', unreal.LinearColor(r, g, b, 1))
    mel.set_material_instance_scalar_parameter_value(mi, 'Rough', float(m['roughness']))
    mel.set_material_instance_scalar_parameter_value(mi, 'Metal', float(m['metallic']))
    mel.set_material_instance_vector_parameter_value(mi, 'Emissive', unreal.LinearColor(0, 0, 0, 1))
    mel.update_material_instance(mi)
    eal.save_loaded_asset(mi)

opts = unreal.FbxImportUI()
opts.set_editor_property('import_mesh', True)
opts.set_editor_property('import_textures', False)
opts.set_editor_property('import_materials', False)
opts.set_editor_property('import_as_skeletal', False)
opts.set_editor_property('automated_import_should_detect_type', False)
sm = opts.get_editor_property('static_mesh_import_data')
sm.set_editor_property('combine_meshes', True)
sm.set_editor_property('generate_lightmap_u_vs', False)
sm.set_editor_property('build_nanite', False)  # 4,620 三角形の小道具。手で動かすので Nanite にしない。
t = unreal.AssetImportTask()
t.set_editor_property('filename', os.path.join(PROPS, 'SM_Katana.fbx'))
t.set_editor_property('destination_path', MESH_DEST)
t.set_editor_property('destination_name', 'SM_Katana')
t.set_editor_property('replace_existing', True)
t.set_editor_property('automated', True)
t.set_editor_property('save', False)
t.set_editor_property('options', opts)
atools.import_asset_tasks([t])
mesh = eal.load_asset(MESH_DEST + '/SM_Katana')
result = {}
if mesh is None:
    notes.append('取り込み失敗: SM_Katana')
else:
    slots = [str(s.get_editor_property('material_slot_name')) for s in mesh.get_editor_property('static_materials')]
    for si, slot in enumerate(slots):
        mi = eal.load_asset('%s/MI_%s' % (MAT_DEST, slot.replace('katana_', 'Katana_')))
        if mi is None:
            notes.append('MI 無し: ' + slot)
        else:
            mesh.set_material(si, mi)
    eal.save_loaded_asset(mesh)
    b = mesh.get_bounds()
    result = {'extent_cm': [round(b.box_extent.x * 2, 2), round(b.box_extent.y * 2, 2), round(b.box_extent.z * 2, 2)],
              'origin_cm': [round(b.origin.x, 2), round(b.origin.y, 2), round(b.origin.z, 2)],
              'slots': slots, 'triangles': mesh.get_num_triangles(0) if hasattr(mesh, 'get_num_triangles') else None}
eal.save_directory(MAT_DEST, only_if_is_dirty=True, recursive=True)
eal.save_directory(MESH_DEST, only_if_is_dirty=True, recursive=True)
print('ZANKA_KATANA ' + json.dumps({'result': result, 'notes': notes}, ensure_ascii=False))
print('ZANKA_PY_DONE')
