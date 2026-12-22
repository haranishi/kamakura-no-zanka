"""陣と田の FBX。--sheet で指定地図の代表を並べる。"""
import argparse
import hashlib
import json
from math import cos, sin, tau, radians
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Vector, Euler

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / 'Assets/Procedural'
sys.path.insert(0, str(HERE))
from build_kit import SETTINGS, reset
from kit_lib import projection


def rice(index):
    faces = []
    count = 8+2*index
    for i in range(count):
        angle = i*2.4+index*.7
        x, y = cos(angle), sin(angle)
        height = .25+.1*((i*7+index*3)%11)/10
        lean = .04+.09*((i*3+index)%7)/6
        def blade(t, side):
            radius = .008+lean*t*t
            width = .008*(1-t**1.7)*side
            return [x*radius-y*width, y*radius+x*width, height*(1.4*t-.4*t*t)]
        for j in range(4):
            a,b = j/4,(j+1)/4
            corners = [(a,-1),(a,1),(b,1)]
            if b < 1:
                corners.append((b,-1))
            faces.append(dict(role='rice',p=[blade(*v) for v in corners],
                              uv=[[side*.008,t*height] for t,side in corners],
                              rgba=[(.34+.6*t,.46+.54*t,.18+.48*t,t*t) for t,_ in corners]))
    return dict(op='rice',faces=faces)


def ripe(index):
    faces = []
    def ribbon(angle, path, cross=False):
        x,y = cos(angle),sin(angle)
        def vertex(r,h,w,side):
            u,v = (x,y) if cross else (-y,x)
            return [x*r+u*w*side,y*r+v*w*side,h]
        for a,b in zip(path,path[1:]):
            corners = [(a,-1),(a,1),(b,1)]
            if b[2]:
                corners.append((b,-1))
            faces.append(dict(role='riceRipe',p=[vertex(r,h,w,s) for (r,h,w,t),s in corners],
                              uv=[[w*s,h] for (_,h,w,t),s in corners],
                              rgba=[(.19+.81*t,.34+.55*t,.29+.29*t,t**3) for (*_,t),s in corners]))

    for i in range(12+index):
        height = .68+.21*((i*7+index)%11)/10
        lean = .32-.14*((i*5+index)%9)/8
        ribbon(i*2.4+index,[(.014+lean*t*t,height*sin(t*tau/4)-.16*t*t,
                              .017*(1-t**3),.8*t) for t in (0,.25,.5,.70,.87,1)])
    for i in range(5):
        a = i*tau/5+index*.73
        h = .88+.02*index-.017*((i*3+index)%5)
        r = .07+.012*i
        stem = [(.01,0,.007,0),(.4*r,h*.6,.006,.48),(r,h,.005,1)]
        ribbon(a,stem)
        ribbon(a,stem,True)
        # 十字の穂で横から見ても粒の厚みを残す。
        head = [(r+.16*sin(t*tau/4),h-.12*t*t,w,1) for t,w in
                ((0,.005),(.25,.016),(.5,.009),(.75,.016),(1,.003))]
        ribbon(a,head)
        ribbon(a,head,True)
    return dict(op='riceRipe',faces=faces)


def stubble(index):
    faces = []
    for i in range(8):
        a = i*tau/8+index*.36
        h = .11-.005*((3*i+index)%7)
        rings = [[[r*cos(a)+.006*cos(t),r*sin(a)+.006*sin(t),z]
                  for t in (0,tau/3,2*tau/3)] for r,z in ((.011,0),(.044 if i%2==0 else .021,h))]
        for j in range(3):
            l = (j+1)%3
            faces.append(dict(role='stubble',p=[rings[0][j],rings[0][l],rings[1][l],rings[1][j]],
                              uv=[(0,0),(.01,0),(.01,h),(0,h)],
                              rgba=[(.42,.44,.46,0)]*2+[(.93,.86,.95,0)]*2))
        faces.append(dict(role='stubble',p=rings[1],uv=[p[:2] for p in rings[1]],rgba=[(1,1,1,0)]*3))
    return dict(op='stubble',faces=faces)


def finish(mesh, widths):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.normal_update()
    # 三角形の対角線が残ると、面取りの端に面積ゼロの面ができる。
    flat = [e for e in bm.edges if e.is_manifold and widths[e.verts[0].index]
            and e.calc_face_angle() < .001]
    if flat:
        bmesh.ops.dissolve_edges(bm,edges=flat,use_verts=False)
        bm.normal_update()
    groups = {}
    for e in bm.edges:
        if not e.is_manifold:
            continue
        angle = e.calc_face_angle()
        e.smooth = angle < radians(44)
        width = widths[e.verts[0].index]
        if width and angle > radians(55):
            groups.setdefault(width,[]).append(e)
    for width, edges in groups.items():
        bmesh.ops.bevel(bm,geom=edges,offset=width,segments=2,affect='EDGES',clamp_overlap=True)
    bm.normal_update()
    layer = bm.loops.layers.uv.active
    for f in bm.faces:
        if f.calc_area() < 1e-12:
            raise ValueError('面積がない '+mesh.name)
        a,b,c = [loop[layer].uv.copy() for loop in list(f.loops)[:3]]
        if abs((b-a).cross(c-a)) < 1e-11:
            u,v = projection(f.normal,None)
            for loop in f.loops:
                loop[layer].uv = (loop.vert.co.dot(u),loop.vert.co.dot(v))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def model(name, parts, palette):
    vertices, polygons, widths, faces, slots = [], [], [], [], []
    for part in parts:
        # 部材同士の交点を溶接すると面取りで裂ける。
        ids = {}
        for f in part['faces']:
            role = f['role']
            if role not in slots:
                slots.append(role)
            poly = []
            for p in f['p']:
                key = tuple(p)
                if key not in ids:
                    ids[key] = len(vertices)
                    vertices.append(p)
                    widths.append(part.get('bevel',0))
                poly.append(ids[key])
            polygons.append(poly)
            faces.append(f)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],polygons)
    mesh.update()
    for key in slots:
        mat = bpy.data.materials.get(key) or bpy.data.materials.new(key)
        mat.diffuse_color = (*palette[key],1)
        mesh.materials.append(mat)
    mesh.uv_layers.new(name='UV0')
    mesh.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='CORNER')
    uv = mesh.uv_layers[0].data
    color = mesh.color_attributes[0].data
    for poly, f in zip(mesh.polygons,faces,strict=True):
        poly.material_index = slots.index(f['role'])
        poly.use_smooth = True
        for j,loop in enumerate(poly.loop_indices):
            uv[loop].uv = f['uv'][j]
            if 'rgba' in f:
                color[loop].color = f['rgba'][j]
            else:
                w = f['w'][j] if 'w' in f else [0]*4
                color[loop].color = (min(1,f['tint']*.5),f.get('lift',0),(w[2]/tau)%1,min(1,w[0]/.30))
    finish(mesh,widths)
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def export(folder, name, parts, palette, common=False, keep=False):
    path = folder/(name+'.fbx')
    obj = model(name,parts,palette)
    bpy.context.view_layer.update()
    mesh = obj.data
    mesh.calc_loop_triangles()
    slots = [m.name for m in mesh.materials]
    triangles = len(mesh.loop_triangles)
    dims = list(obj.dimensions)
    if not keep or not path.is_file():
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        if bpy.ops.export_scene.fbx(filepath=str(path),**SETTINGS) != {'FINISHED'}:
            raise RuntimeError(name)
    bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        if not mat.users:
            bpy.data.materials.remove(mat)
    bpy.ops.import_scene.fbx(filepath=str(path),use_image_search=False)
    restored, = [o for o in bpy.context.scene.objects if o.type=='MESH']
    data = restored.data
    data.calc_loop_triangles()
    if (len(data.loop_triangles)!=triangles or not data.color_attributes or not data.uv_layers
            or [m.name for m in data.materials]!=slots
            or max(abs(a-b) for a,b in zip(restored.dimensions,dims))>.001):
        raise ValueError('FBX 再読込 '+name+' '+str([m.name for m in data.materials]))
    bpy.data.objects.remove(restored,do_unlink=True)
    bpy.data.meshes.remove(data)
    for mat in list(bpy.data.materials):
        if not mat.users:
            bpy.data.materials.remove(mat)
    return dict(name=name,slots=slots,triangles=triangles,dimensions=dims,common=common)


def sheet(samples, shared, palette):
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 5
    sc.cycles.max_bounces = 2
    sc.cycles.use_denoising = True
    sc.world = bpy.data.worlds.new('Sky')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes.get('Background').inputs['Color'].default_value = (.51,.57,.66,1)
    bpy.ops.object.light_add(type='SUN')
    sun = bpy.context.object
    sun.data.energy = 3
    sun.data.angle = .17
    sun.rotation_euler = Vector((.6,-.5,-1)).to_track_quat('-Z','Y').to_euler()
    bpy.ops.object.camera_add()
    cam = sc.camera = bpy.context.object
    cam.data.type = 'ORTHO'
    cam.location = (0,0,80)
    cols = 4
    rows = (len(samples)+cols-1)//cols
    cam.data.ortho_scale = max(cols*5,rows*4)
    sc.render.resolution_x,sc.render.resolution_y = 420*cols,336*rows
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    ray = Vector((.58,1,.55)).normalized()
    view = (-ray).to_track_quat('-Z','Y').inverted()
    ink = bpy.data.materials.new('label')
    ink.diffuse_color = (.012,.014,.018,1)
    for i,(kind,r) in enumerate(samples.items()):
        objects = [model(kind,r['parts'],palette)] if r['parts'] else []
        for key,src in [('bales','SM_Set_Bale'),('logs','SM_Set_Log')]:
            for inst in r.get(key,[]):
                o = model(src,[shared[src]],palette)
                o.location = inst['p']
                o.scale = inst['scale']
                x,y,z = inst['yxz']
                o.rotation_euler = Euler((x,-z,y),'ZYX')
                objects.append(o)
        bpy.context.view_layer.update()
        points = [view@(o.matrix_world@v.co) for o in objects for v in o.data.vertices]
        lo,hi = [Vector([fn(p[j] for p in points) for j in range(3)]) for fn in (min,max)]
        scale = min(4.45/(hi.x-lo.x),3.14/(hi.y-lo.y))
        x,y = (i%cols-(cols-1)/2)*5, ((rows-1)/2-i//cols)*4
        for o in objects:
            o.location = Vector((x,y+.21,0))+(view@o.location-(lo+hi)/2)*scale
            o.rotation_euler = (view@o.rotation_euler.to_quaternion()).to_euler()
            o.scale *= scale
        bpy.ops.object.text_add(location=(x,y-1.72,0))
        label = bpy.context.object
        label.data.body = kind
        label.data.align_x = 'CENTER'
        label.data.size = .30
        label.data.materials.append(ink)
    for mat in bpy.data.materials:
        mat.use_nodes = True
        mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = mat.diffuse_color
    dest = ROOT.parent/'.agent-harness/runs/probe/sets_sheet.png'
    dest.parent.mkdir(parents=True,exist_ok=True)
    sc.render.filepath = str(dest)
    bpy.ops.render.render(write_still=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--map',nargs='+',required=True)
    parser.add_argument('--sheet',action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    samples, common, palettes = {}, {}, {}
    reset()
    for key in args.map:
        if key in ('kamakura-escape','kamakura-return'):
            continue
        if not key.isalnum():
            raise ValueError(key)
        raw = (ROOT/'Generated'/key/'sets_mesh.json').read_bytes()
        data = json.loads(raw)
        palette = dict(data['palette'],rice=(.19,.46,.045),water=(.06,.19,.23),
                       riceRipe=(.86,.58,.13),stubble=(.86,.58,.13))
        palettes.update(palette)
        shared = data['shared']
        crops = {f.get('crop','Rice') for f in data['paddy']}
        if not crops or 'Rice' in crops:
            shared.update({f'SM_Rice_{i}':rice(i) for i in range(3)})
        if 'RiceRipe' in crops:
            shared.update({f'SM_RiceRipe_{i}':ripe(i) for i in range(3)})
        if 'Stubble' in crops:
            shared.update({f'SM_Stubble_{i}':stubble(i) for i in range(2)})
        folder = OUT/'Sets'
        folder.mkdir(parents=True,exist_ok=True)
        # FBX には日時が入り、書き直すと取り込みもやり直しになる。共通の部材は形が変わったときだけ書く。
        marks = folder/'shared.json'
        old = json.loads(marks.read_text()) if marks.is_file() else {}
        for name,part in shared.items():
            if name not in common:
                digest = hashlib.sha256(json.dumps(part).encode()).hexdigest()
                common[name] = export(folder,name,[part],palette,True,old.get(name)==digest)
                old[name] = digest
        marks.write_text(json.dumps(old,indent=1))
        folder = OUT/'Maps'/key/'Sets'
        folder.mkdir(parents=True,exist_ok=True)
        models = [common[name] for name in shared]
        for row in data['items']+data['walls']+data['paddy']:
            if row['kind']=='paddy' and not row['parts']:
                continue
            kind = row['kind']
            if kind not in samples or (kind in ('steps','palisade','bamboo_fence') and len(row['parts'])<len(samples[kind]['parts'])) or (kind=='paddy' and len(row['parts'][0]['faces'])>len(samples[kind]['parts'][0]['faces'])):
                samples[kind] = row
            if row['parts']:
                models.append(export(folder,row['name'],row['parts'],palette))
        meta = dict(scene=data['scene'],source=hashlib.sha256(raw).hexdigest(),models=models)
        (folder/'models.json').write_text(json.dumps(meta,indent=1))
        print('VERIFIED',key,len(models),flush=True)
    if samples and args.sheet:
        samples['rice'] = dict(parts=[rice(1)])
        sheet(samples,shared,palettes)


if __name__=='__main__':
    main()
