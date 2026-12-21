"""草・羊歯・低木のメッシュの Nanite を、環境変数 ZK_NANITE=1 で入れ、0 で切る（歩く視点の重さの実験。何度流しても同じ）。
Nanite にすると遠くでメッシュが自動で粗くなる。カード状の葉が遠くで消えるのを避けるため、入れるときは形の保存（面積）を PRESERVE_AREA にする。
ue_py.sh で流す（描画なし）。結果は Evidence/tmp/set_nanite_plants_result.json。最後に ZANKA_PY_DONE を出す。"""
import json
import os
import traceback

import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
ON = os.environ.get('ZK_NANITE', '0') == '1'
eal = unreal.EditorAssetLibrary
sms = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
result = {'nanite': ON, 'meshes': {}}
try:
    for path in eal.list_assets('/Game/Zanka/Meshes/PH', recursive=True, include_folder=False):
        name = path.split('/')[-1].split('.')[0]
        if not (name.startswith('SM_grass') or name.startswith('SM_fern') or name.startswith('SM_shrub')):
            continue
        m = eal.load_asset(path.split('.')[0])
        if not isinstance(m, unreal.StaticMesh):
            continue
        ns = m.get_editor_property('nanite_settings')
        ns.set_editor_property('enabled', ON)
        if ON:
            ns.set_editor_property('shape_preservation', unreal.NaniteShapePreservation.PRESERVE_AREA)
        try:
            sms.set_nanite_settings(m, ns, True)
        except Exception:
            m.set_editor_property('nanite_settings', ns)
        eal.save_loaded_asset(m)
        result['meshes'][name] = bool(m.get_editor_property('nanite_settings').get_editor_property('enabled'))
except Exception:
    result['error'] = traceback.format_exc()
out = os.path.join(PROJ, 'Evidence', 'tmp')
os.makedirs(out, exist_ok=True)
json.dump(result, open(os.path.join(out, 'set_nanite_plants_result.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ZANKA_PY nanite=%s meshes=%d error=%s' % (ON, len(result['meshes']), 'error' in result))
print('ZANKA_PY_DONE')
