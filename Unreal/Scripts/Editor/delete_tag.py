"""タグが一致するアクターを、エディタ上だけ消す（試験用・保存しない。戻すときはレベルを読み込み直す）。params.json の {"tag": "Zanka:fx"}。"""
import json
import os
import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
P = json.load(open(os.path.join(PROJ, 'Evidence', 'params.json'), encoding='utf-8'))
tag = P.get('tag', 'Zanka:fx')
cls = P.get('class')
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
n = 0
for a in list(eas.get_all_level_actors()):
    ok = tag in [str(t) for t in a.tags] if tag else False
    if cls and a.get_class().get_name() == cls:
        ok = True
    if ok:
        eas.destroy_actor(a)
        n += 1
RESULT = {'tag': tag, 'class': cls, 'deleted': n}
print('ZANKA_PY_DONE')
