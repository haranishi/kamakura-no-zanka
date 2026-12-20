import json, os, unreal
p = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'))
P = json.load(open(p, encoding='utf-8')) if os.path.exists(p) else {}
ok = unreal.ZankaSceneTools.set_perspective_viewport_fov(P.get('fov_h', 69.8))
RESULT = {'ok': ok, 'fov_now': unreal.ZankaSceneTools.get_perspective_viewport_fov()}
