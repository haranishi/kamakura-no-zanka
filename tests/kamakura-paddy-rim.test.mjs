// W2c-46 (requirement WW31): the paddy water's rim (PADDY_RIM in dist/valley/kamakura-paddy-water.js), on a map that asks for
// it with meta.paddy.rim. From fuchu's overlook the shine's far bund band, faded in from the waterline, read as a blurred,
// see-through edge (two critics of two). With the rim the water meets its bund in a hard line on every side, and the far bund's
// band is one even shade with a sharp inner edge. Maps without the key, and `&paddyrim=0`, keep the shine's water.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PADDY_RIM, PADDY_SHINE, validatePaddy, paddyRimEnabled } from '../dist/valley/kamakura-paddy-water.js';
import { PADDY_SHINE_BANK, PADDY_RIM_BANK, PADDY_RIM_LIGHT, paddyLightChunk } from '../dist/valley/kamakura-paddy-water-view.js';
import { glslLint } from './helpers/kamakura-glsl-lint.mjs';
import { paddyLayer, compile } from './helpers/kamakura-water-fingerprint.mjs';
import { MAP as FUCHU } from '../tools/worlds/fuchu.mjs';

const RIM_META = { paddy: { water: true, rows_m: 0.35, rim: true } };

test('meta.paddy.rim is true or absent; the rim is on only where a map asks for it, with the shine, unless &paddyrim=0', () => {
  validatePaddy({ water: true, rim: true });
  for (const bad of [{ water: true, rim: false }, { water: true, rim: 1 }, { water: true, rim: 'yes' }]) assert.throws(() => validatePaddy(bad), JSON.stringify(bad));
  const rim = { water: true, rim: true };
  assert.equal(paddyRimEnabled(rim, ''), true);
  assert.equal(paddyRimEnabled(rim, '?time=golden&fly=1'), true);
  for (const search of ['?paddyrim=0', '?paddyshine=0', '?paddysheen=0']) assert.equal(paddyRimEnabled(rim, search), false, search);
  for (const paddy of [undefined, { water: true }, { water: true, rows_m: 0.25 }]) assert.equal(paddyRimEnabled(paddy, ''), false);
  assert.equal(FUCHU.meta.paddy.rim, true, 'fuchu asks for the rim');
});

test('without the rim the light is the shine\'s, to the letter; with it, the band made sharp and the foot added after the mirror', () => {
  for (const dusk of [false, true]) {
    const shine = paddyLightChunk({ sheen: true, shine: true, dusk });
    assert.equal(paddyLightChunk({ sheen: true, shine: true, dusk, rim: false }), shine);
    let bank = PADDY_SHINE_BANK;
    for (const [from, to] of PADDY_RIM_BANK) {
      assert.equal(bank.split(from).length, 2, from);
      bank = bank.replace(from, to);
    }
    const rim = paddyLightChunk({ sheen: true, shine: true, dusk, rim: true });
    const anchor = '  if (uPaddyDebug > 0.5) {';
    assert.equal(rim, shine.replace(PADDY_SHINE_BANK, bank).replace(anchor, PADDY_RIM_LIGHT + anchor));
  }
  // The rim needs the shine's waterlines: without the shine it does nothing.
  assert.equal(paddyLightChunk({ sheen: true, shine: false, rim: true }), paddyLightChunk({ sheen: true, shine: false }));
  assert.equal(paddyLightChunk({ sheen: false, rim: true }), paddyLightChunk({ sheen: false }));
});

test('the rim\'s numbers: a bund foot a hand and a half wide, pale earth, never under two pixels; a lighter band than the shine\'s', () => {
  assert(PADDY_RIM.m >= 0.25 && PADDY_RIM.m <= 0.5, `${PADDY_RIM.m} m`);
  assert(PADDY_RIM.minPx >= 2, 'at least two pixels on the far plots');
  const [r, g, b] = PADDY_RIM.color;
  assert(r > g && g > b, 'earth, warm');
  assert(PADDY_RIM.shade < PADDY_SHINE.shade);
  assert(PADDY_RIM_LIGHT.includes(`max(vec4(${PADDY_RIM.m.toFixed(2)}), paddyRimPx * ${PADDY_RIM.minPx.toFixed(1)})`));
  assert(PADDY_RIM_LIGHT.includes('diffuseColor.a = max(diffuseColor.a, paddyRim);'), 'opaque where it is drawn');
  glslLint(PADDY_RIM_LIGHT + PADDY_RIM_BANK.map(p => p[1]).join(' + '), new Set(['float', 'vec3', 'vec4', 'vPaddyBank', 'outgoingLight', 'diffuseColor', 'a',
    'uPaddyDay', 'paddyBandM', 'paddyBank']));
});

test('a layer with the rim compiles it and keys its own program; without the key the program is the shine\'s', () => {
  const on = paddyLayer({ meta: RIM_META }), off = paddyLayer({ meta: RIM_META, search: '?paddyrim=0' }), plain = paddyLayer();
  assert.equal(on.waterMesh.material.customProgramCacheKey(), 'kamakura-paddy-water-v2-sheen-40-shine-41-rim-46');
  assert.equal(off.waterMesh.material.customProgramCacheKey(), 'kamakura-paddy-water-v2-sheen-40-shine-41');
  assert.equal(plain.waterMesh.material.customProgramCacheKey(), 'kamakura-paddy-water-v2-sheen-40-shine-41');
  const son = compile(on.waterMesh.material, 'standard'), soff = compile(off.waterMesh.material, 'standard'), splain = compile(plain.waterMesh.material, 'standard');
  assert(son.fragmentShader.includes(PADDY_RIM_LIGHT));
  assert(!soff.fragmentShader.includes('paddyRim'));
  assert.equal(soff.fragmentShader, splain.fragmentShader);
  assert.equal(son.vertexShader, soff.vertexShader, 'the rim adds nothing to the vertex: it uses the shine\'s waterlines');
  for (const layer of [on, off, plain]) layer.dispose();
});
