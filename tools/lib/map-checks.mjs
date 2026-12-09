// Self-checks (5 hard assertions) and structured build report computed on the decoded output files.
import path from 'node:path';
import { loadKamakura } from '../../dist/valley/kamakura-data.js';
import { createKamakuraTerrain } from '../../dist/valley/kamakura-terrain.js';
import { bridgeSites, withBridgeDecks, bridgeRailBoxes } from '../../dist/valley/kamakura-bridges.js';
import { prepareRivers, RIVER_RIBBON_EDGE_M } from '../../dist/valley/kamakura-rivers.js';
import { houseBox, houseIntersects } from '../../dist/valley/kamakura-houses.js';
import { townBoxesOverlap } from '../../dist/valley/kamakura-town-fill.js';
import { prepareWorks } from '../../dist/valley/kamakura-works.js';
import { prepareSets } from '../../dist/valley/kamakura-sets.js';
import { parseGlb } from './glb.mjs';
import { checkRoadsOnLand } from './map-roads.mjs';
import { houseGroundSpread, HOUSE_FLAT_TOLERANCE } from './map-houses.mjs';
import {
  createSetColliderIndex, checkSetsOnLandAndOutsideHouses, checkRoadsClearOfSets, setBlockerAt, COLLIDING_WALL_TYPES,
} from './map-set-checks.mjs';
import { LAND_FLOOR } from './map-terrain.mjs';
import { RIVER_BANK_M } from './map-rivers.mjs';
import { SURFACE_CODE } from './map-landuse.mjs';

const toArrayBuffer = buf => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

export const mapFetcher = files => async url => {
  const b = files.get(path.basename(url));
  return b ? { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => toArrayBuffer(b) } : { ok: false };
};

const WALK_RADIUS = 0.25;
// Half-lengths tried, longest first, for the straight free stretch through an opening (gate, torii, gap between wall
// ends): something standing 1.5 m in front of a gate must not cut a link one can simply walk round.
const OPENING_HALVES = [2, 1.5, 1];
const OPENING_SAMPLE_STEP = 0.25;
// Wall-end gaps linked like gates: narrower than 1 m is no doorway for a walker between 0.13 m posts, and wider than
// 8 m the lattice (2..4 m) finds its own way through.
const GAP_MIN = 1.0, GAP_MAX = 8;

function checkReachability(data, blueprint, coords, baseTerrain, sites, houseBoxes, houseTypes, setIndex) {
  const reachPlaces = (blueprint.places || []).filter(p => p.reach);
  const terrain = withBridgeDecks(baseTerrain, sites);
  const rails = bridgeRailBoxes(sites, terrain);
  const obstacles = [...houseBoxes, ...rails];
  const obsCell = 16;
  const obsGrid = new Map();
  for (const b of obstacles) {
    const r = Math.hypot(b.w, b.d) / 2 + 0.5;
    for (let ix = Math.floor((b.x - r) / obsCell); ix <= Math.floor((b.x + r) / obsCell); ix++) {
      for (let iz = Math.floor((b.z - r) / obsCell); iz <= Math.floor((b.z + r) / obsCell); iz++) {
        const key = `${ix},${iz}`;
        let list = obsGrid.get(key);
        if (!list) obsGrid.set(key, list = []);
        list.push(b);
      }
    }
  }
  const blockedByBox = (x, z, pad = 0.3) => {
    const list = obsGrid.get(`${Math.floor(x / obsCell)},${Math.floor(z / obsCell)}`);
    if (!list) return false;
    const pt = { x, z };
    for (const b of list) if (houseIntersects(b, pt, pt, pad)) return true;
    return false;
  };
  const pointFree = (x, z) =>
    terrain.walkable(x, z) && terrain.waterAt(x, z) <= 0.45 &&
    !blockedByBox(x, z, WALK_RADIUS) && !setIndex.pointBlocked(x, z, WALK_RADIUS);
  // Thin palisade circles sit far closer than the 2..4 m lattice, so steps test the whole segment against sets as well as the midpoint.
  const stepClear = (ax, az, bx, bz) =>
    pointFree((ax + bx) * 0.5, (az + bz) * 0.5) && !setIndex.segmentBlocked(ax, az, bx, bz, WALK_RADIUS);
  // What makes a point not free, in words; terrain alone answers null for houses and set pieces.
  const blockerAt = (x, z) => {
    const ground = terrain.movementBlockedAt(x, z);
    if (ground) return ground;
    if (terrain.waterAt(x, z) > 0.45) return 'water deeper than 0.45 m';
    const pt = { x, z };
    for (let h = 0; h < houseBoxes.length; h++) {
      if (houseIntersects(houseBoxes[h], pt, pt, WALK_RADIUS)) return `house #${h} (${houseTypes[h]})`;
    }
    if (blockedByBox(x, z, WALK_RADIUS)) return 'bridge rail';
    if (setIndex.pointBlocked(x, z, WALK_RADIUS)) {
      return `set piece ${setBlockerAt(data.sets, baseTerrain, x, z, WALK_RADIUS) ?? 'sets'}`;
    }
    return null;
  };

  const spawnGx = data.meta.spawn.x, spawnGz = -data.meta.spawn.y;
  if (!pointFree(spawnGx, spawnGz)) {
    throw new Error(`Spawn at (${blueprint.spawn.x}, ${blueprint.spawn.y}) is not walkable (blocked=${blockerAt(spawnGx, spawnGz)})`);
  }
  if (!reachPlaces.length) return {};

  const [ww, we, ws, wn] = blueprint.grid.walk;
  const step = Math.max(2, Math.min(4, Math.ceil(Math.hypot(we - ww, wn - ws) / 220)));
  const cols = Math.floor((we - ww) / step) + 1;
  const rows = Math.floor((wn - ws) / step) + 1;
  const total = cols * rows;
  const gxOf = k => coords.toGameEast(ww + (k % cols) * step);
  const gzOf = k => coords.toGameZ(ws + Math.floor(k / cols) * step);
  const open = new Uint8Array(total);
  for (let k = 0; k < total; k++) {
    if (pointFree(gxOf(k), gzOf(k))) open[k] = 1;
  }

  const nearestOpen = (gx, gz, maxR = 8, exclude = -1) => {
    const ci = Math.round((gx + coords.offsetX - ww) / step);
    const cj = Math.round((coords.offsetY - gz - ws) / step);
    const rad = Math.ceil(maxR / step);
    let best = -1, bestD = Infinity;
    for (let dj = -rad; dj <= rad; dj++) {
      const j = cj + dj; if (j < 0 || j >= rows) continue;
      for (let di = -rad; di <= rad; di++) {
        const i = ci + di; if (i < 0 || i >= cols) continue;
        const k = j * cols + i;
        if (!open[k] || k === exclude) continue;
        const nx = gxOf(k), nz = gzOf(k);
        const d = Math.hypot(nx - gx, nz - gz);
        if (d < bestD && d <= maxR && stepClear(gx, gz, nx, nz)) { bestD = d; best = k; }
      }
    }
    return best;
  };

  // Extra graph edges along walkable roads and bridges so narrow bridges/trails between lattice points connect reliably.
  const extraEdges = new Map();
  const addLink = (a, b, dist) => {
    if (a < 0 || b < 0 || a === b) return;
    let la = extraEdges.get(a); if (!la) extraEdges.set(a, la = []); la.push([b, dist]);
    let lb = extraEdges.get(b); if (!lb) extraEdges.set(b, lb = []); lb.push([a, dist]);
  };
  for (const road of Object.values(data.roads || {})) {
    let prevNode = -1, accDist = 0;
    for (let i = 1; i < road.xyz_m.length; i++) {
      const a = road.xyz_m[i - 1], b = road.xyz_m[i];
      const ax = a[0], az = -a[1], bx = b[0], bz = -b[1];
      const len = Math.hypot(bx - ax, bz - az);
      const subs = Math.max(1, Math.ceil(len / 0.5));
      let ok = !setIndex.segmentBlocked(ax, az, bx, bz, WALK_RADIUS);
      for (let s = 0; ok && s <= subs; s++) {
        const t = s / subs;
        if (!pointFree(ax + (bx - ax) * t, az + (bz - az) * t)) ok = false;
      }
      if (!ok) { prevNode = -1; accDist = 0; continue; }
      accDist += len;
      const curNode = nearestOpen(bx, bz, step * 1.5);
      if (prevNode < 0) prevNode = nearestOpen(ax, az, step * 1.5);
      if (prevNode >= 0 && curNode >= 0 && curNode !== prevNode) {
        addLink(prevNode, curNode, accDist);
        prevNode = curNode;
        accDist = 0;
      }
    }
  }

  // Short links through openings the lattice can miss: a 2..4 m lattice crosses a narrow doorway or not depending on
  // where its lines fall. A link is added only along a straight stretch that is free at every 0.25 m and against the
  // set colliders as a whole, and whose ends each reach an open node by a clear step, so it never opens a closed place.
  const segmentFree = (ax, az, bx, bz) => {
    if (setIndex.segmentBlocked(ax, az, bx, bz, WALK_RADIUS)) return false;
    const subs = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / OPENING_SAMPLE_STEP));
    for (let s = 0; s <= subs; s++) {
      const t = s / subs;
      if (!pointFree(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  };
  const nodeTo = (k, x, z) => Math.hypot(gxOf(k) - x, gzOf(k) - z);
  const linkOpening = (ox, oz, ux, uz) => {
    for (const half of OPENING_HALVES) {
      const ax = ox - ux * half, az = oz - uz * half;
      const bx = ox + ux * half, bz = oz + uz * half;
      if (!segmentFree(ax, az, bx, bz)) continue;
      const na = nearestOpen(ax, az, step * 1.5);
      const nb = nearestOpen(bx, bz, step * 1.5);
      if (na < 0 || nb < 0) continue;
      // Link lengths are the walked polyline node -> end -> other end -> node, so reported distances stay true.
      if (na !== nb) {
        addLink(na, nb, nodeTo(na, ax, az) + half * 2 + nodeTo(nb, bx, bz));
      } else {
        // A lattice node inside the opening itself: bridge each end to its next nearest clear node through that end.
        const na2 = nearestOpen(ax, az, step * 1.5, na);
        const nb2 = nearestOpen(bx, bz, step * 1.5, nb);
        if (na2 >= 0) addLink(na2, na, nodeTo(na2, ax, az) + nodeTo(na, ax, az));
        if (nb2 >= 0) addLink(nb, nb2, nodeTo(nb, bx, bz) + nodeTo(nb2, bx, bz));
      }
      return;
    }
  };

  // Gates and torii: both axes (along and across yaw) are tried so the tool does not depend on post-axis convention.
  const portals = [];
  for (const it of data.sets?.items || []) {
    if (it.type !== 'gate' && it.type !== 'torii') continue;
    const ox = it.x, oz = -it.y, yaw = it.yaw * Math.PI / 180;
    portals.push([ox, oz]);
    linkOpening(ox, oz, -Math.sin(yaw), Math.cos(yaw));
    linkOpening(ox, oz, Math.cos(yaw), Math.sin(yaw));
  }

  // Gaps between wall ends, both ends of one wall included. A gap with a gate or torii standing in it is left to the
  // gate, so each mechanism keeps its own tests.
  const ends = [];
  for (const w of data.sets?.walls || []) {
    if (!COLLIDING_WALL_TYPES.has(w.type)) continue;
    const first = w.xy_m[0], last = w.xy_m[w.xy_m.length - 1];
    ends.push([first[0], -first[1]], [last[0], -last[1]]);
  }
  for (let i = 0; i < ends.length; i++) {
    const [ex, ez] = ends[i];
    for (let j = i + 1; j < ends.length; j++) {
      const dx = ends[j][0] - ex, dz = ends[j][1] - ez;
      if (Math.abs(dx) > GAP_MAX || Math.abs(dz) > GAP_MAX) continue;
      const gap = Math.hypot(dx, dz);
      if (gap < GAP_MIN || gap > GAP_MAX) continue;
      const mx = ex + dx / 2, mz = ez + dz / 2;
      if (portals.some(([px, pz]) => Math.hypot(px - mx, pz - mz) <= gap / 2 + 1)) continue;
      linkOpening(mx, mz, -dz / gap, dx / gap);
    }
  }

  const startNode = nearestOpen(spawnGx, spawnGz, step * 2);
  if (startNode < 0) {
    throw new Error(`No open navigation node near spawn (${blueprint.spawn.x}, ${blueprint.spawn.y})`);
  }

  // Min-heap Dijkstra over 8-neighbour grid + road/bridge links.
  const dist = new Float64Array(total).fill(Infinity);
  dist[startNode] = 0;
  const hN = [startNode], hD = [0];
  const push = (node, d) => {
    let i = hN.length; hN.push(node); hD.push(d);
    while (i > 0) {
      const p = (i - 1) >> 1; if (hD[p] <= d) break;
      hN[i] = hN[p]; hD[i] = hD[p]; i = p;
    }
    hN[i] = node; hD[i] = d;
  };
  const pop = () => {
    const top = [hN[0], hD[0]], lastN = hN.pop(), lastD = hD.pop(), n = hN.length;
    if (n) {
      let i = 0;
      while (true) {
        const l = 2 * i + 1, r = l + 1;
        let best = l < n && hD[l] < lastD ? l : i;
        if (r < n && hD[r] < (best === i ? lastD : hD[best])) best = r;
        if (best === i) break;
        hN[i] = hN[best]; hD[i] = hD[best]; i = best;
      }
      hN[i] = lastN; hD[i] = lastD;
    }
    return top;
  };
  const dirs = [[1, 0, step], [-1, 0, step], [0, 1, step], [0, -1, step], [1, 1, step * Math.SQRT2], [-1, 1, step * Math.SQRT2], [1, -1, step * Math.SQRT2], [-1, -1, step * Math.SQRT2]];
  while (hN.length) {
    const [k, d] = pop();
    if (d > dist[k]) continue;
    const i = k % cols, j = (k - i) / cols, ax = gxOf(k), az = gzOf(k);
    for (const [di, dj, wCost] of dirs) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || ni >= cols || nj < 0 || nj >= rows) continue;
      const nk = nj * cols + ni, nd = d + wCost;
      if (!open[nk] || nd >= dist[nk] || !stepClear(ax, az, gxOf(nk), gzOf(nk))) continue;
      dist[nk] = nd; push(nk, nd);
    }
    for (const [nk, wCost] of extraEdges.get(k) || []) {
      const nd = d + wCost; if (nd < dist[nk]) { dist[nk] = nd; push(nk, nd); }
    }
  }

  const walkDistances = {};
  for (const pl of reachPlaces) {
    const gx = coords.toGameEast(pl.x), gz = coords.toGameZ(pl.y);
    const goal = nearestOpen(gx, gz, 6);
    const key = pl.id ?? pl.name;
    if (goal < 0 || !Number.isFinite(dist[goal])) {
      const why = goal < 0
        ? `target blocked (${blockerAt(gx, gz) ?? 'no open walk node within 6 m by a clear step'})`
        : `no walkable path from spawn; the search walks a lattice of ${step} m, so a passage narrower than that is only `
          + 'found where a road, a gate, a torii or a gap between wall ends leads through it';
      throw new Error(`Unreachable place "${key}" (${pl.name}) at (${pl.x}, ${pl.y}): ${why}`);
    }
    walkDistances[key] = {
      name: pl.name,
      x: pl.x,
      y: pl.y,
      distanceM: Math.round(dist[goal] * 10) / 10,
      reachable: true,
    };
  }
  return walkDistances;
}

// Paddies must hold their water on the final grid: every paddy cell's 8 neighbours are paddy cells at the same
// height (1 mm) or cells at least 0.2 m higher; a paddy cell covered by a road or river is an error as well.
const PADDY_SAME = 1e-3, PADDY_RIM = 0.2;
export function checkPaddies(heights, surface, plotOf, isBund, coords) {
  const { width: w, height: h } = coords;
  const isPaddy = k => plotOf[k] > 0 && !isBund[k];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (!isPaddy(k)) continue;
      const where = `Paddy landuse[${plotOf[k] - 1}] at (${coords.cellX(i).toFixed(1)}, ${coords.cellY(j).toFixed(1)})`;
      if (surface[k] !== SURFACE_CODE.paddy) throw new Error(`${where} is covered by a road or river`);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
          const nk = nj * w + ni, d = heights[nk] - heights[k];
          const ok = isPaddy(nk) ? Math.abs(d) <= PADDY_SAME : d >= PADDY_RIM - 1e-6;
          if (!ok) {
            throw new Error(`${where} does not hold water: neighbour (${coords.cellX(ni).toFixed(1)}, ${coords.cellY(nj).toFixed(1)}) differs by ${d.toFixed(3)} m`);
          }
        }
      }
    }
  }
}

// A river with a brim lies higher in its bed (W2c-33f). On ground that falls across the river the low bank could then
// stand under the water, and the water would float in the air beside it. At every centre point the ground on each side,
// half the width + the bank (or the water ribbon's overhang, if that is wider) + 0.5 m out, must stand 0.03 m over the water. A side that lies in a lake or the sea, or off
// the grid, is not a bank and is passed over. `rivers`: rivers.json (game frame); `terrain`: the decoded map.
export const BRIM_REACH_M = 0.5, BRIM_CLEAR_M = 0.03;
export function checkRiverBrims(blueprint, rivers, terrain, coords) {
  const g = blueprint.grid, onGrid = (x, y) => x >= g.west && x <= g.east && y >= g.south && y <= g.north;
  const checked = [];
  for (const spec of blueprint.rivers || []) {
    if (spec.brim === undefined) continue;
    const r = rivers.find(x => x.id === spec.id);
    if (!r) continue;
    // Past the bank top, or past the water ribbon's edge where the bank is narrower than the ribbon's overhang.
    const outM = Math.max(spec.bank ?? RIVER_BANK_M, RIVER_RIBBON_EDGE_M) + BRIM_REACH_M, n = r.xy_m.length;
    let sides = 0, lowest = Infinity;
    for (let i = 0; i < n; i++) {
      const a = r.xy_m[Math.max(0, i - 1)], b = r.xy_m[Math.min(n - 1, i + 1)];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!(length > 1e-9)) continue;
      const nx = -(b[1] - a[1]) / length, ny = (b[0] - a[0]) / length, reach = r.width_m[i] / 2 + outM;
      for (const side of [-1, 1]) {
        const gx = r.xy_m[i][0] + nx * reach * side, gn = r.xy_m[i][1] + ny * reach * side, [dx, dy] = coords.fromGame(gx, gn);
        if (!onGrid(dx, dy) || terrain.isSea(gx, -gn)) continue;
        const over = terrain.heightAt(gx, -gn) - r.water_elev_m[i];
        sides++; lowest = Math.min(lowest, over);
        if (over < BRIM_CLEAR_M) {
          throw new Error(`River "${r.id}" (brim ${spec.brim}) floats at point ${i} near (${dx.toFixed(1)}, ${dy.toFixed(1)}): ` +
            `the ground ${reach.toFixed(2)} m to the ${side < 0 ? 'right' : 'left'} stands ${over.toFixed(3)} m over the water (needs ${BRIM_CLEAR_M})`);
        }
      }
    }
    checked.push({ id: r.id, brim: spec.brim, sides, lowestOverWaterM: Number.isFinite(lowest) ? Math.round(lowest * 1000) / 1000 : null });
  }
  return checked;
}

// Strings in written JSON (and the GLB's JSON chunk) must not reveal where the build ran.
const LOCAL_PATH = /\/Users\/|\/home\/|\b[A-Za-z]:\\|\bfile:/;
export function scanForLocalPaths(files) {
  const visit = (value, name, at) => {
    if (typeof value === 'string') {
      if (LOCAL_PATH.test(value)) throw new Error(`${name} contains a string that looks like a local path at ${at}`);
    } else if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) visit(value[i], name, `${at}[${i}]`);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (LOCAL_PATH.test(k)) throw new Error(`${name} has a key that looks like a local path at ${at}`);
        visit(v, name, `${at}.${k}`);
      }
    }
  };
  for (const [name, bytes] of files) {
    if (name.endsWith('.json')) visit(JSON.parse(bytes), name, '$');
    else if (name.endsWith('.glb')) visit(parseGlb(bytes).json, name, '$');
  }
}

export async function runChecksAndReport(blueprint, coords, files, context) {
  const {
    meta, crossings, inBasin, inRiverMouth, roadStats, vegStats, setStats, surfaceAreaM2, landFloor, patchStats, startedMs,
    roads = [], heights, basins = [], plotOf, isBund, surface, paddies = [], pads = [],
  } = context;

  // Hard check 1: full game loader decode, zero rejected optional blocks.
  const data = await loadKamakura(mapFetcher(files), '');
  if (meta.roads && !data.roads) throw new Error('Loader rejected roads.json');
  if (crossings.length && !data.crossings) throw new Error('Loader rejected road crossings');
  if (meta.rivers && (!data.rivers || data.riverNotice)) throw new Error(`Loader rejected rivers.json: ${data.riverNotice}`);
  if (meta.houses && (!data.houses || data.houseNotice)) throw new Error(`Loader rejected houses: ${data.houseNotice}`);
  if (meta.veg && (!data.veg || data.vegNotice)) throw new Error(`Loader rejected veg: ${data.vegNotice}`);
  if (meta.surface && !data.surface) throw new Error('Loader rejected surface_class_u8.bin');
  if (meta.ground && (!data.ground || data.groundNotice)) throw new Error(`Loader rejected ground_rgb.bin: ${data.groundNotice}`);
  if (meta.patches && !data.patches) throw new Error('Loader rejected patches');
  if (meta.works && !data.works) throw new Error('Loader rejected works.json');
  if (meta.sets && !data.sets) throw new Error('Loader rejected sets.json');

  const baseTerrain = createKamakuraTerrain(data);
  if (data.works) prepareWorks(data.works, baseTerrain);
  const setPlan = data.sets ? prepareSets(data.sets, baseTerrain) : { circles: [], boxes: [] };
  const setIndex = createSetColliderIndex(setPlan.circles, setPlan.boxes);

  // Check every road-river crossing has a bridge site found by the game's bridgeSites.
  const sites = bridgeSites(data, baseTerrain);
  for (const c of crossings) {
    const cgx = coords.toGameEast(c.x), cgz = coords.toGameZ(c.y);
    const hit = sites.find(s => Math.hypot(s.x - cgx, s.z - cgz) <= 6);
    if (!hit) {
      const foundDesc = sites.map(s => {
        const [sx, sy] = coords.fromGame(s.x, -s.z);
        return `${s.road}@(${sx.toFixed(1)},${sy.toFixed(1)})`;
      }).join(', ');
      const crossDesc = crossings.map(q => `${q.roadId}@(${q.x.toFixed(1)},${q.y.toFixed(1)})`).join(', ');
      throw new Error(`Missing bridge site at crossing of road "${c.roadId}" and river "${c.riverId}" near (${c.x.toFixed(1)}, ${c.y.toFixed(1)}). Crossings=[${crossDesc}], Sites=[${foundDesc}]`);
    }
  }

  // Roads stay on land off their bridge spans.
  checkRoadsOnLand(roads, heights, coords, basins, sites, LAND_FLOOR);

  // Hard check 3: rivers strictly downhill, water = bed + depth, terrain depth match, valid ribbon.
  const riverReports = [];
  if (data.rivers) {
    const prepared = prepareRivers(data.rivers);
    const excluded = prepared.ribbons.reduce((n, r) => n + r.excludedSegments, 0);
    if (excluded > 0) throw new Error(`River ribbon has ${excluded} excluded segments`);
    for (const chunk of prepared.chunks) {
      for (let i = 0; i < chunk.indices.length; i += 3) {
        const a = chunk.indices[i] * 3, b = chunk.indices[i + 1] * 3, c = chunk.indices[i + 2] * 3;
        const p = chunk.positions;
        const area = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
        if (!(area > 1e-6)) throw new Error(`River "${chunk.riverId}" has inverted or degenerate ribbon triangle`);
      }
    }
    for (const r of data.rivers.rivers) {
      for (let i = 0; i < r.xy_m.length; i++) {
        const [gx, gn] = r.xy_m[i], [dx, dy] = coords.fromGame(gx, gn);
        if (Math.abs(r.water_elev_m[i] - (r.bed_m[i] + r.depth_m[i])) > 1e-5) {
          throw new Error(`River "${r.id}" point ${i} at (${dx.toFixed(1)}, ${dy.toFixed(1)}): water_elev ${r.water_elev_m[i]} != bed + depth`);
        }
        if (i > 0 && r.water_elev_m[i] > r.water_elev_m[i - 1] + 1e-9) {
          throw new Error(`River "${r.id}" rises downstream at point ${i} (${dx.toFixed(1)}, ${dy.toFixed(1)}): ${r.water_elev_m[i - 1]} -> ${r.water_elev_m[i]}`);
        }
      }
      let minMatch = 1;
      for (const vscale of [1, 1.8]) {
        const t = createKamakuraTerrain(data, vscale);
        let ok = 0;
        for (let i = 0; i < r.xy_m.length; i++) {
          const [gx, gn] = r.xy_m[i];
          const d = (r.water_elev_m[i] * vscale - t.heightAt(gx, -gn)) / vscale;
          if (Math.abs(d - r.depth_m[i]) <= 0.15) ok++;
        }
        const frac = ok / r.xy_m.length;
        if (frac < minMatch) minMatch = frac;
        if (frac < 0.98) {
          throw new Error(`River "${r.id}" depth match ${(frac * 100).toFixed(1)}% < 98% at vscale=${vscale}`);
        }
      }
      riverReports.push({
        id: r.id,
        points: r.xy_m.length,
        minWaterM: Math.round(Math.min(...r.water_elev_m) * 100) / 100,
        maxWaterM: Math.round(Math.max(...r.water_elev_m) * 100) / 100,
        depthMatchFraction: Math.round(minMatch * 10000) / 10000,
        patchCells: patchStats?.riverPatchCounts?.get(r.id) ?? 0,
      });
    }
    // Hard check 3b: water raised by a brim does not float beside a low bank (only rivers with a brim are looked at).
    for (const b of checkRiverBrims(blueprint, data.rivers.rivers, baseTerrain, coords)) {
      Object.assign(riverReports.find(r => r.id === b.id), { brim: b.brim, brimSides: b.sides, lowestBankOverWaterM: b.lowestOverWaterM });
    }
  }

  // Hard check 4: houses not in water, river channel, or road; no two houses overlap.
  const houseBoxes = [];
  const houseTypes = [];
  const housesByKind = {};
  if (data.houses) {
    const roadList = Object.entries(data.roads || {});
    for (const [idx, inst] of data.houses.instances.entries()) {
      const kind = data.houses.kinds.get(inst.kind);
      const box = houseBox(kind, inst.matrix);
      houseBoxes.push(box);
      const typeName = kind.house_type ?? kind.node;
      houseTypes.push(typeName);
      housesByKind[typeName] = (housesByKind[typeName] || 0) + 1;
      const co = Math.cos(box.rotY), si = Math.sin(box.rotY);
      const [dx, dy] = coords.fromGame(box.x, -box.z);
      const probes = [[0, 0], [-box.w / 2, -box.d / 2], [box.w / 2, -box.d / 2], [-box.w / 2, box.d / 2], [box.w / 2, box.d / 2]];
      for (const [u, v] of probes) {
        const px = box.x + co * u + si * v, pz = box.z - si * u + co * v;
        if (baseTerrain.heightAt(px, pz) <= 0 || baseTerrain.isSea(px, pz)) {
          throw new Error(`House #${idx} (${typeName}) at (${dx.toFixed(1)}, ${dy.toFixed(1)}) stands in water`);
        }
        if (baseTerrain.riverDistanceAt(px, pz, 0) === 0) {
          throw new Error(`House #${idx} (${typeName}) at (${dx.toFixed(1)}, ${dy.toFixed(1)}) stands in a river channel`);
        }
      }
      const spread = houseGroundSpread(box, baseTerrain.heightAt);
      if (spread > HOUSE_FLAT_TOLERANCE) {
        const met = pads[idx]?.fixedBy ? `; its pad had to meet fixed ground (${pads[idx].fixedBy} cells)` : '';
        throw new Error(`House #${idx} (${typeName}) at (${dx.toFixed(1)}, ${dy.toFixed(1)}) stands on uneven ground: ${spread.toFixed(2)} m under its footprint (limit ${HOUSE_FLAT_TOLERANCE} m)${met}`);
      }
      for (const [roadId, road] of roadList) {
        for (let i = 1; i < road.xyz_m.length; i++) {
          const a = { x: road.xyz_m[i - 1][0], z: -road.xyz_m[i - 1][1] };
          const b = { x: road.xyz_m[i][0], z: -road.xyz_m[i][1] };
          if (houseIntersects(box, a, b, road.width_m / 2)) {
            throw new Error(`House #${idx} (${typeName}) at (${dx.toFixed(1)}, ${dy.toFixed(1)}) overlaps road "${roadId}"`);
          }
        }
      }
    }
    for (let i = 0; i < houseBoxes.length; i++) {
      for (let j = i + 1; j < houseBoxes.length; j++) {
        if (townBoxesOverlap(houseBoxes[i], houseBoxes[j], 0)) {
          const [ax, ay] = coords.fromGame(houseBoxes[i].x, -houseBoxes[i].z);
          const [bx, by] = coords.fromGame(houseBoxes[j].x, -houseBoxes[j].z);
          throw new Error(`Houses #${i} (${ax.toFixed(1)}, ${ay.toFixed(1)}) and #${j} (${bx.toFixed(1)}, ${by.toFixed(1)}) overlap`);
        }
      }
    }
  }

  // Hard check 5: no cell <= 0 outside basin or river mouth; no basin cell touches grid border.
  const { width: w, height: h, cell } = coords;
  const hMin = meta.height.min_m, hSpan = meta.height.max_m - hMin;
  let lakeCells = 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const decodedH = hMin + (data.heights[k] / 65535) * hSpan;
      if (inBasin[k]) {
        if (i === 0 || i === w - 1 || j === 0 || j === h - 1) {
          throw new Error(`Basin touches grid border at cell (${i}, ${j}) design (${coords.cellX(i).toFixed(1)}, ${coords.cellY(j).toFixed(1)})`);
        }
        if (decodedH <= 0) lakeCells++;
      } else if (decodedH <= 0 && !inRiverMouth[k]) {
        throw new Error(`Cell <= 0 (${decodedH.toFixed(3)} m) outside basin/mouth at (${coords.cellX(i).toFixed(1)}, ${coords.cellY(j).toFixed(1)})`);
      }
    }
  }

  // Paddy water holds on the final grid (after roads, rivers and house pads).
  if (plotOf) checkPaddies(heights, surface, plotOf, isBund, coords);

  // Standing horses and soldiers must be on walkable land: inside the walk box and out of every water.
  const [ww0, we0, ws0, wn0] = blueprint.grid.walk;
  const placed = [
    ...(blueprint.horses?.standing || []).map((it, i) => [it, `horses.standing[${i}]`]),
    ...(blueprint.soldiers || []).map((it, i) => [it, `soldiers[${i}]`]),
  ];
  for (const [it, key] of placed) {
    const gx = coords.toGameEast(it.x), gz = coords.toGameZ(it.y);
    let why = null;
    if (it.x < ww0 || it.x > we0 || it.y < ws0 || it.y > wn0) why = 'outside the walk box';
    else if (baseTerrain.heightAt(gx, gz) <= 0 || baseTerrain.waterAt(gx, gz) > 0) why = 'in water';
    if (why) throw new Error(`Invalid blueprint at ${key}: (${it.x}, ${it.y}) is not on walkable land (${why})`);
  }

  // Set piece checks: land/house clearance first, then road clearance, then walkability so errors name the real cause.
  checkSetsOnLandAndOutsideHouses(blueprint.sets, data.sets, coords, baseTerrain, houseBoxes, houseTypes);
  checkRoadsClearOfSets(data.roads, data.sets, coords, setIndex, baseTerrain);

  // Hard check 2: walkability from spawn to every reach: true place.
  const walkDistances = checkReachability(data, blueprint, coords, baseTerrain, sites, houseBoxes, houseTypes, setIndex);

  const round1 = v => Math.round(v * 10) / 10, round2 = v => Math.round(v * 100) / 100;
  const report = {
    id: blueprint.id, title: meta.title, grid: [w, h], cell, files: files.size,
    bytes: [...files.values()].reduce((s, b) => s + b.length, 0),
    buildMs: Math.round(performance.now() - startedMs),
    heightRange: { min: round2(landFloor.minH), max: round2(landFloor.maxH) },
    cellsRaisedToFloor: landFloor.raised,
    lakeAreaM2: lakeCells * cell * cell,
    surfaceAreaM2, roads: roadStats,
    bridges: sites.map(s => {
      const [dx, dy] = coords.fromGame(s.x, -s.z);
      return { road: s.road, river: s.river, x: round1(dx), y: round1(dy), spanM: round2(s.span), widthM: round2(s.width), deckM: round2(s.deck) };
    }),
    houses: { total: houseBoxes.length, byKind: housesByKind },
    trees: vegStats,
    sets: {
      ...(setStats || { itemsTotal: 0, byType: {}, wallsTotal: 0 }),
      colliders: { circles: setPlan.circles.length, boxes: setPlan.boxes.length },
    },
    rivers: riverReports,
    patchCells: patchStats?.totalCells ?? 0,
    paddies: paddies.map(p => ({ entry: p.entry, level: round2(p.level), paddyCells: p.paddyCells, bundCells: p.bundCells })),
    walkDistances,
  };
  return { data, baseTerrain, sites, houseBoxes, report };
}
