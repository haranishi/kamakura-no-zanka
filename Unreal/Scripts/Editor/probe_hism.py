import unreal
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
a = eas.spawn_actor_from_class(unreal.Actor, unreal.Vector(0, 0, 0))
out = {'actor_methods': [m for m in dir(a) if 'component' in m.lower()]}
try:
    comp = unreal.new_object(unreal.HierarchicalInstancedStaticMeshComponent, outer=a)
    out['new_object'] = str(comp)
    out['comp_methods'] = [m for m in dir(comp) if 'instance' in m.lower()][:30]
    try:
        a.set_root_component(comp)
        out['root_set'] = True
    except Exception as e:
        out['root_err'] = str(e)[:150]
    try:
        comp.register_component()
        out['registered'] = True
    except Exception as e:
        out['reg_err'] = str(e)[:150]
except Exception as e:
    out['new_err'] = str(e)[:200]
eas.destroy_actor(a)
RESULT = out
