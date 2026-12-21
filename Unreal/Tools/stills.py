"""固定カメラの静止画を撮る（Web版と同じ位置・向き・縦画角、16:9 に切り抜く）。

使い方: python3 Tools/stills.py <出力の接頭辞> <カメラid>... [--settle 秒] [--mcp]   例: stills.py s1a walk stragglers --settle 12
--settle は、カメラを置いてから撮るまでの待ち（既定 12 秒）。置いた直後に撮ると、地面の草（Landscape の草）がまだ生えていない・光が落ち着いていない
画になる（2026-12-21 に実測: 遠い画角で草が丸ごと無かった）。0 にすると待たずに撮る。
既定は、命令箱（Evidence/inbox）経由の HighResShot で撮る＝ファイルだけで動く。--mcp なら旧方式（MCP の CaptureViewport）。
カメラは Generated/kamakura-escape/scene.json の cameras。UE の Yaw = bearing、Pitch = -pitch、
水平画角は 16:9 で縦画角が合うように 2·atan(tan(vfov/2)·16/9)。撮った画像は縦を切り抜いて 16:9 にする。
"""
import json
import math
import subprocess
import sys
import time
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
    argv = sys.argv[1:]
    settle = 12.0
    if '--settle' in argv:
        i = argv.index('--settle')
        settle = float(argv[i + 1])
        del argv[i:i + 2]
    prefix, ids = argv[0], [a for a in argv[1:] if not a.startswith('--')]
    for cid in ids:
        c = cams[cid]
        hfov = math.degrees(2 * math.atan(math.tan(math.radians(c['fov']) / 2) * 16 / 9))
        out = ROOT/'Evidence'/'stills'/('%s_%s_raw.png' % (prefix, cid))
        loc = [c['north'] * 100, c['east'] * 100, c['height'] * 100]
        rot = [-c['pitch'], c['bearing'], 0.0]
        if '--mcp' in sys.argv:
            # 旧方式: MCP（localhost）で撮る。委任先の sandbox からは使えない。
            (ROOT/'Evidence'/'params.json').write_text(json.dumps({'fov_h': round(hfov, 3)}))
            run('python3', '-I', 'Tools/ue_run.py', 'Scripts/Editor/set_fov.py')
            run('python3', '-I', 'Tools/shot.py', str(out), *map(str, loc), str(rot[0]), str(rot[1]), '0')
        else:
            # 既定: ファイルだけで撮る（命令箱 → HighResShot）。MCP も localhost も画面操作も使わない。
            params = {'loc': loc, 'rot': rot, 'fov_h': round(hfov, 3), 'out': str(out), 'mult': 1}
            if settle > 0:        # 先にカメラだけ置いて待つ（草の生成・光の落ち着き）。撮る命令でもう一度同じ場所に置く
                run('python3', '-I', 'Tools/ue_run.py', '--params', json.dumps(dict(params, shoot=False)), 'Scripts/Editor/shot_hr.py')
                time.sleep(settle)
            run('python3', '-I', 'Tools/ue_run.py', '--params', json.dumps(params), 'Scripts/Editor/shot_hr.py')
            for _ in range(240):      # 撮影は次のフレーム。最長60秒待つ
                if out.exists() and out.stat().st_size > 100000:
                    time.sleep(0.5)    # 書き込みの完了を待つ
                    break
                time.sleep(0.25)
            else:
                raise TimeoutError('still not written: %s' % out)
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
