"""Manny の足運びを作る。命令箱の引数は {"body_scale": 0.92}（省略可）。
旧主人公・同行者の取り込みからも build_blend_space を呼ぶため、読み込みだけでは資産を変更しない。
"""
import json
import math
from pathlib import Path

import unreal


def build_blend_space(path, skeleton, samples):
    """samples は (動き, 速さ cm/s, 再生倍率) の列。既存の参照を切らないよう同じ資産で置き換える。"""
    if not path.startswith('/Game/Zanka/') or not skeleton or len(samples) < 2:
        raise ValueError('出力先・骨格・標本数を確認してください')
    data = []
    for clip, speed, rate in samples:
        if not clip or clip.get_skeleton() != skeleton:
            raise ValueError('骨格が合わない動きです: ' + str(clip))
        if not math.isfinite(speed) or speed < 0 or not math.isfinite(rate) or rate <= 0:
            raise ValueError('標本の速さか倍率が不正です')
        item = unreal.BlendSample()
        item.animation = clip
        item.sample_value = unreal.Vector(speed, 0, 0)
        item.rate_scale = rate
        data.append(item)
    speeds = {speed for _, speed, _ in samples}
    if len(speeds) != len(samples) or min(speeds) != 0:
        raise ValueError('待機は 0、各標本の速さは別々にしてください')
    axis = unreal.BlendParameter()
    axis.display_name = 'Speed'
    # 軸の上限は単精度、位置は倍精度。端の標本を丸めで範囲外にしない。
    axis.min, axis.max = 0.0, float(math.ceil(max(speeds)))
    axis.grid_num = min(32, len(samples) * 2)
    axis.snap_to_grid = axis.wrap_input = False

    assets = unreal.EditorAssetLibrary
    library = unreal.BlendSpaceScriptingLibrary
    if assets.does_asset_exist(path):
        blend = assets.load_asset(path)
    else:
        folder, name = path.rsplit('/', 1)
        factory = unreal.BlendSpaceFactory1D()
        factory.target_skeleton = skeleton
        blend = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.BlendSpace1D, factory)
    if not isinstance(blend, unreal.BlendSpace1D) or blend.get_skeleton() != skeleton:
        raise RuntimeError('出力先の種類か骨格が違います: ' + path)

    if blend.get_num_samples() or any(rate != 1.0 for _, _, rate in samples):
        # 再生成は、途中で拒否されたとき前の標本が残るように一括で行う。
        if library.setup(blend, [axis], data) < 0:
            raise RuntimeError('軸と標本を置き換えられません: ' + path)
    else:
        controller = library.get_controller(blend)
        if not controller.set_axis_parameter(0, axis):
            raise RuntimeError('速さの軸を設定できません: ' + path)
        for item in data:
            if controller.add_animation_sample(item.animation, item.sample_value) < 0:
                raise RuntimeError('標本を追加できません: ' + item.animation.get_name())

    if blend.get_num_samples() != len(data) or not blend.is_runtime_data_valid_for_sample_count():
        raise RuntimeError('再生用のデータが不正です: ' + path)
    for i in range(len(data)):
        got = blend.get_sample(i)
        if not blend.is_sample_valid(i) or not any(
                got.animation == clip and abs(got.sample_value.x - speed) < .001 and abs(got.rate_scale - rate) < .001
                for clip, speed, rate in samples):
            raise RuntimeError('保存前の標本が指定と異なります: %d' % i)
    if not assets.save_loaded_asset(blend, False):
        raise RuntimeError('保存できません: ' + path)
    return blend


def build_manny(scale):
    if not math.isfinite(scale) or scale <= 0:
        raise ValueError('体の縮尺が不正です')
    load = unreal.EditorAssetLibrary.load_asset
    skeleton = load('/Game/Characters/Mannequins/Meshes/SK_Mannequin')
    path = '/Game/Zanka/Anim/Manny/BS_Manny_Locomotion'
    samples, report = [], []
    for name in ('Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'):
        anim = load('/Game/Zanka/Anim/Manny/UAL1/A_Manny_' + name)
        if not anim or not anim.get_editor_property('enable_root_motion') or anim.get_play_length() <= 0:
            raise RuntimeError('根の移動を取り出せる動きが必要です: ' + name)
        seconds = anim.get_play_length()
        # メッシュでは +Y が前。取り出し前の根を使い、最初の位置を差し引く。
        pose = unreal.AnimationLibrary.get_bone_pose_for_time
        travel = pose(anim, 'root', seconds, False).translation.y - pose(anim, 'root', 0.0, False).translation.y
        speed = travel / seconds * scale if samples else 0.0
        if samples and speed <= samples[-1][1]:
            raise RuntimeError('前進の速さが待機・歩き・走りの順になりません: ' + name)
        samples.append((anim, speed, 1.0))
        report.append(dict(clip=name, seconds=round(seconds, 4), forward_cm=round(travel, 3), cm_s=round(speed, 3)))
    blend = build_blend_space(path, skeleton, samples)
    return dict(path=path, body_scale=scale, count=blend.get_num_samples(), samples=report)


if __name__ == '__main__':
    params = Path(unreal.Paths.project_dir()).parent / 'Evidence' / 'params.json'
    options = json.loads(params.read_text(encoding='utf-8')) if params.exists() else {}
    RESULT = build_manny(float(options.get('body_scale', .92)))
    print('ZANKA_PY_DONE', RESULT)
