"""地図に置く兵と馬の静止した形。Blender で流す（引数なし、--sheet-only は一覧の画だけ）。ZK_MESHY_DIR は私有素材の親。"""
import json
from math import cos, sin, pi
import os
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT/'Assets/Procedural/Troops'
SHEET = ROOT.parent/'.agent-harness/runs/probe/troops_sheet.png'
sys.path[:0] = [str(HERE), str(ROOT/'Tools')]
from build_kit import SETTINGS, reset
from map_troops import BODIES, MOUNTS, RIDER, STANCES

MOTIONS = dict(stand_a=('Alert',.45), stand_b=('Long_Breathe_and_Look_Around',.45),
               sit=('Sit_Cross_Legged_on_Floor',.45), kneel=('Kneel_on_One_Knee_and_Stand',.1))
HORSES = dict(stand=('Idle',.35), walk_a=('Walk',.08), walk_b=('Walk',.58),
              gallop=('Gallop',.32), graze=('Eating',.5))
# UV1 の整数は木、鉄、刃、藁の濃淡、巻き糸。0〜1 は布と毛の染まり具合。
PALETTE = [(.17,.065,.026),(.06,.057,.052),(.44,.46,.47),(.41,.24,.09),(.25,.14,.042),(.32,.042,.016)]


def texture(cid, key, image, channel=None):
    if max(image.size) > 2048:
        image.scale(*(round(x*2048/max(image.size)) for x in image.size))
    if channel is not None:
        pixels = np.empty(len(image.pixels),dtype=np.float32)
        image.pixels.foreach_get(pixels)
        rgba = pixels.reshape(-1,4)
        rgba[:,:3] = rgba[:,channel:channel+1].copy()
        image.pixels.foreach_set(pixels)
    image.file_format = 'PNG'
    image.filepath_raw = str(OUT/f'T_Troops_{cid}_{key}.png')
    image.save()


def read(cid, prefix='SK', clip=None):
    path = ROOT/'Assets/Characters'/cid/(prefix+'_'+cid+('_'+clip if clip else '')+'.fbx')
    old = set(bpy.data.objects)
    if bpy.ops.import_scene.fbx(filepath=str(path), use_image_search=False) != {'FINISHED'}:
        raise RuntimeError(path.name)
    return {o.type:o for o in set(bpy.data.objects)-old}


def weld(obj):
    # UV の境目でばらばらのまま面を減らすと布に穴が開く。
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.00001)
    # 3枚以上重なる辺は縮約が止まるため、重なりだけを切り離す。
    bmesh.ops.split_edges(bm,edges=[e for e in bm.edges if len(e.link_faces)>2])
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def freeze(obj, matrix=None):
    bpy.context.view_layer.update()
    posed = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = bpy.data.meshes.new_from_object(posed)
    mesh.transform((matrix if matrix is not None else Matrix.Identity(4)) @ posed.matrix_world)
    mesh.update()
    return mesh


def link(name, mesh):
    ob = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(ob)
    return ob


def lengths(mesh):
    return [(mesh.vertices[a].co-mesh.vertices[b].co).length for a,b in (e.vertices for e in mesh.edges)]


def snip(mesh, rest):
    # しっぽの先とひづめは元の形でつながっている。脚を開くと皮が帯に伸びるので、立ち姿と比べて伸びた面を外す。
    long = {i for i,(now,was) in enumerate(zip(lengths(mesh),rest,strict=True)) if now>max(.05,3.5*was)}
    bm = bmesh.new()
    bm.from_mesh(mesh)
    faces = {f for e in bm.edges if e.index in long for f in e.link_faces}
    print('snip',len(faces),'/',len(bm.faces),flush=True)
    bmesh.ops.delete(bm,geom=list(faces),context='FACES')
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def simplify_tack(body):
    # 馬具の小さな断片だけで面を使い切ると、遠景で脚が三角に潰れる。
    bm = bmesh.new()
    bm.from_mesh(body)
    remaining = set(bm.verts)
    debris = []
    while remaining:
        part = [remaining.pop()]
        for v in part:
            for edge in v.link_edges:
                w = edge.other_vert(v)
                if w in remaining:
                    remaining.remove(w)
                    part.append(w)
        if len(part)<24 and max((v.co-part[0].co).length for v in part)<.055:
            debris.extend(part)
    bmesh.ops.delete(bm,geom=debris,context='VERTS')
    bm.to_mesh(body)
    bm.free()
    body.update()


def reduce(body, budget, ground=True):
    obj = link('reduce',body)
    dec = obj.modifiers.new('silhouette','DECIMATE')
    dec.use_collapse_triangulate = True
    dec.ratio = min(1.,(budget-8)/len(body.loop_triangles))
    mesh = freeze(obj)
    bpy.data.objects.remove(obj,do_unlink=True)
    if not mesh.uv_layers or not 0 < len(mesh.loop_triangles) <= budget:
        raise ValueError(('面の削減',len(mesh.loop_triangles),budget))
    if ground:
        mesh.transform(Matrix.Translation((0,0,-min(v.co.z for v in mesh.vertices))))
    for p in mesh.polygons:
        p.use_smooth = True
    return mesh


class Gear:
    def __init__(self, far):
        self.n = 5 if far else 10
        self.verts, self.faces, self.keys = [], [], []

    def rings(self, rows, key):
        start = len(self.verts)
        n = len(rows[0])
        for i,row in enumerate(rows):
            self.verts.extend(row)
            a = start+i*n
            if i:
                for j in range(n):
                    k = (j+1)%n
                    self.faces.append((a-n+j,a-n+k,a+k,a+j))
                    self.keys.append(key if isinstance(key,int) else key[j%len(key)])
        self.faces.extend([tuple(reversed(range(start,start+n))),tuple(range(a,a+n))])
        self.keys.extend([key if isinstance(key,int) else key[0]]*2)

    def rod(self, points, widths, key, flat=1.):
        # 圧縮後にも細い弦や柄が消えないよう、体とは別に断面を作る。
        rows = []
        for i,(p,r) in enumerate(zip(points,widths)):
            t = (Vector(points[min(i+1,len(points)-1)])-Vector(points[max(i-1,0)])).normalized()
            x = Vector((0,1,0)).cross(t).normalized()
            y = t.cross(x)
            rows.append([Vector(p)+r*(cos(a)*x+sin(a)*flat*y) for a in angles(self.n)])
        self.rings(rows,key)

    def weapon(self, kind, hand):
        x,y,z = hand
        if kind == 'archer':
            low = min(z-.018,.69)
            pts = [(-.13,-low),(-.035,-low*.77),(.02,-low*.4),(0.,0.),(.034,.42),
                   (.012,.83),(-.07,1.06),(-.135,1.19)]
            arc = [(x+a,y,z+b) for a,b in pts]
            self.rod(arc,[.007,.012,.014,.017,.016,.013,.01,.007],2,.68)
            self.rod([arc[0],arc[-1]],[.002,.002],5)
            self.rod([(x,y,z-.065),(x+.006,y,z+.065)],[.019,.019],7)
            return
        length = {'guard':1.88,'spear':2.20,'scout':1.54}[kind]
        self.rod([(x,y,0),(x,y,length)],[.018,.014],2)
        self.rod([(x,y,0),(x,y,.075)],[.021,.021],3)
        if kind == 'scout':
            return
        self.rod([(x,y,length-.14),(x,y,length)],[.018,.017],7)
        if kind == 'spear':
            self.rod([(x,y,length),(x,y,length+.085),(x,y,2.55)],[.014,.033,.001],4,.32)
        else:
            self.rod([(x,y,length),(x,y,2.03),(x+.035,y,2.25),(x+.104,y,2.39)],
                     [.024,.039,.043,.002],4,.21)

    def straw(self, head, neck, hat, cape, far):
        n = 12 if far else 32
        if hat:
            x,y,z = head
            self.rings([[(x+r*cos(a),y+r*sin(a),z+h) for a in angles(n)]
                        for r,h in ((.322,-.057),(.33,-.038),(.07,.112),(.025,.119))],(5,5,6,5))
        if cape:
            x,y,z = neck
            for i in range(2 if far else 3):
                rows = []
                for edge in (1,0):
                    row = []
                    for j in range(n):
                        a = 2*pi*j/n
                        f = (i+edge*1.45)/3.45
                        fringe = .038*(j%2) if edge else 0
                        row.append((x-.075-.16*f+(.15+.075*f)*cos(a),
                                    y+(.19+.235*f)*sin(a),
                                    max(.018,z+.05-f*min(z-.03,.65-.28*cos(a))-fringe)))
                    rows.append(row)
                self.rings(rows,(5,6,5,5) if i%2==0 else (6,5,6,6))

    def append(self,mesh):
        bm = bmesh.new()
        bm.from_mesh(mesh)
        verts = [bm.verts.new(v) for v in self.verts]
        uv = bm.loops.layers.uv[1]
        for ids,key in zip(self.faces,self.keys):
            face = bm.faces.new([verts[i] for i in ids])
            for a,loop in zip(angles(len(ids)),face.loops):
                loop[bm.loops.layers.uv[0]].uv = (.5+.45*cos(a),.5+.45*sin(a))
                loop[uv].uv = (key,0)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()

    def triangles(self):
        return sum(len(f)-2 for f in self.faces)


def angles(n):
    return [2*pi*j/n for j in range(n)]


def surface(mesh, cid):
    while len(mesh.uv_layers)>1:
        mesh.uv_layers.remove(mesh.uv_layers[-1])
    mask = mesh.uv_layers.new(name='Dye',do_init=False)
    mesh.uv_layers.active_index = 0
    def weights(v):
        x,y,z = v.co
        if cid in MOUNTS or cid == RIDER:
            # 鞍と上半身は威の色、脚と首は毛色を受ける。
            tack = z > 1.03 and (abs(x)<.45 or (cid==RIDER and z>1.58))
            return (1,0) if tack else (-1,0)
        return (.85 if .13 < z < top-.255 else .0,0)
    top = max(v.co.z for v in mesh.vertices)
    dye = [weights(v) for v in mesh.vertices]
    for loop in mesh.loops:
        mask.data[loop.index].uv = dye[loop.vertex_index]
    mesh.materials.clear()
    mesh.materials.append(bpy.data.materials.new('Troop'))
    return top


def contact(mesh,name,horse):
    if name.endswith('_graze'):
        # 鼻先が蹄より下に来るコマがある。蹄を基準にして鼻先だけ接地面で止める。
        floor = min(v.co.z for v in mesh.vertices if abs(v.co.y)>.065)
        for v in mesh.vertices:
            v.co.z = max(0.,v.co.z-floor)
    if horse or '_sit' in name:
        return
    # 靴底の厚さと骨長の差を膝下で吸収する。
    for side in (-1,1):
        leg = [v for v in mesh.vertices if v.co.y*side>0 and v.co.z<.32]
        gap = min(v.co.z for v in leg)
        for v in leg:
            v.co.z -= gap*min(1.,(.32-v.co.z)/.19)
    if '_kneel' in name:
        # 右膝を下げるとき、後ろの爪先と左足は動かさない。
        gap = min(v.co.z for v in mesh.vertices if v.co.x>.09 and v.co.y<-.05)
        for v in mesh.vertices:
            x,y,z = v.co
            weight = max(0.,min(1.,(x+.1)/.19,-y/.05,(.47-z)/.25))
            v.co.z = max(0.,z-gap*weight)


def export(name,cid,body,frame,make_gear=None):
    horse = make_gear is None
    record = dict(body=cid,frame=frame,horse=horse)
    for far,budget in enumerate((15000,3000) if horse else (12000,2000)):
        gear = Gear(far)
        if make_gear:
            make_gear(gear,far)
        if horse and far:
            simplify_tack(body)
        mesh = reduce(body,budget-gear.triangles())
        contact(mesh,name,horse)
        top = surface(mesh,cid)
        if gear.verts:
            gear.append(mesh)
        key = name+('_Far' if far else '')
        label = 'SM_Troops_'+key
        ob = link(label,mesh)
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        if not far:
            # 近景だけに当たりを持たせ、遠景と二重にしない。
            if horse:
                bpy.ops.mesh.primitive_cube_add(size=1,location=(0,0,.69))
                collider = bpy.context.object
                collider.dimensions = (1.44,.62,1.38)
                collider.name = 'UBX_'+label+'_00'
            else:
                bpy.ops.mesh.primitive_cylinder_add(vertices=16,radius=.25,depth=top,location=(0,0,top/2))
                collider = bpy.context.object
                collider.name = 'UCX_'+label+'_00'
            bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
            ob.select_set(True)
            bpy.context.view_layer.objects.active = ob
        bpy.context.view_layer.update()
        count = len(mesh.loop_triangles)
        height = max(v.co.z for v in mesh.vertices)
        if count>budget or abs(min(v.co.z for v in mesh.vertices))>.001:
            raise ValueError((key,count,height))
        if bpy.ops.export_scene.fbx(filepath=str(OUT/(label+'.fbx')), **SETTINGS) != {'FINISHED'}:
            raise RuntimeError(key)
        record['far' if far else 'near'] = dict(triangles=count,height=round(height,5))
    print(name, record, flush=True)
    return record


def people(cid, results):
    reset()
    folder = ROOT/'Assets/Characters'/cid
    meta = json.loads((folder/(cid+'.json')).read_text())
    files = meta['textures']
    if meta.get('use_textures'):
        files = files[meta['use_textures']]
    for key in ('BaseColor','Normal','Roughness'):
        src = key if key in files else 'ORM'
        image = bpy.data.images.load(str(folder/files[src]['file']))
        if key!='BaseColor':
            image.colorspace_settings.name = 'Non-Color'
        texture(cid,key,image,1 if src=='ORM' else None)
    base = read(cid)
    obj, arm = base['MESH'],base['ARMATURE']
    weld(obj)
    for stance in STANCES:
        clip,phase = MOTIONS[stance]
        source = cid
        if cid=='naginata_hei':
            if stance=='stand_a':
                clip = 'Idle'
            else:
                source = 'soldier'
        motion = read(source,'A',clip)['ARMATURE']
        anim = motion.animation_data
        if set(arm.pose.bones.keys())!=set(motion.pose.bones.keys()):
            raise ValueError(cid)
        s,e = anim.action.frame_range
        frame = round(s+phase*(e-s))
        bpy.context.scene.frame_set(frame)
        # 各自の骨長を保つため、別の体からは関節の回転だけを移す。
        for b in arm.pose.bones:
            ref = motion.pose.bones[b.name]
            b.matrix_basis = ref.matrix_basis if b.name=='Hips' else ref.matrix_basis.to_quaternion().to_matrix().to_4x4()
        bpy.context.view_layer.update()
        side = 'Left' if cid=='archer' else 'Right'
        fore = arm.pose.bones[side+'ForeArm']
        wrist = arm.pose.bones[side+'Hand']
        goal = Vector((1.,.16 if side=='Left' else -.16,.12 if stance.startswith('stand') else .32))
        delta = (wrist.head-fore.head).rotation_difference(arm.matrix_world.to_3x3().inverted() @ goal)
        pivot = Matrix.Translation(fore.head)
        fore.matrix = pivot @ delta.to_matrix().to_4x4() @ pivot.inverted() @ fore.matrix
        body = freeze(obj)
        origin = arm.matrix_world @ arm.pose.bones['Hips'].head
        origin.z = min(v.co.z for v in body.vertices)
        body.transform(Matrix.Translation(-origin))
        def joint(name):
            return arm.matrix_world @ arm.pose.bones[name].head-origin
        idx = obj.vertex_groups[side+'Hand'].index
        palm = [body.vertices[v.index].co for v in obj.data.vertices
                if any(g.group==idx and g.weight>.45 for g in v.groups)]
        hand = sum(palm,Vector())/len(palm)
        head = joint('Head')
        head.z = max(v.co.z for v in body.vertices)
        neck = joint('neck')
        for kind,source in BODIES.items():
            if source!=cid:
                continue
            for cape in (False,True):
                name = kind+'_'+stance+('_cape' if cape else '')
                def outfit(gear,far):
                    gear.weapon(kind,hand)
                    gear.straw(head,neck,kind=='scout',cape,far)
                results[name] = export(name,cid,body,frame,outfit)


def horses(folder,asset,results):
    reset()
    cid = asset['id']
    moving = cid!=RIDER
    path = folder/(asset['animated']['path'] if moving else asset['use_file'])
    if bpy.ops.import_scene.gltf(filepath=str(path)) != {'FINISHED'}:
        raise RuntimeError(cid)
    obj, = [o for o in bpy.context.scene.objects if o.type=='MESH' and o.data.uv_layers and len(o.data.polygons)>500]
    weld(obj)
    nodes = obj.active_material.node_tree.nodes
    shader = next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
    def source(socket):
        node = socket.links[0].from_node
        if node.type=='TEX_IMAGE':
            return node.image
        return source(next(x for x in node.inputs if x.is_linked))
    for key,slot in [('BaseColor','Base Color'),('Normal','Normal'),('Roughness','Roughness')]:
        texture(cid,key,source(shader.inputs[slot]),1 if key=='Roughness' else None)
    if moving:
        arm, = [o for o in bpy.context.scene.objects if o.type=='ARMATURE']
        arm.animation_data.use_nla = False
    for gait,(clip,phase) in (HORSES.items() if moving else [('static',(None,0))]):
        frame = 0
        if moving:
            action = bpy.data.actions[clip]
            arm.animation_data.action = action
            arm.animation_data.action_slot = action.slots[0]
            s,e = action.frame_range
            frame = round(s+phase*(e-s))
            bpy.context.scene.frame_set(frame)
        mesh = freeze(obj,Matrix.Rotation(pi/2,4,'Z'))
        # 同じ馬が草を食むたびに大きくならないよう、直立時の縮尺を共有する。
        if gait in ('stand','static'):
            target = asset['target_size']
            if target['axis']!='height':
                raise ValueError(cid)
            size = target['meters']/(max(v.co.z for v in mesh.vertices)-min(v.co.z for v in mesh.vertices))
            centre = Vector([sum(f(v.co[i] for v in mesh.vertices) for f in (min,max))/2 for i in (0,1)]+[0])
        mesh.transform(Matrix.Scale(size,4) @ Matrix.Translation(-centre))
        if gait=='stand':
            rest = lengths(mesh)
        elif moving:
            snip(mesh,rest)
        name = cid+'_'+gait if moving else cid
        results[name] = export(name,cid,mesh,frame)


def main():
    OUT.mkdir(parents=True,exist_ok=True)
    folder = Path(os.environ['ZK_MESHY_DIR']).expanduser().resolve()
    assets = {a['id']:a for a in json.loads((folder/'manifest.json').read_text())['assets']}
    results = {}
    for cid in (*MOUNTS,RIDER):
        horses(folder,assets[cid],results)
    for cid in dict.fromkeys(BODIES.values()):
        people(cid,results)
    return results


def sheet(results):
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 3
    sc.cycles.max_bounces = 1
    sc.cycles.use_denoising = False
    sc.world = bpy.data.worlds.new('Sky')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes.get('Background').inputs['Color'].default_value = (.58,.61,.64,1.)
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_percentage = 100
    cols = 4
    rows = (len(results)+cols-1)//cols
    sc.render.resolution_x,sc.render.resolution_y = cols*1160,rows*360
    bpy.ops.object.camera_add(location=(0,-35,0),rotation=(pi/2,0,0))
    sc.camera = bpy.context.object
    sc.camera.data.type = 'ORTHO'
    sc.camera.data.ortho_scale = cols*11.6
    bpy.ops.object.light_add(type='SUN',rotation=(.75,-.45,-.3))
    bpy.context.object.data.energy = 2.2
    bpy.context.object.data.use_shadow = False

    def paint(color):
        mat = bpy.data.materials.new('Preview')
        mat.use_nodes = True
        node = mat.node_tree.nodes.get('Principled BSDF')
        node.inputs['Roughness'].default_value = .82
        if isinstance(color,str):
            tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
            tex.image = bpy.data.images.load(str(OUT/f'T_Troops_{color}_BaseColor.png'))
            mat.node_tree.links.new(tex.outputs['Color'],node.inputs['Base Color'])
        else:
            node.inputs['Base Color'].default_value = (*color,1)
        return mat

    swatches = [paint(c) for c in PALETTE]
    fabric = {cid:paint(cid) for cid in {r['body'] for r in results.values()}}
    for i,(key,rec) in enumerate(sorted(results.items())):
        x = (i%cols-(cols-1)/2)*11.6
        z = ((rows-1)/2-i//cols)*3.6-1.12
        for far in (False,True):
            label = 'SM_Troops_'+key+('_Far' if far else '')
            old = set(bpy.data.objects)
            bpy.ops.import_scene.fbx(filepath=str(OUT/(label+'.fbx')),use_image_search=False)
            incoming = set(bpy.data.objects)-old
            ob, = [o for o in incoming if o.name.startswith('SM_')]
            hit = incoming-{ob}
            if len(hit)!=int(not far) or any(not o.name.startswith(('UBX_','UCX_')) for o in hit):
                raise ValueError('当たり '+label)
            for c in hit:
                bpy.data.objects.remove(c,do_unlink=True)
            me = ob.data
            expected = rec['far' if far else 'near']
            if (not 0 < len(me.loop_triangles)<=expected['triangles'] or len(me.uv_layers)!=2 or
                    abs(ob.dimensions.z-expected['height'])>.002 or abs(min((ob.matrix_world@v.co).z for v in me.vertices))>.001):
                raise ValueError(('FBX',label,len(me.loop_triangles),len(me.uv_layers),ob.dimensions.z))
            expected['reloaded'] = len(me.loop_triangles)
            me.materials.clear()
            me.materials.append(fabric[rec['body']])
            for m in swatches:
                me.materials.append(m)
            masks = me.uv_layers[1].data
            for poly in me.polygons:
                k = masks[poly.loop_start].uv.x
                if k>1.5:
                    poly.material_index = round(k)-1
            for j,angle in enumerate((.98,0.)):
                obj = ob.copy() if not j else ob
                if not j:
                    sc.collection.objects.link(obj)
                obj.matrix_world = (Matrix.Translation((x+(2*far+j-1.5)*2.82,0,z))
                                    @ Matrix.Rotation(-angle,4,'Z') @ ob.matrix_world)
        bpy.ops.mesh.primitive_cube_add(size=1,location=(x,0,z-.014))
        bpy.context.object.dimensions = (11.,1.,.018)
        bpy.context.object.data.materials.append(swatches[1])
        bpy.ops.object.text_add(location=(x,0,z-.32),rotation=(pi/2,0,0))
        txt = bpy.context.object.data
        txt.align_x = 'CENTER'
        txt.body = f"{key}    /    {rec['near']['triangles']}   +   {rec['far']['triangles']}"
        txt.size = .235
        txt.materials.append(swatches[1])
    SHEET.parent.mkdir(parents=True,exist_ok=True)
    sc.render.filepath = str(SHEET)
    bpy.ops.render.render(write_still=True)


if __name__=='__main__':
    RESULT = json.loads((OUT/'troops.json').read_text()) if '--sheet-only' in sys.argv else main()
    sheet(RESULT)
    (OUT/'troops.json').write_text(json.dumps(RESULT,indent=2)+'\n')
