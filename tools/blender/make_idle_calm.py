# make_idle_calm.py — 主人公（SK_hero）の落ち着いた立ち待ち（Idle_Calm）を作る。
#
# 何を：6.0秒（181コマ・30fps）の完全ループする待機モーション A_hero_Idle_Calm.fbx と、
#       clips_idle.json・report_idle.json を生成し、読み戻しと全合格基準を数値で検証する。
# どの素材から：Unreal/Assets/Characters/hero/SK_hero.fbx（骨とメッシュ）と
#               Unreal/Assets/Characters/hero/_new/A_hero_CMU_Walk.fbx（両腕が脇を通るコマの腕回転）。
# 使い方：Blender --background --factory-startup --python tools/blender/make_idle_calm.py -- [--inspect | --render]
#         引数なし: A_hero_Idle_Calm.fbx・clips_idle.json・report_idle.json を生成・検証する。
#         --inspect: 休め姿勢と A_hero_CMU_Walk.fbx の腕の軌道・候補コマを数値表示する。
#         --render: 確認用シート（front/side/q34）を一時フォルダ（TMPDIR）へ描画する。
# 限界：平地で静止した立ち待ち専用。指の個別回転・表情・武器保持・斜面対応は扱わない。
#       SK_hero の腕長（肩関節→手首 0.42〜0.43 m）は固定のため、手首高さの物理的下限は Hips-0.08 m 付近。
from hashlib import sha256
import json
import math
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import cmu_hero_check as check
import cmu_to_hero as cth
import mz_common as mz

ROOT = HERE.parents[1]
HERO = ROOT / 'Unreal/Assets/Characters/hero'
OUT = HERO / '_new'
SKIN = HERO / 'SK_hero.fbx'
WALK_FBX = OUT / 'A_hero_CMU_Walk.fbx'
ALERT_FBX = HERO / 'A_hero_Alert.fbx'
CHAT_FBX = HERO / 'A_hero_Stand_and_Chat.fbx'
IDLE_FBX = OUT / 'A_hero_Idle_Calm.fbx'
CLIPS_JSON = OUT / 'clips_idle.json'
REPORT_JSON = OUT / 'report_idle.json'
fbx = cth.fbx

FPS = 30
DURATION_S = 6.0
N_STEPS = int(round(DURATION_S * FPS))  # 180
N_FRAMES = N_STEPS + 1                  # 181 (0..180, f180 == f00)
SIDES = ('Left', 'Right')
UP = Vector((0.0, 0.0, 1.0))
FRONT = Vector((1.0, 0.0, 0.0))
LEFT = Vector((0.0, 1.0, 0.0))

# 再現性のための位相・乱数種（正弦波の初期位相のみ。すべて 6 秒の約数周期）
RNG_SEED = 20261221
PHASES = {
    'breath': 0.0,            # 周期 3 秒（6 秒で 2 回）
    'sway_y': 0.0,            # 周期 6 秒（左右重心移動）
    'sway_x': 1.05,           # 周期 6 秒（前後重心移動・楕円軌道）
    'head_yaw_1': 0.45,       # 周期 6 秒
    'head_yaw_2': 1.90,       # 周期 3 秒
    'head_pitch_1': 1.15,     # 周期 6 秒
    'head_pitch_2': 0.35,     # 周期 3 秒
    'head_roll_1': 2.20,      # 周期 6 秒
    'arm_sway': 0.65,         # 周期 6 秒（腕の微小な揺らぎ）
}

# 立ち姿の設計パラメータ
PARAMS = {
    'stance_width_m': 0.204,       # 足首間隔（腰幅 0.1966 m + 0.7 cm）
    'toe_out_deg': 6.5,            # つま先の外開き（左右 ±6.5°）
    'knee_flex_target_deg': 3.8,   # 基準膝曲げ角（3〜5°）
    'shoulder_drop_deg': {'Left': 8.5, 'Right': 8.5},  # 肩甲骨の軽い脱力下げ
    # 上腕の目標向き（体幹座標系: +X 前, +Y 左, +Z 上。sign=+1 左, -1 右）
    # 肘をわずかに外側かつ少し後ろへ置き、前腕を軽く内側へ下ろす自然な「く」の字
    'upper_out_deg': {'Left': 13.8, 'Right': 11.8},    # 上腕の外開き（和服の袖が胴体に貫通しない最小限の開き）
    'upper_back_deg': {'Left': 4.0, 'Right': 5.0},     # 上腕のわずかな後傾
    # 肘の曲げ角（左右非対称: 差 4°、10〜20° の範囲）
    'elbow_flex_deg': {'Left': 14.0, 'Right': 18.0},
    # 前腕の内側への自然な収まり（手首が腰横へストンと降りて A ポーズ感を消す）
    'fore_in_deg': {'Left': 1.0, 'Right': 1.5},
    # 手のひらを太もも側（±Y内側）へ向ける回旋ブレンド率（0=Walk f27 そのまま、1=完全に太もも向き）
    'palm_inward_blend': {'Left': 0.75, 'Right': 0.70},
    # 手首の余計な横折れを抑え、重力で前腕から自然に垂れる角度へ寄せる割合
    'wrist_straighten_blend': 0.65,
    # 呼吸（周期 3 秒）
    'breath_chest_pitch_deg': 0.70,   # 胸（Spine02/01/Spine 合計）前後 ±0.7°
    'breath_shoulder_z_m': 0.0015,    # 鎖骨側の呼吸上下（±0.3 cm 目標、背骨連動込み）
    # 重心揺れ（周期 6 秒）
    'sway_y_m': 0.010,                # 腰の横揺れ ±1.0 cm
    'sway_x_m': 0.005,                # 腰の前後揺れ ±0.5 cm
    'counter_roll_deg': 1.15,         # 上体の逆方向ロール（Spine 世界ロール ±1.05°）
    'counter_pitch_deg': 0.65,        # 上体の逆方向ピッチ ±0.65°
    # 首・頭の揺れ（周期 6 秒 + 3 秒）
    'neck_yaw_1_deg': 0.70,
    'neck_yaw_2_deg': 0.35,
    'neck_pitch_1_deg': 0.45,
    'neck_pitch_2_deg': 0.25,
    'neck_roll_1_deg': 0.35,
    'head_follow_ratio': 0.25,
}


def digest(path):
    return sha256(Path(path).read_bytes()).hexdigest()


def load_clip_world(clip_path):
    """SK_hero に指定 FBX のアクションを当てて全コマの世界位置・回転を返す。"""
    hero = cth.open_hero()
    rest = mz.rest_world(hero)
    before_obj = set(bpy.data.objects)
    before_act = set(bpy.data.actions)
    fbx.import_fbx(clip_path)
    new_objs = [o for o in bpy.data.objects if o not in before_obj]
    new_acts = [a for a in bpy.data.actions if a not in before_act]
    act = max(new_acts, key=lambda a: a.frame_range[1] - a.frame_range[0])
    for o in new_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    bag = fbx.curves(act)
    for fc in list(bag):
        if not fc.data_path.startswith('pose.bones'):
            bag.remove(fc)
    hero.animation_data_create()
    hero.animation_data.action = act
    hero.animation_data.action_slot = act.slots[0]
    start, end = int(round(act.frame_range[0])), int(round(act.frame_range[1]))
    frames = list(range(start, end + 1))
    names, rots, pts = mz.sample_world(hero, frames)
    pos_list = [dict(zip(names, row)) for row in pts]
    rot_list = [dict(zip(names, row)) for row in rots]
    return rest, names, pos_list, rot_list


def elbow_angle_deg(pos, side):
    sh = pos[side + 'Arm']
    el = pos[side + 'ForeArm']
    wr = pos[side + 'Hand']
    u = (el - sh).normalized()
    v = (wr - el).normalized()
    return math.degrees(math.acos(max(-1.0, min(1.0, u.dot(v)))))


def select_walk_arm_frame(pos_list, rot_list):
    """Walk から両腕が体の脇を通るコマ（左右手首の高さ差と腰からの前後差の和が最小）を選ぶ。"""
    candidates = []
    # 最終コマは先頭と同じなので除外して 0..len-2 を走査
    for i in range(len(pos_list) - 1):
        p = pos_list[i]
        hips = p['Hips']
        lh, rh = p['LeftHand'], p['RightHand']
        dz_lr = abs(lh.z - rh.z)
        dx_sum = abs(lh.x - hips.x) + abs(rh.x - hips.x)
        score = dz_lr + 0.5 * dx_sum
        candidates.append((score, i, dz_lr, dx_sum,
                           elbow_angle_deg(p, 'Left'), elbow_angle_deg(p, 'Right')))
    candidates.sort()
    best = candidates[0]
    idx = best[1]
    r = rot_list[idx]
    w_spine = r['Spine']
    rel = {}
    for side in SIDES:
        sh, arm, fore, hand = [side + x for x in ('Shoulder', 'Arm', 'ForeArm', 'Hand')]
        rel[side] = {
            'Shoulder': w_spine.inverted() @ r[sh],
            'Arm': r[sh].inverted() @ r[arm],
            'ForeArm': r[arm].inverted() @ r[fore],
            'Hand': r[fore].inverted() @ r[hand],
        }
    info = {
        'clip': WALK_FBX.name,
        'clip_sha256': digest(WALK_FBX),
        'selected_frame': idx,
        'total_frames': len(pos_list),
        'score_m': round(best[0], 6),
        'wrist_dz_lr_m': round(best[2], 6),
        'wrist_abs_dx_sum_m': round(best[3], 6),
        'source_elbow_deg': {'Left': round(best[4], 2), 'Right': round(best[5], 2)},
        'criterion': 'minimize |LeftHand.z - RightHand.z| + 0.5 * (|LeftHand.x - Hips.x| + |RightHand.x - Hips.x|)',
        'runner_up': [
            {'frame': c[1], 'score_m': round(c[0], 6), 'dz_lr_m': round(c[2], 6), 'dx_sum_m': round(c[3], 6)}
            for c in candidates[1:4]
        ],
    }
    return rel, info


def bone_local_dir(rest, bone_name, child_name):
    """ボーンのローカル空間における子ボーン方向（単位ベクトル）。"""
    d_world = (rest[child_name]['head'] - rest[bone_name]['head']).normalized()
    return (rest[bone_name]['rot'].inverted() @ d_world).normalized()


def leg_lengths(rest, side):
    up, leg, foot = side + 'UpLeg', side + 'Leg', side + 'Foot'
    a = (rest[leg]['head'] - rest[up]['head']).length
    b = (rest[foot]['head'] - rest[leg]['head']).length
    return a, b


def solve_leg_ik(rest, side, hip_world, ankle_world, toe_out_rad):
    """股関節と固定足首から2ボーンIKで脚と足の世界回転を求める。"""
    up, leg, foot, toe = [side + x for x in ('UpLeg', 'Leg', 'Foot', 'ToeBase')]
    a, b = leg_lengths(rest, side)
    vec = ankle_world - hip_world
    max_d = (a + b) * 0.9997
    if vec.length > max_d:
        raise ValueError(f'Leg overextended ({side}): {vec.length:.5f} > {max_d:.5f}')
    # つま先方向の水平ベクトルを膝の屈曲面にする
    rest_toe_vec = rest[toe]['head'] - rest[foot]['head']
    rest_toe_yaw = math.atan2(rest_toe_vec.y, rest_toe_vec.x)
    yaw_align = Quaternion(UP, toe_out_rad - rest_toe_yaw)
    pole = Vector((math.cos(toe_out_rad), math.sin(toe_out_rad), 0.0))
    knee_rel = cth.elbow_or_knee(vec, pole, a, b)
    thigh_dir = knee_rel.normalized()
    shin_dir = (vec - knee_rel).normalized()

    rest_thigh_dir = (rest[leg]['head'] - rest[up]['head']).normalized()
    rest_shin_dir = (rest[foot]['head'] - rest[leg]['head']).normalized()
    d0 = yaw_align @ rest_thigh_dir
    e0 = yaw_align @ rest_shin_dir

    q_up = d0.rotation_difference(thigh_dir) @ yaw_align @ rest[up]['rot']
    q_leg = e0.rotation_difference(shin_dir) @ yaw_align @ rest[leg]['rot']
    q_foot = yaw_align @ rest[foot]['rot']
    q_toe = yaw_align @ rest[toe]['rot']
    return {up: q_up, leg: q_leg, foot: q_foot, toe: q_toe}


def build_base_arm_rel(rest, walk_rel):
    """Walk f27 の腕回転から、肩の脱力・自然な「く」の字・肘角度左右差を持つ待機基準相対回転を作る。"""
    base_rel = {}
    q_spine_rest = rest['Spine']['rot']
    for side in SIDES:
        sign = 1.0 if side == 'Left' else -1.0
        sh_n, arm_n, fore_n, hand_n = [side + x for x in ('Shoulder', 'Arm', 'ForeArm', 'Hand')]

        # 1. 肩：休め姿勢をベースに、鎖骨を軽く下げる（脱力）
        drop_rad = math.radians(PARAMS['shoulder_drop_deg'][side])
        # 左(+Y)を下げる = X軸まわりに負回転、右(-Y)を下げる = X軸まわりに正回転
        q_sh_world = Quaternion(FRONT, -sign * drop_rad) @ rest[sh_n]['rot']

        # 2. Walk f27 の Arm / ForeArm / Hand 回転を直立 Spine 上へ移植してねじれを継承
        q_sh_walk = q_spine_rest @ walk_rel[side]['Shoulder']
        q_arm_walk = q_sh_walk @ walk_rel[side]['Arm']
        q_fore_walk = q_arm_walk @ walk_rel[side]['ForeArm']

        arm_ldir = bone_local_dir(rest, arm_n, fore_n)
        fore_ldir = bone_local_dir(rest, fore_n, hand_n)

        # 上腕の目標向き：鉛直下向きから外側へ upper_out_deg、わずかに後ろへ upper_back_deg
        out_r = math.radians(PARAMS['upper_out_deg'][side])
        back_r = math.radians(PARAMS['upper_back_deg'][side])
        u_target = Vector((
            -math.sin(back_r),
            sign * math.sin(out_r) * math.cos(back_r),
            -math.cos(out_r) * math.cos(back_r),
        )).normalized()
        u_walk = (q_arm_walk @ arm_ldir).normalized()
        q_arm_world = u_walk.rotation_difference(u_target) @ q_arm_walk

        # 前腕の目標向き：上腕から前方へ elbow_flex_deg 曲げ、わずかに内側へ fore_in_deg 寄せる
        flex_r = math.radians(PARAMS['elbow_flex_deg'][side])
        in_r = math.radians(PARAMS['fore_in_deg'][side])
        # 上腕ベクトル u_target を前方(+X側)へ flex_r 回す軸（左腕は -Y 軸、右腕も -Y 軸で -Z -> +X）
        # Y軸まわりに -flex_r 回すと (0,0,-1) -> (+sin, 0, -cos) で前に曲がる！
        q_bend = Quaternion(LEFT, -flex_r)
        q_in = Quaternion(FRONT, sign * in_r)  # 左(+Y)を内側(-Y)へ寄せる = +X軸まわり正回転で (0,0,-1)->(0,+sin,-cos)? 要符号確認
        # 確認: X軸まわり +θ で (0, y, z) -> (0, y cos - z sin, y sin + z cos)。z=-1 なので y 増える(+Y=左へ)。
        # よって左(+Y)を内側(-Y)へ寄せるには -X 回転、右(-Y)を内側(+Y)へ寄せるには +X 回転！
        q_in = Quaternion(FRONT, -sign * in_r)
        v_target = (q_in @ (q_bend @ u_target)).normalized()

        q_fore_from_walk = q_arm_world @ walk_rel[side]['ForeArm']
        v_walk = (q_fore_from_walk @ fore_ldir).normalized()
        q_fore_world = v_walk.rotation_difference(v_target) @ q_fore_from_walk

        # 手首：Walk f27 の前腕→手首の相対回転を継承し、手のひらが自然に太もも側（-sign * Y）を向くよう前腕長軸まわりに微調整
        q_hand_raw = q_fore_world @ walk_rel[side]['Hand']
        palm_local = rest[hand_n]['rot'].inverted() @ Vector((0.0, 0.0, -1.0))
        palm_now = q_hand_raw @ palm_local
        # 前腕軸 v_target に垂直な平面へ射影し、理想の手のひら方向（体側 -sign*Y + わずかに後ろ -0.15*X）への角度差を求める
        palm_proj = palm_now - v_target * palm_now.dot(v_target)
        palm_goal = Vector((-0.12, -sign, 0.0)).normalized()
        palm_goal_proj = palm_goal - v_target * palm_goal.dot(v_target)
        if palm_proj.length > 1e-4 and palm_goal_proj.length > 1e-4:
            p0 = palm_proj.normalized()
            p1 = palm_goal_proj.normalized()
            sin_a = v_target.dot(p0.cross(p1))
            cos_a = max(-1.0, min(1.0, p0.dot(p1)))
            twist = math.atan2(sin_a, cos_a) * PARAMS['palm_inward_blend'][side]
            q_twist = Quaternion(v_target, twist)
            q_fore_world = q_twist @ q_fore_world
            q_hand_world = q_twist @ q_hand_raw
        else:
            q_hand_world = q_hand_raw

        # 手首が外へ反って見えないよう、指先方向（休め時の手ボーン長軸 ±Y）を前腕方向 v_target へ軽く整える
        hand_ldir = rest[hand_n]['rot'].inverted() @ Vector((0.0, sign, 0.0))
        hand_dir_now = (q_hand_world @ hand_ldir).normalized()
        q_align_hand = hand_dir_now.rotation_difference(v_target)
        q_hand_world = Quaternion().slerp(q_align_hand, PARAMS['wrist_straighten_blend']) @ q_hand_world

        base_rel[side] = {
            'Shoulder': q_spine_rest.inverted() @ q_sh_world,
            'Arm': q_sh_world.inverted() @ q_arm_world,
            'ForeArm': q_arm_world.inverted() @ q_fore_world,
            'Hand': q_fore_world.inverted() @ q_hand_world,
        }
    return base_rel


def compute_hips_base_z(rest, ankle_targets, knee_flex_deg):
    """足首固定・膝曲げ角 knee_flex_deg を満たす腰の基準高さを求める。"""
    hips_rest = rest['Hips']['head']
    zs = []
    flex_r = math.radians(knee_flex_deg)
    for side in SIDES:
        up = side + 'UpLeg'
        a, b = leg_lengths(rest, side)
        target_d = math.sqrt(a * a + b * b + 2.0 * a * b * math.cos(flex_r))
        hip_off = rest[up]['head'] - hips_rest
        ank = ankle_targets[side]
        dx = (hips_rest.x + hip_off.x) - ank.x
        dy = (hips_rest.y + hip_off.y) - ank.y
        dz = math.sqrt(max(0.0, target_d * target_d - dx * dx - dy * dy))
        zs.append(ank.z + dz - hip_off.z)
    return min(zs) - 0.0002


def generate_motion(rest, walk_rel, foot_z_offset=0.001):
    """全 181 コマの世界姿勢（world_rotations, hips_position）を生成する。"""
    base_arm_rel = build_base_arm_rel(rest, walk_rel)
    hips_rest = rest['Hips']['head']
    half_w = PARAMS['stance_width_m'] * 0.5
    toe_rad = math.radians(PARAMS['toe_out_deg'])

    ankle_targets = {
        'Left': Vector((hips_rest.x, hips_rest.y + half_w, rest['LeftFoot']['head'].z + foot_z_offset)),
        'Right': Vector((hips_rest.x, hips_rest.y - half_w, rest['RightFoot']['head'].z + foot_z_offset)),
    }
    hips_base_z = compute_hips_base_z(rest, ankle_targets, PARAMS['knee_flex_target_deg'])
    # 肩の鎖骨長（呼吸の上下振幅 ±0.3 cm を角度に変換）
    clavicle_len = {
        s: (rest[s + 'Arm']['head'] - rest[s + 'Shoulder']['head']).length
        for s in SIDES
    }
    # 下側（Spine02）寄りに配分し、腰の横揺れに対して頭の位置を効率よく保つ
    spine_weights = [('Spine02', 0.50), ('Spine01', 0.30), ('Spine', 0.20)]

    frames = []
    for f in range(N_STEPS):
        t = f / FPS
        w1 = 2.0 * math.pi * t / DURATION_S          # 周期 6 秒
        w2 = 2.0 * math.pi * t / (DURATION_S / 2.0)  # 周期 3 秒

        breath = math.sin(w2 + PHASES['breath'])
        sway_y = math.sin(w1 + PHASES['sway_y'])
        sway_x = math.sin(w1 + PHASES['sway_x'])

        # 1. 腰の位置（横 ±1.0 cm、前後 ±0.5 cm）
        hips_pos = Vector((
            hips_rest.x + PARAMS['sway_x_m'] * sway_x,
            hips_rest.y + PARAMS['sway_y_m'] * sway_y,
            hips_base_z,
        ))

        # 2. 腰の回転（直立ベース。重心移動に伴い支持脚側がごくわずかに上がるロール ±0.10°）
        hips_roll = -math.radians(0.10 * sway_y)
        q_hips_delta = Quaternion(FRONT, hips_roll)
        world = {'Hips': q_hips_delta @ rest['Hips']['rot']}

        # 3. 脚と足（2ボーン IK で足首・母趾球を全コマ完全固定）
        for side in SIDES:
            sign = 1.0 if side == 'Left' else -1.0
            up = side + 'UpLeg'
            hip_joint = hips_pos + q_hips_delta @ (rest[up]['head'] - hips_rest)
            leg_rots = solve_leg_ik(rest, side, hip_joint, ankle_targets[side], sign * toe_rad)
            world.update(leg_rots)

        # 4. 背骨（重心の逆方向傾き + 呼吸の胸の前後開閉 ±0.7°）
        # 腰が左(+Y, sway_y>0)へ動くと、上体を右(-Y)へ傾ける = X軸まわり +roll
        # 確認: X軸まわり +θ で (0, 0, +1) -> (0, -sin θ, cos θ) つまり右(-Y)へ傾く！
        total_roll = math.radians(PARAMS['counter_roll_deg'] * sway_y)
        # 腰が前(+X, sway_x>0)へ動くと、上体を後ろ(-X)へ傾ける = Y軸まわり -pitch
        # 確認: Y軸まわり +θ で (0, 0, +1) -> (+sin θ, 0, cos θ) つまり前(+X)へ傾く！
        # 吸気(breath>0)で胸を開く（わずかに後ろへ = -pitch）
        total_pitch = (
            -math.radians(PARAMS['counter_pitch_deg'] * sway_x)
            - math.radians(PARAMS['breath_chest_pitch_deg'] * breath)
        )
        cum_q = q_hips_delta
        for bname, wt in spine_weights:
            dq = Quaternion(LEFT, total_pitch * wt) @ Quaternion(FRONT, total_roll * wt)
            cum_q = dq @ cum_q
            world[bname] = cum_q @ rest[bname]['rot']

        q_spine = world['Spine']
        spine_delta = q_spine @ rest['Spine']['rot'].inverted()

        # 5. 首と頭（周期 6 秒と 3 秒の波の和、視線は前、揺れ ≤ ±1.5°）
        # 背骨の傾きに対して首で軽く水平を取り戻しつつ、穏やかな視線揺れを足す
        neck_yaw = math.radians(
            PARAMS['neck_yaw_1_deg'] * math.sin(w1 + PHASES['head_yaw_1'])
            + PARAMS['neck_yaw_2_deg'] * math.sin(w2 + PHASES['head_yaw_2'])
        )
        neck_pitch = math.radians(
            PARAMS['neck_pitch_1_deg'] * math.sin(w1 + PHASES['head_pitch_1'])
            + PARAMS['neck_pitch_2_deg'] * math.sin(w2 + PHASES['head_pitch_2'])
        )
        neck_roll = math.radians(
            PARAMS['neck_roll_1_deg'] * math.sin(w1 + PHASES['head_roll_1'])
        )
        q_neck_world_delta = (
            Quaternion(UP, neck_yaw)
            @ Quaternion(LEFT, neck_pitch)
            @ Quaternion(FRONT, neck_roll)
        )
        world['neck'] = q_neck_world_delta @ rest['neck']['rot']

        # 頭も首と同じく視線を前に保ちつつごく小さく追従
        fr = PARAMS['head_follow_ratio']
        q_head_extra = (
            Quaternion(UP, neck_yaw * fr)
            @ Quaternion(LEFT, neck_pitch * fr)
            @ Quaternion(FRONT, neck_roll * fr)
        )
        world['Head'] = q_head_extra @ q_neck_world_delta @ rest['Head']['rot']
        head_delta = world['Head'] @ rest['Head']['rot'].inverted()
        world['head_end'] = head_delta @ rest['head_end']['rot']
        world['headfront'] = head_delta @ rest['headfront']['rot']

        # 6. 肩・腕・前腕・手（呼吸による肩の上下 ±0.3 cm + 重力方向の自然な追従）
        arm_wave = math.sin(w1 + PHASES['arm_sway'])
        for side in SIDES:
            sign = 1.0 if side == 'Left' else -1.0
            sh_n, arm_n, fore_n, hand_n = [side + x for x in ('Shoulder', 'Arm', 'ForeArm', 'Hand')]
            # 吸気(breath>0)で肩を上げる: 左(+Y)上げは +X 回転、右(-Y)上げは -X 回転
            sh_lift_rad = math.asin(PARAMS['breath_shoulder_z_m'] / clavicle_len[side]) * breath
            q_sh_breath = Quaternion(FRONT, sign * sh_lift_rad)

            q_sh = q_sh_breath @ q_spine @ base_arm_rel[side]['Shoulder']
            # 上腕は体幹と肩の傾きの一部を重力方向へ相殺して棒立ち感を消す
            q_arm_raw = q_sh @ base_arm_rel[side]['Arm']
            # 上体のロールの半分と肩上下の大部分を相殺し、呼吸で腕がわずかに外へ開く（±0.4°）
            counter_arm_roll = -0.5 * total_roll - sign * 0.75 * sh_lift_rad - sign * math.radians(0.35 * breath)
            counter_arm_pitch = -0.5 * total_pitch + math.radians(0.45 * arm_wave * sign)
            q_arm = Quaternion(LEFT, counter_arm_pitch) @ Quaternion(FRONT, counter_arm_roll) @ q_arm_raw
            q_fore = q_arm @ base_arm_rel[side]['ForeArm']
            # 呼吸に合わせて肘がごく微小に緩む（±0.5°）
            q_fore = Quaternion(LEFT, math.radians(0.5 * breath)) @ q_fore
            q_hand = q_fore @ base_arm_rel[side]['Hand']

            world[sh_n] = q_sh
            world[arm_n] = q_arm
            world[fore_n] = q_fore
            world[hand_n] = q_hand

        frames.append((world, hips_pos))

    # 最終コマ（f180）は先頭コマ（f00）と厳密に一致させる
    w0, p0 = frames[0]
    frames.append(({k: v.copy() for k, v in w0.items()}, p0.copy()))
    return frames


def measure_skinned_and_penetration(fbx_path, n_frames):
    """書き出した FBX を SK_hero に当てて、全コマの足裏最低点・指先高さ・腕の体幹貫通を測る。"""
    scene = fbx.reset(FPS)
    fbx.import_fbx(SKIN)
    body = fbx.one(fbx.objects('ARMATURE'))
    mesh = fbx.one(fbx.objects('MESH'))
    fbx.import_fbx(fbx_path)
    action = fbx.one(bpy.data.actions)
    bag = fbx.curves(action)
    for fc in list(bag):
        if not fc.data_path.startswith('pose.bones'):
            bag.remove(fc)
    body.animation_data_create()
    body.animation_data.action = action
    body.animation_data.action_slot = action.slots[0]

    vg_names = [g.name for g in mesh.vertex_groups]
    owner = np.full(len(mesh.data.vertices), -1, dtype=np.int32)
    for v in mesh.data.vertices:
        if v.groups:
            owner[v.index] = max(v.groups, key=lambda g: g.weight).group

    torso_groups = {vg_names.index(n) for n in ('Hips', 'Spine02', 'Spine01', 'Spine', 'LeftUpLeg', 'RightUpLeg') if n in vg_names}
    arm_check_groups = {
        'Left': {vg_names.index(n) for n in ('LeftForeArm', 'LeftHand') if n in vg_names},
        'Right': {vg_names.index(n) for n in ('RightForeArm', 'RightHand') if n in vg_names},
    }
    hand_groups = {
        'Left': vg_names.index('LeftHand'),
        'Right': vg_names.index('RightHand'),
    }

    # 胴体・太もものポリゴン一覧を事前に抽出
    torso_polys = []
    for poly in mesh.data.polygons:
        if all(owner[vi] in torso_groups for vi in poly.vertices):
            torso_polys.append(tuple(poly.vertices))

    arm_verts = {s: np.where(np.isin(owner, list(arm_check_groups[s])))[0] for s in SIDES}
    hand_verts = {s: np.where(owner == hand_groups[s])[0] for s in SIDES}

    sole_min_z_cm = []
    fingertip_min_z_m = {'Left': [], 'Right': []}
    max_pen_cm = {'Left': 0.0, 'Right': 0.0}
    pen_frames_over_1cm = 0

    for i in range(n_frames):
        scene.frame_set(i)
        dg = bpy.context.evaluated_depsgraph_get()
        oe = mesh.evaluated_get(dg)
        me = oe.to_mesh()
        co = np.empty(len(me.vertices) * 3, dtype=np.float64)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        mw = np.array(oe.matrix_world)
        world_co = co @ mw[:3, :3].T + mw[:3, 3]
        oe.to_mesh_clear()

        sole_min_z_cm.append(float(world_co[:, 2].min() * 100.0))
        for s in SIDES:
            fingertip_min_z_m[s].append(float(world_co[hand_verts[s], 2].min()))

        # 胴体メッシュの BVH を構築して、前腕・手の頂点が胴体の内側に入っていないか測る
        # （法線の裏側＝内向き、かつ最近傍点まで 5 cm 未満のとき貫通深さとして評価）
        verts_vec = [Vector(p) for p in world_co]
        bvh = BVHTree.FromPolygons(verts_vec, torso_polys)
        frame_pen = 0.0
        for s in SIDES:
            s_pen = 0.0
            for vi in arm_verts[s]:
                p = verts_vec[vi]
                loc, normal, _, dist = bvh.find_nearest(p)
                if loc is None or dist > 0.06:
                    continue
                # 外向き法線に対して内側にいる場合 dot(p - loc, normal) < 0
                signed = (p - loc).dot(normal)
                if signed < 0.0:
                    depth_cm = -signed * 100.0
                    if depth_cm > s_pen:
                        s_pen = depth_cm
            if s_pen > max_pen_cm[s]:
                max_pen_cm[s] = s_pen
            if s_pen > frame_pen:
                frame_pen = s_pen
        if frame_pen >= 1.0:
            pen_frames_over_1cm += 1

    return {
        'sole_min_z_cm_min': min(sole_min_z_cm),
        'sole_min_z_cm_max': max(sole_min_z_cm),
        'fingertip_z_m': {s: [min(fingertip_min_z_m[s]), max(fingertip_min_z_m[s])] for s in SIDES},
        'max_arm_torso_penetration_cm': max_pen_cm,
        'penetration_frames_ge_1cm': pen_frames_over_1cm,
    }


def evaluate_idle(rest, fbx_path, names, expected, walk_info):
    """書き出した FBX を読み戻して全合格基準を測定する。"""
    dummy_c = SimpleNamespace(
        rest=rest,
        contacts=((0, N_STEPS), (0, N_STEPS)),
        n=N_STEPS,
    )
    row, audit, _ = check.readback(fbx, WALK_FBX, fbx_path, names, expected, dummy_c, FPS, 0.0)

    # 読み戻し後の全コマの姿勢データ（位置・回転）を取得
    scene = fbx.reset(FPS)
    fbx.import_fbx(fbx_path)
    arm = fbx.one(fbx.objects('ARMATURE'))
    data = fbx.poses(arm, names, N_FRAMES, False)
    pos = data[:, :, :3, 3]
    rot = data[:, :, :3, :3]
    idx = {n: i for i, n in enumerate(names)}

    # 1. ループ & 角速度
    seam_rot_deg = float(check.angle_deg(rot[0], rot[-1]).max())
    hips_pos_all = pos[:, idx['Hips']]
    seam_hips_cm = float(np.linalg.norm(hips_pos_all[-1] - hips_pos_all[0]) * 100.0)
    steps_deg = check.angle_deg(rot[1:], rot[:-1])
    max_step_deg = float(steps_deg.max())
    max_ang_vel_deg_s = max_step_deg * FPS
    max_step_idx = np.unravel_index(steps_deg.argmax(), steps_deg.shape)
    max_vel_bone = names[max_step_idx[1]]
    max_vel_frame = int(max_step_idx[0] + 1)

    # 2. 足・膝・腰幅
    foot_drift_cm = {}
    toe_drift_cm = {}
    knee_deg_range = {}
    toe_yaw_deg = {}
    for s in SIDES:
        f_pos = pos[:, idx[s + 'Foot']]
        t_pos = pos[:, idx[s + 'ToeBase']]
        u_pos = pos[:, idx[s + 'UpLeg']]
        k_pos = pos[:, idx[s + 'Leg']]
        foot_drift_cm[s] = float(np.linalg.norm(f_pos - f_pos[0], axis=1).max() * 100.0)
        toe_drift_cm[s] = float(np.linalg.norm(t_pos - t_pos[0], axis=1).max() * 100.0)
        u_v, l_v = k_pos - u_pos, f_pos - k_pos
        ang = np.degrees(np.arctan2(np.linalg.norm(np.cross(u_v, l_v), axis=1), np.sum(u_v * l_v, axis=1)))
        knee_deg_range[s] = [float(ang.min()), float(ang.max())]
        ft = (t_pos - f_pos)[:, :2]
        yw = np.degrees(np.arctan2(ft[:, 1], ft[:, 0]))
        toe_yaw_deg[s] = [float(yw.min()), float(yw.max())]

    hip_width_m = float(np.linalg.norm(rest['LeftUpLeg']['head'] - rest['RightUpLeg']['head']))
    ankle_dists = np.linalg.norm(pos[:, idx['LeftFoot']] - pos[:, idx['RightFoot']], axis=1)
    ankle_width_m = [float(ankle_dists.min()), float(ankle_dists.max())]

    # 3. 腕（手首高さ・脚中心線からの水平距離・肘角度・肩上下）
    wrist_rel_hips_z_m = {}
    wrist_to_thigh_xy_m = {}
    wrist_to_midline_xy_m = {}
    elbow_range_deg = {}
    shoulder_z_amp_cm = {}
    for s in SIDES:
        w_p = pos[:, idx[s + 'Hand']]
        e_p = pos[:, idx[s + 'ForeArm']]
        a_p = pos[:, idx[s + 'Arm']]
        u_p = pos[:, idx[s + 'UpLeg']]
        f_p = pos[:, idx[s + 'Foot']]
        dz = w_p[:, 2] - hips_pos_all[:, 2]
        wrist_rel_hips_z_m[s] = [float(dz.min()), float(dz.max())]
        # 脚の中心線（UpLeg→Foot の水平位置を手首高さで補間、および単純に UpLeg XY）
        leg_xy = 0.5 * (u_p[:, :2] + f_p[:, :2])
        # 手首 Z 高さでの UpLeg→Leg 線分上の XY
        k_p = pos[:, idx[s + 'Leg']]
        t_z = np.clip((w_p[:, 2] - u_p[:, 2]) / (k_p[:, 2] - u_p[:, 2]), 0.0, 1.0)
        thigh_xy = u_p[:, :2] + t_z[:, None] * (k_p[:, :2] - u_p[:, :2])
        d_thigh = np.linalg.norm(w_p[:, :2] - thigh_xy, axis=1)
        d_mid = np.linalg.norm(w_p[:, :2] - hips_pos_all[:, :2], axis=1)
        wrist_to_thigh_xy_m[s] = [float(d_thigh.min()), float(d_thigh.max())]
        wrist_to_midline_xy_m[s] = [float(d_mid.min()), float(d_mid.max())]
        uv = e_p - a_p
        vv = w_p - e_p
        el_ang = np.degrees(np.arctan2(np.linalg.norm(np.cross(uv, vv), axis=1), np.sum(uv * vv, axis=1)))
        elbow_range_deg[s] = [float(el_ang.min()), float(el_ang.max())]
        shoulder_z_amp_cm[s] = float(np.ptp(a_p[:, 2]) * 50.0)  # 半振幅 ±cm

    # 4. 頭と首・腰・胸の揺れ
    head_pos = pos[:, idx['Head']]
    head_amp_cm = {
        'x': float(np.ptp(head_pos[:, 0]) * 50.0),
        'y': float(np.ptp(head_pos[:, 1]) * 50.0),
        'z': float(np.ptp(head_pos[:, 2]) * 50.0),
    }
    hips_amp_cm = {
        'x': float(np.ptp(hips_pos_all[:, 0]) * 50.0),
        'y': float(np.ptp(hips_pos_all[:, 1]) * 50.0),
        'z': float(np.ptp(hips_pos_all[:, 2]) * 50.0),
    }
    # 首の世界回転揺れ（平均姿勢/休め姿勢からの最大角）
    neck_rest_mat = np.array(rest['neck']['rot'].to_matrix())
    neck_rot = rot[:, idx['neck']]
    neck_from_rest_deg = check.angle_deg(neck_rot, np.broadcast_to(neck_rest_mat, neck_rot.shape))
    neck_sway_max_deg = float(neck_from_rest_deg.max())

    # 胸（Spine）の世界ピッチ・ロール振幅
    spine_rest_mat = np.array(rest['Spine']['rot'].to_matrix())
    spine_rot = rot[:, idx['Spine']]
    spine_delta = spine_rot @ spine_rest_mat.T
    spine_pitch_deg = np.degrees(np.arcsin(np.clip(-spine_delta[:, 2, 0], -1.0, 1.0)))
    spine_roll_deg = np.degrees(np.arctan2(spine_delta[:, 2, 1], spine_delta[:, 2, 2]))
    spine_amp_deg = {
        'pitch': float(np.ptp(spine_pitch_deg) * 0.5),
        'roll': float(np.ptp(spine_roll_deg) * 0.5),
    }

    # 5. スキニング後の足裏高さ・腕貫通
    skin_metrics = measure_skinned_and_penetration(fbx_path, N_FRAMES)

    # 6. 構造チェック（A_hero_CMU_Walk.fbx との一致）
    st = audit['structure']
    structure_ok = (
        st['root'] == ['Hips']
        and st['bones'] == 24
        and st['meshes'] == 0
        and st['names_match']
        and st['hierarchy_matches']
        and st['reference_transforms_match']
        and st['axes_units_match']
        and st['curves'] == 75
        and st['rotations_and_hips_translation_only']
        and st['fps'] == 30.0
        and st['start_frame'] == 0.0
        and st['end_frame'] == float(N_STEPS)
        and st['keys_per_curve'] == [N_FRAMES]
        and audit['roundtrip_error_m'] < 0.0001
        and audit['max_basis_error'] < 0.0001
    )

    # 合格判定
    checks = {
        'loop_seam_rot_0': seam_rot_deg < 1e-4,
        'loop_seam_hips_0': seam_hips_cm < 1e-4,
        'max_ang_vel_le_12_deg_s': max_ang_vel_deg_s <= 12.0,
        'foot_drift_le_0_2_cm': max(foot_drift_cm.values()) <= 0.2 and max(toe_drift_cm.values()) <= 0.2,
        'sole_min_z_in_range': (-0.5 <= skin_metrics['sole_min_z_cm_min'] <= 0.5
                                and -0.5 <= skin_metrics['sole_min_z_cm_max'] <= 0.5),
        'ankle_width_near_hips': all(abs(w - hip_width_m) <= 0.03 for w in ankle_width_m),
        'wrist_height_hips_minus_0_35_pm_0_10': all(
            -0.45 <= lo and hi <= -0.25 for lo, hi in wrist_rel_hips_z_m.values()
        ),
        'wrist_thigh_dist_0_14_to_0_26': all(
            0.14 <= lo and hi <= 0.26 for lo, hi in wrist_to_thigh_xy_m.values()
        ),
        'elbow_flex_8_to_25_deg': all(
            8.0 <= lo and hi <= 25.0 for lo, hi in elbow_range_deg.values()
        ),
        'no_arm_torso_penetration_1cm': skin_metrics['penetration_frames_ge_1cm'] == 0,
        'head_pos_sway_le_0_8_cm': max(head_amp_cm.values()) <= 0.8,
        'neck_rot_sway_le_1_5_deg': neck_sway_max_deg <= 1.5,
        'structure_matches_walk': structure_ok,
    }

    # clips_idle.json 用（hero.json の clips と同じ書式 + speed: 0）
    clip_entry = {
        'name': 'Idle_Calm',
        'seconds': round(DURATION_S, 4),
        'loop': True,
        'speed': 0,
        'avgSpeed': 0.0,
        'hipsY': row['hipsY'],
        'kind': 'idle',
        'frames': row['frames'],
        'input_frames': row['input_frames'],
        'fps': FPS,
        'start_frame': row['start_frame'],
        'end_frame': row['end_frame'],
        'bones': row['bones'],
        'meshes': row['meshes'],
        'fbx': row['fbx'],
        'measured_seconds': row['measured_seconds'],
        'hips_delta_xy_m': row['hips_delta_xy_m'],
        'hips_horizontal_displacement_m': row['hips_horizontal_displacement_m'],
        'hips_height_range_m': row['hips_height_range_m'],
        'max_bone_position_error_m': row['max_bone_position_error_m'],
        'max_basis_error': row['max_basis_error'],
        'loop_max_delta': row['loop_max_delta'],
    }

    report = {
        'blender': bpy.app.version_string,
        'clip': fbx_path.name,
        'fbx_sha256': digest(fbx_path),
        'skin': SKIN.name,
        'skin_sha256': digest(SKIN),
        'source_walk': walk_info,
        'rng_seed': RNG_SEED,
        'phases_rad': PHASES,
        'params': PARAMS,
        'metrics': {
            'loop': {
                'seam_max_bone_deg': seam_rot_deg,
                'seam_hips_pos_cm': seam_hips_cm,
                'max_step_deg': max_step_deg,
                'max_ang_vel_deg_s': max_ang_vel_deg_s,
                'max_vel_bone': max_vel_bone,
                'max_vel_frame': max_vel_frame,
            },
            'feet': {
                'ankle_drift_max_cm': foot_drift_cm,
                'toe_drift_max_cm': toe_drift_cm,
                'sole_min_z_cm': [skin_metrics['sole_min_z_cm_min'], skin_metrics['sole_min_z_cm_max']],
                'hip_width_m': hip_width_m,
                'ankle_width_m': ankle_width_m,
                'knee_flex_deg': knee_deg_range,
                'toe_yaw_deg': toe_yaw_deg,
            },
            'arms': {
                'wrist_rel_hips_z_m': wrist_rel_hips_z_m,
                'fingertip_z_m': skin_metrics['fingertip_z_m'],
                'fingertip_rel_hips_z_m': {
                    s: [skin_metrics['fingertip_z_m'][s][0] - float(hips_pos_all[:, 2].mean()),
                        skin_metrics['fingertip_z_m'][s][1] - float(hips_pos_all[:, 2].mean())]
                    for s in SIDES
                },
                'wrist_to_thigh_xy_m': wrist_to_thigh_xy_m,
                'wrist_to_midline_xy_m': wrist_to_midline_xy_m,
                'elbow_flex_deg': elbow_range_deg,
                'shoulder_z_amp_cm': shoulder_z_amp_cm,
                'max_arm_torso_penetration_cm': skin_metrics['max_arm_torso_penetration_cm'],
                'penetration_frames_ge_1cm': skin_metrics['penetration_frames_ge_1cm'],
                'arm_length_m': {
                    s: float(
                        (rest[s + 'ForeArm']['head'] - rest[s + 'Arm']['head']).length
                        + (rest[s + 'Hand']['head'] - rest[s + 'ForeArm']['head']).length
                    )
                    for s in SIDES
                },
            },
            'head_torso': {
                'head_pos_amp_cm': head_amp_cm,
                'neck_rot_max_deg': neck_sway_max_deg,
                'hips_pos_amp_cm': hips_amp_cm,
                'spine_amp_deg': spine_amp_deg,
            },
            'structure': st,
            'roundtrip_error_m': audit['roundtrip_error_m'],
            'max_basis_error': audit['max_basis_error'],
        },
        'checks': checks,
        'unmet': [k for k, ok in checks.items() if not ok],
        'passed': all(checks.values()),
    }
    return clip_entry, report


def build():
    rest, _, walk_pos, walk_rot = load_clip_world(WALK_FBX)
    walk_rel, walk_info = select_walk_arm_frame(walk_pos, walk_rot)

    # 足裏の最低点が 0.0〜+0.3 cm に入るよう、foot_z_offset を 1 回自動校正する
    foot_z_offset = 0.0010
    for step in range(2):
        hero = cth.open_hero()
        motion = generate_motion(rest, walk_rel, foot_z_offset=foot_z_offset)
        names, expected = cth.export(hero, IDLE_FBX, motion, rest)
        soles = check.skinned_heights(fbx, SKIN, IDLE_FBX, N_FRAMES)
        min_sole_cm = min(soles)
        if 0.05 <= min_sole_cm <= 0.25:
            break
        # 目標 0.12 cm へ補正
        foot_z_offset += (0.12 - min_sole_cm) * 0.01

    clip_entry, report = evaluate_idle(rest, IDLE_FBX, names, expected, walk_info)
    report['foot_z_offset_m'] = foot_z_offset

    CLIPS_JSON.write_text(
        json.dumps([clip_entry], indent=2, ensure_ascii=False, allow_nan=False) + '\n',
        encoding='utf-8',
    )
    REPORT_JSON.write_text(
        json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False) + '\n',
        encoding='utf-8',
    )
    print('IDLE_CALM_BUILT', str(IDLE_FBX))
    print('WALK_FRAME', walk_info['selected_frame'], 'score', walk_info['score_m'])
    print('METRICS', json.dumps(report['metrics'], ensure_ascii=False))
    print('CHECKS', json.dumps(report['checks'], ensure_ascii=False))
    print('UNMET', report['unmet'])


def render_sheet(clips, views=('front', 'side', 'q34'), frames=6):
    out_base = Path(os.environ['TMPDIR']) / 'sheets'
    for view in views:
        out_dir = out_base / view
        check.measure('motion_sheet', SKIN, out_dir, *clips,
                      '--frames', str(frames), '--view', view, '--w', '420', '--h', '520')
    print('SHEETS_WRITTEN', str(out_base))


def main():
    args = mz.args_after_dashes()
    if args == ['--render']:
        render_sheet([IDLE_FBX, ALERT_FBX, CHAT_FBX], views=('front', 'side', 'q34'), frames=6)
        return
    if args:
        raise ValueError(f'Unknown args: {args}')
    build()


if __name__ == '__main__':
    main()
