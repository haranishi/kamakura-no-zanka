// Surface class assignment (surface_class_u8.bin) and blended sRGB ground colouring (ground_rgb.bin).
import {
  clamp, mix, smoothstep, RAD2DEG, valueNoise, fbm,
  prepareShape, shapeSignedDistance, shapeContains, houseFootprint,
} from './map-geometry.mjs';
import { APRON_DEFAULTS } from './map-validate.mjs';

export const SURFACE_CODE = Object.freeze({
  sand: 0, mud: 1, grass: 2, forest: 3, soil: 4, rock: 5, gravel: 6, paddy: 7,
});
export const SURFACE_NAMES = Object.freeze([
  'sand', 'mud', 'grass', 'forest', 'soil', 'rock', 'gravel', 'paddy',
]);

// Starting palette taken from tools/worlds/kamakura-return.mjs ground swatches.
export const DEFAULT_GROUND = Object.freeze({
  sand:     [224, 208, 172],
  mud:      [182, 166, 134],
  grass:    [118, 128, 72],
  forest:   [66,  64,  44],
  soil:     [172, 146, 106],
  rock:     [128, 120, 96],
  gravel:   [146, 140, 126],
  paddy:    [104, 118, 66],
  road:     [198, 170, 128],
  lakeBed:  [74,  84,  70],
  riverbed: [70,  78,  60],
});

export function prepareClearing(c) {
  if (Array.isArray(c) && c.length === 3 && typeof c[0] === 'number') return prepareShape({ circle: c });
  if (Array.isArray(c)) return prepareShape({ poly: c });
  return prepareShape(c);
}

export function computeSlopes(heights, coords) {
  const { width: w, height: h, cell } = coords;
  const slopes = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const jm = Math.max(0, j - 1), jp = Math.min(h - 1, j + 1);
    const dySpan = (jp - jm) * cell;
    for (let i = 0; i < w; i++) {
      const im = Math.max(0, i - 1), ip = Math.min(w - 1, i + 1);
      const dxSpan = (ip - im) * cell;
      const dx = (heights[j * w + ip] - heights[j * w + im]) / dxSpan;
      const dy = (heights[jm * w + i] - heights[jp * w + i]) / dySpan;
      slopes[j * w + i] = Math.atan(Math.hypot(dx, dy)) * RAD2DEG;
    }
  }
  return slopes;
}

// Feathered outline: effective distance = signed distance + feather * n(x, y), n smooth value noise in [-1, 1] with a
// wavelength of max(6, 2.5 * feather) m, seeded per entry. Class where it is <= 0; colour fades across the band.
// Averaged value noise rarely leaves +-0.5, which would halve the band; a tanh stretch uses the full range smoothly.
const FEATHER_STRETCH = 2.2;
const stretchNoise = v => Math.tanh(FEATHER_STRETCH * v) / Math.tanh(FEATHER_STRETCH);
function featherField(feather, seed, salt) {
  if (!(feather > 0)) return { at: () => 0, weight: de => (de <= 0 ? 1 : 0) };
  const wave = Math.max(6, 2.5 * feather);
  return {
    at: (x, y) => feather * stretchNoise(fbm(x / wave, y / wave, 2, seed, salt)),
    weight: de => 1 - smoothstep(-feather / 2, feather / 2, de),
  };
}
const featherSalt = index => 9100 + index * 131;

export function buildSurfaceAndGround(blueprint, coords, state) {
  const { width: w, height: h, cell, cellX, cellY } = coords;
  const { heights, inBasin, basinDist, inMassif, inRiverChannel, inRiverMouth, isRoadCell, plotOf, isBund, housePlacements, trackCover } = state;
  const n = w * h;
  const slopes = computeSlopes(heights, coords);
  const surface = new Uint8Array(n);
  const clearings = (blueprint.forest?.clearings || []).map(prepareClearing);
  const forestRegions = (blueprint.forest?.regions || []).map(r => ({
    ...r,
    shape: Array.isArray(r.where) ? prepareShape({ poly: r.where }) : null,
  }));
  const pal = { ...DEFAULT_GROUND, ...(blueprint.ground || {}) };
  const byCode = SURFACE_NAMES.map(name => pal[name]);
  const seed = blueprint.seed | 0;
  // Painted ground colour before roads, rivers and the lake take over.
  const paint = new Float32Array(n * 3);

  // 1. Default cover: basin -> mud/sand; steep >= 38 deg -> rock; forest regions -> forest floor; else grass.
  for (let j = 0; j < h; j++) {
    const y = cellY(j);
    for (let i = 0; i < w; i++) {
      const x = cellX(i), k = j * w + i;
      if (inBasin[k]) {
        surface[k] = basinDist[k] <= 6 ? SURFACE_CODE.mud : SURFACE_CODE.sand;
      } else if (slopes[k] >= 38) {
        surface[k] = SURFACE_CODE.rock;
      } else {
        let inClearing = false;
        for (const cl of clearings) {
          if (shapeContains(x, y, cl)) { inClearing = true; break; }
        }
        let forested = false;
        if (!inClearing) {
          for (const r of forestRegions) {
            if (r.where === 'rest' && r.density < 100) continue;
            if (r.where === 'massifs' && inMassif[k]) { forested = true; break; }
            if (r.where === 'rest') { forested = true; break; }
            if (r.shape && shapeContains(x, y, r.shape)) { forested = true; break; }
          }
        }
        surface[k] = forested ? SURFACE_CODE.forest : SURFACE_CODE.grass;
      }
      const col = byCode[surface[k]];
      paint[k * 3] = col[0]; paint[k * 3 + 1] = col[1]; paint[k * 3 + 2] = col[2];
    }
  }

  // Paints one feathered shape (class + colour weight) over a cell box; `sdAt` is the shape's signed distance.
  const paintShape = (bounds, sdAt, field, cls, skip) => {
    const code = SURFACE_CODE[cls], col = pal[cls];
    const i0 = Math.max(0, Math.floor((bounds.minX - coords.west) / cell) - 1);
    const i1 = Math.min(w - 1, Math.ceil((bounds.maxX - coords.west) / cell) + 1);
    const j0 = Math.max(0, Math.floor((coords.north - bounds.maxY) / cell) - 1);
    const j1 = Math.min(h - 1, Math.ceil((coords.north - bounds.minY) / cell) + 1);
    for (let j = j0; j <= j1; j++) {
      const y = cellY(j);
      for (let i = i0; i <= i1; i++) {
        const x = cellX(i), k = j * w + i;
        if (skip(k)) continue;
        const de = sdAt(x, y) + field.at(x, y);
        if (de <= 0) surface[k] = code;
        const wt = field.weight(de);
        if (wt <= 0) continue;
        for (let q = 0; q < 3; q++) paint[k * 3 + q] = mix(paint[k * 3 + q], col[q], wt);
      }
    }
  };

  // 2. Explicit landuse entries in order (later entries win). Paddy plots were decided on the grid by the terrain
  // stage and are never painted over by other entries, so their water keeps its bunds.
  // Other entries skip plot cells, so painting every plot first is the same as painting them in order.
  const landuse = blueprint.landuse || [];
  for (let k = 0; k < n; k++) {
    if (!plotOf[k]) continue;
    surface[k] = isBund[k] ? SURFACE_CODE.grass : SURFACE_CODE.paddy;
    const col = pal[isBund[k] ? 'grass' : 'paddy'];
    paint[k * 3] = col[0]; paint[k * 3 + 1] = col[1]; paint[k * 3 + 2] = col[2];
  }
  for (let e = 0; e < landuse.length; e++) {
    const entry = landuse[e];
    if (entry.class === 'paddy') continue;
    const shape = prepareShape(entry);
    const feather = entry.feather ?? 0;
    const bounds = { minX: shape.minX - feather, maxX: shape.maxX + feather, minY: shape.minY - feather, maxY: shape.maxY + feather };
    paintShape(bounds, (x, y) => shapeSignedDistance(x, y, shape), featherField(feather, seed, featherSalt(e)), entry.class,
      k => inBasin[k] || plotOf[k] > 0);
  }

  // 2b. Worn ground around houses: a feathered entry shaped like the footprint grown by the apron radius.
  // It never overrides paddy plots, river channels or basins.
  if (blueprint.houses?.list?.length && housePlacements?.length) {
    const apron = { ...APRON_DEFAULTS, ...(blueprint.houses.apron || {}) };
    for (let idx = 0; idx < housePlacements.length; idx++) {
      const fp = houseFootprint(housePlacements[idx].box, coords);
      const b = fp.bounds(apron.radius + apron.feather);
      paintShape(b, (x, y) => fp.signedDistance(x, y, apron.radius),
        featherField(apron.feather, seed, featherSalt(landuse.length + idx)), apron.class,
        k => inBasin[k] || plotOf[k] > 0 || inRiverChannel[k]);
    }
  }

  // 3. River channels and roads.
  for (let k = 0; k < n; k++) {
    if (inRiverChannel[k] && !inBasin[k]) {
      surface[k] = inRiverMouth[k] ? SURFACE_CODE.mud : SURFACE_CODE.gravel;
    }
    if (isRoadCell[k] && !inBasin[k] && !inRiverChannel[k]) {
      surface[k] = SURFACE_CODE.soil;
    }
  }

  // 4. Build ground_rgb.bin: painted colour (lake, riverbed and road win) -> 1-cell border blend -> noise + slope shading.
  const raw = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    let col;
    if (inBasin[k] && heights[k] <= 0) {
      const d = -heights[k];
      const t1 = smoothstep(0.3, 2.0, d);
      const t2 = smoothstep(1.8, 5.0, d);
      col = [0, 1, 2].map(q => mix(mix(pal.mud[q], pal.sand[q], t1), pal.lakeBed[q], t2));
    } else if (inRiverChannel[k]) {
      col = pal.riverbed;
    } else if (isRoadCell[k]) {
      col = pal.road;
    } else {
      col = [paint[k * 3], paint[k * 3 + 1], paint[k * 3 + 2]];
      // A track (map-tracks.mjs) takes the road colour, its edge cells by the share of them it covers.
      const c = trackCover ? trackCover[k] : 0;
      if (c > 0) col = col.map((v, q) => mix(v, pal.road[q], c));
    }
    raw[k * 3] = col[0];
    raw[k * 3 + 1] = col[1];
    raw[k * 3 + 2] = col[2];
  }

  const rgb = Buffer.alloc(n * 3);
  for (let j = 0; j < h; j++) {
    const y = cellY(j);
    const jm = Math.max(0, j - 1), jp = Math.min(h - 1, j + 1);
    for (let i = 0; i < w; i++) {
      const x = cellX(i), k = j * w + i;
      const im = Math.max(0, i - 1), ip = Math.min(w - 1, i + 1);
      const gain = (1 + 0.06 * valueNoise(x / 40, y / 40, seed, 501)) * (1 - 0.16 * smoothstep(10, 45, slopes[k]));
      // Weighted 3x3 blend (~1 cell radius) softens class transitions without blurring out narrow roads.
      const r0 = jm * w, r1 = j * w, r2 = jp * w;
      for (let q = 0; q < 3; q++) {
        const avg = (
          raw[(r0 + im) * 3 + q] + 2 * raw[(r0 + i) * 3 + q] + raw[(r0 + ip) * 3 + q] +
          2 * raw[(r1 + im) * 3 + q] + 4 * raw[(r1 + i) * 3 + q] + 2 * raw[(r1 + ip) * 3 + q] +
          raw[(r2 + im) * 3 + q] + 2 * raw[(r2 + i) * 3 + q] + raw[(r2 + ip) * 3 + q]
        ) / 16;
        rgb[k * 3 + q] = Math.round(clamp(avg * gain, 0, 255));
      }
    }
  }

  // Area statistics per surface class (m^2).
  const cellArea = cell * cell;
  const counts = new Uint32Array(SURFACE_NAMES.length);
  for (let k = 0; k < n; k++) counts[surface[k]]++;
  const surfaceAreaM2 = {};
  for (let c = 0; c < SURFACE_NAMES.length; c++) surfaceAreaM2[SURFACE_NAMES[c]] = counts[c] * cellArea;

  return { surface, rgb, slopes, surfaceAreaM2 };
}
