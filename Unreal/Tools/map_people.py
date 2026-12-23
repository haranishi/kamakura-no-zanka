"""町の人と兵の一人ずつに、体・役・道筋・色を決めて、遊ぶ側（ZankaPeople）が読む形にする。UE は要らない。

使い方: python3 -I Tools/map_people.py <地図>…   先に Studio/export-ue.mjs で people.json を書き出しておく。
出力: Zanka/Content/Zanka/Data/people_<レベル>.json（私有の地図の座標が入るので、Git の外）
"""
import json
import math
from pathlib import Path
from random import Random
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/'Tools'), str(ROOT/'Scripts/Editor')]
import map_life as life
import map_troops as troops
from map_fill import Footprints, ViewArea, elevation
from zk_map import level_name

ANIMS = '/Game/Zanka/Characters/%s/Anims/A_%s_%s'
MESH = '/Game/Zanka/People/SK_%s'
WALKS = ('walker','child','traveller')
# 動きの名前と、元の動き。無い動きは、遊ぶ側が見回しで代える。
# Alert は刀の柄に手を置く構えなので、武器を右手に持つ兵のほかは使わない。空の右手が胸の前に垂れて見える。
CLIPS = dict(Walk='Casual_Walk', Run='CMU_Run', Look='Long_Breathe_and_Look_Around', Chat='Stand_and_Chat',
             Talk='Talk_with_Hands_Open', Bow='Formal_Bow', Wave='Wave_One_Hand', Pull='Pull_Radish',
             Bend='Male_Bend_Over_Pick_Up', Sit='Sit_Cross_Legged_on_Floor')
PACK = dict(Walk='Walk', Look='Idle')
TURNS = ('SitL2','SitL1','SitR1','SitR2')
SEATED = ('villager_m','villager_f')   # 顔だけ向ける動きを焼いてある体
# 隠れ谷は略奪の最中。通し版ではこの間、縛られた人と里の人は座り込んでいて、田の人は草を抜いている。
VALLEY = dict(old=('sitter',0), tsubaki=('sitter',0), captive=('sitter',0), rice=('farmer',1))
# 兵の持ち場。並んで立つ組（4 人以上）は崩さず、残りの 3 人に 1 人が往復する。
SPACING_M, TEAM, SHARE = 3.2, 3, 3
REACH_M, SHORTEST_M, STEP_M = (4.,7.), 6., .5
PATROL_CM_S = 100.
ROUND_M = 1.5   # 柵の端を回るときに、端からあける隔たり


def cm(e, n, up):
    """東・北・標高の m を、UE の cm（X が北、Y が東）にする。"""
    return [round(100*v,1) for v in (n,e,up)]


def crossing(a, b, c, d):
    """ab が cd と交わる所の、ab の上の割合。交わらなければ None。"""
    ab, cd, ac = ([q[k]-p[k] for k in (0,1)] for p, q in ((a,b),(c,d),(a,c)))
    k = ab[0]*cd[1]-ab[1]*cd[0]
    if not k:
        return None
    t, u = (ac[0]*cd[1]-ac[1]*cd[0])/k, (ac[0]*ab[1]-ac[1]*ab[0])/k
    return t if 0 <= t <= 1 and 0 <= u <= 1 else None


def round_fences(path, fences, ground):
    """道筋が柵を横切る所では、近いほうの端を回る。通し版の旅人は、峠の道をふさぐ柵を通り抜ける。"""
    at = [0.]
    for a, b in zip(path, path[1:]):
        at.append(at[-1]+math.dist(a[:2],b[:2]))
    for line in fences:
        for i, (a, b) in enumerate(zip(path, path[1:])):
            hits = [t for c, d in zip(line,line[1:]) if (t := crossing(a,b,c,d)) is not None]
            if not hits:
                continue
            hit = [a[k]+(b[k]-a[k])*hits[0] for k in (0,1)]
            end, inner = min((line[:2],line[:-3:-1]), key=lambda e: math.dist(e[0],hit))
            out = [(end[k]-inner[k])/math.dist(end,inner) for k in (0,1)]
            # 柵の向こうへ抜ける向き。端の手前と先で、2 回に分けて曲がる。
            over = -out[1], out[0]
            if (b[0]-a[0])*over[0]+(b[1]-a[1])*over[1] < 0:
                over = out[1], -out[0]
            bend = [[end[k]+ROUND_M*(out[k]+side*over[k]) for k in (0,1)] for side in (-1,1)]
            middle, reach = at[i]+math.dist(a[:2],hit), math.dist(end,hit)+ROUND_M
            return ([q for s, q in zip(at,path) if s < middle-reach] + [[*q,ground(*q)] for q in bend]
                    + [q for s, q in zip(at,path) if s > middle+reach])
    return path


def beside_horse(p, scene, spots):
    """馬は動かず、道の外へ寄せてある（map_troops.clear_roads）。引く人も、先頭の馬の鼻先へ移す。"""
    horses = scene.get('horses',[])
    lead = next((i for i,h in enumerate(horses) if 'horse-'+str(h.get('group')) == p['group']), None)
    if lead is None:
        return None
    (e,n), yaw = spots[lead], horses[lead]['bearing']
    t = math.radians(yaw)
    return e+1.5*math.sin(t), n+1.5*math.cos(t), (yaw+180)%360


def townsfolk(source, scene, ground, heights):
    """置き物の頃（map_life.plan）と同じ人を選ぶ。群れは、輪に並べた仮の置き方でなく、一人ずつの場所を使う。"""
    view, dressing = ViewArea(scene), scene.get('dressing') or {}
    near, spots = dressing.get('people') or [], troops.clear_roads(scene.get('horses',[]), scene.get('roads',[]), ground)
    dropped = {c['group'] for c in dressing.get('crowds') or [] if life.repeats(c, near)}
    walks = set()
    for p in source['people']:
        if p['crowd'] and p['group'] in dropped:
            continue
        # 群れの抽選は、近くの人と同じ人をもう一度選ぶことがある。歩く人は場所が動くので、道筋と拍子で見分ける。
        if p['role'] == 'walker':
            walk = p['phase_s'], *map(tuple, source['routes'][p['route']])
            if walk in walks:
                continue
            walks.add(walk)
        e, n, up, yaw = p['east'], p['north'], p['up'], p['bearing']
        role, variant = VALLEY.get(p['role'], (p['role'],p['variant']))
        if p.get('handler'):
            spot = beside_horse(p, scene, spots)
            if not spot:
                continue
            e, n, yaw = spot
            role, up = 'idle', ground(e,n)
        # 立ち止まっている人だけ、物語の道を空ける。歩く人は、主人公を見てよける。
        if role not in WALKS and view.route and view.distance((e,n)) < life.PASSAGE_M:
            continue
        body = 'nibakobi' if p.get('carry') == 'pack' else p['type']
        x, y, z = cm(e,n,up)
        row = dict(id=p['id'], body=body, role=role, x=x, y=y, z=z, yaw=round(yaw,2),
                   scale=round(p['height_m']/heights[body] if 'height_m' in p else p['scale'],4),
                   variant=variant, phase=round(p['phase_s'],3), dye=[round(Random('1333:dye:'+p['id']).random(),3)])
        if role in WALKS:
            row['route'] = p['route']
        if role == 'traveller':
            row.update(speed=100*p['speed_mps'], start=round(100*p['start_m'],1), side=round(100*p['side_m'],1))
            if p.get('guardian'):
                row['guardian'] = p['guardian']
        if p.get('harbor'):
            row['harbor'] = True
        yield row


def teams(soldiers):
    """近くに並ぶ兵の組。番号の列。"""
    left = set(range(len(soldiers)))
    while left:
        team = [left.pop()]
        for i in team:
            near = {j for j in left if math.dist(life.xy(soldiers[i]), life.xy(soldiers[j])) < SPACING_M}
            left -= near
            team.extend(near)
        yield sorted(team)


def obstacles(scene, kit):
    feet = Footprints(scene)
    sizes = {m['source_type']:m['dimensions_m'] for m in kit['models']}
    for h in scene.get('houses',[]):
        t = math.radians(h['bearing']+90)
        x, y, _ = sizes[h['house_type']]
        feet.box(h['east'], h['north'], y*h['scale']['north']/2, x*h['scale']['east']/2, math.cos(t), math.sin(t))
    for p in (scene.get('sets') or {}).get('items',[]):
        t = math.radians(p['bearing'])
        feet.box(p['east'], p['north'], p.get('width_m',1.)/2, p.get('depth_m',1.)/2, math.cos(t), math.sin(t))
    for w in (scene.get('sets') or {}).get('walls',[]):
        for a, b in zip(w['xyz_m'], w['xyz_m'][1:]):
            length = math.dist(a[:2],b[:2])
            if length:
                feet.box((a[0]+b[0])/2, (a[1]+b[1])/2, .3, length/2, (b[1]-a[1])/length, (b[0]-a[0])/length)
    return feet


def patrols(scene, ground, feet):
    """往復する兵。{番号: 道筋}。道の近くの兵は道に沿って、ほかは向いている方と直角に歩く。"""
    soldiers, roads = scene.get('soldiers',[]), scene.get('roads',[])
    horses = troops.clear_roads(scene.get('horses',[]), roads, ground)
    small = [t for t in teams(soldiers) if len(t) <= TEAM]
    free = [(i,k) for k, team in enumerate(small) for i in team
            if soldiers[i]['pose'] == 'stand' and not soldiers[i].get('watch')
            # 橋や櫓の上の兵は、端から落ちるので動かさない。
            and abs(soldiers[i]['up']-ground(*life.xy(soldiers[i]))) < .3]
    dice = {i:Random('1333:patrol:%s' % soldiers[i]['id']) for i,_ in free}
    order = sorted(free, key=lambda row: dice[row[0]].random())
    out, taken = {}, set()

    def walk(i, along, reach):
        e, n = home = life.xy(soldiers[i])
        last = ground(e,n)
        for k in range(1, int(reach/STEP_M)+1):
            spot = home[0]+along[0]*k*STEP_M, home[1]+along[1]*k*STEP_M
            floor = ground(*spot)
            if (abs(floor-last) > .3 or feet.contains(*spot,.7) or any(math.dist(spot,h) < 1.9 for h in horses)
                    or any(math.dist(spot,life.xy(s)) < 1.1 for j, s in enumerate(soldiers) if j != i)):
                break
            (e,n), last = spot, floor
        return e, n

    for i, team in order:
        if len(out) >= round(len(free)/SHARE):
            break
        if team in taken:
            continue
        t = math.radians(soldiers[i]['bearing'])
        along = math.cos(t), -math.sin(t)
        road = troops.beside(*life.xy(soldiers[i]), roads)
        if road and math.dist(life.xy(soldiers[i]), road[0]) < road[3]+3.:
            along = road[1][1], -road[1][0]
        a, b = (walk(i, (s*along[0],s*along[1]), dice[i].uniform(*REACH_M)) for s in (-1,1))
        length = math.dist(a,b)
        if length < SHORTEST_M:
            continue
        taken.add(team)
        count = math.ceil(length)
        points = [(a[0]+(b[0]-a[0])*k/count, a[1]+(b[1]-a[1])*k/count) for k in range(count+1)]
        out[i] = [cm(*q, ground(*q)) for q in points]
    return out


def guards(scene, ground, feet):
    walks = patrols(scene, ground, feet)
    for i, p in enumerate(scene.get('soldiers',[])):
        if p['pose'] != 'stand':
            continue   # 座る・膝をつく兵は、動かない形のまま
        x, y, z = cm(p['east'], p['north'], p['up'])
        dice = Random('1333:post:%s' % p['id'])
        row = dict(id=p['id'], body=p['kind']+('_cape' if p.get('cape') else ''), role='patrol' if i in walks else 'post',
                   x=x, y=y, z=z, yaw=round(p['bearing'],2), scale=p['scale'], variant=dice.randrange(2),
                   phase=round(dice.uniform(0,27),2), dye=[round(c,4) for c in troops.dye(p.get('tint'))])
        yield row, walks.get(i)


def clip(cid, name, meta):
    row = next(c for c in meta['clips'] if c['name'] == name)
    return dict(anim=ANIMS % (cid,cid,name), speed=round(100*(row.get('avgSpeed') or row.get('speed') or 0),2))


def body_table(used, metas, skin):
    """体ごとの、形と動きの置き場。速さは、その動きの自然な速さ（cm/秒）。"""
    out = {}
    for body in sorted(used):
        if body in skin['bodies']:
            source = skin['bodies'][body]['source']
            out[body] = dict(mesh=MESH % ('Troop_'+body), clips={
                k:dict(anim='/Game/Zanka/People/Anims/A_Troop_%s_%s' % (source,k), speed=round(100*v['speed_mps'],2))
                for k, v in skin['clips'][source].items() if (source,k) != ('archer','Stand')})
            continue
        clips = {k:clip(body, v, metas[body]) for k, v in (PACK if body == 'nibakobi' else CLIPS).items()}
        if body in SEATED:
            clips.update({k:dict(anim='/Game/Zanka/People/Anims/A_People_%s_Sit_%s' % (body,k[3:]), speed=0) for k in TURNS})
        out[body] = dict(mesh=MESH % ('People_'+body), clips=clips)
    return out


def plan(source, scene, ground, kit, metas, skin):
    if source.get('schema') != 'zanka-people/1':
        raise ValueError('people.json の形式が違う')
    routes, numbers, people = [], {}, []
    fences = [f['xy_m'] for f in (scene.get('works') or {}).get('fences',[])]
    for row in townsfolk(source, scene, ground, {k:m['height_m'] for k, m in metas.items()}):
        if 'route' in row:
            if row['route'] not in numbers:
                numbers[row['route']] = len(routes)
                path = round_fences(source['routes'][row['route']], fences, ground)
                if round_fences(path, fences, ground) != path:
                    raise ValueError('柵を回りきれない道筋 '+row['route'])
                routes.append([cm(*q) for q in path])
            row['route'] = numbers[row['route']]
        people.append(row)
    for row, path in guards(scene, ground, obstacles(scene, kit)):
        if path:
            row.update(route=len(routes), speed=PATROL_CM_S)
            routes.append(path)
        people.append(row)
    ids = {p['id'] for p in people}
    if len(ids) != len(people):
        raise ValueError('同じ番号の人がいる')
    if any(p.get('guardian', p['id']) not in ids for p in people):
        raise ValueError('子を連れた人がいない')
    return dict(schema='zanka-people-ue/1', map=scene['world']['id'],
                bodies=body_table({p['body'] for p in people}, metas, skin), routes=routes, people=people)


def main():
    read = lambda path: json.loads(path.read_text(encoding='utf-8'))
    kit = read(ROOT/'Assets/Authored/kit/kit_manifest.json')
    skin = read(ROOT/'Assets/Procedural/People/troops_skin.json')
    metas = {c:read(ROOT/'Assets/Characters'/c/(c+'.json')) for c in ('villager_m','villager_f','child','nibakobi')}
    for name in sys.argv[1:]:
        folder = ROOT/'Generated'/name
        scene = read(folder/'scene.json')
        data = plan(read(folder/'people.json'), scene, elevation(folder, scene['world']['landscape']), kit, metas, skin)
        out = ROOT/'Zanka/Content/Zanka/Data'/('people_%s.json' % level_name(name))
        out.write_text(json.dumps(data, ensure_ascii=False, separators=(',',':')), encoding='utf-8')
        roles = [p['role'] for p in data['people']]
        print(name, len(roles), {r:roles.count(r) for r in dict.fromkeys(roles)}, '道筋', len(data['routes']))


if __name__ == '__main__':
    main()
