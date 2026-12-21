"""Blender で書き出した人物（Assets/Characters/<id>/）を UE へ取り込む。
質感 → 親材質 M_Character（ORM 版・分離版）→ 子 MI → 骨つきメッシュ → 動き → 主人公の歩きのブレンドスペース。
params.json（Evidence/params.json）: {"ids": ["hero", ...], "scale": 1.0,
  "blend": {"id": "hero", "samples": [["Alert", 0], ["Samurai_Walk", 150], ["CMU_Jog", 260], ["CMU_Run", 380]]}}
  blend は 1 件でも配列でもよい。"only_blend": true を足すと、取り込みは飛ばしてブレンドスペースだけ作る。
  "only_anims": ["CMU_Walk", ...] を足すと、体と質感は触らず、その動き（A_<id>_<名前>.fbx）だけを取り込み直し、blend があればブレンドスペースも作り直す（ids の人物ぶん）。
  blend の samples は [動きの名前, 割り当てる速さ cm/s]。再生速度の倍率は 割り当てた速さ ÷ 動きの自然な速さ（JSON の speed / avgSpeed）で自動に入れる。
ue_py.sh で流す。結果は Evidence/tmp/import_characters_result.json。
注意: 親材質の質感パラメータには必ず既定の質感を入れる（空だと材質ごとコンパイルに失敗し、子まで市松になる）。"""
import json
import os
import traceback

import unreal

eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
mel = unreal.MaterialEditingLibrary
PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
CHARS = os.path.join(PROJ, 'Assets', 'Characters')
DEST = '/Game/Zanka/Characters'
MAT_DEST = DEST + '/Materials'
_pp = os.path.join(PROJ, 'Evidence', 'params.json')
P = json.load(open(_pp, encoding='utf-8')) if os.path.exists(_pp) else {}
SCALE = float(P.get('scale', 1.0))
notes = []
result = {'ids': {}, 'notes': notes}
TC = unreal.TextureCompressionSettings
ST = unreal.MaterialSamplerType


def task_for(src, dest_dir, name, options=None):
    t = unreal.AssetImportTask()
    t.set_editor_property('filename', src)
    t.set_editor_property('destination_path', dest_dir)
    t.set_editor_property('destination_name', name)
    t.set_editor_property('replace_existing', True)
    t.set_editor_property('automated', True)
    t.set_editor_property('save', False)
    if options is not None:
        t.set_editor_property('options', options)
    return t


def import_texture(src, dest_dir, name, kind, flip_green=False):
    """kind: color / normal / mask / gray（線形の白黒）"""
    atools.import_asset_tasks([task_for(src, dest_dir, name)])
    tex = eal.load_asset('%s/%s' % (dest_dir, name))
    if tex is None:
        notes.append('質感を取り込めない: ' + src)
        return None
    if kind == 'color':
        tex.set_editor_property('srgb', True)
        tex.set_editor_property('compression_settings', TC.TC_DEFAULT)
    elif kind == 'normal':
        tex.set_editor_property('srgb', False)
        tex.set_editor_property('compression_settings', TC.TC_NORMALMAP)
        tex.set_editor_property('flip_green_channel', bool(flip_green))
    elif kind == 'mask':
        tex.set_editor_property('srgb', False)
        tex.set_editor_property('compression_settings', TC.TC_MASKS)
    else:
        tex.set_editor_property('srgb', False)
        tex.set_editor_property('compression_settings', TC.TC_GRAYSCALE)
    tex.set_editor_property('lod_group', unreal.TextureGroup.TEXTUREGROUP_CHARACTER)
    eal.save_loaded_asset(tex)
    return tex


def mn(m, cls, x, y):
    return mel.create_material_expression(m, cls, x, y)


def tex_param(m, name, st, x, y, default):
    t = mn(m, unreal.MaterialExpressionTextureSampleParameter2D, x, y)
    t.set_editor_property('parameter_name', name)
    t.set_editor_property('sampler_type', st)
    if default is not None:
        t.set_editor_property('texture', default)
    return t


def make_master(name, split, defaults):
    """split=False: BaseColor / Normal / ORM。split=True: BaseColor / Normal / Roughness / Metallic（赤の1枚ずつ）。"""
    path = '%s/%s' % (MAT_DEST, name)
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    m = atools.create_asset(name, MAT_DEST, unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property('used_with_skeletal_mesh', True)
    base = tex_param(m, 'BaseColor', ST.SAMPLERTYPE_COLOR, -700, -300, defaults['BaseColor'])
    nrm = tex_param(m, 'Normal', ST.SAMPLERTYPE_NORMAL, -700, 0, defaults['Normal'])
    tint = mn(m, unreal.MaterialExpressionVectorParameter, -700, -480)
    tint.set_editor_property('parameter_name', 'Tint')
    tint.set_editor_property('default_value', unreal.LinearColor(r=1.0, g=1.0, b=1.0, a=1.0))
    mul = mn(m, unreal.MaterialExpressionMultiply, -400, -300)
    mel.connect_material_expressions(base, 'RGB', mul, 'A')
    mel.connect_material_expressions(tint, '', mul, 'B')
    mel.connect_material_property(mul, '', unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(nrm, 'RGB', unreal.MaterialProperty.MP_NORMAL)
    if not split:
        orm = tex_param(m, 'ORM', ST.SAMPLERTYPE_MASKS, -700, 300, defaults['ORM'])
        mel.connect_material_property(orm, 'R', unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)
        mel.connect_material_property(orm, 'G', unreal.MaterialProperty.MP_ROUGHNESS)
        mel.connect_material_property(orm, 'B', unreal.MaterialProperty.MP_METALLIC)
    else:
        rough = tex_param(m, 'Roughness', ST.SAMPLERTYPE_LINEAR_GRAYSCALE, -700, 300, defaults['Roughness'])
        metal = tex_param(m, 'Metallic', ST.SAMPLERTYPE_LINEAR_GRAYSCALE, -700, 600, defaults['Metallic'])
        mel.connect_material_property(rough, 'R', unreal.MaterialProperty.MP_ROUGHNESS)
        mel.connect_material_property(metal, 'R', unreal.MaterialProperty.MP_METALLIC)
    mel.recompile_material(m)
    eal.save_loaded_asset(m)
    return m


def fbx_options(kind):
    o = unreal.FbxImportUI()
    o.set_editor_property('automated_import_should_detect_type', False)
    o.set_editor_property('import_textures', False)
    o.set_editor_property('import_materials', False)
    return o


def import_mesh(cid, fbx):
    o = fbx_options('mesh')
    o.set_editor_property('mesh_type_to_import', unreal.FBXImportType.FBXIT_SKELETAL_MESH)
    o.set_editor_property('import_mesh', True)
    o.set_editor_property('import_as_skeletal', True)
    o.set_editor_property('import_animations', False)
    o.set_editor_property('create_physics_asset', True)
    d = o.get_editor_property('skeletal_mesh_import_data')
    d.set_editor_property('import_uniform_scale', SCALE)
    d.set_editor_property('convert_scene', True)
    dest = '%s/%s' % (DEST, cid)
    atools.import_asset_tasks([task_for(fbx, dest, 'SK_' + cid, o)])
    return eal.load_asset('%s/SK_%s' % (dest, cid))


def import_anim(cid, fbx, name, skeleton):
    o = fbx_options('anim')
    o.set_editor_property('mesh_type_to_import', unreal.FBXImportType.FBXIT_ANIMATION)
    o.set_editor_property('import_mesh', False)
    o.set_editor_property('import_animations', True)
    o.set_editor_property('skeleton', skeleton)
    a = o.get_editor_property('anim_sequence_import_data')
    a.set_editor_property('import_uniform_scale', SCALE)
    a.set_editor_property('convert_scene', True)
    dest = '%s/%s/Anims' % (DEST, cid)
    atools.import_asset_tasks([task_for(fbx, dest, name, o)])
    return eal.load_asset('%s/%s' % (dest, name))


def find(cdir, stem):
    for ext in ('.png', '.PNG'):
        p = os.path.join(cdir, stem + ext)
        if os.path.exists(p):
            return p
    return None



def blend_one(bl):
    """1 体ぶんの歩きのブレンドスペースを作る。"""
    cid = bl['id']
    meta = json.load(open(os.path.join(CHARS, cid, cid + '.json'), encoding='utf-8'))
    raw = meta.get('clips', {})
    clips = {c['name']: c for c in raw} if isinstance(raw, list) else raw
    sk = eal.load_asset('%s/%s/SK_%s' % (DEST, cid, cid))
    skeleton = sk.get_editor_property('skeleton')
    samples = []
    report = []
    mx = 0.0
    for clip, assigned in bl['samples']:
        seq = eal.load_asset('%s/%s/Anims/A_%s_%s' % (DEST, cid, cid, clip))
        if seq is None:
            notes.append('ブレンドスペースの動きが無い: ' + clip)
            continue
        c = clips.get(clip, {})
        natural_cm = float(c.get('speed', c.get('avgSpeed')) or 0.0) * 100.0
        speed = float(assigned)
        rate = (speed / natural_cm) if (speed > 0 and natural_cm > 1.0) else 1.0
        s = unreal.ZankaBlendSample()
        s.set_editor_property('animation', seq)
        s.set_editor_property('speed', speed)
        s.set_editor_property('rate_scale', rate)
        samples.append(s)
        mx = max(mx, speed)
        report.append({'clip': clip, 'assigned_cm_s': speed, 'natural_cm_s': round(natural_cm, 1), 'rate_scale': round(rate, 3),
                       'seconds': round(float(seq.get_editor_property('sequence_length')), 3)})
    bs_path = '%s/%s/BS_%s_Locomotion' % (DEST, cid, cid)
    if eal.does_asset_exist(bs_path):
        eal.delete_asset(bs_path)
    bs, err = unreal.ZankaAnimTools.create_locomotion_blend_space1d('%s/%s' % (DEST, cid), 'BS_%s_Locomotion' % cid, skeleton, samples, mx)
    if bs is None:
        notes.append('ブレンドスペース失敗: ' + str(err))
    else:
        if err:
            notes.append('ブレンドスペース: ' + str(err))
        eal.save_loaded_asset(bs)
        result.setdefault('blend', {})[cid] = {'path': bs_path, 'samples': report, 'axis_max': mx}


def main():
    if P.get('only_anims'):
        for cid in (P.get('ids') or ['hero']):
            sk = eal.load_asset('%s/%s/SK_%s' % (DEST, cid, cid))
            if sk is None:
                notes.append('体が無い: ' + cid)
                continue
            skeleton = sk.get_editor_property('skeleton')
            got = {}
            for clip in P['only_anims']:
                f = os.path.join(CHARS, cid, 'A_%s_%s.fbx' % (cid, clip))
                a = import_anim(cid, f, 'A_%s_%s' % (cid, clip), skeleton) if os.path.exists(f) else None
                if a is None:
                    notes.append('動きを取り込めない: ' + f)
                    continue
                got[clip] = round(float(a.get_editor_property('sequence_length')), 4)
            result.setdefault('anims_imported', {})[cid] = got
        if P.get('blend'):
            for one in (P['blend'] if isinstance(P['blend'], list) else [P['blend']]):
                blend_one(one)
        eal.save_directory(DEST, only_if_is_dirty=True, recursive=True)
        return
    if P.get('only_blend'):
        for one in (P['blend'] if isinstance(P['blend'], list) else [P['blend']]):
            blend_one(one)
        eal.save_directory(DEST, only_if_is_dirty=True, recursive=True)
        return
    ids = P.get('ids') or sorted(d for d in os.listdir(CHARS) if os.path.isdir(os.path.join(CHARS, d)))
    # 1) 質感
    textures = {}
    for cid in ids:
        cdir = os.path.join(CHARS, cid)
        meta = json.load(open(os.path.join(cdir, cid + '.json'), encoding='utf-8'))
        # glTF 由来の法線は OpenGL 形式（緑が上）。UE は DirectX 形式（緑が下）なので緑を反転する。JSON に形式があれば従う。
        flip = 'directx' not in str(meta.get('normal_format', meta.get('normalFormat', 'opengl'))).lower()
        td = '%s/%s/Textures' % (DEST, cid)
        # JSON の use_textures（rigged=骨つき版の UV に合う 1K／original=元の高解像度）が指す組を使う。無ければ既定名を探す。
        use = (meta.get('textures') or {}).get(meta.get('use_textures', ''), {})
        t = {}
        for key, kind in (('BaseColor', 'color'), ('Normal', 'normal'), ('ORM', 'mask'), ('Roughness', 'gray'), ('Metallic', 'gray')):
            fname = (use.get(key) or {}).get('file') or ('T_%s_%s.png' % (cid, key))
            p = os.path.join(cdir, fname)
            if os.path.exists(p):
                t[key] = import_texture(p, td, os.path.splitext(fname)[0], kind, flip)
        textures[cid] = t
        result['ids'][cid] = {'textures': sorted(k for k, v in t.items() if v is not None), 'flip_green': flip}
    # 2) 親材質（既定の質感に、最初の人物の物を入れる）
    first = textures[ids[0]]
    orm_ids = [c for c in ids if textures[c].get('ORM') is not None]
    split_ids = [c for c in ids if textures[c].get('ORM') is None]
    masters = {}
    if orm_ids:
        d = textures[orm_ids[0]]
        masters['orm'] = make_master('M_Character', False, {'BaseColor': d['BaseColor'], 'Normal': d['Normal'], 'ORM': d['ORM']})
    if split_ids:
        d = textures[split_ids[0]]
        masters['split'] = make_master('M_Character_Split', True, {'BaseColor': d['BaseColor'], 'Normal': d['Normal'],
                                                                    'Roughness': d.get('Roughness'), 'Metallic': d.get('Metallic')})
    for k, m in masters.items():
        stats = mel.get_statistics(m)
        result.setdefault('masters', {})[k] = {'ps_instr': stats.num_pixel_shader_instructions}
    # 3) 体・動き
    for cid in ids:
        cdir = os.path.join(CHARS, cid)
        rec = result['ids'][cid]
        try:
            sk = import_mesh(cid, os.path.join(cdir, 'SK_%s.fbx' % cid))
            if sk is None:
                notes.append('体を取り込めない: ' + cid)
                continue
            skeleton = sk.get_editor_property('skeleton')
            b = sk.get_bounds()
            rec['bounds_cm'] = [round(b.box_extent.x * 2, 1), round(b.box_extent.y * 2, 1), round(b.box_extent.z * 2, 1)]
            rec['origin_cm'] = [round(b.origin.x, 1), round(b.origin.y, 1), round(b.origin.z, 1)]
            # 子 MI
            key = 'orm' if textures[cid].get('ORM') is not None else 'split'
            mi_name = 'MI_' + cid
            mi_path = '%s/%s' % (MAT_DEST, mi_name)
            if eal.does_asset_exist(mi_path):
                eal.delete_asset(mi_path)
            mi = atools.create_asset(mi_name, MAT_DEST, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
            mi.set_editor_property('parent', masters[key])
            for pname, tk in (('BaseColor', 'BaseColor'), ('Normal', 'Normal'), ('ORM', 'ORM'), ('Roughness', 'Roughness'), ('Metallic', 'Metallic')):
                tex = textures[cid].get(tk)
                if tex is not None and (key == 'orm' or pname != 'ORM'):
                    mel.set_material_instance_texture_parameter_value(mi, pname, tex)
            mel.update_material_instance(mi)
            eal.save_loaded_asset(mi)
            mats = list(sk.get_editor_property('materials'))
            for m in mats:
                m.set_editor_property('material_interface', mi)
            sk.set_editor_property('materials', mats)
            eal.save_loaded_asset(sk)
            rec['slots'] = len(mats)
            # 動き
            anims = sorted(f for f in os.listdir(cdir) if f.startswith('A_%s_' % cid) and f.endswith('.fbx'))
            got = {}
            for f in anims:
                name = f[:-4]
                a = import_anim(cid, os.path.join(cdir, f), name, skeleton)
                if a is None:
                    notes.append('動きを取り込めない: ' + f)
                    continue
                got[name[len('A_%s_' % cid):]] = round(a.get_editor_property('sequence_length'), 4) if a.get_editor_property('sequence_length') is not None else None
            rec['anims'] = got
        except Exception:
            notes.append('例外 %s: %s' % (cid, traceback.format_exc()[-600:]))
    # 4) 歩きのブレンドスペース（blend は 1 件または配列）
    bl = P.get('blend')
    for one in (bl if isinstance(bl, list) else ([bl] if bl else [])):
        blend_one(one)
    eal.save_directory(DEST, only_if_is_dirty=True, recursive=True)


try:
    main()
except Exception:
    notes.append('致命: ' + traceback.format_exc()[-900:])
out = os.path.join(PROJ, 'Evidence', 'tmp')
os.makedirs(out, exist_ok=True)
with open(os.path.join(out, 'import_characters_result.json'), 'w', encoding='utf-8') as f:
    json.dump(result, f, ensure_ascii=False, indent=1, default=str)
print('ZANKA_PY_RESULT ids=%d notes=%d' % (len(result['ids']), len(notes)))
print('ZANKA_PY_DONE')
