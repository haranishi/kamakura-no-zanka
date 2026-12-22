"""第3段専用材質。頂点の変位はインスタンス座標の cm、時間は秒。build_life から呼ぶ。"""
import unreal as u

MEL = u.MaterialEditingLibrary
EAL = u.EditorAssetLibrary
DEST = '/Game/Zanka/Materials/Life/'
PROP = u.MaterialProperty


class Graph:
    def __init__(self, kind):
        name = 'M_Life_'+kind
        path = DEST+name
        if EAL.does_asset_exist(path):
            self.m = EAL.load_asset(path)
        else:
            self.m = u.AssetToolsHelpers.get_asset_tools().create_asset(
                name, DEST.rstrip('/'), u.Material, u.MaterialFactoryNew())
        MEL.delete_all_material_expressions(self.m)
        self.m.set_editor_properties(dict(used_with_instanced_static_meshes=True, two_sided=True,
            shading_model=u.MaterialShadingModel.MSM_UNLIT, blend_mode=u.BlendMode.BLEND_OPAQUE))

    def node(self, kind, **params):
        n = MEL.create_material_expression(self.m, getattr(u,'MaterialExpression'+kind), 0, 0)
        for key,value in params.items():
            n.set_editor_property(key,value)
        return n

    def link(self, src, dest, pin):
        if not MEL.connect_material_expressions(src,'',dest,pin):
            raise RuntimeError(dest.get_name()+'.'+pin)

    def out(self, src, prop):
        if not MEL.connect_material_property(src,'',prop):
            raise RuntimeError(self.m.get_name()+' '+str(prop))

    def custom(self, label, code, channels=3, **inputs):
        pins = []
        for key in inputs:
            p = u.CustomInput()
            p.set_editor_property('input_name',key)
            pins.append(p)
        node = self.node('Custom',description=label,code=code,inputs=pins,
                         output_type=getattr(u.CustomMaterialOutputType,'CMOT_FLOAT'+str(channels)))
        for key,src in inputs.items():
            self.link(src,node,key)
        return node

    def varying(self, src):
        node = self.node('VertexInterpolator')
        self.link(src,node,'')
        return node

    def world(self, src):
        node = self.node('Transform',transform_source_type=u.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_INSTANCE,
                         transform_type=u.MaterialVectorCoordTransform.TRANSFORM_WORLD)
        self.link(src,node,'')
        return node

    def data(self, i):
        return self.node('PerInstanceCustomData',data_index=i,const_default_value=1.)

    def mask(self, color):
        self.m.set_editor_property('blend_mode',u.BlendMode.BLEND_MASKED)
        rgb = self.node('ComponentMask',r=True,g=True,b=True,a=False)
        alpha = self.node('ComponentMask',r=False,g=False,b=False,a=True)
        for dst in (rgb,alpha):
            self.link(color,dst,'')
        self.out(rgb,PROP.MP_EMISSIVE_COLOR)
        self.out(alpha,PROP.MP_OPACITY_MASK)

    def finish(self):
        MEL.layout_material_expressions(self.m)
        # 戻り値は「作り直しが要るか」。既に印が付いていれば False、付けられなければ None。
        if MEL.set_material_usage(self.m,u.MaterialUsage.MATUSAGE_INSTANCED_STATIC_MESHES) is None:
            raise RuntimeError('束用の材質に設定できない '+self.m.get_name())
        MEL.recompile_material(self.m)
        if not EAL.save_loaded_asset(self.m,only_if_is_dirty=False):
            raise RuntimeError(self.m.get_name())
        return self.m


def cloth(g, cid):
    # 人物の既存の親材質を HISM 用に変更しない。UV と質感は元の体を共有する。
    mi = EAL.load_asset('/Game/Zanka/Characters/Materials/MI_'+cid)
    g.m.set_editor_properties(dict(two_sided=False,shading_model=u.MaterialShadingModel.MSM_DEFAULT_LIT))
    tex = g.node('TextureSample',texture=mi.get_texture_parameter_value('BaseColor'))
    normal = g.node('TextureSample',texture=mi.get_texture_parameter_value('Normal'),
                    sampler_type=u.MaterialSamplerType.SAMPLERTYPE_NORMAL)
    color = g.custom('Dyed cloth',"""
float3 tint = lerp(float3(.66,.79,.94),float3(1.04,.81,.62),Hue);
return Albedo.rgb*tint;
""",Albedo=tex,Hue=g.node('PerInstanceRandom'))
    g.out(color,PROP.MP_BASE_COLOR)
    g.out(normal,PROP.MP_NORMAL)
    g.out(g.node('Constant',r=.81),PROP.MP_ROUGHNESS)


def paper(g):
    g.out(g.custom('Firelight behind paper',"""
float v = .8+.14*sin(8.7*T+Seed*24.)+.06*sin(17.*T+Seed*15.);
float2 bars = abs(frac(UV*float2(9.,6.))-.5);
float shade = 1.-.56*smoothstep(.455,.49,max(bars.x,bars.y));
return float3(3.8,.29,.032)*v*shade*(1.-.52*UV.y);
""",T=g.node('Time'),UV=g.node('TextureCoordinate'),Seed=g.node('PerInstanceRandom')),PROP.MP_EMISSIVE_COLOR)


def bird(g, kind, rest, clock, rand):
    args = dict(P=rest,T=clock,S=rand)
    if kind == 'Kite':
        args['Radius'] = g.data(0)
        code = """
float a = (6.1+1.9*S)*T/max(Radius*.01,1.)+6.283185*S;
float2 along = float2(cos(a),sin(a));
float2 side = float2(-along.y,along.x);
float span = saturate((abs(P.y)-6.)/114.);
float beat = sin(14.4*T+S*38.)*smoothstep(.67,.96,sin(1.35*T+S*27.));
float bank = -.19+.075*sin(a*3.);
float lift = 115.*sin(a*2.)+P.y*bank+span*span*(11.+32.*beat);
return float3(along*P.x+side*(P.y-Radius),P.z+lift)-P;
"""
        tint = 'float3(.036,.022,.014)'
    elif kind == 'Crow':
        code = """
float age = frac(T*(.188+.04*S)+S);
float size = smoothstep(0.,.07,min(age,1.-age));
float wing = max(0.,abs(P.y)-4.);
float wave = T*(23.+4.*S)+S*19.-.011*wing;
float flap = sin(wave);
float3 q = P;
q.y *= 1.-.31*flap*flap;
q.z += wing*.78*flap;
return q*size+float3(3200.*(age-.5),110.*sin(age*6.28),64.*sin(age*12.56))-P;
"""
        tint = 'float3(.009,.011,.015)'
    else:
        code = """
float f = frac(T*(.21+.16*S)+S);
float jump = saturate(f*13.);
float h = 4.*jump*(1.-jump);
float tip = max(0.,abs(P.y)-4.);
return float3(h*4.,0.,h*(11.+tip*sin(T*39.)));
"""
        tint = 'lerp(float3(.045,.026,.018),float3(.19,.12,.076),S)'
    g.out(g.world(g.custom(kind,code,**args)),PROP.MP_WORLD_POSITION_OFFSET)
    if kind == 'SparrowDay':
        # 夕闇用の羽の色は、昼の明るさでは黒い影絵になる。落ち葉と同じく日の光に合わせる。
        g.out(g.custom('Sunlit plumage','return '+tint+'*Sun*(.16+.10*S);',S=rand,
                       Sun=g.node('SkyAtmosphereLightIlluminance')),PROP.MP_EMISSIVE_COLOR)
        return
    g.out(g.custom('Plumage','return '+tint+'*(.77+.42*S);',S=rand),PROP.MP_EMISSIVE_COLOR)


# 一つの面の四隅で同じ寿命を使う。UV1 の2成分に分けた番号は Blender 側と対。
CARD_SEED = """
float id = round(I.x)+128.*round(I.y);
float seed = frac(id*.618034+S);
float angle = 6.283185*frac(seed*17.91+id*.31);
"""
FIRE_MOVE = """
float age = State.x;
float seed = State.y;
float a = State.z;
float2 right = float2(Eye.y,-Eye.x)/max(1.,length(Eye.xy));
float2 axis = float2(cos(a),sin(a));
float envelope = smoothstep(0.,.09,age)*(1.-smoothstep(.68,1.,age));
"""
FLAME_MOVE = """
float bed = State.w;
// 面の下端を棟に埋めたまま、炎の先と内部の熱だけを上げる。
float width = lerp(.31,.43,bed)*(1.-age*.28)*envelope;
float height = lerp(.61,.33,bed)*(.76+.38*seed)+.16*age;
float z = .005+(1.-UV.y)*height;
float2 drift = float2(.081*sin(age*8.+a),.19)*z*z;
float2 q = axis*(.041+.133*seed)+right*((UV.x-.5)*width)+drift;
return 100.*float3(q,z-.5)-P;
"""
FLAME_COLOR = """
float2 p = float2(2.*UV.x-1.,1.-UV.y);
float a = State.x;
float2 flow = float2(p.x,p.y-1.65*a);
float2 warp = Noise.SampleLevel(NoiseSampler,State.y+flow*float2(2.,4.)/256.,0).rg-.5;
float2 detail = Noise.SampleLevel(NoiseSampler,State.y+(flow*10.+warp*2.)/256.,0).ba-.5;
float y = p.y+.46*warp.y+.26*detail.y;
float x = p.x+p.y*(1.12*warp.x+.58*detail.x+.14*sin(10.*p.y-9.*a));
float heat = saturate(1.08-abs(x)*.91-y-.14*a);
float rim = min(1.-abs(p.x),1.-p.y);
float shape = min(heat-.19,rim-.055);
float3 rgb = lerp(float3(1.83,.055,.002),float3(6.4,2.45,.36),heat*heat);
return float4(rgb,step(0.,shape));
"""
EMBER_MOVE = """
float z = .105+.86*age;
float2 drift = float2(.039*sin(11.*age+a),.19*age)*age;
float2 q = axis*(.04+.23*seed)+drift;
float2 extent = float2(.039,.125)*(.7+.63*seed)*envelope*State.w/max(Size,.1);
return 100.*float3(q+right*(UV.x-.5)*extent.x,z-.5+(.5-UV.y)*extent.y)-P;
"""
EMBER_COLOR = """
float2 q = (UV-.5)*2.;
return float4(lerp(float3(9.,3.3,.26),float3(2.8,.13,.01),State.x),step(dot(q,q),1.));
"""


def fire(g,kind,common,eye):
    flame = kind=='Flame'
    args = dict(common)
    if flame:
        state_code = """
float age = frac(T*(.68+seed*.58)+id*.4142+seed);
return float4(age,seed,angle,1.-step(4.,id));
"""
    else:
        args['Limit'] = g.data(1)
        state_code = """
float age = frac(T*(.23+seed*.2)+id*.4142+seed);
return float4(age,seed,angle,step(id+.5,Limit));
"""
    state = g.custom('Lifetime',CARD_SEED+state_code,4,**args)
    args = dict(State=state,P=common['P'],Eye=eye,UV=common['UV'])
    color = dict(State=g.varying(state),UV=common['UV'])
    if flame:
        color['Noise'] = g.node('TextureObject',texture=EAL.load_asset('/Game/Zanka/Materials/FX/T_SmokeLattice'),
                                sampler_type=u.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    else:
        args['Size'] = g.data(0)
    offset = g.custom(kind,FIRE_MOVE+(FLAME_MOVE if flame else EMBER_MOVE),**args)
    g.out(g.world(offset),PROP.MP_WORLD_POSITION_OFFSET)
    g.mask(g.custom('Heat',FLAME_COLOR if flame else EMBER_COLOR,4,**color))


# 昼は空を背に 1 枚ずつ見える。実物の大きさと先の尖った形にし、日の光に合わせて明るくする。
DAY_SIZES = ('(tag<.5 ? .126 : (tag<1.5 ? .068 : .033))','(tag<.5 ? .062 : (tag<1.5 ? .034 : .033))')
DAY_LEAF = """
float2 p = 2.*UV-1.;
float s = State.x;
float width = (.52+.16*frac(s*7.3))*(1.-p.x*p.x)*(1.-.3*p.x);
float edge = abs(p.y)/max(width,.001);
float3 tint = lerp(float3(.13,.12,.03),float3(.42,.25,.06),s);
tint *= .74+.26*smoothstep(0.,.14,edge);
if (State.y>.5) {
    edge = dot(p,p)+.29*p.x;
    tint = lerp(float3(.62,.42,.38),float3(.80,.68,.62),s);
}
float turn = State.z+3.*T*(.68+.46*s);
return float4(tint*Sun*(.05+.11*abs(sin(turn))),step(edge,1.));
"""


def drift(g,common,day=False):
    # 32×32×12 m。煙と同じ東風下へ。周期の端では面を点に縮めて折り返しを隠す。
    state = g.custom('Leaf, petal and firefly',CARD_SEED+"""
float tag = step(Leaves,id)+step(Leaves+Petals,id);
float live = step(id+.5,Leaves+Petals+Bugs);
return float4(seed,tag,angle,live);
""",4,Leaves=g.data(0),Petals=g.data(1),Bugs=g.data(2),**common)
    move = """
float seed = State.x;
float tag = State.y;
float a = State.z;
float3 r = frac(float3(seed*139.31+a,seed*271.94-a,seed*517.37+a*.73));
float t = T*(.68+.46*seed);
float phase = a+t*3.;
float3 travel = float3(.018*sin(phase*.58),t*.058+.023*cos(phase*.53),-t*.073+.033*sin(phase));
if (tag>1.5) {
    r.z = .26+.17*r.z;
    travel = float3(.018*cos(phase*.49),.02*sin(phase*.68),.035*sin(phase*.72));
}
float3 pos = frac(r+travel)-.5;
float edge = max(abs(pos.x),max(abs(pos.y),abs(pos.z)));
float size = (tag<.5 ? .126 : (tag<1.5 ? .068 : .033))*(.68+.55*seed);
size *= State.w*(1.-smoothstep(.46,.5,edge));
float3 longAxis = float3(cos(phase),sin(phase),.67*sin(a+phase*.7));
float3 shortAxis = float3(-sin(phase)*.64,cos(phase)*.64,.43*cos(a+phase));
float3 corner = (longAxis*(UV.x-.5)+shortAxis*(UV.y-.5))*size;
return 100.*(pos+corner/float3(32.,32.,12.))-P;
"""
    if day:
        if move.count(DAY_SIZES[0]) != 1:
            raise RuntimeError('葉の大きさの式が変わっています')
        move = move.replace(*DAY_SIZES)
    offset = g.custom('Gusting east',move,State=state,T=common['T'],P=common['P'],UV=common['UV'])
    g.out(g.world(offset),PROP.MP_WORLD_POSITION_OFFSET)
    if day:
        g.mask(g.custom('Sunlit leaf',DAY_LEAF,4,State=g.varying(state),T=common['T'],UV=common['UV'],
                        Sun=g.node('SkyAtmosphereLightIlluminance')))
        return
    g.mask(g.custom('Autumn',"""
float2 p = 2.*UV-1.;
float edge = dot(p,p);
float s = State.x;
float3 tint = lerp(float3(.145,.046,.013),float3(.52,.29,.052),s);
if (State.y<.5) {
    edge += abs(p.x)*.24+.12*sin(p.x*18.)*abs(p.y);
    tint *= .73+.27*smoothstep(.0,.12,abs(p.y));
} else if (State.y<1.5) {
    edge += .29*p.x+max(0.,1.-abs(p.y)*5.)*max(0.,p.x);
    tint = lerp(float3(.46,.22,.17),float3(.91,.69,.55),s);
} else {
    tint = float3(.84,1.12,.27)*(.72+.28*sin(T*3.+s*49.));
}
return float4(tint,step(edge,1.));
""",4,State=g.varying(state),T=common['T'],UV=common['UV']))


def dragonfly(g,rest,clock,rand):
    move = g.custom('Hover',"""
float a = S*31.+T*2.33;
float3 dart = float3(145.*sin(a*.64),86.*sin(a),42.*cos(a*1.21));
float bank = .43*sin(a)+.32*sin(T*73.+a);
// 長軸を進行方向に倒し、薄い翅を左右に傾ける。
float3 q = float3(P.z*.93,P.x*cos(bank),P.z*.37+P.x*sin(bank));
return dart+q-P;
""",P=rest,S=rand,T=clock)
    g.out(g.world(move),PROP.MP_WORLD_POSITION_OFFSET)
    g.mask(g.custom('Four wings',"""
float2 p = (UV-.5)*2.;
float x = abs(p.x);
float y = p.y;
float t = saturate((y+.16)/.92);
float tail = max(x-lerp(.031,.011,t),max(-.17-y,y-.76));
float chest = length(float2(x/.073,(y+.244)/.17))-1.;
float head = length(float2(x/.079,(y+.419)/.068))-1.;
float eye = length(float2((x-.054)/.046,(y+.432)/.044))-1.;
float body = min(min(tail,chest),min(head,eye));
float u = saturate((x-.035)/.92);
float curve = sqrt(saturate(4.*u*(1.-u)));
float fore = (y+.318+.14*u+.033*sin(3.14*u))/(.001+(.059+.039*u)*curve);
float hind = (y+.213-.092*u-.071*u*u)/(.001+(.101-.016*u)*curve);
float crossWing = abs(fore)<abs(hind) ? fore : hind;
float edge = abs(crossWing);
float rib = abs(frac(16.*u+.34*crossWing)-.5);
float veins = min(rib*1.7,abs(frac(crossWing*2.)-.5));
float membrane = step(edge,.98)*step(.036,x)*step(x,.955);
float pigment = max(step(.78,edge),step(.74,u)*step(u,.9)*step(crossWing,-.36));
float3 wing = lerp(float3(.54,.41,.25),float3(.087,.047,.022),max(pigment,1.-smoothstep(.02,.13,veins)));
float3 red = lerp(float3(.34,.046,.008),float3(.11,.012,.003),step(.82,frac(10.*t)));
if (y<-.17) red = eye<0. ? float3(.029,.023,.013) : float3(.125,.023,.006);
// 翅脈の間は背景を残す。抜きだけで薄膜を表し、半透明の描画を増やさない。
float ink = membrane*max(pigment,1.-step(.21,veins));
return body<=0. ? float4(red,1.) : float4(wing,ink);
""",4,UV=g.node('TextureCoordinate')))


def create(kind):
    g = Graph(kind)
    if kind == 'Screen':
        paper(g)
    elif kind in ('villager_m','villager_f','child','nibakobi'):
        cloth(g,kind)
    else:
        rest, clock, rand = [g.node(n) for n in ('PreSkinnedPosition','Time','PerInstanceRandom')]
        if kind in ('Kite','Crow','Sparrow','SparrowDay'):
            bird(g,kind,rest,clock,rand)
        elif kind == 'Dragonfly':
            dragonfly(g,rest,clock,rand)
        else:
            common = dict(P=rest,T=clock,S=rand,UV=g.node('TextureCoordinate'),
                          I=g.node('TextureCoordinate',coordinate_index=1))
            if kind in ('Drift','DriftDay'):
                drift(g,common,kind=='DriftDay')
            elif kind in ('Flame','Ember'):
                # インスタンス原点から視点へ。ActorPosition では束全体の原点になる。
                pos = g.node('WorldPosition',world_position_shader_offset=
                             u.WorldPositionIncludedOffsets.WPT_EXCLUDE_ALL_SHADER_OFFSETS)
                diff = g.node('Subtract')
                g.link(g.node('CameraPositionWS'),diff,'A')
                g.link(pos,diff,'B')
                eye = g.custom('View relative to centre','return Delta+Corner;',Delta=diff,Corner=g.world(rest))
                fire(g,kind,common,eye)
            else:
                raise ValueError(kind)
    return g.finish()
