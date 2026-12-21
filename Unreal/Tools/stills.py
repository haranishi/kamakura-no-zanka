"""固定カメラの静止画を撮る（Web版と同じ位置・向き・縦画角、16:9 に切り抜く）。

使い方: python3 Tools/stills.py <出力の接頭辞> <カメラid>... [--settle 秒] [--cams <追加の画角.json>] [--mcp]   例: stills.py s1a walk stragglers --settle 12
--cams は、この道具を書き換えずに画角を足すための口。中身は {"名前": [東m, 北m, 高さm, 向き度, 見上げ度, 縦画角度], …}。カメラid に all と書くと、その全部を撮る。
エディタの画面は 1 つなので、撮影は 1 組ずつ進める（Evidence/inbox/stills.lock。ほかの組が撮っている間は待つ）。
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

# 「stills.py fill1 details」で第1段の寄りを同じ位置から撮れる。地図のカメラと伐採範囲には加えない。
details = {
    'lamps': (-22, -244, 5.4, 0, 2, 38), 'lamps_warm': (2, -117, 8.6, 90, 1, 38),
    'tsurugaoka': (-9, -77, 12.2, 26.41, 0, 44), 'torii': (-7, -88, 10.1, 26.41, -4, 43),
    'stairs': (-7, -49, 12, 10, -11, 42), 'shrine': (-7, -.5, 19.3, 26.4, -6, 49),
    'kenchoji': (-171.4, -19.8, 45.6, 27.8, -9, 53), 'kenchoji_hall': (-147.2, 7.7, 45.2, 297.8, -9, 54),
    'daibutsuden': (-140, -223, 10, 0, -8, 47), 'buddha': (-140, -206, 11.5, 0, -5, 62),
    'toshoji': (138, -159, 10.4, 117.8, 10, 48), 'gate': (122, -164.4, 6.6, 119.4, -12, 56),
    'jochiji': (-99.8, -16.7, 23.8, 53.5, -15, 60),
    'river': (108, -150, 13, 186, 19, 51), 'mouth': (126, -294, 8, 351, 14, 49),
    'port': (68, -247, 21, 181, 38, 54), 'pier': (72, -268, 5, 125, 22, 47),
    'crag': (-61, 82, 30, 122, 10, 60), 'crag_face': (-54, 75, 28, 40, -5, 65),
    'fence': (-101, 105, 36.3, 28, 10, 48),
}
for key, (east, north, z, bearing, pitch, fov) in details.items():
    cams[key] = dict(id=key, east=east, north=north, height=z, bearing=bearing, pitch=pitch, fov=fov)


def run(*args):
    return subprocess.run(args, check=True, capture_output=True, text=True, cwd=ROOT)


def shoot(prefix, ids, settle):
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


def main():
    argv = sys.argv[1:]
    settle = 12.0
    if '--settle' in argv:
        i = argv.index('--settle')
        settle = float(argv[i + 1])
        del argv[i:i + 2]
    extra = {}
    if '--cams' in argv:
        i = argv.index('--cams')
        extra = json.loads(Path(argv[i + 1]).read_text(encoding='utf-8'))
        del argv[i:i + 2]
        for key, (east, north, z, bearing, pitch, fov) in extra.items():
            cams[key] = dict(id=key, east=east, north=north, height=z, bearing=bearing, pitch=pitch, fov=fov)
    prefix, ids = argv[0], [a for a in argv[1:] if not a.startswith('--')]
    if ids == ['details']:
        ids = list(details)
    elif ids == ['all']:
        ids = list(extra)
    # 画面を置く命令と撮る命令の間に、別の組がカメラを動かすと違う場所が写る。組ごとに順番を待つ。
    lock = ROOT/'Evidence'/'inbox'/'stills.lock'
    waited = 0.0
    while True:
        try:
            lock.mkdir()
            break
        except FileExistsError:
            if time.time() - lock.stat().st_mtime > 1800:       # 途中で落ちた組の置き忘れ
                lock.rmdir()
                continue
            time.sleep(2)
            waited += 2
            if waited > 3600:
                raise TimeoutError('ほかの組の撮影が終わらない: %s' % lock)
    try:
        shoot(prefix, ids, settle)
    finally:
        lock.rmdir()


if __name__ == '__main__':
    main()
