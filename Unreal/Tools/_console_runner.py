import json, traceback
from pathlib import Path
try:
    _scope = {"__name__": "__main__", "__file__": '/Volumes/Projects-4TB/development/kamakura-ue/Unreal/Scripts/Editor/set_fov.py'}
    exec(compile(Path('/Volumes/Projects-4TB/development/kamakura-ue/Unreal/Scripts/Editor/set_fov.py').read_text(), '/Volumes/Projects-4TB/development/kamakura-ue/Unreal/Scripts/Editor/set_fov.py', "exec"), _scope)
    _result = {"ok": True, "result": _scope.get("RESULT")}
except Exception:
    _result = {"ok": False, "error": traceback.format_exc()}
Path('/Volumes/Projects-4TB/development/kamakura-ue/Unreal/Evidence/python-result.json').write_text(json.dumps(_result, default=str, ensure_ascii=False, indent=2))
