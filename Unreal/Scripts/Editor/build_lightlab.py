"""光の実験場: 空・太陽・霧・雲・露出を試す小さなレベルを作る（地図とは関係ない・何度でも作り直せる）。"""
import unreal

LEVEL = '/Game/Zanka/Maps/LightLab'
log = []

def note(msg):
    log.append(msg)

les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
if unreal.EditorAssetLibrary.does_asset_exist(LEVEL):
    les.load_level(LEVEL)
    for a in eas.get_all_level_actors():
        if a.get_class().get_name() not in ('WorldSettings', 'Brush', 'DefaultPhysicsVolume', 'GameplayDebuggerPlayerManager'):
            eas.destroy_actor(a)
else:
    les.new_level(LEVEL)

def spawn(cls, loc=(0, 0, 0), rot=(0, 0, 0), label=None):
    a = eas.spawn_actor_from_class(cls, unreal.Vector(*loc), unreal.Rotator(rot[2], rot[1], rot[0]))  # roll, pitch, yaw の順に注意
    if label:
        a.set_actor_label(label)
    return a

def setp(obj, name, value):
    try:
        obj.set_editor_property(name, value)
    except Exception as e:  # noqa
        note('setp失敗 %s.%s: %s' % (obj.get_class().get_name(), name, str(e)[:120]))

# 地面と目印（エンジン付属の基本形を参照するだけ）
mesh_plane = unreal.EditorAssetLibrary.load_asset('/Engine/BasicShapes/Plane.Plane')
mesh_cube = unreal.EditorAssetLibrary.load_asset('/Engine/BasicShapes/Cube.Cube')
mesh_cone = unreal.EditorAssetLibrary.load_asset('/Engine/BasicShapes/Cone.Cone')
ground = spawn(unreal.StaticMeshActor, label='Ground')
gc = ground.static_mesh_component
gc.set_static_mesh(mesh_plane)
ground.set_actor_scale3d(unreal.Vector(400, 400, 1))
for i, (x, y, s) in enumerate([(3000, -500, 6), (5200, 1200, 9), (7000, -1500, 12), (9000, 800, 15), (1500, 900, 3)]):
    c = spawn(unreal.StaticMeshActor, loc=(x, y, 50 * s), label='Block%d' % i)
    c.static_mesh_component.set_static_mesh(mesh_cube)
    c.set_actor_scale3d(unreal.Vector(s * 0.9, s * 0.9, s))
for i, (x, y) in enumerate([(2200, -900), (2600, 600), (4000, 300), (6000, 1800), (800, -400)]):
    t = spawn(unreal.StaticMeshActor, loc=(x, y, 250), label='Cone%d' % i)
    t.static_mesh_component.set_static_mesh(mesh_cone)
    t.set_actor_scale3d(unreal.Vector(3, 3, 5))

# 太陽（低い夕日）。pitch=-7 度で地平線の少し上。yaw で向きを決める
sun = spawn(unreal.DirectionalLight, rot=(0, -7, 200), label='Sun')
sc = sun.get_component_by_class(unreal.DirectionalLightComponent)
setp(sc, 'intensity', 10.0)
setp(sc, 'atmosphere_sun_light', True)
setp(sc, 'cast_shadows', True)
setp(sc, 'cast_cloud_shadows', True)
setp(sc, 'light_source_angle', 0.5357)

spawn(unreal.SkyAtmosphere, label='SkyAtmosphere')
sky = spawn(unreal.SkyLight, loc=(0, 0, 500), label='SkyLight')
skc = sky.get_component_by_class(unreal.SkyLightComponent)
setp(skc, 'real_time_capture', True)
setp(skc, 'intensity', 1.0)

fog = spawn(unreal.ExponentialHeightFog, loc=(0, 0, 0), label='Fog')
fc = fog.get_component_by_class(unreal.ExponentialHeightFogComponent)
setp(fc, 'fog_density', 0.015)
setp(fc, 'fog_height_falloff', 0.2)
setp(fc, 'enable_volumetric_fog', True)
setp(fc, 'volumetric_fog_distance', 60000.0)

cloud = spawn(unreal.VolumetricCloud, label='Clouds')
cc = cloud.get_component_by_class(unreal.VolumetricCloudComponent)
mat = unreal.EditorAssetLibrary.load_asset('/Engine/EngineSky/VolumetricClouds/m_SimpleVolumetricCloud_Inst.m_SimpleVolumetricCloud_Inst')
if mat:
    setp(cc, 'material', mat)
else:
    note('雲の材質が見つからない')

ppv = spawn(unreal.PostProcessVolume, label='Post')
setp(ppv, 'unbound', True)
st = ppv.get_editor_property('settings')
try:
    st.set_editor_property('override_auto_exposure_method', True)
    st.set_editor_property('auto_exposure_method', unreal.AutoExposureMethod.AEM_MANUAL)
    st.set_editor_property('override_auto_exposure_bias', True)
    st.set_editor_property('auto_exposure_bias', 11.0)
    ppv.set_editor_property('settings', st)
except Exception as e:  # noqa
    note('post失敗: ' + str(e)[:160])

les.save_current_level()
RESULT = {'level': LEVEL, 'actors': len(eas.get_all_level_actors()), 'notes': log}
