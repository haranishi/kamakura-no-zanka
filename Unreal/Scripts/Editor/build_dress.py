"""import_dress.py の後に実行。preview=true は資産・地図を変更しない。"""
from collections import Counter, defaultdict
from functools import lru_cache
import hashlib
import json
import math
from pathlib import Path
import runpy
import sys
from types import SimpleNamespace
import zlib

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
zk = runpy.run_path(str(ROOT/'Scripts/Editor/zk_map.py'))
MAP = zk['Map'](ROOT)
GEN = MAP.generated
BASE = '/Game/Zanka/'
PH = BASE+'Meshes/PH/'
MESH = BASE+'Meshes/Dress/SM_Dress_'
MAT = BASE+'Materials/Dress/MI_Dress_'
HISM = u.HierarchicalInstancedStaticMeshComponent
E = u.EditorAssetLibrary
actors = u.get_editor_subsystem(u.EditorActorSubsystem)
levels = u.get_editor_subsystem(u.LevelEditorSubsystem)
sme = u.get_editor_subsystem(u.StaticMeshEditorSubsystem)
world = MAP.placement_level()
land = MAP.landscape()
params = MAP.params
scene = MAP.scene()
sys.path.insert(0,str(ROOT/'Tools'))
try:
    import map_fill as geo
    D = SimpleNamespace(**runpy.run_path(str(ROOT/'Tools/map_dress.py')))
finally:
    sys.path.pop(0)
view = geo.ViewArea(scene)
layers = D.layers(scene)
stages = set(D.STAGES) | {'clearance'}
selected = set(params.get('stages', stages))
if not selected or not selected <= stages:
    raise ValueError(sorted(selected))
dress = {key: rows if key in selected else [] for key,rows in layers.items()}
models = {}
terrain = set(D.terrain_names(layers))
if MAP.prologue or any(dress[k] for k in set(D.STAGES)-{
        'bridges','berms','wet_banks','terrace','racks','straw','understory','burnt','props'}):
    catalog = json.loads((ROOT/'Assets/Procedural/Dress/models.json').read_text())
    source = ROOT/'Generated'/zk['PROLOGUE']/'scene.json'
    if catalog['scene'] != hashlib.sha256(source.read_bytes()).hexdigest():
        raise RuntimeError('共通の小物と序幕の書き出しが違う')
    models = {m['name']:m for m in catalog['models']}
if not MAP.prologue and D.terrain_names(dress):
    local = json.loads((MAP.procedural()/'models.json').read_text())
    if {m['name'] for m in local['models']} != terrain:
        raise RuntimeError('地図ごとの橋・路肩・護岸が違う')
    models.update({m['name']:m for m in local['models']})
if dress['burnt']:
    extra = json.loads((ROOT/'Assets/Procedural/Dress/extra.json').read_text())
    models['SM_Dress_Burnt'] = extra['Burnt']
raw_height = geo.elevation(GEN,scene['world']['landscape'])
groups = defaultdict(list)
blocking_meshes = {}
records = Counter()
kit = json.loads((ROOT/'Assets/Authored/kit/kit_manifest.json').read_text())
plants,clearance = D.planting(scene,kit) if selected & {'fields','clearance'} or dress['understory'] else ([],None)
counts = {}


@lru_cache(None)
def load(path):
    obj = E.load_asset(path)
    if not obj:
        raise RuntimeError('資産がない '+path)
    return obj


def height(e,n):
    h = zk['sample_height_cm'](land,n*100,e*100)
    if h is None:
        return raw_height(e,n)
    return h/100.


def cm(e,n,z):
    return u.Vector(n*100,e*100,z*100)


def near(*points):
    return D.near_view(points,view)


def put(stage, name, pos, yaw, scale=(1.,1.,1.), pitch=0., roll=0., block=False,
        material='', slot='', units=1):
    if stage not in selected:
        return
    path = name if name.startswith('/') else MESH+name
    if 'SM_Dress_'+name in terrain:
        path = MAP.meshes('Dress')+'SM_Dress_'+name
    mesh = load(path)
    if not mesh.get_editor_property('nanite_settings').enabled:
        raise RuntimeError('Nanite 未設定 '+path)
    if material:
        load(material)
    if slot and slot not in [str(m.material_slot_name) for m in mesh.static_materials]:
        raise RuntimeError(path+' '+slot)
    if min(scale)<=0 or not all(map(math.isfinite,(*pos,*scale,yaw,pitch,roll))):
        raise ValueError((stage,pos,scale))
    groups[stage,path,block,material,slot].append(u.Transform(location=cm(*pos),
            rotation=u.Rotator(roll=roll,pitch=pitch,yaw=yaw),scale=u.Vector(*scale)))
    records[stage] += units


def leafy(path):
    # 序幕の木は遠くで葉を間引く。昼は枯れ木に見えるので、葉の面積を保つ写しを使う。
    if MAP.prologue or params.get('preview'):
        return path
    day_tree = runpy.run_path(str(ROOT/'Scripts/Editor/map_trees.py'))['day_tree']
    return day_tree(path).get_path_name().split('.')[0]


def avenue():
    for i,r in enumerate(dress['bridges']):
        name = 'Bridge'+str(i)
        info = models['SM_Dress_'+name]
        put('bridges',name,info['origin'],90.,block=near(*r['deck_m']))
    # pine_tree_01 は元の3本で約1,675万頂点。既存の軽い針葉樹を樹冠と樹高に合わせる。
    for r in dress['pines']:
        pine = leafy(PH+'fir_tree_01_split/SM_fir_tree_01_'+'abc'[r['variant']])
        b = load(pine).get_bounds().box_extent
        k = 100*r['crown_radius_m']/max(b.x,b.y)
        e,n,z = D.grounded(r,height)
        put('pines',pine,(e,n,z-.07),r['bearing'],(k,k,50*r['height_m']/b.z),
            pitch=math.degrees(r['lean_rad']))
    if dress['torii']:
        ref, = [m for m in kit['models'] if m['name']=='SM_Fill_Torii']
        # kit_fill.torii の柱心は X=±2.76。端の笠木の張り出しで倍率を決めない。
        spacing = 5.52*ref['dimensions_m'][0]/ref['before_fit_xy_m'][0]
    for r in dress['torii']:
        a,b = r['posts_m']
        p,yaw,pitch,_,length = D.span(a,b)
        scale = length/spacing,2*r['post_radius_m']/ref['dimensions_m'][1],r['height_m']/ref['above_ground_m']
        put('torii',BASE+'Meshes/Kit/SM_Fill_Torii',p,yaw,scale,pitch,
            material=BASE+'Materials/Fill/MI_Vermilion',slot='timber')
        # 第1段の鳥居には触れず、必要な時だけ柱2本の判定を別に置く。
        if near(a,b):
            w,h = 2*r['post_radius_m'],r['height_m']
            for x,y,z in (a,b):
                put('torii','Paver',(x,y,z+h*(.5+.068/.204)),yaw,(w,w,h/.204),block=True,units=0)
    for stage,key in (('berms','Berms'),('wet_banks','Banks')):
        if dress[stage]:
            info = models['SM_Dress_'+key]
            put(stage,key,info['origin'],90.,units=info['records'])
    berm = D.surface_sample(*D.berm_surface(layers['berms'])[:2])
    grass = PH+'grass_medium_02_split/SM_grass_medium_02_e'
    for r in dress['tufts']:
        e,n,z = D.xyz(r)
        surface = berm(e,n)
        if surface is not None:
            z = surface
        b = load(grass).get_bounds().box_extent
        k = r['height_m']*50/b.z
        put('tufts',grass,(e,n,z-.016),r['bearing'],(k,k,k),material=MAT+'tuft')


def town():
    for stage,name in (('pavers','Paver'),('lanterns','Lantern'),('gorinto','Gorinto'),
                       ('jizo','Jizo'),('banners','Banner'),('yards','')):
        for r in dress[stage]:
            p = D.grounded(r,height)
            k = r['scale']
            if stage=='gorinto':
                k *= (.66,.95)[r['variant']]
            scale = k,k,k
            mat,slot = '',''
            if stage=='pavers':
                scale = r['width_m'],r['depth_m'],1.
            elif stage=='lanterns' and (not geo.night(scene) or not r.get('lit')):
                mat,slot = BASE+'Materials/Kit/MI_Kit_shoji','window'
            elif stage=='banners' and r['variant']:
                mat,slot = MAT+'banner_red','banner'
            asset = name or ('Firewood','Bucket')[r['variant']]
            yaw,pitch,roll = D.prop_rotation(r)
            put(stage,asset,p,yaw,scale,pitch,roll,block=stage!='pavers' and near(p),material=mat,slot=slot)
    for r in dress['fences']:
        a,b = r['xyz_m']
        pos,yaw,pitch,roll,length = D.span(a,b,r['slope_z'])
        scale = length/4.,r['depth_m']/.12,r['height_m']/D.FENCE_HEIGHT[r['kind']]
        put('fences',r['kind'].title(),pos,yaw,scale,pitch,roll,near(a,b))
    for stage,name in (('gardens','Garden'),('tents','Tent'),('burnt','Burnt')):
        for r in dress[stage]:
            p = D.grounded(r,height)
            pitch = math.atan(r['slope_x'])
            roll = -math.atan(r['slope_z']*math.cos(pitch))
            w,d,_ = models['SM_Dress_'+name]['dimensions_m']
            put(stage,name,p,r['bearing']+90.,(r['width_m']/w,r['depth_m']/d,1.),
                math.degrees(pitch),math.degrees(roll))


def terraces():
    for r in dress['terrace']:
        e,n,z = D.grounded(r,height)
        w,d,h = r['width_m'],r['depth_m'],r['height_m']
        yaw,pitch,roll = D.prop_rotation(r)
        put('terrace','Wallstone'+str(r['variant']),(e,n,z-.5*h),yaw,(w,d,h),pitch,roll)
    for stage,name,w,d,h in (('racks','Rack',4.,1.6,1.8),('straw','Straw',.76,.76,1.2)):
        for r in dress[stage]:
            p = D.grounded(r,height)
            scale = r['width_m']/w,r['depth_m']/d,r['height_m']/h
            put(stage,name,p,r['bearing']+90.,scale,block=near(p))


def household():
    for r in dress['props']:
        p = D.grounded(r,height)
        yaw,pitch,roll = D.prop_rotation(r)
        put('props',r['kind'].title(),p,yaw,r['scale'],pitch,roll,block=r['solid'] and near(p))


@lru_cache(None)
def variants(kind):
    names = {'shrub':('shrub_02','shrub_04'),'sapling':('fir_sapling_medium',)}
    paths = []
    for name in names[kind]:
        for asset in E.list_assets(PH+name+'_split/',recursive=False,include_folder=False):
            path = asset.split('.')[0]
            mesh = load(path)
            # Nanite を切ってある形は、地面の自動の草が使っている。設定を変えずに外す。
            if isinstance(mesh,u.StaticMesh) and mesh.get_editor_property('nanite_settings').enabled:
                paths.append(path)
    if not paths:
        raise RuntimeError('分割した草木がない '+kind)
    return sorted(paths,key=lambda p:p.rsplit('/',1)[-1])


def understory():
    blocked = D.planting_blocked(scene,kit,clearance)
    rows = dress['understory']
    dress['understory'] = [r for r in rows if near(D.xyz(r)) and not blocked(r['east'],r['north'])]
    counts['skipped_understory'] = len(rows)-len(dress['understory'])
    for r in dress['understory']:
        e,n = r['east'],r['north']
        paths = variants(r['kind'])
        path = paths[r['id']%len(paths)]
        # 分割した資産には実寸の 1/100 の物がある。
        size = load(path).get_bounds().box_extent.z*2/100
        put('understory',path,(e,n,height(e,n)),r['bearing'],(r['height_m']/size,)*3)


def waterfront():
    boat = BASE+'Meshes/Fill/SM_kobune'
    for r in dress['beach_boats']:
        p,cargo,(yaw,pitch,roll) = D.boat_pose(r,height)
        b = load(boat).get_bounds().box_extent
        scale = r['depth_m']*50/b.x,r['width_m']*50/b.y,57./b.z
        put('beach_boats',boat,p,yaw,scale,pitch,roll,material=BASE+'Materials/Fill/MI_kobune')
        if r['bundle']:
            put('beach_boats','Cargo',cargo,yaw,pitch=pitch,roll=roll,units=0)
    moved = 0
    for r in dress['shore']:
        e,n = D.shore_point(r,layers['bridges'])
        moved += (e,n)!=(r['east'],r['north'])
        z = height(e,n)
        w,d,h = r['width_m'],r['depth_m'],r['height_m']
        if r['kind']=='wood':
            # 枝は横木の径 .086 m、材の中心は原点面より .28 m 上。
            d,h = d/.086,h/.086
            z -= .28*h
        elif r['kind']=='shell':
            h /= .41
        put('shore',r['kind'].title(),(e,n,z),r['bearing']+90.,(w,d,h))
    for r in dress['rocks']:
        path = PH+'rock_moss_set_02_split/SM_rock_moss_set_02_'+'abcd'[r['variant']]
        b = load(path).get_bounds()
        o,v = b.origin,b.box_extent
        e,n,_ = D.xyz(r)
        base,tall = D.rock_body(r,height(e,n))
        k = r['width_m']*50/max(v.x,v.y)
        sz = tall*50/v.z
        a = math.radians(r['bearing'])
        p = (e-k*(o.x*math.sin(a)+o.y*math.cos(a))/100,n-k*(o.x*math.cos(a)-o.y*math.sin(a))/100,
             base-(o.z-v.z)*sz/100)
        put('rocks',path,p,r['bearing'],(k,k,sz))
    waters = [D.surface_sample(*geo.river_mesh(r)[:2]) for r in scene.get('rivers', [])]
    level = lambda e,n: next((z for water in waters if (z := water(e,n)) is not None), None)
    foam = [(r,[r] if MAP.prologue or r['kind'] not in (2,'rapid') else D.rapids(r,level)) for r in dress['foam']]
    records['foam'] += len(foam)
    counts['foam_parts'] = sum(len(parts) for _,parts in foam)
    overlap = 0
    for r in (p for _,parts in foam for p in parts):
        e,n,z = D.xyz(r)
        surface = level(e,n)
        if surface is not None:
            overlap += 1
            z = surface+.03
        pitch = math.atan(r['slope'])
        put('foam','Foam',(e,n,z),r['bearing'],(r['length_m']/math.cos(pitch),r['width_m'],1.),
            pitch=math.degrees(pitch),material='' if MAP.prologue else MAT+'foam_day',units=0)
    counts.update(foam_over_water=overlap, shore_moved=moved, cargo=sum(r['bundle'] for r in dress['beach_boats']))


def fields():
    for kind,rows in plants:
        model = kind.title()
        scale = 1.
        if kind == 'shrub_01' and rows:
            model = PH+'shrub_01_split/SM_shrub_01_a'
            # 分割片は実寸の1/100。低木の高さを約60 cmにそろえる。
            scale = 30./load(model).get_bounds().box_extent.z
        for e,n,yaw,k in rows:
            put('fields',model,(e,n,height(e,n)-.008),yaw,(k*scale,)*3,units=0)
        records['fields'] += 1
    counts['blocked_fields'] = sum(not rows for _, rows in plants)
    counts['blocked_plants'] = sum(r['count'] for r,(_,rows) in zip(dress['fields'],plants,strict=True)
                                   if not rows)


def plan_clearance(existing):
    # 担当範囲に重なる既存の散布だけを抜く。木と幹の判定は構造物の直下のみ。
    solid = {'bridges','torii','berms','pavers','lanterns','gorinto','jizo','fences','gardens','tents','beach_boats',
             'racks','terrace','straw','burnt'}
    trunks = D.Clearance({k:layers[k] for k in solid})
    tags = {'Zanka:'+s for s in ('trees','collision','plants','clutter')}
    cuts = []
    for actor in existing:
        match = tags.intersection(map(str,actor.tags))
        if not match:
            continue
        tag = match.pop()
        index = trunks if tag in ('Zanka:trees','Zanka:collision') else clearance
        for c in actor.get_components_by_class(HISM):
            rows = []
            pad = .1 if tag=='Zanka:plants' else .25
            before = c.get_instance_count()
            for i in range(before):
                p = c.get_instance_transform(i,True).translation
                if index.contains(p.y/100,p.x/100,pad):
                    rows.append(i)
            if rows:
                cuts.append((tag,c,rows,before))
    return cuts


def collision_shape(stage,mesh):
    if stage=='bridges':
        # 各床板と欄干の間を通れるよう、橋全体の凸包を作らない。
        body = mesh.get_editor_property('body_setup')
        body.set_editor_property('collision_trace_flag',u.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
    elif stage=='banners':
        # 布を壁にしない。通り道に近い幟も、竿だけに当たる。
        box = u.KBoxElem()
        box.set_editor_properties(dict(center=u.Vector(0.,0.,189.),x=7.,y=7.,z=422.))
        body = mesh.get_editor_property('body_setup')
        geom = body.get_editor_property('agg_geom')
        geom.set_editor_properties(dict(convex_elems=[],box_elems=[box]))
        body.set_editor_property('agg_geom',geom)
    elif sme.get_simple_collision_count(mesh):
        return
    elif sme.add_simple_collisions(mesh,u.ScriptingCollisionShapeType.NDOP26)<0:
        raise RuntimeError('当たりを追加できない '+mesh.get_name())
    if not E.save_loaded_asset(mesh,only_if_is_dirty=False):
        raise RuntimeError('当たりを保存できない '+mesh.get_name())


def check_plan():
    expected = {key:len(dress[key]) for key in D.STAGES}
    if records != Counter(expected):
        raise RuntimeError((expected,records))
    actual = Counter()
    bundles = Counter()
    tris = Counter()
    blocking = Counter()
    distinct = {}
    for (stage,path,block,mat,slot),rows in groups.items():
        mesh = load(path)
        if path not in distinct:
            distinct[path] = mesh.get_num_nanite_triangles()
            if not distinct[path]:
                raise RuntimeError('三角形がない '+path)
        tris[stage] += len(rows)*distinct[path]
        bundles[stage] += 1
        actual[stage] += len(rows)
        if block:
            blocking[stage] += len(rows)
    required = dict(expected,torii=expected['torii']+blocking['torii'],
                    fields=sum(r['count'] for r in dress['fields'])-counts.get('blocked_plants',0),
                    berms=int(bool(expected['berms'])),wet_banks=int(bool(expected['wet_banks'])),
                    beach_boats=expected['beach_boats']+counts.get('cargo',0),
                    foam=counts.get('foam_parts',0))
    if actual!=Counter(required):
        raise RuntimeError((actual,required))
    counts.update(records=expected,instances=actual,bundles=bundles,blocking=blocking,
                  triangles=tris,total_triangles=sum(tris.values()),unique_triangles=sum(distinct.values()),
                  total_bundles=len(groups),total_instances=sum(actual.values()))


def put_groups(created):
    small = {'fields','tufts','shore','foam','wet_banks','pavers'}
    for (stage,path,block,mat,slot),rows in groups.items():
        mesh = blocking_meshes[path] if block else load(path)
        label = '_'.join(filter(None,('Dress',stage,mesh.get_name(),mat.rsplit('/',1)[-1],'Near' if block else 'Far')))
        distance = {'fields':8000.,'tufts':9500.,'shore':7000.,'foam':16500.}.get(stage,0.)
        a = u.ZankaSceneTools.spawn_instanced_mesh_actor(world,mesh,rows,label,'Zanka:dress_'+stage,
                                                        distance*MAP.cull_scale,stage not in small)
        if not a:
            raise RuntimeError(label)
        created.append(a)
        c = a.get_component_by_class(HISM)
        c.set_editor_property('instancing_random_seed',(zlib.crc32(label.encode())&0x7fffffff) or 1)
        if stage=='banners':
            stop = int(6000*MAP.cull_scale)
            c.set_editor_property('world_position_offset_disable_distance',stop)
            if c.get_editor_property('world_position_offset_disable_distance')!=stop:
                raise RuntimeError('幟の揺れの停止距離が違う '+label)
        if mat:
            index = c.get_material_index(slot) if slot else 0
            if index<0:
                raise RuntimeError(label+' '+slot)
            c.set_material(index,load(mat))
            if c.get_material(index)!=load(mat):
                raise RuntimeError('材質が違う '+label)
        if stage=='torii' and block:
            c.set_visibility(False)
            c.set_editor_property('hidden_in_game',True)
            c.set_editor_property('cast_shadow',False)
        if block:
            c.set_collision_profile_name('BlockAll')
            c.set_collision_enabled(u.CollisionEnabled.QUERY_AND_PHYSICS)
        else:
            c.set_collision_enabled(u.CollisionEnabled.NO_COLLISION)
        if c.get_instance_count()!=len(rows) or (c.get_collision_enabled()!=u.CollisionEnabled.NO_COLLISION)!=block:
            raise RuntimeError('配置数か当たりが違う '+label)


def main():
    existing = list(actors.get_all_level_actors())
    tags = {'Zanka:dress_'+key for key in selected if key != 'clearance'}
    old = [a for a in existing if tags.intersection(map(str,a.tags))]
    cuts = plan_clearance(existing) if 'clearance' in selected else []
    if selected.intersection({'bridges','pines','torii','berms','tufts','wet_banks'}):
        avenue()
    if selected.intersection({'pavers','lanterns','gorinto','jizo','banners','yards','fences','gardens','tents','burnt'}):
        town()
    if selected.intersection({'terrace','racks','straw'}):
        terraces()
    if 'props' in selected:
        household()
    if dress['understory']:
        understory()
    if selected.intersection({'beach_boats','shore','rocks','foam'}):
        waterfront()
    if 'fields' in selected:
        fields()
    check_plan()
    removed = Counter()
    for key,c,rows,before in cuts:
        if len(rows)!=len(set(rows)) or any(i<0 or i>=before for i in rows):
            raise RuntimeError('足元の除去番号が不正 '+key)
        removed[key] += len(rows)
    counts.update(previous=len(old),clearance=removed)
    if params.get('preview'):
        return dict(counts,saved=False)
    for stage,path,block,_,_ in groups:
        if block:
            blocking_meshes[path] = MAP.collision_mesh(load(path), lambda m: collision_shape(stage,m))
    created = []
    failure = None
    modified = False
    with u.ScopedEditorTransaction(MAP.name+' の町と道を配置'):
        try:
            put_groups(created)
            actual = sum(bool(tags.intersection(map(str,a.tags))) for a in actors.get_all_level_actors())-len(old)
            if actual!=len(groups) or actual!=len(created):
                raise RuntimeError('第2段の束数かタグが違う')
            # 全束の番号を先に検査し、1束でも変わっていたら旧配置を残す。
            for key,c,rows,before in cuts:
                if before!=c.get_instance_count():
                    raise RuntimeError('足元の除去番号が変わった '+key)
            for a in old:
                if not actors.destroy_actor(a):
                    raise RuntimeError('第2段の旧配置を外せない')
                modified = True
            for key,c,rows,before in cuts:
                c.modify()
                modified = True
                c.remove_instances(sorted(rows,reverse=True))
                if c.get_instance_count()!=before-len(rows):
                    raise RuntimeError('足元の除去数が違う '+key)
        except Exception as exc:
            # 削除済みの旧配置も戻せるよう、履歴を閉じてから今回の操作を取り消す。
            failure = exc
    try:
        if failure:
            raise failure
        if cuts:
            u.SystemLibrary.execute_console_command(world,'grass.FlushCache')
        if not levels.save_current_level():
            raise RuntimeError('保存できない '+MAP.level)
    except Exception:
        if modified:
            u.SystemLibrary.execute_console_command(world,'TRANSACTION UNDO')
        live = actors.get_all_level_actors()
        for a in reversed(created):
            if a in live and not actors.destroy_actor(a):
                u.log_error('第2段の新配置を外せない '+a.get_actor_label())
        if any(a not in live for a in old) or any(c.get_instance_count()!=n for _,c,_,n in cuts):
            u.log_error('第2段の復元に失敗。保存せず '+MAP.level+' を開き直してください')
        raise
    return dict(counts,saved=True)


RESULT = main()
