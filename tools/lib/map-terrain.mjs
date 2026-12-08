// Declarative terrain evaluation: ops, landuse levels and paddy plots, and the +0.3 land floor.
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

// 4-connected grid walk (Amanatides-Woo) from the cell of a to the cell of b, so a dike never leaks diagonally.
function rasterSegment4(ax, ay, bx, by, coords, visit) {
  const { west, north, cell } = coords;
  let i = Math.floor((ax - west) / cell), j = Math.floor((north - ay) / cell);
  const i1 = Math.floor((bx - west) / cell), j1 = Math.floor((north - by) / cell);
  const fx = (ax - west) / cell, fy = (north - ay) / cell;
  const dx = (bx - ax) / cell, dy = -(by - ay) / cell;
  const stepI = Math.sign(dx), stepJ = Math.sign(dy);
  const tDeltaX = stepI ? Math.abs(1 / dx) : Infinity, tDeltaY = stepJ ? Math.abs(1 / dy) : Infinity;
  let tMaxX = stepI > 0 ? (i + 1 - fx) * tDeltaX : stepI < 0 ? (fx - i) * tDeltaX : Infinity;
  let tMaxY = stepJ > 0 ? (j + 1 - fy) * tDeltaY : stepJ < 0 ? (fy - j) * tDeltaY : Infinity;
  visit(i, j);
  const n = Math.abs(i1 - i) + Math.abs(j1 - j);
  for (let step = 0; step < n; step++) {
    const canX = i !== i1, canY = j !== j1;
    if (canX && (!canY || tMaxX < tMaxY)) { i += stepI || Math.sign(i1 - i); tMaxX += tDeltaX; }
    else { j += stepJ || Math.sign(j1 - j); tMaxY += tDeltaY; }
    visit(i, j);
  }
}

function shapeCellRange(shape, coords, pad) {
  const { width, height, cell } = coords;
  return {
    i0: Math.max(0, Math.floor((shape.minX - pad - coords.west) / cell)),
    i1: Math.min(width - 1, Math.ceil((shape.maxX + pad - coords.west) / cell)),
    j0: Math.max(0, Math.floor((coords.north - (shape.maxY + pad)) / cell)),
    j1: Math.min(height - 1, Math.ceil((coords.north - (shape.minY - pad)) / cell)),
  };
}

// Paddy plots are decided on the grid so every edge gets a bund cell and the water can never hang over lower ground:
// plot cells = centres inside the shape (later entries win); a plot cell with any of its 8 neighbours outside the plot
// is bund (grass, level + 0.25), and so are the 4-connected dike chains; the rest is paddy at exactly `level`.
// Non-paddy entries with a level flatten their shape as before but never touch plot cells.
export const BUND_RISE = 0.25;
const PADDY_BLEND = 2.0;
export function applyLanduseLevels(heights, landuse, coords, inBasin, minPaddyLevel) {
  const { width, height, cell, cellX, cellY } = coords;
  const n = width * height;
  const plotOf = new Int32Array(n); // entry index + 1 of the paddy plot owning the cell, 0 outside plots
  const isBund = new Uint8Array(n);
  const entries = landuse || [];
  const shapes = entries.map(e => prepareShape(e));

  for (let e = 0; e < entries.length; e++) {
    if (entries[e].class !== 'paddy') continue;
    const { i0, i1, j0, j1 } = shapeCellRange(shapes[e], coords, cell);
    for (let j = j0; j <= j1; j++) {
      const y = cellY(j);
      for (let i = i0; i <= i1; i++) {
        const k = j * width + i;
        if (!inBasin[k] && shapeSignedDistance(cellX(i), y, shapes[e]) <= 0) plotOf[k] = e + 1;
      }
    }
  }

  const paddies = [];
  for (let e = 0; e < entries.length; e++) {
    const entry = entries[e], shape = shapes[e];
    if (entry.class !== 'paddy') {
      if (entry.level === undefined) continue;
      const blend = 2.0;
      const { i0, i1, j0, j1 } = shapeCellRange(shape, coords, blend + cell);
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
      for (let j = j0; j <= j1; j++) {
        const y = cellY(j);
        for (let i = i0; i <= i1; i++) {
          const k = j * width + i;
          if (plotOf[k]) continue;
          const sd = shapeSignedDistance(cellX(i), y, shape);
          if (sd <= 0) heights[k] = target;
          else if (sd < blend) heights[k] = mix(target, heights[k], smoothstep(0, blend, sd));
        }
      }
      continue;
    }

    const own = e + 1;
    const { i0, i1, j0, j1 } = shapeCellRange(shape, coords, PADDY_BLEND + cell);
    const cells = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (plotOf[j * width + i] === own) cells.push(j * width + i);
    for (const k of cells) {
      const i = k % width, j = (k - i) / width;
      let edge = false;
      for (let dj = -1; dj <= 1 && !edge; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= width || nj >= height || plotOf[nj * width + ni] !== own) { edge = true; break; }
        }
      }
      if (edge) isBund[k] = 1;
    }
    for (const dike of entry.dikes || []) {
      for (let d = 1; d < dike.length; d++) {
        rasterSegment4(dike[d - 1][0], dike[d - 1][1], dike[d][0], dike[d][1], coords, (i, j) => {
          if (i < 0 || j < 0 || i >= width || j >= height) return;
          const k = j * width + i;
          if (plotOf[k] === own) isBund[k] = 1;
        });
      }
    }
    let bundCells = 0;
    for (const k of cells) if (isBund[k]) bundCells++;
    const paddyCells = cells.length - bundCells;
    if (paddyCells < 4) {
      throw new Error(`Invalid blueprint at landuse[${e}]: paddy plot keeps only ${paddyCells} paddy cells (needs 4); the plot is too small for the ${cell} m grid`);
    }
    let level = entry.level;
    if (level === undefined || level === 'auto') {
      let sum = 0;
      for (const k of cells) sum += heights[k];
      level = Math.max(minPaddyLevel, sum / cells.length);
    }
    // Store the exact float32 value so "same height" comparisons on the written grid hold bit for bit.
    level = Math.fround(level);
    const bundTop = Math.fround(level + BUND_RISE);
    for (const k of cells) heights[k] = isBund[k] ? bundTop : level;
    // Blend the ground just outside the plot towards the bund top so the plot sits in its terrain.
    for (let j = j0; j <= j1; j++) {
      const y = cellY(j);
      for (let i = i0; i <= i1; i++) {
        const k = j * width + i;
        if (plotOf[k] || inBasin[k]) continue;
        const sd = shapeSignedDistance(cellX(i), y, shape);
        if (sd > 0 && sd < PADDY_BLEND) heights[k] = mix(bundTop, heights[k], smoothstep(0, PADDY_BLEND, sd));
      }
    }
    paddies.push({ entry: e, level, paddyCells, bundCells });
  }
  return { plotOf, isBund, paddies };
}

// The land floor is shared by the main grid and the river-patch source so both agree wherever a patch meets the grid.
export const LAND_FLOOR = 0.3;
export const floorApplies = (inBasin, inChannel) => !inBasin && !inChannel;

export function applyLandFloor(heights, inBasin, inRiverChannel, grid) {
  let raised = 0, minH = Infinity, maxH = -Infinity;
  for (let k = 0; k < heights.length; k++) {
    if (floorApplies(inBasin[k], inRiverChannel[k]) && heights[k] < LAND_FLOOR) {
      heights[k] = LAND_FLOOR;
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
