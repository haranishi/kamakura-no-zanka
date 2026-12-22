"""切り抜きの絵が無い草のために、黒い背景の色画像から「切り抜き」と「背景を葉の色で埋めた色」を作る。

使い方: python3 Tools/cut_leaves.py（出力は Assets/Procedural/Leaves/。このあと Scripts/Editor/build_foliage_tint.py が取り込む）
Poly Haven の grass_bermuda_01 は、形が葉に沿っておらず、面の 4 分の 3 が黒い背景に掛かる。
色だけ貼ると黒い板に見え、遠くでは縮小した絵に背景の黒が混ざって葉まで黒くなる。
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
PLANTS = ['grass_bermuda_01']


def spread(color, weight):
    """重みが 0 の画素を、近い葉の色で埋める。縮小した絵から順に戻すので、葉から離れるほどぼけた色になる。"""
    if len(weight) == 1:
        return color / np.maximum(weight, 1e-6)

    def half(a):
        return a.reshape(len(a) // 2, 2, len(a) // 2, 2, -1).mean((1, 3))
    far = spread(half(color), half(weight)).repeat(2, 0).repeat(2, 1)
    return np.where(weight > 0, color / np.maximum(weight, 1e-6), far)


def cut(image):
    """一辺が 2 の累乗の正方形の絵から、(背景を埋めた色, 切り抜き) を返す。"""
    rgb = np.asarray(image.convert('RGB'))
    light = Image.fromarray(rgb.max(2))
    # 縁の画素には背景の黒が混ざっている。色を採るのは、ひと回り内側だけ。
    inside = np.asarray(light.filter(ImageFilter.MinFilter(3)))[..., None] > 40
    filled = spread(rgb * inside.astype(float), inside.astype(float))
    alpha = np.clip((np.asarray(light).astype(float) - 6) / 30, 0, 1)
    return Image.fromarray(np.round(filled).astype(np.uint8)), Image.fromarray(np.round(alpha * 255).astype(np.uint8))


def main():
    out = ROOT / 'Assets/Procedural/Leaves'
    out.mkdir(parents=True, exist_ok=True)
    for name in PLANTS:
        source, = (ROOT / 'Assets/ThirdParty/polyhaven' / name / 'textures').glob(name + '_diff_*.jpg')
        for kind, image in zip(('diff', 'alpha'), cut(Image.open(source))):
            image.save(out / ('T_%s_cut_%s.png' % (name, kind)))
        print(name)


if __name__ == '__main__':
    main()
