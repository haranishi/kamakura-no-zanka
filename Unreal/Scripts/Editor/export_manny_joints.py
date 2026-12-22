"""Manny Simple の基準姿勢を部品座標の cm で保存する。"""
import json
from pathlib import Path

import unreal

ROOT = Path(unreal.Paths.project_dir()).resolve().parent
MANNY = '/Game/Characters/Mannequins/Meshes/SKM_Manny_Simple'


def read_joints():
    mesh = unreal.EditorAssetLibrary.load_asset(MANNY)
    if not mesh:
        raise RuntimeError(MANNY)
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    actor = actors.spawn_actor_from_class(unreal.SkeletalMeshActor, unreal.Vector(0, 0, 0),
                                          transient=True)
    if not actor:
        raise RuntimeError('Manny の一時アクターを作れません')
    try:
        component = actor.skeletal_mesh_component
        component.set_skinned_asset_and_update(mesh)
        space = unreal.RelativeTransformSpace.RTS_COMPONENT
        joints = []
        for i in range(component.get_num_bones()):
            name = component.get_bone_name(i)
            tf = component.get_socket_transform(name, space)
            p, q = tf.translation, tf.rotation
            joints.append(dict(i=i, name=str(name), parent=str(component.get_parent_bone(name)),
                               p=[p.x, p.y, p.z], q=[q.x, q.y, q.z, q.w]))
        if len(joints) != 89 or len({j['name'] for j in joints}) != 89 or joints[0]['name'] != 'root':
            raise ValueError(f'Manny の骨を確認してください ({len(joints)} 本)')
        return joints
    finally:
        if not actors.destroy_actor(actor):
            raise RuntimeError('Manny の一時アクターを削除できません')


def export():
    result = dict(joints=read_joints())
    path = ROOT / 'Generated/manny/joints.json'
    data = json.dumps(result, ensure_ascii=False, allow_nan=False)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data + '\n', encoding='utf-8')
    return result


if __name__ == '__main__':
    try:
        RESULT = export()
        print('ZANKA_PY_RESULT', len(RESULT['joints']))
    finally:
        print('ZANKA_PY_DONE')
