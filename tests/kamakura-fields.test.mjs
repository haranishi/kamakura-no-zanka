import test from 'node:test';
import assert from 'node:assert/strict';
import { createFieldMap, createFieldCell, stepFieldCell, fieldOptions, fieldMapDensity, fieldMapConfig, FIELD_MAP_DENSITY, FIELD_SHRUBS_AT, FIELD_KINDS, FIELD_NAMES, FIELD_DENSITIES, FIELD_REED_RULES, FIELD_SHRUB_RULES, FIELDS, fieldLodScale } from '../dist/valley/kamakura-fields.js';
import { buildColliders } from '../dist/valley/collision.js';
import { createShoreField } from '../dist/valley/kamakura-shore.js';

const habitat=(weights={})=>({at(x,z,out){Object.assign(out,{meadow:1,forest:0,sand:0,town:0,bare:0,temple:0},weights);return out;}});
const world=(weights={},extra={})=>({terrain:{heightAt:()=>0,riverDistanceAt:()=>100,seaDistanceAt:()=>40,...extra.terrain},habitat:habitat(weights),...extra});
const finish=(map,cx,cz,options)=>{const j=createFieldCell(map,cx,cz,options);while(!j.done)stepFieldCell(map,j);return j.records;};
function findField(map,kind) {for(let x=-400;x<400;x+=10)for(let z=-400;z<400;z+=10){const f=map.fieldAt(x,z);if(f.strength>.99&&(!kind||f.kind===kind))return {x,z};}assert.fail('synthetic field not found');}

test('flags clamp density and preserve an integer seed, including zero',()=>{
  assert.equal(fieldOptions('?fields=0').enabled,false);assert.equal(fieldOptions('?fields=0.0').enabled,false);
  assert.equal(fieldOptions('?fields=9').density,3);assert.equal(fieldOptions('?fields=-4').density,.25);
  assert.equal(fieldOptions('?fields=bad').density,1);assert.equal(fieldOptions('?fieldseed=0').seed,0);
  assert.equal(fieldOptions('?fieldseed=1.5').seed,FIELDS.seed);
});

test('seeded colonies cover 12–30% of uniform meadow and have coherent interiors and >40m spans',t=>{
  const a=createFieldMap(world()),b=createFieldMap({...world(),seed:17});let n=0,total=0,different=0,full=0;
  for(let x=-1500;x<1500;x+=5)for(let z=-1500;z<1500;z+=5) {
    const f=a.fieldAt(x,z),again=a.fieldAt(x,z),other=b.fieldAt(x,z);assert.equal(f.kind,again.kind);assert.equal(f.strength,again.strength);
    assert(f.strength>=0&&f.strength<=1);total++;if(f.strength>0)n++;if(f.strength===1)full++;if(f.strength!==other.strength)different++;
  }
  const share=n/total;assert(share>=.12&&share<=.30);assert(different>total*.1);assert(full>n*.5);
  let span=0,run=0;for(let x=-600;x<600;x++){if(a.fieldAt(x,0).strength>0)run++;else {span=Math.max(span,run);run=0;}}
  assert(span>=40);t.diagnostic(JSON.stringify({coverage:share,interiorFraction:full/n,longestCrossSection:span}));
});

test('one meadow species per 300m region; habitat selects coast and forest-edge species',()=>{
  const map=createFieldMap(world()),regions=new Map();
  for(let x=-900;x<900;x+=10)for(let z=-900;z<900;z+=10) {
    const f=map.fieldAt(x,z);if(!f.kind)continue;const key=`${Math.floor(x/300)},${Math.floor(z/300)}`;
    if(regions.has(key))assert.equal(f.kind,regions.get(key));else regions.set(key,f.kind);
    assert.notEqual(f.kind,'hamahirugao');
  }
  const beach=createFieldMap(world({meadow:0,sand:1})),edge=createFieldMap(world({meadow:.5,forest:.5}));
  assert.equal(beach.fieldAt(...Object.values(findField(beach))).kind,'hamahirugao');
  assert.equal(edge.fieldAt(...Object.values(findField(edge))).kind,'yamayuri');
  for(const distance of [0,11,81]) {
    const m=createFieldMap(world({meadow:0,sand:1},{terrain:{seaDistanceAt:()=>distance}}));
    assert.equal(m.fieldAt(0,0).strength,0);
  }
  const riverside=createFieldMap(world({}, {terrain:{riverDistanceAt:()=>20}}));
  for(let x=-200;x<200;x+=10)for(let z=-200;z<200;z+=10)assert.notEqual(riverside.fieldAt(x,z).kind,'susuki');
});

test('houses and rotated facilities, paths, water/banks, slopes, town and temple bare ground exclude every root',()=>{
  const base=createFieldMap(world()),p=findField(base),at=(m)=>m.fieldAt(p.x,p.z).strength;
  assert.equal(at(createFieldMap(world({town:.51}))),0);
  assert.equal(at(createFieldMap(world({bare:.6,temple:.8}))),0);
  for(const terrain of [{waterAt:()=>.1},{riverDistanceAt:()=>2},{slopeAt:()=>31}])assert.equal(at(createFieldMap(world({}, {terrain}))),0);
  const col=buildColliders({bounds:{minX:-1000,maxX:1000,minZ:-1000,maxZ:1000},extraBoxes:[{x:p.x,z:p.z,w:8,d:6,rotY:.7}]});
  const boxed=createFieldMap(world({}, {colliders:col}));assert.equal(at(boxed),0);
  const paths={test:{xyz_m:[[p.x-50,-p.z,0],[p.x+50,-p.z,0]]}},road=createFieldMap(world({}, {data:{patches:{paths}}}));
  assert.equal(at(road),0);assert.equal(road.fieldAt(p.x,p.z+3).strength,0);assert(road.fieldAt(p.x,p.z+4).strength>0);
  const roots=finish(road,Math.floor(p.x/10),Math.floor(p.z/10));assert(roots.every(r=>Math.abs(r.z-p.z)>3));
});

test('cells are deterministic, half-open, have no duplicated boundary roots, and density follows strength',t=>{
  const m={mayIntersect:()=>true,fieldAt(x,z,out){out.kind='kikyo';out.strength=1;return out;}};
  const full=finish(m,0,0),half=finish({...m,fieldAt(x,z,out){out.kind='kikyo';out.strength=.5;return out;}},0,0),double=finish(m,0,0,{density:2});
  assert.deepEqual(full,finish(m,0,0));assert(half.length/full.length>.43&&half.length/full.length<.57);
  assert(double.length/full.length>1.85&&double.length/full.length<2.15);
  const all=[...full,...finish(m,-1,0),...finish(m,1,0)],unique=new Set(all.map(r=>`${r.x},${r.z}`));assert.equal(unique.size,all.length);
  assert(full.every(r=>r.x>=0&&r.x<10&&r.z>=0&&r.z<10&&r.scale>=.75&&r.scale<=1.25));
  const positions=new Set(full.map(r=>`${r.x},${r.z}`));assert(half.every(r=>positions.has(`${r.x},${r.z}`)));
  const forbidden=createFieldMap(world({town:1}));assert.equal(finish(forbidden,0,0).length,0);
  t.diagnostic(JSON.stringify({full:full.length,half:half.length,double:double.length}));
});

test('outer ring fades continuously and padded cell test misses no field',()=>{
  for(const radius of [FIELDS.radius,FIELDS.lightRadius]) {
    assert.equal(fieldLodScale(radius-10,radius),1);assert.equal(fieldLodScale(radius,radius),0);assert.equal(fieldLodScale(radius-5,radius),.5);
    let prior=1;for(let d=0;d<radius+10;d+=.125){const v=fieldLodScale(d,radius);assert(v>=0&&v<=prior);prior=v;}
  }
  const map=createFieldMap(world());
  for(let x=-300;x<300;x+=2)for(let z=-300;z<300;z+=2)if(map.fieldAt(x,z).strength>0)assert(map.mayIntersect(Math.floor(x/10),Math.floor(z/10)));
});

test('all species scale with the clump density table, strength and requested density',t=>{
  const counts=[];
  for(let kind=0;kind<FIELD_KINDS.length;kind++)for(const strength of [.5,1])for(const density of [.6,1,2]) {
    const map={mayIntersect:()=>true,fieldAt(x,z,out){out.kind=FIELD_KINDS[kind];out.strength=strength;return out;}};
    const span=FIELD_DENSITIES[kind]<.1?20:5;
    let count=0;
    for(let cx=-span;cx<span;cx++)for(let cz=-span;cz<span;cz++)count+=finish(map,cx,cz,{density}).length;
    const expected=(span*2)**2*FIELDS.cell**2*FIELD_DENSITIES[kind]*strength*density;
    assert(Math.abs(count/expected-1)<.07,`${FIELD_KINDS[kind]}: ${count}/${expected}`);
    counts.push({kind:FIELD_KINDS[kind],strength,density,count});
  }
  t.diagnostic(JSON.stringify(counts));
});

test('fields: a map may set its own wild-flower density, reeds and shrubs; the address wins; bad values are rejected',()=>{
  assert.equal(fieldMapDensity(undefined),1);assert.equal(fieldMapDensity({}),1);assert.equal(fieldMapDensity({fields:{density:.4}}),.4);
  assert.equal(fieldMapDensity({fields:{density:.4}},'?fields=2'),1);assert.equal(fieldMapDensity({fields:{density:.4}},'?fields='),.4);
  assert.equal(fieldMapDensity({fields:{density:FIELD_MAP_DENSITY.min}}),FIELD_MAP_DENSITY.min);assert.equal(fieldMapDensity({fields:{density:FIELD_MAP_DENSITY.max}}),FIELD_MAP_DENSITY.max);
  assert.deepEqual(fieldMapConfig(undefined),{density:1,reeds:false,shrubs:false});
  assert.deepEqual(fieldMapConfig({fields:{reeds:true}}),{density:1,reeds:true,shrubs:false});
  assert.deepEqual(fieldMapConfig({fields:{shrubs:true}}),{density:1,reeds:false,shrubs:true});
  assert.deepEqual(fieldMapConfig({fields:{reeds:true,shrubs:true,density:.5}}),{density:.5,reeds:true,shrubs:true});
  assert.equal(fieldMapDensity({fields:{reeds:true}}),1);
  assert.equal(FIELD_KINDS[5],'yoshi');assert.equal(FIELD_KINDS[6],'utsugi');
  assert.equal(FIELD_NAMES[5],'ヨシ');assert.equal(FIELD_NAMES[6],'ウツギ');
  for(const bad of [null,[],{},{density:0},{density:4},{density:'1'},{density:NaN},{density:.5,other:1},{reeds:'yes'},{reeds:1},{shrubs:0},{shrubs:null},{reeds:true,unknown:false}]) {
    assert.throws(()=>fieldMapDensity({fields:bad}),RangeError);
    assert.throws(()=>fieldMapConfig({fields:bad}),RangeError);
  }
});

test('reeds (yoshi): opt-in via reeds flag, patchy along rivers/shores, fades with distance, allows gravel class 6 only for reeds',()=>{
  // Helper: constant surface class grid (0 sand, 1 mud, 2 grass, 3 forest, 4 soil, 5 rock, 6 gravel, 7 paddy).
  const surfaceData=cls=>({meta:{grid:{width:4,height:4,cell_m:500},surface:{file:'surface_u8.bin'}},surface:new Uint8Array(16).fill(cls)});
  // River bank running along z = 0 (riverDistanceAt(x,z) = |z|)
  const bankWorld=(cls,extra={})=>world({meadow:1,forest:0},{
    terrain:{heightAt:()=>1,waterAt:()=>0,slopeAt:()=>5,riverDistanceAt:(_x,z)=>Math.abs(z),seaDistanceAt:()=>200,...extra.terrain},
    data:{...surfaceData(cls),...extra.data},
    reeds:true,
    ...extra.opts,
  });

  // Disabled without reeds:true; gravel (class 6) still refused for other kinds.
  const off=createFieldMap(bankWorld(2,{opts:{reeds:false}}));
  for(let x=-200;x<=200;x+=5)assert.notEqual(off.fieldAt(x,2).kind,'yoshi');
  const gravelOff=createFieldMap(world({meadow:1},{data:surfaceData(6)}));
  for(let x=-200;x<=200;x+=10)for(let z=-200;z<=200;z+=10)assert.equal(gravelOff.fieldAt(x,z).strength,0,'class 6 refused for wildflowers');

  // With reeds:true, patchy colonies appear along banks on sand(0), mud(1), grass(2), gravel(6).
  for(const cls of [0,1,2,6]) {
    const m=createFieldMap(bankWorld(cls));
    let hits=0,misses=0;
    for(let x=-300;x<=300;x+=4) {
      const f=m.fieldAt(x,1);
      if(f.kind==='yoshi'&&f.strength>0)hits++;else misses++;
    }
    assert(hits>0&&misses>0,`surface class ${cls} should form patchy reed colonies (${hits} hits, ${misses} misses)`);
  }
  // Rock (class 5) and paddy (class 7) never get reeds.
  for(const cls of [5,7]) {
    const blocked=createFieldMap(bankWorld(cls));
    for(let x=-300;x<=300;x+=4)assert.notEqual(blocked.fieldAt(x,1).kind,'yoshi');
  }

  // Strongest at water's edge, fading out with distance, zero past 9 m from river (when far from shore).
  const riverMap=createFieldMap(bankWorld(2));
  let sampleX=null;
  for(let x=-300;x<=300;x+=3){if(riverMap.fieldAt(x,0.5).kind==='yoshi'&&riverMap.fieldAt(x,0.5).strength>0.5){sampleX=x;break;}}
  assert(sampleX!==null,'found active reed colony on riverbank');
  const sEdge=riverMap.fieldAt(sampleX,0.5).strength;
  const sMid=riverMap.fieldAt(sampleX,5).strength;
  const sFar=riverMap.fieldAt(sampleX,FIELD_REED_RULES.riverReachM+1);
  assert(sEdge>sMid&&sMid>0,`edge ${sEdge} > mid ${sMid} > 0`);
  assert.notEqual(sFar.kind,'yoshi');

  // Shore reach: within 14 m of shoreline (when river is far).
  const shoreMap=createFieldMap(bankWorld(1,{terrain:{riverDistanceAt:()=>200,seaDistanceAt:(_x,z)=>Math.abs(z)}}));
  let shoreHits=0;
  for(let x=-300;x<=300;x+=4){
    if(shoreMap.fieldAt(x,12).kind==='yoshi')shoreHits++;
    assert.notEqual(shoreMap.fieldAt(x,FIELD_REED_RULES.shoreReachM+1).kind,'yoshi');
  }
  assert(shoreHits>0,'reeds grow up to 14 m from shore');

  // Shallow water/mud <= 0.15 m allowed; open water > 0.15 m, slope > 20 deg, roads and paddies refused.
  const shallow=createFieldMap(bankWorld(1,{terrain:{waterAt:()=>0.12}}));
  assert.equal(shallow.fieldAt(sampleX,0.5).kind,'yoshi');
  assert.notEqual(createFieldMap(bankWorld(1,{terrain:{waterAt:()=>0.20}})).fieldAt(sampleX,0.5).kind,'yoshi');
  assert.notEqual(createFieldMap(bankWorld(2,{terrain:{slopeAt:()=>21}})).fieldAt(sampleX,0.5).kind,'yoshi');
  const paths={r:{xyz_m:[[-500,0,0],[500,0,0]]}};
  assert.notEqual(createFieldMap(bankWorld(2,{data:{...surfaceData(2),patches:{paths}}})).fieldAt(sampleX,0.5).kind,'yoshi');
});

test('reeds on a lake shore stand along the water wherever the waterline falls in the terrain\'s 16 m shore grid',()=>{
  const surfaceData={meta:{grid:{width:4,height:4,cell_m:500},surface:{file:'surface_u8.bin'}},surface:new Uint8Array(16).fill(2)};
  // A lake south of z = shore on a 400 m map. The terrain's own shore distance is the real 16 m field, whose rows stand at
  // z = ..., -8, 8, ...: the five waterlines below cross one of its cells from end to end.
  const lake=(shore,counts)=>{
    const terrain={bounds:{minX:-200,maxX:200,minZ:-200,maxZ:200},heightAt:()=>1,slopeAt:()=>5,riverDistanceAt:()=>200,
      waterAt:(_x,z)=>z<shore?.5:0,isSea:(_x,z)=>{if(counts)counts.isSea++;return z<shore;}};
    terrain.seaDistanceAt=createShoreField(terrain).seaDistanceAt;
    return terrain;
  };
  const rows=(map,z)=>{const out=[];for(let x=-190;x<=190;x+=2){const f=map.fieldAt(x,z);out.push(f.kind==='yoshi'?f.strength:0);}return out;};
  let coarseMisses=0;
  for(const shore of [-7,-3,1,5,7.5]) {
    const real=createFieldMap(world({meadow:1,forest:0},{terrain:lake(shore),data:surfaceData,reeds:true}));
    // The same lake with the exact distance to the waterline (no bounds: the rule reads the terrain's distance as it is).
    const exact=createFieldMap(world({meadow:1,forest:0},{terrain:{heightAt:()=>1,slopeAt:()=>5,riverDistanceAt:()=>200,
      waterAt:(_x,z)=>z<shore?.5:0,seaDistanceAt:(_x,z)=>Math.max(0,z-shore)},data:surfaceData,reeds:true}));
    for(const inland of [2,6,9.5]) {
      const got=rows(real,shore+inland),want=rows(exact,shore+inland);
      assert(want.some(v=>v>0),`reeds stand ${inland} m from the water (shore ${shore})`);
      assert.deepEqual(got.map(v=>v>0),want.map(v=>v>0),`the same places hold reeds ${inland} m from the water (shore ${shore})`);
      // The 4 m grid reads the water up to one of its cells too far, never too near: the stand is a little thinner, never missing.
      for(let i=0;i<got.length;i++)assert(got[i]<=want[i]+1e-9,`no stronger than the exact rule (shore ${shore}, ${inland} m)`);
      if(inland===2)for(let i=0;i<got.length;i++)assert(got[i]>=want[i]*.7,`at least 0.7 of the exact strength by the water (shore ${shore})`);
    }
    assert(rows(real,shore+FIELD_REED_RULES.shoreReachM+1).every(v=>v===0),`no reeds past the reach (shore ${shore})`);
    assert(rows(real,shore-1).every(v=>v===0),`no reeds in the open water (shore ${shore})`);
    // What the terrain's own 16 m distance would have given: nothing at all where the waterline lies late in its cell.
    const t=lake(shore);if(rows({fieldAt:(x,z)=>({kind:t.seaDistanceAt(x,z)<=FIELD_REED_RULES.shoreReachM?'yoshi':null,strength:1})},shore+2).every(v=>v===0))coarseMisses++;
  }
  assert(coarseMisses>=1,'the fixture really has waterlines the 16 m grid misses');

  // The table is the reeds' own: 4 m cells on a map of this size, none at all on a map that asks for no reeds, and a coarser
  // grid rather than a bigger table on a very large map.
  const size={bounds:{minX:-600,maxX:600,minZ:-785,maxZ:785}};
  const on={isSea:0};createFieldMap(world({},{terrain:{...lake(0,on),...size},data:surfaceData,reeds:true}));
  const made=on.isSea;
  const off={isSea:0};createFieldMap(world({},{terrain:{...lake(0,off),...size},data:surfaceData,reeds:false}));
  assert.equal(made-off.isSea,(1200/FIELD_REED_RULES.shoreCellM+1)*(Math.ceil(1570/FIELD_REED_RULES.shoreCellM)+1),'one reading per 4 m node');
  assert.equal(FIELD_REED_RULES.shoreCellM,4);
  const huge={isSea:0},hugeTerrain={heightAt:()=>1,riverDistanceAt:()=>200,seaDistanceAt:()=>Infinity,isSea:()=>{huge.isSea++;return false;},
    bounds:{minX:-1e6,maxX:1e6,minZ:-1e6,maxZ:1e6}};
  createFieldMap(world({},{terrain:hugeTerrain,data:surfaceData,reeds:true}));
  assert(huge.isSea>0&&huge.isSea<=FIELD_REED_RULES.shoreMaxNodes*1.01,`a very large map keeps the table under its cap (${huge.isSea})`);
});

test('shrubs (utsugi): opt-in via shrubs flag, scattered at forest edge and 2..7 m road verges outside towns',()=>{
  const surfaceData=cls=>({meta:{grid:{width:4,height:4,cell_m:500},surface:{file:'surface_u8.bin'}},surface:new Uint8Array(16).fill(cls)});
  // Disabled without shrubs:true.
  const off=createFieldMap(world({meadow:.6,forest:.4}));
  for(let x=-300;x<=300;x+=10)assert.notEqual(off.fieldAt(x,0).kind,'utsugi');

  // Forest edge (forest 0.15..0.6): scattered patchy utsugi.
  const edge=createFieldMap({...world({meadow:.6,forest:.35},{terrain:{slopeAt:()=>8},data:surfaceData(2)}),shrubs:true});
  let hits=0,misses=0,cellsCount=0;
  for(let x=-300;x<=300;x+=10)for(let z=-300;z<=300;z+=10) {
    const f=edge.fieldAt(x,z);
    if(f.kind==='utsugi'&&f.strength>0)hits++;else misses++;
  }
  assert(hits>0&&misses>0,`forest-edge shrubs should be patchy (${hits}/${hits+misses})`);
  for(let cx=-5;cx<5;cx++)for(let cz=-5;cz<5;cz++)cellsCount+=finish(edge,cx,cz).filter(r=>r.kind===6).length;
  // Average density over 10,000 m^2 patchy forest edge should be non-zero and far sparser than meadow flowers.
  assert(cellsCount>5&&cellsCount<300,`shrub count over 1 ha: ${cellsCount}`);

  // Deep forest (> 0.6) and pure open meadow (forest 0, far from road) get no utsugi.
  const deep=createFieldMap({...world({meadow:.2,forest:.75},{terrain:{slopeAt:()=>8}}),shrubs:true});
  const open=createFieldMap({...world({meadow:1,forest:0},{terrain:{slopeAt:()=>8}}),shrubs:true});
  for(let x=-200;x<=200;x+=10){
    assert.notEqual(deep.fieldAt(x,0).kind,'utsugi');
    assert.notEqual(open.fieldAt(x,0).kind,'utsugi');
  }

  // Road verge: 2..7 m from centreline outside towns gets utsugi; on road (< 2 m), beyond 7 m, or inside town gets none.
  const paths={lane:{width_m:3,xyz_m:[[-400,0,0],[400,0,0]]}};
  const verge=createFieldMap({...world({meadow:1,forest:0,town:0},{terrain:{slopeAt:()=>5},data:{...surfaceData(2),patches:{paths}}}),shrubs:true});
  let vergeHits=0;
  for(let x=-300;x<=300;x+=5) {
    assert.notEqual(verge.fieldAt(x,0).kind,'utsugi','never on road');
    assert.notEqual(verge.fieldAt(x,1.5).kind,'utsugi','never inside 2 m road strip');
    assert.notEqual(verge.fieldAt(x,8.5).kind,'utsugi','never beyond 7 m road verge in open meadow');
    if(verge.fieldAt(x,4.5).kind==='utsugi')vergeHits++;
  }
  assert(vergeHits>0,'shrubs grow in 2..7 m road verges outside towns');

  // Exclusions: town (> 0.5), soil yard (class 4), rock (class 5), paddy (class 7), water, slope > 30 deg.
  const townVerge=createFieldMap({...world({meadow:.4,forest:.3,town:.51},{terrain:{slopeAt:()=>5},data:{...surfaceData(2),patches:{paths}}}),shrubs:true});
  const soilEdge=createFieldMap({...world({meadow:.6,forest:.35},{terrain:{slopeAt:()=>5},data:surfaceData(4)}),shrubs:true});
  const rockEdge=createFieldMap({...world({meadow:.6,forest:.35},{terrain:{slopeAt:()=>5},data:surfaceData(5)}),shrubs:true});
  const paddyEdge=createFieldMap({...world({meadow:.6,forest:.35},{terrain:{slopeAt:()=>5},data:surfaceData(7)}),shrubs:true});
  const wetEdge=createFieldMap({...world({meadow:.6,forest:.35},{terrain:{slopeAt:()=>5,waterAt:()=>0.05}}),shrubs:true});
  const steepEdge=createFieldMap({...world({meadow:.6,forest:.35},{terrain:{slopeAt:()=>31}}),shrubs:true});
  for(let x=-150;x<=150;x+=10) {
    assert.notEqual(townVerge.fieldAt(x,4.5).kind,'utsugi');
    assert.notEqual(soilEdge.fieldAt(x,0).kind,'utsugi');
    assert.notEqual(rockEdge.fieldAt(x,0).kind,'utsugi');
    assert.notEqual(paddyEdge.fieldAt(x,0).kind,'utsugi');
    assert.notEqual(wetEdge.fieldAt(x,0).kind,'utsugi');
    assert.notEqual(steepEdge.fieldAt(x,0).kind,'utsugi');
  }
  assert.equal(FIELD_SHRUB_RULES.roadMinM,2);assert.equal(FIELD_SHRUB_RULES.roadMaxM,7);
});

test('bamboo clumps exclude fields inside clump radius; non-bamboo trees do not alter field map',()=>{
  const base=createFieldMap(world());
  const p=findField(base);
  const withBamboo=createFieldMap(world({},{data:{veg:[{id:0,x:p.x,z:p.z,height:11,crown:2.2,sourceSpecies:5}]}}));
  assert.equal(withBamboo.fieldAt(p.x,p.z).strength,0);
  assert.equal(withBamboo.fieldAt(p.x+1.8,p.z).strength,0);
  assert(withBamboo.fieldAt(p.x+3.0,p.z).strength>0);
  const withCedar=createFieldMap(world({},{data:{veg:[{id:0,x:p.x,z:p.z,height:16,crown:2.2,sourceSpecies:2}]}}));
  assert.equal(withCedar.fieldAt(p.x,p.z).strength,base.fieldAt(p.x,p.z).strength);
});


test('reeds and shrubs exclusions: bamboo, facility boxes, reed sea-depth & town, shrub isSea & 2 m river margin, and mayIntersect',()=>{
  const surfaceData=cls=>({meta:{grid:{width:4,height:4,cell_m:500},surface:{file:'surface_u8.bin'}},surface:new Uint8Array(16).fill(cls)});
  const reedBase=(extra={})=>world({meadow:0,forest:0,sand:0},{
    terrain:{heightAt:()=>1,waterAt:()=>0,slopeAt:()=>5,riverDistanceAt:(_x,z)=>Math.abs(z),seaDistanceAt:()=>200,isSea:()=>false,...extra.terrain},
    data:{...surfaceData(2),...extra.data},
    reeds:true,
    ...extra.opts,
  });
  // Find an active reed point (rx, 1) where base flowers cannot grow (meadow=0, sand=0).
  const rMap=createFieldMap(reedBase());
  let rx=null;
  for(let x=-300;x<=300;x+=3){if(rMap.fieldAt(x,1).kind==='yoshi'&&rMap.fieldAt(x,1).strength>0.3){rx=x;break;}}
  assert(rx!==null,'found active reed spot');

  // Reed inBamboo (C12) and &bamboo=0 / &layers=0 bypass (Fix 9).
  const reedVeg=[{id:0,x:rx,z:1,height:11,crown:2.0,sourceSpecies:5}];
  assert.notEqual(createFieldMap(reedBase({data:{...surfaceData(2),veg:reedVeg}})).fieldAt(rx,1).kind,'yoshi','inBamboo excludes reeds');
  assert.equal(createFieldMap(reedBase({data:{...surfaceData(2),veg:reedVeg}})).fieldAt(rx+3.0,1).kind,'yoshi','reeds survive outside clump radius');
  assert.equal(createFieldMap(reedBase({data:{...surfaceData(2),veg:reedVeg},opts:{search:'?bamboo=0'}})).fieldAt(rx,1).kind,'yoshi','&bamboo=0 lets reeds grow inside clump');
  assert.equal(createFieldMap(reedBase({data:{...surfaceData(2),veg:reedVeg},opts:{search:'?layers=0'}})).fieldAt(rx,1).kind,'yoshi','&layers=0 lets reeds grow inside clump');

  // Reed inBox (C14).
  const reedCol=buildColliders({bounds:{minX:-1000,maxX:1000,minZ:-1000,maxZ:1000},extraBoxes:[{x:rx,z:1,w:4,d:4,rotY:0}]});
  assert.notEqual(createFieldMap(reedBase({opts:{colliders:reedCol}})).fieldAt(rx,1).kind,'yoshi','inBox excludes reeds');

  // Reed sea-depth rule (C16): waterAt=0 so only isSea + heightAt < -maxWaterDepthM blocks it.
  assert.notEqual(createFieldMap(reedBase({terrain:{waterAt:()=>0,isSea:()=>true,heightAt:()=>-0.25}})).fieldAt(rx,1).kind,'yoshi','reed rejects deep sea');
  assert.equal(createFieldMap(reedBase({terrain:{waterAt:()=>0,isSea:()=>true,heightAt:()=>-0.10}})).fieldAt(rx,1).kind,'yoshi','reed allows shallow sea edge <= 0.15 m');

  // Reed town rule (C19).
  const townReed=createFieldMap({...reedBase(),habitat:habitat({meadow:0,forest:0,sand:0,town:.51})});
  assert.notEqual(townReed.fieldAt(rx,1).kind,'yoshi','reed rejects town > 0.5');

  // Find an active shrub point (sx, sz) where base flowers cannot grow (meadow=0, forest=0.35).
  const shrubBase=(extra={})=>world({meadow:0,forest:.35,sand:0},{
    terrain:{heightAt:()=>5,waterAt:()=>0,slopeAt:()=>8,riverDistanceAt:()=>50,seaDistanceAt:()=>200,isSea:()=>false,...extra.terrain},
    data:{...surfaceData(2),...extra.data},
    shrubs:true,
    ...extra.opts,
  });
  const sMap=createFieldMap(shrubBase());
  let sp=null;
  for(let x=-300;x<=300&&!sp;x+=10)for(let z=-300;z<=300&&!sp;z+=10){
    if(sMap.fieldAt(x,z).kind==='utsugi'&&sMap.fieldAt(x,z).strength>0.3)sp={x,z};
  }
  assert(sp!==null,'found active shrub spot');

  // Shrub inBamboo (C13) and &bamboo=0 / &layers=0 bypass (Fix 9).
  const shrubVeg=[{id:0,x:sp.x,z:sp.z,height:11,crown:2.0,sourceSpecies:5}];
  assert.notEqual(createFieldMap(shrubBase({data:{...surfaceData(2),veg:shrubVeg}})).fieldAt(sp.x,sp.z).kind,'utsugi','inBamboo excludes shrubs');
  assert.equal(createFieldMap(shrubBase({data:{...surfaceData(2),veg:shrubVeg},opts:{search:'?bamboo=0'}})).fieldAt(sp.x,sp.z).kind,'utsugi','&bamboo=0 lets shrubs grow inside clump');
  assert.equal(createFieldMap(shrubBase({data:{...surfaceData(2),veg:shrubVeg},opts:{search:'?layers=0'}})).fieldAt(sp.x,sp.z).kind,'utsugi','&layers=0 lets shrubs grow inside clump');

  // Shrub inBox (C15).
  const shrubCol=buildColliders({bounds:{minX:-1000,maxX:1000,minZ:-1000,maxZ:1000},extraBoxes:[{x:sp.x,z:sp.z,w:4,d:4,rotY:0}]});
  assert.notEqual(createFieldMap(shrubBase({opts:{colliders:shrubCol}})).fieldAt(sp.x,sp.z).kind,'utsugi','inBox excludes shrubs');

  // Shrub isSea rule (C17): waterAt=0 so only isSea blocks it.
  assert.notEqual(createFieldMap(shrubBase({terrain:{waterAt:()=>0,isSea:()=>true}})).fieldAt(sp.x,sp.z).kind,'utsugi','shrub rejects sea');

  // Shrub "2 m from a river" rule (C18).
  assert.notEqual(createFieldMap(shrubBase({terrain:{waterAt:()=>0,riverDistanceAt:()=>1.5}})).fieldAt(sp.x,sp.z).kind,'utsugi','shrub rejects <= 2 m from river');
  assert.equal(createFieldMap(shrubBase({terrain:{waterAt:()=>0,riverDistanceAt:()=>2.5}})).fieldAt(sp.x,sp.z).kind,'utsugi','shrub allows > 2 m from river');

  // Wildflower &bamboo=0 / &layers=0 bypass (Fix 9).
  const baseMap=createFieldMap(world());
  const fp=findField(baseMap);
  const flowerVeg=[{id:0,x:fp.x,z:fp.z,height:11,crown:2.2,sourceSpecies:5}];
  assert.equal(createFieldMap(world({},{data:{veg:flowerVeg}})).fieldAt(fp.x,fp.z).strength,0);
  assert(createFieldMap(world({},{data:{veg:flowerVeg},search:'?bamboo=0'})).fieldAt(fp.x,fp.z).strength>0,'&bamboo=0 leaves no bare flower patch');
  assert(createFieldMap(world({},{data:{veg:flowerVeg},search:'?layers=0'})).fieldAt(fp.x,fp.z).strength>0,'&layers=0 leaves no bare flower patch');

  // mayIntersect covers reed-only and shrub-only cells outside every wildflower meadow patch (C20).
  const plainMeadow=createFieldMap(world());
  const allRiverReeds=createFieldMap(world({meadow:0,forest:0,sand:0},{
    terrain:{heightAt:()=>1,waterAt:()=>0,slopeAt:()=>5,riverDistanceAt:()=>1,seaDistanceAt:()=>200,isSea:()=>false},
    reeds:true,
  }));
  let reedOutsideMeadow=0;
  for(let cx=-30;cx<=30;cx++)for(let cz=-30;cz<=30;cz++) {
    if(plainMeadow.mayIntersect(cx,cz))continue;
    const x=cx*10+5,z=cz*10+5;
    if(allRiverReeds.fieldAt(x,z).kind==='yoshi') {
      assert.equal(allRiverReeds.mayIntersect(cx,cz),true,`mayIntersect must cover reed cell (${cx},${cz}) outside meadow patches`);
      reedOutsideMeadow++;
    }
  }
  assert(reedOutsideMeadow>10,`found ${reedOutsideMeadow} reed cells outside meadow patches`);

  let shrubOutsideMeadow=0;
  for(let cx=-30;cx<=30;cx++)for(let cz=-30;cz<=30;cz++) {
    if(plainMeadow.mayIntersect(cx,cz))continue;
    const x=cx*10+5,z=cz*10+5;
    if(sMap.fieldAt(x,z).kind==='utsugi') {
      assert.equal(sMap.mayIntersect(cx,cz),true,`mayIntersect must cover shrub cell (${cx},${cz}) outside meadow patches`);
      shrubOutsideMeadow++;
    }
  }
  assert(shrubOutsideMeadow>10,`found ${shrubOutsideMeadow} shrub cells outside meadow patches`);
});

test('maps without reeds/shrubs keep origin/main short-circuiting; enabled maps compute lazily; corrupt bamboo rows make no clumps and no loop',()=>{
  const base=createFieldMap(world());
  const p=findField(base);

  // When reeds and shrubs are off, town > 0.5 or waterAt > 0 short-circuits BEFORE surface lookup and route scan.
  let surfaceReads=0;
  const watchedSurface=new Proxy(new Uint8Array(16).fill(2),{
    get(target,prop){
      if(typeof prop==='string'&&/^\d+$/.test(prop))surfaceReads++;
      return Reflect.get(target,prop,target);
    },
  });
  const paths={r:{xyz_m:[[p.x-50,-p.z,0],[p.x+50,-p.z,0]]}};
  const blockedMap=createFieldMap(world({town:.8},{
    data:{meta:{grid:{width:4,height:4,cell_m:500},surface:{file:'surface_u8.bin'}},surface:watchedSurface,patches:{paths}},
  }));
  assert.equal(blockedMap.fieldAt(p.x,p.z).strength,0);
  assert.equal(surfaceReads,0,'surface codeAt must not run when town/water/slope/river already rejected the point');

  // When a route rejects the point (with reeds/shrubs off), collider grid must not be queried and no road object allocated.
  let boxGridReads=0;
  const watchedGrid={get(){boxGridReads++;return [];}};
  const roadBlocked=createFieldMap(world({},{
    data:{meta:{grid:{width:4,height:4,cell_m:500},surface:{file:'surface_u8.bin'}},surface:new Uint8Array(16).fill(2),patches:{paths}},
    colliders:{grid:watchedGrid},
  }));
  assert.equal(roadBlocked.fieldAt(p.x,p.z).strength,0);
  assert.equal(boxGridReads,0,'collider box grid must not run after road already rejected the point');

  // With reeds and shrubs enabled, each terrain/surface query runs lazily at most once per fieldAt call.
  const counts={water:0,slope:0,river:0,sea:0,isSea:0,surface:0};
  const countedSurface=new Proxy(new Uint8Array(16).fill(2),{
    get(target,prop){
      if(typeof prop==='string'&&/^\d+$/.test(prop))counts.surface++;
      return Reflect.get(target,prop,target);
    },
  });
  const bothOn=createFieldMap(world({meadow:0,forest:.35},{
    terrain:{
      heightAt:()=>2,
      waterAt:()=>{counts.water++;return 0;},
      slopeAt:()=>{counts.slope++;return 5;},
      riverDistanceAt:()=>{counts.river++;return 5;},
      seaDistanceAt:()=>{counts.sea++;return 50;},
      isSea:()=>{counts.isSea++;return false;},
    },
    data:{meta:{grid:{width:4,height:4,cell_m:500},surface:{file:'surface_u8.bin'}},surface:countedSurface},
    reeds:true,
    shrubs:true,
  }));
  bothOn.fieldAt(p.x,p.z);
  for(const [k,v] of Object.entries(counts))assert(v<=1,`lazy ${k} queried at most once (got ${v})`);

  // With &fields=<n> in search, malformed meta.fields does not throw (reeds/shrubs stay off).
  for(const bad of [null,[],{},{density:0},{reeds:'yes'},{unknown:1}]) {
    assert.doesNotThrow(()=>createFieldMap(world({},{data:{meta:{grid:{width:0,height:0,cell_m:1},fields:bad}},search:'?fields=2'})));
  }

  // A corrupt species-5 row (crown = 1e5, NaN, out-of-range height) never reaches the grid loop: the rules the bamboo layer
  // rejects it by are shared. That layer reports the row; here the map is made at once and the flowers keep out of nothing,
  // even where a good clump stands in the same list.
  const open=createFieldMap(world());
  let spot=null;
  for(let x=-200;x<=200&&spot===null;x+=1.5)if(open.fieldAt(x,2).kind)spot=x;
  assert(spot!==null,'found a flower without bamboo');
  const good={id:9,x:spot,z:2,height:11,crown:2,sourceSpecies:5};
  assert.equal(createFieldMap(world({},{data:{veg:[good]}})).fieldAt(spot,2).kind,null,'a good clump keeps the flower out');
  for(const badRow of [
    {id:0,x:0,z:0,height:10,crown:1e5,sourceSpecies:5},
    {id:1,x:NaN,z:0,height:10,crown:1.5,sourceSpecies:5},
    {id:2,x:0,z:0,height:50,crown:1.5,sourceSpecies:5},
  ]) {
    const began=performance.now(),map=createFieldMap(world({},{data:{veg:[good,badRow]}}));
    assert(performance.now()-began<200,'no loop over a corrupt radius');
    assert.equal(map.fieldAt(spot,2).kind,open.fieldAt(spot,2).kind,'the flowers stay, and keep out of nothing');
  }
  // Only the bamboo rules' own rejection is taken for "no clumps": any other failure is still a failure.
  assert.throws(()=>createFieldMap(world({},{data:{veg:[{get sourceSpecies(){throw new TypeError('broken row');}}]}})),TypeError);
});

test('fields: shrubs_at (W2c-42) sets white-flowering shrubs by hand; a map without it gets the config it had',()=>{
  const at=[{x:12.5,y:-30,scale:1.5},{x:3,y:-41}];
  assert.deepEqual(fieldMapConfig({fields:{shrubs:true,shrubs_at:at}}),
    {density:1,reeds:false,shrubs:true,shrubsAt:[{x:12.5,z:30,scale:1.5},{x:3,z:41,scale:1}]});
  assert.equal('shrubsAt' in fieldMapConfig({fields:{shrubs:true}}),false);
  assert.equal(fieldMapDensity({fields:{density:.3,shrubs:true,shrubs_at:at}}),.3);
  const many=Array.from({length:FIELD_SHRUBS_AT.max+1},(_,i)=>({x:i,y:0}));
  for(const bad of [{shrubs_at:{}},{shrubs_at:[null]},{shrubs_at:[[1,2]]},{shrubs_at:[{x:1}]},{shrubs_at:[{x:1,y:'2'}]},{shrubs_at:[{x:1,y:2,scale:.5}]},
    {shrubs_at:[{x:1,y:2,scale:1.7}]},{shrubs_at:[{x:1,y:2,size:1}]},{shrubs_at:many}])
    assert.throws(()=>fieldMapConfig({fields:{shrubs:true,...bad}}),RangeError);
  // They stand where nothing else grows (here a town), in the cell that holds them, at their place and size.
  const grid={width:0,height:0,cell_m:1},meta={grid,fields:{shrubs:true,shrubs_at:at}};
  const on=createFieldMap({...world({town:1}),data:{meta},shrubs:true});
  assert.equal(on.mayIntersect(1,3),true);
  const cell=finish(on,1,3);
  assert.deepEqual(cell.map(r=>[FIELD_KINDS[r.kind],r.x,r.z,r.scale]),[['utsugi',12.5,30,1.5]]);
  assert.deepEqual(finish(on,0,4).map(r=>[r.x,r.z,r.scale]),[[3,41,1]]);
  // Not without shrubs.
  const off=createFieldMap({...world({town:1}),data:{meta},shrubs:false});
  assert.equal(finish(off,1,3).length,0);
  // A map without the key builds the same cells as before (no hand shrubs anywhere).
  const plain=createFieldMap({...world(),data:{meta:{grid,fields:{shrubs:true}}},shrubs:true}),bare=createFieldMap({...world(),shrubs:true});
  for(let cx=-3;cx<=3;cx++)for(let cz=-3;cz<=3;cz++){assert.deepEqual(plain.handAt(cx,cz),[]);assert.deepEqual(finish(plain,cx,cz),finish(bare,cx,cz));}
});
