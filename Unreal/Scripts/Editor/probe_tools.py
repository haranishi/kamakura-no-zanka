import unreal
RESULT = {'has_scene_tools': hasattr(unreal, 'ZankaSceneTools'),
          'methods': [m for m in dir(unreal.ZankaSceneTools) if not m.startswith('_')][:12] if hasattr(unreal, 'ZankaSceneTools') else None,
          'fov_now': unreal.ZankaSceneTools.get_perspective_viewport_fov() if hasattr(unreal, 'ZankaSceneTools') else None,
          'level': unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).get_current_level().get_name() if True else None}
