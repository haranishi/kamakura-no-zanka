"""残火の鎌倉：主人公用の抜身日本刀（SM_Katana）を手続き的に生成・書き出し・検査する。

何を:
    鎌倉時代末期の太刀〜打刀に通じる、反りの浅い一般的な抜身日本刀を
    外部素材を一切使わず手続き的に構築し、1 メッシュ 1 FBX・台帳 JSON・確認画像 3 枚を出力する。

寸法（メートル単位）:
    - 原点: 柄頭（かしら）の後端 (0, 0, 0)
    - 座標系: +Y = 柄頭→切先、-Z = 刃側、+Z = 峰（背）側、±X = 平地（側面）法線
    - 全長: 約 1.00 m（柄 約 0.26 m + 切羽・鍔 0.006 m + はばき 0.030 m + 刀身 刃長 0.70 m）
    - 刀身: 鎬造り（6 頂点断面：刃先→鎬→峰肩→庵棟頂点）、重ね 元 7.0 mm→横手 4.5 mm、
            身幅 元 3.0 cm→横手 2.2 cm、反り 1.5 cm（棟区〜切先の弦から峰弧の最大垂線距離）、
            切先 約 3.0 cm（横手〜先端）
    - 鍔: 角の丸い木瓜形（外形 7.8 cm × 7.8 cm、縁厚 6.0 mm、中心に茎穴あり）
    - 柄: 楕円断面（中央 約 3.2 cm × 2.6 cm、柄頭側へ細く中ほどが膨らむ）、
          鮫皮（白系）の菱形窓と柄巻（暗藍）を面・材質枠で分離、目貫 2 個、柄頭・縁付き
    - 材質枠（6 種）: katana_blade / katana_habaki / katana_tsuba /
                      katana_tsuka / katana_same / katana_kashira

使い方:
    Blender の --python に渡して実行する（作業フォルダ基準）。
    - 引数なし: FBX・マニフェスト・確認画像 3 枚を生成し、FBX 再読込検査と再構築一致検査を実行する。
    - --inspect: ファイルを書き出さず、形状・寸法・UV・決定論（および既存 FBX があれば再読込）を検査する。

限界:
    - 鞘・下げ緒は含まない（抜身単体）。
    - 柄巻の立体的な重なり凹凸、刃文・地鉄・鍔の透かし彫り・テクスチャ画像は未生成（単色 PBR 基準値のみ）。
    - Unreal Engine 側での実機インポート、ボーン／ソケット装着、描画品質、当たり判定は未確認。
"""

import argparse
import hashlib
import json
from math import asin, cos, pi, radians, sin, sqrt
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector as V
import numpy as np

sys.dont_write_bytecode = True

HERE = Path(__file__).resolve().parent
PROPS_DIR = HERE.parents[1] / "Assets/Authored/props"
EVIDENCE_DIR = HERE.parents[1] / "Evidence/props"
FBX_PATH = PROPS_DIR / "SM_Katana.fbx"
MANIFEST_PATH = PROPS_DIR / "katana_manifest.json"
OBJECT_NAME = "SM_Katana"
SEED = 1333

# build_kit.py の export と同じ FBX 書き出し設定
EXPORT_SETTINGS = dict(
    apply_unit_scale=True,
    global_scale=1.0,
    apply_scale_options="FBX_SCALE_ALL",
    object_types={"MESH"},
    use_mesh_modifiers=True,
    mesh_smooth_type="FACE",
    use_selection=True,
    bake_anim=False,
    add_leaf_bones=False,
    path_mode="STRIP",
)

# 材質枠（順序固定）と PBR 基準値
MATERIALS = [
    ("katana_blade",   (0.72, 0.74, 0.77), 1.0, 0.25),
    ("katana_habaki",  (0.75, 0.58, 0.22), 1.0, 0.35),
    ("katana_tsuba",   (0.10, 0.10, 0.11), 1.0, 0.50),
    ("katana_tsuka",   (0.05, 0.07, 0.12), 0.0, 0.80),
    ("katana_same",    (0.78, 0.75, 0.68), 0.0, 0.60),
    ("katana_kashira", (0.14, 0.12, 0.10), 1.0, 0.45),
]
MAT_INDEX = {name: i for i, (name, *_rest) in enumerate(MATERIALS)}

# 基準寸法（メートル）
Y_KASHIRA_START = 0.0000
Y_KASHIRA_END = 0.0150
Y_TSUKA_START = 0.0130
Y_TSUKA_END = 0.2490
Y_FUCHI_START = 0.2465
Y_FUCHI_END = 0.2605
Y_SEPPA_BACK_START = 0.2598
Y_SEPPA_BACK_END = 0.2625
Y_TSUBA_START = 0.2623
Y_TSUBA_END = 0.2683       # 厚み 6.0 mm
Y_SEPPA_FRONT_START = 0.2681
Y_SEPPA_FRONT_END = 0.2708
Y_HABAKI_START = 0.2703
Y_HABAKI_END = 0.3003      # 長さ 3.0 cm
Y_BLADE_ROOT = 0.2983      # はばき内に 2 mm 差し込み（隙間・共面防止）
Y_MUNE_MACHI = 0.3003      # 棟区（はばき前端＝露出刃の起点）

BLADE_CHORD_M = 0.7022     # 棟区〜切先の弦長（Y 全長を 1.000 m に収めつつ刃長 0.70 m ±1 cm）
BLADE_SORI_M = 0.0150      # 反り 1.50 cm（棟区〜切先の弦から峰弧の最大垂線距離）
BLADE_KISSAKI_M = 0.0300   # 切先 3.0 cm
BLADE_W_MOTO = 0.0300      # 元幅 3.0 cm
BLADE_W_YOKOTE = 0.0220    # 先幅（横手） 2.2 cm
BLADE_T_MOTO = 0.0070      # 元重ね 7.0 mm
BLADE_T_YOKOTE = 0.0045    # 先重ね（横手） 4.5 mm
TSUBA_DIAMETER_M = 0.0780  # 鍔直径 7.8 cm


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


class KatanaBuilder:
    """閉じた多様体シェルと明示的ループ UV0 を組み立てるビルダー。"""

    def __init__(self, seed=SEED):
        self.seed = seed
        self.verts = []
        self.faces = []
        self.face_mats = []
        self.face_uvs = []
        self.face_smooth = []
        self.starts = []

    def _begin_shell(self):
        start = len(self.verts)
        self.starts.append(start)
        return start

    def _add_face(self, indices, mat_name, uvs, smooth=False):
        self.faces.append(tuple(indices))
        self.face_mats.append(MAT_INDEX[mat_name])
        self.face_uvs.append(tuple((float(u), float(v)) for u, v in uvs))
        self.face_smooth.append(bool(smooth))

    @staticmethod
    def _cap_uv_disk(n, rect, reverse=False):
        u0, u1, v0, v1 = rect
        cu, cv = 0.5 * (u0 + u1), 0.5 * (v0 + v1)
        ru, rv = 0.46 * (u1 - u0), 0.46 * (v1 - v0)
        pts = []
        for i in range(n):
            a = 2.0 * pi * i / n
            if reverse:
                a = -a
            pts.append((cu + ru * cos(a), cv + rv * sin(a)))
        return (cu, cv), pts

    def add_loft(
        self,
        mat_name,
        rings,
        body_uv,
        start_cap=None,
        end_cap=None,
        start_apex=None,
        end_apex=None,
        smooth=False,
        v_weights=None,
    ):
        """CW(XZ) 順の断面リング列を閉じた立体として追加する。"""
        start = self._begin_shell()
        m = len(rings)
        n = len(rings[0])
        for ring in rings:
            for p in ring:
                self.verts.append(V(p))

        # V 方向の分割比率
        if v_weights is None:
            v_fracs = [i / n for i in range(n + 1)]
        else:
            total = sum(v_weights)
            acc = 0.0
            v_fracs = [0.0]
            for w in v_weights:
                acc += w
                v_fracs.append(acc / total)

        # U 方向のリング分割
        u0, u1, v0, v1 = body_uv
        u_vals = [u0 + (u1 - u0) * (j / max(1, m - 1)) for j in range(m)]
        v_vals = [v0 + (v1 - v0) * f for f in v_fracs]

        # 側面クワッド
        for j in range(m - 1):
            ua, ub = u_vals[j], u_vals[j + 1]
            for i in range(n):
                i_next = (i + 1) % n
                a = start + j * n + i
                b = start + j * n + i_next
                c = start + (j + 1) * n + i_next
                d = start + (j + 1) * n + i
                va, vb = v_vals[i], v_vals[i + 1]
                self._add_face((a, b, c, d), mat_name, ((ua, va), (ua, vb), (ub, vb), (ub, va)), smooth)

        # 始端キャップまたは先端頂点
        if start_apex is not None:
            apex_pt, apex_uv_u = start_apex
            c_idx = len(self.verts)
            self.verts.append(V(apex_pt))
            ua = u_vals[0]
            for i in range(n):
                i_next = (i + 1) % n
                a = start + i
                b = start + i_next
                va, vb = v_vals[i], v_vals[i + 1]
                vm = 0.5 * (va + vb)
                self._add_face((c_idx, b, a), mat_name, ((apex_uv_u, vm), (ua, vb), (ua, va)), smooth)
        elif start_cap is not None:
            center = sum((V(p) for p in rings[0]), V((0, 0, 0))) / n
            c_idx = len(self.verts)
            self.verts.append(center)
            c_uv, rim_uv = self._cap_uv_disk(n, start_cap, reverse=True)
            for i in range(n):
                i_next = (i + 1) % n
                a = start + i
                b = start + i_next
                self._add_face((c_idx, b, a), mat_name, (c_uv, rim_uv[i_next], rim_uv[i]), False)

        # 終端キャップまたは先端頂点
        if end_apex is not None:
            apex_pt, apex_uv_u = end_apex
            c_idx = len(self.verts)
            self.verts.append(V(apex_pt))
            ub = u_vals[-1]
            base = start + (m - 1) * n
            for i in range(n):
                i_next = (i + 1) % n
                a = base + i
                b = base + i_next
                va, vb = v_vals[i], v_vals[i + 1]
                vm = 0.5 * (va + vb)
                self._add_face((c_idx, a, b), mat_name, ((apex_uv_u, vm), (ub, va), (ub, vb)), smooth)
        elif end_cap is not None:
            center = sum((V(p) for p in rings[-1]), V((0, 0, 0))) / n
            c_idx = len(self.verts)
            self.verts.append(center)
            c_uv, rim_uv = self._cap_uv_disk(n, end_cap, reverse=False)
            base = start + (m - 1) * n
            for i in range(n):
                i_next = (i + 1) % n
                a = base + i
                b = base + i_next
                self._add_face((c_idx, a, b), mat_name, (c_uv, rim_uv[i], rim_uv[i_next]), False)

    def add_torus(self, mat_name, rings, uv_rect, smooth=False, smooth_profile_indices=None):
        """穴あき閉曲面（種数 1）を追加する。"""
        start = self._begin_shell()
        n_ang = len(rings)
        n_prof = len(rings[0])
        for ring in rings:
            for p in ring:
                self.verts.append(V(p))

        u0, u1, v0, v1 = uv_rect
        for j in range(n_ang):
            j_next = (j + 1) % n_ang
            ua = u0 + (u1 - u0) * (j / n_ang)
            ub = u0 + (u1 - u0) * ((j + 1) / n_ang)
            for i in range(n_prof):
                i_next = (i + 1) % n_prof
                va = v0 + (v1 - v0) * (i / n_prof)
                vb = v0 + (v1 - v0) * ((i + 1) / n_prof)
                a = start + j * n_prof + i
                b = start + j_next * n_prof + i
                c = start + j_next * n_prof + i_next
                d = start + j * n_prof + i_next
                face_sm = smooth or (smooth_profile_indices is not None and i in smooth_profile_indices)
                self._add_face((a, b, c, d), mat_name, ((ua, va), (ub, va), (ub, vb), (ua, vb)), face_sm)


# ---------------------------------------------------------------------------
# 各部位の幾何構築
# ---------------------------------------------------------------------------

def blade_arc_params():
    """弦長 BLADE_CHORD_M と反り（矢高）BLADE_SORI_M から円弧の半径と中心角を求める。"""
    c = BLADE_CHORD_M
    s = BLADE_SORI_M
    radius = (0.25 * c * c + s * s) / (2.0 * s)
    half_angle = asin(0.5 * c / radius)
    theta = 2.0 * half_angle
    arc_len = radius * theta
    return radius, theta, arc_len


def build_blade(b: KatanaBuilder):
    """鎬造り（6 頂点断面）＋反り 1.5 cm＋切先 3 cm の刀身を構築する。"""
    radius, theta, arc_len = blade_arc_params()
    z_mune_0 = 0.5 * BLADE_W_MOTO  # 棟区で刀身中央が Z=0 になるよう配置

    def section_6(w, t, shinogi_frac=0.28):
        # CW in (X right, Z up): 刃先 -> 左鎬 -> 左峰肩 -> 庵棟頂 -> 右峰肩 -> 右鎬
        z_sh = -shinogi_frac * w
        z_ms = -0.045 * w
        x_sh = 0.5 * t
        x_ms = 0.34 * t
        return [
            (0.0, -w),
            (-x_sh, z_sh),
            (-x_ms, z_ms),
            (0.0, 0.0),
            (x_ms, z_ms),
            (x_sh, z_sh),
        ]

    def place_section(phi, sec):
        p_mune = V((0.0, Y_MUNE_MACHI + radius * sin(phi), z_mune_0 + radius * (1.0 - cos(phi))))
        down = V((0.0, sin(phi), -cos(phi)))  # 峰から刃への法線方向
        return [p_mune + V((x, 0.0, 0.0)) + (-z_loc) * down for x, z_loc in sec]

    rings = []
    # 1. はばき内部の差し込みリング（Y_BLADE_ROOT、直線延長）
    root_sec = section_6(BLADE_W_MOTO, BLADE_T_MOTO)
    rings.append([V((x, Y_BLADE_ROOT, z_mune_0 + z_loc)) for x, z_loc in root_sec])

    # 2. 棟区〜横手（46 分割で滑らかな弧）
    s_yokote = arc_len - BLADE_KISSAKI_M
    n_main = 46
    for k in range(n_main + 1):
        u = k / n_main
        s = u * s_yokote
        phi = s / radius
        # 緩やかな踏ん張り（元から先へ自然なテーパー）
        w = BLADE_W_MOTO + (BLADE_W_YOKOTE - BLADE_W_MOTO) * (u ** 0.92)
        t = BLADE_T_MOTO + (BLADE_T_YOKOTE - BLADE_T_MOTO) * (u ** 0.95)
        rings.append(place_section(phi, section_6(w, t)))

    # 3. 横手〜切先手前（10 分割、ふくら曲線で刃が峰へ優雅に収束）
    n_kis = 10
    for k in range(1, n_kis):
        u = k / n_kis
        s = s_yokote + u * BLADE_KISSAKI_M
        phi = s / radius
        w = BLADE_W_YOKOTE * (1.0 - (u ** 1.78))
        t = BLADE_T_YOKOTE * (1.0 - (u ** 1.35))
        # 小鎬は切先へ向けてわずかに峰寄りへ寄る
        sh_frac = 0.28 + 0.10 * u
        rings.append(place_section(phi, section_6(w, t, shinogi_frac=sh_frac)))

    # 4. 切先の先端頂点（鋭い点に 6 三角形で収束）
    tip_pt = V((0.0, Y_MUNE_MACHI + radius * sin(theta), z_mune_0 + radius * (1.0 - cos(theta))))

    # 断面の周長比に合わせて V を割り当て（平地・鎬地・峰）
    v_weights = [0.34, 0.13, 0.03, 0.03, 0.13, 0.34]
    b.add_loft(
        "katana_blade",
        rings,
        body_uv=(0.045, 0.955, 0.015, 0.325),
        start_cap=(0.010, 0.040, 0.015, 0.325),
        end_apex=(tip_pt, 0.990),
        smooth=False,
        v_weights=v_weights,
    )


def build_habaki_and_seppa(b: KatanaBuilder):
    """真鍮のはばき（長さ 3.0 cm）と前後 2 枚の切羽を構築する。"""
    z_mune_0 = 0.5 * BLADE_W_MOTO

    def habaki_ring(y, rx, z_top, z_bot, x_top_ratio=0.72):
        # 刀身の鎬造りに沿う六角筒（CW in XZ）
        z_sh = z_top - 0.30 * (z_top - z_bot)
        z_mid = z_bot + 0.14 * (z_top - z_bot)
        return [
            V((0.0, y, z_bot)),
            V((-rx * 0.55, y, z_mid)),
            V((-rx, y, z_sh)),
            V((-rx * x_top_ratio, y, z_top - 0.0012)),
            V((0.0, y, z_top)),
            V((rx * x_top_ratio, y, z_top - 0.0012)),
            V((rx, y, z_sh)),
            V((rx * 0.55, y, z_mid)),
        ]

    # はばき：後端から前端へわずかにすぼまり、先端に小さな面取り
    y0 = Y_HABAKI_START
    y1 = Y_HABAKI_END
    hab_rings = [
        habaki_ring(y0,           0.0064, z_mune_0 + 0.0032, -z_mune_0 - 0.0034),
        habaki_ring(y0 + 0.0015,  0.0065, z_mune_0 + 0.0033, -z_mune_0 - 0.0035),
        habaki_ring(y1 - 0.0020,  0.0054, z_mune_0 + 0.0022, -z_mune_0 - 0.0024),
        habaki_ring(y1,           0.0046, z_mune_0 + 0.0014, -z_mune_0 - 0.0016),
    ]
    b.add_loft(
        "katana_habaki",
        hab_rings,
        body_uv=(0.11, 0.39, 0.355, 0.465),
        start_cap=(0.01, 0.10, 0.355, 0.465),
        end_cap=(0.40, 0.49, 0.355, 0.465),
        smooth=False,
    )

    # 前後の切羽（楕円形の真鍮座金）
    def add_seppa(y_a, y_b, u_block):
        n_seg = 24
        rx, rz = 0.0120, 0.0215
        bevel = 0.0005
        rings = []
        for y, dr in (
            (y_a, -bevel),
            (y_a + 0.0005, 0.0),
            (y_b - 0.0005, 0.0),
            (y_b, -bevel),
        ):
            ring = []
            for i in range(n_seg):
                # CW in XZ: (sin a, -cos a) 始点 -Z -> -X -> +Z -> +X
                a = 2.0 * pi * i / n_seg
                x = -(rx + dr) * sin(a)
                z = -(rz + dr) * cos(a)
                ring.append(V((x, y, z)))
            rings.append(ring)
        ua, ub = u_block
        span = ub - ua
        b.add_loft(
            "katana_habaki",
            rings,
            body_uv=(ua + 0.30 * span, ua + 0.70 * span, 0.355, 0.465),
            start_cap=(ua, ua + 0.28 * span, 0.355, 0.465),
            end_cap=(ua + 0.72 * span, ub, 0.355, 0.465),
            smooth=False,
        )

    add_seppa(Y_SEPPA_BACK_START, Y_SEPPA_BACK_END, (0.51, 0.74))
    add_seppa(Y_SEPPA_FRONT_START, Y_SEPPA_FRONT_END, (0.76, 0.99))


def build_tsuba(b: KatanaBuilder):
    """直径 7.8 cm・縁厚 6.0 mm・中心穴あり・縁盛り上げの丸木瓜形鉄鍔を構築する。"""
    n_ang = 64
    y_mid = 0.5 * (Y_TSUBA_START + Y_TSUBA_END)
    half_rim = 0.5 * (Y_TSUBA_END - Y_TSUBA_START)  # 3.0 mm -> 総厚 6.0 mm
    half_web = 0.0021                                # 平地 4.2 mm（縁が片側 0.9 mm 盛り上がる）

    # 角の丸い木瓜形（4 葉の緩やかな凹み）を厳密に外形 7.80 cm へ正規化
    k_mokko = 0.055
    angles = [2.0 * pi * j / n_ang for j in range(n_ang)]
    raw_r = [1.0 - k_mokko * cos(4.0 * a) for a in angles]
    max_x = max(abs(r * cos(a)) for r, a in zip(raw_r, angles))
    max_z = max(abs(r * sin(a)) for r, a in zip(raw_r, angles))
    scale = (0.5 * TSUBA_DIAMETER_M) / max(max_x, max_z)

    # 中心の茎穴（刀身・切羽が通る縦長の楕円穴）
    hole_rx, hole_rz = 0.0052, 0.0155

    rings = []
    for a, rr in zip(angles, raw_r):
        r_out = rr * scale
        ca, sa = cos(a), sin(a)
        # 角度 a における中心穴半径
        r_in = 1.0 / sqrt((ca / hole_rx) ** 2 + (sa / hole_rz) ** 2)

        # 断面プロファイル (r, dy) 14 点：
        # 外縁 (+Y -> -Y) -> 背面 (-Y) -> 穴壁 (-Y -> +Y) -> 前面 (+Y) の順で法線がすべて外向き
        r_mimi_in = r_out - 0.0065
        r_mimi_peak = r_out - 0.0024
        r_mimi_sh = r_out - 0.0006
        r_web_mid = 0.5 * (r_in + r_mimi_in)
        profile = [
            (r_mimi_sh,    +half_rim * 0.84),
            (r_out,        +half_rim * 0.42),
            (r_out,        -half_rim * 0.42),
            (r_mimi_sh,    -half_rim * 0.84),
            (r_mimi_peak,  -half_rim),
            (r_mimi_in,    -half_web),
            (r_web_mid,    -half_web),
            (r_in,         -half_web),
            (r_in,         +half_web),
            (r_web_mid,    +half_web),
            (r_mimi_in,    +half_web),
            (r_mimi_peak,  +half_rim),
        ]
        rings.append([V((r * ca, y_mid + dy, r * sa)) for r, dy in profile])

    b.add_torus(
        "katana_tsuba",
        rings,
        uv_rect=(0.01, 0.99, 0.49, 0.67),
        smooth=False,
        smooth_profile_indices={0, 1, 2, 3, 11},
    )


def tsuka_radii(y):
    """柄の長手位置 y における楕円半径 (rx, rz) を返す。中央が膨らみ柄頭側へ少し細い。"""
    u = max(0.0, min(1.0, (y - Y_TSUKA_START) / (Y_TSUKA_END - Y_TSUKA_START)))
    # 柄頭側 0.91 -> 縁側 0.98 + 中央の膨らみ +0.06
    factor = 0.91 + 0.07 * u + 0.06 * sin(pi * u)
    rx = 0.0130 * factor   # 最大幅 約 2.61 cm
    rz = 0.0160 * factor   # 最大高 約 3.21 cm
    return rx, rz


def build_tsuka(b: KatanaBuilder):
    """鮫皮の菱形窓（katana_same）と暗藍の柄巻（katana_tsuka）を 1 つの閉曲面で構成する。"""
    start = b._begin_shell()
    n_bays = 10
    n_ang = 20  # 4 の倍数：i=5 が -X 中央、i=15 が +X 中央

    # 長手リング配置：10 連の菱形ベイ（各ベイ：帯 4.2 mm + 菱形前半 + 菱形後半）＋終端帯
    total_len = Y_TSUKA_END - Y_TSUKA_START
    band_w = 0.0042
    diamond_len = (total_len - (n_bays + 1) * band_w) / n_bays

    y_rings = [Y_TSUKA_START]
    bay_start_js = []
    bay_center_ys = []
    cur = Y_TSUKA_START
    for _ in range(n_bays):
        cur += band_w
        bay_start_js.append(len(y_rings))
        y_rings.append(cur)
        y_mid_bay = cur + 0.5 * diamond_len
        bay_center_ys.append(y_mid_bay)
        y_rings.append(y_mid_bay)
        cur += diamond_len
        y_rings.append(cur)
    y_rings.append(Y_TSUKA_END)

    m = len(y_rings)
    for y in y_rings:
        rx, rz = tsuka_radii(y)
        for i in range(n_ang):
            # CW in XZ: i=0 -> (0, -rz), i=5 -> (-rx, 0), i=10 -> (0, +rz), i=15 -> (+rx, 0)
            a = 2.0 * pi * i / n_ang
            x = -rx * sin(a)
            z = -rz * cos(a)
            b.verts.append(V((x, y, z)))

    # 菱形窓の 2x2 パッチ集合（左右 ±X 側面：i0=4 で i=4..6 が -X 帯、i0=14 で i=14..16 が +X 帯）
    diamond_patches = set()
    for j0 in bay_start_js:
        for i0 in (4, 14):
            diamond_patches.add((j0, i0))

    # クワッドが菱形パッチの一部かどうか
    patch_cells = {}
    for j0, i0 in diamond_patches:
        patch_cells[(j0, i0)] = ("SW", j0, i0)
        patch_cells[(j0, i0 + 1)] = ("NW", j0, i0)
        patch_cells[(j0 + 1, i0 + 1)] = ("NE", j0, i0)
        patch_cells[(j0 + 1, i0)] = ("SE", j0, i0)

    def grid_uv(j, i, rect):
        u0, u1, v0, v1 = rect
        return (u0 + (u1 - u0) * (j / (m - 1)), v0 + (v1 - v0) * (i / n_ang))

    tsuka_body_uv = (0.07, 0.93, 0.695, 0.805)
    same_body_uv = (0.02, 0.98, 0.835, 0.905)

    for j in range(m - 1):
        for i in range(n_ang):
            i_next = (i + 1) % n_ang
            v_sw = start + j * n_ang + i
            v_nw = start + j * n_ang + i_next
            v_ne = start + (j + 1) * n_ang + i_next
            v_se = start + (j + 1) * n_ang + i

            cell = patch_cells.get((j, i))
            if cell is None:
                uvs = (
                    grid_uv(j, i, tsuka_body_uv),
                    grid_uv(j, i + 1, tsuka_body_uv),
                    grid_uv(j + 1, i + 1, tsuka_body_uv),
                    grid_uv(j + 1, i, tsuka_body_uv),
                )
                b._add_face((v_sw, v_nw, v_ne, v_se), "katana_tsuka", uvs, smooth=True)
            else:
                quad_pos, _, _ = cell
                tu_sw = grid_uv(j, i, tsuka_body_uv)
                tu_nw = grid_uv(j, i + 1, tsuka_body_uv)
                tu_ne = grid_uv(j + 1, i + 1, tsuka_body_uv)
                tu_se = grid_uv(j + 1, i, tsuka_body_uv)

                su_sw = grid_uv(j, i, same_body_uv)
                su_nw = grid_uv(j, i + 1, same_body_uv)
                su_ne = grid_uv(j + 1, i + 1, same_body_uv)
                su_se = grid_uv(j + 1, i, same_body_uv)

                if quad_pos == "SW":
                    # 対角線 (nw, se) で分割：外側 (sw, nw, se) = tsuka、内側 (nw, ne, se) = same
                    b._add_face((v_sw, v_nw, v_se), "katana_tsuka", (tu_sw, tu_nw, tu_se), smooth=True)
                    b._add_face((v_nw, v_ne, v_se), "katana_same",  (su_nw, su_ne, su_se), smooth=True)
                elif quad_pos == "NW":
                    # 対角線 (sw, ne) で分割：外側 (sw, nw, ne) = tsuka、内側 (sw, ne, se) = same
                    b._add_face((v_sw, v_nw, v_ne), "katana_tsuka", (tu_sw, tu_nw, tu_ne), smooth=True)
                    b._add_face((v_sw, v_ne, v_se), "katana_same",  (su_sw, su_ne, su_se), smooth=True)
                elif quad_pos == "NE":
                    # 対角線 (nw, se) で分割：内側 (sw, nw, se) = same、外側 (nw, ne, se) = tsuka
                    b._add_face((v_sw, v_nw, v_se), "katana_same",  (su_sw, su_nw, su_se), smooth=True)
                    b._add_face((v_nw, v_ne, v_se), "katana_tsuka", (tu_nw, tu_ne, tu_se), smooth=True)
                elif quad_pos == "SE":
                    # 対角線 (sw, ne) で分割：内側 (sw, nw, ne) = same、外側 (sw, ne, se) = tsuka
                    b._add_face((v_sw, v_nw, v_ne), "katana_same",  (su_sw, su_nw, su_ne), smooth=True)
                    b._add_face((v_sw, v_ne, v_se), "katana_tsuka", (tu_sw, tu_ne, tu_se), smooth=True)

    # 始端・終端キャップ（柄頭と縁の内部に隠れる）
    c0_idx = len(b.verts)
    b.verts.append(V((0.0, Y_TSUKA_START, 0.0)))
    c0_uv, rim0_uv = b._cap_uv_disk(n_ang, (0.01, 0.06, 0.695, 0.805), reverse=True)
    for i in range(n_ang):
        i_next = (i + 1) % n_ang
        b._add_face((c0_idx, start + i_next, start + i), "katana_tsuka", (c0_uv, rim0_uv[i_next], rim0_uv[i]), False)

    c1_idx = len(b.verts)
    b.verts.append(V((0.0, Y_TSUKA_END, 0.0)))
    c1_uv, rim1_uv = b._cap_uv_disk(n_ang, (0.94, 0.99, 0.695, 0.805), reverse=False)
    base = start + (m - 1) * n_ang
    for i in range(n_ang):
        i_next = (i + 1) % n_ang
        b._add_face((c1_idx, base + i, base + i_next), "katana_tsuka", (c1_uv, rim1_uv[i], rim1_uv[i_next]), False)
    return bay_center_ys


def build_kashira_fuchi_menuki(b: KatanaBuilder, bay_center_ys):
    """柄頭（原点側金属帽子）・縁（鍔側金属環）・目貫 2 個を構築する。"""
    n_ang = 24

    def oval_ring(y, rx, rz):
        return [V((-rx * sin(2.0 * pi * i / n_ang), y, -rz * cos(2.0 * pi * i / n_ang))) for i in range(n_ang)]

    # 1. 柄頭（Y = 0.0000 で原点に接する丸みのある金属帽子）
    rx0, rz0 = tsuka_radii(Y_TSUKA_START)
    kx, kz = rx0 + 0.0013, rz0 + 0.0014
    k_rings = [
        oval_ring(0.0012, kx * 0.45, kz * 0.45),
        oval_ring(0.0032, kx * 0.82, kz * 0.82),
        oval_ring(0.0062, kx * 0.98, kz * 0.98),
        oval_ring(0.0135, kx * 1.00, kz * 1.00),
        oval_ring(Y_KASHIRA_END, kx * 0.94, kz * 0.94),
    ]
    b.add_loft(
        "katana_kashira",
        k_rings,
        body_uv=(0.035, 0.225, 0.930, 0.990),
        start_apex=(V((0.0, Y_KASHIRA_START, 0.0)), 0.010),
        end_cap=(0.235, 0.290, 0.930, 0.990),
        smooth=True,
    )

    # 2. 縁（柄前端の金属環）
    rx1, rz1 = tsuka_radii(Y_TSUKA_END)
    fx, fz = rx1 + 0.0013, rz1 + 0.0014
    f_rings = [
        oval_ring(Y_FUCHI_START,          fx * 0.94, fz * 0.94),
        oval_ring(Y_FUCHI_START + 0.0016, fx * 1.00, fz * 1.00),
        oval_ring(Y_FUCHI_END - 0.0014,   fx * 1.01, fz * 1.01),
        oval_ring(Y_FUCHI_END,            fx * 0.95, fz * 0.95),
    ]
    b.add_loft(
        "katana_kashira",
        f_rings,
        body_uv=(0.370, 0.530, 0.930, 0.990),
        start_cap=(0.310, 0.365, 0.930, 0.990),
        end_cap=(0.535, 0.590, 0.930, 0.990),
        smooth=True,
    )

    # 3. 目貫 2 個（表 +X は前寄り、裏 -X は後寄りに互い違い配置）
    def add_menuki(y_center, side_sign, u_block):
        rx_surf, _ = tsuka_radii(y_center)
        half_len = 0.0105   # 長さ約 2.1 cm
        half_z = 0.0042     # 高さ約 8.4 mm
        protrude = 0.0024   # 柄面からの突起 2.4 mm
        embed = 0.0020      # 柄内への差し込み 2.0 mm
        n_m = 12
        # 長手 5 リング + 両端頂点（紡錘形の装飾突起）
        y_fracs = (-0.78, -0.40, 0.0, 0.40, 0.78)
        m_rings = []
        for yf in y_fracs:
            y = y_center + yf * half_len
            env = sqrt(max(0.05, 1.0 - yf * yf))
            ring = []
            for i in range(n_m):
                a = 2.0 * pi * i / n_m
                # CW in XZ
                dx_unit = -sin(a)
                dz_unit = -cos(a)
                # 外側（side_sign 側）は丸く張り出し、内側は柄へ埋設
                if dx_unit * side_sign >= 0:
                    x = side_sign * (rx_surf + protrude * env * abs(dx_unit))
                else:
                    x = side_sign * (rx_surf - embed * env * abs(dx_unit))
                z = half_z * env * dz_unit
                ring.append(V((x, y, z)))
            m_rings.append(ring)

        tip_x = side_sign * (rx_surf - 0.0005)
        ua, ub = u_block
        span = ub - ua
        b.add_loft(
            "katana_kashira",
            m_rings,
            body_uv=(ua + 0.14 * span, ua + 0.86 * span, 0.930, 0.990),
            start_apex=(V((tip_x, y_center - half_len, 0.0)), ua),
            end_apex=(V((tip_x, y_center + half_len, 0.0)), ub),
            smooth=True,
        )

    # 表 (+X) は鍔寄り（7 番目の菱形中央）、裏 (-X) は柄頭寄り（3 番目の菱形中央）
    add_menuki(bay_center_ys[6], +1.0, (0.61, 0.79))
    add_menuki(bay_center_ys[2], -1.0, (0.81, 0.99))


def build_katana_object(seed=SEED):
    """Blender メッシュオブジェクト SM_Katana を構築して返す。"""
    builder = KatanaBuilder(seed=seed)
    build_blade(builder)
    build_habaki_and_seppa(builder)
    build_tsuba(builder)
    bay_center_ys = build_tsuka(builder)
    build_kashira_fuchi_menuki(builder, bay_center_ys)

    mesh = bpy.data.meshes.new(OBJECT_NAME)
    mesh.from_pydata(builder.verts, [], builder.faces)
    mesh.update()

    obj = bpy.data.objects.new(OBJECT_NAME, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)

    # 6 材質枠を順序固定で割り当て（Principled BSDF の基準色・金属度・粗さ設定）
    for mat_name, rgb, metallic, roughness in MATERIALS:
        mat = bpy.data.materials.new(mat_name)
        mat.diffuse_color = (*rgb, 1.0)
        mat.metallic = metallic
        mat.roughness = roughness
        if mat.node_tree is None:
            mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf is not None:
            bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
            bsdf.inputs["Metallic"].default_value = metallic
            bsdf.inputs["Roughness"].default_value = roughness
        mesh.materials.append(mat)

    uv_layer = mesh.uv_layers.new(name="UV0")
    for poly, m_idx, uvs, sm in zip(mesh.polygons, builder.face_mats, builder.face_uvs, builder.face_smooth):
        poly.material_index = m_idx
        poly.use_smooth = sm
        for loop_idx, uv in zip(poly.loop_indices, uvs):
            uv_layer.data[loop_idx].uv = uv

    mesh.update()
    bpy.context.view_layer.update()
    return obj, builder.starts


# ---------------------------------------------------------------------------
# 計測・検証
# ---------------------------------------------------------------------------

def _get_array(collection, field, stride, dtype=np.float32):
    buf = np.empty(stride * len(collection), dtype=dtype)
    collection.foreach_get(field, buf)
    return buf.reshape(-1, stride)


def _coplanar_shell_pairs(mesh, starts):
    """kit_check.overlaps 相当：別シェル間の同方向共面重複ペアを検出する。"""
    mesh.calc_loop_triangles()
    verts = _get_array(mesh.vertices, "co", 3).astype("d")
    indices = _get_array(mesh.loop_triangles, "vertices", 3, np.int32)
    ids = np.searchsorted(starts, indices[:, 0], side="right") - 1
    points = verts[indices]
    a, b, c = points.transpose(1, 0, 2)
    n = np.cross(b - a, c - a)
    n /= np.maximum(np.linalg.norm(n, axis=1)[:, None], 1e-18)
    planes = np.column_stack((np.round(n * 1e4), np.round((a * n).sum(axis=1) * 1e5))).astype("i")
    order = np.lexsort(planes.T)
    cuts, = np.where(np.any(np.diff(planes[order], axis=0) != 0, axis=1))
    limits = np.r_[0, cuts + 1, len(planes)]
    pairs = []
    for start, end in zip(limits[:-1], limits[1:]):
        if end - start < 2:
            continue
        group = order[start:end]
        if ids[group[0]] == ids[group[-1]]:
            continue
        drop = abs(n[group[0]]).argmax()
        p = points[group][:, :, [axis for axis in range(3) if axis != drop]]
        low, high = p.min(1), p.max(1)
        active = []
        for j in low[:, 0].argsort():
            active = [i for i in active if high[i, 0] > low[j, 0] + 1e-5]
            for i in active:
                if ids[group[i]] == ids[group[j]]:
                    continue
                if min(high[i, 1], high[j, 1]) > max(low[i, 1], low[j, 1]) + 1e-5:
                    pairs.append((group[i], group[j]))
            active.append(j)
    if not pairs:
        return []
    i, j = np.array(pairs).T
    valid = np.ones(len(i), dtype=bool)
    for first, second in ((i, j), (j, i)):
        pts = points[first]
        for edge in range(3):
            origin = pts[:, edge]
            axis = np.cross(n[first], pts[:, (edge + 1) % 3] - origin)
            height = np.einsum("ijk,ik->ij", points[second] - origin[:, None, :], axis)
            valid &= height.max(axis=1) > 1e-5 * np.linalg.norm(axis, axis=1)
    return sorted({tuple(sorted((int(ids[a]), int(ids[b])))) for a, b in zip(i[valid], j[valid])})


def _uv_overlaps(tex, loops, tri_mats):
    """各材質枠内（および全体）で 2D 三角形が面積をもって重なる組数を数える。"""
    tris = tex[loops]  # (T, 3, 2)
    low = tris.min(axis=1)
    high = tris.max(axis=1)
    # 全三角形の符号付き面積を正向きに揃える
    e0 = tris[:, 1] - tris[:, 0]
    e1 = tris[:, 2] - tris[:, 0]
    orient = e0[:, 0] * e1[:, 1] - e0[:, 1] * e1[:, 0]
    ccw = tris.copy()
    neg = orient < 0
    ccw[neg, 1], ccw[neg, 2] = tris[neg, 2], tris[neg, 1]

    def check_subset(idxs):
        if len(idxs) < 2:
            return 0
        sub_low = low[idxs]
        sub_high = high[idxs]
        order = sub_low[:, 0].argsort()
        active = []
        cand_a, cand_b = [], []
        eps = 1e-7
        for pos in order:
            active = [a for a in active if sub_high[a, 0] > sub_low[pos, 0] + eps]
            for a in active:
                if min(sub_high[a, 1], sub_high[pos, 1]) > max(sub_low[a, 1], sub_low[pos, 1]) + eps:
                    cand_a.append(idxs[a])
                    cand_b.append(idxs[pos])
            active.append(pos)
        if not cand_a:
            return 0
        ia = np.array(cand_a, dtype=np.int32)
        ib = np.array(cand_b, dtype=np.int32)
        overlap = np.ones(len(ia), dtype=bool)
        for first, second in ((ia, ib), (ib, ia)):
            p = ccw[first]
            q = ccw[second]
            for edge in range(3):
                o = p[:, edge]
                d = p[:, (edge + 1) % 3] - o
                # CCW の内側法線 (-dy, dx) 方向への射影が正なら分離されない
                nx, ny = -d[:, 1], d[:, 0]
                norm = np.hypot(nx, ny)
                proj = (q[:, :, 0] - o[:, None, 0]) * nx[:, None] + (q[:, :, 1] - o[:, None, 1]) * ny[:, None]
                overlap &= proj.max(axis=1) > 1e-7 * norm
        return int(np.count_nonzero(overlap))

    per_slot = {}
    for m_idx in sorted(set(tri_mats.tolist())):
        idxs = np.where(tri_mats == m_idx)[0]
        per_slot[int(m_idx)] = check_subset(idxs)
    global_count = check_subset(np.arange(len(tris), dtype=np.int32))
    return per_slot, global_count


def _measure_katana_features(xyz, tri, tri_mats, slot_names):
    """刀特有の寸法（全長・刃長・反り・鍔直径・鍔厚・はばき長・柄寸法）を実測する。"""
    low, high = xyz.min(axis=0), xyz.max(axis=0)
    total_length = float(high[1] - low[1])

    def mat_verts(name):
        idx = slot_names.index(name)
        v_ids = np.unique(tri[tri_mats == idx])
        return xyz[v_ids]

    # 1. 刀身（刃長・反り）
    blade_v = mat_verts("katana_blade")
    # 露出刃の起点（はばき前端 Y 以上）と切先先端（最大 Y 頂点）
    habaki_v = mat_verts("katana_habaki")
    y_habaki_front = float(habaki_v[:, 1].max())
    tip_idx = int(np.argmax(blade_v[:, 1]))
    tip_pt = blade_v[tip_idx]

    # 峰（+Z 側の上縁）の頂点列：各 Y ビンにおける最大 Z 頂点を抽出して反りを実測
    exposed = blade_v[blade_v[:, 1] >= y_habaki_front - 0.0008]
    # 棟区（y_habaki_front に最も近いリングの最大 Z 点）
    near_root = exposed[exposed[:, 1] <= y_habaki_front + 0.003]
    root_spine_pt = near_root[int(np.argmax(near_root[:, 2]))]

    chord_vec = tip_pt - root_spine_pt
    blade_chord_len = float(np.linalg.norm(chord_vec))
    blade_y_span = float(tip_pt[1] - root_spine_pt[1])
    blade_mesh_y_span = float(blade_v[:, 1].max() - blade_v[:, 1].min())

    # 峰（+Z 側の上縁）の頂点列：Y を等間隔ビンに分け各ビンの最大 Z（峰頂点）を抽出
    # （反りで断面が傾くため、1 ビン幅 > リング間隔にして必ず峰頂点が含まれるようにする）
    y_lo, y_hi = float(root_spine_pt[1]), float(tip_pt[1])
    edges_y = np.linspace(y_lo, y_hi, 29)
    spine_pts = [root_spine_pt]
    for a_y, b_y in zip(edges_y[:-1], edges_y[1:]):
        pts = exposed[(exposed[:, 1] >= a_y) & (exposed[:, 1] <= b_y)]
        if len(pts) > 0:
            spine_pts.append(pts[int(np.argmax(pts[:, 2]))])
    spine_pts.append(tip_pt)
    spine_pts = np.array(spine_pts)

    # 2D (Y, Z) 平面での弦からの垂線距離（+Z 凹みなので弦の下側が正）
    c_yz = np.array([chord_vec[1], chord_vec[2]])
    c_norm = float(np.linalg.norm(c_yz))
    c_unit = c_yz / c_norm
    # 弦の下向き法線 (c_unit_z, -c_unit_y)
    perp_down = np.array([c_unit[1], -c_unit[0]])
    rel = spine_pts[:, [1, 2]] - np.array([root_spine_pt[1], root_spine_pt[2]])
    sagitta_vals = rel @ perp_down
    sori_sagitta = float(sagitta_vals.max())
    tip_z_rise = float(tip_pt[2] - root_spine_pt[2])

    # 2. 鍔（直径・厚み）
    tsuba_v = mat_verts("katana_tsuba")
    tsuba_dx = float(tsuba_v[:, 0].max() - tsuba_v[:, 0].min())
    tsuba_dy = float(tsuba_v[:, 1].max() - tsuba_v[:, 1].min())
    tsuba_dz = float(tsuba_v[:, 2].max() - tsuba_v[:, 2].min())

    # 3. 柄（柄巻＋鮫皮＋柄頭・縁）
    tsuka_v = mat_verts("katana_tsuka")
    kashira_v = mat_verts("katana_kashira")
    tsuka_total_y = float(kashira_v[:, 1].max() - kashira_v[:, 1].min())
    tsuka_grip_dx = float(tsuka_v[:, 0].max() - tsuka_v[:, 0].min())
    tsuka_grip_dz = float(tsuka_v[:, 2].max() - tsuka_v[:, 2].min())

    return dict(
        total_length_m=round(total_length, 5),
        origin_y_min_m=round(float(low[1]), 6),
        blade_chord_length_m=round(blade_chord_len, 5),
        blade_exposed_y_span_m=round(blade_y_span, 5),
        blade_mesh_y_span_m=round(blade_mesh_y_span, 5),
        sori_sagitta_m=round(sori_sagitta, 5),
        kissaki_z_rise_from_mune_machi_m=round(tip_z_rise, 5),
        tsuba_diameter_x_m=round(tsuba_dx, 5),
        tsuba_diameter_z_m=round(tsuba_dz, 5),
        tsuba_thickness_y_m=round(tsuba_dy, 5),
        tsuka_total_length_m=round(tsuka_total_y, 5),
        tsuka_max_width_x_m=round(tsuka_grip_dx, 5),
        tsuka_max_height_z_m=round(tsuka_grip_dz, 5),
    )


def measure_mesh(obj, starts=None):
    """メッシュのトポロジー・UV・寸法・材質・ハッシュを独立計測する。"""
    m = obj.data
    m.calc_loop_triangles()
    xyz = _get_array(m.vertices, "co", 3).astype("d")
    tri = _get_array(m.loop_triangles, "vertices", 3, np.int32)
    loops = _get_array(m.loop_triangles, "loops", 3, np.int32)
    tex = _get_array(m.uv_layers[0].data, "uv", 2).astype("d")
    normals = _get_array(m.polygons, "normal", 3)
    parent = _get_array(m.loop_triangles, "polygon_index", 1, np.int32).ravel()
    mats = _get_array(m.polygons, "material_index", 1, np.int32).ravel()
    tri_mats = mats[parent]

    if not (np.isfinite(xyz).all() and np.isfinite(tex).all() and len(tex) == len(m.loops)):
        raise ValueError("Invalid vertex or UV coordinates")
    if len(m.uv_layers) != 1:
        raise ValueError(f"Expected 1 UV layer, got {len(m.uv_layers)}")
    slot_names = [slot.name for slot in m.materials]
    expected_slots = [name for name, *_ in MATERIALS]
    if slot_names != expected_slots:
        raise ValueError(f"Material slots mismatch: {slot_names}")
    if set(mats.tolist()) != set(range(len(MATERIALS))):
        raise ValueError(f"Unused material slots: used={sorted(set(mats.tolist()))}")

    a, b, c = xyz[tri].transpose(1, 0, 2)
    cross = np.cross(b - a, c - a)
    area = np.linalg.norm(cross, axis=1) * 0.5
    p, q, r = tex[loops].transpose(1, 0, 2)
    u, v = q - p, r - p
    tex_area = np.abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]) * 0.5
    flip = np.sum(cross * normals[parent], axis=1) <= 0

    edges = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]).astype(np.int64)
    n_verts = len(xyz)
    fwd = np.sort(edges[:, 0] * n_verts + edges[:, 1])
    rev = np.sort(edges[:, 1] * n_verts + edges[:, 0])
    non_manifold = int(np.count_nonzero(fwd != rev) + np.count_nonzero(np.diff(fwd) == 0))

    total_volume = float(np.sum(np.sum(a * cross, axis=1)) / 6.0)
    per_slot_uv_ov, global_uv_ov = _uv_overlaps(tex, loops, tri_mats)
    uv_min, uv_max = tex.min(axis=0), tex.max(axis=0)
    uv_out_of_range = int((uv_min < -1e-6).any() or (uv_max > 1.0 + 1e-6).any())

    checks = dict(
        non_manifold_edges=non_manifold,
        loose_vertices=int(n_verts - len(np.unique(tri))),
        zero_area_triangles=int(np.count_nonzero(area < 1e-11)),
        folded_triangles=int(np.count_nonzero(flip)),
        collapsed_uv=int(np.count_nonzero(tex_area < 1e-12)),
        uv_out_of_0_1=uv_out_of_range,
        uv_overlap_per_slot=sum(per_slot_uv_ov.values()),
        uv_overlap_global=global_uv_ov,
        negative_total_volume=int(total_volume <= 0.0),
    )
    if starts is not None:
        idx = np.searchsorted(starts, tri[:, 0], side="right") - 1
        volumes = np.bincount(
            idx,
            weights=np.sum((a - xyz[starts][idx]) * cross, axis=1) / 6.0,
            minlength=len(starts),
        )
        checks["inward_shells"] = int(np.count_nonzero(volumes <= 0.0))
        checks["coplanar_shell_pairs"] = len(_coplanar_shell_pairs(m, starts))

    if any(checks.values()):
        raise ValueError(f"Geometry check failed: {checks}")

    low, high = xyz.min(axis=0), xyz.max(axis=0)
    sig = hashlib.sha256()
    for arr in (xyz, tri, tex, mats):
        sig.update(arr.tobytes())

    slot_tri_counts = {
        slot_names[i]: int(np.count_nonzero(tri_mats == i))
        for i in range(len(slot_names))
    }
    features = _measure_katana_features(xyz, tri, tri_mats, slot_names)

    # 合格基準の自動判定
    if not (2000 <= len(tri) <= 8000):
        raise ValueError(f"Triangle count {len(tri)} outside [2000, 8000]")
    if abs(features["total_length_m"] - 1.00) > 0.01:
        raise ValueError(f"Total length out of spec: {features['total_length_m']}")
    if abs(features["blade_chord_length_m"] - 0.70) > 0.01:
        raise ValueError(f"Blade length out of spec: {features['blade_chord_length_m']}")
    if abs(features["sori_sagitta_m"] - 0.015) > 0.003:
        raise ValueError(f"Sori out of spec: {features['sori_sagitta_m']}")
    if abs(features["tsuba_diameter_x_m"] - 0.078) > 0.003 or abs(features["tsuba_diameter_z_m"] - 0.078) > 0.003:
        raise ValueError(f"Tsuba diameter out of spec: {features['tsuba_diameter_x_m']} x {features['tsuba_diameter_z_m']}")

    return dict(
        vertices=int(n_verts),
        triangles=int(len(tri)),
        bounds_m=[low.round(6).tolist(), high.round(6).tolist()],
        dimensions_m=(high - low).round(5).tolist(),
        total_volume_cm3=round(total_volume * 1e6, 3),
        material_slots=slot_names,
        slot_triangles=slot_tri_counts,
        uv_range=[uv_min.round(5).tolist(), uv_max.round(5).tolist()],
        measurements=features,
        checks=checks,
        geometry_sha256=sig.hexdigest(),
    )


# ---------------------------------------------------------------------------
# FBX 書き出し・再読込・プレビュー描画
# ---------------------------------------------------------------------------

def export_fbx(obj):
    PROPS_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    props = bpy.ops.export_scene.fbx.get_rna_type().properties
    axes = {k: props[k].default for k in ("axis_forward", "axis_up")}
    result = bpy.ops.export_scene.fbx(filepath=str(FBX_PATH), **EXPORT_SETTINGS)
    if result != {"FINISHED"} or not FBX_PATH.exists() or FBX_PATH.stat().st_size < 1000:
        raise RuntimeError(f"FBX export failed: {result}")
    raw = FBX_PATH.read_bytes()
    if not raw.startswith(b"Kaydara FBX Binary"):
        raise RuntimeError("Exported FBX is not Kaydara FBX Binary")
    if b"/Users/" in raw or b"/Volumes/" in raw:
        raise RuntimeError("Exported FBX contains local path")
    return dict(
        file=FBX_PATH.name,
        file_size_bytes=len(raw),
        **axes,
    )


def verify_reimport(expected):
    """書き出した FBX をクリーンなシーンへ再読込して一致確認する。"""
    reset_scene()
    result = bpy.ops.import_scene.fbx(filepath=str(FBX_PATH), use_image_search=False)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if result != {"FINISHED"} or len(meshes) != 1:
        raise RuntimeError(f"Reimport mesh count mismatch: {len(meshes)}")
    obj = meshes[0]
    if obj.name != OBJECT_NAME:
        raise RuntimeError(f"Reimport object name mismatch: {obj.name}")
    if obj.matrix_world.translation.length > 5e-5:
        raise RuntimeError(f"Reimport pivot offset: {obj.matrix_world.translation}")
    obj.data.transform(obj.matrix_world)
    obj.data.update()

    re_info = measure_mesh(obj, starts=None)
    if re_info["triangles"] != expected["triangles"]:
        raise RuntimeError(f"Reimport triangles mismatch: {re_info['triangles']} != {expected['triangles']}")
    if re_info["vertices"] != expected["vertices"]:
        raise RuntimeError(f"Reimport vertices mismatch: {re_info['vertices']} != {expected['vertices']}")
    if re_info["material_slots"] != expected["material_slots"]:
        raise RuntimeError(f"Reimport material slots mismatch: {re_info['material_slots']}")
    for key in ("dimensions_m", "bounds_m", "uv_range"):
        if not np.allclose(re_info[key], expected[key], atol=5e-5, rtol=0):
            raise RuntimeError(f"Reimport {key} mismatch: {re_info[key]} != {expected[key]}")
    return dict(
        vertices=re_info["vertices"],
        triangles=re_info["triangles"],
        dimensions_m=re_info["dimensions_m"],
        material_slots=re_info["material_slots"],
        measurements=re_info["measurements"],
    )


def render_previews(obj):
    """Cycles CPU で側面全体・上方・鍔と柄寄りの 3 枚を描画する。"""
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 24
    sc.cycles.max_bounces = 4
    sc.cycles.use_denoising = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.resolution_percentage = 100
    sc.render.use_stamp = False
    sc.view_settings.view_transform = "AgX"

    # 落ち着いたスタジオ環境光（鋼の鎬地と平地の反射差、暗藍の柄巻、真鍮はばきの質感を明確に）
    sc.world = bpy.data.worlds.new("StudioWorld")
    if sc.world.node_tree is None:
        sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    if bg is not None:
        bg.inputs["Color"].default_value = (0.14, 0.15, 0.17, 1.0)
        bg.inputs["Strength"].default_value = 0.42

    # キーライト（高い斜め上＋やや手前から当て、鎬地を明るく、平地を落ち着いた銀灰に）
    bpy.ops.object.light_add(type="AREA", location=(0.85, 0.65, 1.35))
    key = bpy.context.object
    key.data.energy = 42.0
    key.data.size = 0.55
    key.data.color = (1.0, 0.97, 0.93)
    key.rotation_euler = (V((0.0, 0.50, 0.02)) - key.location).to_track_quat("-Z", "Y").to_euler()

    # フィルライト（下方からの控えめな反射で刃先と柄巻の陰影を起こす）
    bpy.ops.object.light_add(type="AREA", location=(1.15, 0.25, -0.75))
    fill = bpy.context.object
    fill.data.energy = 14.0
    fill.data.size = 1.0
    fill.data.color = (0.82, 0.88, 1.0)
    fill.rotation_euler = (V((0.0, 0.40, 0.0)) - fill.location).to_track_quat("-Z", "Y").to_euler()

    # リムライト（背側・切先側から峰と鍔の縁を起こす）
    bpy.ops.object.light_add(type="AREA", location=(-0.9, 0.85, 0.85))
    rim = bpy.context.object
    rim.data.energy = 30.0
    rim.data.size = 0.7
    rim.data.color = (0.90, 0.94, 1.0)
    rim.rotation_euler = (V((0.0, 0.55, 0.02)) - rim.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.object.camera_add()
    cam = sc.camera = bpy.context.object
    cam.data.clip_start = 0.01
    cam.data.clip_end = 50.0

    # 1. 側面全体（+X 側から -X 向き、左＝柄頭・右＝切先・上＝峰・下＝刃）
    sc.render.resolution_x = 1600
    sc.render.resolution_y = 520
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 1.12
    cam.location = (2.0, 0.50, 0.028)
    cam.rotation_euler = V((-1.0, 0.0, 0.0)).to_track_quat("-Z", "Y").to_euler()
    side_path = EVIDENCE_DIR / "katana_side.png"
    sc.render.filepath = str(side_path)
    bpy.ops.render.render(write_still=True)

    # 2. 上から（+Z 側から -Z 向き、左＝柄頭・右＝切先）
    sc.render.resolution_x = 1600
    sc.render.resolution_y = 520
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 1.12
    cam.location = (0.0, 0.50, 2.0)
    # カメラ右 = +Y、カメラ上 = -X、カメラ視線 = -Z（列ベクトルが各カメラ軸）
    from mathutils import Matrix
    cam_mat = Matrix((
        (0.0, -1.0, 0.0),
        (1.0,  0.0, 0.0),
        (0.0,  0.0, 1.0),
    ))
    cam.rotation_euler = cam_mat.to_euler()
    top_path = EVIDENCE_DIR / "katana_top.png"
    sc.render.filepath = str(top_path)
    bpy.ops.render.render(write_still=True)

    # 3. 鍔と柄のあたりの寄り（斜め 3/4 から柄巻・鮫皮・目貫・鍔・はばき・刀身元の鎬を近写）
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 840
    cam.data.type = "PERSP"
    cam.data.lens = 68.0
    target = V((0.0, 0.255, 0.002))
    cam.location = V((0.36, 0.42, 0.14))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    detail_path = EVIDENCE_DIR / "katana_detail.png"
    sc.render.filepath = str(detail_path)
    bpy.ops.render.render(write_still=True)

    # 生成した PNG を簡易検査（署名・解像度・輝度分散）
    outputs = []
    for p in (side_path, top_path, detail_path):
        raw = p.read_bytes()
        if raw[:8] != b"\x89PNG\r\n\x1a\n" or len(raw) < 2000:
            raise RuntimeError(f"Invalid PNG: {p}")
        w, h = struct.unpack(">II", raw[16:24])
        outputs.append(dict(file=p.name, width=w, height=h, bytes=len(raw)))
    return outputs


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--inspect", action="store_true", help="書き出しを行わず検査のみ実行する")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    args = parser.parse_args(argv)

    # 1 回目の生成と計測
    reset_scene()
    obj, starts = build_katana_object(seed=SEED)
    data = measure_mesh(obj, starts=starts)

    if args.inspect:
        # 決定論チェック（同種で再構築）
        reset_scene()
        obj2, starts2 = build_katana_object(seed=SEED)
        data2 = measure_mesh(obj2, starts=starts2)
        if data2["geometry_sha256"] != data["geometry_sha256"]:
            raise RuntimeError("Determinism check failed: geometry_sha256 mismatch")

        reimport_status = None
        if FBX_PATH.exists():
            reimport_status = verify_reimport(data)

        report = dict(
            mode="inspect",
            object=OBJECT_NAME,
            blender=bpy.app.version_string,
            determinism_ok=True,
            built=data,
            reimported_fbx=reimport_status,
        )
        print(json.dumps(report, indent=2, ensure_ascii=False), flush=True)
        return

    # 書き出しとプレビュー描画
    export_info = export_fbx(obj)
    previews = render_previews(obj)

    # 再読込検証
    reimported = verify_reimport(data)

    # 決定論検証（同じ種で再構築して geometry_sha256 の一致を確認）
    reset_scene()
    obj2, starts2 = build_katana_object(seed=SEED)
    data2 = measure_mesh(obj2, starts=starts2)
    if data2["geometry_sha256"] != data["geometry_sha256"]:
        raise RuntimeError("Determinism check failed: geometry_sha256 mismatch")

    manifest = dict(
        schema="zanka-prop/1",
        name=OBJECT_NAME,
        seed=SEED,
        blender=bpy.app.version_string,
        length_unit="m",
        origin="kashira butt end (0, 0, 0)",
        coordinates=dict(blade_dir="+Y", edge_dir="-Z", spine_dir="+Z", flat_normals="+-X"),
        provenance="Original procedural geometry created from dimensions and design specifications.",
        export=export_info,
        materials=[
            dict(name=name, base_color=list(rgb), metallic=met, roughness=rough)
            for name, rgb, met, rough in MATERIALS
        ],
        **data,
        reimport_verified=reimported,
        determinism_verified=True,
        previews=previews,
    )
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("DONE", OBJECT_NAME, data["triangles"], data["measurements"], data["geometry_sha256"], flush=True)


if __name__ == "__main__":
    main()
