// Pure rules for posted foot soldiers (spear, archer, guard, scout; stand, sit, kneel; optional straw cape).
// No Three.js, DOM, Math.random or wall clock.

export const SOLDIERS = Object.freeze({
  maxEntries: 48, maxTotal: 200, countMax: 12, spreadMax: 10, defaultSpread: 1.5, // counts / m: strict metadata caps.
  coordinate: 1e6, // m: finite coordinate envelope.
  minGap: .8, lineSpacing: 1.1, clusterYawDeg: 35, clusterAttempts: 16, // m / m / deg / tries: formation spacing rules.
  colliderRadius: .3, standHeight: 1.65, kneelHeight: 1.25, sitHeight: 1.05, // m: per-figure collider cylinder.
  scaleMin: .96, scaleMax: 1.04, // ratio: subtle height variation.
  sizeMax: 1.3, // ratio: largest per-entry size (W2c-41: one figure a map's overlook must read, e.g. the archer's cape and bow).
  // (W2c-46, requirement WW31.5) A watch archer may grow beyond his size with distance, up to farSizeMax of the ordinary
  // figure: drawn at his size within farSizeNear of the viewer and at `far_size` from farSizeFar on, so that from the
  // overlook (58 m off) the mino reads, while from the rock's foot (6 to 13 m) he stands no taller than before.
  farSizeMax: 1.7, farSizeNear: 25, farSizeFar: 45, // ratio / m / m
  farDist: 160, farDistLight: 100, cullDist: 2000, // m: LOD switch and cull distances.
  nearTris: 800, farTris: 180, maxDraws: 3, maxAttributeSlots: 12, // rendering budgets.
  kinds: Object.freeze(['spear', 'archer', 'guard', 'scout']),
  poses: Object.freeze(['stand', 'sit', 'kneel']),
  forms: Object.freeze(['cluster', 'line', 'ring']),
  // Historical lamellar armour lacing (indigo, black, dark red, white) and scout cloth tones (sRGB hex).
  lacing: Object.freeze([0x223656, 0x1c2d48, 0x294168, 0x1b1d20, 0x24262b, 0x6d231e, 0x5b1c18, 0xc8c1b0]),
  scoutCloth: Object.freeze([0x5a4c3b, 0x3b4958, 0x4b5241, 0x6f5e45, 0x4a4640]),
  debugColors: Object.freeze({ spear: 0xff5020, archer: 0x30e840, guard: 0x20d8ff, scout: 0xffe020 }),
  // Equipment tags drawn for each kind (kamakura-figure-kit.js soldierGeometry): 1 hat, 2 helmet and shoulder guards, 3 polearm,
  // 4 bow and quiver, 5 armour skirt, 6 scout staff, sword and robe hem; 7 straw cape follows the per-figure cape flag; 0 always.
  equip: Object.freeze({ spear: Object.freeze([1, 3, 5]), archer: Object.freeze([1, 4, 5]), guard: Object.freeze([2, 3, 5]), scout: Object.freeze([1, 6]) }),
  scoutHatScale: 1.3, scoutHatDrop: .02, // ratio / m: the scout's wide straw brim is the lacquered hat ring widened and lowered.
  scoutHat: 0xa9925c, // sRGB: straw of the scout's hat (the other kinds keep the lacquered leather vertex colour).
});

export const SOLDIER_KINDS = Object.freeze({ spear: 0, archer: 1, guard: 2, scout: 3 });
export const SOLDIER_POSES = Object.freeze({ stand: 0, sit: 1, kneel: 2 });

// Shared pivots and pose constants: used by soldierPose (JS), SOLDIER_POSE_GLSL (shader) and kamakura-figure-kit.js.
export const SOLDIER_RIG = Object.freeze({
  pivots: Object.freeze({
    head: Object.freeze([0, 1.40, 0]),
    hipL: Object.freeze([-.10, .84, 0]),
    kneeL: Object.freeze([-.10, .44, 0]),
    hipR: Object.freeze([.10, .84, 0]),
    kneeR: Object.freeze([.10, .44, 0]),
    shL: Object.freeze([-.23, 1.31, 0]),
    elL: Object.freeze([-.25, 1.04, 0]),
    shR: Object.freeze([.23, 1.31, 0]),
    elR: Object.freeze([.25, 1.04, 0]),
    weapon: Object.freeze([0, 0, -.15]), // butt of the polearm and the scout's staff (x .27); the bow stands at z -.05 (bowZ).
    bowZ: -.05,
  }),
  // Idle life repeats every `period` seconds: sway 12 s, breath 4 s, a look around every 8 s alternating by a 3-look pattern.
  idle: Object.freeze({
    period: 24, swayRate: Math.PI * 2 / 12, swayAmp: .018, breathRate: Math.PI * 2 / 4, breathAmp: .005,
    lookPeriod: 8, lookPattern: 3, lookAmp: .40, nodRate: Math.PI * 2 / 8, nodAmp: .03,
  }),
  stand: Object.freeze({
    hipDrop: 0,
    lThighX: 0, lThighY: 0, lShinX: 0, lShinZ: 0,
    rThighX: 0, rThighY: 0, rShinX: 0, rShinZ: 0,
    weaponTilt: 0,
  }),
  kneel: Object.freeze({
    hipDrop: -.364,
    lThighX: 1.48, lThighY: 0, lShinX: -1.48, lShinZ: 0,
    rThighX: -.15, rThighY: 0, rShinX: -1.55, rShinZ: 0,
    weaponTilt: 0,
  }),
  // Cross-legged: thighs forward and splayed 52 degrees, each shin folded back under the opposite thigh (rad; hipDrop in m).
  sit: Object.freeze({
    hipDrop: -.733,
    lThighX: 1.44, lThighY: .9, lShinX: 0, lShinZ: 2.79,
    rThighX: 1.44, rThighY: -.9, rShinX: 0, rShinZ: -2.79,
    weaponTilt: .22,
  }),
  // Shoulder and elbow pitch [left shoulder, left elbow, right shoulder, right elbow] in rad, solved so the hand meets the weapon:
  // the right hand grips the upright shaft at 1.05 m (kneeling: the same grip 0.36 m lower), the left hand holds the bow at its grip.
  arms: Object.freeze({
    poleStand: Object.freeze([.08, .15, -.42, 1.94]),
    poleSit: Object.freeze([.30, .50, -.66, 1.955]),
    poleKneel: Object.freeze([.08, .15, -.42, 1.94]),
    archerStand: Object.freeze([.05, .10, .05, .12]),
    archerSit: Object.freeze([-.825, 1.675, .30, .50]),
  }),
});

const S = SOLDIERS;
const R = SOLDIER_RIG;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const ENTRY_KEYS = new Set(['x', 'y', 'yaw', 'kind', 'count', 'spread', 'form', 'pose', 'cape', 'size', 'watch', 'far_size']);
const KINDS = new Set(S.kinds);
const POSES = new Set(S.poses);
const FORMS = new Set(S.forms);

const fail = () => { throw new Error('兵の指定が不正です'); };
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

export function soldierHash(a, b, salt = 0) {
  let n = Math.imul(Math.round(a * 16) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 16) ^ salt, 0xc2b2ae35);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function soldiersEnabled(search = '') {
  const q = new URLSearchParams(search);
  return q.get('soldiers') !== '0' && q.get('layers') !== '0';
}

export function soldiersPolicy(quality = 'standard', step = 0) {
  const s = clamp(Math.floor(Number.isFinite(step) ? step : 0), 0, 3);
  const baseFar = quality === 'light' ? S.farDistLight : S.farDist;
  const farFactor = s >= 3 ? .35 : s >= 2 ? .5 : s === 1 ? .85 : 1;
  const cullFactor = s >= 3 ? .4 : s >= 2 ? .6 : s === 1 ? .85 : 1;
  return {
    quality: quality === 'light' ? 'light' : 'standard',
    step: s,
    farDist: baseFar * farFactor,
    cullDist: S.cullDist * cullFactor,
  };
}

export function validateSoldiers(value) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length > S.maxEntries) fail();
  let total = 0;
  const entries = value.map(e => {
    if (!isPlain(e) || !onlyKeys(e, ENTRY_KEYS)) fail();
    if (!finite(e.x, -S.coordinate, S.coordinate) || !finite(e.y, -S.coordinate, S.coordinate)) fail();
    const yaw = e.yaw === undefined ? 0 : e.yaw;
    if (!finite(yaw, -1e6, 1e6)) fail();
    if (typeof e.kind !== 'string' || !KINDS.has(e.kind)) fail();
    const count = e.count === undefined ? 1 : e.count;
    if (!intRange(count, 1, S.countMax)) fail();
    const spread = e.spread === undefined ? (count > 1 ? S.defaultSpread : 0) : e.spread;
    if (!finite(spread, 0, S.spreadMax)) fail();
    const form = e.form === undefined ? 'cluster' : e.form;
    if (typeof form !== 'string' || !FORMS.has(form)) fail();
    const pose = e.pose === undefined ? 'stand' : e.pose;
    if (typeof pose !== 'string' || !POSES.has(pose)) fail();
    const cape = e.cape === undefined ? 0 : e.cape;
    if (!finite(cape, 0, 1)) fail();
    const size = e.size === undefined ? 1 : e.size;
    if (!finite(size, 1, S.sizeMax)) fail();
    const watch = e.watch === undefined ? false : e.watch;
    if (typeof watch !== 'boolean') fail();
    if (watch && (e.kind !== 'archer' || e.pose !== 'stand' && e.pose !== undefined)) fail();
    const farSize = e.far_size === undefined ? size : e.far_size;
    if (!finite(farSize, size, S.farSizeMax) || (farSize !== size && !watch)) fail();
    total += count;
    return { x: e.x, y: e.y, yaw, kind: e.kind, count, spread, form, pose, cape, size, watch, farSize };
  });
  if (total > S.maxTotal) fail();
  return entries;
}

// Shared with the horses layer: inside the map, walkable, not water, ground height known. No terrain at all counts as open ground.
export function dryWalkable(terrain, x, z) {
  if (!terrain) return true;
  const b = terrain.bounds;
  if (b && (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ)) return false;
  if (terrain.walkable && !terrain.walkable(x, z)) return false;
  if (terrain.waterAt && terrain.waterAt(x, z) > 0) return false;
  const y = terrain.heightAt ? terrain.heightAt(x, z) : 0;
  return Number.isFinite(y);
}

// `&soldierbow=0` draws the foot archer's bow in oak, as before W2c-41 (otherwise black lacquer, which reads against stone).
export function soldierBowLacquered(search = '') {
  return new URLSearchParams(search).get('soldierbow') !== '0';
}

// `&soldiersize=0` draws every figure at the entry-free size (as before W2c-41).
export function soldierSizeEnabled(search = '') {
  return new URLSearchParams(search).get('soldiersize') !== '0';
}

// `&minobright=0` draws the watch archer's mino with the dark hem tier of W2c-45 (otherwise pale straw to the hem, W2c-46).
export function soldierMinoBright(search = '') {
  return new URLSearchParams(search).get('minobright') !== '0';
}

// `&archerfar=0` draws a watch archer at his size at every distance (no `far_size` growth, as before W2c-46).
export function soldierFarSizeEnabled(search = '') {
  return new URLSearchParams(search).get('archerfar') !== '0';
}

// The scale a figure is drawn at, relative to its placed scale, at distance d (m) from the viewer: 1 for every figure but a
// watch archer with a `far_size`, who grows smoothly from his size at farSizeNear to his far size at farSizeFar.
export function soldierDistanceScale(s, d) {
  if (!s.farScale || s.farScale === 1) return 1;
  return 1 + (s.farScale - 1) * smoothstep(S.farSizeNear, S.farSizeFar, d);
}

// `&archerwatch=0` draws watch-flagged archers with the default figure (as before W2c-44).
export function soldierWatchEnabled(search = '') {
  return new URLSearchParams(search).get('archerwatch') !== '0';
}

export function prepareSoldiers(context) {
  const entries = validateSoldiers(context?.data?.meta?.soldiers);
  const sized = soldierSizeEnabled(context?.search);
  const watched = soldierWatchEnabled(context?.search);
  const grows = sized && watched && soldierFarSizeEnabled(context?.search);
  const byKind = { spear: 0, archer: 0, guard: 0, scout: 0 };
  const byPose = { stand: 0, sit: 0, kneel: 0 };
  if (!entries || !soldiersEnabled(context?.search)) {
    return { soldiers: [], dropped: 0, counts: { total: 0, byKind, byPose } };
  }
  const terrain = context?.game?.terrain || context?.terrain;
  const soldiers = [];
  let dropped = 0;

  const tooClose = (x, z) => {
    for (let i = 0; i < soldiers.length; i++) {
      if (Math.hypot(x - soldiers[i].x, z - soldiers[i].z) < S.minGap - 1e-9) return true;
    }
    return false;
  };

  for (let ei = 0; ei < entries.length; ei++) {
    const e = entries[ei];
    const cx = e.x, cz = -e.y;
    const baseYaw = -e.yaw * DEG;
    const rx = Math.cos(baseYaw), rz = -Math.sin(baseYaw);
    const kindId = SOLDIER_KINDS[e.kind];
    const poseId = SOLDIER_POSES[e.pose];

    for (let m = 0; m < e.count; m++) {
      let px = cx, pz = cz, yaw = baseYaw, placed = false;

      if (e.form === 'line') {
        const off = (m - (e.count - 1) / 2) * S.lineSpacing;
        px = cx + rx * off;
        pz = cz + rz * off;
        yaw = baseYaw;
        placed = dryWalkable(terrain, px, pz) && !tooClose(px, pz);
      } else if (e.form === 'ring') {
        if (e.count === 1 || e.spread === 0) {
          px = cx; pz = cz; yaw = baseYaw;
        } else {
          const angle = baseYaw + (m / e.count) * TAU;
          px = cx + Math.sin(angle) * e.spread;
          pz = cz + Math.cos(angle) * e.spread;
          yaw = Math.atan2(-(cx - px), -(cz - pz));
        }
        placed = dryWalkable(terrain, px, pz) && !tooClose(px, pz);
      } else {
        // cluster: loose scatter inside spread, facing baseYaw +/- 35 deg.
        const yawDelta = e.count === 1 && e.spread === 0
          ? 0
          : (soldierHash(ei * 31 + m, 3, 19) * 2 - 1) * S.clusterYawDeg * DEG;
        yaw = baseYaw + yawDelta;
        if (e.count === 1 && e.spread === 0) {
          px = cx; pz = cz;
          placed = dryWalkable(terrain, px, pz) && !tooClose(px, pz);
        } else {
          for (let attempt = 0; attempt < S.clusterAttempts; attempt++) {
            const rad = e.spread * Math.sqrt(soldierHash(ei * 61 + m, attempt, 23));
            const ang = soldierHash(ei * 61 + m, attempt, 29) * TAU;
            const cxTry = cx + Math.cos(ang) * rad;
            const czTry = cz + Math.sin(ang) * rad;
            if (dryWalkable(terrain, cxTry, czTry) && !tooClose(cxTry, czTry)) {
              px = cxTry; pz = czTry; placed = true; break;
            }
          }
        }
      }

      if (!placed) { dropped++; continue; }

      const idx = soldiers.length;
      const y = terrain?.heightAt ? terrain.heightAt(px, pz) : 0;
      const seed = soldierHash(ei * 97 + m, idx, 37);
      const watch = watched && e.watch;
      const scale = (S.scaleMin + (S.scaleMax - S.scaleMin) * soldierHash(ei * 97 + m, idx, 41)) * (sized ? e.size : 1);
      const cape = e.cape >= 1 ? true : e.cape > 0 && soldierHash(ei * 97 + m, idx, 43) < e.cape;
      const palette = e.kind === 'scout' ? S.scoutCloth : S.lacing;
      const tintIndex = Math.floor(soldierHash(ei * 97 + m, idx, 47) * palette.length);
      soldiers.push({
        id: `soldier-${ei}-${m}`,
        index: idx, entry: ei, member: m,
        kind: e.kind, kindId, pose: e.pose, poseId, form: e.form,
        x: px, y: Number.isFinite(y) ? y : 0, z: pz, yaw, scale, seed, cape,
        watch, farScale: watch && grows ? e.farSize / e.size : 1,
        tintIndex, tint: palette[tintIndex],
      });
      byKind[e.kind]++;
      byPose[e.pose]++;
    }
  }

  return { soldiers, dropped, counts: { total: soldiers.length, byKind, byPose } };
}

export function soldierCircles(soldiers) {
  return soldiers.map(s => ({
    x: s.x, z: s.z, r: S.colliderRadius,
    height: (s.pose === 'sit' ? S.sitHeight : s.pose === 'kneel' ? S.kneelHeight : S.standHeight) * s.scale,
  }));
}

// CPU mirror of the per-kind equipment choice in the vertex shader: is a vertex with this equipment tag drawn?
export function soldierShows(kind, tag, cape = false) {
  const k = typeof kind === 'string' ? kind : S.kinds[kind];
  if (tag === 0) return true;
  if (tag === 7) return !!cape;
  return S.equip[k]?.includes(tag) ?? false;
}

// Plain JS pose rule; SOLDIER_POSE_GLSL is generated from the exact same SOLDIER_RIG constants.
export function soldierPose(kind, pose, time = 0, seed = 0, out = {}) {
  const kId = typeof kind === 'string' ? (SOLDIER_KINDS[kind] ?? 0) : kind;
  const pId = typeof pose === 'string' ? (SOLDIER_POSES[pose] ?? 0) : pose;
  const I = R.idle;
  const base = pId === 1 ? R.sit : pId === 2 ? R.kneel : R.stand;

  const swayX = pId === 0 ? I.swayAmp * Math.sin(time * I.swayRate + seed * TAU) : 0;
  const breathY = I.breathAmp * Math.sin(time * I.breathRate + seed * 11);
  const lookCycle = fract(time / I.lookPeriod + seed);
  const lookEnv = smoothstep(0, .08, lookCycle) * (1 - smoothstep(.24, .34, lookCycle));
  const lookIndex = Math.floor(time / I.lookPeriod + seed), lookSlot = lookIndex - Math.floor(lookIndex / I.lookPattern) * I.lookPattern;
  const lookDir = Math.sin(lookSlot * 2.1 + seed * 17) >= 0 ? 1 : -1;
  const headYaw = I.lookAmp * lookEnv * lookDir;
  const headPitch = I.nodAmp * Math.sin(time * I.nodRate + seed * 5.3);

  // Arms depend on kind (archer holds bow on left; spear/guard/scout hold polearm/staff on right) and pose.
  const AR = R.arms;
  const a = kId === 1
    ? (pId === 1 ? AR.archerSit : AR.archerStand)
    : pId === 1 ? AR.poleSit : pId === 2 ? AR.poleKneel : AR.poleStand;
  const lArmX = a[0], lElbX = a[1], rArmX = a[2], rElbX = a[3];

  out.hipDrop = base.hipDrop;
  out.lThighX = base.lThighX; out.lThighY = base.lThighY;
  out.lShinX = base.lShinX; out.lShinZ = base.lShinZ;
  out.rThighX = base.rThighX; out.rThighY = base.rThighY;
  out.rShinX = base.rShinX; out.rShinZ = base.rShinZ;
  out.lArmX = lArmX; out.lElbX = lElbX;
  out.rArmX = rArmX; out.rElbX = rElbX;
  out.weaponTilt = base.weaponTilt;
  out.weaponZ = kId === 1 ? R.pivots.bowZ : R.pivots.weapon[2];
  out.swayX = swayX; out.breathY = breathY;
  out.headYaw = headYaw; out.headPitch = headPitch;
  return out;
}

function rotX(x, y, z, p, a, out) {
  const dy = y - p[1], dz = z - p[2], c = Math.cos(a), s = Math.sin(a);
  out.x = x; out.y = p[1] + dy * c - dz * s; out.z = p[2] + dy * s + dz * c;
}
function rotY(x, y, z, p, a, out) {
  const dx = x - p[0], dz = z - p[2], c = Math.cos(a), s = Math.sin(a);
  out.x = p[0] + dx * c + dz * s; out.y = y; out.z = p[2] - dx * s + dz * c;
}
function rotZ(x, y, z, p, a, out) {
  const dx = x - p[0], dy = y - p[1], c = Math.cos(a), s = Math.sin(a);
  out.x = p[0] + dx * c - dy * s; out.y = p[1] + dx * s + dy * c; out.z = z;
}

// Pure CPU mirror of the soldier vertex shader kinematic chain. Caller owns out.
export function applySoldierPosePoint(x, y, z, part, pose, out) {
  const P = R.pivots;
  out.x = x; out.y = y; out.z = z;
  if (part === 10) {
    // Weapon: butt stays fixed at y = 0; only tilts around its ground pivot in sit pose.
    rotX(out.x, out.y, out.z, [0, 0, pose.weaponZ ?? P.weapon[2]], pose.weaponTilt, out);
    return out;
  }
  if (part === 1) {
    rotX(out.x, out.y, out.z, P.head, pose.headPitch, out);
    rotY(out.x, out.y, out.z, P.head, pose.headYaw, out);
    out.x += pose.swayX;
    out.y += pose.hipDrop + pose.breathY;
    return out;
  }
  if (part === 3) {
    rotX(out.x, out.y, out.z, P.kneeL, pose.lShinX, out);
    rotZ(out.x, out.y, out.z, P.kneeL, pose.lShinZ, out);
    rotX(out.x, out.y, out.z, P.hipL, pose.lThighX, out);
    rotY(out.x, out.y, out.z, P.hipL, pose.lThighY, out);
    out.y += pose.hipDrop;
    return out;
  }
  if (part === 2) {
    rotX(out.x, out.y, out.z, P.hipL, pose.lThighX, out);
    rotY(out.x, out.y, out.z, P.hipL, pose.lThighY, out);
    out.x += pose.swayX * clamp((y - .44) / .40, 0, 1);
    out.y += pose.hipDrop;
    return out;
  }
  if (part === 5) {
    rotX(out.x, out.y, out.z, P.kneeR, pose.rShinX, out);
    rotZ(out.x, out.y, out.z, P.kneeR, pose.rShinZ, out);
    rotX(out.x, out.y, out.z, P.hipR, pose.rThighX, out);
    rotY(out.x, out.y, out.z, P.hipR, pose.rThighY, out);
    out.y += pose.hipDrop;
    return out;
  }
  if (part === 4) {
    rotX(out.x, out.y, out.z, P.hipR, pose.rThighX, out);
    rotY(out.x, out.y, out.z, P.hipR, pose.rThighY, out);
    out.x += pose.swayX * clamp((y - .44) / .40, 0, 1);
    out.y += pose.hipDrop;
    return out;
  }
  if (part === 7) {
    rotX(out.x, out.y, out.z, P.elL, pose.lElbX, out);
    rotX(out.x, out.y, out.z, P.shL, pose.lArmX, out);
    out.x += pose.swayX;
    out.y += pose.hipDrop + pose.breathY;
    return out;
  }
  if (part === 6) {
    rotX(out.x, out.y, out.z, P.shL, pose.lArmX, out);
    out.x += pose.swayX;
    out.y += pose.hipDrop + pose.breathY;
    return out;
  }
  if (part === 9) {
    rotX(out.x, out.y, out.z, P.elR, pose.rElbX, out);
    rotX(out.x, out.y, out.z, P.shR, pose.rArmX, out);
    out.x += pose.swayX;
    out.y += pose.hipDrop + pose.breathY;
    return out;
  }
  if (part === 8) {
    rotX(out.x, out.y, out.z, P.shR, pose.rArmX, out);
    out.x += pose.swayX;
    out.y += pose.hipDrop + pose.breathY;
    return out;
  }
  // part === 0: torso / pelvis / skirt / cape / o-sode / hip gear
  const skirtLift = Math.max(0, .82 - y) * Math.max(0, -pose.hipDrop - .42) * 3.1;
  out.x += pose.swayX;
  out.y += pose.hipDrop + pose.breathY * clamp((y - .85) / .50, 0, 1) + skirtLift;
  out.z -= skirtLift * .28;
  return out;
}

const f = n => { const s = Number(n).toFixed(6); return s === '-0.000000' ? '0.000000' : s; };
const v3 = a => `vec3(${f(a[0])}, ${f(a[1])}, ${f(a[2])})`;

// Generated from SOLDIER_RIG so the vertex shader cannot drift from soldierPose().
export const SOLDIER_POSE_GLSL = (() => {
  const P = R.pivots, I = R.idle, ST = R.stand, KN = R.kneel, SI = R.sit, AR = R.arms;
  return `
const float KZ_SOL_TAU = ${f(TAU)};
const vec3 KZ_SP_HEAD = ${v3(P.head)};
const vec3 KZ_SP_HIPL = ${v3(P.hipL)};
const vec3 KZ_SP_KNEEL = ${v3(P.kneeL)};
const vec3 KZ_SP_HIPR = ${v3(P.hipR)};
const vec3 KZ_SP_KNEER = ${v3(P.kneeR)};
const vec3 KZ_SP_SHL = ${v3(P.shL)};
const vec3 KZ_SP_ELL = ${v3(P.elL)};
const vec3 KZ_SP_SHR = ${v3(P.shR)};
const vec3 KZ_SP_ELR = ${v3(P.elR)};
const vec3 KZ_SP_WEAP = ${v3(P.weapon)};

struct KzSoldierPose {
  float hipDrop;
  float lThighX; float lThighY; float lShinX; float lShinZ;
  float rThighX; float rThighY; float rShinX; float rShinZ;
  float lArmX; float lElbX; float rArmX; float rElbX;
  float weaponTilt; float weaponZ;
  float swayX; float breathY; float headYaw; float headPitch;
};

vec3 kzSolRotX(vec3 v, vec3 piv, float a) {
  vec3 d = v - piv; float c = cos(a); float s = sin(a);
  return piv + vec3(d.x, d.y * c - d.z * s, d.y * s + d.z * c);
}
vec3 kzSolRotY(vec3 v, vec3 piv, float a) {
  vec3 d = v - piv; float c = cos(a); float s = sin(a);
  return piv + vec3(d.x * c + d.z * s, d.y, -d.x * s + d.z * c);
}
vec3 kzSolRotZ(vec3 v, vec3 piv, float a) {
  vec3 d = v - piv; float c = cos(a); float s = sin(a);
  return piv + vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z);
}
vec3 kzSolNormX(vec3 n, float a) {
  float c = cos(a); float s = sin(a);
  return vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
}
vec3 kzSolNormY(vec3 n, float a) {
  float c = cos(a); float s = sin(a);
  return vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
}
vec3 kzSolNormZ(vec3 n, float a) {
  float c = cos(a); float s = sin(a);
  return vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
}

KzSoldierPose kzEvalSoldierPose(float kind, float pose, float time, float seed) {
  KzSoldierPose o;
  if (pose > 0.5 && pose < 1.5) {
    o.hipDrop = ${f(SI.hipDrop)};
    o.lThighX = ${f(SI.lThighX)}; o.lThighY = ${f(SI.lThighY)}; o.lShinX = ${f(SI.lShinX)}; o.lShinZ = ${f(SI.lShinZ)};
    o.rThighX = ${f(SI.rThighX)}; o.rThighY = ${f(SI.rThighY)}; o.rShinX = ${f(SI.rShinX)}; o.rShinZ = ${f(SI.rShinZ)};
    o.weaponTilt = ${f(SI.weaponTilt)};
  } else if (pose > 1.5) {
    o.hipDrop = ${f(KN.hipDrop)};
    o.lThighX = ${f(KN.lThighX)}; o.lThighY = ${f(KN.lThighY)}; o.lShinX = ${f(KN.lShinX)}; o.lShinZ = ${f(KN.lShinZ)};
    o.rThighX = ${f(KN.rThighX)}; o.rThighY = ${f(KN.rThighY)}; o.rShinX = ${f(KN.rShinX)}; o.rShinZ = ${f(KN.rShinZ)};
    o.weaponTilt = ${f(KN.weaponTilt)};
  } else {
    o.hipDrop = ${f(ST.hipDrop)};
    o.lThighX = ${f(ST.lThighX)}; o.lThighY = ${f(ST.lThighY)}; o.lShinX = ${f(ST.lShinX)}; o.lShinZ = ${f(ST.lShinZ)};
    o.rThighX = ${f(ST.rThighX)}; o.rThighY = ${f(ST.rThighY)}; o.rShinX = ${f(ST.rShinX)}; o.rShinZ = ${f(ST.rShinZ)};
    o.weaponTilt = ${f(ST.weaponTilt)};
  }
  o.swayX = pose < 0.5 ? ${f(I.swayAmp)} * sin(time * ${f(I.swayRate)} + seed * KZ_SOL_TAU) : 0.0;
  o.breathY = ${f(I.breathAmp)} * sin(time * ${f(I.breathRate)} + seed * 11.0);
  float lookCycle = fract(time / ${f(I.lookPeriod)} + seed);
  float lookEnv = smoothstep(0.0, 0.08, lookCycle) * (1.0 - smoothstep(0.24, 0.34, lookCycle));
  float lookSlot = mod(floor(time / ${f(I.lookPeriod)} + seed), ${f(I.lookPattern)});
  float lookDir = sin(lookSlot * 2.1 + seed * 17.0) >= 0.0 ? 1.0 : -1.0;
  o.headYaw = ${f(I.lookAmp)} * lookEnv * lookDir;
  o.headPitch = ${f(I.nodAmp)} * sin(time * ${f(I.nodRate)} + seed * 5.3);
  o.weaponZ = (kind > 0.5 && kind < 1.5) ? ${f(P.bowZ)} : ${f(P.weapon[2])};

  o.lArmX = ${f(AR.poleStand[0])}; o.lElbX = ${f(AR.poleStand[1])}; o.rArmX = ${f(AR.poleStand[2])}; o.rElbX = ${f(AR.poleStand[3])};
  if (kind > 0.5 && kind < 1.5) {
    o.lArmX = (pose > 0.5 && pose < 1.5) ? ${f(AR.archerSit[0])} : ${f(AR.archerStand[0])};
    o.lElbX = (pose > 0.5 && pose < 1.5) ? ${f(AR.archerSit[1])} : ${f(AR.archerStand[1])};
    o.rArmX = (pose > 0.5 && pose < 1.5) ? ${f(AR.archerSit[2])} : ${f(AR.archerStand[2])};
    o.rElbX = (pose > 0.5 && pose < 1.5) ? ${f(AR.archerSit[3])} : ${f(AR.archerStand[3])};
  } else if (pose > 0.5 && pose < 1.5) {
    o.lArmX = ${f(AR.poleSit[0])}; o.lElbX = ${f(AR.poleSit[1])}; o.rArmX = ${f(AR.poleSit[2])}; o.rElbX = ${f(AR.poleSit[3])};
  } else if (pose > 1.5) {
    o.lArmX = ${f(AR.poleKneel[0])}; o.lElbX = ${f(AR.poleKneel[1])}; o.rArmX = ${f(AR.poleKneel[2])}; o.rElbX = ${f(AR.poleKneel[3])};
  }
  return o;
}

float kzSoldierShows(float kind, float tag, float cape) {
  if (tag < 0.5) return 1.0;
  if (tag > 6.5) return step(0.5, cape);
${['spear', 'archer', 'guard', 'scout'].map((k, i) => `  if (abs(kind - ${f(i)}) < 0.5) return ${S.equip[k].map(t => `(1.0 - step(0.5, abs(tag - ${f(t)})))`).join(' + ')};`).join('\n')}
  return 0.0;
}

vec3 kzSoldierApplyPos(vec3 v, float part, KzSoldierPose o) {
  if (part > 9.5) return kzSolRotX(v, vec3(0.0, 0.0, o.weaponZ), o.weaponTilt);
  if (part > 0.5 && part < 1.5) {
    v = kzSolRotX(v, KZ_SP_HEAD, o.headPitch);
    v = kzSolRotY(v, KZ_SP_HEAD, o.headYaw);
    v.x += o.swayX; v.y += o.hipDrop + o.breathY;
    return v;
  }
  if (part > 2.5 && part < 3.5) {
    v = kzSolRotX(v, KZ_SP_KNEEL, o.lShinX);
    v = kzSolRotZ(v, KZ_SP_KNEEL, o.lShinZ);
    v = kzSolRotX(v, KZ_SP_HIPL, o.lThighX);
    v = kzSolRotY(v, KZ_SP_HIPL, o.lThighY);
    v.y += o.hipDrop;
    return v;
  }
  if (part > 1.5 && part < 2.5) {
    float w = clamp((v.y - 0.44) / 0.40, 0.0, 1.0);
    v = kzSolRotX(v, KZ_SP_HIPL, o.lThighX);
    v = kzSolRotY(v, KZ_SP_HIPL, o.lThighY);
    v.x += o.swayX * w; v.y += o.hipDrop;
    return v;
  }
  if (part > 4.5 && part < 5.5) {
    v = kzSolRotX(v, KZ_SP_KNEER, o.rShinX);
    v = kzSolRotZ(v, KZ_SP_KNEER, o.rShinZ);
    v = kzSolRotX(v, KZ_SP_HIPR, o.rThighX);
    v = kzSolRotY(v, KZ_SP_HIPR, o.rThighY);
    v.y += o.hipDrop;
    return v;
  }
  if (part > 3.5 && part < 4.5) {
    float w = clamp((v.y - 0.44) / 0.40, 0.0, 1.0);
    v = kzSolRotX(v, KZ_SP_HIPR, o.rThighX);
    v = kzSolRotY(v, KZ_SP_HIPR, o.rThighY);
    v.x += o.swayX * w; v.y += o.hipDrop;
    return v;
  }
  if (part > 6.5 && part < 7.5) {
    v = kzSolRotX(v, KZ_SP_ELL, o.lElbX);
    v = kzSolRotX(v, KZ_SP_SHL, o.lArmX);
    v.x += o.swayX; v.y += o.hipDrop + o.breathY;
    return v;
  }
  if (part > 5.5 && part < 6.5) {
    v = kzSolRotX(v, KZ_SP_SHL, o.lArmX);
    v.x += o.swayX; v.y += o.hipDrop + o.breathY;
    return v;
  }
  if (part > 8.5 && part < 9.5) {
    v = kzSolRotX(v, KZ_SP_ELR, o.rElbX);
    v = kzSolRotX(v, KZ_SP_SHR, o.rArmX);
    v.x += o.swayX; v.y += o.hipDrop + o.breathY;
    return v;
  }
  if (part > 7.5 && part < 8.5) {
    v = kzSolRotX(v, KZ_SP_SHR, o.rArmX);
    v.x += o.swayX; v.y += o.hipDrop + o.breathY;
    return v;
  }
  float skirtLift = max(0.0, 0.82 - v.y) * max(0.0, -o.hipDrop - 0.42) * 3.1;
  v.x += o.swayX;
  v.y += o.hipDrop + o.breathY * clamp((v.y - 0.85) / 0.50, 0.0, 1.0) + skirtLift;
  v.z -= skirtLift * 0.28;
  return v;
}

vec3 kzSoldierApplyNorm(vec3 n, float part, KzSoldierPose o) {
  if (part > 9.5) return kzSolNormX(n, o.weaponTilt);
  if (part > 0.5 && part < 1.5) return kzSolNormY(kzSolNormX(n, o.headPitch), o.headYaw);
  if (part > 2.5 && part < 3.5) return kzSolNormY(kzSolNormX(kzSolNormZ(kzSolNormX(n, o.lShinX), o.lShinZ), o.lThighX), o.lThighY);
  if (part > 1.5 && part < 2.5) return kzSolNormY(kzSolNormX(n, o.lThighX), o.lThighY);
  if (part > 4.5 && part < 5.5) return kzSolNormY(kzSolNormX(kzSolNormZ(kzSolNormX(n, o.rShinX), o.rShinZ), o.rThighX), o.rThighY);
  if (part > 3.5 && part < 4.5) return kzSolNormY(kzSolNormX(n, o.rThighX), o.rThighY);
  if (part > 6.5 && part < 7.5) return kzSolNormX(kzSolNormX(n, o.lElbX), o.lArmX);
  if (part > 5.5 && part < 6.5) return kzSolNormX(n, o.lArmX);
  if (part > 8.5 && part < 9.5) return kzSolNormX(kzSolNormX(n, o.rElbX), o.rArmX);
  if (part > 7.5 && part < 8.5) return kzSolNormX(n, o.rArmX);
  return n;
}
`;
})();
