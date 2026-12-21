"""PostProcessSettings の項目名と、いまの Post ボリュームの値を書き出す（調整の下調べ）。"""
import json
import unreal

keys = ('grain', 'vignette', 'fringe', 'bloom', 'lens_flare', 'tonemap', 'film_', 'white_', 'color_', 'depth_of_field', 'motion_blur',
        'ambient_occlusion', 'auto_exposure', 'sharpen', 'local_exposure', 'temperature', 'scene_color', 'chromatic')
st = unreal.PostProcessSettings()
names = [n for n in dir(st) if not n.startswith('_') and not n.startswith('override_') and any(k in n for k in keys)]
out = {'names': sorted(names)}
ppv = None
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    if a.get_actor_label() == 'Post':
        ppv = a
if ppv:
    cur = ppv.get_editor_property('settings')
    vals = {}
    for n in names:
        try:
            v = cur.get_editor_property(n)
            ov = None
            try:
                ov = cur.get_editor_property('override_' + n)
            except Exception:
                pass
            vals[n] = [str(v)[:60], ov]
        except Exception as e:
            vals[n] = ['ERR', None]
    out['current'] = vals
from pathlib import Path
out_path = Path(unreal.Paths.project_dir()) / '..' / 'Evidence' / 'tmp' / 'post_props.json'
out_path.parent.mkdir(parents=True, exist_ok=True)
out_path.write_text(json.dumps(out, ensure_ascii=False, indent=1))
print('ZANKA_PY_DONE', len(names))
