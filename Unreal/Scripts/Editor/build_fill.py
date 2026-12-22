"""import_fill の後に地物を追加する。"""
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import runpy
import zlib

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
MAP = runpy.run_path(str(ROOT/'Scripts/Editor/zk_map.py'))['Map'](ROOT)
GEN = MAP.generated
scene = MAP.scene()
kit = json.loads((ROOT/'Assets/Authored/kit/kit_manifest.json').read_text(encoding='utf8'))
params = MAP.params
# エディタを再起動しなくても、更新した形の計算をそのまま読み直す。
geo = runpy.run_path(str(ROOT/'Tools/map_fill.py'))
works = geo['works_for'](scene)
view = geo['ViewArea'](scene)
lights = ((scene.get('lights') or {}).get('houses') or []) if geo['night'](scene) else []
ground = geo['elevation'](GEN, scene['world']['landscape'])
footprints = geo['Footprints'](scene)
stages = {'lamps', 'facilities', 'river', 'rocks', 'fences', 'crags', 'piers', 'moorings', 'wisps', 'clearance'}
selected = set(params.get('stages', stages))
if not selected or not selected <= stages:
    raise ValueError(sorted(selected))
eas = u.get_editor_subsystem(u.EditorActorSubsystem)
les = u.get_editor_subsystem(u.LevelEditorSubsystem)
sme = u.get_editor_subsystem(u.StaticMeshEditorSubsystem)
eal = u.EditorAssetLibrary
world = MAP.placement_level()
local_meshes = MAP.meshes('Fill')

KIT = '/Game/Zanka/Meshes/Kit/'
FILL = '/Game/Zanka/Meshes/Fill/'
MAT = '/Game/Zanka/Materials/Fill/'
PH = '/Game/Zanka/Meshes/PH/'
HISM = u.HierarchicalInstancedStaticMeshComponent
NEAR_M = 60.
# 通し版の朝もやの、時刻ごとの濃さと色。
MIST = dict(morning=(1.,'#c4d8e8'), golden=(.3,'#b7c6d8'), noon=(0.,'#cfe0ea'))
assets = {}
blocking_meshes = {}
groups = defaultdict(list)
counts, collision = {}, Counter()


def load(path):
    if path not in assets:
        assets[path] = eal.load_asset(path)
        if not assets[path]:
            raise RuntimeError('資産なし '+path)
    return assets[path]


def material_path(name):
    # 地図ごとの水だけは、共通の場所でなく地図の側に置く。
    return name if name.startswith('/') else MAT+name


def cm(e, n, z):
    return u.Vector(n*100, e*100, z*100)


def near(e, n):
    return view.near((e,n), NEAR_M)


def add(stage, path, e, n, z, yaw, scale=(1,1,1), pitch=0., material='', slot='', block=None):
    # 離れた物は当たりを持たない束に分ける。家の判定は建て替え前を引き継ぐ。
    if block is None:
        block = near(e, n)
    mesh = load(path)
    rot = u.Rotator(roll=0., pitch=pitch, yaw=yaw)
    tr = u.Transform(location=cm(e,n,z), rotation=rot, scale=u.Vector(*scale))
    if material:
        load(material_path(material))
    groups[stage, path, material, slot, block].append(tr)
    return mesh


def lamps():
    names = {m['source_type']: m['name'] for m in kit['models']}
    lit = {x['house_id'] for x in lights}
    if len(lit) != len(lights) or not lit <= {h['id'] for h in scene['houses']}:
        raise ValueError('家番号の重複または欠落')
    by_color = [0, 0, 0]
    for h in scene['houses']:
        scale = tuple(h['scale'][key] for key in ('east','north','up'))
        mi = ''
        if h['id'] in lit:
            index = h['id'] % 3
            by_color[index] += 1
            mi = 'MI_Lamp_'+str(index)
        add('lamps', KIT+names[h['house_type']], h['east'], h['north'], h['up'], h['bearing']+90,
            scale, material=mi, slot='shoji', block=True)
    counts.update(houses=len(scene['houses']), lamps=sum(by_color), colors=by_color)


def facilities():
    existing = [a for a in eas.get_all_level_actors() if 'Zanka:temple' in map(str, a.tags)]
    if MAP.prologue and scene.get('facilities') and len(existing) != 2:
        raise RuntimeError('浄智寺の2棟を先に配置する')
    details = []
    for f in scene.get('facilities', []):
        if f['facility'] == 'jochiji':
            continue
        name, e, n, yaw, road = geo['facility'](f, scene['roads'])
        statue = f['part'] == 'buddha'
        path = (FILL if statue else KIT)+name
        b = load(path).get_bounds()
        sx, sy = f['width_m']*50/b.box_extent.x, f['depth_m']*50/b.box_extent.y
        # 階段は最下段の位置で接地。像は台座を含め幅の倍率で高さを決める。
        z = ground(f['east'], f['north'])
        sz = sx if statue else 1.
        z -= .6+(b.origin.z-b.box_extent.z)*sz/100
        mi = ''
        if statue:
            mi = 'MI_daibutsu'
        elif name == 'SM_Fill_Burnt':
            mi = 'MI_Burnt'
        elif f['facility'] == 'tsurugaoka' and f['part'] != 'stairs':
            mi = 'MI_Vermilion'
        add('facilities', path, e,n,z, yaw+90, (sx,sy,sz), material=mi, slot='' if statue else 'timber')
        details.append([f['facility'], f['part'], name, round((yaw+180)%360, 2), road])
    counts.update(facilities=len(existing)+len(details), new_facilities=details)


def river():
    rows = geo['river_models'](scene, MAP.prologue)
    water = 'M_Namerigawa'
    if rows and not MAP.prologue:
        look = runpy.run_path(str(ROOT/'Scripts/Editor/map_looks.py'))['look_for'](scene['atmosphere'], params)
        water = runpy.run_path(str(ROOT/'Scripts/Editor/map_water.py'))['local_water'](
            MAP, look, MAT+'M_Namerigawa', 'M_River').get_path_name()
    for name, _ in rows:
        add('river', local_meshes+name, 0,0,0,90, material=water, block=False)
    counts.update(river=len(rows), river_sections=sum(len(r['xy_m']) for _,r in rows))


def crags():
    for i, crag in enumerate(works['crags']):
        x,y = crag['xy_m'][0]
        center = [sum(row)/len(row) for row in zip(*crag['xy_m'])]
        add('crags', local_meshes+'SM_Crag_'+str(i), x,y,ground(x,y),90, material='MI_Crag', block=near(*center))
    counts['crags'] = len(works['crags'])


def rocks():
    paths = [PH+'boulder_01/SM_boulder_01', PH+'rock_moss_set_01_split/SM_rock_moss_set_01_a',
             PH+'rock_moss_set_02_split/SM_rock_moss_set_02_b']
    nrocks = 0
    for group in works['rocks']:
        before = nrocks
        for e,n,size,yaw,index in geo['rocks'](group):
            # 港の石で桟橋を塞がない。早瀬の岩群は川そのものの指定なので残す。
            if group['id'].startswith('harbor'):
                for pier in works['piers']:
                    a,b = pier['xy_m']
                    dist,x,y,_ = geo['projection']((e,n), a, b)
                    clearance = pier['width_m']/2+size*.49
                    if dist < clearance:
                        angle = math.atan2(n-y,e-x)
                        e,n = x+clearance*math.cos(angle), y+clearance*math.sin(angle)
            # 約12万面の大岩は、輪郭が目立つ4m以上の岩だけに使う。
            path = paths[index if index or size >= 4 else 1]
            bounds = load(path).get_bounds()
            o,b = bounds.origin, bounds.box_extent
            k = size*50/max(b.x,b.y)
            t = math.radians(yaw)
            z = ground(e,n)
            height = 2*b.z*k/100
            # 防波堤と岬は海底まで根を伸ばし、頭が潮に洗われる高さにする。
            if group['id'].endswith('-cape') or group['id'].startswith('harbor'):
                height = max(height, (.16*size-z)/.72)
            elif group['id'] == 'river-rapids':
                levels = (geo['river_level']((e,n), r) for r in scene['rivers'])
                water = next((z for z in levels if z is not None), None)
                if water is not None:
                    # 川床に根を残したまま、頭がわずかに水面を出るまで伸ばす。
                    height = max(height, (water+.10*size-z)/.72)
            sz = height*50/b.z
            e0 = e-k*(o.x*math.sin(t)+o.y*math.cos(t))/100
            n0 = n-k*(o.x*math.cos(t)-o.y*math.sin(t))/100
            z0 = z+.22*height-o.z*sz/100
            add('rocks', path, e0,n0,z0, yaw, (k,k,sz), block=near(e,n))
            nrocks += 1
        if nrocks-before != group['count'] or nrocks == before:
            raise RuntimeError(group['id'])
    counts.update(rocks=len(works['rocks']), rock_instances=nrocks)


def fences():
    posts, sections = set(), 0
    for fence in works['fences']:
        if fence['kind'] != 'rail':
            raise ValueError('未対応の柵 '+fence['kind'])
        path = list(geo['fence_path'](fence, ground))
        sz = fence['height_m']/1.1
        for p in path:
            key = tuple(round(v,4) for v in p)
            if key not in posts:
                add('fences', KIT+'SM_Fill_Post', *p, 0., (1,1,sz))
                posts.add(key)
        for a,b in zip(path,path[1:]):
            block = near((a[0]+b[0])/2, (a[1]+b[1])/2)
            for h in (.493,.941):
                pos,yaw,pitch,k = geo['rail_transform'](a,b,h*sz)
                add('fences', KIT+'SM_Fill_Rail', *pos, yaw, (1,1,k), pitch, block=block)
            sections += 1
    counts.update(fences=len(works['fences']), fence_sections=sections, fence_posts=len(posts))


def piers():
    for pier in works['piers']:
        a,b = pier['xy_m']
        yaw = math.degrees(math.atan2(b[0]-a[0], b[1]-a[1]))
        add('piers', KIT+'SM_Fill_Pier', (a[0]+b[0])/2,(a[1]+b[1])/2,pier['deck_m']-4.6,
            yaw+90, (pier['width_m']/2.4, math.dist(a,b)/14, 1))
    counts['piers'] = len(works['piers'])


def moorings():
    if not works['moorings']:
        counts['moorings'] = 0
        return
    sea, = [a for a in eas.get_all_level_actors() if 'Zanka:sea' in map(str,a.tags)]
    for m in works['moorings']:
        mid, draft = {'boat': ('kobune', .26), 'sail': ('hobune', .57)}[m['kind']]
        # 船首は元の -X。海面から喫水分だけ船底を沈める。
        add('moorings', FILL+'SM_'+mid, m['x'],m['y'],sea.get_actor_location().z/100-draft,
            m['yaw_deg']+180, material='MI_'+mid)
    counts['moorings'] = len(works['moorings'])


def mist(w):
    """朝もやの濃さ（中心からの広がり・高さ）、上へ薄くなる速さ、色。"""
    r,h,strength = w['radius_m'],w['height_m'],w['strength']
    if MAP.prologue:
        return .028*strength,.17*strength,r/h*2.,(.76,.72,.66)
    # 通し版は薄い膜 2 枚で、横から見ても後ろを 4 割弱しか隠さない。エンジンは濃さに半径を掛けるので、先に割っておく。
    # 上へ薄くなる速さは、エンジンの中で 1/100 になる。小さいと平らな層にならず、半径いっぱいの球が木立の上へそびえる。
    share,code = MIST[scene['atmosphere']['time']]
    color = runpy.run_path(str(ROOT/'Scripts/Editor/map_looks.py'))['linear'](code)
    return .45*strength*w.get('gain',share)/r,2.,300.*r/h,[.9*v/max(color) for v in color]


def wisps():
    for i, w in enumerate(scene.get('wisps') or []):
        r,h = w['radius_m'],w['height_m']
        across,upward,falloff,color = mist(w)
        pos = cm(w['east'], w['north'], w['up']+w['lift_m']+h/2)
        a = eas.spawn_actor_from_class(u.LocalFogVolume, pos)
        if not a:
            raise RuntimeError('地霧を作れない')
        a.set_actor_label('Wisp_'+str(i))
        a.tags = ['Zanka:wisps']
        # 局所霧の球は等方拡大だけを使い、層の薄さは高さ方向の減衰で作る。
        a.set_actor_scale3d(u.Vector(r/5,r/5,r/5))
        c = a.get_component_by_class(u.LocalFogVolumeComponent)
        c.set_radial_fog_extinction(across)
        c.set_height_fog_extinction(upward)
        c.set_height_fog_falloff(falloff)
        c.set_fog_albedo(u.LinearColor(*color,1))
    counts['wisps'] = len(scene.get('wisps') or [])


def clearance_plan(actors):
    # 幹の判定は木と別の束。根元の位置で同じように除き、見えない壁を残さない。
    plan = []
    tags = {'Zanka:'+key for key in ('trees', 'plants', 'clutter', 'collision')}
    for a in actors:
        match = tags.intersection(map(str, a.tags))
        if not match:
            continue
        key = match.pop().split(':')[1]
        for c in a.get_components_by_class(HISM):
            cut = []
            for i in range(c.get_instance_count()):
                p = c.get_instance_transform(i, True).translation
                if footprints.contains(p.y/100, p.x/100):
                    cut.append(i)
            if cut:
                plan.append((key, c, cut))
    return plan


def gate_collision(mesh):
    # 自動の凸分解では石段を柱の根元まで覆い、床が約30cm浮く。kit_fill.tower の寸法に合わせる。
    row = next(m for m in kit['models'] if m['name'] == mesh.get_name())
    sx, sy = (100*d/r for d,r in zip(row['dimensions_m'], row['before_fit_xy_m']))
    boxes = []

    def box(x,y,low,top,w,d):
        elem = u.KBoxElem()
        elem.set_editor_properties(dict(center=u.Vector(x*sx,y*sy,(low+top)*50), x=w*sx, y=d*sy, z=(top-low)*100))
        boxes.append(elem)

    box(0,0,-.6,.45,9.41,5.41)
    for side in (-1,1):
        for i in range(3):
            box(0,side*(5.41/2+(i+.45)*.283),-.044,.45-.15*i,3.36+.033*i,.298)
        box(side*2.56,0,.45,3.6,3.16,3.87)
    box(0,0,3.6,row['above_ground_m'],9.25,5.7)
    body = mesh.get_editor_property('body_setup')
    geom = body.get_editor_property('agg_geom')
    if len(geom.get_editor_property('box_elems')) == len(boxes) and not sme.get_convex_collision_count(mesh):
        return
    geom.set_editor_property('convex_elems', [])
    geom.set_editor_property('box_elems', boxes)
    body.set_editor_property('agg_geom', geom)
    if not eal.save_loaded_asset(mesh, only_if_is_dirty=False):
        raise RuntimeError('三門の当たりを保存できない')


def collision_shape(mesh):
    name = mesh.get_name()
    if name == 'SM_Fill_Romon':
        return gate_collision(mesh)
    hulls = sme.get_convex_collision_count(mesh)
    # 取り込み時の凸包一つでは、岩壁のくぼみが塞がる。
    divide = name.startswith('SM_Crag_')
    if hulls > 1 or (not divide and (hulls or sme.get_simple_collision_count(mesh))):
        return
    if divide:
        ok = sme.set_convex_decomposition_collisions(mesh, 8, 24, 100000)
    else:
        ok = sme.add_simple_collisions(mesh, u.ScriptingCollisionShapeType.NDOP26) >= 0
    if not ok or not eal.save_loaded_asset(mesh, only_if_is_dirty=False):
        raise RuntimeError('当たりを作れない '+name)


def prepare_groups():
    # 既存の束を外す前に、部材の不足と材質名の違いを検出する。
    for stage,path,material,slot,block in groups:
        mesh = load(path)
        if material and slot and slot not in {str(m.material_slot_name) for m in mesh.static_materials}:
            raise RuntimeError(path+' に '+slot+' が無い')
        if block:
            blocking_meshes[path] = MAP.collision_mesh(mesh, collision_shape)


def put_groups():
    triangles, bundles, instances = Counter(), Counter(), Counter()
    distinct = {}
    for (stage, path, material, slot, block), transforms in groups.items():
        mesh = blocking_meshes[path] if block else load(path)
        name = mesh.get_name()
        category = 'unlit' if stage == 'lamps' and not material else stage
        label = '_'.join(filter(None, (category.capitalize(), name, material.rsplit('.')[-1], 'Near' if block else 'Far')))
        a = u.ZankaSceneTools.spawn_instanced_mesh_actor(world, mesh, transforms, label, 'Zanka:'+stage, 0., stage != 'river')
        if not a:
            raise RuntimeError('束を作れない '+label)
        if stage == 'lamps':
            # 既存の家の再構築・当たり判定スクリプトからも追えるようにする。
            a.tags = ['Zanka:houses', 'Zanka:lamps'] if material else ['Zanka:houses']
        c = a.get_component_by_class(HISM)
        # 再配置しても材質の個体差を変えない。
        c.set_editor_property('instancing_random_seed', (zlib.crc32(label.encode()) & 0x7fffffff) or 1)
        if material:
            index = c.get_material_index(slot) if slot else 0
            if index < 0:
                raise RuntimeError(name+' に '+slot+' が無い')
            mi = load(material_path(material))
            c.set_material(index, mi)
            if c.get_material(index) != mi:
                raise RuntimeError(label+' の材質が違う')
        if stage == 'river':
            for prop in ('cast_shadow', 'affect_dynamic_indirect_lighting', 'affect_distance_field_lighting',
                         'visible_in_real_time_sky_captures'):
                c.set_editor_property(prop, False)
        if block:
            c.set_collision_profile_name('BlockAll')
            c.set_collision_enabled(u.CollisionEnabled.QUERY_AND_PHYSICS)
        else:
            c.set_collision_enabled(u.CollisionEnabled.NO_COLLISION)
        n = c.get_instance_count()
        if n != len(transforms) or (c.get_collision_enabled() != u.CollisionEnabled.NO_COLLISION) != block:
            raise RuntimeError(label+' の実数か当たりが違う')
        bundles[category] += 1
        instances[category] += n
        if block:
            collision[category] += n
        if stage != 'lamps':
            # Nanite の代替メッシュと原形を二重に数えない。
            if path not in distinct:
                distinct[path] = (mesh.get_num_nanite_triangles() if mesh.get_editor_property('nanite_settings').enabled
                                  else mesh.get_num_triangles(0))
            triangles[stage] += n*distinct[path]
    counts.update(bundles=bundles, instances=instances, blocking=collision, triangles=triangles,
                  total_triangles=sum(triangles.values()), unique_triangles=sum(distinct.values()))


def main():
    actors = list(eas.get_all_level_actors())
    # 灯りがない地図では第1弾の家をそのまま使う。点灯済みなら消灯して戻す。
    if 'lamps' in selected and not lights and not any('Zanka:lamps' in map(str,a.tags) for a in actors):
        selected.remove('lamps')
        counts.update(lamps=0, colors=[0,0,0])
    tags = {'Zanka:'+key for key in selected}
    if 'lamps' in selected:
        tags.add('Zanka:houses')
    old = [a for a in actors if tags.intersection(map(str, a.tags))]
    for build in (lamps, facilities, river, crags, rocks, fences, piers, moorings):
        if build.__name__ in selected:
            build()
    cuts = clearance_plan(actors) if 'clearance' in selected else []
    removed = Counter()
    for key, _, rows in cuts:
        removed[key] += len(rows)
    counts.update(clearance=removed, previous_actors=len(old))
    if params.get('preview'):
        return dict(counts, planned_bundles=len(groups), saved=False)

    prepare_groups()
    # 同じラベルに通し番号を付けさせない。置き換えは一度の「元に戻す」で扱える単位にまとめる。
    with u.ScopedEditorTransaction(MAP.name+' の地物を配置'):
        for a in old:
            if not eas.destroy_actor(a):
                raise RuntimeError('旧配置の削除に失敗')
        put_groups()
        if 'wisps' in selected:
            wisps()
        for key, c, rows in cuts:
            before = c.get_instance_count()
            c.modify()
            c.remove_instances(sorted(rows, reverse=True))
            if c.get_instance_count() != before-len(rows):
                raise RuntimeError('足元の除去に失敗 '+key)
    if cuts:
        u.SystemLibrary.execute_console_command(world, 'grass.FlushCache')
    if not les.save_current_level():
        raise RuntimeError('保存に失敗 '+MAP.level)
    return dict(counts, saved=True, actors=len(eas.get_all_level_actors()))


RESULT = main()
