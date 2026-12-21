"""Landscape Grass の種類（LGT_Grass・LGT_Forest）を作る。地形の材質が層の重みに応じて草や羊歯を撒く。
Poly Haven（CC0）の grass_medium_01/02・fern_02・shrub_04 を使う。何度でも作り直せる。
草はカード状なので Nanite を切る（遠くで消えるため）。
注意: 歩く視点の草は build_plants.py の HISM 散布で、そちらは Nanite を入れる（Nanite のほうが速い）。この Landscape Grass は静止画の補助で、
同じメッシュを共有するので、これを流したあとは build_plants.py を流し直して Nanite を入れ直すこと。"""
import json
import os
import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
_pp = os.path.join(PROJ, 'Evidence', 'params.json')
PARAMS = json.load(open(_pp, encoding='utf-8')) if os.path.exists(_pp) else {}
eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
sms = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
notes = []
DEST = '/Game/Zanka/Landscape'
K = PARAMS.get('density_k', 1.0)


def setp(obj, name, value):
    try:
        obj.set_editor_property(name, value)
    except Exception as e:  # noqa
        notes.append('setp失敗 %s: %s' % (name, str(e)[:100]))


def no_nanite(mesh):
    try:
        ns = mesh.get_editor_property('nanite_settings')
        if ns.get_editor_property('enabled'):
            ns.set_editor_property('enabled', False)
            sms.set_nanite_settings(mesh, ns, True)
    except Exception as e:  # noqa
        notes.append('Nanite を切れない: %s' % str(e)[:80])


def make(name, varieties):
    path = '%s/%s' % (DEST, name)
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    a = atools.create_asset(name, DEST, unreal.LandscapeGrassType, unreal.LandscapeGrassTypeFactory())
    vs = []
    for v in varieties:
        mesh = eal.load_asset(v['mesh'])
        if mesh is None:
            notes.append('メッシュ無し ' + v['mesh'])
            continue
        no_nanite(mesh)
        gv = unreal.GrassVariety()
        setp(gv, 'grass_mesh', mesh)
        setp(gv, 'grass_density', unreal.PerPlatformFloat(default=v['density'] * K))
        setp(gv, 'start_cull_distance', unreal.PerPlatformInt(default=int(v.get('start', 2500))))
        setp(gv, 'end_cull_distance', unreal.PerPlatformInt(default=int(v.get('end', 6500))))
        setp(gv, 'scaling', unreal.GrassScaling.UNIFORM)
        setp(gv, 'scale_x', unreal.FloatInterval(min=v.get('smin', 0.8), max=v.get('smax', 1.5)))
        setp(gv, 'random_rotation', True)
        setp(gv, 'align_to_surface', v.get('align', True))
        setp(gv, 'use_grid', True)
        setp(gv, 'placement_jitter', 1.0)
        setp(gv, 'cast_dynamic_shadow', v.get('shadow', False))
        setp(gv, 'receives_decals', False)
        vs.append(gv)
    setp(a, 'grass_varieties', vs)
    eal.save_loaded_asset(a)
    return a, len(vs)


PH = '/Game/Zanka/Meshes/PH'
S = 100.0  # 分割して取り込んだ草のメッシュは 1/100 の大きさなので、撒くときに戻す


def sp(mid, letter):
    return '%s/%s_split/SM_%s_%s' % (PH, mid, mid, letter)


g, n1 = make('LGT_Grass', [
    {'mesh': sp('grass_medium_01', 'b'), 'density': 110, 'smin': 1.6 * S, 'smax': 2.8 * S},
    {'mesh': sp('grass_medium_01', 'e'), 'density': 110, 'smin': 1.5 * S, 'smax': 2.6 * S},
    {'mesh': sp('grass_medium_01', 'j'), 'density': 90, 'smin': 1.4 * S, 'smax': 2.4 * S},
    {'mesh': sp('grass_medium_02', 'd'), 'density': 80, 'smin': 1.0 * S, 'smax': 1.8 * S},
    {'mesh': sp('grass_medium_02', 'e'), 'density': 60, 'smin': 0.9 * S, 'smax': 1.6 * S},
    {'mesh': sp('fern_02', 'a'), 'density': 6, 'smin': 0.9 * S, 'smax': 1.5 * S, 'end': 5000},
])
f, n2 = make('LGT_Forest', [
    {'mesh': sp('fern_02', 'b'), 'density': 9, 'smin': 0.9 * S, 'smax': 1.5 * S, 'end': 6000},
    {'mesh': sp('fern_02', 'c'), 'density': 9, 'smin': 0.9 * S, 'smax': 1.5 * S, 'end': 6000},
    {'mesh': sp('grass_medium_02', 'c'), 'density': 70, 'smin': 1.0 * S, 'smax': 1.8 * S},
    {'mesh': sp('grass_medium_01', 'e'), 'density': 50, 'smin': 1.4 * S, 'smax': 2.4 * S},
    {'mesh': sp('shrub_04', 'a'), 'density': 5, 'smin': 1.2 * S, 'smax': 2.2 * S, 'end': 9000, 'shadow': True},
    {'mesh': sp('shrub_04', 'b'), 'density': 5, 'smin': 1.2 * S, 'smax': 2.2 * S, 'end': 9000, 'shadow': True},
])
RESULT = {'varieties': [n1, n2], 'notes': notes}
