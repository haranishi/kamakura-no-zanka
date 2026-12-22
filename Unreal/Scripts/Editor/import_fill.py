"""第1段の追加資産を取り込む。共用の材質と海面は作り直さない。"""
from pathlib import Path
import runpy

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
MAP = runpy.run_path(str(ROOT/'Scripts/Editor/zk_map.py'))['Map'](ROOT)
SOURCE = MAP.procedural('Fill')
DEST = '/Game/Zanka/'
MESH = MAP.meshes('Fill')
MAT, TEX = [DEST+key+'/Fill/' for key in ('Materials', 'Textures')]
KIT = DEST+'Materials/Kit/'
eal = u.EditorAssetLibrary
mel = u.MaterialEditingLibrary
tools = u.AssetToolsHelpers.get_asset_tools()
sme = u.get_editor_subsystem(u.StaticMeshEditorSubsystem)
P = MAP.params


def load(path):
    obj = eal.load_asset(path)
    if not obj:
        raise RuntimeError(path)
    return obj


def save(obj):
    if not eal.save_loaded_asset(obj, only_if_is_dirty=False):
        raise RuntimeError('保存できない '+obj.get_name())
    return obj


def task(file, dest, opts=None, force=False):
    path = dest+file.stem
    if not file.is_file():
        raise FileNotFoundError(file.name)
    if force or not eal.does_asset_exist(path) or P.get('reimport'):
        t = u.AssetImportTask()
        t.filename, t.destination_name, t.destination_path = str(file), file.stem, dest.rstrip('/')
        t.automated, t.replace_existing, t.save = True, True, False
        if opts:
            t.options = opts
        tools.import_asset_tasks([t])
        if not t.get_editor_property('imported_object_paths'):
            raise RuntimeError('取り込み失敗 '+file.name)
    return load(path)


def texture(name, kind):
    t = task(SOURCE/(name+'.png'), TEX)
    t.set_editor_property('srgb', kind == 'base_color')
    # Meshy の法線は glTF の緑軸。距離のある小舟に 4K の常駐は要らない。
    t.set_editor_property('max_texture_size', 2048 if 'daibutsu' in name else 1024)
    t.set_editor_property('compression_settings', {
        'base_color': u.TextureCompressionSettings.TC_DEFAULT,
        'normal': u.TextureCompressionSettings.TC_NORMALMAP,
        'roughness': u.TextureCompressionSettings.TC_GRAYSCALE,
    }[kind])
    if kind == 'normal':
        t.set_editor_property('flip_green_channel', True)
        t.set_editor_property('lod_group', u.TextureGroup.TEXTUREGROUP_WORLD_NORMAL_MAP)
    return save(t)


def instance(name, parent, colors=None, textures=None, scalars=None):
    path = MAT+name
    if eal.does_asset_exist(path):
        mi = load(path)
    else:
        mi = tools.create_asset(name, MAT.rstrip('/'), u.MaterialInstanceConstant, u.MaterialInstanceConstantFactoryNew())
    mi.set_editor_property('parent', load(parent))
    for key, rgb in (colors or {}).items():
        mel.set_material_instance_vector_parameter_value(mi, key, u.LinearColor(*rgb, 1))
    for key, tex in (textures or {}).items():
        mel.set_material_instance_texture_parameter_value(mi, key, tex)
    for key, value in (scalars or {}).items():
        mel.set_material_instance_scalar_parameter_value(mi, key, float(value))
    mel.update_material_instance(mi)
    for key, rgb in (colors or {}).items():
        v = mel.get_material_instance_vector_parameter_value(mi, key)
        if max(abs(a-b) for a,b in zip(rgb, (v.r, v.g, v.b))) > .0001:
            raise RuntimeError(name+' '+key)
    return save(mi)


def kit_materials():
    for i, color in enumerate(((.36, .118, .025), (.62, .266, .071), (.91, .344, .084))):
        # 引き戸の桟と紙のむらは親の組子の計算を通す。
        instance('MI_Lamp_'+str(i), KIT+'MI_Kit_shoji', {'Emissive': color})
    instance('MI_Burnt', KIT+'MI_Kit_timber', {'Tint': (.105, .089, .082)})
    instance('MI_Vermilion', KIT+'MI_Kit_timber', {'Tint': (1.64, .31, .185)})
    rock = {pin: load(DEST+'Textures/PH/rock_face/T_rock_face_'+suffix)
            for pin,suffix in (('BaseColor','D'), ('Normal','N'), ('ARM','ARM'))}
    instance('MI_Crag', KIT+'M_Kit_Tiled', textures=rock, scalars={'Tile': 1.})


def plant_clearance():
    # Landscape Grass は HISM を消しても生え直す。草だけの静的分岐に足元のマスクを重ねる。
    m = load(DEST+'Materials/M_PH_FoliageT')
    source = SOURCE/'T_FillClearance.tga'
    path = TEX+source.stem
    old = load(path) if eal.does_asset_exist(path) else None
    def size(t):
        return t.blueprint_get_size_x(), t.blueprint_get_size_y()
    tex = task(source, TEX, force=old is not None and size(old) != (2048, 2048))
    if size(tex) != (2048, 2048):
        raise RuntimeError('草の除外画像の寸法が違う '+str(size(tex)))
    tex.set_editor_property('srgb', False)
    tex.set_editor_property('compression_settings', u.TextureCompressionSettings.TC_GRAYSCALE)
    tex.set_editor_property('mip_gen_settings', u.TextureMipGenSettings.TMGS_NO_MIPMAPS)
    # 低解像度の代替画像で草全体を消さない。境界の白をそのまま外へ延ばす。
    tex.set_editor_property('never_stream', True)
    for key in ('address_x', 'address_y'):
        tex.set_editor_property(key, u.TextureAddress.TA_CLAMP)
    save(tex)
    tag = 'Fill clearance'
    nodes = list(mel.get_material_expressions(m))
    switch, = [x for x in nodes if isinstance(x, u.MaterialExpressionStaticSwitchParameter)
               and str(x.get_editor_property('parameter_name')) == 'PlantClearance']
    inputs = mel.get_inputs_for_material_expression(m, switch)
    if any(x.get_editor_property('desc') == tag for x in inputs):
        return size(tex)
    clipped, = [x for x in inputs if isinstance(x, u.MaterialExpressionMultiply)]
    world = next(x for x in nodes if isinstance(x, u.MaterialExpressionWorldPosition))

    def node(cls, x, y, **params):
        n = mel.create_material_expression(m, cls, x, y)
        n.set_editor_property('desc', tag)
        for key,value in params.items():
            n.set_editor_property(key, value)
        return n

    xy = node(u.MaterialExpressionComponentMask, -1210, 1580, r=True, g=True, b=False, a=False)
    scale = node(u.MaterialExpressionMultiply, -980, 1580, const_b=1./102400.)
    uv = node(u.MaterialExpressionAdd, -760, 1580, const_b=.5)
    mask = node(u.MaterialExpressionTextureSample, -520, 1580, texture=tex,
                sampler_type=u.MaterialSamplerType.SAMPLERTYPE_LINEAR_GRAYSCALE)
    mul = node(u.MaterialExpressionMultiply, -250, 1310)
    for a,out,b,pin in ((world,'',xy,''), (xy,'',scale,'A'), (scale,'',uv,'A'), (uv,'',mask,'UVs'),
                        (clipped,'',mul,'A'), (mask,'R',mul,'B'), (mul,'',switch,'True')):
        if not mel.connect_material_expressions(a, out, b, pin):
            raise RuntimeError('草の除外 '+pin)
    mel.recompile_material(m)
    save(m)
    return size(tex)


def river_material():
    # 海の空の反射・夕日のきらめきを引き継ぎ、うねりだけを川の流れに換える。
    path = MAT+'M_Namerigawa'
    if not eal.does_asset_exist(path):
        if not eal.duplicate_asset(DEST+'Materials/M_Sea', path):
            raise RuntimeError(path)
    m = load(path)
    nodes = list(mel.get_material_expressions(m))
    waves, = [x for x in nodes if isinstance(x, u.MaterialExpressionCustom)
              and x.get_editor_property('description') == 'sea waves']
    for x in reversed(nodes):
        if x.get_editor_property('desc') == 'Namerigawa':
            mel.delete_material_expression(m, x)
    m.set_editor_property('blend_mode', u.BlendMode.BLEND_TRANSLUCENT)

    def node(cls, x, y):
        expr = mel.create_material_expression(m, cls, x, y)
        expr.set_editor_property('desc', 'Namerigawa')
        return expr

    uv = node(u.MaterialExpressionTextureCoordinate, -1500, 850)
    pin = u.CustomInput()
    pin.set_editor_property('input_name', 'RiverUV')
    pins = list(waves.get_editor_property('inputs'))
    if not any(str(p.get_editor_property('input_name')) == 'RiverUV' for p in pins):
        waves.set_editor_property('inputs', pins+[pin])
    if not mel.connect_material_expressions(uv, '', waves, 'RiverUV'):
        raise RuntimeError('川の UV')
    # V は下流の積算距離 / 4。画素以下の波を消して反射の分散に回す。
    waves.set_editor_property('code', """
float2 dx = ddx(WPos.xy);
float2 dy = ddy(WPos.xy);
float2 uvx = ddx(RiverUV);
float2 uvy = ddy(RiverUV);
float2 tangent = dy*uvx.x-dx*uvy.x;
tangent *= sign(uvx.x*uvy.y-uvy.x*uvx.y);
float2 along = tangent * rsqrt(max(dot(tangent,tangent),1e-14));
float2 across = float2(-along.y,along.x);
float t = fmod(TimeS,3600.);
float v = RiverUV.y*4.;
float u = RiverUV.x;
float3 phase = (v-float3(.77,.51,.93)*t)*float3(6.,13.,3.3)
             + u*float3(17.,-34.,7.) + sin(23.*u+1.9*v-t);
float3 weight = saturate(1.-fwidth(phase)*.32);
float3 ripple = cos(phase)*weight;
float2 slope = along*dot(ripple,float3(.061,.032,.047))
             + across*dot(ripple,float3(.022,-.037,.019));
return float4(slope,.002*(3.-dot(weight,weight)),0.);
""")
    fade = node(u.MaterialExpressionCustom, -430, 1030)
    fade.set_editor_property('inputs', [pin])
    fade.set_editor_property('output_type', u.CustomMaterialOutputType.CMOT_FLOAT1)
    fade.set_editor_property('code', 'return .9*smoothstep(0.,.12,min(RiverUV.x,1.-RiverUV.x));')
    if not mel.connect_material_expressions(uv, '', fade, 'RiverUV') or not mel.connect_material_property(
            fade, '', u.MaterialProperty.MP_OPACITY):
        raise RuntimeError('岸の透過')
    mel.recompile_material(m)
    return save(m)


def mesh(name):
    opts = u.FbxImportUI()
    opts.set_editor_property('import_mesh', True)
    for key in ('import_textures', 'import_materials', 'import_as_skeletal', 'automated_import_should_detect_type'):
        opts.set_editor_property(key, False)
    sm = opts.get_editor_property('static_mesh_import_data')
    sm.set_editor_property('combine_meshes', True)
    sm.set_editor_property('generate_lightmap_u_vs', False)
    sm.set_editor_property('auto_generate_collision', False)
    solid = not name.startswith(('SM_Namerigawa', 'SM_River_'))
    sm.set_editor_property('build_nanite', solid)
    obj = task(SOURCE/(name+'.fbx'), MESH, opts, force=not MAP.prologue)
    ns = obj.get_editor_property('nanite_settings')
    if ns.enabled != solid:
        ns.set_editor_property('enabled', solid)
        sme.set_nanite_settings(obj, ns, True)
    save(obj)
    b = obj.get_bounds().box_extent
    return [round(2*v, 2) for v in (b.x, b.y, b.z)]


def main():
    if not MAP.prologue:
        scene = MAP.scene()
        geo = runpy.run_path(str(ROOT/'Tools/map_fill.py'))
        names = [name for name,_ in geo['river_models'](scene, False)]
        names.extend('SM_Crag_'+str(i) for i,_ in enumerate(geo['works_for'](scene)['crags']))
        return {'meshes_cm': {name: mesh(name) for name in names}}
    if P.get('clearance_only'):
        return {'clearance': plant_clearance()}
    kit_materials()
    m = river_material()
    if P.get('materials_only'):
        return {'material': m.get_name(), 'lamps': 3}
    for mid in ('daibutsu', 'kobune', 'hobune'):
        maps = {pin: texture('T_'+mid+'_'+kind, kind)
                for pin,kind in (('BaseColor','base_color'), ('Normal','normal'), ('Rough','roughness'))}
        instance('MI_'+mid, DEST+'Materials/M_PH_Opaque', textures=maps)
    sizes = {name: mesh(name) for name in ('SM_Namerigawa', 'SM_Crag_0', 'SM_Crag_1',
                                         'SM_daibutsu', 'SM_kobune', 'SM_hobune')}
    return {'meshes_cm': sizes, 'lamps': 3, 'clearance': plant_clearance(),
            'river_ps': mel.get_statistics(m).num_pixel_shader_instructions}


RESULT = main()
if MAP.prologue:
    switch = runpy.run_path(str(ROOT/'Scripts/Editor/build_map_switch.py'))
    switch['install'](switch['FOLIAGE'])
