import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Vector3 } from '../../dist/vendor/three.module.min.js';
import { decodeSets, prepareSets } from '../../dist/valley/kamakura-sets.js';
import { campaignLayers } from '../Studio/campaign-layers.mjs';
import { BOARDS, WOOD, buildMeshes, meshPart, paddyMeshes, sourceOf } from '../Studio/sets-mesh.mjs';
import { landscape } from '../Studio/export-sets.mjs';

const terrain={cell:2,bounds:{minX:-30,maxX:30,minZ:-30,maxZ:30},heightAt:(x,z)=>8+.01*x-.03*z};
const source=decodeSets({schema:'kz-sets/0.1',items:[
  {type:'gate',x:8,y:7,yaw:90,width:4},
  {type:'banner',x:4,y:3,yaw:27,crest:'hikiryo'},
  {type:'cart',x:5,y:-8,yaw:75,load:'bales',size:1.2},
  {type:'shrine',x:0,y:1},{type:'campfire',x:5,y:10},
  {type:'steps',xy_m:[[0,1],[4,5]]},
],walls:[{type:'palisade',xy_m:[[0,3],[4,3],[4,9]]},{type:'stakes',xy_m:[[1,2],[6,2]]}]});
const scene=campaignLayers({sets:source,meta:{}},terrain).layers;
const normal=face=>{
  const [a,b,c]=face.p.map(p=>new Vector3(...p));
  return b.sub(a).cross(c.sub(a));
};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' != '+b);

test('長方形の標高、北軸、基準高',()=>{
  const raw=Buffer.alloc(8);
  [0,1,2,3].forEach((n,i)=>raw.writeUInt16LE(32768+128*n,i*2));
  const h=landscape({size:2,origin_m:{east:1,north:2,up:50},spacing_east_m:2,spacing_north_m:4},raw);
  near(h.heightAt(3,-2),52);
  near(h.heightAt(2,-4),51.5);
});

test('傾斜した地形での原点、角度、役割、風、共通部品、再現性',()=>{
  const data=buildMeshes(scene,terrain);
  assert.deepEqual(data,buildMeshes(scene,terrain));
  assert.deepEqual(sourceOf(scene.sets),source);
  const plan=prepareSets(source,terrain);
  const [gate,banner,cart,shrine,fire,steps]=data.items;
  assert.deepEqual(gate.origin,[8,7,terrain.heightAt(8,-7)]);
  near(gate.bearing,90);
  near(steps.bearing,45);
  near(gate.blocks[0].p[0],plan.circles[0].z+7);
  assert.ok(gate.blocks.every(b=>Math.abs(b.p[0])>1));
  const cloth=banner.parts.flatMap(p=>p.faces).filter(f=>f.w);
  assert.ok(cloth.some(f=>f.role==='clothBand'));
  assert.ok(cloth.some(f=>f.w.some(w=>w[0]>0)&&f.lift>0));
  assert.ok(fire.parts.some(p=>p.faces.some(f=>f.role==='ember')));
  assert.equal(cart.bales.length,plan.bales.length);
  assert.deepEqual(cart.bales[0].scale,[1.2,1.2,1.2]);
  assert.equal(data.walls.flatMap(w=>w.logs).length,plan.logs.length);
  assert.ok(data.walls[1].logs[0].yxz.some(x=>Math.abs(x)>.1));
  assert.ok(data.shared.SM_Set_Bale.faces.some(f=>f.role==='rope'));
  for (const f of shrine.parts.filter(t=>t.op==='tri').flatMap(t=>t.faces))
    assert.ok(normal(f).x*f.p[0][0]>0);
});

test('しめ縄の輪は UE の細い幹に沿う',()=>{
  const sacred=decodeSets({schema:'kz-sets/0.1',items:[{type:'shimenawa',x:2,y:3,radius:.9}]});
  const [ring]=buildMeshes(campaignLayers({sets:sacred,meta:{}},terrain).layers,terrain).items;
  const rope=ring.parts.flatMap(p=>p.faces).filter(f=>f.role==='rope' || f.role==='straw').flatMap(f=>f.p);
  assert.ok(Math.max(...rope.map(p=>Math.hypot(p[0],p[1])))<.56);
  assert.ok(Math.min(...rope.map(p=>Math.hypot(p[0],p[1])))>.33);
});

const spread=(faces,k)=>{
  const all=faces.flatMap(f=>f.uv.map(p=>p[k]));
  return [Math.min(...all),Math.max(...all)];
};
// 絵の継ぎ目と直交する向きの範囲が、1 枚の板に収まっている。
const inBoard=(faces,role)=>{
  const {upright,mid,half,tile}=BOARDS[WOOD[role]];
  const [low,high]=spread(faces,upright ? 0 : 1).map(v=>(upright ? v : 1-v)*tile);
  assert.ok(low>mid-half-1e-5 && high<mid+half+1e-5,role+' '+low+' '+high);
};

test('箱と棒の外向き法線、1m の UV、木口と木目',()=>{
  const box=meshPart({op:'box',role:'wood',x:0,y:0,z:0,w:2,h:3,d:1,rotY:0,tint:.9});
  assert.equal(box.faces.length,12);
  for (const f of box.faces) {
    assert.equal(f.tint,.9);
    assert.ok(normal(f).dot(new Vector3(...f.p[0]))>0);
    near(Math.hypot(...f.uv[0].map((x,i)=>x-f.uv[1][i])),
         Math.hypot(...f.p[0].map((x,i)=>x-f.p[1][i])));
  }
  const pole=meshPart({op:'pole',role:'logSide',capRole:'logEnd',ax:0,ay:0,az:0,
    bx:3,by:4,bz:0,r0:.2,r1:.2,sides:12,capBot:true,capTop:true,tint:1});
  for (const f of pole.faces) {
    assert.ok(normal(f).dot(new Vector3(...f.p[0]).sub(new Vector3(1.5,0,2)))>0);
    if (f.role==='logSide') { const [a,b]=spread([f],1); near(b-a,5); } // 木目は長手
    else assert.equal(f.role,'logEnd');
    inBoard([f],f.role);
  }
});

test('細い材に板の継ぎ目が巻き付かず、広い面には板が並ぶ',()=>{
  for (const role of Object.keys(WOOD)) {
    const post=meshPart({op:'pole',role,ax:0,ay:0,az:0,bx:.2,by:4,bz:0,r0:.23,r1:.2,sides:12,tint:1});
    inBoard(post.faces,role);
    const beam=meshPart({op:'box',role,x:0,y:0,z:0,w:.2,h:.12,d:2.4,rotY:.6,tint:1});
    inBoard(beam.faces,role);
    // 長手の面では、木目の向きの長さが材の長さになる。
    const {upright}=BOARDS[WOOD[role]];
    const long=beam.faces.map(f=>spread([f],upright ? 1 : 0)).map(([a,b])=>b-a);
    assert.equal(long.filter(x=>Math.abs(x-2.4)<1e-5).length,8);
    const wall=meshPart({op:'box',role,x:0,y:0,z:0,w:3,h:1.8,d:.05,rotY:0,tint:1});
    const across=wall.faces.map(f=>spread([f],upright ? 0 : 1)).map(([a,b])=>b-a);
    assert.equal(across.filter(x=>Math.abs(x-1.8)<1e-5).length,4);
  }
});

test('水面は外周内だけ、列は東向き、縁から30cm、全群で上限',()=>{
  const group={up:2,bearing:90,cells_m:[[0,0],[2,0],[4,0],[0,2],[4,2],[0,4],[2,4],[4,4]]};
  const paddy={cell_m:2,rows_m:.35,groups:[group]};
  const [f]=paddyMeshes(paddy);
  const faces=f.parts[0].faces;
  assert.equal(faces.length,4);
  near(faces.reduce((a,t)=>a+normal(t).z,0),32);
  for (const [x,y] of f.points) {
    near(y/.35,Math.round(y/.35));
    near(x/.25,Math.round(x/.25));
    assert.ok(group.cells_m.some(([e,n])=>Math.max(Math.abs(x+2-e),Math.abs(y+2-n))<.70001));
  }
  const sparse=paddyMeshes({...paddy,groups:[group,group]},80);
  assert.ok(sparse[0].rows_m>.35 && sparse[0].points.length>0);
  assert.ok(sparse.flatMap(g=>g.points).length<=80);
});

for (const id of ['suwa','toge','onakage','kotesashi','fuchu','idesawa']) {
  const file=name=>new URL('../Generated/'+id+'/'+name,import.meta.url);
  test(id+' の全配置の面と寸法',{skip:!existsSync(file('scene.json')) || !existsSync(file('height_r16.raw'))},()=>{
    const scene=JSON.parse(readFileSync(file('scene.json')));
    const data=buildMeshes(scene,landscape(scene.world.landscape,readFileSync(file('height_r16.raw'))));
    assert.equal(data.items.length,scene.sets.items.length);
    assert.equal(data.walls.length,scene.sets.walls.length);
    assert.ok(data.paddy.flatMap(g=>g.points).length<=30000);
    for (const [i,row] of [...data.items,...data.walls].entries()) {
      const ref=scene.sets.items[i];
      const span=ref ? Math.hypot(ref.width_m,ref.depth_m)+2 : Math.max(...row.line.map(([x,y])=>
        Math.hypot(x-row.origin[0],y-row.origin[1])))+2;
      const faces=row.parts.flatMap(t=>t.faces);
      assert.ok(faces.length+row.logs.length*data.shared.SM_Set_Log.faces.length+
                row.bales.length*data.shared.SM_Set_Bale.faces.length>0);
      for (const f of faces) {
        assert.ok(f.uv.flat().every(Number.isFinite) && normal(f).length()>1e-10);
        assert.ok(data.palette[f.role]);
      }
      for (const p of [...faces.flatMap(f=>f.p),...row.logs.map(r=>r.p),...row.bales.map(r=>r.p)]) {
        assert.ok(p.every(Number.isFinite) && Math.hypot(p[0],p[1])<span,row.name);
      }
    }
    for (const f of data.paddy) {
      assert.ok(f.points.flat().every(Number.isFinite));
      assert.ok(f.parts[0].faces.every(t=>normal(t).z>0));
    }
  });
}
