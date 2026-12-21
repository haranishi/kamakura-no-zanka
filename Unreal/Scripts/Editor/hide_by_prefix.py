"""ラベルの先頭が一致するアクターを、エディタ上だけ隠す／戻す（試験用）。params.json の {"hide_prefix": "Plants_", "hidden": true}。"""
import json
import os
import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
P = json.load(open(os.path.join(PROJ, 'Evidence', 'params.json'), encoding='utf-8'))
pre = P.get('hide_prefix', 'Plants_')
hid = bool(P.get('hidden', True))
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
n = 0
for a in eas.get_all_level_actors():
    if a.get_actor_label().startswith(pre):
        a.set_is_temporarily_hidden_in_editor(hid)
        n += 1
RESULT = {'prefix': pre, 'hidden': hid, 'count': n}
print('ZANKA_PY_DONE', RESULT)
