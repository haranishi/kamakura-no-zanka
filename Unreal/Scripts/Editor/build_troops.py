"""共通資産を取り込んだ後、指定地図の兵と馬だけを置き直す。"""
from pathlib import Path
import runpy

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent
ZK = runpy.run_path(str(ROOT/'Scripts/Editor/zk_map.py'))
MAP = ZK['Map'](ROOT)
RULES = runpy.run_path(str(ROOT/'Tools/map_troops.py'))
MESH = '/Game/Zanka/Meshes/Troops/SM_Troops_'
TAGS = ('Zanka:troops_soldiers','Zanka:troops_horses')
EAS = u.get_editor_subsystem(u.EditorActorSubsystem)
LES = u.get_editor_subsystem(u.LevelEditorSubsystem)
HISM = u.HierarchicalInstancedStaticMeshComponent


def tagged():
    return [a for a in EAS.get_all_level_actors() if set(TAGS).intersection(map(str,a.tags))]


def load(name):
    obj = u.EditorAssetLibrary.load_asset(MESH+name)
    if not obj or not obj.get_material(0) or not obj.get_editor_property('nanite_settings').enabled:
        raise RuntimeError('兵馬の共通資産を確認してください '+name)
    return obj


def bundle(world,created,name,mesh,rows,far):
    horse = name.startswith(RULES['MOUNTS']) or name==RULES['RIDER']
    label = 'Troops_'+name+('_Far' if far else '')
    tag = TAGS[int(horse)]
    transforms,custom = [],[]
    for e,n,z,yaw,pitch,scale,color in rows:
        xyz = (n*100.,e*100.,z*100.)
        transforms.append(u.Transform(location=u.Vector(*xyz),rotation=u.Rotator(yaw=yaw,pitch=pitch),
                                      scale=u.Vector(scale,scale,scale)))
        custom.append((*color,float(far),*xyz))
    # 遠景に終端距離を設けない。始端距離だけでは近くの遠景を隠せない。
    end = 0 if far else RULES['RANGE_CM']
    actor = u.ZankaSceneTools.spawn_instanced_mesh_actor(world,mesh,transforms,label,tag,float(end),True)
    if not actor:
        raise RuntimeError('束の作成失敗 '+label)
    created.append(actor)
    comp = actor.get_component_by_class(HISM)
    comp.set_cull_distances(0,end)
    collision = u.CollisionEnabled.NO_COLLISION if far else u.CollisionEnabled.QUERY_AND_PHYSICS
    if not far:
        comp.set_collision_profile_name('BlockAll')
    comp.set_collision_enabled(collision)
    width = len(custom[0])
    comp.set_num_custom_data_floats(width)
    for i,data in enumerate(custom):
        for j,value in enumerate(data):
            if not comp.set_custom_data_value(i,j,float(value),i==len(custom)-1 and j==width-1):
                raise RuntimeError('個体の追加値を設定できない '+label)
    if (comp.get_instance_count()!=len(rows) or comp.get_collision_enabled()!=collision or
            comp.get_editor_property('instance_end_cull_distance')!=end or tag not in map(str,actor.tags)):
        raise RuntimeError('配置の不一致 '+label)
    return comp.get_instance_count()


def main():
    scene = MAP.scene()
    if not scene.get('soldiers') and not scene.get('horses'):
        return dict(skipped=True)
    if MAP.prologue:
        raise ValueError('序幕は対象外')
    world = MAP.placement_level()
    land = MAP.landscape()

    def ground(e,n):
        value = ZK['sample_height_cm'](land,n*100.,e*100.)
        return None if value is None else value*.01

    groups = RULES['plan'](scene,ground)
    pairs = [(name,far,load(name+('_Far' if far else ''))) for name in groups for far in (False,True)]
    old,created = tagged(),[]
    total = sum(len(scene.get(k,[])) for k in ('soldiers','horses'))
    counts = [0,0]
    # 旧配置を外す前に全インスタンスを検査する。失敗時は保存せずバッチを終える。
    with u.ScopedEditorTransaction('兵と馬の配置'):
        for name,far,mesh in pairs:
            counts[int(far)] += bundle(world,created,name,mesh,groups[name],far)
        if counts!=[total,total] or len(tagged())!=len(old)+len(pairs):
            raise RuntimeError('兵と馬の数が一致しません')
        for a in old:
            if not EAS.destroy_actor(a):
                raise RuntimeError('兵馬の旧配置を外せません')
    if len(tagged())!=len(created) or not LES.save_current_level():
        raise RuntimeError('兵と馬の保存失敗')
    return dict(saved=True,previous=len(old),bundles=len(created),near=counts[0],far=counts[1])


if __name__=='__main__':
    RESULT = main()
