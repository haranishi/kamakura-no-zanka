"""delegate_blender.blender_run で実行。第3段専用の静止姿勢、発光面、鳥、粒の束を作る。"""
import json
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / 'Assets/Procedural/Life'
KIT = ROOT / 'Assets/Authored/kit'
sys.path[:0] = [str(HERE), str(ROOT / 'Tools')]
from build_kit import reset, SETTINGS
from map_life import DETAIL, POSES, CARD_STEP


def read(file):
    old = set(bpy.data.objects)
    if bpy.ops.import_scene.fbx(filepath=str(file), use_image_search=False) != {'FINISHED'}:
        raise RuntimeError(file.name)
    return {o.type: o for o in set(bpy.data.objects)-old}


def export(name, mesh):
    # 体は +X が前。キットと同じ FBX 軸なら UE で +X が北、-Y が東になる。
    name = 'SM_Life_' + name
    mesh.name = name
    mesh.materials.clear()
    mesh.materials.append(bpy.data.materials.new('Surface'))
    for p in mesh.polygons:
        p.material_index = 0
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.context.view_layer.update()
    path = OUT/(name+'.fbx')
    if bpy.ops.export_scene.fbx(filepath=str(path), **SETTINGS) != {'FINISHED'}:
        raise RuntimeError(name)
    return len(mesh.loop_triangles)


def pose(name, cid, clip, phase, budget=2050):
    reset()
    folder = ROOT / 'Assets/Characters' / cid
    base = read(folder/('SK_'+cid+'.fbx'))
    motion = read(folder/('A_'+cid+'_'+clip+'.fbx'))['ARMATURE']
    arm = base['ARMATURE']
    if set(arm.data.bones.keys()) != set(motion.data.bones.keys()):
        raise ValueError(name+' 骨の不一致')
    anim = arm.animation_data_create()
    anim.action = motion.animation_data.action
    if hasattr(anim, 'action_slot'):
        anim.action_slot = motion.animation_data.action_slot
    start, end = anim.action.frame_range
    bpy.context.scene.frame_set(round(start + (end-start)*phase))
    obj = base['MESH']
    # 元 FBX は UV の島ごとに頂点が分かれている。そのまま面を減らすと服が裂ける。
    # 変形前に位置を溶接し、ループごとの UV と骨の重みを残す。
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.00001)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    dec = obj.modifiers.new('silhouette', 'DECIMATE')
    dec.ratio = min(1., budget/len(obj.data.loop_triangles))
    dec.use_collapse_triangulate = True
    bpy.context.view_layer.update()
    posed = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = bpy.data.meshes.new_from_object(posed)
    mesh.transform(posed.matrix_world)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context='VERTS')
    boundary = sum(e.is_boundary for e in bm.edges)
    if boundary > len(bm.faces)*.20:
        raise ValueError((name,'姿勢の開いた辺が多すぎる',boundary))
    bm.to_mesh(mesh)
    bm.free()
    # 接地している靴の真下を原点にする。斜面でも片足が浮きにくい。
    floor = min(v.co.z for v in mesh.vertices)
    feet = [v.co for v in mesh.vertices if v.co.z < floor+.035]
    pivot = sum(feet, Vector())/len(feet)
    pivot.z = floor
    for v in mesh.vertices:
        v.co -= pivot
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.update()
    height = max(v.co.z for v in mesh.vertices)
    span = max(v.co.y for v in mesh.vertices)-min(v.co.y for v in mesh.vertices)
    if not .68 < height < 2.1 or span > 1.26 or not mesh.uv_layers:
        raise ValueError((name, height, span))
    return dict(height=round(height, 5), triangles=export(name, mesh), frame=round(start+(end-start)*phase),
                boundary=boundary)


def surface(name, vertices, faces, ids=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    uv = mesh.uv_layers.new(name='UV0')
    if ids:
        mesh.uv_layers.new(name='Index')
        uv = mesh.uv_layers[0]
    for p in mesh.polygons:
        for k, loop in enumerate(p.loop_indices):
            uv.data[loop].uv = ((0,1),(1,1),(1,0),(0,0))[k]
            if ids:
                # 半精度の UV でも 2048 番以降を区別できる。
                mesh.uv_layers[1].data[loop].uv = (p.index % 128, 1-p.index//128)
    return export(name, mesh)


def windows(row):
    """障子の外向きの面だけを抜く。桟の内側で紙より8mm手前。"""
    reset()
    obj = read(KIT/row['file'])['MESH']
    mesh = obj.data
    mesh.transform(obj.matrix_world)
    mesh.update()
    verts, faces, lights = [], [], []
    for p in mesh.polygons:
        if mesh.materials[p.material_index].name != 'shoji' or abs(p.normal.z) > .01:
            continue
        if p.center.dot(p.normal) < 1 or p.area < .1:
            continue
        points = [mesh.vertices[i].co+p.normal*.008 for i in p.vertices]
        faces.append(tuple(range(len(verts), len(verts)+len(points))))
        verts.extend(points)
        lights.append((p.center.y, -p.area, list(p.center), list(p.normal)))
    if not lights:
        raise ValueError(row['name'])
    # 南面の開口を優先。南に窓がない小屋は側面の窓を使う。
    _, _, center, normal = min(lights)
    name = 'Screen_'+row['source_type']
    return dict(center=center, normal=normal, triangles=surface(name, verts, faces))


def cards(count):
    reset()
    verts, faces = [], []
    for i in range(count):
        # 1 m 立方の境界を HISM の倍率で領域の寸法に合わせる。
        y = i/(count-1)-.5
        verts.extend((x,y,z) for x,z in ((-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)))
        faces.append(tuple(range(i*4, i*4+4)))
    return surface('Cards_'+str(count), verts, faces, True)


def bird(kind, span):
    reset()
    verts, faces = [], []

    def part(*points):
        faces.append(tuple(range(len(verts), len(verts)+len(points))))
        verts.extend(tuple(x*span for x in pt) for pt in points)

    # 相対翼幅。付け根から手首、初列風切へ。鳶の尾は浅い切れ込みを入れる。
    perched = kind == 'Sparrow'
    for side in (-1,1):
        profile = [(.023,.078,-.104,.017),(.22,.109,-.084,.046),(.40,.046,-.129,.029),(.50,-.058,-.12,.05)]
        if perched:
            profile = [(.034,.11,-.083,.126),(.105,.055,-.18,.078),(.13,-.10,-.28,.052)]
        edges = [((front,y*side,z), (back,y*side,z-.017)) for y,front,back,z in profile]
        for (a,b),(c,d) in zip(edges,edges[1:]):
            part(a,b,d,c)
        root = .115 if perched else 0
        half = .081 if perched else .038
        beak, breast = (.245,.085) if perched else (.165,.065)
        top = root+(.072 if perched else .039)
        belly = root-(.103 if perched else .045)
        part((beak,0,top), (breast,0,top+.035), (breast,half*side,root), (breast,0,belly))
        part((breast,0,top+.035), (-.18,0,root), (breast,half*side,root))
        part((breast,0,belly), (breast,half*side,root), (-.18,0,root))
        tail = -.355 if perched else -.252
        part((-.1,0,root),(-.11,.029*side,root), (tail,.076*side,root-.043),
             (tail+(.044 if kind=='Kite' else -.018),0,root-.042))
    return surface(kind, verts, faces)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    poses_only = '--poses-only' in sys.argv
    result = {'poses': {}, 'screens': {}, 'triangles': {}}
    for name, spec in POSES.items():
        result['poses'][name] = pose(name, *spec)
        if name in DETAIL:
            result['poses'][name+'_Near'] = pose(name+'_Near', *spec, budget=10000)
    if poses_only:
        previous = json.loads((OUT/'life.json').read_text(encoding='utf8'))
        previous['poses'] = result['poses']
        (OUT/'life.json').write_text(json.dumps(previous, indent=2)+'\n',encoding='utf8')
        return result['poses']
    kit = json.loads((KIT/'kit_manifest.json').read_text(encoding='utf8'))
    for m in kit['models']:
        if m['source_type'] in ('machiya','machiya_b','koya'):
            result['screens'][m['source_type']] = windows(m)
    for kind, span in (('Kite',2.4),('Crow',1.3),('Sparrow',.5)):
        result['triangles'][kind] = bird(kind, span)
    for n in [12, 28, 35, 48, 60, *range(CARD_STEP, 3584+1, CARD_STEP)]:
        result['triangles']['Cards_'+str(n)] = cards(n)
    reset()
    result['triangles']['Dragonfly'] = surface('Dragonfly', [(-.5,0,-.5),(.5,0,-.5),(.5,0,.5),(-.5,0,.5)], [(0,1,2,3)])
    (OUT/'life.json').write_text(json.dumps(result, indent=2)+'\n',encoding='utf8')
    return result


RESULT = main()
print('RESULT', RESULT)
