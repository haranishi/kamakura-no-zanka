#!/usr/bin/env python3
"""preview_anims.py が撮ったコマを、動きごとに横一列へ並べた一覧にする。
使い方: python3 Tools/anim_sheet.py <コマの置き場> <出力.jpg> [1列の幅px=300] [1枚あたりの行数=8]
1 枚に入りきらない分は <出力>_2.jpg … と続ける。画像処理に PIL が要るので python3 -I では流さない。"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

src, out = Path(sys.argv[1]), Path(sys.argv[2])
cell_w = int(sys.argv[3]) if len(sys.argv) > 3 else 300
rows_per = int(sys.argv[4]) if len(sys.argv) > 4 else 8
shots = json.loads((src / 'done.json').read_text(encoding='utf-8'))['shots']
clips = {}
for s in shots:
    clips.setdefault(s['clip'], []).append(s)
names = list(clips)
pages = [names[i:i + rows_per] for i in range(0, len(names), rows_per)]
for pi, page in enumerate(pages):
    rows = []
    for name in page:
        frames = []
        for s in clips[name]:
            if not s['file']:
                continue
            im = Image.open(src / s['file']).convert('RGB')
            w, h = im.size
            side = min(w, h)
            im = im.crop(((w - side) // 2, 0, (w - side) // 2 + side, side)).resize((cell_w, cell_w))
            d = ImageDraw.Draw(im)
            d.rectangle((0, 0, 70, 14), fill=(0, 0, 0))
            d.text((3, 2), '%.2fs' % s['t'], fill=(255, 255, 255))
            frames.append(im)
        if not frames:
            continue
        row = Image.new('RGB', (cell_w * len(frames), cell_w + 18), (20, 20, 20))
        ImageDraw.Draw(row).text((4, 3), name, fill=(255, 220, 120))
        for i, im in enumerate(frames):
            row.paste(im, (i * cell_w, 18))
        rows.append(row)
    if not rows:
        continue
    sheet = Image.new('RGB', (max(r.width for r in rows), sum(r.height for r in rows)), (0, 0, 0))
    y = 0
    for r in rows:
        sheet.paste(r, (0, y))
        y += r.height
    target = out if pi == 0 else out.with_name('%s_%d%s' % (out.stem, pi + 1, out.suffix))
    sheet.save(target, quality=85)
    print('saved', target, sheet.size)
