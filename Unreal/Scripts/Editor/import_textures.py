"""Poly Haven（CC0）の地面・建物の質感を UE に取り込む。Diffuse=sRGB、法線=DirectX 形式、ARM=AO/粗さ/金属度。"""
import os
import unreal

PH = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..', 'Assets', 'ThirdParty', 'polyhaven'))
DEST = '/Game/Zanka/Textures/PH'
atools = unreal.AssetToolsHelpers.get_asset_tools()
done, skipped, failed = [], [], []
import json
_pp = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'))
ONLY = set(json.load(open(_pp, encoding='utf-8')).get('textures', [])) if os.path.exists(_pp) else set()

def import_one(src, dest_dir, dest_name):
    t = unreal.AssetImportTask()
    t.set_editor_property('filename', src)
    t.set_editor_property('destination_path', dest_dir)
    t.set_editor_property('destination_name', dest_name)
    t.set_editor_property('replace_existing', True)
    t.set_editor_property('automated', True)
    t.set_editor_property('save', False)
    atools.import_asset_tasks([t])
    return unreal.EditorAssetLibrary.load_asset('%s/%s' % (dest_dir, dest_name))

for tid in sorted(os.listdir(PH)):
    d = os.path.join(PH, tid)
    if not os.path.isdir(d):
        continue
    if ONLY and tid not in ONLY:
        continue
    files = {f: os.path.join(d, f) for f in os.listdir(d) if f.lower().endswith(('.jpg', '.png'))}
    if not files:
        skipped.append(tid)  # モデルの質感は別の取り込みで扱う
        continue
    for f, path in sorted(files.items()):
        low = f.lower()
        if '_diffuse_' in low:
            suffix, kind = 'D', 'diff'
        elif '_nor_dx_' in low:
            suffix, kind = 'N', 'nor'
        elif '_arm_' in low:
            suffix, kind = 'ARM', 'arm'
        else:
            continue
        name = 'T_%s_%s' % (tid, suffix)
        tex = import_one(path, '%s/%s' % (DEST, tid), name)
        if tex is None:
            failed.append(name)
            continue
        if kind == 'diff':
            tex.set_editor_property('srgb', True)
            tex.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_DEFAULT)
            tex.set_editor_property('lod_group', unreal.TextureGroup.TEXTUREGROUP_WORLD)
        elif kind == 'nor':
            tex.set_editor_property('srgb', False)
            tex.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_NORMALMAP)
            tex.set_editor_property('flip_green_channel', False)
            tex.set_editor_property('lod_group', unreal.TextureGroup.TEXTUREGROUP_WORLD_NORMAL_MAP)
        else:
            tex.set_editor_property('srgb', False)
            tex.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_MASKS)
            tex.set_editor_property('lod_group', unreal.TextureGroup.TEXTUREGROUP_WORLD)
        if ONLY and not unreal.EditorAssetLibrary.save_loaded_asset(tex, only_if_is_dirty=False):
            failed.append(name)
            continue
        done.append(name)

if not ONLY:
    unreal.EditorAssetLibrary.save_directory(DEST, only_if_is_dirty=False, recursive=True)
RESULT = {'imported': len(done), 'skipped_models': skipped, 'failed': failed}
