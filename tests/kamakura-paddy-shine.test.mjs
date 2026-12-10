// W2c-41: the paddy water's shine (PADDY_SHINE in dist/valley/kamakura-paddy-water.js), on the W2c-40 sheen. From fuchu's
// overlook the sheen's plots still read as flat blue boards on the grass: one colour edge to edge, nothing to say the water
// lies below its bunds, and the nearest plot's tufts in stripes. With the shine the water also mirrors the dome's thin high
// cloud, the far bund along each far waterline, more of the sky, and from high above draws its rows for the tufts.
// `&paddyshine=0` keeps the sheen as it was (tests/kamakura-paddy-sheen.test.mjs); `&paddysheen=0` main's water.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PADDY_SHEEN, PADDY_SHINE, paddyShineEnabled, paddyWaterline, paddyGroups, paddyOrigin } from '../dist/valley/kamakura-paddy-water.js';
import {
  PADDY_SHEEN_PARS, PADDY_SHEEN_HAZE, PADDY_SHEEN_SCHLICK, PADDY_SHINE_PARS, PADDY_SHINE_VERTEX_PARS, PADDY_SHINE_VERTEX_BODY,
  PADDY_SHINE_BANK, PADDY_SHINE_FLOOR, PADDY_SHINE_ROWS, PADDY_SHINE_ROWS_ANCHOR, PADDY_SHINE_RICE, PADDY_SHINE_RICE_ANCHOR,
  PADDY_WATER_VERTEX_PARS, PADDY_WATER_VERTEX_BODY, PADDY_RICE_VERTEX_BODY, paddyShineCloud, paddyLightChunk, paddyRiceBody,
  paddyBankCorner, createKamakuraPaddyWater,
} from '../dist/valley/kamakura-paddy-water-view.js';
import { kamakuraAtmosphere } from '../dist/valley/kamakura-atmosphere.js';
import { PADDY_ROWS_PLAIN_GLSL, PADDY_ROWS_COARSE_GLSL } from '../dist/valley/kamakura-water-look.js';
import { glslLint } from './helpers/kamakura-glsl-lint.mjs';
import { THREE, load } from './helpers/tree-modules.mjs';
import { paddyContext, paddyLayer, compile, uniformList } from './helpers/kamakura-water-fingerprint.mjs';

const { LEGACY_ATMOS: ATMOS } = await load('atmosphere.js');
const { kamakuraSkyMaterial } = await load('kamakura-atmosphere-view.js');
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const once = (text, piece) => text.split(piece).length === 2;

test('the shine is on with the sheen unless the address says &paddyshine=0', () => {
  for (const search of [undefined, '', '?paddyshine=1', '?paddyshine=', '?time=golden&fly=1']) assert.equal(paddyShineEnabled(search), true, String(search));
  for (const search of ['?paddyshine=0', '?paddysheen=0', '?paddysheen=0&paddyshine=1', '?time=golden&paddyshine=0']) assert.equal(paddyShineEnabled(search), false, search);
});

test('the shine changes the sheen\'s program by its own pieces only: four in the light, one each in the vertex and the rice', () => {
  const sheenOnly = paddyLightChunk({ sheen: true, shine: false }), shine = paddyLightChunk({ sheen: true, shine: true });
  for (const anchor of [PADDY_SHEEN_HAZE, PADDY_SHEEN_SCHLICK, PADDY_SHINE_FLOOR[0], PADDY_SHINE_ROWS_ANCHOR]) assert(once(sheenOnly, anchor), anchor);
  const expected = sheenOnly.replace(PADDY_SHEEN_HAZE, paddyShineCloud() + PADDY_SHEEN_HAZE).replace(PADDY_SHEEN_SCHLICK, PADDY_SHINE_BANK + PADDY_SHEEN_SCHLICK)
    .replace(PADDY_SHINE_FLOOR[0], PADDY_SHINE_FLOOR[1]).replace(PADDY_SHINE_ROWS_ANCHOR, PADDY_SHINE_ROWS_ANCHOR + PADDY_SHINE_ROWS);
  assert.equal(shine, expected);
  // The cloud under the dome's haze (its last step), the far bund before the mirror's share is worked out.
  assert(shine.indexOf(paddyShineCloud()) < shine.indexOf(PADDY_SHEEN_HAZE) && shine.indexOf(PADDY_SHINE_BANK) < shine.indexOf(PADDY_SHEEN_SCHLICK));
  for (const [options, key] of [
    [{}, 'kamakura-paddy-water-v2-sheen-40-shine-41'],
    [{ quality: 'light' }, 'kamakura-paddy-water-v2-sheen-40-shine-41'],
    [{ meta: { water_look: { rows: true } } }, 'kamakura-paddy-water-v2-rows-33f-sheen-40-shine-41'],
  ]) {
    const on = paddyLayer(options), off = paddyLayer({ ...options, search: '?paddyshine=0' });
    const son = compile(on.waterMesh.material, 'standard'), soff = compile(off.waterMesh.material, 'standard');
    assert.equal(on.waterMesh.material.customProgramCacheKey(), key);
    assert.equal(off.waterMesh.material.customProgramCacheKey(), key.replace('-shine-41', ''));
    // (The rows look swaps its one line in either.)
    const swap = text => (options.meta ? text.replace(PADDY_ROWS_PLAIN_GLSL, PADDY_ROWS_COARSE_GLSL) : text);
    assert.equal(son.fragmentShader, soff.fragmentShader.replace(swap(sheenOnly), () => swap(shine)).replace(PADDY_SHEEN_PARS, () => PADDY_SHEEN_PARS + PADDY_SHINE_PARS), JSON.stringify(options));
    assert.equal(son.vertexShader, soff.vertexShader.replace(PADDY_WATER_VERTEX_PARS, () => PADDY_WATER_VERTEX_PARS + PADDY_SHINE_VERTEX_PARS)
      .replace(PADDY_WATER_VERTEX_BODY, () => PADDY_WATER_VERTEX_BODY + PADDY_SHINE_VERTEX_BODY));
    // The sheen's uniforms, then the dome's sun colour for the cloud; the sheen's attributes, then the far waterlines.
    assert.deepEqual(uniformList(son.uniforms).slice(0, -1), uniformList(soff.uniforms));
    assert.deepEqual(Object.keys(son.uniforms).slice(-1), ['uPaddyCloudSun']);
    const gon = on.waterMesh.geometry, goff = off.waterMesh.geometry;
    assert.deepEqual(Object.keys(gon.attributes), [...Object.keys(goff.attributes), 'aPaddyBank']);
    for (const name of Object.keys(goff.attributes)) assert.deepEqual(Array.from(gon.attributes[name].array), Array.from(goff.attributes[name].array), name);
    assert.deepEqual(Array.from(gon.index.array), Array.from(goff.index.array));
    assert.equal(gon.attributes.aPaddyBank.itemSize, 4);
    assert.equal(gon.attributes.aPaddyBank.count, gon.attributes.position.count);
    // The rice: the height fade before the seedlings take their size, nothing else.
    const ron = compile(on.seedlingMesh.material, 'lambert'), roff = compile(off.seedlingMesh.material, 'lambert');
    assert(once(PADDY_RICE_VERTEX_BODY, PADDY_SHINE_RICE_ANCHOR));
    assert.equal(paddyRiceBody(true), PADDY_RICE_VERTEX_BODY.replace(PADDY_SHINE_RICE_ANCHOR, PADDY_SHINE_RICE + PADDY_SHINE_RICE_ANCHOR));
    assert.equal(paddyRiceBody(false), PADDY_RICE_VERTEX_BODY);
    assert.equal(ron.vertexShader, roff.vertexShader.replace(PADDY_RICE_VERTEX_BODY, () => paddyRiceBody(true)));
    assert.equal(ron.fragmentShader, roff.fragmentShader);
    assert.equal(on.seedlingMesh.material.customProgramCacheKey(), 'kamakura-paddy-rice-v1-shine-41');
    assert.equal(off.seedlingMesh.material.customProgramCacheKey(), 'kamakura-paddy-rice-v1');
    on.dispose(); off.dispose();
  }
  // Without the sheen there is no shine (main's program: tests/kamakura-water-look.test.mjs).
  const main = paddyLayer({ search: '?paddysheen=0&paddyshine=1' });
  assert.equal(main.waterMesh.geometry.attributes.aPaddyBank, undefined);
  assert.equal(main.waterUniforms.uPaddyCloudSun, undefined);
  main.dispose();
});

test('the mirrored cloud is the dome\'s thin high cloud, line for line; at dusk with the disc in the dome\'s dusk colours', () => {
  const golden = kamakuraAtmosphere('golden', { ...ATMOS, sunDir: ATMOS.sunDir.toArray() });
  golden.sunDir = new THREE.Vector3(...golden.sunDir);
  const disc = { enabled: true, dir: golden.sunDir.toArray() };
  const rename = line => line.trim().replace(/\bvec2 cp\b/, 'vec2 paddyCloudAt').replace(/\bcp\b/g, 'paddyCloudAt').replace(/\bfloat c\b/, 'float paddyCloudN')
    .replace(/\(c\)|, c\)/g, m => m.replace('c', 'paddyCloudN')).replace(/\bfloat cover\b/, 'float paddyCloud').replace(/\bcover\b/g, 'paddyCloud')
    .replace(/\bvec3 cloudCol\b/, 'vec3 paddyCloudCol').replace(/\bcloudCol\b/g, 'paddyCloudCol').replace(/\bd\.xz\b/g, 'paddyRay.xz')
    .replace(/\bmax\(h, 0\.0\)/g, 'max(paddyRise, 0.0)').replace(/\bh\)/g, 'paddyRise)').replace(/\buTime\b/g, 'uPaddyTime')
    .replace(/\bfbm\(/g, 'kzPaddyFbm(').replace(/\bsunColor\b/g, 'uPaddyCloudSun').replace(/\bpow\(sd,/g, 'pow(paddyCloudSd,')
    .replace(/\bmid\b/g, 'uPaddySkyMid').replace(/\bhorizon\b/g, 'uPaddySkyHorizon').replace(/^col = mix\(col,/, 'paddySky = mix(paddySky,');
  for (const [dusk, dome] of [[false, kamakuraSkyMaterial(golden, { value: 0 }, null)], [false, kamakuraSkyMaterial(golden, { value: 0 }, disc)], [true, kamakuraSkyMaterial(golden, { value: 0 }, disc, true)]]) {
    const lines = dome.fragmentShader.split('\n'), cloud = paddyShineCloud(dusk);
    for (const start of ['vec2 cp = d.xz', 'float c = fbm(', 'float cover = ', 'vec3 cloudCol = ', 'col = mix(col, cloudCol, cover * 0.55);']) {
      const line = lines.find(l => l.trim().startsWith(start));
      assert(line, start);
      const want = start.startsWith('col = mix') ? `paddySky = mix(paddySky, paddyCloudCol, paddyCloud * ${(0.55 * PADDY_SHINE.cloud).toFixed(2)});` : rename(line);
      assert(cloud.includes(want), `${dusk}: ${want}`);
    }
    // The cloud's light from the dome's own sun: the haze's (uPaddyHazeSun is the atmosphere's sunDir).
    const sd = lines.find(l => l.trim().startsWith('float sd = '));
    assert(sd.includes('max(dot(d, normalize(sunDir)), 0.0)') && cloud.includes('float paddyCloudSd = max(dot(paddyRay, normalize(uPaddyHazeSun)), 0.0);'));
    dome.dispose();
  }
  // The noise is the dome's, renamed.
  const legacy = kamakuraSkyMaterial(golden, { value: 0 }, null).fragmentShader;
  for (const [mine, theirs] of [['kzPaddyHash', 'hash'], ['kzPaddyNoise', 'noise'], ['kzPaddyFbm', 'fbm']]) {
    const own = PADDY_SHINE_PARS.split('\n').find(l => l.startsWith(`float ${mine}(`));
    const dome = legacy.split('\n').find(l => l.trim().startsWith(`float ${theirs}(`));
    assert.equal(own.replace(/kzPaddy(\w)/g, (_, c) => c.toLowerCase()), dome.trim(), mine);
  }
  const noiseBody = legacy.split('\n').find(l => l.trim().startsWith('return mix(mix(hash(i)'));
  assert(PADDY_SHINE_PARS.includes(noiseBody.trim().replace(/\bhash\(/g, 'kzPaddyHash(')));
});

test('a dusk sky with the disc keys its own water program', () => {
  const golden = paddyLayer({ search: '?time=golden' });
  const context = { ...paddyContext({ search: '?time=dusk' }), disc: { enabled: true, dir: [0.6, 0.1, 0.79] } };
  const dusk = createKamakuraPaddyWater(context, { now: () => 0 });
  assert.equal(dusk.waterMesh.material.customProgramCacheKey(), 'kamakura-paddy-water-v2-sheen-40-shine-41-dusk');
  assert.equal(golden.waterMesh.material.customProgramCacheKey(), 'kamakura-paddy-water-v2-sheen-40-shine-41');
  assert(compile(dusk.waterMesh.material, 'standard').fragmentShader.includes(paddyShineCloud(true)));
  assert(!compile(golden.waterMesh.material, 'standard').fragmentShader.includes(paddyShineCloud(true)));
  golden.dispose(); dusk.dispose();
});

test('the waterline: where the ground between two cells\' centres passes the water\'s level, never past the cell\'s own edge', () => {
  // A plot of 3 by 2 cells of 2 m: mud at 1.0 (one cell at 1.05), water at 1.1, bund 0.25 up; one cell beyond the -x side lies lower.
  const cells = [], heights = new Map();
  for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) { cells.push({ i, j }); heights.set(`${i},${j}`, 1); }
  heights.set('0,1', 1.05);
  const group = { cell: 2, level: 1.1, cells };
  const round = sides => sides.map(v => (v === null ? v : Number(v.toFixed(9))));
  const lines = paddyWaterline(group, (i, j) => heights.get(`${i},${j}`) ?? (i < 0 && j === 0 ? 0.9 : 1.25)).map(round);
  // (0, 0): the -x neighbour below the water (the water's mesh ends at the cell's edge), the -z neighbour a bund.
  assert.deepEqual(lines[0], [1, null, 0.8, null]);
  // (1, 0): a bund on the -z side only; 0.8 m out at a depth of 0.10 (8 depths), the waterline fuchu's dikes now show.
  assert.deepEqual(lines[1], [null, null, 0.8, null]);
  // (0, 1): mud 0.05 under the water, so the waterline lies 0.05 / 0.2 of the way to the next centre.
  assert.deepEqual(lines[3], [0.5, null, null, 0.5]);
  // A cell whose mud stands above the water has its waterline at its centre.
  assert.deepEqual(paddyWaterline({ cell: 2, level: 1, cells: [{ i: 0, j: 0 }] }, () => 1.2)[0], [0, 0, 0, 0]);
});

test('the far waterlines across a cell: metres to each side\'s waterline, 0 on it, exact along the cell\'s axes', () => {
  const half = 1, lines = [0.8, null, 0.3, 1];
  const corners = [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([si, sj]) => ({ si, sj, v: paddyBankCorner(lines, half, si, sj) }));
  // Bilinear across the quad, as the GPU's interpolation on each triangle is along its edges and axes.
  const at = (x, z) => [0, 1, 2, 3].map(k => corners.reduce((s, c) => s + c.v[k] * (1 + c.si * x / half) * (1 + c.sj * z / half) / 4, 0));
  for (const x of [-1, -0.5, 0, 0.5, 1]) {
    const v = at(x, 0);
    assert(Math.abs(v[0] - (x + 0.8)) < 1e-12 && Math.abs(v[2] - 0.3) < 1e-12 && Math.abs(v[3] - 1) < 1e-12, String(x));
    assert.equal(v[1], PADDY_SHINE.openM, 'a side open to more water is never near');
  }
  assert(Math.abs(at(-0.8, 0)[0]) < 1e-12, 'zero on the west waterline');
  assert(Math.abs(at(0, -0.3)[2]) < 1e-12 && Math.abs(at(0, 1)[3]) < 1e-12, 'zero on the north and south waterlines');
  // On the test's plot: each quad's west value is the distance from its centre's waterline (the geometry's own numbers).
  const layer = paddyLayer(), g = layer.waterMesh.geometry, pos = g.attributes.position.array, bank = g.attributes.aPaddyBank.array;
  const ctx = paddyContext(), grid = ctx.data.meta.grid, [x0, z0] = paddyOrigin(grid.width, grid.height, grid.cell_m);
  const heightAt = (i, j) => ctx.terrain.heightAt(x0 + i * grid.cell_m, z0 + j * grid.cell_m);
  const prep = paddyGroups({ width: grid.width, height: grid.height, cell: grid.cell_m, surface: ctx.data.surface, heightAt, depth_m: 0.06 });
  const wl = paddyWaterline(prep.groups[0], heightAt);
  let edges = 0;
  for (let q = 0; q < pos.length / 12; q++) {
    const cell = prep.groups[0].cells[q], cx = (pos[q * 12] + pos[q * 12 + 6]) / 2;
    for (let v = 0; v < 4; v++) {
      const x = pos[q * 12 + v * 3], west = bank[(q * 4 + v) * 4];
      if (wl[q][0] === null) assert.equal(west, PADDY_SHINE.openM);
      else { assert(Math.abs(west - (x - (cx - wl[q][0]))) < 1e-5); edges++; }
    }
    assert.equal(prep.groups[0].x0 + cell.i * grid.cell_m, cx);
  }
  assert(edges > 0);
  // 0.06 m of water over mud 1 m under its bund on 4 m cells: 0.24 m out from the edge cells' centres.
  assert(wl.some(sides => sides[0] !== null && Math.abs(sides[0] - 0.24) < 1e-9));
  layer.dispose();
});

test('the far bund\'s band: as wide as a bund of bankM seen in the water at the look\'s dip, none for a walker', () => {
  const { bankM, bandM, dip, shade, highM } = PADDY_SHINE;
  for (const piece of [
    `clamp(${bankM.toFixed(2)} / max(paddyDipTan, 0.001), ${bandM[0].toFixed(2)}, ${bandM[1].toFixed(2)})`,
    `smoothstep(${dip[0].toFixed(2)}, ${dip[1].toFixed(2)}, abs(paddyEye.y))`, `paddyBank * ${shade.toFixed(2)}`,
    'smoothstep(vec4(0.05), vec4(0.35), vec4(-paddyAway.x, paddyAway.x, -paddyAway.y, paddyAway.y))',
  ]) assert(PADDY_SHINE_BANK.includes(piece), piece);
  const band = (up, plan) => Math.min(bandM[1], Math.max(bandM[0], bankM / (up / plan)));
  const gate = (up, plan) => smooth(dip[0], dip[1], up / Math.hypot(up, plan));
  // From fuchu's overlook (47 m up, plots 35 to 120 m out) a band of 0.25 to 0.75 m, the whole of it.
  for (const plan of [35, 60, 120]) {
    assert(band(47, plan) >= bandM[0] && band(47, plan) <= 0.8, `${plan} m`);
    assert.equal(gate(47, plan), 1, `${plan} m`);
  }
  // A walker's eyes (1.6 m) see none past 20 m, where the sheen is whole.
  for (const plan of [20, 40, 100]) assert.equal(gate(1.6, plan), 0, `${plan} m`);
  // Only the sides that face away from the eye: a plot seen from the south has its band along the north waterline.
  const far = (away, side) => smooth(0.05, 0.35, [-away[0], away[0], -away[1], away[1]][side]);
  assert.equal(far([0, -1], 2), 1);
  assert.equal(far([0, -1], 3), 0);
  // The rows for the tufts from high over the water: none at a walker's height, whole at the overlooks'.
  assert(PADDY_SHINE_ROWS.includes(`smoothstep(${highM[0].toFixed(1)}, ${highM[1].toFixed(1)}, cameraPosition.y - vPaddyWorld.y)`));
  assert(PADDY_SHINE_RICE.includes(`1.0 - smoothstep(${highM[0].toFixed(1)}, ${highM[1].toFixed(1)}, cameraPosition.y - paddyRoot.y)`));
  assert.equal(smooth(highM[0], highM[1], 1.6), 0);
  assert.equal(smooth(highM[0], highM[1], 47), 1);
  // The sky takes more of the mirror than the sheen's floor.
  assert(PADDY_SHINE_FLOOR[1] === `mix(${PADDY_SHINE.floor.toFixed(2)}, 1.0, paddySchlick)` && PADDY_SHINE.floor > PADDY_SHEEN.floor && PADDY_SHINE.floor < 1);
});

test('the shine\'s GLSL: balanced, float literals only, every name declared or the water\'s', () => {
  const known = new Set(['float', 'vec2', 'vec3', 'vec4', 'uniform', 'varying', 'attribute', 'return', 'paddyRay', 'paddyRise', 'paddySky', 'paddyEye',
    'uPaddyTime', 'uPaddySkyMid', 'uPaddySkyHorizon', 'uPaddyHazeSun', 'vPaddyWorld', 'cameraPosition', 'paddyStripeFade', 'paddyFade', 'paddyRoot',
    // The dome's noise declares its fraction with the floor (`vec2 i = floor(p), f = fract(p)`).
    'f']);
  glslLint(PADDY_SHINE_PARS + paddyShineCloud() + paddyShineCloud(true) + PADDY_SHINE_BANK + PADDY_SHINE_ROWS + PADDY_SHINE_RICE, known);
  glslLint(PADDY_SHINE_VERTEX_PARS + PADDY_SHINE_VERTEX_BODY, new Set(['attribute', 'varying', 'vec4']));
});
