"""私有地図なしでも、見える範囲と空の層を検査する。"""
import json
from pathlib import Path
import struct
import sys
import tempfile
from types import SimpleNamespace
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/'Tools'), str(ROOT/'Scripts/Editor')]
import map_dress as dress
import map_fill as fill
import map_life as life
import zk_map


def empty():
    return dict(sites=[dict(id='spawn', east=0, north=0)], route=[],
                roads=[dict(id='road', xyz_m=[(500,-50,3),(500,50,3)], width_m=2)],
                atmosphere=dict(sea=None, time='noon'), works={}, dressing={})


class Layers(unittest.TestCase):
    def test_zone_boundaries_and_crossing_bridge(self):
        s = empty()
        s['roads'].append(dict(xyz_m=[(-400,1,2)]))
        view = fill.ViewArea(s)
        for point in ((0,220), (470,0), (500,80), (-430,1)):
            self.assertTrue(view.near(point), point)
        for point in ((0,220.1), (469.99,0), (500,80.01), (-431,1)):
            self.assertFalse(view.near(point), point)
        self.assertTrue(dress.near_view([(300,0),(700,0)],view))
        self.assertTrue(dress.near_view([(-300,0),(300,0)],view))
        self.assertFalse(dress.near_view([(300,120),(700,120)],view))
        s['route'] = [(1000,0),(1100,0)]
        self.assertFalse(fill.ViewArea(s).near((0,0)))
        self.assertTrue(fill.ViewArea(s).near((1000,60)))

    def test_no_sea(self):
        scene = empty()
        scene['works'] = dict(moorings=[{}], piers=[{}])
        scene['dressing'] = dict(shore=[{}], foam=[{}], beach_boats=[{}], wet_banks=[{}])
        rows = dress.layers(scene)
        self.assertFalse(rows['shore'] or rows['beach_boats'])
        self.assertTrue(rows['wet_banks'] and rows['foam'])  # 白波は川の岩に立つ
        self.assertFalse(fill.works_for(scene)['moorings'])
        self.assertFalse(fill.night(scene))
        scene['atmosphere'].update(sea={}, time='dusk')
        self.assertTrue(fill.night(scene))
        self.assertEqual(len(dress.layers(scene)['beach_boats']),1)

    def test_empty_life_and_dress(self):
        scene = empty()
        del scene['dressing']
        self.assertFalse(dress.planting(scene,dict(models=[]))[0])
        self.assertFalse(dress.Clearance({}).contains(0,0))
        groups, lights, counts = life.plan(scene,dict(models=[]),{},lambda x,y: 0)
        self.assertFalse(groups or lights)
        self.assertEqual(sum(c['placed'] for c in counts.values()), 0)

    def test_people_and_birds_survive_outside(self):
        s = empty()
        bird = dict(east=900,north=0,size_m=1.,bearing=0,flight_up_m=12,radius_m=7)
        person = dict(east=900,north=0,id=1,group='one',moving=False,type='villager_m',
                      bearing=0,scale=1.,role='visitor')
        insects = [dict(east=e,north=0,lift_m=1,bearing=0,size_m=.1) for e in (200,470,469,900)]
        drift = [dict(p,leaf=10,petal=1,firefly=0,width_m=1,height_m=2,bottom_m=0) for p in insects]
        s['dressing'] = dict(kites=[bird], people=[person], dragonflies=insects,drift=drift)
        _,_,counts = life.plan(s,dict(models=[]),dict(poses={'Watch':{}}),lambda e,n: 0)
        self.assertEqual([counts[k]['placed'] for k in ('people','kites','dragonflies','drift')],[1,1,2,2])

    def test_rivers(self):
        scene = empty()
        for n in range(3):
            scene['rivers'] = [dict(xy_m=[(x,0),(x,4)],width_m=[2,2],water_elev_m=[1,0])
                               for x in range(0,10*n,10)]
            rows = fill.river_models(scene, False)
            self.assertEqual(len(rows), n)
            self.assertEqual(len({name for name,_ in rows}), n)
            self.assertEqual([len(fill.river_mesh(r)[1]) for _,r in rows],[2]*n)
            fp = fill.Footprints(scene)
            self.assertEqual([fp.contains(x,0) for x in (0,10)],[n>=1,n==2])
        self.assertEqual(fill.river_models(scene, True)[0][0],'SM_Namerigawa')

    def test_substitutes_keep_original_random_seed(self):
        scene = empty()
        rows = [dict(seed=1,cell=[0,0],kind=k,count=3,radius_m=1.,east=5,north=-5)
                for k in ('yoshi','utsugi','kikyo')]
        scene['dressing'] = dict(fields=rows)
        groups,_ = dress.planting(scene,dict(models=[]))
        self.assertEqual([k for k,_ in groups],['susuki','shrub_01','kikyo'])
        for (_,plants),r in zip(groups,rows):
            self.assertEqual(plants,list(dress.field_points(r,lambda x,y:False)))

    def test_pentagonal_cliff(self):
        cliff = dict(id='test', xy_m=[(0,0),(3,0),(4,2),(2,4),(0,2)],cell_m=1.,step_m=1.,
                     grain_deg=10.,dip_deg=7.,lift_m=.3)
        verts,faces = fill.crag_mesh(cliff,lambda x,y: 1.)
        self.assertTrue(verts and faces)
        self.assertEqual(set(i for f in faces for i in f),set(range(len(verts))))

    def test_bank_faces_point_up_at_sharp_bend(self):
        for side, turn in (('left',1), ('right',-1)):
            path = [(0,0,0),(1,0,0),(1,turn,0)]
            rows = [dict(side=side, xyz_m=[a,b], width_m=2) for a,b in zip(path,path[1:])]
            points,faces,_ = dress.bank_surface(rows,lambda x,y: 0.)
            self.assertTrue(faces)
            for face in faces:
                a,b,c = [points[i] for i in face]
                self.assertGreater((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]),0)

    def test_rectangular_height_and_origin(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path/'height_r16.raw').write_bytes(struct.pack('<4H',32768,32896,33024,33152))
            land = dict(size=2, spacing_north_m=2,spacing_east_m=4,origin_m=dict(east=1,north=2,up=100),
                        row='east',column='north')
            sample = fill.elevation(path,land)
            self.assertEqual((sample(1,4),sample(5,2),sample(3,3)),(101,102,101.5))

    def test_only_the_prologue_fells_trees_beside_the_camera(self):
        import scatter_plants
        scene = dict(trees=[dict(east=2., north=0.)], cameras=[dict(east=0., north=0.)])
        for prologue, gap in ((True, 6.), (False, 0.)):
            terrain = SimpleNamespace(scene=scene, target=SimpleNamespace(prologue=prologue))
            self.assertEqual(scatter_plants.root_distance(terrain, ('spawn', 0., 0., 10.))[48, 40], gap)

    def test_command_map_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p/'Evidence').mkdir()
            (p/'Evidence/params.json').write_text('{"map":"other"}')
            prologue = zk_map.command_map(p,[])
            other = zk_map.command_map(p,['--map','test-map'])
            self.assertEqual(prologue.scatter_file('plants').name,'scatter_plants.json')
            self.assertEqual(other.scatter_file('clutter').name,'scatter_clutter_test-map.json')
            self.assertEqual(prologue.meshes('Fill'),'/Game/Zanka/Meshes/Fill/')
            self.assertEqual(other.meshes('Dress'),'/Game/Zanka/MapData/Test_Map/Meshes/')
            self.assertEqual(other.procedural('Fill'),p/'Assets/Procedural/Maps/test-map')
            self.assertEqual(zk_map.Map(p).cull_scale,1.)
            (p/'Evidence/params.json').write_text('{"cull_scale":0}')
            with self.assertRaises(ValueError):
                zk_map.Map(p)


@unittest.skipUnless((ROOT/'Generated'/zk_map.PROLOGUE/'scene.json').is_file(),'序幕の書き出しなし')
class Prologue(unittest.TestCase):
    def test_scatter_without_overwriting_reference(self):
        import scatter_plants
        import scatter_clutter
        target = zk_map.command_map(ROOT, [])
        terrain = scatter_plants.Terrain(target)
        for key, module in (('plants',scatter_plants),('clutter',scatter_clutter)):
            with self.subTest(layer=key):
                ref = target.scatter_file(key)
                if not ref.is_file():
                    self.skipTest('散布の比較元なし')
                rows = json.dumps(module.plan(terrain), allow_nan=False).encode('utf-8')
                self.assertTrue(rows == ref.read_bytes(), key+' が既存の全件と一致しません')


if __name__ == '__main__':
    unittest.main()
