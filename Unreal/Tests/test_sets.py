import json
import math
from pathlib import Path
import re
import runpy
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
EDITOR = ROOT/'Scripts/Editor'
build = runpy.run_path(str(EDITOR/'build_sets.py'))
ingest = runpy.run_path(str(EDITOR/'import_sets.py'))
sys.path.insert(0,str(ROOT/'Tools'))
try:
    rotation = runpy.run_path(str(ROOT/'Tools/map_dress.py'))['prop_rotation']
finally:
    sys.path.pop(0)


class Sets(unittest.TestCase):
    def test_axes(self):
        p = build['local_to_world']((4,7,10),90,(3,2,1))
        for a,b in zip(p,(6,4,11)):
            self.assertAlmostEqual(a,b)

    def test_board_table_matches_the_materials(self):
        # 板の位置は JS の側で決めるので、部材と材質の対応がずれると継ぎ目が巻き付く。
        text = (ROOT/'Studio/sets-mesh.mjs').read_text()
        wood = dict(re.findall(r"(\w+):'(\w+)'",text.split('WOOD = {')[1].split('}')[0]))
        tile = {k:float(v) for k,v in re.findall(r'(\w+): \{upright.*?tile:([\d.]+)\}',text)}
        own = {'vermilion':'Fill/MI_Vermilion','woodChar':'Fill/MI_Burnt'}
        for role,board in wood.items():
            self.assertEqual(ingest['SLOTS'][role],own.get(role,'Kit/MI_Kit_'+board),role)
        kit = (EDITOR/'import_kit.py').read_text()
        self.assertEqual({k:float(re.search(r"'%s': \('\w+', ([\d.]+)\)" % k,kit)[1]) for k in tile},tile)

    def test_fence(self):
        blocks = list(build['wall_blocks']([(0,0),(6,0),(6,3)],2,lambda e,n:e/10))
        self.assertEqual(len(blocks),3)
        self.assertEqual([b[1] for b in blocks],[90,90,0])
        self.assertGreater(blocks[0][2][2],2.3)
        self.assertEqual(blocks[-1][0][:2],(6,1.5))

    def test_plan(self):
        data = dict(items=[dict(name='gate',kind='gate',bearing=90,origin=[4,7,10],parts=[1],
                   blocks=[dict(p=[-2,0],size=[.3,.3,3],bearing=0),dict(p=[2,0],size=[.3,.3,3],bearing=0)],
                   logs=[],bales=[])],walls=[],paddy=[dict(name='lake',origin=[0,1,3],points=[[2,1]])])
        scene = dict(sets=dict(items=[dict(kind='gate',east=4,north=7,bearing=90)],walls=[]),
                     paddy=dict(depth_m=.07))
        batches,fires = build['plan'](data,scene,lambda e,n:12 if n>3 else 2.95,rotation)
        self.assertFalse(fires)
        self.assertEqual(batches['items','gate'][0],((4,7,12),180,(1,1,1),0.,0.))
        self.assertEqual([r[0][1] for r in batches['blocks','Cube']],[9,5])
        self.assertEqual(batches['rice','SM_Rice_0'][0][0],(2,2,2.95-.005))
        self.assertEqual(batches['paddy','lake'][0][0],(0,1,3))
        self.assertEqual(build['DISTANCE'],dict(logs=25000,bales=25000,rice=6000))
        self.assertEqual([build['reach']('rice',n) for n in ('SM_Rice_0','SM_RiceRipe_0','SM_Stubble_0')],[6000,40000,6000])
        self.assertEqual(build['reach']('items','SM_Set_0_gate'),0)

    def test_dry_paddy(self):
        field = dict(origin=[0,0,3],parts=[],points=[[0,i] for i in range(6)])
        data = dict(items=[],walls=[],paddy=[dict(field,crop=k) for k in ('RiceRipe','Stubble')])
        batches,_ = build['plan'](data,dict(sets=data),lambda e,n:3,rotation)
        self.assertEqual(set(batches),{('rice',f'SM_{k}_{i}') for k,n in [('RiceRipe',3),('Stubble',2)]
                                       for i in range(n)})
        self.assertEqual(sum(map(len,batches.values())),12)

    def test_maps_if_present(self):
        files = list((ROOT/'Generated').glob('*/sets_mesh.json'))
        if not files:
            self.skipTest('書き出しなし')
        for path in files:
            with self.subTest(path.parent.name):
                scene = json.loads((path.parent/'scene.json').read_text())
                data = json.loads(path.read_text())
                batches,fires = build['plan'](data,scene,lambda x,y:2,rotation)
                self.assertEqual(len(fires),sum(t['kind']=='campfire' for t in data['items']))
                for stage in ('bales','logs'):
                    self.assertEqual(sum(len(b) for (s,_),b in batches.items() if s==stage),
                        sum(len(r[stage]) for r in data['items']+data['walls']))
                for (stage,name),rows in batches.items():
                    for p,yaw,size,pitch,roll in rows:
                        self.assertTrue(all(map(math.isfinite,(*p,yaw,*size,pitch,roll))))
                        self.assertGreater(min(size),0)
                        if stage in ('items','walls'):
                            self.assertEqual((pitch,roll),(0.,0.))
                folder = ROOT/'Assets/Procedural/Maps'/path.parent.name/'Sets'
                if (folder/'models.json').exists():
                    meta = json.loads((folder/'models.json').read_text())
                    self.assertEqual({r['name'] for r in meta['models'] if not r['common']},
                        {k for s,k in batches if s in ('items','walls','paddy')})
                    if path.parent.name=='valley':
                        self.assertFalse(any(stage=='paddy' for stage,_ in batches))
                        for crop,n,low,high,limit in [('RiceRipe',3,.85,.95,250),('Stubble',2,.109,.111,60)]:
                            for i in range(n):
                                name = f'SM_{crop}_{i}'
                                row, = [r for r in meta['models'] if r['name']==name]
                                self.assertTrue(row['common'] and batches['rice',name])
                                self.assertTrue(low<=row['dimensions'][2]<=high)
                                self.assertLessEqual(row['triangles'],limit)
                    for row in meta['models']:
                        self.assertFalse([k for k in row['slots'] if not ingest['special'](k) and k not in ingest['SLOTS']])
                        self.assertGreater(row['triangles'],0)
                        base = ROOT/'Assets/Procedural/Sets' if row['common'] else folder
                        self.assertGreater((base/(row['name']+'.fbx')).stat().st_size,1000)


if __name__=='__main__':
    unittest.main()
