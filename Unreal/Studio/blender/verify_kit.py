"""Read the completed delivery, reimport each FBX and rebuild in memory for comparison."""
import json
from pathlib import Path
import struct
import sys

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_kit import KIT, MANIFEST, PREVIEWS, axis, models, reset
from kit_check import array, measure
from kit_lib import Kit, SWATCH
from kit_preview import ANGLES

# 屋根を持つ型と、繰り返す柵や柱列では必要な細かさが違う。従来の20型の基準は保つ。
FILL_BUDGET = {
    "Mai": (30000, 80000), "Hall": (80000, 160000), "Romon": (80000, 160000),
    "Gate": (30000, 80000), "Torii": (1000, 4000), "Stairs": (15000, 50000),
    "GreatHall": (5000, 20000), "Burnt": (15000, 50000), "Pier": (8000, 20000),
    "Rail": (44, 44), "Post": (800, 1200),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify_fbx(row):
    name = row["name"]
    path = KIT/row["file"]
    require(path.name==name+".fbx" and path.parent==KIT/"fbx",name+" wrong location")
    buf = path.read_bytes()
    require(buf.startswith(b"Kaydara FBX Binary") and b"/Users/" not in buf and b"/Volumes/" not in buf,
            name+" unexpected FBX header or local path")
    reset()
    result = bpy.ops.import_scene.fbx(filepath=str(path),use_image_search=False)
    meshes = [o for o in bpy.context.scene.objects if o.type=="MESH"]
    require(result=={"FINISHED"} and len(meshes)==1,name+" mesh count")
    obj = meshes[0]
    require(obj.name==name and obj.matrix_world.translation.length<.00005,name+" name or pivot")
    obj.data.transform(obj.matrix_world)
    obj.data.update()
    info = measure(obj)
    require(info["triangles"]==row["triangles"],name+" triangle count")
    slots = info["material_slots"]
    require(slots==row["material_slots"] and set(slots)<=SWATCH.keys(),name+" slots "+str(slots))
    if "roof_tile" in slots:
        require(name.startswith(("SM_Jochiji_","SM_House_Kura_","SM_Wall_Fence_")) or
                name in {"SM_Fill_"+s for s in ("Mai", "Hall", "Romon", "Gate")},name+" unexpected tiles")
    for key in ("dimensions_m","bounds_m","uv_range"):
        require(np.allclose(info[key],row[key],atol=.00005,rtol=0),f"{name} {key}: {info[key]}")
    lo,hi = np.array(info["bounds_m"])
    if name=="SM_Test_Axis":
        require(np.allclose(lo,[0,0,0],atol=.00001) and np.allclose(hi,[3,6,1.5],atol=.00001),"Axis")
        xyz = array(obj.data.vertices,"co",3)
        for tip in ((3,0,0),(0,6,0)):
            require(np.linalg.norm(xyz-tip,axis=1).min()<.00005,"Missing L tip")
    else:
        require(abs(lo[2]+.6)<.00005 and np.max(abs((lo+hi)[:2]))<.00005,name+" datum")
        band = (15000,50000)
        if name.startswith("SM_Jochiji"):
            band = (80000,160000)
        elif name.startswith("SM_House_Yashiki"):
            band = (40000,90000)
        elif name.startswith("SM_Fill_"):
            band = FILL_BUDGET[name.removeprefix("SM_Fill_")]
        require(band[0]<=info["triangles"]<=band[1],name+" triangle budget")
    return info


def check_pngs(row):
    expected = [f'{row["name"]}_{direction}.png' for direction in ANGLES]
    require(expected==row["previews"],row["name"]+" preview list")
    for file in expected:
        data = (PREVIEWS/file).read_bytes()
        require(data[:8]==b"\x89PNG\r\n\x1a\n" and data[-8:-4]==b"IEND",file)
        w,h = struct.unpack(">II",data[16:24])
        require(w>0 and h>0 and len(data)>1000,file+" empty")
        img = bpy.data.images.load(str(PREVIEWS/file),check_existing=False)
        require(list(img.size)==[w,h],file+" dimensions")
        pixels = np.empty(w*h*4,dtype="f")
        img.pixels.foreach_get(pixels)
        require(np.std(pixels[::4])>.008,file+" low contrast")
        bpy.data.images.remove(img)


def main():
    rows = json.loads(MANIFEST.read_text())["models"]
    specs = list(models())
    require(len(rows)==len(specs)==20+len(FILL_BUDGET),"Incomplete delivery")
    require(len({r["source_type"] for r in rows})==len(rows),"Duplicate source types")
    lines = ["# 建物キットの検証", "",
             f"Blender {bpy.app.version_string} で FBX を1点ずつ再読込し、型名・原点・外形・三角形数・材質の名前と順序・UV0 の範囲を照合。寸法と UV の照合許容差は 0.00005。",
             "同じ種で再構築した頂点、三角形、ループ UV、材質番号のハッシュを台帳と照合。各 PNG を復号し寸法と輝度変化を確認。",
             "表の全高は地中 0.6 m を含む。軸見本だけ埋設なし。屋根の向きと干渉はプレビューで点検し、UE での取込・画質・当たり判定は未検証。", "",
             "|モデル|元の型|幅×奥行×全高 m|地上高 m|三角形|状態|確認画像|",
             "|---|---|---|---:|---:|---|---|"]
    for row,(name,source,target,seed,build) in zip(rows,specs):
        require(row["status"]=="done" and name==row["name"] and source==row["source_type"],name)
        info = verify_fbx(row)
        check_pngs(row)
        reset()
        kit = Kit(seed) if build else axis()
        if build:
            build(kit)
        rebuilt = measure(kit.object(name,target[:2] if build else None),kit.starts)
        require(rebuilt["geometry_sha256"]==row["geometry_sha256"],name+" replay mismatch")
        require(not any(row["checks"].values()),name+" geometry fault")
        require(max(map(abs,row["xy_error_pct"]))<=5,name+" footprint")
        w,d,h = info["dimensions_m"]
        links = " ".join(f"[{label}]({path})" for label,path in zip(("正面","斜め","上方"),row["previews"]))
        lines.append(f'|{name}|{source or "—"}|{w:g}×{d:g}×{h:g}|{info["above_ground_m"]:g}|{info["triangles"]}|done|{links}|')
        print("PASS",name,info["dimensions_m"],info["triangles"],flush=True)
    uv = np.array([r["uv_range"] for r in rows])
    limits = uv[:,0].min(0).tolist(),uv[:,1].max(0).tolist()
    error = max(abs(t) for row in rows for t in row["xy_error_pct"])
    lines.extend(["",f"全{len(rows)}点で各1メッシュ。幅と奥行の最大誤差は台帳精度で {error:g}%。全 UV0 の最小・最大は {limits[0]} と {limits[1]}。各モデルの詳細は台帳に記載。",
                  "再構築時の不整合辺、孤立点、面積ゼロ、面内の反転、負またはゼロ体積の部材、退化 UV、同方向の共面重複は検出なし。",
                  "共面検査は法線を小数4桁、平面距離を小数5桁に丸め、部材間の三角形を分離軸で照合した。仕口で立体同士の差し込みがある。UE の描画でちらつきがないかは未確認。"])
    # 以前の造形を比較した手書きの記録は、再検査でも残す。
    output = PREVIEWS/"verification.md"
    previous = output.read_text(encoding="utf8") if output.exists() else ""
    _, heading, history = previous.partition("\n## ")
    output.write_text("\n".join(lines)+"\n"+heading+history, encoding="utf8")
    print("VERIFIED",len(rows),"models",len(rows)*3,"previews",limits)


if __name__ == "__main__":
    main()
