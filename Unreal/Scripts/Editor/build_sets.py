"""陣と田だけを差し替える。寸法と位置は最後に cm へ変換する。"""
from collections import defaultdict
from functools import lru_cache
from math import atan2, ceil, cos, degrees, hypot, radians, sin
from pathlib import Path
import runpy
import sys

BASE = '/Game/Zanka'
TAG = 'Zanka:sets_'
STAGES = {'items','walls','logs','bales','rice','paddy','blocks','fire','light'}
DISTANCE = {'rice':6000,'logs':25000,'bales':25000}


def local_to_world(origin,bearing,p):
    angle = radians(bearing)
    x,y,z = p
    return (origin[0]+x*cos(angle)+y*sin(angle),
            origin[1]-x*sin(angle)+y*cos(angle),origin[2]+z)


def wall_blocks(line,height,ground):
    for a,b in zip(line,line[1:]):
        de,dn = b[0]-a[0],b[1]-a[1]
        length = hypot(de,dn)
        count = ceil(length/4.)
        for j in range(count):
            def point(t):
                return a[0]+de*t/count,a[1]+dn*t/count
            e,n = point(j+.5)
            samples = [ground(*point(t)) for t in (j,j+.5,j+1)]
            bottom,top = min(samples)-.16,max(samples)+height
            yield ((e,n,(bottom+top)/2),degrees(atan2(de,dn)),(length/count+.04,.24,top-bottom))


def plan(data,scene,ground,rotation):
    batches = defaultdict(list)
    fires = []
    def add(stage,name,p,yaw,scale=(1,1,1),pitch=0.,roll=0.):
        batches[stage,name].append((p,yaw,scale,pitch,roll))
    for stage in ('items','walls'):
        for row,src in zip(data[stage],scene['sets'][stage],strict=True):
            if src['kind']!=row['kind']:
                raise ValueError(row['name'])
            e,n,z = row['origin']
            bearing = row['bearing']
            if stage=='items':
                e,n,bearing = src['east'],src['north'],src['bearing']
                z = ground(e,n)
            origin = (e,n,z)
            if row['parts']:
                add(stage,row['name'],origin,bearing+90)
            if row['kind']=='campfire':
                fires.append(origin)
            for key,model in [('logs','SM_Set_Log'),('bales','SM_Set_Bale')]:
                for inst in row[key]:
                    x,y,r = inst['yxz']
                    yaw,pitch,roll = rotation(dict(tilt_x_rad=x,tilt_z_rad=r,bearing=bearing-degrees(y)))
                    add(key,model,local_to_world(origin,bearing,inst['p']),yaw,inst['scale'],pitch,roll)
            for block in row['blocks']:
                x,y,_ = local_to_world(origin,bearing,(*block['p'],0))
                w,d,h = block['size']
                add('blocks','Cube',(x,y,ground(x,y)+h/2),90+bearing+block['bearing'],(w,d,h))
            if stage=='walls' and row['kind']!='curtain':
                for pos,yaw,size in wall_blocks(row['line'],src['height_m'],ground):
                    add('blocks','Cube',pos,yaw,size)
    for i,field in enumerate(data['paddy']):
        e,n,z = field['origin']
        if field.get('parts',True):
            add('paddy',field['name'],(e,n,z),90)
        crop = field.get('crop','Rice')
        variants = 2 if crop=='Stubble' else 3
        for j,(x,y) in enumerate(field['points']):
            # 水位は同じ田でも、泥の高さには数 cm の差がある。
            root = ground(e+x,n+y)-.005
            add('rice',f'SM_{crop}_{(i+j)%variants}',(e+x,n+y,root),(j*137.508+i*43)%360)
    return batches,fires


def cm(p):
    e,n,z = p
    return u.Vector(n*100,e*100,z*100)


def transform(row):
    p,yaw,scale,pitch,roll = row
    return u.Transform(location=cm(p),rotation=u.Rotator(yaw=yaw,pitch=pitch,roll=roll),
                       scale=u.Vector(*scale))


def reach(stage,name):
    # 実った稲は、見下ろす画でも金色の田に見える距離まで描く。
    return 40000 if name.startswith('SM_RiceRipe') else DISTANCE.get(stage,0)


def place(world,stage,mesh,rows,created):
    tag = TAG+stage
    label = 'Sets_'+stage+'_'+mesh.get_name()
    if stage in DISTANCE or stage=='blocks':
        actor = u.ZankaSceneTools.spawn_instanced_mesh_actor(world,mesh,[transform(r) for r in rows],
                    label,tag,float(reach(stage,mesh.get_name())),stage in ('logs','bales'))
        if not actor:
            raise RuntimeError(label)
        created.append(actor)
        c = actor.get_component_by_class(u.HierarchicalInstancedStaticMeshComponent)
        if c.get_instance_count()!=len(rows):
            raise RuntimeError(label)
    else:
        (p,yaw,_,_,_), = rows
        actor = actors.spawn_actor_from_class(u.StaticMeshActor,cm(p),u.Rotator(yaw=yaw))
        created.append(actor)
        actor.set_actor_label(label)
        actor.tags = [tag]
        c = actor.static_mesh_component
        c.set_static_mesh(mesh)
        if stage=='paddy':
            # 半透明の水だけは Nanite の代替形で描く。
            c.set_editor_property('disallow_nanite',True)
            c.set_editor_property('cast_shadow',False)
    if stage=='blocks':
        c.set_visibility(False)
        c.set_editor_property('hidden_in_game',True)
        c.set_editor_property('cast_shadow',False)
        c.set_collision_profile_name('BlockAll')
        c.set_collision_enabled(u.CollisionEnabled.QUERY_AND_PHYSICS)
    else:
        c.set_collision_enabled(u.CollisionEnabled.NO_COLLISION)


def fire(i,origin,day,light,load,created):
    e,n,z = origin
    for mesh,mat,dz,scale in [('FlameParticles_24','M_Flame',.46,(.68,.68,.68)),
                              ('SmokeHull','Sets/MI_Set_Smoke',.26,(.8,1.1,2.4))]:
        a = actors.spawn_actor_from_class(u.StaticMeshActor,cm((e,n,z+dz)),u.Rotator())
        created.append(a)
        a.set_actor_label(f'Sets_{mesh}_{i}')
        a.tags = [TAG+'fire']
        c = a.static_mesh_component
        c.set_static_mesh(load(BASE+'/Meshes/FX/SM_'+mesh))
        c.set_material(0,load(BASE+'/Materials/'+mat))
        c.set_collision_enabled(u.CollisionEnabled.NO_COLLISION)
        c.set_editor_property('cast_shadow',False)
        a.set_actor_scale3d(u.Vector(*scale))
    if light:
        a = actors.spawn_actor_from_class(u.PointLight,cm((e,n,z+.53)),u.Rotator())
        created.append(a)
        a.set_actor_label(f'Sets_Light_{i}')
        a.tags = [TAG+'light']
        c = a.get_component_by_class(u.PointLightComponent)
        c.set_editor_properties(dict(intensity=28. if day else 160.,source_radius=12.,
                   attenuation_radius=260.,cast_shadows=False,light_color=u.Color(r=255,g=119,b=45,a=255)))


def main():
    root = Path(u.Paths.project_dir()).resolve().parent
    helpers = runpy.run_path(str(root/'Scripts/Editor/import_sets.py'))
    ctx = helpers['inputs'](root)
    if not ctx:
        return dict(skipped=True)
    area,_,models,data,sample = ctx
    scene = area.scene()
    world = area.open_level()
    existing = list(actors.get_all_level_actors())
    land = area.landscape()
    sys.path.insert(0,str(root/'Tools'))
    try:
        geo = runpy.run_path(str(root/'Tools/map_dress.py'))
        raw = runpy.run_path(str(root/'Tools/map_fill.py'))['elevation'](area.generated,scene['world']['landscape'])
    finally:
        sys.path.pop(0)
    @lru_cache(None)
    def ground(e,n):
        value = sample(land,n*100,e*100)
        return raw(e,n) if value is None else value/100
    @lru_cache(None)
    def load(path):
        obj = u.EditorAssetLibrary.load_asset(path)
        if not obj:
            raise RuntimeError(path)
        return obj
    batches,fires = plan(data,scene,ground,geo['prop_rotation'])
    paths = {r['name']:helpers['destination'](area,r)+r['name'] for r in models}
    paths['Cube'] = '/Engine/BasicShapes/Cube'
    meshes = {name:load(paths[name]) for _,name in batches}
    tags = {TAG+k for k in STAGES}
    old = [a for a in existing if tags.intersection(map(str,a.tags))]
    lights = sum(isinstance(a,u.PointLight) and a not in old for a in existing)
    day = scene['atmosphere']['time']!='night'
    created = []
    removed = False
    try:
        with u.ScopedEditorTransaction('陣と田の配置'):
            for (stage,name),rows in batches.items():
                place(world,stage,meshes[name],rows,created)
            for i,p in enumerate(fires):
                fire(i,p,day,lights+i<8,load,created)
            if any(not tags.intersection(map(str,a.tags)) for a in created):
                raise RuntimeError('配置の印がありません')
            for a in old:
                if not actors.destroy_actor(a):
                    raise RuntimeError('前の配置を削除できません')
                removed = True
        if not u.get_editor_subsystem(u.LevelEditorSubsystem).save_current_level():
            raise RuntimeError('地図を保存できません')
    except Exception:
        if removed:
            u.SystemLibrary.execute_console_command(world,'TRANSACTION UNDO')
        live = actors.get_all_level_actors()
        for a in reversed(created):
            if a in live and not actors.destroy_actor(a):
                u.log_error('配置を復元できません')
        raise
    return dict(saved=True,actors=len(created),previous=len(old),fires=len(fires))


if __name__=='__main__':
    import unreal as u
    actors = u.get_editor_subsystem(u.EditorActorSubsystem)
    RESULT = main()
