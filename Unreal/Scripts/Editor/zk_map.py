"""UE と外の道具で、同じ地図と書き出しを選ぶ。"""
import hashlib
import json
import math
import os
from pathlib import Path
import re

PROLOGUE = 'kamakura-escape'
BASE = '/Game/Zanka'


def level_name(map_id):
    if not isinstance(map_id, str) or not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', map_id):
        raise ValueError('地図名には小文字の英数字と区切りのハイフンだけを使えます')
    return '_'.join(part.capitalize() for part in map_id.split('-'))


def command_map(root, args):
    # 外部計算には、別の段が書き換えている params.json を使わない。
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--map', default=PROLOGUE)
    return Map(root, map_id=parser.parse_known_args(args)[0].map)


class Map:
    def __init__(self, root, *, map_id=None):
        self.root = Path(root)
        path = self.root / 'Evidence/params.json'
        self.params = ({'map': map_id} if map_id is not None else
                       json.loads(path.read_text(encoding='utf-8')) if path.is_file() else {})
        self.selected = 'map' in self.params or 'ZK_MAP' in os.environ
        self.id = self.params.get('map', os.environ.get('ZK_MAP', PROLOGUE))
        self.name = level_name(self.id)
        self.prologue = self.id == PROLOGUE
        self.generated = self.root / 'Generated' / self.id
        self.level = BASE + '/Maps/' + self.name
        self.data = BASE if self.prologue else BASE + '/MapData/' + self.name
        self.landscape_label = 'Landscape_Kamakura' if self.prologue else 'Landscape_' + self.name
        self.landscape_material = self.data + '/Materials/' + ('M_Landscape_Zanka' if self.prologue else 'MI_Landscape')
        self.ground_color = self.data + '/Textures/' + ('T_Zanka_GroundColor' if self.prologue else 'T_GroundColor')
        self.cull_scale = float(self.params.get('cull_scale', 1.))
        if not math.isfinite(self.cull_scale) or self.cull_scale <= 0:
            raise ValueError('cull_scale は正の数にしてください')

    def procedural(self, category=''):
        base = self.root / 'Assets/Procedural'
        return base / category if self.prologue else base / 'Maps' / self.id

    def meshes(self, category):
        return BASE + '/Meshes/' + category + '/' if self.prologue else self.data + '/Meshes/'

    def scatter_file(self, layer):
        suffix = '' if self.prologue else '_' + self.id
        return self.root / 'Evidence' / ('scatter_' + layer + suffix + '.json')

    def placement_level(self):
        if not self.prologue:
            return self.open_level()
        # 既存の序幕の未保存変更を再読み込みで失わない。
        import unreal
        world = unreal.EditorLevelLibrary.get_editor_world()
        if not world or world.get_path_name().split('.')[0] != self.level:
            raise RuntimeError('先にレベルを開いてください: ' + self.level)
        return world

    def landscape(self):
        import unreal
        actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()
        land, = [a for a in actors if a.get_actor_label() == self.landscape_label]
        return land

    def collision_mesh(self, mesh, prepare):
        # 共通資産の当たりがないときだけ、地図の側に複製して補う。
        import unreal
        if not self.prologue and not mesh.get_path_name().startswith(self.data + '/Meshes/'):
            sme = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
            if sme.get_simple_collision_count(mesh) or sme.get_convex_collision_count(mesh):
                return mesh
            library = unreal.EditorAssetLibrary
            path = self.data + '/Meshes/' + mesh.get_name()
            origin = ' '.join(filter(None, (library.get_metadata_tag(mesh, tag) for tag in ('DressSHA256', 'SetsSHA256'))))
            if origin:
                # 元を取り込み直したら、別の名前で作り直す。先に消すと、失敗したときに前の配置の形まで無くなる。
                # 古い複製は残るが、レベルから使わない物は配布物に入らない。
                path += '_' + hashlib.sha256(origin.encode()).hexdigest()[:8]
            if not library.does_asset_exist(path) and not library.duplicate_asset(mesh.get_path_name().split('.')[0], path):
                raise RuntimeError('当たり用の複製に失敗 '+path)
            mesh = library.load_asset(path)
            if not mesh or mesh.get_path_name().split('.')[0] != path:
                raise RuntimeError(path)
        prepare(mesh)
        return mesh

    def scene(self):
        scene = json.loads((self.generated / 'scene.json').read_text(encoding='utf-8'))
        if scene.get('world', {}).get('id', self.id) != self.id:
            raise ValueError('scene.json の地図名が一致しません: ' + self.id)
        return scene

    def open_level(self, *, create=False, level=None):
        import unreal
        target = level or self.level
        package = target.split('.')[0]
        les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        world = unreal.EditorLevelLibrary.get_editor_world()
        if self.prologue or not world or world.get_path_name().split('.')[0] != package:
            if create and not unreal.EditorAssetLibrary.does_asset_exist(package):
                ok = les.new_level(target)
            else:
                ok = les.load_level(target)
            if not ok:
                raise RuntimeError('レベルを開けません: ' + target)
            world = unreal.EditorLevelLibrary.get_editor_world()
        # 読み込みが失敗したときに、起動時の序幕を編集しない。
        if not world or world.get_path_name().split('.')[0] != package:
            raise RuntimeError('開いているレベルが違います: ' + target)
        return world


class Landscape:
    def __init__(self, world):
        info = world['landscape']
        self.size = info['size']
        origin = info['origin_m']
        self.origin_cm = (origin['north'] * 100., origin['east'] * 100., origin.get('up', 0.) * 100.)
        north = info.get('spacing_north_m', info.get('spacing_m'))
        east = info.get('spacing_east_m', info.get('spacing_m'))
        if self.size < 2 or not all(v and math.isfinite(v) and v > 0 for v in (north, east)):
            raise ValueError('地形の頂点数または間隔が不正です')
        self.scale_cm = (north * 100., east * 100., 100.)
        bounds = world.get('bounds_m')
        if bounds:
            north_m = bounds['north'] - bounds['south']
            east_m = bounds['east'] - bounds['west']
        else:
            north_m, east_m = north * (self.size - 1), east * (self.size - 1)
        if not all(math.isfinite(v) and v > 0 for v in (north_m, east_m)):
            raise ValueError('地図の外周が不正です')
        self.material_params = dict(OriginNorthCm=self.origin_cm[0], OriginEastCm=self.origin_cm[1],
                                    SizeNorthCm=north_m * 100., SizeEastCm=east_m * 100.)


def sample_height_cm(land, x, y):
    import unreal
    value = unreal.ZankaLandscapeBuilder.sample_height_cm(land, x, y)
    if isinstance(value, (list, tuple)):
        if not value or (len(value) > 1 and value[0] is False):
            return None
        value = value[-1]
    return value if value is not None and not isinstance(value, bool) and math.isfinite(value) else None


def player_start(scene):
    spawn = next(s for s in scene['sites'] if s['id'] == 'spawn')
    walk = next(c for c in scene['cameras'] if c['id'] == 'walk')
    return dict(x=spawn['north'] * 100., y=spawn['east'] * 100., z=spawn['up'] * 100.), float(walk['bearing'])
