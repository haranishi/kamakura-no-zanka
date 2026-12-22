"""黒い背景の草の絵から、切り抜きと、縮小しても黒くならない色が作れるかを確かめる。"""
from pathlib import Path
import sys
import unittest

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'Tools'))
from cut_leaves import cut


class Leaves(unittest.TestCase):
    def test_background_is_cut_and_filled(self):
        rgb = np.zeros((64, 64, 3), np.uint8)
        rgb[8:56, 20:28] = 60, 110, 40
        rgb[8:56, 40:46] = 150, 120, 60
        rgb[8:56, 28] = 12, 22, 8  # 背景の黒が混ざった縁
        color, alpha = (np.asarray(im).astype(int) for im in cut(Image.fromarray(rgb)))
        self.assertTrue((alpha[10:54, 22:26] == 255).all())
        self.assertTrue((alpha[:, :18] == 0).all() and (alpha[:, 32:38] == 0).all())
        self.assertGreater(alpha[30, 28], 0)
        self.assertLess(alpha[30, 28], 255)
        self.assertEqual(tuple(color[30, 24]), (60, 110, 40))
        self.assertEqual(tuple(color[30, 43]), (150, 120, 60))
        self.assertGreater(color.max(2).min(), 100)  # 背景も縁も、葉と同じ明るさ
        self.assertLess(abs(color[30, 16] - (60, 110, 40)).max(), 2)


if __name__ == '__main__':
    unittest.main()
