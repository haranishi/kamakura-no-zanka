# 連続画像から、主人公のまわりを切り出した「コマ送りの一覧」を作る。
# 使い方: python3 reel_sheet.py <rec_ラベルのフォルダ> <出力.png> <開始コマ> <終了コマ> [--step 1] [--cols 8] [--box x0,y0,x1,y1] [--scale 0.75]
# コマは 30 コマ/秒の番号（f00080 = 2.67 秒）。ラベルに秒を入れる。
import argparse, glob, os
from PIL import Image, ImageDraw
ap = argparse.ArgumentParser(); ap.add_argument('dir'); ap.add_argument('out'); ap.add_argument('a', type=int); ap.add_argument('b', type=int)
ap.add_argument('--step', type=int, default=1); ap.add_argument('--cols', type=int, default=8)
ap.add_argument('--box', default='420,300,720,720'); ap.add_argument('--scale', type=float, default=0.75)
ap.add_argument('--fps', type=float, default=30)
a = ap.parse_args()
box = tuple(int(v) for v in a.box.split(','))
tiles = []
for i in range(a.a, a.b + 1, a.step):
    f = os.path.join(a.dir, f'f{i:05d}.png')
    if not os.path.exists(f): continue
    im = Image.open(f).convert('RGB').crop(box)
    im = im.resize((int(im.width * a.scale), int(im.height * a.scale)), Image.LANCZOS)
    d = ImageDraw.Draw(im); d.rectangle((0, 0, 78, 13), fill=(0, 0, 0)); d.text((2, 1), f'{i/a.fps:5.2f}s #{i}', fill=(255, 255, 0))
    tiles.append(im)
cols = min(a.cols, len(tiles)); rows = (len(tiles) + cols - 1) // cols
W, H = tiles[0].size
sheet = Image.new('RGB', (cols * W, rows * H), (20, 20, 20))
for k, t in enumerate(tiles): sheet.paste(t, ((k % cols) * W, (k // cols) * H))
sheet.save(a.out); print(a.out, sheet.size, len(tiles))
