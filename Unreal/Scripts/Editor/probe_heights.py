"""指定した (東, 北) の地面の高さ(m)を返す。params: {"points": [[east, north], ...]}"""
import json, os, unreal
P = json.load(open(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'), encoding='utf-8'))
land = None
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    if isinstance(a, unreal.Landscape):
        land = a
        break
RESULT = {}
for e, n in P['points']:
    RESULT['%s,%s' % (e, n)] = round(unreal.ZankaLandscapeBuilder.sample_height_cm(land, n * 100.0, e * 100.0) / 100.0, 2)
