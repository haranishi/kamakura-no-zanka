"""blender_run で第2段だけを書き出す。地図由来の形とマスクは Git 外に置く。"""
import hashlib
import json
from pathlib import Path
import runpy
import sys
import bpy

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
MAP = runpy.run_path(str(ROOT/"Scripts/Editor/zk_map.py"))["command_map"](ROOT, args)
GEN = MAP.generated
OUT = MAP.procedural("Dress")
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE), str(ROOT/"Tools")]
from build_kit import reset, SETTINGS
from kit_lib import Kit, SWATCH
from kit_check import measure
from kit_dress import EXTRA, bridge, props
from kit_village import VILLAGE
from map_dress import planting, bank_surface, berm_surface, bridge_profile, layers
from map_fill import elevation, write_clearance


def solid(key, build):
    reset()
    k = Kit(2412)
    build(k)
    for slot in k.slots:
        SWATCH.setdefault(slot,(.42,.37,.27))
    obj = k.object("SM_Dress_"+key)
    if key == "Banner":
        mesh = obj.data
        # 全面を同じ斜投影にする。厚み方向も少し残すと上下端の三角形の UV が潰れない。
        # 竿と上端は材質の saturate 後も固定し、自由端の最大 U は 1 に保つ。
        cloth = [f for f in mesh.polygons if k.slots[f.material_index]=="banner"]
        uv = {}
        for f in cloth:
            for i in f.vertices:
                x,y,z = mesh.vertices[i].co
                uv[i] = ((x-.043)/.45+(y-.04)/8,(z-1.1)/2.6+(y+.04)/8)
        max_u = max(u for u,v in uv.values())
        for f in cloth:
            for loop,i in zip(f.loop_indices,f.vertices):
                u,v = uv[i]
                mesh.uv_layers[0].data[loop].uv = (u/max_u,v)
    return obj,measure(obj,k.starts)


def sheet(key, points, faces, slots):
    reset()
    name = "SM_Dress_"+key
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points,[],faces)
    mesh.update()
    names = list(dict.fromkeys(slots))
    for slot in names:
        mesh.materials.append(bpy.data.materials.new(slot))
    layer = mesh.uv_layers.new(name="UV0")
    for f,slot in zip(mesh.polygons,slots,strict=True):
        if f.normal.z <= 0 or f.area < 1e-10:
            raise ValueError(f"{name} face {f.index}")
        f.material_index = names.index(slot)
        for loop,i in zip(f.loop_indices,f.vertices):
            x,y,_ = points[i]
            layer.data[loop].uv = (y+.5,.5-x) if key=="Foam" else (x/2,y/2)
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.update()
    mesh.calc_loop_triangles()
    return obj,dict(triangles=len(mesh.loop_triangles),material_slots=names,
                    dimensions_m=list(obj.dimensions))


def export(pair, origin=(0,0,0), records=1, previous=None, folder=OUT):
    obj,info = pair
    name = obj.name
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    path = folder/(name+".fbx")
    # FBX には書き出し日時が入る。形・UV・材質が同じ幟は再読込検査だけ行う。
    if not (previous and previous.get("geometry_sha256")==info["geometry_sha256"] and path.is_file()):
        if bpy.ops.export_scene.fbx(filepath=str(path),**SETTINGS) != {"FINISHED"}:
            raise RuntimeError(name)
    reset()
    bpy.ops.import_scene.fbx(filepath=str(path),use_image_search=False)
    model, = [o for o in bpy.context.scene.objects if o.type=="MESH"]
    model.data.calc_loop_triangles()
    if (len(model.data.loop_triangles) != info["triangles"] or len(model.data.uv_layers)!=1
            or [x.name for x in model.data.materials] != info["material_slots"]):
        raise RuntimeError("FBX 再読込 "+name)
    if name == "SM_Dress_Banner":
        mesh = model.data
        uv_at = {}
        for f in mesh.polygons:
            if mesh.materials[f.material_index].name == "banner":
                for loop,i in zip(f.loop_indices,f.vertices):
                    pos = tuple(mesh.vertices[i].co)
                    uv = tuple(mesh.uv_layers[0].data[loop].uv)
                    if uv_at.setdefault(pos,uv) != uv:
                        raise RuntimeError("幟の縁で UV0 が不連続")
        print("Banner UV0",len(uv_at),"positions",flush=True)
    print("CHECKED",name,info["triangles"],flush=True)
    return dict(name=name,origin=origin,records=records,**info)


def additions():
    # 序幕の台帳と FBX を更新せずに、後から増えた共通部材だけを作る。
    folder = ROOT/"Assets/Procedural/Dress"
    folder.mkdir(parents=True,exist_ok=True)
    catalog = folder/"extra.json"
    old = json.loads(catalog.read_text()) if catalog.is_file() else {}
    for key,build in {**EXTRA,**VILLAGE}.items():
        if MAP.id=="valley" or key=="Burnt":
            old[key] = export(solid(key,build),previous=old.get(key),folder=folder)
    catalog.write_text(json.dumps(old,indent=2)+"\n")


def mask(scene):
    kit = json.loads((ROOT/"Assets/Authored/kit/kit_manifest.json").read_text())
    _,cut = planting(scene,kit)
    write_clearance(OUT/"T_DressClearance.tga", cut, .25,
                    None if MAP.prologue else scene["world"]["bounds_m"])


def main():
    OUT.mkdir(exist_ok=True,parents=True)
    data = (GEN/"scene.json").read_bytes()
    signature = hashlib.sha256(data).hexdigest()
    out = OUT/"models.json"
    prop = args[args.index("--prop")+1] if "--prop" in args else None
    partial = bool(prop) or any(flag in args for flag in ("--bridges-only","--clearance-only"))
    if not MAP.prologue and prop:
        raise ValueError("小物はどの地図でも同じ物を使います")
    if partial:
        previous = json.loads(out.read_text())
        if previous["scene"] != signature:
            raise ValueError("地図が違うため部分更新できない")
    if prop:
        old, = [m for m in previous["models"] if m["name"]=="SM_Dress_"+prop]
        old.update(export(solid(prop,dict(props())[prop]),previous=old))
        out.write_text(json.dumps(previous,indent=2)+"\n")
        return {old["name"]:old["triangles"]}
    scene = json.loads(data)
    if scene["world"]["id"] != MAP.id:
        raise ValueError("地図名が一致しません")
    if "--clearance-only" in sys.argv:
        mask(scene)
        return {"mask":2048}
    ground = elevation(GEN,scene["world"]["landscape"])
    dress = layers(scene)
    if not partial and (MAP.id=="valley" or dress["burnt"]):
        additions()
    models = [] if partial or not MAP.prologue else [
        export(solid(name,build)) for name,build in props() if name not in EXTRA]
    for i,row in enumerate(dress["bridges"]):
        path,raised = bridge_profile(row,ground)
        origin = (row["east"],row["north"],row["deck_up_m"])
        models.append(export(solid(f"Bridge{i}",lambda k: bridge(k,row,path,raised,origin)),origin))
    if partial:
        by_name = {row["name"]:row for row in models}
        previous["models"] = [by_name.get(row["name"],row) for row in previous["models"]]
        out.write_text(json.dumps(previous,indent=2)+"\n")
        return {m["name"]:m["triangles"] for m in models}
    for key,stage,shape in (("Berms","berms",berm_surface),("Banks","wet_banks",lambda x: bank_surface(x,ground))):
        rows = dress[stage]
        if rows:
            pts,faces,slots = shape(rows)
            origin = [(min(c)+max(c))*.5 for c in zip(*pts)]
            pts = [tuple(x-y for x,y in zip(p,origin)) for p in pts]
            models.append(export(sheet(key,pts,faces,slots),origin,len(rows)))
    if MAP.prologue:
        models.append(export(sheet("Foam",[(-.5,-.5,0.),(.5,-.5,0.),(.5,.5,0.),(-.5,.5,0.)],
                               [(0,1,2),(0,2,3)],["foam","foam"])))
    mask(scene)
    out.write_text(json.dumps(dict(scene=signature,models=models),indent=2)+"\n")
    return {m["name"]:m["triangles"] for m in models}


if __name__=="__main__":
    RESULT = main()
    print("VERIFIED",len(RESULT),sum(RESULT.values()))
