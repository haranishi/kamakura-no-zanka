// W2c-33h: meta.veg_look.light (foliage light and dark). Without it, the foliage shader must be main's to the byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { THREE, load } from './helpers/tree-modules.mjs';
import { wind, stubRenderer } from './helpers/tree-field.mjs';
import { compile } from './helpers/kamakura-water-fingerprint.mjs';
import { vegLightPrint, vegPrint, standPrint, vegFamilies, standPrepared, LOOKS } from './helpers/kamakura-veg-light-fingerprint.mjs';
import { validateVegLook, vegLookOf } from '../dist/valley/kamakura-tree-forms.js';
import { crownGradient, vegVariation, leafLightGain, boardCrownNormal, LEAF_GAIN, LEAF_WARM, LEAF_SHADOW_KEEP, LEAF_CROWN_MIX, BOARD_CROWN, applyVegLook } from '../dist/valley/kamakura-veg-look.js';

const { buildKamakuraVeg } = await load('kamakura-veg-view.js');
const { buildKamakuraStands } = await load('kamakura-stand-view.js');
const { treeMaterials } = await load('tree-materials.js');
const { treeGeometry } = await load('tree-geometry.js');
const sunDir = new THREE.Vector3(0.4, 0.7, 0.5).normalize();
const count = (text, part) => text.split(part).length - 1;

// Recorded on main (ed7aa7e) with tests/helpers/kamakura-veg-light-fingerprint.mjs before light existed.
const MAIN = Object.freeze({
  'veg:none/standard/default': 'fec1edd20a3bf997', 'stand:none/standard/default': '689658dbea7a7631',
  'veg:none/standard/?veg6=0': '16e96f0e417f7b82', 'stand:none/standard/?veg6=0': '1c6ed66ad8ce9492',
  'veg:none/standard/?stands2=0&canopy=0': 'fec1edd20a3bf997', 'stand:none/standard/?stands2=0&canopy=0': '2f6bb207b8c9c86f',
  'veg:none/light/default': '715d0316992a30e4', 'stand:none/light/default': '701c7ed704dc3e74',
  'veg:none/light/?veg6=0': 'b562fd60fb2e8cf4', 'stand:none/light/?veg6=0': 'e5ae5af58931521a',
  'veg:none/light/?stands2=0&canopy=0': '715d0316992a30e4', 'stand:none/light/?stands2=0&canopy=0': '86a0d9d8863d3e9e',
  'veg:forms/standard/default': 'dd77aa220560bb40', 'stand:forms/standard/default': '689658dbea7a7631',
  'veg:forms/standard/?veg6=0': 'd096977bd91f6d17', 'stand:forms/standard/?veg6=0': '1c6ed66ad8ce9492',
  'veg:forms/standard/?stands2=0&canopy=0': 'dd77aa220560bb40', 'stand:forms/standard/?stands2=0&canopy=0': '2f6bb207b8c9c86f',
  'veg:forms/light/default': '95ad9f6de250aee7', 'stand:forms/light/default': '701c7ed704dc3e74',
  'veg:forms/light/?veg6=0': '37935ffc1155c6b6', 'stand:forms/light/?veg6=0': 'e5ae5af58931521a',
  'veg:forms/light/?stands2=0&canopy=0': '95ad9f6de250aee7', 'stand:forms/light/?stands2=0&canopy=0': '86a0d9d8863d3e9e',
  'veg:spread/standard/default': 'fec1edd20a3bf997', 'stand:spread/standard/default': '689658dbea7a7631',
  'veg:spread/standard/?veg6=0': '16e96f0e417f7b82', 'stand:spread/standard/?veg6=0': '1c6ed66ad8ce9492',
  'veg:spread/standard/?stands2=0&canopy=0': 'fec1edd20a3bf997', 'stand:spread/standard/?stands2=0&canopy=0': '2f6bb207b8c9c86f',
  'veg:spread/light/default': '715d0316992a30e4', 'stand:spread/light/default': '701c7ed704dc3e74',
  'veg:spread/light/?veg6=0': 'b562fd60fb2e8cf4', 'stand:spread/light/?veg6=0': 'e5ae5af58931521a',
  'veg:spread/light/?stands2=0&canopy=0': '715d0316992a30e4', 'stand:spread/light/?stands2=0&canopy=0': '86a0d9d8863d3e9e',
});

test('meta.veg_look.light accepts 0..1 and rejects anything else; vegLookOf carries it only when set', () => {
  for (const light of [0, 0.5, 1]) assert.deepEqual(validateVegLook({ light }), { light });
  for (const light of [-0.1, 1.1, '0.5', NaN, Infinity, null, true]) assert.throws(() => validateVegLook({ light }), /veg_look\.light/);
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7, light: 0.8 } }), { forms: true, spread: 0.7, light: 0.8 });
  assert.deepEqual(vegLookOf({ veg_look: { forms: false, light: 0.5 } }), { forms: false, spread: 0, light: 0.5 });
  // 0 and absent mean main's look: no key at all.
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7, light: 0 } }), { forms: true, spread: 0.7 });
  assert.equal(vegLookOf({ veg_look: { forms: false, light: 0 } }), null);
  // ?veglight= compares on maps that set light; it never adds light to a map (or the full world) without it.
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7, light: 0.8 } }, '?veglight=0.3'), { forms: true, spread: 0.7, light: 0.3 });
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7, light: 0.8 } }, '?veglight=0'), { forms: true, spread: 0.7 });
  for (const bad of ['?veglight=2', '?veglight=-1', '?veglight=x', '?veglight=']) assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7, light: 0.8 } }, bad), { forms: true, spread: 0.7, light: 0.8 });
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7 } }, '?veglight=0.5'), { forms: true, spread: 0.7 });
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7, light: 0 } }, '?veglight=0.5'), { forms: true, spread: 0.7 });
  assert.equal(vegLookOf({}, '?veglight=0.5'), null);
});

test('without light the foliage shader text, uniforms and cache keys are main\'s (fingerprints recorded on main)', async () => {
  // W2c-39b folds trees in the LOD band, rounds the leaf coverage and closes the rim gaps seen from above by default; with
  // all three off (?vfold=0&vcov=0&vgap=0) every program is main's to the byte (main ignores the flags, so its prints stand
  // for these addresses too).
  const off = '?vfold=0&vcov=0&vgap=0';
  assert.deepEqual(await vegLightPrint('&vfold=0&vcov=0&vgap=0'), MAIN);
  // An explicit 0 (or a value the hook does not take) is the same as absent.
  for (const light of [0, null, NaN]) {
    const look = { ...LOOKS.forms, light };
    assert.equal(await vegPrint({ look, search: off }), MAIN['veg:forms/standard/default'], `veg light=${light}`);
    assert.equal(await standPrint({ look, search: off }), MAIN['stand:forms/standard/default'], `stand light=${light}`);
  }
  // The prints do see light: the same cases with it differ.
  assert.notEqual(await vegPrint({ look: { ...LOOKS.forms, light: 0.8 }, search: off }), MAIN['veg:forms/standard/default']);
  assert.notEqual(await standPrint({ look: { ...LOOKS.forms, light: 0.8 }, search: off }), MAIN['stand:forms/standard/default']);
  // The prints do see each change: on by default, and each alone changes the foliage, except where light quality has no
  // coverage (quarters) and no rim gaps (gap). The stands take none of them.
  for (const [quality, name] of [['standard', 'none'], ['light', 'none'], ['standard', 'forms']]) {
    const main = MAIN[`veg:${name}/${quality}/default`], look = LOOKS[name], light = quality === 'light';
    assert.notEqual(await vegPrint({ look, quality }), main, `${name}/${quality}: default`);
    assert.notEqual(await vegPrint({ look, quality, search: '?vcov=0&vgap=0' }), main, `${name}/${quality}: fold alone`);
    assert.equal(await vegPrint({ look, quality, search: '?vfold=0&vgap=0' }) === main, light, `${name}/${quality}: quarters alone`);
    assert.equal(await vegPrint({ look, quality, search: '?vfold=0&vcov=0' }) === main, light, `${name}/${quality}: gap alone`);
    assert.equal(await standPrint({ look, quality }), MAIN[`stand:${name}/${quality}/default`], `${name}/${quality}: stands`);
  }
});

// Leaf programs the hook produces, with and without light: near trees and boards (all forms), modern and old stands.
function leafPrograms(look, search) {
  const out = [];
  const view = buildKamakuraVeg({ active: [], grid: new Map() }, { wind, sunDir, search, renderer: stubRenderer(), families: vegFamilies(look), look });
  for (const [key, set] of view.sets) {
    out.push({ name: `${key}/leaf`, mesh: set.leaf, impostor: !!set.impostor });
    if (set.wood) out.push({ name: `${key}/wood`, mesh: set.wood, wood: true });
  }
  const stands = buildKamakuraStands(standPrepared(look), { wind, sunDir, search, look });
  const seen = new Set();
  for (const entry of stands.distant) if (!seen.has(entry.mesh.material)) { seen.add(entry.mesh.material); out.push({ name: entry.mesh.name, mesh: entry.mesh, stand: true }); }
  return { out: out.map(p => ({ ...p, key: p.mesh.material.customProgramCacheKey(), shader: compile(p.mesh.material, 'lambert') })), dispose() { view.dispose(); stands.dispose(); } };
}

test('with light the new terms appear once per program in near trees, boards and stands, and the cache key differs', () => {
  const g = v => v.toFixed(3), list = a => a.map(g).join(',');
  const TERMS = ['uniform float uKzLight;', 'float kzLightW = uKzLight*kzLook;', 'vec3 kzUpView = normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz);',
    `float kzSkyUp = mix(dot(normal,kzUpView),dot(kzCrownN,kzUpView),${g(LEAF_CROWN_MIX)});`,
    `float kzSunSide = mix(kzFacing,max(0.0,dot(kzCrownN,kzSunView)),${g(LEAF_CROWN_MIX)});`,
    `float kzLit = clamp(.5*(.5+.5*kzSkyUp)+.5*kzSunSide*mix(${g(LEAF_SHADOW_KEEP)},1.0,kzVisible),0.0,1.0);`,
    `vec3 kzLeafGain = mix(vec3(1.0),mix(vec3(${g(LEAF_GAIN[0])}),vec3(${g(LEAF_GAIN[1])})*vec3(${list(LEAF_WARM)}),kzLit),kzLightW);`,
    'reflectedLight.directDiffuse *= kzLeafGain;', 'reflectedLight.indirectDiffuse *= kzLeafGain;', 'totalEmissiveRadiance *= kzLeafGain;',
    '(mix(.72,.58,uKzLight)+mix(.28,.42,uKzLight)*kzOuter)'];
  // The crown's smooth normal: a dome on the far board, the crown offset (a varying set in the vertex stage) everywhere else.
  const BOARD = `vec3 kzCrownN = normalize(kzDome.x*vImpRight+kzDome.y*vImpUp+sqrt(max(0.0,1.0-dot(kzDome,kzDome)))*vImpFwd);`;
  const DOME = `vec2 kzDome = vec2(vKzCrown.x,(vKzCrown.y-(${g(BOARD_CROWN[0])}))/${g(BOARD_CROWN[1])});`;
  const NEAR = 'vec3 kzCrownN = normalize(vKzCrownView+kzUpView*.001);', NEAR_VERTEX = 'vKzCrownView = mat3(viewMatrix)*(mat3(modelMatrix)*kzCrownDir);';
  const VERTEX = ['uniform float uKzLight;', 'float kzGain = 1.0+(fract(sin(kzSeed)*43758.5453)-.5)*mix(.3,.56,uKzLight);',
    'float kzHue = (fract(sin(kzSeed+19.7)*43758.5453)-.5)*mix(.05,.12,uKzLight);'];
  for (const search of ['', '?veg6=0', '?stands2=0&canopy=0']) {
    const plain = leafPrograms({ forms: true, spread: 0.7 }, search), lit = leafPrograms({ forms: true, spread: 0.7, light: 0.8 }, search);
    try {
      assert.equal(lit.out.length, plain.out.length);
      let leaves = 0, stands = 0, boards = 0;
      lit.out.forEach((p, i) => {
        const before = plain.out[i], which = `${search || 'default'} ${p.name}`;
        assert.equal(before.name, p.name);
        if (p.wood) {
          // Trunks are not foliage: same program as without light.
          assert.equal(p.key, before.key, which); assert.equal(p.shader.fragmentShader, before.shader.fragmentShader, which);
          assert.equal(p.shader.vertexShader, before.shader.vertexShader, which); assert.equal(p.shader.uniforms.uKzLight, undefined, which);
          return;
        }
        leaves++; if (p.stand) stands++; if (p.impostor) boards++;
        // The key is main's with '-light' after the veg5 part, so the two programs never share a cache entry.
        assert.notEqual(p.key, before.key, which); assert.equal(count(p.key, '-light'), 1, which); assert.equal(p.key.replace('-light', ''), before.key, which);
        for (const term of TERMS) assert.equal(count(p.shader.fragmentShader, term), 1, `${which}: ${term}`);
        for (const term of VERTEX) assert.equal(count(p.shader.vertexShader, term), 1, `${which}: ${term}`);
        assert.equal(count(p.shader.fragmentShader, BOARD), p.impostor ? 1 : 0, which);
        assert.equal(count(p.shader.fragmentShader, DOME), p.impostor ? 1 : 0, which);
        // The vertex stage works the crown direction out again rather than read back the varying it has just written.
        assert.equal(count(p.shader.vertexShader, 'kzCrownDir = vKzCrown'), 0, which);
        assert.equal(count(p.shader.fragmentShader, NEAR), p.impostor ? 0 : 1, which);
        assert.equal(count(p.shader.vertexShader, NEAR_VERTEX), p.impostor ? 0 : 1, which);
        assert.equal(count(p.shader.vertexShader, 'varying vec3 vKzCrownView;'), p.impostor ? 0 : 1, which);
        assert.equal(count(before.shader.fragmentShader, 'uKzLight'), 0, which);
        assert.equal(p.shader.uniforms.uKzLight.value, 0.8, which);
        // The lines light adds: brackets balance and no integer literals (int/float mixing fails in WebGL, not in Node).
        const old = new Set(before.shader.fragmentShader.split('\n').concat(before.shader.vertexShader.split('\n')));
        const added = p.shader.fragmentShader.split('\n').concat(p.shader.vertexShader.split('\n')).filter(l => !old.has(l)).join('\n');
        const code = added.replace(/\/\/.*$/gm, '');
        const stack = [];
        for (const c of code) { if ('({['.includes(c)) stack.push(c); if (')}]'.includes(c)) assert.equal(stack.pop(), '({['[')}]'.indexOf(c)], which); }
        assert.equal(stack.length, 0, which);
        assert.doesNotMatch(code, /(?<![\w.])\d+(?![\w.])/, `${which}: integer literal`);
      });
      assert(leaves > 20 && stands > 0 && boards > 0, `${search}: ${leaves} leaves, ${stands} stands, ${boards} boards`);
    } finally { plain.dispose(); lit.dispose(); }
  }
});

test('the light hook keeps one declaration line per stage and a distinct cache key on a bare leaf material', () => {
  const family = treeMaterials({ wind, sunDir });
  try {
    const geometry = treeGeometry(1, 0).leaf, m = family.get(1, 0).leaf, key = m.customProgramCacheKey();
    applyVegLook(m, { lightsChunk: THREE.ShaderChunk.lights_fragment_begin, species: 1, leaf: true, geometry, sunDir, strength: { value: 1 }, light: 1 });
    const s = compile(m, 'lambert');
    assert.equal(m.customProgramCacheKey(), `${key}-veg5-1-true-false-false-light`);
    assert.equal(count(s.vertexShader, 'uniform float uKzVeg;'), 1); assert.equal(count(s.fragmentShader, 'uniform float uKzVeg;'), 1);
    assert.equal(count(s.vertexShader, 'uniform float uKzLight;'), 1); assert.equal(count(s.fragmentShader, 'uniform float uKzLight;'), 1);
    assert.equal(s.uniforms.uKzLight.value, 1);
  } finally { family.dispose(); }
});

test('the JS mirrors: wider spread, deeper interior, one crown light gain (dark under, warm on the sunlit top); light 0 is main', () => {
  for (let i = 0; i < 256; i++) assert.deepEqual(vegVariation(i * 3.17, i % 29, 1, 0), vegVariation(i * 3.17, i % 29, 1));
  const gains = l => Array.from({ length: 2048 }, (_, i) => vegVariation(i * 3.17, i % 29, 1, l)[1]);
  const sd = g => { const a = g.reduce((x, y) => x + y) / g.length; return Math.sqrt(g.reduce((x, y) => x + (y - a) ** 2, 0) / g.length); };
  const wide = gains(1);
  assert(Math.min(...wide) >= .72 - 1e-12 && Math.max(...wide) <= 1.28 + 1e-12);
  assert(Math.min(...wide) < .75 && Math.max(...wide) > 1.25);
  assert(sd(wide) > 1.7 * sd(gains(0)), `sd ${sd(wide)} vs ${sd(gains(0))}`);
  // Hue: red/blue ratio moves by at most ±6% (plus the fixed species offset) at light 1, ±2.5% without.
  const hue = (l, i) => { const v = vegVariation(i * 3.17, i % 29, 1, l); return v[0] / v[1] - 1.025; };
  const hues = l => Array.from({ length: 2048 }, (_, i) => hue(l, i));
  assert(Math.max(...hues(1).map(Math.abs)) <= .06 + 1e-12 && Math.max(...hues(1).map(Math.abs)) > .055);
  assert(Math.max(...hues(0).map(Math.abs)) <= .025 + 1e-12);
  assert.equal(crownGradient(0), .72); assert.equal(crownGradient(0, 0), .72);
  assert(Math.abs(crownGradient(0, 1) - .58) < 1e-12); assert(Math.abs(crownGradient(1, 1) - 1) < 1e-12);
  assert(Math.abs(crownGradient(0, .5) - .65) < 1e-12);
  for (let i = 1; i <= 100; i++) assert(crownGradient(i / 100, 1) >= crownGradient((i - 1) / 100, 1));
  // Light 0 is main: no gain anywhere.
  for (const up of [-1, 0, 1]) for (const facing of [0, 1]) assert.deepEqual(leafLightGain({ leafUp: up, crownUp: up, leafFacing: facing, crownFacing: facing }, 0), [1, 1, 1]);
  const gain = (o, light = 1) => leafLightGain(o, light);
  const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  // The sunlit top takes the full gain, tinted yellow-green; under the crown, turned from the sun, the lowest.
  assert(close(gain({ leafUp: 1, crownUp: 1, leafFacing: 1, crownFacing: 1, sunVisible: 1 }), LEAF_WARM.map(k => LEAF_GAIN[1] * k)));
  assert(close(gain({ leafUp: -1, crownUp: -1, leafFacing: 0, crownFacing: 0 }), [1, 1, 1].map(() => LEAF_GAIN[0])));
  const top = gain({ leafUp: 1, crownUp: 1, leafFacing: 1, crownFacing: 1 }); assert(top[0] >= top[1] && top[1] > top[2], 'warm yellow-green');
  // It rises with the crown facing up and with the crown facing the sun; the crown outweighs the leaf; shadow keeps part of it.
  for (let i = -10; i < 10; i++) assert(gain({ leafUp: (i + 1) / 10, crownUp: (i + 1) / 10 })[1] > gain({ leafUp: i / 10, crownUp: i / 10 })[1]);
  for (let i = 0; i < 10; i++) assert(gain({ leafFacing: (i + 1) / 10, crownFacing: (i + 1) / 10 })[1] > gain({ leafFacing: i / 10, crownFacing: i / 10 })[1]);
  assert(gain({ leafUp: -1, crownUp: 1 })[1] > gain({ leafUp: 1, crownUp: -1 })[1], 'the crown outweighs the leaf');
  const lit = gain({ leafFacing: 1, crownFacing: 1, sunVisible: 1 })[1], shade = gain({ leafFacing: 1, crownFacing: 1, sunVisible: 0 })[1];
  assert(shade < lit && shade > gain({ leafFacing: 0, crownFacing: 0, sunVisible: 0 })[1], 'shadow keeps part of the sun side');
  // Half light is half way.
  assert(close(gain({ leafUp: 1, crownUp: 1, leafFacing: 1, crownFacing: 1 }, .5), LEAF_WARM.map(k => 1 + (LEAF_GAIN[1] * k - 1) / 2)));
  // The board's dome: centre faces the viewer, top faces up, sides face sideways, below the crown faces down.
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  assert(near(boardCrownNormal(0, BOARD_CROWN[0]), [0, 0, 1]));
  assert(near(boardCrownNormal(0, BOARD_CROWN[0] + BOARD_CROWN[1]), [0, 1, 0]));
  assert(near(boardCrownNormal(1, BOARD_CROWN[0]), [1, 0, 0]) && near(boardCrownNormal(-1, BOARD_CROWN[0]), [-1, 0, 0]));
  assert(boardCrownNormal(0, -1)[1] < -.99);
});

test('the six map blueprints set light 1 next to their existing veg_look keys', async () => {
  for (const name of ['suwa', 'toge', 'onakage', 'kotesashi', 'fuchu', 'idesawa']) {
    const { default: map } = await import(`../tools/worlds/${name}.mjs`);
    assert.deepEqual(map.meta.veg_look, { forms: true, spread: 0.7, light: 1 }, name);
    assert.deepEqual(vegLookOf(map.meta), { forms: true, spread: 0.7, light: 1 }, name);
  }
});
