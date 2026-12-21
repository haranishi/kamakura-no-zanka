"""序幕のレベルを開き、透視ビューを実時間描画にする。params.json の {"level": "/Game/..."} で別のレベルも開ける。"""
import json, os, unreal
P = json.load(open(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'), encoding='utf-8'))
lv = P.get('level', '/Game/Zanka/Maps/Kamakura_Escape')
ok = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).load_level(lv)
rt = unreal.ZankaSceneTools.set_perspective_viewport_realtime(True)
RESULT = {'loaded': ok, 'level': lv, 'realtime': rt}
