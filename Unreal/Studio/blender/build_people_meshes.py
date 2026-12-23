"""兵の装備と持ち手、座った村人の視線を既存の骨に焼き込む。"""
import sys
from pathlib import Path
from math import radians, pi, asin
from tempfile import TemporaryDirectory
import bpy
import numpy as np
from mathutils import Matrix, Vector, Quaternion

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1]/'Scripts/Blender')]
import build_troops_meshes as t
import export_characters_fbx as f
from export_characters_fbx import require

OUT = t.OUT.parent/'People'
SHEET = t.SHEET.with_name('people_sheet.png')
CHAR = t.ROOT/'Assets/Characters'

KINDS = ('spear','scout','scout_cape','guard','archer','archer_cape')
LOOK, PHASE = t.MOTIONS['stand_b']
SIT = t.MOTIONS['sit'][0]
BUDGET = (None,12000,5000,2000,800)
Z = Vector((0,0,1))

def body_path(name,lod):
    return OUT/('SK_Troop_'+name+(f'_LOD{lod}' if lod else '')+'.fbx')

def variants(cid):
    for name in KINDS:
        kind = name.split('_')[0]
        if t.BODIES[kind]==cid:
            yield name,kind

def motions(cid):
    if cid.startswith('villager'):
        return {f'Sit_{k}': (cid,SIT) for k in ('L2','L1','R1','R2')}
    guard = cid == 'naginata_hei'
    return dict(Look=('soldier' if guard else cid,LOOK), Stand=(cid,'Idle' if guard else 'Alert'),
                Walk=(cid,'Walk' if guard else 'Samurai_Walk'))

def read_motion(cid, clip):
    action = t.read(cid,'A',clip)['ARMATURE']
    start, end = map(round,action.animation_data.action.frame_range)
    frames = []
    for i in range(start,end+1):
        bpy.context.scene.frame_set(i)
        frames.append({b.name:b.matrix_basis.copy() for b in action.pose.bones})
    bpy.data.objects.remove(action,do_unlink=True)
    return frames

def fk(rig, frame, fix=None):
    world = {}
    for b in rig.data.bones:
        n = b.name
        base = b.matrix_local
        if b.parent:
            base = world[b.parent.name] @ b.parent.matrix_local.inverted() @ base
        world[n] = base @ frame[n]
        q = fix(n,world) if fix else None
        if q is not None:
            frame[n] = (base.to_quaternion().inverted() @ q).to_matrix().to_4x4()
            world[n] = base @ frame[n]
    return world

def holding(rig,cid,look):
    side = 'Left' if cid=='archer' else 'Right'
    arm,fore,hand = [side+n for n in ('Arm','ForeArm','Hand')]
    ref = fk(rig,look[round(PHASE*(len(look)-1))])
    upper = ref['Spine'].to_quaternion().inverted() @ ref[arm].to_quaternion()
    span = ref[hand].translation-ref[fore].translation
    goal = Vector((1,.16 if side=='Left' else -.16,.12)).normalized()
    align = span.rotation_difference(goal)
    wrist = align @ ref[hand].to_quaternion()
    # 肘の上下幅が接地許容幅を超えるので、限界で前腕の仰角だけを補う。
    grip_z = {'soldier':105.3, 'naginata_hei':120.5, 'archer':115.5}[cid]
    def correct(n,w,walk):
        if n==arm:
            return w['Spine'].to_quaternion() @ upper
        if n==hand:
            return wrist
        if n==fore:
            height = span.length*goal.z + (10.5 if walk else 0)
            if side=='Right':
                level = grip_z-w[fore].translation.z
                lo,hi = (6.1,13.9) if walk else (.1,2.9)
                height = min(level+hi,max(level+lo,height))
            if walk:
                require(9 <= height-span.length*goal.z <= 12, (cid,height))
            tilt = asin(height/span.length)-asin(goal.z)
            return Quaternion(goal.cross(Z),tilt) @ align @ ref[fore].to_quaternion()
    grip = wrist.to_matrix().to_4x4()
    grip.translation = (0,0,grip_z)
    return correct,hand,grip @ rig.data.bones[hand].matrix_local.inverted()

def turn_head(n,w,angle):
    if n in ('neck','Head'):
        return Quaternion(Z,radians(angle*(.4 if n=='neck' else .6))) @ w[n].to_quaternion()

def outfit(obj,rig,hand,bind,kind,cape,far):
    gear = t.Gear(far)
    vgroup = obj.vertex_groups[hand].index
    palm = [v.co for v in obj.data.vertices if any(g.group==vgroup and g.weight>.45 for g in v.groups)]
    center = sum(palm,Vector())/len(palm)
    gear.weapon(kind,(bind @ (100*center))/100)
    if kind=='scout':
        # お辞儀のときも棒の上端を笠の下に収める。
        for v in gear.verts:
            v.z = min(v.z,1.28)
    gear.verts = [(bind.inverted() @ (100*v))/100 for v in gear.verts]
    end = len(gear.verts)
    neck = rig.data.bones['neck'].head_local/100
    head = rig.data.bones['Head'].head_local/100
    head.z = max(v.co.z for v in obj.data.vertices)+.025
    gear.straw(head,neck,kind=='scout',False,far)
    brim = len(gear.verts)
    gear.straw(head,neck,False,cape,far)
    return gear,end,brim,neck.z

def bodies(cid,obj,rig,defaults,hold):
    # 造形は m、入力と出力はすでに +X 前方の cm。
    obj.data.transform(Matrix.Scale(.01,4))
    t.weld(obj)
    _,hand,bind = hold
    for name,kind in variants(cid):
        for lod,budget in enumerate(BUDGET):
            gear,end,brim,neck = outfit(obj,rig,hand,bind,kind,name.endswith('_cape'),lod>=3)
            me = t.reduce(obj.data,budget-gear.triangles(),False) if lod else obj.data.copy()
            me.validate()
            t.surface(me,cid)
            start = len(me.vertices)
            gear.append(me)
            path = body_path(name,lod)
            ob = t.link(path.stem,me)
            for i,v in enumerate(gear.verts):
                hip = max(0,min(.85,(neck-v[2])/.95)) if i>=brim else 0
                group = hand if i<end else 'Head' if i<brim else 'Spine02'
                ob.vertex_groups[group].add([start+i],1-hip,'REPLACE')
                if hip:
                    ob.vertex_groups['Hips'].add([start+i],hip,'REPLACE')
            for v in me.vertices[:start]:
                weights = sorted(v.groups,key=lambda g:-g.weight)
                total = sum(g.weight for g in weights[:4])
                for g in weights[:4]:
                    g.weight /= total
                for index in [g.group for g in weights[4:]]:
                    ob.vertex_groups[index].remove([v.index])
            me.transform(Matrix.Scale(100,4))
            ob.modifiers.new('Skin','ARMATURE').object = rig
            bpy.context.view_layer.update()
            f.export_without_wrapper(defaults,path,rig,ob)
            mat = me.materials[0]
            bpy.data.objects.remove(ob,do_unlink=True)
            bpy.data.meshes.remove(me)
            bpy.data.materials.remove(mat)


def bake(path,rig,defaults,seq):
    rig.animation_data_clear()
    scene = bpy.context.scene
    scene.frame_end = len(seq)-1
    for i,frame in enumerate(seq):
        for bone in rig.pose.bones:
            bone.matrix_basis = frame[bone.name]
            for prop in ('location','rotation_quaternion','scale'):
                bone.keyframe_insert(prop,frame=i)
    scene.frame_set(0)
    f.export_without_wrapper(defaults,path,rig)

def rest(rig,names):
    return np.array([rig.data.bones[n].matrix_local for n in names])

def reload_rig(path,tree,reference):
    f.reset(30,.01)
    f.import_fbx(path)
    rig = f.one(f.objects('ARMATURE'))
    diff = f.error(rest(rig,tree),reference)
    require(f.parents(rig)==tree and diff<=.001,(path.name,diff))
    print(path.stem,'rest',diff,flush=True)
    return rig

def process(cid,build,records):
    f.reset(30,.01)
    src = t.read(cid)
    rig,obj = src['ARMATURE'],src['MESH']
    tree = f.parents(rig)
    reference = rest(rig,tree)
    source_count = len(obj.data.loop_triangles)
    clips = motions(cid)
    frames = {src:read_motion(*src) for src in dict.fromkeys(clips.values())}
    soldier = 'Look' in clips
    defaults,expected = {},{}
    if soldier:
        records['clips'][cid] = {}
        look = frames[clips['Look']]
        if cid=='naginata_hei':
            # 別の体からは腰を除いて回転だけを移す。
            for frame in look:
                for n in tree:
                    if n!='Hips':
                        frame[n] = frame[n].to_quaternion().to_matrix().to_4x4()
        hold = holding(rig,cid,look)
        if build:
            bodies(cid,obj,rig,defaults,hold)
    elif build:
        # 村人の体は保存せず、動きの基準姿勢だけを取り出す。
        with TemporaryDirectory() as tmp:
            f.export_without_wrapper(defaults,Path(tmp)/'SK_rest.fbx',rig,obj)
    for label,(source,clip) in clips.items():
        seq = [frame.copy() for frame in frames[source,clip]]
        if soldier:
            meta = f.read(CHAR/source/(source+'.json'))
            row = f.one(r for r in meta['clips'] if r['name']==clip)
            speed = row.get('avgSpeed',row.get('speed')) if label=='Walk' else 0
            require(row['frames']==len(seq) and speed is not None,label)
            records['clips'][cid][label] = dict(seconds=row['seconds'],speed_mps=speed,checks={})
            fix = lambda n,w: hold[0](n,w,label=='Walk')
        else:
            angle = (18.6 if label[-2]=='L' else -18.6)*int(label[-1])
            fix = lambda n,w: turn_head(n,w,angle)
        path = OUT/(('A_Troop_' if soldier else 'A_People_')+cid+'_'+label+'.fbx')
        expected[label] = path,np.array([list(fk(rig,frame,fix).values()) for frame in seq])
        if build:
            bake(path,rig,defaults,seq)
    skin = {}
    for label,(path,target) in expected.items():
        rig = reload_rig(path,tree,reference)
        action = rig.animation_data.action
        require(tuple(action.frame_range)==(0,len(target)-1) and bpy.context.scene.render.fps==30,label)
        actual = f.poses(rig,tree,len(target),False)
        actual[:,:,:3,:3] /= 100
        diff = f.error(actual,target)
        require(diff<.005 and f.error(actual[0],actual[-1])<.001,(label,diff))
        skin[label] = actual @ np.linalg.inv(reference)
    if soldier:
        check_bodies(cid,reference,tree,skin,source_count,hold[1],records)

def check_bodies(cid,reference,tree,skin,source_count,hand,records):
    names = list(tree)
    h = names.index(hand)
    bow = cid=='archer'
    for name,kind in variants(cid):
        counts = []
        for lod,budget in enumerate(BUDGET):
            path = body_path(name,lod)
            rig = reload_rig(path,tree,reference)
            ob = f.one(f.objects('MESH'))
            me = ob.data
            require(ob.find_armature()==rig and f.one(me.materials).name=='Troop' and len(me.uv_layers)==2,path)
            weights = f.weights(ob,names)
            require(np.count_nonzero(weights,axis=1).max()<=4 and f.error(weights.sum(1),1)<1e-5,path)
            xyz = np.column_stack((f.coords(me.vertices,'co',3),np.ones(len(weights))))
            keys = f.coords(me.uv_layers[1].data,'uv',2)[:,0]
            ids = np.array([l.vertex_index for l in me.loops])
            body = np.unique(ids[keys<=1])
            wood = np.unique(ids[keys==2])

            counts.append(len(me.loop_triangles))
            gear = t.Gear(lod>=3)
            gear.weapon(kind,(0,0,1))
            weapon = np.unique(ids[keys>=2])[:len(gear.verts)]
            require(np.all(weights[weapon,h]==1),path)
            gear.straw((0,0,1.6),(0,0,1.4),kind=='scout',name.endswith('_cape'),lod>=3)
            require(set(keys[keys>=2])==set(gear.keys) and len(np.unique(ids[keys>=2]))==len(gear.verts),path)
            require(counts[-1]<=budget if lod else counts[-1]==source_count+gear.triangles(),(path,counts,source_count))
            if not lod:
                records['bodies'][name] = dict(source=cid,height_m=round(xyz[body,2].max()/100,5),triangles=counts)
                # 遠景で手の頂点が減っても、手のひらの基準点は原寸と共通。
                palm = body[weights[body,h]>.45]
                points = weights[palm].T @ xyz[palm]/len(palm)
            rings = xyz[wood].reshape(8 if bow else 2,gear.n,4).mean(1)
            for label,mats in skin.items():
                tool = mats[:,h]
                axis = (tool@(rings[-1]-rings[0]))[:,:3]
                tilt = np.degrees(np.arctan2(np.linalg.norm(axis[:,:2],axis=1),axis[:,2]))
                bottom = (tool[:,2]@xyz[weapon].T).min(1)
                center = np.einsum('fbjk,bk->fj',mats,points)
                delta = (center-tool@rings[3 if bow else 0])[:,:3]
                if not bow:
                    axis /= np.linalg.norm(axis,axis=1)[:,None]
                    delta -= (delta*axis).sum(1)[:,None]*axis
                distance = np.linalg.norm(delta,axis=1)
                lo,hi = (6,14) if label=='Walk' else (0,3)
                values = dict(tilt_deg=tilt,distance_cm=distance,bottom_cm=bottom)
                checks = records['clips'][cid][label]['checks']
                for k,a in values.items():
                    low,high = checks.get(k,(np.inf,-np.inf))
                    checks[k] = [round(min(low,float(a.min())),6),round(max(high,float(a.max())),6)]
                require(tilt.max()<=1 and np.ptp(distance)<=.5 and distance.max()<1.6 and
                        (bottom.min()>0 if bow else lo<=bottom.min()<=bottom.max()<=hi),(path,label,checks))
                if kind=='scout':
                    hat = np.unique(ids[(keys==5)&(weights[ids,names.index('Head')]==1)])
                    local = np.linalg.inv(mats[:,names.index('Head')]) @ tool
                    gap = xyz[hat,2].min()-(local[:,2]@xyz[wood].T).max()
                    require(gap>0,(path,label,gap))
                    print(path.stem,label,'gap',gap,flush=True)

def sheet():
    sc = f.reset(30,.01)
    sc.render.engine = 'CYCLES'
    sc.cycles.samples,sc.cycles.max_bounces = 3,1
    sc.cycles.use_denoising = False
    sc.world = bpy.data.worlds.new('Day')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes.get('Background').inputs['Color'].default_value = (.72,.77,.8,1)
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x,sc.render.resolution_y = 3400,4240
    sc.render.resolution_percentage = 100
    bpy.ops.object.camera_add(location=(0,-1200,0),rotation=(pi/2,0,0))
    sc.camera = bpy.context.object
    sc.camera.data.type,sc.camera.data.ortho_scale = 'ORTHO',2120
    sc.camera.data.clip_end = 3000
    bpy.ops.object.light_add(type='SUN',rotation=(.8,-.55,-.4))
    bpy.context.object.data.energy = 2.0
    bpy.context.object.data.use_shadow = False

    def paint(color):
        mat = bpy.data.materials.new('Preview')
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        base = nodes.get('Principled BSDF').inputs['Base Color']
        if isinstance(color,Path):
            tex = nodes.new('ShaderNodeTexImage')
            tex.image = bpy.data.images.load(str(color),check_existing=True)
            mat.node_tree.links.new(tex.outputs[0],base)
        else:
            base.default_value = (*color,1)
        return mat

    swatches = [paint(c) for c in t.PALETTE]
    def show(path,texture,poses,z,angle):
        old = set(sc.objects)
        f.import_fbx(path)
        rig,ob = [f.one(o for o in set(sc.objects)-old if o.type==typ) for typ in ('ARMATURE','MESH')]
        me = ob.data
        me.materials.clear()
        me.materials.append(paint(texture))
        if path.parent==OUT:
            for m in swatches:
                me.materials.append(m)
            for p in me.polygons:
                key = me.uv_layers[1].data[p.loop_start].uv.x
                if key>1:
                    p.material_index = round(key)-1
        for x,label,file,phase in poses:
            old = set(sc.objects)
            f.import_fbx(file)
            arm = f.one(set(sc.objects)-old)
            ad = rig.animation_data_create()
            ad.action = arm.animation_data.action
            ad.action_slot = f.one(ad.action.slots)
            sc.frame_set(round(phase*ad.action.frame_range[1]))
            mesh = t.freeze(ob)
            if path.parent!=OUT:
                mesh.transform(Matrix.Scale(2.3,4))
            snap = t.link(label,mesh)
            snap.rotation_euler.z = angle
            snap.location = (x,0,z-min(v.co.z for v in mesh.vertices))
            bpy.ops.object.text_add(location=(x,0,z-19),rotation=(pi/2,0,0))
            txt = bpy.context.object.data
            txt.body,txt.size,txt.align_x = label,11.5,'CENTER'
            txt.materials.append(swatches[1])
            bpy.data.objects.remove(arm,do_unlink=True)
        for item in (ob,rig):
            bpy.data.objects.remove(item,do_unlink=True)

    for i,name in enumerate(KINDS):
        cid = t.BODIES[name.split('_')[0]]
        walk,stand = [OUT/f'A_Troop_{cid}_{k}.fbx' for k in ('Walk','Stand')]
        for lod in range(5):
            poses = [] if lod else [(-765+170*j,f'{name}  Walk {25*j}%',walk,j/4) for j in range(4)]
            if not lod:
                poses.append((-85,name+'  Stand',stand,0))
            poses.append((85+170*lod,f'{name}  LOD{lod}',stand,0))
            path = body_path(name,lod)
            show(path,t.OUT/f'T_Troops_{cid}_BaseColor.png',poses,770-305*i,-2.24 if cid=='archer' else -.72)
    for i,cid in enumerate(('villager_m','villager_f')):
        folder = CHAR/cid
        poses = [(275*(3*i+j-2.5),cid+'  '+k,OUT/f'A_People_{cid}_Sit_{k}.fbx'
                  if j!=1 else folder/f'A_{cid}_{SIT}.fbx',.45) for j,k in enumerate(('L2','Center','R2'))]
        show(folder/f'SK_{cid}.fbx',folder/f'T_{cid}_BaseColor.png',poses,-1020,-pi/2)
    SHEET.parent.mkdir(parents=True,exist_ok=True)
    sc.render.filepath = str(SHEET)
    bpy.ops.render.render(write_still=True)

if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    if '--sheet-only' not in sys.argv:
        records = dict(bodies={},clips={})
        for cid in ('soldier','naginata_hei','archer','villager_m','villager_f'):
            process(cid,'--verify' not in sys.argv,records)
        f.save(OUT/'troops_skin.json',records)
    if '--verify' not in sys.argv:
        sheet()

