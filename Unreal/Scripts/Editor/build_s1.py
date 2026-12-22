"""書き出した地図を段ごとに組み立てる。map の省略時は序幕。

使い方（ue_run.py 経由）: Evidence/params.json の {"stages": ["level","landscape","sky","sea","hills"]} で段階を選ぶ。
各段階は、自分が前に作った物（タグ Zanka:<段階>）を消してから作り直す。座標は scene.json の 東・北・上(m) を
UE の X=北, Y=東, Z=上 (cm) へ換える。
"""
import math
import os
from pathlib import Path
import runpy
import unreal

ROOT = Path(unreal.Paths.project_dir()).resolve().parent
zk = runpy.run_path(str(ROOT / 'Scripts/Editor/zk_map.py'))
looks = runpy.run_path(str(ROOT / 'Scripts/Editor/map_looks.py'))
MAP = zk['Map'](ROOT)
GEN = MAP.generated
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
mel = unreal.MaterialEditingLibrary
notes = []
done = {}

PARAMS = MAP.params
STAGES = PARAMS.get('stages', ['level', 'landscape', 'sky', 'sea', 'hills'])
if 'tune' in STAGES and not MAP.prologue:
    raise ValueError('tune は序幕専用です')
scene = MAP.scene()
atm = scene['atmosphere']
look = looks['look_for'](atm, PARAMS, MAP.prologue)


def tag_of(stage):
    return 'Zanka:' + stage


def clear_stage(stage):
    n = 0
    for a in eas.get_all_level_actors():
        if tag_of(stage) in [str(t) for t in a.tags]:
            eas.destroy_actor(a)
            n += 1
    return n


def spawn(cls, stage, label, loc=(0, 0, 0), rot=(0, 0, 0)):
    """rot = (roll, pitch, yaw) 度"""
    a = eas.spawn_actor_from_class(cls, unreal.Vector(*loc), unreal.Rotator(roll=rot[0], pitch=rot[1], yaw=rot[2]))
    a.set_actor_label(label)
    a.tags = [tag_of(stage)]
    return a


def setp(obj, name, value):
    try:
        obj.set_editor_property(name, value)
    except Exception as e:  # noqa
        notes.append('setp失敗 %s.%s: %s' % (obj.get_class().get_name(), name, str(e)[:100]))


def load(path):
    a = eal.load_asset(path)
    if a is None:
        notes.append('アセット無し: ' + path)
    return a


# ---------------------------------------------------------------- level
world = MAP.open_level(create='level' in STAGES)
if 'level' in STAGES:
    done['level'] = MAP.level


def set_sky_reach(volume):
    settings = volume.get_editor_property('settings')
    for key in ('lumen_scene_view_distance', 'lumen_max_trace_distance'):
        settings.set_editor_property('override_' + key, True)
        settings.set_editor_property(key, look['sky_reach_m'] * 100.)
    volume.set_editor_property('settings', settings)


# ---------------------------------------------------------------- landscape
if 'landscape' in STAGES:
    terrain = zk['Landscape'](scene['world'])
    mat = load(MAP.landscape_material)
    if not mat and not MAP.prologue:
        raise RuntimeError('先に地面の材質を作ってください: ' + MAP.landscape_material)
    n_removed = 0
    for a in eas.get_all_level_actors():
        if a.get_class().get_name() == 'Landscape':
            eas.destroy_actor(a)
            n_removed += 1
    layers = []
    for sc in scene['surface_classes']:
        li = unreal.ZankaLandscapeLayerInput()
        li.set_editor_property('layer_name', sc['name'])
        li.set_editor_property('mask_png_path', os.path.join(GEN, sc['mask']))
        li.set_editor_property('no_weight_blend', False)
        layers.append(li)
    actor, err = unreal.ZankaLandscapeBuilder.import_landscape(
        world, os.path.join(GEN, 'height_r16.raw'), terrain.size,
        unreal.Vector(*terrain.origin_cm), unreal.Vector(*terrain.scale_cm),
        layers, mat, '/Game/Zanka/Landscape/LayerInfos')
    if actor is None:
        raise RuntimeError('Landscape 失敗: ' + str(err))
    actor.set_actor_label(MAP.landscape_label)
    actor.tags = [tag_of('landscape')]
    zs = {}
    for group in ('sites', 'places'):
        for i, site in enumerate(scene.get(group, [])):
            sid = str(site.get('id', i))
            if group == 'places':
                sid = 'place:' + sid
            try:
                z = zk['sample_height_cm'](actor, site['north'] * 100., site['east'] * 100.)
                zs[sid] = {'height_m': round(z / 100., 2) if z is not None else None,
                           'expected_m': round(site['up'], 2)}
            except Exception as e:
                zs[sid] = str(e)[:120]
    done['landscape'] = {'removed_old': n_removed, 'heights': zs, 'error': str(err)}

# ---------------------------------------------------------------- grass
if 'landscape' in STAGES or 'grass' in STAGES:
    # 自動で生える草の高さは、レベルに保存した記録で決まる。地形を取り込んだ直後の記録は壊れていることがある。
    # 作れなかったときは None が返る。
    if 'landscape' in STAGES or any(a.get_actor_label() == MAP.landscape_label for a in eas.get_all_level_actors()):
        checked, worst = unreal.ZankaLandscapeBuilder.rebuild_grass_maps(MAP.landscape()) or (0, 0.)
        done['grass'] = {'checked': checked, 'worst_cm': round(worst, 2)}
        if not checked or worst > 2.:
            raise RuntimeError('草の高さの記録が地形と合わない: %s' % done['grass'])
    else:
        done['grass'] = '地形がまだ無いので見ていない'

# ---------------------------------------------------------------- sky
if 'sky' in STAGES:
    clear_stage('sky')
    sun_bearing = look['sun_azimuth_deg'] % 360.
    elev = look['sun_elevation_deg']
    # 光の進む向き = 太陽の反対。UE の Yaw = 北から時計回り
    light_yaw = (sun_bearing + 180.0) % 360.0
    sun = spawn(unreal.DirectionalLight, 'sky', 'Sun', rot=(0, -elev, light_yaw))
    sc = sun.get_component_by_class(unreal.DirectionalLightComponent)
    setp(sc, 'intensity', look['sun_intensity'])
    if not MAP.prologue:
        setp(sc, 'forward_shading_priority', 1)
    if not MAP.prologue and 'sun_color' in look:
        r, g, b = look['sun_color']
        setp(sc, 'light_color', unreal.Color(r=r, g=g, b=b, a=255))
    setp(sc, 'atmosphere_sun_light', True)
    setp(sc, 'cast_shadows', True)
    setp(sc, 'cast_cloud_shadows', True)
    setp(sc, 'light_source_angle', look['sun_source_angle'])
    fill = spawn(unreal.DirectionalLight, 'sky', 'Fill', rot=(0, -look['fill_pitch_deg'], sun_bearing))
    fc_ = fill.get_component_by_class(unreal.DirectionalLightComponent)
    setp(fc_, 'intensity', look['fill_intensity'])
    r, g, b = look['fill_color']
    setp(fc_, 'light_color', unreal.Color(r=r, g=g, b=b, a=255))
    setp(fc_, 'cast_shadows', False)
    setp(fc_, 'atmosphere_sun_light', False)
    air = spawn(unreal.SkyAtmosphere, 'sky', 'SkyAtmosphere')
    if not MAP.prologue:
        # 太陽の色は地面に届く光の色。空まで同じ色で照らすと、青に黄が混ざって緑がかる。
        setp(air.get_component_by_class(unreal.SkyAtmosphereComponent), 'sky_and_aerial_perspective_luminance_factor',
             unreal.LinearColor(*looks['white_sky'](look['sun_color']), 1.))
    sk = spawn(unreal.SkyLight, 'sky', 'SkyLight', loc=(0, 0, 20000))
    skc = sk.get_component_by_class(unreal.SkyLightComponent)
    setp(skc, 'real_time_capture', True)
    setp(skc, 'intensity', look['skylight_intensity'])
    fog = spawn(unreal.ExponentialHeightFog, 'sky', 'Fog', loc=(0, 0, 0))
    fc = fog.get_component_by_class(unreal.ExponentialHeightFogComponent)
    setp(fc, 'fog_density', look['fog_density'])
    setp(fc, 'fog_height_falloff', look['fog_falloff'])
    if not MAP.prologue and 'fog_color' in look:
        rgb = [(channel / 255.) ** 2.2 for channel in look['fog_color']]
        setp(fc, 'fog_inscattering_luminance', unreal.LinearColor(*rgb, 1.))
    setp(fc, 'enable_volumetric_fog', True)
    setp(fc, 'volumetric_fog_distance', 60000.0)
    cloud = spawn(unreal.VolumetricCloud, 'sky', 'Clouds')
    cc = cloud.get_component_by_class(unreal.VolumetricCloudComponent)
    cmat = load('/Engine/EngineSky/VolumetricClouds/m_SimpleVolumetricCloud_Inst.m_SimpleVolumetricCloud_Inst')
    if cmat:
        setp(cc, 'material', cmat)
    ppv = spawn(unreal.PostProcessVolume, 'sky', 'Post')
    setp(ppv, 'unbound', True)
    st = ppv.get_editor_property('settings')
    st.set_editor_property('override_auto_exposure_method', True)
    st.set_editor_property('auto_exposure_method', unreal.AutoExposureMethod.AEM_MANUAL)
    st.set_editor_property('override_auto_exposure_bias', True)
    st.set_editor_property('auto_exposure_bias', look['auto_exposure_bias'])
    if 'shadow_contrast' in look:
        st.set_editor_property('override_local_exposure_shadow_contrast_scale', True)
        st.set_editor_property('local_exposure_shadow_contrast_scale', look['shadow_contrast'])
    ppv.set_editor_property('settings', st)
    if 'sky_reach_m' in look:
        set_sky_reach(ppv)
    done['sky'] = {'sun_bearing': sun_bearing, 'light_yaw': light_yaw, 'elevation': elev}
    done['sky'].update({k: look[k] for k in ('sun_intensity', 'skylight_intensity', 'fog_density',
                                             'exposure_ev', 'auto_exposure_bias')})


def local_material(shared, name):
    # 共通の材質は値を外から変えられないので、編集するのは地図ごとの写しだけ。
    path = MAP.data + '/Materials/' + name
    if not eal.does_asset_exist(path) and not eal.duplicate_asset(shared, path):
        raise RuntimeError('材質を複製できません: ' + path)
    material = load(path)
    if not material or material.get_path_name().split('.')[0] != path:
        raise RuntimeError('地図の材質を開けません: ' + path)
    return material


def save_material(material):
    mel.recompile_material(material)
    if not eal.save_loaded_asset(material, only_if_is_dirty=False):
        raise RuntimeError('材質を保存できません: ' + material.get_name())


# 遠くの波がちらつかないよう、画素より小さな波はきらめきの幅に反映する。
def sea_material():
    path = '/Game/Zanka/Materials/M_Sea'
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    m = atools.create_asset('M_Sea', '/Game/Zanka/Materials', unreal.Material, unreal.MaterialFactoryNew())
    setp(m, 'shading_model', unreal.MaterialShadingModel.MSM_UNLIT)
    setp(m, 'blend_mode', unreal.BlendMode.BLEND_OPAQUE)
    setp(m, 'two_sided', True)

    def mn(cls, x, y):
        return mel.create_material_expression(m, cls, x, y)

    def custom(code, names, out_type, x, y, desc):
        node = mn(unreal.MaterialExpressionCustom, x, y)
        node.set_editor_property('code', code)
        node.set_editor_property('output_type', out_type)
        node.set_editor_property('description', desc)
        ins = []
        for nm in names:
            ci = unreal.CustomInput()
            ci.set_editor_property('input_name', nm)
            ins.append(ci)
        node.set_editor_property('inputs', ins)
        return node

    def link(src, dst, pin, out=''):
        ok = mel.connect_material_expressions(src, out, dst, pin)
        if not ok:
            notes.append('海の材質: 接続に失敗 -> %s' % pin)

    SP = {
        'slope': PARAMS.get('sea_slope_rms', 0.13),          # 波の傾きの標準偏差（0.13 ≒ 風 6 m/s）
        'swell': math.radians(PARAMS.get('sea_swell_to_deg', 5.0)),   # 波が進む向き（北=+X, 東=+Y）
        'lmin': PARAMS.get('sea_lmin_cm', 250.0),
        'lmax': PARAMS.get('sea_lmax_cm', 60000.0),
        'pix': PARAMS.get('sea_pix_angle', 0.0012),           # 一画素の見込み角（ラジアン）
        'sigmin': PARAMS.get('sea_sig_min', 0.05),            # 解像しない細かいさざ波の傾きのばらつき
        'sigref': PARAMS.get('sea_sig_ref', 0.13),
        'glint': PARAMS.get('sea_glint_k', 3.0),
        'f0': PARAMS.get('sea_f0', 0.02),
        'sky_gain': PARAMS.get('sea_sky_gain', 0.1),   # 空の光の強さ12で調整（強さに比例して海が明るくなる）
        'body': PARAMS.get('sea_body', [0.004, 0.012, 0.018]),
        'sky_rough': PARAMS.get('sea_sky_rough', 0.12),
    }
    WAVE_CODE = """
float3 Vn = normalize(CamPos - WPos);
float graze = max(abs(Vn.z), 0.02);
float foot = max(PixDepth, 1.0) * %(pix)f / graze;
float2 slope = float2(0.0, 0.0);
float lost = 0.0;
float Tm = fmod(TimeS, 3600.0);
for (int i = 0; i < 14; i++)
{
    float fi = (float)i;
    float lambda = %(lmin)f * pow(%(lmax)f / %(lmin)f, fi / 13.0);
    float k = 6.2831853 / lambda;
    float ang = %(swell)f + (frac(sin(fi * 12.9898 + 1.7) * 43758.5453) - 0.5) * 1.5;
    float2 d = float2(cos(ang), sin(ang));
    float om = sqrt(981.0 * k);
    float ph = frac(sin(fi * 78.233 + 3.1) * 12345.6789) * 6.2831853;
    float A = %(slope)f * sqrt(2.0 / 14.0);
    float vis = saturate((0.5 - foot / lambda) / 0.25);
    float arg = k * dot(d, WPos.xy) - om * Tm + ph;
    slope += d * (A * cos(arg) * vis);
    lost += 0.5 * A * A * (1.0 - vis * vis);
}
""" % SP
    wp = mn(unreal.MaterialExpressionWorldPosition, -1500, 0)
    cam = mn(unreal.MaterialExpressionCameraPositionWS, -1500, 120)
    tm = mn(unreal.MaterialExpressionTime, -1500, 240)
    pd = mn(unreal.MaterialExpressionPixelDepth, -1500, 360)
    cv = mn(unreal.MaterialExpressionCameraVectorWS, -1500, 480)
    sdir = mn(unreal.MaterialExpressionSkyAtmosphereLightDirection, -1500, 600)
    sill = mn(unreal.MaterialExpressionSkyAtmosphereLightIlluminance, -1500, 720)
    # 波: 出力 = (傾き x, 傾き y, 解像できずに失った分の分散, 0)
    wv = custom(WAVE_CODE + "return float4(slope, lost, 0.0);",
                ['WPos', 'CamPos', 'TimeS', 'PixDepth'], unreal.CustomMaterialOutputType.CMOT_FLOAT4, -1100, 200, 'sea waves')
    link(wp, wv, 'WPos'); link(cam, wv, 'CamPos'); link(tm, wv, 'TimeS'); link(pd, wv, 'PixDepth')
    # 反射の向き（空の光の立体図を引くために）
    rdir = custom("""
float3 n = normalize(float3(-Wv.x, -Wv.y, 1.0));
float3 R = reflect(-normalize(ViewV), n);
R.z = max(R.z, 0.02);
return normalize(R);
""", ['Wv', 'ViewV'], unreal.CustomMaterialOutputType.CMOT_FLOAT3, -800, 200, 'sea reflect dir')
    link(wv, rdir, 'Wv'); link(cv, rdir, 'ViewV')
    sky = mn(unreal.MaterialExpressionSkyLightEnvMapSample, -500, 200)
    rr = mn(unreal.MaterialExpressionConstant, -800, 340); rr.set_editor_property('r', SP['sky_rough'])
    link(rdir, sky, 'Direction'); link(rr, sky, 'Roughness')
    final = custom("""
float3 V = normalize(ViewV);
float3 S = normalize(SunDir);
if (S.z < 0.0) S = -S;
float3 n = normalize(float3(-Wv.x, -Wv.y, 1.0));
float NV = saturate(dot(n, V));
float fres = %(f0)f + (1.0 - %(f0)f) * pow(1.0 - NV, 5.0);
float3 col = SkyCol * fres * %(sky_gain)f;
col += float3(%(b0)f, %(b1)f, %(b2)f) * (1.0 - fres);
float3 H = normalize(V + S);
float2 sReq = -H.xy / max(H.z, 0.05);
float2 dl = sReq - Wv.xy;
float sig2 = %(sigmin)f * %(sigmin)f + Wv.z;
float g = exp(-dot(dl, dl) / (2.0 * sig2)) * (%(sigref)f * %(sigref)f) / sig2;
float fh = %(f0)f + (1.0 - %(f0)f) * pow(1.0 - saturate(dot(V, H)), 5.0);
col += SunCol * (g * fh * %(glint)f);
return col;
""" % dict(SP, b0=SP['body'][0], b1=SP['body'][1], b2=SP['body'][2]),
        ['Wv', 'ViewV', 'SunDir', 'SunCol', 'SkyCol'], unreal.CustomMaterialOutputType.CMOT_FLOAT3, -150, 200, 'sea color')
    link(wv, final, 'Wv'); link(cv, final, 'ViewV'); link(sdir, final, 'SunDir'); link(sill, final, 'SunCol'); link(sky, final, 'SkyCol')
    mel.connect_material_property(final, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    save_material(m)
    return m


if 'sea' in STAGES and atm.get('sea') is not None:
    clear_stage('sea')
    water = atm['sea']
    if MAP.prologue:
        m = sea_material()
        if not m:
            raise RuntimeError('海の材質を開けません')
    else:
        m = runpy.run_path(str(ROOT / 'Scripts/Editor/map_water.py'))['local_water'](
            MAP, look, '/Game/Zanka/Materials/M_Sea', 'M_Lake' if water.get('calm') == 1 else 'M_Sea')
    plane = load('/Engine/BasicShapes/Plane.Plane')
    sea = spawn(unreal.StaticMeshActor, 'sea', 'Sea', loc=(0, 0, looks['sea_height_cm'](water)))
    sea.static_mesh_component.set_static_mesh(plane)
    sea.set_actor_scale3d(unreal.Vector(PARAMS.get('sea_scale', 120000.0), PARAMS.get('sea_scale', 120000.0), 1.0))
    sea.static_mesh_component.set_material(0, m)
    sea.static_mesh_component.set_editor_property('cast_shadow', False)
    # 光る海を Lumen の照明源にしない（巨大な発光面が岸の丘を正面から照らし、逆光の陰影が消える）。
    setp(sea.static_mesh_component, 'affect_dynamic_indirect_lighting', PARAMS.get('sea_lights_scene', False))
    setp(sea.static_mesh_component, 'affect_distance_field_lighting', False)
    # 空の光の取り込み（リアルタイム撮影）にも映さない。映すと光る海が「明るい足元」になり、丘の影の面まで照らす。
    setp(sea.static_mesh_component, 'visible_in_real_time_sky_captures', PARAMS.get('sea_in_sky_capture', False))
    done['sea'] = 'ok'
elif 'sea' in STAGES:
    clear_stage('sea')
    done['sea'] = None

# ---------------------------------------------------------------- trees
TREE_SETS = {
    'broad': ['/Game/Zanka/Meshes/PH/island_tree_01/SM_island_tree_01', '/Game/Zanka/Meshes/PH/island_tree_02/SM_island_tree_02',
              '/Game/Zanka/Meshes/PH/tree_small_02/SM_tree_small_02'],
    'conifer': ['/Game/Zanka/Meshes/PH/fir_tree_01_split/SM_fir_tree_01_a', '/Game/Zanka/Meshes/PH/fir_tree_01_split/SM_fir_tree_01_b',
                '/Game/Zanka/Meshes/PH/fir_tree_01_split/SM_fir_tree_01_c'],
}
SPECIES_SET = {0: 'broad', 3: 'broad', 1: 'conifer', 2: 'conifer'}


def mesh_dims(mesh):
    """(幅cm, 高さcm, 取り込み単位の補正) 高さが 60cm 未満なら m 単位で入っているとみなして 100 倍する。"""
    b = mesh.get_bounds()
    w = max(b.box_extent.x, b.box_extent.y) * 2.0
    h = b.box_extent.z * 2.0
    fix = 100.0 if h < 60.0 else 1.0
    return w * fix, h * fix, fix


if 'trees' in STAGES:
    clear_stage('trees')
    meshes, dims = {}, {}
    leafy = runpy.run_path(str(ROOT / 'Scripts/Editor/map_trees.py'))
    ground = runpy.run_path(str(ROOT / 'Tools/map_fill.py'))['elevation'](GEN, scene['world']['landscape'])
    for key, paths in TREE_SETS.items():
        meshes[key] = [leafy['leafy_tree'](p) for p in paths]
        dims[key] = [mesh_dims(m) if m else None for m in meshes[key]]
    buckets = {}
    limit = PARAMS.get('tree_limit', None)
    n_used = 0
    # 固定画角の目の前に幹や枝が来て画が潰れないよう、画角の周りは木を置かない（半径は params の camera_clear_m）。
    clear_m = PARAMS.get('camera_clear_m', 4.5 if MAP.prologue else 0.)
    cam_pts = [(c['east'], c['north']) for c in scene['cameras']] if clear_m > 0 else []
    n_cleared = 0
    for t in scene['trees']:
        if limit and n_used >= limit:
            break
        if any((t['east'] - ce) ** 2 + (t['north'] - cn) ** 2 < clear_m ** 2 for ce, cn in cam_pts):
            n_cleared += 1
            continue
        key = SPECIES_SET.get(t['species'], 'broad')
        i = t['variant'] % len(meshes[key])
        if meshes[key][i] is None:
            continue
        w, h, fix = dims[key][i]
        sz = max(0.3, t['height_m'] * 100.0 / h)
        if key == 'broad':
            sxy = max(2.0 * t['crown_radius_m'] * 100.0 / w, 0.5 * sz)
        else:
            sxy = sz
        root = leafy['ROOTS'][meshes[key][i].get_name()] * t['height_m'] * sxy / sz
        up = min(t['up'], leafy['footing'](ground, t['east'], t['north'], root))
        pitch = math.degrees(t['lean_rad']) * 0.4
        tr = unreal.Transform(location=unreal.Vector(t['north'] * 100.0, t['east'] * 100.0, up * 100.0 - 15.0),
                              rotation=unreal.Rotator(roll=0.0, pitch=pitch, yaw=t['bearing']),
                              scale=unreal.Vector(sxy * fix, sxy * fix, sz * fix))
        buckets.setdefault((key, i, t.get('leaf')), []).append(tr)
        n_used += 1
    comps = 0
    for (key, i, leaf), trs in buckets.items():
        act = unreal.ZankaSceneTools.spawn_instanced_mesh_actor(world, meshes[key][i], trs, 'Trees_%s_%d%s' % (key, i, (leaf or '').replace('#', '_')),
                                                                'Zanka:trees', look['tree_cull_cm'] * MAP.cull_scale, True)
        part = act and act.get_component_by_class(unreal.HierarchicalInstancedStaticMeshComponent)
        if not part or part.get_instance_count() != len(trs):
            raise RuntimeError('木を置けないので保存しない: %s %d' % (key, i))
        comps += 1
        for slot, dyed in (leafy['autumn'](meshes[key][i], leaf) if leaf else {}).items():
            part.set_material(slot, dyed)
    done['trees'] = {'instances': n_used, 'cleared_near_cameras': n_cleared, 'components': comps, 'buckets': {'%s%d%s' % (*k[:2], k[2] or ''): len(v) for k, v in buckets.items()}}

# ---------------------------------------------------------------- houses & temple
KIT = '/Game/Zanka/Meshes/Kit/'
HOUSE_MESH = {
    'koya': 'SM_House_Koya_A', 'koya_b': 'SM_House_Koya_B', 'koya_c': 'SM_House_Koya_C', 'koya_d': 'SM_House_Koya_D',
    'machiya': 'SM_House_Machiya_A', 'machiya_b': 'SM_House_Machiya_B', 'machiya_c': 'SM_House_Machiya_C', 'machiya_d': 'SM_House_Machiya_D',
    'kura': 'SM_House_Kura_A', 'kura_b': 'SM_House_Kura_B', 'banya': 'SM_House_Banya_A', 'banya_b': 'SM_House_Banya_B',
    'yashiki': 'SM_House_Yashiki_A', 'yashiki_b': 'SM_House_Yashiki_B', 'fence': 'SM_Wall_Fence_A',
    'gate': 'SM_Gate_Yashiki', 'nagayamon': 'SM_Gate_Nagayamon',
}
# Blender の FBX を UE へ取り込むと、キットの東 = UE の +X、キットの北 = UE の -Y になる（SM_Test_Axis で実測）。
# 世界は X=北・Y=東なので、ヨーを +90 度足す。家の正面は元の南側（bearing 0 で南向き）。
KIT_YAW = 90.0

if 'houses' in STAGES:
    clear_stage('houses')
    buckets, missing = {}, set()
    for h in scene['houses']:
        name = HOUSE_MESH.get(h['house_type'])
        if name is None:
            missing.add(str(h['house_type']))
            continue
        sc = h['scale']
        tr = unreal.Transform(location=unreal.Vector(h['north'] * 100.0, h['east'] * 100.0, h['up'] * 100.0),
                              rotation=unreal.Rotator(roll=0.0, pitch=0.0, yaw=h['bearing'] + KIT_YAW),
                              scale=unreal.Vector(sc['east'], sc['north'], sc['up']))
        buckets.setdefault(name, []).append(tr)
    n = 0
    for name, trs in buckets.items():
        mesh = load(KIT + name)
        if mesh is None:
            continue
        a = unreal.ZankaSceneTools.spawn_instanced_mesh_actor(world, mesh, trs, 'Houses_' + name, 'Zanka:houses', 0.0, True)
        n += len(trs) if a else 0
    done['houses'] = {'placed': n, 'kinds': {k: len(v) for k, v in buckets.items()}, 'missing': sorted(missing)}

if 'temple' in STAGES:
    clear_stage('temple')
    placed = []
    for f in scene['facilities']:
        if not f['node'].startswith('jochiji:'):
            continue
        name = 'SM_Jochiji_Butsuden' if f['part'] == 'hall' else 'SM_Jochiji_Sanmon'
        mesh = load(KIT + name)
        if mesh is None:
            continue
        a = spawn(unreal.StaticMeshActor, 'temple', 'Jochiji_' + f['part'],
                  loc=(f['north'] * 100.0, f['east'] * 100.0, f['up'] * 100.0), rot=(0, 0, f['bearing'] + KIT_YAW))
        a.static_mesh_component.set_static_mesh(mesh)
        placed.append(name)
    done['temple'] = placed

# ---------------------------------------------------------------- tune (既存の光だけを数値で調整)
if 'tune' in STAGES:
    def by_label(lbl):
        return next((a for a in eas.get_all_level_actors() if a.get_actor_label() == lbl), None)
    ls = next((a for a in eas.get_all_level_actors() if a.get_class().get_name() == 'Landscape'), None)
    lm = load('/Game/Zanka/Materials/M_Landscape_Zanka')
    if ls and lm:
        setp(ls, 'landscape_material', lm)
    sun = by_label('Sun')
    if sun:
        yaw = sun.get_actor_rotation().yaw
        sun.set_actor_rotation(unreal.Rotator(roll=0, pitch=-PARAMS.get('sun_elevation_deg', 3.0), yaw=yaw), False)
        sc = sun.get_component_by_class(unreal.DirectionalLightComponent)
        setp(sc, 'intensity', PARAMS.get('sun_intensity', 10.0))
        setp(sc, 'cloud_shadow_strength', PARAMS.get('cloud_shadow', 0.25))
        if 'sun_color' in PARAMS:
            c = PARAMS['sun_color']; setp(sc, 'light_color', unreal.Color(r=c[0], g=c[1], b=c[2], a=255))
    fl = by_label('Fill')
    if fl and PARAMS.get('fill_intensity', 1.5) <= 0:
        eas.destroy_actor(fl)
        fl = None
    if fl:
        fcc = fl.get_component_by_class(unreal.DirectionalLightComponent)
        setp(fcc, 'intensity', PARAMS.get('fill_intensity', 1.5))
        if 'fill_color' in PARAMS:
            c = PARAMS['fill_color']; setp(fcc, 'light_color', unreal.Color(r=c[0], g=c[1], b=c[2], a=255))
    sk = by_label('SkyLight')
    if sk:
        setp(sk.get_component_by_class(unreal.SkyLightComponent), 'intensity', PARAMS.get('skylight_intensity', 1.0))
    fg = by_label('Fog')
    if fg:
        fc = fg.get_component_by_class(unreal.ExponentialHeightFogComponent)
        setp(fc, 'fog_density', PARAMS.get('fog_density', 0.012))
        setp(fc, 'fog_height_falloff', PARAMS.get('fog_falloff', 0.15))
    pp = by_label('Post')
    if pp:
        st = pp.get_editor_property('settings')
        if PARAMS.get('exposure_mode') == 'auto':
            st.set_editor_property('override_auto_exposure_method', True)
            st.set_editor_property('auto_exposure_method', unreal.AutoExposureMethod.AEM_HISTOGRAM)
            for k in ('override_auto_exposure_min_brightness', 'override_auto_exposure_max_brightness',
                      'override_auto_exposure_speed_up', 'override_auto_exposure_speed_down'):
                try:
                    st.set_editor_property(k, True)
                except Exception:
                    pass
            for k, v in (('auto_exposure_min_brightness', PARAMS.get('ae_min', 0.03)), ('auto_exposure_max_brightness', PARAMS.get('ae_max', 6.0)),
                         ('auto_exposure_speed_up', 40.0), ('auto_exposure_speed_down', 40.0)):
                try:
                    st.set_editor_property(k, v)
                except Exception as e:  # noqa
                    notes.append('AE %s: %s' % (k, str(e)[:60]))
        else:
            st.set_editor_property('override_auto_exposure_method', True)
            st.set_editor_property('auto_exposure_method', unreal.AutoExposureMethod.AEM_MANUAL)
        st.set_editor_property('auto_exposure_bias', PARAMS.get('exposure_ev', 10.0))
        pp.set_editor_property('settings', st)
    done['tune'] = {k: PARAMS[k] for k in PARAMS if k != 'stages'}

# ---------------------------------------------------------------- reach（光の確定値はレベルにしか無いので、距離だけを足す）
if 'reach' in STAGES:
    post, = [a for a in eas.get_all_level_actors() if a.get_actor_label() == 'Post']
    set_sky_reach(post)
    done['reach'] = look['sky_reach_m']

# ---------------------------------------------------------------- hills (horizon silhouettes)
if 'hills' in STAGES and not MAP.prologue:
    clear_stage('hills')
    far = runpy.run_path(str(ROOT / 'Scripts/Editor/map_hills.py'))
    # 山の高さは目の高さからの角度で決まっている。標高の高い地図で 0m に据えると、その分だけ沈む。
    eye = zk['player_start'](scene)[0]['z']
    water = looks['sea_height_cm'](atm['sea']) * .01 if atm.get('sea') else None
    around, below = far['far_land'](MAP, scene, eye * .01, water)
    material = far['far_material'](MAP, look, any(h.get('away_m') for h in atm.get('horizon') or []))
    for label, mesh in (('Horizon', around), ('Underside', below)):
        comp = spawn(unreal.StaticMeshActor, 'hills', label, loc=(0, 0, eye)).static_mesh_component
        comp.set_static_mesh(mesh)
        comp.set_material(0, material)
        comp.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
        for name in ('cast_shadow', 'affect_dynamic_indirect_lighting', 'affect_distance_field_lighting',
                     'visible_in_real_time_sky_captures'):
            comp.set_editor_property(name, False)
    done['hills'] = len(atm.get('horizon') or [])
elif 'hills' in STAGES:
    clear_stage('hills')
    path = '/Game/Zanka/Materials/M_FarHill'
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    hm = atools.create_asset('M_FarHill', '/Game/Zanka/Materials', unreal.Material, unreal.MaterialFactoryNew())
    c = mel.create_material_expression(hm, unreal.MaterialExpressionConstant3Vector, -300, 0)
    c.set_editor_property('constant', unreal.LinearColor(0.035, 0.05, 0.045, 1))
    mel.connect_material_property(c, '', unreal.MaterialProperty.MP_BASE_COLOR)
    r = mel.create_material_expression(hm, unreal.MaterialExpressionConstant, -300, 120)
    r.set_editor_property('r', 1.0)
    mel.connect_material_property(r, '', unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(hm)
    eal.save_loaded_asset(hm)
    sphere = load('/Engine/BasicShapes/Sphere.Sphere')
    dist_km = {'range': 16.0, 'headland': 7.0, 'island': 11.0}
    count = 0
    for i, h in enumerate(scene['atmosphere']['horizon']):
        d = dist_km.get(h['kind'], 12.0) * 100000.0  # cm
        brg = math.radians(h['bearing_deg'])
        cx, cy = d * math.cos(brg), d * math.sin(brg)  # X=北, Y=東
        half_w = d * math.tan(math.radians(h['width_deg'] / 2.0))
        top = d * math.tan(math.radians(h['height_deg']))
        a = spawn(unreal.StaticMeshActor, 'hills', 'Horizon_%d_%s' % (i, h['kind']), loc=(cx, cy, 0.0), rot=(0, 0, h['bearing_deg']))
        a.static_mesh_component.set_static_mesh(sphere)
        a.static_mesh_component.set_material(0, hm)
        a.static_mesh_component.set_editor_property('cast_shadow', False)
        # 球は直径 100 cm。奥行き方向(ローカル X)は幅の 1/2 程度にする
        a.set_actor_scale3d(unreal.Vector(half_w * 0.5 / 50.0, half_w / 50.0, top / 50.0))
        count += 1
    done['hills'] = count
elif 'hills' in STAGES:
    clear_stage('hills')
    done['hills'] = 0

if notes and not MAP.prologue:
    raise RuntimeError('組み立てに失敗した物があるので保存しない: ' + ' / '.join(notes))
if not les.save_current_level():
    raise RuntimeError('レベルを保存できません: ' + MAP.level)
RESULT = {'stages': STAGES, 'done': done, 'notes': notes, 'actors': len(eas.get_all_level_actors())}
print('ZANKA_PY_DONE')
