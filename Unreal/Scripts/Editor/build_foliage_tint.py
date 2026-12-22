"""M_PH_FoliageT の草だけに株ごとの明暗・色差を加える。
params: plant_tint, plant_bright, variation（RGB の振幅）。木の MI は tree_tint / tree_bright 指定時だけ更新。
"""
import hashlib
import json
from pathlib import Path
import runpy

import unreal

ROOT = Path(unreal.Paths.project_dir()).resolve().parent
P = json.loads((ROOT / 'Evidence/params.json').read_text(encoding='utf-8'))
mel = unreal.MaterialEditingLibrary
eal = unreal.EditorAssetLibrary
DEST = '/Game/Zanka/Materials'
NAME = 'M_PH_FoliageT'
full = DEST + '/' + NAME
m = (eal.load_asset(full) if eal.does_asset_exist(full) else
     unreal.AssetToolsHelpers.get_asset_tools().create_asset(NAME, DEST, unreal.Material, unreal.MaterialFactoryNew()))


def node(cls, x, y, **props):
    expr = mel.create_material_expression(m, cls, x, y)
    for key, value in props.items():
        expr.set_editor_property(key, value)
    return expr


def wire(source, dest, pin, output=''):
    if not mel.connect_material_expressions(source, output, dest, pin):
        raise RuntimeError('接続失敗 ' + pin)


def own_texture(source, dest, **props):
    """自分で作った絵を取り込む。元の絵が同じなら何もしない。"""
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    path = dest + '/' + source.stem
    tex = eal.load_asset(path) if eal.does_asset_exist(path) else None
    if tex and eal.get_metadata_tag(tex, 'PlantMaskSHA256') == digest:
        return tex
    task = unreal.AssetImportTask()
    task.filename = str(source)
    task.destination_path = dest
    task.destination_name = source.stem
    task.automated = True
    task.replace_existing = True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    tex = eal.load_asset(path)
    for key, value in props.items():
        tex.set_editor_property(key, value)
    eal.set_metadata_tag(tex, 'PlantMaskSHA256', digest)
    eal.save_loaded_asset(tex)
    return tex


def clearance_texture():
    clamp = unreal.TextureAddress.TA_CLAMP
    return own_texture(ROOT / 'Assets/Procedural/T_PlantClearance.png', '/Game/Zanka/Textures', srgb=False,
                       compression_settings=unreal.TextureCompressionSettings.TC_GRAYSCALE,
                       mip_gen_settings=unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS, address_x=clamp, address_y=clamp)


def cut_textures(plant):
    """切り抜きの絵が無い草の代わり（Tools/cut_leaves.py が作る）。"""
    source = ROOT / 'Assets/Procedural/Leaves'
    dest = '/Game/Zanka/Textures/Leaves'
    world = unreal.TextureGroup.TEXTUREGROUP_WORLD
    # 細い葉は縮小すると切り抜きのしきい値を割って消える。縮小した絵でも葉の広さを保つ。
    return dict(BaseColor=own_texture(source / ('T_%s_cut_diff.png' % plant), dest, srgb=True, lod_group=world),
                Alpha=own_texture(source / ('T_%s_cut_alpha.png' % plant), dest, srgb=False, lod_group=world,
                                  compression_settings=unreal.TextureCompressionSettings.TC_GRAYSCALE,
                                  do_scale_mips_for_alpha_coverage=True,
                                  alpha_coverage_thresholds=unreal.Vector4(.3333, 0., 0., 0.)))


def build_master(clearance):
    # 空の既定テクスチャは法線・白黒の検査に落ちる。既存 MI の実テクスチャを流用する。
    ref = eal.load_asset(DEST + '/MI/MI_grass_medium_01_grass_medium_01')
    textures = {key: mel.get_material_instance_texture_parameter_value(ref, key)
                for key in ('BaseColor', 'Normal', 'Rough', 'Alpha')}
    if not all(textures.values()):
        raise RuntimeError('既定の質感が不足')
    for expr in reversed(list(mel.get_material_expressions(m))):
        mel.delete_material_expression(m, expr)
    if mel.get_num_material_expressions(m):
        raise RuntimeError('旧ノードが残っている')
    S = unreal.MaterialSamplerType

    def sample(key, y, sampler):
        return node(unreal.MaterialExpressionTextureSampleParameter2D, -1350, y,
                    parameter_name=key, texture=textures[key], sampler_type=sampler)

    def vector(key, y, value):
        return node(unreal.MaterialExpressionVectorParameter, -1350, y,
                    parameter_name=key, default_value=unreal.LinearColor(value, value, value, 1))

    def scalar(key, y, value):
        return node(unreal.MaterialExpressionScalarParameter, -1040, y, parameter_name=key, default_value=value)

    def mul(a, b, x, y, output=''):
        result = node(unreal.MaterialExpressionMultiply, x, y)
        wire(a, result, 'A', output)
        wire(b, result, 'B')
        return result

    color = sample('BaseColor', -400, S.SAMPLERTYPE_COLOR)
    normal = sample('Normal', -80, S.SAMPLERTYPE_NORMAL)
    rough = sample('Rough', 230, S.SAMPLERTYPE_LINEAR_GRAYSCALE)
    alpha = sample('Alpha', 540, S.SAMPLERTYPE_LINEAR_GRAYSCALE)
    tinted = mul(color, vector('Tint', -620, 1), -1010, -380, 'RGB')
    base = mul(tinted, scalar('Brightness', -550, 1.), -800, -380)
    # base × (1 + (2r - 1) × RGB振幅)。木などは既定の振幅ゼロ。
    rand = node(unreal.MaterialExpressionPerInstanceRandom, -1330, -1080)
    double = node(unreal.MaterialExpressionMultiply, -1100, -1080, const_b=2.)
    wire(rand, double, 'A')
    signed = node(unreal.MaterialExpressionSubtract, -930, -1080, const_b=1.)
    wire(double, signed, 'A')
    delta = mul(signed, vector('InstanceVariation', -880, 0), -740, -890)
    gain = node(unreal.MaterialExpressionAdd, -540, -890, const_b=1.)
    wire(delta, gain, 'A')
    varied = mul(base, gain, -300, -400)
    # 形が葉の輪郭どおりに切られた草のための逃げ道。いまの草はすべて切り抜きの絵を使うので 0。
    mask = node(unreal.MaterialExpressionMax, -560, 540)
    wire(alpha, mask, 'A', 'R')
    wire(scalar('SolidLeaf', 810, 0.), mask, 'B')
    # Landscape Grass が階段の下にも生えるため、草の MI だけで踏面と壁を抜く。
    # scatter_plants.write_footprints と同じ北・東の範囲。木は静的スイッチで分岐を除去。
    world = node(unreal.MaterialExpressionWorldPosition, -1400, 1070)
    xy = node(unreal.MaterialExpressionComponentMask, -1190, 1070, r=True, g=True, b=False, a=False)
    wire(world, xy, '')
    offset = node(unreal.MaterialExpressionConstant2Vector, -1190, 1250, r=5000., g=19200.)
    local = node(unreal.MaterialExpressionAdd, -990, 1070)
    wire(xy, local, 'A')
    wire(offset, local, 'B')
    uv = node(unreal.MaterialExpressionMultiply, -810, 1070, const_b=1./25600.)
    wire(local, uv, 'A')
    allowed = node(unreal.MaterialExpressionTextureSample, -620, 1070,
                   texture=clearance, sampler_type=S.SAMPLERTYPE_LINEAR_GRAYSCALE)
    wire(uv, allowed, 'UVs')
    clipped = mul(allowed, mask, -320, 820, 'R')
    switch = node(unreal.MaterialExpressionStaticSwitchParameter, -140, 560,
                  parameter_name='PlantClearance', default_value=False)
    wire(clipped, switch, 'True')
    wire(mask, switch, 'False')
    prop = unreal.MaterialProperty
    m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED)
    m.set_editor_property('two_sided', True)
    m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    for expr, output, target in [(varied, '', prop.MP_BASE_COLOR), (varied, '', prop.MP_SUBSURFACE_COLOR),
                                 (normal, 'RGB', prop.MP_NORMAL), (rough, 'R', prop.MP_ROUGHNESS),
                                 (switch, '', prop.MP_OPACITY_MASK)]:
        if not mel.connect_material_property(expr, output, target):
            raise RuntimeError(str(target))
    mel.recompile_material(m)
    eal.save_loaded_asset(m)


clearance = clearance_texture()
if 'PlantClearance' not in map(str, mel.get_static_switch_parameter_names(m)):
    build_master(clearance)

done = []
for path in eal.list_assets(DEST + '/MI', recursive=False, include_folder=False):
    mi = eal.load_asset(path.split('.')[0])
    if not isinstance(mi, unreal.MaterialInstanceConstant):
        continue
    nm = mi.get_name()
    cut = nm.startswith('MI_grass_bermuda_01_')
    parent = mi.get_editor_property('parent')
    if not cut and (parent is None or parent.get_name() not in ('M_PH_Foliage', NAME)):
        continue
    is_plant = nm.startswith(('MI_grass_', 'MI_fern_', 'MI_shrub_04_', 'MI_weed_plant_', 'MI_nettle_plant_'))
    if is_plant:
        tint, bright = P.get('plant_tint', [.74, 1.12, .50]), P.get('plant_bright', 1.75)
        variation = P.get('variation', [.12, .08, .10])
    elif 'tree_tint' in P or 'tree_bright' in P:
        tint, bright = P.get('tree_tint', [.82, 1.18, .62]), P.get('tree_bright', 1.35)
        variation = [0., 0., 0.]
    else:
        continue
    mi.set_editor_property('parent', m)
    mel.set_material_instance_static_switch_parameter_value(mi, 'PlantClearance', is_plant)
    for key, rgb in [('Tint', tint), ('InstanceVariation', variation)]:
        mel.set_material_instance_vector_parameter_value(mi, key, unreal.LinearColor(*rgb, 1.))
        actual = mel.get_material_instance_vector_parameter_value(mi, key)
        if max(abs(a-b) for a, b in zip((actual.r, actual.g, actual.b), rgb)) > 1.e-5:
            raise RuntimeError(nm + ' ' + key)
    for key, value in [('Brightness', bright), ('SolidLeaf', 0.)]:
        mel.set_material_instance_scalar_parameter_value(mi, key, float(value))
        if abs(mel.get_material_instance_scalar_parameter_value(mi, key) - value) > 1.e-5:
            raise RuntimeError(nm + ' ' + key)
    for key, tex in (cut_textures('grass_bermuda_01') if cut else {}).items():
        mel.set_material_instance_texture_parameter_value(mi, key, tex)
        if mel.get_material_instance_texture_parameter_value(mi, key) != tex:
            raise RuntimeError(nm + ' ' + key)
    mel.update_material_instance(mi)
    eal.save_loaded_asset(mi)
    done.append(nm)
RESULT = {'done': done, 'ps_instr': mel.get_statistics(m).num_pixel_shader_instructions}
switch = runpy.run_path(str(ROOT/'Scripts/Editor/build_map_switch.py'))
switch['install'](switch['FOLIAGE'])
