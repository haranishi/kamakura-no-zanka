"""UE や人物 FBX が無い環境でも配置の境界、倍率、群れの重複を検査する。"""
import json
import math
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'Tools'))
from map_life import CARD_STEP, PARTICLES, POSES, TAGS, geo, local, plan

GEN = ROOT/'Generated/kamakura-escape'


def point(e, n=0, **values):
    return dict(east=e,north=n,up=200,bearing=90,**values)


class Layout(unittest.TestCase):
    def setUp(self):
        self.rows = {k:[] for k in TAGS}
        self.scene = dict(dressing=self.rows,route=[[0,-200,0,2.2],[0,200,0,2.2]])
        self.kit = dict(models=[dict(source_type='koya',above_ground_m=4,dimensions_m=[5,6,4]),
                                dict(source_type='machiya',above_ground_m=4,dimensions_m=[5,6,4]),
                                dict(source_type='machiya_b',above_ground_m=5,dimensions_m=[5,8,5.6],
                                     bounds_m=[[-2.5,-4,-.6],[2.5,4,5]])])
        self.meta = dict(poses={name:dict(height=1.2) for name in POSES},
                         screens={'koya':dict(center=[1,-2,1.6],normal=[0,-1,0]),
                                  'machiya':dict(center=[1,-2,1.6],normal=[0,-1,0]),
                                  'machiya_b':dict(center=[-2,1,2],normal=[-1,0,0],bottom=-.6)})
        for name in POSES:
            self.meta['poses'][name+'_Near'] = dict(height=1.2)

    def build(self, **kwargs):
        return plan(self.scene,self.kit,self.meta,lambda e,n: 10+n*.1,**kwargs)

    def test_house_and_embers(self):
        self.scene['houses'] = [point(10,id=33,scale=dict(east=1,north=1,up=1),house_type='koya')]
        self.rows['burning_houses'] = [dict(house_index=0,house_id=33,strength=.75,width_m=5)]
        self.rows['fire_sources'] = [point(8,embers=x,radius_m=5) for x in (60,48,35,28)]
        groups,lights,c = self.build()
        self.assertEqual(len(lights),1)
        self.assertAlmostEqual(lights[0][1],6.8)
        self.assertAlmostEqual(lights[0][2],-1)
        self.assertEqual(c['fire_sources']['embers'],171)
        self.assertEqual(self.build(density=.5)[2]['fire_sources']['embers'],86)
        self.assertEqual(sum(len(rows) for k,rows in groups.items() if k[2]=='Flame'),4)
        self.assertEqual([rows[0][-1][1] for k,rows in groups.items() if k[2]=='Ember'],[60,48,35,28])
        self.assertEqual(local(0,0,0,1,2),(-2,1))
        self.rows['burning_houses'][0]['house_id'] = 0
        with self.assertRaises(ValueError):
            self.build()

    def test_flames_at_scaled_window_and_roof(self):
        self.scene['houses'] = [
            point(10,id=1,scale=dict(east=2,north=1.5,up=1.25),house_type='machiya'),
            dict(point(40,10,id=2,scale=dict(east=1,north=1,up=1),house_type='machiya_b'),bearing=0)]
        self.rows['burning_houses'] = [dict(house_index=i,house_id=i+1,strength=1,width_m=5) for i in range(2)]
        groups,_,_ = self.build()
        flames = groups['burning_houses','Cards_12','Flame',260]
        self.assertEqual(len(flames),8)
        # 窓の外へ24cm。棟は地上高を使い、基礎の深さを足し直さない。
        bottom = self.meta['screens']['machiya_b']['bottom']
        for rows,window,ridge,top in (
                (flames[:4],(6.76,-2,202),[(7.39,0),(10,0),(12.16,0)],205),
                (flames[4:],(37.76,11,202),[(40,7.68),(40,10),(40,11.92)],200+5.6+bottom)):
            e,n,z,_,scale,_ = rows[0]
            self.assertLess(math.dist((e,n,z-scale[2]/2+.42),window),1e-8)
            for (e,n,z,_,scale,_),xy in zip(rows[1:],ridge):
                self.assertLess(math.dist((e,n),xy),1e-8)
                self.assertAlmostEqual(z-scale[2]*.385,top)

    def test_people(self):
        p = point(4,2,group='one',type='child',id='child',role='traveller',variant=1,
                  moving=True,scale=.6,height_m=.96)
        self.rows['people'] = [p,dict(p,east=-3.99,id='close'),
            dict(p,east=41,id='far',type='villager_m',carry='pack',height_m=1.6)]
        self.rows['crowds'] = [point(100,group='one',radius_m=0,count=1),
            point(9,2,group='near',radius_m=2,count=3),point(65,group='far',radius_m=2,count=3)]
        groups,_,c = self.build()
        self.assertEqual((c['people']['passage'],c['people']['checked_40m']),(1,2))
        self.assertEqual((c['crowds']['duplicates'],c['crowds']['placed']),(4,3))
        child, = groups['people','Child_Near','child',75]
        self.assertAlmostEqual(child[4][2]*1.2,.96)
        self.assertEqual(child[3],90)
        self.assertAlmostEqual(child[2],10.188)
        self.assertIn(('people','Pack','nibakobi',62),groups)
        self.assertEqual(self.build()[0],groups)

    def test_people_are_detailed_where_the_player_can_walk_up_to_them(self):
        # 物語の経路から離れた町でも、道のそばの人は近くで見える。
        self.scene['roads'] = [dict(xyz_m=[(500,-50,0),(500,50,0)])]
        self.rows['people'] = [point(e,group=str(e),type='villager_f',id=str(e),role='walker',variant=0,
                                     moving=False,scale=1.) for e in (20,35,480,465)]
        self.rows['crowds'] = [point(-12,group='crowd',radius_m=1,count=4)]
        for time in ('dusk','morning'):
            self.scene['atmosphere'] = dict(time=time)
            groups,_,c = self.build()
            self.assertEqual({k[1]:(k[3],[r[0] for r in rows]) for k,rows in groups.items() if k[0]=='people'},
                             {'Talk_Near':(75,[20,480]),'Talk':(62,[35,465])})
            self.assertTrue(all(k[1].endswith('_Near') for k in groups if k[0]=='crowds'))
            self.assertEqual(c['crowds']['detailed'],4)

    def test_birds(self):
        self.rows['kites'] = [point(45,radius_m=32,count=1,flight_up_m=55,size_m=2.4)]
        self.rows['crows'] = [point(85,count=4,flight_up_m=35,size_m=1.3)]
        self.rows['flocks'] = [point(1,count=10,size_m=.5)]
        groups,_,c = self.build()
        kite, = groups['kites','Kite','Kite',520]
        self.assertEqual((kite[2],kite[3],kite[-1]),(55,90,(3200.,)))
        flock = groups['flocks','Sparrow','Sparrow',53]
        self.assertEqual(len({r[:2] for r in flock}),10)
        for e,n,z,*_ in flock:
            self.assertAlmostEqual(z,10+.1*n+.018)
        self.assertEqual(c['crows']['placed'],4)
        self.assertEqual(self.build(density=.5)[2]['flocks']['placed'],5)

    def test_drift_and_insects(self):
        for e in (0,80,80.001):
            self.rows['dragonflies'].append(point(e,lift_m=1.5,size_m=.2))
            self.rows['drift'].append(point(e,width_m=32,height_m=12,bottom_m=-2.5,
                                             leaf=417,petal=10,firefly=10))
        groups,_,c = self.build()
        for key in ('dragonflies','drift'):
            self.assertEqual((c[key]['placed'],c[key]['outside']),(2,1))
        self.assertEqual([c['drift'][k] for k in PARTICLES],[250,6,6])
        self.assertEqual(groups['dragonflies','Dragonfly','Dragonfly',15][0][2],11.5)
        self.assertEqual(groups['drift','Cards_256','Drift',56][0][2],13.5)
        self.assertEqual(self.build(drift_density=1.)[2]['drift']['leaf'],834)
        self.assertEqual(self.build(density=0)[0],{})
        for v in (-.01,1.1,math.nan):
            with self.assertRaises(ValueError):
                self.build(drift_density=v)
            with self.assertRaises(ValueError):
                self.build(density=v)

    def test_daytime_leaves_are_fewer_and_lit(self):
        self.rows['drift'].append(point(0,width_m=32,height_m=12,bottom_m=-2.5,leaf=1000,petal=0,firefly=0))
        self.scene['atmosphere'] = dict(time='noon')
        groups,_,c = self.build()
        self.assertEqual(c['drift']['leaf'],90)
        self.assertIn(('drift','Cards_128','DriftDay',56),groups)
        self.scene['atmosphere'] = dict(time='dusk')
        groups,_,c = self.build()
        self.assertEqual(c['drift']['leaf'],300)
        self.assertIn(('drift','Cards_384','Drift',56),groups)

    def test_daytime_sparrows_are_life_sized_and_lit(self):
        self.rows['flocks'] = [point(1,count=1,size_m=.5)]
        self.assertEqual(self.build()[0]['flocks','Sparrow','Sparrow',53][0][4],(1.,)*3)
        self.scene['atmosphere'] = dict(time='noon')
        self.assertEqual(self.build()[0]['flocks','Sparrow','SparrowDay',53][0][4],(.55,)*3)

    @unittest.skipUnless((GEN/'scene.json').is_file(),'序幕データなし')
    def test_escape(self):
        s = json.loads((GEN/'scene.json').read_text(encoding='utf8'))
        kit = json.loads((ROOT/'Assets/Authored/kit/kit_manifest.json').read_text(encoding='utf8'))
        groups,lights,c = plan(s,kit,self.meta,geo['elevation'](GEN,s['world']['landscape']))
        self.assertEqual([c[k]['placed'] for k in TAGS],[4,6,118,65,5,22,542,0,50])
        self.assertEqual([c['drift'][k] for k in PARTICLES],[29384,7131,0])
        self.assertEqual(c['dragonflies']['outside'],1926)
        self.assertEqual(c['crowds']['groups'],46)
        self.assertEqual(c['crowds']['duplicates'],135)
        self.assertEqual(c['people']['detailed'],86)
        self.assertEqual(c['people']['passage'],1)
        self.assertEqual(c['drift']['outside'],463)
        self.assertEqual(c['drift']['particles_cut'],85196)
        self.assertEqual(c['drift']['spare_cards'],3165)
        self.assertEqual(len(lights),6)
        self.assertEqual(len(groups),45)
        for (kind,mesh,mat,cull),rows in groups.items():
            for e,n,z,yaw,scale,data in rows:
                self.assertGreater(cull,0)
                if kind in ('people','crowds'):
                    self.assertGreaterEqual(geo['route_distance']((e,n),s['route']),4)
                if kind=='drift':
                    self.assertLessEqual(geo['route_distance']((e,n),s['route']),80)
                    self.assertTrue(0 <= int(mesh.split('_')[1])-sum(data) < CARD_STEP)

    def test_population_thinning_is_reproducible(self):
        self.rows['people'] = [
            point(18,i,id=str(i),group=str(i),type='villager_f',role='walker',variant=0,
                  moving=bool(i%2),scale=1.) for i in range(40)]
        all_rows = self.build()[0]
        reduced,_,c = self.build(density=.5)
        self.assertEqual(reduced,self.build(density=.5)[0])
        self.assertTrue(0<c['people']['placed']<40)
        self.assertEqual(c['people']['placed']+c['people']['density'],40)
        self.assertEqual({key[1] for key in all_rows},{'Talk_Near','Hurry_Near'})
        for key,rows in reduced.items():
            for row in rows:
                self.assertIn(row,all_rows[key])


if __name__=='__main__':
    unittest.main()
