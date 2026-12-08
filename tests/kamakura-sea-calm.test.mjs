import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validateMeta } from '../dist/valley/kamakura-data.js';
import { validateSea, seaCalmOf } from '../dist/valley/kamakura-shore.js';
import { SEA_CALM, SEA_CALM_GLSL, calmPlaneLines, calmPlaneArrays } from '../dist/valley/kamakura-sea-calm.js';
import { KamakuraAudio, seaNear, SEA_AUDIO } from '../dist/valley/kamakura-sea-audio.js';
import { createKamakuraAudio } from '../dist/valley/kamakura-audio-view.js';
import { installGroundDetail } from '../dist/valley/kamakura-ground-detail.js';
import { fixture } from './helpers/kamakura-fixture.mjs';
import { FakeContext, Button, flush } from './helpers/kamakura-audio.mjs';
import { THREE, load } from './helpers/tree-modules.mjs';

const { buildKamakuraSea } = await load('kamakura-sea-view.js');
const terrain = () => ({ cell: 2, bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 }, heightAt: (_x, z) => -z * 0.2, isSea: (_x, z) => z >= 0, riverDistanceAt: () => Infinity, seaDistanceAt: () => 0 });
const data = sea => ({ rivers: [], meta: { grid: { width: 101, height: 101, cell_m: 2 }, surface: {}, ...(sea ? { sea } : {}) }, surface: new Uint8Array(10201) });
const compileSea = v => { const s = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader }; v.mesh.material.onBeforeCompile(s); return s; };
const compileGround = m => { const s = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader }; m.onBeforeCompile(s); return s; };
const sha = text => createHash('sha256').update(text).digest('hex');

function assertValidGlsl(shader) {
  const s = shader.replace(/\/\/[^\n]*/g, '');
  const stack = [];
  for (const c of s) {
    if ('([{'.includes(c)) stack.push(c);
    if (')]}'.includes(c)) assert.equal(stack.pop(), '([{'[')]}'.indexOf(c)]);
  }
  assert.equal(stack.length, 0);
  assert(!/--\s*\d|\b(?:float|vec[234])\s+(?:input|output|sample|patch|filter|common|active)\b/.test(s));
  for (const m of s.matchAll(/smoothstep\(\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*,/g)) {
    assert(Number(m[1]) < Number(m[2]), `inverted smoothstep edges: ${m[0]}`);
  }
}

test('meta.sea.calm validation accepts 0..1 and rejects invalid values; seacalm URL overrides safely', () => {
  for (const sea of [{}, { calm: 0 }, { calm: 0.5 }, { calm: 1 }, { calm: 1, surf_scale: 0.2, swell_from_deg: 90 }]) {
    const f = fixture(); f.meta.sea = sea;
    assert.equal(validateMeta(f.meta), f.meta);
  }
  validateSea(undefined);
  for (const bad of [{ calm: -0.01 }, { calm: 1.01 }, { calm: NaN }, { calm: Infinity }, { calm: '1' }, { calm: null }, { calm: true }, { calm: 0.5, extra: 1 }]) {
    const f = fixture(); f.meta.sea = bad;
    assert.throws(() => validateMeta(f.meta));
  }
  assert.equal(seaCalmOf(undefined), 0);
  assert.equal(seaCalmOf({ calm: 0.7 }), 0.7);
  assert.equal(seaCalmOf({ calm: 0.7 }, '?seacalm=0'), 0);
  assert.equal(seaCalmOf({ calm: 0.2 }, '?seacalm=1'), 1);
  assert.equal(seaCalmOf(undefined, '?seacalm=0.5'), 0.5);
  for (const query of ['?seacalm=', '?seacalm=%20', '?seacalm=bad', '?seacalm=-0.1', '?seacalm=1.5', '?seacalm=NaN', '?other=1']) {
    assert.equal(seaCalmOf({ calm: 0.4 }, query), 0.4, query);
  }
});

test('calm 0 preserves sea and ground shaders byte-for-byte; calm 0.5 and 1 inject calm uniforms and valid GLSL', () => {
  const baseData = data(), zeroData = data({ calm: 0 });
  const vBase = buildKamakuraSea(terrain(), baseData, { search: '?bankwet=0' });
  const gBaseMat = new THREE.MeshLambertMaterial();
  const gBase = installGroundDetail(THREE, gBaseMat, baseData);
  const baseSeaHash = sha(compileSea(vBase).fragmentShader);
  const baseGroundHash = sha(compileGround(gBaseMat).fragmentShader);
  assert.equal(vBase.uniforms.uSeaCalm, undefined);
  const baseGroundKey = gBaseMat.customProgramCacheKey();
  assert(baseGroundKey.startsWith('kamakura-ground-9e3-v1|'));
  gBase.dispose(); gBaseMat.dispose(); vBase.dispose();

  const vZero = buildKamakuraSea(terrain(), zeroData, { search: '?bankwet=0' });
  const gZeroMat = new THREE.MeshLambertMaterial();
  const gZero = installGroundDetail(THREE, gZeroMat, zeroData);
  assert.equal(sha(compileSea(vZero).fragmentShader), baseSeaHash);
  assert.equal(sha(compileGround(gZeroMat).fragmentShader), baseGroundHash);
  assert.equal(vZero.uniforms.uSeaCalm, undefined);
  gZero.dispose(); gZeroMat.dispose(); vZero.dispose();

  for (const [sea, query, expected] of [
    [{ calm: 0.5 }, '?bankwet=0', 0.5],
    [{ calm: 1 }, '?bankwet=0', 1],
    [undefined, '?bankwet=0&seacalm=0.5', 0.5],
    [{ calm: 1 }, '?bankwet=0&seacalm=0', 0],
  ]) {
    const d = data(sea), v = buildKamakuraSea(terrain(), d, { search: query });
    const gMat = new THREE.MeshLambertMaterial(), g = installGroundDetail(THREE, gMat, d);
    const s = compileSea(v), gs = compileGround(gMat);
    if (expected === 0) {
      assert.equal(v.uniforms.uSeaCalm, undefined);
      assert.equal(sha(s.fragmentShader), baseSeaHash);
      assert.equal(sha(gs.fragmentShader), baseGroundHash);
    } else {
      assert.equal(s.uniforms.uSeaCalm.value, expected);
      assert(s.uniforms.uCalmSkyCool.value.isColor);
      assert(s.uniforms.uCalmSkyWarm.value.isColor);
      assert(s.fragmentShader.includes(SEA_CALM_GLSL));
      // The calls, not only the definitions.
      assert(s.fragmentShader.includes('outgoingLight=kzCalmShade(outgoingLight,calmEye'));
      assert(s.fragmentShader.includes('kzCalmGlitter(calmEye,calmNormal'));
      assert(s.fragmentShader.includes('slopes+=kzCalmRipple(p,uShoreTime,calmFoot)*uSeaCalm;'));
      assert(s.fragmentShader.includes('kzCalmEdge(calmLandD)'));
      assert(v.mesh.material.customProgramCacheKey().endsWith('-calm'));
      assertValidGlsl(s.fragmentShader);
      assert.equal(gs.uniforms.uSeaCalm.value, expected);
      assert(gs.fragmentShader.includes(`shoreSmooth(shoreD,${SEA_CALM.shoreWetM.toFixed(2)})`));
      assert(gs.fragmentShader.includes('*(1.0-uSeaCalm)'));
      assert(gMat.customProgramCacheKey().startsWith('kamakura-ground-9e3-v1-calm'));
      assert.notEqual(gMat.customProgramCacheKey(), baseGroundKey);
      assertValidGlsl(gs.fragmentShader);
    }
    g.dispose(); gMat.dispose(); v.dispose();
  }
  assert(SEA_CALM.edgeM <= 0.6);
  assert(SEA_CALM.shoreWetM <= 0.6);
});

test('calm sea shader compiles across sea2=0, sea3=0, shelter=0, surf_scale and dusk combinations', () => {
  for (const [sea, flags] of [
    [{ calm: 1 }, ''],
    [{ calm: 1 }, '&sea2=0'],
    [{ calm: 1 }, '&sea3=0'],
    [{ calm: 1 }, '&shelter=0'],
    [{ calm: 0.7, surf_scale: 0.4, swell_from_deg: 180 }, ''],
    [{ calm: 1 }, '&time=dusk'],
    [{ calm: 1 }, '&time=dusk&sunpath2=0'],
    [{ calm: 1 }, '&time=morning'],
  ]) {
    const v = buildKamakuraSea(terrain(), data(sea), { search: '?bankwet=0' + flags });
    const s = compileSea(v);
    assertValidGlsl(s.fragmentShader);
    assert.equal((s.fragmentShader.match(/uniform float uSeaCalm;/g) || []).length, 1);
    assert.equal(v.mesh.geometry.index.count / 3, calmPlaneArrays(terrain().bounds).indices.length / 3, 'still water draws the cut sheet, and nothing else');
    v.dispose();
  }
});

test('surf audio loudness scales by (1 - calm) from meta.sea.calm and &seacalm=', async () => {
  const old = globalThis.AudioContext;
  globalThis.AudioContext = FakeContext;
  try {
    for (const [meta, search, calm] of [
      [{}, '', 0],
      [{ sea: { calm: 0.5 } }, '', 0.5],
      [{ sea: { calm: 1 } }, '', 1],
      [{ sea: { calm: 1 } }, '?seacalm=0.25', 0.25],
      [{}, '?seacalm=1', 1],
    ]) {
      const target = new EventTarget(), button = new Button();
      const c = createKamakuraAudio({
        target, button, search, meta, storage: () => null,
        terrain: { riverDistanceAt: () => Infinity, seaDistanceAt: () => 10 },
      });
      target.dispatchEvent(new Event('click')); await flush();
      c.update(0.1, { x: 0, z: 0 });
      const expected = SEA_AUDIO.gain * (1 - calm) * seaNear(10);
      assert(Math.abs(c.state.seaGain - expected) < 1e-12, `calm=${calm}: ${c.state.seaGain} != ${expected}`);
      if (calm === 1) assert.equal(c.state.wave, false);
      c.dispose();
    }
    assert.equal(new KamakuraAudio(() => {}, { seaCalm: -1 }).seaCalm, 0);
    assert.equal(new KamakuraAudio(() => {}, { seaCalm: 2 }).seaCalm, 1);
    assert.equal(new KamakuraAudio(() => {}, { seaCalm: NaN }).seaCalm, 0);
  } finally { globalThis.AudioContext = old; }
});

// The still-water sheet. One sheet with corners 100 km away had its depth rounded by a few percent of the distance (seen in real
// Chrome: water 60 m away read back 0.1 m off), so the lake mirror could not tell water from shore. These pin how it is cut instead.
test('still water: the sheet is cut fine over the map and no coarser outwards than the distance from it', () => {
  const { planeCellM: cell, planeMarginM: margin, planeHalfM: half } = SEA_CALM;
  for (const [min, max] of [[-600, 600], [-1270, 785], [0, 0], [-37.5, 4012.25], [-100, 100], [90000, 99990], [-250000, 250000]]) {
    const lines = calmPlaneLines(min, max);
    assert.equal(lines[0], -half);
    assert.equal(lines.at(-1), half);
    const from = Math.max(-half, min - margin), to = Math.min(half, max + margin);
    for (let i = 1; i < lines.length; i++) {
      const a = lines[i - 1], b = lines[i];
      assert(b > a, `${min}..${max}: lines ascend`);
      // 0 for a cell that touches the area a camera can stand in, else its distance from that area.
      const outside = Math.max(0, a - to, from - b);
      assert(b - a <= outside + cell, `${min}..${max}: cell ${a}..${b} is ${b - a} wide, ${outside} from the map`);
    }
  }
  // What was measured in a real browser: cells of 32, 128 and 512 m read back alike (the single sheet does not), each kept
  // that fine for 512 m past the map. No test here can tell a cut that works from one that does not (it takes a real depth
  // buffer), so this keeps the numbers inside what was measured.
  assert(cell <= 512 && margin >= 512, `${cell} m cells, ${margin} m past the map`);
  // A map of ordinary size costs a few dozen lines a side, not a mesh.
  assert(calmPlaneLines(-600, 600).length < 50 && calmPlaneLines(-1270, 785).length < 50);
  // Edges that cannot be a map's fall back to the single sheet.
  for (const [min, max] of [[NaN, 5], [5, Infinity], [10, -10], [undefined, undefined]]) assert.deepEqual(calmPlaneLines(min, max), [-half, half]);
  // A map that lies past the sheet, or reaches past it: the lines stay in order and end where the sheet ends, fine at the near side.
  for (const [min, max] of [[half + 20000, half + 30000], [-half - 30000, -half - 20000], [half - 300, half + 5000], [-half - 5000, -half + 300], [-3 * half, 3 * half]]) {
    const lines = calmPlaneLines(min, max);
    assert.equal(lines[0], -half, `${min} ${max}`);
    assert.equal(lines.at(-1), half, `${min} ${max}`);
    for (let i = 1; i < lines.length; i++) assert(lines[i] > lines[i - 1], `${min} ${max}: ${lines[i - 1]} then ${lines[i]}`);
  }
  assert.equal(calmPlaneLines(half + 20000, half + 30000).at(-2), half - cell, 'fine at the side the map is on');
});

test('still water: the cut sheet is the same flat surface, facing up', () => {
  const sheet = calmPlaneArrays({ minX: -600, maxX: 600, minZ: -1270, maxZ: 785 }), p = sheet.positions, count = p.length / 3;
  assert.equal(sheet.normals.length, p.length);
  assert.equal(sheet.uvs.length, count * 2);
  for (let i = 0; i < count; i++) {
    assert.equal(p[i * 3 + 1], 0, 'sea level');
    assert.deepEqual([sheet.normals[i * 3], sheet.normals[i * 3 + 1], sheet.normals[i * 3 + 2]], [0, 1, 0]);
  }
  let area = 0;
  for (let t = 0; t < sheet.indices.length; t += 3) {
    const [a, b, c] = [sheet.indices[t], sheet.indices[t + 1], sheet.indices[t + 2]];
    assert(a < count && b < count && c < count);
    // Twice the triangle's area, signed by the side it faces: positive is up, the side the sea material draws.
    const up = (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]) - (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]);
    assert(up > 0, `triangle ${t / 3} faces up`);
    area += up / 2;
  }
  assert.equal(area, (2 * SEA_CALM.planeHalfM) ** 2, 'no gap and no overlap');
  assert(sheet.indices.length / 3 < 6000, 'a few thousand triangles');
  // Corner for corner it matches the single sheet, texture coordinates included.
  const single = new THREE.PlaneGeometry(200000, 200000).rotateX(-Math.PI / 2), sp = single.attributes.position, su = single.attributes.uv;
  for (let i = 0; i < sp.count; i++) {
    let found = -1;
    for (let k = 0; k < count; k++) if (p[k * 3] === Math.round(sp.getX(i)) && p[k * 3 + 2] === Math.round(sp.getZ(i))) found = k;
    assert(found >= 0, 'corner');
    assert.deepEqual([sheet.uvs[found * 2], sheet.uvs[found * 2 + 1]], [su.getX(i), su.getY(i)]);
  }
});

test('still water: a calm map draws the cut sheet; a map without still water keeps its single sheet', () => {
  const sheet = calmPlaneArrays(terrain().bounds);
  for (const [sea, query] of [[{ calm: 1 }, ''], [{ calm: 0.4 }, ''], [undefined, '&seacalm=1'], [{ calm: 0 }, '&seacalm=0.5']]) {
    const g = buildKamakuraSea(terrain(), data(sea), { search: '?bankwet=0' + query }).mesh.geometry;
    assert.deepEqual(Array.from(g.attributes.position.array), Array.from(sheet.positions), JSON.stringify(sea) + query);
    assert.deepEqual(Array.from(g.attributes.normal.array), Array.from(sheet.normals));
    assert.deepEqual(Array.from(g.attributes.uv.array), Array.from(sheet.uvs));
    assert.deepEqual(Array.from(g.index.array), sheet.indices);
    // Never culled: the sphere three.js tests against the view reaches the far corners.
    g.computeBoundingSphere();
    assert(g.boundingSphere.radius >= SEA_CALM.planeHalfM * Math.SQRT2 - 1);
  }
  for (const [sea, query] of [[undefined, ''], [{ calm: 0 }, ''], [{ surf_scale: 0.5 }, ''], [{ calm: 1 }, '&seacalm=0']]) {
    const g = buildKamakuraSea(terrain(), data(sea), { search: '?bankwet=0' + query }).mesh.geometry;
    assert.equal(g.attributes.position.count, 4, JSON.stringify(sea) + query);
    assert.equal(g.index.count, 6);
  }
  // The read-out a developer sees counts what is drawn: it is not a number written down beside it.
  for (const [sea, triangles] of [[{ calm: 1 }, sheet.indices.length / 3], [undefined, 2]]) {
    const v = buildKamakuraSea(terrain(), data(sea), { search: '?bankwet=0&debug=1' });
    for (const read of [globalThis.__kzSea2, globalThis.__kzSea3, globalThis.__kzSunPath]) if (read) assert.equal(read().triangles, triangles, JSON.stringify(sea));
    assert.equal(globalThis.__kzSea2().draws, 1);
    v.dispose();
    assert.equal(globalThis.__kzSea2, undefined);
  }
});

