"""Poly Haven（CC0）の木・草・岩の FBX を取り込み、質感を自前の材質（M_PH_Foliage / M_PH_Opaque）につなぐ。

使い方（ue_run.py 経由）: 取り込む id を Evidence/params.json の {"models": ["id1","id2"]} で渡す（エディタは別プロセスなので環境変数は届かない）。省略時は小さな物だけ。
スロット名と質感の対応は、FBX のスロット名 → textures フォルダの <id>_<スロット>_* を探し、なければ <id>_* を使う。
"""
import os
import unreal

PH = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..', 'Assets', 'ThirdParty', 'polyhaven'))
TEX_DEST = '/Game/Zanka/Textures/PH'
MESH_DEST = '/Game/Zanka/Meshes/PH'
MAT_DEST = '/Game/Zanka/Materials'
atools = unreal.AssetToolsHelpers.get_asset_tools()
mel = unreal.MaterialEditingLibrary
eal = unreal.EditorAssetLibrary
notes = []
SMALL = ['shrub_01', 'shrub_02', 'fern_02', 'grass_medium_01', 'grass_medium_02', 'boulder_01',
         'dead_tree_trunk', 'tree_stump_01', 'rock_moss_set_01']
import json
_pp = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'))
_params = json.load(open(_pp, encoding='utf-8')) if os.path.exists(_pp) else {}
ids = _params.get('models') or SMALL

def load_or_none(path):
    return eal.load_asset(path) if eal.does_asset_exist(path) else None

def import_task(src, dest_dir, name, options=None):
    t = unreal.AssetImportTask()
    t.set_editor_property('filename', src)
    t.set_editor_property('destination_path', dest_dir)
    if name:
        t.set_editor_property('destination_name', name)
    t.set_editor_property('replace_existing', True)
    t.set_editor_property('automated', True)
    t.set_editor_property('save', False)
    if options is not None:
        t.set_editor_property('options', options)
    atools.import_asset_tasks([t])
    return t

def import_tex(path, dest_dir, name, kind):
    ex = '%s/%s' % (dest_dir, name)
    tex = load_or_none(ex)
    if tex is None:
        import_task(path, dest_dir, name)
        tex = load_or_none(ex)
    if tex is None:
        notes.append('質感の取り込み失敗: ' + path)
        return None
    C = unreal.TextureCompressionSettings
    G = unreal.TextureGroup
    if kind == 'diff':
        tex.set_editor_property('srgb', True)
        tex.set_editor_property('compression_settings', C.TC_DEFAULT)
        tex.set_editor_property('lod_group', G.TEXTUREGROUP_WORLD)
    elif kind == 'nor':
        tex.set_editor_property('srgb', False)
        tex.set_editor_property('compression_settings', C.TC_NORMALMAP)
        tex.set_editor_property('flip_green_channel', True)  # Poly Haven の nor_gl は OpenGL 形式
        tex.set_editor_property('lod_group', G.TEXTUREGROUP_WORLD_NORMAL_MAP)
    else:  # rough / alpha / disp
        tex.set_editor_property('srgb', False)
        tex.set_editor_property('compression_settings', C.TC_GRAYSCALE)
        tex.set_editor_property('lod_group', G.TEXTUREGROUP_WORLD)
    return tex

# 注意: 質感パラメータの既定の質感が空だと、法線・白黒のノードが検査に落ちて親材質がコンパイルできず、
# 子の MI も標準の市松材質で描かれる。このスクリプトのあとに必ず `fix_master_defaults.py` を実行する。
def make_master(name, foliage):
    path = '%s/%s' % (MAT_DEST, name)
    if eal.does_asset_exist(path):
        return eal.load_asset(path)
    m = atools.create_asset(name, MAT_DEST, unreal.Material, unreal.MaterialFactoryNew())
    def tp(pname, x, y, srgb_default=None):
        n = mel.create_material_expression(m, unreal.MaterialExpressionTextureSampleParameter2D, x, y)
        n.set_editor_property('parameter_name', pname)
        return n
    d = tp('BaseColor', -900, -300)
    n = tp('Normal', -900, 0)
    n.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
    r = tp('Rough', -900, 300)
    r.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_GRAYSCALE)
    d.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    mel.connect_material_property(d, 'RGB', unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(n, 'RGB', unreal.MaterialProperty.MP_NORMAL)
    mel.connect_material_property(r, 'R', unreal.MaterialProperty.MP_ROUGHNESS)
    if foliage:
        a = tp('Alpha', -900, 600)
        a.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_GRAYSCALE)
        mel.connect_material_property(a, 'R', unreal.MaterialProperty.MP_OPACITY_MASK)
        m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED)
        m.set_editor_property('two_sided', True)
        m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
        mel.connect_material_property(d, 'RGB', unreal.MaterialProperty.MP_SUBSURFACE_COLOR)
    mel.recompile_material(m)
    eal.save_loaded_asset(m)
    return m

def make_instance(master, name, tex_d, tex_n, tex_r, tex_a):
    path = '%s/MI/%s' % (MAT_DEST, name)
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    mi = atools.create_asset(name, MAT_DEST + '/MI', unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mi.set_editor_property('parent', master)
    for pname, t in (('BaseColor', tex_d), ('Normal', tex_n), ('Rough', tex_r), ('Alpha', tex_a)):
        if t is not None:
            mel.set_material_instance_texture_parameter_value(mi, pname, t)
    mel.update_material_instance(mi)
    eal.save_loaded_asset(mi)
    return mi

M_FOL = make_master('M_PH_Foliage', True)
M_OPQ = make_master('M_PH_Opaque', False)
result = {}
for mid in ids:
    base = os.path.join(PH, mid)
    fbx = os.path.join(base, mid + '_2k.fbx')
    if not os.path.exists(fbx):
        notes.append('FBX が無い: ' + mid)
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
    try:
        sm.set_editor_property('build_nanite', True)
    except Exception as e:  # noqa
        notes.append('build_nanite 設定不可: ' + str(e)[:80])
    dest = '%s/%s' % (MESH_DEST, mid)
    mesh = load_or_none('%s/SM_%s' % (dest, mid))
    if mesh is None:
        import_task(fbx, dest, 'SM_' + mid, opts)
        mesh = load_or_none('%s/SM_%s' % (dest, mid))
    if mesh is None:
        notes.append('メッシュ取り込み失敗: ' + mid)
        continue
    texdir = os.path.join(base, 'textures')
    tfiles = sorted(os.listdir(texdir)) if os.path.isdir(texdir) else []
    slots = [str(s.get_editor_property('material_slot_name')) for s in mesh.get_editor_property('static_materials')]
    info = {'slots': slots, 'tris': None}
    for si, slot in enumerate(slots):
        part = slot[len(mid) + 1:] if slot.startswith(mid + '_') else slot
        cands = [part]
        if part.endswith('es'):
            cands.append(part[:-2])
        if part.endswith('s'):
            cands.append(part[:-1])
        if part.startswith('trunk') or 'dead' in part or 'branch' in part:
            cands.append('bark')
        if part == mid or part.startswith('trunk'):
            cands.append('')
        def find(kind):
            for c in cands:
                key = '%s_%s_%s_' % (mid, c, kind) if c else '%s_%s_' % (mid, kind)
                for f in tfiles:
                    if f.startswith(key):
                        return f
            return None
        picks = {k: find(k) for k in ('diff', 'nor_gl', 'rough', 'alpha')}
        tx = {}
        for k, f in picks.items():
            if f:
                nm = 'T_%s_%s_%s' % (mid, part or 'base', k)
                tx[k] = import_tex(os.path.join(texdir, f), '%s/%s' % (TEX_DEST, mid), nm,
                                   {'diff': 'diff', 'nor_gl': 'nor'}.get(k, 'gray'))
            else:
                tx[k] = None
        foliage = tx['alpha'] is not None
        mi = make_instance(M_FOL if foliage else M_OPQ, 'MI_%s_%s' % (mid, part or 'base'), tx['diff'], tx['nor_gl'], tx['rough'], tx['alpha'])
        mesh.set_material(si, mi)
        info.setdefault('mi', []).append({'slot': slot, 'foliage': foliage, 'picks': {k: v for k, v in picks.items()}})
    eal.save_loaded_asset(mesh)
    result[mid] = info
eal.save_directory('/Game/Zanka', only_if_is_dirty=True, recursive=True)
RESULT = {'models': result, 'notes': notes}
