// River resampling, crossing detection, downhill bed/water profile, analytic carving and 5x5 patch cells.
import {
  clamp, mix, smoothstep, RAD2DEG,
  smoothResamplePolyline, distPointToSegment, segmentIntersect2D,
  polySignedDistance, buildSpatialSegmentIndex,
} from './map-geometry.mjs';

const MIN_SLOPE = 0.002; // 2 mm per metre downhill minimum
const BRIDGE_CLEARANCE = 0.85; // bank top above river water at crossings (> 0.6 + 0.14)

export function resampleRivers(blueprint) {
  return (blueprint.rivers || []).map(r => {
    const pts = smoothResamplePolyline(r.xy, 3);
    const totalS = pts.at(-1).s || 1;
    const [w0, w1] = Array.isArray(r.width) ? r.width : [r.width, r.width];
    const depth = r.depth ?? 0.6;
    const bank = r.bank ?? 3;
    const samples = pts.map(p => ({
      x: p.x,
      y: p.y,
      s: p.s,
      width: mix(w0, w1, p.s / totalS),
      depth,
      bank,
      bed: 0,
      water: depth,
    }));
    const maxWidth = Math.max(w0, w1);
    const minWidth = Math.min(w0, w1);
    return {
      id: r.id,
      name: r.name ?? null,
      into: r.into,
      depth,
      bank,
      minWidth,
      maxWidth,
      samples,
      shoreS: null,
    };
  });
}

export function buildRiverIndex(rivers) {
  const segs = [];
  for (const river of rivers) {
    const s = river.samples;
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1], b = s[i];
      const pad = Math.max(a.width, b.width) / 2 + river.bank + 2;
      segs.push({ river, a, b, ax: a.x, ay: a.y, bx: b.x, by: b.y, pad });
    }
  }
  const index = buildSpatialSegmentIndex(segs, 0, 24);
  function near(x, y) {
    let best = null, bestDist = Infinity;
    for (const seg of index.at(x, y)) {
      const q = distPointToSegment(x, y, seg.ax, seg.ay, seg.bx, seg.by);
      if (q.dist < bestDist) {
        bestDist = q.dist;
        best = {
          river: seg.river,
          dist: q.dist,
          t: q.t,
          px: q.px,
          py: q.py,
          width: mix(seg.a.width, seg.b.width, q.t),
          depth: mix(seg.a.depth, seg.b.depth, q.t),
          bed: mix(seg.a.bed, seg.b.bed, q.t),
          water: mix(seg.a.water, seg.b.water, q.t),
          s: mix(seg.a.s, seg.b.s, q.t),
          bank: seg.river.bank,
        };
      }
    }
    return best;
  }
  return { segs, near };
}

export function findCrossings(roads, rivers) {
  const crossings = [];
  for (const road of roads) {
    const rPts = road.samples;
    for (const river of rivers) {
      const vPts = river.samples;
      for (let i = 1; i < rPts.length; i++) {
        const ra = rPts[i - 1], rb = rPts[i];
        const rdx = rb.x - ra.x, rdy = rb.y - ra.y, rLen = Math.hypot(rdx, rdy);
        if (rLen < 1e-9) continue;
        for (let j = 1; j < vPts.length; j++) {
          const va = vPts[j - 1], vb = vPts[j];
          const hit = segmentIntersect2D([ra.x, ra.y], [rb.x, rb.y], [va.x, va.y], [vb.x, vb.y]);
          if (!hit) continue;
          const roadS = mix(ra.s, rb.s, hit.t);
          const riverS = mix(va.s, vb.s, hit.u);
          if (crossings.some(c => c.roadId === road.id && c.riverId === river.id && Math.abs(c.roadS - roadS) < 12)) continue;
          const vdx = vb.x - va.x, vdy = vb.y - va.y, vLen = Math.hypot(vdx, vdy) || 1;
          const ux = rdx / rLen, uy = rdy / rLen;
          const sinTheta = Math.max(0.35, Math.abs(ux * (vdy / vLen) - uy * (vdx / vLen)));
          const riverWidth = mix(va.width, vb.width, hit.u);
          const bearingDeg = ((Math.atan2(ux, uy) * RAD2DEG) % 360 + 360) % 360;
          crossings.push({
            roadId: road.id,
            riverId: river.id,
            road,
            river,
            x: hit.x,
            y: hit.y,
            ux,
            uy,
            bearingDeg,
            roadWidth: road.width,
            riverWidth,
            riverBank: river.bank,
            roadS,
            riverS,
            sinTheta,
            level: 0,
            bankDist: Math.min(13, (riverWidth / 2 + river.bank + 1.2) / sinTheta),
            reach: riverWidth / 2 + 12,
          });
        }
      }
    }
  }
  return crossings;
}

function insideAnyBasin(x, y, basins) {
  for (const b of basins) {
    if (x < b.shape.minX || x > b.shape.maxX || y < b.shape.minY || y > b.shape.maxY) continue;
    if (polySignedDistance(x, y, b.op.poly) <= 0) return true;
  }
  return false;
}

export function profileRivers(rivers, preRiverHeights, coords, basins, crossings) {
  for (const river of rivers) {
    const s = river.samples;
    const riverCrossings = crossings.filter(c => c.riverId === river.id);
    // Locate basin shoreline crossing if river enters a basin.
    let shoreIdx = -1;
    if (river.into === 'basin') {
      for (let i = 0; i < s.length; i++) {
        if (insideAnyBasin(s[i].x, s[i].y, basins)) { shoreIdx = i; break; }
      }
      if (shoreIdx < 0) shoreIdx = s.length - 1;
      river.shoreS = s[shoreIdx].s;
    }

    const mouthRun = 22;
    const bed = new Float64Array(s.length);
    for (let i = 0; i < s.length; i++) {
      const p = s[i];
      const g = coords.sampleGrid(preRiverHeights, p.x, p.y);
      // Freeboard keeps water below surrounding banks (required for bridge clearance) while staying > 0 inland.
      const freeboard = Math.min(0.75, Math.max(0.15, g - p.depth - 0.2));
      let b = g - p.depth - freeboard;
      for (const c of riverCrossings) {
        const dAlong = Math.abs(p.s - c.riverS);
        if (dAlong <= c.roadWidth / 2 + 12) {
          b = Math.min(b, c.level - BRIDGE_CLEARANCE - p.depth);
        }
      }
      if (river.into === 'basin') {
        const toShore = river.shoreS - p.s;
        if (toShore <= 0) {
          b = Math.min(b, g, -p.depth - 0.02 * (-toShore));
        } else if (toShore < mouthRun) {
          // Smoothly descend toward water=0 (bed=-depth) right at the shoreline.
          const t = smoothstep(0, mouthRun, toShore);
          const mouthCap = mix(-p.depth, b, t);
          b = Math.min(b, mouthCap);
        }
      }
      bed[i] = b;
    }

    // Force strictly downhill (at least 2 mm/m) by cutting only, never filling.
    for (let i = 1; i < s.length; i++) {
      const ds = Math.max(1e-3, s[i].s - s[i - 1].s);
      bed[i] = Math.min(bed[i], bed[i - 1] - MIN_SLOPE * ds);
    }

    // For rivers entering a basin, guarantee water reaches <= 0 at the shoreline (by cutting if needed, never filling).
    if (river.into === 'basin' && shoreIdx >= 0 && bed[shoreIdx] + s[shoreIdx].depth > 0) {
      const drop = bed[shoreIdx] + s[shoreIdx].depth;
      for (let i = shoreIdx; i < s.length; i++) bed[i] -= drop;
      // Blend cut upstream over mouthRun so bed stays smooth and downhill.
      for (let i = shoreIdx - 1; i >= 0; i--) {
        const dist = river.shoreS - s[i].s;
        if (dist >= mouthRun) break;
        const w = 1 - smoothstep(0, mouthRun, dist);
        bed[i] -= drop * w;
      }
      for (let i = 1; i < s.length; i++) {
        const ds = Math.max(1e-3, s[i].s - s[i - 1].s);
        bed[i] = Math.min(bed[i], bed[i - 1] - MIN_SLOPE * ds);
      }
    }

    for (let i = 0; i < s.length; i++) {
      s[i].bed = bed[i];
      s[i].water = bed[i] + s[i].depth;
    }
  }
}

export function carveRiverAt(x, y, baseH, riverIndex) {
  const q = riverIndex.near(x, y);
  if (!q) return { h: baseH, inChannel: false, inMouth: false, q: null };
  const half = q.width / 2;
  const reach = half + q.bank;
  if (q.dist >= reach) return { h: baseH, inChannel: false, inMouth: false, q };
  let carved;
  if (q.dist <= half) {
    carved = q.bed;
  } else {
    carved = mix(q.bed, baseH, smoothstep(half, reach, q.dist));
  }
  const h = Math.min(baseH, carved);
  const inMouth = q.river.into === 'basin' && q.river.shoreS !== null && (q.river.shoreS - q.s) <= 14;
  return { h, inChannel: q.dist <= half, inMouth, q };
}

export function carveRiversGrid(heights, coords, riverIndex) {
  const { width, height, cellX, cellY } = coords;
  const n = width * height;
  const inRiverChannel = new Uint8Array(n);
  const inRiverMouth = new Uint8Array(n);
  for (let j = 0; j < height; j++) {
    const y = cellY(j);
    for (let i = 0; i < width; i++) {
      const k = j * width + i;
      const res = carveRiverAt(cellX(i), y, heights[k], riverIndex);
      heights[k] = res.h;
      if (res.inChannel) inRiverChannel[k] = 1;
      if (res.inMouth) inRiverMouth[k] = 1;
    }
  }
  return { inRiverChannel, inRiverMouth };
}

export function buildRiverPatches(preRiverHeights, coords, rivers, riverIndex, basins) {
  const narrow = rivers.filter(r => r.minWidth < 4 * coords.cell);
  if (!narrow.length) return null;
  const { width, height, cell, west, north } = coords;
  const cellSet = new Set();
  const patchCells = [];
  const riverPatchCounts = new Map(narrow.map(r => [r.id, 0]));

  for (const r of narrow) {
    for (const p of r.samples) {
      const radius = p.width / 2 + r.bank + cell;
      const c0 = Math.max(0, Math.floor((p.x - radius - west) / cell - 0.5));
      const c1 = Math.min(width - 2, Math.ceil((p.x + radius - west) / cell - 0.5));
      const r0 = Math.max(0, Math.floor((north - (p.y + radius)) / cell - 0.5));
      const r1 = Math.min(height - 2, Math.ceil((north - (p.y - radius)) / cell - 0.5));
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          const cx = west + (col + 1) * cell;
          const cy = north - (row + 1) * cell;
          if (Math.hypot(cx - p.x, cy - p.y) > radius + cell * 0.75) continue;
          const key = row * width + col;
          if (!cellSet.has(key)) {
            cellSet.add(key);
            patchCells.push([row, col]);
            riverPatchCounts.set(r.id, (riverPatchCounts.get(r.id) || 0) + 1);
          }
        }
      }
    }
  }
  if (!patchCells.length) return null;
  patchCells.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const cellsBuf = Buffer.alloc(patchCells.length * 8);
  const hBuf = Buffer.alloc(patchCells.length * 25 * 4);
  let hOffset = 0;
  for (let k = 0; k < patchCells.length; k++) {
    const [row, col] = patchCells[k];
    cellsBuf.writeInt32LE(row, k * 8);
    cellsBuf.writeInt32LE(col, k * 8 + 4);
    for (let dr = 0; dr < 5; dr++) {
      const y = north - (row + 0.5) * cell - dr * cell / 4;
      for (let dc = 0; dc < 5; dc++) {
        const x = west + (col + 0.5) * cell + dc * cell / 4;
        const baseH = coords.sampleGrid(preRiverHeights, x, y);
        const res = carveRiverAt(x, y, baseH, riverIndex);
        let h = res.h;
        if (!res.inChannel && !res.inMouth && !insideAnyBasin(x, y, basins) && h < 0.3) h = 0.3;
        hBuf.writeFloatLE(h, hOffset);
        hOffset += 4;
      }
    }
  }

  const axes = {};
  const items = [];
  for (const r of narrow) {
    const xy_m = [], floor_m = [], s_m = [];
    for (const p of r.samples) {
      if (xy_m.length) {
        const prev = xy_m.at(-1);
        if (Math.hypot(coords.toGameEast(p.x) - prev[0], coords.toGameNorth(p.y) - prev[1]) <= 1e-6) continue;
      }
      xy_m.push([coords.toGameEast(p.x), coords.toGameNorth(p.y)]);
      floor_m.push(p.bed);
      s_m.push(p.s);
    }
    if (xy_m.length < 2) continue;
    axes[r.id] = { xy_m, floor_m, s_m, floor_width_m: (r.minWidth + r.maxWidth) / 2 };
    items.push({ id: r.id });
  }

  return {
    cellsBuf,
    hBuf,
    axes,
    items,
    totalCells: patchCells.length,
    riverPatchCounts,
  };
}
