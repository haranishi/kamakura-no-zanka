import { surfaceWeights } from '../../dist/valley/kamakura-surface.js';
import { png } from './png.mjs';

// UE shares the layer names even where class 7 represents rice paddies.
export const surfaceClasses = ['sand', 'wet', 'grass', 'forest', 'soil', 'rock', 'gravel', 'riverbed']
  .map((name, code) => ({
    code, name, mask: `mask_${name}.png`,
    footstep: Object.entries(surfaceWeights(code)).find(([, weight]) => weight)[0],
  }));

export function describeWorld({ meta, heights }, size = 2017) {
  if (!Number.isSafeInteger(size) || size < 2) throw Error('--size must be an integer >= 2');
  const { grid, height, world } = meta;
  const east = grid.width * grid.cell_m / 2, north = grid.height * grid.cell_m / 2;
  const spacing_east_m = 2 * east / (size - 1), spacing_north_m = 2 * north / (size - 1);
  const metres = v => height.min_m + v / 65535 * (height.max_m - height.min_m);
  let lo = 65535, hi = 0;
  for (const v of heights) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const min_m = metres(lo), max_m = metres(hi);
  const up = min_m < -250 || max_m > 250 ? Math.round((min_m + max_m) / 2) : 0;
  return {
    id: world, grid, bounds_m: { west: -east, east, south: -north, north },
    height: { min_m, max_m, encoding_min_m: height.min_m, encoding_max_m: height.max_m },
    landscape: { size, origin_m: { east: -east, north: -north, up },
      spacing_east_m, spacing_north_m, ...(east === north && { spacing_m: spacing_east_m }),
      column: 'north', row: 'east' },
  };
}

// Raster [row, col] runs west -> east, south -> north. Source samples are
// half a cell inside the extent. Extend the edge sample across the outer half cell.
function axis(count, size, reverse = false) {
  return Array.from({ length: size }, (_, i) => {
    const p = (reverse ? size - 1 - i : i) * count / (size - 1) - .5;
    const x = Math.min(count - 1, Math.max(0, p)), a = Math.floor(x);
    return { a, b: Math.min(count - 1, a + 1), left: Math.max(0, a - 1),
      right: Math.min(count - 1, a + 2), t: x - a };
  });
}

// Catmull-Rom on the original 2 m samples, without road patches or bridge decks.
function cubic(values, start, { left, a, b, right, t }) {
  const p = values[start + left], q = values[start + a], r = values[start + b], s = values[start + right];
  return q + .5 * t * (r - p + t * (2*p - 5*q + 4*r - s + t * (3*(q-r) + s-p)));
}

export function heightField(data, size, up = describeWorld(data, size).landscape.origin_m.up) {
  const { meta: { grid, height }, heights } = data;
  const east = axis(grid.width, size), north = axis(grid.height, size, true);
  const strip = new Float64Array(grid.height);
  const raw = Buffer.alloc(size * size * 2), preview = Buffer.alloc(size * size);
  let clamped = 0;
  for (let row = 0; row < size; row++) {
    for (let y = 0; y < grid.height; y++) strip[y] = cubic(heights, y * grid.width, east[row]);
    for (let col = 0; col < size; col++) {
      const v = cubic(strip, 0, north[col]) / 65535;
      const h = height.min_m + v * (height.max_m - height.min_m);
      const code = Math.round(32768 + 128 * (h - up)), k = row * size + col;
      if (code < 0 || code > 65535) clamped++;
      raw.writeUInt16LE(Math.max(0, Math.min(code, 65535)), 2 * k);
      preview[k] = Math.round(Math.max(0, Math.min(1, v)) * 255);
    }
  }
  return { raw, preview, clamped };
}

// Bilinear interpolation of one-hot classes blends across one cell (2 m).
// Resample each plane separately to bound peak memory regardless of class count.
function resample(src, { width, height }, size, channels) {
  const east = axis(width, size), north = axis(height, size, true);
  const dst = Buffer.alloc(size * size * channels);
  const line = new Float64Array(height * channels);
  for (let row = 0, k = 0; row < size; row++) {
    const { a, b, t } = east[row];
    for (let y = 0; y < height; y++) {
      for (let c = 0; c < channels; c++) {
        const off = y * width * channels + c;
        line[y * channels + c] = src[off + a * channels] * (1-t) + src[off + b * channels] * t;
      }
    }
    for (const n of north) {
      for (let c = 0; c < channels; c++) {
        dst[k++] = Math.round(line[n.a * channels + c] * (1-n.t) + line[n.b * channels + c] * n.t);
      }
    }
  }
  return dst;
}

// How far the banks soak in, 0..1 on the raster: 1.6-2.8 m on the land side, .8 m into the river.
const REACH = 2.8;

function bankSoak(banks, { bounds_m: { west, south }, landscape: { spacing_east_m, spacing_north_m } }, size) {
  const soak = new Float32Array(size * size);
  for (const { side, xyz_m: [[ae, an], [be, bn]] } of banks) {
    const e = be - ae, n = bn - an, length2 = e*e + n*n;
    if (!length2) continue;
    const outward = side === 'left' ? 1 : -1;
    const index = (v, origin, spacing) => (v - origin) / spacing;
    const rows = [Math.min(ae, be) - REACH, Math.max(ae, be) + REACH].map(v => index(v, west, spacing_east_m));
    const cols = [Math.min(an, bn) - REACH, Math.max(an, bn) + REACH].map(v => index(v, south, spacing_north_m));
    for (let row = Math.max(0, Math.ceil(rows[0])); row <= Math.min(size - 1, rows[1]); row++) {
      for (let col = Math.max(0, Math.ceil(cols[0])); col <= Math.min(size - 1, cols[1]); col++) {
        const x = west + row * spacing_east_m - ae, y = south + col * spacing_north_m - an;
        const t = Math.max(0, Math.min(1, (x*e + y*n) / length2));
        const d = Math.hypot(x - e*t, y - n*t), land = (y*e - x*n) * outward >= 0;
        const reach = REACH - .6 + .6 * Math.sin(.37 * (x + ae) + .21 * (y + an));
        const v = Math.min(1, land ? reach - d : 1 - d / .8), k = row * size + col;
        if (v > soak[k]) soak[k] = v;
      }
    }
  }
  return soak;
}

export function* groundImages(data, size, banks = []) {
  const { meta: { grid }, surface, ground } = data;
  if (surface.some(v => v >= surfaceClasses.length)) throw Error('surface_class_u8.bin: unknown code');
  const soak = banks.length ? bankSoak(banks, describeWorld(data, size), size) : null;
  for (const { code, name, mask } of surfaceClasses) {
    const samples = surface.map(v => v === code ? 255 : 0);
    const plane = resample(samples, grid, size, 1);
    soak?.forEach((v, k) => {
      if (v) plane[k] = Math.round(plane[k] * (1 - v) + (name === 'wet' ? 255 * v : 0));
    });
    yield [mask, png(size, plane)];
  }
  yield ['ground_color.png', png(1024, resample(ground, grid, 1024, 3), 3)];
}
