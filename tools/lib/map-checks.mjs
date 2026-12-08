// Self-checks (5 hard assertions) and structured build report computed on the decoded output files.
import path from 'node:path';
import { loadKamakura } from '../../dist/valley/kamakura-data.js';
import { createKamakuraTerrain } from '../../dist/valley/kamakura-terrain.js';
import { bridgeSites, withBridgeDecks, bridgeRailBoxes } from '../../dist/valley/kamakura-bridges.js';
import { prepareRivers } from '../../dist/valley/kamakura-rivers.js';
import { houseBox, houseIntersects } from '../../dist/valley/kamakura-houses.js';
import { townBoxesOverlap } from '../../dist/valley/kamakura-town-fill.js';
import { prepareWorks } from '../../dist/valley/kamakura-works.js';

const toArrayBuffer = buf => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

export const mapFetcher = files => async url => {
  const b = files.get(path.basename(url));
  return b ? { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => toArrayBuffer(b) } : { ok: false };
};

function checkReachability(data, blueprint, coords, baseTerrain, sites, houseBoxes) {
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
  const pointFree = (x, z) => terrain.walkable(x, z) && terrain.waterAt(x, z) <= 0.45 && !blockedByBox(x, z, 0.25);

  const spawnGx = data.meta.spawn.x, spawnGz = -data.meta.spawn.y;
  if (!pointFree(spawnGx, spawnGz)) {
    throw new Error(`Spawn at (${blueprint.spawn.x}, ${blueprint.spawn.y}) is not walkable (blocked=${terrain.movementBlockedAt(spawnGx, spawnGz)})`);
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

  const nearestOpen = (gx, gz, maxR = 8) => {
    const ci = Math.round((gx + coords.offsetX - ww) / step);
    const cj = Math.round((coords.offsetY - gz - ws) / step);
    const rad = Math.ceil(maxR / step);
    let best = -1, bestD = Infinity;
    for (let dj = -rad; dj <= rad; dj++) {
      const j = cj + dj; if (j < 0 || j >= rows) continue;
      for (let di = -rad; di <= rad; di++) {
        const i = ci + di; if (i < 0 || i >= cols) continue;
        const k = j * cols + i;
        if (!open[k]) continue;
        const d = Math.hypot(gxOf(k) - gx, gzOf(k) - gz);
        if (d < bestD && d <= maxR) { bestD = d; best = k; }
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
      let ok = true;
      for (let s = 0; s <= subs; s++) {
        const t = s / subs;
        if (!pointFree(ax + (bx - ax) * t, az + (bz - az) * t)) { ok = false; break; }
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
      if (!open[nk] || nd >= dist[nk] || !pointFree((ax + gxOf(nk)) * 0.5, (az + gzOf(nk)) * 0.5)) continue;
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
      const why = goal < 0 ? `target blocked (${terrain.movementBlockedAt(gx, gz) ?? 'obstacle'})` : 'no walkable path from spawn';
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

export async function runChecksAndReport(blueprint, coords, files, context) {
  const { meta, crossings, inBasin, inRiverMouth, roadStats, vegStats, setStats, surfaceAreaM2, landFloor, patchStats, startedMs } = context;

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

  const baseTerrain = createKamakuraTerrain(data);
  if (data.works) prepareWorks(data.works, baseTerrain);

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
  }

  // Hard check 4: houses not in water, river channel, or road; no two houses overlap.
  const houseBoxes = [];
  const housesByKind = {};
  if (data.houses) {
    const roadList = Object.entries(data.roads || {});
    for (const [idx, inst] of data.houses.instances.entries()) {
      const kind = data.houses.kinds.get(inst.kind);
      const box = houseBox(kind, inst.matrix);
      houseBoxes.push(box);
      const typeName = kind.house_type ?? kind.node;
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

  // Hard check 2: walkability from spawn to every reach: true place.
  const walkDistances = checkReachability(data, blueprint, coords, baseTerrain, sites, houseBoxes);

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
    sets: setStats || { itemsTotal: 0, byType: {}, wallsTotal: 0 },
    rivers: riverReports,
    patchCells: patchStats?.totalCells ?? 0,
    walkDistances,
  };
  return { data, baseTerrain, sites, houseBoxes, report };
}
