"""固定カメラの静止画を撮る（Web版と同じ位置・向き・縦画角、16:9 に切り抜く）。

使い方: python3 -I Tools/stills.py <出力の接頭辞> <カメラid>...   例: stills.py s1a walk stragglers
カメラは Generated/kamakura-escape/scene.json の cameras。UE の Yaw = bearing、Pitch = -pitch、
水平画角は 16:9 で縦画角が合うように 2·atan(tan(vfov/2)·16/9)。撮った画像は縦を切り抜いて 16:9 にする。
"""
import json
import math
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
scene = json.loads((ROOT/'Generated'/'kamakura-escape'/'scene.json').read_text(encoding='utf-8'))
cams = {c['id']: c for c in scene['cameras']}
# Web 版には無い、UE 版だけで見せたい画角（東・北・高さ m、向き度、下向き度、縦画角）
cams.update({
    'jochiji_gate': {'id': 'jochiji_gate', 'east': -92.0, 'north': -44.0, 'height': 15.0, 'bearing': 0.0, 'pitch': -12.0, 'fov': 55.0},
})


def run(*args):
    return subprocess.run(args, check=True, capture_output=True, text=True, cwd=ROOT)


def main():
    prefix, ids = sys.argv[1], sys.argv[2:]
    for cid in ids:
        c = cams[cid]
        hfov = math.degrees(2 * math.atan(math.tan(math.radians(c['fov']) / 2) * 16 / 9))
        (ROOT/'Evidence'/'params.json').write_text(json.dumps({'fov_h': round(hfov, 3)}))
        run('python3', '-I', 'Tools/ue_run.py', 'Scripts/Editor/set_fov.py')
        out = ROOT/'Evidence'/'stills'/('%s_%s_raw.png' % (prefix, cid))
        run('python3', '-I', 'Tools/shot.py', str(out), str(c['north'] * 100), str(c['east'] * 100), str(c['height'] * 100),
            str(-c['pitch']), str(c['bearing']), '0')
        # 16:9 に縦を切り抜く（水平画角を保つ）
        from PIL import Image
        im = Image.open(out).convert('RGB')
        w, h = im.size
        ch = round(w * 9 / 16)
        top = (h - ch) // 2
        final = ROOT/'Evidence'/'stills'/('%s_%s.png' % (prefix, cid))
        im.crop((0, top, w, top + ch)).save(final)
        print('saved', final.name, im.size, '->', (w, ch), 'hfov %.1f' % hfov)


if __name__ == '__main__':
    main()
