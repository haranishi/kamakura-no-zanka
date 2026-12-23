"""私有の地図が無くても、だれがどこをどう歩くかの決まりを試す。"""
import json
import math
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/'Tools'), str(ROOT/'Scripts/Editor')]
import map_life as life
import map_people as people
import map_troops as troops
from map_fill import elevation

HEIGHTS = dict(villager_m=1.58,villager_f=1.48,child=1.2,nibakobi=1.7)
KIT = dict(models=[dict(source_type='koya',dimensions_m=[5.,6.,4.])])
SKIN = dict(bodies={k:dict(source=s) for k,s in [('spear','soldier'),('scout','soldier'),('archer','archer')]},
            clips={s:{k:dict(speed_mps=1.12*(k=='Walk')) for k in ('Look','Stand','Walk')} for s in ('soldier','archer')})
METAS = {k:dict(height_m=h,clips=[dict(name=n,speed=.65) for n in (*people.CLIPS.values(),*people.PACK.values())])
         for k,h in HEIGHTS.items()}


def flat(e, n):
    return 0.


def person(pid, e=0., n=0., **kw):
    return dict(dict(id=pid,group=pid,crowd=False,role='chat',type='villager_m',variant=0,scale=1.,phase_s=2.,
                     east=e,north=n,up=0.,bearing=90.),**kw)


def soldier(i, e, n=0., **kw):
    return dict(dict(id='soldier-%s' % i,kind='spear',pose='stand',east=e,north=n,up=0.,bearing=0.,scale=1.,tint=None),**kw)


def world(**kw):
    return dict(dict(world=dict(id='suwa'),sites=[dict(id='spawn',east=0.,north=0.)],roads=[],facilities=[],
                     houses=[],soldiers=[],horses=[],dressing=dict(people=[],crowds=[])),**kw)


class Townsfolk(unittest.TestCase):
    def pick(self, *rows, **kw):
        source = dict(schema='zanka-people/1',routes={'r0':[[0,0,0],[0,9,0]]},people=list(rows))
        return {p['id']:p for p in people.townsfolk(source,world(**kw),flat,HEIGHTS)}

    def test_crowds(self):
        # 近くの人と同じ群れ、または近くの人のすぐそばの群れは、もう一度抽選された同じ人たち。
        dressing = dict(people=[person('a',0,0,group='g')],
                        crowds=[dict(group='g',east=50.,north=0.,radius_m=1.),dict(group='h',east=3.,north=0.,radius_m=1.),
                                dict(group='far',east=80.,north=0.,radius_m=1.)])
        got = self.pick(person('a',group='g'),person('b',50,group='g',crowd=True),person('c',3,group='h',crowd=True),
                        person('d',80,group='far',crowd=True),person('e',81,group='far',crowd=True),dressing=dressing)
        self.assertEqual(list(got),['a','d','e'])
        self.assertEqual((got['e']['x'],got['e']['y'],got['e']['z']),(0.,8100.,0.))

    def test_the_same_walker_drawn_twice(self):
        # 群れの抽選が、近くの人と同じ道筋を同じ拍子で歩く人を、別の番号で選ぶことがある。
        walk = dict(role='walker',group='h',crowd=True)
        source = dict(schema='zanka-people/1',routes=dict(a=[[0,0,0],[0,9,0]],b=[[0,0,0],[0,9,0]],c=[[0,0,0],[9,0,0]]),
                      people=[person('one',role='walker',route='a'),person('again',4.,route='b',**walk),
                              person('late',4.,route='b',phase_s=5.,**walk),person('else',4.,route='c',**walk)])
        self.assertEqual([p['id'] for p in people.townsfolk(source,world(),flat,HEIGHTS)],['one','late','else'])

    def test_fence_across_the_road(self):
        # 道をふさぐ柵は、近いほうの端（東 -3m）を回る。もとの端の点は動かさない。
        road, fence = [[0.,float(n),5.] for n in range(-30,31,3)], [[-3.,0.],[4.,0.],[9.,5.]]
        path = people.round_fences(road,[fence],lambda e, n: 7.)
        self.assertEqual((path[0],path[-1]),(road[0],road[-1]))
        self.assertEqual([q[2] for q in path if q[0]],[7.,7.])
        steps = [[a[k]+(b[k]-a[k])*t/20 for k in (0,1)] for a, b in zip(path,path[1:]) for t in range(21)]
        self.assertGreater(min(math.dist(q,fence[0]) for q in steps),1.2)
        self.assertLess(max(math.dist(q,fence[0]) for q in steps if abs(q[1]) < 1.),2.5)
        self.assertIs(people.round_fences(path,[fence],flat),path)

    def test_story_road(self):
        # 物語の道をふさぐ立ち話は除き、歩く人は残す。
        got = self.pick(person('talk',3.),person('walk',3.,role='walker',route='r0'),person('far',9.),
                        route=[[0.,-50.,0.,2.],[0.,50.,0.,2.]])
        self.assertEqual(list(got),['walk','far'])
        self.assertEqual(got['walk']['route'],'r0')

    def test_travellers(self):
        trip = dict(role='traveller',route='r0',speed_mps=.9,start_m=12.,side_m=-.5,height_m=1.53,handler=False)
        got = self.pick(person('adult',carry='pack',guardian=None,**trip),person('kid',carry='none',guardian='adult',**trip))
        self.assertEqual(got['adult']['body'],'nibakobi')
        self.assertAlmostEqual(got['adult']['scale'],1.53/1.7,4)
        self.assertEqual([got['adult'][k] for k in ('speed','start','side')],[90.,1200.,-50.])
        self.assertNotIn('guardian',got['adult'])
        self.assertEqual(got['kid']['guardian'],'adult')

    def test_horse_leader(self):
        # 馬は歩かないので、引く人は先頭の馬の鼻先で馬を向いて立つ。馬のいない人は置かない。
        trip = dict(role='traveller',route='r0',speed_mps=.8,start_m=0.,side_m=.35,height_m=1.6,carry='staff',handler=True)
        horse = dict(group='train-0-0',east=20.,north=5.,bearing=0.,scale=1.)
        got = self.pick(person('lead',0,group='horse-train-0-0',**trip),person('lost',0,group='horse-train-9-9',**trip),
                        horses=[horse])
        self.assertEqual(list(got),['lead'])
        self.assertEqual([got['lead'][k] for k in ('role','x','y','yaw')],['idle',650.,2000.,180.])
        self.assertNotIn('route',got['lead'])

    def test_valley(self):
        got = self.pick(person('v_old',role='old'),person('archer',5.,role='captive'),person('v_work1',9.,role='rice'))
        self.assertEqual([(p['role'],p['variant']) for p in got.values()],[('sitter',0),('sitter',0),('farmer',1)])


class Patrols(unittest.TestCase):
    def walk(self, soldiers, ground=flat, **kw):
        scene = world(soldiers=soldiers,**kw)
        return people.patrols(scene,ground,people.obstacles(scene,KIT))

    def test_share(self):
        # 3 人に 1 人。4 人以上で並ぶ組と、近くを見張る兵は動かさない。
        alone = [soldier(i,40.*i) for i in range(9)]
        row = [soldier('row%d' % i,2.*i,500.) for i in range(5)]
        self.assertEqual(len(self.walk(alone+row)),3)
        self.assertTrue(all(i < 9 for i in self.walk(alone+row)))
        self.assertFalse(self.walk([dict(s,watch=True) for s in alone]))
        self.assertFalse(self.walk([dict(s,pose='kneel') for s in alone]))

    def test_one_of_a_pair(self):
        pairs = [soldier('%d%s' % (i,side),40.*i+x) for i in range(6) for side,x in (('a',0.),('b',2.))]
        walks = self.walk(pairs)
        self.assertEqual(len(walks),4)
        self.assertEqual(len({i//2 for i in walks}),4)

    def test_direction(self):
        # 向いている方と直角に歩く。道の近くなら、道に沿う。
        three = [soldier(i,60.*i) for i in range(3)]
        path, = self.walk(three).values()
        self.assertLess(max(q[0] for q in path)-min(q[0] for q in path),1.)
        self.assertGreater(abs(path[-1][1]-path[0][1]),100*people.SHORTEST_M-1)
        roads = [dict(xyz_m=[[60.*i+2,-50,0],[60.*i+2,50,0]],width_m=3.) for i in range(3)]
        path, = self.walk(three,roads=roads).values()
        self.assertGreater(abs(path[-1][0]-path[0][0]),100*people.SHORTEST_M-1)
        self.assertTrue(all(math.dist(a[:2],b[:2]) <= 100.1 for a,b in zip(path,path[1:])))

    def test_blocked(self):
        three = [soldier(i,60.*i) for i in range(3)]
        # 両側 2m に崖。歩けるだけの長さが無いので、だれも歩かない。
        self.assertFalse(self.walk(three,lambda e,n: 0. if abs((e+30)%60-30) < 2 else -3.))
        # 橋や櫓の上の兵は、地面と高さが違う。
        self.assertFalse(self.walk([dict(s,up=2.) for s in three]))
        houses = [dict(house_type='koya',east=60.*i+x,north=0.,bearing=0.,scale=dict(east=1.,north=1.))
                  for i in range(3) for x in (-5.,5.)]
        self.assertFalse(self.walk(three,houses=houses))


class Plan(unittest.TestCase):
    def build(self, rows, scene=None):
        source = dict(schema='zanka-people/1',routes={'r0':[[0,0,0],[0,9,0]],'r1':[[1,0,0],[1,9,0]]},people=rows)
        return people.plan(source,scene or world(),flat,KIT,METAS,SKIN)

    def test_shape(self):
        scene = world(soldiers=[soldier(0,40.,kind='archer',tint=0x804020),soldier(1,80.,pose='sit')])
        data = self.build([person('w',role='walker',route='r1'),person('s',role='sitter')],scene)
        self.assertEqual([p['id'] for p in data['people']],['w','s','soldier-0'])
        self.assertEqual((data['people'][0]['route'],data['routes']),(0,[[[0.,100.,0.],[900.,100.,0.]]]))
        self.assertEqual(set(data['bodies']),{'villager_m','archer'})
        self.assertEqual(set(data['bodies']['archer']['clips']),{'Look','Walk'})
        self.assertLessEqual(set(people.TURNS),set(data['bodies']['villager_m']['clips']))
        self.assertEqual(data['bodies']['villager_m']['clips']['Walk']['speed'],65.)
        self.assertEqual([len(p['dye']) for p in data['people']],[1,1,3])

    def test_invalid(self):
        with self.assertRaises(ValueError):
            people.plan(dict(schema='x'),world(),flat,KIT,METAS,SKIN)
        with self.assertRaises(ValueError):
            self.build([person('a'),person('a',5.)])
        trip = dict(role='traveller',route='r0',speed_mps=.9,start_m=0.,side_m=0.,height_m=1.2,carry='none')
        with self.assertRaises(ValueError):
            self.build([person('kid',guardian='nobody',**trip)])

    def test_exports(self):
        folders = [p.parent for p in sorted((ROOT/'Generated').glob('*/people.json'))]
        skin = ROOT/'Assets/Procedural/People/troops_skin.json'
        if not folders or not skin.is_file():
            self.skipTest('地図か体の書き出しなし')
        read = lambda path: json.loads(path.read_text())
        kit = read(ROOT/'Assets/Authored/kit/kit_manifest.json')
        metas = {c:read(ROOT/'Assets/Characters'/c/(c+'.json')) for c in HEIGHTS}
        meta = read(ROOT/'Assets/Procedural/Life/life.json')
        for folder in folders:
            with self.subTest(folder.name):
                scene = read(folder/'scene.json')
                ground = elevation(folder,scene['world']['landscape'])
                source = read(folder/'people.json')
                data = people.plan(source,scene,ground,kit,metas,read(skin))
                old = life.plan(scene,kit,meta,ground)[2]
                troop = [p for p in data['people'] if len(p['dye']) == 3]
                walks = [(p['phase'],str(data['routes'][p['route']])) for p in data['people'] if p['role'] == 'walker']
                self.assertEqual(len(walks),len(set(walks)))
                # 二度選ばれていた同じ人のほかは、置き物の頃より減っていない。立つ兵は全員いる。
                drawn = [(p['phase_s'],str(source['routes'][p['route']])) for p in source['people'] if p['role'] == 'walker']
                self.assertGreaterEqual(len(data['people'])-len(troop)+len(drawn)-len(set(drawn)),
                                        old['people']['placed']+old['crowds']['placed'])
                self.assertEqual(len(troop),sum(s['pose'] == 'stand' for s in scene['soldiers']))
                horses = troops.clear_roads(scene['horses'],scene['roads'],ground)
                for p in troop:
                    if p['role'] == 'patrol':
                        path = data['routes'][p['route']]
                        self.assertGreater(math.dist(path[0][:2],path[-1][:2]),599)
                        self.assertTrue(all(math.dist((q[1]/100,q[0]/100),h) > 1.4 for q in path for h in horses))


if __name__ == '__main__':
    unittest.main()
