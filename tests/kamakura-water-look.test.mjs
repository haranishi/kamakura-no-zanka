// W2c-33f: meta.water_look (river sky and white water, rock-wake cards, coarse paddy rows). A map without it must hand the
// GPU what main does: the fingerprints below were recorded on main (6a2c094 and 423d23c alike, Node 22 and 24 alike) by
// running tests/helpers/kamakura-water-fingerprint.mjs in a checkout of main.
// W2c-39 changed the paddy water for every map (PADDY.waterFarAlpha and skyLift): its shader print (8f4f2b61b0cb6c6c on
// main before it) was recorded again on that branch; its uniforms and attributes did not change.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  validateWaterLook, waterLookOf, riverLookOn, foamLookOn, rowsLookOn, riverBedSlope, riverWhiteSlope,
  paddyStripe, paddyRowsPlain, paddyRowsCoarse, PADDY_ROWS_PLAIN_GLSL, PADDY_ROWS_COARSE_GLSL, applyWaterLookSwaps, WATER_LOOK,
} from '../dist/valley/kamakura-water-look.js';
import { validateMeta } from '../dist/valley/kamakura-data.js';
import { prepareRivers } from '../dist/valley/kamakura-rivers.js';
import { createKamakuraRiverlife } from '../dist/valley/kamakura-riverlife-view.js';
import { fixture } from './helpers/kamakura-fixture.mjs';
import { balanced, expand } from './helpers/kamakura-glsl-lint.mjs';
import { THREE, load } from './helpers/tree-modules.mjs';
import {
  digest, uniformList, attributeList, compile, waterView, waterPrint, paddyLayer, paddyPrint, riverlifeContext, riverlifePrint,
} from './helpers/kamakura-water-fingerprint.mjs';

const WATER_UNIFORMS = ['uWaterAlpha', 'uRiverPebbles6', 'uPhotoBlend', 'uShore6', 'uShore4', 'uShore4Detail', 'uWaterSkyMid',
  'uWaterSkyHorizon', 'uWaterSun', 'uShore3', 'uShore2', 'uRiverBands', 'uTime', 'uWaterDistance', 'SUN_DIR_W'];
const PADDY_UNIFORMS = [
  ['uPaddyTime', 'uPaddyRowM', 'uPaddyCover', 'uPaddyStripeStart', 'uPaddyStripeFull', 'uPaddyDebug', 'uPaddyDay', 'uPaddySun',
    'uPaddySkyHorizon', 'uPaddySkyCool', 'uPaddySkyWarm', 'SUN_DIR_W'],
  ['uPaddyTime', 'uPaddyWind', 'uPaddyWindDir', 'uPaddyRange', 'uPaddyViewer', 'uPaddyDebug'],
];
const water = (key, shader, uniforms) => ({ meshes: 2, key, shader, uniformNames: WATER_UNIFORMS, uniforms, attributes: 'db910306df64a2a3' });
const paddy = uniforms => ({ meshes: 2, keys: ['kamakura-paddy-water-v2', 'kamakura-paddy-rice-v1'], shaders: ['a6f03eb7e8589fc0', '998479a8b58c857f'],
  uniformNames: PADDY_UNIFORMS, uniforms, attributes: 'fcda47e6b89c3312' });
const riverlife = print => ({ meshes: 6, names: ['deck', 'rail', 'pier', 'far', 'rocks', 'foam'],
  keys: ['riverlife-solid-1', 'riverlife-solid-1', 'riverlife-solid-1', 'riverlife-solid-1', 'riverlife-solid-1', 'riverlife-foam-1'], print });
const MAIN = {
  water: {
    plain: water('kamakura-water-11-shore6', '08bda376a9f3bb16', '45c3a322971711d0'),
    light: water('kamakura-water-11-shore6', '08bda376a9f3bb16', '33e840f292a84c61'),
    dusk: water('kamakura-water-11-shore6', '08bda376a9f3bb16', 'f092f1f79c92fdff'),
    discOff: water('kamakura-water-11-shore6-disc-off', '4cf3a73ac8dfbd00', 'c8355a19b64b8bd2'),
  },
  paddy: { plain: paddy('9598600934c0cae5'), light: paddy('e120b0904b8a5610') },
  riverlife: { plain: riverlife('66302b0ec5fa02fe'), light: riverlife('ab8509ac0be748ec') },
};
const DISC_OFF = { enabled: false, dir: [0.5, 0.3, 0.8] };
const LOOK = { water_look: { sky: 0.6, white: 0.7, rows: true } };

// Runs fn with console.error collected.
async function quietly(fn) {
  const said = [], error = console.error;
  console.error = (...a) => said.push(a.join(' '));
  try { return { value: await fn(), said }; } finally { console.error = error; }
}
// Compiles a material's onBeforeCompile against a changed copy of a three.js shader.
function compileWith(material, lib, change) {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: change(THREE.ShaderLib[lib].fragmentShader) };
  material.onBeforeCompile(shader);
  return shader;
}
// GLSL a swap puts in: no integer literals (int/float mixing fails in WebGL), and as many brackets closed as the text it
// replaces (an appended part is balanced on its own).
const code = text => text.replace(/\/\/[^\n]*/g, '');
const netBrackets = text => ['()', '[]', '{}'].map(([o, c]) => code(text).split(o).length - code(text).split(c).length);
function checkSwap(from, to) {
  if (to.startsWith(from)) balanced(code(to.slice(from.length)));
  assert.deepEqual(netBrackets(to), netBrackets(from), 'brackets of ' + from.slice(0, 50));
  assert.doesNotMatch(code(to), /(?<![\w.])\d+(?![\w.])/, 'integer literal in ' + to.slice(0, 80));
}

test('validateWaterLook and waterLookOf: missing values, omitted parts, address flags and errors', () => {
  assert.equal(validateWaterLook(undefined), undefined);
  assert.equal(waterLookOf(undefined), null);
  assert.equal(waterLookOf({}), null);
  assert.deepEqual(waterLookOf(LOOK), { sky: 0.6, white: 0.7, rows: true });
  assert(Object.isFrozen(waterLookOf(LOOK)));
  assert.equal(waterLookOf(LOOK, '?waterlook=0'), null);
  assert.equal(waterLookOf(LOOK, '?a=1&waterlook=0&b=2'), null);
  assert.deepEqual(waterLookOf(LOOK, '?waterlook=1'), { sky: 0.6, white: 0.7, rows: true });
  // Omitted parts are off, and a look with every part off is no look.
  assert.deepEqual(waterLookOf({ water_look: { rows: true } }), { sky: 0, white: 0, rows: true });
  assert.deepEqual(waterLookOf({ water_look: { white: 0.5 } }), { sky: 0, white: 0.5, rows: false });
  assert.equal(waterLookOf({ water_look: {} }), null);
  assert.equal(waterLookOf({ water_look: { sky: 0, white: 0, rows: false } }), null);
  // Address values in 0..1 replace the map's; anything else is ignored. Flags alone make no look.
  assert.deepEqual(waterLookOf(LOOK, '?watersky=0.2&waterwhite=0'), { sky: 0.2, white: 0, rows: true });
  for (const q of ['?watersky=2&waterwhite=abc', '?watersky=&waterwhite=-0.1', '?watersky=NaN&waterwhite=Infinity']) {
    assert.deepEqual(waterLookOf(LOOK, q), { sky: 0.6, white: 0.7, rows: true }, q);
  }
  assert.deepEqual(waterLookOf(LOOK, '?paddyrows=0'), { sky: 0.6, white: 0.7, rows: false });
  assert.equal(waterLookOf({ water_look: { rows: true } }, '?paddyrows=0'), null);
  assert.equal(waterLookOf(LOOK, '?watersky=0&waterwhite=0&paddyrows=0'), null);
  assert.equal(waterLookOf({}, '?watersky=0.5&waterwhite=0.5'), null);
  // Which views a look reaches: river (sky or white), rock-wake cards (white), paddies (rows).
  const reach = look => [riverLookOn, foamLookOn, rowsLookOn].map(f => f(look));
  assert.deepEqual(reach(null), [false, false, false]);
  assert.deepEqual(reach({ sky: 0.6, white: 0, rows: false }), [true, false, false]);
  assert.deepEqual(reach({ sky: 0, white: 0.5, rows: false }), [true, true, false]);
  assert.deepEqual(reach({ sky: 0, white: 0, rows: true }), [false, false, true]);

  for (const bad of [
    null, [], 1, 'x', true,
    { extra: 1 }, { sky: -0.01 }, { sky: 1.01 }, { sky: NaN }, { sky: Infinity }, { sky: '0.5' }, { sky: null },
    { white: 2 }, { white: null }, { rows: 1 }, { rows: 'true' }, { rows: null },
  ]) assert.throws(() => validateWaterLook(bad), RangeError, JSON.stringify(bad));

  const meta = fixture({ width: 2, height: 2 }).meta;
  assert.equal(validateMeta(meta), meta);
  assert.equal(validateMeta({ ...meta, ...LOOK }).water_look.white, 0.7);
  assert.throws(() => validateMeta({ ...meta, water_look: { white: 1.5 } }), /water_look\.white/);
  assert.throws(() => validateMeta({ ...meta, water_look: { foam: 1 } }), /water_look\.foam/);
});

test('maps without water_look hand the GPU what main does: river, paddy and rock-wake shaders, uniforms, attributes, keys, meshes', async () => {
  assert.deepEqual(await waterPrint(), MAIN.water.plain);
  assert.deepEqual(await waterPrint({ quality: 'light' }), MAIN.water.light);
  assert.deepEqual(await waterPrint({ search: '?time=dusk' }), MAIN.water.dusk);
  assert.deepEqual(await waterPrint({ disc: DISC_OFF }), MAIN.water.discOff);
  // W2c-40 lays the sky's sheen on the paddy water by default; with it off (?paddysheen=0) the paddy is main's to the byte
  // (main ignores the flag, so its prints stand for that address too). The prints do see the sheen.
  assert.deepEqual(paddyPrint({ search: '?paddysheen=0' }), MAIN.paddy.plain);
  assert.deepEqual(paddyPrint({ search: '?paddysheen=0', quality: 'light' }), MAIN.paddy.light);
  assert.notDeepEqual(paddyPrint(), MAIN.paddy.plain);
  assert.notDeepEqual(paddyPrint({ quality: 'light' }), MAIN.paddy.light);
  assert.deepEqual(riverlifePrint(), MAIN.riverlife.plain);
  assert.deepEqual(riverlifePrint({ meta: {} }), MAIN.riverlife.plain);
  assert.deepEqual(riverlifePrint({ quality: 'light' }), MAIN.riverlife.light);
});

test('&waterlook=0, and look parts that do not reach a view, give main\'s fingerprints', async () => {
  for (const [options, want] of [
    [{ meta: LOOK, search: '?waterlook=0' }, MAIN.water.plain],
    [{ meta: LOOK, search: '?time=dusk&waterlook=0' }, MAIN.water.dusk],
    [{ meta: LOOK, search: '?waterlook=0', quality: 'light' }, MAIN.water.light],
    [{ meta: LOOK, search: '?waterlook=0', disc: DISC_OFF }, MAIN.water.discOff],
    [{ meta: { water_look: { rows: true } } }, MAIN.water.plain],
    [{ meta: LOOK, search: '?watersky=0&waterwhite=0' }, MAIN.water.plain],
  ]) assert.deepEqual(await waterPrint(options), want, 'river ' + JSON.stringify(options));
  for (const [options, want] of [
    [{ meta: LOOK, search: '?waterlook=0&paddysheen=0' }, MAIN.paddy.plain],
    [{ meta: LOOK, search: '?waterlook=0&paddysheen=0', quality: 'light' }, MAIN.paddy.light],
    [{ meta: LOOK, search: '?paddyrows=0&paddysheen=0' }, MAIN.paddy.plain],
    [{ meta: { water_look: { sky: 0.6, white: 0.7 } }, search: '?paddysheen=0' }, MAIN.paddy.plain],
  ]) assert.deepEqual(paddyPrint(options), want, 'paddy ' + JSON.stringify(options));
  for (const [options, want] of [
    [{ meta: LOOK, search: '?waterlook=0' }, MAIN.riverlife.plain],
    [{ meta: LOOK, search: '?waterlook=0', quality: 'light' }, MAIN.riverlife.light],
    [{ meta: LOOK, search: '?waterwhite=0' }, MAIN.riverlife.plain],
    [{ meta: { water_look: { sky: 0.6, rows: true } } }, MAIN.riverlife.plain],
  ]) assert.deepEqual(riverlifePrint(options), want, 'rock wakes ' + JSON.stringify(options));
});

test('a river with the look: three uniforms, a slope attribute, every swap once and its own key; undone, it is main\'s', async () => {
  const { riverLookSwaps } = await load('kamakura-water-view.js');
  const view = await waterView({ meta: LOOK }), shader = compile(view.material, 'standard');
  assert.equal(view.material.customProgramCacheKey(), 'kamakura-water-11-shore6-look-33f-wflow-wfar-wwide');
  assert.equal(view.group.children.length, MAIN.water.plain.meshes);

  const list = uniformList(shader.uniforms), own = list.filter(([n]) => n.startsWith('uWaterLook'));
  assert.deepEqual(own.map(([n]) => n), ['uWaterLookSky', 'uWaterLookWhite', 'uWaterLookDay']);
  assert.equal(shader.uniforms.uWaterLookSky.value, 0.6);
  assert.equal(shader.uniforms.uWaterLookWhite.value, 0.7);
  const day = shader.uniforms.uWaterLookDay.value;
  assert(day >= 0.28 && day <= 1, 'daylight ' + day);
  assert.equal(digest(list.filter(([n]) => !n.startsWith('uWaterLook'))), MAIN.water.plain.uniforms);
  const dusk = await waterView({ meta: LOOK, search: '?time=dusk' }), duskShader = compile(dusk.material, 'standard');
  assert(duskShader.uniforms.uWaterLookDay.value <= day, 'the white dims toward dusk');
  // Address values replace the map's in the uniforms; a value outside 0..1 is passed over.
  const asked = await waterView({ meta: LOOK, search: '?watersky=0.25&waterwhite=0&x=1' }), askedShader = compile(asked.material, 'standard');
  assert.equal(askedShader.uniforms.uWaterLookSky.value, 0.25);
  assert.equal(askedShader.uniforms.uWaterLookWhite.value, 0);
  const wrong = await waterView({ meta: LOOK, search: '?watersky=2&waterwhite=-1' }), wrongShader = compile(wrong.material, 'standard');
  assert.equal(wrongShader.uniforms.uWaterLookSky.value, 0.6);
  assert.equal(wrongShader.uniforms.uWaterLookWhite.value, 0.7);
  asked.dispose(); wrong.dispose();

  for (const m of view.group.children) {
    const a = m.geometry.attributes.waterSlope;
    assert(a && a.itemSize === 1 && a.count === m.geometry.attributes.position.count);
  }
  assert.equal(digest(view.group.children.map(m => attributeList(m.geometry).filter(([n]) => n !== 'waterSlope'))), MAIN.water.plain.attributes);

  // Every swap is in once; undoing all of them gives main's text, so the look changes nothing else.
  const swaps = riverLookSwaps();
  let text = { vertexShader: shader.vertexShader, fragmentShader: shader.fragmentShader };
  for (const [stage, from, to] of swaps) {
    assert.equal(text[stage].split(to).length, 2, 'swap once: ' + from.slice(0, 50));
    checkSwap(from, to);
    text = { ...text, [stage]: text[stage].replace(to, () => from) };
  }
  assert.equal(digest(text.vertexShader + '\n@@\n' + text.fragmentShader), MAIN.water.plain.shader);

  // The numbers of the design are in the shader.
  const f = shader.fragmentShader;
  for (const part of [
    'f4*(0.42+0.58*uWaterLookSky)',
    '(1.0-smoothstep(0.0,0.6,bankD))*smoothstep(50.0,90.0,waterDistance)*0.35*uWaterLookSky',
    'lookGap=4.0+4.0*broad5',
    'smoothstep(40.0,80.0,waterDistance)*(1.0-smoothstep(300.0,600.0,waterDistance))*smoothstep(3.0,6.0,.5*lookGap/flowPixel6)',
    '*0.08*uWaterLookSky*uShore4*lookFade',
    'if(lookFade*uWaterLookSky*uShore4>0.0)',
    'float lookSteep=uShore4*uWaterLookWhite*step(0.025,vWSlope)*(1.0-smoothstep(.9,1.0,edge));',
    'float lookPatch=mix(0.2,0.8,shoreNoise(vec2(vWUv.x*vWHalf/3.5,vWUv.y/6.0)+vec2(6.7,2.9)));',
    'float lookReach=clamp((vWSlope-0.025)/0.035,0.0,1.0)*(1.0-0.5*smoothstep(.5,1.0,edge));',
    'lookSteep*=smoothstep(lookPatch-0.2,lookPatch+0.2,lookReach);',
    'float lookCut=.65*shoreNoise(lookFleckP)+.35*shoreNoise(lookFleckP*2.3+vec2(5.3,1.7));',
    'smoothstep(0.369,0.669,lookCut)*(.55+.45*shoreNoise(lookFleckP*1.7+vec2(8.1,4.4)))',
    'if(lookSteep>0.0)',
    'float lookFar=smoothstep(.35,1.0,riverPixel6),lookFleck=0.35;',
    'if(lookFar<1.0)',
    'lookFleckP+=(vec2(shoreNoise(lookFleckP/4.0+vec2(3.1,7.7)),shoreNoise(lookFleckP/4.0+vec2(9.4,1.3)))-.5)*1.6;',
    'lookWhite=lookSteep*lookFleck;',
    'vec3(0.86,0.9,0.88)*mix(0.55,1.0,uWaterLookDay)',
  ]) assert(f.includes(part), part);
  // W2c-40: the flecks are read on the flow's own axes (no turned lattice).
  assert(!f.includes('lookFleckP=mat2('), 'no turn of the fleck lattice');
  // White comes after the foam's cap, and the last cap holds it at .85.
  const foamCap = swaps.find(s => s[1].startsWith('if(foam>.04)'))[1], lastCap = swaps.find(s => s[1].startsWith('if(uShore3>.5'))[1];
  const at = s => { const i = f.indexOf(s); assert(i >= 0, s); return i; };
  assert(at(foamCap) < at('float lookWhite=0.0;'));
  assert(at('float lookWhite=0.0;') < at(lastCap));
  assert(at(lastCap) < at('if(lookWhite>.04)gl_FragColor.rgb=min(gl_FragColor.rgb,vec3(0.85));'));

  // With the sun disc off as well, both keys stay apart.
  const both = await waterView({ meta: LOOK, disc: DISC_OFF });
  assert.equal(both.material.customProgramCacheKey(), 'kamakura-water-11-shore6-disc-off-look-33f-wflow-wfar-wwide');
  for (const v of [view, dusk, both]) v.dispose();
});

test('W2c-40: &wflow=0 (with &wfar=0) gives the turned white flecks of W2c-39b (main), with main\'s key; only the two fleck lines differ', async () => {
  const { riverLookSwaps } = await load('kamakura-water-view.js');
  const { whiteFlowEnabled } = await load('kamakura-water-look.js');
  assert.equal(whiteFlowEnabled(''), true);
  assert.equal(whiteFlowEnabled('?wflow=0'), false);
  assert.equal(whiteFlowEnabled('?wflow=1'), true);
  const flow = await waterView({ meta: LOOK, search: '?wfar=0' }), turned = await waterView({ meta: LOOK, search: '?wflow=0&wfar=0' });
  assert.equal(turned.material.customProgramCacheKey(), 'kamakura-water-11-shore6-look-33f');
  const off = await waterView({ meta: LOOK, search: '?wflow=0&wfar=0', disc: DISC_OFF });
  assert.equal(off.material.customProgramCacheKey(), 'kamakura-water-11-shore6-disc-off-look-33f');
  const a = compile(flow.material, 'standard'), b = compile(turned.material, 'standard');
  // Main's fleck lines, as W2c-39b wrote them.
  for (const part of [
    'lookFleckP=mat2(0.8253,0.5646,-0.5646,0.8253)*lookFleckP;',
    'smoothstep(0.368,0.668,lookCut)*(.55+.45*shoreNoise(lookFleckP*1.7+vec2(8.1,4.4)))',
  ]) { assert(b.fragmentShader.includes(part), part); assert(!a.fragmentShader.includes(part), part); }
  // Undoing the turned swaps gives main's plain text, and the vertex shaders and uniforms are the same either way.
  let text = { vertexShader: b.vertexShader, fragmentShader: b.fragmentShader };
  for (const [stage, from, to] of riverLookSwaps(false, false)) text = { ...text, [stage]: text[stage].replace(to, () => from) };
  assert.equal(digest(text.vertexShader + '\n@@\n' + text.fragmentShader), MAIN.water.plain.shader);
  assert.equal(a.vertexShader, b.vertexShader);
  assert.equal(digest(uniformList(a.uniforms)), digest(uniformList(b.uniforms)));
  const la = a.fragmentShader.split('\n'), lb = b.fragmentShader.split('\n');
  assert.deepEqual(lb.filter(l => !la.includes(l)).map(l => l.trim()), [
    'lookFleckP=mat2(0.8253,0.5646,-0.5646,0.8253)*lookFleckP;',
    'lookFleck=mix(smoothstep(0.368,0.668,lookCut)*(.55+.45*shoreNoise(lookFleckP*1.7+vec2(8.1,4.4))),lookFleck,lookFar);',
  ]);
  assert.deepEqual(la.filter(l => !lb.includes(l)).map(l => l.trim()), [
    'lookFleck=mix(smoothstep(0.369,0.669,lookCut)*(.55+.45*shoreNoise(lookFleckP*1.7+vec2(8.1,4.4))),lookFleck,lookFar);',
  ]);
  for (const v of [flow, turned, off]) v.dispose();
});

test('W2c-41 (&wwide=0): the flecks and fine ripples soften with distance; &wfar=0 gives W2c-40 (its key, and only the two added lines)', async () => {
  const { riverLookSwaps } = await load('kamakura-water-view.js');
  const { whiteFarEnabled } = await load('kamakura-water-look.js');
  assert.equal(whiteFarEnabled(''), true);
  assert.equal(whiteFarEnabled('?wfar=0'), false);
  assert.equal(whiteFarEnabled('?wfar=1'), true);
  const far = await waterView({ meta: LOOK, search: '?wwide=0' }), near = await waterView({ meta: LOOK, search: '?wfar=0' });
  assert.equal(far.material.customProgramCacheKey(), 'kamakura-water-11-shore6-look-33f-wflow-wfar');
  assert.equal(near.material.customProgramCacheKey(), 'kamakura-water-11-shore6-look-33f-wflow');
  const a = compile(far.material, 'standard'), b = compile(near.material, 'standard');
  const added = [
    'slope*=1.0-0.65*smoothstep(25.0,50.0,waterDistance);',
    'lookFleck=mix(0.35,lookFleck,mix(1.0,0.3,smoothstep(20.0,45.0,waterDistance)*(1.0-smoothstep(0.07,0.12,vWSlope))));',
  ];
  // The W2c-40 text is the far text without the two lines; vertex shaders and uniforms are the same either way.
  const la = a.fragmentShader.split('\n'), lb = b.fragmentShader.split('\n');
  assert.deepEqual(la.filter(l => !lb.includes(l)).map(l => l.trim()), added);
  assert.deepEqual(lb.filter(l => !la.includes(l)), []);
  assert.equal(a.vertexShader, b.vertexShader);
  assert.equal(digest(uniformList(a.uniforms)), digest(uniformList(b.uniforms)));
  // Undoing the W2c-40 swaps gives main's plain text.
  let text = { vertexShader: b.vertexShader, fragmentShader: b.fragmentShader };
  for (const [stage, from, to] of riverLookSwaps(true, false)) text = { ...text, [stage]: text[stage].replace(to, () => from) };
  assert.equal(digest(text.vertexShader + '\n@@\n' + text.fragmentShader), MAIN.water.plain.shader);
  // The ripples are cut after their own distance fade and before the coarse streaks are added; the flecks are softened
  // inside the near branch, after they are cut, and before the white is laid on.
  const at = (f, s) => { const i = f.indexOf(s); assert(i >= 0, s); return i; }, f = a.fragmentShader;
  assert(at(f, 'slope*=mix(1.0,1.0-smoothstep(.16,.9,flowPixel6),uShore6);') < at(f, added[0]));
  assert(at(f, added[0]) < at(f, 'float lookGap='));
  assert(at(f, 'if(lookFar<1.0)') < at(f, added[1]));
  assert(at(f, added[1]) < at(f, 'lookWhite=lookSteep*lookFleck;'));
  for (const [from, to] of riverLookSwaps(true, true, false).map(s => s.slice(1))) checkSwap(from, to);
  // A map without the look gets neither line, flag or not.
  const plain = await waterView({}), ps = compile(plain.material, 'standard');
  for (const line of added) assert(!ps.fragmentShader.includes(line), line);
  for (const v of [far, near, plain]) v.dispose();
});

test('W2c-42: the far softening reaches only wide rivers; &wwide=0 gives W2c-41 (its key, and only the two lines gated)', async () => {
  const { riverLookSwaps } = await load('kamakura-water-view.js');
  const { whiteWideEnabled } = await load('kamakura-water-look.js');
  assert.equal(whiteWideEnabled(''), true);
  assert.equal(whiteWideEnabled('?wwide=0'), false);
  assert.equal(whiteWideEnabled('?wwide=1'), true);
  const wide = await waterView({ meta: LOOK }), every = await waterView({ meta: LOOK, search: '?wwide=0' });
  assert.equal(wide.material.customProgramCacheKey(), 'kamakura-water-11-shore6-look-33f-wflow-wfar-wwide');
  assert.equal(every.material.customProgramCacheKey(), 'kamakura-water-11-shore6-look-33f-wflow-wfar');
  // Without the far softening there is nothing to gate: &wwide changes neither the key nor the text of &wfar=0.
  const near = await waterView({ meta: LOOK, search: '?wfar=0' }), nearBoth = await waterView({ meta: LOOK, search: '?wfar=0&wwide=0' });
  assert.equal(nearBoth.material.customProgramCacheKey(), 'kamakura-water-11-shore6-look-33f-wflow');
  const a = compile(wide.material, 'standard'), b = compile(every.material, 'standard');
  assert.equal(compile(nearBoth.material, 'standard').fragmentShader, compile(near.material, 'standard').fragmentShader);
  const la = a.fragmentShader.split('\n'), lb = b.fragmentShader.split('\n');
  assert.deepEqual(la.filter(l => !lb.includes(l)).map(l => l.trim()), [
    'slope*=1.0-0.65*smoothstep(25.0,50.0,waterDistance)*smoothstep(3.8,4.2,vWHalf);',
    'lookFleck=mix(0.35,lookFleck,mix(1.0,0.3,smoothstep(20.0,45.0,waterDistance)*(1.0-smoothstep(0.07,0.12,vWSlope))*smoothstep(3.8,4.2,vWHalf)));',
  ]);
  assert.deepEqual(lb.filter(l => !la.includes(l)).map(l => l.trim()), [
    'slope*=1.0-0.65*smoothstep(25.0,50.0,waterDistance);',
    'lookFleck=mix(0.35,lookFleck,mix(1.0,0.3,smoothstep(20.0,45.0,waterDistance)*(1.0-smoothstep(0.07,0.12,vWSlope))));',
  ]);
  assert.equal(a.vertexShader, b.vertexShader);
  assert.equal(digest(uniformList(a.uniforms)), digest(uniformList(b.uniforms)));
  // The half width is read from the ribbon's own varying, declared before the first gated line.
  const f = a.fragmentShader, first = f.indexOf('*smoothstep(3.8,4.2,vWHalf)');
  assert(f.indexOf('varying float vWHalf;') >= 0 && f.indexOf('varying float vWHalf;') < first);
  for (const [from, to] of riverLookSwaps(true, true, true).map(s => s.slice(1))) checkSwap(from, to);
  for (const v of [wide, every, near, nearBoth]) v.dispose();
});

test('W2c-42: the width gate sits between the maps\' narrow streams and idesawa\'s rivers', async () => {
  const { RIVER_RIBBON_EDGE_M } = await import('../dist/valley/kamakura-rivers.js');
  // The ribbon's half width, as the shader reads it: half the river's width plus the strip onto its banks.
  const halves = async id => {
    const map = (await import(`../tools/worlds/${id}.mjs`)).default;
    assert(map.meta.water_look, id + ' has the water look');
    return map.rivers.flatMap(r => (Array.isArray(r.width) ? r.width : [r.width]).map(w => w / 2 + RIVER_RIBBON_EDGE_M));
  };
  const [lo, hi] = WATER_LOOK.whiteWideM;
  // Narrow streams with white water between rocks keep their flecks and ripples whole: suwa's brook (4 m), toge's (1.2-5 m),
  // and fuchu's (2.4 m, sky only).
  for (const id of ['suwa', 'toge', 'fuchu']) assert(Math.max(...await halves(id)) <= lo, id);
  // Every stretch of idesawa's river and its west arm (6-36 m) is softened in full.
  assert(Math.min(...await halves('idesawa')) >= hi, 'idesawa');
});

test('W2c-41: the softened fleck keeps the far mean, and steep water and a walker\'s water keep their flecks', () => {
  const L = WATER_LOOK, sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const contrast = (distance, slope) => 1 + (L.whiteFarContrast - 1) * sm(...L.whiteNearM, distance) * (1 - sm(...L.whiteFallSlope, slope));
  const soften = (fleck, distance, slope) => L.whiteFarMean + (fleck - L.whiteFarMean) * contrast(distance, slope);
  // Linear about the mean: a field whose mean is the far mean keeps it at every distance.
  const field = [0, 0.1, 0.35, 0.6, 1, 0.35, 0.3, 0.1, 0.55, 0.55];
  const mean = field.reduce((s, v) => s + v, 0) / field.length;
  for (const d of [0, 30, 60]) {
    const m = field.reduce((s, v) => s + soften(v, d, 0.04), 0) / field.length;
    assert(Math.abs(m - L.whiteFarMean - contrast(d, 0.04) * (mean - L.whiteFarMean)) < 1e-12);
  }
  assert.equal(contrast(L.whiteNearM[0], 0.04), 1, 'a walker\'s water');
  assert(Math.abs(contrast(60, 0.04) - L.whiteFarContrast) < 1e-12, 'the overlook\'s gentle steps');
  assert.equal(contrast(60, L.whiteFallSlope[1]), 1, 'a fall');
  // The bands sit where the maps put them: idesawa's white steps (0.025 to 0.055) are softened in full, toge's falls
  // (0.1 and over) mostly not, and the slope at which white starts is below both.
  assert(L.whiteFallSlope[0] > 0.055 && L.whiteFallSlope[1] <= 0.12 && L.whiteSlope[0] < L.whiteFallSlope[0]);
  assert(L.rippleMidM[1] <= L.streakNearM[1] && L.rippleMidCut > 0 && L.rippleMidCut < 1);
});

test('the slope attribute is the bed slope of the ribbon, with the vertical scale taken out', async () => {
  // 300 m of level water, then 300 m falling 6 in 100, drawn at twice the height.
  const xy = Array.from({ length: 61 }, (_, i) => [i * 10, 0]), level = xy.map((_, i) => i <= 30 ? 30 : 30 - (i - 30) * 0.6);
  const river = { id: 's', name: null, enters_sea: false, xy_m: xy, width_m: xy.map(() => 4), depth_m: xy.map(() => 0.5),
    bed_m: level.map(w => w - 0.5), water_elev_m: level };
  const { buildKamakuraWater } = await load('kamakura-water-view.js');
  const view = buildKamakuraWater(prepareRivers({ rivers: [river] }, 2), { sunDir: new THREE.Vector3(0.5, 0.3, 0.8).normalize(),
    terrain: { meta: { water_look: { white: 0.5 } }, vscale: 2, heightAt: () => 0 } });
  let flat = 0, steep = 0;
  for (const m of view.group.children) {
    const x = m.geometry.attributes.position, s = m.geometry.attributes.waterSlope;
    for (let v = 0; v < s.count; v++) {
      if (x.getX(v) < 290) { flat++; assert(s.getX(v) < 0.002, `level water reads ${s.getX(v)} at x ${x.getX(v)}`); }
      if (x.getX(v) > 310) { steep++; assert(Math.abs(s.getX(v) - 0.06) < 0.002, `steep water reads ${s.getX(v)} at x ${x.getX(v)}`); }
    }
  }
  assert(flat > 50 && steep > 50);
  // A chunk without its link to the ribbon (made by hand) measures its own pairs, to the same values.
  const loose = prepareRivers({ rivers: [river] }, 2);
  for (const c of loose.chunks) delete c.sourceVertices;
  const own = buildKamakuraWater(loose, { sunDir: new THREE.Vector3(0.5, 0.3, 0.8).normalize(),
    terrain: { meta: { water_look: { white: 0.5 } }, vscale: 2, heightAt: () => 0 } });
  let ownFlat = 0, ownSteep = 0;
  for (const m of own.group.children) {
    const x = m.geometry.attributes.position, s = m.geometry.attributes.waterSlope;
    assert.equal(s.count, x.count);
    for (let v = 0; v < s.count; v++) {
      if (x.getX(v) < 290) { ownFlat++; assert(s.getX(v) < 0.002, `level water reads ${s.getX(v)} at x ${x.getX(v)}`); }
      if (x.getX(v) > 310) { ownSteep++; assert(Math.abs(s.getX(v) - 0.06) < 0.002, `steep water reads ${s.getX(v)} at x ${x.getX(v)}`); }
    }
  }
  assert(ownFlat > 50 && ownSteep > 50);
  view.dispose(); own.dispose();
});

test('W2c-39b: riverWhiteSlope carries the white of a step 14 m downstream and 10 m upstream, fading, never past full', () => {
  const [start, top] = WATER_LOOK.whiteSlope;
  assert.equal(WATER_LOOK.whiteTailM, 14);
  assert.equal(WATER_LOOK.whiteLeadM, 10);
  // Points 1 m apart; the water falls toward the end (index grows downstream). A steep stretch from 40 to 46 m.
  const along = Array.from({ length: 101 }, (_, i) => i), height = along.map(s => 10 - s * 0.001);
  const slope = along.map(s => (s >= 40 && s <= 46 ? 0.1 : 0.001));
  const out = riverWhiteSlope(along, height, slope);
  // On the step: its own slope (the carried value never passes `top`, the step's own value stays).
  for (let s = 40; s <= 46; s++) assert(Math.abs(out[s] - 0.1) < 1e-6, `on the step at ${s}: ${out[s]}`);
  // Below it: the white part (top - start) falls linearly to 0 over 14 m from the step's last point.
  for (const d of [1, 7, 13]) assert(Math.abs(out[46 + d] - (start + (top - start) * (1 - d / 14))) < 1e-6, `${d} m below`);
  // Above it: over 10 m from its first point.
  for (const d of [1, 5, 9]) assert(Math.abs(out[40 - d] - (start + (top - start) * (1 - d / 10))) < 1e-6, `${d} m above`);
  // Out of reach, the bed's own slope.
  assert(Math.abs(out[46 + 15] - 0.001) < 1e-9 && Math.abs(out[40 - 11] - 0.001) < 1e-9);
  // Monotone fade below and above: no second edge inside the reach.
  for (let s = 47; s < 60; s++) assert(out[s + 1] <= out[s] + 1e-9);
  for (let s = 30; s < 39; s++) assert(out[s] <= out[s + 1] + 1e-9);
  // Flowing the other way (the water falls toward the start), the tail is on the other side.
  const back = riverWhiteSlope(along, height.map(h => 20 - h), slope);
  assert(back[40 - 13] > start && back[46 + 13] <= 0.001 + 1e-9);
  // A level river stays level; too few points.
  assert(Array.from(riverWhiteSlope(along, along.map(() => 3), along.map(() => 0))).every(v => v === 0));
  assert.deepEqual(Array.from(riverWhiteSlope([], [], [])), []);
});

test('riverBedSlope measures the fall 4 m up- and downstream, shortened at the ends', () => {
  const along = Array.from({ length: 21 }, (_, i) => i * 2);
  assert(Array.from(riverBedSlope(along, along.map(s => 10 - s * 0.05))).every(v => Math.abs(v - 0.05) < 1e-6));
  assert(Array.from(riverBedSlope(along, along.map(s => s * 0.03))).every(v => Math.abs(v - 0.03) < 1e-6));
  assert(Array.from(riverBedSlope(along, along.map(() => 3))).every(v => v === 0));
  // A 1 m step between 18 and 20 m: only points whose 8 m window holds it read it, as 1 / 8.
  const step = riverBedSlope(along, along.map(s => s <= 18 ? 5 : 4));
  along.forEach((s, i) => assert(Math.abs(step[i] - (s >= 16 && s <= 22 ? 0.125 : 0)) < 1e-6, `at ${s} m: ${step[i]}`));
  // Uneven spacing, a shorter reach, and too few points.
  const uneven = [0, 1, 4, 5, 9, 15, 16];
  assert(Array.from(riverBedSlope(uneven, uneven.map(s => 2 - s * 0.04), 1)).every(v => Math.abs(v - 0.04) < 1e-6));
  assert.deepEqual(Array.from(riverBedSlope([0], [1])), [0]);
});

test('look swaps are all or nothing: a missing target keeps main\'s shader, says so once and never throws', async () => {
  const make = () => ({ vertexShader: 'A; B;', fragmentShader: 'C; D; C2;' });
  const done = make();
  assert.equal(applyWaterLookSwaps(done, 'x', [['vertexShader', 'A;', 'A; a;'], ['fragmentShader', 'D;', 'D; $&d;']]), true);
  assert.deepEqual(done, { vertexShader: 'A; a; B;', fragmentShader: 'C; D; $&d; C2;' });
  for (const target of ['missing target;', 'C']) { // absent, and not unique
    const kept = make(), { value, said } = await quietly(() => applyWaterLookSwaps(kept, 'far', [['vertexShader', 'A;', 'A; a;'], ['fragmentShader', target, 'x']]));
    assert.equal(value, false);
    assert.deepEqual(kept, make());
    assert.equal(said.length, 1); assert(said[0].includes('far') && said[0].includes(target));
  }
  assert.equal((await quietly(() => applyWaterLookSwaps(null, 'x', [['vertexShader', 'A', 'B']]))).value, false);

  // The river: without three.js's premultiplied-alpha hook the last cap is missing, so none of the seven swaps is made.
  const noHook = s => s.replace('#include <premultiplied_alpha_fragment>', '');
  const look = await waterView({ meta: LOOK }), plain = await waterView();
  const { value: kept, said } = await quietly(() => compileWith(look.material, 'standard', noHook));
  const base = compileWith(plain.material, 'standard', noHook);
  assert.equal(kept.vertexShader, base.vertexShader);
  assert.equal(kept.fragmentShader, base.fragmentShader);
  assert.equal(said.length, 1); assert.match(said[0], /Water look \(river\)/);
  look.dispose(); plain.dispose();

  // The paddy: without the opaque hook the rows line is missing and stays so.
  const noOpaque = s => s.replace('#include <opaque_fragment>', '');
  const rows = paddyLayer({ meta: { water_look: { rows: true } } }), flat = paddyLayer();
  const { value: keptRows, said: saidRows } = await quietly(() => compileWith(rows.waterMesh.material, 'standard', noOpaque));
  assert.equal(keptRows.fragmentShader, compileWith(flat.waterMesh.material, 'standard', noOpaque).fragmentShader);
  assert.equal(saidRows.length, 1); assert.match(saidRows[0], /Water look \(paddy\)/);
  rows.dispose(); flat.dispose();
});

test('rock-wake cards with white: colour toward [.82,.86,.84] under a .42 + .43 white cap, opacity .7 + .2 white, nothing else', () => {
  const meshesOf = c => ({ layer: createKamakuraRiverlife(c), meshes: c.scene.children[0].children });
  const plain = meshesOf(riverlifeContext());
  const plainFoam = plain.meshes.find(m => m.name === 'foam');
  assert.deepEqual(plainFoam.material.color.toArray(), [0.32, 0.36, 0.33]);
  assert.equal(plainFoam.material.opacity, 0.7);
  for (const white of [0.3, 0.7, 1]) {
    const look = meshesOf(riverlifeContext({ meta: { water_look: { white } } }));
    assert.deepEqual(look.meshes.map(m => m.name), plain.meshes.map(m => m.name));
    look.meshes.forEach((m, i) => {
      const p = plain.meshes[i], lib = m.material.isMeshLambertMaterial ? 'lambert' : 'basic';
      const sm = compile(m.material, lib), sp = compile(p.material, lib);
      assert.equal(m.material.customProgramCacheKey(), p.material.customProgramCacheKey());
      assert.equal(sm.vertexShader + sm.fragmentShader, sp.vertexShader + sp.fragmentShader);
      assert.deepEqual(uniformList(sm.uniforms), uniformList(sp.uniforms));
      assert.deepEqual(attributeList(m.geometry), attributeList(p.geometry));
      if (m.name !== 'foam') {
        assert.deepEqual(m.material.color.toArray(), p.material.color.toArray());
        assert.equal(m.material.opacity, p.material.opacity);
        return;
      }
      const cap = 0.42 + 0.43 * white, from = p.material.color.toArray();
      const want = [0.82, 0.86, 0.84].map((to, k) => Math.min(cap, from[k] + (to - from[k]) * white));
      m.material.color.toArray().forEach((v, k) => assert(Math.abs(v - want[k]) < 1e-9, `white ${white} channel ${k}: ${v}`));
      assert(Math.abs(m.material.opacity - (0.7 + 0.2 * white)) < 1e-9);
      if (white === 1) assert(Math.abs(m.material.color.g - 0.85) < 1e-9, 'the cap holds .86 at .85');
    });
    look.layer.dispose();
  }
  plain.layer.dispose();
});

test('paddy rows with the look: the rows line becomes the coarse rows, the rest and the rice stay main\'s', () => {
  // (Without W2c-40's sheen, so the key is main's; tests/kamakura-paddy-sheen.test.mjs takes the two together.)
  const plain = paddyLayer({ search: '?paddysheen=0' }), look = paddyLayer({ meta: { water_look: { rows: true } }, search: '?paddysheen=0' });
  assert.equal(look.waterMesh.material.customProgramCacheKey(), 'kamakura-paddy-water-v2-rows-33f');
  assert.equal(look.seedlingMesh.material.customProgramCacheKey(), 'kamakura-paddy-rice-v1');
  assert.equal(look.group.children.length, plain.group.children.length);
  const wp = compile(plain.waterMesh.material, 'standard'), wl = compile(look.waterMesh.material, 'standard');
  assert.equal(wl.fragmentShader.split(PADDY_ROWS_COARSE_GLSL).length, 2);
  assert(!wl.fragmentShader.includes(PADDY_ROWS_PLAIN_GLSL));
  assert.equal(wl.fragmentShader.replace(PADDY_ROWS_COARSE_GLSL, () => PADDY_ROWS_PLAIN_GLSL), wp.fragmentShader);
  assert.equal(wl.vertexShader, wp.vertexShader);
  assert.deepEqual(uniformList(wl.uniforms), uniformList(wp.uniforms));
  const rp = compile(plain.seedlingMesh.material, 'lambert'), rl = compile(look.seedlingMesh.material, 'lambert');
  assert.equal(rl.vertexShader + rl.fragmentShader, rp.vertexShader + rp.fragmentShader);
  assert.deepEqual(attributeList(look.waterMesh.geometry), attributeList(plain.waterMesh.geometry));
  assert.deepEqual(attributeList(look.seedlingMesh.geometry), attributeList(plain.seedlingMesh.geometry));
  checkSwap(PADDY_ROWS_PLAIN_GLSL, PADDY_ROWS_COARSE_GLSL);
  balanced(code(PADDY_ROWS_COARSE_GLSL));
  plain.dispose(); look.dispose();
});

test('coarse paddy rows keep the plain rows\' mean at every size (0.36 once closed), with 0.7 of the open rows\' contrast', () => {
  const N = 4096, span = 32; // whole periods of the 2x-32x rows
  const stats = (f, rowPx) => {
    const v = Array.from({ length: N }, (_, i) => f((i + 0.5) / N * span, rowPx)), mean = v.reduce((a, x) => a + x, 0) / N;
    return { mean, sd: Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / N) };
  };
  for (const rowPx of [0.05, 0.2, 0.35]) for (let i = 0; i < 64; i++) assert.equal(paddyRowsCoarse(i / 7, rowPx), paddyRowsPlain(i / 7, rowPx));
  for (const rowPx of [0.5, 0.8, 1.1, 1.5, 2, 3, 5, 8, 12, 17, 17.6, 25, 40]) {
    const plain = stats(paddyRowsPlain, rowPx), coarse = stats(paddyRowsCoarse, rowPx);
    assert(Math.abs(coarse.mean - plain.mean) < 1e-3, `rowPx ${rowPx}: mean ${coarse.mean} vs ${plain.mean}`);
    if (rowPx >= 1.1) {
      assert(Math.abs(plain.mean - 0.36) < 1e-12 && plain.sd < 1e-9);
      assert(Math.abs(coarse.mean - 0.36) < 1e-3, `rowPx ${rowPx}: ${coarse.mean}`);
      if (rowPx <= 12) assert(coarse.sd > 0.1, `rows kept at rowPx ${rowPx}: sd ${coarse.sd}`);
      if (rowPx >= 17.6) assert(coarse.sd < 1e-6, `16x rows closed at rowPx ${rowPx}`);
    }
  }
  // At 1.4 rows per pixel the 4x rows are whole and alone: 0.7 of the stripes' own light and dark.
  const open = stats((p, px) => paddyStripe(p), 0), at4 = stats(paddyRowsCoarse, 1.4);
  assert(Math.abs(at4.sd - 0.7 * open.sd) < 1e-3, `${at4.sd} vs ${0.7 * open.sd}`);
  assert(Math.abs(open.mean - 0.4404) < 1e-3, 'the open stripes average 0.4404, not 0.36');

  // The shader lines compute the same as the CPU twins.
  const glsl = { clamp: (x, a, b) => Math.min(b, Math.max(a, x)), log2: Math.log2, exp2: x => 2 ** x, floor: Math.floor,
    fract: x => x - Math.floor(x), mix: (a, b, t) => a + (b - a) * t, cos: Math.cos,
    smoothstep: (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); } };
  const run = src => {
    const body = src.replace(/\/\/[^\n]*/g, '').replace(/\bfloat\b/g, 'let');
    const fn = new Function('paddyStripeRaw', 'paddyRowPhase', 'paddyRowPx', ...Object.keys(glsl), body + '\nreturn paddyRows;');
    return (phase, rowPx) => fn(paddyStripe(phase), phase, rowPx, ...Object.values(glsl));
  };
  const shaderPlain = run(PADDY_ROWS_PLAIN_GLSL), shaderCoarse = run(PADDY_ROWS_COARSE_GLSL);
  for (const rowPx of [0.1, 0.4, 0.7, 1.1, 1.4, 2.5, 6, 11, 17, 30]) for (let i = 0; i < 97; i++) {
    const phase = i * 0.37;
    assert(Math.abs(shaderPlain(phase, rowPx) - paddyRowsPlain(phase, rowPx)) < 1e-6);
    assert(Math.abs(shaderCoarse(phase, rowPx) - paddyRowsCoarse(phase, rowPx)) < 1e-6, `rowPx ${rowPx} phase ${phase}`);
  }
});

// Compiles the look's shaders with glslc (as tests/kamakura-dusk.test.mjs does); null when glslc is absent.
async function glslcCompile(materials) {
  if (spawnSync('glslc', ['--version']).error?.code === 'ENOENT') return null;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'waterlook-glsl-'));
  const prefix = stage => `#version 310 es
    precision highp float;precision highp int;
    #define varying ${stage === 'vert' ? 'out' : 'in'}
    #define attribute in
    #define texture2D texture
    #define textureCube texture
    #define texture2DGradEXT textureGrad
    #define texture2DLodEXT textureLod
    #define TEXTURE_LOD_EXT
    #define HIGH_PRECISION
    #define STANDARD
    uniform mat4 modelMatrix,modelViewMatrix,projectionMatrix,viewMatrix;
    uniform mat3 normalMatrix;uniform vec3 cameraPosition;uniform bool isOrthographic;
    ${stage === 'vert' ? 'in vec3 position,normal;in vec2 uv;' : 'out vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\nvec4 linearToOutputTexel(vec4 v){return v;}'}
  `;
  let stages = 0;
  try {
    for (const m of materials) {
      const sh = compile(m, 'standard');
      for (const [prop, stage] of [['vertexShader', 'vert'], ['fragmentShader', 'frag']]) {
        const defs = Object.entries(m.defines ?? {}).map(([k, v]) => `#define ${k} ${v}`).join('\n');
        let code = prefix(stage) + defs + '\n' + expand(sh[prop]);
        code = code.replace(/\baverage\b/g, 'threeAverage').replace(/\bNUM_\w+\b/g, n => n === 'NUM_DIR_LIGHTS' ? '1' : '0');
        code = code.replace(/#pragma unroll_loop_start\s+for \( int i = (\d+); i < (\d+); i \+\+ \) \{([\s\S]+?)\}\s+#pragma unroll_loop_end/g, (_, a, b, body) => {
          let s = ''; for (let i = +a; i < +b; i++) s += body.replace(/\[\s*i\s*\]/g, '[ ' + i + ' ]').replace(/UNROLLED_LOOP_INDEX/g, String(i)); return s;
        });
        const file = path.join(dir, 'shader.' + stage);
        await fs.writeFile(file, code);
        const res = spawnSync('glslc', ['--target-env=opengl', '-fauto-bind-uniforms', '-fauto-map-locations', '-fshader-stage=' + stage, file, '-o', path.join(dir, 'shader.spv')], { encoding: 'utf8' });
        assert.equal(res.status, 0, `${m.customProgramCacheKey()} ${stage}: ${res.stderr}`);
        stages++;
      }
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  return stages;
}

test('the look\'s river and paddy shaders compile (glslc, when installed)', async t => {
  const river = await waterView({ meta: LOOK }), both = await waterView({ meta: LOOK, disc: DISC_OFF }), rows = paddyLayer({ meta: LOOK });
  // W2c-46: and the river with froth.
  const froth = await waterView({ meta: { water_look: { sky: 0.6, white: 1, froth: 1 } } });
  const stages = await glslcCompile([river.material, both.material, rows.waterMesh.material, froth.material]);
  t.diagnostic(stages === null ? 'glslc not installed; text checks only' : `glslc compiled ${stages} stages`);
  if (stages !== null) assert.equal(stages, 8);
  river.dispose(); both.dispose(); rows.dispose(); froth.dispose();
});

test('W2c-39, 39b and 40: the white flecks are bent and cut from two octaves, turned (&wflow=0) or not, and keep the far mean', () => {
  // The GLSL twin of shoreNoise (the same sin hash and smooth lattice), read where the shader reads it.
  const fract = x => x - Math.floor(x), h = (x, y) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const noise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = sm(0, 1, x - ix), fy = sm(0, 1, y - iy);
    const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  // W2c-39b: the lattice is turned off the flow and two octaves are cut (one octave on the flow's axes kept straight
  // sides at the overlook's grazing angle); whiteCut is where the cut keeps the mean.
  // W2c-40: on the flow's axes (turn 0) whiteFlowCut is where the cut keeps the mean.
  const k = 1 / WATER_LOOK.whiteBendCells, s = WATER_LOOK.whiteBendShift;
  for (const [turn, cut] of [[WATER_LOOK.whiteTurn, WATER_LOOK.whiteCut], [0, WATER_LOOK.whiteFlowCut]]) {
  const c = Math.cos(turn), sn = Math.sin(turn);
  const fleck = (x0, y0) => {
    const x = c * x0 - sn * y0, y = sn * x0 + c * y0;
    return sm(cut, cut + 0.3, 0.65 * noise(x, y) + 0.35 * noise(x * 2.3 + 5.3, y * 2.3 + 1.7)) * (0.55 + 0.45 * noise(x * 1.7 + 8.1, y * 1.7 + 4.4));
  };
  let sum = 0, n = 0, straight = 0;
  for (let i = 0; i < 400; i++) for (let j = 0; j < 400; j++) {
    const x = i * 0.1373 + 0.05, y = j * 0.1291 + 0.07;
    const bx = x + (noise(x * k + 3.1, y * k + 7.7) - 0.5) * s, by = y + (noise(x * k + 9.4, y * k + 1.3) - 0.5) * s;
    sum += fleck(bx, by); n++;
    // An edge of the cut along a lattice line: the pattern is cut on one side of x = whole and not along it.
    if (j % 4 === 0) straight += Math.abs((fleck(bx, by) > 0.2) - (fleck(bx, by + 0.12) > 0.2));
  }
  assert(Math.abs(sum / n - WATER_LOOK.whiteFarMean) < 0.01, `turn ${turn}: bent mean ${sum / n} for ${WATER_LOOK.whiteFarMean}`);
  assert(straight > 0);
  }
  // The bend moves a point by up to half the shift each way, and smoothly: neighbours a tenth of a fleck apart move by
  // much less than that (no tearing of the pattern).
  for (let i = 0; i < 2000; i++) {
    const x = i * 0.731, y = i * 0.377, d = 0.1;
    const w = (px, py) => [(noise(px * k + 3.1, py * k + 7.7) - 0.5) * s, (noise(px * k + 9.4, py * k + 1.3) - 0.5) * s];
    const [ax, ay] = w(x, y), [cx, cy] = w(x + d, y);
    assert(Math.abs(ax) <= s / 2 && Math.abs(ay) <= s / 2);
    assert(Math.hypot(cx - ax, cy - ay) < d * s * k * 2, 'the bend is smooth');
  }
});

test('W2c-46: froth (meta.water_look.froth) brightens the near flecks; &waterfroth=0, or none in the map, draws W2c-45\'s shader (the map\'s own white stays as set)', async () => {
  const { riverLookSwaps } = await load('kamakura-water-view.js');
  const FROTH = { water_look: { sky: 0.6, white: 1, froth: 1 } };
  assert.deepEqual(waterLookOf(FROTH), { sky: 0.6, white: 1, rows: false, froth: 1 });
  assert.deepEqual(waterLookOf(FROTH, '?waterfroth=0'), { sky: 0.6, white: 1, rows: false });
  assert.deepEqual(waterLookOf(FROTH, '?waterfroth=0.5'), { sky: 0.6, white: 1, rows: false, froth: 0.5 });
  // No froth without white, and a look without froth is the three parts alone.
  assert.deepEqual(waterLookOf({ water_look: { sky: 0.6, froth: 1 } }), { sky: 0.6, white: 0, rows: false });
  assert.deepEqual(waterLookOf(LOOK, '?waterfroth=1'), { sky: 0.6, white: 0.7, rows: true, froth: 1 });
  assert.deepEqual(waterLookOf(LOOK), { sky: 0.6, white: 0.7, rows: true });
  for (const bad of [-0.1, 1.1, '1', NaN]) assert.throws(() => validateWaterLook({ froth: bad }), /froth/);
  assert.doesNotThrow(() => validateMeta({ ...fixture().meta, water_look: FROTH.water_look }));
  // Froth 0 is W2c-45's text, swap for swap.
  assert.deepEqual(riverLookSwaps(true, true, true, 0), riverLookSwaps(true, true, true));
  const froth = await waterView({ meta: FROTH }), off = await waterView({ meta: FROTH, search: '?waterfroth=0' });
  const plain = await waterView({ meta: { water_look: { sky: 0.6, white: 1 } } });
  assert.equal(froth.material.customProgramCacheKey(), 'kamakura-water-11-shore6-look-33f-wflow-wfar-wwide-froth1');
  assert.equal(off.material.customProgramCacheKey(), plain.material.customProgramCacheKey());
  const a = compile(froth.material, 'standard'), b = compile(off.material, 'standard');
  assert.equal(b.fragmentShader, compile(plain.material, 'standard').fragmentShader);
  assert.equal(a.vertexShader, b.vertexShader);
  // Only the white's colour changes (x 1.45, still under the .85 cap) and one line lifts the near fleck.
  const la = a.fragmentShader.split('\n'), lb = b.fragmentShader.split('\n');
  const added = la.filter(l => !lb.includes(l)).map(l => l.trim());
  assert.equal(added.length, 2, added.join('\n'));
  assert.equal(added[0], 'lookFleck=min(1.0,lookFleck*(1.0+0.9*(1.0-lookFar)));');
  assert.match(added[1], /vec3\(1\.247,1\.305,1\.276\)\*mix\(0\.55,1\.0,uWaterLookDay\)/);
  assert.equal(lb.filter(l => !la.includes(l)).length, 1);
  assert(a.fragmentShader.includes('if(lookWhite>.04)gl_FragColor.rgb=min(gl_FragColor.rgb,vec3(0.85));'));
  for (const [from, to] of riverLookSwaps(true, true, true, 1).map(s => s.slice(1))) checkSwap(from, to);
  // Only suwa asks for froth; toge and idesawa keep their white water as it was.
  for (const id of ['suwa', 'toge', 'idesawa', 'fuchu', 'onakage', 'kotesashi']) {
    const map = (await import(`../tools/worlds/${id}.mjs`)).default;
    assert.equal(map.meta.water_look?.froth, id === 'suwa' ? 1 : undefined, id);
  }
  for (const v of [froth, off, plain]) v.dispose();
});

test('W2c-46: suwa\'s brook steps down about 0.45 m above the bridge, among boulders, where the overlook sees it largest', async () => {
  const map = (await import('../tools/worlds/suwa.mjs')).default;
  const dip = map.terrain.find(op => op.op === 'mound' && op.height < 0 && op.at[0] === 12.5 && op.at[1] === 40.4);
  assert(dip, 'the dip under the near reach');
  // After every massif and noise op, whose salts go by their index.
  const last = Math.max(...map.terrain.map((op, i) => (op.op === 'massif' || op.op === 'noise' ? i : -1)));
  assert(map.terrain.indexOf(dip) > last);
  const rocks = map.works.rocks;
  const riffle = rocks.find(r => r.id === 'brook_riffle');
  assert(riffle && riffle.count === 12 && rocks.at(-1) === riffle, 'the boulders, appended last');
});
