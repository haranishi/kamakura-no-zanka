"""Meshy の基準姿勢から Manny への対応と、骨ごとの独立な変形。"""
from math import hypot

SCALE = 180.5 / 166.0
SLOTS = ('Body', 'Hands', 'Head')

# Spine02 が腰側。Manny は背骨が 5 本あり、胸の分岐は 05。
BONES = {
    'Hips': 'pelvis', 'Spine02': 'spine_02', 'Spine01': 'spine_04',
    'Spine': 'spine_05', 'neck': 'neck_01', 'Head': 'head',
}
SEGMENTS = {}
for side, suffix in (('Left', '_l'), ('Right', '_r')):
    for chain in (
        (('Shoulder', 'clavicle'), ('Arm', 'upperarm'), ('ForeArm', 'lowerarm'), ('Hand', 'hand')),
        (('UpLeg', 'thigh'), ('Leg', 'calf'), ('Foot', 'foot'), ('ToeBase', 'ball')),
    ):
        BONES.update((side + key, name + suffix) for key, name in chain)
        SEGMENTS.update((side + a[0], side + b[0]) for a, b in zip(chain, chain[1:]))


def unit(v):
    length = hypot(*v)
    if length < 1e-9:
        raise ValueError('長さ 0 の骨は向きを決められません')
    return tuple(x / length for x in v)


def length_ratio(source, target):
    a, b = hypot(*source), hypot(*target)
    if min(a, b) < 1e-9:
        raise ValueError('長さ 0 の骨は伸縮できません')
    return b / a


def cross(a, b):
    x, y, z = a
    u, v, w = b
    return y*w-z*v, z*u-x*w, x*v-y*u


def rotation(source, target):
    """右手系の列ベクトルに左から掛ける最短回転。"""
    a, b = unit(source), unit(target)
    axis = cross(a, b)
    s = hypot(*axis)
    c = max(-1., min(1., sum(x*y for x, y in zip(a, b))))
    if s < 1e-9:
        # 反平行のときも元の軸に垂直な回転軸を選ぶ。
        i = min(range(3), key=lambda k: abs(a[k]))
        axis = cross(a, tuple(float(j == i) for j in range(3)))
        s = 0.
    x, y, z = n = unit(axis)
    skew = ((0, -z, y), (z, 0, -x), (-y, x, 0))
    return tuple(tuple(c * (i == j) + (1-c)*n[i]*n[j] + s*skew[i][j]
                       for j in range(3)) for i in range(3))


def face_slot(vertices, hands, head):
    # 境目では、重みが半分を超えた頂点の過半数で決める。
    for slot, weights in (('Hands', hands), ('Head', head)):
        if sum(int(weights[i] > 0.5) for i in vertices) * 2 > len(vertices):
            return slot
    return 'Body'
