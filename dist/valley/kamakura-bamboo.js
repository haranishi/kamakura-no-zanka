// Pure bamboo grove rules: row validation, deterministic culm layout, LOD policy, far cells and selection.
// No Three.js, DOM, randomness or clock access. Coordinates: x east, y up, z south, metres.
export const BAMBOO = Object.freeze({
  species: 5,                         // sourceSpecies code in veg_f32.bin
  heightMin: 4, heightMax: 18,        // m: accepted clump culm height range
  radiusMin: 0.6, radiusMax: 3,       // m: accepted clump radius range
  culmsMin: 4, culmsMax: 9,           // culms per clump (moso/madake bundle)
  baseDiaMin: 0.04, baseDiaMax: 0.09, // m: base culm thickness (4 to 9 cm), tapering upward
  topTaper: 0.22,                     // ratio: upper culm diameter relative to base
  heightSpread: 0.12,                 // ratio: +-12% height variation per culm around the clump row
  leanMin: 0.02, leanMax: 0.065,      // rad: subtle outward culm lean from vertical, increasing toward edge
  archMin: 0.045, archMax: 0.115,     // height ratio: graceful horizontal tip arch in upper third
  crownStart: 0.45,                   // height ratio: side branches and leaf sprays begin around 45% height
  yellowShare: 0.18,                  // ratio: older yellowish culms mixed among fresh green culms
  near: 55, nearLight: 35,            // m: near-level outer distance (standard / light)
  mid: 450, midLight: 280,            // m: mid-level outer distance (standard / light)
  far: 2400, farLight: 1800,          // m: far-level outer distance (standard / light)
  nearBlend: 10,                      // m: dithered hand-over band between near and mid
  midBlend: 40,                       // m: dithered hand-over band between mid and far
  farFade: 160,                       // m: soft fade-out at outer far distance
  farCell: 24,                        // m: cell edge for merging clumps into distant bamboo bands
  nearMaxCulms: 2200,                 // culms: near culm cap (standard), keeping 6,000 clumps <= 260k tris
  nearMaxCulmsLight: 1000,            // culms: near culm cap (light)
  midMaxClumps: 5800,                 // clumps: mid clump cap (standard)
  midMaxClumpsLight: 2400,            // clumps: mid clump cap (light)
  farMaxCells: 2400,                  // cells: far 24 m cell cap (standard)
  farMaxCellsLight: 1200,             // cells: far 24 m cell cap (light)
  adaptDistance: 0.15,                // ratio: range contraction per quality step 0..2
  colliderScale: 0.6,                 // clump radius ratio: walking collider circle radius
  spatialCell: 64,                    // m: spatial bucket size for viewer queries
  moveThreshold: 3,                   // m: viewer movement before re-selecting near/mid sets
  maxTriangles: 260000,               // triangles: submitted triangle budget at 6,000 clumps inside a grove
  maxDraws: 5,                        // draws: maximum main-pass draw calls (shadows excluded)
});

const B = BAMBOO;
const GOLDEN_ANGLE = 2.399963229728653;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const fract = v => v - Math.floor(v);
const smoothstep = (a, b, x) => {
  if (b <= a) return x >= b ? 1 : 0;
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const gridKey = (gx, gz) => (gz + 1048576) * 2097152 + (gx + 1048576);

export function bambooHash(a, b, salt = 0) {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(salt | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function bambooEnabled(search = '') {
  const q = new URLSearchParams(search);
  return q.get('bamboo') !== '0' && q.get('layers') !== '0';
}

export function bambooDebug(search = '') {
  return new URLSearchParams(search).get('bamboodebug') === '1';
}

// W2c-46: the middle level drawn so that a grove reads as bamboo from the overlook (culms held to a visible width, the
// dim inside of the grove between them, the leaves kept to the tops). On by default; `&bamboo2=0` draws the earlier cards.
export function bamboo2Enabled(search = '') {
  return new URLSearchParams(search).get('bamboo2') !== '0';
}

export function bambooPolicy(quality = 'standard', step = 0) {
  const light = quality === 'light';
  const s = clamp(Number.isFinite(step) ? Math.round(step) : 0, 0, 3);
  const scale = 1 - s * B.adaptDistance;
  const mid = (light ? B.midLight : B.mid) * scale;
  const far = (light ? B.farLight : B.far) * scale;
  const midMaxClumps = Math.round((light ? B.midMaxClumpsLight : B.midMaxClumps) * (1 - s * 0.15));
  const farMaxCells = Math.round((light ? B.farMaxCellsLight : B.farMaxCells) * (1 - s * 0.15));
  if (s >= 3) {
    // At the cheapest step drop the near level and draw mid from 0 m so nothing that collides is ever hidden.
    return Object.freeze({
      quality: light ? 'light' : 'standard',
      step: 3,
      near: 0,
      mid,
      farStart: mid,
      far,
      nearBlend: 0,
      midBlend: B.midBlend,
      farFade: B.farFade,
      nearMaxCulms: 0,
      midMaxClumps,
      farMaxCells,
    });
  }
  const near = (light ? B.nearLight : B.near) * scale;
  return Object.freeze({
    quality: light ? 'light' : 'standard',
    step: s,
    near,
    mid,
    farStart: mid,
    far,
    nearBlend: B.nearBlend,
    midBlend: B.midBlend,
    farFade: B.farFade,
    nearMaxCulms: Math.round((light ? B.nearMaxCulmsLight : B.nearMaxCulms) * (1 - s * 0.2)),
    midMaxClumps,
    farMaxCells,
  });
}

// Extract and validate species-5 bamboo rows from the decoded veg table; all other species are ignored.
export function extractBamboo(vegRows) {
  if (!vegRows || !vegRows.length) return [];
  const clumps = [];
  for (let i = 0; i < vegRows.length; i++) {
    const row = vegRows[i];
    if (!row || row.sourceSpecies !== B.species) continue;
    const tag = row.id ?? i;
    if (!Number.isFinite(row.x) || !Number.isFinite(row.z)) {
      throw new RangeError(`Invalid bamboo position at row ${tag}: (${row.x}, ${row.z})`);
    }
    if (!Number.isFinite(row.height) || row.height < B.heightMin || row.height > B.heightMax) {
      throw new RangeError(`Invalid bamboo height_m at row ${tag}: ${row.height} (expected ${B.heightMin}..${B.heightMax})`);
    }
    if (!Number.isFinite(row.crown) || row.crown < B.radiusMin || row.crown > B.radiusMax) {
      throw new RangeError(`Invalid bamboo crown_radius_m at row ${tag}: ${row.crown} (expected ${B.radiusMin}..${B.radiusMax})`);
    }
    const yaw = row.yaw ?? 0;
    if (!Number.isFinite(yaw)) {
      throw new RangeError(`Invalid bamboo yaw_rad at row ${tag}: ${row.yaw}`);
    }
    const variant = row.variant ?? 0;
    if (!Number.isInteger(variant) || variant < 0 || variant > 3) {
      throw new RangeError(`Invalid bamboo variant at row ${tag}: ${row.variant} (expected integer 0..3)`);
    }
    const tint = row.tint ?? 0;
    if (!Number.isFinite(tint) || Math.abs(tint) > 1) {
      throw new RangeError(`Invalid bamboo tint at row ${tag}: ${row.tint} (expected -1..1)`);
    }
    const phase = row.phase ?? 0;
    if (!Number.isFinite(phase) || phase < 0 || phase > 1) {
      throw new RangeError(`Invalid bamboo wind_phase at row ${tag}: ${row.phase} (expected 0..1)`);
    }
    const lean = row.lean ?? 0;
    if (!Number.isFinite(lean) || Math.abs(lean) > Math.PI / 2) {
      throw new RangeError(`Invalid bamboo lean_rad at row ${tag}: ${row.lean}`);
    }
    const rank = row.rank ?? 0;
    if (!Number.isFinite(rank) || rank < 0 || rank > 1) {
      throw new RangeError(`Invalid bamboo thin_rank at row ${tag}: ${row.rank} (expected 0..1)`);
    }
    if (row.tier !== undefined && (!Number.isInteger(row.tier) || row.tier < 0 || row.tier > 2)) {
      throw new RangeError(`Invalid bamboo tier at row ${tag}: ${row.tier} (expected integer 0..2)`);
    }
    clumps.push({
      id: tag,
      x: row.x,
      z: row.z,
      y: 0,
      yaw,
      height: row.height,
      radius: row.crown,
      variant,
      tint,
      phase,
      lean,
      rank,
      insideA: true,
    });
  }
  return clumps;
}

// Deterministic culm layout for one clump: 4..9 spaced slender culms inside clump.radius, leaning outward and arching at top.
export function culmLayout(clump) {
  const sx = Math.round(clump.x * 100);
  const sz = Math.round(clump.z * 100);
  const baseSalt = ((clump.id | 0) * 131 + (clump.variant | 0) * 17) | 0;
  const rFrac = clamp((clump.radius - B.radiusMin) / (B.radiusMax - B.radiusMin), 0, 1);
  const countNoise = bambooHash(sx, sz, baseSalt + 3);
  const count = clamp(Math.round(4.4 + rFrac * 3.8 + (countNoise - 0.5) * 2.0), B.culmsMin, B.culmsMax);
  const culms = [];
  for (let i = 0; i < count; i++) {
    const salt = baseSalt + Math.imul(i + 1, 97);
    const h0 = bambooHash(sx, sz, salt + 1);
    const h1 = bambooHash(sx, sz, salt + 5);
    const h2 = bambooHash(sx, sz, salt + 11);
    const h3 = bambooHash(sx, sz, salt + 17);
    const h4 = bambooHash(sx, sz, salt + 23);
    const h5 = bambooHash(sx, sz, salt + 29);
    const h6 = bambooHash(sx, sz, salt + 37);
    const h7 = bambooHash(sx, sz, salt + 43);

    const height = clump.height * (1 + (h0 * 2 - 1) * B.heightSpread);
    const hNorm = clamp((height - B.heightMin) / (B.heightMax - B.heightMin), 0, 1);
    const baseDia = B.baseDiaMin + (B.baseDiaMax - B.baseDiaMin) * clamp(hNorm * 0.6 + h1 * 0.4, 0, 1);
    // Keep roots well spread inside the clump footprint (never bursting from one point like a broom).
    const maxR = Math.max(0.08, clump.radius - baseDia * 0.6);
    const radialNorm = Math.sqrt((i + 0.52) / count);
    const r = clamp(radialNorm * maxR * (0.76 + 0.24 * h2), maxR * 0.18, maxR);
    const theta = clump.yaw + i * GOLDEN_ANGLE + (h3 - 0.5) * 0.52;
    const ox = Math.cos(theta) * r;
    const oz = Math.sin(theta) * r;

    // Lean outward from the clump centre (jitter <= 0.22 rad keeps outward dot product > 0.97).
    const outwardAngle = Math.atan2(oz, ox) + (h4 - 0.5) * 0.42;
    const leanDirX = Math.cos(outwardAngle);
    const leanDirZ = Math.sin(outwardAngle);
    const edgeFactor = clamp(r / Math.max(clump.radius, 0.01), 0, 1);
    const lean = clamp(
      (B.leanMin + (B.leanMax - B.leanMin) * (0.35 + 0.65 * edgeFactor)) * (0.8 + 0.4 * h5) + Math.abs(clump.lean) * 0.25,
      B.leanMin,
      B.leanMax * 1.45,
    );
    const arch = B.archMin + (B.archMax - B.archMin) * (0.4 + 0.6 * edgeFactor) * (0.75 + 0.5 * h6);
    const old = h7 < B.yellowShare;
    const tone = 0.9 + 0.2 * bambooHash(sx, sz, salt + 53);
    const crownStart = B.crownStart + (bambooHash(sx, sz, salt + 61) - 0.5) * 0.06;
    const phase = (clump.phase + bambooHash(sx, sz, salt + 67) * 0.35) % 1;
    const seed = bambooHash(sx, sz, salt + 73);

    culms.push({
      index: i,
      ox,
      oz,
      height,
      baseDia,
      leanDirX,
      leanDirZ,
      leanAngle: outwardAngle,
      lean,
      arch,
      crownStart,
      old,
      tone,
      phase,
      seed,
    });
  }
  return culms;
}

// Screen-space dither twin of the GLSL fragment/depth shaders.
export function bambooDither(fx, fy) {
  return fract(52.9829189 * fract(fx * 0.06711056 + fy * 0.00583715));
}

// Smooth [0..1] dither weights for each level at horizontal distance d under policy.
export function bambooLevelWeights(distance, policy = bambooPolicy()) {
  const d = Math.max(0, distance);
  const nh = policy.nearBlend * 0.5;
  const mh = policy.midBlend * 0.5;
  const hasNear = policy.near > 0;
  const nearLeave = hasNear ? smoothstep(policy.near - nh, policy.near + nh, d) : 1;
  const near = hasNear ? 1 - nearLeave : 0;
  const midEnter = hasNear ? nearLeave : 1;
  const midLeave = smoothstep(policy.mid - mh, policy.mid + mh, d);
  const mid = midEnter * (1 - midLeave);
  const farEnter = midLeave;
  const farLeave = smoothstep(policy.far - policy.farFade, policy.far, d);
  const far = farEnter * (1 - farLeave);
  return { near, mid, far };
}

// Exact JS twin of the pixel-level complementary dither hand-over rule in the colour and depth shaders:
// in each band (w = farther level's weight, 0..1), the nearer level keeps dither >= w and the farther keeps dither < w.
export function bambooPixelLevels(distance, fx, fy, policy = bambooPolicy(), farDistance = distance, farReach = 0) {
  const d = Math.max(0, distance);
  const dither = bambooDither(fx, fy);
  const nh = policy.nearBlend * 0.5;
  const mh = policy.midBlend * 0.5;
  const hasNear = policy.near > 0;
  const nearLeave = hasNear ? smoothstep(policy.near - nh, policy.near + nh, d) : 1;
  const near = hasNear && !(nearLeave > 0 && (nearLeave >= 1 || dither < nearLeave));
  const midEnter = hasNear ? nearLeave : 1;
  const midLeave = smoothstep(policy.mid - mh, policy.mid + mh, d);
  const mid = !(midEnter < 1 && (midEnter <= 0 || dither >= midEnter))
    && !(midLeave > 0 && (midLeave >= 1 || dither < midLeave));
  // The far level is one mound for a whole cell: it enters by the distance of its farthest clump (`farReach` metres beyond
  // the mound's centre at `farDistance` at most), so no clump of the cell leaves the middle level before the mound is drawn.
  const fd = Math.max(0, farDistance);
  const farEnter = smoothstep(policy.mid - mh, policy.mid + mh, fd + farReach);
  const farLeave = smoothstep(policy.far - policy.farFade, policy.far, fd);
  const far = !(farEnter < 1 && (farEnter <= 0 || dither >= farEnter))
    && !(farLeave > 0 && (farLeave >= 1 || dither < farLeave));
  return { near, mid, far, dither };
}

export function bambooLevelFor(distance, policy = bambooPolicy()) {
  const w = bambooLevelWeights(distance, policy);
  return { near: w.near > 0, mid: w.mid > 0, far: w.far > 0, weights: w };
}

// Merge clumps into fixed 24 m cells anchored at world zero; every clump belongs to exactly one cell.
export function buildBambooFarCells(clumps, cellSize = B.farCell) {
  if (!(cellSize > 0) || !Number.isFinite(cellSize)) throw new RangeError('Invalid bamboo far cell size');
  const buckets = new Map();
  for (const c of clumps) {
    const cx = Math.floor(c.x / cellSize);
    const cz = Math.floor(c.z / cellSize);
    const key = `${cx},${cz}`;
    let b = buckets.get(key);
    if (!b) {
      b = { key, cx, cz, clumps: [], sumX: 0, sumZ: 0, minY: Infinity, sumH: 0, sumR: 0, sumTint: 0, maxH: 0 };
      buckets.set(key, b);
    }
    b.clumps.push(c);
    b.sumX += c.x;
    b.sumZ += c.z;
    b.minY = Math.min(b.minY, c.y ?? 0);
    b.sumH += c.height;
    b.sumR += c.radius;
    b.sumTint += c.tint ?? 0;
    if (c.height > b.maxH) b.maxH = c.height;
  }
  const keys = [...buckets.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const cells = [];
  for (const key of keys) {
    const b = buckets.get(key);
    const n = b.clumps.length;
    const x = b.sumX / n;
    const z = b.sumZ / n;
    let span = 0, reach = 0;
    for (const c of b.clumps) {
      const off = Math.hypot(c.x - x, c.z - z);
      reach = Math.max(reach, off);
      span = Math.max(span, off + c.radius * 1.15);
    }
    // Keep sparse cells compact and dense cells broad enough to form a continuous grove band on slopes.
    const radius = clamp(Math.max(span, (b.sumR / n) * 1.45), cellSize * 0.16, cellSize * 0.85);
    const meanH = b.sumH / n;
    const height = meanH * 0.82 + b.maxH * 0.18;
    const yaw = bambooHash(b.cx, b.cz, 911) * Math.PI * 2;
    const seed = bambooHash(b.cx, b.cz, 947);
    const variant = Math.floor(bambooHash(b.cx, b.cz, 977) * 3);
    cells.push({
      key,
      cx: b.cx,
      cz: b.cz,
      x,
      y: b.minY,
      z,
      height,
      radius,
      reach,
      count: n,
      tint: b.sumTint / n,
      yaw,
      seed,
      variant,
    });
  }
  return cells;
}

export function bambooCircles(clumps) {
  const out = [];
  for (const c of clumps) {
    if (c.insideA === false) continue;
    out.push({
      x: c.x,
      z: c.z,
      r: c.radius * B.colliderScale,
      height: c.height,
      excludeRadius: c.radius,
      kind: 'bamboo',
    });
  }
  return out;
}

export function prepareBamboo(vegRows, terrain = null) {
  const clumps = extractBamboo(vegRows);
  if (!clumps.length) return null;
  const grid = new Map();
  const cell = B.spatialCell;
  let totalCulms = 0;
  for (let i = 0; i < clumps.length; i++) {
    const c = clumps[i];
    c.idx = i;
    c.y = terrain?.heightAt ? terrain.heightAt(c.x, c.z) : 0;
    c.insideA = terrain?.insideA ? terrain.insideA(c.x, c.z) : true;
    const culms = culmLayout(c);
    c.culmCount = culms.length;
    c.culms = culms;
    totalCulms += culms.length;
    const key = gridKey(Math.floor(c.x / cell), Math.floor(c.z / cell));
    let list = grid.get(key);
    if (!list) grid.set(key, list = []);
    list.push(i);
  }
  const farCells = buildBambooFarCells(clumps, B.farCell);
  const circles = bambooCircles(clumps);
  const scratch = {
    candIdx: new Int32Array(clumps.length),
    candDist: new Float64Array(clumps.length),
    farIdx: new Int32Array(farCells.length),
    farDist: new Float64Array(farCells.length),
  };
  return { clumps, totalCulms, farCells, grid, circles, scratch };
}

export function createBambooSelection() {
  return {
    nearClumps: [],
    nearCulms: 0,
    midClumps: [],
    farCells: [],
    effectiveNear: 0,
    effectiveMid: 0,
    midFadeStart: 0,
    midFadeEnd: 0,
    farFadeStart: 0,
    farFadeEnd: 0,
    droppedNear: 0,
    droppedMid: 0,
    droppedFar: 0,
  };
}

function candAfter(ia, ib, dist, clumps) {
  const da = dist[ia], db = dist[ib];
  if (da !== db) return da > db;
  const ca = clumps[ia], cb = clumps[ib];
  if (ca.rank !== cb.rank) return ca.rank > cb.rank;
  return ca.id > cb.id;
}

function sortCandidates(idx, dist, count, clumps) {
  if (count <= 1) return;
  for (let start = (count >> 1) - 1; start >= 0; start--) {
    let root = start;
    for (;;) {
      let child = (root << 1) + 1;
      if (child >= count) break;
      if (child + 1 < count && candAfter(idx[child + 1], idx[child], dist, clumps)) child++;
      if (!candAfter(idx[child], idx[root], dist, clumps)) break;
      const tmp = idx[root]; idx[root] = idx[child]; idx[child] = tmp;
      root = child;
    }
  }
  for (let end = count - 1; end > 0; end--) {
    const tmp = idx[end]; idx[end] = idx[0]; idx[0] = tmp;
    let root = 0;
    for (;;) {
      let child = (root << 1) + 1;
      if (child >= end) break;
      if (child + 1 < end && candAfter(idx[child + 1], idx[child], dist, clumps)) child++;
      if (!candAfter(idx[child], idx[root], dist, clumps)) break;
      const t = idx[root]; idx[root] = idx[child]; idx[child] = t;
      root = child;
    }
  }
}

function farAfter(ia, ib, dist, farCells) {
  const da = dist[ia], db = dist[ib];
  if (da !== db) return da > db;
  const fa = farCells[ia], fb = farCells[ib];
  if (fa.cx !== fb.cx) return fa.cx > fb.cx;
  return fa.cz > fb.cz;
}

function sortFarCells(idx, dist, count, farCells) {
  if (count <= 1) return;
  for (let start = (count >> 1) - 1; start >= 0; start--) {
    let root = start;
    for (;;) {
      let child = (root << 1) + 1;
      if (child >= count) break;
      if (child + 1 < count && farAfter(idx[child + 1], idx[child], dist, farCells)) child++;
      if (!farAfter(idx[child], idx[root], dist, farCells)) break;
      const tmp = idx[root]; idx[root] = idx[child]; idx[child] = tmp;
      root = child;
    }
  }
  for (let end = count - 1; end > 0; end--) {
    const tmp = idx[end]; idx[end] = idx[0]; idx[0] = tmp;
    let root = 0;
    for (;;) {
      let child = (root << 1) + 1;
      if (child >= end) break;
      if (child + 1 < end && farAfter(idx[child + 1], idx[child], dist, farCells)) child++;
      if (!farAfter(idx[child], idx[root], dist, farCells)) break;
      const t = idx[root]; idx[root] = idx[child]; idx[child] = t;
      root = child;
    }
  }
}

export function selectBamboo(prepared, pos, policy = bambooPolicy(), out = null) {
  const res = out || createBambooSelection();
  const nearClumps = res.nearClumps;
  const midClumps = res.midClumps;
  const farCells = res.farCells;
  nearClumps.length = 0;
  midClumps.length = 0;
  farCells.length = 0;
  const mh = policy.midBlend * 0.5;
  if (!prepared || !prepared.clumps.length) {
    res.nearCulms = 0;
    res.effectiveNear = policy.near;
    res.effectiveMid = policy.mid;
    res.midFadeStart = Math.max(0, policy.mid - mh);
    res.midFadeEnd = policy.mid + mh;
    res.farFadeStart = policy.far - policy.farFade;
    res.farFadeEnd = policy.far;
    res.droppedNear = 0;
    res.droppedMid = 0;
    res.droppedFar = 0;
    return res;
  }

  const px = pos.x, pz = pos.z;
  const clumps = prepared.clumps;
  const allFar = prepared.farCells;
  const scratch = prepared.scratch;
  const candIdx = scratch.candIdx;
  const candDist = scratch.candDist;
  const farIdx = scratch.farIdx;
  const farDist = scratch.farDist;

  const hasNear = policy.near > 0 && policy.nearMaxCulms > 0;
  const nh = hasNear ? policy.nearBlend * 0.5 : 0;
  const midMaxDist = policy.mid + mh;
  const midMaxSq = midMaxDist * midMaxDist;
  const cell = B.spatialCell;
  const minX = Math.floor((px - midMaxDist) / cell), maxX = Math.floor((px + midMaxDist) / cell);
  const minZ = Math.floor((pz - midMaxDist) / cell), maxZ = Math.floor((pz + midMaxDist) / cell);
  let candCount = 0;
  for (let gz = minZ; gz <= maxZ; gz++) {
    for (let gx = minX; gx <= maxX; gx++) {
      const dx = Math.max(gx * cell - px, 0, px - (gx + 1) * cell);
      const dz = Math.max(gz * cell - pz, 0, pz - (gz + 1) * cell);
      if (dx * dx + dz * dz > midMaxSq) continue;
      const list = prepared.grid.get(gridKey(gx, gz));
      if (!list) continue;
      for (let li = 0; li < list.length; li++) {
        const ci = list[li];
        const c = clumps[ci];
        const d = Math.hypot(c.x - px, c.z - pz);
        if (d <= midMaxDist) {
          candIdx[candCount++] = ci;
          candDist[ci] = d;
        }
      }
    }
  }
  sortCandidates(candIdx, candDist, candCount, clumps);

  let nearCulms = 0, droppedNear = 0, saturatedNearDist = Infinity;
  if (hasNear) {
    const nearLimit = policy.near + nh;
    for (let i = 0; i < candCount; i++) {
      const ci = candIdx[i];
      const d = candDist[ci];
      if (d > nearLimit) break;
      const c = clumps[ci];
      if (nearCulms + c.culmCount <= policy.nearMaxCulms) {
        nearClumps.push(c);
        nearCulms += c.culmCount;
      } else {
        if (saturatedNearDist === Infinity) saturatedNearDist = d;
        droppedNear++;
      }
    }
  }
  // When an ultra-dense grove fills the near culm budget inside policy.near, move the handover
  // inward to the saturated edge so every remaining clump renders smoothly at the mid level.
  const effectiveNear = hasNear
    ? (saturatedNearDist < Infinity ? Math.max(nh + 2, saturatedNearDist - nh) : policy.near)
    : 0;
  const nearFadeEnd = hasNear ? effectiveNear + nh : 0;
  const midEnterMin = hasNear ? Math.max(0, effectiveNear - nh) : 0;

  let droppedMid = 0, saturatedMidDist = Infinity;
  for (let i = 0; i < candCount; i++) {
    const ci = candIdx[i];
    const d = candDist[ci];
    if (d < midEnterMin) continue;
    if (d > midMaxDist) break;
    if (midClumps.length < policy.midMaxClumps) {
      midClumps.push(clumps[ci]);
    } else {
      if (saturatedMidDist === Infinity) saturatedMidDist = d;
      droppedMid++;
    }
  }
  // When the mid clump cap is reached inside policy.mid, move the mid->far handover inward to where
  // the mid level stops so far cells take over with no gap.
  let midFadeStart, midFadeEnd;
  if (saturatedMidDist < Infinity) {
    midFadeEnd = Math.max(nearFadeEnd + 2, saturatedMidDist);
    midFadeStart = Math.max(nearFadeEnd, midFadeEnd - policy.midBlend);
  } else {
    midFadeStart = Math.max(nearFadeEnd, policy.mid - mh);
    midFadeEnd = Math.max(midFadeStart + 1, policy.mid + mh);
  }
  const effectiveMid = (midFadeStart + midFadeEnd) * 0.5;

  // A far cell is wanted from where its farthest clump starts to leave the middle level, out to the far distance.
  const farEnterMin = Math.max(0, midFadeStart);
  let farCount = 0;
  for (let i = 0; i < allFar.length; i++) {
    const fc = allFar[i];
    const d = Math.hypot(fc.x - px, fc.z - pz);
    if (d + fc.reach >= farEnterMin && d <= policy.far) {
      farIdx[farCount++] = i;
      farDist[i] = d;
    }
  }
  const farMax = policy.farMaxCells ?? B.farMaxCells;
  if (farCount > farMax) sortFarCells(farIdx, farDist, farCount, allFar);
  const farKeep = farCount < farMax ? farCount : farMax;
  for (let i = 0; i < farKeep; i++) farCells.push(allFar[farIdx[i]]);
  const droppedFar = farCount - farKeep;
  // Where the cap drops cells, the far level fades out by the nearest of them instead of stopping at an edge.
  const farFadeEnd = droppedFar > 0 ? Math.max(midFadeEnd + 2, farDist[farIdx[farKeep]]) : policy.far;
  const farFadeStart = Math.max(midFadeEnd, farFadeEnd - policy.farFade);

  res.nearCulms = nearCulms;
  res.effectiveNear = effectiveNear;
  res.effectiveMid = effectiveMid;
  res.midFadeStart = midFadeStart;
  res.midFadeEnd = midFadeEnd;
  res.farFadeStart = farFadeStart;
  res.farFadeEnd = farFadeEnd;
  res.droppedNear = droppedNear;
  res.droppedMid = droppedMid;
  res.droppedFar = droppedFar;
  return res;
}
