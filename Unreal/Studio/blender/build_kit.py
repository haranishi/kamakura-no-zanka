"""Run through delegate_blender.blender_run, no arguments for the entire kit."""
import argparse
import json
from pathlib import Path
import sys

import bpy

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
KIT = HERE.parents[1] / "Assets/Authored/kit"
PREVIEWS = HERE.parents[1] / "Evidence/kit_previews"
MANIFEST = KIT / "kit_manifest.json"
SETTINGS = dict(apply_unit_scale=True, global_scale=1.0, apply_scale_options="FBX_SCALE_ALL",
                object_types={"MESH"}, use_mesh_modifiers=True, mesh_smooth_type="FACE",
                use_selection=True, bake_anim=False, add_leaf_bones=False, path_mode="STRIP")


def export(obj):
    path = KIT / "fbx" / (obj.name + ".fbx")
    path.parent.mkdir(exist_ok=True, parents=True)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    props = bpy.ops.export_scene.fbx.get_rna_type().properties
    axes = {k: props[k].default for k in ("axis_forward", "axis_up")}
    result = bpy.ops.export_scene.fbx(filepath=str(path), **SETTINGS)
    if result != {"FINISHED"} or path.stat().st_size < 1000:
        raise RuntimeError("FBX export failed for " + obj.name)
    print("EXPORTED", obj.name, axes, list(obj.dimensions), path.stat().st_size, flush=True)
    return dict(file=path.relative_to(KIT).as_posix(), **axes)


def axis():
    from kit_lib import Kit
    k = Kit(0)
    k.prism("timber", [(0, 0), (3, 0), (3, .18), (.18, .18), (.18, 6), (0, 6)], 0, .18)
    k.prism("metal", [(.012, .012), (.168, .012), (.168, .168), (.012, .168)], .16, 1.5)
    return k


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def models():
    yield "SM_Test_Axis", None, (3,6,1.5), 0, None
    from kit_temples import sanmon, butsuden
    yield "SM_Jochiji_Sanmon", "jochiji:gate", (7.2,5.2,9), 1333, sanmon
    yield "SM_Jochiji_Butsuden", "jochiji:hall", (16.4,14.4,13), 1334, butsuden
    from kit_houses import koya, machiya, kura, banya, fence, gate, yashiki, nagayamon
    # Type, variant, footprint, reference height, eave, rise, wear.
    shapes = [
        (koya,0,4.9,5.2,5,2.34,2.21,1.04),
        (machiya,0,7.4,15.6,7,3.89,1.68,.96),
        (kura,0,7,7.4,8,5.19,2.19,.45),
        (banya,0,5,10.8,4.6,2.362,1.925,1.06),
        (fence,0,10,1,2.6,2.281,.168,.64),
        (gate,0,5.8,4.2,4.8,3.228,1.244,.76),
        (yashiki,0,18.4,15.1,10,3.697,5.97,.69),
        (nagayamon,0,15,5.8,5.5,3.26,1.915,.84),
        (koya,1,6.5,7.1,6.8,2.68,3.249,.69),
        (koya,2,6.3,5.5,5,2.221,2.331,1.41),
        (koya,3,5.1,6.5,5.1,2.477,2.442,.91),
        (machiya,1,7.6,15.7,9.5,4.72,1.884,.725),
        (machiya,2,8.3,16.4,7.2,4.088,1.909,1.16),
        (machiya,3,8.,16.7,6.9,3.711,1.765,1.31),
        (kura,1,8.7,10.3,11.5,6.598,2.66,.54),
        (banya,1,5.6,11.8,9,2.94,2.741,.82),
        (yashiki,1,19.4,18.6,10.5,3.847,6.42,.58),
    ]
    for i,(fn,v,w,d,h,eave,rise,wear) in enumerate(shapes):
        key = fn.__name__
        name = {gate:"SM_Gate_Yashiki", nagayamon:"SM_Gate_Nagayamon",
                fence:"SM_Wall_Fence_A"}.get(fn,"SM_House_" + key.title() + "_" + "ABCD"[v])
        source = key + ("_" + "abcd"[v] if v else "")
        def generate(k, fn=fn,w=w,d=d,e=eave,r=rise,v=v,wear=wear):
            k.wear = wear
            fn(k,w,d,e,r,v)
        yield name,source,(w,d,h),1530+17*i,generate
    from kit_fill import models as fill_models
    yield from fill_models()


def main():
    from kit_check import measure
    from kit_lib import Kit
    from kit_preview import render, ANGLES
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", nargs="+")
    parser.add_argument("--fill", action="store_true")
    parser.add_argument("--no-preview",action="store_true")
    parser.add_argument("--inspect",action="store_true")
    parser.add_argument("--width",type=int,default=960)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    if args.fill:
        args.only = [name for name, *_ in models() if name.startswith("SM_Fill_")]
    manifest = dict(schema="zanka-kit/1", length_unit="m", coordinates=["east","north","up"],
                    front="-Y", uv0_m_per_repeat=2, blender=bpy.app.version_string,
                    origin="footprint centre at grade, except the test L at its corner",
                    provenance="Original procedural geometry. Jochiji is an artistic interpretation.",
                    models=[])
    if args.only and MANIFEST.exists():
        manifest = json.loads(MANIFEST.read_text())
    entries = {item["name"]:item for item in manifest["models"]}
    for name,source,target,seed,build in models():
        if args.only and name not in args.only:
            continue
        reset()
        kit = Kit(seed) if build else axis()
        if build:
            build(kit)
        obj = kit.object(name,target[:2] if build else None)
        print("BUILT", name, len(kit.starts), len(obj.data.loop_triangles), list(obj.dimensions), flush=True)
        data = measure(obj,kit.starts)
        error = [round(100*(measured/ref-1),4) for measured,ref in zip(data["dimensions_m"][:2],target)]
        print("CHECKED",name,data["triangles"],data["dimensions_m"],data["uv_range"],error,flush=True)
        if max(map(abs,error))>5 or abs(data["bounds_m"][0][2]-(-.6 if build else 0))>.0001:
            raise ValueError("Footprint or foundation out of bounds")
        if args.inspect:
            continue
        entry = dict(name=name,source_type=source,seed=seed,target_m=target,xy_error_pct=error,
                     before_fit_xy_m=[round(v,5) for v in kit.raw_span],
                     **export(obj),**data,status="done",reason="",previews=[])
        entries[name] = entry
        manifest["models"] = list(entries.values())
        MANIFEST.write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+"\n")
        if not args.no_preview:
            render(obj,PREVIEWS,args.width)
            entry["previews"] = [f"{name}_{view}.png" for view in ANGLES]
            MANIFEST.write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+"\n")


if __name__ == "__main__":
    main()
