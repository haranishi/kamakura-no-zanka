"""葉のカードが遠くで消える対策: Nanite の「形の保存」を設定する。params.json の {"meshes":[パス...], "mode":"PRESERVE_AREA"|"VOXEL"|"NONE", "voxel_level": n}"""
import json
import os
import unreal

p = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'))
P = json.load(open(p, encoding='utf-8'))
sms = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
mode = getattr(unreal.NaniteShapePreservation, P.get('mode', 'PRESERVE_AREA'))
out = {}
for path in P['meshes']:
    m = unreal.EditorAssetLibrary.load_asset(path)
    if m is None:
        out[path] = 'missing'
        continue
    ns = m.get_editor_property('nanite_settings')
    ns.set_editor_property('shape_preservation', mode)
    if 'voxel_level' in P:
        ns.set_editor_property('voxel_level', P['voxel_level'])
    if 'voxel_opacity' in P:
        ns.set_editor_property('voxel_opacity', P['voxel_opacity'])
    try:
        sms.set_nanite_settings(m, ns, True)
        out[path] = 'set_nanite_settings'
    except Exception as e:  # noqa
        m.set_editor_property('nanite_settings', ns)
        out[path] = 'property:' + str(e)[:60]
    unreal.EditorAssetLibrary.save_loaded_asset(m)
RESULT = out
