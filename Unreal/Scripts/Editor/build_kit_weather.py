"""import_kit の後で単独再実行可。配置・メッシュ・既存の質感を保って親材質に風化を加える。"""
import hashlib
import json
from pathlib import Path
import runpy
import struct

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
GEN = ROOT / 'Generated/kamakura-escape'
LAND = json.loads((GEN / 'scene.json').read_text(encoding='utf-8'))['world']['landscape']
KIT = '/Game/Zanka/Materials/Kit/'
TAG = 'Kit weather'
mel = u.MaterialEditingLibrary
eal = u.EditorAssetLibrary
MP = u.MaterialProperty


def ground_texture():
    # 斜面では配置原点と接地が数 m 違う。既存の標高を上位・下位バイトで保持し、線形補間後に復元。
    n = LAND['size']
    raw = (GEN / 'height_r16.raw').read_bytes()
    if len(raw) != 2*n*n or (LAND['column'], LAND['row']) != ('north', 'east'):
        raise ValueError('Unexpected Landscape grid')
    digest = hashlib.sha256(raw).hexdigest()
    folder = '/Game/Zanka/Textures'
    src = ROOT / 'Generated/kamakura-escape/T_KitGround.tga'
    path = folder + '/' + src.stem
    tex = eal.load_asset(path) if eal.does_asset_exist(path) else None
    if tex and eal.get_metadata_tag(tex, 'HeightSHA256') == digest:
        return tex
    # TGA 24-bit BGR、左上が原点。非圧縮・線形。ミップで斜面の接地位置を動かさない。
    pixels = bytearray(3*n*n)
    pixels[1::3], pixels[2::3] = raw[::2], raw[1::2]
    src.write_bytes(struct.pack('<BBB9xHHBB', 0, 0, 2, n, n, 24, 32) + pixels)
    task = u.AssetImportTask()
    task.filename, task.destination_path = str(src), folder
    task.replace_existing = task.automated = True
    u.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    tex = eal.load_asset(path)
    if not tex or (tex.blueprint_get_size_x(), tex.blueprint_get_size_y()) != (n, n):
        raise RuntimeError(path)
    tex.set_editor_property('srgb', False)
    tex.set_editor_property('compression_settings', u.TextureCompressionSettings.TC_VECTOR_DISPLACEMENTMAP)
    tex.set_editor_property('mip_gen_settings', u.TextureMipGenSettings.TMGS_NO_MIPMAPS)
    for axis in ('address_x', 'address_y'):
        tex.set_editor_property(axis, u.TextureAddress.TA_CLAMP)
    eal.set_metadata_tag(tex, 'HeightSHA256', digest)
    if not eal.save_loaded_asset(tex):
        raise RuntimeError(path)
    return tex


def wire(src, dst, pin='', output=''):
    if not mel.connect_material_expressions(src, output, dst, pin):
        raise RuntimeError(dst.get_name() + '.' + pin)


def output(src, prop, pin=''):
    if not mel.connect_material_property(src, pin, prop):
        raise RuntimeError(str(prop))


class Graph:
    def __init__(self, name):
        self.m = eal.load_asset(KIT + name)
        # 5.8 では一括削除で旧ノードが残る。自分が加えた部分だけを逆順に外す。
        for e in reversed(list(mel.get_material_expressions(self.m))):
            if e.get_editor_property('desc') == TAG:
                mel.delete_material_expression(self.m, e)
        self.params = {str(e.get_editor_property('parameter_name')): e
                       for e in mel.get_material_expressions(self.m)
                       if isinstance(e, (u.MaterialExpressionVectorParameter,
                                         u.MaterialExpressionTextureSampleParameter2D))}

    def node(self, cls, x, y, **props):
        e = mel.create_material_expression(self.m, cls, x, y)
        e.set_editor_property('desc', TAG)
        for k, v in props.items():
            e.set_editor_property(k, v)
        return e

    def code(self, title, x, y, size, code, **inputs):
        pins = []
        for key in inputs:
            pin = u.CustomInput()
            pin.set_editor_property('input_name', key)
            pins.append(pin)
        e = self.node(u.MaterialExpressionCustom, x, y, inputs=pins, description=title, code=code,
                      output_type=getattr(u.CustomMaterialOutputType, 'CMOT_FLOAT%d' % size))
        for key, expr in inputs.items():
            wire(expr, e, key)
        return e

    def mask(self, src, x, y, channels):
        e = self.node(u.MaterialExpressionComponentMask, x, y,
                      **{c: c in channels for c in 'rgba'})
        wire(src, e)
        return e

    def finish(self):
        mel.recompile_material(self.m)
        if not eal.save_loaded_asset(self.m):
            raise RuntimeError(self.m.get_name())


def tiled(tex):
    g = Graph('M_Kit_Tiled')
    world = g.node(u.MaterialExpressionWorldPosition, -1590, 780)
    normal = g.node(u.MaterialExpressionVertexNormalWS, -1590, 980)
    rand = g.node(u.MaterialExpressionPerInstanceRandom, -1590, 1140)
    actor = g.node(u.MaterialExpressionActorPositionWS, -1590, 1290)
    profile = g.node(u.MaterialExpressionVectorParameter, -1590, 1460,
                     parameter_name='Weather', default_value=u.LinearColor(0, 0, 0, 1))
    # HISM は同じ Actor を共有。寺には位置から個体差を与える。X=北、夕日を受ける西側は乾く。
    org = LAND['origin_m']
    vertex = g.code('Ground UV, exposure and variation', -1260, 890, 4, f"""
float2 grid = (Pos.xy * .01 - float2({org['north']}, {org['east']})) / {LAND['spacing_m']};
float seed = frac(Rnd + dot(Pivot.xy, float2(.00713,.00479)) + .317);
float variation = .154*(seed-.5) + dot(N.xy, float2(.018,.014));
float shade = saturate(.24 + .69*N.x + .42*N.y + .30*N.z);
return float4((grid+.5)/{LAND['size']}.0, variation, shade);
""", Pos=world, N=normal, Rnd=rand, Pivot=actor)
    info = g.node(u.MaterialExpressionVertexInterpolator, -960, 920)
    wire(vertex, info)
    height = g.node(u.MaterialExpressionTextureSample, -550, 855, texture=tex,
                    sampler_type=u.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    wire(g.mask(info, -760, 820, 'rg'), height, 'UVs')
    # import_kit の二つの乗算のうち、タイル倍率でなく色の方を使う。
    color, = [e for e in mel.get_material_expressions(g.m)
              if isinstance(e, u.MaterialExpressionMultiply) and
              g.params['BaseColor'] in mel.get_inputs_for_material_expression(g.m, e)]
    # Weather.r は木材、g は屋根、b は溝の多い材の補正。谷は屋根の AO が低い溝で近似。
    weather = g.code('Rain, bleaching and damp joints', -90, 480, 4, f"""
float3 p = Pos*.01;
float h = p.z - (dot(Ground.rg, float2(510.,1.9921875)) - 256. + {org['up']});
float hollow = 1.-Packed.r;
float grain = hollow + .45*(Packed.g-.65);
float a = sin(dot(p,float3(2.83,-1.62,2.1)));
float b = sin(dot(p,float3(-3.1,-4.71,1.32))+1.7*a);
float c = sin(dot(p,float3(8.7,-6.5,10.3))+2.4*b);
float patch = .48*a + .34*b + .18*c - .32*grain;
float drip = sin(dot(p.xy,float2(21.7,33.4))+1.4*b+3.*grain);
drip *= sin(dot(p.xy,float2(53.1,-42.8))+1.2*a+.7*c);
float wet = saturate(.97-h*.86 + patch*.34 + grain*.55 - drip*.065);
float wear = patch*.23 + Wood.r*(.065*drip-.12);
float grey = saturate(.31*wet + Wood.r*(.27+.25*patch));
float3 faded = lerp(Albedo, dot(Albedo,float3(.27,.62,.11)), grey);
float valley = Wood.g*saturate(hollow*2.1-.27);
float moss = saturate((max(wet,valley)*Info.w + patch*.55 + grain*.42 - 1.04 - Wood.b)*3.);
float3 gain = 1. + Info.z*float3(1.14,1.,.76) + wear - wet*.48;
gain += moss*float3(-.14,.025,-.13);
return float4(faded*max(gain,.21), saturate(Packed.g+.09*wet));
""", Pos=world, Ground=height, Packed=g.params['ARM'], Albedo=color, Info=info, Wood=profile)
    output(g.mask(weather, 200, 390, 'rgb'), MP.MP_BASE_COLOR)
    output(g.mask(weather, 200, 620, 'a'), MP.MP_ROUGHNESS)
    g.finish()


def shoji():
    g = Graph('M_Kit_Const')
    uv = g.node(u.MaterialExpressionTextureCoordinate, -1220, 560)
    paper = g.node(u.MaterialExpressionScalarParameter, -1220, 760,
                   parameter_name='Paper', default_value=0.)
    # UV0 は 2 m 単位。既存の太い縦桟の奥に細い組子を加え、遠方は面積平均へ戻す。
    factor = g.code('Paper and kumiko', -915, 540, 1, """
float2 cell = Coord*float2(10.,8.);
float2 w = max(fwidth(cell),.001);
float2 d = abs(frac(cell+.5)-.5);
float2 bar = saturate((.028-d)/w+.5);
bar = lerp(bar,.056,saturate((w-.09)*4.));
float grid = (1.-.38*bar.x)*(1.-.53*bar.y);
float paper = 1.+.15*sin(dot(Coord,float2(8.2,13.6))+sin(Coord.x*21.))*cos(Coord.y*10.);
return lerp(1.,paper*grid/((1.-.38*.056)*(1.-.53*.056)),Enabled);
""", Coord=uv, Enabled=paper)
    # 現行の発光は 0。発光パラメータを変えず、反射色にも同じ陰影を掛ける。
    for i, (key, prop) in enumerate((('Color', MP.MP_BASE_COLOR), ('Emissive', MP.MP_EMISSIVE_COLOR))):
        mul = g.node(u.MaterialExpressionMultiply, -260, 480+i*190)
        wire(g.params[key], mul, 'A')
        wire(factor, mul, 'B')
        output(mul, prop)
    g.finish()


tiled(ground_texture())
shoji()
for slot in ('timber', 'planks', 'roof_board', 'roof_tile', 'thatch', 'reed', 'shoji'):
    mi = eal.load_asset(KIT + 'MI_Kit_' + slot)
    if slot == 'shoji':
        mel.set_material_instance_scalar_parameter_value(mi, 'Paper', 1.)
    else:
        wood = float(slot in ('timber', 'planks', 'roof_board'))
        roof = float(slot not in ('timber', 'planks'))
        bias = {'thatch': .24, 'roof_board': .08}.get(slot, 0.)
        mel.set_material_instance_vector_parameter_value(mi, 'Weather', u.LinearColor(wood, roof, bias, 1))
    mel.update_material_instance(mi)
    # 5.8.3 では設定済みでも setter が False を返す。更新後の実値で確かめる。
    if slot == 'shoji':
        ok = mel.get_material_instance_scalar_parameter_value(mi, 'Paper') == 1.
    else:
        value = mel.get_material_instance_vector_parameter_value(mi, 'Weather')
        ok = (value.r, value.g) == (wood, roof) and abs(value.b-bias) < 1.e-5
    if not ok or not eal.save_loaded_asset(mi, only_if_is_dirty=False):
        raise RuntimeError(slot)
RESULT = {name: mel.get_statistics(eal.load_asset(KIT + name)).to_dict()
          for name in ('M_Kit_Tiled', 'M_Kit_Const')}
switch = runpy.run_path(str(ROOT/'Scripts/Editor/build_map_switch.py'))
switch['install'](switch['KIT'])
