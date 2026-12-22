"""第2段の FBX・材質を取り込む。第1段の資産は再取り込みしない。"""
import hashlib
import json
from pathlib import Path
import runpy
import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
MAP = runpy.run_path(str(ROOT/'Scripts/Editor/zk_map.py'))['Map'](ROOT)
SRC = MAP.procedural('Dress')
BASE = '/Game/Zanka/'
MESH = MAP.meshes('Dress')
MAT, TEX = [BASE+x+'/Dress/' for x in ('Materials','Textures')]
KIT = BASE+'Materials/Kit/'
P = MAP.params
E = u.EditorAssetLibrary
M = u.MaterialEditingLibrary
tools = u.AssetToolsHelpers.get_asset_tools()
sme = u.get_editor_subsystem(u.StaticMeshEditorSubsystem)


def load(path):
    asset = E.load_asset(path)
    if not asset:
        raise RuntimeError(path)
    return asset


def save(asset):
    if not E.save_loaded_asset(asset,only_if_is_dirty=False):
        raise RuntimeError('保存失敗 '+asset.get_name())
    return asset


def ingest(file, dest, options=None):
    digest = hashlib.sha256(file.read_bytes()).hexdigest()
    path = dest+file.stem
    if E.does_asset_exist(path) and not P.get('reimport'):
        obj = load(path)
        if E.get_metadata_tag(obj,'DressSHA256') == digest:
            return obj
    task = u.AssetImportTask()
    task.filename,task.destination_path,task.destination_name = str(file),dest.rstrip('/'),file.stem
    task.automated,task.replace_existing,task.save = True,True,False
    if options:
        task.options = options
    tools.import_asset_tasks([task])
    if not task.get_editor_property('imported_object_paths'):
        raise RuntimeError('取込失敗 '+file.name)
    obj = load(path)
    E.set_metadata_tag(obj,'DressSHA256',digest)
    return obj


def material(name, instance=False):
    if E.does_asset_exist(MAT+name):
        return load(MAT+name)
    cls,factory = ((u.MaterialInstanceConstant,u.MaterialInstanceConstantFactoryNew)
                   if instance else (u.Material,u.MaterialFactoryNew))
    return tools.create_asset(name,MAT.rstrip('/'),cls,factory())


def mi(key,parent,color=None,texture=None,emission=None):
    obj = material('MI_Dress_'+key,True)
    obj.set_editor_property('parent',load(parent))
    for param,rgb in (('Tint' if texture else 'Color',color),('Emissive',emission)):
        if rgb:
            M.set_material_instance_vector_parameter_value(obj,param,u.LinearColor(*rgb,1.))
    if texture:
        for param,suffix in (('BaseColor','D'),('Normal','N'),('ARM','ARM')):
            path = BASE+'Textures/PH/'+texture+'/T_'+texture+'_'+suffix
            M.set_material_instance_texture_parameter_value(obj,param,load(path))
    M.update_material_instance(obj)
    return save(obj)


def node(m,cls,x,y,**props):
    n = M.create_material_expression(m,cls,x,y)
    for p,v in props.items():
        n.set_editor_property(p,v)
    return n


def wire(src,dst,pin,out=''):
    if not M.connect_material_expressions(src,out,dst,pin):
        raise RuntimeError('材質の入力 '+pin)


def output(src,prop,out=''):
    if not M.connect_material_property(src,out,prop):
        raise RuntimeError(str(prop))


def animated(key,code):
    foam = key=='foam'
    m = material('M_Dress_'+key)
    M.delete_all_material_expressions(m)
    m.set_editor_property('two_sided',True)
    m.set_editor_property('blend_mode',u.BlendMode.BLEND_MASKED if foam else u.BlendMode.BLEND_OPAQUE)
    # 白波の縁を網点でぼかす。切り抜きの縁がそのまま出ると、暗い川面で白い塗りつぶしに見える。
    m.set_editor_property('dither_opacity_mask',foam)
    uv = node(m,u.MaterialExpressionTextureCoordinate,-1340,-50)
    time = node(m,u.MaterialExpressionTime,-1340,240)
    rgb = (.20,.25,.24) if foam else (.86,.73,.5)      # 白波は夕方の川面より少し明るいだけにする
    color = node(m,u.MaterialExpressionVectorParameter,-740,-560,parameter_name='Color',
                 default_value=u.LinearColor(*rgb,1))
    prop = u.MaterialProperty
    if foam:
        output(color,prop.MP_BASE_COLOR)
        output(node(m,u.MaterialExpressionConstant,-420,-410,r=.85),prop.MP_ROUGHNESS)
        output(node(m,u.MaterialExpressionConstant,-420,-280,r=.2),prop.MP_SPECULAR)
    else:
        tex = node(m,u.MaterialExpressionTextureSample,-1000,-290,
                   texture=load(BASE+'Textures/PH/rough_linen/T_rough_linen_D'))
        tint = node(m,u.MaterialExpressionMultiply,-350,-360)
        wire(tex,tint,'A','RGB')
        wire(color,tint,'B')
        output(tint,prop.MP_BASE_COLOR)
    inputs = {'UV0':uv,'TimeS':time}
    if foam:
        inputs['Pos'] = node(m,u.MaterialExpressionWorldPosition,-1340,490)
        inputs['Speed'] = node(m,u.MaterialExpressionScalarParameter,-1340,790,
                               parameter_name='Speed',default_value=1.)
    pins = []
    for name in inputs:
        pin = u.CustomInput()
        pin.set_editor_property('input_name',name)
        pins.append(pin)
    kind = u.CustomMaterialOutputType
    custom = node(m,u.MaterialExpressionCustom,-560,90,description='Dress '+key,inputs=pins,
                  output_type=kind.CMOT_FLOAT1 if foam else kind.CMOT_FLOAT3,code=code)
    for name,expr in inputs.items():
        wire(expr,custom,name)
    output(custom,prop.MP_OPACITY_MASK if foam else prop.MP_WORLD_POSITION_OFFSET)
    for usage in (u.MaterialUsage.MATUSAGE_INSTANCED_STATIC_MESHES,u.MaterialUsage.MATUSAGE_NANITE):
        # 戻り値は「作り直しが要るか」。既に印が付いていれば False、付けられなければ None。
        if M.set_material_usage(m,usage) is None:
            raise RuntimeError('材質の用途を設定できない '+key+' '+str(usage))
    M.recompile_material(m)
    return save(m)


def leaf():
    """葉・茎・花。光を通さない材質だと、日を背にしたときに黒い影絵になる。"""
    m = material('M_Dress_leaf')
    M.delete_all_material_expressions(m)
    m.set_editor_property('shading_model',u.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    prop = u.MaterialProperty
    color = node(m,u.MaterialExpressionVectorParameter,-600,0,parameter_name='Color',
                 default_value=u.LinearColor(.2,.3,.1,1))
    through = node(m,u.MaterialExpressionMultiply,-300,160,const_b=.8)
    wire(color,through,'A')
    output(color,prop.MP_BASE_COLOR)
    output(through,prop.MP_SUBSURFACE_COLOR)
    for value,y,target in ((.75,320,prop.MP_ROUGHNESS),(.25,440,prop.MP_SPECULAR)):
        output(node(m,u.MaterialExpressionConstant,-300,y,r=value),target)
    for usage in (u.MaterialUsage.MATUSAGE_INSTANCED_STATIC_MESHES,u.MaterialUsage.MATUSAGE_NANITE):
        if M.set_material_usage(m,usage) is None:
            raise RuntimeError('材質の用途を設定できない leaf '+str(usage))
    M.recompile_material(m)
    save(m)


def materials(dress):
    slots = {}
    leaf()
    for key,rgb in dict(green=(.071,.166,.029),blade=(.15,.21,.05),dry=(.34,.27,.13),plume=(.58,.46,.30),violet=(.21,.125,.64),
                        gold=(.94,.63,.047),ivory=(.91,.836,.638),pink=(.826,.266,.419),
                        red=(.33,.032,.013),kelp=(.056,.095,.025)).items():
        slots[key] = mi(key,KIT+'M_Kit_Const' if key in ('red','kelp') else MAT+'M_Dress_leaf',rgb)
    slots['window'] = mi('window',KIT+'MI_Kit_shoji',(.87,.57,.22),emission=(3.3,1.14,.255))
    for key,texture,tint in (('soil','farm_soil',(.78,.78,.71)),('grass','leafy_grass',(.77,.88,.61)),
                             ('wet','brown_mud_leaves_01',(.34,.32,.29)),('linen','rough_linen',(.92,.78,.58)),
                             ('indigo','rough_linen',(.079,.19,.29))):
        slots[key] = mi(key,KIT+'M_Kit_Tiled',tint,texture)
    slots['banner'] = animated('banner',"""
float u = saturate(UV0.x);
float v = saturate(UV0.y);
float phase = 6.5*v + 3.2*u - TimeS*2.4;
return float3(2.1,3.7,.44) * (u*v) * (sin(phase)+.29*sin(2.3*phase));
""")
    mi('banner_red',MAT+'M_Dress_banner',(.58,.065,.029))
    # UV0.y は下流に増える。画面微分から実長を取り、長さの違う面でも m/s を合わせる。
    animated('foam',"""
float2 dx = ddx(UV0), dy = ddy(UV0);
float det = dx.x*dy.y - dx.y*dy.x;
float lenM = .01*length(dx.x*ddy(Pos)-dy.x*ddx(Pos))/max(abs(det),1.e-12);
float widthM = .01*length(dx.y*ddy(Pos)-dy.y*ddx(Pos))/max(abs(det),1.e-12);
float x = UV0.x*widthM;
float y = UV0.y*lenM - TimeS*Speed;
float2 p = UV0*2.-1.;
float swirl = sin(x*4.3+sin(y*5.)) + .6*cos(8.8*x-2.*y);
float ripple = cos(13.*y+swirl) + .62*sin(31.*x+7.*y+swirl);
float broken = sin(x*14.-2.*y) + .6*cos(34.*y+11.*x);
return saturate(.62-.65*dot(p,p)+.30*ripple+.37*broken);
""")
    speeds = {r['speed_mps'] for r in dress.get('foam', [])}
    if speeds:
        speed, = speeds
        foam = mi('foam',MAT+'M_Dress_foam')
        M.set_material_instance_scalar_parameter_value(foam,'Speed',speed)
        M.update_material_instance(foam)
        slots['foam'] = save(foam)
    else:
        slots['foam'] = load(MAT+'M_Dress_foam')
    # 昼の川の白波。夕方の川に合わせた色のままだと、日なたでは黒ずんで見える。
    mi('foam_day',MAT+'M_Dress_foam',(.50,.54,.53))
    # 土手に植える株が自分自身の除外マスクで消えないようにする。
    tuft = mi('tuft',BASE+'Materials/MI/MI_grass_medium_02_grass_medium_02')
    M.set_material_instance_static_switch_parameter_value(tuft,'PlantClearance',False)
    M.update_material_instance(tuft)
    save(tuft)
    return slots


def clearance():
    tex = ingest(SRC/'T_DressClearance.tga',TEX)
    if (tex.blueprint_get_size_x(),tex.blueprint_get_size_y()) != (2048,2048):
        raise RuntimeError('草の除外画像の寸法が違う')
    tex.set_editor_properties(dict(srgb=False,never_stream=True,
        compression_settings=u.TextureCompressionSettings.TC_GRAYSCALE,
        mip_gen_settings=u.TextureMipGenSettings.TMGS_NO_MIPMAPS,
        address_x=u.TextureAddress.TA_CLAMP,address_y=u.TextureAddress.TA_CLAMP))
    save(tex)
    # 景観の草は再生成される。第1段の UV と PlantClearance 分岐を保ち、マスクだけ掛ける。
    m = load(BASE+'Materials/M_PH_FoliageT')
    nodes = list(M.get_material_expressions(m))
    fill = [x for x in nodes if x.get_editor_property('desc')=='Fill clearance']
    sample, = [x for x in fill if isinstance(x,u.MaterialExpressionTextureSample)]
    target, = [x for x in fill if isinstance(x,u.MaterialExpressionMultiply)
               and any(isinstance(n,u.MaterialExpressionMultiply)
                       for n in M.get_inputs_for_material_expression(m,x))]
    label = 'Dress clearance'
    prior = [n for n in M.get_inputs_for_material_expression(m,target) if n and n.get_editor_property('desc')==label]
    if prior:
        return
    if sample not in M.get_inputs_for_material_expression(m,target):
        raise RuntimeError('第1段の草マスクを確認できない')
    uv, = [x for x in M.get_inputs_for_material_expression(m,sample) if x]
    extra = node(m,u.MaterialExpressionTextureSample,-540,1940,desc=label,texture=tex,
                 sampler_type=u.MaterialSamplerType.SAMPLERTYPE_LINEAR_GRAYSCALE)
    both = node(m,u.MaterialExpressionMultiply,-240,1820,desc=label)
    wire(uv,extra,'UVs')
    wire(sample,both,'A','R')
    wire(extra,both,'B','R')
    wire(both,target,'B')
    M.recompile_material(m)
    save(m)


def import_mesh(meta, slots, folder=SRC, dest=MESH):
    opts = u.FbxImportUI()
    opts.set_editor_properties(dict(import_mesh=True,import_materials=False,import_textures=False,
                                    import_as_skeletal=False,automated_import_should_detect_type=False))
    sm = opts.get_editor_property('static_mesh_import_data')
    sm.set_editor_properties(dict(combine_meshes=True,generate_lightmap_u_vs=False,
                                  auto_generate_collision=False,build_nanite=True))
    mesh = ingest(folder/(meta['name']+'.fbx'),dest,opts)
    settings = mesh.get_editor_property('nanite_settings')
    if not settings.enabled:
        settings.set_editor_property('enabled',True)
        sme.set_nanite_settings(mesh,settings,True)
    names = [str(s.material_slot_name) for s in mesh.static_materials]
    if sorted(names)!=sorted(meta['material_slots']):
        raise RuntimeError(mesh.get_name()+' '+str(names))
    for i,key in enumerate(names):
        mesh.set_material(i,slots[key] if key in slots else load(KIT+'MI_Kit_'+key))
    save(mesh)
    b = mesh.get_bounds().box_extent
    if any(abs(2*v-100*dim)>.15 for v,dim in zip((b.x,b.y,b.z),meta['dimensions_m'])):
        raise RuntimeError('寸法が違う '+mesh.get_name())
    return mesh.get_num_nanite_triangles()


def main():
    meta = json.loads((SRC/'models.json').read_text())
    source = (MAP.generated/'scene.json').read_bytes()
    if hashlib.sha256(source).hexdigest()!=meta['scene']:
        raise RuntimeError('地図の書き出しと FBX が違う')
    if not MAP.prologue:
        rows = meta['models']
        if any(not r['name'].startswith('SM_Dress_Bridge') and
               r['name'] not in ('SM_Dress_Banks','SM_Dress_Berms') for r in rows):
            raise ValueError('地図別の小物に共通の部材が含まれます')
        if P.get('bridges_only'):
            rows = [r for r in rows if r['name'].startswith('SM_Dress_Bridge')]
        keys = {key for r in rows for key in r['material_slots']}
        slots = {key: load(MAT+'MI_Dress_'+key) for key in keys & {'soil','grass','wet'}}
        meshes = {r['name']:import_mesh(r,slots) for r in rows}
        if not P.get('bridges_only') and (MAP.id=='valley' or
                (MAP.id=='kamakura-return' and json.loads(source)['dressing'].get('burnt'))):
            folder = ROOT/'Assets/Procedural/Dress'
            extra = json.loads((folder/'extra.json').read_text())
            village = {key:load(MAT+'MI_Dress_'+key) for key in ('linen','indigo','ivory','green')}
            if MAP.id=='valley':
                village['ash'] = mi('ash',KIT+'M_Kit_Const',(.21,.19,.17))
                village['ember'] = mi('ember',KIT+'MI_Kit_shoji',(.03,.02,.015),emission=(2.6,.42,.05))
            for key,r in extra.items():
                if MAP.id!='valley' and key!='Burnt':
                    continue
                burnt = {'timber':load(BASE+'Materials/Fill/MI_Burnt')}
                meshes[r['name']] = import_mesh(r,burnt if key=='Burnt' else village,folder,BASE+'Meshes/Dress/')
        return dict(meshes=meshes, triangles=sum(meshes.values()))
    if P.get('clearance_only'):
        clearance()
        return dict(clearance=2048)
    if P.get('materials_only'):
        return dict(materials=sorted(materials(json.loads(source).get('dressing') or {})))
    if P.get('bridges_only'):
        meshes = {r['name']:import_mesh(r,{}) for r in meta['models'] if r['name'].startswith('SM_Dress_Bridge')}
        return dict(meshes=meshes,triangles=sum(meshes.values()))
    slots = materials(json.loads(source).get('dressing') or {})
    if P.get('prop'):
        # 1 つだけ作り直した小物（build_dress_meshes.py --prop と同じ名前）
        row, = [r for r in meta['models'] if r['name']=='SM_Dress_'+P['prop']]
        return dict(meshes={row['name']:import_mesh(row,slots)},materials=sorted(slots))
    meshes = {r['name']:import_mesh(r,slots) for r in meta['models']}
    clearance()
    return dict(meshes=meshes,triangles=sum(meshes.values()),clearance=2048)


RESULT = main()
if MAP.prologue:
    switch = runpy.run_path(str(ROOT/'Scripts/Editor/build_map_switch.py'))
    switch['install'](switch['FOLIAGE'])
