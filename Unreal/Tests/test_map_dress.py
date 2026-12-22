"""私有データのない環境でも傾斜、川岸、経路、草花の配置を検査する。"""
import json
import math
from pathlib import Path
import sys
import unittest
from collections import Counter

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT/'Generated/kamakura-escape'
sys.path.insert(0,str(ROOT/'Tools'))
from map_dress import (ROCK_TALL, STAGES, Clearance, bank_surface, berm_surface, boat_pose, bridge_profile,
                       field_points, layers, mix, near_route, planting, prop_rotation, rapids, rock_body,
                       shore_point, span, surface_sample)
from map_fill import Footprints, elevation, projection, river_mesh


def empty_dress(**rows):
    return {k:rows.get(k,[]) for k in STAGES+('lanes',)}


class Dress(unittest.TestCase):
    def test_harbor_racks_are_not_rice(self):
        self.assertFalse(layers(dict(world=dict(id='kamakura-escape'),dressing=dict(racks=[{}])))['racks'])

    def test_prop_up(self):
        # Web の YXZ で上を回す。yaw=0 で X 傾斜は南、Z 傾斜は西。+90° で東、南へ回る。
        s,c = math.sin(.2),math.cos(.2)
        for yaw,x,z,expected in ((0,.2,0,(0,-s,c)),(0,0,.2,(-s,0,c)),
                                 (90,.2,0,(s,0,c)),(90,0,.2,(0,-s,c)),
                                 (0,.2,.2,(-s,-s*c,c*c))):
            with self.subTest(yaw=yaw,x=x,z=z):
                row = dict(bearing=(-yaw)%360,tilt_x_rad=x,tilt_z_rad=z)
                t,p,r = map(math.radians,prop_rotation(row))
                # UE のローカル +Z を roll, pitch, yaw で回し、東・北・上へ並べる。
                forward,right = -math.sin(p)*math.cos(r),math.sin(r)
                up = (math.sin(t)*forward+math.cos(t)*right,
                      math.cos(t)*forward-math.sin(t)*right,math.cos(p)*math.cos(r))
                self.assertLess(math.dist(up,expected),1e-12)
        self.assertEqual(prop_rotation(dict(bearing=37,tilt_x_rad=0,tilt_z_rad=0)),(127,0,0))

    def test_span_lands_at_both_ends(self):
        for a,b in (((1.,2.,3.),(1.4,4.,2.8)),((8.,8.,0.),(-1.,-2.,3.)),((0.,0.,0.),(0.,-.073,.004))):
            center,yaw,pitch,roll,length = span(a,b,.067)
            t,p,r = map(math.radians,(yaw,pitch,roll))
            axis = math.sin(t)*math.cos(p),math.cos(t)*math.cos(p),math.sin(p)
            for s,point in ((-.5,a),(.5,b)):
                end = [v+s*length*d for v,d in zip(center,axis)]
                self.assertLess(math.dist(end,point),1e-7)
            self.assertAlmostEqual(-math.tan(r)/math.cos(p),.067)
        with self.assertRaises(ValueError):
            span((1,2,3),(1,2,5))

    def test_collision_from_route(self):
        route = [(-110,0,1,2),(110,0,0,2)]
        self.assertTrue(near_route([(0,60,200)],route))
        self.assertFalse(near_route([(0,60.1,0)],route))
        self.assertTrue(near_route([(0,-100,0),(0,130,0)],route))
        self.assertTrue(near_route([(-120,70,0),(-120,58,0)],route))

    def test_bridge(self):
        b = dict(deck_m=[(0,0,2),(0,4,3),(0,8,2)],width_m=4)
        original,raise_point = bridge_profile(b,lambda x,y:0.)
        self.assertEqual(original,b['deck_m'])
        self.assertEqual(raise_point((2,4,3.75)),(2,4,3.75))
        ramp,raise_point = bridge_profile(b,lambda x,y:2.5-y)
        self.assertGreater(ramp[0][2],2.5)
        self.assertEqual(ramp[1],original[1])
        self.assertAlmostEqual(raise_point((-2,0,2.75))[2]-ramp[0][2],.75)
        weed = dict(east=.6,north=1,up=0,width_m=.5)
        self.assertGreater(shore_point(weed,[b])[0],2.25)
        self.assertEqual(shore_point(dict(weed,north=-2),[b]),(.6,-2))

    def test_both_slopes_face_up(self):
        for side in (-1,1):
            a = [[0,0,2],[side,0,3]]
            b = [[0,2,2],[side,2,3]]
            verts,f,_ = berm_surface([dict(sections_m=[a,b])])
            self.assertEqual(len(f),2)
            self.assertAlmostEqual(surface_sample(verts,f)(side*.6,.5),2.6)
            self.assertIsNone(surface_sample(verts,f)(-side,.5))
            self.check_normals(verts,f)

    def test_high_bank_between_boards(self):
        b = dict(deck_m=[(0,0,1),(0,1,1),(0,2,1)],width_m=4.)
        def ground(x,y):
            return 1.2-math.hypot(x-1.53,y-.68)
        path,adjust = bridge_profile(b,ground)
        self.assertGreater(mix(path[0],path[1],.68)[2],ground(1.53,.68))
        self.assertAlmostEqual(adjust((1.53,.68,1.7))[2],mix(path[0],path[1],.68)[2]+.7)

    def check_normals(self,pts,faces):
        for i,j,k in faces:
            a,b,c = pts[i],pts[j],pts[k]
            self.assertGreater((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]),0.)

    def test_bank_faces_land(self):
        for sign,side in ((-1,'right'),(1,'left')):
            rows = [dict(xyz_m=[(0,4,0),(0,0,0)],width_m=1.5,side=side)]
            v,f,slots = bank_surface(rows,lambda x,y:y*.1)
            self.check_normals(v,f)
            self.assertEqual(set(slots),{'wet'})
            self.assertEqual((min(sign*x for x,y,z in v),max(sign*x for x,y,z in v)),(0,1.5))
            cut = Clearance(empty_dress(wet_banks=rows))
            self.assertTrue(cut.contains(sign*1.4,2,0.))
            self.assertFalse(cut.contains(-sign*.5,2,0.))

    def test_fields(self):
        row = dict(seed=1618,cell=[-2,3],east=-12.,north=-34.,kind='kikyo',count=20,radius_m=4.)
        def sample(r):
            return list(field_points(r,lambda x,y:x < -13))
        pts = sample(row)
        self.assertEqual(len(pts),20)
        self.assertEqual(pts,sample(row))
        self.assertNotEqual(pts,sample(dict(row,seed=1619)))
        for x,y,_,_ in pts:
            self.assertTrue(-13<=x<=-10 and -40<=y<=-30)
            self.assertLessEqual(math.hypot(x+12,y+34),4.)
        self.assertEqual(sample(dict(row,count=1,radius_m=0))[0][:2],(-12,-34))

    def test_fields_avoid_roads_and_houses(self):
        row = dict(seed=18,cell=[0,0],east=5.,north=-5.,kind='kikyo',count=80,radius_m=5.)
        house = dict(east=5,north=-5,bearing=90,house_type='koya',scale=dict(east=2,north=1))
        kit = dict(models=[dict(source_type='koya',dimensions_m=[2,2,3])])
        scene = dict(dressing=empty_dress(fields=[row]),houses=[house],facilities=[],rivers=[],
                     works=dict(piers=[]),roads=[dict(xyz_m=[(2,0,0),(2,-10,0)],width_m=2)],
                     route=[(8,0,0,2),(8,-10,0,2)])
        plans,_ = planting(scene,kit)
        self.assertEqual(plans,planting(scene,kit)[0])
        self.assertEqual(len(plans[0][1]),80)
        for e,n,_,_ in plans[0][1]:
            self.assertGreater(abs(e-2),1)
            self.assertGreater(abs(e-8),1)
            self.assertTrue(abs(e-5)>1 or abs(n+5)>2)
        with self.assertRaises(ValueError):
            list(field_points(dict(row,count=1,radius_m=0),lambda x,y: True))

    def test_rapids_break_up_and_follow_the_water(self):
        river = dict(xy_m=[[0,0],[0,10],[0,20]],width_m=[20,20,20],water_elev_m=[3.,2.,1.9])
        water = surface_sample(*river_mesh(river)[:2])
        row = dict(east=0.,north=9.,up=0.,bearing=0.,width_m=16.,length_m=.18,slope=-.1,kind=2)
        parts = rapids(row,water)
        self.assertEqual(parts,rapids(row,water))
        self.assertTrue(4 <= len(parts) <= 20)
        for r in parts:
            self.assertTrue(abs(r['east']) < 9.5 and abs(r['north']-9) < .8)
            self.assertAlmostEqual(r['pivot_up_m'],water(r['east'],r['north']))
            self.assertTrue(.5 <= r['length_m'] <= 1.3 and .8 <= r['width_m'] <= 2.1 and -.11 < r['slope'] < 0)
        self.assertGreater(max(r['north'] for r in parts)-min(r['north'] for r in parts),.25)
        self.assertEqual(rapids(dict(row,east=50.),water),[])
        long = rapids(dict(row,north=10.,length_m=12.),water)
        self.assertGreater(len(long),15)
        self.assertTrue(max(r['north'] for r in long) > 14 and min(r['north'] for r in long) < 6)

    def test_river_rock_reaches_down_without_turning_into_a_spike(self):
        rock = dict(east=0., north=0., up=-3., pivot_up_m=-.1, width_m=.5, height_m=.35)
        for bed, bottom in ((-.05, -.1), (-.2, -.235), (-3., .25-.6)):
            base, tall = rock_body(rock, bed)
            self.assertAlmostEqual(base, bottom)
            self.assertAlmostEqual(base+tall, .25)      # 水の上に出る高さは変わらない
            self.assertLessEqual(tall, ROCK_TALL*.5+1e-9)
        # 元から細長い岩は、縮めない。
        self.assertEqual(rock_body(dict(rock, height_m=.9), -3.), (-.1, .9))

    def test_boat_pitch_roll_and_pivot(self):
        row = dict(east=2,north=3,up=8,pivot_up_m=8.1,bearing=90,
                   tilt_x_rad=math.radians(8),tilt_z_rad=math.radians(-9))
        p,cargo,rot = boat_pose(row,lambda x,y:9.)
        self.assertEqual(rot,(90,8.,9.))
        self.assertAlmostEqual(p[2],9.015)
        self.assertAlmostEqual(math.dist(p,cargo),.56)
        self.assertLess(cargo[0],p[0])
        self.assertLess(cargo[1],p[1])

    def test_lanes_do_not_place_anything(self):
        empty = empty_dress()
        self.assertFalse(Clearance(empty).contains(0,0))
        empty['lanes'] = [dict(xyz_m=[(4,0,0),(4,-10,0)],width_m=3)]
        c = Clearance(empty)
        self.assertTrue(c.contains(5.49,-5,0.))
        self.assertFalse(c.contains(5.51,-5,0.))
        self.assertFalse(set(STAGES)&{'lanes','stands','people','burning_houses','drift','crows'})

    @unittest.skipUnless((GEN/'scene.json').is_file(),'序幕データなし')
    def test_escape(self):
        s = json.loads((GEN/'scene.json').read_text())
        d = layers(s)
        self.assertFalse(any(d[k] for k in STAGES[STAGES.index('terrace'):]))
        self.assertEqual([len(d[k]) for k in STAGES[:STAGES.index('terrace')]],
                         [2,27,2,96,586,26,2,48,1,13,56,645,1,6,20,1631,378,225,167,209])
        self.assertEqual(Counter(r['kind'] for r in d['fences']),dict(bamboo=416,board=165,log=64))
        self.assertEqual(sum(r['bundle'] for r in d['beach_boats']),10)
        ground = elevation(GEN,s['world']['landscape'])
        for r in d['bridges']:
            path,_ = bridge_profile(r,ground)
            self.assertEqual(len(path),len(r['deck_m']))
            self.assertFalse(near_route(path,s['route']))
            for a,b in zip(path,path[1:]):
                length = math.dist(a[:2],b[:2])
                de,dn = (b[1]-a[1])/length,(a[0]-b[0])/length
                for i in range(21):
                    e,n,z = mix(a,b,i/20)
                    for j in range(-12,13):
                        s_off = r['width_m']*j/24
                        self.assertGreater(z,ground(e+de*s_off,n+dn*s_off))
        self.assertFalse(any(near_route(r['xyz_m'],s['route']) for r in d['fences']))
        self.assertFalse(any(near_route(r['posts_m'],s['route']) for r in d['torii']))
        self.assertFalse(any(near_route([(r['east'],r['north'])],s['route']) for r in d['lanterns']))
        self.check_normals(*bank_surface(d['wet_banks'],ground)[:2])
        water = surface_sample(*river_mesh(s['rivers'][0])[:2])
        self.assertEqual(sum(water(r['east'],r['north']) is not None for r in d['foam']),167)
        berm = surface_sample(*berm_surface(d['berms'])[:2])
        for r in d['tufts']:
            self.assertLess(abs(r['pivot_up_m']-berm(r['east'],r['north'])),.025)
        kit = json.loads((ROOT/'Assets/Authored/kit/kit_manifest.json').read_text())
        plans,cut = planting(s,kit)
        buildings = Footprints(s)
        sizes = {m['source_type']:m['dimensions_m'] for m in kit['models']}
        for h in s['houses']:
            w,depth,_ = sizes[h['house_type']]
            t = math.radians(h['bearing'])
            buildings.box(h['east'],h['north'],w*h['scale']['east']/2,depth*h['scale']['north']/2,
                          math.cos(t),math.sin(t))
        for f in s['facilities']:
            t = math.radians(f['bearing'])
            buildings.box(f['east'],f['north'],f['width_m']/2,f['depth_m']/2,math.cos(t),math.sin(t))
        paths = [(a,b,r['width_m'],r['width_m']) for r in s['roads']
                 for a,b in zip(r['xyz_m'],r['xyz_m'][1:])]
        paths.extend((a,b,a[3],b[3]) for a,b in zip(s['route'],s['route'][1:]))
        self.assertEqual(len(plans),209)
        self.assertEqual(sum(len(points) for _,points in plans),2467)
        for group,(kind,pts) in zip(d['fields'],plans):
            self.assertEqual((group['kind'],group['count']),(kind,len(pts)))
            for e,n,_,_ in pts:
                self.assertTrue(cut.contains(e,n))
                self.assertFalse(buildings.contains(e,n,0))
                for a,b,w,v in paths:
                    gap,_,_,t = projection((e,n),a,b)
                    self.assertGreater(gap,(w+(v-w)*t)/2)
                self.assertLessEqual(math.hypot(e-group['east'],n-group['north']),group['radius_m']+1e-7)


if __name__=='__main__':
    unittest.main()
