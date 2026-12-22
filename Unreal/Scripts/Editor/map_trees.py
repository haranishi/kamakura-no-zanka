"""昼の地図の木。序幕の木を写し、遠くの葉の残し方だけを変える。

序幕の木は、遠くで葉の面を間引いてから粒に置き換える。夕闇では目立たないが、昼は 100m 先の村の木が枯れ木に見える。
面積を保つ作りは、地上の目線で 2ms ほど重い（2026-12-22・諏訪・1080p・なめらかの段で 16.5→18.5ms）。
"""
import math

import unreal as u

DEST = '/Game/Zanka/Meshes/DayTrees/'
# 木の高さを 1 としたときの根張りの半径（2026-12-22 に形から測った値）
ROOTS = dict(SM_island_tree_01=.10, SM_island_tree_02=.12, SM_tree_small_02=.02,
             SM_fir_tree_01_a=.035, SM_fir_tree_01_b=.05, SM_fir_tree_01_c=.047)


def footing(ground, e, n, radius):
    """根張りの範囲でいちばん低い地面。中心の高さで植えると、斜面の下側で根が宙に浮く。"""
    return min(ground(e+radius*math.sin(k*math.pi/4), n+radius*math.cos(k*math.pi/4)) for k in range(8))


def day_tree(path):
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
