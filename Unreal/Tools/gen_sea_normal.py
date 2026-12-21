#!/usr/bin/env python3
"""海のさざ波の法線マップ（タイル状・DirectX 形式）を、外部の素材を使わず計算で作る。
波の向きと長さをばらした正弦波の重ね合わせ。整数の波数だけを使うので、継ぎ目なく並べられる。"""
import struct
import sys
import zlib
from pathlib import Path

import numpy as np

N = 1024


def make(seed, kmin, kmax, name, nwaves=90, tilt=0.55):
    rng = np.random.default_rng(seed)
    u = np.arange(N) / N
    X, Y = np.meshgrid(u, u, indexing='xy')
    hx = np.zeros((N, N)); hy = np.zeros((N, N))
    for _ in range(nwaves):
        ang = rng.uniform(0, np.pi)            # 主に一方向に寄せる
        ang = 0.35 * ang + 0.8
        k = max(1, int(np.exp(rng.uniform(np.log(kmin), np.log(kmax)))))
        kx, ky = round(k * np.cos(ang)), round(k * np.sin(ang))
        if kx == 0 and ky == 0:
            continue
        amp = 1.0 / (np.hypot(kx, ky) ** 1.15)
        ph = rng.uniform(0, 2 * np.pi)
        arg = 2 * np.pi * (kx * X + ky * Y) + ph
        d = amp * np.cos(arg) * 2 * np.pi
        hx += -kx * d; hy += -ky * d  # 高さ h = amp*sin(arg) の勾配
    scale = 0.9 / max(np.abs(hx).max(), np.abs(hy).max())
    nx, ny = hx * scale * tilt, hy * scale * tilt
    nz = np.ones_like(nx)
    l = np.sqrt(nx ** 2 + ny ** 2 + nz ** 2)
    rgb = np.stack([(nx / l * .5 + .5), (-ny / l * .5 + .5), (nz / l * .5 + .5)], axis=-1)  # 緑を反転（DirectX 形式）
    img = (np.clip(rgb, 0, 1) * 255 + .5).astype(np.uint8)

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)

    raw = b''.join(b'\x00' + img[r].tobytes() for r in range(N))
    png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 2, 0, 0, 0))
           + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
    out = Path(__file__).resolve().parents[1] / 'Assets' / 'Procedural' / name
    out.write_bytes(png)
    print('wrote', out, len(png))


# 近くの細かいさざ波（波数 4〜180）。元弘三年。固定なので何度作っても同じ。
make(1333, 4, 180, 'T_Sea_N.png')
# 遠くへ敷く大きなうねり（波数 1〜20）。細かい波を含めない＝遠い斜めの視線でも砂嵐のようにちらつかない。
make(1185, 1, 20, 'T_Sea_N_low.png', nwaves=60, tilt=0.5)
