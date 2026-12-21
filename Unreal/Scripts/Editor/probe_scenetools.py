"""ZankaSceneTools（プロジェクト自作の C++ ヘルパー）のカメラ関連の説明文を読む（読み取りのみ）。"""
import unreal
out = {}
for n in ['set_perspective_viewport_camera', 'set_perspective_viewport_fov', 'set_perspective_viewport_realtime']:
    out[n] = str(getattr(unreal.ZankaSceneTools, n).__doc__)[:400]
RESULT = out
print('ZANKA_PY_DONE')
