"""陣と田の取り込み。既存の材質と序幕の資産には書き込まない。"""
import hashlib
import json
from pathlib import Path
import runpy

BASE = '/Game/Zanka'
MAT = BASE+'/Materials/'
DEST = MAT+'Sets/'
KIT = 'Kit/MI_Kit_'
SLOTS = dict(wood=KIT+'timber', woodDark=KIT+'roof_board', woodPale=KIT+'planks',
             woodChar='Fill/MI_Burnt', woodWeathered=KIT+'roof_board',
             logSide=KIT+'timber', logEnd=KIT+'planks', thatch=KIT+'thatch',
             thatchDark=KIT+'thatch', thatchStraw=KIT+'thatch', thatchCut=KIT+'reed',
             bamboo=KIT+'bamboo', bambooDry=KIT+'bamboo', iron=KIT+'metal',
             stone=KIT+'stone', stoneDark=KIT+'stone', rope=KIT+'rope',
             straw=KIT+'reed', strawPale=KIT+'thatch', vermilion='Fill/MI_Vermilion')
RICE = {'rice','riceRipe','stubble'}


def soft(key):
    # 染めた旗の布は、色ごとに cloth7b1f1a のような名前になる。
    return key.startswith('cloth') or key=='paper'


def special(key):
    return soft(key) or key in RICE | {'water','ember'}


def inputs(root):
    zk = runpy.run_path(str(root/'Scripts/Editor/zk_map.py'))
    area = zk['Map'](root)
    if area.prologue or area.id=='kamakura-return':
        return None
    folder = root/'Assets/Procedural/Maps'/area.id/'Sets'
    catalog = json.loads((folder/'models.json').read_text())
    raw = (area.generated/'sets_mesh.json').read_bytes()
    if (catalog['source']!=hashlib.sha256(raw).hexdigest() or
            catalog['scene']!=hashlib.sha256((area.generated/'scene.json').read_bytes()).hexdigest()):
        raise ValueError('地図と FBX の版が違います')
    return area,folder,catalog['models'],json.loads(raw),zk['sample_height_cm']


def destination(area,row):
    return (BASE if row['common'] else area.data)+'/Meshes/Sets/'


def load(path):
    obj = E.load_asset(path)
    if not obj:
        raise RuntimeError(path)
    return obj


def save(asset):
    if not E.save_loaded_asset(asset,only_if_is_dirty=False):
        raise RuntimeError(asset.get_name())
    return asset


def material(name,instance=False):
    if E.does_asset_exist(DEST+name):
        return load(DEST+name)
    cls,factory = ((u.MaterialInstanceConstant,u.MaterialInstanceConstantFactoryNew)
                   if instance else (u.Material,u.MaterialFactoryNew))
    return tools.create_asset(name,DEST.rstrip('/'),cls,factory())


def shader(key,palette,redo=False):
    # 地図どうしで共有する。無いときと、作り直しを頼んだとき（ZK_REIMPORT=1）だけ作る。
    if not redo and E.does_asset_exist(DEST+'M_Set_'+key):
        return load(DEST+'M_Set_'+key)
    m = material('M_Set_'+key)
    M.delete_all_material_expressions(m)
    prop = u.MaterialProperty
    def node(cls,x,y,**props):
        obj = M.create_material_expression(m,cls,x,y)
        for k,v in props.items():
            obj.set_editor_property(k,v)
        return obj
    def out(expr,pin):
        if not M.connect_material_property(expr,'',pin):
            raise RuntimeError(key+' '+str(pin))
    def custom(code,inputs,y=0):
        pins = []
        for name in inputs:
            pin = u.CustomInput()
            pin.set_editor_property('input_name',name)
            pins.append(pin)
        expr = node(u.MaterialExpressionCustom,-370,y,inputs=pins,code=code,
                    output_type=u.CustomMaterialOutputType.CMOT_FLOAT3)
        for name,(src,channel) in inputs.items():
            if not M.connect_material_expressions(src,channel,expr,name):
                raise RuntimeError(key+' '+name)
        return expr
    def rgb(value):
        return node(u.MaterialExpressionConstant3Vector,-980,-300,constant=u.LinearColor(*value,1))
    time = node(u.MaterialExpressionTime,-1050,530)
    if key=='water':
        m.set_editor_property('blend_mode',u.BlendMode.BLEND_TRANSLUCENT)
        m.set_editor_property('translucency_lighting_mode',u.TranslucencyLightingMode.TLM_SURFACE_PER_PIXEL_LIGHTING)
        m.set_editor_property('screen_space_reflections',True)
        out(rgb((.025,.043,.033)),prop.MP_BASE_COLOR)
        out(node(u.MaterialExpressionConstant,-430,70,r=.73),prop.MP_OPACITY)
        out(node(u.MaterialExpressionConstant,-430,190,r=.075),prop.MP_ROUGHNESS)
        uv = node(u.MaterialExpressionTextureCoordinate,-1020,240)
        out(custom('return normalize(float3(.007*sin(U.x*2.+T*.31),.005*cos(U.y*2.3-T*.26),1.));',
                   {'U':(uv,''),'T':(time,'')},380),prop.MP_NORMAL)
    elif key=='ember':
        out(rgb((.23,.036,.006)),prop.MP_BASE_COLOR)
        out(custom('return float3(1.8,.25,.018)*(1.+.09*sin(T*3.2));',{'T':(time,'')},280),
            prop.MP_EMISSIVE_COLOR)
    else:
        m.set_editor_property('two_sided',True)
        m.set_editor_property('shading_model',u.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
        vc = node(u.MaterialExpressionVertexColor,-1050,80)
        motion = {'W':(vc,'A'),'T':(time,''),'Phase':(vc,'B')}
        if key in RICE:
            motion['U'] = (node(u.MaterialExpressionTextureCoordinate,-1060,320),'')
            tint = '.22,.52,.08' if key=='rice' else '.86,.58,.13'
            color = custom('return V*float3('+tint+');',{'V':(vc,'')},-260)
            wave = 'return float3(.7,1.9,2.)*W*sin(T*2.3+U.y*4.+Phase);'
        else:
            linen = node(u.MaterialExpressionTextureSample,-1280,-400,
                         texture=load(BASE+'/Textures/PH/rough_linen/T_rough_linen_D'))
            color = custom('return Dye*Fabric*Shade*2.;',
                           {'Dye':(rgb(palette[key]),''),'Fabric':(linen,'RGB'),'Shade':(vc,'R')},-290)
            wave = 'return float3(12.,6.,2.)*W*sin(T*2.1+6.283*Phase);'
        out(color,prop.MP_BASE_COLOR)
        out(custom('return C*.34;',{'C':(color,'')},-75),prop.MP_SUBSURFACE_COLOR)
        out(custom(wave,motion,350),
            prop.MP_WORLD_POSITION_OFFSET)
        out(node(u.MaterialExpressionConstant,-400,140,r=.79),prop.MP_ROUGHNESS)
    usage = u.MaterialUsage
    if key in RICE:
        M.set_material_usage(m,usage.MATUSAGE_INSTANCED_STATIC_MESHES)
    if key=='ember':
        M.set_material_usage(m,usage.MATUSAGE_NANITE)
    M.recompile_material(m)
    return save(m)


def smoke(redo=False):
    if not redo and E.does_asset_exist(DEST+'MI_Set_Smoke'):
        return
    mi = material('MI_Set_Smoke',True)
    M.set_material_instance_parent(mi,load(MAT+'M_Smoke'))
    for key,value in dict(PlumeH=2.4,RootRadius=.07,TipRadius=.29,Seed=12.,Density=.48).items():
        M.set_material_instance_scalar_parameter_value(mi,key,value)
    for key,pair in dict(HalfTop=(.8,1.1),Drift=(.12,.46)).items():
        M.set_material_instance_vector_parameter_value(mi,key,u.LinearColor(*pair,0,1))
    M.update_material_instance(mi)
    save(mi)


def ingest(area,folder,row,materials):
    dest = destination(area,row)
    name = row['name']
    path = dest+name
    file = (area.root/'Assets/Procedural/Sets' if row['common'] else folder)/(name+'.fbx')
    digest = hashlib.sha256(file.read_bytes()).hexdigest()
    mesh = load(path) if E.does_asset_exist(path) else None
    nanite = not any(soft(k) or k in RICE for k in row['slots'])
    if not mesh or area.params.get('reimport') or E.get_metadata_tag(mesh,'SetsSHA256')!=digest:
        options = u.FbxImportUI()
        options.set_editor_properties(dict(import_mesh=True,import_materials=False,import_textures=False,
                          import_as_skeletal=False,automated_import_should_detect_type=False))
        sm = options.get_editor_property('static_mesh_import_data')
        sm.set_editor_properties(dict(combine_meshes=True,generate_lightmap_u_vs=False,build_nanite=nanite,
                          auto_generate_collision=False,vertex_color_import_option=u.VertexColorImportOption.REPLACE,
                          normal_import_method=u.FBXNormalImportMethod.FBXNIM_IMPORT_NORMALS))
        task = u.AssetImportTask()
        task.filename,task.destination_name,task.destination_path = str(file),name,dest.rstrip('/')
        task.automated,task.replace_existing,task.save,task.options = True,True,False,options
        tools.import_asset_tasks([task])
        if not task.get_editor_property('imported_object_paths'):
            raise RuntimeError('取込失敗 '+name)
        mesh = load(path)
        E.set_metadata_tag(mesh,'SetsSHA256',digest)
    settings = mesh.get_editor_property('nanite_settings')
    if settings.enabled!=nanite:
        settings.set_editor_property('enabled',nanite)
        u.get_editor_subsystem(u.StaticMeshEditorSubsystem).set_nanite_settings(mesh,settings,True)
    slots = [str(s.material_slot_name) for s in mesh.static_materials]
    if sorted(slots)!=sorted(row['slots']):
        raise RuntimeError(name+' '+str(slots))
    for i,key in enumerate(slots):
        mesh.set_material(i,materials[key])
    bounds = mesh.get_bounds().box_extent
    if any(abs(2*v-100*d)>.2 for v,d in zip((bounds.x,bounds.y,bounds.z),row['dimensions'])):
        raise ValueError('寸法が違います '+name)
    save(mesh)


def main():
    ctx = inputs(Path(u.Paths.project_dir()).resolve().parent)
    if not ctx:
        return {'skipped':True}
    area,folder,models,data,_ = ctx
    keys = sorted({k for row in models for k in row['slots']})
    redo = bool(area.params.get('reimport'))
    mats = {k:shader(k,data['palette'],redo) if special(k) else load(MAT+SLOTS[k]) for k in keys}
    if 'ember' in keys:
        smoke(redo)
    for row in models:
        ingest(area,folder,row,mats)
    return dict(meshes=len(models),slots=keys)


if __name__=='__main__':
    import unreal as u
    E,M = u.EditorAssetLibrary,u.MaterialEditingLibrary
    tools = u.AssetToolsHelpers.get_asset_tools()
    RESULT = main()
