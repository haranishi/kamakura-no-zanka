"""開いている地図の物を、Zanka: の印ごとに数える（読み取りのみ）。"""
import collections
from pathlib import Path
import runpy
import unreal

ROOT = Path(unreal.Paths.project_dir()).resolve().parent
MAP = runpy.run_path(str(ROOT / 'Scripts/Editor/zk_map.py'))['Map'](ROOT)
if MAP.selected or 'level' in MAP.params:
    MAP.open_level(level=MAP.params.get('level'))

actors = collections.Counter()
instances = collections.Counter()
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    tags = [str(t) for t in a.tags if str(t).startswith('Zanka:')] or ['(印なし)']
    n = 0
    for c in a.get_components_by_class(unreal.InstancedStaticMeshComponent):
        n += c.get_instance_count()
    for t in tags:
        actors[t] += 1
        instances[t] += n
RESULT = {t: [actors[t], instances[t]] for t in sorted(actors)}
print('ZANKA_PY_DONE')
