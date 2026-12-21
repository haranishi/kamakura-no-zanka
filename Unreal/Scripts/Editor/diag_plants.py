import math, unreal
eal = unreal.EditorAssetLibrary
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
for a in list(eas.get_all_level_actors()):
    if 'Zanka:diag' in [str(t) for t in a.tags]:
        eas.destroy_actor(a)
land = [a for a in eas.get_all_level_actors() if a.get_actor_label() == 'Landscape_Kamakura'][0]
PH = '/Game/Zanka/Meshes/PH'
items = [('grass_medium_01', 'b', 2.0), ('grass_medium_01', 'e', 2.0), ('grass_medium_01', 'j', 2.0), ('grass_medium_02', 'd', 1.6),
         ('grass_medium_02', 'e', 1.4), ('grass_medium_02', 'c', 1.6), ('fern_02', 'b', 1.2), ('shrub_04', 'a', 1.6)]
cx, cy = 14274.0, -11322.0
fx, fy = math.cos(math.radians(156)), math.sin(math.radians(156))   # 前
rx, ry = -fy, fx                                                     # 右
res = []
for i, (mid, letter, k) in enumerate(items):
    mesh = eal.load_asset('%s/%s_split/SM_%s_%s' % (PH, mid, mid, letter))
    off = (i - (len(items) - 1) / 2.0) * 120.0
    x = cx + fx * 700 + rx * off
    y = cy + fy * 700 + ry * off
    z = unreal.ZankaLandscapeBuilder.sample_height_cm(land, x, y)
    tfs = []
    for j in range(5):
        tfs.append(unreal.Transform(unreal.Vector(x + rx * j * 18, y + ry * j * 18, z), unreal.Rotator(0, 0, j * 70), unreal.Vector(100 * k, 100 * k, 100 * k)))
    a = unreal.ZankaSceneTools.spawn_instanced_mesh_actor(unreal.EditorLevelLibrary.get_editor_world(), mesh, tfs, 'Diag_%s_%s' % (mid, letter), 'Zanka:diag', 0.0, False)
    res.append([mid, letter, round(z, 1), a is not None])
RESULT = res
