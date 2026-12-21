"""書き出し元が無い環境でも、帯の幅・向きと地層・足元の境界を検査する。"""
import json
import math
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"Tools"))
from map_fill import (Footprints, crag_mesh, elevation, facility, fence_path, rail_transform,
                      river_level, river_mesh, rocks, route_distance)

GEN = ROOT/"Generated/kamakura-escape"


class Shapes(unittest.TestCase):
    def test_river(self):
        r = dict(xy_m=[(0, 8), (0, 4), (1, 0)], width_m=[2, 3, 4], water_elev_m=[2, 1, -.1])
        vertices, faces, uv = river_mesh(r)
        self.assertEqual((len(vertices), len(faces), len(uv)), (6, 4, 6))
        for i, (width, z) in enumerate(zip(r["width_m"], r["water_elev_m"])):
            a,b = vertices[2*i:2*i+2]
            self.assertAlmostEqual(math.dist(a,b), width)
            self.assertEqual((a[2], b[2]), (z,z))
            self.assertEqual(uv[2*i][1], uv[2*i+1][1])
        self.assertAlmostEqual(uv[-1][1], 1+math.sqrt(17)/4)
        for a,b,c in faces:
            x,y,_ = vertices[a]
            i,j,_ = vertices[b]
            u,v,_ = vertices[c]
            self.assertGreater((i-x)*(v-y)-(j-y)*(u-x), 0)
        with self.assertRaises(ValueError):
            river_mesh(dict(r, width_m=[3]))
        self.assertAlmostEqual(river_level((1.2, 6), r), 1.5)
        self.assertIsNone(river_level((1.3, 6), r))

    def test_fence_meets_posts(self):
        fence = dict(xy_m=[(0,0), (2.4,0), (2.4,3)])
        ground = lambda x,y: abs(x-1.2)+.3*y
        path = list(fence_path(fence, ground))
        self.assertIn((1.2,0,0), path)
        self.assertEqual(len(path), 5)
        for a,b in zip(path,path[1:]):
            self.assertLessEqual(math.dist(a[:2],b[:2]), 2.4)
            pivot, yaw, pitch, scale = rail_transform(a,b,.941)
            t, p = map(math.radians, (yaw,pitch))
            # UE で回したローカル上軸を東・北・上に戻す。
            axis = (-math.sin(p)*math.sin(t), -math.sin(p)*math.cos(t), math.cos(p))
            for end,post in ((-.6,a), (1.8,b)):
                actual = [x+end*scale*u for x,u in zip(pivot,axis)]
                self.assertLess(math.dist(actual, (*post[:2],post[2]+.941)), 1e-6)

    def test_crag(self):
        data = dict(id="cut", xy_m=[(0,0),(6,0),(6,4),(0,4)], grain_deg=0,
                    step_m=1, cell_m=2, dip_deg=0, lift_m=.5)
        ground = lambda x,y: .5*x
        v,f = crag_mesh(data, ground)
        self.assertEqual((len(v), len(f)), (6*16, 6*28))
        self.assertEqual((v,f), crag_mesh(data, ground))
        for i in range(0,len(v),16):
            self.assertLess(v[i][2], ground(*v[i][:2]))
            self.assertGreater(v[i+12][2], v[i][2])
            self.assertLess(abs(v[i+12][2] % 1 - .5), .05)
        tilted = dict(data,dip_deg=10)
        self.assertNotEqual(v, crag_mesh(tilted, ground)[0])
        self.assertNotEqual(crag_mesh(tilted, ground)[0], crag_mesh(dict(tilted,grain_deg=90), ground)[0])

    def test_footprints_and_direction(self):
        road = dict(id="a", xyz_m=[(-20,3,0), (20,3,0)])
        f = dict(node="temple:gate", part="gate", facility="toshoji", east=0, north=0, width_m=10, depth_m=2, bearing=0)
        self.assertEqual(facility(f,[road])[3], 180)
        site = dict(facilities=[f], roads=[road], works=dict(piers=[dict(xy_m=[[1,9],[9,9]],width_m=2)]),
                    rivers=[dict(xy_m=[(-20,0),(-20,10)],width_m=[2,6])])
        cut = Footprints(site)
        self.assertTrue(cut.contains(4,0))
        self.assertFalse(cut.contains(0,4))
        self.assertTrue(cut.contains(5,9))
        self.assertFalse(cut.contains(5,11))
        self.assertTrue(cut.contains(-18.1,5))
        self.assertFalse(cut.contains(-17.7,5))
        self.assertEqual(route_distance((0,63),road["xyz_m"]),60)

    def test_rocks(self):
        disc = dict(id="a", shape="disc", x=1, y=2, radius=3, count=20, size_m=[.4,.9])
        line = dict(disc, shape="line", xy_m=[(0,0),(0,10),(10,10)], width=2)
        for region in (disc,line):
            points = list(rocks(region))
            self.assertEqual(len(points), 20)
            self.assertEqual(points, list(rocks(region)))
            for e,n,size,*_ in points:
                self.assertTrue(.4 <= size <= .9)
                if region is disc:
                    self.assertLessEqual(math.hypot(e-1,n-2), 3)
                else:
                    self.assertLessEqual(route_distance((e,n),line["xy_m"]), 1)

    @unittest.skipUnless((GEN/"scene.json").is_file(), "序幕データなし")
    def test_escape(self):
        scene = json.loads((GEN/"scene.json").read_text(encoding="utf8"))
        ground = elevation(GEN,scene["world"]["landscape"])
        river, = scene["rivers"]
        vertices, triangles, _ = river_mesh(river)
        self.assertEqual((len(vertices),len(triangles)), (386,384))
        for i,((x,y),width,z) in enumerate(zip(river["xy_m"],river["width_m"],river["water_elev_m"])):
            a,b = vertices[i*2:i*2+2]
            self.assertAlmostEqual(math.dist(a,b), width)
            self.assertAlmostEqual((a[0]+b[0])/2, x)
            self.assertAlmostEqual((a[1]+b[1])/2, y)
            self.assertEqual(a[2], z)
            self.assertGreater(z, ground(x,y))
        self.assertGreater(vertices[0][2], 0)
        self.assertLess(vertices[-1][2], 0)
        self.assertEqual(sum(len(list(rocks(g))) for g in scene["works"]["rocks"]), 393)
        names = {m["name"] for m in json.loads((ROOT/"Assets/Authored/kit/kit_manifest.json").read_text())["models"]}
        parts = [facility(f,scene["roads"])[0] for f in scene["facilities"]]
        self.assertEqual(len(parts), 15)
        self.assertIn("SM_Fill_Burnt", parts)
        self.assertEqual(set(parts)-names, {"SM_daibutsu"})
        self.assertEqual([len(scene["works"][k]) for k in ("rocks", "fences", "crags", "piers", "moorings")],
                         [30, 8, 2, 1, 4])
        self.assertEqual(sum(len(list(fence_path(f, ground)))-1 for f in scene["works"]["fences"]), 88)
        self.assertEqual(len(scene["wisps"]), 4)
        self.assertEqual(len(scene["houses"]), 169)
        lit = {r["house_id"] for r in scene["lights"]["houses"]}
        self.assertEqual(len(lit), 123)
        self.assertEqual([sum(i%3 == j for i in lit) for j in range(3)], [42,44,37])
        kit = json.loads((ROOT/"Assets/Authored/kit/kit_manifest.json").read_text())["models"]
        paper = {m["source_type"] for m in kit if "shoji" in m["material_slots"]}
        self.assertTrue(lit <= {h["id"] for h in scene["houses"] if h["house_type"] in paper})


if __name__ == "__main__":
    unittest.main()
