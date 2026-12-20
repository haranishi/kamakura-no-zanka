"""撮影用の草・羊歯・低木（Evidence/scatter_plants.json）を、階層インスタンスで撒く。種類ごとに 1 アクター。
分割して取り込んだメッシュは 1/100 の大きさなので、倍率に 100 を掛ける。タグ Zanka:plants。何度でも作り直せる。"""
import json
import os
import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
eal = unreal.EditorAssetLibrary
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
les.load_level('/Game/Zanka/Maps/Kamakura_Escape')
data = json.load(open(os.path.join(PROJ, 'Evidence', 'scatter_plants.json'), encoding='utf-8'))
TAG = 'Zanka:plants'
for a in list(eas.get_all_level_actors()):
    if TAG in [str(t) for t in a.tags]:
        eas.destroy_actor(a)
land = [a for a in eas.get_all_level_actors() if a.get_actor_label() == 'Landscape_Kamakura'][0]
world = unreal.EditorLevelLibrary.get_editor_world()
notes, placed = [], {}
for key, items in data['variants'].items():
    mid, letter = key.split(':')
    mesh = eal.load_asset('/Game/Zanka/Meshes/PH/%s_split/SM_%s_%s' % (mid, mid, letter))
    if mesh is None:
        notes.append('メッシュ無し ' + key)
        continue
    tfs = []
    for n_cm, e_cm, yaw, sc in items:
        z = unreal.ZankaLandscapeBuilder.sample_height_cm(land, n_cm, e_cm)
        k = 100.0 * sc
        tfs.append(unreal.Transform(unreal.Vector(n_cm, e_cm, z), unreal.Rotator(0, 0, yaw), unreal.Vector(k, k, k)))
    shadow = mid == 'shrub_04'
    a = unreal.ZankaSceneTools.spawn_instanced_mesh_actor(world, mesh, tfs, 'Plants_%s_%s' % (mid, letter), TAG, 7000.0 if not shadow else 9000.0, shadow)
    placed[key] = len(tfs) if a else 0
les.save_current_level()
RESULT = {'placed': placed, 'notes': notes}
