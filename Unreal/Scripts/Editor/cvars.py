"""コンソール変数を設定する。params.json の {"cvars": {"名前": 値}}。静止画の撮影前に使う。"""
import json, os, unreal
p = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'))
P = json.load(open(p, encoding='utf-8'))
for k, v in P.get('cvars', {}).items():
    unreal.SystemLibrary.execute_console_command(None, '%s %s' % (k, v))
RESULT = {'set': P.get('cvars', {})}
