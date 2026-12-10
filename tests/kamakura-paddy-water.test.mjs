import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../dist/vendor/three.module.min.js';
import { validateMeta } from '../dist/valley/kamakura-data.js';
import { PADDY, validatePaddy, paddySettings, paddyEnabled, paddyPolicy, paddyOrigin, paddyGroups, paddyTuftsInCell, paddySeedlings, paddyTuftsPerCell, paddyReach, paddyCover, paddyHidden } from '../dist/valley/kamakura-paddy-water.js';
import { createKamakuraPaddyWater, paddyTuftGeometry } from '../dist/valley/kamakura-paddy-water-view.js';
import { SEA_CALM_GLSL } from '../dist/valley/kamakura-sea-calm.js';
import { fixture } from './helpers/kamakura-fixture.mjs';

function makeGrid(width, height, cell = 4) {
  const surface = new Uint8Array(width * height).fill(2);
  const heights = new Float32Array(width * height).fill(5);
  const set = (i, j, code, h) => { surface[j * width + i] = code; heights[j * width + i] = h; };
  const [x0, z0] = paddyOrigin(width, height, cell);
  const terrain = {
    cell, bounds: { minX: x0, maxX: -x0, minZ: z0, maxZ: -z0 },
    heightAt(x, z) {
      const i = Math.max(0, Math.min(width - 1, Math.round((x - x0) / cell)));
      const j = Math.max(0, Math.min(height - 1, Math.round((z - z0) / cell)));
      return heights[j * width + i];
    },
  };
  return { width, height, cell, surface, heights, set, terrain, heightAt: (i, j) => heights[j * width + i] };
}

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

test('meta.paddy validation accepts valid objects and rejects water:false, bad ranges and unknown keys', () => {
  validatePaddy(undefined);
  for (const paddy of [{ water: true }, { water: true, rows_m: 0.2, depth_m: 0.03 }, { water: true, rows_m: 0.6, depth_m: 0.15 }]) {
    const f = fixture(); f.meta.paddy = paddy;
    assert.equal(validateMeta(f.meta), f.meta);
  }
  assert.deepEqual(paddySettings({ water: true }), { water: true, rows_m: 0.3, depth_m: 0.06 });
  for (const bad of [
    null, [], true, 'yes', {}, { water: false }, { water: 1 }, { water: 'true' },
    { water: true, rows_m: 0.19 }, { water: true, rows_m: 0.61 }, { water: true, rows_m: NaN },
    { water: true, depth_m: 0.02 }, { water: true, depth_m: 0.16 }, { water: true, depth_m: Infinity },
    { water: true, extra: 1 },
  ]) {
    const f = fixture(); f.meta.paddy = bad;
    assert.throws(() => validateMeta(f.meta));
  }
  assert.equal(paddyEnabled(''), true);
  assert.equal(paddyEnabled('?paddy=0'), false);
  assert.equal(paddyEnabled('?layers=0'), false);
});

test('grouping separates two paddies at different levels, skips small and uneven basins, and computes principal row axis', () => {
  const g = makeGrid(20, 20, 4);
  // Paddy A: 5 wide x 2 tall (east-west longer axis), mud at 10.00..10.04 m
  for (let j = 1; j <= 2; j++) for (let i = 1; i <= 5; i++) g.set(i, j, 7, 10.0 + (i % 2) * 0.04);
  // Paddy B: 2 wide x 6 tall (north-south longer axis), mud at 12.20..12.25 m
  for (let j = 1; j <= 6; j++) for (let i = 10; i <= 11; i++) g.set(i, j, 7, 12.2 + (j % 2) * 0.05);
  // Paddy C: too small (2 cells only)
  g.set(15, 2, 7, 8.0); g.set(16, 2, 7, 8.0);
  // Paddy D: uneven (variation 0.40 m > 0.25 m)
  for (let i = 1; i <= 4; i++) g.set(i, 12, 7, 6.0 + (i === 4 ? 0.4 : 0));

  const res = paddyGroups({ width: g.width, height: g.height, cell: g.cell, surface: g.surface, heightAt: g.heightAt, depth_m: 0.08 });
  assert.equal(res.found, 4);
  assert.equal(res.groups.length, 2);
  assert.equal(res.skippedSmall, 1);
  assert.equal(res.skippedUneven, 1);
  assert.equal(res.skipped, 2);
  assert.equal(res.waterTriangles, (10 + 12) * 2);

  const [a, b] = res.groups;
  assert.equal(a.cells.length, 10);
  assert.equal(b.cells.length, 12);
  assert(Math.abs(a.level - 10.08) < 1e-5);
  assert(Math.abs(b.level - 12.28) < 1e-5);
  // Longer axis: A is along X ([1, 0]), B is along Z ([0, 1]) -> neighbouring paddies differ.
  assert(Math.abs(a.axis[0]) > 0.99 && Math.abs(a.axis[1]) < 0.01);
  assert(Math.abs(b.axis[1]) > 0.99 && Math.abs(b.axis[0]) < 0.01);
  // Across is perpendicular and unit length.
  for (const grp of [a, b]) {
    assert(Math.abs(grp.axis[0] * grp.across[0] + grp.axis[1] * grp.across[1]) < 1e-9);
    assert(Math.abs(Math.hypot(...grp.axis) - 1) < 1e-9);
    assert(Math.abs(Math.hypot(...grp.across) - 1) < 1e-9);
  }
});

test('seedling positions are deterministic, strictly inside their paddy group and off the bunds', () => {
  const g = makeGrid(12, 12, 4);
  for (let j = 3; j <= 5; j++) for (let i = 3; i <= 7; i++) g.set(i, j, 7, 5.0);
  const res = paddyGroups({ width: g.width, height: g.height, cell: g.cell, surface: g.surface, heightAt: g.heightAt });
  const grp = res.groups[0];
  const a = paddySeedlings(grp, { rows_m: 0.3 });
  const b = paddySeedlings(grp, { rows_m: 0.3 });
  assert.deepEqual(a, b);
  assert(a.length > 500);
  const cellSet = new Set(grp.cells.map(c => `${c.i},${c.j}`));
  for (const t of a) {
    const ii = Math.round(t.x / grp.cell + (grp.width - 1) / 2);
    const jj = Math.round(t.z / grp.cell + (grp.height - 1) / 2);
    assert(cellSet.has(`${ii},${jj}`), `tuft landed outside group at cell ${ii},${jj}`);
    assert.equal(g.surface[jj * g.width + ii], 7);
    assert(t.h >= PADDY.heightMin && t.h <= PADDY.heightMax);
  }
  // Cell helper matches full group without duplicates.
  const perCell = grp.cells.flatMap(c => paddyTuftsInCell(grp, c.i, c.j, 0.3));
  assert.equal(perCell.length, a.length);
});

test('policy scales range and capacity per quality and automatic adapt step 0..3', () => {
  assert.deepEqual(paddyPolicy('standard', 0), { rangeM: 50, capacity: 24000, instances: true, stripes: true });
  assert.deepEqual(paddyPolicy('light', 0), { rangeM: 30, capacity: 8000, instances: true, stripes: true });
  for (const q of ['standard', 'light']) {
    const p = [0, 1, 2, 3].map(s => paddyPolicy(q, s));
    assert(p[0].rangeM > p[1].rangeM && p[1].rangeM > p[2].rangeM && p[3].rangeM === 0);
    assert(p[0].capacity > p[1].capacity && p[1].capacity > p[2].capacity && p[3].capacity === 0);
    assert.equal(p[3].instances, false);
    assert.equal(p[3].stripes, true);
  }
});

test('factory returns null without meta.paddy or with &paddy=0 / &layers=0; view draws <=2 calls, shadows off, shared calm shader, debug & adapt', () => {
  const g = makeGrid(16, 16, 4);
  for (let j = 5; j <= 8; j++) for (let i = 5; i <= 10; i++) g.set(i, j, 7, 4.0);
  // Add one skipped small group and one skipped uneven group for debug accounting.
  g.set(1, 1, 7, 4.0); g.set(2, 1, 7, 4.0);
  for (let i = 1; i <= 4; i++) g.set(i, 14, 7, 4.0 + (i === 1 ? 0.5 : 0));

  const baseData = (paddy) => ({
    meta: { grid: { width: g.width, height: g.height, cell_m: g.cell }, surface: { file: 'surface_class_u8.bin', encoding: 'uint8' }, ...(paddy !== undefined ? { paddy } : {}) },
    surface: g.surface,
  });
  const ctx = (paddy, search = '', quality = 'standard') => ({
    scene: new THREE.Scene(), terrain: g.terrain, data: baseData(paddy), search, quality,
    wind: { uTime: { value: 0 }, uWind: { value: 1 }, uWindDir: { value: new THREE.Vector2(1, 0) } },
    sunDir: new THREE.Vector3(0.5, 0.3, 0.8).normalize(),
  });

  assert.equal(createKamakuraPaddyWater(ctx(undefined)), null);
  assert.equal(createKamakuraPaddyWater(ctx({ water: false })), null);
  assert.equal(createKamakuraPaddyWater(ctx({ water: true }, '?paddy=0')), null);
  assert.equal(createKamakuraPaddyWater(ctx({ water: true }, '?layers=0')), null);

  const c = ctx({ water: true, rows_m: 0.35, depth_m: 0.07 }, '?debug=1&paddydebug=1');
  const layer = createKamakuraPaddyWater(c, { now: () => 0 });
  assert(layer);
  assert.equal(layer.waterMesh.castShadow, false);
  assert.equal(layer.waterMesh.receiveShadow, false);
  assert.equal(layer.waterMesh.renderOrder, 2);
  assert.equal(layer.waterMesh.material.polygonOffset, true);
  assert.equal(layer.seedlingMesh.castShadow, false);
  assert.equal(layer.seedlingMesh.receiveShadow, false);
  assert.equal(layer.seedlingMesh.instanceMatrix.count, 24000);
  // At most 2 draw calls (water + seedlings), 7 vertex attribute slots on instanced seedlings (well under 16).
  assert.equal(layer.group.children.length, 2);
  const tuft = paddyTuftGeometry();
  assert.equal(Object.keys(tuft.attributes).length + 4, 7);
  tuft.dispose();

  // Compile both shaders and verify shared SEA_CALM_GLSL + valid GLSL syntax.
  const ws = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  layer.waterMesh.material.onBeforeCompile(ws);
  assert(ws.fragmentShader.includes(SEA_CALM_GLSL));
  // The calls, not only the definitions: an insertion point that three.js renamed would leave these out without an error.
  assert(ws.fragmentShader.includes('kzCalmShade(outgoingLight, paddyEye'));
  assert(ws.fragmentShader.includes('kzCalmRipple(vPaddyWorld.xz'));
  assert(ws.fragmentShader.includes('kzCalmGlitter(paddyEye'));
  assert(ws.fragmentShader.includes('diffuseColor.rgb = vec3(0.10, 0.13, 0.075)'));
  // W2c-39: far water hides the mud, and a share of the low sky is laid on before the mirror and the bund's reflection.
  assert(PADDY.waterFarAlpha >= 0.8 && PADDY.waterFarAlpha <= 0.94 && PADDY.skyLift > 0 && PADDY.skyLift < 0.5);
  assert(ws.fragmentShader.includes(`mix(mix(${PADDY.waterFarAlpha.toFixed(2)}, 0.36, paddyNear), 0.94, paddyFresnel)`));
  const lift = `mix(uPaddySkyHorizon, uPaddySkyCool, 0.65), ${PADDY.skyLift.toFixed(2)})`;
  assert(ws.fragmentShader.includes(lift) && ws.fragmentShader.indexOf(lift) < ws.fragmentShader.indexOf('kzCalmShade(outgoingLight, paddyEye'));
  assert(ws.vertexShader.includes('vPaddyWorld = (modelMatrix * vec4(transformed, 1.0)).xyz'));
  assert.equal(ws.uniforms.uPaddyRowM.value, 0.35);
  // The far rows take their share from the tufts' own shape at this map's row spacing, and the shader spends it.
  assert.deepEqual(ws.uniforms.uPaddyCover.value.toArray(), [paddyCover(0.35).side, paddyCover(0.35).top]);
  assert(ws.fragmentShader.includes('uPaddyCover.x * sqrt(1.0 - paddyDip * paddyDip)'));
  assert(ws.fragmentShader.includes('uPaddyCover.y * paddyDip'));
  assert(ws.fragmentShader.includes('float paddyCover = 1.0 - exp(-paddyLeaf / paddyDip);'));
  assert(ws.fragmentShader.includes('paddyPatch * paddyCover * mix(paddyRows / 0.36, 1.0, paddyCover)'));
  assert.equal(ws.uniforms.uPaddyDebug.value, 1);
  assertValidGlsl(ws.vertexShader);
  assertValidGlsl(ws.fragmentShader);

  const rs = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  layer.seedlingMesh.material.onBeforeCompile(rs);
  assert(rs.vertexShader.includes('vec3 transformed = position * paddyFade;'));
  assert(!rs.vertexShader.includes('#include <begin_vertex>'));
  assert.equal(rs.uniforms.uPaddyTime, c.wind.uTime);
  assert.equal(rs.uniforms.uPaddyWind, c.wind.uWind);
  assert.equal(rs.uniforms.uPaddyDebug.value, 1);
  assertValidGlsl(rs.vertexShader);
  assertValidGlsl(rs.fragmentShader);

  // Incremental streaming populates seedlings around the viewer over frames.
  for (let i = 0; i < 40; i++) layer.update({ dt: 0.016, time: i * 0.016, wind: 1, windDir: [1, 0], pos: { x: 0, y: 4, z: 0 }, yaw: 0 });
  const info = globalThis.__kzPaddy();
  assert.equal(info.groups.found, 3);
  assert.equal(info.groups.active, 1);
  assert.equal(info.groups.skipped, 2);
  assert.equal(info.groups.skippedSmall, 1);
  assert.equal(info.groups.skippedUneven, 1);
  assert.equal(info.waterTriangles, 24 * 2);
  assert(info.instances > 0 && info.instances <= 24000);
  assert.equal(info.draws, 2);
  assert.deepEqual(info.policy, paddyPolicy('standard', 0));

  // Step 3 switches to stripes only: 0 instances, 1 draw call (water mesh only).
  layer.setAdapt(3);
  const info3 = globalThis.__kzPaddy();
  assert.equal(info3.instances, 0);
  assert.equal(info3.draws, 1);
  assert.equal(info3.policy.instances, false);
  assert.equal(info3.policy.stripes, true);
  assert(layer.waterUniforms.uPaddyStripeStart.value < layer.waterUniforms.uPaddyStripeFull.value);
  assert(layer.waterUniforms.uPaddyStripeFull.value < 0);

  // Dispose removes meshes and deletes __kzPaddy.
  layer.dispose();
  assert.equal(globalThis.__kzPaddy, undefined);
  assert.equal(c.scene.children.length, 0);

  // Light quality uses 8,000 instance capacity and 30 m range.
  const cl = ctx({ water: true }, '?debug=1', 'light');
  const lightLayer = createKamakuraPaddyWater(cl, { now: () => 0 });
  assert.equal(lightLayer.seedlingMesh.instanceMatrix.count, 8000);
  assert.deepEqual(globalThis.__kzPaddy().policy, paddyPolicy('light', 0));
  lightLayer.dispose();
  assert.equal(globalThis.__kzPaddy, undefined);
});

// A square paddy of `side` cells in the middle of a grid `size` cells wide, and a layer over it.
function widePaddy({ size = 60, side = 50, cell = 4, mud = () => 4.0, quality = 'standard', extra = {} } = {}) {
  const g = makeGrid(size, size, cell), from = (size - side) / 2;
  for (let j = from; j < from + side; j++) for (let i = from; i < from + side; i++) { const h = mud(i, j); if (h !== null) g.set(i, j, 7, h); }
  const context = {
    scene: new THREE.Scene(), terrain: g.terrain, search: '?debug=1', quality,
    data: { meta: { grid: { width: size, height: size, cell_m: cell }, surface: { file: 'surface_class_u8.bin', encoding: 'uint8' }, paddy: { water: true } }, surface: g.surface },
    wind: { uTime: { value: 0 }, uWind: { value: 1 }, uWindDir: { value: new THREE.Vector2(1, 0) } },
    sunDir: new THREE.Vector3(0.5, 0.3, 0.8).normalize(), ...extra,
  };
  const layer = createKamakuraPaddyWater(context, { now: () => 0 });
  let time = 0;
  const stand = (x, z, frames = 160) => {
    for (let i = 0; i < frames; i++) { time += 0.016; layer.update({ dt: 0.016, time, wind: 1, windDir: [1, 0], pos: { x, y: 4, z }, yaw: 0 }); }
  };
  // Seedlings standing within `radius` of a point (a place that was given back has no height).
  const planted = (x, z, radius) => {
    const a = layer.seedlingMesh.instanceMatrix.array;
    let n = 0;
    for (let k = 0; k < layer.seedlingMesh.count; k++) if (a[k * 16 + 5] > 0 && Math.hypot(a[k * 16 + 12] - x, a[k * 16 + 14] - z) <= radius) n++;
    return n;
  };
  return { g, context, layer, stand, planted };
}

test('the reach shortens to what the pool can pay for, nearest cells first', () => {
  assert.equal(paddyTuftsPerCell(4, 0.3), 16 / (0.3 * PADDY.alongM));
  const rule = { capacity: 24000, perCell: 200, rangeM: 50, cell: 4 };        // the pool pays for 108 cells
  const distances = Array.from({ length: 400 }, (_, i) => i * 0.25);
  assert.equal(paddyReach(distances.slice(0, 108), rule), 50);
  assert.equal(paddyReach(distances, rule), 108 * 0.25 - 4 * PADDY.edge);
  assert.equal(paddyReach(distances.map(d => d + 100), rule), 50);            // never past the policy range
  assert.equal(paddyReach(distances, { ...rule, capacity: 0 }), 0);
  assert.equal(paddyReach([], rule), 50);
});

test('a paddy wider than the pool keeps the cells around a moving viewer planted', () => {
  const { layer, stand, planted } = widePaddy();                              // 200 m square: 533,000 seedlings for a pool of 24,000
  const around = Math.PI * 12 * 12 / (PADDY.rowsDefault * PADDY.alongM);      // seedlings a circle of 12 m holds
  for (const x of [-60, -45, -30, -15, 0, 15, 30, 45]) {
    stand(x, 0);
    const n = planted(x, 0, 12), info = globalThis.__kzPaddy();
    assert(n > around * 0.97 && n < around * 1.03, `at x=${x}: ${n} seedlings within 12 m, about ${Math.round(around)} expected`);
    assert(info.instances <= 24000);
    assert(info.reach.targetM > 15 && info.reach.targetM < 25, `reach ${info.reach.targetM}`);
    assert.equal(info.cells.pending, 0);
    // The seedlings fade out, and the rows drawn by the water take over, at the reach.
    assert.equal(info.reach.nowM, info.reach.targetM);
    assert.equal(layer.riceUniforms.uPaddyRange.value, info.reach.nowM);
    assert.equal(layer.waterUniforms.uPaddyStripeFull.value, info.reach.nowM);
    assert.equal(layer.waterUniforms.uPaddyStripeStart.value, info.reach.nowM - 10);
  }
  layer.dispose();
});

test('the reach slides when the pool can pay for more or less, and a small paddy keeps the whole policy range', () => {
  // Paddy only east of x = 0: from far in the west the pool pays for everything in range, inside the paddy it does not.
  const { layer, stand } = widePaddy({ mud: (i) => i >= 30 ? 4.0 : null });
  stand(-60, 0, 30);
  assert.equal(globalThis.__kzPaddy().reach.targetM, 50);
  assert.equal(layer.riceUniforms.uPaddyRange.value, 50);
  stand(40, 0, 1);                                                             // one frame after stepping in: 16 m/s * 0.016 s
  const first = globalThis.__kzPaddy().reach;
  assert(first.targetM < 25);
  assert(Math.abs(first.nowM - (50 - PADDY.reachSpeedM * 0.016)) < 1e-9);
  stand(40, 0, 200);
  assert.equal(globalThis.__kzPaddy().reach.nowM, first.targetM);
  layer.dispose();
});

test('seedlings stand on the mud where it rises above the water, and the water shows the sun of the sky', () => {
  // West half 0.2 m higher: the water (lowest mud + 0.06) lies 0.14 m under that mud.
  const { layer, stand, g } = widePaddy({ size: 20, side: 10, mud: (i) => i < 10 ? 4.2 : 4.0 });
  stand(0, 0, 200);
  const a = layer.seedlingMesh.instanceMatrix.array;
  let high = 0, low = 0;
  for (let k = 0; k < layer.seedlingMesh.count; k++) {
    if (!(a[k * 16 + 5] > 0)) continue;
    const y = a[k * 16 + 13], mud = g.terrain.heightAt(a[k * 16 + 12], a[k * 16 + 14]);
    if (mud > 4.1) { high++; assert(Math.abs(y - (4.2 - 0.01)) < 1e-6, `root ${y} on mud ${mud}`); }
    else { low++; assert(Math.abs(y - (4.06 - 0.02)) < 1e-6, `root ${y} under water`); }
  }
  assert(high > 1000 && low > 1000);
  assert(layer.waterUniforms.SUN_DIR_W.value.distanceTo(new THREE.Vector3(0.5, 0.3, 0.8).normalize()) < 1e-12);
  assert(layer.waterUniforms.uPaddySun.value.r > 0);
  layer.dispose();

  // Like the sea: a moved disc replaces the light's direction, a hidden disc leaves no sun on the water.
  const moved = widePaddy({ size: 20, side: 10, extra: { disc: { enabled: true, dir: [0, 0.6, -0.8] } } });
  assert(moved.layer.waterUniforms.SUN_DIR_W.value.distanceTo(new THREE.Vector3(0, 0.6, -0.8)) < 1e-12);
  assert(moved.layer.waterUniforms.uPaddySun.value.r > 0);
  moved.layer.dispose();
  const hidden = widePaddy({ size: 20, side: 10, extra: { disc: { enabled: false, dir: [0, 0.6, -0.8] } } });
  assert.deepEqual(hidden.layer.waterUniforms.uPaddySun.value.toArray(), [0, 0, 0]);
  hidden.layer.dispose();
});

test('the distance from the bund is one number per corner, so the bank reflection has no step between cells', () => {
  const { layer } = widePaddy({ size: 12, side: 6, cell: 2 });
  const pos = layer.waterMesh.geometry.attributes.position, shore = layer.waterMesh.geometry.attributes.aPaddyShore;
  const at = new Map();
  for (let k = 0; k < pos.count; k++) {
    const key = pos.getX(k) + ',' + pos.getZ(k);
    if (at.has(key)) assert.equal(shore.getX(k), at.get(key), `corner ${key}`);
    at.set(key, shore.getX(k));
  }
  // 6 x 6 cells of 2 m: corners on the bund read 0, then 2, 4 and 6 m at the middle.
  assert.deepEqual([...new Set(at.values())].sort((a, b) => a - b), [0, 2, 4, 6]);
  assert.equal(at.get('-6,-6'), 0);
  assert.equal(at.get('0,0'), 6);
  assert.equal(at.get('-4,0'), 2);
  layer.dispose();
});

test('the far rows hide as much of the water as the tufts would: the share is the leaf area the tufts show', () => {
  // The tuft is PADDY's: leaves one triangle each, as wide at the foot and as far out at the tip as the constants say.
  const tuft = paddyTuftGeometry(), p = tuft.attributes.position.array;
  assert.equal(p.length, PADDY.blades * 9);
  const height = (PADDY.heightMin + PADDY.heightMax) / 2, tris = [], tips = new Set();
  for (let i = 0; i < p.length; i += 9) {
    assert(Math.abs(Math.hypot(p[i] - p[i + 3], p[i + 2] - p[i + 5]) - PADDY.bladeBaseM) < 1e-6, 'foot width');
    assert(Math.abs(Math.hypot(p[i + 6], p[i + 8]) - PADDY.bladeM * 0.55) < 1e-6, 'lean of the tip');
    assert.equal(p[i + 1], 0); assert.equal(p[i + 4], 0); tips.add(+p[i + 7].toFixed(6));
    tris.push([[p[i], 0, p[i + 2]], [p[i + 3], 0, p[i + 5]], [p[i + 6], p[i + 7] * height, p[i + 8]]]);
  }
  assert.deepEqual([...tips].sort(), [PADDY.tipLow, 1]);
  tuft.dispose();

  // Measured, not derived: the leaf area one tuft shows along a look, as the mean over every turn of the tuft.
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const shown = dip => {
    let sum = 0; const turns = 720, c = Math.sqrt(1 - dip * dip);
    for (let k = 0; k < turns; k++) {
      const a = k / turns * 2 * Math.PI, v = [c * Math.cos(a), -dip, c * Math.sin(a)];
      for (const [A, B, C] of tris) { const n = cross(sub(B, A), sub(C, A)); sum += Math.abs(n[0] * v[0] + n[1] * v[1] + n[2] * v[2]) / 2; }
    }
    return sum / turns;
  };
  for (const rows of [PADDY.rowsMin, PADDY.rowsDefault, PADDY.rowsMax]) {
    const cover = paddyCover(rows), tufts = 1 / (rows * PADDY.alongM);
    for (const deg of [2, 5, 12, 25, 45, 70, 90]) {
      const dip = Math.sin(deg * Math.PI / 180), want = 1 - Math.exp(-shown(dip) * tufts / dip);
      assert(Math.abs(paddyHidden(cover, dip) - want) < 1e-3, `rows ${rows} m, ${deg} degrees: ${paddyHidden(cover, dip)} for ${want}`);
    }
  }

  // What that means for the picture: thin rows from straight above, green fields from a hill, no water along the surface.
  const cover = paddyCover(), at = deg => paddyHidden(cover, Math.sin(deg * Math.PI / 180));
  assert(at(90) > 0.08 && at(90) < 0.2, `from above ${at(90)}`);
  assert(at(25) > 0.45 && at(25) < 0.65, `from a hill ${at(25)}`);
  assert(at(3) > 0.99, `along the surface ${at(3)}`);
  for (let deg = 89; deg >= 1; deg--) assert(at(deg) >= at(deg + 1) - 1e-12, `flatter looks hide more (${deg})`);
  // Wider rows hold fewer tufts, in proportion; the flattest looks are worked out as one, and no look divides by zero.
  assert(Math.abs(paddyCover(0.6).side * 2 - paddyCover(0.3).side) < 1e-12 && Math.abs(paddyCover(0.6).top * 2 - paddyCover(0.3).top) < 1e-12);
  assert.equal(paddyHidden(cover, 0), paddyHidden(cover, PADDY.dipMin));
  assert.equal(paddyHidden(cover, -0.5), paddyHidden(cover, 0.5));
  assert(Number.isFinite(paddyHidden(cover, 1)) && Number.isFinite(paddyHidden({ side: 0, top: 0 }, 0.5)));
  assert.equal(paddyHidden({ side: 0, top: 0 }, 0.5), 0);
});

// W2c-39b: from the overlooks the far rows (4 to 8 px apart) read as a ruled, see-through sheet over the grass.
test('far paddies seen from a hill: rows finer than 8 px close to their mean, the water past the reach hides the ground', async () => {
  const { paddyLayer, compile } = await import('./helpers/kamakura-water-fingerprint.mjs');
  const { paddyRowsPlain, paddyRowsCoarse, PADDY_ROWS_PLAIN_GLSL, PADDY_ROWS_COARSE_GLSL } = await import('../dist/valley/kamakura-water-look.js');
  const [calm0, calm1] = PADDY.rowsCalmPx;
  assert(calm0 === 1 / 16 && calm1 === 1 / 8, 'whole at 16 px apart, closed at 8 px');
  assert(PADDY.hillAlpha >= 0.95 && PADDY.hillAlpha <= 0.98 && PADDY.farCoverShare > 0 && PADDY.farCoverShare < 1);
  const calmLine = `paddyRows = mix(paddyRows, 0.36, smoothstep(${calm0.toFixed(4)}, ${calm1.toFixed(4)}, paddyRowPx));`;
  for (const options of [{}, { quality: 'light' }, { meta: { water_look: { rows: true } } }]) {
    const layer = paddyLayer(options), fs = compile(layer.waterMesh.material, 'standard').fragmentShader;
    const rowsLine = fs.includes(PADDY_ROWS_PLAIN_GLSL) ? PADDY_ROWS_PLAIN_GLSL : PADDY_ROWS_COARSE_GLSL;
    // After either rows line, before the rows are spent.
    assert(fs.indexOf(rowsLine) >= 0 && fs.indexOf(rowsLine) < fs.indexOf(calmLine) && fs.indexOf(calmLine) < fs.indexOf('float paddyStripeAmt'), JSON.stringify(options));
    const share = `paddyCover *= ${PADDY.farCoverShare.toFixed(2)};`;
    assert(fs.indexOf('float paddyCover = 1.0 - exp(-paddyLeaf / paddyDip);') < fs.indexOf(share) && fs.indexOf(share) < fs.indexOf('float paddyStripeAmt'));
    const alpha = `diffuseColor.a = max(diffuseColor.a, paddyStripeFade * ${PADDY.hillAlpha.toFixed(2)});`;
    assert(fs.indexOf('diffuseColor.a = max(diffuseColor.a, paddyStripeAmt * 0.85);') < fs.indexOf(alpha) && fs.indexOf(alpha) < fs.indexOf('if (uPaddyDebug > 0.5)'));
    layer.dispose();
  }
  // The rows as the shader spends them (CPU twin of the two lines): their light and dark over one period.
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const calm = rows => (phase, rowPx) => rows(phase, rowPx) + (0.36 - rows(phase, rowPx)) * smooth(calm0, calm1, rowPx);
  const spread = (f, rowPx) => {
    const v = Array.from({ length: 512 }, (_, i) => f((i + 0.5) / 512 * 16, rowPx)), m = v.reduce((a, x) => a + x, 0) / v.length;
    return Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / v.length);
  };
  for (const rows of [paddyRowsPlain, paddyRowsCoarse]) {
    for (const px of [2, 4.5, 8]) assert(spread(calm(rows), 1 / px) < 1e-9, `rows ${px} px apart are closed`);
    for (const px of [16, 40]) assert.equal(spread(calm(rows), 1 / px), spread(rows, 1 / px), `rows ${px} px apart are untouched`);
  }
  assert(spread(paddyRowsPlain, 1 / 4.5) > 0.3, 'without the calm the rows 4.5 px apart were whole (the overlooks of W2c-39)');
});
