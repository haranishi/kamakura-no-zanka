// Map-world generator tests. Test generator behaviour on a small fixture and check shipped maps
// against their requirements without pinning the exact layout of a blueprint.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mapWorld, writeMapWorld, OPTIONAL_WORLD_FILES } from '../tools/make-map-world.mjs';
import { mapFetcher, scanForLocalPaths } from '../tools/lib/map-checks.mjs';
import { validateBlueprint } from '../tools/lib/map-validate.mjs';
import { distPointToSegment } from '../tools/lib/map-geometry.mjs';
import { decodePNG } from '../tools/lib/png.mjs';
import { loadKamakura } from '../dist/valley/kamakura-data.js';
import { createKamakuraTerrain } from '../dist/valley/kamakura-terrain.js';
import { bridgeSites, withBridgeDecks } from '../dist/valley/kamakura-bridges.js';
import { prepareRivers } from '../dist/valley/kamakura-rivers.js';
import { houseBox, houseIntersects } from '../dist/valley/kamakura-houses.js';
import { houseFrame } from '../dist/valley/kamakura-house-build.js';
import { townBoxesOverlap } from '../dist/valley/kamakura-town-fill.js';
import { kamakuraPaths } from '../dist/valley/kamakura-roads.js';
import { decodeVeg, prepareVeg, VEG_FIELDS } from '../dist/valley/kamakura-veg.js';
import { HORSE_RIG, prepareHorses } from '../dist/valley/kamakura-horses.js';
import { prepareWorks } from '../dist/valley/kamakura-works.js';
import { prepareSoldiers } from '../dist/valley/kamakura-soldiers.js';
import { parseGlb, readAccessor } from '../tools/lib/glb.mjs';
import { readPrivateHouses } from '../tools/lib/kamakura-house-validation.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI = path.join(ROOT, 'tools/make-map-world.mjs');
const WORLDS_DIR = path.join(ROOT, 'tools/worlds');
const SURFACE = { grass: 2, soil: 4, paddy: 7 };
const tmpDir = prefix => fs.mkdtemp(path.join(os.tmpdir(), prefix));

// A few hundred metres of everything the generator handles: terrain ops, a lake, a river into the lake with
// per-point widths, a river leaving by the east edge, one bridge, a paddy with a dike, feathered landuse,
// house aprons, works, set pieces, horses and soldiers. Design frame: x east, y north; grid centre (160, 160).
function fixture() {
  return {
    id: 'fixture',
    title: '試験の里',
    seed: 7,
    grid: { west: 0, east: 320, south: 0, north: 320, cell: 2, minHeight: -10, maxHeight: 80, walk: [10, 310, 10, 310] },
    terrain: [
      { op: 'plane', height: 4, at: [160, 160], tilt: [0, -0.01] },
      { op: 'noise', amp: 0.3, wave: 40, octaves: 2 },
      { op: 'mound', at: [265, 55], radius: [40, 35], height: 14, shape: 'cos' },
      { op: 'flat', rect: [190, 230, 85, 115], height: 4.6, blend: 6 },
      { op: 'basin', poly: [[90, 230], [230, 230], [230, 295], [90, 295]], depth: 4, shore: 12, bank: 8 },
    ],
    rivers: [
      { id: 'creek', name: '小川', xy: [[160, 10], [160, 100], [156, 170], [152, 240]], width: [2.5, 3, 3.5, 4], depth: 0.5, bank: 3, into: 'basin' },
      { id: 'rill', xy: [[272, 150], [296, 151], [320, 150]], width: 2, depth: 0.4, bank: 2, into: 'edge' },
    ],
    roads: [
      { id: 'lane', name: '里道', kind: 'kaido', width: 3.5, xy: [[30, 120], [100, 120], [160, 120], [220, 120], [290, 120]] },
    ],
    landuse: [
      { class: 'paddy', rect: [40, 70, 60, 90], level: 'auto', dikes: [[[55, 60], [55, 90]]] },
      { class: 'soil', rect: [180, 230, 140, 180], feather: 5 },
      { class: 'gravel', poly: [[250, 130], [290, 130], [290, 170]] },
    ],
    forest: {
      regions: [
        { where: [[240, 20], [300, 20], [300, 95], [240, 95]], density: 300, mix: { cedar: 0.5, pine: 0.5 }, height: [12, 20] },
        { where: 'rest', density: 40, mix: { deciduous: 0.6, cedar: 0.4 }, height: [10, 16] },
      ],
      clearings: [[150, 120, 55]],
      margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
    },
    trees: [{ species: 'maple', x: 140, y: 150, height: 14, crown: 5 }],
    houses: {
      roofs: { koya: 'thatch' },
      apron: { radius: 3, feather: 2.5, class: 'soil' },
      list: [
        ['koya', 100, 135, 180],
        ['machiya', 210, 100, 0],
        ['kura', 120, 100, 90],
      ],
    },
    works: {
      schema: 'kz-works/0.1',
      piers: [{ id: 'pier', xy_m: [[120, 226], [120, 242]], width_m: 2, deck_m: 0.5 }],
      moorings: [{ x: 130, y: 250, yaw_deg: 90, kind: 'boat' }],
      fences: [{ id: 'rail', kind: 'rail', height_m: 1, xy_m: [[88, 128], [110, 128]] }],
    },
    sets: {
      schema: 'kz-sets/0.1',
      items: [{ type: 'campfire', x: 85, y: 140 }, { type: 'steps', xy_m: [[240, 60], [250, 70]], width: 2 }],
      walls: [{ type: 'bamboo_fence', xy_m: [[38, 57], [72, 57]] }],
    },
    places: [
      { id: 'west_end', name: '西口', x: 40, y: 120, reach: true },
      { id: 'east_end', name: '東口', x: 285, y: 120, reach: true },
      { id: 'yard', name: '庭', x: 205, y: 150, reach: true },
    ],
    horses: {
      trains: [{ road: 'lane', count: 2, size: [1, 3], speed: 0.9, load: 'bales', handler: true, reverse: false }],
      riders: [{ road: 'lane', count: 1, size: [3, 6], speed: 7, reverse: false }],
      standing: [{ x: 90, y: 145, yaw: 90, pose: 'stand', load: 'none', rider: false }],
    },
    soldiers: [{ x: 205, y: 160, yaw: 180, kind: 'spear', count: 4, spread: 3, form: 'cluster', pose: 'stand', cape: 0.3 }],
    spawn: { x: 50, y: 120, yaw: 90 },
    meta: {
      title: '試験の里',
      time: 'golden',
      overlook: { east: 160, north: 20, height: 40, bearing: 0, pitch: 20, fov: 45 },
      wisps: [{ x: 160, y: 260, radius_m: 25, height_m: 4, strength: 0.5 }],
      fires: [{ x: 100, y: 135, radius_m: 10, strength: 0.5 }],
      paddy: { water: true },
    },
  };
}
const OFFSET = { x: 160, y: 160 }; // grid centre of the fixture, worked out by hand from its grid

const decode = async files => {
  const data = await loadKamakura(mapFetcher(files), '');
  return { data, terrain: createKamakuraTerrain(data) };
};
const fixtureStart = performance.now();
const fx = await mapWorld(fixture());
const fixtureMs = performance.now() - fixtureStart;
const { data: fxData, terrain: fxTerrain } = await decode(fx.files);
const decodedHeight = (data, i, j) => {
  const { width } = data.meta.grid, hm = data.meta.height;
  return hm.min_m + data.heights[j * width + i] / 65535 * (hm.max_m - hm.min_m);
};
// Cell index of a design point, by hand: row 0 is the north edge, column 0 the west edge.
const cellOf = (bp, x, y) => [Math.floor((x - bp.grid.west) / bp.grid.cell), Math.floor((bp.grid.north - y) / bp.grid.cell)];

async function rejects(mutate, pattern, base = fixture) {
  const bp = base();
  mutate(bp);
  await assert.rejects(() => mapWorld(bp), pattern);
}

test('map-world: fixture builds quickly, decodes cleanly and has every optional block', () => {
  assert(fixtureMs < 15000, `fixture build took ${fixtureMs.toFixed(0)} ms`);
  for (const key of ['roads', 'crossings', 'rivers', 'houses', 'veg', 'surface', 'ground', 'works', 'patches']) {
    assert(fxData[key], `missing ${key}`);
  }
  assert.equal(fxData.riverNotice, '');
  assert.equal(fxData.vegNotice, '');
  assert.equal(fxData.groundNotice, '');
  assert.equal(fxData.houseNotice, undefined);
  assert.equal(fx.report.bridges.length, 1);
  assert.equal(bridgeSites(fxData, fxTerrain).length, 1);
  assert.equal(fx.report.houses.total, 3);
  assert(fx.report.sets.colliders.circles > 0, 'fixture sets should report circle colliders');
  assert(Number.isInteger(fx.report.sets.colliders.boxes) && fx.report.sets.colliders.boxes >= 0);
  for (const id of ['west_end', 'east_end', 'yard']) assert(fx.report.walkDistances[id]?.reachable, `${id} unreachable`);
  const walked = withBridgeDecks(fxTerrain, bridgeSites(fxData, fxTerrain));
  for (const s of bridgeSites(fxData, fxTerrain)) assert(walked.walkable(s.x, s.z));
});

test('map-world: two builds give identical bytes for every world file', async () => {
  const again = await mapWorld(fixture());
  assert.deepEqual([...again.files.keys()], [...fx.files.keys()]);
  for (const [name, bytes] of fx.files) assert(bytes.equals(again.files.get(name)), `file differs across builds: ${name}`);
});

test('map-world: rows run north to south and +y is north (independent decode of written files)', async () => {
  // Mound north-east of the grid centre. Expected position worked out by hand: the grid centre is
  // ((-100 + 200) / 2, (-50 + 150) / 2) = (50, 50), so the mound is 100 m east and 60 m north of it.
  const bp = {
    id: 'north-check', seed: 1,
    grid: { west: -100, east: 200, south: -50, north: 150, cell: 2, minHeight: -5, maxHeight: 30, walk: [-90, 190, -40, 140] },
    terrain: [{ op: 'plane', height: 1 }, { op: 'mound', at: [150, 110], radius: [12, 12], height: 10 }],
    spawn: { x: 0, y: 0, yaw: 0 },
  };
  const dir = await tmpDir('map-world-north-');
  try {
    await writeMapWorld(dir, bp);
    const fetchDisk = async url => {
      try {
        const b = await fs.readFile(path.join(dir, path.basename(url)));
        return { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
      } catch { return { ok: false }; }
    };
    const terrain = createKamakuraTerrain(await loadKamakura(fetchDisk, ''));
    let best = { h: -Infinity };
    for (let x = -150; x <= 150; x += 1) {
      for (let z = -100; z <= 100; z += 1) {
        const h = terrain.heightAt(x, z);
        if (h > best.h) best = { h, x, z };
      }
    }
    assert(best.h > 9, `mound not found (max ${best.h})`);
    assert(Math.abs(best.x - 100) <= 1.5, `mound east ${best.x}, expected 100`);
    assert(Math.abs(-best.z - 60) <= 1.5, `mound north ${-best.z}, expected 60 (game z points south)`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('map-world: river patches meet the grid exactly wherever they border cells without a patch (A1)', () => {
  const { width: w } = fxData.meta.grid;
  const P = fxData.patches;
  const node = (i, j) => decodedHeight(fxData, i, j);
  let compared = 0, worst = 0;
  for (const [key, k] of P.index) {
    const r = Math.floor(key / w), c = key % w;
    const has = (rr, cc) => P.index.has(rr * w + cc);
    for (let t = 0; t <= 4; t++) {
      const edges = [];
      if (!has(r - 1, c)) edges.push([0, t, node(c, r) + (node(c + 1, r) - node(c, r)) * t / 4]);
      if (!has(r + 1, c)) edges.push([4, t, node(c, r + 1) + (node(c + 1, r + 1) - node(c, r + 1)) * t / 4]);
      if (!has(r, c - 1)) edges.push([t, 0, node(c, r) + (node(c, r + 1) - node(c, r)) * t / 4]);
      if (!has(r, c + 1)) edges.push([t, 4, node(c + 1, r) + (node(c + 1, r + 1) - node(c + 1, r)) * t / 4]);
      for (const [dr, dc, grid] of edges) {
        worst = Math.max(worst, Math.abs(P.heights[k * 25 + dr * 5 + dc] - grid));
        compared++;
      }
    }
  }
  assert(compared > 200, `too few border samples (${compared})`);
  assert(worst < 1e-3, `patch border differs from the grid by ${worst} m`);
});

test('map-world: rivers run downhill, match depth, carry per-point widths and a valid ribbon (C)', () => {
  const creek = fxData.rivers.rivers.find(r => r.id === 'creek');
  assert.equal(creek.enters_sea, true);
  for (let i = 0; i < creek.xy_m.length; i++) {
    assert(Math.abs(creek.water_elev_m[i] - (creek.bed_m[i] + creek.depth_m[i])) < 1e-6);
    if (i) assert(creek.water_elev_m[i] <= creek.water_elev_m[i - 1] + 1e-9, `creek rose at ${i}`);
  }
  assert.equal(prepareRivers(fxData.rivers).ribbons.reduce((s, x) => s + x.excludedSegments, 0), 0);
  // Per-point widths: 2.5 at the source, 4 at the mouth, 3.5 at the third authored point, never decreasing between.
  assert(Math.abs(creek.width_m[0] - 2.5) < 1e-9);
  assert(Math.abs(creek.width_m.at(-1) - 4) < 1e-9);
  for (let i = 1; i < creek.width_m.length; i++) assert(creek.width_m[i] >= creek.width_m[i - 1] - 1e-9);
  const third = [156 - OFFSET.x, 170 - OFFSET.y];
  let nearest = 0;
  creek.xy_m.forEach((p, i) => { if (Math.hypot(p[0] - third[0], p[1] - third[1]) < Math.hypot(creek.xy_m[nearest][0] - third[0], creek.xy_m[nearest][1] - third[1])) nearest = i; });
  assert(Math.abs(creek.width_m[nearest] - 3.5) < 0.1, `width at the third point ${creek.width_m[nearest]}`);
  const axes = JSON.parse(fx.files.get('patch_axes.json'));
  assert(axes.creek.floor_width_m > 2.5 && axes.creek.floor_width_m < 4);
  const rill = fxData.rivers.rivers.find(r => r.id === 'rill');
  assert.equal(rill.enters_sea, false);
});

test('map-world: paddies hold their water and dikes become bunds (B)', () => {
  const bp = fixture();
  const { width: w, height: h } = fxData.meta.grid;
  const surface = fxData.surface;
  let paddy = 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (surface[j * w + i] !== SURFACE.paddy) continue;
      paddy++;
      const hk = decodedHeight(fxData, i, j);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const n = (j + dj) * w + (i + di), hn = decodedHeight(fxData, i + di, j + dj);
          if (surface[n] === SURFACE.paddy) assert(Math.abs(hn - hk) < 1e-3, `paddy step at ${i},${j}`);
          else assert(hn - hk >= 0.2 - 0.004, `paddy water spills at ${i},${j} (${(hn - hk).toFixed(3)} m)`);
        }
      }
    }
  }
  // The rectangle [40, 70] x [60, 90] holds 15 x 15 cell centres: 56 edge cells plus 13 dike cells are bund.
  assert.equal(paddy, 225 - 56 - 13);
  assert.deepEqual(fx.report.paddies.map(p => [p.entry, p.paddyCells, p.bundCells]), [[0, 156, 69]]);
  const [di, dj] = cellOf(bp, 55, 75), [pi, pj] = cellOf(bp, 51, 75);
  assert.equal(surface[dj * w + di], SURFACE.grass, 'dike cell should be bund grass');
  assert.equal(surface[pj * w + pi], SURFACE.paddy);
  assert(Math.abs(decodedHeight(fxData, di, dj) - decodedHeight(fxData, pi, pj) - 0.25) < 0.004);
  assert(Math.abs(fx.report.paddies[0].level - decodedHeight(fxData, pi, pj)) < 0.01);
});

test('map-world: houses stand level, keep the kit contract and face their yaw (A7, A8)', async () => {
  const bp = fixture();
  const housesJson = JSON.parse(fx.files.get('houses.json'));
  const allowed = new Set(['index', 'node', 'house_type', 'bbox_min', 'bbox_max', 'triangles', 'wall', 'roof']);
  for (const k of housesJson.kinds) {
    for (const key of Object.keys(k)) assert(allowed.has(key), `houses.json kind carries ${key}`);
  }
  assert.equal(housesJson.kinds.find(k => k.house_type === 'koya').roof.key, 'thatch');
  for (let i = 0; i < bp.houses.list.length; i++) {
    const rad = bp.houses.list[i][3] * Math.PI / 180, m = fxData.houses.instances[i].matrix;
    assert(Math.abs(m[8] - Math.sin(rad)) < 1e-5 && Math.abs(m[10] + Math.cos(rad)) < 1e-5, `house ${i} yaw`);
  }
  const boxes = fxData.houses.instances.map(p => houseBox(fxData.houses.kinds.get(p.kind), p.matrix));
  for (const box of boxes) {
    const co = Math.cos(box.rotY), si = Math.sin(box.rotY);
    const hs = [];
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
      hs.push(fxTerrain.heightAt(box.x + co * u * box.w + si * v * box.d, box.z - si * u * box.w + co * v * box.d));
    }
    assert(Math.max(...hs) - Math.min(...hs) <= 0.2, 'house ground uneven');
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert(!townBoxesOverlap(boxes[i], boxes[j], 0));

  // The substitute kit passes the private house reader and the procedural frame parser.
  const dir = await tmpDir('map-world-houses-');
  try {
    for (const [name, b] of fx.files) await fs.writeFile(path.join(dir, name), b);
    const read = await readPrivateHouses(dir, fxData);
    assert.equal(read.bodies.size, fxData.houses.kinds.size);
    const glb = parseGlb(fx.files.get('houses_kit.glb'));
    for (const kind of fxData.houses.kinds.values()) {
      const node = glb.json.nodes.find(n => n.name === kind.node);
      const surfaces = glb.json.meshes[node.mesh].primitives.map(p => ({ positions: readAccessor(glb, p.attributes.POSITION).array }));
      const frame = houseFrame(kind, surfaces.flatMap(s => [...s.positions]), 1, surfaces);
      assert(frame.top > frame.eave && frame.family !== null, `invalid house frame for ${kind.node}`);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('map-world: house pads pass on a 15 degree natural slope at any yaw (A7)', async () => {
  const tilt = Math.tan(15 * Math.PI / 180);
  const bp = {
    id: 'slope', seed: 5,
    grid: { west: 0, east: 200, south: 0, north: 120, cell: 2, minHeight: -5, maxHeight: 90, walk: [5, 195, 5, 115] },
    terrain: [{ op: 'plane', height: 10, tilt: [tilt, 0] }],
    houses: {
      list: [
        ['koya', 30, 30, 0], ['machiya', 60, 40, 30], ['kura', 95, 35, 45], ['yashiki_b', 140, 45, 90],
        ['banya', 40, 85, 137], ['machiya_c', 90, 85, 200], ['yashiki', 150, 90, 315],
      ],
    },
    spawn: { x: 10, y: 60, yaw: 90 },
  };
  const out = await mapWorld(bp);
  const { data, terrain } = await decode(out.files);
  for (const inst of data.houses.instances) {
    const box = houseBox(data.houses.kinds.get(inst.kind), inst.matrix);
    const co = Math.cos(box.rotY), si = Math.sin(box.rotY);
    const hs = [];
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
      hs.push(terrain.heightAt(box.x + co * u * box.w + si * v * box.d, box.z - si * u * box.w + co * v * box.d));
    }
    assert(Math.max(...hs) - Math.min(...hs) <= 0.2, `house ${inst.kind} uneven on the slope`);
  }
});

test('map-world: feathered landuse has a natural outline and colour band; aprons wear the ground (E)', () => {
  const bp = fixture();
  const { width: w } = fxData.meta.grid;
  const surface = fxData.surface;
  // West edge of the feathered soil rectangle [180, 230] x [140, 180]: the first soil cell per row must vary.
  const edges = new Set();
  let outside = 0, inside = 0;
  for (let y = 145; y <= 175; y += 2) {
    const [, j] = cellOf(bp, 0, y);
    for (let x = 165; x <= 200; x += 2) {
      const [i] = cellOf(bp, x, 0);
      if (surface[j * w + i] === SURFACE.soil) { edges.add(x); break; }
    }
    for (let x = 171; x <= 179; x += 2) if (surface[j * w + cellOf(bp, x, 0)[0]] === SURFACE.soil) outside++;
    for (let x = 181; x <= 189; x += 2) if (surface[j * w + cellOf(bp, x, 0)[0]] !== SURFACE.soil) inside++;
  }
  assert(edges.size >= 3, `feathered edge too straight (${[...edges].join(', ')})`);
  assert(outside > 0 && inside > 0, 'feather should push the outline both ways');
  // Colour fades across the band: along one row the red channel takes several values between grass and soil.
  const ground = fxData.ground;
  const [, jRow] = cellOf(bp, 0, 160);
  const reds = new Set();
  for (let x = 165; x <= 195; x += 2) reds.add(ground[(jRow * w + cellOf(bp, x, 0)[0]) * 3]);
  assert(reds.size >= 6, `colour band too sharp (${reds.size} values)`);
  // Aprons: ground on a ring 1.5 m outside each footprint (inside the 3 m apron) is mostly soil.
  for (const inst of fxData.houses.instances) {
    const box = houseBox(fxData.houses.kinds.get(inst.kind), inst.matrix);
    const co = Math.cos(box.rotY), si = Math.sin(box.rotY);
    let soil = 0, total = 0;
    for (const [fu, fv] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
      const u = fu * (box.w / 2 + 1.5), v = fv * (box.d / 2 + 1.5);
      const gx = box.x + co * u + si * v, gz = box.z - si * u + co * v;
      const [i, j] = cellOf(bp, gx + OFFSET.x, OFFSET.y - gz);
      total++;
      if (surface[j * w + i] === SURFACE.soil) soil++;
    }
    assert(soil >= total / 2, `no worn ground around house ${inst.id} (${soil}/${total})`);
  }
});

test('map-world: positions, horses, soldiers, works and sets move into the game frame (D)', () => {
  const bp = fixture();
  const meta = JSON.parse(fx.files.get('meta.json'));
  assert.equal(meta.overlook.east, bp.meta.overlook.east - OFFSET.x);
  assert.equal(meta.overlook.north, bp.meta.overlook.north - OFFSET.y);
  assert.equal(meta.wisps[0].x, 0);
  assert.equal(meta.wisps[0].y, 100);
  assert.equal(meta.fires[0].x, -60);
  for (let i = 0; i < bp.places.length; i++) {
    assert.equal(meta.places[i].x, bp.places[i].x - OFFSET.x);
    assert.equal(meta.places[i].y, bp.places[i].y - OFFSET.y);
    assert.equal(meta.places[i].reach, undefined);
  }
  assert.deepEqual(meta.horses.trains, bp.horses.trains);
  assert.deepEqual(meta.horses.riders, bp.horses.riders);
  assert.deepEqual(meta.horses.standing[0], { ...bp.horses.standing[0], x: 90 - OFFSET.x, y: 145 - OFFSET.y });
  assert.deepEqual(meta.soldiers[0], { ...bp.soldiers[0], x: 205 - OFFSET.x, y: 160 - OFFSET.y });
  const works = JSON.parse(fx.files.get('works.json'));
  assert.deepEqual(works.piers[0].xy_m[0], [120 - OFFSET.x, 226 - OFFSET.y]);
  assert.equal(works.moorings[0].x, 130 - OFFSET.x);
  const sets = JSON.parse(fx.files.get('sets.json'));
  assert.deepEqual(sets.items[1].xy_m, [[240 - OFFSET.x, 60 - OFFSET.y], [250 - OFFSET.x, 70 - OFFSET.y]]);
  assert.deepEqual(sets.walls[0].xy_m[0], [38 - OFFSET.x, 57 - OFFSET.y]);
});

test('map-world: trees respect margins, species are legal and clumped', async () => {
  const bp = fixture();
  const vegInfo = JSON.parse(fx.files.get('veg.json'));
  const vegBuf = fx.files.get('veg_f32.bin');
  assert.deepEqual(vegInfo.fields, VEG_FIELDS);
  const veg = decodeVeg(vegInfo, vegBuf.buffer.slice(vegBuf.byteOffset, vegBuf.byteOffset + vegBuf.byteLength), vegInfo.count);
  assert(veg.length > 300);
  for (const t of veg) assert([0, 1, 2, 3, 6].includes(t.sourceSpecies), `illegal species ${t.sourceSpecies}`);
  const boxes = fxData.houses.instances.map(p => houseBox(fxData.houses.kinds.get(p.kind), p.matrix));
  const prepared = prepareVeg(veg, fxTerrain, { boxes, paths: kamakuraPaths(fxData), spawn: { x: fxData.meta.spawn.x, z: -fxData.meta.spawn.y } });
  assert.equal(prepared.excluded.water, 0);
  assert.equal(prepared.excluded.house, 0);
  assert.equal(prepared.excluded.path, 0);
  const authored = bp.trees[0];
  assert(veg.some(t => Math.hypot(t.x - (authored.x - OFFSET.x), t.z - (OFFSET.y - authored.y)) < 0.05));
  for (const t of veg.slice(bp.trees.length)) {
    for (const b of boxes) assert(!houseIntersects(b, t, t, bp.forest.margin.house - 0.05), 'forest tree inside house margin');
  }
});

test('map-world: forest margins wider than the index padding are honoured (A5)', async () => {
  const bp = fixture();
  bp.forest.margin.road = 20;
  bp.forest.clearings = [];
  const out = await mapWorld(bp);
  const { data } = await decode(out.files);
  const info = JSON.parse(out.files.get('veg.json')), buf = out.files.get('veg_f32.bin');
  const veg = decodeVeg(info, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), info.count);
  const road = data.roads.lane;
  let closest = Infinity;
  for (const t of veg.slice(bp.trees.length)) {
    for (let i = 1; i < road.xyz_m.length; i++) {
      const a = road.xyz_m[i - 1], b = road.xyz_m[i];
      closest = Math.min(closest, distPointToSegment(t.x, t.z, a[0], -a[1], b[0], -b[1]).dist);
    }
  }
  assert(closest >= road.width_m / 2 + 20 - 0.1, `forest tree ${closest.toFixed(2)} m from the road centre`);
  await rejects(b => { b.forest.margin.road = 31; }, /forest\.margin\.road/);
});

test('map-world: validator rejects bad keys, ops, shapes and ids', async () => {
  const cases = [
    [bp => { bp.bogus = 1; }, /blueprint\.bogus/],
    [bp => { bp.terrain[0] = { op: 'volcano' }; }, /terrain\[0\]\.op/],
    [bp => { bp.terrain[4].poly = [[0, 0], [1, 1]]; }, /terrain\[4\]\.poly/],
    [bp => { bp.roads[0].xy = [[0, 0]]; }, /roads\[0\]\.xy/],
    [bp => { bp.spawn.x = NaN; }, /spawn\.x/],
    [bp => { bp.roads.push({ ...bp.roads[0] }); }, /roads\[1\]\.id/],
    [bp => { bp.rivers.push({ ...bp.rivers[0] }); }, /rivers\[2\]\.id/],
    [bp => { bp.places.push({ ...bp.places[0] }); }, /places\[3\]\.id/],
    [bp => { bp.meta.extraFlag = true; }, /meta\.extraFlag/],
    [bp => { bp.houses.list[0][0] = 'castle'; }, /houses\.list\[0\]\[0\]/],
    [bp => { bp.trees[0].species = 'bamboo'; }, /trees\[0\]\.species/],
    [bp => { bp.sets.items[0] = { type: 'gate', x: 'bad', y: 0 }; }, /sets\.items\[0\]\.x/],
    [bp => { bp.terrain.push({ op: 'basin', poly: [[-5, 160], [40, 160], [40, 200], [-5, 200]], depth: 3, shore: 8, bank: 5 }); }, /Basin touches grid border/],
  ];
  for (const [mutate, pattern] of cases) await rejects(mutate, pattern);
});

test('map-world: roads under water are rejected with the road id and position (A2)', async () => {
  await rejects(bp => { bp.roads.push({ id: 'causeway', kind: 'trail', width: 2, xy: [[110, 262], [210, 262]] }); }, /Road "causeway" at \(\d+\.\d, 262\.0\) runs through lake water/);
});

test('map-world: river ends are checked for every kind of ending (A3)', async () => {
  await rejects(bp => { bp.rivers[0].xy[3] = [152, 200]; }, /rivers\[0\]\.into.*creek.*inside a basin/);
  await rejects(bp => { bp.rivers[1].xy[2] = [300, 150]; }, /rivers\[1\]\.into.*rill.*grid edge/);
  await rejects(bp => { bp.rivers[1].into = 'sea'; }, /rivers\[1\]\.into: expected basin or edge/);
  // An edge river may end beyond the grid; any other river point may not.
  const beyond = fixture();
  beyond.rivers[1].xy[2] = [330, 150];
  validateBlueprint(beyond);
  await rejects(bp => { bp.rivers[0].xy[0] = [160, -5]; }, /rivers\[0\]\.xy\[0\].*outside the grid/);
});

test('map-world: anything placed outside the grid is rejected with its key path (A4)', async () => {
  const cases = [
    [bp => { bp.houses.list[0][1] = 330; }, /houses\.list\[0\]: position lies outside the grid/],
    [bp => { bp.trees[0].y = -1; }, /trees\[0\]: position/],
    [bp => { bp.roads[0].xy[0] = [-2, 120]; }, /roads\[0\]\.xy\[0\]: position/],
    [bp => { bp.places[0].x = 400; }, /places\[0\]: position/],
    [bp => { bp.spawn.y = 321; }, /spawn: position/],
    [bp => { bp.landuse[1].rect = [300, 330, 140, 180]; }, /landuse\[1\]\.rect: position/],
    [bp => { bp.landuse[2].poly[0] = [250, -3]; }, /landuse\[2\]\.poly\[0\]: position/],
    [bp => { bp.works.piers[0].xy_m[1] = [120, 330]; }, /works\.piers\[0\]\.xy_m\[1\]: position/],
    [bp => { bp.works.moorings[0].x = -10; }, /works\.moorings\[0\]: position/],
    [bp => { bp.sets.items[0].x = 999; }, /sets\.items\[0\]: position/],
    [bp => { bp.sets.walls[0].xy_m[0] = [-1, 57]; }, /sets\.walls\[0\]\.xy_m\[0\]: position/],
    [bp => { bp.grid.walk = [-10, 310, 10, 310]; }, /grid\.walk: walk box must lie inside the grid/],
  ];
  for (const [mutate, pattern] of cases) await rejects(mutate, pattern);
});

test('map-world: bad meta content is reported with its key, not a raw TypeError (A6)', async () => {
  await rejects(bp => { bp.meta.overlook = null; }, /meta\.overlook: expected plain object/);
  await rejects(bp => { bp.meta.wisps = 'x'; }, /meta\.wisps: expected array/);
  await rejects(bp => { bp.meta.fires = [3]; }, /meta\.fires\[0\]: expected plain object/);
  await rejects(bp => { bp.meta.wisps[0].radius_m = -5; }, /meta\.wisps: rejected by the game \(Invalid wisp radius_m\)/);
  await rejects(bp => { bp.meta.overlook = { east: 1 }; }, /meta\.overlook: rejected by the game/);
});

test('map-world: hand-set shrubs (W2c-42) move into the game frame, and a value that is not a number is rejected, not turned into one', async () => {
  const bp = fixture();
  bp.meta.fields = { shrubs: true, shrubs_at: [{ x: 100, y: 124 }] };
  const meta = JSON.parse((await mapWorld(bp)).files.get('meta.json'));
  assert.deepEqual(meta.fields.shrubs_at, [{ x: 100 - OFFSET.x, y: 124 - OFFSET.y }]);
  // A null or a string used to become a number in the move into the game frame, and pass the game's check.
  for (const bad of [{ x: null, y: 2 }, { x: 1, y: '2' }, null]) {
    await rejects(b => { b.meta.fields = { shrubs: true, shrubs_at: [bad] }; }, /meta\.fields/);
  }
});

test('map-world: house sites are rejected by index for roads, rivers, paddies, lakes and uneven ground (A7)', async () => {
  await rejects(bp => { bp.houses.list[0] = ['koya', 100, 124.5, 180]; }, /houses\.list\[0\].*overlaps road "lane"/);
  await rejects(bp => { bp.houses.list[0] = ['koya', 158, 60, 0]; }, /houses\.list\[0\].*channel of river "creek"/);
  await rejects(bp => { bp.houses.list[0] = ['koya', 55, 92.5, 0]; }, /houses\.list\[0\].*paddy plot landuse\[0\]/);
  await rejects(bp => { bp.houses.list[0] = ['koya', 110, 228, 0]; }, /houses\.list\[0\].*lake water/);
  // Clear of the channel but on a deep creek's bank cells, which the pad may not regrade.
  await rejects(bp => { Object.assign(bp.rivers[0], { depth: 1.2, bank: 4 }); bp.houses.list[0] = ['koya', 166, 60, 0]; }, /House #0 \(koya\).*uneven ground: 0\.\d\d m.*river cells/);
  await rejects(bp => { bp.houses.list[1] = ['koya', 100, 136, 0]; }, /overlap/);
});

test('map-world: local paths in written files fail the build (A8)', async () => {
  await rejects(bp => { bp.places[0].name = '/Users/someone/notes'; }, /meta\.json contains a string that looks like a local path at \$\.places\[0\]\.name/);
  await rejects(bp => { bp.places[0].name = 'C:\\work\\map'; }, /local path/);
  const files = new Map([['a.json', Buffer.from(JSON.stringify({ ok: ['fine', { src: 'file:///tmp/x' }] }))]]);
  assert.throws(() => scanForLocalPaths(files), /a\.json .* at \$\.ok\[1\]\.src/);
  scanForLocalPaths(fx.files);
});

test('map-world: stale optional files are removed, nothing else is touched; no locale sorting (A9)', async () => {
  const dir = await tmpDir('map-world-stale-');
  try {
    await writeMapWorld(dir, fixture());
    await fs.writeFile(path.join(dir, 'notes.txt'), 'keep me');
    const bare = fixture();
    bare.houses = { list: [] };
    delete bare.meta.fires;
    delete bare.works;
    await writeMapWorld(dir, bare);
    const names = new Set(await fs.readdir(dir));
    for (const gone of ['houses.json', 'houses_f32.bin', 'houses_kit.glb', 'works.json']) assert(!names.has(gone), `${gone} left behind`);
    for (const kept of ['notes.txt', 'meta.json', 'roads.json', 'sets.json']) assert(names.has(kept), `${kept} missing`);
    assert(OPTIONAL_WORLD_FILES.every(n => !['meta.json', 'height_u16.bin', 'walk_u8.bin'].includes(n)));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  const libDir = path.join(ROOT, 'tools/lib');
  for (const name of (await fs.readdir(libDir)).filter(n => n.startsWith('map-'))) {
    assert(!/\.localeCompare\(/.test(await fs.readFile(path.join(libDir, name), 'utf8')), `${name} uses localeCompare`);
  }
});

test('map-world: paddy vocabulary and the water check reject bad plots (B)', async () => {
  await rejects(bp => { bp.landuse[0].bund = 0.8; }, /landuse\[0\]\.bund: bunds are now automatic/);
  await rejects(bp => { bp.landuse[0].rect = [40, 44, 60, 64]; delete bp.landuse[0].dikes; }, /landuse\[0\]: paddy plot keeps only 0 paddy cells/);
  await rejects(bp => { bp.landuse[0].level = 0.1; }, /landuse\[0\]\.level/);
  await rejects(bp => { bp.landuse[0].feather = 2; }, /landuse\[0\]\.feather/);
  await rejects(bp => { bp.landuse[1].dikes = []; }, /landuse\[1\]\.dikes/);
  await rejects(bp => { bp.roads.push({ id: 'field_track', kind: 'trail', width: 2, xy: [[30, 75], [80, 75]] }); }, /Paddy landuse\[0\] at \(\d+\.\d, \d+\.\d\) (is covered by a road|does not hold water)/);
});

test('map-world: river width must be a number, [start, end] or one per point (C)', async () => {
  await rejects(bp => { bp.rivers[0].width = [2.5, 3, 3.5]; }, /rivers\[0\]\.width: expected a number, \[start, end\] or one width per point \(4\), got 3 values/);
  await rejects(bp => { bp.rivers[1].width = [2, 2, 2, 2]; }, /rivers\[1\]\.width/);
  await rejects(bp => { bp.rivers[0].width = [2.5, 3, -1, 4]; }, /rivers\[0\]\.width\[2\]/);
});

test('map-world: horses and soldiers are checked lightly (D)', async () => {
  await rejects(bp => { bp.horses.trains[0].road = 'nowhere'; }, /horses\.trains\[0\]\.road: unknown road id/);
  await rejects(bp => { bp.horses.riders = {}; }, /horses\.riders: expected array/);
  await rejects(bp => { bp.horses = []; }, /horses: expected plain object/);
  await rejects(bp => { bp.horses.standing[0].x = 'a'; }, /horses\.standing\[0\]\.x/);
  await rejects(bp => { bp.horses.standing[0] = { x: 150, y: 262 }; }, /horses\.standing\[0\]: \(150, 262\) is not on walkable land \(in water\)/);
  await rejects(bp => { bp.soldiers[0].x = 5; }, /soldiers\[0\]: \(5, 160\) is not on walkable land \(outside the walk box\)/);
  await rejects(bp => { bp.soldiers = { x: 1 }; }, /soldiers: expected array/);
});

test('map-world: feather and apron ranges are validated (E)', async () => {
  await rejects(bp => { bp.landuse[1].feather = 16; }, /landuse\[1\]\.feather/);
  await rejects(bp => { bp.houses.apron.radius = 11; }, /houses\.apron\.radius/);
  await rejects(bp => { bp.houses.apron.class = 'paddy'; }, /houses\.apron\.class/);
});

test('map-world: houses.forms is an optional boolean (W2c-34)', async () => {
  for (const forms of [true, false]) { const bp = fixture(); bp.houses.forms = forms; validateBlueprint(bp); }
  await rejects(bp => { bp.houses.forms = 'yes'; }, /houses\.forms: expected boolean/);
  await rejects(bp => { bp.houses.forms = 1; }, /houses\.forms: expected boolean/);
  await rejects(bp => { bp.houses.forms = null; }, /houses\.forms: expected boolean/);
  await rejects(bp => { bp.houses.form = true; }, /houses\.form: unknown key/);
});

test('map-world: walk check counts set colliders and links through gates without roads', async () => {
  const closedRing = [[188, 168], [202, 168], [202, 182], [188, 182], [188, 168]];
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: closedRing });
    bp.places.push({ id: 'stockade', name: '砦', x: 195, y: 175, reach: true });
  }, /Unreachable place/);
  // A place just inside the palisade must not snap to an open lattice node outside the wall.
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: closedRing });
    bp.places.push({ id: 'edge_inside', name: '柵内', x: 195, y: 169, reach: true });
  }, /Unreachable place/);

  // Same ring with a 3 m gap and a gate in the gap (no road through it): reachable.
  const gated = fixture();
  gated.sets.walls.push({
    type: 'palisade',
    xy_m: [[196.5, 168], [202, 168], [202, 182], [188, 182], [188, 168], [193.5, 168]],
  });
  gated.sets.items.push({ type: 'gate', x: 195, y: 168, yaw: 180, width: 3 });
  gated.places.push({ id: 'stockade', name: '砦', x: 195, y: 175, reach: true });
  const out = await mapWorld(gated);
  assert.equal(out.report.walkDistances.stockade?.reachable, true);
  assert(out.report.sets.colliders.circles > fx.report.sets.colliders.circles);
  assert(out.report.sets.colliders.boxes > 0);
});

test('map-world: set pieces must stay off road centrelines, out of water/rivers and outside houses', async () => {
  // Road centreline clearance (rule 2).
  await rejects(bp => {
    bp.sets.items.push({ type: 'tent', style: 'ridge', x: 190, y: 120, yaw: 0 });
  }, /Set piece blocks road "lane" near \(-?\d+\.\d, -?\d+\.\d\): sets\.items\[2\] \(tent\)/);
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: [[190, 114], [190, 126]] });
  }, /Set piece blocks road "lane" near \(-?\d+\.\d, -?\d+\.\d\): sets\.walls\[1\] \(palisade\)/);
  // A gate keeps its posts beside the road, so a road through a gate passes.
  const roadGate = fixture();
  roadGate.sets.items.push({ type: 'gate', x: 190, y: 120, yaw: 90, width: 4 });
  await mapWorld(roadGate);

  // Land and house clearance (rule 3).
  await rejects(bp => {
    bp.sets.items.push({ type: 'banner', x: 160, y: 262 });
  }, /Set piece sets\.items\[2\] \(banner\) at \(160\.0, 262\.0\) stands in water/);
  await rejects(bp => {
    bp.sets.items.push({ type: 'bales', x: 160, y: 50 });
  }, /Set piece sets\.items\[2\] \(bales\) at \(160\.0, 50\.0\) stands in a river channel/);
  await rejects(bp => {
    bp.sets.items.push({ type: 'bales', x: 100, y: 135 });
  }, /Set piece sets\.items\[2\] \(bales\) at \(100\.0, 135\.0\) is inside house #0 \(koya\)/);
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: [[154, 50], [166, 50]] });
  }, /Set piece sets\.walls\[1\] \(palisade\).*stands in a river channel/);
  await rejects(bp => {
    bp.sets.items.push({ type: 'steps', xy_m: [[150, 220], [150, 250]], width: 2 });
  }, /Set piece sets\.items\[2\] \(steps\).*stands in water/);

  // Maps without sets still report zero colliders.
  const bare = fixture();
  delete bare.sets;
  const bareOut = await mapWorld(bare);
  assert.deepEqual(bareOut.report.sets.colliders, { circles: 0, boxes: 0 });
});

// Openings in a palisade ring round (195, 175) on the fixture, whose walk lattice has 2 m steps on even coordinates.
// The south side runs along y = 168 from the west end round the ring to the east end; [west, east] is the opening.
const ringOpenSouth = (west, east) => [[east, 168], [202, 168], [202, 182], [188, 182], [188, 168], [west, 168]];
const STOCKADE = { id: 'stockade', name: '砦', x: 195, y: 175, reach: true };
async function walkWith(edit) {
  const bp = fixture();
  edit(bp);
  return (await mapWorld(bp)).report.walkDistances;
}

test('map-world: gaps between wall ends are linked wherever the lattice lines fall (1, 8)', async () => {
  // A walker (0.25 m) fits through each of these; on the lattice alone they pass or fail with their position.
  for (const [w, cx] of [[2.0, 194.75], [2.0, 195], [2.0, 195.25], [2.4, 195]]) {
    const walk = await walkWith(bp => {
      bp.sets.walls.push({ type: 'palisade', xy_m: ringOpenSouth(cx - w / 2, cx + w / 2) });
      bp.places.push(STOCKADE);
    });
    assert.equal(walk.stockade?.reachable, true, `opening ${w} m at x = ${cx}`);
  }
  // Wider than 8 m the gap rule stays out and the lattice walks through on its own.
  const wide = await walkWith(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: ringOpenSouth(190.5, 199.5) });
    bp.places.push(STOCKADE);
  });
  assert.equal(wide.stockade?.reachable, true);
  // A ring whose ends meet has no gap; the message says why a narrow passage may be missed (8).
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: [[188, 168], [202, 168], [202, 182], [188, 182], [188, 168]] });
    bp.places.push(STOCKADE);
  }, /Unreachable place "stockade" \(砦\) at \(195, 175\): no walkable path from spawn; the search walks a lattice of 2 m, so a passage narrower than that is only found where a road, a gate, a torii or a gap between wall ends leads through it/);
});

test('map-world: a gate in a gap is linked by the gate rule alone, the gap rule leaves it (1)', async () => {
  // 2.5 m gate in a 2.5 m opening: unreachable on the lattice, reachable only through the gate link.
  const gate = await walkWith(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: ringOpenSouth(193.75, 196.25) });
    bp.sets.items.push({ type: 'gate', x: 195, y: 168, yaw: 0, width: 2.5 });
    bp.places.push(STOCKADE);
  });
  assert.equal(gate.stockade?.reachable, true);
  // The same opening with a 6 m gate turned across it (posts in the passage line, 6.3 m apart): only the second axis
  // (along the posts) is free, so the tool does not depend on which way the author turned the gate.
  const turned = await walkWith(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: ringOpenSouth(193.75, 196.25) });
    bp.sets.items.push({ type: 'gate', x: 195, y: 168, yaw: 90, width: 6 });
    bp.places.push(STOCKADE);
  });
  assert.equal(turned.stockade?.reachable, true);
  // A gate set into the wall 2 m west of a 2.4 m gap (within gap / 2 + 1) has the wall running through it. The gap is
  // left to that gate, which is shut, so the place stays unreachable: the gap rule does not stand in for a gate.
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: ringOpenSouth(193.8, 196.2) });
    bp.sets.items.push({ type: 'gate', x: 193, y: 168, yaw: 0, width: 2.5 });
    bp.places.push(STOCKADE);
  }, /Unreachable place "stockade"/);
});

test('map-world: a gate link tries shorter free stretches and never opens a shut gate (2)', async () => {
  const gateRing = bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: ringOpenSouth(193.75, 196.25) });
    bp.sets.items.push({ type: 'gate', x: 195, y: 168, yaw: 0, width: 2.5 });
    bp.places.push(STOCKADE);
  };
  // A banner 1.5 m in front of the gate: one walks round it.
  const banner = await walkWith(bp => { gateRing(bp); bp.sets.items.push({ type: 'banner', x: 195, y: 166.5 }); });
  assert.equal(banner.stockade?.reachable, true);
  // Two banners just inside, 1 m apart: the 1 m stretch ends where no node is reached by a clear step, the 2 m one does.
  const flanked = await walkWith(bp => {
    gateRing(bp);
    bp.sets.items.push({ type: 'banner', x: 194.5, y: 169.5 }, { type: 'banner', x: 195.5, y: 169.5 });
  });
  assert.equal(flanked.stockade?.reachable, true);
  // A wall straight behind the gate across the whole ring shuts it.
  await rejects(bp => {
    gateRing(bp);
    bp.sets.walls.push({ type: 'palisade', xy_m: [[188, 170], [202, 170]] });
  }, /Unreachable place "stockade"/);
});

test('map-world: the walk check snaps, steps and pads against set colliders as the walker does', async () => {
  // Ring shifted 0.5 m off the lattice lines: nodes and step midpoints all miss the wall, only the segment test sees it.
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: [[188.5, 168.5], [202.5, 168.5], [202.5, 182.5], [188.5, 182.5], [188.5, 168.5]] });
    bp.places.push({ id: 'shifted', name: '柵内', x: 195.5, y: 175.5, reach: true });
  }, /Unreachable place "shifted"/);
  // A place 0.45 m inside a wall whose nearest node lies outside: the snap must not step through the wall.
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: [[188, 168.5], [202, 168.5], [202, 182], [188, 182], [188, 168.5]] });
    bp.places.push({ id: 'snap', name: '柵際', x: 195, y: 168.95, reach: true });
  }, /Unreachable place "snap"/);
  // A thin box collider (a shed's back wall, 0.2 m) closing a U of palisade half way between lattice rows.
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: [[187, 168.5], [187, 182], [203, 182], [203, 168.5]] });
    bp.sets.items.push({ type: 'shed', x: 195, y: 169.94, yaw: 0, size: [16, 3], wall: 'back' });
    bp.places.push({ id: 'shed_yard', name: '小屋裏', x: 195, y: 176, reach: true });
  }, /Unreachable place "shed_yard"/);
  // A spawn 0.3 m from a banner pole (0.1 m) is inside the walker's 0.25 m, and across a 4 m index cell from it.
  await rejects(bp => {
    bp.spawn = { x: 64, y: 142, yaw: 90 };
    bp.sets.items.push({ type: 'banner', x: 63.7, y: 142 });
  }, /Spawn at \(64, 142\) is not walkable \(blocked=set piece sets\.items\[2\] \(banner\)\)/);
});

test('map-world: set pieces are checked over their footprint, steps along their line (3, 4)', async () => {
  // A 12 x 8 tent whose centre is on land but whose south half reaches into the lake (shore near y = 231).
  await rejects(bp => {
    bp.sets.items.push({ type: 'tent', style: 'ridge', x: 120, y: 228, yaw: 0, size: [12, 8] });
  }, /Set piece sets\.items\[2\] \(tent\) at \(-?\d+\.\d, 23\d\.\d\) stands in water/);
  // The same tent 6 m north of the house at (100, 135): its south edge cuts the house.
  await rejects(bp => {
    bp.sets.items.push({ type: 'tent', style: 'ridge', x: 100, y: 141, yaw: 0, size: [12, 8] });
  }, /Set piece sets\.items\[2\] \(tent\) at \(100\.0, 137\.0\) is inside house #0 \(koya\)/);
  // A 16 x 7 shed turned north-south, centre 0.8 m past the grown house: the whole house lies inside its footprint.
  await rejects(bp => {
    bp.sets.items.push({ type: 'shed', x: 100, y: 139, yaw: 90, size: [16, 7] });
  }, /Set piece sets\.items\[2\] \(shed\) at \(100\.0, 135\.0\) is inside house #0 \(koya\)/);
  // A palisade running east through the house at (100, 135) (5 x 5.4 m, grown by 0.5 m to x 97..103).
  await rejects(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: [[90.5, 135], [110.5, 135]] });
  }, /Set piece sets\.walls\[1\] \(palisade\) at \(97\.5, 135\.0\) is inside house #0 \(koya\)/);
  // Steps across the creek (x about 160) with both ends on dry land.
  await rejects(bp => {
    bp.sets.items.push({ type: 'steps', xy_m: [[152, 50], [168, 50]], width: 2 });
  }, /Set piece sets\.items\[2\] \(steps\) at \(1[56]\d\.0, 50\.0\) stands in a river channel/);
});

test('map-world: errors name the piece that really blocks, and opening links have their walked length (5, 6, 7)', async () => {
  // A long shed with a post on the road and a banner beside it whose centre is nearer the blocked point.
  await rejects(bp => {
    bp.sets.items.push({ type: 'shed', x: 190, y: 121.3, yaw: 0, size: [16, 3] }, { type: 'banner', x: 183, y: 124 });
  }, /Set piece blocks road "lane" near \(-?\d+\.\d, -?\d+\.\d\): sets\.items\[2\] \(shed\)$/);
  // A spawn or a place standing in a set piece or a house says so.
  await rejects(bp => {
    bp.spawn = { x: 60, y: 140, yaw: 90 };
    bp.sets.items.push({ type: 'cart', x: 60, y: 140 });
  }, /Spawn at \(60, 140\) is not walkable \(blocked=set piece sets\.items\[2\] \(cart\)\)/);
  await rejects(bp => {
    bp.sets.items.push({ type: 'cart', x: 60, y: 140 });
    bp.places.push({ id: 'cart', name: '荷車', x: 60, y: 140, reach: true });
  }, /Unreachable place "cart" \(荷車\) at \(60, 140\): target blocked \(set piece sets\.items\[2\] \(cart\)\)/);
  await rejects(bp => {
    bp.places.push({ id: 'indoors', name: '屋内', x: 100, y: 135, reach: true });
  }, /Unreachable place "indoors" \(屋内\) at \(100, 135\): target blocked \(house #0 \(koya\)\)/);
  // Through the 2.5 m gate the walk runs node (194, 166) -> end (195, 166) -> end (195, 170) -> node (194, 170).
  const walk = await walkWith(bp => {
    bp.sets.walls.push({ type: 'palisade', xy_m: ringOpenSouth(193.75, 196.25) });
    bp.sets.items.push({ type: 'gate', x: 195, y: 168, yaw: 0, width: 2.5 });
    bp.places.push({ id: 'gate_out', name: '門前', x: 194, y: 166, reach: true }, { id: 'gate_in', name: '門内', x: 194, y: 170, reach: true });
  });
  const link = Math.hypot(195 - 194, 0) + (170 - 166) + Math.hypot(194 - 195, 0);
  const through = walk.gate_in.distanceM - walk.gate_out.distanceM;
  assert(Math.abs(through - link) <= 0.11, `gate link walked ${through.toFixed(2)} m, expected ${link} m`);
});

const worldFiles = (await fs.readdir(WORLDS_DIR)).filter(n => n.endsWith('.mjs')).sort();
const mapWorlds = [];
for (const name of worldFiles) {
  const mod = await import(pathToFileURL(path.join(WORLDS_DIR, name)).href);
  if (mod.MAP) mapWorlds.push([name.replace(/\.mjs$/, ''), mod.MAP]);
}

// Builds are deterministic, so tests that need a built blueprint share one build per map.
const builtWorlds = new Map();
async function builtWorld(id, bp) {
  if (!builtWorlds.has(id)) builtWorlds.set(id, await mapWorld(bp));
  return builtWorlds.get(id);
}

test('map-world: every blueprint in tools/worlds validates, builds and passes the hard checks', async () => {
  assert(mapWorlds.length >= 1, 'no map blueprints found');
  for (const [id, bp] of mapWorlds) {
    validateBlueprint(bp);
    const out = await builtWorld(id, bp);
    assert.equal(out.report.id, bp.id, `${id} report id`);
  }
});

test('Suwa: horses stand abreast with their halters at the camp rail (WW20.4)', async () => {
  const { MAP } = await import('../tools/worlds/suwa.mjs');
  const { data, terrain } = await decode((await builtWorld(MAP.id, MAP)).files);
  const rail = prepareWorks(data.works, terrain).fences.find(f => f.id === 'hitch_rail');
  assert(rail?.rails.length, 'missing hitching rail');
  for (const { a, b } of rail.rails) {
    const ground = terrain.heightAt((a.x + b.x) / 2, (a.z + b.z) / 2);
    assert((a.y + b.y) / 2 > ground, 'rail buried between posts');
  }
  const first = rail.posts[0], last = rail.posts.at(-1);
  const along = (x, z) => distPointToSegment(x, z, first.x, first.z, last.x, last.z);
  const { horses } = prepareHorses({ data, terrain, search: '' });
  const row = horses.filter(h => h.kind === 'standing' && along(h.x, h.z).dist < 2);
  assert(row.length >= 3, 'too few horses at the rail');
  const ties = row.map(h => {
    assert.equal(h.pose, 'stand');
    const chinZ = HORSE_RIG.pivots.halterChin[2] * h.scale;
    const chin = along(h.x + Math.sin(h.yaw) * chinZ, h.z + Math.cos(h.yaw) * chinZ);
    assert(chin.dist < 0.5 && along(h.x, h.z).dist > 1, `${h.id} must face the rail without straddling it`);
    return chin.t * Math.hypot(last.x - first.x, last.z - first.z);
  }).sort((a, b) => a - b);
  for (let i = 1; i < ties.length; i++) assert(ties[i] - ties[i - 1] > 1.5, 'horses crowd the same tie point');
});

// The generator has its own "stands on walkable land" check; the game decides again with its own rule when it
// loads the map. Asking the game's rule here keeps the two from drifting apart: nothing a blueprint places may
// be dropped, moved onto no road or thinned at load time.
test('map-world: the game keeps every horse and soldier a blueprint places (D)', async () => {
  const cases = [['fixture', fixture(), fx.files]];
  for (const [id, bp] of mapWorlds) cases.push([id, bp, (await builtWorld(id, bp)).files]);
  let checked = 0;
  for (const [id, bp, files] of cases) {
    const { data, terrain } = await decode(files);
    if (bp.horses) {
      const { counts } = prepareHorses({ data, terrain, search: '' });
      assert.equal(counts.standingDropped, 0, `${id}: a standing horse is off walkable land`);
      assert.equal(counts.standing, (bp.horses.standing || []).length, `${id}: standing horses`);
      assert.equal(counts.switchedOff, 0, `${id}: a train or rider group has no usable road`);
      assert.equal(counts.trimmed, 0, `${id}: a road is too short for its groups`);
      const moving = [...(bp.horses.trains || []), ...(bp.horses.riders || [])];
      if (moving.length) assert(counts.trains + counts.riders > 0, `${id}: no horse on the road`);
      checked++;
    }
    if (bp.soldiers) {
      const { dropped, counts } = prepareSoldiers({ data, terrain, search: '' });
      assert.equal(dropped, 0, `${id}: a soldier is off walkable land or on top of another`);
      assert.equal(counts.total, bp.soldiers.reduce((n, s) => n + (s.count ?? 1), 0), `${id}: soldiers`);
      checked++;
    }
  }
  assert(checked >= 2, 'no blueprint with horses or soldiers was checked');

  // Control: the game's rule really reads the terrain. In the middle of the fixture's lake both are dropped.
  const lake = { x: 160 - OFFSET.x, y: 262 - OFFSET.y };
  const wet = structuredClone(fxData.meta);
  wet.horses.standing[0] = { ...wet.horses.standing[0], ...lake };
  wet.soldiers[0] = { ...wet.soldiers[0], ...lake, count: 1 };
  const wetData = { ...fxData, meta: wet };
  assert.equal(prepareHorses({ data: wetData, terrain: fxTerrain, search: '' }).counts.standingDropped, 1);
  assert.equal(prepareSoldiers({ data: wetData, terrain: fxTerrain, search: '' }).dropped, 1);
});

test('map-world: a 1.2 km by 1.9 km map at 2 m cells builds in a few seconds', async () => {
  const houses = Array.from({ length: 24 }, (_, i) => ['koya', 420 + (i % 6) * 16, 700 + Math.floor(i / 6) * 16, 180]);
  const bp = {
    id: 'big', seed: 3,
    grid: { west: 0, east: 1200, south: 0, north: 1900, cell: 2, minHeight: -10, maxHeight: 200, walk: [20, 1180, 20, 1880] },
    terrain: [
      { op: 'plane', height: 5, at: [600, 950], tilt: [0, -0.004] },
      { op: 'noise', amp: 0.5, wave: 60, octaves: 2 },
      { op: 'massif', poly: [[900, 0], [1200, 0], [1200, 1900], [950, 1900], [880, 900]], slope: 28, cap: 120, relief: { amp: 10, wave: 90 } },
      { op: 'basin', poly: [[200, 1300], [700, 1300], [700, 1750], [200, 1750]], depth: 5, shore: 20, bank: 10 },
    ],
    rivers: [{ id: 'r', xy: [[600, 20], [600, 600], [560, 1000], [520, 1400]], width: [3, 4, 5, 6], depth: 0.6, into: 'basin' }],
    roads: [{ id: 'k', kind: 'kaido', width: 4, xy: [[100, 650], [500, 650], [800, 660], [870, 700]] }],
    landuse: [{ class: 'paddy', rect: [150, 190, 400, 440] }, { class: 'soil', rect: [400, 520, 690, 770], feather: 6 }],
    forest: { regions: [{ where: 'massifs', density: 330, mix: { cedar: 0.5, pine: 0.5 }, height: [12, 22] }, { where: 'rest', density: 25, mix: { deciduous: 1 }, height: [10, 16] }] },
    houses: { list: houses },
    spawn: { x: 120, y: 650, yaw: 90 },
  };
  const t0 = performance.now();
  await mapWorld(bp);
  const ms = performance.now() - t0;
  assert(ms < 10000, `large map took ${ms.toFixed(0)} ms`);
});

test('map-world: CLI handles --help, rejects bad id/flags, and writes files + previews', async () => {
  const help = spawnSync(process.execPath, [CLI, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  const badId = spawnSync(process.execPath, [CLI, os.tmpdir(), '--map', 'no_such_world'], { encoding: 'utf8' });
  assert.notEqual(badId.status, 0);
  assert.match(badId.stderr, /Unknown map id/);
  const [id] = mapWorlds[0];
  const badFlag = spawnSync(process.execPath, [CLI, os.tmpdir(), '--map', id, '--nope', '1'], { encoding: 'utf8' });
  assert.notEqual(badFlag.status, 0);
  assert.match(badFlag.stderr, /Unknown flag/);
  const dir = await tmpDir('map-world-cli-');
  const outDir = path.join(dir, 'world'), prevDir = path.join(dir, 'preview');
  try {
    const run = spawnSync(process.execPath, [CLI, outDir, '--map', id, '--preview', prevDir], { encoding: 'utf8', env: { ...process.env, KZ_KIT_DIR: '' } });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).id, mapWorlds[0][1].id);
    for (const name of ['plan.png', 'height.png', 'overlook.png', 'report.json']) {
      assert((await fs.stat(path.join(prevDir, name))).size > 100, `preview file ${name} is empty`);
    }
    const ov = decodePNG(await fs.readFile(path.join(prevDir, 'overlook.png')));
    assert.equal(ov.width, 1600);
    assert.equal(ov.height, 900);
    const report = JSON.parse(await fs.readFile(path.join(prevDir, 'report.json'), 'utf8'));
    assert(Array.isArray(report.paddies));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('map-world: optional real house kit builds every blueprint with only game keys', { skip: !process.env.KZ_KIT_DIR && 'KZ_KIT_DIR未設定' }, async () => {
  const allowed = new Set(['index', 'node', 'house_type', 'bbox_min', 'bbox_max', 'triangles', 'wall', 'roof']);
  for (const bp of [fixture(), ...mapWorlds.map(([, b]) => b)]) {
    const real = await mapWorld(bp, { kits: process.env.KZ_KIT_DIR });
    const data = await loadKamakura(mapFetcher(real.files), '');
    assert.equal(data.houses.instances.length, bp.houses.list.length);
    for (const k of JSON.parse(real.files.get('houses.json')).kinds) {
      for (const key of Object.keys(k)) assert(allowed.has(key), `houses.json kind carries ${key}`);
    }
  }
});
