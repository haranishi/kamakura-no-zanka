# cmu_to_hero 専用。書き出した FBX を読み直し、既存の計測器を同じ Blender 内で実行する。
import json
import runpy
import sys
from pathlib import Path

import bpy
import numpy as np


HERE = Path(__file__).resolve().parent
SIDES = ('Left', 'Right')


def measure(script, *params):
    old = sys.argv
    try:
        path = str(HERE / (script+'.py'))
        sys.argv = [path, '--', *map(str, params)]
        return runpy.run_path(path, run_name='__main__')
    finally:
        sys.argv = old


def fidelity(skin, clip, bvh, window, dest):
    result = measure('retarget_fidelity', skin, clip, bvh, *window, '--json', dest)
    data = json.loads(dest.read_text())
    if data != result['report']:
        raise ValueError(('fidelity result mismatch', clip.name))
    return data, result


def diagnose(skin, clip, bvh, dest):
    # 旧走りの各サンプルで CMU の上腕・前腕の方向を保ち、長さの比だけを置き換える。
    info, run = fidelity(skin, clip, bvh, (53, 143), dest)
    def length(v):
        return np.linalg.norm(v, axis=1)

    def unit(v):
        return v/length(v)[:, None]

    def angle(u, v):
        return np.degrees(np.arccos(np.sum(unit(u)*unit(v), axis=1).clip(-1, 1)))

    result = {}
    for tag in 'LR':
        def points(series):
            elbow = np.array([v['elbow'+tag] for v in series])
            wrist = np.array([v['hand'+tag] for v in series])
            return elbow, wrist-elbow

        upper, lower = points(run['src_c'])
        human = run['hero_c']
        phase = run['shift']
        a, b = points(human[phase:]+human[:phase])
        cm = run['LEN']['hero']['arm'+tag]*100
        predicted = unit(upper)*length(a)[0] + unit(lower)*length(b)[0]
        result[tag] = dict(upper_direction_mean_deg=float(angle(upper, a).mean()),
                           forearm_direction_mean_deg=float(angle(lower, b).mean()),
                           elbow_lower_bound_cm=float(cm*abs(length(upper)[0]-length(a)[0])),
                           proportions_only_hand_mean_cm=float(cm*length(predicted-upper-lower).mean()),
                           residual_hand_mean_cm=float(cm*length(predicted-a-b).mean()))
    return dict(measured=info, direction_test=result)


def signature(fbx, path):
    tree, _ = fbx.parse_fbx.parse(str(path))
    props = fbx.child(fbx.child(tree, b'GlobalSettings'), b'Properties70')
    axes = {p.props[0].decode(): p.props[-1] for p in props.elems
            if p.props[0].startswith((b'UpAxis', b'FrontAxis', b'CoordAxis'))}
    links = fbx.child(tree, b'Connections').elems
    models = {}
    defaults = {}
    curves = []
    for node in fbx.child(tree, b'Objects').elems:
        if node.id == b'Model':
            name = node.props[1].split(b'\0')[0].decode()
            models[node.props[0]] = name
            defaults[name] = [p.props for p in fbx.child(node, b'Properties70').elems]
        if node.id == b'AnimationCurve':
            curves.append(len(fbx.child(node, b'KeyTime').props[0]))
    targets = [(models[c.props[2]], c.props[3]) for c in links
               if c.props[0] == b'OP' and c.props[2] in models]
    parents = {models[c.props[1]]:models.get(c.props[2]) for c in links
               if c.props[0] == b'OO' and c.props[1] in models}
    return axes, defaults, targets, curves, parents


def angle_deg(a, b):
    # 正規直交化してから相対回転の sin, cos を得る。微小な角度でも丸めで 0.1 度にならない。
    def rigid(m):
        u, _, v = np.linalg.svd(m)
        return u @ v
    d = rigid(a).swapaxes(-2, -1) @ rigid(b)
    sine = np.linalg.norm(d-d.swapaxes(-2, -1), axis=(-2, -1))/np.sqrt(8.)
    cosine = (np.trace(d, axis1=-2, axis2=-1)-1.)*.5
    return np.degrees(np.arctan2(sine, cosine))


def readback(fbx, reference, dest, names, expected, c, fps, speed):
    axes, defaults, targets, curves, tree = signature(fbx, dest)
    ref_axes, ref_defaults, _, _, ref_tree = signature(fbx, reference)
    scene = fbx.reset(fps)
    units = fbx.import_fbx(dest)
    arm = fbx.one(fbx.objects('ARMATURE'))
    action = fbx.one(bpy.data.actions)
    start, end = action.frame_range
    parents = fbx.parents(arm)
    tracks = [(n, b'Lcl Rotation') for n in names]+[('Hips', b'Lcl Translation')]
    structure = dict(reference=reference.name, root=[n for n in parents if not parents[n]],
                     bones=len(parents), meshes=len(fbx.objects('MESH')), axes=axes, units=units,
                     names_match=set(defaults) == set(ref_defaults),
                     hierarchy_matches=parents == tree == ref_tree == {n:v['parent'] for n, v in c.rest.items()},
                     reference_transforms_match=defaults == ref_defaults,
                     axes_units_match=axes == ref_axes and units == fbx.inspect_fbx(reference),
                     curves=len(curves), rotations_and_hips_translation_only=sorted(targets) == sorted(tracks),
                     keys_per_curve=sorted(set(curves)), fps=scene.render.fps/scene.render.fps_base,
                     start_frame=start, end_frame=end)
    data = fbx.poses(arm, names, len(expected), False)
    pos = data[:, :, :3, 3]
    rot = data[:, :, :3, :3]
    root = pos[:, names.index('Hips')]
    seam = dict(max_bone_deg=float(angle_deg(rot[0], rot[-1]).max()),
                hips_height_cm=float(abs(root[-1, 2]-root[0, 2])*100),
                max_matrix_delta=float(np.abs(data[0]-data[-1]).max()))
    steps = angle_deg(rot[1:], rot[:-1])
    index = np.unravel_index(steps.argmax(), steps.shape)
    timings = dict(max_step_deg=float(steps.max()), bone=names[index[1]], frame=int(index[0]+1))
    feet = {}
    forward = []
    for side, (a, b) in zip(SIDES, c.contacts):
        foot = pos[:, names.index(side+'Foot')]
        hip = pos[:, names.index(side+'UpLeg')]
        knee = pos[:, names.index(side+'Leg')]
        toe = pos[:, names.index(side+'ToeBase')]
        axis = (toe-foot)[a:b+1, :2].mean(axis=0)
        forward.append(float(np.degrees(np.arctan2(axis[1], axis[0]))))
        stance = foot[a:b+1].copy()
        stance[:, 0] += np.arange(b-a+1)*speed/fps
        rest = c.rest[side+'Foot']['head'].z
        u, v = knee-hip, foot-knee
        angles = np.arctan2(np.linalg.norm(np.cross(u, v), axis=1), np.sum(u*v, axis=1))
        feet[side] = dict(contact_frames=[a, b], standing_z_m=rest,
                          min_z_m=float(foot[:, 2].min()), min_above_standing_cm=float((foot[:, 2].min()-rest)*100),
                          stance_z_range_cm=float(np.ptp(stance[:, 2])*100),
                          stance_xy_drift_cm=float(np.linalg.norm(np.ptp(stance[:, :2], axis=0))*100),
                          min_toe_z_m=float(toe[:, 2].min()),
                          knee_flexion_min_deg=float(np.degrees(angles.min())))
    structure['stance_toe_yaw_from_positive_x_deg'] = forward
    err_m = float(np.linalg.norm(pos-expected[:, :, :3, 3], axis=2).max())
    basis = float(np.abs(rot-expected[:, :, :3, :3]).max())
    xy = root[-1, :2]-root[0, :2]
    row = dict(name=dest.stem.removeprefix('A_hero_'), seconds=round(c.n/fps, 4), loop=True,
               hipsY=[round(float(root[:, 2].min()), 4), round(float(root[:, 2].max()), 4)], kind='cycle',
               avgSpeed=round(speed, 4),
               contacts={s.lower():[[round(a/c.n, 5), round(b/c.n, 5)]] for s, (a, b) in zip(SIDES, c.contacts)},
               frames=len(data), input_frames=len(expected), fps=fps, start_frame=int(start), end_frame=int(end),
               bones=len(parents), meshes=structure['meshes'], fbx=units, measured_seconds=c.n/fps,
               hips_delta_xy_m=xy.tolist(), hips_horizontal_displacement_m=float(np.linalg.norm(xy)),
               hips_height_range_m=[float(root[:, 2].min()), float(root[:, 2].max())],
               max_bone_position_error_m=err_m, max_basis_error=basis, loop_max_delta=seam['max_matrix_delta'])
    audit = dict(structure=structure, seam=seam, ankles=feet, max_rotation_step=timings,
                 max_hips_xy_m=float(np.linalg.norm(root[:, :2], axis=1).max()),
                 roundtrip_error_m=err_m, max_basis_error=basis)
    # Spine02→neck の鉛直からの傾きを測り、通常歩行の同じフレームと比較する。
    back = pos[:, names.index('neck')]-pos[:, names.index('Spine02')]
    lean = np.degrees(np.arctan2(back[:, 0], back[:, 2]))
    profile = dict(root_height=root[:, 2], lean=lean)
    return row, audit, profile


def skinned_heights(fbx, skin, clip, frames):
    # 立ち姿の足首の高さを通っても足裏が床に入ることがある。描画せず変形後の頂点を調べる。
    scene = fbx.reset(30)
    fbx.import_fbx(skin)
    body = fbx.one(fbx.objects('ARMATURE'))
    mesh = fbx.one(fbx.objects('MESH'))
    fbx.import_fbx(clip)
    action = fbx.one(bpy.data.actions)
    bag = fbx.curves(action)
    for fc in list(bag):
        if not fc.data_path.startswith('pose.bones'):
            bag.remove(fc)
    body.animation_data_create()
    body.animation_data.action = action
    body.animation_data.action_slot = action.slots[0]
    soles = []
    for i in range(frames):
        scene.frame_set(i)
        soles.append(float(fbx.bounds(mesh)[0, 2]*100))
    return soles


def compare_crouch(walk, crouch):
    drop = (walk['root_height']-crouch['root_height'])*100
    lean = crouch['lean']-walk['lean']
    return dict(hips_drop_cm=[float(drop.min()), float(drop.max())],
                added_lean_deg=[float(lean.min()), float(lean.max())])


def evaluate(report, row):
    # 生の計測結果とは分けて判定する。計測器が接地区間を取れないときは不合格。
    sheet = report['motion_sheet']
    fidelity = report['fidelity']
    axes = report['structure']
    flags = {}
    lr = [sheet['stance_back_speed_m_s_'+s] for s in ('left', 'right')]
    if all(speed is not None and speed > 0 for speed in lr):
        report['speed_difference_percent'] = 200*abs(lr[0]-lr[1])/sum(lr)
    else:
        report['speed_difference_percent'] = None
    flags['speed_difference'] = (report['speed_difference_percent'] is not None and
                                 report['speed_difference_percent'] <= 5)
    measured = sheet['natural_speed_m_s']
    flags['avgSpeed'] = measured is not None and abs(measured-row['avgSpeed']) < .005
    for side in SIDES:
        foot = report['ankles'][side]
        drift = sheet.get('stance_drift_max_cm_'+side.lower())
        flags[side+'_drift'] = drift is not None and drift <= 2 and foot['stance_xy_drift_cm'] <= 2
        flags[side+'_height'] = foot['stance_z_range_cm'] <= 1 and foot['min_above_standing_cm'] >= -1
    flags['seam'] = report['seam']['max_bone_deg'] <= .5 and report['seam']['hips_height_cm'] <= .2
    flags['in_place'] = report['max_hips_xy_m'] < .00001
    flags['timing'] = (abs(report['seconds_ratio']-1) <= .02 and axes['fps'] == sheet['fps'] == 30
                       and axes['start_frame'] == 0 and axes['end_frame'] == row['frames']-1
                       and axes['keys_per_curve'] == [row['frames']] and sheet['frames'] == row['frames'])
    flags['structure'] = (axes['root'] == ['Hips'] and axes['bones'] == 24 and axes['meshes'] == 0
                          and axes['names_match'] and axes['hierarchy_matches'] and axes['axes_units_match']
                          and axes['reference_transforms_match'] and axes['curves'] == 75
                          and axes['rotations_and_hips_translation_only']
                          and all(abs(d) < .1 for d in axes['stance_toe_yaw_from_positive_x_deg']))
    flags['roundtrip'] = report['roundtrip_error_m'] < .0001 and report['max_basis_error'] < .0001
    cr = fidelity['hand_midline_cross_armlen']
    report['midline_delta'] = round(abs(cr['hero']-cr['src']), 6)
    errors = fidelity['effectors']
    faithful = dict(midline=report['midline_delta'] <= .04)
    for joint, mean, peak in [('hand', 3, 6), ('elbow', 3, None), ('foot', 2.5, 5), ('knee', 3, None)]:
        for s in 'LR':
            e = errors[joint+s]
            faithful[joint+s] = e['mean_cm'] <= mean and (peak is None or e['max_cm'] <= peak)
    # 派生動作についても直立歩行との誤差を省かず載せ、腰の下げ幅と前傾を別に判定する。
    report['vs_bvh'] = faithful
    if 'crouch' in report:
        crouch = report['crouch']
        flags['lowered'] = all(20 <= v <= 25 for v in crouch['hips_drop_cm'])
        flags['lean'] = all(15 <= v <= 20 for v in crouch['added_lean_deg'])
        flags['shorter_stride'] = 0 < crouch['stride_ratio'] < 1
        flags['flexed'] = all(f['knee_flexion_min_deg'] > 0 for f in report['ankles'].values())
    else:
        flags.update(faithful)
    report['checks'] = flags
    report['unmet'] = [name for name, ok in flags.items() if not ok]
    report['passed'] = all(flags.values())
