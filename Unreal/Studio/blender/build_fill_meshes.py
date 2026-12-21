"""滑川と露頭を手続きで作り、手元の像と舟を同じ FBX 軸に揃える。"""
import json
import os
from pathlib import Path
import shutil
import struct
import sys

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
GEN = ROOT / "Generated/kamakura-escape"
OUT = ROOT / "Assets/Procedural/Fill"
sys.path[:0] = [str(HERE), str(ROOT / "Tools")]
from build_kit import reset, SETTINGS
from kit_lib import projection
from map_fill import Footprints, crag_mesh, elevation, river_mesh


def save(obj, name):
    obj.name = obj.data.name = name
    obj.data.materials.clear()
    obj.data.materials.append(bpy.data.materials.new("Surface"))
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    path = OUT / (name+".fbx")
    if bpy.ops.export_scene.fbx(filepath=str(path), **SETTINGS) != {"FINISHED"}:
        raise RuntimeError(name)
    print(name, list(obj.dimensions), len(obj.data.loop_triangles), flush=True)


def terrain_mesh(name, verts, faces, uv=None):
    reset()
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    layer = mesh.uv_layers.new(name="UV0")
    for face in mesh.polygons:
        a,b = projection(face.normal, None)
        for loop, vi in zip(face.loop_indices, face.vertices):
            p = mesh.vertices[vi].co
            # FBX 読込時に V が反転する。UE で下流に増えるよう先に反転。
            layer.data[loop].uv = (uv[vi][0], 1-uv[vi][1]) if uv else (p.dot(a)/3, p.dot(b)/3)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.update()
    save(obj, name)


def model(folder, mid):
    reset()
    source = folder / mid
    bpy.ops.import_scene.gltf(filepath=str(source / (mid+".glb")))
    obj, = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    # 舟は舷の向きに X が長い。船底（像は台座）を原点面に揃える。
    obj.data.transform(obj.matrix_world)
    obj.matrix_world.identity()
    lo, hi = [Vector(fn(v.co[i] for v in obj.data.vertices) for i in range(3)) for fn in (min, max)]
    center = (lo+hi)/2
    center.z = lo.z
    for v in obj.data.vertices:
        v.co -= center
    obj.data.update()
    bpy.context.view_layer.update()
    save(obj, "SM_"+mid)
    for channel in ("base_color", "normal", "roughness"):
        shutil.copyfile(source / (mid+"_textures") / (channel+".png"), OUT / f"T_{mid}_{channel}.png")
    if "--preview" in sys.argv:
        from kit_preview import render
        render(obj, ROOT / "Evidence/tmp", 480)


def clearance(scene):
    # 草の自動生成分だけに掛ける。北が右、東が下、1画素は50cm。
    regions = Footprints(scene)
    mask = bytearray([255]) * (2048*2048)
    for i,j in regions.cells:
        for y in range(i*16, i*16+16):
            for x in range(j*16, j*16+16):
                if regions.contains((y+.5)/2, (x+.5)/2, .24):
                    mask[(y+1024)*2048+x+1024] = 0
    pixels = bytearray(len(mask)*3)
    for i in range(3):
        pixels[i::3] = mask
    header = struct.pack('<BBB9xHHBB', 0, 0, 2, 2048, 2048, 24, 32)
    (OUT / "T_FillClearance.tga").write_bytes(header+pixels)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    scene = json.loads((GEN / "scene.json").read_text(encoding="utf8"))
    ground = elevation(GEN, scene["world"]["landscape"])
    clearance(scene)
    terrain_mesh("SM_Namerigawa", *river_mesh(scene["rivers"][0]))
    for i, crag in enumerate(scene["works"]["crags"]):
        verts, faces = crag_mesh(crag, ground)
        # 壁ごとに原点を寄せ、遠くの地形を巻き込む外接球を作らない。
        x,y = crag["xy_m"][0]
        terrain_mesh("SM_Crag_"+str(i), [(e-x,n-y,z-ground(x,y)) for e,n,z in verts], faces)
    for mid in ("daibutsu", "kobune", "hobune"):
        model(Path(os.environ["ZANKA_MESHY_MODELS"]), mid)


if __name__ == "__main__":
    main()
