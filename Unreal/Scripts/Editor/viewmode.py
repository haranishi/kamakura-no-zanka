"""エディタの透視ビューの表示モードを切り替える（試験用）。params.json の {"mode": "lit" | "unlit" | "wireframe" | "lightingonly" ...}。"""
import json
import os
import unreal

P = json.load(open(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'), encoding='utf-8'))
mode = P.get('mode', 'lit')
unreal.SystemLibrary.execute_console_command(None, 'viewmode ' + mode)
RESULT = {'viewmode': mode}
print('ZANKA_PY_DONE', RESULT)
