// Pure private-placement decoding, filtering and bounded spatial selection. No scene state.
import { TREES } from './config.js';
import { lodMembership } from './tree-lod.js';
import { pathRadius } from './kamakura-ground-path.js';
import { pickShape, vegSpread } from './kamakura-tree-forms.js';
export const VEG_FIELDS = ['x_east_m', 'z_south_m', 'y_up_m', 'yaw_rad', 'height_m', 'crown_radius_m', 'species', 'tier', 'variant', 'tint', 'wind_phase', 'lean_rad', 'thin_rank', 'reserved_13', 'reserved_14', 'reserved_15'];
export const TREE_NAMES = ['cedar', 'zelkova', 'pine', 'maple', 'sapling', 'shrub'];
export function decodeVeg(info, buffer, count = info?.count) {
  if (info?.schema !== 'kz-veg-web/0.1' || info.file !== 'veg_f32.bin' || info.encoding !== 'float32-le (N,16)' ||
      !Number.isInteger(count) || count < 0 || count > 2e6 || count !== info.count ||
      JSON.stringify(info.fields) !== JSON.stringify(VEG_FIELDS) || buffer.byteLength !== count * 64) throw new Error('木のデータ形式・長さが不正です');
  const view = new DataView(buffer), items = [];
  for (let i = 0; i < count; i++) {
    const v = Array.from({ length: 16 }, (_, k) => view.getFloat32(i * 64 + k * 4, true));
    if (!v.every(Number.isFinite) || ![6, 7, 8].every((k, j) => Number.isInteger(v[k]) && v[k] >= 0 && v[k] <= [6, 2, 3][j]) ||
        v[4] <= 0 || v[5] < 0 || Math.abs(v[9]) > 1 || [10, 12].some(k => v[k] < 0 || v[k] > 1)) throw new Error('木の配置が不正です');
    items.push({ id: i, x: v[0], z: v[1], yaw: v[3], height: v[4], crown: v[5], sourceSpecies: v[6], tier: v[7], variant: v[8], tint: v[9], phase: v[10], lean: v[11], rank: v[12] });
  }
  return items;
}
export const treesEnabled = search => new URLSearchParams(search).get('trees') !== '0';
// W2c-9r1 veg: the near trunk bows, the middle trunk is one straight prism. Entering early (inside the near model's
// opaque range) drew it as a pale dithered ghost beside the trunk. It now steps in over one quarter of a blend as the near
// trunk starts to leave. A wider window (a full blend) left both trunks partly transparent for metres: against bright ground
// or sky the trunk read as a see-through band at 50-54 m (found by the R1 review), worse than the ghost it replaced.
// `&vtrunk=0` restores the shared enter-early window for A/B comparison.
export const vegTrunkHandover = search => new URLSearchParams(search).get('vtrunk') !== '0';
export const vegTrunkLod = ({ lod: [a, b], blend: w }) => [a, a + w / 4, b, b + 2 * w];
const smooth = (a, b, d) => { const t = Math.max(0, Math.min(1, (d - a) / (b - a))); return t * t * (3 - 2 * t); };
// W2c-39b: a tree crossing an LOD band (or the far edge of the range) folds in or out instead of dissolving. On this
// GPU (Apple, ANGLE Metal) alpha-to-coverage turns every part alpha into a fixed 2x2 screen door; a static overlook kept
// whole trees in it as dotted see-through patches. Each part now folds toward its own pivot (tufts, clusters, fans, limbs),
// a trunk toward its axis and a far board toward its middle, so both levels stay opaque in the band (`&vfold=0`: dissolve).
export const vegFoldEnabled = search => new URLSearchParams(search).get('vfold') !== '0';
// The keep factor of a part: the dissolve weight it replaces (the uLod window times the fade past the range).
export function vegFoldKeep(distance, [x0, x1, z0, z1], range) {
  return (x0 < 0 ? 1 : smooth(x0, x1, distance)) * (z0 < 0 ? 1 : 1 - smooth(z0, z1, distance)) * (1 - smooth(range, range + 5, distance));
}
// W2c-39b: alpha-to-coverage with 4 samples dithers any alpha between the quarter steps over a 2x2 pixel pattern; at leaf
// edges that left rows of dots. Rounding the coverage alpha to quarters keeps the 5 edge levels and drops the pattern
// (`&vcov=0` keeps the dither). Measured in headless Chrome: a quarter step +-1/32 resolves to one sample count.
export const vegCoverageStepsEnabled = search => new URLSearchParams(search).get('vcov') !== '0';
export const VEG_COVERAGE_STEPS = 4;
// W2c-39b: the crown's rim gaps close when seen from above (kamakura-crown-look.js CROWN_GAP_ABOVE; `&vgap=0` keeps them).
export const vegGapAboveEnabled = search => new URLSearchParams(search).get('vgap') !== '0';
// W2c-40: the near model hands over to the middle one by the camera's straight-line distance to the tree's foot, not the
// distance along the ground. From an overlook 30-40 m above the trees, a tree 49 m away along the ground stood 62 m away and
// was still drawn as the near model, whose loose tufts seen from above read as a torn crown with the ground through it (the
// left edge of the Onakage overlook, two critics). On foot the two distances differ by centimetres. The middle/far band, the
// range and the far boards keep the ground distance. Folding only (`&vfold=0` keeps main's dissolve); `&vnear3d=0`: ground.
export const vegNear3dEnabled = search => new URLSearchParams(search).get('vnear3d') !== '0';
// Height the camera may rise or sink after a selection with no hole in the near band: the stand trees are chosen again only
// when the camera moves 5 m along the ground (kamakura-stand-view.js), not when it climbs.
export const VEG_NEAR3D_SLACK = 16;
// Level membership (as lodMembership) with the near band on the straight-line distance for any camera height within
// `slack` of this one: `ground` is the distance along the ground, `rise` the camera's height above the tree's foot.
export function vegMembership(ground, rise, { lod: [a, b], blend: w }, margin = 6, slack = VEG_NEAR3D_SLACK) {
  const h = Number.isFinite(rise) ? Math.abs(rise) : 0, low = Math.hypot(ground, Math.max(0, h - slack)), high = Math.hypot(ground, h + slack);
  return [low - margin < a + 2 * w, high + margin > a - 2 * w && ground - margin < b + 2 * w, ground + margin > b - 2 * w];
}
// [near trunk, middle trunk] weights as the shader evaluates them (the near model leaves over a..a+2w).
export function vegTrunkWeights(distance, policy, handover = true) {
  const [a, b] = policy.lod, w = policy.blend, [x0, x1, z0, z1] = handover ? vegTrunkLod(policy) : [a - 2 * w, a, b, b + 2 * w];
  return [1 - smooth(a, a + 2 * w, distance), smooth(x0, x1, distance) * (1 - smooth(z0, z1, distance))];
}
// The ground under a tree decides how much sun its leaves get: a slope that faces the sun is brighter, one that faces away is
// darker. Seen in real Chrome and in a review against the concept: every hillside carried the same light, so the ridges did not
// read against each other and the hills were one flat mass. The gain is measured against level ground, which keeps its colour.
export const VEG_SLOPE = Object.freeze({ probe: 14, strength: .55, min: .58, max: 1.32 }); // m: half-span of the height samples / share / gain limits
export const vegSlopeEnabled = search => new URLSearchParams(search).get('vslope') !== '0';
// sun: unit vector towards the sun with x east, y up, z south (THREE.Vector3 or a plain object).
export function vegSlopeShade(heightAt, x, z, sun, C = VEG_SLOPE) {
  const p = C.probe, dx = (heightAt(x + p, z) - heightAt(x - p, z)) / (2 * p), dz = (heightAt(x, z + p) - heightAt(x, z - p)) / (2 * p);
  const lit = Math.max(0, (-dx * sun.x + sun.y - dz * sun.z) / Math.hypot(dx, 1, dz));
  return Math.max(C.min, Math.min(C.max, 1 + C.strength * (lit - sun.y) / Math.max(.05, sun.y)));
}
export function mapVeg(item, look = null) {
  const species = [1, 2, 0, 1, 5, null, 3][item.sourceSpecies];
  if (item.tier !== 0 || species === null) return null;
  const name = TREE_NAMES[species], activeLook = look && typeof look === 'object' ? look : null, adult = species < 4;
  const shape = adult && activeLook?.forms ? pickShape(species, item.x, item.z, TREES.variants) : Math.min(item.variant, (TREES.variants[name] ?? 1) - 1);
  const linear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  const hex = TREES.palette[name][0].slice(1), gain = 1 + .12 * item.tint;
  const color = [0, 2, 4].map((k, j) => linear(parseInt(hex.slice(k, k + 2), 16) / 255) * gain * (item.sourceSpecies === 0 ? [.50, .55, .61][j] : 1));
  const out = { ...item, species, shape, color };
  if (adult && activeLook?.spread > 0) {
    const spread = vegSpread(item.x, item.z, activeLook.spread);
    out.kzWidth = spread.width;
    out.kzGain = spread.gain;
  }
  return out;
}
const key = (x, z) => `${x},${z}`;
// Bounds are indexed too, so exclusions do not scan every house for every tree.
function insert(grid, value, minX, maxX, minZ, maxZ, cell = 256) {
  for (let x = Math.floor(minX / cell); x <= Math.floor(maxX / cell); x++) for (let z = Math.floor(minZ / cell); z <= Math.floor(maxZ / cell); z++) {
    const k = key(x, z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(value);
  }
}
function nearHouse(b, p) {
  const c = Math.cos(b.rotY), s = Math.sin(b.rotY), dx = p.x - b.x, dz = p.z - b.z;
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.w / 2), Math.max(0, Math.abs(dx * s + dz * c) - b.d / 2)) <= 1;
}
function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}
export function vegExclusions(terrain, { boxes = [], paths = {}, spawn, pathMargin = 2.5, spawnMargin = 3, probe } = {}) {
  const obstacles = new Map(), routes = new Map();
  for (const b of boxes) { const r = Math.hypot(b.w, b.d) / 2 + 1; insert(obstacles, b, b.x - r, b.x + r, b.z - r, b.z + r); }
  for (const p of Object.values(paths)) for (let i = 1; i < p.xyz_m.length; i++) {
    const a = { x: p.xyz_m[i - 1][0], z: -p.xyz_m[i - 1][1] }, b = { x: p.xyz_m[i][0], z: -p.xyz_m[i][1] };
    // Preserve optional caller padding (grass roots), measured from each route's edge.
    const radius = pathRadius(p), margin = radius === 2.5 ? pathMargin : radius + (pathMargin - 2.5);
    insert(routes, { a, b, margin }, Math.min(a.x, b.x) - margin, Math.max(a.x, b.x) + margin, Math.min(a.z, b.z) - margin, Math.max(a.z, b.z) + margin, 16);
  }
  return item => {
    const k = key(Math.floor(item.x / 256), Math.floor(item.z / 256));
    return (obstacles.get(k) || []).some(b => nearHouse(b, item)) ? 'house'
      : (routes.get(key(Math.floor(item.x / 16), Math.floor(item.z / 16))) || []).some(({ a, b, margin }) => {
        if (probe) probe.segments++;
        return segmentDistance(item, a, b) <= margin;
      }) ? 'path'
      : spawn && Math.hypot(item.x - spawn.x, item.z - spawn.z) <= spawnMargin ? 'spawn'
      : terrain.waterAt(item.x, item.z) > 0 || terrain.heightAt(item.x, item.z) <= 0 ? 'water' : null;
  };
}
export function prepareVeg(items, terrain, options = {}) {
  const exclude = options.exclude || vegExclusions(terrain, options);
  const records = [], active = [], excluded = { house: 0, path: 0, spawn: 0, water: 0 }, grid = new Map(); let insideA = 0;
  for (const raw of items) {
    const item = options.look ? mapVeg(raw, options.look) : mapVeg(raw); if (!item) continue;
    const reason = exclude(item);
    item.excluded = reason; records.push(item);
    if (reason) { excluded[reason]++; continue; }
    item.y = terrain.heightAt(item.x, item.z); item.insideA = terrain.insideA(item.x, item.z);
    if (item.insideA) insideA++;
    active.push(item); insert(grid, item, item.x, item.x, item.z, item.z);
  }
  return { records, active, grid, excluded, insideA };
}
export function nearbyVeg(grid, pos, radius) {
  const items = []; let cells = 0;
  for (let x = Math.floor((pos.x - radius) / 256); x <= Math.floor((pos.x + radius) / 256); x++) for (let z = Math.floor((pos.z - radius) / 256); z <= Math.floor((pos.z + radius) / 256); z++) {
    const dx = Math.max(x * 256 - pos.x, 0, pos.x - (x + 1) * 256), dz = Math.max(z * 256 - pos.z, 0, pos.z - (z + 1) * 256);
    if (Math.hypot(dx, dz) > radius) continue;
    const bucket = grid.get(key(x, z)); if (bucket) { cells++; items.push(...bucket); }
  }
  return { items, cells };
}
// A map may ask for single trees further out (meta.veg_policy). On a compact designed map the hills stand 700–1,400 m from the
// overlook: at the default 450 m every hill tree is a rounded clump, and the forest reads as gumdrops. The far level is one
// baked board per tree, so tens of thousands are cheap; the two near levels keep their limits.
// One world is open at a time: the world sets this before it builds its layers and clears it when it closes.
export const VEG_POLICY_LIMITS = Object.freeze({ range: Object.freeze([450, 2400]), far: Object.freeze([6000, 60000]), light: Object.freeze({ range: 2 / 3, far: .4 }) });
let vegOverride = null;
export function configureVegPolicy(value = null) {
  if (value === null || value === undefined) { vegOverride = null; return null; }
  const L = VEG_POLICY_LIMITS, { range, far } = value;
  if (typeof value !== 'object' || Array.isArray(value) || !Number.isFinite(range) || range < L.range[0] || range > L.range[1] ||
      !Number.isInteger(far) || far < L.far[0] || far > L.far[1]) throw new Error('木の範囲の指定が不正です');
  vegOverride = Object.freeze({ range, far }); return vegOverride;
}
export function vegPolicy(quality = 'standard') {
  const light = quality === 'light', L = VEG_POLICY_LIMITS;
  // TREES.budget is triangles per geometry, not an instance capacity. Separate global instance caps.
  const base = { lod: TREES.lod[light ? 'light' : 'standard'], blend: TREES.lod.blend[light ? 'light' : 'standard'], range: light ? 300 : 450, capacities: light ? [64, 600, 2500] : [128, 1800, 6000] };
  if (!vegOverride) return base;
  return { ...base, range: Math.max(base.range, vegOverride.range * (light ? L.light.range : 1)),
    capacities: [base.capacities[0], base.capacities[1], Math.max(base.capacities[2], Math.round(vegOverride.far * (light ? L.light.far : 1)))] };
}
export function selectVeg(grid, pos, policy = vegPolicy(), near3d = false) {
  const found = nearbyVeg(grid, pos, policy.range + 6), levels = [[], [], []], dropped = [0, 0, 0];
  const sorted = found.items.map(item => ({ item, distance: Math.hypot(item.x - pos.x, item.z - pos.z) }))
    .filter(v => v.distance <= policy.range + 6).sort((a, b) => a.distance - b.distance || a.item.rank - b.item.rank || a.item.id - b.item.id);
  const spare = [];
  for (const { item, distance } of sorted) {
    const small = item.species === 5, cfg = TREES.shrub, range = policy.range === 300 ? cfg.lightDistance : cfg.distance;
    if (small && distance > range + 6) continue;
    const band = small ? { lod: [cfg.split, Infinity], blend: 0 } : policy;
    // With the near band on the straight-line distance: the levels drawn from the camera's height now first, then (below)
    // the ones a camera rising or sinking within the slack would draw.
    const member = near3d ? vegMembership(distance, pos.y - item.y, band, 6, 0) : lodMembership(distance, band);
    for (let level = 0; level < (small ? 2 : 3); level++) if (member[level]) {
      if (levels[level].length < policy.capacities[level]) levels[level].push(item); else dropped[level]++;
    }
    if (near3d) {
      const wide = vegMembership(distance, pos.y - item.y, band);
      for (let level = 0; level < (small ? 2 : 3); level++) if (wide[level] && !member[level]) spare.push(level, item);
    }
  }
  // The levels held for a change of height take only what the levels drawn now left: reserving them never pushes out a
  // tree that is drawn now (and is not counted as dropped when there is no room).
  for (let k = 0; k < spare.length; k += 2) if (levels[spare[k]].length < policy.capacities[spare[k]]) levels[spare[k]].push(spare[k + 1]);
  return { levels, dropped, cells: found.cells, scanned: found.items.length };
}
export function vegCircles(prepared, heightOf) {
  return prepared.active.filter(i => i.species !== 5 && i.insideA).map(i => ({ x: i.x, z: i.z, r: (i.species === 1 ? .42 : .32) * i.height / heightOf(i.species, i.shape), kind: i.species }));
}
