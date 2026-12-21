"""Neutral sunlight and a ground plane. Camera and lights never enter the FBX."""
from math import radians
import bpy
from mathutils import Vector as V

ANGLES = {"front":(0,-1,.077), "oblique":(.73,-1,.493), "roof":(-.26,-.54,1.54)}


def render(obj, folder, width=960):
    folder.mkdir(parents=True, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 6
    sc.cycles.max_bounces = 3
    sc.cycles.use_denoising = True
    sc.render.resolution_x = width
    sc.render.resolution_y = round(width*.825)
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.use_stamp = False
    sc.world = bpy.data.worlds.new("Sky")
    sc.world.color = (.48,.56,.68)
    sc.world.use_nodes = True
    sc.world.node_tree.nodes.get("Background").inputs["Color"].default_value = (.61,.71,.84,1)
    bpy.ops.object.light_add(type="SUN")
    key = bpy.context.object
    key.data.energy = 3.24
    key.data.angle = radians(9)
    key.data.color = (1,.878,.721)
    key.rotation_euler = V((.64,.84,-1.06)).to_track_quat("-Z","Y").to_euler()
    bpy.ops.mesh.primitive_plane_add(size=2000,location=(0,0,-.003))
    ground = bpy.data.materials.new("Backdrop")
    ground.diffuse_color = (.304,.302,.279,1)
    bpy.context.object.data.materials.append(ground)
    for mat in [*obj.data.materials, ground]:
        color = mat.diffuse_color[:]
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = color
        shader.inputs["Roughness"].default_value = .82
    bpy.ops.object.camera_add()
    cam = sc.camera = bpy.context.object
    cam.data.type = "ORTHO"
    cam.data.clip_end = 300
    coords = [v.co.copy() for v in obj.data.vertices if v.co.z >= -.01]
    for view,direction in ANGLES.items():
        ray = V(direction).normalized()
        rot = (-ray).to_track_quat("-Z","Y")
        cam.rotation_euler = rot.to_euler()
        cam.location = ray*65
        extent = []
        for axis,ratio in ((rot@V((1,0,0)),1),(rot@V((0,1,0)),.825)):
            values = [pt.dot(axis) for pt in coords]
            lo,hi = min(values),max(values)
            cam.location += axis*((lo+hi)/2)
            extent.append((hi-lo)/ratio)
        cam.data.ortho_scale = 1.143*max(extent)
        sc.render.filepath = str(folder / f"{obj.name}_{view}.png")
        bpy.ops.render.render(write_still=True)

