"""build_life_meshes.py の後に、地図へ第3段を配置する。
ue_run.py --params '{"density":1,"drift_density":0.3}'。FBX 更新時は reimport、材質更新時は materials を true にする。
"""
from collections import Counter
import json
from pathlib import Path
import runpy
import zlib

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
SOURCE = ROOT/'Assets/Procedural/Life'
zk = runpy.run_path(str(ROOT/'Scripts/Editor/zk_map.py'))
MAP = zk['Map'](ROOT)
MESH = '/Game/Zanka/Meshes/Life/'
TAG = 'Zanka:life_'
EAL = u.EditorAssetLibrary
EAS = u.get_editor_subsystem(u.EditorActorSubsystem)
LES = u.get_editor_subsystem(u.LevelEditorSubsystem)
HISM = u.HierarchicalInstancedStaticMeshComponent
WORLD = MAP.placement_level()
life = runpy.run_path(str(ROOT/'Tools/map_life.py'))
shaders = runpy.run_path(str(ROOT/'Scripts/Editor/life_materials.py'))


def read(path):
    return json.loads(path.read_text(encoding='utf8'))


params = MAP.params
scene = MAP.scene()
selected = set(params.get('stages', life['TAGS']))
if not selected or not selected.issubset(life['TAGS']):
    raise ValueError(sorted(selected))
meta = read(SOURCE/'life.json')
kit = read(ROOT/'Assets/Authored/kit/kit_manifest.json')
land = MAP.landscape()


def ground(e,n):
    # 斜面の三角形上と、元の高さ画像の双線形補間では数 cm ずれる。
    height = zk['sample_height_cm'](land,n*100.,e*100.)
    if height is None:
        raise ValueError('地表なし '+str((e,n)))
    return height*.01


def vec(e,n,z):
    return u.Vector(n*100.,e*100.,z*100.)


def load_mesh(key):
    name = 'SM_Life_'+key
    path = MESH+name
    if not MAP.prologue and not EAL.does_asset_exist(path) and key.startswith('Cards_'):
        # 序幕で未使用の枚数だけを既存 FBX から地図の側に取り込む。
        path = MAP.meshes('Life')+name
    # 共通の置き場に在る形は書き換えない。まだ無い形（昼だけで使う細かい体）は、どの地図からでも足す。
    local = MAP.prologue or path.startswith(MAP.data+'/Meshes/') or not EAL.does_asset_exist(path)
    create = local and (params.get('reimport') or (params.get('poses_only') and key in meta['poses'])
                        or not EAL.does_asset_exist(path))
    if create:
        file = SOURCE/(name+'.fbx')
        if not file.is_file():
            raise FileNotFoundError(file.name)
        opts = u.FbxImportUI()
        opts.set_editor_properties(dict(import_mesh=True, import_as_skeletal=False, import_materials=False,
                                        import_textures=False, automated_import_should_detect_type=False))
        sm = opts.get_editor_property('static_mesh_import_data')
        sm.set_editor_properties(dict(combine_meshes=True,generate_lightmap_u_vs=False,
                                      auto_generate_collision=False,build_nanite=False))
        task = u.AssetImportTask()
        task.filename,task.destination_path,task.destination_name = str(file),path.rsplit('/',1)[0],name
        task.automated,task.replace_existing,task.save,task.options = True,True,False,opts
        u.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
        if not task.get_editor_property('imported_object_paths'):
            raise RuntimeError('取り込み失敗 '+name)
    obj = EAL.load_asset(path)
    if not obj or obj.get_num_triangles(0)<=0 or len(obj.static_materials)!=1:
        raise RuntimeError('メッシュかスロットが不正 '+name)
    if local and obj.get_editor_property('nanite_settings').enabled:
        ns = obj.get_editor_property('nanite_settings')
        ns.set_editor_property('enabled',False)
        u.get_editor_subsystem(u.StaticMeshEditorSubsystem).set_nanite_settings(obj,ns,True)
        create = True
    # 小さな翼だけを囲むと、旋回の中心が画面から出た瞬間に鳥まで消える。
    extent = {'Kite':(6200,6200,215),'Crow':(1650,125,130),
              'Sparrow':(6,1,18),'Dragonfly':(245,105,65)}.get(key)
    if extent and local:
        for prop in ('negative_bounds_extension','positive_bounds_extension'):
            if obj.get_editor_property(prop) != u.Vector(*extent):
                obj.set_editor_property(prop,u.Vector(*extent))
                create = True
    if create and not EAL.save_loaded_asset(obj,only_if_is_dirty=False):
        raise RuntimeError('メッシュの保存失敗 '+name)
    if key.startswith('Cards_') and obj.get_num_triangles(0)!=2*int(key.split('_')[1]):
        raise RuntimeError('粒の枚数が違う '+name)
    if key in meta['poses']:
        height = 2*obj.get_bounds().box_extent.z
        if abs(height-100*meta['poses'][key]['height']) > 2.5:
            raise RuntimeError('身長の単位か軸が違う '+name+' '+str(height))
    return obj


def load_material(key):
    path = shaders['DEST']+'M_Life_'+key
    # 序幕で使わない材質は、昼の地図の側から作る。
    if (MAP.prologue or key.endswith('Day')) and (params.get('materials') or not EAL.does_asset_exist(path)):
        mat = shaders['create'](key)
    else:
        mat = EAL.load_asset(path)
    if not mat or (MAP.prologue and u.MaterialEditingLibrary.get_statistics(mat).num_pixel_shader_instructions <= 0):
        raise RuntimeError('材質のコンパイル失敗 '+key)
    return mat


def casts_shadow(key):
    # 夕闇では人の影が出ない。昼に影が無いと、足が地面から浮いて見える。
    return not MAP.prologue and key in ('people','crowds')


def bundle(created, key, mesh, material, cull, rows):
    label = 'Life_%s_%s_%d' % (key,mesh.get_name()[8:],cull)
    cull *= MAP.cull_scale
    transforms = [u.Transform(location=vec(e,n,z),rotation=u.Rotator(yaw=yaw),scale=u.Vector(*scale))
                  for e,n,z,yaw,scale,data in rows]
    a = u.ZankaSceneTools.spawn_instanced_mesh_actor(WORLD,mesh,transforms,label,TAG+key,cull*100.,False)
    if not a:
        raise RuntimeError('束の作成失敗 '+label)
    created.append(a)
    c = a.get_component_by_class(HISM)
    c.set_editor_property('instancing_random_seed',(zlib.crc32(label.encode()) & 0x7fffffff) or 1)
    c.set_material(0,material)
    c.set_collision_enabled(u.CollisionEnabled.NO_COLLISION)
    c.set_cull_distances(int(cull*85),int(cull*100))
    c.set_editor_property('cast_shadow',casts_shadow(key))
    for prop in ('affect_dynamic_indirect_lighting','affect_distance_field_lighting',
                 'visible_in_real_time_sky_captures'):
        c.set_editor_property(prop,False)
    width = len(rows[0][-1])
    if width:
        c.set_num_custom_data_floats(width)
        for i,row in enumerate(rows):
            for j,value in enumerate(row[-1]):
                last = i==len(rows)-1 and j==width-1
                if not c.set_custom_data_value(i,j,float(value),last):
                    raise RuntimeError('束の追加値を設定できない '+label)
    if (c.get_instance_count()!=len(rows) or c.get_material(0)!=material
            or c.get_collision_enabled()!=u.CollisionEnabled.NO_COLLISION
            or c.get_editor_property('instance_end_cull_distance')!=int(cull*100)
            or TAG+key not in map(str,a.tags)):
        raise RuntimeError('実配置と指定が違う '+label)
    return c.get_instance_count()


def point_light(created,number,e,n,z,strength):
    a = EAS.spawn_actor_from_class(u.PointLight,vec(e,n,z))
    if not a:
        raise RuntimeError('火の点光を作れない')
    created.append(a)
    a.tags = [TAG+'burning_houses']
    a.set_actor_label('Life_Glow_'+str(number))
    c = a.get_component_by_class(u.PointLightComponent)
    c.set_editor_properties(dict(intensity=75.*strength,light_color=u.Color(r=255,g=94,b=28,a=255),
        attenuation_radius=520.,source_radius=48.,cast_shadows=False,max_draw_distance=7500.*MAP.cull_scale,
        max_distance_fade_range=1200.*MAP.cull_scale,indirect_lighting_intensity=0.,volumetric_scattering_intensity=0.))
    if c.get_editor_property('cast_shadows'):
        raise RuntimeError('火の影が有効')
    for sprite in a.get_components_by_class(u.BillboardComponent):
        sprite.set_visibility(False)


def main():
    # FBX 読み込みで孤立点が消えると上下端が数 mm 変わる。実寸で子供の倍率を決める。
    raw = scene.get('dressing') or {}
    scene['dressing'] = {k: raw.get(k) or [] for k in selected}
    if 'crowds' in selected:
        scene['dressing']['people'] = raw.get('people') or []
    people = any(scene['dressing'].get(k) for k in ('people','crowds'))
    poses = {name:load_mesh(name) for name in meta['poses']} if people or MAP.prologue else {}
    for name,mesh in poses.items():
        b = mesh.get_bounds()
        meta['poses'][name].update(height=b.box_extent.z*.02, bottom=(b.origin.z-b.box_extent.z)*.01)
    groups,lights,counts = life['plan'](scene,kit,meta,ground,float(params.get('density',1)),
                                       float(params.get('drift_density',.3)))
    groups = {k:v for k,v in groups.items() if k[0] in selected}
    counts = {k:v for k,v in counts.items() if k in selected}
    # 候補が範囲外でも虫の資産は作っておく。全資産が揃うまでは前の配置を外さない。
    extra = {'Dragonfly'} if MAP.prologue else set()
    meshes = {key:poses.get(key) or load_mesh(key) for key in sorted(extra|{k[1] for k in groups})}
    mats = {key:load_material(key) for key in sorted(extra|{k[2] for k in groups})}
    tags = {TAG+key for key in selected}
    old = [a for a in EAS.get_all_level_actors() if tags.intersection(map(str,a.tags))]
    triangles, bundles, masked = Counter(),Counter(),Counter()
    created = []
    failure = None
    modified = False
    with u.ScopedEditorTransaction(MAP.name+' の火と町人、鳥と虫、落ち葉'):
        try:
            for (key,name,kind,cull),rows in groups.items():
                mesh = meshes[name]
                n = bundle(created,key,mesh,mats[kind],cull,rows)
                tris = n*mesh.get_num_triangles(0)
                triangles[key] += tris
                bundles[key] += 1
                if mats[kind].get_editor_property('blend_mode')==u.BlendMode.BLEND_MASKED:
                    masked[kind] += tris//2
            for row in lights:
                point_light(created,*row)
            actual = sum(bool(tags.intersection(map(str,a.tags))) for a in EAS.get_all_level_actors())-len(old)
            if actual!=len(groups)+len(lights) or actual!=len(created):
                raise RuntimeError('第3段の配置数が違う')
            for actor in old:
                if not EAS.destroy_actor(actor):
                    raise RuntimeError('第3段の旧配置を外せない')
                modified = True
        except Exception as exc:
            failure = exc
    try:
        if failure:
            raise failure
        if not LES.save_current_level():
            raise RuntimeError('保存失敗 '+MAP.level)
    except Exception:
        if modified:
            u.SystemLibrary.execute_console_command(WORLD,'TRANSACTION UNDO')
        live = EAS.get_all_level_actors()
        for actor in reversed(created):
            if actor in live and not EAS.destroy_actor(actor):
                u.log_error('第3段の新配置を外せない '+actor.get_actor_label())
        if any(actor not in live for actor in old):
            u.log_error('第3段の復元に失敗。保存せず '+MAP.level+' を開き直してください')
        raise
    return dict(saved=True,previous=len(old),actors=actual,counts=counts,triangles=triangles,
                embers_per_source=[life['count_at'](f['embers'],float(params.get('density',1)))
                                    for f in scene['dressing'].get('fire_sources', [])],
                total_triangles=sum(triangles.values()),bundles=bundles,total_bundles=sum(bundles.values()),
                masked_cards=masked,total_masked_cards=sum(masked.values()),additive_cards=0,
                lights=len(lights),meshes=len(meshes),materials=len(mats))


RESULT = main()
