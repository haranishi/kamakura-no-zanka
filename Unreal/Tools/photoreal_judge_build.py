"""写真とUE静止画を同じ処理で混ぜ、符号つきの2枚の一覧にする（盲検用）。使い方: python3 Tools/photoreal_judge_build.py <UE接頭辞> <出力名の接尾辞>
採点は photoreal_score.py。比べに使う実写は Evidence/tmp/photoreal_eval/real_raw（社内の評価だけ・再配布しない・出どころは SOURCES.md）。"""
import json, random, sys, os, zlib
from PIL import Image, ImageDraw, ImageFont
BASE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'Evidence')
REAL = BASE + '/tmp/photoreal_eval/real_raw/real_%02d.jpg'
real_ids = [1, 2, 4, 5, 6, 7, 9, 11]
prefix, tag = sys.argv[1], sys.argv[2]
ue_names = ['overlook', 'walk', 'elder', 'stragglers', 'jochiji_gate']
out_dir = BASE + '/tmp/photoreal_eval/judge_' + tag
os.makedirs(out_dir, exist_ok=True)
rng = random.Random(20261221 if tag == 'base0' else zlib.crc32(tag.encode()))
items = [('real', REAL % i, 'real_%02d' % i) for i in real_ids] + [('ue', BASE + '/stills/%s_%s.png' % (prefix, n), 'ue_' + n) for n in ue_names]
def prep(path):
    im = Image.open(path).convert('RGB')
    w, h = im.size
    th = round(w * 9 / 16)
    if th <= h:
        top = (h - th) // 2; im = im.crop((0, top, w, top + th))
    else:
        tw = round(h * 16 / 9); left = (w - tw) // 2; im = im.crop((left, 0, left + tw, h))
    im = im.resize((960, 540), Image.LANCZOS)
    # 同じ圧縮を通して、出どころの癖を揃える
    import io
    b = io.BytesIO(); im.save(b, 'JPEG', quality=90); b.seek(0)
    return Image.open(b).convert('RGB')
codes = []
letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
while len(codes) < len(items):
    c = rng.choice(letters) + str(rng.randint(2, 9))
    if c not in codes: codes.append(c)
order = list(range(len(items))); rng.shuffle(order)
key = {}
cells = []
for k, idx in enumerate(order):
    kind, path, name = items[idx]
    key[codes[k]] = {'kind': kind, 'name': name}
    cells.append((codes[k], prep(path)))
try:
    font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 34)
except Exception:
    font = ImageFont.load_default()
half = (len(cells) + 1) // 2
sheets = [cells[:half], cells[half:]]
for si, sc in enumerate(sheets):
    rows = (len(sc) + 1) // 2
    sheet = Image.new('RGB', (960 * 2, 540 * rows), (0, 0, 0))
    d = ImageDraw.Draw(sheet)
    for i, (code, im) in enumerate(sc):
        x, y = (i % 2) * 960, (i // 2) * 540
        sheet.paste(im, (x, y))
        d.rectangle((x + 8, y + 8, x + 70, y + 50), fill=(0, 0, 0))
        d.text((x + 14, y + 10), code, fill=(255, 255, 255), font=font)
    sheet.save('%s/sheet_%s.jpg' % (out_dir, 'ab'[si]), quality=92)
json.dump(key, open(BASE + '/tmp/photoreal_eval/key_%s.json' % tag, 'w'), ensure_ascii=False, indent=1)
print(out_dir, [len(s) for s in sheets])
