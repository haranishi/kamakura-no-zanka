"""主人公の斬りの表を更新する。--check では日付を除き生成結果と照合する。"""
import argparse
import datetime
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "Assets/Characters/hero/clips_sword.json"
OUTPUT = ROOT / "Zanka/Source/Zanka/Private/ZankaSwordTable.inl"


def generate():
    clips = {c["name"]: c for c in json.loads(SOURCE.read_text(encoding="utf-8"))}
    lines = []
    rows = []
    for letter in "AB":
        name = f"CMU_SwordCut{letter}_Step"
        clip = clips[name]
        travel = clip["travel"]
        points = travel["curve"]
        if not (len(points) == clip["frames"] and points[0] == [0, 0]
                and points[-1][0] == 1 and math.isclose(points[-1][1], travel["total_m"], abs_tol=1e-6)
                and all(a < b and x <= y for (a, x), (b, y) in zip(points, points[1:]))
                and 0 < clip["contact_phase"] < 1 - clip["blend_out"] / clip["seconds"]
                and math.isclose((len(points) - 1) / clip["fps"], clip["seconds"])):
            raise ValueError(name)
        lines.append(f"constexpr FPoint Travel{letter}[] = {{")
        lines.extend(f"\t{{{p}, {d}}}," for p, d in points)
        lines.append("};")
        rows.append(f'\t{{"{name}", {clip["seconds"]}, {clip["blend_in"]}, {clip["blend_out"]}, '
                    f'{clip["contact_phase"]}, {travel["total_m"]}, Travel{letter}, {len(points)}}},')
    return "\n".join([*lines, "constexpr FClip Cuts[] = {", *rows, "};", ""])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    body = generate()
    if parser.parse_args().check:
        if OUTPUT.read_text(encoding="utf-8").partition("\n")[2] != body:
            raise SystemExit("斬りの数値表を再生成してください")
    else:
        header = f"// Unreal/{SOURCE.relative_to(ROOT)} から {datetime.date.today()} に自動生成。手で直さない。\n"
        OUTPUT.write_text(header + body, encoding="utf-8")
