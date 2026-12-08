import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fieldPlantKit, fieldReedKit, fieldShrubKit, FIELD_HEIGHTS, FIELD_CARD_WIDTHS, FIELD_LEAF, FIELD_BLOOMS, FIELD_REED_COLORS, FIELD_SHRUB_COLORS } from '../dist/valley/kamakura-fields-kit.js';
import { FIELD_DENSITIES } from '../dist/valley/kamakura-fields.js';
import {
  FIELD_VERTEX_PARS, fieldVertexBody, FIELD_FRAGMENT_PARS, FIELD_FRAGMENT_LIGHT, FIELD_FAR_SILHOUETTE, FIELD_CARD_GLSL,
  FIELD_REED_VERTEX_BODY, FIELD_REED_GLSL, FIELD_REED_FRAGMENT, FIELD_REED_LIGHT,
  FIELD_SHRUB_VERTEX_PARS, FIELD_SHRUB_VERTEX_BODY, FIELD_SHRUB_GLSL, FIELD_SHRUB_FRAGMENT, FIELD_SHRUB_LIGHT,
} from '../dist/valley/kamakura-fields-view.js';

function balanced(code) {
  const s=code.replace(/\/\/[^\n]*/g,'');
  const stack=[];for(const c of s){if('({['.includes(c))stack.push(c);if(')}]'.includes(c))assert.equal(stack.pop(),'({['[')}]'.indexOf(c)]);}
  assert.equal(stack.length,0);assert.equal((s.match(/#if/g)||[]).length,(s.match(/#endif/g)||[]).length);
  assert(!/--\s*\d|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?[A-DF-Za-df-z_]\w*/.test(s));
  assert(!/\b(?:float|int|bool|vec[234]|mat[234])\s+(?:patch|sample|input|output|filter|common|active|partition|resource|texture)\b/.test(s));
}
test('shared card has four triangles, matching UVs, finite vertices and upward normals on both planes',()=>{
  const kit=fieldPlantKit();
  assert.equal(kit.triangles,4);assert.equal(kit.positions.length,36);assert.equal(kit.uvs.length,24);assert.equal(kit.normals.length,36);
  assert(kit.positions.every(Number.isFinite));assert(kit.normals.every(Number.isFinite));assert(kit.uvs.every(v=>v===0||v===1));
  const expectedUv=[0,0,1,0,1,1,0,0,1,1,0,1];
  for(let i=0;i<12;i++) {
    assert.equal(kit.positions[i*3+1],kit.uvs[i*2+1]);
    assert.equal(kit.normals[i*3],0);assert.equal(kit.normals[i*3+1],1);assert.equal(kit.normals[i*3+2],0);
  }
  for(let i=0;i<24;i++)assert.equal(kit.uvs[i],expectedUv[i%12]);
  for(let plane=0;plane<2;plane++)for(let i=plane*18;i<plane*18+18;i+=3) {
    assert(Math.abs(kit.positions[i+(plane===0?2:0)])<1e-15);
    assert(Math.abs(Math.abs(kit.positions[i+(plane===0?0:2)])-.5)<1e-7);
  }
  for(let i=0;i<5;i++)assert(FIELD_HEIGHTS[i]>0&&FIELD_CARD_WIDTHS[i]>0);
});

test('GLSL is balanced, uses one shared gust and all five card branches, table-derived colours and upward lighting',()=>{
  const vertex=FIELD_VERTEX_PARS+fieldVertexBody();balanced(vertex);
  assert.equal((vertex.match(/float\s+kzGustBand\s*\(/g)||[]).length,1);
  assert.match(vertex,/kzGustBand\(fieldRoot.xz/);assert.match(vertex,/0\.61086524/);assert.match(vertex,/0\.26179939/);
  assert.match(vertex,/uFieldHero/);assert.match(vertex,/uFieldMotion/);
  balanced(FIELD_FRAGMENT_PARS+FIELD_CARD_GLSL+FIELD_FAR_SILHOUETTE+FIELD_FRAGMENT_LIGHT);
  for(const boundary of ['0.5','1.5','2.5','3.5'])assert(FIELD_CARD_GLSL.includes(`kind < ${boundary}`));
  assert.match(FIELD_CARD_GLSL,/length\(uv - 0\.5\) > 0\.5/);
  for(const c of [FIELD_LEAF,...FIELD_BLOOMS.slice(0,5)])assert(FIELD_CARD_GLSL.includes(`vec3(${c.map(v=>v.toFixed(6)).join(', ')})`));
  assert.match(FIELD_FAR_SILHOUETTE,/step\(vFieldCardPx, 26\.0\)/);assert.match(FIELD_FRAGMENT_LIGHT,/vec3\(0\.90\)/);
  const source=fs.readFileSync(new URL('../dist/valley/kamakura-fields-view.js',import.meta.url),'utf8');
  assert.match(source,/\.toFixed\(8\)/);assert.match(source,/new THREE.MeshLambertMaterial/);assert(!source.includes('new THREE.ShaderMaterial'));
  assert.match(source,/normal = normalize\(vNormal\);/);assert.match(source,/receiveShadow=true/);assert.match(source,/castShadow=false/);
  assert(!source.includes('transparent:true'));assert.match(source,/USE_UV/);
  for(const removed of ['aFieldShape.w','aFieldCluster','aFieldPetal','vFieldPetal','fieldLimit','maintenance','FIELD_NEAR_RADIUS'])assert(!source.includes(removed),removed);
});

// Snapshot of the parent-reviewed card expressions/tables, not of the obsolete near-plant implementation.
// Numbers are hashed at nine decimals: the colour tables come from a power (sRGB to linear), and its last digit differs between
// machines (the full-precision hash matched on macOS and failed on the Linux CI runner).
const digest=v=>createHash('sha256').update(typeof v==='string'?v:JSON.stringify(v,(k,x)=>typeof x==='number'?Number(x.toFixed(9)):x)).digest('hex');
test('parent-reviewed card, silhouette, lighting and tables retain their original values',()=>{
  const entries={card:FIELD_CARD_GLSL,silhouette:FIELD_FAR_SILHOUETTE,light:FIELD_FRAGMENT_LIGHT,tables:[FIELD_HEIGHTS.slice(0,5),FIELD_CARD_WIDTHS.slice(0,5),FIELD_LEAF,FIELD_BLOOMS.slice(0,5),FIELD_DENSITIES.slice(0,5)]};
  const expected={"card":"fc91555a8e738428b34e4f9d01341c16301f4cd5e3159c084957defe7fb02c48","silhouette":"b85307d5436ea22b7e820d2a8c95e34fffd5787f019405b374ffbf93622859a7","light":"f4cc4e4a470f20878f813ab1df282f645266771947e6f51524c6338ec2f6c6fa","tables":"d90e582889fb73a99284e3a063f106129b60c740cd17d0d92c94a75399b356f0"};
  for(const [name,value] of Object.entries(entries))assert.equal(digest(value),expected[name],name);
});

test('active wind, push, flat-card and lighting calculations and packed vertices match the parent baseline',()=>{
  const body=fieldVertexBody();
  assert.equal(digest(body.slice(body.indexOf('vec3 transformed'))),'470f2da2bf7f134d515183436e61c88cca8f1d692014669925d0bd831c38a538');
  assert.equal(createHash('sha256').update(Buffer.from(fieldPlantKit().positions.buffer)).digest('hex'),'bec9525c9ba3daaaefff2a97b9662a0146d21d476b1822b9dcd276e34d4f976f');
});

test('reed and shrub kits and GLSL: valid geometry, heights, balanced shaders, colours and <=12 vertex-attribute slots',()=>{
  const reed=fieldReedKit(),shrub=fieldShrubKit();
  assert.equal(reed.triangles,6);assert.equal(reed.positions.length,reed.triangles*9);assert.equal(reed.uvs.length,reed.triangles*6);assert.equal(reed.normals.length,reed.triangles*9);
  assert(reed.positions.every(Number.isFinite)&&reed.normals.every(Number.isFinite));
  assert(FIELD_HEIGHTS[5]>=1.8&&FIELD_HEIGHTS[5]<=2.6,'reed base height in 1.8..2.6 m');
  assert(FIELD_HEIGHTS[6]>=1.0&&FIELD_HEIGHTS[6]<=1.8,'shrub base height in 1.0..1.8 m');
  assert(shrub.triangles>=16&&shrub.triangles<=48);assert.equal(shrub.positions.length,shrub.triangles*9);assert.equal(shrub.parts.length,shrub.triangles*3);
  assert(shrub.positions.every(Number.isFinite)&&shrub.normals.every(Number.isFinite));
  const partSet=new Set(shrub.parts);assert(partSet.has(0)&&partSet.has(1)&&partSet.has(2),'shrub has twig, outer spray and upper blossom cards');

  balanced(FIELD_VERTEX_PARS+FIELD_REED_VERTEX_BODY);
  balanced(FIELD_FRAGMENT_PARS+FIELD_REED_GLSL+FIELD_REED_FRAGMENT+FIELD_REED_LIGHT);
  balanced(FIELD_SHRUB_VERTEX_PARS+FIELD_SHRUB_VERTEX_BODY);
  balanced(FIELD_FRAGMENT_PARS+FIELD_SHRUB_GLSL+FIELD_SHRUB_FRAGMENT+FIELD_SHRUB_LIGHT);
  for(const c of Object.values(FIELD_REED_COLORS))assert(FIELD_REED_FRAGMENT.includes(`vec3(${c.map(v=>v.toFixed(6)).join(', ')})`));
  for(const c of Object.values(FIELD_SHRUB_COLORS))assert(FIELD_SHRUB_FRAGMENT.includes(`vec3(${c.map(v=>v.toFixed(6)).join(', ')})`));

  // Vertex attribute slots: position+normal+uv (3) + instanceMatrix (4) + custom attributes <= 12.
  const countAttrs=s=>[...s.matchAll(/^attribute\s+\w+\s+([^;]+);/gm)].reduce((n,m)=>n+m[1].split(',').length,0);
  assert(3+4+countAttrs(FIELD_VERTEX_PARS)<=12,'reed vertex slots <= 12');
  assert(3+4+countAttrs(FIELD_SHRUB_VERTEX_PARS)<=12,'shrub vertex slots <= 12');

  // Fix 10: shrub GLSL guards every atan() so (0, 0) is never passed at the card centre (ux=0.5, v=0.48) or flower heart.
  assert(!/atan\(\s*v\s*-\s*0\.48\s*,\s*u\s*\)/.test(FIELD_SHRUB_GLSL),'shrub edgeWave must guard atan against (0, 0)');
  assert(!/atan\(\s*o\.y\s*,\s*o\.x\s*\)/.test(FIELD_SHRUB_GLSL),'shrub petal angle must guard atan against (0, 0)');
  for(const m of FIELD_SHRUB_GLSL.matchAll(/atan\(([^)]+)\)/g)) {
    assert(m[1].includes('mix(1.0,'),`guarded atan in FIELD_SHRUB_GLSL: ${m[0]}`);
  }
  assert(!/\batan\s*\(/.test(FIELD_REED_GLSL),'reed GLSL has no unguarded atan');
});
