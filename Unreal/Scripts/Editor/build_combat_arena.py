"""稽古場だけを作り直す。序幕の設定や共有の柵・材質は変更しない。"""
import json
import math
from pathlib import Path

import unreal as u

ARENA = '/Game/Zanka/Maps/Combat_Arena'
STORY = '/Game/Zanka/Maps/Kamakura_Escape'
TAG = 'Zanka:Arena'
ROOT = Path(u.Paths.project_dir()).resolve().parent
levels = u.get_editor_subsystem(u.LevelEditorSubsystem)
actors = u.get_editor_subsystem(u.EditorActorSubsystem)
editor = u.get_editor_subsystem(u.UnrealEditorSubsystem)
assets = u.EditorAssetLibrary
RESULT = {'map': ARENA}


def load(path):
    asset = assets.load_asset(path)
    if not asset:
        raise RuntimeError('資産がありません ' + path)
    return asset


def spawn(cls, label, pos=(0, 0, 0), yaw=0, pitch=0, tags=()):
    actor = actors.spawn_actor_from_class(cls, u.Vector(*pos), u.Rotator(roll=0, pitch=pitch, yaw=yaw))
    if not actor:
        raise RuntimeError('配置できません ' + label)
    actor.tags = [TAG, *tags]
    actor.set_actor_label(label)
    return actor


def soil():
    # 序幕の土の層と同じ 2.8 m 周期。平面には地形の重みマスクがないので専用の子材質にする。
    folder, name = '/Game/Zanka/Materials', 'MI_ArenaSoil'
    path = folder + '/' + name
    if assets.does_asset_exist(path):
        mat = load(path)
    else:
        mat = u.AssetToolsHelpers.get_asset_tools().create_asset(
            name, folder, u.MaterialInstanceConstant, u.MaterialInstanceConstantFactoryNew())
    mat.set_editor_property('parent', load(folder + '/Kit/M_Kit_Tiled'))
    mel = u.MaterialEditingLibrary
    for param, suffix in [('BaseColor', 'D'), ('Normal', 'N'), ('ARM', 'ARM')]:
        tex = load('/Game/Zanka/Textures/PH/rocky_trail/T_rocky_trail_' + suffix)
        if not mel.set_material_instance_texture_parameter_value(mat, param, tex):
            raise RuntimeError('土の質感を設定できません ' + param)
    mel.set_material_instance_scalar_parameter_value(mat, 'Tile', 40.0 / 2.8)
    mel.set_material_instance_vector_parameter_value(mat, 'Tint', u.LinearColor(.66, .59, .39, 1))
    mel.update_material_instance(mat)
    if not assets.save_loaded_asset(mat, only_if_is_dirty=False):
        raise RuntimeError('土の材質を保存できません')
    return mat


def mesh(label, asset, pos, scale, yaw=0, solid=True):
    a = spawn(u.StaticMeshActor, label, pos, yaw)
    c = a.static_mesh_component
    c.set_static_mesh(asset)
    a.set_actor_scale3d(u.Vector(*scale))
    c.set_collision_profile_name('BlockAll' if solid else 'NoCollision')
    c.set_collision_enabled(u.CollisionEnabled.QUERY_AND_PHYSICS if solid else u.CollisionEnabled.NO_COLLISION)
    return c


def court():
    cube = load('/Engine/BasicShapes/Cube.Cube')
    mesh('ArenaSoil', cube, (0, 0, -50), (40, 40, 1)).set_material(0, soil())
    fence = load('/Game/Zanka/Meshes/Kit/SM_Wall_Fence_A')
    bounds = fence.get_bounds()
    size, center = bounds.box_extent, bounds.origin
    count = math.ceil(4000 / (2 * size.x))
    step = 4000 / count
    sx, sz = step / (2 * size.x), 140 / (2 * size.z)
    for side, (x, y) in enumerate(((1, 0), (0, 1), (-1, 0), (0, -1))):
        yaw = 90 * side
        # 一辺に一つの連続した判定を置き、高速の突きでも継ぎ目に引っかからないようにする。
        wall = mesh('Boundary%d' % side, cube, (-y * 1990, x * 1990, 70), (40, .2, 1.4), yaw)
        wall.set_visibility(False)
        wall.set_editor_property('hidden_in_game', True)
        for i in range(count):
            along = (i + .5) * step - 2000 - center.x * sx
            across = 1990 - center.y
            pos = (along * x - across * y, along * y + across * x, (size.z - center.z) * sz)
            mesh('Fence%d_%02d' % (side, i), fence, pos, (sx, 1, sz), yaw, False)
    RESULT['fences'] = count * 4
    spawn(u.PlayerStart, 'ArenaStart', (-650, 0, 100))
    for index, pos in enumerate(((350, 0, 100), (550, -440, 100), (550, 440, 100))):
        spawn(u.TargetPoint, 'Foe%d' % index, pos, 180, tags=('Zanka:Foe%d' % index,))
    RESULT['starts'] = 3


def sky():
    # build_s1.py の sky の既定値を使う。別の地図の命令箱の引数は引き継がない。
    scene = json.loads((ROOT / 'Generated/kamakura-escape/scene.json').read_text(encoding='utf8'))
    bearing = (250.0 + scene['atmosphere']['sun']['turn_deg']) % 360
    # 稽古場は相手の動きを読む場所。序幕と同じ夕日（高さ 3 度）だと地面が黒く沈み、敵が見えない（2026-12-22 の通し画）。日を上げて露出を 1 段明るくする。
    sun = spawn(u.DirectionalLight, 'Sun', yaw=(bearing + 180) % 360, pitch=-11)
    sc = sun.get_component_by_class(u.DirectionalLightComponent)
    sc.set_editor_property('intensity', 10.0)
    # 向きのある光が 2 つあると、半透明と霧に使う 1 つをエンジンが選べず、画面に警告の文字が出る。日を優先にする。
    sc.set_editor_property('forward_shading_priority', 1)
    sc.set_editor_property('atmosphere_sun_light', True)
    sc.set_editor_property('cast_shadows', True)
    sc.set_editor_property('cast_cloud_shadows', True)
    sc.set_editor_property('light_source_angle', .6)
    fill = spawn(u.DirectionalLight, 'Fill', yaw=bearing, pitch=-38)
    fc = fill.get_component_by_class(u.DirectionalLightComponent)
    fc.set_editor_property('intensity', 3.0)
    fc.set_editor_property('light_color', u.Color(r=140, g=120, b=200, a=255))
    fc.set_editor_property('cast_shadows', False)
    fc.set_editor_property('atmosphere_sun_light', False)
    spawn(u.SkyAtmosphere, 'SkyAtmosphere')
    sk = spawn(u.SkyLight, 'SkyLight', (0, 0, 20000)).get_component_by_class(u.SkyLightComponent)
    sk.set_editor_property('real_time_capture', True)
    sk.set_editor_property('intensity', 2.0)
    fog = spawn(u.ExponentialHeightFog, 'Fog').get_component_by_class(u.ExponentialHeightFogComponent)
    fog.set_editor_property('fog_density', .012)
    fog.set_editor_property('fog_height_falloff', .15)
    fog.set_editor_property('enable_volumetric_fog', True)
    fog.set_editor_property('volumetric_fog_distance', 60000.)
    cloud = spawn(u.VolumetricCloud, 'Clouds').get_component_by_class(u.VolumetricCloudComponent)
    cloud.set_editor_property('material', load('/Engine/EngineSky/VolumetricClouds/m_SimpleVolumetricCloud_Inst.m_SimpleVolumetricCloud_Inst'))
    post = spawn(u.PostProcessVolume, 'Post')
    post.set_editor_property('unbound', True)
    settings = post.get_editor_property('settings')
    settings.set_editor_property('override_auto_exposure_method', True)
    settings.set_editor_property('auto_exposure_method', u.AutoExposureMethod.AEM_MANUAL)
    settings.set_editor_property('override_auto_exposure_bias', True)
    settings.set_editor_property('auto_exposure_bias', 9.)
    post.set_editor_property('settings', settings)
    RESULT['sun_bearing'] = bearing


def current():
    return editor.get_editor_world().get_path_name().split('.')[0]


# 同時編集中の地図を勝手に保存したり破棄したりしない。
if u.EditorLoadingAndSavingUtils.get_dirty_map_packages():
    raise RuntimeError('未保存の地図があるため、地図を切り替えません')
try:
    open_arena = levels.load_level if assets.does_asset_exist(ARENA) else levels.new_level
    if not open_arena(ARENA) or current() != ARENA:
        raise RuntimeError('稽古場を開けません')
    for item in actors.get_all_level_actors():
        if TAG in map(str, item.tags) and not actors.destroy_actor(item):
            raise RuntimeError('以前の稽古場の部品を外せません')
    court()
    sky()
    editor.get_editor_world().get_world_settings().set_editor_property('default_game_mode', u.ZankaGameMode)
    if current() != ARENA or not levels.save_current_level():
        raise RuntimeError('稽古場を保存できません')
    RESULT['saved'] = True
finally:
    if current() != STORY and not levels.load_level(STORY):
        raise RuntimeError('序幕を開き直せません')
    RESULT['restored'] = current()
    if RESULT['restored'] != STORY:
        raise RuntimeError('序幕に戻っていません')
print('ZANKA_PY_DONE', RESULT)
