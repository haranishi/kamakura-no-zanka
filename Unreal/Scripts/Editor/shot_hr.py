"""カメラを置いて、画面の写真を1枚撮る（HighResShot）。MCP も localhost も使わない＝委任先の sandbox からでも動く。
params.json の {"loc": [X,Y,Z] (cm), "rot": [pitch,yaw,roll] (度), "fov_h": 水平画角(度), "out": 保存先の絶対パス, "mult": 1, "shoot": true}。
shoot が false ならカメラを置くだけ（草の生成や光の落ち着きを待ってから撮るため。Tools/stills.py --settle）。
撮影は「次のフレーム」で行われるので、この命令が返った時点ではファイルはまだ無い。出現は呼び出し側（Tools/stills.py）が待つ。
"""
import json
import os
import unreal

P = json.load(open(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'), encoding='utf-8'))
loc = unreal.Vector(*P['loc'])
rot = unreal.Rotator(pitch=P['rot'][0], yaw=P['rot'][1], roll=P['rot'][2])
ok = unreal.ZankaSceneTools.set_perspective_viewport_camera(loc, rot, float(P['fov_h']))
RESULT = {'camera_set': bool(ok), 'shot': False}
if P.get('shoot', True):
    out = P['out']
    os.makedirs(os.path.dirname(out), exist_ok=True)
    if os.path.exists(out):
        os.remove(out)
    unreal.SystemLibrary.execute_console_command(None, 'HighResShot %s filename="%s"' % (P.get('mult', 1), out))
    RESULT = {'camera_set': bool(ok), 'shot': True, 'requested': out}
print('ZANKA_PY_DONE', RESULT)
