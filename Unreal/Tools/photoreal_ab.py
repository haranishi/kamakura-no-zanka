#!/usr/bin/env python3
"""対比の盲検（どちらが写真らしいか）。UEの静止画を、前後の2つの版で同じ画角ごとに左右ランダムに並べる。
作る:   python3 Tools/photoreal_ab.py build <版A> <版B> <ラベル>      例: build base0 look5 r1   （Evidence/stills/<版>_<画角>.png を使う）
採点:   python3 -I Tools/photoreal_ab.py score <ラベル> <answer.md>...
画は Evidence/tmp/photoreal_eval/ab_<ラベル>/pairs_[12].jpg、鍵は Evidence/tmp/photoreal_eval/ab_key_<ラベル>.json（判定者に見せない）。
判定者の答え: {"pairs":[{"id":"P1","more_photographic":"left|right","confidence":0-100,"reason":"..."}]}"""
import io
import json
import random
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EV = ROOT / 'Evidence'
CAMS = ['overlook', 'walk', 'elder', 'stragglers', 'jochiji_gate']


def prep(path):
    from PIL import Image
    im = Image.open(path).convert('RGB')
    w, h = im.size
    th = round(w * 9 / 16)
    if th <= h:
        top = (h - th) // 2
        im = im.crop((0, top, w, top + th))
    im = im.resize((960, 540), Image.LANCZOS)
    b = io.BytesIO()
    im.save(b, 'JPEG', quality=90)
    b.seek(0)
    return Image.open(b).convert('RGB')


def build(a, b, label):
    from PIL import Image, ImageDraw, ImageFont
    rng = random.Random(label)
    out = EV / 'tmp' / 'photoreal_eval' / ('ab_' + label)
    out.mkdir(parents=True, exist_ok=True)
    try:
        font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 34)
    except Exception:
        font = ImageFont.load_default()
    key = {}
    cams = CAMS[:]
    rng.shuffle(cams)
    groups = [cams[:3], cams[3:]]
    n = 0
    for gi, grp in enumerate(groups, 1):
        sheet = Image.new('RGB', (1920 + 10, 540 * len(grp) + 10 * (len(grp) - 1)), (0, 0, 0))
        d = ImageDraw.Draw(sheet)
        for row, cam in enumerate(grp):
            n += 1
            pid = 'P%d' % n
            flip = rng.random() < 0.5
            left, right = (b, a) if flip else (a, b)
            key[pid] = {'cam': cam, 'left': left, 'right': right}
            y = row * 550
            sheet.paste(prep(EV / 'stills' / ('%s_%s.png' % (left, cam))), (0, y))
            sheet.paste(prep(EV / 'stills' / ('%s_%s.png' % (right, cam))), (970, y))
            d.rectangle((8, y + 8, 100, y + 50), fill=(0, 0, 0))
            d.text((14, y + 10), pid, fill=(255, 255, 255), font=font)
        sheet.save(out / ('pairs_%d.jpg' % gi), quality=92)
    (EV / 'tmp' / 'photoreal_eval' / ('ab_key_%s.json' % label)).write_text(json.dumps({'A': a, 'B': b, 'pairs': key}, ensure_ascii=False, indent=1), encoding='utf-8')
    print(out)


def load(path):
    text = open(path, encoding='utf-8').read()
    m = re.search(r'\{.*"pairs".*\}', text, re.S)
    blob = m.group(0)
    depth = 0
    for i, ch in enumerate(blob):
        depth += ch == '{'
        depth -= ch == '}'
        if depth == 0:
            return json.loads(blob[:i + 1])


def score(label, answers):
    key = json.loads((EV / 'tmp' / 'photoreal_eval' / ('ab_key_%s.json' % label)).read_text(encoding='utf-8'))
    a, b = key['A'], key['B']
    tot = {a: 0, b: 0}
    per_cam = {}
    reasons = []
    for path in answers:
        d = load(path)
        wa = wb = 0
        for p in d['pairs']:
            k = key['pairs'].get(p['id'])
            if not k:
                continue
            side = p['more_photographic']
            win = k['left'] if side == 'left' else k['right']
            tot[win] += 1
            per_cam.setdefault(k['cam'], {a: 0, b: 0})[win] += 1
            wa += win == a
            wb += win == b
            reasons.append((win, k['cam'], p.get('reason', '')[:120]))
        print('  %-40s %s %d - %s %d' % (path.split('/')[-2][:40], a, wa, b, wb))
    print('合計  %s %d 票 / %s %d 票' % (a, tot[a], b, tot[b]))
    for cam, v in sorted(per_cam.items()):
        print('  %-14s %s %d / %s %d' % (cam, a, v[a], b, v[b]))
    for w, c, r in reasons[:12]:
        print('  [%s %s] %s' % (w, c, r))


if __name__ == '__main__':
    if sys.argv[1] == 'build':
        build(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        score(sys.argv[2], sys.argv[3:])
