"""序幕の炎と煙の柱（S1・仮）。材質だけで描く（粒子ではない）。何度でも作り直せる。

- 煙: 逆さの円すい（先が下）に、半透明で光らない材質 M_Smoke。縁をなだらかに消し、ゆっくり上へ流れるノイズで濃さを変える。
- 炎: 十字に立てた板に、加算で光る材質 M_Flame。下が太く上が細い舌の形をノイズでゆらす。
- 光: 炎の位置に暖色の点光源（影なし）。近くの家や木を橙に照らす。
scene.json の atmosphere.fires（東・北・半径m・強さ）を使う。params.json: fire_light, smoke_height_m, flame_scale。
"""
import json
import math
import os
import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
GEN = os.path.join(PROJ, 'Generated', 'kamakura-escape')
LEVEL = '/Game/Zanka/Maps/Kamakura_Escape'
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
mel = unreal.MaterialEditingLibrary
notes = []
_pp = os.path.join(PROJ, 'Evidence', 'params.json')
PARAMS = json.load(open(_pp, encoding='utf-8')) if os.path.exists(_pp) else {}
scene = json.load(open(os.path.join(GEN, 'scene.json'), encoding='utf-8'))
TAG = 'Zanka:fx'
les.load_level(LEVEL)


def setp(obj, name, value):
    try:
        obj.set_editor_property(name, value)
        return True
    except Exception as e:  # noqa
        notes.append('setp失敗 %s.%s: %s' % (obj.get_class().get_name(), name, str(e)[:90]))
        return False


class G:
    """材質グラフの小さな道具"""
    def __init__(self, name, blend, two_sided=True):
        path = '/Game/Zanka/Materials/' + name
        if eal.does_asset_exist(path):
            eal.delete_asset(path)
        self.m = atools.create_asset(name, '/Game/Zanka/Materials', unreal.Material, unreal.MaterialFactoryNew())
        setp(self.m, 'blend_mode', blend)
        setp(self.m, 'shading_model', unreal.MaterialShadingModel.MSM_UNLIT)
        setp(self.m, 'two_sided', two_sided)
        self.x = -1600
        self.path = path

    def n(self, cls, dx=0, dy=0):
        self.x += 40
        return mel.create_material_expression(self.m, cls, self.x + dx, dy)

    def link(self, a, b, pin, out=''):
        mel.connect_material_expressions(a, out, b, pin)

    def op(self, cls, a, b=None, pins=('A', 'B'), consts=('const_a', 'const_b')):
        node = self.n(cls)
        for val, pin, cname in zip((a, b), pins, consts):
            if val is None:
                continue
            if isinstance(val, (int, float)):
                setp(node, cname, float(val))
            else:
                self.link(val, node, pin)
        return node

    def mul(self, a, b): return self.op(unreal.MaterialExpressionMultiply, a, b)
    def add(self, a, b): return self.op(unreal.MaterialExpressionAdd, a, b)
    def sub(self, a, b): return self.op(unreal.MaterialExpressionSubtract, a, b)
    def div(self, a, b): return self.op(unreal.MaterialExpressionDivide, a, b)
    def pw(self, a, e): return self.op(unreal.MaterialExpressionPower, a, e, pins=('Base', 'Exponent'), consts=('const_base', 'const_exponent'))

    def sat(self, a):
        node = self.n(unreal.MaterialExpressionSaturate)
        self.link(a, node, '')
        return node

    def one_minus(self, a):
        node = self.n(unreal.MaterialExpressionOneMinus)
        self.link(a, node, '')
        return node

    def absn(self, a):
        node = self.n(unreal.MaterialExpressionAbs)
        self.link(a, node, '')
        return node

    def lerp(self, a, b, alpha):
        node = self.n(unreal.MaterialExpressionLinearInterpolate)
        for val, pin, cname in ((a, 'A', 'const_a'), (b, 'B', 'const_b'), (alpha, 'Alpha', 'const_alpha')):
            if isinstance(val, (int, float)):
                setp(node, cname, float(val))
            else:
                self.link(val, node, pin)
        return node

    def param(self, name, default):
        node = self.n(unreal.MaterialExpressionScalarParameter)
        setp(node, 'parameter_name', name)
        setp(node, 'default_value', float(default))
        return node

    def vec(self, r, g, b):
        node = self.n(unreal.MaterialExpressionConstant3Vector)
        setp(node, 'constant', unreal.LinearColor(r, g, b, 1.0))
        return node

    def ch(self, a, which):
        node = self.n(unreal.MaterialExpressionComponentMask)
        for k in 'rgba':
            setp(node, k, k == which)
        self.link(a, node, '')
        return node

    def noise(self, pos, scale=1.0, levels=4, lo=0.0, hi=1.0):
        node = self.n(unreal.MaterialExpressionNoise)
        setp(node, 'scale', scale)
        setp(node, 'levels', levels)
        setp(node, 'output_min', lo)
        setp(node, 'output_max', hi)
        setp(node, 'turbulence', True)
        setp(node, 'level_scale', 2.0)
        setp(node, 'quality', 1)
        self.link(pos, node, 'Position')
        return node

    def finish(self, emissive, opacity):
        mel.connect_material_property(emissive, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
        mel.connect_material_property(opacity, '', unreal.MaterialProperty.MP_OPACITY)
        mel.recompile_material(self.m)
        eal.save_loaded_asset(self.m)
        return self.m


def common(g):
    """世界座標・物の中心・物の大きさ → 高さの割合 t（下0〜上1）と、時間でゆらす位置"""
    wp = g.n(unreal.MaterialExpressionWorldPosition)
    op = g.n(unreal.MaterialExpressionObjectPositionWS)
    bd = g.n(unreal.MaterialExpressionObjectBounds)
    rel = g.sub(wp, op)
    dz = g.ch(rel, 'b')
    h = g.ch(bd, 'b')
    t = g.sat(g.add(g.div(dz, h), 0.5))
    tm = g.n(unreal.MaterialExpressionTime)
    return wp, t, tm


# ------------------------------------------------------------ 煙
gs = G('M_Smoke', unreal.BlendMode.BLEND_TRANSLUCENT)
wp = gs.n(unreal.MaterialExpressionWorldPosition)
tm = gs.n(unreal.MaterialExpressionTime)
z_ = gs.ch(wp, 'b')
t = gs.sat(gs.div(gs.sub(z_, gs.param('BaseZ', 0.0)), gs.param('PlumeH', 10000.0)))
rise = gs.mul(tm, gs.vec(0, 0, -0.30))                       # 上へ流れる
seed3 = gs.mul(gs.vec(1.0, 0.63, 0.37), gs.param('Seed', 0.0))  # 煙の柱ごとにノイズの模様をずらす
p1 = gs.add(gs.add(gs.mul(wp, 0.0011), rise), seed3)
p2 = gs.add(gs.add(gs.mul(wp, 0.0029), gs.mul(rise, 2.2)), gs.mul(seed3, 1.7))
n1 = gs.noise(p1, 1.0, 4)
n2 = gs.noise(gs.add(p2, gs.vec(7.3, 3.1, 0)), 1.0, 3)
n = gs.add(gs.mul(n1, 0.6), gs.mul(n2, 0.4))
puff = gs.sat(gs.mul(gs.sub(n, 0.24), 3.2))
fres = gs.n(unreal.MaterialExpressionFresnel)
setp(fres, 'exponent', 1.35)
soft = gs.pw(gs.one_minus(fres), 1.25)
hfade = gs.mul(gs.sat(gs.mul(t, 14.0)), gs.sat(gs.mul(gs.one_minus(t), 2.6)))
op_s = gs.mul(gs.sat(gs.mul(gs.mul(puff, soft), hfade)), gs.param('Density', 0.55))
glow = gs.vec(1.6, 0.52, 0.14)
grey = gs.vec(0.020, 0.016, 0.017)
sunlit = gs.vec(0.22, 0.095, 0.066)
c1 = gs.lerp(grey, glow, gs.sat(gs.sub(0.36, gs.mul(t, 1.1))))
c2 = gs.lerp(c1, sunlit, gs.mul(gs.sat(gs.mul(gs.sub(t, 0.30), 1.6)), 0.8))
gs.finish(c2, op_s)

# ------------------------------------------------------------ 炎
gf = G('M_Flame', unreal.BlendMode.BLEND_ADDITIVE)
wp, t, tm = common(gf)
uv = gf.n(unreal.MaterialExpressionTextureCoordinate)
u = gf.ch(uv, 'r')
x = gf.mul(gf.absn(gf.sub(u, 0.5)), 2.0)                     # 中心0 → 端1
rise = gf.mul(tm, gf.vec(0, 0, -2.6))
pf = gf.add(gf.mul(wp, 0.012), rise)
nf = gf.noise(pf, 1.0, 3)
nf2 = gf.noise(gf.add(gf.mul(wp, 0.031), gf.mul(rise, 1.7)), 1.0, 2)
tongue = gf.add(gf.mul(nf, 0.65), gf.mul(nf2, 0.35))
width = gf.mul(gf.pw(gf.one_minus(t), 0.85), gf.add(0.45, gf.mul(tongue, 0.75)))
inside = gf.sat(gf.one_minus(gf.div(x, gf.op(unreal.MaterialExpressionMax, width, 0.04, consts=('const_a', 'const_b')))))
shape = gf.pw(inside, 1.5)
alive = gf.sat(gf.mul(gf.sub(gf.add(tongue, gf.mul(gf.one_minus(t), 0.55)), 0.30), 2.2))
mask = gf.mul(gf.mul(shape, alive), gf.sat(gf.mul(gf.one_minus(t), 3.2)))
hot = gf.vec(5.0, 3.1, 1.0)
mid = gf.vec(3.2, 0.95, 0.12)
cold = gf.vec(1.4, 0.12, 0.02)
c1 = gf.lerp(cold, mid, gf.sat(gf.mul(gf.sub(1.0, gf.mul(t, 1.5)), 1.1)))
c2 = gf.lerp(c1, hot, gf.mul(gf.sat(gf.sub(gf.mul(inside, 1.2), 0.55)), gf.one_minus(t)))
gf.finish(gf.mul(c2, mask), mask)

# ------------------------------------------------------------ 置く
sphere = eal.load_asset('/Engine/BasicShapes/Sphere')
plane = eal.load_asset('/Engine/BasicShapes/Plane')
msmoke = eal.load_asset('/Game/Zanka/Materials/M_Smoke')
mflame = eal.load_asset('/Game/Zanka/Materials/M_Flame')
for a in list(eas.get_all_level_actors()):
    if TAG in [str(x_) for x_ in a.tags]:
        eas.destroy_actor(a)
land = None
for a in eas.get_all_level_actors():
    if a.get_actor_label() == 'Landscape_Kamakura':
        land = a


def ground(north_m, east_m):
    return unreal.ZankaLandscapeBuilder.sample_height_cm(land, north_m * 100.0, east_m * 100.0)


def mesh_actor(label, mesh, mat, loc, rot, scale):
    a = eas.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(*loc), unreal.Rotator(roll=rot[0], pitch=rot[1], yaw=rot[2]))
    a.set_actor_label(label)
    a.tags = [TAG]
    c = a.static_mesh_component
    c.set_static_mesh(mesh)
    c.set_material(0, mat)
    c.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
    setp(c, 'cast_shadow', False)
    a.set_actor_scale3d(unreal.Vector(*scale))
    return a


smoke_h = PARAMS.get('smoke_height_m', 130.0) * 100.0
flame_k = PARAMS.get('flame_scale', 1.0)
light_cd = PARAMS.get('fire_light', 9000.0)
placed = []
for i, f in enumerate(scene['atmosphere']['fires']):
    east, north, r, s = f['x'], f['y'], f['radius_m'], f['strength']
    z = ground(north, east)
    x_cm, y_cm = north * 100.0, east * 100.0
    def hv(salt):
        """柱ごとに決まる 0〜1 の疑似乱数（作り直しても同じ）"""
        hh = math.sin(i * 12.9898 + salt * 78.233) * 43758.5453
        return hh - math.floor(hh)
    vary = PARAMS.get('smoke_variation', 1.0)
    # 煙の柱ごとに高さ・傾き・曲がり方・太さ・濃さを変える。三本が同じ型の複製に見えないように。
    H = smoke_h * (0.55 + 0.45 * s) * (1.0 + vary * (hv(1) - 0.5) * 0.7)
    lean_k = PARAMS.get('smoke_lean', 0.28) * (1.0 + vary * (hv(2) - 0.35) * 1.6)
    lean_pow = 1.35 + vary * hv(3) * 0.9
    wind_deg = PARAMS.get('smoke_wind_deg', 90.0) + vary * (hv(4) - 0.5) * 50.0      # 0=北 90=東
    top_k = 0.07 + vary * hv(5) * 0.09
    dens = PARAMS.get('smoke_density', 0.55) * (1.0 + vary * (hv(6) - 0.5) * 0.6)
    wx, wy = math.cos(math.radians(wind_deg)), math.sin(math.radians(wind_deg))   # 北=+X(UE) 東=+Y(UE)
    mi_path = '/Game/Zanka/Materials/FX'
    mi_name = 'MI_Smoke_%d' % i
    if eal.does_asset_exist('%s/%s' % (mi_path, mi_name)):
        eal.delete_asset('%s/%s' % (mi_path, mi_name))
    mi = atools.create_asset(mi_name, mi_path, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mi.set_editor_property('parent', msmoke)
    mel.set_material_instance_scalar_parameter_value(mi, 'BaseZ', float(z))
    mel.set_material_instance_scalar_parameter_value(mi, 'PlumeH', float(H))
    mel.set_material_instance_scalar_parameter_value(mi, 'Seed', float(hv(7) * 97.0))
    mel.set_material_instance_scalar_parameter_value(mi, 'Density', float(dens))
    mel.update_material_instance(mi)
    eal.save_loaded_asset(mi)
    npuff = PARAMS.get('puffs', 22)
    for k in range(npuff):
        tk = (k / float(npuff - 1)) ** 1.1
        h1 = math.sin(i * 12.9898 + k * 78.233) * 43758.5453
        h2 = math.sin(i * 39.346 + k * 11.135) * 24634.6345
        h3 = math.sin(i * 7.77 + k * 3.91) * 12345.6789
        j1, j2 = (h1 - math.floor(h1)) - 0.5, (h2 - math.floor(h2)) - 0.5
        j3 = (h3 - math.floor(h3))
        rad = (r * 100.0 * 0.45 + (H * top_k - r * 100.0 * 0.45) * (tk ** 0.85)) * (0.7 + 0.7 * j3)
        lean = H * lean_k * (tk ** lean_pow)
        # 上のほうほど、風の向きに横へ流れて薄くなる。横揺れも上ほど大きい。
        sway = rad * (0.9 + 0.8 * tk)
        px = x_cm + lean * wx + j1 * sway
        py = y_cm + lean * wy + j2 * sway
        pz = z + tk * H
        mesh_actor('Smoke_%d_%02d' % (i, k), sphere, mi, (px, py, pz), (0, 0, 0), (2 * rad / 100.0, 2 * rad / 100.0, 2 * rad / 100.0))
    fw = r * 100.0 * 1.9 * flame_k
    fh = r * 100.0 * 1.25 * flame_k * (0.7 + 0.3 * s)
    for k, yaw in enumerate((0, 45, 90, 135)):
        mesh_actor('Flame_%d_%d' % (i, k), plane, mflame, (x_cm, y_cm, z + fh / 2.0), (90, 0, yaw), (fw / 100.0, fh / 100.0, 1.0))
    pl = eas.spawn_actor_from_class(unreal.PointLight, unreal.Vector(x_cm, y_cm, z + fh * 0.45), unreal.Rotator())
    pl.set_actor_label('FireLight_%d' % i)
    pl.tags = [TAG]
    lc = pl.get_component_by_class(unreal.PointLightComponent)
    setp(lc, 'intensity', light_cd * (0.5 + s))
    setp(lc, 'light_color', unreal.Color(r=255, g=112, b=32, a=255))
    setp(lc, 'attenuation_radius', 7000.0 * (0.6 + 0.6 * s))
    setp(lc, 'source_radius', 300.0)
    setp(lc, 'cast_shadows', False)
    placed.append({'i': i, 'ground_z_cm': round(z, 1), 'smoke_h_cm': round(H), 'flame_h_cm': round(fh)})
les.save_current_level()
RESULT = {'placed': placed, 'notes': notes}
