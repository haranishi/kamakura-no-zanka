"""地形の材質 M_Landscape_Zanka を作る。8 層（sand wet grass forest soil rock gravel riverbed）を重みで混ぜ、
ground_color.png を大きな色むらとして重ねる。質感は Poly Haven（CC0）。何度でも作り直せる。"""
import os
import unreal

mel = unreal.MaterialEditingLibrary
eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
PATH_DIR, NAME = '/Game/Zanka/Materials', 'M_Landscape_Zanka'
SCENE_DIR = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..', 'Generated', 'kamakura-escape'))
notes = []

# 層名 → (質感 id, 1 枚の長さ m)。層名は書き出したマスクの名前と同じにする
LAYERS = [
    # 層名, 質感 id, 1 枚の長さ m, 色の掛け率（Poly Haven の草は枯れ色なので、鎌倉の夕方の緑に寄せる）
    ('grass', 'leafy_grass', 3.0, (0.60, 0.98, 0.40)),
    ('forest', 'forest_ground_04', 4.0, (0.62, 0.92, 0.52)),
    ('soil', 'rocky_trail', 2.8, (0.66, 0.59, 0.39)),
    ('wet', 'brown_mud_leaves_01', 4.0, (0.80, 0.90, 0.70)),
    ('gravel', 'stony_dirt_path', 4.0, (1.0, 1.0, 1.0)),
    ('sand', 'coast_sand_01', 6.0, (0.92, 0.88, 0.84)),
    ('riverbed', 'rocky_terrain_02', 5.0, (0.85, 0.95, 0.75)),
    ('rock', 'rock_face', 6.0, (0.85, 0.85, 0.90)),
]

# AO の平均の違いで境界全体が片側へ寄らないようにする（元の ARM の R、8 bit）。
AO_MEAN = dict(grass=189, forest=220, soil=160, wet=198, gravel=227, sand=240, riverbed=245, rock=247)

# 材質を編集する前に全層分を確認する。未設定のままコンパイルすると市松になる。
textures = {}
for lname, tid, _, _ in LAYERS:
    for kind in ('D', 'N', 'ARM'):
        path = '/Game/Zanka/Textures/PH/%s/T_%s_%s' % (tid, tid, kind)
        textures[lname, kind] = eal.load_asset(path)
        if textures[lname, kind] is None:
            raise RuntimeError('Missing texture: ' + path)
for kind in ('D', 'N'):
    path = '/Game/Zanka/Textures/PH/leaves_forest_ground/T_leaves_forest_ground_' + kind
    textures['litter', kind] = eal.load_asset(path)
    if not textures['litter', kind]:
        raise RuntimeError('Missing texture: ' + path)

# 大きな色むらの画像（左上が南西、右へ北、下へ東）を取り込む
macro_path = '/Game/Zanka/Textures/T_Zanka_GroundColor'
src = os.path.join(SCENE_DIR, 'ground_color.png')
if not eal.does_asset_exist(macro_path) and os.path.exists(src):
    t = unreal.AssetImportTask()
    t.set_editor_property('filename', src)
    t.set_editor_property('destination_path', '/Game/Zanka/Textures')
    t.set_editor_property('destination_name', 'T_Zanka_GroundColor')
    t.set_editor_property('replace_existing', True)
    t.set_editor_property('automated', True)
    t.set_editor_property('save', False)
    atools.import_asset_tasks([t])
    macro_tex = eal.load_asset(macro_path)
    if macro_tex:
        macro_tex.set_editor_property('srgb', True)
        macro_tex.set_editor_property('address_x', unreal.TextureAddress.TA_CLAMP)
        macro_tex.set_editor_property('address_y', unreal.TextureAddress.TA_CLAMP)
        if not eal.save_loaded_asset(macro_tex):
            raise RuntimeError('Could not save ' + macro_path)
macro_tex = eal.load_asset(macro_path)
if not macro_tex:
    raise RuntimeError('Missing ground_color.png')

full = '%s/%s' % (PATH_DIR, NAME)
if eal.does_asset_exist(full):
    mat = eal.load_asset(full)
    # 5.8.3 では delete_all_material_expressions が旧ノードを一つおきに残した。
    # 材質本体と Landscape の参照を保ち、削除前の一覧を末尾からたどる。
    for expr in reversed(list(mel.get_material_expressions(mat))):
        mel.delete_material_expression(mat, expr)
    if mel.get_num_material_expressions(mat):
        raise RuntimeError('Previous material nodes remain')
else:
    mat = atools.create_asset(NAME, PATH_DIR, unreal.Material, unreal.MaterialFactoryNew())


def node(cls, x=0, y=0):
    return mel.create_material_expression(mat, cls, x, y)


def link(a, b, pin, out=''):
    if not mel.connect_material_expressions(a, out, b, pin):
        raise RuntimeError('Cannot connect ' + b.get_name() + '.' + pin)


def custom(title, code, channels, **inputs):
    n = node(unreal.MaterialExpressionCustom)
    n.set_editor_property('description', title)
    n.set_editor_property('code', code)
    n.set_editor_property('output_type', getattr(unreal.CustomMaterialOutputType, 'CMOT_FLOAT%d' % channels))
    pins = []
    for name in inputs:
        pin = unreal.CustomInput()
        pin.set_editor_property('input_name', name)
        pins.append(pin)
    n.set_editor_property('inputs', pins)
    for name, value in inputs.items():
        link(value, n, name)
    return n


def mask(value, channels):
    n = node(unreal.MaterialExpressionComponentMask)
    for key in 'rgba':
        n.set_editor_property(key, key in channels)
    link(value, n, '')
    return n


def mul(a, b):
    n = node(unreal.MaterialExpressionMultiply)
    link(a, n, 'A')
    if isinstance(b, float):
        n.set_editor_property('const_b', b)
    else:
        link(b, n, 'B')
    return n


def sample(tex, kind, uv):
    n = node(unreal.MaterialExpressionTextureSample)
    n.set_editor_property('texture', tex)
    n.set_editor_property('sampler_source', unreal.SamplerSourceMode.SSM_WRAP_WORLD_GROUP_SETTINGS)
    n.set_editor_property('sampler_type', {'D': unreal.MaterialSamplerType.SAMPLERTYPE_COLOR,
                                           'N': unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL,
                                           'ARM': unreal.MaterialSamplerType.SAMPLERTYPE_MASKS}[kind])
    link(uv, n, 'UVs')
    return n


# 約 50・29・22 m 周期の波を重ねる。UV のゆがみは全層で共有し、地図と草の位置は動かさない。
xy = mask(node(unreal.MaterialExpressionWorldPosition), 'rg')
field = custom('Ground variation (metres)', """
float2 p = PosCm * 0.01;
float3 broad = sin(p.x * float3(0.116, -0.17, 0.083) + p.y * float3(0.047, 0.131, -0.28));
float macro = clamp(dot(broad, float3(0.48, 0.42, 0.36)), -1.0, 1.0);
float2 drift = sin(float2(dot(p, float2(0.24, 0.51)), dot(p, float2(-0.42, 0.17))) + broad.xy);
return float4(p + 0.54 * drift, 0.27 + 0.10 * (drift.x + drift.y), macro);
""", 4, PosCm=xy)
detail = mask(field, 'rg')
amount = mask(field, 'b')
variation = mask(field, 'a')
# 黄金角で回した 0.27 倍の座標。法線は向きと細部を保つため元の縮尺だけで読む。
wide = custom('Wide albedo', """
return float2(-0.19909 * P.x - 0.18238 * P.y, 0.18238 * P.x - 0.19909 * P.y);
""", 2, P=detail)

# 地図の歪みを通す前の座標。約 2.7・1.5 m の波で 0.8・0.34 m の位相をずらす。
# xy は接線空間の勾配、z は色と落ち葉の密度。層の境界や草の生える位置は動かさない。
relief = custom('Forest floor relief', """
float2 p = PosCm * 0.01;
float2 a = sin(p.x * float2(2.10,-1.73) + p.y * float2(0.97,3.84));
float2 b = sin(p.x * float2(4.36,16.2) + p.y * float2(-6.7,8.6) + 2.3*a.yx);
return float3(0.078*a + 0.042*b, dot(a+b, float2(0.32,0.24)));
""", 3, PosCm=xy)

sums = {}
for i, (lname, tid, tile_m, tint) in enumerate(LAYERS):
    uv = mul(detail, 1.0 / tile_m)
    d = sample(textures[lname, 'D'], 'D', uv)
    d2 = sample(textures[lname, 'D'], 'D', mul(wide, 1.0 / tile_m))
    n = sample(textures[lname, 'N'], 'N', uv)
    arm = sample(textures[lname, 'ARM'], 'ARM', uv)
    if tid == 'rocky_trail':
        # 逆光で道だけ濡れて見える。粗さを旧来の土と同程度に戻す。
        arm = custom('Dry trail', 'return Packed + float3(0, 0.11, 0);', 3, Packed=arm)
    mix = node(unreal.MaterialExpressionLinearInterpolate)
    link(d, mix, 'A')
    link(d2, mix, 'B')
    link(amount, mix, 'Alpha')
    tc = node(unreal.MaterialExpressionConstant3Vector)
    tc.set_editor_property('constant', unreal.LinearColor(*tint, 1.0))

    # 有効な層だけを LandscapeLayerWeight で加算。重みが 0 の層は入らず、
    # 色と ARM は補正後の重みの合計で割る。法線は向きだけを使う。
    preview = 1.0 if i == 0 else 0.0
    weight = node(unreal.MaterialExpressionLandscapeLayerSample)
    weight.set_editor_property('parameter_name', lname)
    weight.set_editor_property('preview_weight', preview)
    gain = custom(lname + ' relief',
                  'return 0.04 + W * (0.10 + saturate(0.50 + (AO - %.6f) * 3.8));' % (AO_MEAN[lname] / 255),
                  1, W=weight, AO=mask(arm, 'r'))
    albedo = mul(mix, tc)
    if lname == 'forest':
        # 土の引き伸ばしが落ち葉まで続かないよう、葉はワールド座標で読む。
        leaf_uv = mul(xy, 1.0 / 217.0)
        leaves = sample(textures['litter', 'D'], 'D', leaf_uv)
        leaf_normal = sample(textures['litter', 'N'], 'N', leaf_uv)
        density = custom('Leaf pockets', 'return saturate(0.53 + 0.54 * R.z + 0.14 * V);',
                         1, R=relief, V=variation)
        albedo = custom('Dry leaves', 'return lerp(Soil, Leaf * float3(0.55,0.60,0.48), A);',
                        3, Soil=albedo, Leaf=leaves, A=density)
        n = custom('Leaf relief', 'return lerp(N, L, A);', 3, N=n, L=leaf_normal, A=density)
    for key, value in (('color', albedo), ('normal', n), ('arm', arm), ('total', None)):
        lw = node(unreal.MaterialExpressionLandscapeLayerWeight)
        lw.set_editor_property('parameter_name', lname)
        lw.set_editor_property('preview_weight', preview)
        if key in sums:
            link(sums[key], lw, 'Base')
        link(gain if value is None else mul(value, gain), lw, 'Layer')
        sums[key] = lw

inv = custom('Normalize layer weights', 'return rcp(max(Total, 0.0001));', 1, Total=mask(sums['total'], 'r'))
normal = node(unreal.MaterialExpressionNormalize)
link(custom('Slope variation', 'return N + float3(R.xy * N.z, 0);',
            3, N=sums['normal'], R=relief), normal, '')
arm = mul(sums['arm'], inv)
muv = custom('880 m map', 'return PosCm / 88000.0 + 0.5;', 2, PosCm=xy)
ground = sample(macro_tex, 'D', muv)
color = custom('Map tint and exposure', """
return Albedo * (0.70 + 0.60 * Ground) * (1.0 + 0.15 * Variation + 0.10 * R.z);
""", 3, Albedo=mul(sums['color'], inv), Ground=ground, Variation=variation, R=relief)
rough = custom('Surface roughness', 'return saturate(Rough * (1.0 + 0.055 * Variation));',
               1, Rough=mask(arm, 'g'), Variation=variation)
for value, prop in ((color, unreal.MaterialProperty.MP_BASE_COLOR),
                    (normal, unreal.MaterialProperty.MP_NORMAL),
                    (rough, unreal.MaterialProperty.MP_ROUGHNESS),
                    (mask(arm, 'r'), unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)):
    if not mel.connect_material_property(value, '', prop):
        raise RuntimeError('Cannot connect ' + str(prop))

# 草: 層 grass と forest の重みに応じて、Landscape Grass が草・羊歯・低木を撒く（build_grass.py が先）
gi_list = []
for gname, lname, lpath in (('Grass', 'grass', '/Game/Zanka/Landscape/LGT_Grass'), ('Forest', 'forest', '/Game/Zanka/Landscape/LGT_Forest')):
    lgt = eal.load_asset(lpath)
    if lgt is None:
        notes.append('草の種類が無い: ' + lpath)
        continue
    gi = unreal.GrassInput()
    gi.set_editor_property('name', gname)
    gi.set_editor_property('grass_type', lgt)
    gi_list.append((gi, gname, lname))
if gi_list:
    go = node(unreal.MaterialExpressionLandscapeGrassOutput, 600, 1400)
    go.set_editor_property('grass_types', [g[0] for g in gi_list])
    for k, (gi, gname, lname) in enumerate(gi_list):
        ls = node(unreal.MaterialExpressionLandscapeLayerSample, 300, 1400 + k * 200)
        ls.set_editor_property('parameter_name', lname)
        ls.set_editor_property('preview_weight', 0.0)
        link(ls, go, gname)

mel.layout_material_expressions(mat)
mel.recompile_material(mat)
if not eal.save_loaded_asset(mat):
    raise RuntimeError('Cannot save ' + full)
RESULT = {'material': full, 'notes': notes, 'layers': [l[0] for l in LAYERS]}
