#!/usr/bin/env python3
"""Poly Haven（CC0）の素材を、一覧（manifest）どおりに取得して台帳に記録する。

使い方:
  python3 -I Tools/fetch_polyhaven.py plan  [--manifest Assets/polyhaven_manifest.json]   # 取得量だけ見積もる
  python3 -I Tools/fetch_polyhaven.py fetch [--manifest ...] [--only ID,ID]              # 取得する

- 保存先: Unreal/Assets/ThirdParty/polyhaven/<id>/（Git の対象外・一覧から再取得できる）
- 台帳: Unreal/provenance/polyhaven_ledger.json（id・種類・解像度・URL・ライセンス・取得日・SHA-256）
- 通信は curl（Python の証明書設定に左右されない）。User-Agent は Poly Haven の API 規約に従い、
  用途がわかる汎用の名前にする（個人名・メール・プロジェクト名は入れない）。
"""
import argparse
import datetime
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UA = "ue-asset-prep/1.0 (offline asset download for a game prototype)"
API = "https://api.polyhaven.com"


def curl_json(url):
    out = subprocess.run(["curl", "-sS", "--fail", "--max-time", "60", "-A", UA, url],
                         capture_output=True, check=True).stdout
    return json.loads(out)


def curl_file(url, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    subprocess.run(["curl", "-sS", "--fail", "--max-time", "600", "-A", UA, "-o", str(tmp), url], check=True)
    tmp.rename(dest)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def pick_texture_files(files, res, maps):
    """files = /files/<id> の結果。maps = ['Diffuse','nor_dx','arm'] のように、取る地図の名前。"""
    picked = []
    for m in maps:
        node = files.get(m)
        if not node:
            continue
        r = node.get(res) or node.get("2k") or node.get("1k")
        if not r:
            continue
        fmt = "jpg" if "jpg" in r else ("png" if "png" in r else next(iter(r)))
        item = r[fmt]
        picked.append({"map": m, "res": res, "format": fmt, "url": item["url"], "size": item.get("size", 0)})
    return picked


def pick_model_files(files, res):
    node = files.get("fbx") or files.get("gltf")
    if not node:
        return []
    kind = "fbx" if "fbx" in files else "gltf"
    r = node.get(res) or node.get("2k") or node.get("1k")
    if not r:
        return []
    item = r[kind]
    picked = [{"map": kind, "res": res, "format": kind, "url": item["url"], "size": item.get("size", 0),
               "path": Path(item["url"]).name}]
    for rel, inc in (item.get("include") or {}).items():
        picked.append({"map": "include", "res": res, "format": Path(rel).suffix.lstrip("."), "url": inc["url"],
                       "size": inc.get("size", 0), "path": rel})
    return picked


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["plan", "fetch"])
    ap.add_argument("--manifest", default=str(ROOT / "Assets" / "polyhaven_manifest.json"))
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    only = set(filter(None, args.only.split(",")))
    maps = manifest.get("texture_maps", ["Diffuse", "nor_dx", "arm"])
    ledger_path = ROOT / "provenance" / "polyhaven_ledger.json"
    ledger = json.loads(ledger_path.read_text(encoding="utf-8")) if ledger_path.exists() else {}
    total = 0
    for entry in manifest["assets"]:
        aid, kind, res = entry["id"], entry["kind"], entry.get("res", manifest.get("res", "2k"))
        if only and aid not in only:
            continue
        info = curl_json(f"{API}/info/{aid}")
        files = curl_json(f"{API}/files/{aid}")
        picked = pick_texture_files(files, res, maps) if kind == "texture" else pick_model_files(files, res)
        size = sum(p["size"] for p in picked)
        total += size
        print(f"{aid:28s} {kind:8s} {res:3s} files={len(picked):2d} {size/1e6:7.1f} MB  role={entry.get('role','')}")
        if args.mode == "plan":
            continue
        dest_dir = ROOT / "Assets" / "ThirdParty" / "polyhaven" / aid
        rec = {"id": aid, "kind": kind, "role": entry.get("role", ""), "name": info.get("name"),
               "license": "CC0-1.0", "source": f"https://polyhaven.com/a/{aid}",
               "authors": info.get("authors", {}), "retrieved": datetime.date.today().isoformat(), "files": []}
        for p in picked:
            rel = p.get("path") or f"{aid}_{p['map']}_{p['res']}.{p['format']}"
            dest = dest_dir / rel
            if not dest.exists():
                curl_file(p["url"], dest)
            rec["files"].append({"path": str(dest.relative_to(ROOT)), "map": p["map"], "url": p["url"],
                                 "bytes": dest.stat().st_size, "sha256": sha256(dest)})
        ledger[aid] = rec
        ledger_path.parent.mkdir(parents=True, exist_ok=True)
        ledger_path.write_text(json.dumps(ledger, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    print(f"合計 {total/1e6:.1f} MB")


if __name__ == "__main__":
    sys.exit(main())
