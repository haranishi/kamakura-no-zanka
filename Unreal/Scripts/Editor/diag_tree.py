"""木の葉が出ない原因の切り分け: 1本だけ置いて、葉の材質を単色に替えた版と並べる。"""
import unreal
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
eal = unreal.EditorAssetLibrary
for a in eas.get_all_level_actors():
    if 'Zanka:diag' in [str(t) for t in a.tags]:
        eas.destroy_actor(a)
ls = next(a for a in eas.get_all_level_actors() if a.get_class().get_name() == 'Landscape')
x, y = 14000.0, -10500.0
z = unreal.ZankaLandscapeBuilder.sample_height_cm(ls, x, y)
z = z[-1] if isinstance(z, (tuple, list)) else z
mesh = eal.load_asset('/Game/Zanka/Meshes/PH/island_tree_01/SM_island_tree_01')
out = {'ground_z_cm': z}
for k, dy in enumerate((0.0, 700.0)):
    a = eas.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(x, y + dy, z))
    a.tags = ['Zanka:diag']
    a.static_mesh_component.set_static_mesh(mesh)
    a.set_actor_scale3d(unreal.Vector(2.0, 2.0, 2.0))
    if k == 1:
        # 葉のスロットを単色の標準材質に替える
        slots = [str(s.get_editor_property('material_slot_name')) for s in mesh.get_editor_property('static_materials')]
        out['slots'] = slots
        basic = eal.load_asset('/Engine/BasicShapes/BasicShapeMaterial')
        for i, nm in enumerate(slots):
            if nm.endswith('leaves'):
                a.static_mesh_component.set_material(i, basic)
RESULT = out
