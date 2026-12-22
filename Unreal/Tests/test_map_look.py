"""撮影の命令が、地図の座標と向きを取り違えないかを確かめる。"""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'Tools'))
from map_look import commands, stand, yaw_to


class Look(unittest.TestCase):
    ROADS = [dict(xyz_m=[[float(x), 0., 5.] for x in range(0, 101, 2)])]

    def test_bearing(self):
        for target, yaw in (((0, 9), 0.), ((9, 0), 90.), ((0, -9), 180.), ((-9, 0), 270.)):
            self.assertAlmostEqual(yaw_to((0, 0), target), yaw)

    def test_stands_on_the_road_some_way_back(self):
        spot = stand(dict(east=50., north=0.), self.ROADS)
        self.assertEqual(spot[1], 0.)
        self.assertAlmostEqual(abs(spot[0] - 50.), 14., delta=1.)
        self.assertEqual(stand(dict(east=50., north=500.), self.ROADS), (50., 486.))
        self.assertEqual(stand(dict(east=1., north=2.), []), (1., -12.))

    def test_commands(self):
        scene = dict(cameras=[dict(id='high', east=3., north=20., height=30., bearing=90., pitch=14., fov=45.)],
                     places=[dict(id='gate', east=50., north=0.)], roads=self.ROADS)
        rows, views = commands(scene, 'a')
        self.assertEqual(views, ['gate', 'high'])  # 主人公が出発点を離れてから、カメラで撮る
        walk, walk_ready, camera, camera_ready, *shots, end = rows
        x, y, z, pitch, yaw, fov = map(float, camera.split('zanka.view ')[1].split())
        self.assertEqual((x, y, z, pitch, yaw), (2000., 300., 3000., -14., 90.))
        self.assertAlmostEqual(fov, 72.7, delta=.1)  # 縦 45 度を 16:9 の横へ
        self.assertEqual(walk.split()[2:4], ['zanka.goto', '0'])
        times = [float(r.split()[1]) for r in rows]
        # 置いた後に準備を待ち、それから撮る。待たないと、色の準備の前の画になる。
        for placed, ready, shot in ((times[0], times[1], times[4]), (times[2], times[3], times[5])):
            self.assertTrue(placed < ready < shot)
        self.assertTrue(all(r.endswith(' zanka.ready') for r in (walk_ready, camera_ready)))
        self.assertLess(times[4], times[2])
        self.assertEqual([r.split()[-1] for r in shots], ['a_gate', 'a_high'])
        self.assertTrue(end.endswith('a_end') and times[-1] > max(times[:-1]))
        self.assertEqual(commands(scene, 'a', ['gate'])[1], ['gate'])


if __name__ == '__main__':
    unittest.main()
