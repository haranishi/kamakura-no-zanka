"""Blender で作った建物キット（FBX）を取り込む。材質スロット名（thatch / plaster …）から Poly Haven の質感の MI を当てる。
params.json: {"kit": ["SM_Test_Axis", ...]}（省略で manifest の全部）。結果は各メッシュの実寸(cm)とスロット。
{"collision_only": true} なら、取り込み済みの寺社・跡・屋敷の門の当たりだけを付け直す。"""
import json
import os
import runpy
import unreal

eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
mel = unreal.MaterialEditingLibrary
PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
KIT = os.path.join(PROJ, 'Assets', 'Authored', 'kit')
MESH_DEST = '/Game/Zanka/Meshes/Kit'
MAT_DEST = '/Game/Zanka/Materials/Kit'
_pp = os.path.join(PROJ, 'Evidence', 'params.json')
P = json.load(open(_pp, encoding='utf-8')) if os.path.exists(_pp) else {}
manifest = json.load(open(os.path.join(KIT, 'kit_manifest.json'), encoding='utf-8'))
notes = []

# スロット名 → (Poly Haven の質感 id, 繰り返し倍率)。Blender 側の UV は 1.0 = 2 m。
TILED = {
    'thatch': ('reed_roof_03', 1.5), 'reed': ('riet_01', 1.5), 'roof_board': ('brown_planks_07', 1.2),
    'roof_tile': ('grey_roof_tiles', 1.6), 'plaster': ('grey_plaster_02', 1.0), 'clay': ('clay_plaster', 1.0),
    'timber': ('brown_planks_03', 1.2), 'planks': ('brown_planks_09', 1.0), 'stone': ('cobblestone_floor_03', 1.2),
    'bamboo': ('bamboo_wall', 1.2),
}
# 質感を使わない単色（色, 粗さ, 金属度, 発光色）
CONST = {
    'shoji': ((0.80, 0.70, 0.46), 0.7, 0.0, (0.0, 0.0, 0.0)),
    'metal': ((0.03, 0.03, 0.035), 0.5, 0.85, (0.0, 0.0, 0.0)),
    'rope': ((0.30, 0.22, 0.13), 0.9, 0.0, (0.0, 0.0, 0.0)),
}
# 取り込み時の当たりは外形を包む一つのかたまりで、門はくぐれず、石段は登れず、堂の跡には入れない。見えている形をそのまま当たりに使う。
# 楼門だけは、くぐる幅と段を箱で作る（build_fill.py の gate_collision）。
AS_SEEN = ('SM_Fill_Gate', 'SM_Fill_Torii', 'SM_Fill_Stairs', 'SM_Fill_Mai', 'SM_Fill_Hall', 'SM_Fill_GreatHall',
           'SM_Fill_Burnt', 'SM_Jochiji_Sanmon', 'SM_Jochiji_Butsuden', 'SM_Gate_Yashiki', 'SM_Gate_Nagayamon')


def mn(m, cls, x, y):
    return mel.create_material_expression(m, cls, x, y)


def make_tiled_master():
    path = MAT_DEST + '/M_Kit_Tiled'
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    m = atools.create_asset('M_Kit_Tiled', MAT_DEST, unreal.Material, unreal.MaterialFactoryNew())
    uv = mn(m, unreal.MaterialExpressionTextureCoordinate, -1200, 0)
    tile = mn(m, unreal.MaterialExpressionScalarParameter, -1200, 150)
    tile.set_editor_property('parameter_name', 'Tile'); tile.set_editor_property('default_value', 1.0)
    mul = mn(m, unreal.MaterialExpressionMultiply, -1000, 60)
    mel.connect_material_expressions(uv, '', mul, 'A'); mel.connect_material_expressions(tile, '', mul, 'B')
    samples = {}
    for nm, y, st in (('BaseColor', -300, unreal.MaterialSamplerType.SAMPLERTYPE_COLOR),
                      ('Normal', 0, unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL),
                      ('ARM', 300, unreal.MaterialSamplerType.SAMPLERTYPE_MASKS)):
        t = mn(m, unreal.MaterialExpressionTextureSampleParameter2D, -700, y)
        t.set_editor_property('parameter_name', nm); t.set_editor_property('sampler_type', st)
        mel.connect_material_expressions(mul, '', t, 'UVs')
        samples[nm] = t
    tint = mn(m, unreal.MaterialExpressionVectorParameter, -700, -480)
    tint.set_editor_property('parameter_name', 'Tint'); tint.set_editor_property('default_value', unreal.LinearColor(1, 1, 1, 1))
    bc = mn(m, unreal.MaterialExpressionMultiply, -400, -300)
    mel.connect_material_expressions(samples['BaseColor'], 'RGB', bc, 'A'); mel.connect_material_expressions(tint, '', bc, 'B')
    mel.connect_material_property(bc, '', unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(samples['Normal'], 'RGB', unreal.MaterialProperty.MP_NORMAL)
    mel.connect_material_property(samples['ARM'], 'R', unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)
    mel.connect_material_property(samples['ARM'], 'G', unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(samples['ARM'], 'B', unreal.MaterialProperty.MP_METALLIC)
    # 既定の質感を入れないと、UE が色用の既定質感で検査して法線・マスクのノードがコンパイルに失敗し、
    # 子の MI まで標準の市松材質に落ちる（2026-12-21 に発見）。実際の質感は MI が上書きする。
    for nm in ('BaseColor', 'Normal', 'ARM'):
        suf = {'BaseColor': 'D', 'Normal': 'N', 'ARM': 'ARM'}[nm]
        d = eal.load_asset('/Game/Zanka/Textures/PH/brown_planks_09/T_brown_planks_09_%s' % suf)
        if d is not None:
            samples[nm].set_editor_property('texture', d)
    mel.recompile_material(m)
    eal.save_loaded_asset(m)
    return m


def make_const_master():
    path = MAT_DEST + '/M_Kit_Const'
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    m = atools.create_asset('M_Kit_Const', MAT_DEST, unreal.Material, unreal.MaterialFactoryNew())
    col = mn(m, unreal.MaterialExpressionVectorParameter, -600, -200)
    col.set_editor_property('parameter_name', 'Color'); col.set_editor_property('default_value', unreal.LinearColor(0.5, 0.5, 0.5, 1))
    rough = mn(m, unreal.MaterialExpressionScalarParameter, -600, 0)
    rough.set_editor_property('parameter_name', 'Rough'); rough.set_editor_property('default_value', 0.7)
    metal = mn(m, unreal.MaterialExpressionScalarParameter, -600, 120)
    metal.set_editor_property('parameter_name', 'Metal'); metal.set_editor_property('default_value', 0.0)
    emi = mn(m, unreal.MaterialExpressionVectorParameter, -600, 260)
    emi.set_editor_property('parameter_name', 'Emissive'); emi.set_editor_property('default_value', unreal.LinearColor(0, 0, 0, 1))
    mel.connect_material_property(col, '', unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(rough, '', unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(metal, '', unreal.MaterialProperty.MP_METALLIC)
    mel.connect_material_property(emi, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.recompile_material(m)
    eal.save_loaded_asset(m)
    return m


def make_mi(master, name):
    path = MAT_DEST + '/' + name
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    mi = atools.create_asset(name, MAT_DEST, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mi.set_editor_property('parent', master)
    return mi


def build_materials():
    mt = make_tiled_master()
    mc = make_const_master()
    for slot, (tid, tile) in TILED.items():
        mi = make_mi(mt, 'MI_Kit_' + slot)
        for pname, suf in (('BaseColor', 'D'), ('Normal', 'N'), ('ARM', 'ARM')):
            t = eal.load_asset('/Game/Zanka/Textures/PH/%s/T_%s_%s' % (tid, tid, suf))
            if t is None:
                notes.append('質感が無い: %s %s' % (tid, suf))
            else:
                mel.set_material_instance_texture_parameter_value(mi, pname, t)
        mel.set_material_instance_scalar_parameter_value(mi, 'Tile', tile)
        mel.update_material_instance(mi)
        eal.save_loaded_asset(mi)
    for slot, (color, rough, metal, emi) in CONST.items():
        mi = make_mi(mc, 'MI_Kit_' + slot)
        mel.set_material_instance_vector_parameter_value(mi, 'Color', unreal.LinearColor(color[0], color[1], color[2], 1))
        mel.set_material_instance_scalar_parameter_value(mi, 'Rough', rough)
        mel.set_material_instance_scalar_parameter_value(mi, 'Metal', metal)
        mel.set_material_instance_vector_parameter_value(mi, 'Emissive', unreal.LinearColor(emi[0], emi[1], emi[2], 1))
        mel.update_material_instance(mi)
        eal.save_loaded_asset(mi)


def solid_as_seen(mesh):
    body = mesh.get_editor_property('body_setup')
    body.set_editor_property('collision_trace_flag', unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
    mesh.modify()


def refresh_collision():
    done = {}
    for name in AS_SEEN:
        mesh = eal.load_asset('%s/%s' % (MESH_DEST, name))
        if mesh is None:
            raise RuntimeError('部品が無い ' + name)
        solid_as_seen(mesh)
        if not eal.save_loaded_asset(mesh, only_if_is_dirty=False):
            raise RuntimeError('当たりを保存できない ' + name)
        # 当たりに使われるのは、Nanite の代わりの粗い形。もとの形との差が大きいと、見た目とずれる。
        done[name] = {'collision_triangles': mesh.get_num_triangles(0), 'nanite_triangles': mesh.get_num_nanite_triangles()}
    return done


names = P.get('kit') or [m['name'] for m in manifest['models']]
if P.get('collision_only'):
    names = []
if P.get('fill'):
    # 追加分だけを取り込むときは、既存の家や材質の参照を保つ。
    names = [name for name in names if name.startswith('SM_Fill_')]
if P.get('materials', not P.get('fill') and not P.get('collision_only')):
    build_materials()
    runpy.run_path(os.path.join(os.path.dirname(__file__), 'build_kit_weather.py'))
result = {}
for name in names:
    fbx = os.path.join(KIT, 'fbx', name + '.fbx')
    if not os.path.exists(fbx):
        notes.append('FBX が無い: ' + name)
        continue
    opts = unreal.FbxImportUI()
    opts.set_editor_property('import_mesh', True)
    opts.set_editor_property('import_textures', False)
    opts.set_editor_property('import_materials', False)
    opts.set_editor_property('import_as_skeletal', False)
    opts.set_editor_property('automated_import_should_detect_type', False)
    sm = opts.get_editor_property('static_mesh_import_data')
    sm.set_editor_property('combine_meshes', True)
    sm.set_editor_property('generate_lightmap_u_vs', False)
    sm.set_editor_property('build_nanite', True)
    t = unreal.AssetImportTask()
    t.set_editor_property('filename', fbx)
    t.set_editor_property('destination_path', MESH_DEST)
    t.set_editor_property('destination_name', name)
    t.set_editor_property('replace_existing', True)
    t.set_editor_property('automated', True)
    t.set_editor_property('save', False)
    t.set_editor_property('options', opts)
    atools.import_asset_tasks([t])
    mesh = eal.load_asset('%s/%s' % (MESH_DEST, name))
    if mesh is None:
        notes.append('取り込み失敗: ' + name)
        continue
    materials = list(mesh.get_editor_property('static_materials'))
    slots = [str(s.get_editor_property('material_slot_name')) for s in materials]
    for si, slot in enumerate(slots):
        mi = eal.load_asset('%s/MI_Kit_%s' % (MAT_DEST, slot))
        if mi is None:
            notes.append('MI 無し: %s / %s' % (name, slot))
        else:
            materials[si].set_editor_property('material_interface', mi)
    # 5.9 は差し替えるたびに距離場を作り直すので、全スロットをまとめて渡す。
    mesh.set_editor_property('static_materials', materials)
    if name in AS_SEEN:
        solid_as_seen(mesh)
    eal.save_loaded_asset(mesh)
    b = mesh.get_bounds()
    result[name] = {'size_cm': [round(b.box_extent.x * 2), round(b.box_extent.y * 2), round(b.box_extent.z * 2)],
                    'origin_cm': [round(b.origin.x), round(b.origin.y), round(b.origin.z)], 'slots': slots}
if P.get('collision_only'):
    result = refresh_collision()
eal.save_directory('/Game/Zanka/Materials/Kit', only_if_is_dirty=True, recursive=True)
RESULT = {'kit': result, 'notes': notes}
