// W2c-40: the paddy water's sky sheen (PADDY_SHEEN in dist/valley/kamakura-paddy-water.js). From fuchu's overlook in the
// golden light the plots read as flat grey-green boards, half see-through near the overlook; with the sheen the water
// mirrors the sky dome's own grade. `&paddysheen=0` hands the GPU main's paddy: tests/kamakura-water-look.test.mjs compares
// it with the prints recorded on main.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PADDY, PADDY_SHEEN, paddySheenEnabled } from '../dist/valley/kamakura-paddy-water.js';
import { PADDY_SHEEN_ANCHOR, PADDY_SHEEN_PARS, PADDY_SHEEN_LIGHT, PADDY_WATER_LIGHT } from '../dist/valley/kamakura-paddy-water-view.js';
import { KAMAKURA_TIMES } from '../dist/valley/kamakura-atmosphere.js';
import { PADDY_ROWS_PLAIN_GLSL, PADDY_ROWS_COARSE_GLSL } from '../dist/valley/kamakura-water-look.js';
import { glslLint } from './helpers/kamakura-glsl-lint.mjs';
import { THREE } from './helpers/tree-modules.mjs';
import { paddyLayer, compile, uniformList, attributeList } from './helpers/kamakura-water-fingerprint.mjs';

test('the sheen is on unless the address says &paddysheen=0', () => {
  for (const search of [undefined, '', '?paddysheen=1', '?paddysheen=', '?paddyrows=0&waterlook=0']) assert.equal(paddySheenEnabled(search), true, String(search));
  for (const search of ['?paddysheen=0', '?time=golden&paddysheen=0&fly=1']) assert.equal(paddySheenEnabled(search), false, search);
});

test('with the sheen the water program gains its lines once, right before the debug colour, and a key of its own; the rest is main\'s', () => {
  for (const [options, key] of [
    [{}, 'kamakura-paddy-water-v2-sheen-40'],
    [{ quality: 'light' }, 'kamakura-paddy-water-v2-sheen-40'],
    [{ meta: { water_look: { rows: true } } }, 'kamakura-paddy-water-v2-rows-33f-sheen-40'],
  ]) {
    const on = paddyLayer(options), off = paddyLayer({ ...options, search: '?paddysheen=0' });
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
    // Main's uniforms, then the sky dome's mid and zenith; the geometry and the rice are untouched.
    assert.deepEqual(uniformList(son.uniforms).slice(0, -2), uniformList(soff.uniforms));
    assert.deepEqual(Object.keys(son.uniforms).slice(-2), ['uPaddySkyMid', 'uPaddySkyZenith']);
    assert.deepEqual(attributeList(on.waterMesh.geometry), attributeList(off.waterMesh.geometry));
    const ron = compile(on.seedlingMesh.material, 'lambert'), roff = compile(off.seedlingMesh.material, 'lambert');
    assert.equal(ron.vertexShader + ron.fragmentShader, roff.vertexShader + roff.fragmentShader);
    assert.equal(on.seedlingMesh.material.customProgramCacheKey(), off.seedlingMesh.material.customProgramCacheKey());
    on.dispose(); off.dispose();
  }
  assert.equal(PADDY_WATER_LIGHT.split(PADDY_SHEEN_ANCHOR).length, 2, 'the anchor is the debug colour\'s own line');
});

test('the sheen mirrors the time of day\'s own sky: mid and zenith from the preset, the low sky as the calm water\'s', () => {
  const linear = hex => new THREE.Color(hex).toArray();
  for (const time of ['golden', 'morning', 'noon']) {
    const layer = paddyLayer({ search: `?time=${time}` }), u = layer.waterUniforms, sky = KAMAKURA_TIMES[time];
    assert.deepEqual(u.uPaddySkyMid.value.toArray(), linear(sky.mid), time);
    assert.deepEqual(u.uPaddySkyZenith.value.toArray(), linear(sky.zenith), time);
    assert.deepEqual(u.uPaddySkyHorizon.value.toArray(), linear(sky.horizon), time);
    layer.dispose();
  }
  // The low sky the reflection starts from is kzCalmShade's (horizon, then the haze toward or away from the sun).
  assert(PADDY_SHEEN_LIGHT.includes('mix(uPaddySkyHorizon, mix(uPaddySkyCool, uPaddySkyWarm, pow(paddySunward, 2.2)), 0.65)'));
  // and the grade over it is the sky dome's (atmosphere.js): mid over the first 0.22 of the rise, zenith from 0.12 to 0.85.
  assert(PADDY_SHEEN_LIGHT.includes('smoothstep(0.0, 0.22, paddyRise)') && PADDY_SHEEN_LIGHT.includes('smoothstep(0.12, 0.85, paddyRise)'));
});

test('the sheen\'s shares: none at a walker\'s feet, whole past 20 m; the sky takes at least the floor, more the flatter the look', () => {
  const { nearM, floor, body, patchM, patch, alpha } = PADDY_SHEEN;
  // The constants are the shader's.
  for (const piece of [
    `smoothstep(${nearM[0].toFixed(1)}, ${nearM[1].toFixed(1)}, paddyRange)`, `mix(${floor.toFixed(2)}, 1.0, paddySchlick)`,
    `(1.0 + ${patch.toFixed(2)} * (2.0 * shoreNoise(vPaddyWorld.xz / ${patchM.toFixed(1)}) - 1.0))`, `outgoingLight * ${body.toFixed(2)}`,
    `paddySheen * ${alpha.toFixed(2)}`, 'float paddySchlick = 0.02 + 0.98 * pow(1.0 - clamp(abs(paddyEye.y), 0.0, 1.0), 5.0);',
  ]) assert(PADDY_SHEEN_LIGHT.includes(piece), piece);
  // No edge of its own: the distance from the bund is 0 on a plot's outline, so in a corner cell one of the two triangles is
  // all edge, and anything keyed to that distance within a cell drew triangles there.
  assert(!PADDY_SHEEN_LIGHT.includes('vPaddyShore'));
  // The same sums on the CPU.
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const sheen = range => smooth(nearM[0], nearM[1], range);
  const mirror = (dip, noise) => Math.min(1, Math.max(0, (floor + (1 - floor) * (0.02 + 0.98 * (1 - dip) ** 5)) * (1 + patch * (2 * noise - 1))));
  // The water within 8 m of the eye is W2c-39's (a walker sees the mud through it); from 20 m it is the sheen's.
  for (const r of [0, 3, nearM[0]]) assert.equal(sheen(r), 0, `${r} m`);
  for (const r of [nearM[1], 35, 150]) assert.equal(sheen(r), 1, `${r} m`);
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
  const known = new Set(['float', 'vec3', 'paddyEye', 'paddyWorldN', 'SUN_DIR_W', 'uPaddySkyHorizon', 'uPaddySkyCool', 'uPaddySkyWarm',
    'uPaddySkyMid', 'uPaddySkyZenith', 'vPaddyWorld', 'paddyRange', 'outgoingLight', 'diffuseColor', 'uniform']);
  glslLint(PADDY_SHEEN_PARS + PADDY_SHEEN_LIGHT, known);
});
