// W2c-40: the paddy water's sky sheen (PADDY_SHEEN in dist/valley/kamakura-paddy-water.js). From fuchu's overlook in the
// golden light the plots read as flat grey-green boards, half see-through near the overlook; with the sheen the water
// mirrors the sky dome's own grade. `&paddysheen=0` hands the GPU main's paddy: tests/kamakura-water-look.test.mjs compares
// it with the prints recorded on main. W2c-41 (review of W2c-40): the grade is the dome's line for line, the map's
// blueness included, and the sheen comes in by the straight distance from the eye. The sheen alone is `&paddyshine=0`
// (W2c-41's shine rides on it: tests/kamakura-paddy-shine.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PADDY, PADDY_SHEEN, paddySheenEnabled } from '../dist/valley/kamakura-paddy-water.js';
import { PADDY_SHEEN_ANCHOR, PADDY_SHEEN_PARS, PADDY_SHEEN_LIGHT, PADDY_WATER_LIGHT, paddyLightChunk } from '../dist/valley/kamakura-paddy-water-view.js';
import { KAMAKURA_TIMES, kamakuraAtmosphere } from '../dist/valley/kamakura-atmosphere.js';
import { PADDY_ROWS_PLAIN_GLSL, PADDY_ROWS_COARSE_GLSL } from '../dist/valley/kamakura-water-look.js';
import { glslLint } from './helpers/kamakura-glsl-lint.mjs';
import { THREE, load } from './helpers/tree-modules.mjs';
import { paddyLayer, compile, uniformList, attributeList } from './helpers/kamakura-water-fingerprint.mjs';

const { LEGACY_ATMOS: ATMOS } = await load('atmosphere.js');
const { kamakuraSkyMaterial, skyHeapMaterial } = await load('kamakura-atmosphere-view.js');
const SHEEN_ONLY = 'paddyshine=0';
const SHEEN_UNIFORMS = ['uPaddySkyMid', 'uPaddySkyZenith', 'uPaddyHazeSun', 'uPaddySkyBlue', 'uPaddyHazeExp'];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

test('the sheen is on unless the address says &paddysheen=0', () => {
  for (const search of [undefined, '', '?paddysheen=1', '?paddysheen=', '?paddyrows=0&waterlook=0', '?paddyshine=0']) assert.equal(paddySheenEnabled(search), true, String(search));
  for (const search of ['?paddysheen=0', '?time=golden&paddysheen=0&fly=1']) assert.equal(paddySheenEnabled(search), false, search);
});

test('with the sheen the water program gains its lines once, right before the debug colour, and a key of its own; the rest is main\'s', () => {
  for (const [options, key] of [
    [{}, 'kamakura-paddy-water-v2-sheen-40'],
    [{ quality: 'light' }, 'kamakura-paddy-water-v2-sheen-40'],
    [{ meta: { water_look: { rows: true } } }, 'kamakura-paddy-water-v2-rows-33f-sheen-40'],
  ]) {
    const on = paddyLayer({ ...options, search: '?' + SHEEN_ONLY }), off = paddyLayer({ ...options, search: '?paddysheen=0' });
    const son = compile(on.waterMesh.material, 'standard'), soff = compile(off.waterMesh.material, 'standard'), fs = son.fragmentShader;
    assert.equal(on.waterMesh.material.customProgramCacheKey(), key);
    assert.equal(off.waterMesh.material.customProgramCacheKey(), key.replace('-sheen-40', ''));
    assert.equal(fs.split(PADDY_SHEEN_LIGHT).length, 2);
    assert.equal(fs.split(PADDY_SHEEN_PARS).length, 2);
    assert.equal(fs.replace(PADDY_SHEEN_LIGHT, '').replace(PADDY_SHEEN_PARS, ''), soff.fragmentShader, JSON.stringify(options));
    assert.equal(son.vertexShader, soff.vertexShader);
    // After everything W2c-39 lays on the water (the hill's alpha last), before the debug colour, which stays the last word.
    const hill = `diffuseColor.a = max(diffuseColor.a, paddyStripeFade * ${PADDY.hillAlpha.toFixed(2)});`;
    assert(fs.indexOf(hill) < fs.indexOf(PADDY_SHEEN_LIGHT));
    assert.equal(fs.indexOf(PADDY_SHEEN_LIGHT) + PADDY_SHEEN_LIGHT.length, fs.indexOf(PADDY_SHEEN_ANCHOR));
    assert(fs.includes(options.meta ? PADDY_ROWS_COARSE_GLSL : PADDY_ROWS_PLAIN_GLSL), 'the rows look still swaps its line');
    // Main's uniforms, then the sky dome's mid, zenith, haze sun, blueness and haze exponent; the geometry and the rice are untouched.
    assert.deepEqual(uniformList(son.uniforms).slice(0, -SHEEN_UNIFORMS.length), uniformList(soff.uniforms));
    assert.deepEqual(Object.keys(son.uniforms).slice(-SHEEN_UNIFORMS.length), SHEEN_UNIFORMS);
    assert.deepEqual(attributeList(on.waterMesh.geometry), attributeList(off.waterMesh.geometry));
    const ron = compile(on.seedlingMesh.material, 'lambert'), roff = compile(off.seedlingMesh.material, 'lambert');
    assert.equal(ron.vertexShader + ron.fragmentShader, roff.vertexShader + roff.fragmentShader);
    assert.equal(on.seedlingMesh.material.customProgramCacheKey(), off.seedlingMesh.material.customProgramCacheKey());
    on.dispose(); off.dispose();
  }
  assert.equal(PADDY_WATER_LIGHT.split(PADDY_SHEEN_ANCHOR).length, 2, 'the anchor is the debug colour\'s own line');
  assert.equal(paddyLightChunk({ sheen: false, shine: true }), PADDY_WATER_LIGHT);
  assert.equal(paddyLightChunk({ sheen: true, shine: false }), PADDY_WATER_LIGHT.replace(PADDY_SHEEN_ANCHOR, PADDY_SHEEN_LIGHT + PADDY_SHEEN_ANCHOR));
});

test('the sheen mirrors the time of day\'s own sky: mid, zenith, haze and its sun from the preset', () => {
  const linear = hex => new THREE.Color(hex).toArray();
  for (const time of ['golden', 'morning', 'noon']) {
    const layer = paddyLayer({ search: `?time=${time}` }), u = layer.waterUniforms, sky = KAMAKURA_TIMES[time];
    assert.deepEqual(u.uPaddySkyMid.value.toArray(), linear(sky.mid), time);
    assert.deepEqual(u.uPaddySkyZenith.value.toArray(), linear(sky.zenith), time);
    assert.deepEqual(u.uPaddySkyHorizon.value.toArray(), linear(sky.horizon), time);
    assert.deepEqual(u.uPaddySkyCool.value.toArray(), linear(sky.hazeCool), time);
    assert.deepEqual(u.uPaddySkyWarm.value.toArray(), linear(sky.hazeWarm), time);
    assert.equal(u.uPaddyHazeExp.value, sky.hazeExp, time);
    assert.deepEqual(u.uPaddyHazeSun.value.toArray(), sky.sunDir, time);
    layer.dispose();
  }
});

test('the blueness is the dome\'s: the map\'s outside the evening, the address\'s within range, and 1 without a map sky', () => {
  const sky = { heap: 0.55, blue: 2, turn: 225 };
  for (const [meta, search, blue] of [
    [{ sky }, '?time=golden', 2], [{ sky }, '?time=noon', 2], [{ sky }, '?time=golden&skyblue=3', 3], [{ sky }, '?time=golden&skyblue=0.5', 2],
    [{ sky }, '?time=evening', 1], [{ sky }, '?time=dusk', 1], [{ sky: { heap: 0.55 } }, '?time=golden', 1], [{}, '?time=golden', 1],
  ]) {
    const layer = paddyLayer({ meta, search });
    assert.equal(layer.waterUniforms.uPaddySkyBlue.value, blue, JSON.stringify([meta, search]));
    layer.dispose();
  }
});

test('the sheen\'s grade is the sky dome\'s, line for line (Codex review of W2c-40: at a rise of 0.11 the dome was at mid, the water half way)', () => {
  // The dome as fuchu draws it: golden, blue 2 (skyHeapMaterial patches the three steps).
  const golden = kamakuraAtmosphere('golden', { ...ATMOS, sunDir: ATMOS.sunDir.toArray() });
  golden.sunDir = new THREE.Vector3(...golden.sunDir);
  const dome = skyHeapMaterial(kamakuraSkyMaterial(golden, { value: 0 }, null), { heap: 0, blue: 2 }).fragmentShader;
  const rename = line => line.trim().replace(/abs\(h\)\*uSkyBlue|h\*uSkyBlue/g, 'paddyH').replace(/\bvec3 col\b/, 'vec3 paddySky')
    .replace(/\bcol\b/g, 'paddySky').replace(/\bhz\b/g, 'paddyHz').replace(/\bmid\b/g, 'uPaddySkyMid').replace(/\bzenith\b/g, 'uPaddySkyZenith');
  const steps = ['vec3 col = mix(hz, mid,', 'col = mix(col, zenith,', 'col = mix(col, hz, (1.0 - smoothstep(0.0, 0.09'];
  for (const start of steps) {
    const line = dome.split('\n').find(l => l.trim().startsWith(start));
    assert(line, start);
    assert(PADDY_SHEEN_LIGHT.includes(rename(line)), rename(line));
  }
  // Its haze: toward the atmosphere's own sun, by the preset's exponent.
  const haze = dome.split('\n').find(l => l.includes('float s = dot(normalize(dir.xz + 1e-5), normalize(SUN_XZ))'));
  assert(haze && haze.includes('* 0.5 + 0.5'));
  assert(dome.includes(`pow(max(s, 0.0), ${golden.hazeExp.toFixed(3)})`));
  assert(PADDY_SHEEN_LIGHT.includes('float paddyHazeAt = dot(normalize(paddyRay.xz + 0.00001), normalize(uPaddyHazeSun.xz + 0.00001)) * 0.5 + 0.5;'));
  assert(PADDY_SHEEN_LIGHT.includes('vec3 paddyHz = mix(uPaddySkyCool, uPaddySkyWarm, pow(max(paddyHazeAt, 0.0), uPaddyHazeExp));'));
  // The rise is the dome's h (never below 0 on the water, so abs(h) is h), times the blueness.
  assert(PADDY_SHEEN_LIGHT.includes('float paddyRise = clamp(paddyRay.y, 0.0, 1.0);') && PADDY_SHEEN_LIGHT.includes('float paddyH = paddyRise * uPaddySkyBlue;'));
  // The review's case: a rise of 0.11 under fuchu's blue 2 is wholly the mid sky on the dome, and now on the water (W2c-40's
  // water, without the blueness, was half way there).
  assert.equal(smooth(0, 0.22, 0.11 * 2), 1);
  assert.equal(smooth(0, 0.22, 0.11), 0.5);
});

test('the sheen\'s shares: none at a walker\'s feet, whole past 20 m from the eye in a straight line; the sky takes at least the floor', () => {
  const { nearM, floor, body, patchM, patch, alpha } = PADDY_SHEEN;
  // The constants are the shader's.
  for (const piece of [
    `smoothstep(${nearM[0].toFixed(1)}, ${nearM[1].toFixed(1)}, length(vPaddyWorld - cameraPosition))`, `mix(${floor.toFixed(2)}, 1.0, paddySchlick)`,
    `(1.0 + ${patch.toFixed(2)} * (2.0 * shoreNoise(vPaddyWorld.xz / ${patchM.toFixed(1)}) - 1.0))`, `outgoingLight * ${body.toFixed(2)}`,
    `paddySheen * ${alpha.toFixed(2)}`, 'float paddySchlick = 0.02 + 0.98 * pow(1.0 - clamp(abs(paddyEye.y), 0.0, 1.0), 5.0);',
  ]) assert(PADDY_SHEEN_LIGHT.includes(piece), piece);
  // Not the distance in plan (paddyRange): straight under an eye 100 m up it is 0, and the water there had no sheen.
  assert(!/smoothstep\([^;]*paddyRange\)/.test(PADDY_SHEEN_LIGHT));
  // No edge of its own: the distance from the bund is 0 on a plot's outline, so in a corner cell one of the two triangles is
  // all edge, and anything keyed to that distance within a cell drew triangles there.
  assert(!PADDY_SHEEN_LIGHT.includes('vPaddyShore'));
  // The same sums on the CPU.
  const sheen = (plan, up) => smooth(nearM[0], nearM[1], Math.hypot(plan, up));
  const mirror = (dip, noise) => Math.min(1, Math.max(0, (floor + (1 - floor) * (0.02 + 0.98 * (1 - dip) ** 5)) * (1 + patch * (2 * noise - 1))));
  // The water within 8 m of a walker's eye is W2c-39's (a walker sees the mud through it); from 20 m it is the sheen's.
  for (const r of [0, 3, nearM[0] - 1.6]) assert.equal(sheen(r, 1.6), 0, `${r} m`);
  for (const r of [nearM[1], 35, 150]) assert.equal(sheen(r, 1.6), 1, `${r} m`);
  // Straight under an eye 100 m up, and under the overlooks (47 m), the water is whole sheen.
  assert.equal(sheen(0, 100), 1);
  assert.equal(sheen(0, 47), 1);
  assert(nearM[1] <= 25, 'the overlooks\' nearest plots (25 m and more) get the whole sheen');
  // From the overlooks (the look dips 0.11 to 0.47) the sky takes half the water or more, more the flatter the look.
  for (const noise of [0, 0.5, 1]) {
    let last = Infinity;
    for (const dip of [0.11, 0.2, 0.3, 0.47, 1]) {
      const m = mirror(dip, noise);
      assert(m >= floor * (1 - patch) - 1e-12 && m <= 1 && m <= last + 1e-12, `dip ${dip} noise ${noise}`);
      last = m;
    }
  }
  assert(floor * (1 - patch) >= 0.4 && body < 1 && alpha >= PADDY.hillAlpha);
});

test('the sheen\'s GLSL: balanced, float literals only, every name declared or main\'s', () => {
  const known = new Set(['float', 'vec3', 'vec2', 'paddyEye', 'paddyWorldN', 'SUN_DIR_W', 'uPaddySkyHorizon', 'uPaddySkyCool', 'uPaddySkyWarm',
    'uPaddySkyMid', 'uPaddySkyZenith', 'uPaddyHazeSun', 'uPaddySkyBlue', 'uPaddyHazeExp', 'vPaddyWorld', 'cameraPosition', 'outgoingLight',
    'diffuseColor', 'uniform', 'reflect', 'clamp', 'dot', 'normalize', 'mix', 'pow', 'max', 'smoothstep', 'length', 'abs', 'shoreNoise']);
  glslLint(PADDY_SHEEN_PARS + PADDY_SHEEN_LIGHT, known);
});
