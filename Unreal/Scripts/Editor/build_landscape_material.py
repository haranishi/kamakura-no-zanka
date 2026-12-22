"""序幕の地面は既存の材質、それ以外は共通の親と地図ごとの子で描く。"""
import hashlib
import math
from pathlib import Path
import runpy
import unreal

ROOT = Path(unreal.Paths.project_dir()).resolve().parent
zk = runpy.run_path(str(ROOT / 'Scripts/Editor/zk_map.py'))
MAP = zk['Map'](ROOT)
PATH_DIR = '/Game/Zanka/Materials'
NAME = 'M_Landscape_Zanka' if MAP.prologue else 'M_Landscape_ZankaMap'
full = PATH_DIR + '/' + NAME
mel = unreal.MaterialEditingLibrary
eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
rebuild = MAP.prologue or MAP.params.get('rebuild_parent') is True or not eal.does_asset_exist(full)
# 崖の色を受け取れない、古い親が残っていたら作り直す。
rebuild = rebuild or 'RockTint' not in map(str, mel.get_vector_parameter_names(eal.load_asset(full)))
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

# 昼の日差しでは、夕方に合わせた草の色が黄緑に光る。画面の上で、生やした草の 8 割の明るさにそろえる。
# 草は数十 m で消えるので、色が違うとそこに輪が見える。
DAY_GRASS = (0.25, 0.46, 0.15)
if not MAP.prologue:
    LAYERS = [(name, tid, tile, DAY_GRASS if name == 'grass' else tint) for name, tid, tile, tint in LAYERS]

# 岩の絵の平均の色（線形の値。2026-12-22 に測った）
ROCK = (.121, .061, .032)

# AO の平均の違いで境界全体が片側へ寄らないようにする（元の ARM の R、8 bit）。
AO_MEAN = dict(grass=189, forest=220, soil=160, wet=198, gravel=227, sand=240, riverbed=245, rock=247)


def load_textures():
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
    return textures


def ground_texture():
    path = MAP.ground_color
    folder, name = path.rsplit('/', 1)
    src = MAP.generated / 'ground_color.png'
    old = eal.load_asset(path) if eal.does_asset_exist(path) else None
    # 書き出し直した画像は取り込み直す。序幕の画像は替えない。
    stamp = '' if MAP.prologue or not src.is_file() else hashlib.sha256(src.read_bytes()).hexdigest()
    if src.is_file() and (not old or stamp and eal.get_metadata_tag(old, 'zk_sha256') != stamp):
        t = unreal.AssetImportTask()
        t.set_editor_property('filename', str(src))
        t.set_editor_property('destination_path', folder)
        t.set_editor_property('destination_name', name)
        t.set_editor_property('replace_existing', True)
        t.set_editor_property('automated', True)
        t.set_editor_property('save', False)
        atools.import_asset_tasks([t])
        # 取り込み元の名前を採用する場合も、地図の外には移動しない。
        paths = t.get_editor_property('imported_object_paths')
        if old and [p.split('.')[0] for p in paths] != [path]:
            raise RuntimeError('地面の画像を置き換えられません: ' + path)
        if not MAP.prologue and not eal.does_asset_exist(path):
            if len(paths) == 1 and paths[0].split('.')[0] == folder + '/' + src.stem:
                if not eal.rename_asset(paths[0], path):
                    raise RuntimeError('地面の画像を改名できません: ' + path)
        tex = eal.load_asset(path)
        if not tex:
            raise RuntimeError('地面の画像を取り込めません: ' + path)
        tex.set_editor_property('srgb', True)
        tex.set_editor_property('address_x', unreal.TextureAddress.TA_CLAMP)
        tex.set_editor_property('address_y', unreal.TextureAddress.TA_CLAMP)
        if stamp:
            eal.set_metadata_tag(tex, 'zk_sha256', stamp)
        if not eal.save_loaded_asset(tex):
            raise RuntimeError('Could not save ' + path)
    tex = eal.load_asset(path)
    if not tex:
        raise RuntimeError('Missing ground_color.png')
    return tex


def parent_material():
    if not eal.does_asset_exist(full):
        return atools.create_asset(NAME, PATH_DIR, unreal.Material, unreal.MaterialFactoryNew())
    material = eal.load_asset(full)
    if not material or material.get_path_name().split('.')[0] != full:
        raise RuntimeError('地面の親材質を開けません: ' + full)
    if rebuild:
        # 一括削除は旧ノードを残すことがある。材質本体と地形からの参照を保つ。
        for expr in reversed(list(mel.get_material_expressions(material))):
            mel.delete_material_expression(material, expr)
        if mel.get_num_material_expressions(material):
            raise RuntimeError('Previous material nodes remain')
    return material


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


def scalar(name, default):
    n = node(unreal.MaterialExpressionScalarParameter)
    n.set_editor_property('parameter_name', name)
    n.set_editor_property('default_value', default)
    return n


def sample(tex, kind, uv, parameter=None):
    if parameter:
        n = node(unreal.MaterialExpressionTextureSampleParameter2D)
        n.set_editor_property('parameter_name', parameter)
        n.set_editor_property('sampler_source', unreal.SamplerSourceMode.SSM_CLAMP_WORLD_GROUP_SETTINGS)
    else:
        n = node(unreal.MaterialExpressionTextureSample)
        n.set_editor_property('sampler_source', unreal.SamplerSourceMode.SSM_WRAP_WORLD_GROUP_SETTINGS)
    n.set_editor_property('texture', tex)
    n.set_editor_property('sampler_type', {'D': unreal.MaterialSamplerType.SAMPLERTYPE_COLOR,
                                           'N': unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL,
                                           'ARM': unreal.MaterialSamplerType.SAMPLERTYPE_MASKS}[kind])
    link(uv, n, 'UVs')
    return n


def build_parent():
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
    if not MAP.prologue:
        # 昼は数百 m 先の地面まで見える。2〜3 m 周期の波を残すと平行な縞が並ぶので、15〜60 m で消し、
        # 代わりに大きな縮尺で読んだ色へ寄せて、同じ柄の繰り返しも目立たなくする。
        near = custom('Near ground', 'return 1 - smoothstep(1500, 6000, Depth);', 1,
                      Depth=node(unreal.MaterialExpressionPixelDepth))
        relief = mul(relief, near)
        amount = custom('Wide albedo far away', 'return lerp(0.72, Amount, Near);', 1, Amount=amount, Near=near)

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
        if lname == 'rock' and not MAP.prologue:
            # 崖の色は地図ごとに替えられる。何も渡さなければ、この値のまま。
            tc = node(unreal.MaterialExpressionVectorParameter)
            tc.set_editor_property('parameter_name', 'RockTint')
            tc.set_editor_property('default_value', unreal.LinearColor(*tint, 1.0))
        else:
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
    if MAP.prologue:
        muv = custom('880 m map', 'return PosCm / 88000.0 + 0.5;', 2, PosCm=xy)
        ground = sample(macro_tex, 'D', muv)
    else:
        # 南西を (0,0) として右へ北、下へ東。親はどの地図の画像にも依存させない。
        muv = custom('Map UV', '''
    return (PosCm - float2(OriginNorth, OriginEast)) / float2(SizeNorth, SizeEast);
    ''', 2, PosCm=xy, OriginNorth=scalar('OriginNorthCm', 0.), OriginEast=scalar('OriginEastCm', 0.),
                     SizeNorth=scalar('SizeNorthCm', 1.), SizeEast=scalar('SizeEastCm', 1.))
        ground = sample(textures['grass', 'D'], 'D', muv, 'GroundColor')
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


def build_instance(values):
    path = MAP.landscape_material
    if eal.does_asset_exist(path):
        mi = eal.load_asset(path)
    else:
        folder, name = path.rsplit('/', 1)
        mi = atools.create_asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    if not mi or mi.get_path_name().split('.')[0] != path:
        raise RuntimeError('地面の子材質を開けません: ' + path)
    mel.set_material_instance_parent(mi, mat)
    if not mel.set_material_instance_texture_parameter_value(mi, 'GroundColor', macro_tex):
        raise RuntimeError('地面の色を設定できません: ' + path)
    for name, value in values.items():
        if not mel.set_material_instance_scalar_parameter_value(mi, name, value):
            raise RuntimeError('地面の寸法を設定できません: ' + name)
    rock = (MAP.scene().get('looks') or {}).get('rock')
    tint = LAYERS[-1][3]
    if rock:
        linear = runpy.run_path(str(ROOT / 'Scripts/Editor/map_looks.py'))['linear']
        tint = [a / b for a, b in zip(linear(rock), ROCK)]
    # 色の指定をやめた地図は、親と同じ値に戻す。
    mel.set_material_instance_vector_parameter_value(mi, 'RockTint', unreal.LinearColor(*tint, 1.))
    mel.update_material_instance(mi)
    actual = mel.get_material_instance_vector_parameter_value(mi, 'RockTint')
    if any(not math.isclose(a, b, abs_tol=1e-4) for a, b in zip((actual.r, actual.g, actual.b), tint)):
        raise RuntimeError('崖の色が一致しません: ' + path)
    # 設定の成否だけでは、親に対応するパラメータがあるか確かめられない。
    if mel.get_material_instance_texture_parameter_value(mi, 'GroundColor') != macro_tex:
        raise RuntimeError('地面の色が一致しません: ' + path)
    for name, expected in values.items():
        actual = mel.get_material_instance_scalar_parameter_value(mi, name)
        if not math.isclose(actual, expected, rel_tol=1e-6, abs_tol=.001):
            raise RuntimeError('地面の寸法が一致しません: ' + name)
    if not eal.save_loaded_asset(mi, only_if_is_dirty=False):
        raise RuntimeError('Cannot save ' + path)


if not MAP.prologue:
    terrain = zk['Landscape'](MAP.scene()['world'])
if rebuild:
    textures = load_textures()
macro_tex = ground_texture()
mat = parent_material()
if not mat:
    raise RuntimeError('地面の親材質を作れません: ' + full)
if rebuild:
    build_parent()
RESULT = {'material': MAP.landscape_material, 'notes': notes, 'layers': [l[0] for l in LAYERS]}
if not MAP.prologue:
    build_instance(terrain.material_params)
    RESULT.update(parent=full, rebuilt_parent=rebuild, texture=MAP.ground_color)
print('ZANKA_PY_DONE')
