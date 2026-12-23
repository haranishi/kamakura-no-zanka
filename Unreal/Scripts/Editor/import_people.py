"""歩く町の人と兵。地図に依存しない体・段階・材質・動きを /Game/Zanka/People に作る。

どの体も束（Instanced Skinned Mesh）で描く。村人の体は共有なので触らず、複製のほうに段階と材質を付ける。
params: {"reimport": true} で作り直す。材質を作るので、描画あり（ZK_RENDER=1）で流す。
"""
import json
from pathlib import Path
import runpy

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
SOURCE = ROOT/'Assets/Procedural/People'
CHARACTERS = '/Game/Zanka/Characters/'
DEST = '/Game/Zanka/People/'
TROOPS = runpy.run_path(str(ROOT/'Scripts/Editor/import_troops.py'))
GRAPH, save, acquire = (TROOPS[k] for k in ('GRAPH','save','acquire'))
REIMPORT = TROOPS['PARAMS'].get('reimport')
EAL, MEL = u.EditorAssetLibrary, u.MaterialEditingLibrary
TOOLS = u.AssetToolsHelpers.get_asset_tools()
SKELETAL = u.get_editor_subsystem(u.SkeletalMeshEditorSubsystem)
FOLK = ('villager_m','villager_f','child','nibakobi')
SEATED = ('villager_m','villager_f')
# 画面の高さに占める割合。これを下回ると次の段へ。5 段目は 60m 先の、豆粒ほどの人。
SIZES = (1.,.32,.16,.075,.036)
# 元の体に対する三角形の割合。兵は Blender で作った段（12,000・5,000・2,000・800）を読む。
SHARES = (1.,.4,.16,.065,.026)


def load(path):
    asset = EAL.load_asset(path)
    if not asset:
        raise RuntimeError('資産が無い '+path)
    return asset


def fresh(path):
    if not EAL.does_asset_exist(path):
        return True
    if REIMPORT and not EAL.delete_asset(path):
        raise RuntimeError('作り直せない '+path)
    return bool(REIMPORT)


def set_lod(mesh, i, key, value):
    SKELETAL.set_lod_properties(mesh,i,{key:value})
    if value.strip('()') not in SKELETAL.get_lod_properties(mesh,i)[key]:
        raise RuntimeError('段の設定が入らない %s %d %s' % (mesh.get_name(),i,key))


class SkinGraph(GRAPH):
    def __init__(self, name):
        self.m = TOOLS.create_asset(name,DEST.rstrip('/'),u.Material,u.MaterialFactoryNew())

    def finish(self):
        MEL.layout_material_expressions(self.m)
        for use in (u.MaterialUsage.MATUSAGE_SKELETAL_MESH,u.MaterialUsage.MATUSAGE_INSTANCED_SKINNED_MESH):
            if MEL.set_material_usage(self.m,use) is None:
                raise RuntimeError('束の体の材質に印を付けられない '+self.m.get_name())
        MEL.recompile_material(self.m)
        save(self.m)
        return self.m


def folk_material():
    """置き物だった頃（life_materials.cloth）と同じ染め分け。"""
    if not fresh(DEST+'M_People'):
        return load(DEST+'M_People')
    g, prop = SkinGraph('M_People'), u.MaterialProperty
    base, normal = (u.EditorAssetLibrary.load_asset(CHARACTERS+'Materials/MI_villager_m').get_texture_parameter_value(k)
                    for k in ('BaseColor','Normal'))
    color = g.node('TextureSampleParameter2D',parameter_name='BaseColor',texture=base)
    tint = g.custom('Dyed cloth','return Albedo.rgb*lerp(float3(.66,.79,.94),float3(1.04,.81,.62),Hue);',
                    Albedo=color,Hue=g.data(0))
    g.out(tint,prop.MP_BASE_COLOR)
    g.out(g.node('TextureSampleParameter2D',parameter_name='Normal',texture=normal,
                 sampler_type=u.MaterialSamplerType.SAMPLERTYPE_NORMAL),prop.MP_NORMAL)
    g.out(g.node('Constant',r=.81),prop.MP_ROUGHNESS)
    return g.finish()


def troop_material():
    if not fresh(DEST+'M_Troop'):
        return load(DEST+'M_Troop')
    g, prop = SkinGraph('M_Troop'), u.MaterialProperty
    textures = {k:TROOPS['texture']('soldier',k) for k in TROOPS['CHANNELS']}
    samples = {k:g.node('TextureSampleParameter2D',parameter_name=k,texture=textures[k],sampler_type=st)
               for k,(_,st) in TROOPS['CHANNELS'].items()}
    uv = g.node('TextureCoordinate',coordinate_index=1)
    cloth = g.custom('Instance dye','return float3(X,Y,Z);',X=g.data(0),Y=g.data(1),Z=g.data(2))
    # 笠と蓑の葉は、曲げる前の体の上に描く。世界の位置で描くと、歩くたびに葉が流れる。
    base = g.custom('Cloth and equipment',TROOPS['EQUIPMENT'],Dye=uv,Albedo=samples['BaseColor'],Cloth=cloth,Coat=cloth,
                    Pos=g.varying(g.node('PreSkinnedPosition')),Feet=g.node('Constant3Vector'))
    g.out(base,prop.MP_BASE_COLOR)
    g.out(g.custom('Tangent normal',TROOPS['EQUIPMENT_NORMAL'],Dye=uv,N=samples['Normal']),prop.MP_NORMAL)
    g.out(g.custom('Blade and straw',TROOPS['EQUIPMENT_ROUGHNESS'],1,Dye=uv,R=samples['Roughness']),prop.MP_ROUGHNESS)
    return g.finish()


def instance(name, parent, textures):
    path = DEST+'MI_'+name
    if fresh(path):
        mi = TOOLS.create_asset('MI_'+name,DEST.rstrip('/'),u.MaterialInstanceConstant,u.MaterialInstanceConstantFactoryNew())
        mi.set_editor_property('parent',parent)
        for key, tex in textures.items():
            if not MEL.set_material_instance_texture_parameter_value(mi,key,tex):
                raise RuntimeError(name+' '+key)
        MEL.update_material_instance(mi)
        save(mi)
    return load(path)


def dress(mesh, material):
    """材質を付け、全部の段を束で描ける形にする。1 段でも抜けると、その段の距離で人が消える。"""
    slots = list(mesh.get_editor_property('materials'))
    if len(slots) != 1:
        raise RuntimeError('材質の枠が 1 つでない '+mesh.get_name())
    slots[0].set_editor_property('material_interface',material)
    mesh.set_editor_property('materials',slots)
    if SKELETAL.get_lod_count(mesh) != len(SIZES):
        raise RuntimeError('段の数が違う '+mesh.get_name())
    for i, size in enumerate(SIZES):
        build = SKELETAL.get_lod_build_settings(mesh,i)
        build.set_editor_property('optimize_for_instancing',True)
        SKELETAL.set_lod_build_settings(mesh,i,build)
        set_lod(mesh,i,'ScreenSize','(Default=%f)' % size)
    counts = [SKELETAL.get_num_verts(mesh,i) for i in range(len(SIZES))]
    if any(b >= a*.8 for a,b in zip(counts,counts[1:])):
        raise RuntimeError('遠い段が軽くなっていない %s %s' % (mesh.get_name(),counts))
    save(mesh)
    return counts


def folk(body, parent):
    path, source = DEST+'SK_People_'+body, CHARACTERS+body+'/SK_'+body
    if fresh(path):
        mesh = EAL.duplicate_asset(source,path)
        # 段の数を決めてから割合を入れ、もう一度作る。割合は、作り直したときに初めて効く。
        for step in ('count','shape'):
            if not mesh or not SKELETAL.regenerate_lod(mesh,len(SIZES),False,False):
                raise RuntimeError('段を作れない '+body)
            if step == 'count':
                for i, share in enumerate(SHARES[1:],1):
                    set_lod(mesh,i,'ReductionSettings','(NumOfTrianglesPercentage=%f)' % share)
    looks = load(CHARACTERS+'Materials/MI_'+body)
    return dress(load(path),instance('People_'+body,parent,
                                     {k:looks.get_texture_parameter_value(k) for k in ('BaseColor','Normal')}))


def options(skeleton, animation):
    ui = u.FbxImportUI()
    kind = u.FBXImportType.FBXIT_ANIMATION if animation else u.FBXImportType.FBXIT_SKELETAL_MESH
    ui.set_editor_properties(dict(automated_import_should_detect_type=False,import_textures=False,import_materials=False,
                                  mesh_type_to_import=kind,import_mesh=not animation,import_animations=animation,
                                  import_as_skeletal=not animation,create_physics_asset=False,skeleton=skeleton))
    data = ui.get_editor_property('anim_sequence_import_data' if animation else 'skeletal_mesh_import_data')
    data.set_editor_properties(dict(convert_scene=True,import_uniform_scale=1.))
    return ui


def troop(body, info, parent):
    source = info['source']
    skeleton = load(CHARACTERS+source+'/SK_'+source).get_editor_property('skeleton')
    path = SOURCE/('SK_Troop_'+body+'.fbx')
    mesh, new = acquire(path,DEST,options(skeleton,False))
    if mesh.get_editor_property('skeleton') != skeleton:
        raise RuntimeError('骨組みが元の体と違う '+body)
    if new:
        for i in range(1,len(SIZES)):
            if SKELETAL.import_lod(mesh,i,str(path.with_name(path.stem+'_LOD%d.fbx' % i))) != i:
                raise RuntimeError('段を取り込めない '+body+' '+str(i))
    textures = {k:TROOPS['texture'](source,k) for k in TROOPS['CHANNELS']}
    return dress(mesh,instance('Troop_'+source,parent,textures))


def clip(name, body, seconds):
    skeleton = load(CHARACTERS+body+'/SK_'+body).get_editor_property('skeleton')
    anim, new = acquire(SOURCE/(name+'.fbx'),DEST+'Anims/',options(skeleton,True))
    length = anim.get_play_length()
    if abs(length-seconds) > .05:
        raise RuntimeError('動きの長さが違う %s %.3f %.3f' % (name,length,seconds))
    if new:
        save(anim)
    return round(length,3)


def main():
    skin = json.loads((SOURCE/'troops_skin.json').read_text(encoding='utf-8'))
    out = dict(vertices={},clips={})
    parent = folk_material()
    for body in FOLK:
        out['vertices'][body] = folk(body,parent)
    for body in SEATED:
        meta = json.loads((ROOT/'Assets/Characters'/body/(body+'.json')).read_text(encoding='utf-8'))
        seconds = next(c['seconds'] for c in meta['clips'] if c['name'] == 'Sit_Cross_Legged_on_Floor')
        for side in ('L2','L1','R1','R2'):
            name = 'A_People_%s_Sit_%s' % (body,side)
            out['clips'][name] = clip(name,body,seconds)
    parent = troop_material()
    for body, info in skin['bodies'].items():
        out['vertices'][body] = troop(body,info,parent)
    for body, rows in skin['clips'].items():
        for key, row in rows.items():
            name = 'A_Troop_%s_%s' % (body,key)
            out['clips'][name] = clip(name,body,row['seconds'])
    return out


if __name__ == '__main__':
    RESULT = main()
