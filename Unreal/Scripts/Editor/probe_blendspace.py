"""作ったブレンドスペースの中身を読んで書き出す（動いているか確かめる用）。"""
import json, os, unreal
PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
out = {}
bs = unreal.EditorAssetLibrary.load_asset('/Game/Zanka/Characters/hero/BS_hero_Locomotion')
out['class'] = bs.get_class().get_name() if bs else None
if bs:
    out['attrs'] = sorted(a for a in dir(bs) if not a.startswith('_') and not callable(getattr(bs, a, None)))
    for name in ('blend_parameters', 'sample_data', 'interpolation_time', 'target_weight_interpolation_speed_per_sec', 'notify_trigger_mode', 'blend_samples', 'skeleton'):
        try:
            v = bs.get_editor_property(name)
            out[name] = str(v)[:1500]
        except Exception as e:
            out[name] = 'ERR ' + str(e)[:120]
    try:
        out['length'] = bs.get_editor_property('sequence_length')
    except Exception as e:
        out['length'] = 'ERR ' + str(e)[:100]
    try:
        out['play_length'] = bs.get_play_length()
    except Exception as e:
        out['play_length'] = 'ERR ' + str(e)[:100]
os.makedirs(os.path.join(PROJ, 'Evidence', 'tmp'), exist_ok=True)
json.dump(out, open(os.path.join(PROJ, 'Evidence', 'tmp', 'probe_blendspace.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ZANKA_PY_DONE')
