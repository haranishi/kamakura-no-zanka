import unreal
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
n = 0
for a in eas.get_all_level_actors():
    if 'Zanka:diag' in [str(t) for t in a.tags] or a.get_actor_label().startswith('DiagHISM'):
        eas.destroy_actor(a); n += 1
unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
RESULT = {'removed': n}
