"""Post ボリュームの露出まわりの値を読む（読み取りのみ）。"""
import unreal
ppv = None
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    if a.get_actor_label() == 'Post':
        ppv = a
st = ppv.get_editor_property('settings')
names = ['auto_exposure_method', 'auto_exposure_bias', 'auto_exposure_min_brightness', 'auto_exposure_max_brightness',
         'auto_exposure_low_percent', 'auto_exposure_high_percent', 'auto_exposure_speed_up', 'auto_exposure_speed_down',
         'auto_exposure_histogram_log_min', 'auto_exposure_histogram_log_max', 'tonemapping_method', 'film_slope', 'film_toe',
         'film_shoulder', 'film_black_clip', 'film_white_clip', 'white_temp', 'white_tint', 'bloom_intensity', 'film_grain_intensity']
out = {}
for n in names:
    try:
        out[n] = [str(st.get_editor_property(n)), bool(st.get_editor_property('override_' + n))]
    except Exception as e:
        out[n] = 'ERR ' + str(e)[:50]
out['unbound'] = bool(ppv.get_editor_property('unbound'))
RESULT = out
print('ZANKA_PY_DONE')
