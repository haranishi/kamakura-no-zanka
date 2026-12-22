"""一時フォルダで組み立て順と序幕の保護を確認する。エディタは起動しない。"""
import contextlib
import io
import hashlib
import json
import math
import os
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
EDITOR = ROOT / 'Scripts/Editor'
WATER = 'col = SkyCol * fres * 0.100000;\ncol += float3(0.004000, 0.012000, 0.018000) * (1.0 - fres);'


class Custom(Mock):
    pass


class Workspace(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / 'Scripts/Editor').mkdir(parents=True)
        for name in ('zk_map.py', 'map_looks.py', 'map_collision.py', 'map_water.py', 'map_hills.py', 'map_trees.py'):
            shutil.copy(EDITOR / name, self.root / 'Scripts/Editor')
        self.params = self.root / 'Evidence/params.json'
        self.params.parent.mkdir()
        env = patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop('ZK_MAP', None)

    def scene(self, name, **kwargs):
        folder = self.root / 'Generated' / name
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'scene.json').write_text(json.dumps({'world': {'id': name}, **kwargs}))
        return folder


class Trees(unittest.TestCase):
    def test_roots_reach_the_low_side_of_a_slope(self):
        with patch.dict(sys.modules, unreal=Mock()):
            trees = runpy.run_path(str(EDITOR / 'map_trees.py'))
        self.assertAlmostEqual(trees['footing'](lambda e, n: 10+.5*e, 4, 0, 2), 11)
        sets = (EDITOR / 'build_s1.py').read_text().split('TREE_SETS = {')[1].split('\n}')[0]
        self.assertEqual(set(re.findall(r'/(SM_\w+)', sets)), set(trees['ROOTS']))

    def test_only_the_leaves_take_the_autumn_colour(self):
        ue = Mock()
        ue.EditorAssetLibrary.does_asset_exist.return_value = False
        with patch.dict(sys.modules, unreal=ue):
            trees = runpy.run_path(str(EDITOR / 'map_trees.py'))

        def slot(name, parent):
            skin = Mock()
            skin.get_name.return_value = name
            skin.get_path_name.return_value = '/Game/MI/%s.%s' % (name, name)
            skin.get_base_material.return_value.get_name.return_value = parent
            return Mock(get_editor_property=lambda key: skin)

        mesh = Mock()
        mesh.get_name.return_value = 'SM_island_tree_01'
        mesh.get_editor_property.return_value = [slot('MI_Bark', 'M_PH_Opaque'), slot('MI_Leaves', 'M_PH_Foliage')]
        self.assertEqual(list(trees['autumn'](mesh, '#ae502c')), [1])
        ue.EditorAssetLibrary.duplicate_asset.assert_called_once_with(
            '/Game/MI/MI_Leaves', '/Game/Zanka/Materials/Autumn/MI_Leaves_ae502c')
        # 葉の絵の平均に掛けると、渡した色になる。
        tint = ue.LinearColor.call_args_list[0].args
        for got, mean, want in zip(tint, trees['GREEN']['island_tree_01'], (.4233, .0802, .0252)):
            self.assertAlmostEqual(got * mean, want, places=3)
        # 広葉樹の形が増えたら、葉の色も測って足す。
        sets = (EDITOR / 'build_s1.py').read_text().split("'broad': [")[1].split(']')[0]
        self.assertEqual(set(re.findall(r'/SM_(\w+)', sets)), set(trees['GREEN']))
        mesh.get_editor_property.return_value = [slot('MI_Bark', 'M_PH_Opaque')]
        with self.assertRaisesRegex(RuntimeError, '葉の材質'):
            trees['autumn'](mesh, '#ae502c')


@unittest.skipUnless(shutil.which('zsh'), 'zsh が必要')
class Batch(Workspace):
    def setUp(self):
        super().setUp()
        tools = self.root / 'Tools'
        tools.mkdir()
        self.build = shutil.copy(ROOT / 'Tools/build_map.sh', tools)
        batch = tools / 'ue_batch.sh'
        # 描画なしでは材質を作れないので、いつも描画つきで呼ぶ。
        batch.write_text('#!/bin/zsh\n[[ "$ZK_RENDER" == 1 ]] || exit 6\nprint -r -- "$1"\ncat "$2"\nexit 5\n')
        batch.chmod(0o755)
        self.prep = self.root / 'prep'
        for key in ('plants', 'clutter'):
            (tools / ('scatter_'+key+'.py')).write_text(
                "from pathlib import Path\nimport sys\nwith Path('prep').open('a') as f: "
                "print(Path(__file__).stem, *sys.argv[1:], file=f)\n")
        stub = tools / 'mesh_stub'
        stub.write_text('#!/bin/zsh\nprint -r -- "$@" >> prep\n')
        stub.chmod(0o755)
        os.environ['BLENDER_BIN'] = str(stub)
        # 陣の形の書き出し。空の地図では何も書かない本物に合わせる。
        node = self.root / 'bin/node'
        node.parent.mkdir()
        node.write_text('#!/bin/zsh\nprint -r -- node "$@" >> prep\n'
                        '[[ "$3" == empty-map ]] || { mkdir -p Generated/$3; : > Generated/$3/sets_mesh.json }\n')
        node.chmod(0o755)
        os.environ['PATH'] = str(node.parent) + os.pathsep + os.environ['PATH']
        for key in ('ZK_PREBUILT','ZK_CULL_SCALE','ZK_REIMPORT','ZK_RENDER'):
            os.environ.pop(key, None)

    def invoke(self, *args):
        return subprocess.run(['zsh', self.build, *args], capture_output=True, text=True, cwd=self.root)

    def test_refuses_prologue_and_invalid_names_or_stages(self):
        for args in [(), ('kamakura-escape', 'sky'), ('../test',), ('test', 'tune'), ('test', 'unknown')]:
            with self.subTest(args=args):
                result = self.invoke(*args)
                self.assertNotIn(result.returncode, (0, 5))
                self.assertEqual(result.stdout, '')
                if 'kamakura-escape' in args:
                    self.assertIn('序幕はこの道具では組み立てない', result.stderr)

    def test_all_steps_and_batch_exit_code(self):
        result = self.invoke('test-map')
        self.assertEqual(result.returncode, 5, result.stderr)
        name, data = result.stdout.splitlines()
        self.assertEqual(name, 'map_test-map')
        steps = json.loads(data)
        self.assertTrue(all(s['params']['map']=='test-map' for s in steps))
        self.assertTrue(all((ROOT / s['script']).is_file() for s in steps))
        self.assertEqual([Path(s['script']).stem for s in steps],
                         ['build_landscape_material','build_map_switch'] + ['build_s1'] * 8 +
                         ['import_fill','build_fill','import_dress','build_dress','build_plants',
                          'build_clutter','build_life','build_fx','import_sets','build_sets',
                          'import_troops','build_troops','build_collision','build_fill',
                          'build_dress','setup_play_level','probe_tags','build_s1'])
        self.assertEqual([s['params']['stages'] for s in steps[2:10]],
                         [[k] for k in 'level landscape sky sea trees houses temple hills'.split()])
        self.assertEqual([s['params'].get('stages') for s in steps[-5:]], [['clearance'],['clearance'],None,None,['grass']])
        prep = self.prep.read_text().splitlines()
        self.assertEqual(len(prep),6)
        self.assertIn('build_fill_meshes.py -- --map test-map',prep[0])
        self.assertIn('build_dress_meshes.py -- --map test-map',prep[1])
        self.assertEqual(prep[2:4],['scatter_plants --map test-map','scatter_clutter --map test-map'])
        self.assertIn('export-sets.mjs --map test-map',prep[4])
        self.assertIn('build_sets_meshes.py -- --map test-map',prep[5])

    def test_camp_and_soldier_stages(self):
        result = self.invoke('empty-map', 'sets')
        self.assertEqual(result.returncode, 5, result.stderr)
        self.assertEqual(len(self.prep.read_text().splitlines()), 1)  # 陣の無い地図では Blender を呼ばない
        for redo in (False, True):
            if redo:
                os.environ['ZK_REIMPORT'] = '1'
            steps = json.loads(self.invoke('test-map', 'troops').stdout.splitlines()[1])
            self.assertEqual([(Path(s['script']).stem, s['params'].get('reimport', False)) for s in steps],
                             [('import_troops', redo), ('build_troops', False), ('build_s1', False)])

    def test_local_layers_and_prebuilt(self):
        os.environ['ZK_CULL_SCALE'] = '.6'
        result = self.invoke('test-map', 'dress', 'life', 'fx')
        self.assertEqual(result.returncode, 5, result.stderr)
        steps = json.loads(result.stdout.splitlines()[1])
        self.assertEqual([Path(s['script']).stem for s in steps],
                         ['import_dress','build_dress','build_life','build_fx','build_s1'])
        self.assertTrue(all(s['params']['cull_scale'] == .6 for s in steps))
        self.assertEqual(len(self.prep.read_text().splitlines()),1)
        os.environ['ZK_PREBUILT'] = '1'
        self.assertEqual(self.invoke('test-map', 'fill').returncode,5)
        self.assertEqual(len(self.prep.read_text().splitlines()),1)

    def test_replanted_trees_are_cleared_again(self):
        steps = json.loads(self.invoke('test-map', 'trees').stdout.splitlines()[1])
        self.assertEqual([(Path(s['script']).stem, s['params']['stages']) for s in steps],
                         [('build_s1', ['trees']), ('build_fill', ['clearance']), ('build_dress', ['clearance']), ('build_s1', ['grass'])])

    def test_grass_heights_are_rebuilt_last(self):
        # 草だけなら 1 回。地形がまだ無い段と、レベルを変えない段のあとには付けない。
        for stages, grass in ((['grass'], 1), (['sky', 'grass'], 2), (['material', 'switch'], 0), (['level'], 0), (['probe'], 0)):
            with self.subTest(stages=stages):
                steps = json.loads(self.invoke('test-map', *stages).stdout.splitlines()[1])
                found = [s for s in steps if s['params'].get('stages') == ['grass']]
                self.assertEqual(len(found), grass)
                self.assertEqual(steps[-1] in found, bool(grass))

    def test_invalid_stage_does_not_run_prep(self):
        self.assertNotEqual(self.invoke('test-map','plants','bad-stage').returncode,5)
        self.assertFalse(self.prep.exists())

    def test_selected_stages_only(self):
        result = self.invoke('test-map', 'sky', 'probe')
        self.assertEqual(result.returncode, 5, result.stderr)
        self.assertEqual(json.loads(result.stdout.splitlines()[1]), [
            {'script': 'Scripts/Editor/build_s1.py', 'params': {'map': 'test-map', 'stages': ['sky']}},
            {'script': 'Scripts/Editor/probe_tags.py', 'params': {'map': 'test-map'}},
            {'script': 'Scripts/Editor/build_s1.py', 'params': {'map': 'test-map', 'stages': ['grass']}}])


class Route(Workspace):
    def export(self, *args):
        path = shutil.copy(ROOT / 'Scripts/export_route.py', self.root / 'Scripts')
        (self.root / 'Tools').mkdir(exist_ok=True)
        shutil.copy(ROOT / 'Tools/map_fill.py', self.root / 'Tools')
        with contextlib.redirect_stdout(io.StringIO()) as log, patch.object(sys, 'argv', [path, *args]):
            runpy.run_path(path, run_name='__main__')
        return log.getvalue()

    def roads(self, *lines, start=(0, 0), facilities=(), houses=(), walls=()):
        folder = self.scene('test-map', route=[], facilities=list(facilities), houses=list(houses), sets=dict(walls=list(walls)),
                            roads=[dict(id='road%d' % i, xyz_m=[[e, n, 1.] for e, n in line]) for i, line in enumerate(lines)],
                            sites=[dict(id='spawn', east=start[0], north=start[1], up=1.)])
        self.export('--map', 'test-map')
        doc = json.loads((folder / 'route_roads_cm.json').read_text())
        return doc, [(p['y'] / 100, p['x'] / 100, p.get('jump', False)) for p in doc['points']]

    def test_map_without_route_walks_every_road_from_the_start(self):
        # 出発点から遠いほうの端まで歩いて戻り、枝道も通る。飛ばすのは、つながっていない道だけ。
        doc, points = self.roads([(-6, 0), (10, 0)], [(4, 1), (4, 9)], [(60, 0), (64, 0)])
        self.assertEqual(points[0], (0., 0., False))
        seen = {(e, n) for e, n, _ in points}
        for end in ((-6., 0.), (10., 0.), (4., 9.), (64., 0.)):
            self.assertIn(end, seen)
        self.assertEqual(sum(jump for *_, jump in points), 1)
        for a, b in zip(points, points[1:]):
            if not b[2]:
                self.assertLess(((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** .5, 6.)
        self.assertGreater(doc['length_m'], 28.)
        self.assertLess(doc['length_m'], 70.)

    def test_walk_from_a_start_away_from_the_road_has_no_gap(self):
        _, points = self.roads([(0, 0), (20, 0)], start=(3, 22))
        self.assertEqual(points[0], (3., 22., False))
        self.assertFalse(any(jump for *_, jump in points))
        for a, b in zip(points, points[1:]):
            self.assertLess(((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** .5, 2.1)

    def test_road_goes_round_stakes_set_across_it(self):
        # 斜めの道をふさぐ、長さ 8.2 m の逆茂木。
        stakes = dict(kind='stakes', height_m=1.8, xyz_m=[[-3.1, 2.7, 1.], [0., 0., 1.], [3.1, -2.7, 1.]])
        _, points = self.roads([(-15, -15), (15, 15)], start=(-15, -15), walls=[stakes])
        for a, b in zip(points, points[1:]):
            for i in range(9):
                e, n = (p + (q - p) * i / 8 for p, q in zip(a[:2], b[:2]))
                along, off = (e * 3.1 - n * 2.7) / 4.11, (e * 2.7 + n * 3.1) / 4.11
                self.assertFalse(abs(along) < 4.6 and abs(off) < .9, (e, n))
        self.assertFalse(any(jump for *_, jump in points))
        self.assertIn((15., 15., False), points)
        # 道の脇に立つだけの柵では、道を変えない。
        aside = dict(stakes, xyz_m=[[-10, 5, 1.], [-2, 5, 1.]])
        self.assertEqual(self.roads([(-15, -15), (15, 15)], walls=[aside])[1], self.roads([(-15, -15), (15, 15)])[1])

    def test_roads_that_cross_are_joined(self):
        _, points = self.roads([(0, -10), (0, 10)], [(-10, 0.5), (10, 0.5)])
        self.assertFalse(any(jump for *_, jump in points))

    def gate(self, east, north, bearing, part='gate'):
        return dict(node='g', facility='temple', part=part, east=east, north=north, up=1., bearing=bearing, width_m=7.2, depth_m=5.2)

    def test_road_goes_through_a_skewed_gate_along_its_axis(self):
        # 門は道と 30 度ずれている。開口部は幅 2 m ほどなので、中では門の軸から離れない。
        _, points = self.roads([(-20, 0), (20, 0)], facilities=[self.gate(0, 0, 120)])
        s, c = 3 ** .5 / 2, -.5
        inside = [(e, n) for e, n, _ in points if abs(e * s + n * c) < 2.6 and abs(e * c - n * s) < 3.6]
        self.assertTrue(any(abs(e) < .1 and abs(n) < .1 for e, n in inside))
        for e, n in inside:
            self.assertLess(abs(e * c - n * s), .1)
        self.assertFalse(any(jump for *_, jump in points))
        self.assertIn((20., 0., False), points)

    def test_road_goes_round_a_hall_that_stands_on_it(self):
        # 参道のまん中に立つ舞殿。人は脇を回るので、足元には入らず、道はつながったまま。
        hall = dict(self.gate(0, 0, 26, part='hall'), width_m=12.4, depth_m=8.4)
        _, points = self.roads([(0, -20), (0, 20)], start=(0, -20), facilities=[hall])
        s, c = 0.4384, 0.8988
        for a, b in zip(points, points[1:]):
            for i in range(9):
                e, n = (p + (q - p) * i / 8 for p, q in zip(a[:2], b[:2]))
                self.assertFalse(abs(e * c - n * s) < 6.2 and abs(e * s + n * c) < 4.2, (e, n))
        self.assertFalse(any(jump for *_, jump in points))
        self.assertIn((0., 20., False), points)

    def test_gate_away_from_every_road_is_visited_too(self):
        doc, points = self.roads([(-20, 0), (20, 0)], facilities=[self.gate(0, 60, 0)])
        self.assertEqual(sum(jump for *_, jump in points), 1)
        self.assertIn((0., 60., False), points)
        self.assertEqual([p for p in points if p[1] == 0.], self.roads([(-20, 0), (20, 0)])[1])

    def test_mansion_gate_stays_solid_as_in_the_web_version(self):
        gate = dict(east=0, north=40, up=1., bearing=90, house_type='gate')
        self.assertEqual(self.roads([(-20, 0), (20, 0)], houses=[gate])[1], self.roads([(-20, 0), (20, 0)])[1])

    def test_original_route_format(self):
        folder = self.scene('kamakura-escape', route=[[0, 0, 0], [1, 2, 3], [3, 2, 2]],
                            sites=[dict(id='spawn', route_index=1)])
        self.export()
        down = json.loads((folder / 'route_down_cm.json').read_text())
        back = json.loads((folder / 'route_back_cm.json').read_text())
        self.assertEqual(down['points'][0], dict(x=200, y=100, z=300))
        self.assertEqual((len(down['points']), down['start_yaw_deg'], down['length_m']), (2, 90., 2.))
        self.assertEqual(back['points'], down['points'][::-1] + [dict(x=0, y=0, z=0)])

    def test_prologue_walks_every_road_as_well_as_the_story_route(self):
        folder = self.scene('kamakura-escape', route=[[0, 0, 1], [0, 9, 1]], sites=[dict(id='spawn', route_index=0, east=0, north=0, up=1.)],
                            roads=[dict(id='pass', xyz_m=[[0, 0, 1], [0, 9, 1]]), dict(id='river', xyz_m=[[0, 5, 1], [30, 5, 1]])])
        self.export()
        roads, down = (json.loads((folder / name).read_text())['points'] for name in ('route_roads_cm.json', 'route_down_cm.json'))
        self.assertIn(dict(x=500., y=3000., z=100.), roads)
        self.assertEqual(down, [dict(x=0, y=0, z=100), dict(x=900, y=0, z=100)])


class Editor(Workspace):
    def setUp(self):
        super().setUp()
        self.ue = Mock()
        self.ue.Paths.project_dir.return_value = str(self.root / 'Zanka')
        self.level = self.ue.EditorLevelLibrary.get_editor_world.return_value
        self.level.get_path_name.return_value = '/Game/Zanka/Maps/Test_Map.Test_Map'
        self.actors = self.ue.get_editor_subsystem.return_value
        self.actors.get_all_level_actors.return_value = []
        self.assets = self.ue.EditorAssetLibrary
        self.assets.load_asset.side_effect = self.asset
        mel = self.ue.MaterialEditingLibrary
        self.overrides = {}
        mel.get_vector_parameter_names.return_value = ['RockTint']
        self.ue.LinearColor.side_effect = lambda r=0., g=0., b=0., a=1.: SimpleNamespace(r=r, g=g, b=b, a=a)
        for kind in ('scalar', 'texture', 'vector'):
            setter = getattr(mel, 'set_material_instance_' + kind + '_parameter_value')
            getter = getattr(mel, 'get_material_instance_' + kind + '_parameter_value')
            setter.side_effect = self.set_value
            getter.side_effect = lambda mi, key: self.overrides[mi, key]

    def set_value(self, mi, key, value):
        self.overrides[mi, key] = value
        return True

    @staticmethod
    def asset(path):
        item = Mock()
        item.get_path_name.return_value = path + '.' + path.split('/')[-1]
        return item

    def execute(self, name, **params):
        self.params.write_text(json.dumps(params))
        scope = {'__name__': '__main__'}
        with patch.dict(sys.modules, unreal=self.ue), contextlib.redirect_stdout(io.StringIO()):
            exec(compile((EDITOR / name).read_text(), name, 'exec'), scope)
        return scope['RESULT']

    def dress(self, name, dressing, preview=True, **scene):
        tools = self.root/'Tools'
        tools.mkdir()
        for file in ('map_dress.py','map_fill.py'):
            shutil.copy(ROOT/'Tools'/file,tools)
        kit = self.root/'Assets/Authored/kit'
        kit.mkdir(parents=True)
        (kit/'kit_manifest.json').write_text(json.dumps(dict(models=[
            dict(source_type='hut',dimensions_m=[4,4,4])])))
        folder = self.root/'Assets/Procedural/Dress'
        folder.mkdir(parents=True)
        (folder/'extra.json').write_text(json.dumps(dict(Burnt=dict(dimensions_m=[5.5,9.3,3]))))
        shared = hashlib.sha256((self.scene('kamakura-escape')/'scene.json').read_bytes()).hexdigest()
        (folder/'models.json').write_text(json.dumps(dict(scene=shared,models=[])))
        level = name.title().replace('-','_')
        self.level.get_path_name.return_value = f'/Game/Zanka/Maps/{level}.{level}'
        land = Mock(tags=[])
        land.get_actor_label.return_value = 'Landscape_'+level
        self.actors.get_all_level_actors.return_value = [land]
        self.ue.ZankaLandscapeBuilder.sample_height_cm.return_value = 200
        layout = dict(size=2,column='north',row='east',origin_m=dict(east=0,north=0),spacing_m=1)
        path = self.scene(name,sites=[dict(id='spawn',east=0,north=0)],dressing=dressing,**scene)
        data = json.loads((path/'scene.json').read_text())
        data['world']['landscape'] = layout
        (path/'scene.json').write_text(json.dumps(data))
        (path/'height_r16.raw').write_bytes(bytes(8))
        self.ue.StaticMesh = Custom
        def mesh(path):
            m = Custom()
            m.get_name.return_value = path.split('/')[-1]
            m.get_path_name.return_value = path+'.'+m.get_name()
            box = m.get_bounds.return_value.box_extent
            box.x,box.y,box.z = 100.,100.,.5 if path.endswith('_a') else 100.
            m.get_num_nanite_triangles.return_value = 12
            return m
        self.assets.load_asset.side_effect = mesh
        self.ue.Vector.side_effect = lambda *v:v
        return self.execute('build_dress.py',map=name,stages=list(dressing),preview=preview)

    def test_avenue_pines_keep_their_leaves_by_day(self):
        made = []
        def spawn(world, mesh, rows, label, tag, *rest):
            actor = Mock(tags=[tag])
            part = actor.get_component_by_class.return_value
            part.get_instance_count.return_value = len(rows)
            part.get_collision_enabled.return_value = self.ue.CollisionEnabled.NO_COLLISION
            made.append((mesh.get_path_name(),actor))
            return actor
        self.ue.ZankaSceneTools.spawn_instanced_mesh_actor.side_effect = spawn
        self.ue.ScopedEditorTransaction.side_effect = lambda name:contextlib.nullcontext()
        level = self.actors.get_all_level_actors
        level.side_effect = lambda: [*level.return_value,*(actor for _,actor in made)]
        pine = dict(east=1,north=0,up=0,bearing=0,variant=1,height_m=10,crown_radius_m=4,lean_rad=0)
        self.dress('kamakura-return',dict(pines=[pine]),preview=False)
        self.assertEqual([path.split('.')[0] for path,_ in made],['/Game/Zanka/Meshes/DayTrees/SM_fir_tree_01_b'])

    def trees(self, name, lost=0):
        # 東へ 1m で 0.5m 上がる斜面に、広葉樹と針葉樹を 1 本ずつ植える。
        tools = self.root/'Tools'
        tools.mkdir(exist_ok=True)
        shutil.copy(ROOT/'Tools/map_fill.py', tools)
        tree = dict(east=0, north=0, up=340, bearing=0, height_m=10, crown_radius_m=2, variant=0, lean_rad=0)
        folder = self.scene(name, atmosphere=dict(time='dusk'), cameras=[], trees=[dict(tree, species=0), dict(tree, species=1)],
                            world=dict(landscape=dict(size=3, spacing_m=100., column='north', row='east',
                                                      origin_m=dict(east=-100, north=-100, up=290))))
        heights = [32768+6400*(i//3) for i in range(9)]
        (folder/'height_r16.raw').write_bytes(b''.join(v.to_bytes(2, 'little') for v in heights))
        level = name.title().replace('-', '_')
        self.level.get_path_name.return_value = f'/Game/Zanka/Maps/{level}.{level}'

        def mesh(path):
            item = self.asset(path)
            item.get_name.return_value = path.split('/')[-1]
            box = item.get_bounds.return_value.box_extent
            box.x, box.y, box.z = 200., 200., 500.
            return item
        self.assets.load_asset.side_effect = mesh
        self.ue.Vector.side_effect = lambda *v: v
        self.ue.Transform.side_effect = lambda **k: SimpleNamespace(**k)
        planted = []

        def spawn(world, mesh, rows, *rest):
            planted.append((mesh.get_path_name().split('.')[0], rows[0].location))
            actor = Mock()
            actor.get_component_by_class.return_value.get_instance_count.return_value = len(rows)-lost
            return actor
        self.ue.ZankaSceneTools.spawn_instanced_mesh_actor.side_effect = spawn
        self.execute('build_s1.py', map=name, stages=['trees'])
        return planted

    def test_forest_keeps_its_leaves_and_stands_on_the_low_side(self):
        for name in ('kamakura-escape', 'test-map'):
            with self.subTest(name=name):
                # 根張りの半径は 1.0m と 0.35m。低い側の地面から 15cm 埋める。
                self.assertEqual([(path, round(z, 1)) for path, (_, _, z) in self.trees(name)], [
                    ('/Game/Zanka/Meshes/DayTrees/SM_island_tree_01', 34000-50-15),
                    ('/Game/Zanka/Meshes/DayTrees/SM_fir_tree_01_a', 34000-17.5-15)])

    def test_missing_trees_stop_before_saving(self):
        for name in ('kamakura-escape', 'test-map'):
            with self.subTest(name=name), self.assertRaisesRegex(RuntimeError, '木を置けない'):
                self.trees(name, lost=1)
        self.actors.save_current_level.assert_not_called()

    def test_understory_scale_selection_and_clearance(self):
        self.assets.list_assets.side_effect = lambda folder,**kw: [
            folder+'SM_'+folder.rstrip('/').split('/')[-1]+'_'+s for s in ('b','a')]
        plants = [dict(kind='sapling' if i==1 else 'shrub',east=x,north=0,up=0,id=i,bearing=0,height_m=2)
                  for i,x in enumerate((220,5,7,221,15,25,35,45,55))]
        house = dict(house_type='hut',east=15,north=0,bearing=0,scale=dict(east=1,north=1))
        road = dict(xyz_m=[(25,-2,0),(25,2,0)],width_m=2)
        paddy = dict(cell_m=1,groups=[dict(cells_m=[[35,0]])],stubble=[dict(cells_m=[[45,0]])])
        stack = dict(east=55,north=0,up=0,bearing=0,width_m=.76,depth_m=.76,height_m=1.2)
        result = self.dress('valley',dict(understory=plants,straw=[stack]),houses=[house],roads=[road],paddy=paddy)
        self.assertEqual(result['instances']['understory'],3)
        self.assertEqual(result['skipped_understory'],6)
        self.assertEqual([c.kwargs['scale'] for c in self.ue.Transform.call_args_list[-3:]],
                         [(200.,)*3,(1.,)*3,(200.,)*3])
        self.assertEqual(self.assets.list_assets.call_count,3)

    def test_terrace_and_rack_collision(self):
        row = dict(east=1,north=0,up=0,bearing=0,width_m=4,depth_m=1.6,height_m=1.8)
        stone = dict(row,variant=2,tilt_x_rad=.1,tilt_z_rad=0,height_m=.5)
        result = self.dress('valley',dict(terrace=[stone],racks=[row],straw=[row]))
        self.assertEqual(result['blocking'],dict(racks=1,straw=1))
        # 石は、通し版と同じに真ん中の高さを地面へ合わせる。
        self.assertEqual(self.ue.Transform.call_args_list[0].kwargs['location'][2],175.)

    def test_village_things_keep_their_lift_and_size(self):
        row = dict(east=1,north=0,up=0,bearing=0,tilt_x_rad=0,tilt_z_rad=0)
        result = self.dress('valley',dict(props=[dict(row,kind='pot',pivot_up_m=.16,scale=[1.5,1.4,1.2],solid=False),
                                                 dict(row,kind='well',scale=[1,1,1],solid=True)]))
        self.assertEqual((result['instances'],result['blocking']),(dict(props=2),dict(props=1)))
        self.assertEqual([c.args[0].rsplit('_',1)[-1] for c in self.assets.load_asset.call_args_list],['Pot','Well'])
        pot,ring = [c.kwargs for c in self.ue.Transform.call_args_list]
        self.assertEqual((pot['location'],pot['scale']),((0,100,216.),(1.5,1.4,1.2)))
        self.assertEqual(ring['location'][2],200.)

    def test_collision_copy_follows_a_reimported_part(self):
        self.params.write_text(json.dumps(dict(map='valley')))
        part = self.asset('/Game/Zanka/Meshes/Dress/SM_Dress_Rack')
        part.get_name.return_value = 'SM_Dress_Rack'
        assets, tags, prepared = {}, {(part,'DressSHA256'):'first'}, []
        self.assets.does_asset_exist.side_effect = lambda path: path in assets
        self.assets.load_asset.side_effect = assets.get
        self.assets.duplicate_asset.side_effect = lambda _,path: assets.setdefault(path,self.asset(path))
        self.assets.get_metadata_tag.side_effect = lambda obj,tag: tags.get((obj,tag),'')
        self.actors.get_simple_collision_count.return_value = 0
        self.actors.get_convex_collision_count.return_value = 0
        with patch.dict(sys.modules,unreal=self.ue):
            area = runpy.run_path(str(EDITOR/'zk_map.py'))['Map'](self.root)
            used = []
            for stamp in ('first','first','second'):
                tags[part,'DressSHA256'] = stamp
                used.append(area.collision_mesh(part,prepared.append))
        self.assertIs(used[0],used[1])
        # 前の複製は、置き直しが済むまで消さない。
        self.assertIsNot(used[1],used[2])
        self.assertEqual(len(assets),2)
        self.assets.delete_asset.assert_not_called()
        self.assertEqual(prepared,used)
        self.assertEqual(self.assets.duplicate_asset.call_count,2)

    def test_burnt_plot(self):
        plot = dict(east=1,north=2,up=0,bearing=0,width_m=11,depth_m=4.65,slope_x=.1,slope_z=-.2)
        result = self.dress('kamakura-return',dict(burnt=[plot]))
        self.assertEqual(result['instances']['burnt'],1)
        self.assets.load_asset.assert_called_once_with('/Game/Zanka/Meshes/Dress/SM_Dress_Burnt')
        self.assertEqual(self.ue.Transform.call_args.kwargs['scale'],(2.,.5,1.))
        self.assertGreater(self.ue.Rotator.call_args.kwargs['pitch'],0)

    def test_absent_layers_and_unknown_house(self):
        self.scene('test-map', atmosphere=dict(time='noon', sea=None, horizon=None),
                   facilities=[], houses=[{'house_type': 'unknown'}])
        data = self.execute('build_s1.py', map='test-map', stages=['sea', 'temple', 'houses'])
        self.assertEqual(data['done']['houses']['missing'], ['unknown'])
        self.assets.delete_asset.assert_not_called()
        self.assets.load_asset.assert_not_called()
        self.actors.spawn_actor_from_class.assert_not_called()

    def water(self):
        # 序幕の海の式の要るところだけを持つ材質。
        self.ue.MaterialExpressionCustom = Custom
        nodes = {}
        for title, code in (('sea waves', 'waves'), ('sea color', WATER)):
            nodes[title] = node = Custom()
            node.props = dict(description=title, code=code)
            node.get_editor_property.side_effect = node.props.get
            node.set_editor_property.side_effect = node.props.__setitem__
        return nodes

    def test_shared_sea_is_read_only(self):
        self.scene('test-map', atmosphere=dict(time='golden', sea={'level_m': 2.}))
        local, shared = self.water(), self.water()
        self.ue.MaterialEditingLibrary.get_material_expressions.side_effect = [local.values(), shared.values()]
        self.assets.does_asset_exist.side_effect = lambda path: '/MapData/' not in path
        self.execute('build_s1.py', map='test-map', stages=['sea'])
        self.ue.Vector.assert_any_call(0, 0, 200.)
        self.assets.delete_asset.assert_not_called()
        self.ue.AssetToolsHelpers.get_asset_tools.return_value.create_asset.assert_not_called()
        saved, = self.assets.save_loaded_asset.call_args_list
        self.assertTrue(saved.args[0].get_path_name().startswith('/Game/Zanka/MapData/Test_Map/Materials/M_Sea.'))
        self.assertEqual((shared['sea color'].props['code'], local['sea waves'].props['code']), (WATER, 'waves'))
        self.assertNotEqual(local['sea color'].props['code'], WATER)

    def test_lake_and_far_land_save_only_local_assets(self):
        folder = self.scene('test-map', atmosphere=dict(time='noon', sea={'calm': 1},
                            horizon=[dict(kind='range', bearing_deg=35, width_deg=15, height_deg=3)]),
                            sites=[dict(id='spawn', east=0, north=0, up=300)], cameras=[dict(id='walk', bearing=0)],
                            world=dict(landscape=dict(size=3, spacing_m=100., column='north', row='east',
                                                      origin_m=dict(east=-100, north=-100, up=290))))
        (folder / 'height_r16.raw').write_bytes((32768).to_bytes(2, 'little')*9)
        (self.root / 'Tools').mkdir()
        shutil.copy(ROOT / 'Tools/map_fill.py', self.root / 'Tools')
        local, shared = self.water(), self.water()
        self.ue.MaterialEditingLibrary.get_material_expressions.side_effect = [local.values(), shared.values()]
        create_asset = self.ue.AssetToolsHelpers.get_asset_tools.return_value.create_asset
        create_asset.side_effect = lambda name, folder, *_: self.asset(folder + '/' + name)
        self.assets.does_asset_exist.side_effect = lambda path: '/MapData/' not in path
        create = self.ue.GeometryScript_NewAssetUtils.create_new_static_mesh_asset_from_mesh
        create.side_effect = lambda shape, path, options: (self.asset(path), self.ue.GeometryScriptOutcomePins.SUCCESS)
        self.ue.GeometryScript_MeshQueries.get_num_triangle_i_ds.side_effect = lambda shape: [
            len(c.args[1]) for c in self.ue.GeometryScriptSimpleMeshBuffers().set_editor_property.call_args_list
            if c.args[0] == 'triangles'][-1]
        self.execute('build_s1.py', map='test-map', stages=['sea', 'hills'])
        self.assets.delete_asset.assert_not_called()
        folder, meshes = ('/Game/Zanka/MapData/Test_Map/' + k for k in ('Materials/', 'Meshes/'))
        saved = [c.args[0].get_path_name().split('.')[0] for c in self.assets.save_loaded_asset.call_args_list]
        self.assertEqual(saved, [folder + 'M_Lake', meshes + 'SM_Underside', meshes + 'SM_FarLand', folder + 'M_FarLand'])
        self.assertEqual((local['sea waves'].props['code'], shared['sea waves'].props['code']),
                         ('return float4(0.0, 0.0, 0.0, 0.0);', 'waves'))
        self.assets.duplicate_asset.assert_any_call('/Game/Zanka/Materials/M_Sea', saved[0])
        self.ue.Vector.assert_any_call(0, 0, 30000.)  # 山は歩く高さに据える

    def test_shade_is_lifted_only_on_day_maps(self):
        self.assets.does_asset_exist.return_value = True
        post = self.actors.spawn_actor_from_class.return_value.get_editor_property.return_value.set_editor_property
        for name, level, lifted in (('test-map', 'Test_Map', True), ('kamakura-escape', 'Kamakura_Escape', False)):
            with self.subTest(name=name):
                self.scene(name, atmosphere=dict(time='noon' if lifted else 'dusk'))
                self.level.get_path_name.return_value = '/Game/Zanka/Maps/%s.%s' % (level, level)
                post.reset_mock()
                self.execute('build_s1.py', map=name, stages=['sky'])
                keys = [c.args[0] for c in post.call_args_list]
                self.assertIn('auto_exposure_bias', keys)
                self.assertEqual('local_exposure_shadow_contrast_scale' in keys, lifted)
                self.assertEqual('lumen_scene_view_distance' in keys, not lifted)

    def test_sky_reach_is_added_without_touching_the_light(self):
        self.scene('kamakura-escape', atmosphere=dict(time='dusk'))
        post, sun = Mock(), Mock()
        post.get_actor_label.return_value, sun.get_actor_label.return_value = 'Post', 'Sun'
        self.actors.get_all_level_actors.return_value = [sun, post]
        self.level.get_path_name.return_value = '/Game/Zanka/Maps/Kamakura_Escape.Kamakura_Escape'
        data = self.execute('build_s1.py', map='kamakura-escape', stages=['reach'])
        self.assertEqual(data['done'], dict(reach=800.))
        calls = post.get_editor_property.return_value.set_editor_property.call_args_list
        self.assertEqual({c.args[0]: c.args[1] for c in calls}, dict(
            override_lumen_scene_view_distance=True, lumen_scene_view_distance=80000.,
            override_lumen_max_trace_distance=True, lumen_max_trace_distance=80000.))
        sun.set_editor_property.assert_not_called()
        self.actors.spawn_actor_from_class.assert_not_called()
        self.actors.destroy_actor.assert_not_called()

    def test_missing_asset_stops_before_saving(self):
        self.scene('test-map', atmosphere=dict(time='noon'), facilities=[], houses=[
            dict(house_type='koya', scale=dict(east=1, north=1, up=1), east=0, north=0, up=0, bearing=0)])
        self.assets.load_asset.side_effect = lambda path: None
        with self.assertRaisesRegex(RuntimeError, 'SM_House_Koya_A'):
            self.execute('build_s1.py', map='test-map', stages=['houses'])
        self.actors.save_current_level.assert_not_called()

    def test_landscape_scale_height_and_samples(self):
        self.scene('test-map', atmosphere=dict(time='morning'), surface_classes=[],
                   world=dict(landscape=dict(size=5, spacing_east_m=2, spacing_north_m=1,
                                             origin_m=dict(east=10, north=-3, up=100))),
                   sites=[dict(id='spawn', east=12, north=-1, up=110)],
                   places=[dict(id='field', east=14, north=0, up=103)])
        builder = self.ue.ZankaLandscapeBuilder
        land = Mock()
        land.get_actor_label.return_value = 'Landscape_Test_Map'
        level = self.actors.get_all_level_actors.return_value
        builder.import_landscape.side_effect = lambda *args: level.append(land) or (land, '')
        builder.rebuild_grass_maps.return_value = (7744, .2)
        builder.sample_height_cm.side_effect = [11000., 10300.]
        self.ue.Vector.side_effect = lambda *args: args
        data = self.execute('build_s1.py', map='test-map', stages=['landscape'])
        args = builder.import_landscape.call_args.args
        self.assertEqual(args[2:5], (5, (-300., 1000., 10000.), (100., 200., 100.)))
        self.assertEqual(args[6].get_path_name().split('.')[0], '/Game/Zanka/MapData/Test_Map/Materials/MI_Landscape')
        land.set_actor_label.assert_called_once_with('Landscape_Test_Map')
        self.assertEqual(set(data['done']['landscape']['heights']), {'spawn', 'place:field'})
        builder.rebuild_grass_maps.assert_called_once_with(land)

    def test_grass_heights_must_match_the_ground(self):
        self.scene('test-map', atmosphere=dict(time='noon'))
        land = Mock()
        land.get_actor_label.return_value = 'Landscape_Test_Map'
        self.actors.get_all_level_actors.return_value = [land]
        rebuild = self.ue.ZankaLandscapeBuilder.rebuild_grass_maps
        for found, ok in (((7744, .2), True), ((7744, 87.), False), ((0, 0.), False), (None, False)):
            rebuild.return_value = found
            with self.subTest(found=found):
                if ok:
                    data = self.execute('build_s1.py', map='test-map', stages=['grass'])
                    self.assertEqual(data['done']['grass'], dict(checked=7744, worst_cm=.2))
                else:
                    with self.assertRaisesRegex(RuntimeError, '草の高さ'):
                        self.execute('build_s1.py', map='test-map', stages=['grass'])
        # 地形をまだ作っていない地図（空の段だけを流した時など）では、見る物が無い。止めずに記録へ書く。
        self.actors.get_all_level_actors.return_value = []
        rebuild.reset_mock()
        data = self.execute('build_s1.py', map='test-map', stages=['grass'])
        self.assertIn('地形がまだ無い', data['done']['grass'])
        rebuild.assert_not_called()

    def test_existing_parent_only_updates_instance(self):
        self.scene('test-map', world=dict(landscape=dict(size=3, spacing_east_m=4, spacing_north_m=6,
                                                        origin_m=dict(east=2, north=-5, up=40))))
        data = self.execute('build_landscape_material.py', map='test-map')
        self.assertFalse(data['rebuilt_parent'])
        mel = self.ue.MaterialEditingLibrary
        mel.recompile_material.assert_not_called()
        mel.delete_material_expression.assert_not_called()
        self.assertEqual({a.args[1]: a.args[2] for a in mel.set_material_instance_scalar_parameter_value.call_args_list},
                         dict(OriginNorthCm=-500., OriginEastCm=200., SizeNorthCm=1200., SizeEastCm=800.))
        self.assertEqual(data['material'], '/Game/Zanka/MapData/Test_Map/Materials/MI_Landscape')
        self.assertEqual(data['parent'], '/Game/Zanka/Materials/M_Landscape_ZankaMap')

    def test_cliff_colour_follows_the_map(self):
        land = dict(world=dict(landscape=dict(size=3, spacing_m=2., origin_m=dict(east=0, north=0))))
        paint = self.ue.MaterialEditingLibrary.set_material_instance_vector_parameter_value
        self.scene('test-map', **land)
        self.execute('build_landscape_material.py', map='test-map')
        color = paint.call_args.args[2]
        self.assertEqual((paint.call_args.args[1], color.r, color.g, color.b), ('RockTint', .85, .85, .9))
        self.scene('test-map', looks=dict(rock='#6e5c34'), **land)
        self.execute('build_landscape_material.py', map='test-map')
        color = paint.call_args.args[2]
        # 岩の絵の平均（線形）に掛けると、渡した色になる。
        painted = [a * b for a, b in zip((color.r, color.g, color.b), (.121, .061, .032))]
        for got, want in zip(painted, (.1559, .1070, .0343)):
            self.assertAlmostEqual(got, want, places=3)
        self.ue.MaterialEditingLibrary.get_material_instance_vector_parameter_value.side_effect = \
            lambda mi, key: SimpleNamespace(r=.85, g=.85, b=.9)
        with self.assertRaisesRegex(RuntimeError, '崖の色'):
            self.execute('build_landscape_material.py', map='test-map')

    def test_ground_picture_is_imported_again_only_when_it_changed(self):
        folder = self.scene('test-map', world=dict(landscape=dict(size=3, spacing_m=2., origin_m=dict(east=0, north=0))))
        (folder / 'ground_color.png').write_bytes(b'new')
        path = '/Game/Zanka/MapData/Test_Map/Textures/T_GroundColor'
        self.ue.AssetImportTask.return_value.get_editor_property.return_value = [path + '.T_GroundColor']
        run = self.ue.AssetToolsHelpers.get_asset_tools.return_value.import_asset_tasks
        stamp = hashlib.sha256(b'new').hexdigest()
        for known, count in ((stamp, 0), ('', 1)):
            self.assets.get_metadata_tag.return_value = known
            self.execute('build_landscape_material.py', map='test-map')
            self.assertEqual(run.call_count, count)
        self.assertEqual(self.assets.set_metadata_tag.call_args.args[1:], ('zk_sha256', stamp))

    def test_new_parent_has_typed_textures_and_rebuild_is_explicit(self):
        self.scene('test-map', world=dict(landscape=dict(size=3, spacing_m=2., origin_m=dict(east=0, north=0))))
        mel = self.ue.MaterialEditingLibrary
        expressions = []

        def create(material, cls, x, y):
            expr = Mock()
            expressions.append((cls, expr))
            return expr

        mel.create_material_expression.side_effect = create
        mel.get_material_expressions.return_value = []
        mel.get_num_material_expressions.return_value = 0
        self.assets.does_asset_exist.side_effect = lambda path: not path.endswith('M_Landscape_ZankaMap')
        data = self.execute('build_landscape_material.py', map='test-map')
        self.assertTrue(data['rebuilt_parent'])
        sample_classes = (self.ue.MaterialExpressionTextureSample, self.ue.MaterialExpressionTextureSampleParameter2D)
        samples = [expr for cls, expr in expressions if cls in sample_classes]
        self.assertTrue(samples)
        for sample in samples:
            props = dict(c.args for c in sample.set_editor_property.call_args_list)
            self.assertIn('sampler_type', props)
            self.assertIsNotNone(props['texture'])
        self.assets.does_asset_exist.side_effect = None
        self.assets.does_asset_exist.return_value = True
        data = self.execute('build_landscape_material.py', map='test-map', rebuild_parent=True)
        self.assertTrue(data['rebuilt_parent'])
        # 崖の色を受け取れない古い親は、言われなくても作り直す。
        self.assertFalse(self.execute('build_landscape_material.py', map='test-map')['rebuilt_parent'])
        mel.get_vector_parameter_names.return_value = ['OtherTint']
        self.assertTrue(self.execute('build_landscape_material.py', map='test-map')['rebuilt_parent'])
        self.assertEqual(mel.recompile_material.call_count, 3)

    def test_bad_parent_does_not_save_wrong_dimensions(self):
        self.scene('test-map', world=dict(landscape=dict(size=3, spacing_m=2., origin_m=dict(east=0, north=0))))
        self.ue.MaterialEditingLibrary.get_material_instance_scalar_parameter_value.side_effect = lambda mi, key: 0.
        with self.assertRaisesRegex(RuntimeError, 'SizeNorthCm'):
            self.execute('build_landscape_material.py', map='test-map')
        self.assets.save_loaded_asset.assert_not_called()

    def test_start_samples_current_terrain(self):
        self.scene('test-map', sites=[dict(id='spawn', east=1, north=2, up=3)], cameras=[dict(id='walk', bearing=9)])
        land = Mock(tags=[])
        land.get_class.return_value.get_name.return_value = 'Landscape'
        self.actors.get_all_level_actors.return_value = [land]
        self.ue.ZankaLandscapeBuilder.sample_height_cm.return_value = 540.
        data = self.execute('setup_play_level.py', map='test-map')
        self.assertEqual(data['player_start'], dict(x=200., y=100., z=660., yaw=9.))
        self.level.get_world_settings.return_value.set_editor_property.assert_called_with('default_game_mode', self.ue.ZankaGameMode)

    def test_existing_house_collision_is_not_rebuilt(self):
        self.scene('test-map', sites=[dict(id='spawn', east=0, north=0)], trees=[], roads=[], route=[])
        house = Mock(tags=['Zanka:houses'])
        comp = house.get_component_by_class.return_value
        comp.static_mesh.get_name.return_value = 'House'
        comp.get_instance_count.return_value = 1
        self.actors.get_all_level_actors.return_value = [house]
        self.actors.get_simple_collision_count.return_value = 1
        data = self.execute('build_collision.py', map='test-map')
        self.assertEqual(data['houses']['instances'], 1)
        self.assertEqual(data['trunks']['instances'], 0)
        self.actors.remove_collisions.assert_not_called()
        self.assets.save_loaded_asset.assert_not_called()
        comp.set_collision_profile_name.assert_called_once_with('BlockAll')

    def test_explicit_level_and_current_level_probe(self):
        self.ue.EditorLevelLibrary.get_all_level_actors.return_value = []
        self.execute('probe_tags.py')
        self.actors.load_level.assert_not_called()
        target = '/Game/Zanka/Maps/Test_Map'
        loaded = self.execute('load_level.py', level=target)
        self.assertEqual(loaded['level'], target)
        self.actors.load_level.assert_called_once_with(target)
        self.execute('probe_tags.py', map='test-map')
        self.actors.save_current_level.assert_not_called()

    def test_no_rivers_or_dress_imports_no_shared_assets(self):
        tools = self.root/'Tools'
        tools.mkdir()
        shutil.copy(ROOT/'Tools/map_fill.py', tools)
        scene = self.scene('test-map', rivers=[], works={})/'scene.json'
        local = self.root/'Assets/Procedural/Maps/test-map'
        local.mkdir(parents=True)
        meta = dict(models=[], scene=hashlib.sha256(scene.read_bytes()).hexdigest())
        (local/'models.json').write_text(json.dumps(meta))
        self.assertEqual(self.execute('import_fill.py',map='test-map')['meshes_cm'],{})
        self.assertEqual(self.execute('import_dress.py',map='test-map')['meshes'],{})
        self.assets.load_asset.assert_not_called()
        self.assets.save_loaded_asset.assert_not_called()
        self.ue.AssetToolsHelpers.get_asset_tools.return_value.create_asset.assert_not_called()

    def test_fx_empty_and_hearth_only(self):
        self.ue.PointLight = type('PointLight',(),{})
        self.ue.MaterialInstanceConstant = Mock
        self.ue.LinearColor.side_effect = lambda r,g,b,a: Mock(r=r,g=g)
        self.ue.ZankaLandscapeBuilder.sample_height_cm.return_value = 100.
        self.assets.does_asset_exist.return_value = False
        land = Mock(tags=[])
        land.get_actor_label.return_value = 'Landscape_Test_Map'
        old = Mock(tags=['Zanka:fx'])
        old.get_actor_label.return_value = 'Hearth_0'
        self.actors.get_all_level_actors.return_value = [land,old]
        self.scene('test-map',atmosphere=dict(fires=None))
        result = self.execute('build_fx.py',map='test-map')
        self.assertEqual(result['placed'],[])
        self.actors.destroy_actor.assert_called_once_with(old)
        self.assets.load_asset.assert_not_called()
        self.actors.spawn_actor_from_class.assert_not_called()
        smoke = dict(east=1,north=3,up=10,pivot_up_m=15,scale=1)
        self.scene('test-map',atmosphere=dict(time='noon'),dressing=dict(hearth_smoke=[smoke]))
        result = self.execute('build_fx.py',map='test-map',cull_scale=.5)
        self.assertEqual((result['hearth_smoke'],result['fires'],result['flame_particles']),(1,0,0))
        self.assertEqual(self.actors.spawn_actor_from_class.call_args.args[0],self.ue.StaticMeshActor)
        self.assertEqual(self.actors.spawn_actor_from_class.call_count,1)
        self.ue.Vector.assert_any_call(300.,100.,600.)
        mesh = self.actors.spawn_actor_from_class.return_value.static_mesh_component
        mesh.set_cull_distance.assert_called_once_with(9000.)
        create = self.ue.AssetToolsHelpers.get_asset_tools.return_value.create_asset
        self.assertEqual(create.call_args.args[:2],('MI_Hearth_0','/Game/Zanka/MapData/Test_Map/Materials/FX'))
        self.assertEqual([a.args[0].split('/')[-1] for a in self.assets.load_asset.call_args_list],
                         ['SM_SmokeHull','M_Smoke'])

    def fill(self, name, *stages, **scene):
        tools = self.root/'Tools'
        tools.mkdir(exist_ok=True)
        shutil.copy(ROOT/'Tools/map_fill.py',tools)
        kit = self.root/'Assets/Authored/kit'
        kit.mkdir(parents=True,exist_ok=True)
        (kit/'kit_manifest.json').write_text('{"models":[]}')
        folder = self.scene(name,**dict(dict(route=[],sites=[dict(id='spawn',east=0,north=0)],
            world=dict(id=name,landscape=dict(size=2,spacing_m=1,column='north',row='east',
                                              origin_m=dict(east=0,north=0))),
            atmosphere=dict(time='noon',sea=None),works={},facilities=[],rivers=[]),**scene))
        (folder/'height_r16.raw').write_bytes(bytes(8))
        self.actors.get_all_level_actors.return_value = [Mock(tags=['Zanka:houses'])]
        self.ue.ScopedEditorTransaction.side_effect = lambda name:contextlib.nullcontext()
        return self.execute('build_fill.py',map=name,**(dict(stages=list(stages)) if stages else {}))

    def test_morning_mist_hides_no_more_than_the_web_version(self):
        fog = self.actors.spawn_actor_from_class.return_value.get_component_by_class.return_value
        row = dict(east=0,north=0,up=0,lift_m=2,height_m=6,strength=1.)
        def hidden(radius, z):
            # UE 5.9 の局所霧と同じ計算で、中心から z(m) 上を水平に横切る光線が、後ろをどれだけ隠すか。
            across,upward,falloff = [getattr(fog,'set_'+key).call_args.args[0]
                                     for key in ('radial_fog_extinction','height_fog_extinction','height_fog_falloff')]
            half = math.sqrt(1-(z/radius)**2)
            side = 1-math.exp(-across*half**3)
            layer = 1-math.exp(-2*half*upward*math.exp(-max(falloff,1)*.01*z/radius))
            return 1-(1-side*layer)**radius
        for time,extra,share in (('morning',{},.36),('golden',{},.12),('golden',dict(gain=1),.36)):
            for radius in (15,150):
                self.fill('test-map','wisps',wisps=[dict(row,radius_m=radius,**extra)],
                          atmosphere=dict(time=time,sea=None))
                self.assertAlmostEqual(hidden(radius,0),share,delta=.02)
                # 球ではなく、もやの厚さの平らな層。
                self.assertLess(hidden(radius,row['height_m']),.25*share)
        # 朝の色は、赤みより青みが強い。
        self.assertGreater(self.ue.LinearColor.call_args.args[2],self.ue.LinearColor.call_args.args[0])

    def test_fill_zero_lights_preserves_houses(self):
        result = self.fill('test-map',lights=dict(houses=[dict(house_id=3)]))
        self.assertEqual([result[k] for k in ('lamps','river','moorings','facilities')],[0]*4)
        self.actors.destroy_actor.assert_not_called()
        self.assets.save_loaded_asset.assert_not_called()


if __name__ == '__main__':
    unittest.main()
