"""地図上の東・北・標高は m、角度は UE の度。"""
import math
from random import Random

BODIES = dict(spear='soldier', guard='naginata_hei', archer='archer', scout='soldier')
STANCES = ('stand_a', 'stand_b', 'sit', 'kneel')
GAITS = ('stand', 'walk_a', 'walk_b', 'gallop', 'graze')
MOUNTS = ('uma_nidai', 'uma_gunba')
RIDER = 'kiba_musha'
RANGE_CM = 8000
# 道の端から馬の体の中心まで。荷を積んだ馬の半幅に、人が体を入れられる余りを足した長さ。
SIDE_M = 1.1


def dye(value):
    if value is None:
        return (1.,)*3
    if type(value) is not int or not 0 <= value <= 0xffffff:
        raise ValueError('色は24ビットのRGB')
    return tuple(.84 + .28*((value >> shift) & 255)/255 for shift in (16, 8, 0))


def beside(e, n, roads):
    """いちばん近い道と、そこから左への（符号つきの）離れ、道の左向き。道が無ければ None。"""
    best = None
    for road in roads:
        for a, b in zip(road['xyz_m'], road['xyz_m'][1:]):
            x, y = b[0]-a[0], b[1]-a[1]
            length = math.hypot(x, y)
            if not length:
                continue
            x, y = x/length, y/length
            t = min(length, max(0., (e-a[0])*x+(n-a[1])*y))
            foot = a[0]+t*x, a[1]+t*y
            away = math.dist((e,n), foot)
            if best is None or away-road['width_m']/2 < best[0]:
                best = away-road['width_m']/2, foot, (-y,x), (e-foot[0])*-y+(n-foot[1])*x, road['width_m']/2
    return best and best[1:]


def clear_roads(horses, roads, ground=None):
    """Web 版の馬は歩き続けるが、ここでは動かない。道をふさぐ馬を、列の並びのまま道の外へ寄せる。"""
    trains = {}
    for i, p in enumerate(horses):
        trains.setdefault(p.get('group') or p.get('id', i), []).append(i)
    spots = [(p['east'], p['north']) for p in horses]
    for members in trains.values():
        near = {i: beside(*spots[i], roads) for i in members}
        near = {i: v for i, v in near.items() if v and math.dist(spots[i], v[0]) < v[3]+SIDE_M}
        if not near:
            continue

        def moved(side):
            # 列でいちばん道に近い馬が、ちょうど道の外へ出るだけ寄せる。
            shift = max(half+SIDE_M-side*off for _,_,off,half in near.values())
            return {i: (spots[i][0]+side*shift*left[0], spots[i][1]+side*shift*left[1])
                    for i, (_,left,_,_) in near.items()}

        def rise(side):
            # 地図の端の列は、片側へ寄せると地面が無い。
            steps = [(ground(*xy), ground(*near[i][0])) for i, xy in moved(side).items()]
            return math.inf if any(None in step for step in steps) else sum(abs(a-b) for a, b in steps)

        side = min((1,-1), key=rise) if ground else 1
        for i, xy in moved(side).items():
            spots[i] = xy
    return spots


def plan(scene, ground=None, seed=1333):
    groups = {}
    spots = clear_roads(scene.get('horses', []), scene.get('roads', []), ground)
    for layer in ('soldiers', 'horses'):
        for i, p in enumerate(scene.get(layer, [])):
            kind, pose = p['kind'], p['pose']
            e, n = spots[i] if layer == 'horses' else (p['east'], p['north'])
            z = ground(e,n) if ground else p['up']
            if z is None:
                raise ValueError('足元に地面がありません')
            yaw, scale = p['bearing'], p['scale']
            rng = Random(f"{seed}:{layer}:{p.get('id', i)}")
            if layer == 'soldiers':
                if kind not in BODIES or pose not in ('stand','sit','kneel'):
                    raise ValueError((kind, pose))
                if pose == 'stand':
                    pose = 'stand_b' if p.get('watch') else rng.choice(STANCES[:2])
                key = kind+'_'+pose+('_cape' if p.get('cape') else '')
                pitch = 0.
                color = dye(p.get('tint')) + dye(None)
            else:
                if kind not in ('rider','train','standing'):
                    raise ValueError(kind)
                if kind == 'rider' or p.get('rider'):
                    key = RIDER
                    scale *= rng.uniform(.97,1.03)
                    yaw += rng.uniform(-4,4)
                else:
                    load = p.get('visual_load') or p.get('load','none')
                    body = 'uma_gunba' if load in ('none','saddle') else 'uma_nidai'
                    if kind == 'train' or pose in ('walk','trot'):
                        # 足を上げたまま止まった馬は、近くで見ると作り物に見える。道の端で休ませる。
                        pose = rng.choice(('stand','stand','graze'))
                    if pose not in GAITS:
                        raise ValueError(pose)
                    key = body+'_'+pose
                # Web 版の馬は前脚側が高いと正。カメラとは符号が違う。
                pitch = math.degrees(p['pitch_rad'])
                color = dye(p.get('lacing')) + dye(p.get('coat'))
            if scale <= 0 or not all(math.isfinite(x) for x in (e,n,z,yaw,pitch,scale)):
                raise ValueError('配置値が不正')
            groups.setdefault(key, []).append((e,n,z,yaw,pitch,scale,color))
    return groups
