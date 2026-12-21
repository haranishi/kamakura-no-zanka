#!/usr/bin/env python3
"""素材台帳 (Unreal/provenance/asset_ledger.json) の整合性を検査する（標準ライブラリのみ）。

検査内容:
1. 必須項目・型・ID 重複・evidence パス実在・unknown と status の整合。
2. 既存台帳（polyhaven_manifest/ledger, characters_web_dist, characters_meshy_1127, kit_manifest）との突合。
3. Unreal/Zanka/Content を os.walk で走査し、.uasset（および .umap / Data/*.json）のファイル名だけを見て
   台帳のどれにも属さない孤立アセットを検出（ファイル中身は一切開かない）。
4. unknown / needs_review の件数集計。終了コード 0 = エラー 0・孤立 0・不明 0。
"""
import fnmatch
import json
import os
import sys
from collections import Counter
from pathlib import Path

REQUIRED_KEYS = (
    "id",
    "ue_path",
    "source",
    "license",
    "attribution_required",
    "commercial_ok",
    "ai_generated",
    "shipped",
    "evidence",
    "status",
)
TRI_KEYS = ("attribution_required", "commercial_ok", "ai_generated", "shipped")
TRI_VALUES = (True, False, "unknown")
VALID_STATUS = ("confirmed", "needs_review")


def is_tri(val):
    if isinstance(val, bool):
        return True
    return val == "unknown"


def has_unknown(entry):
    for key in TRI_KEYS:
        if entry.get(key) == "unknown":
            return True
    for key in ("source", "license"):
        v = entry.get(key)
        if isinstance(v, str) and v.strip().lower().startswith("unknown"):
            return True
    return False


def main():
    here = Path(__file__).resolve()
    repo_root = here.parents[2]
    unreal_dir = repo_root / "Unreal"
    ledger_path = here.parent / "asset_ledger.json"

    errors = []
    ledger = json.loads(ledger_path.read_text(encoding="utf-8"))
    assets = ledger.get("assets")
    if not isinstance(assets, list) or not assets:
        print("ERROR: asset_ledger.json の assets が空または配列ではありません。")
        return 2

    seen_ids = set()
    patterns = []
    unknown_entries = []
    unknown_field_count = 0
    needs_review_entries = []
    groups = Counter()

    for idx, item in enumerate(assets):
        aid = item.get("id", f"<index:{idx}>")
        for key in REQUIRED_KEYS:
            if key not in item:
                errors.append(f"[{aid}] 必須項目不足: {key}")
        if aid in seen_ids:
            errors.append(f"[{aid}] id 重複")
        seen_ids.add(aid)

        for key in TRI_KEYS:
            val = item.get(key)
            if not is_tri(val):
                errors.append(f"[{aid}] {key} の値が不正: {val!r}")
            elif val == "unknown":
                unknown_field_count += 1

        for key in ("source", "license"):
            v = item.get(key)
            if isinstance(v, str) and v.strip().lower().startswith("unknown"):
                unknown_field_count += 1

        status = item.get("status")
        if status not in VALID_STATUS:
            errors.append(f"[{aid}] status が不正: {status!r}")

        item_has_unknown = has_unknown(item)
        if item_has_unknown:
            unknown_entries.append(item)
            if status != "needs_review":
                errors.append(f"[{aid}] unknown を含むのに status={status!r}（needs_review であるべき）")
        if status == "needs_review":
            needs_review_entries.append(item)

        ev = item.get("evidence")
        ev_list = [ev] if isinstance(ev, str) else (ev if isinstance(ev, list) else [])
        if not ev_list:
            errors.append(f"[{aid}] evidence が空")
        for rel in ev_list:
            if not isinstance(rel, str) or not (repo_root / rel).exists():
                errors.append(f"[{aid}] evidence が存在しない: {rel!r}")

        groups[item.get("group", "(未分類)")] += 1

        ue_pats = item.get("ue_content_patterns")
        if isinstance(ue_pats, list):
            for p in ue_pats:
                patterns.append((p, aid))
        ue_p = item.get("ue_path")
        if isinstance(ue_p, str) and ue_p.startswith("/Game/"):
            patterns.append((ue_p, aid))

    # 既存台帳との突合（読むだけ）
    ph_manifest = json.loads((unreal_dir / "Assets/polyhaven_manifest.json").read_text(encoding="utf-8"))
    ph_ledger = json.loads((unreal_dir / "provenance/polyhaven_ledger.json").read_text(encoding="utf-8"))
    manifest_ids = {a["id"] for a in ph_manifest["assets"]}
    ledger_ph_ids = set(ph_ledger.keys())
    if manifest_ids != ledger_ph_ids:
        errors.append(
            f"Poly Haven manifest/ledger 不一致: only_manifest={sorted(manifest_ids - ledger_ph_ids)} "
            f"only_ledger={sorted(ledger_ph_ids - manifest_ids)}"
        )
    for a in ph_manifest["assets"]:
        prefix = "ph_tex_" if a["kind"] == "texture" else "ph_model_"
        expected_id = prefix + a["id"]
        if expected_id not in seen_ids:
            errors.append(f"Poly Haven 台帳漏れ: {expected_id}")

    web_chars = json.loads((unreal_dir / "provenance/characters_web_dist.json").read_text(encoding="utf-8"))
    for c in web_chars["assets"]:
        if f"char_web_{c['id']}" not in seen_ids:
            errors.append(f"Web 人物モデル漏れ: char_web_{c['id']}")
        if f"anim_web_meshy_{c['id']}" not in seen_ids:
            errors.append(f"Web 人物動作漏れ: anim_web_meshy_{c['id']}")

    m1127 = json.loads((unreal_dir / "provenance/characters_meshy_1127.json").read_text(encoding="utf-8"))
    for c in m1127["assets"]:
        if f"char_1127_{c['id']}" not in seen_ids:
            errors.append(f"Meshy 1127 人物モデル漏れ: char_1127_{c['id']}")
        if f"anim_1127_{c['id']}" not in seen_ids:
            errors.append(f"Meshy 1127 人物動作漏れ: anim_1127_{c['id']}")

    kit = json.loads((unreal_dir / "Assets/Authored/kit/kit_manifest.json").read_text(encoding="utf-8"))
    for m in kit["models"]:
        if f"kit_{m['name']}" not in seen_ids:
            errors.append(f"建物キット漏れ: kit_{m['name']}")

    # Unreal/Zanka/Content の走査（ファイル名のみ・中身は開かない）
    content_dir = unreal_dir / "Zanka/Content"
    uasset_total = 0
    other_content_total = 0
    unmatched_uassets = []
    unmatched_others = []

    if content_dir.is_dir():
        for dirpath, _, filenames in os.walk(content_dir):
            for fname in sorted(filenames):
                ext = os.path.splitext(fname)[1].lower()
                if ext not in (".uasset", ".umap", ".json"):
                    continue
                full_rel = os.path.relpath(os.path.join(dirpath, fname), content_dir)
                stem_rel = os.path.splitext(full_rel)[0].replace(os.sep, "/")
                ue_obj = "/Game/" + stem_rel
                matched = any(fnmatch.fnmatchcase(ue_obj, pat) for pat, _ in patterns)
                if ext == ".uasset":
                    uasset_total += 1
                    if not matched:
                        unmatched_uassets.append(ue_obj)
                else:
                    other_content_total += 1
                    if not matched:
                        unmatched_others.append(ue_obj)
    else:
        errors.append(f"Content ディレクトリが見つかりません: {content_dir}")

    # サマリ出力
    print("=== Zanka Asset Ledger Check ===")
    print(f"台帳件数: {len(assets)} 件（{len(groups)} グループ）")
    print(f"Poly Haven 突合: manifest={len(manifest_ids)} / ledger={len(ledger_ph_ids)} (一致={manifest_ids == ledger_ph_ids})")
    print(
        f"Content 走査（ファイル名のみ）: .uasset={uasset_total} 件（未照合={len(unmatched_uassets)}）, "
        f".umap/.json={other_content_total} 件（未照合={len(unmatched_others)}）"
    )
    print(f"整合エラー: {len(errors)} 件")
    print(
        f"不明 (unknown) を含む項目: {len(unknown_entries)} 件"
        f"（unknown フィールド計 {unknown_field_count} 箇所）, 要確認 (needs_review): {len(needs_review_entries)} 件"
    )

    if errors:
        print("\n[整合エラー]")
        for e in errors[:20]:
            print(f"  - {e}")

    if unmatched_uassets or unmatched_others:
        print("\n[台帳に未属の Content ファイル]")
        for u in (unmatched_uassets + unmatched_others)[:30]:
            print(f"  - {u}")

    if needs_review_entries:
        by_group = Counter(item.get("group", "(未分類)") for item in needs_review_entries)
        print("\n[要確認 (needs_review) の内訳]")
        for g, cnt in by_group.most_common():
            print(f"  - {g}: {cnt} 件")

    ok = (
        len(errors) == 0
        and len(unmatched_uassets) == 0
        and len(unmatched_others) == 0
        and len(unknown_entries) == 0
        and len(needs_review_entries) == 0
    )
    print(f"\n判定: {'PASS (不明 0)' if ok else 'NEEDS_REVIEW (出荷前に要確認の解消が必要)'}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
