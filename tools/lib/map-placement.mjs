// Authored single trees and blue-noise spatially clumped forest scattering -> veg_f32.bin & veg.json.
import { VEG_FIELDS } from '../../dist/valley/kamakura-veg.js';
import { houseIntersects } from '../../dist/valley/kamakura-houses.js';
import {
  clamp, createRng, fbm, hash2, RAD2DEG, compareCodeUnits,
  prepareShape, shapeContains, polySignedDistance, distPointToSegment,
} from './map-geometry.mjs';
import { prepareClearing, SURFACE_CODE } from './map-landuse.mjs';
import { cutTracks, overlookEye } from './map-tracks.mjs';

export const SPECIES_CODE = Object.freeze({
  evergreen: 0,
  pine: 1,
  cedar: 2,
  deciduous: 3,
  maple: 6,
});
const CODE_TO_SPECIES = Object.freeze({
  0: 'evergreen', 1: 'pine', 2: 'cedar', 3: 'deciduous', 5: 'bamboo', 6: 'maple',
});
const BAMBOO_DEFAULT_RADIUS = Object.freeze([0.9, 1.8]);
const DEFAULT_MARGIN = Object.freeze({ road: 2.5, river: 2, house: 3, set: 3, water: 1.5 });
// Margins in use; the road and river spatial indexes are padded to these so lookups never miss a near segment.
export const forestMargins = blueprint => ({ ...DEFAULT_MARGIN, ...(blueprint.forest?.margin || {}) });

function buildSetObstacles(sets, margin) {
  const circles = [];
  const segs = [];
  for (const item of sets?.items || []) {
    if (item.type === 'steps') {
      const w = (typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 2) / 2 + margin;
      segs.push({ ax: item.xy_m[0][0], ay: item.xy_m[0][1], bx: item.xy_m[1][0], by: item.xy_m[1][1], r: w });
    } else {
      let r = margin;
      if (Array.isArray(item.size) && item.size.length === 2 && Number.isFinite(item.size[0]) && Number.isFinite(item.size[1])) {
        r = Math.hypot(item.size[0], item.size[1]) / 2 + margin;
      } else if (typeof item.radius === 'number' && Number.isFinite(item.radius)) {
        r = item.radius + margin;
      } else if (typeof item.width === 'number' && Number.isFinite(item.width)) {
        r = item.width / 2 + margin;
      }
      circles.push({ x: item.x, y: item.y, r });
    }
  }
  for (const wall of sets?.walls || []) {
    for (let i = 1; i < wall.xy_m.length; i++) {
      segs.push({ ax: wall.xy_m[i - 1][0], ay: wall.xy_m[i - 1][1], bx: wall.xy_m[i][0], by: wall.xy_m[i][1], r: margin });
    }
  }
  return { circles, segs };
}

function buildHouseBuckets(housePlacements, pad, cellSize = 32) {
  const buckets = new Map();
  for (const p of housePlacements || []) {
    const b = p.box;
    const r = Math.hypot(b.w, b.d) / 2 + pad;
    for (let ix = Math.floor((b.x - r) / cellSize); ix <= Math.floor((b.x + r) / cellSize); ix++) {
      for (let iz = Math.floor((b.z - r) / cellSize); iz <= Math.floor((b.z + r) / cellSize); iz++) {
        const key = `${ix},${iz}`;
        let list = buckets.get(key);
        if (!list) buckets.set(key, list = []);
        list.push(b);
      }
    }
  }
  return {
    hits(gx, gz, extra) {
      const list = buckets.get(`${Math.floor(gx / cellSize)},${Math.floor(gz / cellSize)}`);
      if (!list) return false;
      const pt = { x: gx, z: gz };
      for (const b of list) if (houseIntersects(b, pt, pt, extra)) return true;
      return false;
    },
  };
}

export function placeTrees(blueprint, coords, state, housePlacements, roadIndex, riverIndex) {
  const { width: w, height: h, cell, cellX, cellY } = coords;
  const { heights, surface, slopes, inBasin, inMassif, basins } = state;
  const margin = forestMargins(blueprint);
  const clearings = (blueprint.forest?.clearings || []).map(prepareClearing);
  const setObs = buildSetObstacles(blueprint.sets, margin.set);
  const houseIdx = buildHouseBuckets(housePlacements, Math.max(margin.house, 2));
  const seed = blueprint.seed | 0;
  const rng = createRng(seed ^ 0x51a7b3);

  const treeBinSize = 14;
  const treeBins = new Map();
  const vegRows = [];
  const registerTree = (x, y, r) => {
    const key = `${Math.floor(x / treeBinSize)},${Math.floor(y / treeBinSize)}`;
    let list = treeBins.get(key);
    if (!list) treeBins.set(key, list = []);
    list.push({ x, y, r });
  };
  const tooClose = (x, y, r, minExtra = 0) => {
    const bx = Math.floor(x / treeBinSize), by = Math.floor(y / treeBinSize);
    const span = minExtra > treeBinSize ? 2 : 1;
    for (let j = by - span; j <= by + span; j++) {
      for (let i = bx - span; i <= bx + span; i++) {
        const list = treeBins.get(`${i},${j}`);
        if (!list) continue;
        for (const o of list) {
          const minD = Math.max(0.72 * (r + o.r), minExtra);
          const dx = x - o.x, dy = y - o.y;
          if (dx * dx + dy * dy < minD * minD) return true;
        }
      }
    }
    return false;
  };
  const makeRow = (x, y, heightM, crownM, speciesCode) => {
    const gx = coords.toGameEast(x), gz = coords.toGameZ(y);
    const groundH = coords.sampleGrid(heights, x, y);
    const a = hash2(Math.round(x * 100), Math.round(y * 100), 17, seed);
    const b = hash2(Math.round(y * 100), Math.round(x * 100), 29, seed);
    const rank = hash2(Math.round(x * 10), Math.round(y * 10), 43, seed);
    const variant = Math.min(2, Math.floor(b * 3));
    const tint = (a * 2 - 1) * 0.55;
    return [gx, gz, groundH, a * Math.PI * 2, heightM, crownM, speciesCode, 0, variant, tint, b, 0, rank, 0, 0, 0];
  };

  // 1. Single authored trees: always kept unless colliding with a road or house (which fails the build).
  let authoredCount = 0;
  for (const [idx, t] of (blueprint.trees || []).entries()) {
    const gx = coords.toGameEast(t.x), gz = coords.toGameZ(t.y);
    const rNear = roadIndex.near(t.x, t.y);
    if (rNear && rNear.dist <= rNear.road.width / 2) {
      throw new Error(`Authored tree trees[${idx}] (${t.species}) at (${t.x}, ${t.y}) collides with road "${rNear.road.id}"`);
    }
    if (houseIdx.hits(gx, gz, 1.0)) {
      throw new Error(`Authored tree trees[${idx}] (${t.species}) at (${t.x}, ${t.y}) collides with a house`);
    }
    const groundH = coords.sampleGrid(heights, t.x, t.y);
    if (groundH <= 0) {
      throw new Error(`Authored tree trees[${idx}] (${t.species}) at (${t.x}, ${t.y}) stands in water (h=${groundH.toFixed(2)})`);
    }
    const row = makeRow(t.x, t.y, t.height, t.crown, SPECIES_CODE[t.species]);
    vegRows.push(row);
    registerTree(t.x, t.y, t.crown);
    authoredCount++;
  }

  // 2. Scatter forest regions in order with blue-noise inhibition and spatially clumped species.
  const nearWater = (x, y) => {
    if (coords.sampleGrid(heights, x, y) <= 0) return true;
    for (const b of basins) {
      if (x < b.shape.minX - margin.water || x > b.shape.maxX + margin.water ||
          y < b.shape.minY - margin.water || y > b.shape.maxY + margin.water) continue;
      if (polySignedDistance(x, y, b.op.poly) <= margin.water) return true;
    }
    return false;
  };
  const nearSet = (x, y) => {
    for (const c of setObs.circles) {
      const dx = x - c.x, dy = y - c.y;
      if (dx * dx + dy * dy <= c.r * c.r) return true;
    }
    for (const s of setObs.segs) {
      if (distPointToSegment(x, y, s.ax, s.ay, s.bx, s.by).dist <= s.r) return true;
    }
    return false;
  };
  const slopeAtPt = (x, y) => {
    const e = cell;
    const dx = (coords.sampleGrid(heights, x + e, y) - coords.sampleGrid(heights, x - e, y)) / (2 * e);
    const dy = (coords.sampleGrid(heights, x, y + e) - coords.sampleGrid(heights, x, y - e)) / (2 * e);
    return Math.atan(Math.hypot(dx, dy)) * RAD2DEG;
  };
  const spawnX = blueprint.spawn.x, spawnY = blueprint.spawn.y;

  const claimed = new Uint8Array(w * h);
  let forestCount = 0;

  // 1b. Bamboo groves (sourceSpecies 5): placed before forest regions using an isolated RNG stream
  // so blueprints without bamboo produce byte-identical forest placement.
  const bambooShapes = (blueprint.bamboo || []).map(g => prepareShape({ poly: g.where }));
  const inBambooGrove = (x, y) => {
    for (let b = 0; b < bambooShapes.length; b++) if (shapeContains(x, y, bambooShapes[b])) return true;
    return false;
  };
  if (bambooShapes.length) {
    const bambooRng = createRng(seed ^ 0x6b2a4d);
    for (let gIdx = 0; gIdx < blueprint.bamboo.length; gIdx++) {
      const grove = blueprint.bamboo[gIdx];
      const polyShape = bambooShapes[gIdx];
      const [hMin, hMax] = grove.height;
      const [rMin, rMax] = grove.radius || BAMBOO_DEFAULT_RADIUS;
      const meanR = (rMin + rMax) * 0.5;
      const minSpacing = 1.6 * meanR;
      const eligible = [];
      for (let j = 0; j < h; j++) {
        const y = cellY(j);
        if (y < polyShape.minY || y > polyShape.maxY) continue;
        for (let i = 0; i < w; i++) {
          const x = cellX(i);
          if (x < polyShape.minX || x > polyShape.maxX) continue;
          const k = j * w + i;
          if (inBasin[k] || heights[k] <= 0 || slopes[k] > 42) continue;
          const sc = surface[k];
          if (sc === SURFACE_CODE.soil || sc === SURFACE_CODE.paddy || sc === SURFACE_CODE.sand || sc === SURFACE_CODE.mud) continue;
          if (!shapeContains(x, y, polyShape)) continue;
          let cleared = false;
          for (const cl of clearings) if (shapeContains(x, y, cl)) { cleared = true; break; }
          if (cleared) continue;
          if (Math.hypot(x - spawnX, y - spawnY) <= 3.2) continue;
          if (nearWater(x, y)) continue;
          const rNear = roadIndex.near(x, y);
          if (rNear && rNear.dist <= rNear.road.width / 2 + margin.road) continue;
          const vNear = riverIndex.near(x, y);
          if (vNear && vNear.dist <= vNear.width / 2 + margin.river) continue;
          const gx = coords.toGameEast(x), gz = coords.toGameZ(y);
          if (houseIdx.hits(gx, gz, margin.house)) continue;
          if (nearSet(x, y)) continue;
          eligible.push(k);
        }
      }
      if (!eligible.length) continue;
      const areaHa = (eligible.length * cell * cell) / 10000;
      const target = Math.round(areaHa * grove.density);
      if (target <= 0) continue;
      const maxAttempts = Math.max(target * 18, 600);
      let placed = 0;
      for (let a = 0; a < maxAttempts && placed < target; a++) {
        const k = eligible[Math.floor(bambooRng() * eligible.length)];
        const i = k % w, j = (k - i) / w;
        const x = clamp(cellX(i) + (bambooRng() - 0.5) * cell, coords.west + 0.5, coords.east - 0.5);
        const y = clamp(cellY(j) + (bambooRng() - 0.5) * cell, coords.south + 0.5, coords.north - 0.5);
        if (!shapeContains(x, y, polyShape)) continue;
        let cleared = false;
        for (const cl of clearings) if (shapeContains(x, y, cl)) { cleared = true; break; }
        if (cleared) continue;
        if (Math.hypot(x - spawnX, y - spawnY) <= 3.2) continue;
        if (nearWater(x, y) || slopeAtPt(x, y) > 42) continue;
        const rNear = roadIndex.near(x, y);
        if (rNear && rNear.dist <= rNear.road.width / 2 + margin.road) continue;
        const vNear = riverIndex.near(x, y);
        if (vNear && vNear.dist <= vNear.width / 2 + margin.river) continue;
        const gx = coords.toGameEast(x), gz = coords.toGameZ(y);
        if (houseIdx.hits(gx, gz, margin.house)) continue;
        if (nearSet(x, y)) continue;
        const clumpH = hMin + (hMax - hMin) * bambooRng();
        const clumpR = rMin + (rMax - rMin) * bambooRng();
        if (tooClose(x, y, clumpR, minSpacing)) continue;
        const row = makeRow(x, y, clumpH, clumpR, 5);
        vegRows.push(row);
        registerTree(x, y, clumpR);
        placed++;
      }
    }
  }

  for (const [rIdx, region] of (blueprint.forest?.regions || []).entries()) {
    const polyShape = Array.isArray(region.where) ? prepareShape({ poly: region.where }) : null;
    const eligible = [];
    for (let j = 0; j < h; j++) {
      const y = cellY(j);
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (inBasin[k] || heights[k] <= 0 || slopes[k] > 42) continue;
        const sc = surface[k];
        if (sc === SURFACE_CODE.soil || sc === SURFACE_CODE.paddy || sc === SURFACE_CODE.sand || sc === SURFACE_CODE.mud) continue;
        const x = cellX(i);
        if (bambooShapes.length && inBambooGrove(x, y)) continue;
        let inRegion = false;
        if (region.where === 'massifs') inRegion = inMassif[k] === 1;
        else if (region.where === 'rest') inRegion = claimed[k] === 0;
        else if (polyShape) inRegion = shapeContains(x, y, polyShape);
        if (!inRegion) continue;
        claimed[k] = 1;
        let cleared = false;
        for (const cl of clearings) if (shapeContains(x, y, cl)) { cleared = true; break; }
        if (cleared) continue;
        eligible.push(k);
      }
    }
    if (!eligible.length || region.density <= 0) continue;

    const areaHa = (eligible.length * cell * cell) / 10000;
    const target = Math.round(areaHa * region.density);
    if (target <= 0) continue;
    const maxAttempts = Math.max(target * 10, 400);
    const [hMin, hMax] = region.height;
    const densitySpacing = region.density < 100 ? Math.min(14, 0.55 * Math.sqrt(10000 / Math.max(1, region.density))) : 0;
    const regionTrees = [];

    for (let a = 0; a < maxAttempts && regionTrees.length < target; a++) {
      const k = eligible[Math.floor(rng() * eligible.length)];
      const i = k % w, j = (k - i) / w;
      const x = clamp(cellX(i) + (rng() - 0.5) * cell, coords.west + 0.5, coords.east - 0.5);
      const y = clamp(cellY(j) + (rng() - 0.5) * cell, coords.south + 0.5, coords.north - 0.5);
      if (polyShape && !shapeContains(x, y, polyShape)) continue;
      if (bambooShapes.length && inBambooGrove(x, y)) continue;
      let cleared = false;
      for (const cl of clearings) if (shapeContains(x, y, cl)) { cleared = true; break; }
      if (cleared) continue;
      if (Math.hypot(x - spawnX, y - spawnY) <= 3.2) continue;
      if (nearWater(x, y) || slopeAtPt(x, y) > 42) continue;
      const rNear = roadIndex.near(x, y);
      if (rNear && rNear.dist <= rNear.road.width / 2 + margin.road) continue;
      const vNear = riverIndex.near(x, y);
      if (vNear && vNear.dist <= vNear.width / 2 + margin.river) continue;
      const gx = coords.toGameEast(x), gz = coords.toGameZ(y);
      if (houseIdx.hits(gx, gz, margin.house)) continue;
      if (nearSet(x, y)) continue;
      const treeH = hMin + (hMax - hMin) * rng();
      const crown = clamp(treeH * (0.14 + 0.05 * rng()), 1.4, 5.5);
      if (tooClose(x, y, crown, densitySpacing)) continue;
      const row = makeRow(x, y, treeH, crown, 3);
      regionTrees.push({ x, y, row });
      vegRows.push(row);
      registerTree(x, y, crown);
      forestCount++;
    }

    // Assign species in smooth low-frequency spatial clumps matching the blueprint mix weights.
    const entries = Object.entries(region.mix).filter(([, wt]) => wt > 0);
    const totalW = entries.reduce((s, [, wt]) => s + wt, 0);
    entries.sort((a, b) => a[1] - b[1] || compareCodeUnits(a[0], b[0]));
    const pool = regionTrees.slice();
    const regionTotal = pool.length;
    for (let eIdx = 0; eIdx < entries.length; eIdx++) {
      const [spName, wt] = entries[eIdx];
      const spCode = SPECIES_CODE[spName];
      if (eIdx === entries.length - 1) {
        for (const t of pool) t.row[6] = spCode;
      } else {
        const quota = Math.min(pool.length, Math.round(regionTotal * wt / totalW));
        const salt = 700 + rIdx * 101 + spCode * 37;
        pool.sort((a, b) => fbm(b.x / 36, b.y / 36, 2, seed, salt) - fbm(a.x / 36, a.y / 36, 2, seed, salt));
        for (const t of pool.splice(0, quota)) t.row[6] = spCode;
      }
    }
  }

  // 3. Tracks (map-tracks.mjs) fell, lower and plant back after every tree is placed, so no other tree moves.
  // A planted tree may stand only where a scattered one could, and only on the forest floor.
  const tracks = state.tracks || [];
  let trackCut = null;
  if (tracks.length) {
    const canGrow = (x, y) => {
      const i = Math.floor((x - coords.west) / cell), j = Math.floor((coords.north - y) / cell);
      if (i < 0 || j < 0 || i >= w || j >= h) return false;
      const k = j * w + i;
      if (inBasin[k] || heights[k] <= 0 || slopes[k] > 42 || surface[k] !== SURFACE_CODE.forest) return false;
      if (bambooShapes.length && inBambooGrove(x, y)) return false;
      for (const cl of clearings) if (shapeContains(x, y, cl)) return false;
      if (Math.hypot(x - spawnX, y - spawnY) <= 3.2) return false;
      if (nearWater(x, y) || slopeAtPt(x, y) > 42) return false;
      const rNear = roadIndex.near(x, y);
      if (rNear && rNear.dist <= rNear.road.width / 2 + margin.road) return false;
      const vNear = riverIndex.near(x, y);
      if (vNear && vNear.dist <= vNear.width / 2 + margin.river) return false;
      if (houseIdx.hits(coords.toGameEast(x), coords.toGameZ(y), margin.house)) return false;
      return !nearSet(x, y);
    };
    trackCut = cutTracks(tracks, { coords, heights, vegRows, authoredCount, eye: overlookEye(blueprint), canGrow, makeRow, seed });
  }

  const bySpecies = { evergreen: 0, pine: 0, cedar: 0, deciduous: 0, maple: 0 };
  if (bambooShapes.length) bySpecies.bamboo = 0;
  for (const row of vegRows) bySpecies[CODE_TO_SPECIES[row[6]]]++;
  // With tracks the scattered count is what is left of it: rows that are neither authored, bamboo nor planted back.
  if (trackCut) {
    const planted = trackCut.stats.reduce((s, t) => s + t.planted, 0);
    forestCount = vegRows.length - authoredCount - (bySpecies.bamboo ?? 0) - planted;
  }

  const bin = Buffer.alloc(vegRows.length * 16 * 4);
  for (let i = 0; i < vegRows.length; i++) {
    const r = vegRows[i];
    for (let k = 0; k < 16; k++) bin.writeFloatLE(r[k], (i * 16 + k) * 4);
  }
  const info = {
    schema: 'kz-veg-web/0.1',
    file: 'veg_f32.bin',
    encoding: 'float32-le (N,16)',
    fields: VEG_FIELDS,
    count: vegRows.length,
  };
  const stats = { total: vegRows.length, authored: authoredCount, forest: forestCount, bySpecies };
  if (trackCut) stats.tracks = trackCut.stats;
  return {
    vegRows,
    bin,
    info,
    stats,
    ...(trackCut ? { trackCut } : {}),
  };
}
