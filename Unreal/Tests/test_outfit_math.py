import math
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/blender'))
import outfit_math as fit


def apply(matrix, vector):
    return tuple(sum(a*b for a, b in zip(row, vector)) for row in matrix)


class OutfitMathTests(unittest.TestCase):
    def test_skeleton(self):
        self.assertEqual(len(set(fit.BONES.values())), 22)
        self.assertEqual([fit.BONES[k] for k in ('Hips', 'Spine02', 'Spine01', 'Spine', 'neck', 'Head')],
                         ['pelvis', 'spine_02', 'spine_04', 'spine_05', 'neck_01', 'head'])
        for src, dst in (('Left', 'l'), ('Right', 'r')):
            for start, path in (('Shoulder', ['clavicle', 'upperarm', 'lowerarm', 'hand']),
                                ('UpLeg', ['thigh', 'calf', 'foot', 'ball'])):
                node = src + start
                names = [fit.BONES[node]]
                while node in fit.SEGMENTS:
                    node = fit.SEGMENTS[node]
                    names.append(fit.BONES[node])
                self.assertEqual(names, [f'{name}_{dst}' for name in path])

    def test_rotation(self):
        for a, b in [((1, 0, 0), (0, 2, 0)), ((1, 1, 1), (-1, -1, -1)),
                     ((0, 0, -2), (0, 0, -3)), ((0.5, 17.9, -6.8), (0.65, 16, -22.69))]:
            with self.subTest(a=a, b=b):
                r = fit.rotation(a, b)
                self.assertLess(math.dist(apply(r, fit.unit(a)), fit.unit(b)), 1e-8)
                self.assertLess(math.dist(fit.cross(r[0], r[1]), r[2]), 1e-8)
                for row in r:
                    self.assertAlmostEqual(math.hypot(*row), 1)

    def test_length(self):
        self.assertAlmostEqual(fit.SCALE * 166, 180.5)
        self.assertAlmostEqual(fit.length_ratio((3, 4, 0), (0, 0, 10)), 2)
        self.assertAlmostEqual(fit.length_ratio((0, -2, 0), (0, 0, 1)), 0.5)
        for f in (fit.rotation, fit.length_ratio):
            with self.assertRaises(ValueError):
                f((0, 0, 0), (1, 0, 0))

    def test_material_boundary(self):
        hands = [0, .51, .52, .5, 0, 0]
        head = [0, 0, 0, .5, .6, 1]
        self.assertEqual(fit.face_slot([0, 1, 2], hands, head), 'Hands')
        self.assertEqual(fit.face_slot([3, 4, 5], hands, head), 'Head')
        self.assertEqual(fit.face_slot([1, 3, 4], hands, head), 'Body')
        self.assertEqual(fit.face_slot([1, 2, 4, 5], hands, head), 'Body')


if __name__ == '__main__':
    unittest.main()
