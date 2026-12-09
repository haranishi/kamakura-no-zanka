import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { THREE,load,source } from './helpers/tree-modules.mjs';
import { MIST, MIST_GLSL, mistShader } from '../dist/valley/kamakura-mist.js';
import { postOptions } from '../dist/valley/kamakura-post.js';
import { cloudHigh, CLOUD, CLOUD_HIGH, CLOUD_MAP, CLOUD_TAKE, CLOUD_GLSL, cloudOfMap, cloudDensity, cloudTake, lightFinalShader } from '../dist/valley/kamakura-sky-fx.js';
import { KAMAKURA_TIMES, AIR, DUSK_AIR } from '../dist/valley/kamakura-atmosphere.js';
const {createKamakuraPost,POST_SHADERS,duskMistShader}=await load('kamakura-post-view.js');
const terrain={bounds:{minX:-512,maxX:512,minZ:-512,maxZ:512},heightAt:x=>50+Math.min(80,Math.abs(x)*.4)};
function stub(){let target=null,w=1280,h=720;const draws=[],resources=new Map();
  const track=r=>{if(!r||resources.has(r))return;resources.set(r,0);r.addEventListener('dispose',()=>resources.set(r,resources.get(r)+1));};
  return {toneMapping:THREE.NoToneMapping,toneMappingExposure:1,autoClear:false,draws,resources,getRenderTarget:()=>target,
    getDrawingBufferSize:v=>v.set(w,h),size(x,y){w=x;h=y;},setRenderTarget(t){target=t;track(t);track(t?.depthTexture);},
    render(scene){scene.traverse(o=>{track(o.geometry);track(o.material);for(const uniform of Object.values(o.material?.uniforms??{}))if(uniform.value?.isDataTexture)track(uniform.value);});draws.push({material:scene.children[0]?.material});}};}
const camera=()=>new THREE.PerspectiveCamera(40,16/9,1,10000),sun=()=>new THREE.Vector3(-.8,.4,.44).normalize();
const hash=s=>createHash('sha256').update(s).digest('hex');
test('cloud high altitude: exact legacy below 250m, smooth endpoints, high 3x / .45, flag restores original',()=>{
  const out={};for(const height of [-100,0,249,250]){cloudHigh(height,true,out);assert.equal(out.scale,1);assert.equal(out.strength,1);}
  for(const height of [750,900,10000]){cloudHigh(height,true,out);assert.equal(out.scale,CLOUD_HIGH.scale);assert.equal(out.strength,CLOUD_HIGH.strength);}
  cloudHigh(500,true,out);assert.equal(out.scale,2);assert.equal(out.strength,.725);
  cloudHigh(900,false,out);assert.equal(out.scale,1);assert.equal(out.strength,1);
});
test('mist only creates depth; first render does no terrain work, field spreads across frames; no added pass',t=>{
  let heightCalls=0,stamp=0;const r=stub(),p=createKamakuraPost({renderer:r,terrain:{...terrain,heightAt:x=>{heightCalls++;return terrain.heightAt(x);}},search:'?debug=1&shafts=0&cloud=0',sunDir:sun(),params:KAMAKURA_TIMES.golden,now:()=>stamp});
  const c=camera(),w=new THREE.Scene();c.position.set(0,800,1000);
  p.render(w,c);assert.equal(heightCalls,0);assert(!globalThis.__kzAir().mist.ready);assert(p.targets[0].depthTexture);assert.equal(r.draws.length,6);
  let frames=1;
  while(!globalThis.__kzAir().mist.ready){stamp+=16;r.draws.length=0;p.render(w,c);frames++;assert(frames<200);assert.equal(r.draws.length,6);}
  assert(frames>1);const air=globalThis.__kzAir(),u=r.draws.at(-1).material.uniforms,texture=u.mistField.value;
  assert.equal(texture.format,THREE.RGFormat);assert.equal(texture.type,THREE.FloatType);assert(texture.image.width<=512&&texture.image.height<=512);assert.equal(heightCalls,air.mist.cells);
  assert.equal(air.mist.strength,.5);assert(u.mistCool.value.isColor);assert(u.mistWarm.value.isColor);
  const lum=c=>.2126*c.r+.7152*c.g+.0722*c.b,expected=lum(new THREE.Color(KAMAKURA_TIMES.golden.horizon))*MIST.brightness;
  assert(Math.abs(lum(u.mistCool.value)-expected)<1e-12);assert(Math.abs(lum(u.mistWarm.value)-expected)<1e-12);
  const refs=Object.fromEntries(Object.entries(u).filter(([,v])=>typeof v.value==='object').map(([k,v])=>[k,v.value]));
  const before=r.resources.size;
  for(let i=0;i<1000;i++){stamp+=16;r.draws.length=0;p.render(w,c);assert.equal(u.mistField.value,texture);}
  assert.equal(r.resources.size,before);for(const [k,v] of Object.entries(refs))assert.equal(u[k].value,v);
  assert.equal(u.mistWind.value.x,1);assert.equal(u.mistWind.value.y,0);
  r.size(640,360);p.resize();assert.equal(u.mistField.value,texture);assert.equal(r.resources.get(texture),0);
  p.setAdapt(2);assert(!air.mist.enabled);assert(!air.mist.ready);assert.equal(r.resources.get(texture),1);
  p.dispose();p.dispose();assert.equal(globalThis.__kzAir,undefined);for(const n of r.resources.values())assert.equal(n,1);
  t.diagnostic(JSON.stringify({syntheticCells:air.mist.cells,firstReadyFrame:frames,textureBytes:texture.image.data.byteLength,stableFrames:1000,addedDraws:0,addedTriangles:0}));
});
test('mist=0, light, post=0 and initial downgrade never call terrain; disposal during preparation is safe',()=>{
  for(const args of [{search:'?mist=0&cloudhigh=0'},{quality:'light'},{search:'?post=0'}]){
    const r=stub(),p=createKamakuraPost({renderer:r,terrain:{...terrain,heightAt:()=>assert.fail('terrain accessed')},...args});
    for(let i=0;i<10;i++)p.render(new THREE.Scene(),camera());p.dispose();
    assert([...r.resources.keys()].every(o=>!o.isDataTexture));for(const n of r.resources.values())assert.equal(n,1);
  }
  const r=stub(),p=createKamakuraPost({renderer:r,terrain,search:'?debug=1'});p.setAdapt(2);p.render(new THREE.Scene(),camera());assert(!globalThis.__kzAir().mist.ready);assert.equal(r.resources.size,0);p.dispose();
  const r2=stub(),p2=createKamakuraPost({renderer:r2,terrain,search:'?debug=1&cloud=0&shafts=0',now:(()=>{let t=0;return ()=>t+=3;})()});
  p2.render(new THREE.Scene(),camera());p2.render(new THREE.Scene(),camera());assert(!globalThis.__kzAir().mist.ready);p2.dispose();p2.dispose();assert.equal(globalThis.__kzAir,undefined);
});
test('high cloud renderer samples height above terrain; flag skips height query and restores exact old program',()=>{
  for(const high of [true,false]){
    let calls=0;const r=stub(),p=createKamakuraPost({renderer:r,terrain:{...terrain,heightAt:()=>{calls++;return 100;}},search:'?debug=1&mist=0&shafts=0'+(high?'':'&cloudhigh=0'),sunDir:sun()});
    const c=camera();c.position.y=850;p.render(new THREE.Scene(),c);
    const u=r.draws.at(-1).material.uniforms;
    assert.equal(u.cloudStrength.value,high?.25*.45:.25);assert.equal(globalThis.__kzAir().cloud.scale,high?3:1);assert.equal(calls,high?1:0);
    if(high)assert.equal(u.cloudScale.value,3);else assert(!Object.hasOwn(u,'cloudScale'));p.dispose();
  }
  // Original R10 final program (cloud on, shafts off) from the pre-change source.
  const disabled=lightFinalShader(POST_SHADERS.final,postOptions('?shafts=0&mist=0&cloudhigh=0'));
  assert.equal(hash(disabled),'3bc60a46263b92e32dfde6ef35e94cd52b090e381fdd40819fbb3a52c3f8968d');
  const enabled=lightFinalShader(POST_SHADERS.final,postOptions('?shafts=0&mist=0'));
  assert.equal(enabled.replace('cloudTime, cloudStrength, cloudScale;','cloudTime, cloudStrength;').replace('/(520.0*cloudScale);','/520.0;'),disabled);
  assert.equal(lightFinalShader(POST_SHADERS.final,postOptions('?shafts=0&cloud=0&mist=0&cloudhigh=0')),POST_SHADERS.final);
  assert.throws(()=>lightFinalShader('void main(){}',postOptions('')));
});
test('shared debug owner combines atmosphere and post and releases each owner in either disposal order',()=>{
  assert.match(source('world-kamakura.js'),/createKamakuraPost\(\{[^\n]*terrain: t,/);
  const original=()=>({flying:true,shadow:{size:100},mist:{},cloud:{}});const air=original();const getter=()=>air;globalThis.__kzAir=getter;
  const r=stub(),p=createKamakuraPost({renderer:r,terrain,search:'?debug=1',sunDir:sun()});p.render(new THREE.Scene(),camera());assert.equal(globalThis.__kzAir,getter);assert.equal(globalThis.__kzAir().shadow.size,100);p.dispose();assert.equal(globalThis.__kzAir,getter);delete globalThis.__kzAir;
  const hot=source('kamakura-post-view.js').split('render(world,view) {')[1].split('dispose(){')[0];assert(!/\bnew\s|\.clone\(|\.map\(/.test(hot));
});

test('compositor rejects genuine empty sky already; finite upward mist is gated and mistsky=1 restores the old expression',()=>{
  const fragments=[];
  for(const suffix of ['', '&mistsky=1']){
    const r=stub(),p=createKamakuraPost({renderer:r,terrain,search:'?shafts=0&cloud=0'+suffix,sunDir:sun()});
    p.render(new THREE.Scene(),camera());fragments.push(r.draws.at(-1).material.fragmentShader);p.dispose();
  }
  assert(fragments.every(s=>s.includes('float mistAmount=skyPixel?0.:kzMistAmount')));
  assert(fragments[0].includes('*down*kzMistSky(rise,0.0)'));assert(!fragments[1].includes('kzMistSky'));
  assert.equal(fragments[0].replace(/\nfloat kzMistSky\(float rayY,float skyPixel\)\{[\s\S]*?\}\n/,'').replace('*down*kzMistSky(rise,0.0)','*down'),fragments[1]);
});
test('a map\'s own cloud shadows: darker up to the cap, finer patches that drift as slowly, a wider cover, a narrower edge, a fade into the haze; without a map value nothing changes',()=>{
  const plain={own:false,strength:.3,scale:1,low:CLOUD.low,high:CLOUD.high};
  assert.deepEqual(cloudOfMap(.3,undefined,{}),plain);assert.deepEqual(cloudOfMap(.3,{shade:1,fine:1,cover:1},{}),plain);assert.deepEqual(cloudOfMap(.3,{shade:1,fine:1,cover:1,edge:1},{}),plain);
  assert.deepEqual(cloudOfMap(.3,{shade:2,fine:5},{}),{...plain,own:true,strength:.6,scale:.2});assert.equal(cloudOfMap(.3,{shade:3,fine:1},{}).strength,CLOUD_MAP.shadeMax);
  assert.equal(cloudOfMap(.3,{shade:0,fine:4},{}).strength,0);assert.equal(cloudOfMap(.9,{shade:1,fine:2},{}).strength,.9,'a preset is never capped, only a map\'s request');
  // Cover: the share of the land under a core (more than half the shade) grows from a fifth to a half and to three fifths, and
  // the edge (the share that is neither clear nor fully shaded) narrows.
  const shares=cover=>{const {low,high}=cloudOfMap(.3,{cover},{});let cores=0,edge=0,count=0;
    for(let z=-5000;z<5000;z+=50)for(let x=-5000;x<5000;x+=50){const d=cloudDensity(x,z,0,1,0,low,high);count++;cores+=d>.5;edge+=d>0&&d<1;}return [cores/count,edge/count];};
  const [core1,edge1]=shares(1),[core25,edge25]=shares(2.5),[core3,edge3]=shares(3);
  assert(core1>.12&&core1<.35,`cover 1 ${core1}`);assert(core25>.42&&core25<.58,`cover 2.5 ${core25}`);assert(core3>.52&&core3<.68,`cover 3 ${core3}`);
  assert(edge25<edge1*.75&&edge3<edge25,`edges ${edge1} ${edge25} ${edge3}`);
  for(const cover of [1.5,2,2.5,3]){const {low,high,own}=cloudOfMap(.3,{cover},{});assert(own&&low>0&&low<high&&high<1);}
  // Edge: the band narrows round the same middle. The cores keep their share of the land; the half shade round them gives
  // way to ground in the full sun (two fifths of the land without, two thirds at edge 3).
  const sunShare=(cover,edge)=>{const {low,high}=cloudOfMap(.3,{cover,edge},{});let cores=0,clear=0,count=0;
    for(let z=-5000;z<5000;z+=50)for(let x=-5000;x<5000;x+=50){const d=cloudDensity(x,z,0,1,0,low,high);count++;cores+=d>.5;clear+=d===0;}return [cores/count,clear/count];};
  const [coreA,sunA]=sunShare(1,1),[coreB,sunB]=sunShare(1,3),[coreC,sunC]=sunShare(2.5,3),[,sunD]=sunShare(2.5,1);
  assert.equal(coreA,coreB,'the cores keep their share');assert(sunA>.3&&sunA<.5,`edge 1 ${sunA}`);assert(sunB>.6&&sunB<.76,`edge 3 ${sunB}`);
  assert(Math.abs(coreC-core25)<1e-9&&sunC>sunD+.08,`cover 2.5: ${sunD} -> ${sunC}`);
  for(const cover of [1,2,3])for(const edge of [1.5,3,8]){const a=cloudOfMap(.3,{cover},{}),b=cloudOfMap(.3,{cover,edge},{});
    assert(b.own&&b.low>a.low&&b.high<a.high&&b.low<b.high);assert(Math.abs((b.low+b.high)-(a.low+a.high))<1e-12);assert(Math.abs((b.high-b.low)*edge-(a.high-a.low))<1e-12);}
  assert.equal(cloudDensity(120,-340,3),cloudDensity(120,-340,3,1,0,CLOUD.low,CLOUD.high));
  // Default time: strength .25. The map asks for shadows twice as dark in patches a quarter of the size; the scene fog is 0.0004/m.
  let t=0;const r=stub(),p=createKamakuraPost({renderer:r,terrain,search:'?debug=1&mist=0&shafts=0',sunDir:sun(),params:{fogDensity:.0004},mapCloud:{shade:2,fine:4,cover:1},now:()=>t+=50});
  for(let i=0;i<3;i++)p.render(new THREE.Scene(),camera());
  const m=r.draws.at(-1).material,u=m.uniforms,light=globalThis.__kzLight().cloud;
  assert.equal(u.cloudStrength.value,.5);assert.equal(u.cloudScale.value,.25);assert.equal(globalThis.__kzAir().cloud.scale,.25);assert.equal(light.strength,.5);
  assert(light.time>0);assert.equal(u.cloudTime.value,light.time*.25);assert.equal(u.cloudHaze.value,.0004);
  assert(m.fragmentShader.includes('smoothstep(0.4600,0.8000,density)'),'no cover asked: the band is the same as in the R10 program');
  assert(m.fragmentShader.includes('kzCloudAmount(kzWorldPosition(pointView),c)*exp(-dot(pointView,pointView)*cloudHaze*cloudHaze);'));p.dispose();
  // From high up the two scales multiply: three times wider for the height, four times finer for the map.
  const r1=stub(),p1=createKamakuraPost({renderer:r1,terrain:{...terrain,heightAt:()=>100},search:'?debug=1&mist=0&shafts=0',sunDir:sun(),mapCloud:{shade:2,fine:4,cover:2.5}});
  const c=camera();c.position.y=850;p1.render(new THREE.Scene(),c);
  assert.equal(r1.draws.at(-1).material.uniforms.cloudScale.value,.75);assert.equal(r1.draws.at(-1).material.uniforms.cloudStrength.value,.5*CLOUD_HIGH.strength);
  assert.equal(r1.draws.at(-1).material.uniforms.cloudHaze.value,0,'no fog density known: no fade');
  const band=cloudOfMap(.25,{cover:2.5},{}),text=r1.draws.at(-1).material.fragmentShader;
  assert(text.includes(`smoothstep(${band.low.toFixed(4)},${band.high.toFixed(4)},density)`));assert(!text.includes('smoothstep(0.46,0.80,density)'));p1.dispose();
  // A map that asks for nothing keeps the old program and its uniforms, also with `&cloudhigh=0`; one that asks gets the scale back.
  for(const fine of [4,1]){
    const r2=stub(),p2=createKamakuraPost({renderer:r2,terrain,search:'?debug=1&mist=0&shafts=0&cloudhigh=0',sunDir:sun(),mapCloud:{shade:1,fine,cover:1}});
    p2.render(new THREE.Scene(),camera());const m2=r2.draws.at(-1).material,u2=m2.uniforms;
    assert.equal(u2.cloudStrength.value,.25);
    if(fine>1){assert.equal(u2.cloudScale.value,.25);assert(Object.hasOwn(u2,'cloudHaze'));}
    else{assert(!Object.hasOwn(u2,'cloudScale'));assert(!Object.hasOwn(u2,'cloudHaze'));assert(m2.fragmentShader.includes('smoothstep(0.46,0.80,density)')&&!m2.fragmentShader.includes('cloudHaze')&&!m2.fragmentShader.includes('cloudScale'));}
    p2.dispose();
  }
  // Only the edge asked: the map's program with the narrower band, at the preset's strength and the plain scale.
  {const r4=stub(),p4=createKamakuraPost({renderer:r4,terrain,search:'?debug=1&mist=0&shafts=0&cloudhigh=0',sunDir:sun(),mapCloud:{shade:1,fine:1,cover:1,edge:4}});
    p4.render(new THREE.Scene(),camera());const m4=r4.draws.at(-1).material,b4=cloudOfMap(.25,{edge:4},{});
    assert.equal(m4.uniforms.cloudStrength.value,.25);assert.equal(m4.uniforms.cloudScale.value,1);assert(Object.hasOwn(m4.uniforms,'cloudHaze'));
    assert(m4.fragmentShader.includes(`smoothstep(${b4.low.toFixed(4)},${b4.high.toFixed(4)},density)`));assert.equal(b4.low.toFixed(4),'0.5875');assert.equal(b4.high.toFixed(4),'0.6725');p4.dispose();}
  // Cleared by the address (`&aircloud=0` over a map's own values): the old program again, at no strength.
  for(const search of ['?debug=1&mist=0&shafts=0&cloudhigh=0','?debug=1&mist=0&shafts=0']){
    const r3=stub(),p3=createKamakuraPost({renderer:r3,terrain,search,sunDir:sun(),params:{fogDensity:.0004},mapCloud:{shade:0,fine:8,cover:2.5,edge:3}});
    p3.render(new THREE.Scene(),camera());const m3=r3.draws.at(-1).material;
    assert.equal(m3.uniforms.cloudStrength.value,0);assert(!Object.hasOwn(m3.uniforms,'cloudHaze'));
    assert(m3.fragmentShader.includes('smoothstep(0.46,0.80,density)')&&!m3.fragmentShader.includes('cloudHaze'));p3.dispose();
  }
  const old=postOptions('?shafts=0&mist=0&cloudhigh=0');
  assert.equal(lightFinalShader(POST_SHADERS.final,{...old,cloudmap:null}),lightFinalShader(POST_SHADERS.final,old));
  const own=lightFinalShader(POST_SHADERS.final,{...old,cloudmap:[.434,.57]});
  assert.equal(own.replace('smoothstep(0.4340,0.5700,density)','smoothstep(0.46,0.80,density)').replace('\nuniform float cloudHaze;','').replace('*exp(-dot(pointView,pointView)*cloudHaze*cloudHaze)',''),lightFinalShader(POST_SHADERS.final,postOptions('?shafts=0&mist=0')));
});
test('cloud shadows on open grassland: a map may let darker ground take the shadow; a map that does not ask keeps its program',()=>{
  const plainSmooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
  // The rule as it was: nothing below .08, all from .65 up. The text of the program carries the same two numbers.
  assert.deepEqual(CLOUD_TAKE,{low:.08,high:.65});assert(Object.isFrozen(CLOUD_TAKE));
  assert.equal(CLOUD_GLSL.split('smoothstep(.08,.65,lum)').length,2,'the rule stands once in the cloud text');
  for(const lum of [0,.05,.08,.2,.4,.65,1]){assert.equal(cloudTake(lum),plainSmooth(.08,.65,lum));assert.equal(cloudTake(lum,1),cloudTake(lum));}
  // Sunlit grass (about .2) takes a ninth as it is: the shadows show on roofs and bare earth only. At 3 it takes nearly all.
  assert(cloudTake(.2)>.09&&cloudTake(.2)<.14,`grass as it is ${cloudTake(.2)}`);assert(cloudTake(.2,3)>.95,`grass at 3 ${cloudTake(.2,3)}`);
  assert(cloudTake(.2,2)>.45&&cloudTake(.2,2)<.6,`grass at 2 ${cloudTake(.2,2)}`);
  // A dark wood (.05) takes none as it is and little at 3; what is nearly black (.02) takes none at any allowed value.
  assert.equal(cloudTake(.05),0);assert(cloudTake(.05,3)>0&&cloudTake(.05,3)<.06,`wood at 3 ${cloudTake(.05,3)}`);
  for(const take of [1,1.5,2,3,AIR.cloudTakeMax]){assert.equal(cloudTake(.02,take),0,`black at ${take}`);
    for(const lum of [.05,.1,.2,.4])assert(cloudTake(lum,take)>=cloudTake(lum,1),'a larger value never takes less');}
  assert.equal(AIR.cloudTakeMax,4);assert(CLOUD_TAKE.low/AIR.cloudTakeMax>=.02,'the darkest ground that may take a shadow');
  // The program: no value, 1, or no shadows at all leave the text as it was, byte for byte.
  const text=options=>{const r=stub(),p=createKamakuraPost({renderer:r,terrain,search:'?debug=1&mist=0&shafts=0',sunDir:sun(),params:{fogDensity:.0004},...options});
    p.render(new THREE.Scene(),camera());const m=r.draws.at(-1).material,out={shader:m.fragmentShader,uniforms:Object.keys(m.uniforms).sort().join()};p.dispose();return out;};
  const none=text({}),one=text({cloudTake:1}),three=text({cloudTake:3});
  assert.equal(one.shader,none.shader);assert.equal(one.uniforms,none.uniforms);assert(none.shader.includes('*smoothstep(.08,.65,lum);'));
  // A map that asks: the two numbers divided, in that one place, and nothing else in the text or the uniforms.
  assert(three.shader.includes('*smoothstep(0.0267,0.2167,lum);'));assert(!three.shader.includes('smoothstep(.08,.65,lum)'));
  assert.equal(three.shader.replace('smoothstep(0.0267,0.2167,lum)','smoothstep(.08,.65,lum)'),none.shader);assert.equal(three.uniforms,none.uniforms);
  assert(text({cloudTake:AIR.cloudTakeMax}).shader.includes('*smoothstep(0.0200,0.1625,lum);'));assert(text({cloudTake:1.5}).shader.includes('*smoothstep(0.0533,0.4333,lum);'));
  // Beside a map's own shadows (band, scale and fade): both changes, each in its own place.
  const own=text({mapCloud:{shade:2,fine:4,cover:1.5,edge:2}}),both=text({mapCloud:{shade:2,fine:4,cover:1.5,edge:2},cloudTake:3});
  assert.equal(both.shader.replace('smoothstep(0.0267,0.2167,lum)','smoothstep(.08,.65,lum)'),own.shader);assert.equal(both.uniforms,own.uniforms);assert.notEqual(own.shader,none.shader);
  // Shadows cleared (by the map's strength 0 or by `&cloud=0`): the value is not read into the text.
  assert.equal(text({mapCloud:{shade:0,fine:1,cover:1,edge:1},cloudTake:3}).shader,text({mapCloud:{shade:0,fine:1,cover:1,edge:1}}).shader);
  const off=options=>{const r=stub(),p=createKamakuraPost({renderer:r,terrain,search:'?debug=1&mist=0&shafts=0&cloud=0',sunDir:sun(),...options});p.render(new THREE.Scene(),camera());const out=r.draws.at(-1).material.fragmentShader;p.dispose();return out;};
  assert.equal(off({cloudTake:3}),off({}));assert(!off({cloudTake:3}).includes('kzCloudAmount'));
  // The text function itself: the option alone decides, and a text without the rule is refused.
  const old=postOptions('?shafts=0&mist=0&cloudhigh=0'),plain=lightFinalShader(POST_SHADERS.final,old);
  for(const cloudtake of [undefined,0,1,.5])assert.equal(lightFinalShader(POST_SHADERS.final,{...old,cloudtake}),plain);
  assert.equal(lightFinalShader(POST_SHADERS.final,{...old,cloudtake:2}).replace('smoothstep(0.0400,0.3250,lum)','smoothstep(.08,.65,lum)'),plain);
});
test('a map band reaches the final pass and the field; mistband=0 and a map without a band keep the old program',()=>{
  const base='?debug=1&shafts=0&cloud=0';
  const make=(meta,search=base)=>{
    const r=stub(),p=createKamakuraPost({renderer:r,terrain:{...terrain,meta},search,sunDir:sun(),params:KAMAKURA_TIMES.golden,now:()=>0});
    const c=camera(),w=new THREE.Scene();c.position.set(0,800,1000);p.render(w,c);
    const shader=r.draws.at(-1).material.fragmentShader;p.dispose();return shader;
  };
  const old=make(undefined),gain=make({mist:{gain:1.3}}),band=make({mist:{gain:1.3,band:1}});
  assert.equal(make({}),old);assert.notEqual(gain,old);assert.notEqual(band,gain);
  assert(band.includes('kzMistFloor(p.xz)'));assert(!gain.includes('kzMistFloor'));assert(!old.includes('kzMistFloor'));
  assert.equal(make({mist:{gain:1.3,band:1}},base+'&mistband=0'),gain);
  assert.equal(make(undefined,base+'&mistband=1'),make({mist:{band:1}}));
  assert.equal(hash(make({mist:{gain:1.3,band:0}})),hash(gain));
});
test('the dusk air rewrites the tall mist and leaves the band line as written, whatever the band share',()=>{
  // The dusk air replaces five numbers of the mist text by their value. A band share of 0.35 makes the band's strength 0.28,
  // the warm share's number: written like the others it would be rewritten to the dusk value.
  const dusk='?time=dusk',number=v=>v.toFixed(6),count=(text,part)=>text.split(part).length-1;
  assert.notEqual(duskMistShader(MIST_GLSL,dusk),MIST_GLSL);assert.equal(duskMistShader(MIST_GLSL,'?time=golden'),MIST_GLSL);
  for(const band of [MIST.warmBase/MIST.bandCap,.5,1]){
    const written=mistShader({band}),line=written.match(/\n  amount=max\(amount,[^\n]+/)[0],rewritten=duskMistShader(written,dusk);
    assert(line.includes('kzMistFloor(p.xz)'));assert(rewritten.includes(line),'band line changed at share '+band);
    for(const [from,to] of [[MIST.near,DUSK_AIR.mistNearM],[MIST.full,DUSK_AIR.mistFullM],[MIST.warmBase,DUSK_AIR.mistWarmBase]]){
      assert.equal(count(written,number(from)),count(MIST_GLSL,number(from)));assert.equal(count(rewritten,number(to)),count(duskMistShader(MIST_GLSL,dusk),number(to)));
    }
  }
});
