// Hillside tracks cut through a forest after the trees are placed (W2c-46, requirement WW31.2).
//
// Forest trees come from one seeded sequence, so a road, clearing or landuse change made before placement reshuffles
// almost every tree on the map. A track works on the placed trees instead: every tree away from it keeps its row.
//
// From a low overlook a road on a wooded slope lies behind the crowns in front of it (Suwa's east face is seen 15-19
// degrees down past 16-28 m trees), and a felled corridor alone stays hidden: in W2c-46 a 7 m corridor with every tree
// within 5.5 m felled showed no pixel of road. So trees whose crowns cross the sight lines from meta.overlook to the
// track are lowered under them, or felled where less than `view.floor` metres would be left. The opened floor is then
// darkened like canopy shade and low trees are planted back under the sight lines, so the slope still reads as forest
// (left as bright grass, the opening looked like a cleared hillside; a cleared front read as terraced fields before).
import { clamp, createRng, distPointToSegment, smoothstep } from './map-geometry.mjs';
import { SURFACE_CODE, SURFACE_NAMES } from './map-landuse.mjs';

// Defaults of the blueprint keys (map-validate.mjs lists the ranges).
const TRACK_DEFAULTS = Object.freeze({ clear: 1, tone: 1 });
const TRACK_VIEW_DEFAULTS = Object.freeze({ margin: 0.5, floor: 2 });
const TRACK_SHADE_DEFAULTS = Object.freeze({ radius: 6, dim: 0.6 });
const TRACK_FILL_DEFAULTS = Object.freeze({ spacing: 3, radius: 6, height: Object.freeze([3, 8]), gap: 2 });
// The game switches its whole bamboo layer off for a clump under 4 m, so a clump that would end lower is felled.
export const BAMBOO_MIN_HEIGHT = 4;
const BAMBOO = 5;
// Sight lines run to points this high over the track, at its middle and this far inside each edge.
const SAMPLE_LIFT = 0.3;
const EDGE_INSET = 0.8;
// A crown hides a sight line that passes within its radius plus this pad.
const CROWN_PAD = 0.3;
// Only what stands between the camera's own spot and the track itself can hide the track.
const NEAR_T = 0.02, FAR_T = 0.999;
// Half-width of the shade's fade (metres either side of its radius).
const SHADE_FADE = 2;
// Crown radius given to a planted tree, like the scatter's (map-placement.mjs) but allowed down to 1 m for low trees.
const plantedCrown = heightM => clamp(heightM * 0.17, 1, 5.5);

export function prepareTracks(blueprint) {
  return (blueprint.tracks || []).map(t => {
    const widths = Array.isArray(t.width) ? t.width : t.xy.slice(1).map(() => t.width);
    const legs = t.xy.slice(1).map((b, i) => ({ ax: t.xy[i][0], ay: t.xy[i][1], bx: b[0], by: b[1], half: widths[i] / 2 }));
    return {
      id: t.id,
      legs,
      clear: t.clear ?? TRACK_DEFAULTS.clear,
      tone: t.tone ?? TRACK_DEFAULTS.tone,
      view: t.view ? { ...TRACK_VIEW_DEFAULTS, ...t.view } : null,
      shade: t.shade ? { ...TRACK_SHADE_DEFAULTS, ...t.shade } : null,
      fill: t.fill ? { ...TRACK_FILL_DEFAULTS, ...t.fill } : null,
    };
  });
}

// Distance from (x, y) to the track's edge: negative on the track.
export function trackEdgeDistance(track, x, y) {
  let d = Infinity;
  for (const L of track.legs) d = Math.min(d, distPointToSegment(x, y, L.ax, L.ay, L.bx, L.by).dist - L.half);
  return d;
}

// Share of each grid cell the tracks cover (0..1, a one-cell ramp across the edge). The ground is painted from it
// before placement; it does not touch the surface classes, which decide where trees may stand.
export function trackCoverage(tracks, coords) {
  const { width: w, height: h, cell, cellX, cellY } = coords;
  const cover = new Float32Array(w * h);
  for (const t of tracks) {
    for (const L of t.legs) {
      const pad = L.half + cell;
      const i0 = Math.max(0, Math.floor((Math.min(L.ax, L.bx) - pad - coords.west) / cell));
      const i1 = Math.min(w - 1, Math.ceil((Math.max(L.ax, L.bx) + pad - coords.west) / cell));
      const j0 = Math.max(0, Math.floor((coords.north - Math.max(L.ay, L.by) - pad) / cell));
      const j1 = Math.min(h - 1, Math.ceil((coords.north - Math.min(L.ay, L.by) + pad) / cell));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const d = distPointToSegment(cellX(i), cellY(j), L.ax, L.ay, L.bx, L.by).dist;
          const c = clamp(0.5 - (d - L.half) / cell, 0, 1);
          const k = j * w + i;
          if (c > cover[k]) cover[k] = c;
        }
      }
    }
  }
  return cover;
}

// The overlook's eye in the design frame, or null when the blueprint has no free overlook (east, north, height).
export function overlookEye(blueprint) {
  const o = blueprint.meta?.overlook;
  if (!o || !['east', 'north', 'height'].every(k => Number.isFinite(o[k]))) return null;
  return { x: o.east, y: o.north, z: o.height };
}

// Points on the track the overlook must see: every metre along each leg, at the middle and inside each edge.
function viewSamples(track, coords, heights) {
  const pts = [];
  for (const L of track.legs) {
    const dx = L.bx - L.ax, dy = L.by - L.ay, len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const offs = L.half > EDGE_INSET ? [-(L.half - EDGE_INSET), 0, L.half - EDGE_INSET] : [0];
    const steps = Math.max(1, Math.ceil(len));
    for (let s = 0; s <= steps; s++) {
      for (const o of offs) {
        const x = L.ax + dx * s / steps + nx * o, y = L.ay + dy * s / steps + ny * o;
        pts.push(x, y, coords.sampleGrid(heights, x, y) + SAMPLE_LIFT);
      }
    }
  }
  return Float64Array.from(pts);
}

// Window of directions and distances from the eye that holds every sample (a crown outside it cannot hide one).
function viewWindow(eye, samples) {
  let cx = 0, cy = 0;
  for (let s = 0; s < samples.length; s += 3) { cx += samples[s] - eye.x; cy += samples[s + 1] - eye.y; }
  const len = Math.hypot(cx, cy) || 1;
  const ux = cx / len, uy = cy / len;
  let aMin = Infinity, aMax = -Infinity, dMax = 0;
  for (let s = 0; s < samples.length; s += 3) {
    const dx = samples[s] - eye.x, dy = samples[s + 1] - eye.y;
    const a = Math.atan2(ux * dy - uy * dx, ux * dx + uy * dy);
    aMin = Math.min(aMin, a); aMax = Math.max(aMax, a); dMax = Math.max(dMax, Math.hypot(dx, dy));
  }
  return {
    holds(x, y, r) {
      const dx = x - eye.x, dy = y - eye.y, d = Math.hypot(dx, dy);
      if (d > dMax || d < 1e-6) return false;
      const a = Math.atan2(ux * dy - uy * dx, ux * dx + uy * dy);
      const spread = Math.asin(Math.min(1, (r + CROWN_PAD) / d));
      return a >= aMin - spread && a <= aMax + spread;
    },
  };
}

// The tallest a tree at (x, y) on ground g with crown radius r may stand before its crown crosses a sight line.
function viewAllowance(eye, samples, x, y, g, r) {
  let best = Infinity;
  const qx = x - eye.x, qy = y - eye.y, reach2 = (r + CROWN_PAD) ** 2;
  for (let s = 0; s < samples.length; s += 3) {
    const px = samples[s] - eye.x, py = samples[s + 1] - eye.y;
    const t = (qx * px + qy * py) / (px * px + py * py);
    if (t <= NEAR_T || t >= FAR_T) continue;
    const ex = qx - px * t, ey = qy - py * t;
    if (ex * ex + ey * ey > reach2) continue;
    const a = eye.z + (samples[s + 2] - eye.z) * t - g;
    if (a < best) best = a;
  }
  return best;
}

// Fells, lowers and plants back trees for every track, in place on `vegRows` (authored trees first). An authored tree is
// never cut: one on the corridor fails the build, one across a sight line keeps hiding the track (move it instead).
// Returns per-track counts and the opened spots (felled or lowered trees) the ground shade is drawn around.
export function cutTracks(tracks, ctx) {
  const { coords, heights, vegRows, authoredCount, eye, canGrow, makeRow, seed } = ctx;
  const stats = [], opened = [];
  for (const [tIdx, track] of tracks.entries()) {
    const stat = { id: track.id, felled: 0, lowered: 0, planted: 0 };
    const spots = [];
    const n = vegRows.length;
    const px = new Float64Array(n), py = new Float64Array(n);
    for (let i = 0; i < n; i++) [px[i], py[i]] = coords.fromGame(vegRows[i][0], -vegRows[i][1]);
    const felled = new Uint8Array(n);
    const open = (i, cut) => {
      spots.push({ x: px[i], y: py[i], species: vegRows[i][6] });
      if (cut) { felled[i] = 1; stat.felled++; } else stat.lowered++;
    };

    // 1. The corridor: the track and `clear` metres beyond each edge.
    for (let i = 0; i < n; i++) {
      if (trackEdgeDistance(track, px[i], py[i]) > track.clear) continue;
      if (i < authoredCount) {
        throw new Error(`Authored tree trees[${i}] at (${px[i].toFixed(1)}, ${py[i].toFixed(1)}) stands on track "${track.id}"`);
      }
      open(i, true);
    }

    // 2. Crowns across the sight lines from the overlook: lowered under them, or felled below the floor.
    const samples = track.view && eye ? viewSamples(track, coords, heights) : null;
    if (samples) {
      const win = viewWindow(eye, samples);
      for (let i = authoredCount; i < n; i++) {
        if (felled[i]) continue;
        const row = vegRows[i];
        if (!win.holds(px[i], py[i], row[5])) continue;
        const target = viewAllowance(eye, samples, px[i], py[i], row[2], row[5]) - track.view.margin;
        if (row[4] <= target) continue;
        const bamboo = row[6] === BAMBOO;
        if (target < track.view.floor || (bamboo && target < BAMBOO_MIN_HEIGHT)) { open(i, true); continue; }
        if (!bamboo) row[5] = Math.max(row[5] * target / row[4], 1);
        row[4] = target;
        open(i, false);
      }
    }
    let k = 0;
    for (let i = 0; i < n; i++) if (!felled[i]) vegRows[k++] = vegRows[i];
    vegRows.length = k;

    // 3. Low trees planted back around the opened spots, off the track and under the sight lines.
    if (track.fill && spots.length) {
      const f = track.fill;
      const rng = createRng((seed ^ 0x2d71c5) + tIdx * 7919);
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const s of spots) { minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x); minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y); }
      minX -= f.radius; maxX += f.radius; minY -= f.radius; maxY += f.radius;
      const binSize = 8, bins = new Map();
      const addBin = (x, y, r) => {
        const key = `${Math.floor(x / binSize)},${Math.floor(y / binSize)}`;
        let list = bins.get(key);
        if (!list) bins.set(key, list = []);
        list.push({ x, y, r });
      };
      for (const row of vegRows) {
        const [x, y] = coords.fromGame(row[0], -row[1]);
        if (x >= minX - binSize && x <= maxX + binSize && y >= minY - binSize && y <= maxY + binSize) addBin(x, y, row[5]);
      }
      const crowded = (x, y, r) => {
        const bx = Math.floor(x / binSize), by = Math.floor(y / binSize);
        for (let j = by - 1; j <= by + 1; j++) {
          for (let i = bx - 1; i <= bx + 1; i++) {
            for (const o of bins.get(`${i},${j}`) || []) {
              const minD = 0.72 * (r + o.r);
              if ((x - o.x) ** 2 + (y - o.y) ** 2 < minD * minD) return true;
            }
          }
        }
        return false;
      };
      const tallest = f.height[1], floor = track.view ? track.view.floor : f.height[0];
      for (let y = maxY; y >= minY; y -= f.spacing) {
        for (let x = minX; x <= maxX; x += f.spacing) {
          // Three draws per grid point whatever happens to it, so a rejected point never shifts the next one.
          const cx = x + (rng() - 0.5) * 0.8 * f.spacing, cy = y + (rng() - 0.5) * 0.8 * f.spacing;
          const pick = f.height[0] + (f.height[1] - f.height[0]) * rng();
          let near = null, nearD = f.radius;
          for (const s of spots) {
            const d = Math.hypot(cx - s.x, cy - s.y);
            if (d <= nearD) { nearD = d; near = s; }
          }
          if (!near || trackEdgeDistance(track, cx, cy) <= f.gap || !canGrow(cx, cy)) continue;
          const g = coords.sampleGrid(heights, cx, cy);
          let heightM = pick;
          if (samples) heightM = Math.min(heightM, viewAllowance(eye, samples, cx, cy, g, plantedCrown(tallest)) - track.view.margin);
          if (heightM < floor) continue;
          const crown = plantedCrown(heightM);
          if (crowded(cx, cy, crown)) continue;
          const species = near.species === BAMBOO ? 0 : near.species;
          vegRows.push(makeRow(cx, cy, heightM, crown, species));
          addBin(cx, cy, crown);
          stat.planted++;
        }
      }
    }
    stats.push(stat);
    opened.push(spots);
  }
  return { stats, opened };
}

// After placement: the track becomes bare ground (soil) where it covers at least half a cell, and the forest floor
// around the opened spots is darkened like the shade of the crowns it lost.
export function finishTracks(tracks, coords, state, rgb, surfaceAreaM2, cut) {
  const { width: w, height: h, cell, cellX, cellY } = coords;
  const { surface, trackCover: cover, inBasin, inRiverChannel, plotOf, isRoadCell } = state;
  const cellArea = cell * cell;
  for (let k = 0; k < cover.length; k++) {
    if (cover[k] < 0.5 || inBasin[k] || inRiverChannel[k] || plotOf[k] || isRoadCell[k] || surface[k] === SURFACE_CODE.soil) continue;
    surfaceAreaM2[SURFACE_NAMES[surface[k]]] -= cellArea;
    surfaceAreaM2.soil += cellArea;
    surface[k] = SURFACE_CODE.soil;
  }
  // (W2c-46) A track with `tone` under 1 is painted that much darker, its edge cells by the share the track covers. In the road
  // colour the band stood as a lit ribbon over the shaded floor beside it, and the overlook's critics read it as floating.
  // Where tracks cross, a cell takes the darkest of their factors once, so it never goes under the lowest `tone` asked.
  const toned = new Map();
  for (const track of tracks) {
    if (!(track.tone < 1)) continue;
    const own = trackCoverage([track], coords);
    for (let k = 0; k < own.length; k++) {
      if (own[k] <= 0 || inBasin[k] || inRiverChannel[k] || plotOf[k] || isRoadCell[k]) continue;
      const f = 1 - (1 - track.tone) * own[k];
      if (f < (toned.get(k) ?? 1)) toned.set(k, f);
    }
  }
  for (const [k, f] of toned) for (let q = 0; q < 3; q++) rgb[k * 3 + q] = Math.round(rgb[k * 3 + q] * f);
  for (const [tIdx, track] of tracks.entries()) {
    const spots = cut.opened[tIdx];
    if (!track.shade || !spots.length) continue;
    const { radius, dim } = track.shade, reach = radius + SHADE_FADE;
    const weight = new Map();
    for (const s of spots) {
      const i0 = Math.max(0, Math.floor((s.x - reach - coords.west) / cell)), i1 = Math.min(w - 1, Math.ceil((s.x + reach - coords.west) / cell));
      const j0 = Math.max(0, Math.floor((coords.north - s.y - reach) / cell)), j1 = Math.min(h - 1, Math.ceil((coords.north - s.y + reach) / cell));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * w + i;
          if (surface[k] !== SURFACE_CODE.forest) continue;
          const wt = 1 - smoothstep(radius - SHADE_FADE, reach, Math.hypot(cellX(i) - s.x, cellY(j) - s.y));
          if (wt > (weight.get(k) ?? 0)) weight.set(k, wt);
        }
      }
    }
    for (const [k, wt] of weight) {
      const f = 1 - (1 - dim) * wt;
      for (let q = 0; q < 3; q++) rgb[k * 3 + q] = Math.round(rgb[k * 3 + q] * f);
    }
  }
}
