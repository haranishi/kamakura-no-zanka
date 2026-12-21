#!/usr/bin/env python3
"""マウスの位置と「いちばん手前のアプリ」を見張り、勝手な動きを記録する（診断用・読み取りだけ）。

使い方: python3 -I Tools/mouse_watch.py 記録ファイル [最大秒=900] [飛びの大きさpx=120]
  - 20msごとにカーソル位置を読む。直前から飛びの大きさ以上動いたら「jump」として時刻・移動前後を書く。
  - 200msごとに、いちばん手前のアプリがUnrealEditorかどうかだけを読む（それ以外のアプリ名は記録しない）。
  - 画面の中身・キー入力は見ない。カーソルを動かす命令も出さない。
使うわけ: エディタの自動操作が、本人の作業中にマウスや前面のアプリを奪っていないか、数字で確かめる。
"""
import ctypes
import ctypes.util
import subprocess
import sys
import time

cg = ctypes.CDLL(ctypes.util.find_library('CoreGraphics'))
cf = ctypes.CDLL(ctypes.util.find_library('CoreFoundation'))


class CGPoint(ctypes.Structure):
    _fields_ = [('x', ctypes.c_double), ('y', ctypes.c_double)]


cg.CGEventCreate.restype = ctypes.c_void_p
cg.CGEventCreate.argtypes = [ctypes.c_void_p]
cg.CGEventGetLocation.restype = CGPoint
cg.CGEventGetLocation.argtypes = [ctypes.c_void_p]
cf.CFRelease.argtypes = [ctypes.c_void_p]


def pos():
    e = cg.CGEventCreate(None)
    p = cg.CGEventGetLocation(e)
    cf.CFRelease(e)
    return p.x, p.y


def front_is_ue():
    try:
        asn = subprocess.run(['lsappinfo', 'front'], capture_output=True, text=True, timeout=2).stdout.strip()
        if not asn:
            return None
        name = subprocess.run(['lsappinfo', 'info', '-only', 'name', asn], capture_output=True, text=True, timeout=2).stdout
        return 'UnrealEditor' in name or 'Unreal' in name
    except Exception:
        return None


def main():
    out = open(sys.argv[1], 'a', buffering=1)
    limit = float(sys.argv[2]) if len(sys.argv) > 2 else 900.0
    big = float(sys.argv[3]) if len(sys.argv) > 3 else 120.0
    t0 = time.time()
    last = pos()
    last_front = None
    next_front = 0.0
    out.write('# start %s\n' % time.strftime('%H:%M:%S'))
    while time.time() - t0 < limit:
        time.sleep(0.02)
        p = pos()
        d = ((p[0] - last[0]) ** 2 + (p[1] - last[1]) ** 2) ** 0.5
        now = time.time() - t0
        if d >= big:
            out.write('%s jump %.0fpx  (%.0f,%.0f) -> (%.0f,%.0f)\n' % (time.strftime('%H:%M:%S'), d, last[0], last[1], p[0], p[1]))
        last = p
        if now >= next_front:
            next_front = now + 0.2
            f = front_is_ue()
            if f != last_front:
                out.write('%s front_is_UnrealEditor=%s\n' % (time.strftime('%H:%M:%S'), f))
                last_front = f
    out.write('# end %s\n' % time.strftime('%H:%M:%S'))


if __name__ == '__main__':
    main()
