import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { HORIZON, validateHorizon, horizonRidge, horizonDirection, horizonBudget, buildHorizon, horizonLayered, horizonDepth, horizonLayer } from '../dist/valley/kamakura-horizon.js';
import { createKamakuraHorizon } from '../dist/valley/kamakura-horizon-view.js';
import { validateMeta } from '../dist/valley/kamakura-data.js';
import { fixture } from './helpers/kamakura-fixture.mjs';
import { THREE, load } from './helpers/tree-modules.mjs';
const examples=()=>['range','headland','island'].map((kind,i)=>({bearing_deg:130+i*32,width_deg:35-i*10,height_deg:2.5-i*.7,kind}));
const near=(a,b,e=1e-6)=>assert(Math.abs(a-b)<e,`${a} vs ${b}`);
function shaderCheck(shader) {
  const s=shader.replace(/\/\/[^\n]*/g,''),stack=[];
  for(const c of s){if('([{'.includes(c))stack.push(c);if(')]}'.includes(c))assert.equal(stack.pop(),'([{'[')]}'.indexOf(c)]);}assert.equal(stack.length,0);
  assert(!/--\s*\d|\b(?:float|vec[234])\s+(?:input|output|sample|patch|filter|common|active)\b/.test(s));
  const declared=new Set([...s.matchAll(/\b(?:float|vec[234]|attribute|varying)\s+([^;{}]+)/g)].flatMap(m=>[...m[1].matchAll(/\b(?:vHorizon|horizon)\w*/g)].map(m=>m[0])));
  for(const m of s.matchAll(/\b(?:vHorizon|horizon)\w*/g))assert(declared.has(m[0]),m[0]);
}
test('horizon metadata accepts only bounded finite silhouettes; absence is null and loader validates',()=>{
  assert.equal(validateHorizon(),null);assert.deepEqual(validateHorizon([]),[]);
  for(const item of examples())for(const [key,values] of Object.entries({bearing_deg:[0,360],width_deg:[.5,80],height_deg:[.1,6]}))for(const value of values)validateHorizon([{...item,[key]:value}]);
  const f=fixture();f.meta.horizon=examples();assert.equal(validateMeta(f.meta),f.meta);
  for(const value of [null,{},'range',Array(13).fill(examples()[0]),[null],...['bearing_deg','width_deg','height_deg'].flatMap(key=>[NaN,Infinity,'1',null,-1,1000].map(v=>[{...examples()[0],[key]:v}])),[{...examples()[0],kind:'hill'}],[{...examples()[0],kind:new String('range')}],[{...examples()[0],extra:1}]]){
    assert.throws(()=>validateHorizon(value));f.meta.horizon=value;assert.throws(()=>validateMeta(f.meta));
  }
});
test('ridges are deterministic, irregular, bounded and join the sea; bearings follow east/up/south',()=>{
  for(const item of examples()){
    const ridge=Array.from({length:101},(_,i)=>horizonRidge(item,i/100));
    assert.deepEqual(ridge,Array.from({length:101},(_,i)=>horizonRidge({...item},i/100)));
    assert.equal(ridge[0],0);assert.equal(ridge[100],0);assert(ridge.every(h=>h>=0&&h<=item.height_deg));
    assert(ridge.some((h,i)=>Math.abs(h-ridge[100-i])>.1));
  }
  const out=[0,0,0];for(const [bearing,x,z] of [[0,0,-1],[90,1,0],[180,0,1],[270,-1,0],[360,0,-1]]){
    horizonDirection(bearing,0,out);near(out[0],x);near(out[1],0);near(out[2],z);
  }
  horizonDirection(90,3,out);near(Math.asin(out[1])*180/Math.PI,3);near(Math.hypot(...out),1);
});
test('all LODs fit one draw; light/adaptation reduces count and geometry and construction is deterministic',()=>{
  const items=Array.from({length:12},(_,i)=>({...examples()[i%3],bearing_deg:i*30}));
  for(const quality of ['standard','light']){
    const p=buildHorizon(items,quality),again=buildHorizon(items,quality);assert.deepEqual(p.positions,again.positions);
    assert(p.positions.every(Number.isFinite));assert.equal(p.positions.length/3,p.kinds.length);assert.equal(p.heights.length,p.kinds.length);
    for(let step=0;step<=3;step++){
      const b=horizonBudget(items.length,quality,step),lod=p.lods[step];assert.equal(b.draws,1);assert.equal(lod.vertices,b.triangles*3);
      if(step)assert(b.triangles<p.lods[step-1].triangles);assert(lod.start+lod.vertices<=p.kinds.length);
    }
  }
  assert.equal(horizonBudget(0).draws,0);assert(horizonBudget(12,'light').triangles<horizonBudget(12).triangles);
});
test('horizon layer is absent without metadata or with flag, ignores camera translation, adapts and releases once',()=>{
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(50,1.5,.1,10000);
  for(const c of [{data:{}},{data:{meta:{horizon:[]}}},{data:{meta:{horizon:examples()}},search:'?horizon=0'}])assert.equal(createKamakuraHorizon({scene,camera,...c}),null);
  for(const quality of ['standard','light']){
    const v=createKamakuraHorizon({scene,camera,data:{meta:{horizon:examples()}},search:'?time=dusk&debug=1&horizondebug=1',quality});
    assert.equal(scene.children.length,1);assert.equal(v.mesh.renderOrder,HORIZON.renderOrder);assert(!v.mesh.material.depthWrite);assert(v.mesh.material.depthTest);assert(!v.mesh.frustumCulled);
    const positions=v.mesh.geometry.attributes.position.array.slice();camera.position.set(200,55,-90);camera.updateMatrixWorld();
    const stats=globalThis.__kzHorizon();assert.equal(stats.count,3);assert.equal(stats.draws,1);assert.equal(stats.frameWork,0);assert(stats.nearest.infinite);assert.equal(stats.nearest.distance,null);
    assert.deepEqual(v.mesh.geometry.attributes.position.array,positions);assert.match(v.mesh.material.vertexShader,/mat3\(viewMatrix\)\*position/);
    shaderCheck(v.mesh.material.vertexShader);shaderCheck(v.mesh.material.fragmentShader);
    for(let step=0;step<=3;step++){v.setAdapt(step);assert.equal(v.mesh.geometry.drawRange.count,globalThis.__kzHorizon().triangles*3);}
    assert.equal(v.mesh.material.uniforms.horizonPalette.value[0].getHex(),HORIZON.debug.range);
    let released=0;for(const resource of [v.mesh.geometry,v.mesh.material])resource.addEventListener('dispose',()=>released++);
    v.dispose();v.dispose();v.setAdapt(0);assert.equal(released,2);assert.equal(scene.children.length,0);assert.equal(globalThis.__kzHorizon,undefined);
  }
});
test('land colours follow the active sky at every time; range is fainter than headland',()=>{
  const {LEGACY_ATMOS: ATMOS}=awaitableAtmos;
  for(const time of ['morning','noon','golden','evening','dusk']){
    const a=kamakuraAtmosphere(time,{...ATMOS,sunDir:ATMOS.sunDir.toArray()});
    const v=createKamakuraHorizon({scene:new THREE.Scene(),data:{meta:{horizon:examples()}},atmosphere:{atmosphere:{params:a}},search:'?time='+time});
    const palette=v.mesh.material.uniforms.horizonPalette.value,haze=new THREE.Color(a.hazeCool??a.fogColor);
    const distance=c=>Math.hypot(c.r-haze.r,c.g-haze.g,c.b-haze.b);
    assert(distance(palette[0])<distance(palette[1]));v.dispose();
  }
});
test('depth is an optional share from 0 to 1; without it, or with hdepth=0, nothing is layered and the build is the old one',()=>{
  const plain=examples(),deep=plain.map((item,i)=>({...item,depth:[.9,.1,.5][i]}));
  for(const depth of [0,.5,1])validateHorizon([{...plain[0],depth}]);
  const f=fixture();f.meta.horizon=deep;assert.equal(validateMeta(f.meta),f.meta);
  for(const depth of [-.01,1.01,NaN,Infinity,'0.5',null])assert.throws(()=>validateHorizon([{...plain[0],depth}]),RangeError);
  assert.equal(horizonLayered(plain),false);assert.equal(horizonLayered(undefined),false);assert.equal(horizonLayered([]),false);
  assert.equal(horizonLayered(deep),true);assert.equal(horizonLayered([plain[0],deep[1]]),true);assert.equal(horizonLayered(deep,'?hdepth=0'),false);
  for(const quality of ['standard','light']){
    const old=buildHorizon(plain,quality),same=buildHorizon(deep,quality);
    assert.deepEqual(same.positions,old.positions);assert.deepEqual(same.kinds,old.kinds);assert.deepEqual(same.heights,old.heights);assert.equal(same.owners,undefined);
  }
});
test('layered ranges are drawn farthest first, keep the same budget, and a range without a depth stands where its kind puts it',()=>{
  const items=Array.from({length:12},(_,i)=>({...examples()[i%3],bearing_deg:i*30,depth:(i*7%12)/11}));
  for(const quality of ['standard','light']){
    const old=buildHorizon(items,quality),p=buildHorizon(items,quality,true);
    assert.equal(p.positions.length,old.positions.length);assert.equal(p.owners.length,p.kinds.length);assert.deepEqual(p.lods,old.lods);
    for(let step=0;step<=3;step++){
      const lod=p.lods[step],order=[...new Set(p.owners.slice(lod.start,lod.start+lod.vertices))];
      assert.deepEqual([...order].sort((a,b)=>a-b),Array.from({length:lod.count},(_,i)=>i),'the same ranges are kept as without layers');
      for(let i=1;i<order.length;i++)assert(items[order[i-1]].depth>=items[order[i]].depth);
      for(let v=lod.start;v<lod.start+lod.vertices;v++)assert.equal(p.kinds[v],['range','headland','island'].indexOf(items[p.owners[v]].kind));
    }
  }
  near(horizonDepth({kind:'range',depth:.3}),.3);
  const byKind=['headland','island','range'].map(kind=>horizonDepth({kind}));
  assert(byKind[0]<=byKind[1]&&byKind[1]<byKind[2]&&byKind.every(d=>d>=0&&d<=1));
  const mixed=[{...examples()[0],depth:1},{...examples()[1]},{...examples()[0],depth:0}],order=[...new Set(buildHorizon(mixed,'standard',true).owners.slice(0,buildHorizon(mixed,'standard',true).lods[0].vertices))];
  assert.deepEqual(order,[0,2,1].sort((a,b)=>horizonDepth(mixed[b])-horizonDepth(mixed[a])||a-b));
});
test('a farther range is paler, nearer the haze and loses more of its base; without a depth the colour is the old one',()=>{
  const base=[.30,.42,.60],haze=[.74,.82,.90],lum=c=>.2126*c[0]+.7152*c[1]+.0722*c[2],gap=c=>Math.hypot(c[0]-haze[0],c[1]-haze[1],c[2]-haze[2]);
  const layers=[0,.25,.5,.75,1].map(depth=>horizonLayer({kind:'range',depth},base,haze));
  for(let i=1;i<layers.length;i++){assert(lum(layers[i])>lum(layers[i-1])+.02);assert(gap(layers[i])<gap(layers[i-1]));assert(layers[i][3]>layers[i-1][3]);}
  // Three ranges a third of the scale apart stay apart on the screen: more than a twentieth of the full brightness between neighbours.
  assert(lum(layers[4])-lum(layers[2])>.05&&lum(layers[2])-lum(layers[0])>.05);
  near(layers[0][3],HORIZON.baseFade*HORIZON.layer.fade[0]);near(layers[4][3],HORIZON.baseFade*HORIZON.layer.fade[1]);assert(layers[0][3]<HORIZON.baseFade&&layers[4][3]>HORIZON.baseFade);
  // A near range is bluer than a far one: blue over red falls as the range steps back.
  for(let i=1;i<layers.length;i++)assert(layers[i][2]/layers[i][0]<layers[i-1][2]/layers[i-1][0]);
  for(const kind of ['range','headland','island']){
    const old=horizonLayer({kind},base,haze);
    for(let i=0;i<3;i++)near(old[i],base[i]*HORIZON.gain[kind]*(1-HORIZON.haze[kind])+haze[i]*HORIZON.haze[kind]);
    near(old[3],HORIZON.baseFade);
  }
});
test('the layered view carries one colour per range and its own shader; hdepth=0 and maps without depth keep the old shader and attributes',()=>{
  const plain=examples(),deep=plain.map((item,i)=>({...item,depth:[.9,.1,.5][i]})),{LEGACY_ATMOS: ATMOS}=awaitableAtmos;
  const a=kamakuraAtmosphere('morning',{...ATMOS,sunDir:ATMOS.sunDir.toArray()}),make=(horizon,search)=>createKamakuraHorizon({scene:new THREE.Scene(),data:{meta:{horizon}},atmosphere:{atmosphere:{params:a}},search});
  const old=make(plain,'?time=morning'),off=make(deep,'?time=morning&hdepth=0'),on=make(deep,'?time=morning');
  assert.equal(off.mesh.material.fragmentShader,old.mesh.material.fragmentShader);assert.equal(off.mesh.material.vertexShader,old.mesh.material.vertexShader);
  assert.deepEqual(Object.keys(off.mesh.geometry.attributes),Object.keys(old.mesh.geometry.attributes));assert.deepEqual(off.mesh.geometry.attributes.position.array,old.mesh.geometry.attributes.position.array);
  assert.deepEqual(Object.keys(off.mesh.material.uniforms),Object.keys(old.mesh.material.uniforms));
  assert.notEqual(on.mesh.material.fragmentShader,old.mesh.material.fragmentShader);shaderCheck(on.mesh.material.vertexShader);shaderCheck(on.mesh.material.fragmentShader);
  const layer=on.mesh.geometry.attributes.horizonLayer;assert.equal(layer.itemSize,4);assert.equal(layer.count,on.mesh.geometry.attributes.position.count);
  const base=new THREE.Color(a.mid).lerp(new THREE.Color(a.fogColor),HORIZON.skyMix).toArray(),haze=new THREE.Color(a.hazeCool??a.fogColor).toArray();
  const first=[0,1,2,3].map(i=>layer.array[i]),want=horizonLayer(deep[0],base,haze); // the farthest range (depth .9) comes first
  for(let i=0;i<4;i++)near(first[i],want[i],1e-6);
  for(let step=0;step<=3;step++){on.setAdapt(step);assert.equal(on.mesh.geometry.drawRange.count,on.prepared.lods[step].vertices);}
  const marked=make(deep,'?time=morning&horizondebug=1'),tint=new THREE.Color(HORIZON.debug.range).toArray();
  for(let i=0;i<3;i++)near(marked.mesh.geometry.attributes.horizonLayer.array[i],tint[i],1e-6);
  for(const v of [old,off,on,marked])v.dispose();
});
test('ranges without a depth are drawn as main drew them: the build, the shader, the values it is given and the vertices',()=>{
  // Recorded on main before the depth was added (W2c-33d): 16 hex digits of sha256. Comparing this branch with itself would
  // pass even if both sides had changed. A change meant for every map's ranges must record new ones.
  const print=text=>createHash('sha256').update(text).digest('hex').slice(0,16);
  const items=n=>Array.from({length:n},(_,i)=>({bearing_deg:(20+i*47)%360,width_deg:8+(i*13)%60,height_deg:.6+(i*.7)%4,kind:['range','headland','island'][i%3]}));
  const built=o=>JSON.stringify({keys:Object.keys(o),positions:[...o.positions],kinds:[...o.kinds],heights:[...o.heights],lods:o.lods,work:o.work});
  const BUILD={'standard/0':'d0f84acd4be29ff9','standard/1':'6b4cf13c92eb0bf5','standard/3':'68d736250a276358','standard/7':'67b48f783b9deb02','standard/12':'ac6f2206bcf7bc3d',
    'light/0':'63bba1df6e02d1e4','light/1':'715bf1046cbcda4b','light/3':'9b78914b691956e2','light/7':'ea5e3a6d699ba574','light/12':'da0df7443296e19d'};
  for(const [key,want] of Object.entries(BUILD)){
    const [quality,n]=key.split('/');
    assert.equal(print(built(buildHorizon(items(+n),quality))),want,key);assert.equal(print(built(buildHorizon(items(+n),quality,false))),want,key);
  }
  // shader text : uniform values : attributes (name, size, numbers) : vertices drawn
  // The uniform values are rounded to nine significant digits before hashing: the GPU keeps about seven, and the colour
  // conversions use Math.pow, whose last bit differs between Node 22 and Node 24.
  const VIEW={'morning/standard':'2799960a5a1b1b62:c91d268a7f36737a:20fd4ec46025ca2f:1728','morning/light':'2799960a5a1b1b62:c91d268a7f36737a:490a4401fe2d81cf:864',
    'noon/standard':'2799960a5a1b1b62:457d46574e7282c4:20fd4ec46025ca2f:1728','noon/light':'2799960a5a1b1b62:457d46574e7282c4:490a4401fe2d81cf:864',
    'golden/standard':'2799960a5a1b1b62:5a3bd844dc0bed99:20fd4ec46025ca2f:1728','golden/light':'2799960a5a1b1b62:5a3bd844dc0bed99:490a4401fe2d81cf:864',
    'dusk/standard':'2799960a5a1b1b62:54688c332c031e45:20fd4ec46025ca2f:1728','dusk/light':'2799960a5a1b1b62:54688c332c031e45:490a4401fe2d81cf:864'};
  const round=(k,v)=>typeof v==='number'?Number(v.toPrecision(9)):v;
  const {LEGACY_ATMOS: ATMOS}=awaitableAtmos;
  const seen=v=>{
    const m=v.mesh.material,g=v.mesh.geometry;
    const uniforms=Object.entries(m.uniforms).map(([k,u])=>k+'='+JSON.stringify(u.value?.toArray?u.value.toArray():Array.isArray(u.value)?u.value.map(c=>c.toArray?c.toArray():c):u.value,round)).join(';');
    const attributes=Object.entries(g.attributes).map(([k,at])=>`${k}:${at.itemSize}:${print(JSON.stringify([...at.array]))}`).join(';');
    return print(m.vertexShader+'\n@@\n'+m.fragmentShader)+':'+print(uniforms)+':'+print(attributes)+':'+g.drawRange.count;
  };
  for(const [key,want] of Object.entries(VIEW)){
    const [time,quality]=key.split('/'),a=kamakuraAtmosphere(time,{...ATMOS,sunDir:ATMOS.sunDir.toArray()});
    const make=(horizon,search)=>createKamakuraHorizon({scene:new THREE.Scene(),data:{meta:{horizon}},atmosphere:{atmosphere:{params:a}},search,quality});
    const plain=make(examples(),'?time='+time),off=make(examples().map((item,i)=>({...item,depth:[.9,.1,.5][i]})),'?time='+time+'&hdepth=0');
    assert.equal(seen(plain),want,key);assert.equal(seen(off),want,key+' hdepth=0');
    plain.dispose();off.dispose();
  }
});
import { kamakuraAtmosphere } from '../dist/valley/kamakura-atmosphere.js';
const awaitableAtmos=await load('atmosphere.js');
