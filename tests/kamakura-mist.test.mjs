import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { MIST, MIST_TIMES, MIST_GLSL, MIST_SKY_GLSL, mistSkyFactor, mistSkyShader, createMistField, sampleMistField, mistAmount, mistAlongRay, mistNoise, mistWisp, mistDownward, mistStrength,
  validateMist, mistBand, mistBandAmount, mistCap, mistShader, sampleMistFloor } from '../dist/valley/kamakura-mist.js';
import { createKamakuraTerrain } from '../dist/valley/kamakura-terrain.js';
import { readPrivateData } from '../tools/lib/kamakura-validation.mjs';
const bounds={minX:-1024,maxX:1024,minZ:-1024,maxZ:1024};
const build=heightAt=>{const f=createMistField({bounds,heightAt});let frames=0;while(!f.ready){f.step();frames++;assert(frames<1000);}return f;};
test('circular valley field: valley 1, ridge/flat/sea/coast 0; floor is smoothed local minimum',t=>{
  const f=build((x,z)=>100+Math.min(80,Math.abs(x)*.4));
  const sample=[0,0]; sampleMistField(f,0,0,sample); assert.equal(sample[0],1); assert.equal(sample[1],100);
  sampleMistField(f,900,0,sample);assert.equal(sample[0],0);
  const ridge=build(x=>180-Math.min(80,Math.abs(x)*.4));sampleMistField(ridge,0,0,sample);assert.equal(sample[0],0);
  const flat=build(()=>100);sampleMistField(flat,0,0,sample);assert.deepEqual(sample,[0,100]);
  const coast=build(x=>x<0?0:100+Math.min(80,Math.abs(x-96)*.4));
  for(const x of [-128,0,96,128]){sampleMistField(coast,x,0,sample);assert.equal(sample[0],0);}
  sampleMistField(f,100000,0,sample);assert.deepEqual(sample,[0,0]);
  t.diagnostic(JSON.stringify({syntheticCells:f.cells,work:f.work,frames:Math.ceil(f.work/MIST.cellsPerFrame),textureBytes:f.data.byteLength,addedTriangles:0,addedDraws:0}));
});
test('field creation is incremental and bounded, queries stop after readiness',()=>{
  let calls=0;const f=createMistField({bounds,heightAt:()=>{calls++;return 100;}});
  assert.equal(calls,0);assert(!f.ready);f.step(7);assert.equal(calls,7);assert.equal(f.work,7);
  while(!f.ready)f.step(1000);
  assert.equal(calls,f.cells);assert.equal(f.work,f.cells*3);const w=f.work;assert(f.step());assert.equal(f.work,w);
  const huge=createMistField({bounds:{minX:-20000,maxX:20000,minZ:-8000,maxZ:8000},heightAt:()=>2});
  assert(huge.width<=512 && huge.height<=512);assert(huge.cells<=512*512);
});
test('CPU mist mirror: altitude, camera clearance, distance fade, caps, time presets and wind translation',()=>{
  assert.deepEqual(Object.values(MIST_TIMES),[.8,.25,.5,.6]);assert.equal(mistStrength('bad'),.5);
  for(const time of Object.keys(MIST_TIMES))assert.equal(mistStrength(time),MIST_TIMES[time]);
  assert.equal(mistAmount(1,100,100,120,1,.8),0);
  assert.equal(mistAmount(1,100,100,9000,1,.8),0);
  assert.equal(mistAmount(0,100,100,500,1,.8),0);
  const full=mistAmount(1,100,100,500,1,.3),high=mistAmount(1,100,122,500,1,.3);   // below the cap, so the altitude ratio is exact
  assert(Math.abs(high/full-Math.exp(-1))<1e-12);assert.equal(mistAmount(1,100,100,500,1,1),MIST.cap);
  const f=build(x=>100+Math.min(80,Math.abs(x)*.4)),scratch=[0,0];
  const eye={x:0,y:100,z:-900},p={x:0,y:100,z:900};
  let sum=0;for(let i=1;i<=3;i++){
    const z=eye.z+(p.z-eye.z)*i/3;sampleMistField(f,0,z,scratch);
    sum+=mistAmount(scratch[0],scratch[1],100,1800*i/3,mistWisp(mistNoise(0,z/MIST.scale)),.5)*(i===3?1:MIST.pathWeight);
  }
  assert(Math.abs(mistAlongRay(f,eye,p,0,1,0,.5,scratch)-Math.min(MIST.totalCap,sum))<1e-12);
  assert(mistAlongRay(f,eye,p,0,1,0,.8,scratch)<=MIST.totalCap);
  // Wisps: clear air below the first threshold, a full band above the second. Looking straight down thins the layer.
  assert.equal(mistWisp(MIST.wispFrom),0);assert.equal(mistWisp(MIST.wispTo),1);assert(mistWisp(.5)>0&&mistWisp(.5)<1);
  assert.equal(mistDownward(0),1);assert.equal(mistDownward(MIST.downFrom),1);assert(Math.abs(mistDownward(-1)-MIST.downThin)<1e-12);assert(mistDownward(.6)<1&&mistDownward(.6)>MIST.downThin);
  const down=mistAlongRay(f,{x:0,y:900,z:0},{x:0,y:100,z:10},0,1,0,.5,scratch),level=mistAlongRay(f,{x:0,y:101,z:-800},{x:0,y:100,z:10},0,1,0,.5,scratch);
  assert(down<=level*MIST.downThin+1e-9||level===0);
  assert.equal(mistAlongRay(f,{x:0,y:100,z:0},{x:0,y:100,z:100},0,1,0,.8,scratch),0);
  const shiftedEye={...eye,x:MIST.speed*10},shiftedPoint={...p,x:MIST.speed*10};
  // Compare noise advection directly, independent of static terrain weights.
  assert.equal(mistNoise((shiftedEye.x-MIST.speed*10)/(MIST.scale*MIST.stretch),shiftedPoint.z/MIST.scale),mistNoise(eye.x/(MIST.scale*MIST.stretch),p.z/MIST.scale));
});
test('private valley field stays bounded; emits only the valley coverage aggregate', {skip:!process.env.KZ_WORLD_DIR && '私有地形未指定'}, async t=>{
  const {data}=await readPrivateData(process.env.KZ_WORLD_DIR),f=createMistField(createKamakuraTerrain(data));
  while(!f.ready)f.step(4096);
  assert(f.width<=512 && f.height<=512);let covered=0;
  for(let i=0;i<f.cells;i++){assert(Number.isFinite(f.data[i*2+1]));assert(f.data[i*2]>=0 && f.data[i*2]<=1);covered+=f.data[i*2]>=.5;}
  const fraction=covered/f.cells;t.diagnostic(JSON.stringify({valleyFraction:fraction}));assert(fraction>=.05 && fraction<=.35);
});

function validate(shader){
    shader=shader.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g,'');
    const known=new Set(['uniform','return','if','float','vec2','vec3','vec4','sampler2D','any','lessThan','greaterThan','texture2D','mix','fract','sin','dot','floor','exp','max','min','smoothstep','length','normalize','pow','clamp','abs','cameraWorld']);
    for(const m of shader.matchAll(/\b(?:float|vec[234]|sampler2D)\s+(\w+)/g))known.add(m[1]);
    for(const m of shader.matchAll(/,\s*(\w+)\s*=/g))known.add(m[1]);
    for(const m of shader.matchAll(/uniform\s+\w+\s+([^;]+);/g))for(const n of m[1].split(','))known.add(n.trim());
    for(const m of shader.matchAll(/(?<![\w.])([A-Za-z_]\w*)/g))assert(known.has(m[1]),m[1]+' undeclared');
    const expressions=shader.replace(/\[\d+\]/g,'').replace(/\b[A-Za-z_]\w*/g,'');
    for(const m of expressions.matchAll(/(?<![\d.])\d+(?:\.\d*)?(?![\d.])/g))assert(m[0].includes('.'),'integer in float expression: '+m[0]);
}
test('mist GLSL identifiers are declared and numeric expressions use floats (array index excluded)', async()=>{
  const { MIST_GLSL }=await import('../dist/valley/kamakura-mist.js');
  validate(MIST_GLSL);
  validate(mistSkyShader(MIST_GLSL));
  assert.throws(()=>validate(MIST_GLSL.replace('mistReady<.5','unknownValue<.5')));
  assert.throws(()=>validate(MIST_GLSL.replace('return vec2(0.)','return vec2(0)')));
});

test('horizon mist gate is zero at 0/1/3 degrees, preserves every downward surface and retains legacy bytes',t=>{
  const field=build(x=>100+Math.min(80,Math.abs(x)*.4)),scratch=[0,0],eye={x:0,y:105,z:-800};
  const readings=[];
  for(const deg of [-20,-5,-1,0,1,3]){
    const angle=deg*Math.PI/180,point={x:0,y:eye.y+Math.sin(angle)*1200,z:eye.z+Math.cos(angle)*1200};
    const old=mistAlongRay(field,eye,point,0,1,0,.8,scratch),now=old*mistSkyFactor(Math.sin(angle));
    if(deg<0)assert.equal(now,old);else assert.equal(now,0);
    readings.push({elevationDeg:deg,legacyFinite:old,nowFinite:now,legacyEmptySky:0,nowEmptySky:0});
    assert.equal(mistSkyFactor(Math.sin(angle),false,true),1);
  }
  assert.equal(mistSkyFactor(-Math.sin(.5*Math.PI/180),true),1);assert.equal(mistSkyFactor(0,true),0);
  const halfway=mistSkyFactor(-Math.sin(.25*Math.PI/180),true);assert(halfway>.49&&halfway<.51);
  assert.equal(mistSkyShader(MIST_GLSL,'?mistsky=1'),MIST_GLSL);assert.throws(()=>mistSkyShader('missing'));
  const formula=MIST_SKY_GLSL.match(/return 1\.0-smoothstep\(([-\d.]+),0\.0,rayY\)/);assert(formula);
  assert(Math.abs(Number(formula[1])+Math.sin(.5*Math.PI/180))<1e-6);
  t.diagnostic(JSON.stringify({syntheticHorizonProbe:readings}));
});

const close=(a,b,e=1e-12)=>assert(Math.abs(a-b)<=e,`${a} != ${b}`);
test('a band is an optional share from 0 to 1, read from the map or the address; without it every number is the old one',()=>{
  for(const band of [0,.5,1])validateMist({band});
  validateMist({gain:1.3,floor_m:12,band:1});
  for(const band of [-.01,1.01,NaN,Infinity,'1',null])assert.throws(()=>validateMist({band}),RangeError);
  assert.equal(mistBand(undefined),0);assert.equal(mistBand({gain:1.2}),0);assert.equal(mistBand({band:.6}),.6);
  assert.equal(mistBand({band:.6},'?mistband=0'),0);assert.equal(mistBand(undefined,'?mistband=1'),1);
  for(const bad of ['2','-1','','x','NaN'])assert.equal(mistBand({band:.6},'?mistband='+bad),.6);
  // No band: the amount and the caps are the ones the map's gain alone gives.
  for(const [valley,y,d,noise,strength,gain] of [[1,100,500,1,.3,1],[.7,118,2400,.4,.8,1.3],[1,100,500,1,1,2]]){
    assert.equal(mistAmount(valley,100,y,d,noise,strength,gain,0),mistAmount(valley,100,y,d,noise,strength,gain));
    assert.equal(mistAmount(valley,100,y,d,noise,strength,gain,0,40),mistAmount(valley,100,y,d,noise,strength,gain));
  }
  close(mistCap(MIST.cap,1.3,0),MIST.cap*1.3);close(mistCap(MIST.totalCap,1.3),MIST.totalCap*1.3);
  close(mistCap(MIST.cap,1.3,1),MIST.bandCap);close(mistCap(MIST.totalCap,1,.5),(MIST.totalCap+MIST.bandCap)/2);
});
test('the band lies low on the far ground: none near the eye, none above its top, denser in the morning, thinned by the wisps, and no hollow is needed',()=>{
  const [top0,top1]=MIST.bandTop,[from0,from1]=MIST.bandFrom,morning=MIST_TIMES.morning,noon=MIST_TIMES.noon;
  close(mistBandAmount(100,100,from1+500,1,morning),MIST.bandCap);              // a full morning band reaches its cap
  assert.equal(mistBandAmount(100,100,from0,1,morning),0);                      // the near ground stays clear
  assert(mistBandAmount(100,100,(from0+from1)/2,1,morning)>0&&mistBandAmount(100,100,(from0+from1)/2,1,morning)<MIST.bandCap);
  close(mistBandAmount(100,100+top0,from1+500,1,morning),MIST.bandCap);         // whole up to the lower top
  assert.equal(mistBandAmount(100,100+top1,from1+500,1,morning),0);             // tree tops and slopes stand clear
  let last=Infinity;for(let h=0;h<=top1;h+=.5){const a=mistBandAmount(100,100+h,2000,1,morning);assert(a<=last+1e-12);last=a;}
  close(mistBandAmount(100,100,2000,0,morning),MIST.bandCap*(1-MIST.bandWisp)); // the wisps open it, but never to nothing
  assert(mistBandAmount(100,100,2000,0,morning)>0);
  close(mistBandAmount(100,100,2000,1,noon),noon*MIST.bandFill*MIST.bandCap);assert(mistBandAmount(100,100,2000,1,noon)<mistBandAmount(100,100,2000,1,morning));
  // In the whole amount: flat ground that is no hollow (valley 0) takes the band, by the map's share; the tall mist is never lost.
  close(mistAmount(0,100,100,2000,1,morning,1,1),MIST.bandCap);close(mistAmount(0,100,100,2000,1,morning,1,.5),MIST.bandCap*.5);
  assert.equal(mistAmount(0,100,100,2000,1,morning,1,0),0);
  for(const y of [100,104,111,130,160])for(const noise of [0,.5,1])assert(mistAmount(1,100,y,2000,noise,.5,1.3,1)>=mistAmount(1,100,y,2000,noise,.5,1.3,0)-1e-12);
  close(mistCap(MIST.cap,2,1),MIST.cap*2);close(mistAmount(1,100,100,2000,1,1,2,1),MIST.cap*2); // a gain that already allows more keeps its cap
  // The band's floor may differ from the hollow's (past the map's edge the hollow has none).
  close(mistAmount(0,0,100,2000,1,morning,1,1,100),MIST.bandCap);assert.equal(mistAmount(0,0,100,2000,1,morning,1,1,0),0);
});
test('the floor carries on past the map edge for the band; a far lowland ray takes the band and a field without one keeps its number',()=>{
  const f=build(x=>100+Math.min(80,Math.abs(x)*.4)),scratch=[0,0];
  sampleMistField(f,10,20,scratch);close(sampleMistFloor(f,10,20),scratch[1]);
  sampleMistField(f,5000,20,scratch);assert.deepEqual(scratch,[0,0]);
  close(sampleMistFloor(f,5000,20),sampleMistFloor(f,bounds.maxX,20));close(sampleMistFloor(f,10,-9000),sampleMistFloor(f,10,bounds.minZ));
  assert.equal(sampleMistFloor({...f,ready:false},10,20),0);
  const eye={x:0,y:140,z:-1000},point={x:0,y:sampleMistFloor(f,0,900)+1,z:900},plain=mistAlongRay(f,eye,point,0,1,0,.8,scratch);
  assert.equal(f.band,0);
  const banded={...f,band:1,data:f.data},withBand=mistAlongRay(banded,eye,point,0,1,0,.8,scratch);
  assert(withBand>plain);assert(withBand<=MIST.bandCap+1e-12);
  const high={x:0,y:sampleMistFloor(f,0,900)+60,z:900};
  close(mistAlongRay(banded,eye,high,0,1,0,.8,scratch),Math.min(mistAlongRay(f,eye,high,0,1,0,.8,scratch),MIST.bandCap)); // a hill behind the band is as it was
  const field=createMistField({bounds,heightAt:()=>100,meta:{mist:{band:.6}}});assert.equal(field.band,.6);assert.equal(field.gain,1);
  assert.equal(createMistField({bounds,heightAt:()=>100,meta:{mist:{band:.6}}},'?mistband=0').band,0);
  assert.equal(createMistField({bounds,heightAt:()=>100},'?mistband=1').band,1);
});
test('the band shader names one wisp, adds one layer and one floor reader, and moves both caps; without a band the text is the old one',()=>{
  const plain=mistShader({gain:1.3}),banded=mistShader({gain:1.3,band:1}),half=mistShader({band:.5});
  assert.equal(mistShader(undefined),MIST_GLSL);assert.equal(mistShader({band:0}),MIST_GLSL);assert.equal(mistShader({gain:1}),MIST_GLSL);
  assert.equal(mistShader({gain:1.3,band:1},'?mistband=0'),plain);assert.equal(mistShader(undefined,'?mistband=1'),mistShader({band:1}));
  assert.notEqual(banded,plain);
  for(const shader of [banded,half]){
    validate(shader);validate(mistSkyShader(shader));
    assert.equal(shader.split('kzMistNoise(n)').length,2);                       // the noise is still read once per sample
    assert.equal(shader.split('float kzMistFloor(vec2 xz)').length,2);assert.equal(shader.split('kzMistFloor(p.xz)').length,2);
    assert.equal(shader.split('amount=max(amount,').length,2);assert(shader.includes('*mistReady*'));
    assert(shader.indexOf('float kzMistFloor')<shader.indexOf('float kzMistAt'));assert(shader.indexOf('float kzMistWisp=')<shader.indexOf('float amount=valley.r'));
  }
  const number=v=>v.toFixed(6);
  assert(banded.includes('min('+number(MIST.bandCap)+',amount*smoothstep('));assert(banded.includes('min('+number(MIST.bandCap)+',amount)*'));
  assert(half.includes('min('+number(mistCap(MIST.cap,1,.5))+',amount*smoothstep('));assert(half.includes('min('+number(mistCap(MIST.totalCap,1,.5))+',amount)*'));
  assert(half.includes('*mistReady*'+(MIST.bandCap*.5).toFixed(5)+');'));
  assert.throws(()=>validateMist({band:2}),RangeError);assert.throws(()=>mistShader({band:2}),RangeError);
});
test('without a band the mist is the one main had: the shader text for thirteen map values and 6,480 amounts',()=>{
  // Recorded on main before the band was added (W2c-33d): 16 hex digits of sha256. Comparing this branch with itself would
  // pass even if both sides had changed. A change meant for every map's mist must record new ones.
  const print=text=>createHash('sha256').update(text).digest('hex').slice(0,16);
  const TEXTS=[[undefined,'77da81d524de5784'],[{},'77da81d524de5784'],[{gain:0},'29edf3c3610bf590'],[{gain:.25},'a7b23d49a23d214e'],[{gain:.5},'9dbcf766010c88f6'],
    [{gain:.6667},'bac5bf22055e57b1'],[{gain:1},'77da81d524de5784'],[{gain:1.19048},'f1ccd4f3218b43fb'],[{gain:1.2},'d329a87bf70d8247'],[{gain:1.3,floor_m:20},'cd2779e28a160ecf'],
    [{gain:1.4,floor_m:15},'2b85d39209a126d8'],[{gain:2},'fbb71f33c40783ff'],[{floor_m:12},'77da81d524de5784']];
  for(const [settings,want] of TEXTS){
    assert.equal(print(mistShader(settings)),want,JSON.stringify(settings));
    for(const search of ['','?mistband=0','?time=dusk'])assert.equal(print(mistShader(settings,search)),want,JSON.stringify(settings)+search);
    if(settings)assert.equal(print(mistShader({...settings,band:0})),want);assert.equal(print(mistShader(settings&&{...settings,band:1},'?mistband=0')),want);
  }
  const list=[];
  for(const valley of [0,.3,1])for(const floor of [0,12])for(const y of [0,5,14,40,90])for(const distance of [10,150,400,900,2500,7000])for(const noise of [0,.5,1])for(const strength of [.2,.62,1])for(const gain of [undefined,1,1.3,2]){
    const plain=gain===undefined?mistAmount(valley,floor,y,distance,noise,strength):mistAmount(valley,floor,y,distance,noise,strength,gain);
    assert(Object.is(plain,mistAmount(valley,floor,y,distance,noise,strength,gain??1,0,99)));list.push(plain);
  }
  assert.equal(list.length,6480);assert.equal(print(JSON.stringify(list)),'e0f70469ef5b75b9');
});
test('each cap moves by the number it had, and a field still being measured gives no band',()=>{
  // A gain that brings the first cap exactly to the second cap's old number: moved one after the other, the second move
  // would find the first cap and leave the ray's cap where it was.
  const gain=MIST.totalCap/MIST.cap,text=mistShader({gain}),number=v=>v.toFixed(6);
  assert.equal(number(MIST.cap*gain),number(MIST.totalCap));
  assert.equal(text.split('min('+number(MIST.cap*gain)+',amount*smoothstep(').length,2);assert.equal(text.split('min('+number(MIST.totalCap*gain)+',amount)*').length,2);
  assert.equal(text.split(/min\(\d+\.\d{6},amount/).length,3);
  // The band's own numbers are none of the numbers the dusk air looks for when it rewrites this text by value
  // (kamakura-post-view.js duskMistShader: the two distances, the two wisp sizes and the warm share).
  const rewritten=[MIST.near,MIST.full,MIST.scale*MIST.stretch,MIST.scale,MIST.warmBase].map(number);
  for(const mine of [MIST.bandFill,...MIST.bandTop,...MIST.bandFrom,MIST.bandWisp].map(number))assert(!rewritten.includes(mine),mine);
  // ... and the band's share is written in its own form, so no value of it can be one of them: 0.35 gives the warm share's 0.28.
  const share=mistShader({band:MIST.warmBase/MIST.bandCap});
  assert.equal(share.split(number(MIST.warmBase)).length,MIST_GLSL.split(number(MIST.warmBase)).length);assert(share.includes('*mistReady*'+MIST.warmBase.toFixed(5)+');'));
  // The mirror: the shader multiplies the band by mistReady, so an unready field gives none. An unready field reads its
  // floor as 0, so the ray that would show a band there runs a metre or two above 0.
  const flat=createMistField({bounds,heightAt:()=>100});flat.band=1;
  const scratch=[0,0],low=[{x:0,y:2,z:0},{x:0,y:1,z:-2400}],high=[{x:0,y:300,z:0},{x:0,y:104,z:-2400}];
  assert.equal(flat.ready,false);assert.equal(sampleMistFloor(flat,0,-2400),0);
  assert.equal(mistAlongRay(flat,...low,0,1,0,1,scratch),0);assert.equal(mistAlongRay(flat,...high,0,1,0,1,scratch),0);
  assert(mistAlongRay({...flat,ready:true,data:new Float32Array(flat.width*flat.height*2)},...low,0,1,0,1,scratch)>.05); // the same ray takes the band once the field is ready
  let frames=0;while(!flat.ready){flat.step();frames++;assert(frames<1000);}
  assert(mistAlongRay(flat,...high,0,1,0,1,scratch)>.05);
});
