"""地図の木。取り込んだ木を写し、遠くの葉の残し方だけを変える。

取り込んだままだと、遠くで葉の面を間引いてから粒に置き換えるので、100m 先の木が枯れ木に見える。
面積を保つと、林の中では描き込みが重くなる（2026-12-22・諏訪・1080p・標準の段で 9ms）。その分は画質の段の側で埋め合わせている（ZankaQuality.cpp）。
"""
import math
from pathlib import Path
import runpy

import unreal as u

linear = runpy.run_path(str(Path(__file__).with_name('map_looks.py')))['linear']

DEST = '/Game/Zanka/Meshes/DayTrees/'
# 木の高さを 1 としたときの根張りの半径（2026-12-22 に形から測った値）
ROOTS = dict(SM_island_tree_01=.10, SM_island_tree_02=.12, SM_tree_small_02=.02,
             SM_fir_tree_01_a=.035, SM_fir_tree_01_b=.05, SM_fir_tree_01_c=.047)


def footing(ground, e, n, radius):
    """根張りの範囲でいちばん低い地面。中心の高さで植えると、斜面の下側で根が宙に浮く。"""
    return min(ground(e+radius*math.sin(k*math.pi/4), n+radius*math.cos(k*math.pi/4)) for k in range(8))


def leafy_tree(path):
    lib = u.EditorAssetLibrary
    copy = DEST + path.rsplit('/', 1)[1]
    mesh = lib.load_asset(copy) if lib.does_asset_exist(copy) else lib.duplicate_asset(path, copy)
    if not mesh or mesh.get_path_name().split('.')[0] != copy:
        raise RuntimeError('木を複製できません: ' + copy)
    settings, area = mesh.get_editor_property('nanite_settings'), u.NaniteShapePreservation.PRESERVE_AREA
    if settings.get_editor_property('shape_preservation') != area:
        settings.set_editor_property('shape_preservation', area)
        u.get_editor_subsystem(u.StaticMeshEditorSubsystem).set_nanite_settings(mesh, settings, True)
        if not lib.save_loaded_asset(mesh, only_if_is_dirty=False):
            raise RuntimeError('木を保存できません: ' + copy)
    return mesh


# 葉の絵の平均の色（線形の値。2026-12-22 に切り抜きの内側で測った）
GREEN = dict(island_tree_01=(.129, .147, .029), island_tree_02=(.129, .147, .029), tree_small_02=(.231, .279, .131))


def autumn(mesh, leaf):
    """葉の材質だけを、紅葉の色（#rrggbb）に染めた写しへ替える。{番号: 材質} を返す。"""
    lib, mel = u.EditorAssetLibrary, u.MaterialEditingLibrary
    green = GREEN[mesh.get_name()[3:]]
    dyed = {}
    for slot, row in enumerate(mesh.get_editor_property('static_materials')):
        source = row.get_editor_property('material_interface')
        if source.get_base_material().get_name() not in ('M_PH_Foliage', 'M_PH_FoliageT'):
            continue  # 幹と枝
        path = '/Game/Zanka/Materials/Autumn/%s_%s' % (source.get_name(), leaf[1:])
        copy = lib.load_asset(path) if lib.does_asset_exist(path) else lib.duplicate_asset(source.get_path_name().split('.')[0], path)
        copy.set_editor_property('parent', lib.load_asset('/Game/Zanka/Materials/M_PH_FoliageT'))
        for key, value in (('Tint', [a/b for a, b in zip(linear(leaf), green)]), ('InstanceVariation', (.14, .16, .10))):
            mel.set_material_instance_vector_parameter_value(copy, key, u.LinearColor(*value, 1.))
        mel.set_material_instance_scalar_parameter_value(copy, 'Brightness', 1.)
        mel.update_material_instance(copy)
        if not lib.save_loaded_asset(copy, only_if_is_dirty=False):
            raise RuntimeError('葉の材質を保存できません: ' + path)
        dyed[slot] = copy
    if not dyed:
        raise RuntimeError('葉の材質が見つかりません: ' + mesh.get_name())
    return dyed
