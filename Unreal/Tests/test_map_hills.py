"""遠い山並みの形を、UE なしで試す。"""
from array import array
import math
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'Scripts/Editor'))
import map_hills as hills


def look(p):
    e, n, up = p
    return math.degrees(math.atan2(e, n)) % 360, math.degrees(math.atan2(up, math.hypot(e, n)))


class Hills(unittest.TestCase):
    ITEM = dict(kind='range', bearing_deg=70, width_deg=40, height_deg=4.2, depth=.5)

    def test_silhouette_matches_the_data(self):
        points, faces = hills.ridge(self.ITEM)
        bearings, angles = zip(*map(look, points))
        self.assertAlmostEqual(max(angles), 4.2, places=6)
        self.assertAlmostEqual(min(bearings), 50, places=6)
        self.assertAlmostEqual(max(bearings), 90, places=6)
        # 稜線に起伏がある（球のような 1 つ山ではない）
        crest = [max(look(p)[1] for p in points[i:i+hills.ROWS+1]) for i in range(0, len(points), hills.ROWS+1)]
        turns = sum((b-a)*(c-b) < 0 for a, b, c in zip(crest, crest[1:], crest[2:]))
        self.assertGreater(turns, 6)

    def test_feet_reach_below_the_horizon(self):
        points, _ = hills.ridge(self.ITEM)
        for row in range(0, len(points), hills.ROWS+1):
            self.assertLess(points[row][2], -300)
            self.assertLess(points[row+hills.ROWS][2], -300)

    def test_faces_look_up(self):
        points, faces = hills.ridge(self.ITEM)
        for a, b, c in faces:
            (ae, an, _), (be, bn, _), (ce, cn, _) = (points[k] for k in (a, b, c))
            # UE の面の向きは (C-A)×(B-A)。X=北・Y=東。
            self.assertGreater((cn-an)*(be-ae)-(ce-ae)*(bn-an), 0)

    def test_depth_is_distance(self):
        def nearest(**kw):
            return min(math.hypot(e, n) for e, n, _ in hills.ridge(dict(self.ITEM, **kw))[0])
        self.assertLess(nearest(depth=0), nearest(depth=1))
        self.assertEqual(nearest(depth=None), nearest(depth=hills.KIND_DEPTH['range']))

    LAND = dict(size=5, spacing_east_m=150., spacing_north_m=200., origin_m=dict(east=-300., north=-400., up=0.))

    def face_up(self, points, faces):
        for a, b, c in faces:
            (ae, an, _), (be, bn, _), (ce, cn, _) = (points[k] for k in (a, b, c))
            self.assertGreater((cn-an)*(be-ae)-(ce-ae)*(bn-an), 0)

    def test_underside_stays_below_every_sample(self):
        land = dict(self.LAND, size=9)
        # 1 点だけの深い穴があっても、下の面は顔を出さない。
        samples = array('H', [32768+128*30]*81)
        samples[4*9+5] = 32768-128*20
        points, faces = hills.underside(samples, land, cells=4)
        self.face_up(points, faces)
        self.assertEqual((len(points), len(faces)), (25, 32))
        heights = [up for *_, up in points]
        self.assertEqual((min(heights), max(heights)), (-21.5, 28.5))
        hole = 4*150.-300, 5*200.-400
        around = [up for e, n, up in points if abs(e-hole[0]) <= 300 and abs(n-hole[1]) <= 400]
        self.assertTrue(around and all(up == -21.5 for up in around if up < 0))
        corners = {(e, n) for e, n, _ in points}
        self.assertTrue({(-300, -400), (900, 1200)} <= corners)

    def test_land_goes_on_from_the_rim_to_the_horizon(self):
        ground = lambda e, n: 40+.05*e
        points, faces = hills.plain(ground, self.LAND)
        self.face_up(points, faces)
        count = 4*hills.SIDE
        self.assertEqual(len(points), count*len(hills.RINGS))
        # 1 周目は地図の内側の地面の下、2 周目はふちに重なる。
        for e, n, up in points[:count]:
            self.assertLess(max(abs(e)-288., abs(n)-388.), 1e-6)
            self.assertLess(up, ground(e, n))
        for e, n, up in points[count:2*count]:
            self.assertAlmostEqual(max(abs(e)/300, abs(n)/400), 1)
            self.assertLess(abs(up-ground(e, n)), .5)
        far = points[-count:]
        self.assertGreater(min(math.hypot(e, n) for e, n, _ in far), 26000)
        # 高い側のふちも、遠くでは低い側の高さへ下りる。
        self.assertLess(max(up for *_, up in far), 25+46)
        self.assertGreater(min(up for *_, up in far), 25-46)
        self.assertEqual((points, faces), hills.plain(ground, self.LAND))

    def test_sea_side_stays_under_water(self):
        points, _ = hills.plain(lambda e, n: -12. if n < 0 else 30., self.LAND, sea=0.)
        far = points[-4*hills.SIDE:]
        self.assertTrue(all(up < -5 for e, n, up in far if n < -9000))
        self.assertTrue(all(up >= 1 for e, n, up in far if n > 9000))

    def test_ranges_join_and_repeat(self):
        items = [self.ITEM, dict(self.ITEM, bearing_deg=200, kind='island', depth=None)]
        points, faces = hills.ranges(items)
        self.assertEqual((points, faces), hills.ranges(items))
        self.assertEqual({k for tri in faces for k in tri}, set(range(len(points))))
        self.assertTrue(all(map(math.isfinite, (v for p in points for v in p))))


if __name__ == '__main__':
    unittest.main()
