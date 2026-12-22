"""Evidence/params.json の mesh と anims について、全頂点を CPU で動かす。"""
import json
import math
from pathlib import Path
import runpy
from statistics import median

import unreal as u

ROOT = Path(u.Paths.project_dir()).resolve().parent


def difference(a, b):
    return a[0]-b[0], a[1]-b[1], a[2]-b[2]


def normal(points, tri):
    a, b, c = (points[i] for i in tri)
    x, y, z = difference(b, a)
    r, s, t = difference(c, a)
    return y*t-z*s, z*r-x*t, x*s-y*r


def reference(points, faces):
    edges, normals = {}, []
    for (a, b, c), slot in faces:
        tri = (a, b, c)
        normals.append((tri, normal(points, tri)))
        for i, j in ((a, b), (b, c), (c, a)):
            key = (min(i, j), max(i, j))
            if key not in edges:
                length = math.dist(points[i], points[j])
                if length < 1e-8:
                    continue
                edges[key] = (length, set())
            edges[key][1].add(slot)
    if not edges:
        raise ValueError('測れる辺がありません')
    return edges, normals


def metrics(points, edges, normals):
    ratios, maxima, grown = [], {}, []
    for (a, b), (length, slots) in edges.items():
        now = math.dist(points[a], points[b])
        ratio = now / length
        if not math.isfinite(ratio):
            raise ValueError(f'辺 {a}, {b} の長さが不正です')
        ratios.append(ratio)
        grown.append((now - length, length, a, b, sorted(slots)))
        for slot in slots:
            maxima[slot] = max(maxima.get(slot, 0.), ratio)
    flipped = collapsed = 0
    for tri, before in normals:
        after = normal(points, tri)
        if math.hypot(*before) < 1e-12 or math.hypot(*after) < 1e-12:
            collapsed += 1
        elif sum(x*y for x, y in zip(before, after)) < 0.:
            # 部品座標の比較なので、体ごと 90 度を超えて回った面も含む。
            flipped += 1
    ratios.sort()
    # 倍率は、もとが 1mm の辺だと 60 倍でも 6cm にならない。画で裂けて見えるかは伸びた長さ（cm）で決まる。
    grown.sort(reverse=True)
    worst = [dict(grew_cm=round(g, 2), rest_cm=round(n, 2), at=[round(v, 1) for v in points[a]], slots=k)
             for g, n, a, _, k in grown[:5]]
    grew = dict(max=round(grown[0][0], 2), over_2cm=sum(g > 2. for g, *_ in grown),
                over_4cm=sum(g > 4. for g, *_ in grown))
    ratio = dict(median=median(ratios), p99=ratios[math.ceil(.99*len(ratios))-1], max=ratios[-1])
    return dict(grew_cm=grew, worst=worst, edge_ratio=ratio, flipped_faces=flipped,
                degenerate_faces=collapsed, slot_max_ratio=maxima)


def delta_matrix(rest, pose):
    # UE の回転と拡縮の順序を保ち、Python との往復は骨あたり 4 点に限る。
    def moved(x, y, z):
        local = u.MathLibrary.inverse_transform_location(rest, u.Vector(x, y, z))
        v = u.MathLibrary.transform_location(pose, local)
        return v.x, v.y, v.z

    t = moved(0, 0, 0)
    return (difference(moved(1, 0, 0), t), difference(moved(0, 1, 0), t),
            difference(moved(0, 0, 1), t), t)


def pose_matrices(asset, animation, time, bones):
    if not 0 <= time <= animation.get_play_length():
        raise ValueError(f'{animation.get_name()} の時刻が範囲外です {time} 秒')
    options = u.AnimPoseEvaluationOptions()
    options.optional_skeletal_mesh = asset
    ext = u.AnimPoseExtensions
    pose = ext.get_anim_pose_at_time(animation, time, options)
    if not ext.is_valid(pose):
        raise RuntimeError(f'姿勢を取得できません {animation.get_name()} {time}')
    names = {str(n) for n in ext.get_bone_names(pose)}
    matrices = {}
    for index, bone in bones.items():
        if str(bone.name) not in names:
            raise ValueError(f'{animation.get_name()} の姿勢に {bone.name} がありません')
        current = ext.get_bone_pose(pose, bone.name, u.AnimPoseSpaces.WORLD)
        matrices[index] = delta_matrix(bone.world_transform, current)
    return matrices


def skin(points, weights, matrices):
    result = {}
    for i, (x, y, z) in points.items():
        px = py = pz = 0.
        for bone, weight in weights[i]:
            a, b, c, t = matrices[bone]
            px += weight * (t[0] + a[0]*x + b[0]*y + c[0]*z)
            py += weight * (t[1] + a[1]*x + b[1]*y + c[1]*z)
            pz += weight * (t[2] + a[2]*x + b[2]*y + c[2]*z)
        result[i] = (px, py, pz)
    return result


def measure(params):
    # 命令箱でも同じメッシュ読み取りを使い、資産の作成処理は起動しない。
    tools = runpy.run_path(str(ROOT / 'Scripts/Editor/build_outfit.py'))
    asset = tools['load'](params['mesh'])
    mesh, names = tools['copy_mesh'](asset, True)
    points, faces = tools['geometry'](mesh, names)
    info = tools['bone_info'](mesh)
    weights, bones = {}, {}
    for i in points:
        items = tools['read_weights'](mesh, i)
        total = sum(w for _, w in items)
        if abs(total - 1) > 1e-4 or len(items) > 8:
            raise ValueError(f'頂点 {i} の重みが不正です {items}')
        weights[i] = [(b, w/total) for b, w in items if w > 0]
        for b, _ in weights[i]:
            bones[b] = info[b]
    edges, normals = reference(points, faces)
    poses = []
    if not params['anims']:
        raise ValueError('計測する動きと時刻が必要です')
    for path, seconds in params['anims']:
        matrices = pose_matrices(asset, tools['load'](path), float(seconds), bones)
        stats = metrics(skin(points, weights, matrices), edges, normals)
        poses.append(dict(anim=path, time=float(seconds), **stats))
    return dict(mesh=params['mesh'], vertices=len(points), edges=len(edges), faces=len(faces),
                sampled_fraction=1., poses=poses)


if __name__ == '__main__':
    try:
        RESULT = measure(json.loads((ROOT / 'Evidence/params.json').read_text(encoding='utf-8')))
        print('ZANKA_PY_RESULT', json.dumps(RESULT, ensure_ascii=False, allow_nan=False))
    finally:
        print('ZANKA_PY_DONE')
