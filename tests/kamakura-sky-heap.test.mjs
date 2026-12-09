import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { SKY_HEAP, HEAP_HASH, heapHash, validateSky, skyOf, heapRows, heapRow, heapCoverage, SKY_HEAP_GLSL } from '../dist/valley/kamakura-sky-heap.js';
import { kamakuraAtmosphere } from '../dist/valley/kamakura-atmosphere.js';
import { validateMeta } from '../dist/valley/kamakura-data.js';
import { THREE, load, source } from './helpers/tree-modules.mjs';
import { fixture } from './helpers/kamakura-fixture.mjs';

const { LEGACY_ATMOS: ATMOS, skyMaterial } = await load('atmosphere.js');
const { kamakuraSkyMaterial, skyHeapMaterial, createKamakuraAtmosphere } = await load('kamakura-atmosphere-view.js');
const base = () => ({ ...ATMOS, sunDir: ATMOS.sunDir.toArray() });
const near = (a, b, e = 1e-12) => assert(Math.abs(a - b) < e, `${a} vs ${b}`);

function rendererStub() {
  let target = null;
  const live = new Set(), seen = new Set();
  const track = r => { if (!r || seen.has(r)) return; seen.add(r); live.add(r); r.addEventListener('dispose', () => live.delete(r)); };
  return {
    shadowMap: { enabled: false, type: THREE.BasicShadowMap }, xr: { enabled: true }, autoClear: true, toneMapping: THREE.NoToneMapping,
    state: { buffers: { depth: { getReversed: () => false } } }, compile() {},
    getRenderTarget: () => target, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    getClearColor: c => c.set(0), setRenderTarget(t) { target = t; track(t); },
    render(object) { object.traverse(o => { track(o.geometry); for (const m of [].concat(o.material || [])) track(m); }); },
    live,
  };
}

test('validateSky accepts undefined and in-range objects, rejects out-of-range, unknown keys and non-objects', () => {
  assert.equal(validateSky(undefined), undefined);
  for (const good of [{}, { heap: 0 }, { heap: 1 }, { heap: 0.55 }, { blue: 1 }, { blue: 3 }, { heap: 0.55, blue: 2 }, { turn: 0 }, { turn: 360 }, { heap: 0.55, blue: 2, turn: 140 }]) {
    assert.equal(validateSky(good), good);
    const f = fixture(); f.meta.sky = good;
    assert.equal(validateMeta(f.meta), f.meta);
  }
  for (const bad of [
    null, [], 0.5, 'sky', true,
    { heap: -0.01 }, { heap: 1.01 }, { heap: NaN }, { heap: Infinity }, { heap: '0.5' }, { heap: undefined },
    { blue: 0.99 }, { blue: 3.01 }, { blue: NaN }, { blue: Infinity }, { blue: '2' }, { blue: undefined },
    { turn: -0.01 }, { turn: 360.01 }, { turn: NaN }, { turn: '90' }, { turn: undefined },
    { heap: 0.5, extra: 1 }, { amount: 0.5 },
  ]) {
    assert.throws(() => validateSky(bad), RangeError);
    const f = fixture(); f.meta.sky = bad;
    assert.throws(() => validateMeta(f.meta), RangeError);
  }
});

test('skyOf returns null when absent or default, and honours skyheap=0 and skyblue overrides', () => {
  assert.equal(skyOf(undefined), null);
  assert.equal(skyOf({}), null);
  assert.equal(skyOf({}, '?skyblue=2'), null);
  assert.equal(skyOf({ sky: {} }), null);
  assert.equal(skyOf({ sky: { heap: 0, blue: 1 } }), null);
  assert.deepEqual(skyOf({ sky: { heap: 0.5 } }), { heap: 0.5, blue: 1, turn: 0 });
  assert.deepEqual(skyOf({ sky: { blue: 2 } }), { heap: 0, blue: 2, turn: 0 });
  assert.deepEqual(skyOf({ sky: { heap: 0.55, blue: 2 } }), { heap: 0.55, blue: 2, turn: 0 });
  assert.deepEqual(skyOf({ sky: { heap: 0.55, blue: 2, turn: 140 } }), { heap: 0.55, blue: 2, turn: 140 });
  assert.deepEqual(skyOf({ sky: { heap: 0.55, blue: 2, turn: 140 } }, '?skyturn=20'), { heap: 0.55, blue: 2, turn: 20 });
  assert.deepEqual(skyOf({ sky: { heap: 0.55, blue: 2, turn: 140 } }, '?skyturn=361'), { heap: 0.55, blue: 2, turn: 140 });
  assert.equal(skyOf({ sky: { turn: 140 } }), null);
  assert.deepEqual(skyOf({ sky: { heap: 0.55, blue: 2 } }, '?skyheap=0'), { heap: 0, blue: 2, turn: 0 });
  assert.equal(skyOf({ sky: { heap: 0.55, blue: 2 } }, '?skyheap=0&skyblue=1'), null);
  assert.deepEqual(skyOf({ sky: { heap: 0.55, blue: 2 } }, '?skyblue=2.5'), { heap: 0.55, blue: 2.5, turn: 0 });
  for (const query of ['?skyblue=', '?skyblue=%20', '?skyblue=0.5', '?skyblue=3.1', '?skyblue=bad']) {
    assert.deepEqual(skyOf({ sky: { heap: 0.55, blue: 2 } }, query), { heap: 0.55, blue: 2, turn: 0 }, query);
  }
  assert.equal(heapRows('standard'), 3);
  assert.equal(heapRows('standard', 1), 3);
  assert.equal(heapRows('standard', 0.71), 3);
  assert.equal(heapRows('standard', 0.7), 2);
  assert.equal(heapRows('light', 1), 2);
});

test('heapCoverage obeys amount, elevation bounds, flat bottom, vertical lighting, row count and -180/+180 seam', () => {
  assert(Object.isFrozen(SKY_HEAP) && Object.isFrozen(SKY_HEAP.baseDeg));
  for (let b = -180; b <= 180; b += 15) {
    assert.deepEqual(heapCoverage(b, 3.0, 0, 0), { cover: 0, light: 0, haze: 0 });
    for (const h of [-1, 0, 0.5, 0.89, 9.41, 10, 45]) {
      assert.deepEqual(heapCoverage(b, h, 0, 0.8), { cover: 0, light: 0, haze: 0 });
    }
    assert.equal(heapCoverage(b, SKY_HEAP.baseDeg[0] - 0.05, 0, 0.8).cover, 0);
  }

  let sumLow = 0, sumHigh = 0, count = 0;
  for (let b = 0; b < 360; b += 4) {
    for (let h = 1.0; h <= 8.2; h += 0.2) {
      sumLow += heapCoverage(b, h, 0, 0.3).cover;
      sumHigh += heapCoverage(b, h, 0, 0.8).cover;
      count++;
    }
  }
  assert(sumHigh / count > sumLow / count, `amount 0.8 (${sumHigh / count}) must exceed amount 0.3 (${sumLow / count})`);

  // Just above baseDeg[0] at a cloudy bearing has cover > 0; higher inside the same cloud row has greater light.
  let foundBottom = false, foundLightRise = 0;
  for (let b = 0; b < 360; b += 1) {
    const justAbove = heapCoverage(b, SKY_HEAP.baseDeg[0] + 0.05, 0, 0.8, 1);
    if (justAbove.cover > 0) foundBottom = true;
    const low = heapCoverage(b, SKY_HEAP.baseDeg[0] + 0.12, 0, 0.8, 1);
    const high = heapCoverage(b, SKY_HEAP.baseDeg[0] + 0.75, 0, 0.8, 1);
    if (low.cover > 0.1 && high.cover > 0.1 && high.light > low.light) foundLightRise++;
  }
  assert(foundBottom, 'expected cloud above baseDeg[0]');
  assert(foundLightRise >= 5, `expected light to increase upward (${foundLightRise} bearings)`);

  // Rows = 2 skips row 2 (which starts at baseDeg[2] = 4.0 while rows 0 & 1 end by 2.1 + 1.2 * 2.5 = 5.1 deg).
  let row3High = 0;
  for (let b = 0; b < 360; b += 2) {
    assert.equal(heapCoverage(b, 5.2, 0, 0.9, 2).cover, 0);
    row3High += heapCoverage(b, 5.2, 0, 0.9, 3).cover;
  }
  assert(row3High > 0, '3 rows should reach above 5.2 deg');

  // Seamless across -180 / +180 degrees.
  for (const h of [1.4, 2.8, 5.1]) {
    for (const t of [0, 45, 200]) {
      const neg = heapCoverage(-180, h, t, 0.7, 3);
      const pos = heapCoverage(180, h, t, 0.7, 3);
      near(neg.cover, pos.cover, 1e-9);
      near(neg.light, pos.light, 1e-9);
      near(neg.haze, pos.haze, 1e-9);
    }
  }
});

test('a row is a bank of round heads on a flat base: bumpy outline, bounded height, clear gaps, own pattern per row and per turn', () => {
  for (let row = 0; row < SKY_HEAP.baseDeg.length; row++) {
    const cell = 360 / SKY_HEAP.towers[row], base = SKY_HEAP.baseDeg[row], step = cell / 40;
    assert(Number.isInteger(SKY_HEAP.towers[row]) && Number.isInteger(SKY_HEAP.towers[row] / SKY_HEAP.nodes[row]), 'whole cells and whole cells per bank node: no seam');
    const tops = [];
    for (let b = -180; b < 180; b += step) tops.push(heapRow(row, b, base + 0.001, 0, 0.55).top);
    const tallest = Math.max(...tops), covered = tops.filter(t => t > 0.06 * cell).length / tops.length;
    assert(tallest > 0.7 * cell && tallest <= SKY_HEAP.reach * cell, `row ${row}: tallest head ${tallest} of cell ${cell}`);
    assert(covered > 0.2 && covered < 0.75, `row ${row}: ${covered} of the horizon carries cloud at amount 0.55`);
    // Bumpy: inside the cloud the outline rises and falls again every degree or two, not once per bank.
    let peaks = 0;
    for (let i = 1; i < tops.length - 1; i++) if (tops[i] > 0.15 * cell && tops[i] > tops[i - 1] && tops[i] >= tops[i + 1]) peaks++;
    assert(peaks * cell / (360 * covered) > 0.8, `row ${row}: ${peaks} peaks over ${Math.round(360 * covered)} cloudy degrees`);
    // Round: a head falls away steeply at its side (a ridge of smooth noise never does).
    let steepest = 0;
    for (let i = 1; i < tops.length; i++) if (tops[i] > 0 && tops[i - 1] > 0) steepest = Math.max(steepest, Math.abs(tops[i] - tops[i - 1]) / step);
    assert(steepest > 1.5, `row ${row}: steepest side ${steepest} degrees of height per degree of bearing`);
    // Flat base: wherever the cloud is a quarter of a cell tall, it is whole right down to the base line, and gone just below it.
    for (let i = 0; i < tops.length; i += 7) if (tops[i] > 0.25 * cell) {
      const b = -180 + i * step;
      assert(heapRow(row, b, base + 0.05, 0, 0.55).inside > 0.95);
      assert.equal(heapRow(row, b, base - 0.05, 0, 0.55).inside, 0);
    }
    // The pattern drifts with time and differs between rows.
    const later = [], other = [];
    for (let b = -180; b < 180; b += step * 8) { later.push(heapRow(row, b, base + 0.001, 4000, 0.55).top); other.push(heapRow((row + 1) % 3, b, SKY_HEAP.baseDeg[(row + 1) % 3] + 0.001, 0, 0.55).top / (360 / SKY_HEAP.towers[(row + 1) % 3]) * cell); }
    const now = tops.filter((_, i) => i % 8 === 0), differs = list => list.some((t, i) => Math.abs(t - now[i]) > 0.1 * cell);
    assert(differs(later)); assert(differs(other));
  }
  // The lit top is brighter than the shaded base, on average over every cloudy bearing.
  let low = 0, high = 0, n = 0;
  for (let b = -180; b < 180; b += 0.25) {
    const top = heapRow(1, b, SKY_HEAP.baseDeg[1] + 0.001, 0, 0.55).top;
    if (top < 1) continue;
    low += heapRow(1, b, SKY_HEAP.baseDeg[1] + 0.08 * top, 0, 0.55).light; high += heapRow(1, b, SKY_HEAP.baseDeg[1] + 0.85 * top, 0, 0.55).light; n++;
  }
  assert(n > 50 && high / n > 0.8 && low / n < 0.45, `base ${low / n}, top ${high / n} over ${n} bearings`);
  // turn moves the whole pattern round the horizon.
  for (const [b, h] of [[-120, 1.6], [10, 2.9], [75, 5.5]]) assert.deepEqual(heapCoverage(b, h, 30, 0.55, 3, 140), heapCoverage(b + 140, h, 30, 0.55, 3, 0));
});

test("the rows' hash is their own three steps: the same numbers in the shader, 32-bit steps, even and unlinked on the rows' inputs", () => {
  // Recorded when the hash was made (W2c-33c). A change to any step or number moves these.
  assert.deepEqual([1, 2, 100, 117, 1000.13, 2900.71, 4339.59].map(x => +heapHash(x).toFixed(6)), [0.970034, 0.742857, 0.115719, 0.641312, 0.884382, 0.134884, 0.878986]);
  // The shader works the same three steps with the same three numbers, each step one sum and one product.
  assert(SKY_HEAP_GLSL.includes(`float kzHeapHash(float p) { p = fract(p * ${HEAP_HASH.step}); p = fract(p * (p + ${HEAP_HASH.fold[0]})); return fract(p * (p + ${HEAP_HASH.fold[1]})); }`));
  assert.equal(SKY_HEAP_GLSL.split('kzHeapHash(float p)').length, 2, 'one hash, written once');
  // The two fold numbers are exact in binary: a GPU and the mirror cannot read them differently.
  assert.deepEqual(HEAP_HASH.fold.map(Math.fround), [...HEAP_HASH.fold]);
  // The inputs the rows feed in: every cell of every kind of every row with its four draws, in cell order.
  const f32 = Math.fround, streams = [], cells = new Map();
  for (let row = 0; row < SKY_HEAP.towers.length; row++) for (const [kind, seed] of [['tower', 100], ['head', 400], ['bump', 700], ['fore', 900]]) for (const offset of [0.13, 0.37, 0.59, 0.71]) {
    const values = [];
    for (let i = 0; i < SKY_HEAP.towers[row] * SKY_HEAP[kind].cells; i++) values.push(heapHash(f32(i + 1000 * row + seed) + f32(offset)));
    streams.push(values);
    const key = row + kind; cells.set(key, [...(cells.get(key) ?? []), values]);
  }
  const all = streams.flat();
  assert.equal(all.length, 22272);
  for (const v of all) { assert(v >= 0 && v < 1); assert.equal(v, f32(v)); }
  // Even: sixteen equal bins each hold their share within a tenth.
  const bins = new Array(16).fill(0); for (const v of all) bins[Math.floor(v * 16)]++;
  for (const count of bins) assert(Math.abs(count / (all.length / 16) - 1) < 0.1, `bin ${count} of ${all.length / 16}`);
  // Unlinked: a cell tells nothing of its neighbours (one to four cells on), nor one of its draws of another.
  const link = (a, b) => {
    const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n; let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
    return Math.abs(ab / Math.sqrt(aa * bb)) * Math.sqrt(n); // in units of what chance gives
  };
  for (const values of streams) for (let lag = 1; lag <= 4; lag++) assert(link(values.slice(0, -lag), values.slice(lag)) < 3.5);
  for (const draws of cells.values()) for (let i = 0; i < draws.length; i++) for (let j = i + 1; j < draws.length; j++) assert(link(draws[i], draws[j]) < 3.5);
});

test('SKY_HEAP_GLSL has balanced braces, kzHeap-prefixed functions, and valid shader structure', () => {
  const stack = [];
  for (const ch of SKY_HEAP_GLSL) {
    if ('([{'.includes(ch)) stack.push(ch);
    else if (')]}'.includes(ch)) assert.equal(stack.pop(), '([{'[')]}'.indexOf(ch)]);
  }
  assert.equal(stack.length, 0);
  const fns = [...SKY_HEAP_GLSL.matchAll(/\b(?:void|float|vec[234])\s+([A-Za-z_]\w*)\s*\(/g)].map(m => m[1]);
  assert(fns.length >= 1);
  for (const name of fns) assert(name.startsWith('kzHeap'), `function ${name} must start with kzHeap`);
});

test('skyHeapMaterial and createKamakuraAtmosphere leave null/evening/dusk byte-identical and patch daylight maps', () => {
  const golden = kamakuraAtmosphere('golden', base());
  golden.sunDir = new THREE.Vector3(...golden.sunDir);
  const plainMat = kamakuraSkyMaterial(golden, { value: 0 }, null);
  const beforeShader = plainMat.fragmentShader;
  const beforeUniforms = Object.keys(plainMat.uniforms).sort();
  assert.equal(skyHeapMaterial(plainMat, null), plainMat);
  assert.equal(plainMat.fragmentShader, beforeShader);
  assert.deepEqual(Object.keys(plainMat.uniforms).sort(), beforeUniforms);
  plainMat.dispose();

  // Blue only: uSkyBlue patched, no heap cloud code injected.
  const blueOnly = skyHeapMaterial(kamakuraSkyMaterial(golden, { value: 0 }, null), { heap: 0, blue: 2 });
  assert(blueOnly.fragmentShader.includes('uSkyBlue'));
  assert(blueOnly.fragmentShader.includes('smoothstep(0.0, 0.22, h*uSkyBlue)'));
  assert(blueOnly.fragmentShader.includes('smoothstep(0.12, 0.85, h*uSkyBlue)'));
  assert(blueOnly.fragmentShader.includes('smoothstep(0.0, 0.09, abs(h)*uSkyBlue)'));
  assert(!blueOnly.fragmentShader.includes('kzHeap'));
  assert.equal(blueOnly.uniforms.uSkyBlue.value, 2);
  assert.equal(blueOnly.uniforms.uSkyHeap, undefined);
  blueOnly.dispose();

  // Heap only: kzHeap injected, no uSkyBlue injected.
  const heapOnly = skyHeapMaterial(kamakuraSkyMaterial(golden, { value: 0 }, null), { heap: 0.55, blue: 1 }, 3);
  assert(heapOnly.fragmentShader.includes('kzHeap'));
  assert(!heapOnly.fragmentShader.includes('uSkyBlue'));
  assert.equal(heapOnly.uniforms.uSkyHeap.value, 0.55);
  assert.equal(heapOnly.uniforms.uSkyRows.value, 3);
  assert.equal(heapOnly.uniforms.uSkyTurn.value, 0);
  const turned = skyHeapMaterial(kamakuraSkyMaterial(golden, { value: 0 }, null), { heap: 0.55, blue: 1, turn: 140 }, 3);
  assert.equal(turned.uniforms.uSkyTurn.value, 140);
  assert.equal(turned.fragmentShader, heapOnly.fragmentShader);
  turned.dispose();
  assert.equal(heapOnly.uniforms.uSkyBlue, undefined);
  heapOnly.dispose();

  // Full integration across times of day.
  for (const time of ['morning', 'noon', 'golden', 'evening', 'dusk']) {
    const plain = createKamakuraAtmosphere({ scene: new THREE.Scene(), renderer: rendererStub(), search: '?time=' + time });
    const withNull = createKamakuraAtmosphere({ scene: new THREE.Scene(), renderer: rendererStub(), search: '?time=' + time, mapSky: null });
    assert.equal(withNull.atmosphere.sky.material.fragmentShader, plain.atmosphere.sky.material.fragmentShader);
    assert.deepEqual(Object.keys(withNull.atmosphere.sky.material.uniforms).sort(), Object.keys(plain.atmosphere.sky.material.uniforms).sort());

    const withSky = createKamakuraAtmosphere({ scene: new THREE.Scene(), renderer: rendererStub(), search: '?time=' + time, mapSky: { heap: 0.55, blue: 2 } });
    const skyMat = withSky.atmosphere.sky.material;
    if (time === 'evening' || time === 'dusk') {
      assert.equal(skyMat.fragmentShader, plain.atmosphere.sky.material.fragmentShader);
      assert(!skyMat.fragmentShader.includes('kzHeap'));
      assert(!skyMat.fragmentShader.includes('uSkyBlue'));
    } else {
      assert(skyMat.fragmentShader.includes('kzHeap'));
      assert(skyMat.fragmentShader.includes('uSkyBlue'));
      assert.equal(skyMat.uniforms.uSkyHeap.value, 0.55);
      assert.equal(skyMat.uniforms.uSkyBlue.value, 2);
      assert.equal(skyMat.uniforms.uSkyRows.value, 3);
      withSky.setAdapt({ shadows: true, scale: 0.7 });
      assert.equal(skyMat.uniforms.uSkyRows.value, 2);
      withSky.setAdapt({ shadows: true, scale: 1 });
      assert.equal(skyMat.uniforms.uSkyRows.value, 3);
    }
    plain.dispose(); withNull.dispose(); withSky.dispose();
  }

  // Light quality starts at 2 rows.
  const light = createKamakuraAtmosphere({ scene: new THREE.Scene(), renderer: rendererStub(), search: '?time=morning', quality: 'light', mapSky: { heap: 0.55, blue: 2 } });
  assert.equal(light.atmosphere.sky.material.uniforms.uSkyRows.value, 2);
  light.dispose();

  // Direct byte-identity check against atmosphere.js skyMaterial when mapSky is absent.
  const raw = skyMaterial(golden, { value: 0 });
  const ctrl = createKamakuraAtmosphere({ scene: new THREE.Scene(), renderer: rendererStub(), search: '?time=golden', mapSky: null });
  assert.equal(ctrl.atmosphere.sky.material.fragmentShader, raw.fragmentShader);
  raw.dispose(); ctrl.dispose();

  assert.match(source('world-kamakura.js'), /mapSky: skyOf\(data\.meta, search\)/);

  // Missing shader anchors throw.
  assert.throws(() => skyHeapMaterial({ fragmentShader: 'void main(){}', uniforms: {} }, { heap: 0, blue: 2 }), /Sky blue anchor missing/);
  assert.throws(() => skyHeapMaterial({ fragmentShader: 'void main(){}', uniforms: {} }, { heap: 0.5, blue: 1 }), /Sky heap anchor missing/);
});

test('a map without a sky value keeps the sky main had: every time of day, with the clouds off and with a placed sun', () => {
  // Recorded on main before the heap rows were added (W2c-33c): 16 hex digits of sha256 over the vertex and fragment text,
  // then the number of uniforms. Comparing this branch with itself would pass even if both sides had changed.
  // A change meant for every map's sky must record new ones.
  const LEGACY = {
    'morning/plain': 'e1840ffc3969e8ce:8', 'morning/clouds2=0': 'e1840ffc3969e8ce:8', 'morning/disc': 'ed88374460f1df45:14',
    'noon/plain': '697f8d86c0a9f35d:8', 'noon/clouds2=0': '697f8d86c0a9f35d:8', 'noon/disc': 'd897d16db3120ba9:14',
    'golden/plain': '10501eff2f265fb3:8', 'golden/clouds2=0': '10501eff2f265fb3:8', 'golden/disc': 'f67d05ff1d33e742:14',
    'evening/plain': 'd136a50e202bbbc3:11', 'evening/clouds2=0': '2cf24a411598db35:8', 'evening/disc': 'dfd5be364cd45b97:17',
    'dusk/plain': '949ba1bb9bb46506:17', 'dusk/clouds2=0': 'f7e51186c7b46983:14', 'dusk/disc': '949ba1bb9bb46506:17',
  };
  const fingerprint = m => createHash('sha256').update(m.vertexShader + '\n@@\n' + m.fragmentShader).digest('hex').slice(0, 16) + ':' + Object.keys(m.uniforms).length;
  let checked = 0;
  for (const time of ['morning', 'noon', 'golden', 'evening', 'dusk']) for (const [tag, extra, sunPlace] of [['plain', '', undefined], ['clouds2=0', '&clouds2=0', undefined], ['disc', '', { disc: 6 }]]) {
    // No value, null, and a value that asks for nothing (no heap, the plain blue: skyOf gives null for it, a direct caller may not).
    for (const mapSky of [undefined, null, { heap: 0, blue: 1 }, { heap: 0, blue: 1, turn: 90 }]) {
      const a = createKamakuraAtmosphere({ scene: new THREE.Scene(), renderer: rendererStub(), search: '?time=' + time + extra, ...(sunPlace ? { sunPlace } : {}), ...(mapSky === undefined ? {} : { mapSky }) });
      assert.equal(fingerprint(a.atmosphere.sky.material), LEGACY[`${time}/${tag}`], `${time}/${tag} ${JSON.stringify(mapSky)}`);
      a.dispose(); checked++;
    }
  }
  assert.equal(checked, 60);
});

test('sky heap shader compiles with glslc when available (plain daylight and with visual sun disc)', t => {
  const version = spawnSync('glslc', ['--version'], { encoding: 'utf8' });
  if (version.error?.code === 'ENOENT') return t.skip('glslc unavailable');
  assert.equal(version.status, 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-heap-glsl-'));
  const morning = kamakuraAtmosphere('morning', base());
  morning.sunDir = new THREE.Vector3(...morning.sunDir);
  const mats = [
    skyHeapMaterial(kamakuraSkyMaterial(morning, { value: 0 }, null), { heap: 0.55, blue: 2 }, 3),
    skyHeapMaterial(kamakuraSkyMaterial(morning, { value: 0 }, { enabled: true, dir: morning.sunDir.toArray() }), { heap: 0.55, blue: 2 }, 2),
  ];
  try {
    mats.forEach((mat, i) => {
      const file = path.join(dir, `sky-heap-${i}.frag`);
      fs.writeFileSync(file, '#version 310 es\nprecision highp float;\n#define varying in\nout vec4 skyOut;\n#define gl_FragColor skyOut\n' + mat.fragmentShader);
      const result = spawnSync('glslc', ['--target-env=opengl', '-fauto-bind-uniforms', '-fauto-map-locations', file, '-o', path.join(dir, `out-${i}.spv`)], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
    });
  } finally {
    for (const mat of mats) mat.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
