"""体の大きさを読む（カプセルと縮尺を決めるため）。params.json: {"meshes": [体のパス…]}。結果は RESULT（高さ cm・幅・材質の枠の名前）。"""
import json
import os

import unreal

P = json.load(open(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'), encoding='utf-8'))
RESULT = {}
for path in P['meshes']:
    mesh = unreal.EditorAssetLibrary.load_asset(path)
    if mesh is None:
        RESULT[path] = None
        continue
    b = mesh.get_bounds()
    RESULT[path] = {'origin': [round(v, 1) for v in (b.origin.x, b.origin.y, b.origin.z)],
                    'extent': [round(v, 1) for v in (b.box_extent.x, b.box_extent.y, b.box_extent.z)],
                    'top_cm': round(b.origin.z + b.box_extent.z, 1), 'bottom_cm': round(b.origin.z - b.box_extent.z, 1),
                    'slots': [str(m.material_slot_name) for m in mesh.materials],
                    'skeleton': mesh.skeleton.get_path_name() if mesh.skeleton else None}
print('ZANKA_PY_DONE', RESULT)
