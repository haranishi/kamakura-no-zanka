import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mapWorld, writeMapWorld } from '../tools/make-map-world.mjs';
import { mapFetcher } from '../tools/lib/map-checks.mjs';
import { validateBlueprint, MAX_BAMBOO_CLUMPS } from '../tools/lib/map-validate.mjs';
import { placeTrees } from '../tools/lib/map-placement.mjs';
import { createCoords, pointInPoly, polySignedDistance, distPointToSegment } from '../tools/lib/map-geometry.mjs';
const polyArea = pts => {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(a) * 0.5;
};
import { decodePNG } from '../tools/lib/png.mjs';
import { loadKamakura } from '../dist/valley/kamakura-data.js';
import { createKamakuraTerrain } from '../dist/valley/kamakura-terrain.js';
import { extractBamboo, prepareBamboo } from '../dist/valley/kamakura-bamboo.js';
import { fieldMapConfig } from '../dist/valley/kamakura-fields.js';
import { houseBox, houseIntersects } from '../dist/valley/kamakura-houses.js';

const GROVE_POLY = [[30, 165], [130, 165], [130, 255], [30, 255]]; // 100 m x 90 m = 0.9 ha gentle dry slope
const OFFSET = { x: 160, y: 160 };

function baseBlueprint() {
  return {
    id: 'plants_fixture',
    title: '竹と葦の試作',
    seed: 19,
    grid: { west: 0, east: 320, south: 0, north: 320, cell: 2, minHeight: -10, maxHeight: 80, walk: [10, 310, 10, 310] },
    terrain: [
      { op: 'plane', height: 5, at: [160, 160], tilt: [0.015, 0.01] },
      { op: 'noise', amp: 0.25, wave: 40, octaves: 2 },
      { op: 'basin', poly: [[175, 225], [295, 225], [295, 295], [175, 295]], depth: 3.5, shore: 12, bank: 8 },
    ],
    rivers: [
      { id: 'stream', name: '渓流', xy: [[160, 15], [160, 115], [170, 185], [200, 240]], width: [2.5, 3, 3.5, 4], depth: 0.5, bank: 3, into: 'basin' },
    ],
    roads: [
      { id: 'road', name: '里道', kind: 'kaido', width: 3.5, xy: [[25, 120], [110, 120], [160, 120], [230, 120], [295, 120]] },
    ],
    landuse: [
      { class: 'paddy', rect: [40, 80, 45, 85], level: 'auto' },
    ],
    forest: {
      regions: [
        { where: 'rest', density: 180, mix: { cedar: 0.5, deciduous: 0.5 }, height: [10, 17] },
      ],
      clearings: [[160, 120, 35]],
      margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
    },
    bamboo: [
      { where: GROVE_POLY, density: 420, height: [7, 14], radius: [0.9, 2.0] },
    ],
    trees: [{ species: 'maple', x: 240, y: 155, height: 13, crown: 4.5 }],
    houses: {
      roofs: { koya: 'thatch' },
      apron: { radius: 3, feather: 2, class: 'soil' },
      list: [['koya', 95, 138, 180], ['machiya', 220, 100, 0]],
    },
    sets: {
      schema: 'kz-sets/0.1',
      items: [{ type: 'campfire', x: 210, y: 150 }],
    },
    places: [
      { id: 'west', name: '西口', x: 40, y: 120, reach: true },
      { id: 'east', name: '東口', x: 280, y: 120, reach: true },
    ],
    spawn: { x: 55, y: 120, yaw: 90 },
    meta: {
      title: '竹と葦の試作',
      time: 'noon',
      overlook: { east: 120, north: 30, height: 48, bearing: 350, pitch: 22, fov: 48 },
    },
  };
}

test('map-plants: bamboo grove builds, respects polygons/ranges/margins, excludes forest trees, matches density and is byte-identical across runs', async () => {
  const bp = baseBlueprint();
  const a = await mapWorld(bp);
  const b = await mapWorld(bp);

  // Determinism: every written file is byte-identical across runs.
  assert.deepEqual([...a.files.keys()].sort(), [...b.files.keys()].sort());
  for (const [name, bytes] of a.files) {
    assert.equal(Buffer.compare(Buffer.from(bytes), Buffer.from(b.files.get(name))), 0, `file ${name} must be byte-identical`);
  }

  // Game loader + Part 1 extractBamboo & prepareBamboo read the exact count from report.trees.bySpecies.bamboo.
  const data = await loadKamakura(mapFetcher(a.files), '');
  const terrain = createKamakuraTerrain(data);
  const clumps = extractBamboo(data.veg);
  const prepared = prepareBamboo(data.veg, terrain);
  assert(a.report.trees.bySpecies.bamboo > 0, 'report records bamboo count');
  assert.equal(clumps.length, a.report.trees.bySpecies.bamboo);
  assert.equal(prepared.clumps.length, clumps.length);

  // Every species-5 row lies inside the grove polygon, has tier 0, requested height/radius, and respects margins.
  const grove = bp.bamboo[0];
  const margin = bp.forest.margin;
  for (const row of data.veg) {
    const bx = row.x + OFFSET.x, by = OFFSET.y - row.z;
    if (row.sourceSpecies === 5) {
      assert.equal(row.tier, 0, 'bamboo rows have tier 0');
      assert(pointInPoly(bx, by, grove.where), `bamboo (${bx.toFixed(1)}, ${by.toFixed(1)}) inside grove polygon`);
      assert(row.height >= grove.height[0] - 1e-4 && row.height <= grove.height[1] + 1e-4, `height ${row.height}`);
      assert(row.crown >= grove.radius[0] - 1e-4 && row.crown <= grove.radius[1] + 1e-4, `radius ${row.crown}`);
      assert(terrain.waterAt(row.x, row.z) <= 0, 'bamboo not in water');
      for (const road of bp.roads) {
        const halfW = road.width / 2;
        for (let i = 1; i < road.xy.length; i++) {
          const { dist } = distPointToSegment(bx, by, road.xy[i - 1][0], road.xy[i - 1][1], road.xy[i][0], road.xy[i][1]);
          assert(dist >= halfW + margin.road - 0.1, `bamboo clears road (${dist})`);
        }
      }
      for (const [, hx, hy] of bp.houses.list) {
        assert(Math.hypot(bx - hx, by - hy) >= margin.house, 'bamboo clears houses');
      }
    } else {
      assert(!pointInPoly(bx, by, grove.where), `non-bamboo tree species ${row.sourceSpecies} must not sit inside grove polygon`);
    }
  }

  // Count within +-25% of density * usableAreaHa (grove polygon here is completely clear dry slope = 0.9 ha).
  const expected = grove.density * (polyArea(grove.where) / 10000);
  const ratio = clumps.length / expected;
  assert(ratio >= 0.75 && ratio <= 1.25, `clump count ${clumps.length} vs expected ${expected.toFixed(1)} (ratio ${ratio.toFixed(2)})`);

  // Default radius ([0.9, 1.8]) works when radius is omitted.
  const defaultRadBp = baseBlueprint();
  delete defaultRadBp.bamboo[0].radius;
  const defRes = await mapWorld(defaultRadBp);
  const defData = await loadKamakura(mapFetcher(defRes.files), '');
  const defClumps = extractBamboo(defData.veg);
  assert(defClumps.length > 0);
  for (const c of defClumps) assert(c.radius >= 0.9 - 1e-4 && c.radius <= 1.8 + 1e-4, `default radius ${c.radius}`);

  // Blueprint without bamboo omits stats.bySpecies.bamboo entirely.
  const plainBp = baseBlueprint();
  delete plainBp.bamboo;
  const plainRes = await mapWorld(plainBp);
  assert.equal('bamboo' in plainRes.report.trees.bySpecies, false);

  // Grove spanning road, river, house, set piece and lake shore still respects every exclusion margin.
  const crossBp = baseBlueprint();
  crossBp.forest.clearings = [];
  crossBp.bamboo = [{ where: [[85, 110], [235, 110], [235, 250], [85, 250]], density: 500, height: [6, 12], radius: [0.8, 1.5] }];
  crossBp.trees = []; // no authored trees inside the enlarged test grove
  const crossRes = await mapWorld(crossBp);
  const crossData = await loadKamakura(mapFetcher(crossRes.files), '');
  const crossTerrain = createKamakuraTerrain(crossData);
  const crossClumps = extractBamboo(crossData.veg);
  assert(crossClumps.length > 100, `cross-margin grove placed ${crossClumps.length} clumps`);
  const m = crossBp.forest.margin;
  for (const c of crossClumps) {
    const bx = c.x + OFFSET.x, by = OFFSET.y - c.z;
    assert(crossTerrain.waterAt(c.x, c.z) <= 0, 'clears water');
    for (const road of crossBp.roads) {
      for (let i = 1; i < road.xy.length; i++) {
        const { dist } = distPointToSegment(bx, by, road.xy[i - 1][0], road.xy[i - 1][1], road.xy[i][0], road.xy[i][1]);
        assert(dist >= road.width / 2 + m.road - 0.1, `clears road (${dist})`);
      }
    }
    assert(crossTerrain.riverDistanceAt(c.x, c.z) >= m.river - 0.1, `clears river bank (${crossTerrain.riverDistanceAt(c.x, c.z)})`);
    for (const [, hx, hy] of crossBp.houses.list) {
      assert(Math.hypot(bx - hx, by - hy) >= m.house, 'clears house');
    }
    for (const it of crossBp.sets.items) {
      assert(Math.hypot(bx - it.x, by - it.y) >= m.set, 'clears set item');
    }
  }
});

test('map-plants: validateBlueprint rejects bad bamboo shapes with key paths and authored trees inside a grove', () => {
  const reject = (mutate, pattern) => {
    const bp = baseBlueprint();
    mutate(bp);
    assert.throws(() => validateBlueprint(bp), pattern);
  };

  reject(bp => { bp.bamboo = {}; }, /bamboo: expected array/);
  reject(bp => { bp.bamboo = [null]; }, /bamboo\[0\]: expected plain object/);
  reject(bp => { bp.bamboo[0].extra = 1; }, /bamboo\[0\]\.extra/);
  reject(bp => { bp.bamboo[0].where = [[30, 165], [130, 165]]; }, /bamboo\[0\]\.where/);
  reject(bp => { bp.bamboo[0].where = [[-10, 165], [130, 165], [130, 255]]; }, /bamboo\[0\]\.where/);
  reject(bp => { bp.bamboo[0].density = 0; }, /bamboo\[0\]\.density/);
  reject(bp => { bp.bamboo[0].density = -5; }, /bamboo\[0\]\.density/);
  reject(bp => { bp.bamboo[0].density = 901; }, /bamboo\[0\]\.density/);
  reject(bp => { bp.bamboo[0].density = 'dense'; }, /bamboo\[0\]\.density/);
  reject(bp => { bp.bamboo[0].height = [3.5, 10]; }, /bamboo\[0\]\.height/);
  reject(bp => { bp.bamboo[0].height = [8, 19]; }, /bamboo\[0\]\.height/);
  reject(bp => { bp.bamboo[0].height = [14, 8]; }, /bamboo\[0\]\.height/);
  reject(bp => { bp.bamboo[0].radius = [0.5, 1.5]; }, /bamboo\[0\]\.radius/);
  reject(bp => { bp.bamboo[0].radius = [1.0, 3.2]; }, /bamboo\[0\]\.radius/);
  reject(bp => { bp.bamboo[0].radius = [2.2, 1.1]; }, /bamboo\[0\]\.radius/);

  // Authored tree inside a bamboo grove polygon is rejected with its tree index.
  reject(bp => { bp.trees.push({ species: 'cedar', x: 80, y: 210, height: 15, crown: 3 }); }, /trees\[1\].*bamboo\[0\]/);
});

test('map-plants: meta.fields supports reeds and shrubs flags and rejects invalid shapes', async () => {
  const reedsBp = baseBlueprint();
  reedsBp.meta.fields = { reeds: true };
  const reedsOut = await mapWorld(reedsBp);
  const reedsData = await loadKamakura(mapFetcher(reedsOut.files), '');
  assert.deepEqual(fieldMapConfig(reedsData.meta), { density: 1, reeds: true, shrubs: false });

  const shrubsBp = baseBlueprint();
  shrubsBp.meta.fields = { shrubs: true, density: 0.5 };
  const shrubsOut = await mapWorld(shrubsBp);
  const shrubsData = await loadKamakura(mapFetcher(shrubsOut.files), '');
  assert.deepEqual(fieldMapConfig(shrubsData.meta), { density: 0.5, reeds: false, shrubs: true });

  for (const badFields of [{}, { reeds: 'yes' }, { shrubs: 1 }, { reeds: true, extra: true }]) {
    const bp = baseBlueprint();
    bp.meta.fields = badFields;
    await assert.rejects(() => mapWorld(bp), /meta\.fields/);
  }
});

test('map-plants: 2D and 3D map previews render bamboo groves without crashing and show pale yellow-green bamboo dots', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'kz-map-plants-'));
  const worldDir = path.join(tmp, 'world');
  const prevDir = path.join(tmp, 'preview');
  try {
    const bp = baseBlueprint();
    await writeMapWorld(worldDir, bp, { preview: prevDir });
    for (const name of ['plan.png', 'height.png', 'overlook.png', 'report.json']) {
      const st = await fs.stat(path.join(prevDir, name));
      assert(st.size > 100, `${name} should be non-empty`);
    }
    // Check plan.png contains bamboo yellow-green pixels (around [168, 212, 78]).
    const plan = decodePNG(await fs.readFile(path.join(prevDir, 'plan.png')));
    let bambooPlanPx = 0;
    for (let i = 0; i < plan.data.length; i += 4) {
      const r = plan.data[i], g = plan.data[i + 1], b = plan.data[i + 2];
      if (Math.abs(r - 168) <= 8 && Math.abs(g - 212) <= 8 && Math.abs(b - 78) <= 8) bambooPlanPx++;
    }
    assert(bambooPlanPx > 50, `plan.png should display bamboo dots (got ${bambooPlanPx} px)`);

    // Check overlook.png decodes cleanly with non-empty image dimensions.
    const overlook = decodePNG(await fs.readFile(path.join(prevDir, 'overlook.png')));
    assert(overlook.width >= 320 && overlook.height >= 180);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});


test('map-plants: validateBlueprint caps total estimated bamboo clumps across groves and bamboo:[] matches absent key', async () => {
  // Single grove exceeding MAX_BAMBOO_CLUMPS (area 500x400 m = 20 ha * 700 = 14,000 > 12,000).
  const bigBp = baseBlueprint();
  bigBp.grid = { west: 0, east: 600, south: 0, north: 600, cell: 4, minHeight: -10, maxHeight: 80, walk: [10, 590, 10, 590] };
  bigBp.bamboo = [{ where: [[20, 20], [520, 20], [520, 420], [20, 420]], density: 700, height: [7, 14] }];
  bigBp.trees = [];
  assert.throws(() => validateBlueprint(bigBp), new RegExp(`bamboo.*${MAX_BAMBOO_CLUMPS}`));

  // Multiple groves whose sum exceeds MAX_BAMBOO_CLUMPS (each 10 ha * 700 = 7,000, sum = 14,000 > 12,000).
  const multiBp = baseBlueprint();
  multiBp.grid = { west: 0, east: 600, south: 0, north: 600, cell: 4, minHeight: -10, maxHeight: 80, walk: [10, 590, 10, 590] };
  multiBp.bamboo = [
    { where: [[20, 20], [270, 20], [270, 420], [20, 420]], density: 700, height: [7, 14] },
    { where: [[300, 20], [550, 20], [550, 420], [300, 420]], density: 700, height: [7, 14] },
  ];
  multiBp.trees = [];
  assert.throws(() => validateBlueprint(multiBp), new RegExp(`bamboo.*${MAX_BAMBOO_CLUMPS}`));

  // Empty bamboo: [] behaves identically to an absent bamboo key (same bytes, no bySpecies.bamboo).
  const absentBp = baseBlueprint();
  delete absentBp.bamboo;
  const emptyBp = baseBlueprint();
  emptyBp.bamboo = [];
  const absentOut = await mapWorld(absentBp);
  const emptyOut = await mapWorld(emptyBp);
  assert.equal('bamboo' in emptyOut.report.trees.bySpecies, false, 'bamboo:[] omits bySpecies.bamboo');
  assert.deepEqual(emptyOut.report.trees, absentOut.report.trees);
  assert.deepEqual([...emptyOut.files.keys()].sort(), [...absentOut.files.keys()].sort());
  for (const [name, bytes] of absentOut.files) {
    assert.equal(Buffer.compare(Buffer.from(bytes), Buffer.from(emptyOut.files.get(name))), 0, `bamboo:[] file ${name} matches absent`);
  }
});

test('map-plants: bamboo placement rules (surface filter, basin/height/slope eligibility, house & river margins, spacing, attempt slope, isolated RNG, forest grove exclusions)', async () => {
  const cleanBp = () => ({
    id: 'bamboo_rules_fix',
    seed: 23,
    grid: { west: 0, east: 240, south: 0, north: 240, cell: 2, minHeight: -10, maxHeight: 80, walk: [10, 230, 10, 230] },
    terrain: [{ op: 'plane', height: 6 }],
    landuse: [{ class: 'grass', rect: [0, 240, 0, 240] }],
    spawn: { x: 20, y: 20, yaw: 0 },
    bamboo: [{ where: [[40, 40], [160, 40], [160, 160], [40, 160]], density: 600, height: [7, 14], radius: [1.0, 1.8] }],
  });

  // 1) Cell-level surface filter: soil, paddy, sand and mud each place zero bamboo clumps.
  for (const cls of ['soil', 'paddy', 'sand', 'mud']) {
    const bp = cleanBp();
    bp.landuse = [
      { class: 'grass', rect: [0, 240, 0, 240] },
      cls === 'paddy'
        ? { class: 'paddy', rect: [36, 164, 36, 164], level: 'auto' }
        : { class: cls, rect: [36, 164, 36, 164] },
    ];
    const res = await mapWorld(bp);
    assert.equal(res.report.trees.bySpecies.bamboo, 0, `surface class "${cls}" must exclude all bamboo clumps`);
  }

  // 2) Cell-level basin, height <= 0 and slope > 42 eligibility:
  //    Each grove is 80% ineligible (0.8 ha) + 20% eligible dry flat strip (0.2 ha) at density 150 -> ~30 clumps (never ~120+).
  //    (a) 80% basin
  {
    const bp = cleanBp();
    bp.terrain = [
      { op: 'plane', height: 6 },
      { op: 'basin', poly: [[60, 40], [160, 40], [160, 160], [60, 160]], depth: 4, shore: 2, bank: 0 },
    ];
    bp.bamboo = [{ where: [[40, 40], [160, 40], [160, 160], [40, 160]], density: 150, height: [7, 14] }];
    const res = await mapWorld(bp);
    const n = res.report.trees.bySpecies.bamboo;
    assert(n > 5 && n < 60, `80% basin grove must size target from 20% dry strip only (got ${n})`);
  }
  //    (b) 80% heights <= 0 (direct placeTrees with inBasin=0 and grass surface so only heights[k] <= 0 filters cells)
  {
    const bp = cleanBp();
    bp.bamboo = [{ where: [[40, 40], [160, 40], [160, 160], [40, 160]], density: 150, height: [7, 14] }];
    const coords = createCoords(bp.grid);
    const n = coords.width * coords.height;
    const heights = new Float32Array(n);
    for (let j = 0; j < coords.height; j++) {
      for (let i = 0; i < coords.width; i++) heights[j * coords.width + i] = coords.cellX(i) < 64 ? 6 : -2;
    }
    const surface = new Uint8Array(n).fill(2); // grass everywhere
    const state = { heights, surface, slopes: new Float32Array(n), inBasin: new Uint8Array(n), inMassif: new Uint8Array(n), basins: [] };
    const noIdx = { near: () => null };
    const res = placeTrees(bp, coords, state, [], noIdx, noIdx);
    const count = res.stats.bySpecies.bamboo;
    assert(count > 5 && count < 65, `80% height<=0 grove must size target from 20% dry strip only (got ${count})`);
  }
  //    (c) 80% steep slope (> 55 deg) + 20% flat shelf
  {
    const bp = cleanBp();
    bp.grid.maxHeight = 400;
    bp.terrain = [
      { op: 'plane', height: 6, at: [60, 120], tilt: [1.5, 0] },
      { op: 'flat', rect: [0, 62, 0, 240], height: 6, blend: 1 },
    ];
    bp.bamboo = [{ where: [[40, 40], [160, 40], [160, 160], [40, 160]], density: 150, height: [7, 14] }];
    const res = await mapWorld(bp);
    const n = res.report.trees.bySpecies.bamboo;
    assert(n > 5 && n < 65, `80% steep slope grove must size target from flat strip only (got ${n})`);
  }

  // 3) House margin without a soil apron (apron radius 0, class grass) so only houseIdx.hits enforces margin.house.
  {
    const bp = cleanBp();
    bp.forest = { margin: { house: 6 } };
    bp.houses = { apron: { radius: 0, feather: 0, class: 'grass' }, list: [['machiya', 100, 100, 0]] };
    bp.bamboo = [{ where: [[60, 60], [140, 60], [140, 140], [60, 140]], density: 800, height: [7, 14], radius: [0.8, 1.2] }];
    const res = await mapWorld(bp);
    const data = await loadKamakura(mapFetcher(res.files), '');
    const boxes = data.houses.instances.map(p => houseBox(data.houses.kinds.get(p.kind), p.matrix));
    const clumps = extractBamboo(data.veg);
    assert(clumps.length > 100);
    for (const c of clumps) {
      for (const b of boxes) {
        assert(!houseIntersects(b, c, c, 6 - 0.05), `bamboo (${c.x.toFixed(1)}, ${c.z.toFixed(1)}) must clear house margin 6 m`);
      }
    }
  }

  // 4) River margin with bank: 0 and grass banks so only riverIndex enforces margin.river. The margin of 9.5 m ends in
  //    the middle of a 2 m cell (cell centres stand at odd metres): a cell whose centre is clear is eligible, and the
  //    clump is then thrown up to a metre from that centre, so the place itself has to be measured again.
  {
    const bp = cleanBp();
    bp.rivers = [{ id: 'canal', xy: [[100, 20], [100, 239]], width: 2, depth: 0.4, bank: 0, into: 'edge' }];
    bp.forest = { margin: { river: 9.5 } };
    bp.bamboo = [{ where: [[50, 50], [150, 50], [150, 150], [50, 150]], density: 800, height: [7, 14], radius: [0.8, 1.2] }];
    const res = await mapWorld(bp);
    const data = await loadKamakura(mapFetcher(res.files), '');
    const clumps = extractBamboo(data.veg);
    assert(clumps.length > 100);
    for (const c of clumps) {
      const bx = c.x + 120;
      assert(Math.abs(bx - 100) > 1 + 9.5 - 1e-9, `bamboo x=${bx.toFixed(2)} must clear river half-width + 9.5 m margin`);
    }
    assert(clumps.some(c => Math.abs(c.x + 120 - 100) < 11), 'clumps come up to the margin: the cells along it are used');
  }

  // 4b) A clearing is measured at the place itself too: a round clearing cuts through cells. The starting point stands
  //     in the grove here, and nothing is planted on it.
  {
    const bp = cleanBp();
    bp.spawn = { x: 100, y: 60, yaw: 0 };
    bp.forest = { clearings: [[100, 110, 20.5]] };
    const res = await mapWorld(bp);
    const data = await loadKamakura(mapFetcher(res.files), '');
    const clumps = extractBamboo(data.veg).map(c => ({ x: c.x + 120, y: 120 - c.z }));
    assert(clumps.length > 400);
    const fromClearing = clumps.map(c => Math.hypot(c.x - 100, c.y - 110));
    const fromSpawn = clumps.map(c => Math.hypot(c.x - 100, c.y - 60));
    assert(Math.min(...fromClearing) > 20.5 - 1e-9, `no clump in the clearing (nearest ${Math.min(...fromClearing).toFixed(2)} m from its middle)`);
    assert(Math.min(...fromSpawn) > 3.2 - 1e-9, `no clump on the starting point (nearest ${Math.min(...fromSpawn).toFixed(2)} m)`);
    assert(fromClearing.some(d => d < 21.5) && fromSpawn.some(d => d < 5.2), 'clumps come up to both edges');
  }

  // 4c) The margin from water is measured at the place too: 5.3 m from this lake ends two fifths into a cell.
  {
    const bp = cleanBp();
    const lake = [[90.5, 70.5], [130.5, 70.5], [130.5, 110.5], [90.5, 110.5]];
    bp.terrain = [{ op: 'plane', height: 6 }, { op: 'basin', poly: lake, depth: 4, shore: 2, bank: 0 }];
    bp.forest = { margin: { water: 5.3 } };
    const res = await mapWorld(bp);
    const data = await loadKamakura(mapFetcher(res.files), '');
    const fromLake = extractBamboo(data.veg).map(c => polySignedDistance(c.x + 120, 120 - c.z, lake));
    assert(fromLake.length > 400);
    assert(Math.min(...fromLake) > 5.3 - 1e-9, `no clump within the margin of the lake (nearest ${Math.min(...fromLake).toFixed(2)} m)`);
    assert(fromLake.some(d => d < 6.3), 'clumps come up to the margin');
  }

  // 4d) The 3.2 m kept free round the starting point end inside cells as well. Standing just off a corner of a cell, the
  //     starting point leaves the most ground where only the place itself tells (7 m2); eight small maps throw clumps at it.
  {
    let nearest = Infinity, close = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const bp = cleanBp();
      bp.seed = seed;
      bp.grid = { west: 0, east: 64, south: 0, north: 64, cell: 2, minHeight: -10, maxHeight: 80, walk: [4, 60, 4, 60] };
      bp.landuse = [{ class: 'grass', rect: [0, 64, 0, 64] }];
      bp.spawn = { x: 30.1, y: 30.1, yaw: 0 };
      bp.bamboo = [{ where: [[8, 8], [56, 8], [56, 56], [8, 56]], density: 900, height: [7, 14], radius: [0.6, 0.8] }];
      const res = await mapWorld(bp);
      const data = await loadKamakura(mapFetcher(res.files), '');
      for (const c of extractBamboo(data.veg)) {
        const d = Math.hypot(c.x + 32 - 30.1, 32 - c.z - 30.1);
        nearest = Math.min(nearest, d);
        if (d < 4.2) close++;
      }
    }
    assert(nearest > 3.2 - 1e-9, `no clump on the starting point (nearest ${nearest.toFixed(2)} m)`);
    assert(close >= 8, `clumps come up to the edge (${close} within a metre of it)`);
  }

  // 5) Spacing check (tooClose): every pair of placed bamboo clumps keeps >= max(0.72*(r1+r2), 1.6*meanR).
  {
    const bp = cleanBp();
    bp.bamboo = [{ where: [[60, 60], [130, 60], [130, 130], [60, 130]], density: 900, height: [7, 14], radius: [1.2, 1.8] }];
    const res = await mapWorld(bp);
    const data = await loadKamakura(mapFetcher(res.files), '');
    const clumps = extractBamboo(data.veg);
    assert(clumps.length > 150, `dense spacing grove placed ${clumps.length} clumps`);
    const minSpacing = 1.6 * 1.5;
    for (let i = 0; i < clumps.length; i++) {
      for (let j = i + 1; j < clumps.length; j++) {
        const a = clumps[i], b = clumps[j];
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        const need = Math.max(0.72 * (a.radius + b.radius), minSpacing);
        assert(d >= need - 1e-2, `clumps ${i}/${j} too close: ${d.toFixed(3)} < ${need.toFixed(3)}`);
      }
    }
  }

  // 6) Attempt-level slope limit (42 deg): sharp cliff ramp where border cells pass cell-centre slope <= 42 deg
  //    but sub-cell jitter crosses > 42 deg; every placed clump must still have bilinear slope <= 42 deg.
  {
    const bp = cleanBp();
    bp.terrain = [
      { op: 'plane', height: 4 },
      { op: 'flat', rect: [90, 210, 50, 210], height: 22, blend: 12 },
    ];
    bp.bamboo = [{ where: [[50, 50], [180, 50], [180, 180], [50, 180]], density: 900, height: [7, 14], radius: [0.6, 0.9] }];
    const res = await mapWorld(bp);
    const data = await loadKamakura(mapFetcher(res.files), '');
    const terrain = createKamakuraTerrain(data);
    const clumps = extractBamboo(data.veg);
    assert(clumps.length > 200);
    const e = bp.grid.cell;
    for (const c of clumps) {
      const dx = (terrain.heightAt(c.x + e, c.z) - terrain.heightAt(c.x - e, c.z)) / (2 * e);
      const dz = (terrain.heightAt(c.x, c.z + e) - terrain.heightAt(c.x, c.z - e)) / (2 * e);
      const deg = Math.atan(Math.hypot(dx, dz)) * 180 / Math.PI;
      assert(deg <= 42.2, `clump at (${c.x.toFixed(1)}, ${c.z.toFixed(1)}) exceeded 42 deg attempt slope limit (${deg.toFixed(2)} deg)`);
    }
  }

  // 7) Isolated RNG stream (bambooRng vs rng): adding a disjoint bamboo grove leaves every forest tree bit-identical.
  {
    const mk = withBamboo => ({
      id: 'rng_isolation',
      seed: 41,
      grid: { west: 0, east: 240, south: 0, north: 240, cell: 2, minHeight: -10, maxHeight: 80, walk: [10, 230, 10, 230] },
      terrain: [{ op: 'plane', height: 5 }],
      landuse: [{ class: 'grass', rect: [0, 240, 0, 240] }],
      forest: { regions: [{ where: [[20, 20], [110, 20], [110, 110], [20, 110]], density: 200, mix: { cedar: 0.5, deciduous: 0.5 }, height: [10, 16] }] },
      ...(withBamboo ? { bamboo: [{ where: [[130, 130], [220, 130], [220, 220], [130, 220]], density: 500, height: [7, 14] }] } : {}),
      spawn: { x: 15, y: 15, yaw: 0 },
    });
    const withoutB = await mapWorld(mk(false));
    const withB = await mapWorld(mk(true));
    const rowsA = (await loadKamakura(mapFetcher(withoutB.files), '')).veg;
    const rowsB = (await loadKamakura(mapFetcher(withB.files), '')).veg.filter(r => r.sourceSpecies !== 5);
    assert.equal(rowsB.length, rowsA.length, 'forest tree count unchanged by disjoint bamboo grove');
    for (let i = 0; i < rowsA.length; i++) {
      assert.equal(rowsB[i].x, rowsA[i].x);
      assert.equal(rowsB[i].z, rowsA[i].z);
      assert.equal(rowsB[i].height, rowsA[i].height);
      assert.equal(rowsB[i].sourceSpecies, rowsA[i].sourceSpecies);
    }
  }

  // 8) Forest cell-level grove exclusion: an 80%-overlapped forest region must size its tree target from the remaining 20% only.
  {
    const bp = {
      id: 'forest_cell_grove',
      seed: 55,
      grid: { west: 0, east: 240, south: 0, north: 240, cell: 2, minHeight: -10, maxHeight: 80, walk: [10, 230, 10, 230] },
      terrain: [{ op: 'plane', height: 5 }],
      landuse: [{ class: 'grass', rect: [0, 240, 0, 240] }],
      forest: { regions: [{ where: [[40, 40], [140, 40], [140, 140], [40, 140]], density: 150, mix: { cedar: 1 }, height: [10, 15] }] },
      bamboo: [{ where: [[40, 40], [120, 40], [120, 140], [40, 140]], density: 200, height: [7, 14] }],
      spawn: { x: 15, y: 15, yaw: 0 },
    };
    const res = await mapWorld(bp);
    // Remaining non-bamboo forest area = 20 m x 100 m = 0.2 ha -> target = 30 trees (without cell-level check it inflates to ~150).
    assert(res.report.trees.forest >= 15 && res.report.trees.forest <= 50,
      `forest count must match remaining 0.2 ha outside grove (got ${res.report.trees.forest})`);
  }

  // 9) Forest attempt-level grove exclusion: dense forest with 4 m cells around an off-grid diagonal bamboo polygon
  //    must place zero non-bamboo trees inside the grove even when border cell centres lie just outside.
  {
    const poly = [[80.2, 80.2], [159.8, 92.3], [147.6, 159.8], [88.4, 147.1]];
    const bp = {
      id: 'forest_attempt_grv',
      seed: 67,
      grid: { west: 0, east: 240, south: 0, north: 240, cell: 4, minHeight: -10, maxHeight: 80, walk: [10, 230, 10, 230] },
      terrain: [{ op: 'plane', height: 5 }],
      landuse: [{ class: 'grass', rect: [0, 240, 0, 240] }],
      forest: { regions: [{ where: 'rest', density: 900, mix: { cedar: 1 }, height: [10, 14] }] },
      bamboo: [{ where: poly, density: 200, height: [7, 14] }],
      spawn: { x: 15, y: 15, yaw: 0 },
    };
    const res = await mapWorld(bp);
    const data = await loadKamakura(mapFetcher(res.files), '');
    for (const row of data.veg) {
      if (row.sourceSpecies === 5) continue;
      const bx = row.x + 120, by = 120 - row.z;
      assert(!pointInPoly(bx, by, poly), `non-bamboo tree at (${bx.toFixed(2)}, ${by.toFixed(2)}) jittered inside grove polygon`);
    }
  }
});
