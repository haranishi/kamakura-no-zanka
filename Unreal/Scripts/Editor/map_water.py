"""昼の地図の海・湖・川。材質は光を受けず空を映すだけなので、空の光の強さに合わせて明るさを決める。"""
import math
import re

SKY = re.compile(r'(col = SkyCol \* fres \* )[\d.]+')
BODY = re.compile(r'(col \+= float3\()[\d.]+, [\d.]+, [\d.]+(\))')
# 水の中から返る光は、日の光の 100 分の 1 ほどの青緑。浅い川は底の泥と石の色が混ざる。
BODY_ALBEDO = (.006, .019, .022)
RIVER_ALBEDO = (.014, .021, .015)
CALM = 'return float4(0.0, 0.0, 0.0, 0.0);'
# 序幕の川は 3 本の波の重ね合わせで、昼は横縞がはっきり見える。昼の川は向きのそろわない乱れにする。
# 1 枚の模様を流し続けると曲がり角でねじれていくので、3 秒ずつ流した 2 枚を交互に出し入れする。
# 画素より細かい模様は消し、反射のぼけ（返り値の 3 つ目）へ回す。
RIVER = """
float2 dx = ddx(WPos.xy), dy = ddy(WPos.xy);
float2 uvx = ddx(RiverUV), uvy = ddy(RiverUV);
float2 along = dy*uvx.x-dx*uvy.x;
along *= sign(uvx.x*uvy.y-uvy.x*uvx.y)*rsqrt(max(dot(along,along),1e-14));
float foot = .01*max(length(dx),length(dy));
float2 slope = 0;
float lost = 0;
for (int i=0; i<2; i++) {
    float age = frac(fmod(TimeS,3600.)/3.+.5*i);
    float fade = 1.-abs(2.*age-1.);
    float2 p = .01*WPos.xy-along*(age-.5)*1.6+17.3*i;
    for (int k=0; k<3; k++) {
        float f = 1.3*pow(2.3,k);
        float2 c = p*f+31.7*k;
        float2 w = frac(c);
        float4 cx = floor(c.x)+float4(0,1,0,1), cy = floor(c.y)+float4(0,0,1,1);
        cx -= 289.*floor(cx/289.);
        cy -= 289.*floor(cy/289.);
        float4 a = 6.2831853*frac(sin(cx*12.9898+cy*78.233)*43758.5453);
        float4 gx = cos(a), gy = sin(a);
        float4 v = gx*(w.x-float4(0,1,0,1))+gy*(w.y-float4(0,0,1,1));
        float2 u = w*w*w*(w*(w*6.-15.)+10.);
        float2 du = 30.*w*w*(w*(w-2.)+1.);
        float4 m = float4((1.-u.x)*(1.-u.y),u.x*(1.-u.y),(1.-u.x)*u.y,u.x*u.y);
        float2 grad = float2(dot(gx,m),dot(gy,m))+du*float2(lerp(v.y-v.x,v.w-v.z,u.y),lerp(v.z-v.x,v.w-v.y,u.x));
        float vis = saturate((.5-foot*f)*4.);
        slope += .07*fade*vis*grad;
        lost += .0004*(1.-vis*vis);
    }
}
return float4(slope,lost,0.);
"""


def day_color(code, sky, sun, albedo=BODY_ALBEDO):
    """空の読み取り値は空の光の強さに比例する。その逆数を掛け、水面に映る空を見上げた空と同じ明るさにする。"""
    code, reflect = SKY.subn(lambda m: '%s%.6f' % (m[1], 1. / sky), code)
    glow = ', '.join('%.6f' % (v * sun / math.pi) for v in albedo)
    code, body = BODY.subn(lambda m: m[1] + glow + m[2], code)
    if (reflect, body) != (1, 1):
        raise RuntimeError('水の色の計算が変わっています')
    return code


def local_water(MAP, look, source, name):
    """序幕の水を写し、この地図の光に合わせる。何度流しても写し元の式から決め直す。名前は M_Sea・M_Lake・M_River。"""
    import unreal as u
    mel, lib = u.MaterialEditingLibrary, u.EditorAssetLibrary

    def customs(material):
        return {n.get_editor_property('description'): n for n in mel.get_material_expressions(material)
                if isinstance(n, u.MaterialExpressionCustom)}

    path = MAP.data + '/Materials/' + name
    if not lib.does_asset_exist(path) and not lib.duplicate_asset(source, path):
        raise RuntimeError('材質を複製できません: ' + path)
    material, original = lib.load_asset(path), lib.load_asset(source)
    if not material or not original or material.get_path_name().split('.')[0] != path:
        raise RuntimeError('地図の材質を開けません: ' + path)
    nodes, base = customs(material), customs(original)
    nodes['sea color'].set_editor_property('code', day_color(
        base['sea color'].get_editor_property('code'), look['skylight_intensity'], look['sun_intensity'],
        RIVER_ALBEDO if name == 'M_River' else BODY_ALBEDO))
    if name != 'M_Sea':
        nodes['sea waves'].set_editor_property('code', RIVER if name == 'M_River' else CALM)
    mel.recompile_material(material)
    if not lib.save_loaded_asset(material, only_if_is_dirty=False):
        raise RuntimeError('材質を保存できません: ' + path)
    return material
