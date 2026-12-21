"""カメラの質感（粒子・周辺減光・色収差・にじみ・階調）を、Post ボリュームへ入れる。何度流しても同じ。

params.json の "photolook": {項目名: 値} で上書きできる。値が [r,g,b,a] の配列なら Vector4（色の調整用）として入れる。
項目名は PostProcessSettings の名前（override_ は自動で立てる）。"photolook_off": true で入れた分を既定へ戻す。
"skylight": {項目名: 値} で空の光（SkyLight）の項目も変えられる（値が [r,g,b] なら色）。
"fill": {"intensity": 2.0, "color": [150,170,230], "pitch": -30, "off": false} で、影の面を持ち上げる弱い補助光（影なし）を足す。
低い太陽（高さ数度）の逆光では、太陽に背を向けた斜面に Lumen の空の光がほとんど届かず真っ黒になるため。
"""
import json
import os
import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
_pp = os.path.join(PROJ, 'Evidence', 'params.json')
PARAMS = json.load(open(_pp, encoding='utf-8')) if os.path.exists(_pp) else {}

DEFAULT = {
    'film_grain_intensity': 0.10,
    'scene_fringe_intensity': 0.3,
    'bloom_intensity': 0.35,
    'lens_flare_intensity': 0.0,
    'vignette_intensity': 0.35,
    'color_saturation': [0.94, 0.94, 0.94, 1.0],
}
PROFILE = dict(DEFAULT)
PROFILE.update(PARAMS.get('photolook', {}))
FILL_DEFAULT = {'intensity': 1.0, 'color': [160, 175, 225], 'pitch': -30.0}

ppv = None
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    if a.get_actor_label() == 'Post':
        ppv = a
applied, failed = {}, {}
if ppv is None:
    failed['*'] = 'Post volume not found'
else:
    st = ppv.get_editor_property('settings')
    fresh = unreal.PostProcessSettings()
    for name, value in PROFILE.items():
        try:
            if PARAMS.get('photolook_off'):
                v = fresh.get_editor_property(name)
                st.set_editor_property('override_' + name, False)
            elif isinstance(value, list):
                v = unreal.Vector4(*value)
                st.set_editor_property('override_' + name, True)
            else:
                v = value
                st.set_editor_property('override_' + name, True)
            st.set_editor_property(name, v)
            applied[name] = str(value)
        except Exception as e:
            failed[name] = str(e)[:80]
    ppv.set_editor_property('settings', st)
# 空の光（影の面を満たす青い空と、地面からの照り返し）
sky_applied = {}
SKY = dict(PARAMS.get('skylight', {}))     # 指定したときだけ変える（既定では触らない）
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    if a.get_class().get_name() == 'SkyLight' and SKY:
        c = a.get_component_by_class(unreal.SkyLightComponent)
        for name, value in SKY.items():
            try:
                if isinstance(value, list):
                    value = unreal.LinearColor(*value)
                c.set_editor_property(name, value)
                sky_applied[name] = str(value)
            except Exception as e:
                failed['sky.' + name] = str(e)[:80]
        c.recapture_sky()
# 補助光（Fill）: 太陽へ向かう向きに、影なしの弱い青白い光を置く
fill_state = None
FILL = None
if 'fill' in PARAMS:                         # 指定したときだけ足す／消す（実験の結果、既定では入れない）
    FILL = dict(FILL_DEFAULT)
    FILL.update(PARAMS['fill'])
if FILL is not None:
    sun = None
    fill = None
    for a in unreal.EditorLevelLibrary.get_all_level_actors():
        if a.get_class().get_name() == 'DirectionalLight':
            if a.get_actor_label() == 'Sun':
                sun = a
            elif a.get_actor_label() == 'Fill':
                fill = a
    if FILL.get('off') and fill is not None:
        unreal.EditorLevelLibrary.destroy_actor(fill)
        fill_state = 'removed'
    elif not FILL.get('off') and sun is not None:
        yaw = (sun.get_actor_rotation().yaw + 180.0) % 360.0
        if fill is None:
            fill = unreal.EditorLevelLibrary.spawn_actor_from_class(unreal.DirectionalLight, unreal.Vector(0, 0, 30000), unreal.Rotator(0, FILL.get('pitch', -30.0), yaw))
            fill.set_actor_label('Fill')
            fill.tags = ['Zanka:sky']
        fill.set_actor_rotation(unreal.Rotator(0, FILL.get('pitch', -30.0), yaw), False)
        fc = fill.get_component_by_class(unreal.DirectionalLightComponent)
        col = FILL.get('color', [150, 170, 230])
        fc.set_editor_property('intensity', FILL.get('intensity', 2.0))
        fc.set_editor_property('light_color', unreal.Color(r=col[0], g=col[1], b=col[2], a=255))
        fc.set_editor_property('cast_shadows', False)
        fc.set_editor_property('atmosphere_sun_light', False)
        try:
            fc.set_editor_property('forward_shading_priority', 0)
            sun.get_component_by_class(unreal.DirectionalLightComponent).set_editor_property('forward_shading_priority', 1)
        except Exception as e:
            failed['forward_shading_priority'] = str(e)[:80]
        fill_state = {'intensity': FILL.get('intensity', 2.0), 'yaw': round(yaw, 1), 'pitch': FILL.get('pitch', -30.0)}
saved = False
if PARAMS.get('save', True):
    # 保存しないと、遊ぶとき（ゲーム側）にこの質感が入らない。レベルは git に入れず、この道具で作り直す。
    saved = bool(unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level())
RESULT = {'applied': applied, 'sky': sky_applied, 'fill': fill_state, 'failed': failed, 'saved': saved}
print('ZANKA_PY_DONE', json.dumps(RESULT, ensure_ascii=False))
