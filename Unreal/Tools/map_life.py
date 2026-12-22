"""第3段の配置計算。地図は東、北、標高の m。材質の変位はメッシュのローカル cm。"""
from collections import Counter
import math
from pathlib import Path
from random import Random
import runpy

geo = runpy.run_path(str(Path(__file__).with_name('map_fill.py')))
CARD_STEP = 128
POSES = {
    'Watch': ('villager_m','Alert',.41),
    'Talk': ('villager_f','Stand_and_Chat',.38),
    'Sit': ('villager_m','Sit_Cross_Legged_on_Floor',.55),
    'Walk': ('villager_m','Casual_Walk',.24),
    'Hurry': ('villager_f','CMU_Jog',.72),
    'Run': ('villager_m','CMU_Run',.12),
    'Child': ('child','CMU_Run',.54),
    'Pack': ('nibakobi','Walk',.14),
    'PackStep': ('nibakobi','Walk',.64),
}
# 街道の両脇で顔まで見える4人だけは、同じコマの細かいメッシュを使う。
DETAIL = ('Walk','Child','Pack','PackStep')
# 昼は顔も着物の皺も見える。道から外れて近寄れる所までは、立っている人も群れもみな細かい形にする。
NEAR_M, DAY_NEAR_M = 10., 30.
TAGS = ('fire_sources','burning_houses','people','crowds','kites','crows','flocks','dragonflies','drift')
PARTICLES = ('leaf','petal','firefly')
# 昼は空を背に 1 枚ずつ見えるので、夕暮れの 3 割まで減らす。
DAY_DRIFT = .3
# 夕闇で見えるように倍の大きさにしてある雀を、昼は翼を広げて 28cm の実物大に戻す
DAY_SPARROW = .55
# プレイヤーと案内役が並んで通る範囲。中心線だけを空けると袖や荷が道に突き出す。
PASSAGE_M = 4.
CROWD_GAP_M = 3.
RANGE_M = 80.


def xy(row):
    return row['east'], row['north']


def local(e, n, yaw, x, y):
    """Blender の +X、+Y を、配置済みの UE の yaw で地図に戻す。"""
    t = math.radians(yaw)
    return e+x*math.sin(t)-y*math.cos(t), n+x*math.cos(t)+y*math.sin(t)


def target_pose(p):
    if p['type'] == 'child':
        return 'Child'
    if not p['moving']:
        if p['role'] == 'sitter':
            return 'Sit'
        return 'Talk' if p['type'] == 'villager_f' else 'Watch'
    if p.get('carry') == 'pack':
        return 'Pack' if p['variant'] % 2 else 'PackStep'
    if p['type'] == 'villager_f':
        return 'Hurry'
    return 'Run' if p['role'] == 'traveller' and p['variant'] % 2 else 'Walk'


def count_at(limit, ratio):
    return min(limit, math.floor(limit*ratio+.5))


def plan(scene, kit, meta, ground, density=1., drift_density=.3):
    """戻り値は束別の (東, 北, 高さ, yaw, 倍率, 追加値)、点光、配置・除外の内訳。"""
    if not (0 <= density <= 1 and 0 <= drift_density <= 1):
        raise ValueError('density と drift_density は 0〜1')
    dressing = {k: (scene.get('dressing') or {}).get(k) or [] for k in TAGS}
    day = not geo['night'](scene)
    if day:
        drift_density *= DAY_DRIFT
    view = geo['ViewArea'](scene)
    groups, lights = {}, []
    counts = {k: Counter(input=len(dressing[k]), placed=0) for k in TAGS}
    limit = RANGE_M if view.route else view.SPAWN

    def add(key, mesh, mat, e, n, z, yaw, scale, data, cull):
        groups.setdefault((key,mesh,mat,cull), []).append((e,n,z,yaw,scale,data))

    def keep(key, ident):
        if Random('1333:'+key+':'+str(ident)).random() < density:
            return True
        counts[key]['density'] += 1
        return False

    # 既存の家の束や障子は差し替えない。キット実寸の棟と窓を使う。
    models = {m['source_type']:m for m in kit['models']}
    key = 'burning_houses'
    for b in dressing[key]:
        h = scene['houses'][b['house_index']]
        if h['id'] != b['house_id']:
            raise ValueError('火元の家番号が不一致')
        if not keep(key,h['id']):
            continue
        kind = h['house_type']
        e,n = xy(h)
        yaw = h['bearing']+90
        sx,sy,sz = scale = tuple(h['scale'][k] for k in ('east','north','up'))
        z = h['up']
        add(key,'Screen_'+kind,'Screen',e,n,z,yaw,scale,(),180)
        window = meta['screens'][kind]
        x,y,w = window['center']
        dx,dy,_ = window['normal']
        a,c = local(e,n,yaw,x*sx+dx*.24,y*sy+dy*.24)
        # 炎の原点は立方の中央。上昇を始める高さを棟と窓の少し下にする。
        def flame(ix,iy,base,size):
            add(key,'Cards_12','Flame',ix,iy,base+size*.5,0,(size,)*3,(size,),260)
        flame(a,c,z+w*sz-.42,1.85*(.7+.3*b['strength']))
        top = z+models[kind]['above_ground_m']*sz
        length = models[kind]['dimensions_m'][1]*sy
        for t,j in ((-.29,.55),(0,.77),(.24,.48)):
            a,c = local(e,n,yaw,0,t*length)
            size = b['width_m']*j*(.63+.37*b['strength'])
            flame(a,c,top-size*.115,size)
        a,c = local(e,n,yaw,x*sx+dx*1.2,y*sy+dy*1.2)
        lights.append((h['id'],a,c,ground(a,c)+1.22,b['strength']))
        counts[key]['placed'] += 1

    key = 'fire_sources'
    for f in dressing[key]:
        count = count_at(f['embers'],density)
        counts[key]['embers_cut'] += f['embers']-count
        if not count:
            counts[key]['density'] += 1
            continue
        e,n = xy(f)
        size = 1.8*f['radius_m']
        add(key,'Cards_'+str(f['embers']),'Ember',e,n,ground(e,n)+size*.5,0,(size,)*3,(size,count),235)
        counts[key]['placed'] += 1
        counts[key]['embers'] += count

    def person(key,pose,e,n,yaw,scale,height=None):
        dist = view.distance((e,n))
        if dist <= 40:
            counts[key]['checked_40m'] += 1
            if view.route and dist < PASSAGE_M:
                counts[key]['passage'] += 1
                return
        close = dist <= DAY_NEAR_M if day else key=='people' and dist <= NEAR_M and pose in DETAIL
        counts[key]['detailed'] += int(close)
        mesh = pose+'_Near' if close else pose
        body = meta['poses'][mesh]
        if height is not None:
            scale = height/body['height']
        cull = (75 if close else 62) if key=='people' else (145 if dist<=40 else 98)
        floor = ground(e,n)-.012-body.get('bottom',0)*scale
        add(key,mesh,POSES[pose][0],e,n,floor,yaw,(scale,)*3,(),cull)
        counts[key]['placed'] += 1

    key = 'people'
    people = dressing[key]
    for p in people:
        if keep(key,p['id']):
            person(key,target_pose(p),*xy(p),p['bearing'],p['scale'],p.get('height_m'))

    key = 'crowds'
    names = {p['group'] for p in people}
    for c in dressing[key]:
        total = c['count']
        counts[key]['candidates'] += total
        # 高密度側は再抽選される。番号が違っても同じ場所に集まる群れを落とす。
        if c['group'] in names or any(math.dist(xy(p),xy(c)) <= c['radius_m']+CROWD_GAP_M for p in people):
            counts[key]['duplicates'] += total
            counts[key]['duplicate_groups'] += 1
            continue
        before = counts[key]['placed']
        rng = Random('1333:'+c['group'])
        start = rng.uniform(0,360)
        for j in range(total):
            angle = start+j*360/total
            radius = c['radius_m'] if total>1 else 0.
            e,n = local(*xy(c),angle,radius,0)
            pose = rng.choice(('Walk','Watch','Talk','Hurry'))
            scale = rng.uniform(.94,1.06)
            if keep(key,(c['group'],j)):
                person(key,pose,e,n,c['bearing'],scale)
        if counts[key]['placed'] > before:
            counts[key]['groups'] += 1

    for key,model,span,near,far in (('kites','Kite',2.4,520,390),('crows','Crow',1.3,255,165),
                                    ('flocks','Sparrow',.5,53,29)):
        for i,p in enumerate(dressing[key]):
            e,n = xy(p)
            cull = near if view.near((e,n), RANGE_M) else far
            rng = Random('1333:'+key+str(i))
            scale = p['size_m']/span
            mat = model
            if day and model == 'Sparrow':
                mat = 'SparrowDay'
                scale *= DAY_SPARROW
            # 鳶は1群1羽。群れごとに四捨五入すると半減指定でも全羽が残る。
            if model == 'Kite':
                total = int(keep(key,i))
            else:
                total = count_at(p['count'],density)
                counts[key]['density'] += p['count']-total
            counts[key]['groups'] += int(total>0)
            for j in range(total):
                yaw = p['bearing']
                data = ()
                if model == 'Sparrow':
                    # 黄金角に沿って中心から順に並べ、密度を変えても残る個体は動かさない。
                    a,c = local(e,n,137.50776*j,.82*math.sqrt(j),0)
                    z = ground(a,c)+.018
                    yaw = rng.uniform(0,360)
                elif model == 'Crow':
                    a,c = local(e,n,yaw,rng.uniform(-2,2),(j-(p['count']-1)/2)*1.55)
                    z = p['flight_up_m']+rng.uniform(-.65,.65)
                else:
                    a,c,z = e,n,p['flight_up_m']
                    data = (100*p['radius_m']/scale,)
                add(key,model,mat,a,c,z,yaw,(scale,)*3,data,cull)
                counts[key]['placed'] += 1

    key = 'dragonflies'
    for i,p in enumerate(dressing[key]):
        e,n = xy(p)
        dist = view.distance((e,n))
        if dist > limit:
            counts[key]['outside'] += 1
        elif keep(key,i):
            add(key,'Dragonfly','Dragonfly',e,n,ground(e,n)+p['lift_m'],p['bearing'],
                (p['size_m'],)*3,(),24 if dist<=40 else 15)
            counts[key]['placed'] += 1

    key = 'drift'
    for p in dressing[key]:
        e,n = xy(p)
        dist = view.distance((e,n))
        if dist > limit:
            counts[key]['outside'] += 1
            for kind in PARTICLES:
                counts[key][kind+'_outside'] += p[kind]
            continue
        nums = tuple(count_at(p[k],density*drift_density) for k in PARTICLES)
        for k,num in zip(PARTICLES,nums):
            counts[key][k] += num
            counts[key]['particles_cut'] += p[k]-num
        total = sum(nums)
        if total:
            capacity = CARD_STEP*math.ceil(total/CARD_STEP)
            counts[key]['spare_cards'] += capacity-total
            size = (p['width_m'],p['width_m'],p['height_m'])
            z = ground(e,n)+p['bottom_m']+.5*size[2]
            add(key,'Cards_'+str(capacity),'DriftDay' if day else 'Drift',e,n,z,0,size,nums,56 if dist<=40 else 35)
            counts[key]['placed'] += 1
        else:
            counts[key]['density'] += 1
    return groups, lights, counts
