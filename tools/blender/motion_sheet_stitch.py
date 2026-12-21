"""motion_sheet.py の出力（<フォルダ>/<動き>/f00.png …）を、動きごとに横 1 列の台紙へ並べる。

実行: python3 tools/blender/motion_sheet_stitch.py <motion_sheet.py の出力フォルダ> [出力の台紙 PNG（既定: <フォルダ>/sheet.png）]
各動きの行に、名前・秒数・腰の高さの範囲・足の後ろ向きの速さ（左右）を書く。
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

root = Path(sys.argv[1])
out = Path(sys.argv[2]) if len(sys.argv) > 2 else root / 'sheet.png'
rows = []
for d in sorted(p for p in root.iterdir() if p.is_dir() and (p / 'f00.png').exists()):
    cells = [Image.open(f).convert('RGB') for f in sorted(d.glob('f*.png'))]
    info = json.loads((d / 'info.json').read_text(encoding='utf-8')) if (d / 'info.json').exists() else {}
    rows.append((d.name, cells, info))
if not rows:
    sys.exit('台紙にする画がありません: %s' % root)
w, h = rows[0][1][0].size
label_h = 34
sheet = Image.new('RGB', (w * max(len(c) for _, c, _ in rows), (h + label_h) * len(rows)), (24, 24, 24))
draw = ImageDraw.Draw(sheet)
for r, (name, cells, info) in enumerate(rows):
    y = r * (h + label_h)
    text = '%s  %ss  腰Z %s  travel %s  stance back L/R %s/%s' % (
        name, info.get('seconds'), info.get('hips_z_range_m'), info.get('hips_travel_m'),
        info.get('stance_back_speed_m_s_left'), info.get('stance_back_speed_m_s_right'))
    draw.text((8, y + 8), text, fill=(235, 235, 235))
    for c, im in enumerate(cells):
        sheet.paste(im, (c * w, y + label_h))
        draw.text((c * w + 6, y + label_h + 4), '%d/%d' % (c, len(cells)), fill=(255, 220, 120))
out.parent.mkdir(parents=True, exist_ok=True)
sheet.save(out)
print('SHEET', out, sheet.size)
