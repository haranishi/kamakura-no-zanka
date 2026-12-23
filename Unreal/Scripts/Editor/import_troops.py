"""地図に依存しない兵と馬。FBX の当たりと UV1 を保持する。"""
import json
from pathlib import Path
import runpy

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
SOURCE = ROOT/'Assets/Procedural/Troops'
MESH, MAT, TEX = ['/Game/Zanka/'+k+'/Troops/' for k in ('Meshes','Materials','Textures')]
RULES = runpy.run_path(str(ROOT/'Tools/map_troops.py'))
GRAPH = runpy.run_path(str(ROOT/'Scripts/Editor/life_materials.py'))['Graph']
MAP = runpy.run_path(str(ROOT/'Scripts/Editor/zk_map.py'))['Map'](ROOT)
PARAMS = MAP.params
EAL, MEL = u.EditorAssetLibrary, u.MaterialEditingLibrary
TOOLS = u.AssetToolsHelpers.get_asset_tools()
SME = u.get_editor_subsystem(u.StaticMeshEditorSubsystem)
TC, ST = u.TextureCompressionSettings, u.MaterialSamplerType
CHANNELS = dict(BaseColor=(TC.TC_DEFAULT, ST.SAMPLERTYPE_COLOR),
                Normal=(TC.TC_NORMALMAP, ST.SAMPLERTYPE_NORMAL),
                Roughness=(TC.TC_GRAYSCALE, ST.SAMPLERTYPE_LINEAR_GRAYSCALE))
# UV1 の印ごとの色。歩く兵（import_people）の材質も同じ式を使う。
EQUIPMENT = """
float k = Dye.x;
if (k < 1.5) return Albedo.rgb * lerp(float3(1,1,1), k<0 ? Coat : Cloth, saturate(abs(k)));
if (k < 2.5) return float3(.17,.065,.026);
if (k < 3.5) return float3(.06,.057,.052);
if (k < 4.5) return float3(.44,.46,.47);
if (k > 6.5) return float3(.32,.042,.016);
// 笠と蓑。面の傾きに沿って菅の葉を並べ、細い縫い目で留める。一色だと紙の傘に、葉を段ごとに切ると瓦に見える。
float3 q = Pos-Feet;
float3 n = normalize(cross(ddx(q),ddy(q))+float3(0,0,1e-9));
float3 side = normalize(cross(n,float3(0,0,1))+float3(1e-5,0,0));
float across = dot(q,side), down = dot(q,cross(side,n));
float turn = floor(atan2(n.y,n.x)*5.093+.5);   // 32 面のうちの何番目か。隣の面と葉の並びを変える。
float leaf = across/1.25+.37*turn;
float tone = frac(sin(floor(leaf)*12.9898+turn*78.233)*43758.5453);
float near = saturate(1.6-2.*fwidth(leaf));
float edge = 1.-.3*near*smoothstep(.34,.5,abs(frac(leaf)-.5));
float fibre = 1.-.1*saturate(1.6-2.*fwidth(across)/.3)*abs(frac(across/.3)*2.-1.);
float seam = 1.-.16*saturate(1.5-fwidth(down)/.8)*smoothstep(.42,.49,abs(frac(down/3.4)-.5));
return (k < 5.5 ? float3(.43,.275,.11) : float3(.37,.225,.083))*lerp(.84,1.12,lerp(.5,tone,near))*edge*fibre*seam;
"""
EQUIPMENT_NORMAL = 'return Dye.x>1.5 ? float3(0,0,1) : N.rgb;'
EQUIPMENT_ROUGHNESS = 'return Dye.x<1.5 ? R.r : (abs(Dye.x-4.)<.5 ? .28 : .78);'


def save(obj):
    if not EAL.save_loaded_asset(obj,only_if_is_dirty=False):
        raise RuntimeError('保存失敗 '+obj.get_name())


def acquire(path, folder, options=None):
    dest = folder+path.stem
    fresh = PARAMS.get('reimport') or not EAL.does_asset_exist(dest)
    if fresh:
        if not path.is_file():
            raise FileNotFoundError(path.name)
        task = u.AssetImportTask()
        task.filename,task.destination_path,task.destination_name = str(path),folder.rstrip('/'),path.stem
        task.automated,task.replace_existing,task.save = True,True,False
        if options:
            task.options = options
        TOOLS.import_asset_tasks([task])
        if not task.get_editor_property('imported_object_paths'):
            raise RuntimeError('取り込み失敗 '+dest)
    obj = EAL.load_asset(dest)
    if not obj:
        raise RuntimeError(dest)
    return obj,fresh


def texture(body,key):
    tex,fresh = acquire(SOURCE/f'T_Troops_{body}_{key}.png',TEX)
    if fresh:
        tex.set_editor_properties(dict(compression_settings=CHANNELS[key][0],srgb=key=='BaseColor',
                                       lod_group=u.TextureGroup.TEXTUREGROUP_CHARACTER))
        if key=='Normal':
            tex.set_editor_property('flip_green_channel',True)
        save(tex)
    return tex


def material(name,cls,factory):
    return (EAL.load_asset(MAT+name) if EAL.does_asset_exist(MAT+name)
            else TOOLS.create_asset(name,MAT.rstrip('/'),cls,factory()))


class TroopGraph(GRAPH):
    def __init__(self):
        self.m = material('M_Troops',u.Material,u.MaterialFactoryNew)
        MEL.delete_all_material_expressions(self.m)
        self.m.set_editor_properties(dict(used_with_instanced_static_meshes=True,
                                          blend_mode=u.BlendMode.BLEND_MASKED))

    def triple(self,i):
        return self.custom('Instance RGB or XYZ','return float3(X,Y,Z);',
                           X=self.data(i),Y=self.data(i+1),Z=self.data(i+2))


def master(defaults):
    # 7 枚の地図で共有する。毎回作り直すと、使っている側の地図まで書き直すことになる。
    if not PARAMS.get('reimport') and EAL.does_asset_exist(MAT+'M_Troops'):
        return EAL.load_asset(MAT+'M_Troops')
    g = TroopGraph()
    prop = u.MaterialProperty
    # 親にも実体を渡す。空の法線と白黒サンプルはコンパイルできない。
    samples = {key:g.node('TextureSampleParameter2D',parameter_name=key,texture=defaults[key],
                          sampler_type=st) for key,(_,st) in CHANNELS.items()}
    uv = g.node('TextureCoordinate',coordinate_index=1)
    base = g.custom('Cloth, coat and equipment',EQUIPMENT,Dye=uv,Albedo=samples['BaseColor'],
                    Cloth=g.varying(g.triple(0)),Coat=g.varying(g.triple(3)),
                    Pos=g.node('WorldPosition'),Feet=g.varying(g.triple(7)))
    normal = g.custom('Tangent normal',EQUIPMENT_NORMAL,Dye=uv,N=samples['Normal'])
    rough = g.custom('Blade and straw',EQUIPMENT_ROUGHNESS,1,Dye=uv,R=samples['Roughness'])
    g.out(base,prop.MP_BASE_COLOR)
    g.out(normal,prop.MP_NORMAL)
    g.out(rough,prop.MP_ROUGHNESS)
    # 束の中心や各 LOD の外接箱では境界がずれる。両方に同じ接地点を渡す。
    delta = g.node('Subtract')
    g.link(g.node('CameraPositionWS'),delta,'A')
    g.link(g.triple(7),delta,'B')
    visible = g.custom('Distance to feet',
                       f'return 1.0-abs(IsFar-step({RULES["RANGE_CM"]}.0,length(Delta)));',
                       1,IsFar=g.data(6),Delta=delta)
    g.out(g.varying(visible),prop.MP_OPACITY_MASK)
    if MEL.set_material_usage(g.m,u.MaterialUsage.MATUSAGE_NANITE) is None:
        raise RuntimeError('兵馬の材質に Nanite の印を付けられない')
    return g.finish()


def instance(body,parent,textures):
    if not PARAMS.get('reimport') and EAL.does_asset_exist(MAT+'MI_Troops_'+body):
        return EAL.load_asset(MAT+'MI_Troops_'+body)
    mi = material('MI_Troops_'+body,u.MaterialInstanceConstant,u.MaterialInstanceConstantFactoryNew)
    mi.set_editor_property('parent',parent)
    for key,tex in textures.items():
        if not MEL.set_material_instance_texture_parameter_value(mi,key,tex):
            raise RuntimeError(body+' '+key)
    MEL.update_material_instance(mi)
    save(mi)
    return mi


def static_mesh(name,info,far,mi):
    opts = u.FbxImportUI()
    opts.set_editor_properties(dict(import_mesh=True,import_as_skeletal=False,import_textures=False,
                                    import_materials=False,automated_import_should_detect_type=False))
    sm = opts.get_editor_property('static_mesh_import_data')
    # この指定を切ると、名前（UBX_・UCX_）で添えた当たりの形も読まれない。近景だけに形があり、遠景には作らせない。
    sm.set_editor_properties(dict(combine_meshes=True,generate_lightmap_u_vs=False,
                                  auto_generate_collision=not far,build_nanite=True))
    mesh,fresh = acquire(SOURCE/(name+'.fbx'),MESH,opts)
    if len(mesh.static_materials)!=1 or mesh.get_num_triangles(0)<=0:
        raise RuntimeError('形か材質枠が不正 '+name)
    bounds = mesh.get_bounds()
    height = info['far' if far else 'near']['height']*100.
    if abs(2*bounds.box_extent.z-height)>3 or abs(bounds.origin.z-bounds.box_extent.z)>3:
        raise RuntimeError('高さか原点が不正 '+name)
    if not far:
        count = SME.get_simple_collision_count(mesh) if info['horse'] else SME.get_convex_collision_count(mesh)
        if count!=1:
            raise RuntimeError('簡易判定が不正 '+name+' '+str(count))
    ns = mesh.get_editor_property('nanite_settings')
    if not ns.enabled:
        ns.set_editor_property('enabled',True)
        SME.set_nanite_settings(mesh,ns,True)
        fresh = True
    if not mesh.get_editor_property('nanite_settings').enabled:
        raise RuntimeError('Nanite '+name)
    if fresh or mesh.get_material(0)!=mi:
        mesh.set_material(0,mi)
        save(mesh)


def main():
    scene = MAP.scene()
    if not scene.get('soldiers') and not scene.get('horses'):
        return dict(skipped=True)
    meta = json.loads((SOURCE/'troops.json').read_text())
    bodies = sorted({row['body'] for row in meta.values()})
    textures = {cid:{k:texture(cid,k) for k in CHANNELS} for cid in bodies}
    parent = master(textures['soldier'])
    children = {cid:instance(cid,parent,textures[cid]) for cid in bodies}
    for key,row in meta.items():
        for far in (False,True):
            name = 'SM_Troops_'+key+('_Far' if far else '')
            static_mesh(name,row,far,children[row['body']])
    return dict(meshes=len(meta)*2,materials=len(children)+1,textures=len(bodies)*3)


if __name__=='__main__':
    RESULT = main()
