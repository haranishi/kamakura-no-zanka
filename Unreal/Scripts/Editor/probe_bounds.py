import json, os, unreal
eal = unreal.EditorAssetLibrary
P = json.load(open(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'), encoding='utf-8'))
out = {}
for p in P['paths']:
    m = eal.load_asset(p)
    if m is None:
        out[p] = None
        continue
    b = m.get_bounds()
    out[p.split('/')[-1]] = {'size_cm': [round(b.box_extent.x * 2, 1), round(b.box_extent.y * 2, 1), round(b.box_extent.z * 2, 1)],
                             'origin': [round(b.origin.x, 1), round(b.origin.y, 1), round(b.origin.z, 1)]}
RESULT = out
