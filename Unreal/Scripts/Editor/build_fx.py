"""火元と竈の煙を置き換える。序幕で調整済みの点光源は残す。"""
import math
from pathlib import Path
import random
import runpy
import struct
import unreal

PROJ = Path(unreal.Paths.project_dir()).resolve().parent
zk = runpy.run_path(str(PROJ/'Scripts/Editor/zk_map.py'))
MAP = zk['Map'](PROJ)
LEVEL = MAP.level
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
mel = unreal.MaterialEditingLibrary
MAT = '/Game/Zanka/Materials'
FX = MAT + '/FX'
MESH = '/Game/Zanka/Meshes/FX'
PARTICLES = 24  # 6 at the base, 14 rising tongues and 4 embers per fire
PARAMS = MAP.params
scene = MAP.scene()
TAG = 'Zanka:fx'
world = unreal.EditorLevelLibrary.get_editor_world()
if not world or world.get_path_name().split('.')[0] != LEVEL:
    world = MAP.open_level()
stages = {'fires', 'hearth_smoke'}
selected = set(PARAMS.get('stages', stages))
if not selected or not selected <= stages:
    raise ValueError(sorted(selected))


def setp(obj, name, value):
    obj.set_editor_property(name, value)


def asset(folder, name, cls, factory):
    path = folder + '/' + name
    obj = eal.load_asset(path) if eal.does_asset_exist(path) else atools.create_asset(name, folder, cls, factory())
    if not isinstance(obj, cls):
        raise RuntimeError('Missing or unexpected FX asset: ' + path)
    return obj


class G:
    """材質グラフの小さな道具"""
    def __init__(self, name, blend, two_sided=True):
        # Keep references from existing instances and the level valid between runs.
        self.m = asset(MAT, name, unreal.Material, unreal.MaterialFactoryNew)
        mel.delete_all_material_expressions(self.m)
        setp(self.m, 'blend_mode', blend)
        setp(self.m, 'shading_model', unreal.MaterialShadingModel.MSM_UNLIT)
        setp(self.m, 'two_sided', two_sided)

    def n(self, cls):
        return mel.create_material_expression(self.m, cls, 0, 0)

    def link(self, a, b, pin, out=''):
        if not mel.connect_material_expressions(a, out, b, pin):
            raise RuntimeError('Could not connect ' + b.get_name() + '.' + pin)

    def binary(self, cls, a, b):
        node = self.n(cls)
        self.link(a, node, 'A')
        self.link(b, node, 'B')
        return node

    def relative(self, pos, origin):
        return self.binary(unreal.MaterialExpressionSubtract, pos, origin)

    def lattice(self):
        node = self.n(unreal.MaterialExpressionTextureObject)
        setp(node, 'texture', lattice_texture())
        setp(node, 'sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
        return node

    def custom(self, title, code, inputs, channels=4):
        node = self.n(unreal.MaterialExpressionCustom)
        setp(node, 'description', title)
        setp(node, 'code', code)
        setp(node, 'output_type', getattr(unreal.CustomMaterialOutputType, 'CMOT_FLOAT%d' % channels))
        pins = []
        for name in inputs:
            pin = unreal.CustomInput()
            setp(pin, 'input_name', name)
            pins.append(pin)
        setp(node, 'inputs', pins)
        for name, value in inputs.items():
            self.link(value, node, name)
        return node

    def param(self, name, default):
        node = self.n(unreal.MaterialExpressionScalarParameter)
        setp(node, 'parameter_name', name)
        setp(node, 'default_value', float(default))
        return node

    def ch(self, a, which):
        node = self.n(unreal.MaterialExpressionComponentMask)
        for k in 'rgba':
            setp(node, k, k in which)
        self.link(a, node, '')
        return node

    def finish(self, emissive, opacity):
        for node, prop in [(emissive, unreal.MaterialProperty.MP_EMISSIVE_COLOR),
                           (opacity, unreal.MaterialProperty.MP_OPACITY)]:
            if not mel.connect_material_property(node, '', prop):
                raise RuntimeError('Could not connect ' + str(prop))
        mel.layout_material_expressions(self.m)
        mel.recompile_material(self.m)
        if not eal.save_loaded_asset(self.m):
            raise RuntimeError('Could not save ' + self.m.get_name())
        return self.m


def lattice_texture():
    """Two independent noise fields, packed as the current and next Z slices."""
    name = 'T_SmokeLattice'
    if eal.does_asset_exist(FX + '/' + name):
        return eal.load_asset(FX + '/' + name)
    # Uncompressed, top-left TGA. RG = cell(x,y), BA = cell(x+37,y+83).
    src = PROJ / 'Assets' / 'Procedural' / 'FX' / (name + '.tga')
    src.parent.mkdir(parents=True, exist_ok=True)
    pixels = bytearray(struct.pack('<BBBHHBHHHHBB', 0, 0, 2, 0, 0, 0, 0, 0, 256, 256, 32, 40))
    rng = random.Random(1333)
    cells = [(rng.randrange(256), rng.randrange(256)) for _ in range(256 * 256)]
    for y in range(256):
        for x in range(256):
            r, g = cells[y * 256 + x]
            b, a = cells[((y + 83) % 256) * 256 + (x + 37) % 256]
            pixels.extend((b, g, r, a))
    src.write_bytes(pixels)
    task = unreal.AssetImportTask()
    task.set_editor_properties({'filename': str(src), 'destination_path': FX, 'destination_name': name,
                                'automated': True, 'save': False})
    atools.import_asset_tasks([task])
    tex = eal.load_asset(FX + '/' + name)
    tex.set_editor_properties({'compression_settings': unreal.TextureCompressionSettings.TC_VECTOR_DISPLACEMENTMAP,
                               'srgb': False, 'mip_gen_settings': unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS,
                               'filter': unreal.TextureFilter.TF_BILINEAR, 'never_stream': True})
    if not eal.save_loaded_asset(tex):
        raise RuntimeError('Could not save smoke lattice')
    return tex


def fx_mesh(volume):
    """Inward-facing smoke hull, or independent quads in a single draw per fire."""
    path = MESH + ('/SM_SmokeHull' if volume else '/SM_FlameParticles_%d' % PARTICLES)
    if eal.does_asset_exist(path):
        return eal.load_asset(path)
    mesh = unreal.DynamicMesh()
    opts = unreal.GeometryScriptPrimitiveOptions()
    if volume:
        opts.flip_orientation = True
        unreal.GeometryScript_Primitives.append_box(mesh, opts, unreal.Transform(), 200, 200, 100,
                                                   origin=unreal.GeometryScriptPrimitiveOriginMode.BASE)
        # Match the side planes in smoke_volume.hlsl. The pivot is the fire, not the bounds centre.
        for vertex_id in range(mesh.get_vertex_count()):
            v, _ = mesh.get_vertex_position(vertex_id)
            if v.z < 1:
                mesh.set_vertex_position(vertex_id, unreal.Vector(0.25 * v.x, 0.25 * v.y, 0))
    else:
        # Rest Y identifies a quad. The unit cube also bounds the animated particles.
        for i in range(PARTICLES):
            y = 100 * (i / (PARTICLES - 1) - 0.5)
            transform = unreal.Transform(location=[0, y, 0], rotation=unreal.Rotator(roll=-90))
            unreal.GeometryScript_Primitives.append_rectangle_xy(mesh, opts, transform)
    create = unreal.GeometryScriptCreateNewStaticMeshAssetOptions()
    create.enable_collision = False
    create.enable_nanite = False
    obj, outcome = unreal.GeometryScript_NewAssetUtils.create_new_static_mesh_asset_from_mesh(mesh, path, create)
    # Geometry Script can return a registered but unsaved mesh on 5.8.
    if not obj or not eal.save_loaded_asset(obj, only_if_is_dirty=False):
        raise RuntimeError('Could not persist ' + path + ': ' + str(outcome))
    return obj


def smoke_material():
    g = G('M_Smoke', unreal.BlendMode.BLEND_TRANSLUCENT, two_sided=False)
    # The shader clips at scene depth instead. A roof must not reject the whole ray.
    setp(g.m, 'disable_depth_test', True)
    setp(g.m, 'compute_fog_per_pixel', True)
    origin = g.n(unreal.MaterialExpressionActorPositionWS)
    inputs = {
        'EyeCm': g.relative(g.n(unreal.MaterialExpressionCameraPositionWS), origin),
        'ExitCm': g.relative(g.n(unreal.MaterialExpressionWorldPosition), origin),
        'DepthRatio': g.binary(unreal.MaterialExpressionDivide, g.n(unreal.MaterialExpressionSceneDepth),
                               g.n(unreal.MaterialExpressionPixelDepth)),
        'SunDir': g.n(unreal.MaterialExpressionSkyAtmosphereLightDirection),
        'TimeS': g.n(unreal.MaterialExpressionTime),
        'Lattice': g.lattice(),
        'PlumeH': g.param('PlumeH', 120),
        'RootRadius': g.param('RootRadius', 5),
        'TipRadius': g.param('TipRadius', 24),
        'Seed': g.param('Seed', 0),
        'Density': g.param('Density', 2.2),
    }
    for name, default in [('HalfTop', (48, 80)), ('Drift', (0, 28))]:
        param = g.n(unreal.MaterialExpressionVectorParameter)
        setp(param, 'parameter_name', name)
        setp(param, 'default_value', unreal.LinearColor(*default, 0, 1))
        inputs[name] = param
    code = Path(__file__).with_name('smoke_volume.hlsl').read_text(encoding='utf-8')
    shader = g.custom('Wind, extinction and sunset scattering', code, inputs)
    return g.finish(g.ch(shader, 'rgb'), g.ch(shader, 'a'))


def flame_material():
    g = G('M_Flame', unreal.BlendMode.BLEND_ADDITIVE)
    origin = g.n(unreal.MaterialExpressionActorPositionWS)
    clock = g.n(unreal.MaterialExpressionTime)
    world_pos = g.n(unreal.MaterialExpressionWorldPosition)
    setp(world_pos, 'world_position_shader_offset', unreal.WorldPositionIncludedOffsets.WPT_EXCLUDE_ALL_SHADER_OFFSETS)

    # One deterministic lifetime per quad. The last component encodes family and random phase.
    particle = g.custom('Flame lifetimes', """
float id = round((Rest.y * 0.01 + 0.5) * %d);
float seed = frac(id * 0.618034 + dot(Origin.xy, float2(0.00131, 0.00079)));
float family = id < 6 ? 0.0 : (id < 20 ? 1.0 : 2.0);
float age = frac(TimeS * (0.53 + seed * 0.43) + id * 0.4142 + seed);
return float4(Rest.xz * 0.01 + 0.5, age, family + seed);
""" % (PARTICLES - 1), {'Rest': g.n(unreal.MaterialExpressionPreSkinnedPosition),
                        'Origin': origin, 'TimeS': clock})
    offset = g.custom('Billboards in the updraft', """
float seed = frac(Particle.w);
bool bed = Particle.w < 1.0;
bool spark = Particle.w >= 2.0;
float age = Particle.z;
float extent = 2.0 * abs(Start.x);
float height = 2.0 * abs(Start.z);
float angle = 6.2831853 * frac(7.13 * seed);
float2 disk = float2(cos(angle), sin(angle)) * (0.05 + 0.18 * seed);
float2 right = float2(Eye.y, -Eye.x) / max(1.0, length(Eye.xy));
float lift = bed ? 0.09 * age : (spark ? 0.32 + 0.64 * age : 0.08 + (0.23 + 0.18 * seed) * age);
float width = spark ? 0.004 : (bed ? 0.47 : 0.25) * (1.0 - 0.35 * age);
float lengthZ = spark ? 0.021 : (bed ? 0.42 : 0.47 + 0.21 * seed);
float z = lift + Particle.y * lengthZ * (1.0 - 0.28 * age);
float2 xy = disk + right * ((Particle.x - 0.5) * width);
xy += float2(0.039 * sin(8.0 * age + angle), 0.13) * z * z;
return float3(xy * extent, (z - 0.5) * height) - Start;
""", {'Particle': particle, 'Start': g.relative(world_pos, origin),
      'Eye': g.relative(g.n(unreal.MaterialExpressionCameraPositionWS), origin)}, channels=3)
    if not mel.connect_material_property(offset, '', unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET):
        raise RuntimeError('Could not connect flame motion')
    varying = g.n(unreal.MaterialExpressionVertexInterpolator)
    g.link(particle, varying, '')
    color = g.custom('Flame turbulence and cooling', """
float age = Particle.z;
float seed = frac(Particle.w);
float fade = smoothstep(0.0, 0.09, age) * (1.0 - smoothstep(0.58, 1.0, age));
float2 uv = Particle.xy;
if (Particle.w >= 2.0) {
    float2 q = 2.0 * uv - 1.0;
    return float4(5.0, 1.15, 0.09, fade * saturate(1.0 - dot(q,q)));
}
float2 flow = float2(uv.x, uv.y - 1.6 * age);
float2 a = Lattice.SampleLevel(LatticeSampler, seed + flow * float2(3.0, 2.0) / 256.0, 0).rg - 0.5;
float2 b = Lattice.SampleLevel(LatticeSampler, seed + (flow * 11.0 + 1.9 * a) / 256.0, 0).ba - 0.5;
float y = uv.y + 0.30 * a.y + 0.16 * b.y;
float x = 2.0 * uv.x - 1.0 + uv.y * (0.82 * a.x + 0.29 * b.x);
float heat = saturate(1.16 - 0.85 * abs(x) - y - 0.21 * age);
float envelope = smoothstep(0.0, 0.14, uv.y) * (1.0 - smoothstep(0.8, 1.0, uv.y));
envelope *= 1.0 - smoothstep(0.7, 1.0, abs(2.0 * uv.x - 1.0));
float3 tint = lerp(float3(2.35, 0.10, 0.004), float3(4.1, 2.1, 0.49), heat * heat);
return float4(tint, fade * envelope * smoothstep(0.18, 0.60, heat));
""", {'Particle': varying, 'Lattice': g.lattice()})
    return g.finish(g.ch(color, 'rgb'), g.ch(color, 'a'))


def ground(north_m, east_m):
    height = zk['sample_height_cm'](land, north_m*100., east_m*100.)
    if height is None:
        raise ValueError('煙の位置に地表がありません')
    return height


def mesh_actor(label, mesh, mat, loc, scale):
    a = eas.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(*loc), unreal.Rotator())
    a.set_actor_label(label)
    a.tags = [TAG]
    c = a.static_mesh_component
    c.set_static_mesh(mesh)
    c.set_material(0, mat)
    c.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
    setp(c, 'cast_shadow', False)
    setp(c, 'affect_dynamic_indirect_lighting', False)
    setp(c, 'affect_distance_field_lighting', False)
    setp(c, 'visible_in_real_time_sky_captures', False)
    if label.startswith('Hearth_'):
        c.set_cull_distance(18000.*MAP.cull_scale)
    a.set_actor_scale3d(unreal.Vector(*scale))


def make_smoke(i, r, strength, loc, hearth=False):
    def hv(salt):
        # Independent stable phases for nearby fires, including coincident sightlines.
        value = math.sin(i * 12.9898 + salt * 78.233) * 43758.5453
        return value - math.floor(value)

    vary = PARAMS.get('smoke_variation', 1.0)
    height = PARAMS.get('smoke_height_m', 130.0) * (0.46 + 0.56 * strength) * (1 + vary * (hv(1) - 0.5) * 0.85)
    if hearth:
        height = PARAMS.get('hearth_height_m', 8.)*(.85+.3*hv(1))
    lean = PARAMS.get('smoke_lean', 0.38) * height * (1 + vary * (0.46 - hv(8)))
    wind = math.radians(PARAMS.get('smoke_wind_deg', 90.0) + vary * (hv(4) - 0.5) * 36.0)
    drift = (lean * math.cos(wind), lean * math.sin(wind))
    root = r * 0.48
    tip = root + height * (0.17 + vary * (hv(5) - 0.5) * 0.115)
    half_top = tuple(max(6.8 * root, 1.8 * tip + abs(d)) for d in drift)
    density = PARAMS.get('smoke_density', 0.55) * (2.1 + 2.5 * strength) * (1 + vary * (hv(6) - 0.5) * 0.48)
    if hearth:
        density = PARAMS.get('hearth_density', .32)
    label = ('Hearth_' if hearth else 'Smoke_')+str(i)
    dest = FX if MAP.prologue else MAP.data+'/Materials/FX'
    mi = asset(dest, 'MI_'+label, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew)
    mel.set_material_instance_parent(mi, msmoke)
    mel.clear_all_material_instance_parameters(mi)
    values = {'PlumeH': height, 'RootRadius': root, 'TipRadius': tip, 'Seed': hv(7) * 97, 'Density': density}
    for name, value in values.items():
        mel.set_material_instance_scalar_parameter_value(mi, name, float(value))
    vectors = {'HalfTop': half_top, 'Drift': drift}
    for name, pair in vectors.items():
        mel.set_material_instance_vector_parameter_value(mi, name, unreal.LinearColor(*pair, 0, 1))
    mel.update_material_instance(mi)
    # In 5.8 a setter can return False even though the override was written.
    for name, value in values.items():
        if not math.isclose(mel.get_material_instance_scalar_parameter_value(mi, name), value, abs_tol=0.0001):
            raise RuntimeError('Smoke override did not persist: ' + name)
    for name, pair in vectors.items():
        actual = mel.get_material_instance_vector_parameter_value(mi, name)
        if any(abs(a - b) > 0.0001 for a, b in zip((actual.r, actual.g), pair)):
            raise RuntimeError('Smoke override did not persist: ' + name)
    if not eal.save_loaded_asset(mi, only_if_is_dirty=False):
        raise RuntimeError('Could not save ' + mi.get_name())
    mesh_actor(label, hull, mi, loc, (*half_top, height))
    return {'i': i, 'height_m': round(height, 1), 'tip_m': round(tip, 1), 'density': round(density, 2),
            'drift_m': [round(v, 1) for v in drift]}


def shared(path):
    obj = eal.load_asset(path)
    if not obj:
        raise RuntimeError('共通資産がありません '+path)
    return obj


actors = eas.get_all_level_actors()
land = MAP.landscape()
lights = {a.get_actor_label() for a in actors if isinstance(a, unreal.PointLight)}
old_fx = [a for a in actors if TAG in map(str, a.tags)]
fires = ((scene.get('atmosphere') or {}).get('fires') or []) if 'fires' in selected else []
hearths = ((scene.get('dressing') or {}).get('hearth_smoke') or []) if 'hearth_smoke' in selected else []
if fires or hearths:
    hull = fx_mesh(True) if MAP.prologue else shared(MESH+'/SM_SmokeHull')
    msmoke = smoke_material() if MAP.prologue else shared(MAT+'/M_Smoke')
if fires:
    particles = fx_mesh(False) if MAP.prologue else shared(MESH+'/SM_FlameParticles_%d' % PARTICLES)
    mflame = flame_material() if MAP.prologue else shared(MAT+'/M_Flame')

keep = {'FireLight_'+str(i) for i in range(len(fires))}
for a in old_fx:
    label = a.get_actor_label()
    stage = 'hearth_smoke' if label.startswith('Hearth_') else 'fires'
    if stage in selected and label not in keep and not eas.destroy_actor(a):
        raise RuntimeError('古い煙・火の削除失敗 '+label)

flame_k = PARAMS.get('flame_scale', 1.0)
light_cd = PARAMS.get('fire_light', 9000.0)
placed = []
for i, f in enumerate(fires):
    east, north, r, s = f['x'], f['y'], f['radius_m'], f['strength']
    z = ground(north, east)
    x_cm, y_cm = north * 100.0, east * 100.0
    placed.append(make_smoke(i, r, s, (x_cm, y_cm, z)))
    fw = r * 100.0 * 1.9 * flame_k
    fh = r * 100.0 * 1.25 * flame_k * (0.7 + 0.3 * s)
    mesh_actor('Flame_%d' % i, particles, mflame, (x_cm, y_cm, z + fh / 2.0),
               (fw / 100.0, fw / 100.0, fh / 100.0))
    if 'FireLight_%d' % i in lights:
        continue
    pl = eas.spawn_actor_from_class(unreal.PointLight, unreal.Vector(x_cm, y_cm, z + fh * 0.45), unreal.Rotator())
    pl.set_actor_label('FireLight_%d' % i)
    pl.tags = [TAG]
    lc = pl.get_component_by_class(unreal.PointLightComponent)
    setp(lc, 'intensity', light_cd * (0.5 + s))
    setp(lc, 'light_color', unreal.Color(r=255, g=112, b=32, a=255))
    setp(lc, 'attenuation_radius', 7000.0 * (0.6 + 0.6 * s))
    setp(lc, 'source_radius', 300.0)
    setp(lc, 'cast_shadows', False)
for i, row in enumerate(hearths):
    east, north = row['east'], row['north']
    lift = row.get('pivot_up_m', row['up'])-row['up']
    loc = north*100., east*100., ground(north, east)+100.*lift
    placed.append(make_smoke(i, .35*row.get('scale', 1.), .15, loc, hearth=True))
if not les.save_current_level():
    raise RuntimeError('Could not save ' + LEVEL)
RESULT = {'placed': placed, 'fires': len(fires), 'hearth_smoke': len(hearths),
          'flame_particles': len(fires) * PARTICLES, 'saved': True}
