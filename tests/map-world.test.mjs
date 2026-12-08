import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mapWorld } from '../tools/make-map-world.mjs';
import { MAP as SUWA } from '../tools/worlds/suwa.mjs';
import { mapFetcher } from '../tools/lib/map-checks.mjs';
import { createCoords, polySignedDistance, distPointToSegment } from '../tools/lib/map-geometry.mjs';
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
import { parseGlb, readAccessor } from '../tools/lib/glb.mjs';
import { readPrivateHouses } from '../tools/lib/kamakura-house-validation.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI = path.join(ROOT, 'tools/make-map-world.mjs');

const suwaStart = performance.now();
const suwa = await mapWorld(SUWA);
const suwaBuildMs = performance.now() - suwaStart;
const suwaData = await loadKamakura(mapFetcher(suwa.files), '');
const suwaTerrain = createKamakuraTerrain(suwaData);
const suwaCoords = createCoords(SUWA.grid);

test('map-world: suwa builds under 25 s and repeat build is byte-identical', async () => {
  assert(suwaBuildMs < 25000, `suwa build took ${suwaBuildMs.toFixed(0)} ms`);
  const second = await mapWorld(SUWA);
  assert.deepEqual([...second.files.keys()], [...suwa.files.keys()]);
  for (const [name, bytes] of suwa.files) {
    assert(bytes.equals(second.files.get(name)), `file differs across builds: ${name}`);
  }
});

test('map-world: suwa decodes cleanly with game loader and passes house kit validation', async () => {
  const meta = JSON.parse(suwa.files.get('meta.json'));
  assert.equal(meta.title, '諏訪');
  assert.equal(meta.town_fill, undefined);
  assert.deepEqual(meta.paddy, { water: true });
  assert.deepEqual(meta.design_origin, { east_offset_m: suwaCoords.offsetX, north_offset_m: suwaCoords.offsetY });
  assert(suwaData.roads && suwaData.crossings && suwaData.rivers && suwaData.houses && suwaData.veg);
  assert(suwaData.surface && suwaData.ground && suwaData.works && suwaData.patches);
  assert.equal(suwaData.riverNotice, '');
  assert.equal(suwaData.vegNotice, '');
  assert.equal(suwaData.groundNotice, '');
  assert.equal(suwaData.houseNotice, undefined);
  assert.equal(suwaData.houses.instances.length, SUWA.houses.list.length);

  // Verify substitute kit GLB passes private house reader and procedural frame parser.
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'map-world-houses-'));
  try {
    for (const [name, b] of suwa.files) await fs.writeFile(path.join(dir, name), b);
    const read = await readPrivateHouses(dir, suwaData);
    assert.equal(read.bodies.size, suwaData.houses.kinds.size);
    const glb = parseGlb(suwa.files.get('houses_kit.glb'));
    for (const kind of suwaData.houses.kinds.values()) {
      const node = glb.json.nodes.find(n => n.name === kind.node);
      const mesh = glb.json.meshes[node.mesh];
      const surfaces = mesh.primitives.map(p => ({ positions: readAccessor(glb, p.attributes.POSITION).array }));
      const positions = surfaces.flatMap(s => [...s.positions]);
      const frame = houseFrame(kind, positions, 1, surfaces);
      assert(frame.top > frame.eave && frame.family !== null, `invalid house frame for ${kind.node}`);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('map-world: suwa lake is enclosed and <= 0 only inside basin or brook mouth', () => {
  const basinOp = SUWA.terrain.find(t => t.op === 'basin');
  const { width: w, height: h } = suwaCoords;
  const hMin = suwaData.meta.height.min_m, hSpan = suwaData.meta.height.max_m - hMin;
  let insideWater = 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = suwaCoords.cellX(i), y = suwaCoords.cellY(j);
      const elev = hMin + (suwaData.heights[j * w + i] / 65535) * hSpan;
      const sd = polySignedDistance(x, y, basinOp.poly);
      if (sd <= 0) {
        assert(i > 0 && i < w - 1 && j > 0 && j < h - 1, `basin touches border at (${x}, ${y})`);
        if (elev <= 0) insideWater++;
      } else if (elev <= 0) {
        // Only the brook mouth entering the lake near (-46, 173) may be <= 0 outside the basin polygon.
        assert(Math.hypot(x - (-46), y - 173) < 16, `unexpected cell <= 0 (${elev}) at (${x}, ${y})`);
      }
    }
  }
  assert(insideWater > 50000, 'lake should cover substantial area');
  assert(suwa.report.lakeAreaM2 > 200000);
});

test('map-world: suwa brook runs downhill, matches depth, has patch cells and valid ribbon', () => {
  const r = suwaData.rivers.rivers[0];
  assert.equal(r.id, 'brook');
  assert.equal(r.enters_sea, true);
  for (let i = 0; i < r.xy_m.length; i++) {
    assert(Math.abs(r.water_elev_m[i] - (r.bed_m[i] + r.depth_m[i])) < 1e-6);
    if (i > 0) assert(r.water_elev_m[i] <= r.water_elev_m[i - 1] + 1e-9, `brook rose at ${i}`);
  }
  const prep = prepareRivers(suwaData.rivers);
  assert.equal(prep.ribbons.reduce((s, x) => s + x.excludedSegments, 0), 0);
  assert(suwaData.meta.patches && suwaData.meta.patches.subdivisions === 4);
  assert(suwaData.meta.patches.total_cells > 500);
  assert.equal(suwaData.meta.patches.paths_file, undefined, 'river patch must not emit a road path');
  let matched = 0;
  for (let i = 0; i < r.xy_m.length; i++) {
    const [gx, gn] = r.xy_m[i];
    if (Math.abs((r.water_elev_m[i] - suwaTerrain.heightAt(gx, -gn)) - r.depth_m[i]) <= 0.15) matched++;
  }
  assert(matched / r.xy_m.length >= 0.98);
});

test('map-world: both suwa bridges are found by bridgeSites and all reach places are walkable', () => {
  const sites = bridgeSites(suwaData, suwaTerrain);
  assert.equal(sites.length, 2);
  const roads = new Set(sites.map(s => s.road));
  assert(roads.has('kaido') && roads.has('bridge_lane'));
  for (const s of sites) assert(s.span >= 6 && s.span <= 30, `bridge span ${s.span}`);
  const walked = withBridgeDecks(suwaTerrain, sites);
  for (const s of sites) assert(walked.walkable(s.x, s.z), `bridge deck not walkable on ${s.road}`);
  for (const pl of SUWA.places.filter(p => p.reach)) {
    const rec = suwa.report.walkDistances[pl.id];
    assert(rec && rec.reachable && rec.distanceM > 0, `place ${pl.id} not reachable`);
  }
});

test('map-world: houses and trees respect margins, species/tiers are legal and clumped', () => {
  const housesJson = JSON.parse(suwa.files.get('houses.json'));
  for (const k of housesJson.kinds) {
    if (k.house_type.startsWith('koya') || k.house_type === 'machiya') {
      assert.equal(k.roof?.key, 'thatch', `expected thatch roof for ${k.house_type}`);
    }
  }
  // Verify house yaw convention: local +z maps to compass bearing (sin(yaw), -cos(yaw)) in (east, south).
  for (let i = 0; i < SUWA.houses.list.length; i++) {
    const yawDeg = SUWA.houses.list[i][3];
    const m = suwaData.houses.instances[i].matrix;
    const rad = yawDeg * Math.PI / 180;
    assert(Math.abs(m[8] - Math.sin(rad)) < 1e-5, `house ${i} front east mismatch`);
    assert(Math.abs(m[10] - (-Math.cos(rad))) < 1e-5, `house ${i} front south mismatch`);
  }
  const boxes = suwaData.houses.instances.map(p => houseBox(suwaData.houses.kinds.get(p.kind), p.matrix));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) assert(!townBoxesOverlap(boxes[i], boxes[j], 0));
  }

  // Vegetation checks.
  const vegInfo = JSON.parse(suwa.files.get('veg.json'));
  const vegBuf = suwa.files.get('veg_f32.bin');
  assert.deepEqual(vegInfo.fields, VEG_FIELDS);
  const veg = decodeVeg(vegInfo, vegBuf.buffer.slice(vegBuf.byteOffset, vegBuf.byteOffset + vegBuf.byteLength), vegInfo.count);
  assert(veg.length > 10000);
  const allowedSpecies = new Set([0, 1, 2, 3, 6]);
  for (const t of veg) {
    assert(allowedSpecies.has(t.sourceSpecies), `illegal species ${t.sourceSpecies}`);
    assert.equal(t.tier, 0);
  }
  const prepared = prepareVeg(veg, suwaTerrain, {
    boxes,
    paths: kamakuraPaths(suwaData),
    spawn: { x: suwaData.meta.spawn.x, z: -suwaData.meta.spawn.y },
  });
  assert.equal(prepared.excluded.water, 0);
  assert.equal(prepared.excluded.house, 0);
  assert.equal(prepared.excluded.path, 0);
  assert.equal(prepared.excluded.spawn, 0);

  // Verify every authored single tree is kept (including sacred tree at (30, 147)).
  for (const authored of SUWA.trees) {
    const gx = suwaCoords.toGameEast(authored.x), gz = suwaCoords.toGameZ(authored.y);
    assert(veg.some(t => Math.hypot(t.x - gx, t.z - gz) < 0.05 && Math.abs(t.height - authored.height) < 0.05),
      `missing authored tree at (${authored.x}, ${authored.y})`);
  }

  // Verify scattered trees respect house/road margins (skipping authored single trees).
  const roadList = Object.values(suwaData.roads);
  const margin = SUWA.forest.margin;
  for (const t of veg.slice(SUWA.trees.length)) {
    for (const b of boxes) {
      assert(!houseIntersects(b, t, t, margin.house - 0.05), 'forest tree inside house margin');
    }
    for (const road of roadList) {
      for (let i = 1; i < road.xyz_m.length; i++) {
        const a = road.xyz_m[i - 1], b = road.xyz_m[i];
        const d = distPointToSegment(t.x, t.z, a[0], -a[1], b[0], -b[1]).dist;
        assert(d >= road.width_m / 2 + margin.road - 0.1, `forest tree within road margin (${d.toFixed(2)})`);
      }
    }
  }

  // Verify spatial species clumping (same-species nearby rate exceeds salt-and-pepper ~0.31).
  const sample = veg.slice(SUWA.trees.length, SUWA.trees.length + 2500);
  const cell = 14, bins = new Map();
  let same = 0, pairs = 0;
  for (const t of sample) {
    const cx = Math.floor(t.x / cell), cz = Math.floor(t.z / cell);
    for (let j = cz - 1; j <= cz + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
      for (const o of bins.get(`${i},${j}`) || []) {
        if (Math.hypot(t.x - o.x, t.z - o.z) < 12) { pairs++; if (t.sourceSpecies === o.sourceSpecies) same++; }
      }
    }
    const k = `${cx},${cz}`; if (!bins.has(k)) bins.set(k, []); bins.get(k).push(t);
  }
  assert(pairs > 200 && same / pairs > 0.5, `expected clumped species, got ${(same / pairs).toFixed(3)}`);
});

test('map-world: coordinates in works, sets, places, overlook are shifted by grid centre', () => {
  const { offsetX, offsetY } = suwaCoords;
  const meta = JSON.parse(suwa.files.get('meta.json'));
  const works = JSON.parse(suwa.files.get('works.json'));
  const sets = JSON.parse(suwa.files.get('sets.json'));

  assert.equal(meta.overlook.east, SUWA.meta.overlook.east - offsetX);
  assert.equal(meta.overlook.north, SUWA.meta.overlook.north - offsetY);
  for (let i = 0; i < SUWA.places.length; i++) {
    assert.equal(meta.places[i].x, SUWA.places[i].x - offsetX);
    assert.equal(meta.places[i].y, SUWA.places[i].y - offsetY);
    assert.equal(meta.places[i].reach, undefined);
  }
  assert.deepEqual(works.piers[0].xy_m[0], [SUWA.works.piers[0].xy_m[0][0] - offsetX, SUWA.works.piers[0].xy_m[0][1] - offsetY]);
  assert.equal(works.moorings[0].x, SUWA.works.moorings[0].x - offsetX);
  assert.equal(works.moorings[0].y, SUWA.works.moorings[0].y - offsetY);
  assert.deepEqual(works.fences[0].xy_m[0], [SUWA.works.fences[0].xy_m[0][0] - offsetX, SUWA.works.fences[0].xy_m[0][1] - offsetY]);

  assert.equal(sets.schema, 'kz-sets/0.1');
  assert.deepEqual(meta.sets, { file: 'sets.json' });
  const gate = sets.items.find(it => it.type === 'gate');
  assert.equal(gate.x, 28 - offsetX);
  assert.equal(gate.y, 77 - offsetY);
  assert.equal(gate.width, 5);
  const shed = sets.items.find(it => it.type === 'shed' && it.roof === 'board');
  assert.deepEqual(shed.size, [10, 4]);
  const steps = sets.items.find(it => it.type === 'steps');
  assert.deepEqual(steps.xy_m, [[10 - offsetX, 128 - offsetY], [27 - offsetX, 138 - offsetY]]);
  assert.deepEqual(sets.walls[0].xy_m[0], [8 - offsetX, 81 - offsetY]);
});

test('map-world: strict blueprint validation rejects bad keys, ops, shapes, ids and hard-check violations', async () => {
  const clone = () => structuredClone(SUWA);
  const cases = [
    [bp => { bp.bogus = 1; }, /blueprint\.bogus/],
    [bp => { bp.terrain[0] = { op: 'volcano' }; }, /terrain\[0\]\.op/],
    [bp => { bp.terrain[3].poly = [[0, 0], [1, 1]]; }, /terrain\[3\]\.poly/],
    [bp => { bp.roads[0].xy = [[0, 0]]; }, /roads\[0\]\.xy/],
    [bp => { bp.spawn.x = NaN; }, /spawn\.x/],
    [bp => { bp.roads.push({ ...bp.roads[0] }); }, /roads\[6\]\.id/],
    [bp => { bp.rivers.push({ ...bp.rivers[0] }); }, /rivers\[1\]\.id/],
    [bp => { bp.places.push({ ...bp.places[0] }); }, /places\[6\]\.id/],
    [bp => { bp.meta.extraFlag = true; }, /meta\.extraFlag/],
    [bp => { bp.houses.list[0][0] = 'castle'; }, /houses\.list\[0\]\[0\]/],
    [bp => { bp.trees[0].species = 'bamboo'; }, /trees\[0\]\.species/],
    [bp => { bp.sets.items[0] = { type: 'gate', x: 'bad', y: 0 }; }, /sets\.items\[0\]\.x/],
  ];
  for (const [mutate, pattern] of cases) {
    const bp = clone();
    mutate(bp);
    await assert.rejects(() => mapWorld(bp), pattern);
  }
  // Hard check failures on a fast tiny map.
  const tiny = makeInlineTinyBlueprint();
  const houseOnRoad = structuredClone(tiny);
  houseOnRoad.houses.list[0] = ['koya', 85, 110, 0]; // right on road y=110, away from creek
  await assert.rejects(() => mapWorld(houseOnRoad), /overlaps road/);

  const houseInRiver = structuredClone(tiny);
  houseInRiver.houses.list[0] = ['koya', 120, 80, 0]; // inside creek channel x=120
  await assert.rejects(() => mapWorld(houseInRiver), /river channel/);

  const overlappingHouses = structuredClone(tiny);
  overlappingHouses.houses.list[1] = ['koya', 95, 130, 0];
  overlappingHouses.houses.list[2] = ['koya', 96, 130, 0];
  await assert.rejects(() => mapWorld(overlappingHouses), /overlap/);

  const treeOnRoad = structuredClone(tiny);
  treeOnRoad.trees = [{ species: 'maple', x: 100, y: 110, height: 14, crown: 5 }];
  await assert.rejects(() => mapWorld(treeOnRoad), /collides with road/);

  const borderBasin = structuredClone(tiny);
  borderBasin.terrain.push({ op: 'basin', poly: [[-5, 160], [40, 160], [40, 200], [-5, 200]], depth: 3, shore: 8, bank: 5 });
  await assert.rejects(() => mapWorld(borderBasin), /Basin touches grid border/);
});

function makeInlineTinyBlueprint() {
  return {
    id: 'tiny-test',
    title: '小里',
    seed: 99,
    grid: { west: 0, east: 240, south: 0, north: 240, cell: 2, minHeight: -8, maxHeight: 60, walk: [20, 220, 20, 220] },
    terrain: [
      { op: 'plane', height: 4.5, at: [120, 120], tilt: [0, -0.015] },
      { op: 'noise', amp: 0.3, wave: 30, octaves: 2 },
      { op: 'mound', at: [185, 65], radius: [30, 26], height: 12, shape: 'cos' },
      { op: 'basin', poly: [[65, 165], [165, 165], [165, 215], [65, 215]], depth: 4, shore: 12, bank: 8 },
    ],
    rivers: [
      { id: 'creek', name: '細流', xy: [[120, 30], [120, 95], [118, 145], [115, 175]], width: 3.5, depth: 0.5, bank: 3, into: 'basin' },
    ],
    roads: [
      { id: 'lane', name: '里道', kind: 'kaido', width: 3.5, xy: [[45, 110], [95, 110], [145, 110], [195, 110]] },
    ],
    landuse: [
      { class: 'paddy', rect: [58, 80, 74, 92], level: 'auto', bund: 0.8 },
    ],
    forest: {
      regions: [{ where: 'rest', density: 80, mix: { deciduous: 0.5, cedar: 0.3, maple: 0.2 }, height: [10, 16] }],
      clearings: [[120, 110, 45]],
    },
    trees: [{ species: 'maple', x: 170, y: 145, height: 15, crown: 5 }],
    houses: {
      roofs: { koya: 'thatch' },
      list: [
        ['koya', 95, 130, 180],
        ['machiya', 148, 130, 180],
        ['kura', 148, 90, 0],
      ],
    },
    works: {
      schema: 'kz-works/0.1',
      piers: [{ id: 'tiny_pier', xy_m: [[115, 162], [115, 178]], width_m: 2, deck_m: 0.5 }],
      moorings: [{ x: 125, y: 185, yaw_deg: 90, kind: 'boat' }],
    },
    sets: {
      schema: 'kz-sets/0.1',
      items: [{ type: 'campfire', x: 85, y: 125 }],
      walls: [{ type: 'bamboo_fence', xy_m: [[56, 72], [82, 72]] }],
    },
    places: [
      { id: 'west_end', name: '西口', x: 55, y: 110, reach: true },
      { id: 'east_end', name: '東口', x: 185, y: 110, reach: true },
    ],
    spawn: { x: 60, y: 110, yaw: 90 },
    meta: {
      time: 'golden',
      overlook: { east: 120, north: 30, height: 35, bearing: 0, pitch: 22, fov: 45 },
      wisps: [{ x: 120, y: 180, radius_m: 25, height_m: 4, strength: 0.5 }],
      fires: [{ x: 95, y: 130, radius_m: 10, strength: 0.5 }],
    },
  };
}

test('map-world: generic inline 240x240 blueprint builds, bridges creek, shifts wisps/fires and omits empty houses', async () => {
  const bp = makeInlineTinyBlueprint();
  const out = await mapWorld(bp);
  const data = await loadKamakura(mapFetcher(out.files), '');
  const terrain = createKamakuraTerrain(data);
  assert.equal(out.report.bridges.length, 1);
  assert.equal(bridgeSites(data, terrain).length, 1);
  assert.equal(out.report.houses.total, 3);
  assert(out.report.trees.bySpecies.maple >= 1);
  assert(out.report.patchCells > 0);
  assert(out.report.walkDistances.east_end.reachable);
  assert.equal(data.meta.wisps[0].x, 0);
  assert.equal(data.meta.wisps[0].y, 60);
  assert.equal(data.meta.fires[0].x, -25);
  assert.equal(data.meta.fires[0].y, 10);

  // Empty houses list omits houses block completely.
  const noHouses = makeInlineTinyBlueprint();
  noHouses.houses = { list: [] };
  delete noHouses.meta.fires;
  const bare = await mapWorld(noHouses);
  assert.equal(bare.files.has('houses.json'), false);
  assert.equal(JSON.parse(bare.files.get('meta.json')).houses, undefined);
});

test('map-world: CLI handles --help, rejects bad id/flags, and writes files + previews', async () => {
  const help = spawnSync(process.execPath, [CLI, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);

  const badId = spawnSync(process.execPath, [CLI, os.tmpdir(), '--map', 'no_such_world'], { encoding: 'utf8' });
  assert.notEqual(badId.status, 0);
  assert.match(badId.stderr, /Unknown map id/);

  const badFlag = spawnSync(process.execPath, [CLI, os.tmpdir(), '--map', 'suwa', '--nope', '1'], { encoding: 'utf8' });
  assert.notEqual(badFlag.status, 0);
  assert.match(badFlag.stderr, /Unknown flag/);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'map-world-cli-'));
  const outDir = path.join(dir, 'world'), prevDir = path.join(dir, 'preview');
  try {
    const run = spawnSync(process.execPath, [CLI, outDir, '--map', 'suwa', '--preview', prevDir], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const parsed = JSON.parse(run.stdout);
    assert.equal(parsed.id, 'suwa');
    assert.equal(parsed.bridges.length, 2);
    for (const name of ['plan.png', 'height.png', 'overlook.png', 'report.json']) {
      const st = await fs.stat(path.join(prevDir, name));
      assert(st.size > 100, `preview file ${name} is empty`);
    }
    const ov = decodePNG(await fs.readFile(path.join(prevDir, 'overlook.png')));
    assert.equal(ov.width, 1600);
    assert.equal(ov.height, 900);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('map-world: optional real house kits load cleanly when KZ_KIT_DIR is set', { skip: !process.env.KZ_KIT_DIR && 'KZ_KIT_DIR未設定' }, async () => {
  const real = await mapWorld(SUWA, { kits: process.env.KZ_KIT_DIR });
  const data = await loadKamakura(mapFetcher(real.files), '');
  assert.equal(data.houses.instances.length, SUWA.houses.list.length);
  assert.equal(real.report.bridges.length, 2);
});
