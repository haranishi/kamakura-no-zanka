"""level の明示指定を優先し、透視ビューを実時間描画にする。"""
from pathlib import Path
import runpy
import unreal

ROOT = Path(unreal.Paths.project_dir()).resolve().parent
MAP = runpy.run_path(str(ROOT / 'Scripts/Editor/zk_map.py'))['Map'](ROOT)
lv = MAP.params.get('level', MAP.level)
MAP.open_level(level=lv)
rt = unreal.ZankaSceneTools.set_perspective_viewport_realtime(True)
RESULT = {'loaded': True, 'level': lv, 'realtime': rt}
print('ZANKA_PY_DONE')
