"""SkyLight の下半球まわりを読む／試験的に変える（保存しない）。params.json の {"lower_color": [r,g,b] または null, "lower_is_black": true/false, "intensity": 数, "recapture": true}"""
import json
import os
import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
P = json.load(open(os.path.join(PROJ, 'Evidence', 'params.json'), encoding='utf-8'))
sk = None
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    if a.get_class().get_name() == 'SkyLight':
        sk = a
c = sk.get_component_by_class(unreal.SkyLightComponent)
if P.get('lower_color') is not None:
    c.set_editor_property('lower_hemisphere_color', unreal.LinearColor(*P['lower_color'], 1.0))
if 'lower_is_black' in P:
    c.set_editor_property('lower_hemisphere_is_black', bool(P['lower_is_black']))
if P.get('intensity') is not None:
    c.set_editor_property('intensity', float(P['intensity']))
if P.get('recapture'):
    c.recapture_sky()
lc = c.get_editor_property('lower_hemisphere_color')
RESULT = {'lower_is_black': bool(c.get_editor_property('lower_hemisphere_is_black')), 'lower_color': [lc.r, lc.g, lc.b, lc.a],
          'intensity': c.get_editor_property('intensity')}
print('ZANKA_PY_DONE')
