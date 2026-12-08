// Declarative terrain evaluation: ops, landuse levels/bunds, house pads, and +0.3 land floor.
import {
  clamp, mix, smoothstep, DEG2RAD, fbm, valueNoise,
  prepareShape, shapeSignedDistance, polySignedDistance, polyBounds,
} from './map-geometry.mjs';

function smoothMin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function evalMassifRise(op, x, y, seed, salt) {
  const sd = polySignedDistance(x, y, op.poly);
  if (sd >= 0) return 0;
  const d = -sd;
  const round = op.round ?? 40;
  const tanSlope = Math.tan(op.slope * DEG2RAD);
  const raw = tanSlope * (d - round * (1 - Math.exp(-d / round)));
  let rise = smoothMin(raw, op.cap, op.cap * 0.14);
  if (op.relief && op.relief.amp > 0) {
    const { amp, wave } = op.relief;
    const frac = clamp(rise / Math.max(1, op.cap * 0.35), 0, 1);
    const broad = fbm(x / wave, y / wave, 2, seed, salt);
    const ridge = 1 - 2 * Math.abs(valueNoise(x / (wave * 1.25) + 7.3, y / (wave * 1.25) - 4.1, seed, salt + 31));
    const relief = amp * frac * (0.55 * broad + 0.45 * ridge);
    rise = clamp(rise + relief, 0, op.cap);
  }
  return Math.max(0, rise);
}

export function buildBaseTerrain(blueprint, coords) {
  const { width, height, cellX, cellY } = coords;
  const n = width * height;
  const heights = new Float32Array(n);
  const inBasin = new Uint8Array(n);
  const basinDist = new Float32Array(n);
  basinDist.fill(-1);
  const inMassif = new Uint8Array(n);
  const basins = [];
  const massifs = [];
  const seed = blueprint.seed | 0;
  const ops = blueprint.terrain || [];

  let idx = 0;
  while (idx < ops.length) {
    const op = ops[idx];
    if (op.op === 'massif') {
      // Group consecutive massif ops so overlapping ranges blend smoothly without double-stacking above maxCap.
      const group = [];
      while (idx < ops.length && ops[idx].op === 'massif') {
        const m = ops[idx];
        const b = polyBounds(m.poly);
        const entry = { op: m, salt: 1000 + idx * 53, ...b };
        group.push(entry);
        massifs.push(entry);
        idx++;
      }
      for (let j = 0; j < height; j++) {
        const y = cellY(j);
        for (let i = 0; i < width; i++) {
          const x = cellX(i);
          let sumP = 0, maxCap = 0, hits = 0, single = 0;
          for (const g of group) {
            if (x < g.minX || x > g.maxX || y < g.minY || y > g.maxY) continue;
            const r = evalMassifRise(g.op, x, y, seed, g.salt);
            if (r > 0) {
              inMassif[j * width + i] = 1;
              hits++;
              single = r;
              sumP += r ** 6;
              if (g.op.cap > maxCap) maxCap = g.op.cap;
            }
          }
          if (hits === 1) heights[j * width + i] += single;
          else if (hits > 1) heights[j * width + i] += Math.min(maxCap, sumP ** (1 / 6));
        }
      }
      continue;
    }

    if (op.op === 'plane') {
      const [ax, ay] = op.at ?? [0, 0];
      const [tx, ty] = op.tilt ?? [0, 0];
      for (let j = 0; j < height; j++) {
        const y = cellY(j), dy = y - ay;
        for (let i = 0; i < width; i++) {
          heights[j * width + i] = op.height + tx * (cellX(i) - ax) + ty * dy;
        }
      }
    } else if (op.op === 'noise') {
      const oct = op.octaves ?? 2;
      const salt = 200 + idx * 41;
      for (let j = 0; j < height; j++) {
        const y = cellY(j) / op.wave;
        for (let i = 0; i < width; i++) {
          heights[j * width + i] += op.amp * fbm(cellX(i) / op.wave, y, oct, seed, salt);
        }
      }
    } else if (op.op === 'mound') {
      const [cx, cy] = op.at;
      const [rx, ry] = op.radius;
      const rad = (op.rot ?? 0) * DEG2RAD;
      const co = Math.cos(rad), si = Math.sin(rad);
      const maxR = Math.max(rx, ry);
      const i0 = Math.max(0, Math.floor((cx - maxR - coords.west) / coords.cell) - 1);
      const i1 = Math.min(width - 1, Math.ceil((cx + maxR - coords.west) / coords.cell) + 1);
      const j0 = Math.max(0, Math.floor((coords.north - (cy + maxR)) / coords.cell) - 1);
      const j1 = Math.min(height - 1, Math.ceil((coords.north - (cy - maxR)) / coords.cell) + 1);
      const isDome = op.shape === 'dome';
      for (let j = j0; j <= j1; j++) {
        const dy = cellY(j) - cy;
        for (let i = i0; i <= i1; i++) {
          const dx = cellX(i) - cx;
          const u = dx * co - dy * si, v = dx * si + dy * co;
          const r = Math.hypot(u / rx, v / ry);
          if (r >= 1) continue;
          const f = isDome
            ? 0.5 * (1 + Math.cos(Math.PI * (r ** 1.4)))
            : 0.5 * (1 + Math.cos(Math.PI * r));
          heights[j * width + i] += op.height * f;
        }
      }
    } else if (op.op === 'basin') {
      const bank = op.bank ?? 10;
      const shape = prepareShape({ poly: op.poly });
      basins.push({ op, shape, depth: op.depth, shore: op.shore, bank });
      const pad = bank + coords.cell;
      const i0 = Math.max(0, Math.floor((shape.minX - pad - coords.west) / coords.cell));
      const i1 = Math.min(width - 1, Math.ceil((shape.maxX + pad - coords.west) / coords.cell));
      const j0 = Math.max(0, Math.floor((coords.north - (shape.maxY + pad)) / coords.cell));
      const j1 = Math.min(height - 1, Math.ceil((coords.north - (shape.minY - pad)) / coords.cell));
      for (let j = j0; j <= j1; j++) {
        const y = cellY(j);
        for (let i = i0; i <= i1; i++) {
          const x = cellX(i), k = j * width + i;
          const sd = polySignedDistance(x, y, op.poly);
          if (sd <= 0) {
            const d = -sd;
            const bed = mix(-0.05, -op.depth, smoothstep(0, op.shore, d));
            heights[k] = inBasin[k] ? Math.min(heights[k], bed) : bed;
            inBasin[k] = 1;
            if (d > basinDist[k]) basinDist[k] = d;
          } else if (sd < bank && !inBasin[k]) {
            const t = smoothstep(0, bank, sd);
            heights[k] = Math.min(heights[k], mix(0.25, heights[k], t));
          }
        }
      }
    } else if (op.op === 'flat') {
      const blend = op.blend ?? 6;
      const shape = prepareShape(op);
      const pad = blend + coords.cell;
      const i0 = Math.max(0, Math.floor((shape.minX - pad - coords.west) / coords.cell));
      const i1 = Math.min(width - 1, Math.ceil((shape.maxX + pad - coords.west) / coords.cell));
      const j0 = Math.max(0, Math.floor((coords.north - (shape.maxY + pad)) / coords.cell));
      const j1 = Math.min(height - 1, Math.ceil((coords.north - (shape.minY - pad)) / coords.cell));
      for (let j = j0; j <= j1; j++) {
        const y = cellY(j);
        for (let i = i0; i <= i1; i++) {
          const x = cellX(i), k = j * width + i;
          const sd = shapeSignedDistance(x, y, shape);
          if (sd <= 0) heights[k] = op.height;
          else if (blend > 0 && sd < blend) heights[k] = mix(op.height, heights[k], smoothstep(0, blend, sd));
        }
      }
    }
    idx++;
  }

  return { heights, inBasin, basinDist, inMassif, basins, massifs };
}

export function applyLanduseLevels(heights, landuse, coords) {
  const { width, height, cell, cellX, cellY } = coords;
  for (const entry of landuse || []) {
    if (entry.level === undefined && entry.bund === undefined) continue;
    const shape = prepareShape(entry);
    const blend = entry.bund !== undefined ? 1.5 : 2.0;
    const pad = blend + cell;
    const i0 = Math.max(0, Math.floor((shape.minX - pad - coords.west) / cell));
    const i1 = Math.min(width - 1, Math.ceil((shape.maxX + pad - coords.west) / cell));
    const j0 = Math.max(0, Math.floor((coords.north - (shape.maxY + pad)) / cell));
    const j1 = Math.min(height - 1, Math.ceil((coords.north - (shape.minY - pad)) / cell));
    let target = entry.level;
    if (target === 'auto') {
      let sum = 0, cnt = 0;
      for (let j = j0; j <= j1; j++) {
        const y = cellY(j);
        for (let i = i0; i <= i1; i++) {
          if (shapeSignedDistance(cellX(i), y, shape) <= 0) { sum += heights[j * width + i]; cnt++; }
        }
      }
      target = cnt > 0 ? sum / cnt : 0;
    }
    const bundSpan = entry.bund !== undefined ? Math.max(entry.bund, cell * 0.55) : 0;
    for (let j = j0; j <= j1; j++) {
      const y = cellY(j);
      for (let i = i0; i <= i1; i++) {
        const x = cellX(i), k = j * width + i;
        const sd = shapeSignedDistance(x, y, shape);
        if (target !== undefined) {
          if (sd <= 0) heights[k] = target;
          else if (sd < blend) heights[k] = mix(target, heights[k], smoothstep(0, blend, sd));
        }
        if (bundSpan > 0 && sd <= 0 && -sd <= bundSpan) {
          heights[k] += 0.25;
        }
      }
    }
  }
}

export function applyHousePads(heights, placements, coords) {
  const { width, height, cell, cellX, cellY } = coords;
  const padExtra = 1.5, blend = 2.0;
  for (const p of placements || []) {
    const hw = p.box.w / 2 + padExtra, hd = p.box.d / 2 + padExtra;
    const co = Math.cos(p.rotY), si = Math.sin(p.rotY);
    const radius = Math.hypot(hw + blend, hd + blend) + cell;
    const i0 = Math.max(0, Math.floor((p.designX - radius - coords.west) / cell));
    const i1 = Math.min(width - 1, Math.ceil((p.designX + radius - coords.west) / cell));
    const j0 = Math.max(0, Math.floor((coords.north - (p.designY + radius)) / cell));
    const j1 = Math.min(height - 1, Math.ceil((coords.north - (p.designY - radius)) / cell));
    let sum = 0, cnt = 0;
    for (let j = j0; j <= j1; j++) {
      const dy = cellY(j) - p.designY;
      for (let i = i0; i <= i1; i++) {
        const dx = cellX(i) - p.designX;
        const u = co * dx + si * dy, v = si * dx - co * dy;
        if (Math.abs(u) <= hw && Math.abs(v) <= hd) { sum += heights[j * width + i]; cnt++; }
      }
    }
    if (!cnt) continue;
    const meanH = sum / cnt;
    for (let j = j0; j <= j1; j++) {
      const dy = cellY(j) - p.designY;
      for (let i = i0; i <= i1; i++) {
        const dx = cellX(i) - p.designX, k = j * width + i;
        const u = co * dx + si * dy, v = si * dx - co * dy;
        const du = Math.max(0, Math.abs(u) - hw), dv = Math.max(0, Math.abs(v) - hd);
        if (du === 0 && dv === 0) heights[k] = meanH;
        else {
          const d = Math.hypot(du, dv);
          if (d < blend) heights[k] = mix(meanH, heights[k], smoothstep(0, blend, d));
        }
      }
    }
  }
}

export function applyLandFloor(heights, inBasin, inRiverChannel, grid) {
  let raised = 0, minH = Infinity, maxH = -Infinity;
  for (let k = 0; k < heights.length; k++) {
    if (!inBasin[k] && !inRiverChannel[k] && heights[k] < 0.3) {
      heights[k] = 0.3;
      raised++;
    }
    const h = heights[k];
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
    if (!Number.isFinite(h) || h < grid.minHeight || h > grid.maxHeight) {
      throw new Error(`Terrain height ${h.toFixed(3)} m at cell ${k} is outside [${grid.minHeight}, ${grid.maxHeight}]`);
    }
  }
  return { raised, minH, maxH };
}
