"""いま開いているレベルと、未保存の資産を保存する。"""
import unreal

les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
ok_level = les.save_current_level()
ok_all = unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
RESULT = {'level_saved': bool(ok_level), 'dirty_packages_saved': bool(ok_all)}
print('ZANKA_PY_DONE', RESULT)
