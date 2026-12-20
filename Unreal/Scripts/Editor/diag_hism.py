import unreal
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
eal = unreal.EditorAssetLibrary
for a in eas.get_all_level_actors():
    if 'Zanka:diag' in [str(t) for t in a.tags] or a.get_actor_label().startswith('DiagHISM'):
        eas.destroy_actor(a)
ls = next(a for a in eas.get_all_level_actors() if a.get_class().get_name() == 'Landscape')
x, y = 14000.0, -10500.0
z = unreal.ZankaLandscapeBuilder.sample_height_cm(ls, x, y)
z = z[-1] if isinstance(z, (tuple, list)) else z
mesh = eal.load_asset('/Game/Zanka/Meshes/PH/island_tree_01/SM_island_tree_01')
world = unreal.EditorLevelLibrary.get_editor_world()
trs = [unreal.Transform(location=unreal.Vector(x, y + dy, z), rotation=unreal.Rotator(0, 0, 0), scale=unreal.Vector(2, 2, 2)) for dy in (0.0, 700.0, 1400.0)]
a = unreal.ZankaSceneTools.spawn_instanced_mesh_actor(world, mesh, trs, 'DiagHISM', 'Zanka:diag', 0.0, True)
RESULT = {'actor': str(a)}
