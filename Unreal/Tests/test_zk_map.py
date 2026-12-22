"""UE や私有の地図が無い環境でも、地図選択と座標の受け渡しを確かめる。"""
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

EDITOR = Path(__file__).resolve().parents[1] / 'Scripts/Editor'
zk = runpy.run_path(str(EDITOR / 'zk_map.py'))
looks = runpy.run_path(str(EDITOR / 'map_looks.py'))
collision = runpy.run_path(str(EDITOR / 'map_collision.py'))
water = runpy.run_path(str(EDITOR / 'map_water.py'))
Map = zk['Map']
Landscape = zk['Landscape']


class Selection(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.params = self.root / 'Evidence/params.json'
        self.params.parent.mkdir()
        env = patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop('ZK_MAP', None)

    def test_prologue_default(self):
        m = Map(self.root)
        self.assertFalse(m.selected)
        self.assertTrue(m.prologue)
        self.assertEqual(m.generated, self.root / 'Generated/kamakura-escape')
        self.assertEqual(m.level, '/Game/Zanka/Maps/Kamakura_Escape')
        self.assertEqual(m.landscape_label, 'Landscape_Kamakura')
        self.assertEqual(m.landscape_material, '/Game/Zanka/Materials/M_Landscape_Zanka')
        self.assertEqual(m.ground_color, '/Game/Zanka/Textures/T_Zanka_GroundColor')

    def test_params_over_environment(self):
        os.environ['ZK_MAP'] = 'suwa'
        self.params.write_text('{}')
        self.assertEqual(Map(self.root).name, 'Suwa')
        self.params.write_text('{"map": "north-pass-2"}')
        m = Map(self.root)
        self.assertFalse(m.prologue)
        self.assertTrue(m.selected)
        self.assertEqual(m.level, '/Game/Zanka/Maps/North_Pass_2')
        self.assertEqual(m.landscape_label, 'Landscape_North_Pass_2')
        self.assertEqual(m.generated, self.root / 'Generated/north-pass-2')
        self.assertEqual(m.data, '/Game/Zanka/MapData/North_Pass_2')
        self.assertEqual(m.landscape_material, m.data + '/Materials/MI_Landscape')
        self.assertEqual(m.ground_color, m.data + '/Textures/T_GroundColor')

    def test_bad_input_never_falls_back_to_prologue(self):
        for bad in ('', None, False, 7, '..', '../x', 'a/b', 'X', 'a_b', '東', 'a\n', '-a', 'a-', 'a--b'):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.params.write_text(json.dumps({'map': bad}))
                Map(self.root)
        os.environ['ZK_MAP'] = 'bad id'
        self.params.write_text('{}')
        with self.assertRaises(ValueError):
            Map(self.root)

    def test_failed_switch_cannot_edit_startup_level(self):
        os.environ['ZK_MAP'] = 'test'
        fake = Mock()
        world = fake.EditorLevelLibrary.get_editor_world.return_value
        world.get_path_name.return_value = '/Game/Zanka/Maps/Kamakura_Escape.Kamakura_Escape'
        les = fake.get_editor_subsystem.return_value
        with patch.dict(sys.modules, unreal=fake):
            for success in (False, True):
                les.load_level.return_value = success
                with self.assertRaises(RuntimeError):
                    Map(self.root).open_level()
            fake.EditorAssetLibrary.does_asset_exist.return_value = False
            with self.assertRaises(RuntimeError):
                Map(self.root).open_level(create=True)
            les.new_level.assert_called_once_with('/Game/Zanka/Maps/Test')
            world.get_path_name.return_value = '/Game/Zanka/Maps/Test.Test'
            self.assertIs(Map(self.root).open_level(), world)
            les.save_current_level.assert_not_called()


class Coordinates(unittest.TestCase):
    def test_old_square(self):
        g = Landscape({'landscape': dict(size=5, spacing_m=2, origin_m=dict(east=-4, north=-4))})
        self.assertEqual(g.scale_cm, (200., 200., 100.))
        self.assertEqual(g.origin_cm, (-400., -400., 0.))
        self.assertEqual(g.material_params['SizeNorthCm'], 800.)

    def test_rectangular_grid_with_height_offset(self):
        g = Landscape(dict(bounds_m=dict(west=-3, east=5, south=4, north=16),
                           landscape=dict(size=5, origin_m=dict(east=-3, north=4, up=125),
                                          spacing_m=9, spacing_north_m=3., spacing_east_m=2.)))
        self.assertEqual(g.size, 5)
        self.assertEqual(g.scale_cm, (300., 200., 100.))
        self.assertEqual(g.origin_cm, (400., -300., 12500.))
        self.assertEqual(g.material_params,
                         dict(OriginNorthCm=400., OriginEastCm=-300., SizeNorthCm=1200., SizeEastCm=800.))

    def test_missing_spacing(self):
        with self.assertRaises(ValueError):
            Landscape({'landscape': dict(size=5, origin_m=dict(east=0, north=0), spacing_north_m=2.)})

    def test_start_uses_spawn_coordinates_and_walk_bearing(self):
        scene = dict(sites=[dict(id='spawn', east=4, north=-2, up=3)],
                     cameras=[dict(id='overlook', bearing=25), dict(id='walk', bearing=136)])
        self.assertEqual(zk['player_start'](scene), (dict(x=-200., y=400., z=300.), 136.))

    def test_sample_height(self):
        fake = Mock()
        with patch.dict(sys.modules, unreal=fake):
            for raw, expected in [(0., 0.), (None, None), ((False, 1.), None), ((True, 12.), 12.), ([7.], 7.)]:
                fake.ZankaLandscapeBuilder.sample_height_cm.return_value = raw
                self.assertEqual(zk['sample_height_cm'](object(), 1., 2.), expected)


class Water(unittest.TestCase):
    CODE = 'float3 col = SkyCol * fres * 0.100000;\ncol += float3(0.004000, 0.012000, 0.018000) * (1.0 - fres);\ncol += SunCol;'

    def test_reflection_undoes_the_sky_light_strength(self):
        code = water['day_color'](self.CODE, 2.5, 40.)
        self.assertIn('SkyCol * fres * 0.400000;', code)
        self.assertNotIn('0.004000', code)
        self.assertTrue(code.endswith('col += SunCol;'))

    def test_changed_formula_is_reported(self):
        for part in ('SkyCol * fres * 0.100000', 'float3(0.004000, 0.012000, 0.018000)'):
            with self.subTest(part=part), self.assertRaises(RuntimeError):
                water['day_color'](self.CODE.replace(part, '0'), 2., 40.)

    def test_prologue_formula_still_matches(self):
        # 序幕の海の式を書き換えたら、昼の水の置き換えも見直す。
        source = (EDITOR / 'build_s1.py').read_text(encoding='utf-8')
        body = source.split('float3 col = SkyCol', 1)[1].split('return col;')[0]
        filled = ('float3 col = SkyCol' + body) % dict(sky_gain=.1, f0=.02, b0=.004, b1=.012, b2=.018, sigmin=.05, sigref=.13, glint=3.)
        self.assertIn('fres * 0.500000;', water['day_color'](filled, 2., 40.))


class Lighting(unittest.TestCase):
    def test_dusk_matches_existing_build(self):
        look = looks['look_for'](dict(time='dusk', sun={'turn_deg': -15}), {}, prologue=True)
        self.assertEqual((look['sun_azimuth_deg'], look['sun_elevation_deg']), (235., 3.))
        keys = ['sun_intensity', 'skylight_intensity', 'auto_exposure_bias', 'fog_density', 'tree_cull_cm']
        self.assertEqual([look[k] for k in keys], [10., 1., 10., .012, 0.])

    def test_both_sun_formats_and_overrides(self):
        angles = dict(sun_azimuth_deg=215., sun_elevation_deg=42.)
        for atm in (dict(time='morning', preset=angles), dict(time='golden', **angles)):
            base = looks['look_for'](atm, {})
            self.assertEqual({k: base[k] for k in angles}, angles)
            params = dict(sun_elevation_deg=15., tree_cull_cm=100., fog_density=0., hill_color=[.2, .2, .2])
            tuned = looks['look_for'](atm, params)
            self.assertEqual({k: tuned[k] for k in params}, params)
            self.assertEqual(looks['look_for'](atm, {}), base)

    def test_daylight_compensation(self):
        look = looks['look_for']({'time': 'noon'}, {})
        self.assertGreater(look['exposure_ev'], 10.)
        self.assertGreater(look['sun_intensity'], 12.)
        for time in ('morning', 'noon', 'golden'):  # 空の光が強すぎると、影が消えて景色が白く抜ける
            self.assertTrue(1. <= looks['look_for']({'time': time}, {})['skylight_intensity'] <= 3., time)
        self.assertAlmostEqual(look['sun_intensity'] * 2 ** (look['auto_exposure_bias'] - 10.), 12., delta=.06)
        self.assertEqual(looks['sea_height_cm']({'calm': 1, 'level_m': 7.5}), 750.)
        self.assertEqual(looks['sea_height_cm']({'calm': 1}), 0.)


class Trunks(unittest.TestCase):
    def test_route_keeps_sixty_metres_without_cap(self):
        trees = [dict(east=4., north=60.)] * 4001 + [dict(east=4., north=60.01)]
        chosen = collision['collision_trees'](dict(route=[[0, 0], [8, 0]], trees=trees))
        self.assertEqual(chosen, trees[:-1])

    def test_start_and_separate_roads(self):
        trees = [dict(east=x, north=y) for x, y in [(150, 0), (151, 0), (300, 25), (300, 26),
                                                   (600, 0), (699, 0), (660, 0)]]
        roads = [dict(xyz_m=[[200, 0, 2], [400, 0, 0]]), dict(xyz_m=[[700, 0, 2], [700, 0, 2]])]
        scene = dict(trees=trees, route=[], roads=roads, sites=[dict(id='spawn', east=0., north=0.)])
        self.assertEqual(collision['collision_trees'](scene), [trees[0], trees[2], trees[5]])

    def test_cap_selects_nearest_to_spawn(self):
        trees = [dict(east=i / 100, north=0.) for i in reversed(range(4010))]
        scene = dict(route=[], roads=[], trees=trees, sites=[dict(id='spawn', east=0., north=0.)])
        self.assertEqual(collision['collision_trees'](scene), list(reversed(trees[10:])))


if __name__ == '__main__':
    unittest.main()
