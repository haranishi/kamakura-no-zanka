"""左腰の鞘（Blender で作った Assets/Authored/props/SM_Saya.fbx）を UE へ取り込む。
材質は saya_manifest.json の 4 枠ぶん、単色の MI（親は建物キットの M_Kit_Const）を作って当てる。
結果: /Game/Zanka/Meshes/Props/SM_Saya と /Game/Zanka/Materials/Props/MI_Saya_*。実行は ue_py.sh。
最後に ZANKA_PY_DONE と、メッシュの実寸（cm）・枠・境界中心を ZANKA_SAYA として表示する。"""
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

with open(os.path.join(PROPS, 'saya_manifest.json'), encoding='utf-8') as source:
    manifest = json.load(source)
master = eal.load_asset(MASTER)
if master is None:
    raise RuntimeError('親材質が無い: ' + MASTER + '（先に建物キットを取り込むこと）')

for m in manifest['materials']:
    name = 'MI_' + m['name'].replace('saya_', 'Saya_')
    path = MAT_DEST + '/' + name
    if eal.does_asset_exist(path):
        mi = eal.load_asset(path)
    else:
        mi = atools.create_asset(name, MAT_DEST, unreal.MaterialInstanceConstant,
                                 unreal.MaterialInstanceConstantFactoryNew())
    if mi is None:
        raise RuntimeError('材質を用意できない ' + path)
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
sm.set_editor_property('build_nanite', False)  # 腰に装着する小道具なので Nanite にしない。
t = unreal.AssetImportTask()
t.set_editor_property('filename', os.path.join(PROPS, 'SM_Saya.fbx'))
t.set_editor_property('destination_path', MESH_DEST)
t.set_editor_property('destination_name', 'SM_Saya')
t.set_editor_property('replace_existing', True)
t.set_editor_property('automated', True)
t.set_editor_property('save', False)
t.set_editor_property('options', opts)
atools.import_asset_tasks([t])
mesh = eal.load_asset(MESH_DEST + '/SM_Saya')
result = {}
if mesh is None:
    notes.append('取り込み失敗: SM_Saya')
else:
    slots = [str(s.get_editor_property('material_slot_name')) for s in mesh.get_editor_property('static_materials')]
    if sorted(slots) != sorted(manifest['material_slots']):
        raise RuntimeError('鞘の材質枠が一致しない ' + str(slots))
    for si, slot in enumerate(slots):
        mi = eal.load_asset('%s/MI_%s' % (MAT_DEST, slot.replace('saya_', 'Saya_')))
        if mi is None:
            notes.append('MI 無し: ' + slot)
        else:
            mesh.set_material(si, mi)
    eal.save_loaded_asset(mesh)
    # origin_cm はバウンディングボックスの中心。口金のピボットとは別。
    b = mesh.get_bounds()
    result = {'extent_cm': [round(b.box_extent.x * 2, 2), round(b.box_extent.y * 2, 2), round(b.box_extent.z * 2, 2)],
              'origin_cm': [round(b.origin.x, 2), round(b.origin.y, 2), round(b.origin.z, 2)],
              'slots': slots, 'triangles': mesh.get_num_triangles(0) if hasattr(mesh, 'get_num_triangles') else None}
eal.save_directory(MAT_DEST, only_if_is_dirty=True, recursive=True)
eal.save_directory(MESH_DEST, only_if_is_dirty=True, recursive=True)
print('ZANKA_SAYA ' + json.dumps({'result': result, 'notes': notes}, ensure_ascii=False))
print('ZANKA_PY_DONE')
