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
    ('soil', 'park_dirt', 4.0, (0.95, 0.88, 0.78)),
    ('wet', 'brown_mud_leaves_01', 4.0, (0.80, 0.90, 0.70)),
    ('gravel', 'stony_dirt_path', 4.0, (1.0, 1.0, 1.0)),
    ('sand', 'coast_sand_01', 6.0, (0.92, 0.88, 0.84)),
    ('riverbed', 'rocky_terrain_02', 5.0, (0.85, 0.95, 0.75)),
    ('rock', 'rock_face', 6.0, (0.85, 0.85, 0.90)),
]

# 大きな色むらの画像（左上が南西、右へ北、下へ東）を取り込む
macro_path = '/Game/Zanka/Textures/T_Zanka_GroundColor'
src = os.path.join(SCENE_DIR, 'ground_color.png')
if os.path.exists(src):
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
else:
    notes.append('ground_color.png が無い')

full = '%s/%s' % (PATH_DIR, NAME)
if eal.does_asset_exist(full):
    eal.delete_asset(full)
mat = atools.create_asset(NAME, PATH_DIR, unreal.Material, unreal.MaterialFactoryNew())

def node(cls, x, y):
    return mel.create_material_expression(mat, cls, x, y)

def link(a, b, bin_, aout=''):
    mel.connect_material_expressions(a, aout, b, bin_)

def tex_node(path, x, y, kind, uv):
    n = node(unreal.MaterialExpressionTextureSample, x, y)
    tex = eal.load_asset(path)
    if tex is None:
        notes.append('質感なし ' + path)
        return None
    n.set_editor_property('texture', tex)
    n.set_editor_property('sampler_source', unreal.SamplerSourceMode.SSM_WRAP_WORLD_GROUP_SETTINGS)
    n.set_editor_property('sampler_type', {'D': unreal.MaterialSamplerType.SAMPLERTYPE_COLOR,
                                           'N': unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL,
                                           'ARM': unreal.MaterialSamplerType.SAMPLERTYPE_MASKS}[kind])
    link(uv, n, 'UVs')
    return n

# 世界座標 → 東西南北の位置（cm）
wp = node(unreal.MaterialExpressionWorldPosition, -2400, 0)
xy = node(unreal.MaterialExpressionComponentMask, -2200, 0)
xy.set_editor_property('r', True); xy.set_editor_property('g', True); xy.set_editor_property('b', False); xy.set_editor_property('a', False)
link(wp, xy, '')

color_prev = normal_prev = arm_prev = None
y0 = -1800
for i, (lname, tid, tile_m, tint) in enumerate(LAYERS):
    y = y0 + i * 520
    uv = node(unreal.MaterialExpressionMultiply, -1900, y)
    uv.set_editor_property('const_b', 1.0 / (tile_m * 100.0))
    link(xy, uv, 'A')
    base = '/Game/Zanka/Textures/PH/%s/T_%s_' % (tid, tid)
    d = tex_node(base + 'D', -1500, y, 'D', uv)
    n = tex_node(base + 'N', -1500, y + 160, 'N', uv)
    a = tex_node(base + 'ARM', -1500, y + 320, 'ARM', uv)
    if d is None or n is None or a is None:
        continue
    if tuple(tint) != (1.0, 1.0, 1.0):
        tc = node(unreal.MaterialExpressionConstant3Vector, -1700, y)
        tc.set_editor_property('constant', unreal.LinearColor(tint[0], tint[1], tint[2], 1.0))
        tm = node(unreal.MaterialExpressionMultiply, -1100, y)
        link(d, tm, 'A'); link(tc, tm, 'B')
        d = tm
    for prev, cur, label, ox in ((color_prev, d, 'c', -900), (normal_prev, n, 'n', -600), (arm_prev, a, 'a', -300)):
        lw = node(unreal.MaterialExpressionLandscapeLayerWeight, ox, y + 100)
        lw.set_editor_property('parameter_name', lname)
        lw.set_editor_property('preview_weight', 1.0 if i == 0 else 0.0)
        if prev is None:
            lw.set_editor_property('const_base', unreal.Vector(0, 0, 0))
        else:
            link(prev, lw, 'Base')
        link(cur, lw, 'Layer')
        if label == 'c': color_prev = lw
        elif label == 'n': normal_prev = lw
        else: arm_prev = lw

# 大きな色むら: 地図 880 m を 1 枚で覆う。X=北→u、Y=東→v
if macro_tex:
    origin = node(unreal.MaterialExpressionConstant2Vector, -2200, 700)
    origin.set_editor_property('r', -44000.0); origin.set_editor_property('g', -44000.0)
    sub = node(unreal.MaterialExpressionSubtract, -2000, 700)
    link(xy, sub, 'A'); link(origin, sub, 'B')
    muv = node(unreal.MaterialExpressionMultiply, -1800, 700)
    muv.set_editor_property('const_b', 1.0 / 88000.0)
    link(sub, muv, 'A')
    mt = tex_node(macro_path.replace('/T_Zanka_GroundColor', '') + '/T_Zanka_GroundColor', -1500, 3000, 'D', muv)
    twice = node(unreal.MaterialExpressionMultiply, -600, 3000)
    twice.set_editor_property('const_b', 2.0)
    link(mt, twice, 'A')
    tinted = node(unreal.MaterialExpressionMultiply, -400, 3000)
    link(color_prev, tinted, 'A'); link(twice, tinted, 'B')
    mix = node(unreal.MaterialExpressionLinearInterpolate, -200, 3000)
    mix.set_editor_property('const_alpha', 0.30)
    link(color_prev, mix, 'A'); link(tinted, mix, 'B')
    final_color = mix
else:
    final_color = color_prev

mel.connect_material_property(final_color, '', unreal.MaterialProperty.MP_BASE_COLOR)
mel.connect_material_property(normal_prev, '', unreal.MaterialProperty.MP_NORMAL)
g = node(unreal.MaterialExpressionComponentMask, 100, 400)
g.set_editor_property('r', False); g.set_editor_property('g', True); g.set_editor_property('b', False); g.set_editor_property('a', False)
link(arm_prev, g, '')
mel.connect_material_property(g, '', unreal.MaterialProperty.MP_ROUGHNESS)
ao = node(unreal.MaterialExpressionComponentMask, 100, 600)
ao.set_editor_property('r', True); ao.set_editor_property('g', False); ao.set_editor_property('b', False); ao.set_editor_property('a', False)
link(arm_prev, ao, '')
mel.connect_material_property(ao, '', unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)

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
        ok = mel.connect_material_expressions(ls, '', go, gname)
        notes.append('草の接続 %s <- %s: %s' % (gname, lname, ok))

mel.recompile_material(mat)
eal.save_loaded_asset(mat)
RESULT = {'material': full, 'notes': notes, 'layers': [l[0] for l in LAYERS]}
