import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from '../dist/vendor/three.module.min.js';
import {
  BAMBOO as B, bambooEnabled, bambooDebug, bambooPolicy, extractBamboo,
  culmLayout, bambooDither, bambooLevelWeights, bambooPixelLevels, bambooLevelFor, buildBambooFarCells,
  bambooCircles, prepareBamboo, selectBamboo,
} from '../dist/valley/kamakura-bamboo.js';
import {
  BAMBOO_ART as A, bambooCulmGeometry, bambooSprayGeometry, bambooMidGeometry,
  bambooFarGeometry, bambooSprayPattern, bambooMidCulmPattern, bambooMidPlumePattern,
  bambooKitBudgets,
} from '../dist/valley/kamakura-bamboo-kit.js';
import {
  BAMBOO_ATTRIBUTE_SLOTS, BAMBOO_COMMON_GLSL,
  BAMBOO_NEAR_CULM_VERT_PARS, BAMBOO_NEAR_CULM_VERT_BODY, BAMBOO_NEAR_CULM_FRAG_PARS, BAMBOO_NEAR_CULM_FRAG_ALPHA, BAMBOO_NEAR_CULM_FRAG_COLOR,
  BAMBOO_NEAR_SPRAY_VERT_PARS, BAMBOO_NEAR_SPRAY_VERT_BODY, BAMBOO_NEAR_SPRAY_FRAG_PARS, BAMBOO_NEAR_SPRAY_FRAG_ALPHA, BAMBOO_NEAR_SPRAY_FRAG_COLOR,
  BAMBOO_MID_VERT_PARS, BAMBOO_MID_VERT_BODY, BAMBOO_MID_FRAG_PARS, BAMBOO_MID_FRAG_ALPHA, BAMBOO_MID_FRAG_COLOR,
  BAMBOO_FAR_VERT_PARS, BAMBOO_FAR_VERT_BODY, BAMBOO_FAR_FRAG_PARS, BAMBOO_FAR_FRAG_ALPHA, BAMBOO_FAR_FRAG_RIM, BAMBOO_FAR_FRAG_COLOR,
  installBambooShader, createKamakuraBamboo,
} from '../dist/valley/kamakura-bamboo-view.js';
import { mapVeg, prepareVeg } from '../dist/valley/kamakura-veg.js';
import { load as loadTreeModule } from './helpers/tree-modules.mjs';
import './helpers/tree-field.mjs';
import { prepareStands } from '../dist/valley/kamakura-stands.js';
const { buildKamakuraVeg } = await loadTreeModule('kamakura-veg-view.js');
import { canopyClumps } from '../dist/valley/kamakura-canopy.js';
import { createGroundDensity } from '../dist/valley/kamakura-ground-density.js';
import { buildColliders, segmentBlocked } from '../dist/valley/collision.js';
import { grassExclusions } from '../dist/valley/kamakura-grass-field.js';
import { createFieldMap } from '../dist/valley/kamakura-fields.js';

const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
const near = (a, b, tol = 1e-5) => assert(Math.abs(a - b) <= tol, `${a} !~= ${b}`);

function makeRow(overrides = {}) {
  return {
    id: 0, x: 10, z: -12, yaw: 0.4, height: 11, crown: 1.5,
    sourceSpecies: 5, tier: 0, variant: 1, tint: 0.1, phase: 0.3, lean: 0.04, rank: 0.5,
    ...overrides,
  };
}

function flatTerrain(y = 12) {
  return {
    bounds: { minX: -3000, maxX: 3000, minZ: -3000, maxZ: 3000 },
    heightAt: () => y,
    waterAt: () => 0,
    slopeAt: () => 5,
    insideA: () => true,
  };
}

function makeWind() {
  return {
    uTime: { value: 0 },
    uWind: { value: 0.8 },
    uWindDir: { value: new THREE.Vector2(1, 0) },
  };
}

function makeContext(veg, { search = '?debug=1', quality = 'standard', terrain = flatTerrain(), wind = makeWind() } = {}) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 14, 0);
  return {
    data: { veg },
    search,
    quality,
    terrain,
    scene: new THREE.Scene(),
    camera,
    wind,
    colliders: buildColliders({ bounds: terrain.bounds }),
  };
}

test('extractBamboo: reads only species 5 and rejects invalid ranges with clear errors', () => {
  const rows = [
    makeRow({ id: 0, sourceSpecies: 0, height: 22, crown: 5 }),
    makeRow({ id: 1, sourceSpecies: 2, height: 25, crown: 4 }),
    makeRow({ id: 2, sourceSpecies: 4, height: 1.2, crown: 0.4 }),
    makeRow({ id: 3, sourceSpecies: 5, height: 4, crown: 0.6, variant: 0, tint: -1, phase: 0, rank: 0 }),
    makeRow({ id: 4, sourceSpecies: 5, height: 18, crown: 3, variant: 3, tint: 1, phase: 1, rank: 1 }),
    makeRow({ id: 5, sourceSpecies: 6, height: 15, crown: 4 }),
  ];
  const clumps = extractBamboo(rows);
  assert.equal(clumps.length, 2);
  assert.deepEqual(clumps.map(c => c.id), [3, 4]);
  assert.equal(clumps[0].height, 4);
  assert.equal(clumps[0].radius, 0.6);
  assert.equal(clumps[1].height, 18);
  assert.equal(clumps[1].radius, 3);

  const badRows = [
    makeRow({ x: NaN }),
    makeRow({ z: Infinity }),
    makeRow({ height: 3.9 }),
    makeRow({ height: 18.1 }),
    makeRow({ crown: 0.59 }),
    makeRow({ crown: 3.01 }),
    makeRow({ yaw: NaN }),
    makeRow({ variant: -1 }),
    makeRow({ variant: 4 }),
    makeRow({ variant: 1.5 }),
    makeRow({ tint: 1.2 }),
    makeRow({ tint: -1.1 }),
    makeRow({ phase: -0.01 }),
    makeRow({ phase: 1.01 }),
    makeRow({ lean: 2.0 }),
    makeRow({ rank: -0.1 }),
    makeRow({ rank: 1.2 }),
    makeRow({ tier: 3 }),
  ];
  for (const bad of badRows) assert.throws(() => extractBamboo([bad]), RangeError);
  assert.deepEqual(extractBamboo(null), []);
  assert.deepEqual(extractBamboo([]), []);
});

test('culmLayout: deterministic, 4..9 spaced culms inside radius, outward lean, 4..9 cm base thickness, green + old mix', () => {
  let oldCount = 0, totalCulms = 0;
  for (let i = 0; i < 40; i++) {
    const clump = extractBamboo([makeRow({
      id: i, x: i * 5 - 100, z: (i % 7) * 8 - 30,
      height: 4 + (i % 15), crown: 0.6 + (i % 10) * 0.25, variant: i % 4, yaw: i * 0.7,
    })])[0];
    const culms = culmLayout(clump);
    assert.deepEqual(culms, culmLayout(clump), 'culmLayout must be deterministic');
    assert(culms.length >= B.culmsMin && culms.length <= B.culmsMax, `culms ${culms.length}`);
    for (const c of culms) {
      totalCulms++;
      if (c.old) oldCount++;
      assert(c.baseDia >= B.baseDiaMin && c.baseDia <= B.baseDiaMax, `baseDia ${c.baseDia}`);
      assert(Math.hypot(c.ox, c.oz) <= clump.radius + 1e-6, 'culm stays inside clump radius');
      assert(c.ox * c.leanDirX + c.oz * c.leanDirZ > 0, 'culm leans outward from clump centre');
      assert(c.height >= clump.height * (1 - B.heightSpread) - 1e-6 && c.height <= clump.height * (1 + B.heightSpread) + 1e-6);
      assert(c.crownStart >= 0.40 && c.crownStart <= 0.50);
    }
  }
  assert(oldCount > 0 && oldCount < totalCulms * 0.45, `old yellow culms mix: ${oldCount}/${totalCulms}`);
});

test('bambooPolicy, level handover weights, and 24 m far cells', () => {
  const std = bambooPolicy('standard', 0), light = bambooPolicy('light', 0), step3 = bambooPolicy('standard', 3);
  assert.equal(std.near, 55);
  assert.equal(std.mid, 450);
  assert.equal(std.far, 2400);
  assert.equal(light.near, 35);
  assert.equal(light.mid, 280);
  assert(light.far < std.far);
  assert.equal(step3.near, 0);
  assert.equal(step3.nearMaxCulms, 0);
  assert(step3.mid > 0 && step3.mid < std.mid);
  assert(step3.midMaxClumps > 0 && step3.midMaxClumps < std.midMaxClumps);
  assert(step3.farMaxCells > 0 && step3.farMaxCells < std.farMaxCells);

  // Near -> mid smooth handover around 55 m (sum of weights = 1 across blend band).
  for (let d = 0; d <= 100; d += 2) {
    const w = bambooLevelWeights(d, std);
    near(w.near + w.mid, 1, 1e-6);
    assert.equal(w.far, 0);
  }
  assert.equal(bambooLevelFor(10, std).near, true);
  assert.equal(bambooLevelFor(10, std).mid, false);
  assert.equal(bambooLevelFor(55, std).near, true);
  assert.equal(bambooLevelFor(55, std).mid, true);
  assert.equal(bambooLevelFor(200, std).mid, true);
  assert.equal(bambooLevelFor(450, std).mid, true);
  assert.equal(bambooLevelFor(450, std).far, true);
  assert.equal(bambooLevelFor(1200, std).far, true);
  assert.equal(bambooLevelFor(2500, std).far, false);

  // Step 3: mid level starts from 0 m (no near level) so nothing that collides is ever hidden.
  assert.equal(bambooLevelFor(0, step3).near, false);
  assert.equal(bambooLevelFor(0, step3).mid, true);
  assert.equal(bambooLevelFor(20, step3).near, false);
  assert.equal(bambooLevelFor(20, step3).mid, true);
  assert.equal(bambooLevelFor(20, step3).far, false);
  assert.equal(bambooLevelFor(step3.mid, step3).mid, true);
  assert.equal(bambooLevelFor(step3.mid, step3).far, true);
  assert.equal(bambooLevelFor(step3.mid + 60, step3).mid, false);
  assert.equal(bambooLevelFor(step3.mid + 60, step3).far, true);

  // 24 m far cells cover every clump exactly once.
  const clumps = extractBamboo(Array.from({ length: 120 }, (_, i) =>
    makeRow({ id: i, x: (i % 15) * 9 - 60, z: Math.floor(i / 15) * 11 - 40, height: 9 + (i % 6), crown: 1.3 }),
  ));
  const cells = buildBambooFarCells(clumps);
  assert(cells.length > 0 && cells.length < clumps.length);
  assert.equal(cells.reduce((sum, c) => sum + c.count, 0), clumps.length);
  // A cell's reach is how far its farthest clump stands from the middle of the mound: the far level enters by that much.
  for (const cell of cells) {
    const inCell = clumps.filter(c => `${Math.floor(c.x / B.farCell)},${Math.floor(c.z / B.farCell)}` === cell.key);
    assert.equal(inCell.length, cell.count);
    near(cell.reach, Math.max(...inCell.map(c => Math.hypot(c.x - cell.x, c.z - cell.z))), 1e-9);
    assert(cell.reach < B.farCell * Math.SQRT2, 'no clump is farther from its mound than the cell is wide');
  }
  assert(cells.some(cell => cell.count > 1 && cell.reach > 3));
});

test('bamboo geometries and CPU card patterns: valid normals, bounded colors, feathery cutouts', () => {
  const budgets = bambooKitBudgets();
  const geos = [
    ['culm', bambooCulmGeometry(), budgets.nearCulm],
    ['spray', bambooSprayGeometry(), budgets.nearSpray],
    ['mid', bambooMidGeometry(), budgets.midPerClump],
    ['far', bambooFarGeometry(0), budgets.farPerCell],
  ];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (const [name, g, expectedTris] of geos) {
    assert.equal(tris(g), expectedTris, `${name} triangles`);
    const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color, idx = g.index?.array;
    for (let i = 0; i < p.count; i++) {
      near(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)), 1, 1e-4);
      if (c) for (let j = 0; j < 3; j++) assert(c.array[i * 3 + j] >= 0 && c.array[i * 3 + j] <= 1, `${name} color[${i}]`);
    }
    for (let i = 0; i < (idx?.length ?? p.count); i += 3) {
      a.fromBufferAttribute(p, idx ? idx[i] : i);
      b.fromBufferAttribute(p, idx ? idx[i + 1] : i + 1);
      d.fromBufferAttribute(p, idx ? idx[i + 2] : i + 2);
      b.sub(a); d.sub(a);
      assert(b.cross(d).lengthSq() > 1e-18, `${name} nondegenerate tri`);
    }
    g.dispose();
  }

  // Procedural patterns must produce feathery cutouts (neither solid rectangles nor blank) with twigs/nodes/leaves.
  const samplePattern = fn => {
    const counts = [0, 0, 0, 0];
    for (let iy = 0; iy < 64; iy++) for (let ix = 0; ix < 64; ix++) {
      counts[fn((ix + 0.5) / 64, (iy + 0.5) / 64, 0.37)]++;
    }
    return counts;
  };
  const sp = samplePattern(bambooSprayPattern);
  assert(sp[0] > 800 && sp[1] > 10 && sp[2] > 200 && sp[3] > 100, `spray parts: ${sp}`);
  const mc = samplePattern(bambooMidCulmPattern);
  assert(mc[0] > 2000 && mc[1] > 10 && (mc[2] + mc[3]) > 200, `mid culm parts: ${mc}`);
  const mp = samplePattern(bambooMidPlumePattern);
  assert(mp[0] > 1200 && mp[1] > 10 && mp[2] > 200 && mp[3] > 50, `mid plume parts: ${mp}`);
});

test('tree layer, stands, canopy clumps and ground density ignore source species 5', () => {
  const terrain = flatTerrain(10);
  const bambooOnly = Array.from({ length: 25 }, (_, i) => makeRow({
    id: i, x: 50 + (i % 5) * 4, z: 50 + Math.floor(i / 5) * 4,
    height: 12, crown: 1.6, sourceSpecies: 5, tier: i < 15 ? 0 : i < 20 ? 1 : 2,
  }));
  for (const row of bambooOnly) assert.equal(mapVeg(row), null);

  const veg = prepareVeg(bambooOnly, terrain);
  assert.equal(veg.records.length, 0);
  assert.equal(veg.active.length, 0);

  const treeView = buildKamakuraVeg(veg, { wind: makeWind(), sunDir: new THREE.Vector3(0, 1, 0), quality: 'standard' });
  const stats = treeView.update(new THREE.PerspectiveCamera(), true);
  assert.deepEqual(stats.counts, [0, 0, 0]);
  assert.equal(treeView.circles.length, 0);
  treeView.dispose();

  const stands = prepareStands(bambooOnly, terrain, { preparedVeg: veg });
  assert.equal(stands.distant.size, 0);
  assert.equal(stands.grid.size, 0);
  assert.equal(stands.expandable, 0);
  assert.equal(stands.canopy.clumps.length, 0);

  // Even if canopyClumps receives a synthetic active entry carrying sourceSpecies === 5, it must ignore it.
  const syntheticCanopy = canopyClumps({
    active: [{ id: 99, x: 100, z: 100, y: 10, height: 12, crown: 1.6, species: 1, sourceSpecies: 5, color: [0.2, 0.3, 0.1] }],
  });
  assert.equal(syntheticCanopy.clumps.length, 0);

  // Ground canopy density also skips species 5.
  const gd = createGroundDensity(bambooOnly, 400, 400, 32);
  assert.equal(gd.at(60, 60), 0);
});

test('createKamakuraBamboo: null without species 5 or kill switches; colliders, grass & field exclusions, pause, debug and disposal', () => {
  const treeOnly = [makeRow({ sourceSpecies: 2, height: 14, crown: 2.5 })];
  assert.equal(createKamakuraBamboo(makeContext(treeOnly)), null);
  assert.equal(createKamakuraBamboo(makeContext([])), null);
  assert.equal(bambooEnabled('?bamboo=0'), false);
  assert.equal(bambooEnabled('?layers=0'), false);
  assert.equal(bambooEnabled(''), true);
  assert.equal(bambooDebug('?bamboodebug=1'), true);
  assert.equal(bambooDebug(''), false);

  const grove = [
    makeRow({ id: 0, x: 12, z: 0, height: 11, crown: 2.0 }),
    makeRow({ id: 1, x: 120, z: 0, height: 13, crown: 1.8 }),
    makeRow({ id: 2, x: 720, z: 0, height: 14, crown: 2.2 }),
  ];
  assert.equal(createKamakuraBamboo(makeContext(grove, { search: '?bamboo=0' })), null);
  assert.equal(createKamakuraBamboo(makeContext(grove, { search: '?layers=0' })), null);

  // Standard layer + debug + colliders + exclusions.
  const wind = makeWind();
  const c = makeContext(grove, { search: '?debug=1', wind });
  const layer = createKamakuraBamboo(c);
  assert(layer);
  assert.equal(c.colliders.circles.length, 3);
  const col0 = c.colliders.circles[0];
  near(col0.r, 2.0 * B.colliderScale, 1e-6);
  near(col0.excludeRadius, 2.0, 1e-6);

  // Walking collider blocks a segment through the clump centre.
  assert(segmentBlocked(c.colliders, c.terrain, { x: 9, y: 13, z: 0 }, { x: 15, y: 13, z: 0 }));

  // Grass exclusion covers the full clump radius (even at distance 1.7 m > walking collider 1.2 m, < clump radius 2.0 m).
  const grassCheck = grassExclusions(c.terrain, { colliders: c.colliders });
  assert.equal(grassCheck(12, 0), 'trunk');
  assert.equal(grassCheck(13.7, 0), 'trunk');
  assert.equal(grassCheck(18, 0), null);

  // Field exclusion also blocks wild flowers inside the clump radius.
  const fieldMap = createFieldMap({
    data: { veg: grove },
    terrain: c.terrain,
    habitat: {
      sampleAt: (_x, _z, out = {}) => Object.assign(out, {
        forest: 0, road: 0, slope: 2, wet: 0, water: 0, river: 50, shore: 50,
        surfaceClass: 2, town: 0, nearHouse: 0, paddy: 0,
      }),
    },
  });
  assert.equal(fieldMap.fieldAt(12, 0).strength, 0);
  assert.equal(fieldMap.fieldAt(13.5, 0).strength, 0);

  // First update populates near, mid, and far levels; shadows only on near & mid.
  layer.update({ camera: c.camera, dt: 1 / 60, time: 1.5, wind: 0.9, windDir: [1, 0] });
  const info = globalThis.__kzBamboo();
  assert.equal(info.clumps, 3);
  assert.equal(info.drawn.near, 1);
  assert.equal(info.drawn.mid, 1);
  assert.equal(info.drawn.far, 1);
  assert.equal(info.draws, 4);
  assert.equal(info.colliders, 3);
  assert.match(layer.debugText(), /竹 1\/1\/1 \(3\)/);

  const byName = name => layer.group.getObjectByName(name);
  assert.equal(byName('bamboo-near-culms').castShadow, true);
  assert.equal(byName('bamboo-near-sprays').castShadow, true);
  assert.equal(byName('bamboo-mid').castShadow, true);
  assert.equal(byName('bamboo-far').castShadow, false);

  // Step 3: mid level starts from 0 m (clumps at 12 m and 120 m show at mid, 720 m at far; nothing that collides is hidden).
  layer.setAdapt(3);
  layer.update({ camera: c.camera });
  const s3 = globalThis.__kzBamboo();
  assert.equal(s3.policy.step, 3);
  assert.equal(s3.drawn.near, 0);
  assert.equal(s3.drawn.mid, 2);
  assert.equal(s3.drawn.far, 1);
  assert.equal(s3.draws, 2);
  assert.equal(s3.triangles.shadow, s3.triangles.mid);

  // Pause stops updates (and standalone wind advances).
  const lone = createKamakuraBamboo(makeContext(grove, { search: '', wind: null }));
  lone.update({ camera: c.camera, time: 2.0, wind: 1.0, windDir: [1, 0] });
  lone.setPaused(true);
  c.camera.position.set(500, 14, 0);
  lone.update({ camera: c.camera, time: 9.0, wind: 1.0, windDir: [1, 0] });
  assert.equal(lone.group.getObjectByName('bamboo-near-culms').count > 0, true);
  lone.dispose();

  // Exact disposal of GPU resources, colliders, scene child and __kzBamboo global.
  const events = new Map();
  for (const m of layer.group.children) {
    for (const res of [m, m.geometry, m.material, m.customDepthMaterial].filter(Boolean)) {
      events.set(res, 0);
      res.addEventListener('dispose', () => events.set(res, events.get(res) + 1));
    }
  }
  layer.dispose();
  layer.dispose();
  assert.equal(c.scene.children.length, 0);
  assert.equal(c.colliders.circles.length, 0);
  assert.equal(globalThis.__kzBamboo, undefined);
  for (const count of events.values()) assert.equal(count, 1);
});

test('bamboodebug=1 renders flat unlit diagnostic colours for near, mid and far levels', () => {
  const grove = [makeRow({ id: 0, x: 10, z: 0 }), makeRow({ id: 1, x: 120, z: 0 }), makeRow({ id: 2, x: 700, z: 0 })];
  const c = makeContext(grove, { search: '?bamboodebug=1' });
  const layer = createKamakuraBamboo(c);
  layer.update({ camera: c.camera });
  const expected = {
    'bamboo-near-culms': A.debugNear,
    'bamboo-near-sprays': A.debugNear,
    'bamboo-mid': A.debugMid,
    'bamboo-far': A.debugFar,
  };
  for (const m of layer.group.children) {
    assert(m.material.isMeshBasicMaterial, `${m.name} uses MeshBasicMaterial`);
    assert.equal(m.material.fog, false);
    assert.equal(m.material.toneMapped, false);
    assert.equal(m.material.color.getHex(), expected[m.name]);
    assert.equal(m.instanceColor, null);
  }
  layer.dispose();
});

test('budgets: 6,000 clumps with viewer inside grove stay <= 260,000 triangles and <= 5 main draw calls', t => {
  // Realistic 6,000-clump grove: dense walkable slope around viewer (0,0) extending across near, mid and far ranges.
  const rows = [];
  let id = 0;
  // 1) 1,200 dense clumps inside 0..140 m around the viewer (inside grove).
  for (let i = 0; i < 1200; i++) {
    const r = 3 + Math.sqrt(i / 1200) * 137;
    const a = i * 2.399963229728653;
    rows.push(makeRow({ id: id++, x: Math.cos(a) * r, z: Math.sin(a) * r, height: 8 + (i % 9), crown: 1.0 + (i % 5) * 0.3, variant: i % 4 }));
  }
  // 2) 2,800 clumps in 140..460 m mid range.
  for (let i = 0; i < 2800; i++) {
    const r = 140 + Math.sqrt(i / 2800) * 320;
    const a = i * 2.399963229728653 + 0.5;
    rows.push(makeRow({ id: id++, x: Math.cos(a) * r, z: Math.sin(a) * r, height: 8 + (i % 10), crown: 1.1 + (i % 4) * 0.35, variant: i % 4 }));
  }
  // 3) 2,000 clumps in 460..1400 m far range.
  for (let i = 0; i < 2000; i++) {
    const r = 460 + Math.sqrt(i / 2000) * 940;
    const a = i * 2.399963229728653 + 1.1;
    rows.push(makeRow({ id: id++, x: Math.cos(a) * r, z: Math.sin(a) * r, height: 9 + (i % 8), crown: 1.2 + (i % 4) * 0.3, variant: i % 4 }));
  }
  assert.equal(rows.length, 6000);

  const c = makeContext(rows, { search: '?debug=1', quality: 'standard' });
  const layer = createKamakuraBamboo(c);
  layer.update({ camera: c.camera });
  const info = globalThis.__kzBamboo();
  assert.equal(info.clumps, 6000);
  assert(info.drawn.near > 0 && info.drawn.mid > 0 && info.drawn.far > 0, 'all three LOD levels active');
  assert(info.draws <= B.maxDraws, `draws ${info.draws} <= ${B.maxDraws}`);
  assert(info.triangles.total <= B.maxTriangles, `triangles ${info.triangles.total} <= ${B.maxTriangles}`);
  assert.equal(info.triangles.shadow, info.triangles.near + info.triangles.mid, 'shadow pass includes near and mid, not far');
  assert.equal(info.droppedFar, 0);
  assert.deepEqual(info.fade.far.slice(2), [B.far - B.farFade, B.far], 'with no cell dropped the far level fades out at the far distance');
  t.diagnostic('6000-clump grove (standard): ' + JSON.stringify(info));
  layer.dispose();

  // Also test ultra-dense stress case: all 6,000 clumps packed within 220 m of viewer.
  const packed = Array.from({ length: 6000 }, (_, i) => {
    const r = 2 + Math.sqrt(i / 6000) * 218;
    const a = i * 2.399963229728653;
    return makeRow({ id: i, x: Math.cos(a) * r, z: Math.sin(a) * r, height: 11, crown: 1.8, variant: i % 4 });
  });
  const c2 = makeContext(packed, { search: '?debug=1', quality: 'standard' });
  const layer2 = createKamakuraBamboo(c2);
  layer2.update({ camera: c2.camera });
  const info2 = globalThis.__kzBamboo();
  assert(info2.draws <= B.maxDraws, `packed draws ${info2.draws}`);
  assert(info2.triangles.total <= B.maxTriangles, `packed triangles ${info2.triangles.total}`);
  assert.equal(info2.triangles.shadow, info2.triangles.near + info2.triangles.mid);
  t.diagnostic('6000-clump packed (standard): ' + JSON.stringify(info2));
  layer2.dispose();

  // Far-cell cap: 3,600 distant cells (1 clump per 28 m cell in 520..2200 m) cap to nearest farMaxCells and report droppedFar.
  const farRows = [];
  for (let iz = 0; iz < 60; iz++) {
    for (let ix = 0; ix < 60; ix++) {
      const x = 540 + ix * 28;
      const z = (iz - 30) * 28;
      farRows.push(makeRow({ id: iz * 60 + ix, x, z, height: 12, crown: 1.5, variant: (ix + iz) % 4 }));
    }
  }
  const c3 = makeContext(farRows, { search: '?debug=1', quality: 'standard' });
  const layer3 = createKamakuraBamboo(c3);
  layer3.update({ camera: c3.camera });
  const info3 = globalThis.__kzBamboo();
  assert.equal(info3.drawn.near, 0);
  assert.equal(info3.drawn.mid, 0);
  assert.equal(info3.drawn.far, 2400);
  assert(info3.droppedFar > 500, `far cap should drop excess distant cells (got ${info3.droppedFar})`);
  assert(info3.triangles.total <= B.maxTriangles);
  assert.equal(info3.triangles.shadow, 0, 'far cells cast no shadows');
  const preparedFar = prepareBamboo(farRows, flatTerrain());
  const selFar = selectBamboo(preparedFar, { x: 0, z: 0 }, bambooPolicy('standard', 0));
  const keptKeys = new Set(selFar.farCells.map(fc => fc.key));
  let maxKept = 0, minDropped = Infinity;
  for (const fc of preparedFar.farCells) {
    const d = Math.hypot(fc.x, fc.z);
    if (d - fc.radius > bambooPolicy('standard', 0).far) continue;
    if (keptKeys.has(fc.key)) maxKept = Math.max(maxKept, d);
    else minDropped = Math.min(minDropped, d);
  }
  assert(maxKept <= minDropped + 1e-6, `nearest far cells kept first (${maxKept.toFixed(1)} <= ${minDropped.toFixed(1)})`);
  // Where the cap drops cells the far level fades out by the nearest of them: the bamboo never stops at an edge.
  near(selFar.farFadeEnd, minDropped, 1e-9);
  assert(selFar.farFadeEnd < B.far - 100, `the far level ends early (${selFar.farFadeEnd})`);
  near(selFar.farFadeStart, selFar.farFadeEnd - B.farFade, 1e-9);
  near(info3.fade.far[2], selFar.farFadeStart, 1e-6);
  near(info3.fade.far[3], selFar.farFadeEnd, 1e-6);
  t.diagnostic('far-cap stress (standard): ' + JSON.stringify(info3));
  layer3.dispose();
});

function expand(s) {
  return s.replace(/#include <(\w+)>/g, (_, name) => expand(THREE.ShaderChunk[name] ?? assert.fail('unknown shader hook ' + name)));
}
function balanced(s) {
  const stack = [];
  for (const ch of s) {
    if ('({['.includes(ch)) stack.push(ch);
    if (')}]'.includes(ch)) assert.equal(stack.pop(), '({['[')}]'.indexOf(ch)]);
  }
  assert.equal(stack.length, 0);
}

test('GLSL: bamboo shaders use <=12 vertex-attribute slots, balance cleanly on lambert/basic/depth and reject missing hooks', () => {
  const programs = [
    ['culm', BAMBOO_NEAR_CULM_VERT_PARS, ['position', 'normal', 'color', 'instanceColor'], 4],
    ['spray', BAMBOO_NEAR_SPRAY_VERT_PARS, ['position', 'normal', 'uv', 'instanceColor'], 4],
    ['mid', BAMBOO_MID_VERT_PARS, ['position', 'normal', 'uv', 'instanceColor'], 4],
    ['far', BAMBOO_FAR_VERT_PARS, ['position', 'normal', 'color', 'instanceColor'], 4],
  ];
  for (const [kind, pars, builtins, matSlots] of programs) {
    const custom = [];
    for (const line of pars.split('\n')) {
      const m = line.match(/^attribute \w+ (.+);$/);
      if (m) custom.push(...m[1].split(',').map(s => s.trim()));
    }
    const slots = builtins.length + matSlots + custom.length;
    assert(slots <= BAMBOO_ATTRIBUTE_SLOTS, `${kind} uses ${slots} slots > ${BAMBOO_ATTRIBUTE_SLOTS}`);
  }

  const allChunks = [
    BAMBOO_COMMON_GLSL,
    BAMBOO_NEAR_CULM_VERT_PARS, BAMBOO_NEAR_CULM_VERT_BODY, BAMBOO_NEAR_CULM_FRAG_PARS, BAMBOO_NEAR_CULM_FRAG_ALPHA, BAMBOO_NEAR_CULM_FRAG_COLOR,
    BAMBOO_NEAR_SPRAY_VERT_PARS, BAMBOO_NEAR_SPRAY_VERT_BODY, BAMBOO_NEAR_SPRAY_FRAG_PARS, BAMBOO_NEAR_SPRAY_FRAG_ALPHA, BAMBOO_NEAR_SPRAY_FRAG_COLOR,
    BAMBOO_MID_VERT_PARS, BAMBOO_MID_VERT_BODY, BAMBOO_MID_FRAG_PARS, BAMBOO_MID_FRAG_ALPHA, BAMBOO_MID_FRAG_COLOR,
    BAMBOO_FAR_VERT_PARS, BAMBOO_FAR_VERT_BODY, BAMBOO_FAR_FRAG_PARS, BAMBOO_FAR_FRAG_ALPHA, BAMBOO_FAR_FRAG_RIM, BAMBOO_FAR_FRAG_COLOR,
  ].join('\n');
  balanced(allChunks);
  assert.doesNotMatch(allChunks, /--\d|\d(?:\.\d+)?[A-Za-z_]\w*|\b(?:input|output|sample|filter|half|fixed)\b/);

  const broken = new THREE.MeshLambertMaterial();
  installBambooShader(broken, {}, 'culm');
  assert.throws(() => broken.onBeforeCompile({ vertexShader: '', fragmentShader: '', uniforms: {} }), /hook missing/);
  broken.dispose();

  for (const kind of ['culm', 'spray', 'mid', 'far']) {
    for (const [key, opts] of [['lambert', { depth: false, debug: false }], ['basic', { depth: false, debug: true }], ['depth', { depth: true, debug: false }]]) {
      const base = THREE.ShaderLib[key];
      const mat = key === 'depth' ? new THREE.MeshDepthMaterial() : key === 'basic' ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial();
      installBambooShader(mat, {}, kind, opts);
      const shader = { uniforms: {}, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
      mat.onBeforeCompile(shader);
      balanced(expand(shader.vertexShader));
      balanced(expand(shader.fragmentShader));
      if (key !== 'lambert') assert(!shader.fragmentShader.includes('vViewPosition'), `${kind}/${key} must not reference vViewPosition`);
      mat.dispose();
    }
  }
});


test('mid cap saturation moves mid->far handover inward with no gap in standard and light quality', () => {
  // 12,000 clumps in a 300 m disc around the viewer.
  const discRows = Array.from({ length: 12000 }, (_, i) => {
    const r = 2 + Math.sqrt(i / 12000) * 298;
    const a = i * 2.399963229728653;
    return makeRow({ id: i, x: Math.cos(a) * r, z: Math.sin(a) * r, height: 11, crown: 1.5, variant: i % 4 });
  });
  const prepared = prepareBamboo(discRows, flatTerrain());
  const pos = { x: 0, z: 0 };

  // Standard quality, step 0: mid stops at 5,800 clumps and far takes over with zero uncovered clumps.
  const stdPol = bambooPolicy('standard', 0);
  const stdSel = selectBamboo(prepared, pos, stdPol);
  const stdNearInLimit = prepared.clumps.filter(c => Math.hypot(c.x, c.z) <= stdPol.near + stdPol.nearBlend * 0.5).length;
  assert(stdSel.droppedNear > 0, 'near cap drops excess close clumps');
  assert.equal(stdSel.nearClumps.length + stdSel.droppedNear, stdNearInLimit, 'droppedNear counts every dropped near clump');
  assert(stdSel.effectiveNear < stdPol.near, `effectiveNear (${stdSel.effectiveNear}) moves inward below ${stdPol.near}`);
  assert.equal(stdSel.midClumps.length, 5800, 'standard mid cap enforced at 5,800');
  assert(stdSel.droppedMid > 5000, `standard droppedMid (${stdSel.droppedMid}) > 5,000`);
  assert(stdSel.effectiveMid < 250 && stdSel.midFadeEnd < 240, `effectiveMid (${stdSel.effectiveMid}) moves inward`);
  assert(stdSel.farCells.length > 0, 'far cells take over past saturated mid edge');

  const stdNearSet = new Set(stdSel.nearClumps);
  const stdMidSet = new Set(stdSel.midClumps);
  const stdFarKeys = new Set(stdSel.farCells.map(fc => fc.key));
  for (const c of prepared.clumps) {
    const key = `${Math.floor(c.x / B.farCell)},${Math.floor(c.z / B.farCell)}`;
    assert(stdNearSet.has(c) || stdMidSet.has(c) || stdFarKeys.has(key), `standard clump ${c.id} at d=${Math.hypot(c.x, c.z).toFixed(1)} must belong to a level`);
  }

  // Light quality, step 0: mid cap is 2,400 and far takes over around ~100..140 m with zero uncovered clumps.
  const lightPol = bambooPolicy('light', 0);
  const lightSel = selectBamboo(prepared, pos, lightPol);
  assert.equal(lightSel.midClumps.length, 2400, 'light mid cap enforced at 2,400');
  assert(lightSel.droppedMid > 9000, `light droppedMid (${lightSel.droppedMid}) > 9,000`);
  assert(lightSel.effectiveMid < 160, `light effectiveMid (${lightSel.effectiveMid}) moves inward`);
  assert(lightSel.farCells.length > 0, 'light far cells take over');
  const lightNearSet = new Set(lightSel.nearClumps);
  const lightMidSet = new Set(lightSel.midClumps);
  const lightFarKeys = new Set(lightSel.farCells.map(fc => fc.key));
  for (const c of prepared.clumps) {
    const key = `${Math.floor(c.x / B.farCell)},${Math.floor(c.z / B.farCell)}`;
    assert(lightNearSet.has(c) || lightMidSet.has(c) || lightFarKeys.has(key), `light clump ${c.id} at d=${Math.hypot(c.x, c.z).toFixed(1)} must belong to a level`);
  }

  // View uniforms track the moved mid->far fade band and stay within triangle budget.
  const ctx = makeContext(discRows, { search: '?debug=1', quality: 'standard' });
  const layer = createKamakuraBamboo(ctx);
  const midShader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  const farShader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  layer.group.getObjectByName('bamboo-mid').material.onBeforeCompile(midShader);
  layer.group.getObjectByName('bamboo-far').material.onBeforeCompile(farShader);
  layer.update({ camera: ctx.camera });
  const info = globalThis.__kzBamboo();
  assert.equal(info.drawn.mid, 5800);
  assert(info.droppedMid > 5000);
  assert(info.drawn.far > 0);
  assert(info.triangles.total <= B.maxTriangles, `12k disc total tris ${info.triangles.total} <= ${B.maxTriangles}`);
  near(midShader.uniforms.uBambooMidFade.value.x, stdSel.midFadeStart, 1e-4);
  near(midShader.uniforms.uBambooMidFade.value.y, stdSel.midFadeEnd, 1e-4);
  near(farShader.uniforms.uBambooFarFade.value.x, stdSel.midFadeStart, 1e-4);
  near(farShader.uniforms.uBambooFarFade.value.y, stdSel.midFadeEnd, 1e-4);
  // The near level leaves where its budget ran out, not at the policy distance: clumps dropped between the two would be
  // drawn by neither level.
  assert(stdSel.effectiveNear < stdPol.near - 5);
  near(info.fade.near[0], stdSel.effectiveNear - stdPol.nearBlend * 0.5, 1e-6);
  near(info.fade.near[1], stdSel.effectiveNear + stdPol.nearBlend * 0.5, 1e-6);
  near(midShader.uniforms.uBambooNearFade.value.x, info.fade.near[0], 1e-9);
  assert.deepEqual(info.fade.mid, [stdSel.midFadeStart, stdSel.midFadeEnd]);
  // Each mound carries the reach of its cell to the shader.
  const farAnim = layer.group.getObjectByName('bamboo-far').geometry.attributes.aBambooAnim.array;
  assert.equal(info.drawn.far, stdSel.farCells.length);
  for (let i = 0; i < stdSel.farCells.length; i++) near(farAnim[i * 4 + 1], stdSel.farCells[i].reach, 1e-4);
  assert(stdSel.farCells.some(fc => fc.reach > 3));
  layer.dispose();

  // Dense inner clump ring inside 40 m saturating near culms: effectiveNear pulls inward so dropped near clumps are covered by mid.
  const tightRows = Array.from({ length: 600 }, (_, i) => {
    const r = 4 + Math.sqrt(i / 600) * 36;
    const a = i * 2.399963229728653;
    return makeRow({ id: i, x: Math.cos(a) * r, z: Math.sin(a) * r, height: 11, crown: 1.8 });
  });
  const tightPrep = prepareBamboo(tightRows, flatTerrain());
  const tightSel = selectBamboo(tightPrep, pos, stdPol);
  assert(tightSel.droppedNear > 0);
  assert(tightSel.effectiveNear < 45, `tight effectiveNear ${tightSel.effectiveNear} < 45`);
  const tNear = new Set(tightSel.nearClumps), tMid = new Set(tightSel.midClumps);
  for (const c of tightPrep.clumps) {
    assert(tNear.has(c) || tMid.has(c), `tight clump ${c.id} at d=${Math.hypot(c.x, c.z).toFixed(1)} covered by near or mid`);
  }
});

test('complementary dither pixel rule has zero holes and zero overlap across every band in JS twin and colour/depth shaders', () => {
  for (const pol of [bambooPolicy('standard', 0), bambooPolicy('light', 0), bambooPolicy('standard', 3)]) {
    const samples = [0, 10];
    if (pol.near > 0) {
      for (let d = pol.near - pol.nearBlend * 0.6; d <= pol.near + pol.nearBlend * 0.6; d += 1) samples.push(Math.max(0, d));
    }
    samples.push(Math.max(0, (pol.near + pol.mid) * 0.5));
    for (let d = pol.mid - pol.midBlend * 0.6; d <= pol.mid + pol.midBlend * 0.6; d += 2) samples.push(Math.max(0, d));
    samples.push(pol.mid + pol.midBlend + 50, pol.far - pol.farFade - 10);

    for (const d of samples) {
      let nearPx = 0, midPx = 0, farPx = 0;
      for (let py = 0; py < 32; py++) {
        for (let px = 0; px < 32; px++) {
          const r = bambooPixelLevels(d, px + 0.5, py + 0.5, pol);
          const count = (r.near ? 1 : 0) + (r.mid ? 1 : 0) + (r.far ? 1 : 0);
          assert.equal(count, 1, `exactly one level survives at d=${d}, pixel (${px},${py}), step=${pol.step}`);
          if (r.near) nearPx++;
          if (r.mid) midPx++;
          if (r.far) farPx++;
        }
      }
      if (pol.near > 0 && Math.abs(d - pol.near) < 1e-6) {
        assert(nearPx > 400 && nearPx < 624 && midPx > 400 && midPx < 624 && nearPx + midPx === 1024, `near->mid midpoint split ${nearPx}/${midPx}`);
      }
      if (Math.abs(d - pol.mid) < 1e-6) {
        assert(midPx > 400 && midPx < 624 && farPx > 400 && farPx < 624 && midPx + farPx === 1024, `mid->far midpoint split ${midPx}/${farPx}`);
      }
    }
  }
  assert(bambooDither(0.5, 0.5) >= 0 && bambooDither(0.5, 0.5) < 1);

  // The middle and far levels do not share a distance: a mound is one cell of clumps. It enters by the distance of its
  // farthest clump, so wherever a clump's card is dropped the mound of its cell is drawn. Without the reach there are holes.
  for (const pol of [bambooPolicy('standard', 0), bambooPolicy('light', 0), bambooPolicy('standard', 3)]) {
    const rows = [];
    for (let k = 0; k < 40; k++) {
      for (let j = 0; j < 5; j++) {
        const r = pol.mid - pol.midBlend + k * 2.1 + ((j * 7.3 + k * 3.1) % 23);
        const a = k * 0.37 + ((j * 0.013) % 0.05);
        rows.push(makeRow({ id: rows.length, x: Math.cos(a) * r, z: Math.sin(a) * r }));
      }
    }
    const clumps = extractBamboo(rows);
    const cellOf = new Map(buildBambooFarCells(clumps).map(cell => [cell.key, cell]));
    let bare = 0, pairs = 0, both = 0;
    for (const c of clumps) {
      const cell = cellOf.get(`${Math.floor(c.x / B.farCell)},${Math.floor(c.z / B.farCell)}`);
      const dClump = Math.hypot(c.x, c.z), dCell = Math.hypot(cell.x, cell.z);
      for (let py = 0; py < 16; py++) {
        for (let px = 0; px < 16; px++) {
          const r = bambooPixelLevels(dClump, px + 0.5, py + 0.5, pol, dCell, cell.reach);
          assert(r.mid || r.far, `clump at ${dClump.toFixed(1)} m, mound at ${dCell.toFixed(1)} m reaching ${cell.reach.toFixed(1)} m: one of them is drawn at pixel (${px},${py}), step ${pol.step}`);
          if (r.mid && r.far) both++;
          const off = bambooPixelLevels(dClump, px + 0.5, py + 0.5, pol, dCell, 0);
          if (!off.mid && !off.far) bare++;
          pairs++;
        }
      }
    }
    assert(pairs >= 200 * 256 && bare > 500 && both > 500, `the reach closes the holes (${bare} of ${pairs} pixels bare without it, ${both} drawn twice with it)`);
  }

  // Verify the compiled colour and depth shaders use the exact complementary inequalities (< for leaving, >= for entering)
  // and that mid computes bEnter from smoothstep(uBambooNearFade.x, uBambooNearFade.y, bDist).
  for (const depth of [false, true]) {
    const compile = kind => {
      const base = depth ? THREE.ShaderLib.depth : THREE.ShaderLib.lambert;
      const mat = depth ? new THREE.MeshDepthMaterial() : new THREE.MeshLambertMaterial();
      installBambooShader(mat, {}, kind, { depth });
      const sh = { uniforms: {}, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
      mat.onBeforeCompile(sh);
      mat.dispose();
      return sh;
    };
    const culm = compile('culm'), spray = compile('spray'), mid = compile('mid'), far = compile('far');
    assert.match(culm.vertexShader, /vBambooFade\s*=\s*smoothstep\(uBambooNearFade\.x,\s*uBambooNearFade\.y,\s*bDist\)/);
    assert.match(culm.fragmentShader, /kzBambooDitherFrag\(gl_FragCoord\.xy\)\s*<\s*vBambooFade\)\)\s*discard/);
    assert.match(spray.vertexShader, /vBambooFade\s*=\s*smoothstep\(uBambooNearFade\.x,\s*uBambooNearFade\.y,\s*bDist\)/);
    assert.match(spray.fragmentShader, /kzSprayDither\(gl_FragCoord\.xy\)\s*<\s*vBambooFade\)\)\s*discard/);
    assert.match(mid.vertexShader, /float\s+bEnter\s*=\s*smoothstep\(uBambooNearFade\.x,\s*uBambooNearFade\.y,\s*bDist\)/);
    assert.match(mid.vertexShader, /float\s+bLeave\s*=\s*smoothstep\(uBambooMidFade\.x,\s*uBambooMidFade\.y,\s*bDist\)/);
    assert.match(mid.fragmentShader, /bMidDither\s*>=\s*vBambooFade\.x\)\)\s*discard/);
    assert.match(mid.fragmentShader, /bMidDither\s*<\s*vBambooFade\.y\)\)\s*discard/);
    assert.match(far.fragmentShader, /bFarDither\s*>=\s*vBambooFade\.x\)\)\s*discard/);
    assert.match(far.fragmentShader, /bFarDither\s*<\s*vBambooFade\.y\)\)\s*discard/);
    // The mound has one distance (its own middle), enters by its reach beyond that, and leaves by the distance itself.
    assert.match(far.vertexShader, /float\s+bDist\s*=\s*distance\(bWorldXZ,\s*uBambooViewer\.xz\)/);
    assert.match(far.vertexShader, /float\s+bEnter\s*=\s*smoothstep\(uBambooFarFade\.x,\s*uBambooFarFade\.y,\s*bDist\s*\+\s*aBambooAnim\.y\)/);
    assert.match(far.vertexShader, /float\s+bLeave\s*=\s*smoothstep\(uBambooFarFade\.z,\s*uBambooFarFade\.w,\s*bDist\)/);
    assert.match(mid.vertexShader, /float\s+bDist\s*=\s*distance\(bWorldXZ,\s*uBambooViewer\.xz\)/);
  }
});

test('non-finite camera positions skip update without touching state or uniforms and recover on next finite frame', () => {
  const grove = [makeRow({ id: 0, x: 10, z: 0 }), makeRow({ id: 1, x: 120, z: 0 })];
  const ctx = makeContext(grove, { search: '?debug=1', wind: null });
  const layer = createKamakuraBamboo(ctx);
  const culmShader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  layer.group.getObjectByName('bamboo-near-culms').material.onBeforeCompile(culmShader);

  // Non-finite position on the very first frame must not freeze the layer or touch uniforms.
  ctx.camera.position.set(NaN, 14, 0);
  layer.update({ camera: ctx.camera, time: 5.5, wind: 1.2, windDir: [0, 1] });
  assert.equal(globalThis.__kzBamboo().drawn.near, 0);
  assert.equal(culmShader.uniforms.uTime.value, 0);
  assert.equal(culmShader.uniforms.uBambooViewer.value.x, 0);

  // First good frame populates as usual.
  ctx.camera.position.set(0, 14, 0);
  layer.update({ camera: ctx.camera, time: 1.0, wind: 0.7, windDir: [1, 0] });
  assert.equal(globalThis.__kzBamboo().drawn.near, 1);
  assert.equal(culmShader.uniforms.uTime.value, 1.0);
  assert.equal(culmShader.uniforms.uBambooViewer.value.x, 0);

  // Subsequent NaN / Infinity in any coordinate leaves uniforms and drawn counts untouched.
  for (const bad of [[NaN, 14, 0], [0, NaN, 0], [0, 14, Infinity], [-Infinity, 14, 0]]) {
    ctx.camera.position.set(...bad);
    layer.update({ camera: ctx.camera, time: 99, wind: 1.5, windDir: [0, 1] });
    assert.equal(culmShader.uniforms.uTime.value, 1.0);
    assert.equal(culmShader.uniforms.uBambooViewer.value.x, 0);
    assert.equal(culmShader.uniforms.uBambooViewer.value.y, 14);
    assert.equal(culmShader.uniforms.uBambooViewer.value.z, 0);
    assert.equal(globalThis.__kzBamboo().drawn.near, 1);
  }

  // Next finite frame updates and rebuilds normally.
  ctx.camera.position.set(115, 14, 0);
  layer.update({ camera: ctx.camera, time: 2.5, wind: 0.9, windDir: [1, 0] });
  assert.equal(culmShader.uniforms.uTime.value, 2.5);
  assert.equal(culmShader.uniforms.uBambooViewer.value.x, 115);
  assert.equal(globalThis.__kzBamboo().drawn.near, 1);
  assert.equal(globalThis.__kzBamboo().drawn.mid, 1);
  layer.dispose();
});

test('selection contract: moveThreshold, adaptDistance, full candidate grid range, tie-break (rank, id) and insideA colliders', () => {
  // 1) moveThreshold: sub-threshold move does not rebuild; move >= 3 m rebuilds and brings clump at 63 m into near.
  const moveRows = [makeRow({ id: 0, x: 10, z: 0 }), makeRow({ id: 1, x: 63, z: 0 })];
  const ctxM = makeContext(moveRows, { search: '?debug=1' });
  const layerM = createKamakuraBamboo(ctxM);
  layerM.update({ camera: ctxM.camera });
  assert.equal(globalThis.__kzBamboo().drawn.near, 1);
  const culmMatVersion = layerM.group.getObjectByName('bamboo-near-culms').instanceMatrix.version;
  ctxM.camera.position.set(2.5, 14, 0);
  layerM.update({ camera: ctxM.camera });
  assert.equal(layerM.group.getObjectByName('bamboo-near-culms').instanceMatrix.version, culmMatVersion, 'sub-threshold move does not rebuild');
  ctxM.camera.position.set(5, 14, 0);
  layerM.update({ camera: ctxM.camera });
  assert.equal(globalThis.__kzBamboo().drawn.near, 2, '5 m move crosses 3 m moveThreshold and updates near set');
  layerM.dispose();

  // 2) adaptDistance: step 2 shrinks near/mid/far ranges (clump at 48 m leaves near, clump at 2100 m leaves far).
  const adaptRows = [makeRow({ id: 0, x: 48, z: 0 }), makeRow({ id: 1, x: 2100, z: 0 })];
  const ctxA = makeContext(adaptRows, { search: '?debug=1' });
  const layerA = createKamakuraBamboo(ctxA);
  layerA.update({ camera: ctxA.camera });
  assert.equal(globalThis.__kzBamboo().drawn.near, 1);
  assert.equal(globalThis.__kzBamboo().drawn.far, 1);
  layerA.setAdapt(2);
  layerA.update({ camera: ctxA.camera });
  assert.equal(globalThis.__kzBamboo().drawn.near, 0, 'step 2 contracts near range below 48 m');
  assert.equal(globalThis.__kzBamboo().drawn.far, 0, 'step 2 contracts far range below 2100 m');
  layerA.dispose();

  // 3) Candidate grid range: clumps at 468 m in all four cardinal directions (within mid + midBlend/2 = 470 m) are found.
  const rimRows = [
    makeRow({ id: 0, x: 468, z: 0 }),
    makeRow({ id: 1, x: -468, z: 0 }),
    makeRow({ id: 2, x: 0, z: 468 }),
    makeRow({ id: 3, x: 0, z: -468 }),
  ];
  const rimSel = selectBamboo(prepareBamboo(rimRows, flatTerrain()), { x: 0, z: 0 }, bambooPolicy('standard', 0));
  assert.equal(rimSel.midClumps.length, 4, 'candidate grid visits full midMaxDist range in every direction');

  // 4) Candidate sort tie-break: exact equal distances sort by rank ascending, then by id ascending.
  const eqCoords = [
    [20, 0], [-20, 0], [0, 20], [0, -20],
    [12, 16], [-12, 16], [12, -16], [-12, -16],
    [16, 12], [-16, 12], [16, -12], [-16, -12],
  ];
  const rankRows = eqCoords.map(([x, z], i) => makeRow({ id: i, x, z, rank: i < 6 ? 0.9 : 0.1 }));
  const rankSel = selectBamboo(prepareBamboo(rankRows, flatTerrain()), { x: 0, z: 0 }, bambooPolicy('standard', 0));
  assert.deepEqual(rankSel.nearClumps.slice(0, 6).map(c => c.rank), [0.1, 0.1, 0.1, 0.1, 0.1, 0.1], 'rank tie-break puts lower rank first');
  assert.deepEqual(rankSel.nearClumps.slice(6).map(c => c.rank), [0.9, 0.9, 0.9, 0.9, 0.9, 0.9]);

  const idRows = eqCoords.map(([x, z], i) => makeRow({ id: 11 - i, x, z, rank: 0.5 }));
  const idSel = selectBamboo(prepareBamboo(idRows, flatTerrain()), { x: 0, z: 0 }, bambooPolicy('standard', 0));
  assert.deepEqual(idSel.nearClumps.map(c => c.id), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 'id tie-break puts lower id first');

  // 5) bambooCircles excludes clumps outside walkable area (insideA === false).
  const walkTerrain = { ...flatTerrain(), insideA: (x, _z) => x < 50 };
  const walkRows = [makeRow({ id: 0, x: 10, z: 0 }), makeRow({ id: 1, x: 80, z: 0 })];
  const walkPrep = prepareBamboo(walkRows, walkTerrain);
  assert.equal(walkPrep.circles.length, 1);
  assert.equal(walkPrep.circles[0].x, 10);
  assert.equal(bambooCircles([{ x: 0, z: 0, radius: 1, height: 10, insideA: true }, { x: 10, z: 0, radius: 1, height: 10, insideA: false }]).length, 1);
});

test('far cells at the same distance are kept in one order (west first, then north) whatever order the rows come in', () => {
  const pol = { ...bambooPolicy('standard', 0), farMaxCells: 1 };
  const east = makeRow({ id: 1, x: 612, z: 12 }), west = makeRow({ id: 2, x: -612, z: 12 });
  const south = makeRow({ id: 3, x: 12, z: 612 }), north = makeRow({ id: 4, x: 12, z: -612 });
  for (const [rows, key] of [[[east, west], '-26,0'], [[west, east], '-26,0'], [[south, north], '0,-26'], [[north, south], '0,-26']]) {
    const sel = selectBamboo(prepareBamboo(rows, flatTerrain()), { x: 0, z: 0 }, pol);
    assert.equal(sel.droppedFar, 1);
    assert.deepEqual(sel.farCells.map(fc => fc.key), [key]);
  }
});

test('a far cell is chosen from where its farthest clump starts to leave the middle level', () => {
  const pol = bambooPolicy('standard', 0);
  const start = pol.mid - pol.midBlend * 0.5;
  // One cell (x 408..432 m): the near clump is well inside, the far clump is just past the start of the hand-over, and
  // the middle of the mound is still inside it.
  const prepared = prepareBamboo([makeRow({ id: 0, x: 409, z: 12 }), makeRow({ id: 1, x: 431.5, z: 12 })], flatTerrain());
  assert.equal(prepared.farCells.length, 1);
  const cell = prepared.farCells[0];
  const dCell = Math.hypot(cell.x, cell.z), dFar = Math.hypot(431.5, 12);
  assert(dCell < start && dFar > start && dCell + cell.reach >= dFar);
  const sel = selectBamboo(prepared, { x: 0, z: 0 }, pol);
  assert.deepEqual(sel.farCells.map(fc => fc.key), [cell.key], 'chosen though the middle of the mound is nearer than the hand-over');
  assert.equal(sel.midClumps.length, 2);
  // Three metres nearer, the far clump has not started to leave: the cell is not wanted yet.
  assert.equal(selectBamboo(prepared, { x: 3, z: 0 }, pol).farCells.length, 0);
});

test('steady bamboo updates and moves allocate no typed arrays; the selection and update code holds no allocating syntax', async () => {
  const rulesSrc = await fs.readFile(new URL('../dist/valley/kamakura-bamboo.js', import.meta.url), 'utf8');
  const selectSection = rulesSrc.slice(rulesSrc.indexOf('function candAfter('));
  assert(selectSection.length > 500);
  assert.doesNotMatch(selectSection, /\bnew\b|=>|\.map\(|\.filter\(|\.slice\(|\.clone\(|\.\.\./);
  assert.doesNotMatch(selectSection, /=\s*\[|=\s*\{|`[^`]*\$\{/);

  const viewSrc = await fs.readFile(new URL('../dist/valley/kamakura-bamboo-view.js', import.meta.url), 'utf8');
  const rebuildSection = viewSrc.slice(viewSrc.indexOf('  function syncFadeUniforms('), viewSrc.indexOf('  function inspect()'));
  const updateSection = viewSrc.slice(viewSrc.indexOf('    update(frame)'), viewSrc.indexOf('    setAdapt(next)'));
  assert(rebuildSection.length > 500 && updateSection.length > 200);
  for (const sec of [rebuildSection, updateSection]) {
    assert.doesNotMatch(sec, /\bnew\b|=>|\.map\(|\.filter\(|\.slice\(|\.clone\(|\.\.\./);
    assert.doesNotMatch(sec, /=\s*\[|=\s*\{/);
  }

  // Runtime test: warm up once, then run steady stationary updates and 30 moves >= moveThreshold with typed-array guards.
  const rows = Array.from({ length: 400 }, (_, i) => {
    const r = 4 + Math.sqrt(i / 400) * 600;
    const a = i * 2.399963229728653;
    return makeRow({ id: i, x: Math.cos(a) * r, z: Math.sin(a) * r });
  });
  const ctx = makeContext(rows, { search: '?debug=1' });
  const layer = createKamakuraBamboo(ctx);
  // The colours exist before the first frame: made at the first clump drawn, they would be an allocation in a frame.
  for (const name of ['bamboo-near-culms', 'bamboo-near-sprays', 'bamboo-mid', 'bamboo-far']) {
    assert(layer.group.getObjectByName(name).instanceColor, `${name} has its colours from the start`);
  }
  layer.update({ camera: ctx.camera });

  const savedF32 = globalThis.Float32Array;
  const savedF64 = globalThis.Float64Array;
  const savedI32 = globalThis.Int32Array;
  globalThis.Float32Array = class extends savedF32 { constructor(...a) { super(...a); assert.fail('steady bamboo update allocated Float32Array'); } };
  globalThis.Float64Array = class extends savedF64 { constructor(...a) { super(...a); assert.fail('steady bamboo update allocated Float64Array'); } };
  globalThis.Int32Array = class extends savedI32 { constructor(...a) { super(...a); assert.fail('steady bamboo update allocated Int32Array'); } };
  try {
    for (let i = 0; i < 60; i++) layer.update({ camera: ctx.camera });
    for (let step = 1; step <= 30; step++) {
      ctx.camera.position.set(step * 4, 14, Math.sin(step) * 10);
      layer.update({ camera: ctx.camera });
    }
  } finally {
    globalThis.Float32Array = savedF32;
    globalThis.Float64Array = savedF64;
    globalThis.Int32Array = savedI32;
  }
  layer.dispose();
});

test('view transforms, per-culm terrain height, mid yaw, foliage gain, depth sides, far rim threshold and atan(0,0) guard', () => {
  const sloped = { ...flatTerrain(), heightAt: (x, z) => 10 + x * 0.5 + z * 0.3 };
  const grove = [
    makeRow({ id: 0, x: 10, z: 0, yaw: 0.4, height: 11, crown: 2.0 }),
    makeRow({ id: 1, x: 120, z: 0, yaw: 1.1, height: 12, crown: 1.6 }),
    makeRow({ id: 2, x: 700, z: 0, yaw: 0.8, height: 13, crown: 1.8 }),
  ];
  const baseCtx = makeContext(grove, { search: '', terrain: sloped });
  const gainCtx = { ...makeContext(grove, { search: '', terrain: sloped }), atmosphere: { atmosphere: { params: { foliage: [0.5, 0.75, 0.25] } } } };
  const baseLayer = createKamakuraBamboo(baseCtx);
  const gainLayer = createKamakuraBamboo(gainCtx);
  baseLayer.update({ camera: baseCtx.camera });
  gainLayer.update({ camera: gainCtx.camera });

  const prepared = prepareBamboo(grove, sloped);
  const culmMesh = baseLayer.group.getObjectByName('bamboo-near-culms');
  const sprayMesh = baseLayer.group.getObjectByName('bamboo-near-sprays');
  const midMesh = baseLayer.group.getObjectByName('bamboo-mid');
  const farMesh = baseLayer.group.getObjectByName('bamboo-far');

  // 1) leanAngle sign and per-culm heightAt on both near culms and sprays.
  const mat = new THREE.Matrix4();
  const wys = [];
  let sawBigZ = false;
  const nearClump = prepared.clumps[0];
  for (let i = 0; i < nearClump.culms.length; i++) {
    const c = nearClump.culms[i];
    if (Math.abs(c.leanDirZ) > 0.3) sawBigZ = true;
    for (const mesh of [culmMesh, sprayMesh]) {
      mesh.getMatrixAt(i, mat);
      near(mat.elements[0], c.leanDirX, 1e-4);
      near(mat.elements[2], c.leanDirZ, 1e-4);
      const wx = nearClump.x + c.ox, wz = nearClump.z + c.oz;
      near(mat.elements[12], wx, 1e-4);
      near(mat.elements[13], sloped.heightAt(wx, wz), 1e-4);
      near(mat.elements[14], wz, 1e-4);
    }
    wys.push(sloped.heightAt(nearClump.x + c.ox, nearClump.z + c.oz));
  }
  assert(sawBigZ, 'at least one culm has strong Z lean to test leanAngle sign');
  assert(Math.max(...wys) - Math.min(...wys) > 0.5, 'per-culm heights vary across the slope');

  // 2) Middle level respects clump.yaw.
  midMesh.getMatrixAt(0, mat);
  near(mat.elements[0], Math.cos(1.1), 1e-4);
  near(mat.elements[2], -Math.sin(1.1), 1e-4);

  // 3) Foliage leafGain scales spray, mid and far instance colours.
  const c0 = new THREE.Color(), c1 = new THREE.Color();
  for (const name of ['bamboo-near-sprays', 'bamboo-mid', 'bamboo-far']) {
    baseLayer.group.getObjectByName(name).getColorAt(0, c0);
    gainLayer.group.getObjectByName(name).getColorAt(0, c1);
    near(c1.r / c0.r, 0.5, 1e-4);
    near(c1.g / c0.g, 0.75, 1e-4);
    near(c1.b / c0.b, 0.25, 1e-4);
  }

  // 4) Depth materials: spray and mid are DoubleSide; culm is FrontSide.
  assert.equal(sprayMesh.customDepthMaterial.side, THREE.DoubleSide);
  assert.equal(midMesh.customDepthMaterial.side, THREE.DoubleSide);
  assert.equal(culmMesh.customDepthMaterial.side, THREE.FrontSide);

  // 5) Far rim threshold in compiled lambert shader keeps front-facing faces solid (threshold in 0.25..0.75).
  const farSh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  farMesh.material.onBeforeCompile(farSh);
  const rimMatch = farSh.fragmentShader.match(/bRim\s*>\s*([0-9.]+)\s*&&[^<]+<\s*\(bRim\s*-\s*([0-9.]+)\)\s*\*\s*([0-9.]+)/);
  assert(rimMatch, 'far lambert shader injects rim cutout expression');
  // The rim is cut by the true side of the mound; only after that is the normal turned up for the light, as the cards
  // of the middle level take it. Turned first, every side would count as rim.
  const softMatch = farSh.fragmentShader.match(/normal\s*=\s*normalize\(mix\(normal,\s*\(viewMatrix\s*\*\s*vec4\(0\.0,\s*1\.0,\s*0\.0,\s*0\.0\)\)\.xyz,\s*([0-9.]+)\)\)/);
  assert(softMatch && +softMatch[1] > 0.5 && +softMatch[1] < 0.95, 'far mounds take the light from above');
  assert(softMatch.index > rimMatch.index, 'the rim is cut before the normal is turned');
  assert(softMatch.index < farSh.fragmentShader.indexOf('#include <lights_lambert_fragment>'), 'and the normal is turned before the light is taken');
  // The crown thins towards the top by the height the vertex shader hands over.
  assert.match(farSh.vertexShader, /vBambooTop\s*=\s*position\.y;/);
  const crown = farSh.fragmentShader.match(/vBambooTop\s*>\s*([0-9.]+)\s*&&[^<]+<\s*\(vBambooTop\s*-\s*([0-9.]+)\)\s*\*\s*([0-9.]+)\)\s*discard/);
  assert(crown && crown[1] === crown[2] && +crown[1] > 0.6 && +crown[1] < 0.9 && (1 - +crown[1]) * +crown[3] < 0.7, 'the crown thins but is not cut away');
  const t1 = Number(rimMatch[1]), t2 = Number(rimMatch[2]), gain = Number(rimMatch[3]);
  assert(t1 > 0.25 && t1 < 0.75 && Math.abs(t1 - t2) < 1e-6 && gain > 0.5, `far rim threshold ${t1}/${t2} gain ${gain}`);

  // 6) No bamboo shader evaluates atan(0, 0) at the culm tip vertex (0, 1, 0).
  const culmGeo = bambooCulmGeometry();
  const posAttr = culmGeo.attributes.position;
  let hasTipOrigin = false;
  for (let i = 0; i < posAttr.count; i++) {
    if (posAttr.getX(i) === 0 && posAttr.getZ(i) === 0) hasTipOrigin = true;
  }
  culmGeo.dispose();
  assert(hasTipOrigin, 'culm geometry has a tip vertex at xz = (0, 0)');
  const culmSh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  culmMesh.material.onBeforeCompile(culmSh);
  assert(!/atan\(\s*position\.z\s*,\s*position\.x\s*\)/.test(culmSh.vertexShader), 'culm vertex shader must guard atan against position.xz == (0, 0)');
  assert.match(culmSh.vertexShader, /mix\(1\.0,\s*position\.x/);

  baseLayer.dispose();
  gainLayer.dispose();
});

test('grass keeps out of bamboo clumps from the first frame, including across 8 m collider grid boundaries with rootMargin=0', async () => {
  const bootSrc = await fs.readFile(new URL('../dist/valley/world-kamakura.js', import.meta.url), 'utf8');
  assert(bootSrc.indexOf('createKamakuraLayers(') < bootSrc.indexOf('grass.warm('), 'world-kamakura registers layers before warming initial grass cells');

  // Clump at x = 9.85, radius = 3.0 -> walking r = 1.8 (9.85 - 1.8 = 8.05, inside cell ix=1), excludeRadius = 3.0 (reaches 6.85, in cell ix=0).
  // Even with rootMargin = 0 (?gband=0), grass at x = 7.0 (distance 2.85 <= 3.0) in cell ix=0 must be excluded.
  const terrain = flatTerrain(10);
  const col = buildColliders({ bounds: terrain.bounds });
  const ex = grassExclusions(terrain, { colliders: col, rootMargin: 0 });
  const ctx = { ...makeContext([makeRow({ id: 0, x: 9.85, z: 0, crown: 3.0 })], { search: '', terrain }), colliders: col };
  const layer = createKamakuraBamboo(ctx);
  assert.equal(ex(7.0, 0), 'trunk', 'excludeRadius reaches across the 8 m collider cell boundary even at rootMargin=0');
  assert.equal(ex(6.5, 0), null, 'outside excludeRadius remains clear');
  layer.dispose();
  assert.equal(ex(7.0, 0), null, 'disposing bamboo releases grid cells cleanly');
});
