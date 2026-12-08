// Road resampling, grade-limited longitudinal profiling, bridge bank levelling, and cross-section grading.
import {
  clamp, mix, smoothstep, DEG2RAD, RAD2DEG,
  smoothResamplePolyline, distPointToSegment, buildSpatialSegmentIndex,
} from './map-geometry.mjs';

const DEFAULT_GRADE = Object.freeze({ kaido: 10, local_road: 10, trail: 30 });
const BRIDGE_CLEARANCE = 0.85;

export function resampleRoads(blueprint) {
  return (blueprint.roads || []).map(r => {
    const pts = smoothResamplePolyline(r.xy, 2);
    const grade = r.grade ?? DEFAULT_GRADE[r.kind];
    return {
      id: r.id,
      name: r.name ?? r.id,
      kind: r.kind,
      width: r.width,
      grade,
      samples: pts.map(p => ({ x: p.x, y: p.y, s: p.s, z: 0 })),
    };
  });
}

function solveRoadProfile(samples, maxGradeDeg, locked) {
  const n = samples.length;
  const z = Float64Array.from(samples, p => p.z);
  const maxTan = Math.tan(maxGradeDeg * DEG2RAD);
  // Smooth interior non-locked points before enforcing the slope envelope.
  for (let pass = 0; pass < 4; pass++) {
    const next = z.slice();
    for (let i = 1; i < n - 1; i++) {
      if (locked[i]) continue;
      next[i] = 0.25 * z[i - 1] + 0.5 * z[i] + 0.25 * z[i + 1];
    }
    z.set(next);
  }
  // Exact O(N) symmetric Lipschitz projection: clamp against locked anchors first,
  // then average the maximal lower and minimal upper slope envelopes.
  for (let i = 0; i < n; i++) {
    if (!locked[i]) continue;
    for (let j = i - 1; j >= 0; j--) {
      if (locked[j]) break;
      const span = maxTan * (samples[i].s - samples[j].s);
      z[j] = clamp(z[j], z[i] - span, z[i] + span);
    }
    for (let j = i + 1; j < n; j++) {
      if (locked[j]) break;
      const span = maxTan * (samples[j].s - samples[i].s);
      z[j] = clamp(z[j], z[i] - span, z[i] + span);
    }
  }
  const upper = z.slice(), lower = z.slice();
  for (let i = 1; i < n; i++) {
    const lim = maxTan * (samples[i].s - samples[i - 1].s);
    if (upper[i] > upper[i - 1] + lim) upper[i] = upper[i - 1] + lim;
    if (lower[i] < lower[i - 1] - lim) lower[i] = lower[i - 1] - lim;
  }
  for (let i = n - 2; i >= 0; i--) {
    const lim = maxTan * (samples[i + 1].s - samples[i].s);
    if (upper[i] > upper[i + 1] + lim) upper[i] = upper[i + 1] + lim;
    if (lower[i] < lower[i + 1] - lim) lower[i] = lower[i + 1] - lim;
  }
  for (let i = 0; i < n; i++) samples[i].z = 0.5 * (upper[i] + lower[i]);
}

export function gradeRoads(heights, coords, roads, riverIndex, crossings) {
  if (!roads.length) return { roadIndex: buildRoadIndex([]), isRoadCell: new Uint8Array(coords.width * coords.height) };

  // Compute crossing bank-top target level so both banks match and clear river water.
  for (const c of crossings) {
    const leftX = c.x - c.ux * c.bankDist, leftY = c.y - c.uy * c.bankDist;
    const rightX = c.x + c.ux * c.bankDist, rightY = c.y + c.uy * c.bankDist;
    const hL = coords.sampleGrid(heights, leftX, leftY);
    const hR = coords.sampleGrid(heights, rightX, rightY);
    const minLevel = 0.2 + c.river.depth + BRIDGE_CLEARANCE;
    c.level = Math.max((hL + hR) / 2, minLevel);
  }

  for (const road of roads) {
    const s = road.samples;
    const roadCrossings = crossings.filter(c => c.roadId === road.id);
    const locked = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) {
      s[i].z = coords.sampleGrid(heights, s[i].x, s[i].y);
      for (const c of roadCrossings) {
        if (Math.abs(s[i].s - c.roadS) <= c.reach) {
          s[i].z = c.level;
          locked[i] = 1;
        }
      }
    }
    solveRoadProfile(s, road.grade, locked);
  }

  const roadIndex = buildRoadIndex(roads);
  const { width, height, cell, cellX, cellY } = coords;
  const isRoadCell = new Uint8Array(width * height);
  const flatExtra = 0.5, shoulder = 2.5;

  for (let j = 0; j < height; j++) {
    const y = cellY(j);
    for (let i = 0; i < width; i++) {
      const x = cellX(i), k = j * width + i;
      const nearby = roadIndex.at(x, y);
      if (!nearby.length) continue;
      // Do not grade inside a river channel and its banks.
      const rq = riverIndex.near(x, y);
      const inRiver = rq && rq.dist < rq.width / 2 + rq.bank;

      let bestW = 0, sumW = 0, sumZ = 0, onRoad = false;
      for (const seg of nearby) {
        const q = distPointToSegment(x, y, seg.ax, seg.ay, seg.bx, seg.by);
        const half = seg.road.width / 2;
        if (q.dist <= half && !inRiver) onRoad = true;
        if (inRiver) continue;
        const flatHalf = half + flatExtra;
        if (q.dist >= flatHalf + shoulder) continue;
        const w = q.dist <= flatHalf ? 1 : 1 - smoothstep(flatHalf, flatHalf + shoulder, q.dist);
        const zTarget = mix(seg.a.z, seg.b.z, q.t);
        const wt = w * w + 1e-6;
        sumW += wt;
        sumZ += wt * zTarget;
        if (w > bestW) bestW = w;
      }
      if (onRoad) isRoadCell[k] = 1;
      if (!inRiver && bestW > 0) {
        const target = sumZ / sumW;
        heights[k] = mix(heights[k], target, bestW);
      }
    }
  }

  // Level straight-line bank-top aprons along each crossing axis outside the channel+banks
  // so kamakura-bridges.js finds matching bank tops even where a road bends near a bridge.
  for (const c of crossings) {
    const halfW = c.roadWidth / 2 + 1.0, apronBlend = 2.5;
    const radius = c.reach + apronBlend + cell;
    const i0 = Math.max(0, Math.floor((c.x - radius - coords.west) / cell));
    const i1 = Math.min(width - 1, Math.ceil((c.x + radius - coords.west) / cell));
    const j0 = Math.max(0, Math.floor((coords.north - (c.y + radius)) / cell));
    const j1 = Math.min(height - 1, Math.ceil((coords.north - (c.y - radius)) / cell));
    for (let j = j0; j <= j1; j++) {
      const y = cellY(j);
      for (let i = i0; i <= i1; i++) {
        const x = cellX(i), k = j * width + i;
        const rq = riverIndex.near(x, y);
        if (rq && rq.dist < rq.width / 2 + rq.bank) continue;
        const dx = x - c.x, dy = y - c.y;
        const u = Math.abs(dx * c.ux + dy * c.uy);
        const v = Math.abs(-dx * c.uy + dy * c.ux);
        if (u > c.reach + apronBlend || v > halfW + apronBlend) continue;
        const wu = u <= c.reach ? 1 : 1 - smoothstep(c.reach, c.reach + apronBlend, u);
        const wv = v <= halfW ? 1 : 1 - smoothstep(halfW, halfW + apronBlend, v);
        heights[k] = mix(heights[k], c.level, wu * wv);
      }
    }
  }

  return { roadIndex, isRoadCell };
}

export function buildRoadIndex(roads) {
  const segs = [];
  for (const road of roads) {
    const s = road.samples;
    const pad = road.width / 2 + 4;
    for (let i = 1; i < s.length; i++) {
      segs.push({ road, a: s[i - 1], b: s[i], ax: s[i - 1].x, ay: s[i - 1].y, bx: s[i].x, by: s[i].y, pad });
    }
  }
  const index = buildSpatialSegmentIndex(segs, 0, 24);
  function near(x, y) {
    let best = null, bestDist = Infinity;
    for (const seg of index.at(x, y)) {
      const q = distPointToSegment(x, y, seg.ax, seg.ay, seg.bx, seg.by);
      if (q.dist < bestDist) {
        bestDist = q.dist;
        best = { road: seg.road, dist: q.dist, t: q.t, z: mix(seg.a.z, seg.b.z, q.t), px: q.px, py: q.py };
      }
    }
    return best;
  }
  return { segs, at: (x, y) => index.at(x, y), near };
}

export function buildRoadsJson(roads, crossings, heights, coords, riverIndex) {
  const outRoads = {};
  const stats = {};
  for (const road of roads) {
    const xyz_m = [];
    const roadCrossings = crossings.filter(c => c.roadId === road.id);
    let maxGradeDeg = 0;
    let lengthM = 0;
    for (let i = 0; i < road.samples.length; i++) {
      const p = road.samples[i];
      const rq = riverIndex.near(p.x, p.y);
      const nearCrossing = roadCrossings.some(c => Math.abs(p.s - c.roadS) <= c.bankDist + 1.5);
      const inRiver = nearCrossing || (rq && rq.dist < rq.width / 2 + rq.bank);
      const h = inRiver ? p.z : coords.sampleGrid(heights, p.x, p.y);
      const gx = coords.toGameEast(p.x), gn = coords.toGameNorth(p.y);
      if (xyz_m.length) {
        const prev = xyz_m.at(-1);
        const ds = Math.hypot(gx - prev[0], gn - prev[1]);
        if (ds <= 1e-6) continue;
        lengthM += ds;
        const deg = Math.atan(Math.abs(h - prev[2]) / ds) * RAD2DEG;
        if (deg > maxGradeDeg) maxGradeDeg = deg;
      }
      xyz_m.push([gx, gn, h]);
    }
    outRoads[road.id] = {
      route_id: road.id,
      name: road.name,
      kind: road.kind,
      width_m: road.width,
      xyz_m,
    };
    stats[road.id] = {
      lengthM: Math.round(lengthM * 10) / 10,
      maxGradeDeg: Math.round(maxGradeDeg * 100) / 100,
      points: xyz_m.length,
    };
  }
  const outCrossings = crossings.map(c => ({
    road: c.roadId,
    route_id: c.roadId,
    river: c.riverId,
    xy_m: [coords.toGameEast(c.x), coords.toGameNorth(c.y)],
    bearing_deg: c.bearingDeg,
    width_m: c.roadWidth,
    span_m: Math.min(30, Math.max(6, Math.round(c.bankDist * 2))),
  }));
  return {
    data: {
      schema: 'kz-roads/0.1',
      count: Object.keys(outRoads).length,
      roads: outRoads,
      ...(outCrossings.length ? { crossings: outCrossings } : {}),
    },
    stats,
  };
}
