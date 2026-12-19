// Pure rules for horses (pack trains, mounted warriors, tethered/standing horses, handlers, dust).
// No Three.js, DOM, Math.random or wall clock.
import { dryWalkable } from './kamakura-soldiers.js';

export const HORSES = Object.freeze({
  maxTrains: 4, maxRiders: 4, maxStanding: 60, maxTotal: 120, // counts: strict metadata caps.
  trainCountMax: 12, trainSizeMax: 4, riderCountMax: 8, riderSizeMax: 8, // counts: per-entry group limits.
  trainSpeedMin: .4, trainSpeedMax: 2, riderSpeedMin: 2.5, riderSpeedMax: 9, // m/s: road speed bounds.
  trotSpeed: 2, gallopSpeed: 5, dustSpeed: 3, // m/s: gait and dust thresholds.
  coordinate: 1e6, // m: finite coordinate envelope.
  withersHeight: 1.3, bodyLength: 1.45, // m: 14th-century Japanese native horse at scale 1.
  scaleMin: .94, scaleMax: 1.06, // ratio: per-horse scale range.
  colliderRadius: .6, colliderHeight: 1.65, // m: standing horse collider circle.
  fade: 12, // m: road endpoint fade length (matches FLIGHT.fade).
  trainGap: 3, // m: centre-to-centre spacing inside a pack train (nose-to-tail gap ~0.8 m).
  riderGapMin: 3.5, riderGapMax: 6, // m: along-road spacing inside a riding party.
  riderAbreastWidth: 3, riderEdge: .55, riderAbreastHalf: .85, riderStagger: .65, // m: two-abreast formation controls.
  // (W2c-46, requirement WW31) A riding party may grow with distance up to riderFarSizeMax: drawn at its size within
  // riderFarNear of the viewer and at `far_size` from riderFarFar on, so that a column 110 to 190 m from an overlook reads as
  // riders, while anyone on the road beside it sees horses no larger than before. Only entries that give `far_size` grow.
  riderFarSizeMax: 1.5, riderFarNear: 60, riderFarFar: 110, // ratio / m / m
  defaultRoadWidth: 2.5, minRoad: 2, // m: fallback width for patch paths without width_m / shortest road a horse is put on.
  handlerAhead: 3, handlerSide: .35, handlerHandBack: .1, // m: handler offset ahead of first horse and to the right; the hand is this much nearer the horse.
  groupGap: 3, // m: least free road between one group's tail and the next group's head (decides how many groups fit a road).
  jitter: .12, // ratio: deterministic group spacing jitter.
  slopeProbe: .7, maxPitchDeg: 20, maxPitchRad: 20 * Math.PI / 180, // m / deg / rad: slope pitch sampling and clamp.
  courtesyRange: 2.5, courtesyShift: 1.2, // m: stateless sideways yield near the hero.
  courtesyBias: .5, courtesySoft: .8, // m: hero lateral offset at which a horse starts leaning away from its own side / width of the smooth hand-over.
  strideWalk: 1.5, strideTrot: 2.2, strideGallop: 3.4, // m: stride length at scale 1.
  dustMax: 320, dustLife: 2.5, dustRange: 600, dustPuffsPerStride: 2, // count / s / m / count: dust ring limits.
  dustTrotMin: .22, dustTrotMax: .95, dustGallopMin: .34, dustGallopMax: 1.65, // m: dust puff radius growth.
  farDist: 220, farDistLight: 140, cullDist: 2500, // m: near/far switch and cull distances.
  nearHorseTris: 1600, nearLoadTris: 700, nearRiderTris: 900, // triangles per instance (near).
  farHorseTris: 320, farLoadTris: 120, farRiderTris: 220, // triangles per instance (far).
  maxDraws: 6, maxAttributeSlots: 12, sixtyHorseMaxTris: 190000, // rendering budgets.
  // Deterministic Kamakura-period coat palette (sRGB hex): bay, dark bay, chestnut, fewer dun and grey.
  coats: Object.freeze([0x6b3a1e, 0x5c3018, 0x744123, 0x62341a, 0x3f2314, 0x331c11, 0x864420, 0x793b1a, 0x9b7a4c, 0x8d8c87]),
  // Armour lacing colours (sRGB hex): indigo, black, dark red, a few with white.
  lacing: Object.freeze([0x223656, 0x1c2d48, 0x294168, 0x1b1d20, 0x24262b, 0x6d231e, 0x5b1c18, 0xc8c1b0]),
  // (W2c-46) Pale armour for a riding party with `bright: true` (white-laced and scarlet-laced, both of the period), so that
  // far off the rider parts from his dark horse. Drawn after the lacing colours in the view's palette.
  brightLacing: Object.freeze([0xb8382a, 0xe2dccb, 0xc4402c]),
});

export const HORSE_GAITS = Object.freeze({ stand: 0, graze: 1, walk: 2, trot: 3, gallop: 4 });
export const HORSE_LOADS = Object.freeze({ none: 0, bales: 1, bales3: 2, bundles: 3, saddle: 4 });

// Shared pivots and gait constants: used by horsePose (JS), HORSE_POSE_GLSL (shader) and kamakura-horses-kit.js (geometry).
export const HORSE_RIG = Object.freeze({
  pivots: Object.freeze({
    body: Object.freeze([0, .95, 0]),
    neck: Object.freeze([0, 1.05, -.52]),
    head: Object.freeze([0, 1.52, -.86]),
    earL: Object.freeze([-.065, 1.58, -.84]),
    earR: Object.freeze([.065, 1.58, -.84]),
    tail: Object.freeze([0, 1.15, .72]),
    flUpper: Object.freeze([-.17, .80, -.46]),
    flLower: Object.freeze([-.17, .40, -.47]),
    frUpper: Object.freeze([.17, .80, -.46]),
    frLower: Object.freeze([.17, .40, -.47]),
    hlUpper: Object.freeze([-.18, .86, .46]),
    hlLower: Object.freeze([-.18, .44, .57]),
    hrUpper: Object.freeze([.18, .86, .46]),
    hrLower: Object.freeze([.18, .44, .57]),
    halterChin: Object.freeze([0, 1.08, -1.16]),
    handlerHand: Object.freeze([.35, .90, -2.90]),
  }),
  walk: Object.freeze({
    lhOff: 0, lfOff: .25, rhOff: .5, rfOff: .75,
    fAmp: .29, fHarm: .04, fFold: .68,
    hAmp: .27, hHarm: .03, hFold: .52, hPush: .07,
    bobBase: .016, bobAmp: .016, pitchAmp: .014,
    neckAmp: .055, headAmp: -.04, tailBase: .14, tailAmp: .03, tailSway: .07,
  }),
  trot: Object.freeze({
    lhOff: .5, lfOff: 0, rhOff: 0, rfOff: .5,
    fAmp: .44, fHarm: .06, fFold: 1.08,
    hAmp: .42, hHarm: .04, hFold: .80, hPush: .12,
    bobBase: .009, bobAmp: .04, bobPhase: 1.1, pitchAmp: .024, // m / m / rad: fitted so a diagonal pair is always within 5 cm of the ground.
    neckBase: .06, neckAmp: .035, headBase: -.05, tailBase: .38, tailAmp: .05, riderLean: .12,
  }),
  gallop: Object.freeze({
    lhOff: 0, rhOff: .12, lfOff: .42, rfOff: .54,
    fAmp: .66, fHarm: .10, fFold: 1.40,
    hAmp: .64, hHarm: .08, hFold: 1.04, hPush: .18,
    bobBase: .032, bobAmp: .045, bobPhase: 3.2, pitchAmp: .115, // m / m / rad: fitted for a short suspension (lowest hoof <= 12 cm).
    neckBase: -.24, neckAmp: .14, headBase: .20, headAmp: -.10,
    tailBase: .76, tailAmp: .12, tailSway: .04, riderLean: .30, riderLeanAmp: .06,
  }),
  stand: Object.freeze({
    swayRate: .35, swayAmp: .012, bobAmp: -.004, restAmp: .04,
    neckRate: .55, neckAmp: .03, headAmp: -.02,
    swishPeriod: 7, swishSpan: 4, swishAmp: .38, tailBase: .06, tailLift: .10,
    earPeriod: 5, earSpan: 3, earFlick: -.32, earIdle: .12,
  }),
  graze: Object.freeze({
    neckBase: -1.72, neckAmp: .05, neckRate: .6,
    headBase: .92, headAmp: .07, headRate: 4.2,
    flPose: .09, frPose: -.07,
  }),
});

const H = HORSES;
const R = HORSE_RIG;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const TRAIN_KEYS = new Set(['road', 'count', 'size', 'speed', 'load', 'handler', 'handler_cloth', 'reverse']);
const HANDLER_COLOURS = 5; // Indices into the existing traveller palette. The crowd layer depends on this module.
const RIDER_KEYS = new Set(['road', 'count', 'size', 'speed', 'reverse', 'far_size', 'bright']);
const STANDING_KEYS = new Set(['x', 'y', 'yaw', 'pose', 'load', 'rider']);
const ROOT_KEYS = new Set(['trains', 'riders', 'standing']);
const TRAIN_LOADS = new Set(['bales', 'bundles', 'none']);
const STANDING_LOADS = new Set(['none', 'bales', 'bundles', 'saddle']);
const STANDING_POSES = new Set(['stand', 'graze']);

const fail = () => { throw new Error('馬の指定が不正です'); };
const isPlain = v => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};
const onlyKeys = (obj, allowed) => Object.keys(obj).every(k => allowed.has(k));
const finite = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const intRange = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const fract = v => v - Math.floor(v);
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const face = (dx, dz) => Math.atan2(-dx, -dz);

export function horseHash(a, b, salt = 0) {
  let n = Math.imul(Math.round(a * 16) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 16) ^ salt, 0xc2b2ae35);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function groupSize(kindSalt, entryIndex, groupIndex, lo, hi) {
  if (lo === hi) return lo;
  return lo + Math.floor(horseHash(entryIndex * 31 + groupIndex, kindSalt, 11) * (hi - lo + 1));
}

export function horsesEnabled(search = '') {
  const q = new URLSearchParams(search);
  return q.get('horses') !== '0' && q.get('layers') !== '0';
}

export function horseDustEnabled(search = '') {
  const q = new URLSearchParams(search);
  return horsesEnabled(search) && q.get('horsedust') !== '0';
}

// `&riderbright=0` draws a party with `bright: true` in the ordinary lacing colours (as before W2c-46).
export function riderBrightEnabled(search = '') {
  return new URLSearchParams(search).get('riderbright') !== '0';
}

// `&riderfar=0` draws every riding party at its size at every distance (no `far_size` growth, as before W2c-46).
export function riderFarSizeEnabled(search = '') {
  return new URLSearchParams(search).get('riderfar') !== '0';
}

// The scale a horse is drawn at, relative to its own scale, at distance d (m) from the viewer: 1 for every horse but a rider
// of a party with a `far_size`, who grows smoothly from his size at riderFarNear to the far size at riderFarFar.
export function horseDistanceScale(h, d) {
  if (!h.farScale || h.farScale === 1) return 1;
  return 1 + (h.farScale - 1) * smoothstep(H.riderFarNear, H.riderFarFar, d);
}

export function horsesPolicy(quality = 'standard', step = 0) {
  const s = clamp(Math.floor(Number.isFinite(step) ? step : 0), 0, 3);
  const baseFar = quality === 'light' ? H.farDistLight : H.farDist;
  const distFactor = s >= 2 ? .5 : s === 1 ? .85 : 1;
  return {
    quality: quality === 'light' ? 'light' : 'standard',
    step: s,
    farDist: baseFar * distFactor,
    cullDist: H.cullDist * (s >= 3 ? .75 : s >= 2 ? .85 : 1),
    riderDetail: s < 2,
    farLoads: s < 3,
    dust: s < 3,
  };
}

export function validateHorses(value) {
  if (value === undefined || value === null) return null;
  if (!isPlain(value) || !onlyKeys(value, ROOT_KEYS)) fail();
  const rawTrains = value.trains === undefined ? [] : value.trains;
  const rawRiders = value.riders === undefined ? [] : value.riders;
  const rawStanding = value.standing === undefined ? [] : value.standing;
  if (!Array.isArray(rawTrains) || !Array.isArray(rawRiders) || !Array.isArray(rawStanding)) fail();
  if (rawTrains.length > H.maxTrains || rawRiders.length > H.maxRiders || rawStanding.length > H.maxStanding) fail();

  let total = 0;
  const trains = rawTrains.map((t, ei) => {
    if (!isPlain(t) || !onlyKeys(t, TRAIN_KEYS)) fail();
    if (typeof t.road !== 'string' || !t.road.trim()) fail();
    if (!intRange(t.count, 1, H.trainCountMax)) fail();
    if (!Array.isArray(t.size) || t.size.length !== 2 || !(0 in t.size) || !(1 in t.size)) fail();
    if (!intRange(t.size[0], 1, H.trainSizeMax) || !intRange(t.size[1], t.size[0], H.trainSizeMax)) fail();
    if (!finite(t.speed, H.trainSpeedMin, H.trainSpeedMax)) fail();
    const load = t.load === undefined ? 'bales' : t.load;
    if (typeof load !== 'string' || !TRAIN_LOADS.has(load)) fail();
    const handler = t.handler === undefined ? true : t.handler;
    if (typeof handler !== 'boolean') fail();
    const cloth = t.handler_cloth;
    if (cloth !== undefined) {
      if (!handler || !Array.isArray(cloth) || cloth.length !== t.count) fail();
      for (const index of cloth) if (!intRange(index, 0, HANDLER_COLOURS - 1)) fail();
    }
    const reverse = t.reverse === undefined ? false : t.reverse;
    if (typeof reverse !== 'boolean') fail();
    const sizes = [];
    for (let g = 0; g < t.count; g++) {
      const sz = groupSize(101, ei, g, t.size[0], t.size[1]);
      sizes.push(sz); total += sz;
    }
    return { road: t.road, count: t.count, size: [t.size[0], t.size[1]], speed: t.speed, load, handler, reverse, sizes,
      ...(cloth === undefined ? {} : { handler_cloth: cloth.slice() }) };
  });

  const riders = rawRiders.map((r, ei) => {
    if (!isPlain(r) || !onlyKeys(r, RIDER_KEYS)) fail();
    if (typeof r.road !== 'string' || !r.road.trim()) fail();
    if (!intRange(r.count, 1, H.riderCountMax)) fail();
    if (!Array.isArray(r.size) || r.size.length !== 2 || !(0 in r.size) || !(1 in r.size)) fail();
    if (!intRange(r.size[0], 1, H.riderSizeMax) || !intRange(r.size[1], r.size[0], H.riderSizeMax)) fail();
    if (!finite(r.speed, H.riderSpeedMin, H.riderSpeedMax)) fail();
    const reverse = r.reverse === undefined ? false : r.reverse;
    if (typeof reverse !== 'boolean') fail();
    const farSize = r.far_size === undefined ? 1 : r.far_size;
    if (!finite(farSize, 1, H.riderFarSizeMax)) fail();
    const bright = r.bright === undefined ? false : r.bright;
    if (typeof bright !== 'boolean') fail();
    const sizes = [];
    for (let g = 0; g < r.count; g++) {
      const sz = groupSize(202, ei, g, r.size[0], r.size[1]);
      sizes.push(sz); total += sz;
    }
    return { road: r.road, count: r.count, size: [r.size[0], r.size[1]], speed: r.speed, reverse, sizes, farSize, bright };
  });

  const standing = rawStanding.map(s => {
    if (!isPlain(s) || !onlyKeys(s, STANDING_KEYS)) fail();
    if (!finite(s.x, -H.coordinate, H.coordinate) || !finite(s.y, -H.coordinate, H.coordinate)) fail();
    const yaw = s.yaw === undefined ? 0 : s.yaw;
    if (!finite(yaw, -1e6, 1e6)) fail();
    const pose = s.pose === undefined ? 'stand' : s.pose;
    if (typeof pose !== 'string' || !STANDING_POSES.has(pose)) fail();
    const load = s.load === undefined ? 'none' : s.load;
    if (typeof load !== 'string' || !STANDING_LOADS.has(load)) fail();
    const rider = s.rider === undefined ? false : s.rider;
    if (typeof rider !== 'boolean') fail();
    if (rider && (pose === 'graze' || (load !== 'none' && load !== 'saddle'))) fail();
    total++;
    return { x: s.x, y: s.y, yaw, pose, load, rider };
  });

  if (total > H.maxTotal) fail();
  return { trains, riders, standing, total };
}

export function gaitForSpeed(speed) {
  if (!(speed > 0)) return 'stand';
  if (speed < H.trotSpeed) return 'walk';
  if (speed <= H.gallopSpeed) return 'trot';
  return 'gallop';
}

export function strideForGait(gait) {
  const id = typeof gait === 'string' ? HORSE_GAITS[gait] : gait;
  if (id === 2) return H.strideWalk;
  if (id === 3) return H.strideTrot;
  if (id === 4) return H.strideGallop;
  return 0;
}

// Null (never an exception) for a road that cannot carry horses: bad points, fewer than two, non-finite or under 2 m long.
const isPoint = v => (Array.isArray(v) || ArrayBuffer.isView(v)) && v.length >= 3 && finite(v[0], -H.coordinate, H.coordinate) &&
  finite(v[1], -H.coordinate, H.coordinate) && finite(v[2], -H.coordinate, H.coordinate);
function buildRoute(path, reverse) {
  const pts = path?.xyz_m;
  if (!pts || typeof pts !== 'object' || !(pts.length >= 2)) return null;
  for (let i = 0; i < pts.length; i++) if (!isPoint(pts[i])) return null;
  const route = [];
  let length = 0;
  const pushPt = (x, y) => {
    const z = -y;
    if (route.length) {
      const prev = route[route.length - 1];
      const seg = Math.hypot(x - prev.x, z - prev.z);
      if (!(seg > 0)) return;
      length += seg;
    }
    route.push({ x, z, d: length });
  };
  if (!reverse) {
    for (let i = 0; i < pts.length; i++) pushPt(pts[i][0], pts[i][1]);
  } else {
    for (let i = pts.length - 1; i >= 0; i--) pushPt(pts[i][0], pts[i][1]);
  }
  if (route.length < 2 || !Number.isFinite(length) || length < H.minRoad) return null;
  return { route, length, width: Number.isFinite(path.width_m) && path.width_m > 0 ? path.width_m : H.defaultRoadWidth };
}

function lookupRoad(context, name) {
  return context?.data?.roads?.[name] || context?.data?.patches?.paths?.[name] || null;
}

function sampleRouteAt(route, length, sWrapped, side, out) {
  let lo = 1, hi = route.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (route[mid].d < sWrapped) lo = mid + 1; else hi = mid; }
  const a = route[lo - 1], b = route[lo], segLen = b.d - a.d || 1, u = (sWrapped - a.d) / segLen;
  const dx = (b.x - a.x) / segLen, dz = (b.z - a.z) / segLen;
  out.x = a.x + (b.x - a.x) * u - dz * side;
  out.z = a.z + (b.z - a.z) * u + dx * side;
  out.dx = dx; out.dz = dz;
  out.yaw = face(dx, dz);
  out.travel = sWrapped;
  out.alpha = clamp(Math.min(sWrapped / H.fade, (length - sWrapped) / H.fade), 0, 1);
  return out;
}

function slopePitch(terrain, x, z, dx, dz) {
  if (!terrain?.heightAt) return 0;
  const hF = terrain.heightAt(x + dx * H.slopeProbe, z + dz * H.slopeProbe);
  const hB = terrain.heightAt(x - dx * H.slopeProbe, z - dz * H.slopeProbe);
  if (!Number.isFinite(hF) || !Number.isFinite(hB)) return 0;
  return clamp(Math.atan2(hF - hB, 2 * H.slopeProbe), -H.maxPitchRad, H.maxPitchRad);
}

// Compute the deterministic list of horses and handlers from meta.horses.
export function prepareHorses(context) {
  const config = validateHorses(context?.data?.meta?.horses);
  const empty = { horses: [], handlers: [], switchedOff: 0, counts: { trains: 0, riders: 0, standing: 0, total: 0, handlers: 0, switchedOff: 0, trimmed: 0, standingDropped: 0 } };
  if (!config || !horsesEnabled(context?.search)) return empty;

  const horses = [];
  const handlers = [];
  const useCloth = new URLSearchParams(context.search).get('handlercloth') !== '0';
  const grows = riderFarSizeEnabled(context.search), brightens = riderBrightEnabled(context.search);
  const terrain = context?.game?.terrain || context?.terrain;
  let switchedOff = 0, trainHorses = 0, riderHorses = 0, standingHorses = 0, trimmed = 0, standingDropped = 0;
  let serial = 0;
  const probe = {};

  // Track how many entries share each (road, reverse) so multiple entries on the same road spread cleanly.
  const roadSlots = new Map();
  const roadKey = (name, rev) => `${name}#${rev ? 1 : 0}`;
  for (const t of config.trains) roadSlots.set(roadKey(t.road, t.reverse), (roadSlots.get(roadKey(t.road, t.reverse)) || 0) + 1);
  for (const r of config.riders) roadSlots.set(roadKey(r.road, r.reverse), (roadSlots.get(roadKey(r.road, r.reverse)) || 0) + 1);
  const roadSeen = new Map();

  for (let ei = 0; ei < config.trains.length; ei++) {
    const t = config.trains[ei];
    const built = buildRoute(lookupRoad(context, t.road), t.reverse);
    if (!built) { switchedOff++; continue; }
    const { route, length } = built;
    const key = roadKey(t.road, t.reverse);
    const slotIdx = roadSeen.get(key) || 0; roadSeen.set(key, slotIdx + 1);
    const slotCount = roadSlots.get(key) || 1;
    // A short road holds fewer groups: keep the lowest-numbered ones that fit with H.groupGap between them.
    const maxTrainSpan = (t.size[1] - 1) * H.trainGap + (t.handler ? H.handlerAhead : 0);
    const fit = Math.floor(length / (maxTrainSpan + H.groupGap));
    if (fit < 1) { switchedOff++; continue; }
    const count = Math.min(t.count, fit);
    for (let g = count; g < t.count; g++) trimmed += t.sizes[g];
    const spacing = length / count;
    const phaseShift = (slotIdx + .5) / slotCount;
    const gait = gaitForSpeed(t.speed);
    const gaitId = HORSE_GAITS[gait];
    const handSide = Math.min(H.handlerSide, Math.max(0, built.width / 2 - .2));

    for (let g = 0; g < count; g++) {
      const sz = t.sizes[g];
      const maxJitter = Math.max(0, Math.min(spacing * H.jitter, (spacing - maxTrainSpan - 3) * .4));
      const jitter = (horseHash(ei * 17 + g, 1, 31) * 2 - 1) * maxJitter;
      const leadS0 = (g + phaseShift) * spacing + jitter;

      for (let m = 0; m < sz; m++) {
        const idx = serial++;
        const scale = H.scaleMin + (H.scaleMax - H.scaleMin) * horseHash(idx, 1, 41);
        const seed = horseHash(idx, 2, 43);
        const coatIndex = Math.floor(horseHash(idx, 3, 47) * H.coats.length);
        const thirdBale = t.load === 'bales' && horseHash(idx, 4, 53) < 1 / 3;
        const loadKind = thirdBale ? 'bales3' : t.load;
        const s0 = leadS0 - m * H.trainGap;
        const h = {
          id: `horse-train-${ei}-${g}-${m}`,
          index: idx, kind: 'train', group: `train-${ei}-${g}`, entry: ei, member: m,
          moving: true, route, length, speed: t.speed, reverse: t.reverse,
          s0, side: 0, scale, seed, coatIndex, coat: H.coats[coatIndex],
          gait, gaitId, pose: gait, load: t.load, loadCode: HORSE_LOADS[loadKind],
          rider: false, crest: false, laceIndex: 0, lacing: H.lacing[0],
          led: t.handler && m === 0, handled: t.handler, handSide: t.handler && m === 0 ? handSide : 0, rope: 0,
          x: 0, y: 0, z: 0, yaw: 0, pitch: 0, alpha: 1, phase: 0,
        };
        sampleHorse(h, 0, terrain, null, h);
        horses.push(h);
        trainHorses++;
      }

      if (t.handler) {
        const hIdx = handlers.length;
        const s0 = leadS0 + H.handlerAhead;
        const side = handSide;
        const wrapped = ((s0 % length) + length) % length;
        sampleRouteAt(route, length, wrapped, side, probe);
        const y = terrain?.heightAt ? terrain.heightAt(probe.x, probe.z) : 0;
        handlers.push({
          id: `horse-handler-${ei}-${g}`,
          role: 'traveller', who: 'villager_m',
          x: probe.x, y, z: probe.z, yaw: probe.yaw,
          group: `horse-train-${ei}-${g}`,
          scale: .96 + .08 * horseHash(ei, g, 61),
          phase: horseHash(ei, g, 67) * 30,
          variant: useCloth && t.handler_cloth ? t.handler_cloth[g] : hIdx % HANDLER_COLOURS,
          route, length, speed: t.speed, s0, side,
          flight: true, handler: true, alpha: probe.alpha,
          child: false, carry: 'staff', staff: true, pole: false,
        });
      }
    }
  }

  for (let ei = 0; ei < config.riders.length; ei++) {
    const r = config.riders[ei];
    const built = buildRoute(lookupRoad(context, r.road), r.reverse);
    if (!built) { switchedOff++; continue; }
    const { route, length, width } = built;
    const key = roadKey(r.road, r.reverse);
    const slotIdx = roadSeen.get(key) || 0; roadSeen.set(key, slotIdx + 1);
    const slotCount = roadSlots.get(key) || 1;
    const abreast = width >= H.riderAbreastWidth;
    // A party that grows with distance keeps its gaps in proportion (W2c-46): at 3.5 m a grown horse's nose met the rump ahead,
    // and the file read as one clump.
    const gapScale = grows ? r.farSize : 1, gapMin = H.riderGapMin * gapScale, gapMax = H.riderGapMax * gapScale;
    const longest = Math.max(0, (abreast ? Math.ceil(r.size[1] / 2) : r.size[1]) - 1) * gapMax + (abreast ? H.riderStagger : 0);
    const fit = Math.floor(length / (longest + H.groupGap));
    if (fit < 1) { switchedOff++; continue; }
    const count = Math.min(r.count, fit);
    for (let g = count; g < r.count; g++) trimmed += r.sizes[g];
    const spacing = length / count;
    const phaseShift = (slotIdx + .5) / slotCount;
    const halfW = Math.max(0, width / 2 - H.riderEdge);
    const gait = gaitForSpeed(r.speed);
    const gaitId = HORSE_GAITS[gait];

    for (let g = 0; g < count; g++) {
      const sz = r.sizes[g];
      const rows = abreast ? Math.ceil(sz / 2) : sz;
      const groupSpan = Math.max(0, rows - 1) * gapMax;
      const maxJitter = Math.max(0, Math.min(spacing * H.jitter, (spacing - groupSpan - 4) * .4));
      const jitter = (horseHash(ei * 23 + g, 2, 71) * 2 - 1) * maxJitter;
      const leadS0 = (g + phaseShift) * spacing + jitter;

      let rowOffset = 0;
      for (let m = 0; m < sz; m++) {
        const idx = serial++;
        const scale = H.scaleMin + (H.scaleMax - H.scaleMin) * horseHash(idx, 5, 73);
        const seed = horseHash(idx, 6, 79);
        const coatIndex = Math.floor(horseHash(idx, 7, 83) * H.coats.length);
        const laceHash = horseHash(idx, 8, 89);
        const laceIndex = r.bright && brightens ? H.lacing.length + Math.floor(laceHash * H.brightLacing.length) : Math.floor(laceHash * H.lacing.length);
        const crest = horseHash(idx, 9, 97) < 1 / 3;
        let s0, side;
        if (abreast) {
          const isSecond = (m & 1) === 1;
          if (!isSecond && m > 0) rowOffset += gapMin + (gapMax - gapMin) * horseHash(ei * 37 + g, m, 101);
          const stagger = isSecond ? -(H.riderStagger * (.4 + .6 * horseHash(ei * 37 + g, m, 103))) : 0;
          s0 = leadS0 - rowOffset + stagger;
          const lane = isSecond ? 1 : -1;
          const rawSide = lane * Math.min(H.riderAbreastHalf, halfW * .72) + (horseHash(ei * 37 + g, m, 107) - .5) * .24;
          side = clamp(rawSide, -halfW, halfW);
        } else {
          if (m > 0) rowOffset += gapMin + (gapMax - gapMin) * horseHash(ei * 37 + g, m, 101);
          s0 = leadS0 - rowOffset;
          side = clamp((horseHash(ei * 37 + g, m, 107) * 2 - 1) * Math.min(.35, halfW), -halfW, halfW);
        }
        const h = {
          id: `horse-rider-${ei}-${g}-${m}`,
          index: idx, kind: 'rider', group: `rider-${ei}-${g}`, entry: ei, member: m,
          moving: true, route, length, speed: r.speed, reverse: r.reverse,
          s0, side, scale, seed, coatIndex, coat: H.coats[coatIndex],
          gait, gaitId, pose: gait, load: 'saddle', loadCode: HORSE_LOADS.saddle,
          rider: true, crest, laceIndex, lacing: laceIndex < H.lacing.length ? H.lacing[laceIndex] : H.brightLacing[laceIndex - H.lacing.length], farScale: grows ? r.farSize : 1,
          led: false, handled: false, handSide: 0, rope: 0,
          x: 0, y: 0, z: 0, yaw: 0, pitch: 0, alpha: 1, phase: 0,
        };
        sampleHorse(h, 0, terrain, null, h);
        horses.push(h);
        riderHorses++;
      }
    }
  }

  for (let i = 0; i < config.standing.length; i++) {
    const s = config.standing[i];
    const idx = serial++;
    const scale = H.scaleMin + (H.scaleMax - H.scaleMin) * horseHash(idx, 11, 109);
    const seed = horseHash(idx, 12, 113);
    const coatIndex = Math.floor(horseHash(idx, 13, 127) * H.coats.length);
    const laceIndex = Math.floor(horseHash(idx, 14, 131) * H.lacing.length);
    const crest = s.rider && horseHash(idx, 15, 137) < 1 / 3;
    const x = s.x, z = -s.y;
    if (!dryWalkable(terrain, x, z)) { standingDropped++; continue; }
    const yaw = -s.yaw * DEG;
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    const y = terrain?.heightAt ? terrain.heightAt(x, z) : 0;
    const pitch = slopePitch(terrain, x, z, dx, dz);
    const thirdBale = s.load === 'bales' && horseHash(idx, 16, 139) < 1 / 3;
    const visualLoad = s.rider && s.load === 'none' ? 'saddle' : thirdBale ? 'bales3' : s.load;
    const gaitId = HORSE_GAITS[s.pose];
    horses.push({
      id: `horse-stand-${i}`,
      index: idx, kind: 'standing', group: `standing-${i}`, entry: i, member: 0,
      moving: false, route: null, length: 0, speed: 0, reverse: false,
      s0: 0, side: 0, scale, seed, coatIndex, coat: H.coats[coatIndex],
      gait: s.pose, gaitId, pose: s.pose, load: s.load, loadCode: HORSE_LOADS[visualLoad],
      rider: s.rider, crest, laceIndex, lacing: H.lacing[laceIndex],
      led: false, handled: false, handSide: 0, rope: 0,
      x, y: Number.isFinite(y) ? y : 0, z, yaw, pitch, alpha: 1, phase: 0,
    });
    standingHorses++;
  }

  return {
    horses, handlers, switchedOff,
    counts: { trains: trainHorses, riders: riderHorses, standing: standingHorses, total: horses.length, handlers: handlers.length, switchedOff, trimmed, standingDropped },
  };
}

// Handlers for the people layer (road travellers with a staff). Malformed horse data is reported by the horses layer itself,
// so here it only means "no handlers" and never takes the people down with it.
export function horseHandlerSpots(context) {
  if (!context?.data?.meta?.horses || !horsesEnabled(context?.search)) return [];
  try { return prepareHorses(context).handlers; } catch { return []; }
}
export function horseHandlersActive(context) { return horseHandlerSpots(context).length > 0; }

// Stateless absolute-time horse position, orientation, slope pitch, hero courtesy sidestep and stride phase.
// Caller owns out; zero allocation.
const _roadScratch = { x: 0, z: 0, dx: 0, dz: 0, yaw: 0, travel: 0, alpha: 1 };
export function sampleHorse(p, time, terrain, hero, out) {
  if (!p.moving) {
    out.x = p.x; out.y = p.y; out.z = p.z;
    out.yaw = p.yaw; out.pitch = p.pitch; out.alpha = 1;
    out.gait = p.gait; out.gaitId = p.gaitId; out.phase = time; out.rope = 0;
    return out;
  }
  const dist = p.s0 + p.speed * time;
  const s = ((dist % p.length) + p.length) % p.length;
  sampleRouteAt(p.route, p.length, s, p.side, _roadScratch);
  let x = _roadScratch.x, z = _roadScratch.z;
  const dx = _roadScratch.dx, dz = _roadScratch.dz;
  const rx = -dz, rz = dx; // horse local +x (right side)
  // A horse led by a handler never yields sideways: the handler walks the road, so the rope would leave the hand.
  if (hero && !p.handled) {
    const hPos = hero.pos || hero;
    if (Number.isFinite(hPos.x) && Number.isFinite(hPos.z)) {
      const hx = hPos.x - x, hz = hPos.z - z;
      const d = Math.hypot(hx, hz);
      if (d < H.courtesyRange) {
        const u = 1 - d / H.courtesyRange;
        const falloff = u * u * (3 - 2 * u);
        const lat = hx * rx + hz * rz;
        // Continuous in the hero's place: straight ahead of the horse it leans to its own side, and gives way smoothly as the hero passes.
        const bias = (p.side >= 0 ? 1 : -1) * H.courtesyBias;
        const away = clamp((bias - lat) / H.courtesySoft, -1, 1);
        const shift = away * H.courtesyShift * falloff;
        x += rx * shift; z += rz * shift;
      }
    }
  }
  const y = terrain?.heightAt ? terrain.heightAt(x, z) : 0;
  out.x = x;
  out.y = Number.isFinite(y) ? y : 0;
  out.z = z;
  out.yaw = _roadScratch.yaw;
  out.pitch = slopePitch(terrain, x, z, dx, dz);
  out.alpha = _roadScratch.alpha;
  out.gait = p.gait;
  out.gaitId = p.gaitId;
  const stride = strideForGait(p.gaitId) * p.scale;
  out.phase = stride > 0 ? dist / stride : time;
  // The lead rope fades with the handler (who walks H.handlerAhead in front and may already be at the road's end).
  if (p.led) {
    const sh = (((dist + H.handlerAhead) % p.length) + p.length) % p.length;
    out.rope = clamp(Math.min(sh / H.fade, (p.length - sh) / H.fade), 0, 1);
  } else out.rope = 0;
  return out;
}

// Where the lead rope's hand end sits in the horse's own (scaled) frame, so that in the world it stays on the handler's hand whatever
// the horse's size: the shift from the rest position (kit/pivots), x and z only. `size` is the horse's drawn scale.
export function ropeHandShift(h, size, out) {
  const P = R.pivots.handlerHand;
  const k = size > 1e-6 ? 1 / size : 0;
  out.x = h.led && k ? h.handSide * k - P[0] : 0;
  out.z = h.led && k ? -(H.handlerAhead - H.handlerHandBack) * k - P[2] : 0;
  return out;
}

export function horseCircles(horses) {
  const circles = [];
  for (const h of horses) if (!h.moving) circles.push({ x: h.x, z: h.z, r: H.colliderRadius, height: H.colliderHeight * h.scale });
  return circles;
}

// Plain JS pose rule; HORSE_POSE_GLSL is generated from the exact same HORSE_RIG constants.
export function horsePose(gait, phase, options = {}, out = {}) {
  const id = typeof gait === 'string' ? (HORSE_GAITS[gait] ?? 0) : gait;
  const seed = options?.seed ?? 0;
  let flUpper = 0, flLower = 0, frUpper = 0, frLower = 0;
  let hlUpper = 0, hlLower = 0, hrUpper = 0, hrLower = 0;
  let neckPitch = 0, headPitch = 0, earL = 0, earR = 0;
  let tailPitch = 0, tailSway = 0, bob = 0, bodyPitch = 0, swayX = 0, riderLean = 0;

  if (id === 0 || id === 1) {
    const S = R.stand, t = phase;
    const shift = Math.sin(t * S.swayRate + seed * TAU);
    swayX = S.swayAmp * shift;
    bob = S.bobAmp * (.5 + .5 * shift);
    const swishCycle = fract(t / (S.swishPeriod + S.swishSpan * fract(seed * 3.7)) + seed);
    const swishEnv = smoothstep(0, .04, swishCycle) * (1 - smoothstep(.14, .20, swishCycle));
    tailSway = S.swishAmp * swishEnv * Math.sin(t * 9 + seed * 13);
    tailPitch = S.tailBase + S.tailLift * swishEnv;
    const earCycle = fract(t / (S.earPeriod + S.earSpan * fract(seed * 5.3)) + seed * 2.1);
    const earEnv = smoothstep(0, .03, earCycle) * (1 - smoothstep(.08, .12, earCycle));
    earL = S.earFlick * earEnv;
    earR = S.earIdle * Math.sin(t * .4 + seed * 7);
    if (id === 0) {
      neckPitch = S.neckAmp * Math.sin(t * S.neckRate + seed * 4.1);
      headPitch = S.headAmp * Math.sin(t * S.neckRate + seed * 4.1);
      const rest = Math.max(0, shift);
      hrUpper = S.restAmp * rest;
      hrLower = S.restAmp * 1.2 * rest;
    } else {
      const G = R.graze;
      neckPitch = G.neckBase + G.neckAmp * Math.sin(t * G.neckRate + seed * 5.1);
      headPitch = G.headBase + G.headAmp * Math.sin(t * G.headRate + seed * 11);
      flUpper = G.flPose;
      frUpper = G.frPose;
    }
  } else if (id === 2) {
    const W = R.walk, p = fract(phase);
    const aLH = (p - W.lhOff) * TAU, aLF = (p - W.lfOff) * TAU, aRH = (p - W.rhOff) * TAU, aRF = (p - W.rfOff) * TAU;
    const sLF = Math.max(0, Math.cos(aLF)), sRF = Math.max(0, Math.cos(aRF));
    const sLH = Math.max(0, Math.cos(aLH)), sRH = Math.max(0, Math.cos(aRH));
    flUpper = W.fAmp * Math.sin(aLF) + W.fHarm * Math.sin(2 * aLF);
    flLower = -W.fFold * sLF * sLF;
    frUpper = W.fAmp * Math.sin(aRF) + W.fHarm * Math.sin(2 * aRF);
    frLower = -W.fFold * sRF * sRF;
    hlUpper = W.hAmp * Math.sin(aLH) - W.hHarm * Math.sin(2 * aLH);
    hlLower = W.hFold * sLH * sLH - W.hPush * Math.max(0, -Math.sin(aLH));
    hrUpper = W.hAmp * Math.sin(aRH) - W.hHarm * Math.sin(2 * aRH);
    hrLower = W.hFold * sRH * sRH - W.hPush * Math.max(0, -Math.sin(aRH));
    bob = W.bobBase + W.bobAmp * Math.cos(2 * TAU * p);
    bodyPitch = W.pitchAmp * Math.sin(2 * TAU * p);
    neckPitch = W.neckAmp * Math.sin(2 * TAU * p - .5);
    headPitch = W.headAmp * Math.sin(2 * TAU * p - .5);
    tailPitch = W.tailBase + W.tailAmp * Math.sin(2 * TAU * p);
    tailSway = W.tailSway * Math.sin(TAU * p);
  } else if (id === 3) {
    const T = R.trot, p = fract(phase);
    const aLH = (p - T.lhOff) * TAU, aLF = (p - T.lfOff) * TAU, aRH = (p - T.rhOff) * TAU, aRF = (p - T.rfOff) * TAU;
    const sLF = Math.max(0, Math.cos(aLF)), sRF = Math.max(0, Math.cos(aRF));
    const sLH = Math.max(0, Math.cos(aLH)), sRH = Math.max(0, Math.cos(aRH));
    flUpper = T.fAmp * Math.sin(aLF) + T.fHarm * Math.sin(2 * aLF);
    flLower = -T.fFold * sLF * sLF;
    frUpper = T.fAmp * Math.sin(aRF) + T.fHarm * Math.sin(2 * aRF);
    frLower = -T.fFold * sRF * sRF;
    hlUpper = T.hAmp * Math.sin(aLH) - T.hHarm * Math.sin(2 * aLH);
    hlLower = T.hFold * sLH * sLH - T.hPush * Math.max(0, -Math.sin(aLH));
    hrUpper = T.hAmp * Math.sin(aRH) - T.hHarm * Math.sin(2 * aRH);
    hrLower = T.hFold * sRH * sRH - T.hPush * Math.max(0, -Math.sin(aRH));
    bob = T.bobBase + T.bobAmp * Math.sin(2 * TAU * p + T.bobPhase);
    bodyPitch = T.pitchAmp * Math.sin(2 * TAU * p);
    neckPitch = T.neckBase + T.neckAmp * Math.sin(2 * TAU * p);
    headPitch = T.headBase;
    tailPitch = T.tailBase + T.tailAmp * Math.sin(2 * TAU * p);
    riderLean = T.riderLean;
  } else {
    const G = R.gallop, p = fract(phase);
    const aLH = (p - G.lhOff) * TAU, aLF = (p - G.lfOff) * TAU, aRH = (p - G.rhOff) * TAU, aRF = (p - G.rfOff) * TAU;
    const sLF = Math.max(0, Math.cos(aLF)), sRF = Math.max(0, Math.cos(aRF));
    const sLH = Math.max(0, Math.cos(aLH)), sRH = Math.max(0, Math.cos(aRH));
    flUpper = G.fAmp * Math.sin(aLF) + G.fHarm * Math.sin(2 * aLF);
    flLower = -G.fFold * sLF * sLF;
    frUpper = G.fAmp * Math.sin(aRF) + G.fHarm * Math.sin(2 * aRF);
    frLower = -G.fFold * sRF * sRF;
    hlUpper = G.hAmp * Math.sin(aLH) - G.hHarm * Math.sin(2 * aLH);
    hlLower = G.hFold * sLH * sLH - G.hPush * Math.max(0, -Math.sin(aLH));
    hrUpper = G.hAmp * Math.sin(aRH) - G.hHarm * Math.sin(2 * aRH);
    hrLower = G.hFold * sRH * sRH - G.hPush * Math.max(0, -Math.sin(aRH));
    bob = G.bobBase + G.bobAmp * Math.sin(TAU * p + G.bobPhase);
    bodyPitch = G.pitchAmp * Math.sin(TAU * p - .4);
    neckPitch = G.neckBase + G.neckAmp * Math.sin(TAU * p - 1.2);
    headPitch = G.headBase + G.headAmp * Math.sin(TAU * p - 1.2);
    tailPitch = G.tailBase + G.tailAmp * Math.sin(TAU * p - .8);
    tailSway = G.tailSway * Math.sin(TAU * p);
    riderLean = G.riderLean + G.riderLeanAmp * Math.sin(TAU * p - .6);
  }

  out.flUpper = flUpper; out.flLower = flLower; out.frUpper = frUpper; out.frLower = frLower;
  out.hlUpper = hlUpper; out.hlLower = hlLower; out.hrUpper = hrUpper; out.hrLower = hrLower;
  out.neckPitch = neckPitch; out.headPitch = headPitch; out.earL = earL; out.earR = earR;
  out.tailPitch = tailPitch; out.tailSway = tailSway;
  out.bob = bob; out.bodyPitch = bodyPitch; out.swayX = swayX; out.riderLean = riderLean;
  return out;
}

function rotX(x, y, z, p, a, out) {
  const dy = y - p[1], dz = z - p[2], c = Math.cos(a), s = Math.sin(a);
  out.x = x; out.y = p[1] + dy * c - dz * s; out.z = p[2] + dy * s + dz * c;
}
function rotZ(x, y, z, p, a, out) {
  const dx = x - p[0], dy = y - p[1], c = Math.cos(a), s = Math.sin(a);
  out.x = p[0] + dx * c - dy * s; out.y = p[1] + dx * s + dy * c; out.z = z;
}

// Pure CPU mirror of the horse vertex shader kinematic chain. Caller owns out.
export function applyHorsePosePoint(x, y, z, part, pose, out, led = 1, handX = 0, handZ = 0) {
  const P = R.pivots;
  out.x = x; out.y = y; out.z = z;
  if (part === 14) {
    if (led < .002) { out.x = out.y = out.z = 0; return out; }
    const t = clamp((z - P.halterChin[2]) / (P.handlerHand[2] - P.halterChin[2]), 0, 1);
    const w = 1 - t;
    const chin = { x: P.halterChin[0], y: P.halterChin[1], z: P.halterChin[2] };
    rotX(chin.x, chin.y, chin.z, P.head, pose.headPitch, chin);
    rotX(chin.x, chin.y, chin.z, P.neck, pose.neckPitch, chin);
    rotX(chin.x, chin.y, chin.z, P.body, pose.bodyPitch, chin);
    out.x += (chin.x - P.halterChin[0] + pose.swayX) * w + handX * t;
    out.y += (chin.y - P.halterChin[1] + pose.bob) * w;
    out.z += (chin.z - P.halterChin[2]) * w + handZ * t;
    // led < 1: the rope draws back to the halter as its handler fades out.
    const cx = chin.x + pose.swayX, cy = chin.y + pose.bob, cz = chin.z;
    out.x = cx + (out.x - cx) * led; out.y = cy + (out.y - cy) * led; out.z = cz + (out.z - cz) * led;
    return out;
  }
  if (part === 3) rotX(out.x, out.y, out.z, P.earL, pose.earL, out);
  else if (part === 4) rotX(out.x, out.y, out.z, P.earR, pose.earR, out);
  if (part === 2 || part === 3 || part === 4) rotX(out.x, out.y, out.z, P.head, pose.headPitch, out);
  if (part === 1 || part === 2 || part === 3 || part === 4) rotX(out.x, out.y, out.z, P.neck, pose.neckPitch, out);
  else if (part === 5) { rotX(out.x, out.y, out.z, P.tail, pose.tailPitch, out); rotZ(out.x, out.y, out.z, P.tail, pose.tailSway, out); }
  else if (part === 7) { rotX(out.x, out.y, out.z, P.flLower, pose.flLower, out); rotX(out.x, out.y, out.z, P.flUpper, pose.flUpper, out); }
  else if (part === 6) rotX(out.x, out.y, out.z, P.flUpper, pose.flUpper, out);
  else if (part === 9) { rotX(out.x, out.y, out.z, P.frLower, pose.frLower, out); rotX(out.x, out.y, out.z, P.frUpper, pose.frUpper, out); }
  else if (part === 8) rotX(out.x, out.y, out.z, P.frUpper, pose.frUpper, out);
  else if (part === 11) { rotX(out.x, out.y, out.z, P.hlLower, pose.hlLower, out); rotX(out.x, out.y, out.z, P.hlUpper, pose.hlUpper, out); }
  else if (part === 10) rotX(out.x, out.y, out.z, P.hlUpper, pose.hlUpper, out);
  else if (part === 13) { rotX(out.x, out.y, out.z, P.hrLower, pose.hrLower, out); rotX(out.x, out.y, out.z, P.hrUpper, pose.hrUpper, out); }
  else if (part === 12) rotX(out.x, out.y, out.z, P.hrUpper, pose.hrUpper, out);
  rotX(out.x, out.y, out.z, P.body, pose.bodyPitch, out);
  out.x += pose.swayX;
  out.y += pose.bob;
  return out;
}

const f = n => { const s = Number(n).toFixed(6); return s === '-0.000000' ? '0.000000' : s; };
const v3 = a => `vec3(${f(a[0])}, ${f(a[1])}, ${f(a[2])})`;

// Generated from HORSE_RIG so the vertex shader cannot drift from horsePose().
export const HORSE_POSE_GLSL = (() => {
  const P = R.pivots, W = R.walk, T = R.trot, G = R.gallop, S = R.stand, Z = R.graze;
  return `
const float KZ_HORSE_TAU = ${f(TAU)};
const vec3 KZ_HP_BODY = ${v3(P.body)};
const vec3 KZ_HP_NECK = ${v3(P.neck)};
const vec3 KZ_HP_HEAD = ${v3(P.head)};
const vec3 KZ_HP_EARL = ${v3(P.earL)};
const vec3 KZ_HP_EARR = ${v3(P.earR)};
const vec3 KZ_HP_TAIL = ${v3(P.tail)};
const vec3 KZ_HP_FLU = ${v3(P.flUpper)};
const vec3 KZ_HP_FLL = ${v3(P.flLower)};
const vec3 KZ_HP_FRU = ${v3(P.frUpper)};
const vec3 KZ_HP_FRL = ${v3(P.frLower)};
const vec3 KZ_HP_HLU = ${v3(P.hlUpper)};
const vec3 KZ_HP_HLL = ${v3(P.hlLower)};
const vec3 KZ_HP_HRU = ${v3(P.hrUpper)};
const vec3 KZ_HP_HRL = ${v3(P.hrLower)};
const vec3 KZ_HP_CHIN = ${v3(P.halterChin)};
const vec3 KZ_HP_HAND = ${v3(P.handlerHand)};

struct KzHorsePose {
  float flU; float flL; float frU; float frL;
  float hlU; float hlL; float hrU; float hrL;
  float neck; float head; float earL; float earR;
  float tailP; float tailS;
  float bob; float pitch; float swayX; float riderLean;
};

vec3 kzHorseRotX(vec3 v, vec3 piv, float a) {
  vec3 d = v - piv;
  float c = cos(a);
  float s = sin(a);
  return piv + vec3(d.x, d.y * c - d.z * s, d.y * s + d.z * c);
}
vec3 kzHorseRotZ(vec3 v, vec3 piv, float a) {
  vec3 d = v - piv;
  float c = cos(a);
  float s = sin(a);
  return piv + vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z);
}
vec3 kzHorseNormX(vec3 n, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
}
vec3 kzHorseNormZ(vec3 n, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
}

KzHorsePose kzEvalHorsePose(float gait, float phase, float seed) {
  KzHorsePose o;
  o.flU = 0.0; o.flL = 0.0; o.frU = 0.0; o.frL = 0.0;
  o.hlU = 0.0; o.hlL = 0.0; o.hrU = 0.0; o.hrL = 0.0;
  o.neck = 0.0; o.head = 0.0; o.earL = 0.0; o.earR = 0.0;
  o.tailP = 0.0; o.tailS = 0.0;
  o.bob = 0.0; o.pitch = 0.0; o.swayX = 0.0; o.riderLean = 0.0;
  if (gait < 1.5) {
    float t = phase;
    float shift = sin(t * ${f(S.swayRate)} + seed * KZ_HORSE_TAU);
    o.swayX = ${f(S.swayAmp)} * shift;
    o.bob = ${f(S.bobAmp)} * (0.5 + 0.5 * shift);
    float swishCycle = fract(t / (${f(S.swishPeriod)} + ${f(S.swishSpan)} * fract(seed * 3.7)) + seed);
    float swishEnv = smoothstep(0.0, 0.04, swishCycle) * (1.0 - smoothstep(0.14, 0.20, swishCycle));
    o.tailS = ${f(S.swishAmp)} * swishEnv * sin(t * 9.0 + seed * 13.0);
    o.tailP = ${f(S.tailBase)} + ${f(S.tailLift)} * swishEnv;
    float earCycle = fract(t / (${f(S.earPeriod)} + ${f(S.earSpan)} * fract(seed * 5.3)) + seed * 2.1);
    float earEnv = smoothstep(0.0, 0.03, earCycle) * (1.0 - smoothstep(0.08, 0.12, earCycle));
    o.earL = ${f(S.earFlick)} * earEnv;
    o.earR = ${f(S.earIdle)} * sin(t * 0.4 + seed * 7.0);
    if (gait < 0.5) {
      o.neck = ${f(S.neckAmp)} * sin(t * ${f(S.neckRate)} + seed * 4.1);
      o.head = ${f(S.headAmp)} * sin(t * ${f(S.neckRate)} + seed * 4.1);
      float rest = max(0.0, shift);
      o.hrU = ${f(S.restAmp)} * rest;
      o.hrL = ${f(S.restAmp * 1.2)} * rest;
    } else {
      o.neck = ${f(Z.neckBase)} + ${f(Z.neckAmp)} * sin(t * ${f(Z.neckRate)} + seed * 5.1);
      o.head = ${f(Z.headBase)} + ${f(Z.headAmp)} * sin(t * ${f(Z.headRate)} + seed * 11.0);
      o.flU = ${f(Z.flPose)};
      o.frU = ${f(Z.frPose)};
    }
  } else if (gait < 2.5) {
    float p = fract(phase);
    float aLH = (p - ${f(W.lhOff)}) * KZ_HORSE_TAU;
    float aLF = (p - ${f(W.lfOff)}) * KZ_HORSE_TAU;
    float aRH = (p - ${f(W.rhOff)}) * KZ_HORSE_TAU;
    float aRF = (p - ${f(W.rfOff)}) * KZ_HORSE_TAU;
    float sLF = max(0.0, cos(aLF)); float sRF = max(0.0, cos(aRF));
    float sLH = max(0.0, cos(aLH)); float sRH = max(0.0, cos(aRH));
    o.flU = ${f(W.fAmp)} * sin(aLF) + ${f(W.fHarm)} * sin(2.0 * aLF);
    o.flL = ${f(-W.fFold)} * sLF * sLF;
    o.frU = ${f(W.fAmp)} * sin(aRF) + ${f(W.fHarm)} * sin(2.0 * aRF);
    o.frL = ${f(-W.fFold)} * sRF * sRF;
    o.hlU = ${f(W.hAmp)} * sin(aLH) - ${f(W.hHarm)} * sin(2.0 * aLH);
    o.hlL = ${f(W.hFold)} * sLH * sLH - ${f(W.hPush)} * max(0.0, -sin(aLH));
    o.hrU = ${f(W.hAmp)} * sin(aRH) - ${f(W.hHarm)} * sin(2.0 * aRH);
    o.hrL = ${f(W.hFold)} * sRH * sRH - ${f(W.hPush)} * max(0.0, -sin(aRH));
    o.bob = ${f(W.bobBase)} + ${f(W.bobAmp)} * cos(2.0 * KZ_HORSE_TAU * p);
    o.pitch = ${f(W.pitchAmp)} * sin(2.0 * KZ_HORSE_TAU * p);
    o.neck = ${f(W.neckAmp)} * sin(2.0 * KZ_HORSE_TAU * p - 0.5);
    o.head = ${f(W.headAmp)} * sin(2.0 * KZ_HORSE_TAU * p - 0.5);
    o.tailP = ${f(W.tailBase)} + ${f(W.tailAmp)} * sin(2.0 * KZ_HORSE_TAU * p);
    o.tailS = ${f(W.tailSway)} * sin(KZ_HORSE_TAU * p);
  } else if (gait < 3.5) {
    float p = fract(phase);
    float aLH = (p - ${f(T.lhOff)}) * KZ_HORSE_TAU;
    float aLF = (p - ${f(T.lfOff)}) * KZ_HORSE_TAU;
    float aRH = (p - ${f(T.rhOff)}) * KZ_HORSE_TAU;
    float aRF = (p - ${f(T.rfOff)}) * KZ_HORSE_TAU;
    float sLF = max(0.0, cos(aLF)); float sRF = max(0.0, cos(aRF));
    float sLH = max(0.0, cos(aLH)); float sRH = max(0.0, cos(aRH));
    o.flU = ${f(T.fAmp)} * sin(aLF) + ${f(T.fHarm)} * sin(2.0 * aLF);
    o.flL = ${f(-T.fFold)} * sLF * sLF;
    o.frU = ${f(T.fAmp)} * sin(aRF) + ${f(T.fHarm)} * sin(2.0 * aRF);
    o.frL = ${f(-T.fFold)} * sRF * sRF;
    o.hlU = ${f(T.hAmp)} * sin(aLH) - ${f(T.hHarm)} * sin(2.0 * aLH);
    o.hlL = ${f(T.hFold)} * sLH * sLH - ${f(T.hPush)} * max(0.0, -sin(aLH));
    o.hrU = ${f(T.hAmp)} * sin(aRH) - ${f(T.hHarm)} * sin(2.0 * aRH);
    o.hrL = ${f(T.hFold)} * sRH * sRH - ${f(T.hPush)} * max(0.0, -sin(aRH));
    o.bob = ${f(T.bobBase)} + ${f(T.bobAmp)} * sin(2.0 * KZ_HORSE_TAU * p + ${f(T.bobPhase)});
    o.pitch = ${f(T.pitchAmp)} * sin(2.0 * KZ_HORSE_TAU * p);
    o.neck = ${f(T.neckBase)} + ${f(T.neckAmp)} * sin(2.0 * KZ_HORSE_TAU * p);
    o.head = ${f(T.headBase)};
    o.tailP = ${f(T.tailBase)} + ${f(T.tailAmp)} * sin(2.0 * KZ_HORSE_TAU * p);
    o.riderLean = ${f(T.riderLean)};
  } else {
    float p = fract(phase);
    float aLH = (p - ${f(G.lhOff)}) * KZ_HORSE_TAU;
    float aLF = (p - ${f(G.lfOff)}) * KZ_HORSE_TAU;
    float aRH = (p - ${f(G.rhOff)}) * KZ_HORSE_TAU;
    float aRF = (p - ${f(G.rfOff)}) * KZ_HORSE_TAU;
    float sLF = max(0.0, cos(aLF)); float sRF = max(0.0, cos(aRF));
    float sLH = max(0.0, cos(aLH)); float sRH = max(0.0, cos(aRH));
    o.flU = ${f(G.fAmp)} * sin(aLF) + ${f(G.fHarm)} * sin(2.0 * aLF);
    o.flL = ${f(-G.fFold)} * sLF * sLF;
    o.frU = ${f(G.fAmp)} * sin(aRF) + ${f(G.fHarm)} * sin(2.0 * aRF);
    o.frL = ${f(-G.fFold)} * sRF * sRF;
    o.hlU = ${f(G.hAmp)} * sin(aLH) - ${f(G.hHarm)} * sin(2.0 * aLH);
    o.hlL = ${f(G.hFold)} * sLH * sLH - ${f(G.hPush)} * max(0.0, -sin(aLH));
    o.hrU = ${f(G.hAmp)} * sin(aRH) - ${f(G.hHarm)} * sin(2.0 * aRH);
    o.hrL = ${f(G.hFold)} * sRH * sRH - ${f(G.hPush)} * max(0.0, -sin(aRH));
    o.bob = ${f(G.bobBase)} + ${f(G.bobAmp)} * sin(KZ_HORSE_TAU * p + ${f(G.bobPhase)});
    o.pitch = ${f(G.pitchAmp)} * sin(KZ_HORSE_TAU * p - 0.4);
    o.neck = ${f(G.neckBase)} + ${f(G.neckAmp)} * sin(KZ_HORSE_TAU * p - 1.2);
    o.head = ${f(G.headBase)} + ${f(G.headAmp)} * sin(KZ_HORSE_TAU * p - 1.2);
    o.tailP = ${f(G.tailBase)} + ${f(G.tailAmp)} * sin(KZ_HORSE_TAU * p - 0.8);
    o.tailS = ${f(G.tailSway)} * sin(KZ_HORSE_TAU * p);
    o.riderLean = ${f(G.riderLean)} + ${f(G.riderLeanAmp)} * sin(KZ_HORSE_TAU * p - 0.6);
  }
  return o;
}

vec3 kzHorseApplyPos(vec3 v, float part, KzHorsePose o, float led, vec2 hand) {
  if (part > 13.5) {
    if (led < 0.002) return vec3(0.0);
    float t = clamp((v.z - KZ_HP_CHIN.z) / (KZ_HP_HAND.z - KZ_HP_CHIN.z), 0.0, 1.0);
    float w = 1.0 - t;
    vec3 chin = kzHorseRotX(KZ_HP_CHIN, KZ_HP_HEAD, o.head);
    chin = kzHorseRotX(chin, KZ_HP_NECK, o.neck);
    chin = kzHorseRotX(chin, KZ_HP_BODY, o.pitch);
    vec3 seat = chin + vec3(o.swayX, o.bob, 0.0);
    vec3 rope = v + (chin - KZ_HP_CHIN + vec3(o.swayX, o.bob, 0.0)) * w + vec3(hand.x, 0.0, hand.y) * t;
    return seat + (rope - seat) * led;
  }
  if (part > 2.5 && part < 3.5) v = kzHorseRotX(v, KZ_HP_EARL, o.earL);
  else if (part > 3.5 && part < 4.5) v = kzHorseRotX(v, KZ_HP_EARR, o.earR);
  if (part > 1.5 && part < 4.5) v = kzHorseRotX(v, KZ_HP_HEAD, o.head);
  if (part > 0.5 && part < 4.5) v = kzHorseRotX(v, KZ_HP_NECK, o.neck);
  else if (part > 4.5 && part < 5.5) {
    v = kzHorseRotX(v, KZ_HP_TAIL, o.tailP);
    v = kzHorseRotZ(v, KZ_HP_TAIL, o.tailS);
  } else if (part > 6.5 && part < 7.5) {
    v = kzHorseRotX(v, KZ_HP_FLL, o.flL);
    v = kzHorseRotX(v, KZ_HP_FLU, o.flU);
  } else if (part > 5.5 && part < 6.5) v = kzHorseRotX(v, KZ_HP_FLU, o.flU);
  else if (part > 8.5 && part < 9.5) {
    v = kzHorseRotX(v, KZ_HP_FRL, o.frL);
    v = kzHorseRotX(v, KZ_HP_FRU, o.frU);
  } else if (part > 7.5 && part < 8.5) v = kzHorseRotX(v, KZ_HP_FRU, o.frU);
  else if (part > 10.5 && part < 11.5) {
    v = kzHorseRotX(v, KZ_HP_HLL, o.hlL);
    v = kzHorseRotX(v, KZ_HP_HLU, o.hlU);
  } else if (part > 9.5 && part < 10.5) v = kzHorseRotX(v, KZ_HP_HLU, o.hlU);
  else if (part > 12.5 && part < 13.5) {
    v = kzHorseRotX(v, KZ_HP_HRL, o.hrL);
    v = kzHorseRotX(v, KZ_HP_HRU, o.hrU);
  } else if (part > 11.5 && part < 12.5) v = kzHorseRotX(v, KZ_HP_HRU, o.hrU);
  v = kzHorseRotX(v, KZ_HP_BODY, o.pitch);
  v.x += o.swayX;
  v.y += o.bob;
  return v;
}

vec3 kzHorseApplyNorm(vec3 n, float part, KzHorsePose o) {
  if (part > 13.5) return n;
  if (part > 2.5 && part < 3.5) n = kzHorseNormX(n, o.earL);
  else if (part > 3.5 && part < 4.5) n = kzHorseNormX(n, o.earR);
  if (part > 1.5 && part < 4.5) n = kzHorseNormX(n, o.head);
  if (part > 0.5 && part < 4.5) n = kzHorseNormX(n, o.neck);
  else if (part > 4.5 && part < 5.5) {
    n = kzHorseNormX(n, o.tailP);
    n = kzHorseNormZ(n, o.tailS);
  } else if (part > 6.5 && part < 7.5) {
    n = kzHorseNormX(n, o.flL);
    n = kzHorseNormX(n, o.flU);
  } else if (part > 5.5 && part < 6.5) n = kzHorseNormX(n, o.flU);
  else if (part > 8.5 && part < 9.5) {
    n = kzHorseNormX(n, o.frL);
    n = kzHorseNormX(n, o.frU);
  } else if (part > 7.5 && part < 8.5) n = kzHorseNormX(n, o.frU);
  else if (part > 10.5 && part < 11.5) {
    n = kzHorseNormX(n, o.hlL);
    n = kzHorseNormX(n, o.hlU);
  } else if (part > 9.5 && part < 10.5) n = kzHorseNormX(n, o.hlU);
  else if (part > 12.5 && part < 13.5) {
    n = kzHorseNormX(n, o.hrL);
    n = kzHorseNormX(n, o.hrU);
  } else if (part > 11.5 && part < 12.5) n = kzHorseNormX(n, o.hrU);
  return kzHorseNormX(n, o.pitch);
}
`;
})();

// Preallocated dust ring buffer: no per-frame allocation, stateless absolute-time birth formula.
export function createHorseDustBuffer(capacity = H.dustMax) {
  return {
    capacity,
    pos: new Float32Array(capacity * 4),  // x, y, z, size
    meta: new Float32Array(capacity * 4), // alpha, tint, spin, pad
    count: 0,
  };
}

const _dustProbe = { x: 0, z: 0, dx: 0, dz: 0, yaw: 0, travel: 0, alpha: 1 };
export function sampleHorseDust(horses, time, terrain, viewer, policy, enabled, windDir, out) {
  out.count = 0;
  if (!enabled || !policy?.dust || !horses.length) return 0;
  const maxDist = Math.min(H.dustRange, policy.cullDist);
  const wx = windDir ? windDir[0] : 0, wz = windDir ? windDir[1] : 0;
  let fastVisible = 0;
  for (let i = 0; i < horses.length; i++) {
    const h = horses[i];
    if (!h.moving || h.speed < H.dustSpeed || h.alpha <= .05) continue;
    if (viewer && Math.hypot(h.x - viewer.x, h.z - viewer.z) > maxDist) continue;
    fastVisible++;
  }
  if (!fastVisible) return 0;
  const perHorseCap = Math.min(12, Math.max(2, Math.floor(out.capacity / fastVisible)));
  let count = 0;

  for (let i = 0; i < horses.length && count < out.capacity; i++) {
    const h = horses[i];
    if (!h.moving || h.speed < H.dustSpeed || h.alpha <= .05) continue;
    if (viewer && Math.hypot(h.x - viewer.x, h.z - viewer.z) > maxDist) continue;
    const stride = strideForGait(h.gaitId) * h.scale;
    const stepDist = stride / H.dustPuffsPerStride;
    if (!(stepDist > 0)) continue;
    const gallopMix = clamp((h.speed - H.dustSpeed) / 4, 0, 1);
    const r0 = H.dustTrotMin + (H.dustGallopMin - H.dustTrotMin) * gallopMix;
    const r1 = H.dustTrotMax + (H.dustGallopMax - H.dustTrotMax) * gallopMix;
    const baseOpacity = .24 + .32 * gallopMix;
    const riseH = .45 + .65 * gallopMix;
    const distNow = h.s0 + h.speed * time;
    const latestK = Math.floor(distNow / stepDist);

    for (let m = 0; m < perHorseCap && count < out.capacity; m++) {
      const k = latestK - m;
      const birthDist = k * stepDist;
      const birthTime = (birthDist - h.s0) / h.speed;
      const age = time - birthTime;
      if (age < 0 || age >= H.dustLife) break;
      const s = ((birthDist % h.length) + h.length) % h.length;
      sampleRouteAt(h.route, h.length, s, h.side, _dustProbe);
      if (_dustProbe.alpha <= .05) continue;
      const sideSign = (k & 1) ? 1 : -1;
      const bx = _dustProbe.x - _dustProbe.dx * (.52 * h.scale) - _dustProbe.dz * (sideSign * .18 * h.scale);
      const bz = _dustProbe.z - _dustProbe.dz * (.52 * h.scale) + _dustProbe.dx * (sideSign * .18 * h.scale);
      if ((terrain?.waterAt && terrain.waterAt(bx, bz) > 0) || (terrain?.isSea && terrain.isSea(bx, bz))) continue;
      const by = terrain?.heightAt ? terrain.heightAt(bx, bz) : 0;
      if (!Number.isFinite(by)) continue;
      const u = age / H.dustLife;
      const jx = (horseHash(h.index, k, 151) - .5) * .35;
      const jz = (horseHash(h.index, k, 157) - .5) * .35;
      const sizeScale = .82 + .36 * horseHash(h.index, k, 163);
      const size = (r0 + (r1 - r0) * Math.sqrt(u)) * sizeScale;
      const fadeIn = smoothstep(0, .08, u);
      const fadeOut = (1 - u) * (1 - u);
      const alpha = fadeIn * fadeOut * baseOpacity * _dustProbe.alpha;
      if (alpha < .004) continue;
      const j4 = count * 4;
      out.pos[j4] = bx + jx + (-_dustProbe.dx * .38 + wx * .25) * u;
      out.pos[j4 + 1] = by + .12 + riseH * Math.pow(u, .8);
      out.pos[j4 + 2] = bz + jz + (-_dustProbe.dz * .38 + wz * .25) * u;
      out.pos[j4 + 3] = size;
      out.meta[j4] = alpha;
      out.meta[j4 + 1] = horseHash(h.index, k, 167);
      out.meta[j4 + 2] = horseHash(h.index, k, 173) * TAU;
      out.meta[j4 + 3] = gallopMix;
      count++;
    }
  }
  out.count = count;
  return count;
}
