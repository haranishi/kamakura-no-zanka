"""読み取りだけ: ビューポートの視野角などを変える手段があるかを確かめる。"""
import unreal
out = {}
for cname in ('LevelEditorViewportSettings', 'EditorViewportSettings'):
    c = getattr(unreal, cname, None)
    out[cname] = sorted(m for m in dir(c) if not m.startswith('_') and any(k in m.lower() for k in ('fov', 'angle', 'realtime', 'resolution', 'camera'))) if c else None
ues = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
out['ues'] = sorted(m for m in dir(ues) if not m.startswith('_') and 'viewport' in m.lower() or 'camera' in m.lower())
try:
    s = unreal.get_default_object(unreal.LevelEditorViewportSettings)
    out['fov_value'] = s.get_editor_property('fov_angle') if hasattr(s, 'get_editor_property') else None
except Exception as e:
    out['fov_err'] = str(e)[:200]
RESULT = out
