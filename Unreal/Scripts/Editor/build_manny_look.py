"""標準の体（Manny）に着せる布の材質を作る。体の資産そのものは変えない（材質の差し替えは遊びの設定 ini で行う）。
材質 M_MannyCloth は、骨で動く前の頂点の位置（体の座標・cm。立ち姿は腕を斜め下へ開いた形）で領域を分ける:
  頭（HeadFromZ より上）／上半身（WaistZ より上）と腕（体の中心から ArmOutX より外）／帯（ObiLowZ〜ObiHighZ の胴）／下半身／足先（FeetBelowZ より下）／手（HandOutX より外）。
布の織り目は Poly Haven の rough_linen（CC0）。色は領域ごとの色を掛ける（元の青は白黒にしてから使う）。
出力: /Game/Zanka/Characters/Manny/M_MannyCloth と、色違いのインスタンス（LOOKS）。params.json: {"force": true} で作り直す。
ue_py.sh か命令箱で流す。"""
import json
import os

import unreal

eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
_pp = os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json')
P = json.load(open(_pp, encoding='utf-8')) if os.path.exists(_pp) else {}
DIR = '/Game/Zanka/Characters/Manny'
TEX = '/Game/Zanka/Textures/PH/rough_linen/T_rough_linen_'
MP = unreal.MaterialProperty
# 色は線形。Upper=小袖、Lower=袴、Obi=帯、Head=頭巾、Feet=足袋、Hand=手。体の 2 つの材質の枠には同じものを入れる。
LOOKS = {
    # 帯と袴を明るくすると、夕日の下で「素足に下着」に見える（2026-12-22 の通し画）。帯は濃い茶、袴と足袋は濃い色にする。
    # 手は肌の実際の明るさ（0.28）にすると、暗い布に合わせた露出で白く飛ぶ。布との比で決める。
    'MI_Manny_Ronin': {'Upper': (0.020, 0.034, 0.070), 'Lower': (0.014, 0.017, 0.026), 'Obi': (0.040, 0.016, 0.010), 'Head': (0.012, 0.013, 0.016),
                       'Feet': (0.012, 0.013, 0.017), 'Hand': (0.170, 0.100, 0.066)},
    'MI_Manny_Foe': {'Upper': (0.060, 0.016, 0.012), 'Lower': (0.014, 0.013, 0.013), 'Obi': (0.020, 0.018, 0.016), 'Head': (0.012, 0.011, 0.011),
                     'Feet': (0.030, 0.026, 0.022), 'Hand': (0.180, 0.112, 0.076)},
}


def node(mat, cls, **props):
    n = mel.create_material_expression(mat, cls, 0, 0)
    for k, v in props.items():
        n.set_editor_property(k, v)
    return n


def link(a, out, b, pin):
    if not mel.connect_material_expressions(a, out, b, pin):
        raise RuntimeError('つなげない: %s.%s -> %s.%s' % (a.get_name(), out, b.get_name(), pin))


def scalar(mat, name, value):
    return node(mat, unreal.MaterialExpressionScalarParameter, parameter_name=name, default_value=value)


def color(mat, name, rgb):
    return node(mat, unreal.MaterialExpressionVectorParameter, parameter_name=name, default_value=unreal.LinearColor(rgb[0], rgb[1], rgb[2], 1.0))


def pick(mat, a, b, hi, lo):
    """a > b なら hi、そうでなければ lo。"""
    n = node(mat, unreal.MaterialExpressionIf)
    link(a, '', n, 'A')
    link(b, '', n, 'B')
    link(hi, '', n, 'A > B')
    link(lo, '', n, 'A == B')
    link(lo, '', n, 'A < B')
    return n


def build_master():
    path = DIR + '/M_MannyCloth'
    if eal.does_asset_exist(path):
        if not P.get('force'):
            return eal.load_asset(path), 'kept'
        mat = eal.load_asset(path)
        mel.delete_all_material_expressions(mat)
    else:
        mat = atools.create_asset('M_MannyCloth', DIR, unreal.Material, unreal.MaterialFactoryNew())
    uv = node(mat, unreal.MaterialExpressionTextureCoordinate)
    tile = scalar(mat, 'Tiling', 9.0)
    uvs = node(mat, unreal.MaterialExpressionMultiply)
    link(uv, '', uvs, 'A')
    link(tile, '', uvs, 'B')
    tex = {}
    ST, TC = unreal.MaterialSamplerType, unreal.TextureCompressionSettings
    for key in ('D', 'N', 'ARM'):
        t = eal.load_asset(TEX + key)
        if t is None:
            raise RuntimeError('布の質感が無い: ' + TEX + key)
        comp = t.get_editor_property('compression_settings')      # 読み方は質感の設定に合わせる（合わないと材質が既定の市松模様になる）
        sampler = (ST.SAMPLERTYPE_NORMAL if comp == TC.TC_NORMALMAP else ST.SAMPLERTYPE_MASKS if comp == TC.TC_MASKS
                   else ST.SAMPLERTYPE_COLOR if t.get_editor_property('srgb') else ST.SAMPLERTYPE_LINEAR_COLOR)
        tex[key] = node(mat, unreal.MaterialExpressionTextureSample, texture=t, sampler_type=sampler)
        link(uvs, '', tex[key], 'UVs')
    grey = node(mat, unreal.MaterialExpressionDesaturation)
    link(tex['D'], 'RGB', grey, '')
    one = node(mat, unreal.MaterialExpressionConstant, r=1.0)
    link(one, '', grey, 'Fraction')
    # 領域: 骨で動く前の位置で分ける
    # 骨で動く前の位置は頂点の段でしか読めないので、画素の段へ渡す節（VertexInterpolator）を挟む。
    raw = node(mat, unreal.MaterialExpressionPreSkinnedPosition)
    pos = node(mat, unreal.MaterialExpressionVertexInterpolator)
    link(raw, '', pos, '')
    z = node(mat, unreal.MaterialExpressionComponentMask, r=False, g=False, b=True, a=False)
    link(pos, '', z, '')
    x = node(mat, unreal.MaterialExpressionComponentMask, r=True, g=False, b=False, a=False)
    link(pos, '', x, '')
    ax = node(mat, unreal.MaterialExpressionAbs)
    link(x, '', ax, '')
    upper, lower, obi, head, feet, hand = (color(mat, n, c) for n, c in (
        ('Upper', (0.020, 0.034, 0.070)), ('Lower', (0.014, 0.017, 0.026)), ('Obi', (0.040, 0.016, 0.010)), ('Head', (0.012, 0.013, 0.016)),
        ('Feet', (0.012, 0.013, 0.017)), ('Hand', (0.170, 0.100, 0.066))))
    arm_out = scalar(mat, 'ArmOutX', 24.0)
    tint = pick(mat, z, scalar(mat, 'WaistZ', 98.0), upper, lower)
    # 帯: 胴（腕より内側）の、腰の高さの帯。
    band = pick(mat, z, scalar(mat, 'ObiLowZ', 96.0), pick(mat, scalar(mat, 'ObiHighZ', 105.0), z, obi, tint), tint)
    tint = pick(mat, arm_out, ax, band, tint)
    # 腕: 体の中心から外で、膝より上（立ち姿の脚は内側にある）。
    tint = pick(mat, ax, arm_out, pick(mat, z, scalar(mat, 'ArmAboveZ', 70.0), upper, tint), tint)
    tint = pick(mat, ax, scalar(mat, 'HandOutX', 45.0), hand, tint)
    tint = pick(mat, scalar(mat, 'FeetBelowZ', 9.0), z, feet, tint)
    tint = pick(mat, z, scalar(mat, 'HeadFromZ', 151.0), head, tint)
    lit = node(mat, unreal.MaterialExpressionMultiply)
    link(grey, '', lit, 'A')
    link(scalar(mat, 'Brightness', 2.6), '', lit, 'B')
    col = node(mat, unreal.MaterialExpressionMultiply)
    link(lit, '', col, 'A')
    link(tint, '', col, 'B')
    rough = node(mat, unreal.MaterialExpressionLinearInterpolate)
    link(tex['ARM'], 'G', rough, 'A')
    link(one, '', rough, 'B')
    link(scalar(mat, 'RoughnessLift', 0.55), '', rough, 'Alpha')
    flat = node(mat, unreal.MaterialExpressionLinearInterpolate)
    up = node(mat, unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(0, 0, 1, 0))
    link(up, '', flat, 'A')
    link(tex['N'], 'RGB', flat, 'B')
    link(scalar(mat, 'NormalStrength', 0.8), '', flat, 'Alpha')
    # 布のふくらみ: 体にぴったりのままだと全身タイツに見える。骨で動く前の位置で袴と袖の範囲を決め、面の向きへ数 cm 押し出す。
    # 袴は裾（すね）でいちばん広く、腰へ向けて細くする。腰の段差が、小袖の上に袴を締めた線になる。頭・手・足先は押し出さない。
    def const(v):
        return node(mat, unreal.MaterialExpressionConstant, r=float(v))

    def op(cls, a_node, b_node):
        n = node(mat, cls)
        link(a_node, '', n, 'A')
        link(b_node, '', n, 'B')
        return n

    def ramp(value, lo, hi):
        n = node(mat, unreal.MaterialExpressionSaturate)
        link(op(unreal.MaterialExpressionDivide, op(unreal.MaterialExpressionSubtract, value, const(lo)), const(hi - lo)), '', n, '')
        return n

    def inv(value):
        n = node(mat, unreal.MaterialExpressionOneMinus)
        link(value, '', n, '')
        return n

    mul, vmax = unreal.MaterialExpressionMultiply, unreal.MaterialExpressionMax
    vz = node(mat, unreal.MaterialExpressionComponentMask, r=False, g=False, b=True, a=False)
    link(raw, '', vz, '')
    vx0 = node(mat, unreal.MaterialExpressionComponentMask, r=True, g=False, b=False, a=False)
    link(raw, '', vx0, '')
    vx = node(mat, unreal.MaterialExpressionAbs)
    link(vx0, '', vx, '')
    lower_w = op(mul, op(mul, ramp(vz, 12.0, 26.0), inv(op(mul, ramp(vz, 45.0, 100.0), const(0.5)))), inv(ramp(vz, 97.0, 99.0)))
    no_hand = inv(ramp(vx, 40.0, 46.0))
    torso_w = op(mul, ramp(vz, 99.0, 106.0), inv(ramp(vz, 144.0, 151.0)))
    sleeve_w = op(mul, ramp(vx, 22.0, 28.0), ramp(vz, 70.0, 76.0))
    upper_w = op(mul, op(vmax, torso_w, sleeve_w), no_hand)
    amount = node(mat, unreal.MaterialExpressionAdd)
    link(op(mul, lower_w, scalar(mat, 'PuffLowerCm', 4.5)), '', amount, 'A')
    link(op(mul, upper_w, scalar(mat, 'PuffUpperCm', 1.6)), '', amount, 'B')
    push = op(mul, node(mat, unreal.MaterialExpressionVertexNormalWS), amount)
    if not mel.connect_material_property(push, '', MP.MP_WORLD_POSITION_OFFSET):
        raise RuntimeError('材質の出力へつなげない: ふくらみ')
    # 当たりの合図: 遊びの側が Flash を 0→1→0 と動かして、体を一瞬光らせる。
    glow = node(mat, unreal.MaterialExpressionMultiply)
    link(color(mat, 'FlashColor', (1.0, 0.28, 0.10)), '', glow, 'A')
    link(scalar(mat, 'Flash', 0.0), '', glow, 'B')
    if not mel.connect_material_property(glow, '', MP.MP_EMISSIVE_COLOR):
        raise RuntimeError('材質の出力へつなげない: 発光')
    for n, out, prop in ((col, '', MP.MP_BASE_COLOR), (rough, '', MP.MP_ROUGHNESS), (flat, '', MP.MP_NORMAL),
                         (tex['ARM'], 'R', MP.MP_AMBIENT_OCCLUSION), (scalar(mat, 'Specular', 0.25), '', MP.MP_SPECULAR)):
        if not mel.connect_material_property(n, out, prop):
            raise RuntimeError('材質の出力へつなげない: %s' % prop)
    mel.set_material_usage(mat, unreal.MaterialUsage.MATUSAGE_SKELETAL_MESH)      # 骨つきの体に使う印（無いと既定の市松模様になる）
    mel.layout_material_expressions(mat)
    mel.recompile_material(mat)
    eal.save_loaded_asset(mat, False)
    return mat, 'built'


def build_instance(name, colors, master):
    path = '%s/%s' % (DIR, name)
    mi = eal.load_asset(path) if eal.does_asset_exist(path) else atools.create_asset(name, DIR, unreal.MaterialInstanceConstant,
                                                                                    unreal.MaterialInstanceConstantFactoryNew())
    mel.set_material_instance_parent(mi, master)
    for k, c in colors.items():
        mel.set_material_instance_vector_parameter_value(mi, k, unreal.LinearColor(c[0], c[1], c[2], 1.0))
    mel.update_material_instance(mi)
    eal.save_loaded_asset(mi, False)
    return path


master, state = build_master()
RESULT = {'master': state, 'instances': [build_instance(n, c, master) for n, c in LOOKS.items()]}
print('ZANKA_PY_DONE', RESULT)
