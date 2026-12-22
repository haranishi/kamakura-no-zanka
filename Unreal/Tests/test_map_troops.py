"""私有の地図が無くても方角、歩順と個体差を試す。"""
from collections import Counter
import json
import math
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'Tools'))
import map_troops as troops


def point(kind, pose='stand', **kw):
    return dict(kind=kind,pose=pose,east=3.,north=-7.,up=15.,bearing=273.,
                scale=1.1,pitch_rad=math.pi/6,**kw)


class Troops(unittest.TestCase):
    def test_posts(self):
        scene = dict(soldiers=[point('scout','kneel',cape=True,tint=0xff0011),
                               point('guard','sit'),point('archer',watch=True,cape=True),
                               point('spear')])
        groups = troops.plan(scene,lambda e,n:e-n)
        self.assertIn('guard_sit',groups)
        self.assertIn('archer_stand_b_cape',groups)
        self.assertEqual(len(set(groups) & {'spear_stand_a','spear_stand_b'}),1)
        row, = groups['scout_kneel_cape']
        self.assertEqual(row[:6],(3,-7,10,273,0,1.1))
        self.assertAlmostEqual(row[6][0],1.12)
        self.assertAlmostEqual(row[6][1],.84)
        self.assertEqual(row[6][3:],(1.,)*3)

    def test_trains(self):
        scene = dict(horses=[point('train','walk',group=g,load='bales',visual_load=l,
                                   coat=0x00ff00,lacing=0xff0000,route_m=[[0,0,0]])
                             for g,l in [('a','bales3'),('b','bundles'),('a','none'),('a','bales')]])
        groups = troops.plan(scene)
        self.assertEqual(sum(len(groups.get('uma_nidai_'+p,[])) for p in ('stand','graze')),3)
        row, = next(v for k,v in groups.items() if k.startswith('uma_gunba_'))
        self.assertEqual(row[:4],(3,-7,15,273))
        self.assertAlmostEqual(row[4],30)
        self.assertGreater(row[6][0],row[6][1])
        self.assertLess(row[6][3],row[6][4])
        self.assertTrue(all(.83 < x < 1.13 for x in row[6]))

    def test_roadside(self):
        road = dict(xyz_m=[[0,-50,0],[0,50,0]],width_m=3.)
        def horse(i,east,group):
            return dict(point('rider','gallop',id=str(i),group=group),east=east,north=float(i*3))
        horses = [horse(0,-.9,'a'),horse(1,.9,'a'),horse(2,0.,'b'),horse(3,9.,'c')]
        # 東の側が崖なら、西へ寄せる。
        spots = troops.clear_roads(horses,[road],lambda e,n:-20. if e>1 else 0.)
        clear = 1.5+troops.SIDE_M
        self.assertTrue(all(e<=-clear+1e-9 for e,_ in spots[:3]))
        self.assertAlmostEqual(spots[1][0]-spots[0][0],1.8)   # 並んだ 2 頭は重ならない
        self.assertAlmostEqual(spots[1][0],-clear)
        self.assertEqual(spots[3],(9.,9.))                    # 道から離れた馬は動かさない
        self.assertEqual([n for _,n in spots],[0.,3.,6.,9.])
        self.assertEqual(troops.clear_roads(horses,[]),[(h['east'],h['north']) for h in horses])
        # 道の終わりの先は、延長線の上でも道ではない。
        beyond = dict(horse(0,.3,'d'),north=90.)
        self.assertEqual(troops.clear_roads([beyond],[road]),[(.3,90.)])
        # 西がすぐ地図の端なら、崖でも東へ寄せる。
        spots = troops.clear_roads(horses,[road],lambda e,n:None if e<-1 else (-20. if e>1 else 0.))
        self.assertTrue(all(e>=clear-1e-9 for e,_ in spots[:3]))

    def test_standing(self):
        horses = [point('standing','graze',load='none'),point('standing',load='saddle'),
                  point('standing',load='bales'),point('standing',rider=True)]
        horses[0]['pitch_rad'] = -.3
        groups = troops.plan(dict(horses=horses))
        self.assertEqual(set(groups),{'uma_gunba_graze','uma_gunba_stand','uma_nidai_stand','kiba_musha'})
        self.assertAlmostEqual(groups['uma_gunba_graze'][0][4],math.degrees(-.3))

    def test_seed(self):
        scene = dict(horses=[point('rider','gallop',id=str(i)) for i in range(25)])
        rows = troops.plan(scene)['kiba_musha']
        self.assertEqual(rows,troops.plan(scene)['kiba_musha'])
        self.assertNotEqual(rows,troops.plan(scene,seed=4)['kiba_musha'])
        self.assertEqual(len({r[3] for r in rows}),25)
        self.assertTrue(all(269<=r[3]<=277 and .97<=r[5]/1.1<=1.03 for r in rows))
        scene['horses'].reverse()
        self.assertEqual(rows[::-1],troops.plan(scene)['kiba_musha'])

    def test_invalid(self):
        self.assertEqual(troops.plan({}),{})
        with self.assertRaises(ValueError):
            troops.plan(dict(soldiers=[point('spear',tint=-1)]))
        with self.assertRaises(ValueError):
            troops.plan(dict(soldiers=[point('archer','fly')]))
        with self.assertRaises(ValueError):
            troops.plan(dict(soldiers=[point('spear')]),lambda e,n:None)

    def test_exports(self):
        paths = sorted((ROOT/'Generated').glob('*/scene.json'))
        if not paths:
            self.skipTest('地図の書き出しなし')
        meta = ROOT/'Assets/Procedural/Troops/troops.json'
        keys = json.loads(meta.read_text()) if meta.is_file() else None
        for path in paths:
            with self.subTest(path.parent.name):
                scene = json.loads(path.read_text())
                groups = troops.plan(scene)
                if keys is not None:
                    self.assertFalse(set(groups)-keys.keys())
                rows = Counter(r[:3] for rows in groups.values() for r in rows)
                self.assertFalse(Counter((p['east'],p['north'],p['up']) for p in scene.get('soldiers',[]))-rows)
                self.assertEqual(sum(rows.values()),sum(len(scene.get(k,[])) for k in ('soldiers','horses')))
                for e,n in troops.clear_roads(scene.get('horses',[]),scene['roads']):
                    near = troops.beside(e,n,scene['roads'])
                    self.assertGreater(abs(near[2]),near[3]+.6,(e,n))

    def test_meshes_if_built(self):
        folder = ROOT/'Assets/Procedural/Troops'
        if not (folder/'troops.json').is_file():
            self.skipTest('FBX の出力なし')
        meta = json.loads((folder/'troops.json').read_text())
        expected = {f'{k}_{s}{c}' for k in troops.BODIES for s in troops.STANCES for c in ('','_cape')}
        expected.update(f'{k}_{s}' for k in troops.MOUNTS for s in troops.GAITS)
        self.assertEqual(set(meta),expected | {troops.RIDER})
        for key,row in meta.items():
            for lod,suffix,limit in [('near','',15000 if row['horse'] else 12000),
                                     ('far','_Far',3000 if row['horse'] else 2000)]:
                self.assertTrue(0 < row[lod]['reloaded'] <= row[lod]['triangles'] <= limit,key)
                self.assertTrue((folder/f'SM_Troops_{key}{suffix}.fbx').is_file())


if __name__=='__main__':
    unittest.main()
