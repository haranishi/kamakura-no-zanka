// Procedural geometry and palette for camp and village set pieces; no external textures or models.
import * as THREE from '../vendor/three.module.min.js';
import { HOUSE_PALETTE as HP } from './kamakura-house-texture.js';
import { SETS as S } from './kamakura-sets.js';

const linear = hex => hex.replace('#', '').match(/../g).map(v => {
  const c = parseInt(v, 16) / 255;
  return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
});
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const scale = (a, s) => a.map(v => Math.max(0, Math.min(1, v * s)));

export const SETS_ART = Object.freeze({
  logSides: 6, logCoarseSides: 4, // sides: pointed palisade/stake cylinders (coarse above 9k logs).
  logTipStart: .86, // length fraction where bark shaft transitions to shaved pointed tip.
  baleSides: 8, baleBandRadius: .222, baleBandWidth: .036, // sides / m / m: tawara cylinder and 3 hemp bands.
  wheelSegs: 10, wheelSpokes: 8, wheelRim: .062, wheelWidth: .06, // counts / m: hollow spoked cargo wheel.
  potSides: 8, // sides: hanging iron cauldron profile.
  palette: Object.freeze({
    wood: HP.wood,
    woodDark: HP.oldWood,
    woodChar: scale(HP.post, .55),
    woodPale: mix(HP.roof, HP.lime, .42),
    woodWeathered: mix(HP.wood, HP.stone, .55),
    vermilion: linear('#9c3a2a'), // muted lacquer red for shrine-gate posts and beams.
    thatch: HP.thatch,
    thatchDark: scale(HP.oldThatch, .85),
    cloth: linear('#d8d2c2'),
    clothShade: linear('#bfb8a6'),
    clothBand: linear('#3c414a'),
    clothDye: linear('#4a5568'), // Indigo panels on wide awnings.
    paper: linear('#e4dfd3'),
    straw: linear('#a8925a'),
    strawPale: linear('#c5b27c'),
    rope: linear('#6e5a3c'),
    bamboo: linear('#767a50'),
    bambooDry: linear('#746a53'),
    stone: HP.stone,
    stoneDark: HP.oldStone,
    iron: linear('#2d2c2b'),
    ember: linear('#ff6a18'),
    // Log pile (W2c-40): brown log sides and pale fresh-cut ends. Drawn in woodPale with clothShade ends, the piles read
    // as grey-blue slabs from the overlook; &logwood=0 draws them so again (LOG_ROLES_PLAIN).
    logSide: linear('#7e5634'),
    logEnd: linear('#d6b07a'),
    // Thatched shed roof (W2c-41, &shedthatch=0 draws 'thatch' and 'thatchDark'): straw slopes and the paler cut ends
    // of the thatch along the eaves.
    thatchStraw: linear('#a08a5a'),
    thatchCut: linear('#cdb784'),
  }),
  // Flat diagnostic colours for &setsdebug=1 (one distinct colour per item/wall type).
  debug: Object.freeze({
    banner: '#ff3860', tent: '#f5f0e0', tower: '#ff8c00', lookout: '#ffd700',
    bales: '#d4b828', lumber: '#a06830', cart: '#c078ff', campfire: '#ff2800',
    shed: '#88cc44', gate: '#20d0c0', torii: '#ff50a0', shrine: '#40a0ff',
    shimenawa: '#e8ff50', steps: '#9098a8',
    palisade: '#00e8ff', bamboo_fence: '#30e060', curtain: '#ff80ff', stakes: '#b84020',
  }),
});

const A = SETS_ART;
// The log pile's colours before W2c-40, for &logwood=0.
export const LOG_ROLES_PLAIN = Object.freeze({ logSide: 'woodPale', logEnd: 'clothShade' });
export const setsLogWood = (search = '') => new URLSearchParams(search).get('logwood') !== '0';
const DEBUG_LINEAR = Object.fromEntries(Object.entries(A.debug).map(([k, hex]) => [k, linear(hex)]));
const clamp01 = v => Math.max(0, Math.min(1, v));

function resolveColor(role, type, tint, debug, logWood = true) {
  if (debug) return DEBUG_LINEAR[type] || DEBUG_LINEAR.tent;
  if (!logWood && LOG_ROLES_PLAIN[role]) role = LOG_ROLES_PLAIN[role];
  const base = A.palette[role] || A.palette.wood;
  if (tint === 1) return base;
  return [clamp01(base[0] * tint), clamp01(base[1] * tint), clamp01(base[2] * tint)];
}

function makeBuilder(withWind = false, withMeta = true) {
  const pos = [], nor = [], col = [], cen = [], wnd = [], lif = [];
  let lift = 0; // cloth only: the lift of SETS_CLOTH_LIGHT in kamakura-sets-view.js (the nobori of &clothband, W2c-42)
  function pushVert(p, n, c, center, wind) {
    pos.push(p[0], p[1], p[2]);
    nor.push(n[0], n[1], n[2]);
    col.push(c[0], c[1], c[2]);
    if (withMeta) cen.push(center[0], center[1], center[2]);
    if (withWind) {
      if (wind) wnd.push(wind[0], wind[1], wind[2], wind[3]);
      else wnd.push(0, 0, 0, 0);
      lif.push(lift);
    }
  }
  const setLift = v => { lift = v; };
  function tri(a, b, c, color, center, wa = null, wb = null, wc = null, na = null, nb = null, nc = null) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 1e-8)) return;
    const fn = [nx / len, ny / len, nz / len];
    pushVert(a, na || fn, color, center, wa);
    pushVert(b, nb || fn, color, center, wb);
    pushVert(c, nc || fn, color, center, wc);
  }
  function quad(a, b, c, d, color, center, wa = null, wb = null, wc = null, wd = null, na = null, nb = null, nc = null, nd = null) {
    tri(a, b, c, color, center, wa, wb, wc, na, nb, nc);
    tri(a, c, d, color, center, wa, wc, wd, na, nc, nd);
  }
  function box(x, y, z, w, h, d, rotY, color, center) {
    if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
    const hw = w / 2, hh = h / 2, hd = d / 2, cs = Math.cos(rotY), sn = Math.sin(rotY);
    const pt = (lx, ly, lz) => [x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs];
    const v0 = pt(-hw, -hh, -hd), v1 = pt(hw, -hh, -hd), v2 = pt(hw, hh, -hd), v3 = pt(-hw, hh, -hd);
    const v4 = pt(-hw, -hh, hd), v5 = pt(hw, -hh, hd), v6 = pt(hw, hh, hd), v7 = pt(-hw, hh, hd);
    quad(v1, v0, v3, v2, color, center); // -Z front
    quad(v4, v5, v6, v7, color, center); // +Z back
    quad(v0, v4, v7, v3, color, center); // -X left
    quad(v5, v1, v2, v6, color, center); // +X right
    quad(v7, v6, v2, v3, color, center); // +Y top
    quad(v0, v1, v5, v4, color, center); // -Y bottom
  }
  function pole(a, b, r0, r1, sides, capTop, capBot, color, center, capColor = null) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    if (len <= 1e-4 || (r0 <= 1e-4 && r1 <= 1e-4)) return;
    const tx = dx / len, ty = dy / len, tz = dz / len;
    // Build right-handed orthonormal basis (u, v, t): u x v = +t.
    let rx = Math.abs(ty) < .9 ? 0 : 1, ry = Math.abs(ty) < .9 ? 1 : 0, rz = 0;
    let ux = ty * rz - tz * ry, uy = tz * rx - tx * rz, uz = tx * ry - ty * rx;
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
    const ring = (p, r) => Array.from({ length: sides }, (_, i) => {
      const ang = i * Math.PI * 2 / sides, ca = Math.cos(ang), sa = Math.sin(ang);
      return [p[0] + (ux * ca + vx * sa) * r, p[1] + (uy * ca + vy * sa) * r, p[2] + (uz * ca + vz * sa) * r];
    });
    const lo = ring(a, r0), hi = ring(b, r1), cap = capColor || color;
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      if (r1 > 1e-4 && r0 > 1e-4) quad(lo[i], lo[j], hi[j], hi[i], color, center);
      else if (r0 > 1e-4) tri(lo[i], lo[j], b, color, center);
      else tri(a, hi[j], hi[i], color, center);
    }
    if (capTop && r1 > 1e-4) for (let i = 1; i < sides - 1; i++) tri(hi[0], hi[i], hi[i + 1], cap, center);
    if (capBot && r0 > 1e-4) for (let i = 1; i < sides - 1; i++) tri(lo[0], lo[i + 1], lo[i], cap, center);
  }
  function wheel(rec, color, hubColor, center) {
    const cs = Math.cos(rec.rotY), sn = Math.sin(rec.rotY);
    const pt = (lx, ly, lz) => [rec.x + lx * cs + lz * sn, rec.y + ly, rec.z - lx * sn + lz * cs];
    const k = rec.s ?? 1; // a cart built larger (W2c-41) scales the rim, the tread and the hub with the wheel
    // (W2c-46) `rim`, `tread`, `spoke` and `hub` (m, before the scale) for a stout wheel; the slim one when absent.
    const rOut = rec.r, rIn = rec.r - (rec.rim ?? A.wheelRim) * k, hw = (rec.tread ?? A.wheelWidth) * k / 2, segs = A.wheelSegs;
    const hubR = (rec.hub ?? .085) * k, spokeR = (rec.spoke ?? .024) * k;
    for (let i = 0; i < segs; i++) {
      const a0 = i * Math.PI * 2 / segs, a1 = (i + 1) * Math.PI * 2 / segs;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const oL0 = pt(-hw, s0 * rOut, c0 * rOut), oL1 = pt(-hw, s1 * rOut, c1 * rOut);
      const oR0 = pt(hw, s0 * rOut, c0 * rOut), oR1 = pt(hw, s1 * rOut, c1 * rOut);
      const iL0 = pt(-hw, s0 * rIn, c0 * rIn), iL1 = pt(-hw, s1 * rIn, c1 * rIn);
      const iR0 = pt(hw, s0 * rIn, c0 * rIn), iR1 = pt(hw, s1 * rIn, c1 * rIn);
      quad(oR0, oR1, oL1, oL0, color, center); // outer tread
      quad(iL0, iL1, iR1, iR0, hubColor, center); // inner rim
      quad(iL0, oL0, oL1, iL1, color, center); // -X face
      quad(oR0, iR0, iR1, oR1, color, center); // +X face
    }
    // Hub cylinder and wooden spokes.
    pole(pt(-.075 * k, 0, 0), pt(.075 * k, 0, 0), hubR, hubR, 6, true, true, hubColor, center);
    for (let i = 0; i < A.wheelSpokes; i++) {
      const a = i * Math.PI * 2 / A.wheelSpokes, ca = Math.cos(a), sa = Math.sin(a);
      pole(pt(0, sa * .07 * k, ca * .07 * k), pt(0, sa * (rIn + .005 * k), ca * (rIn + .005 * k)), spokeR, spokeR * .92, 4, false, false, color, center);
    }
  }
  function pot(rec, color, center) {
    const r = rec.r, h = rec.h, sides = A.potSides, y0 = rec.y - h * .5;
    const profile = [
      [0, r * .55], [.28, r], [.68, r * .92], [.88, r * .78], [1.0, r * .96],
    ];
    for (let k = 0; k < profile.length - 1; k++) {
      const [f0, r0] = profile[k], [f1, r1] = profile[k + 1];
      pole([rec.x, y0 + h * f0, rec.z], [rec.x, y0 + h * f1, rec.z], r0, r1, sides, k === profile.length - 2, k === 0, color, center);
    }
  }
  function finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    if (withMeta) {
      g.setAttribute('aSetsCenter', new THREE.Float32BufferAttribute(cen, 3));
    }
    if (withWind) {
      g.setAttribute('aSetsWind', new THREE.Float32BufferAttribute(wnd, 4));
      g.setAttribute('aSetsLift', new THREE.Float32BufferAttribute(lif, 1));
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
  return { tri, quad, box, pole, wheel, pot, finish, setLift };
}

// Unit pointed log along +Y (y in 0..1, diameter 1). Bark shaft + shaved paler pointed tip.
export function setsLogGeometry(sides = A.logSides, debug = false) {
  const b = makeBuilder(false, false);
  const bark = debug ? [1, 1, 1] : A.palette.woodDark;
  const tip = debug ? [1, 1, 1] : A.palette.woodPale;
  const r = .5, split = A.logTipStart;
  b.pole([0, 0, 0], [0, split, 0], r, r * .96, sides, false, false, bark, [0, 0, 0]);
  b.pole([0, split, 0], [0, 1, 0], r * .96, 0, sides, false, false, tip, [0, 0, 0]);
  return b.finish();
}

// Straw rice bale (tawara): cylinder along Z, paler end caps, three proud hemp rope bands.
export function setsBaleGeometry(debug = false) {
  const b = makeBuilder(false, false);
  const straw = debug ? [1, 1, 1] : A.palette.straw;
  const pale = debug ? [1, 1, 1] : A.palette.strawPale;
  const rope = debug ? [1, 1, 1] : A.palette.rope;
  const hl = S.baleLength / 2, r = S.baleDiameter / 2, sides = A.baleSides;
  b.pole([0, 0, -hl], [0, 0, hl], r, r, sides, true, true, straw, [0, 0, 0], pale);
  // Three proud hemp rope bands around the bale.
  const br = A.baleBandRadius, bw = A.baleBandWidth / 2;
  for (const bz of [-.22, 0, .22]) {
    b.pole([0, 0, bz - bw], [0, 0, bz + bw], br, br, sides, false, false, rope, [0, 0, 0]);
  }
  return b.finish();
}

export function setsMergedGeometry(records, { debug = false, wind = false, logWood = true } = {}) {
  const b = makeBuilder(wind, true);
  for (const r of records) {
    const center = [r.cx, r.cy, r.cz];
    const color = resolveColor(r.role, r.type, r.tint ?? 1, debug, logWood);
    if (wind) b.setLift(r.lift ?? 0);
    if (r.op === 'box') {
      b.box(r.x, r.y, r.z, r.w, r.h, r.d, r.rotY ?? 0, color, center);
    } else if (r.op === 'pole') {
      const capColor = r.capRole ? resolveColor(r.capRole, r.type, r.tint ?? 1, debug, logWood) : null;
      b.pole([r.ax, r.ay, r.az], [r.bx, r.by, r.bz], r.r0, r.r1, r.sides ?? 5, !!r.capTop, !!r.capBot, color, center, capColor);
    } else if (r.op === 'quad') {
      const [p0, p1, p2, p3] = r.pts;
      b.quad([p0.x, p0.y, p0.z], [p1.x, p1.y, p1.z], [p2.x, p2.y, p2.z], [p3.x, p3.y, p3.z], color, center, p0.w, p1.w, p2.w, p3.w);
    } else if (r.op === 'tri') {
      const [p0, p1, p2] = r.pts;
      b.tri([p0.x, p0.y, p0.z], [p1.x, p1.y, p1.z], [p2.x, p2.y, p2.z], color, center, p0.w, p1.w, p2.w);
    } else if (r.op === 'wheel') {
      const hubColor = resolveColor(r.hubRole || 'woodDark', r.type, r.tint ?? 1, debug);
      b.wheel(r, color, hubColor, center);
    } else if (r.op === 'pot') {
      b.pot(r, color, center);
    }
  }
  return b.finish();
}

export function setsInstanceColor(type, tint, debug = false) {
  if (debug) return new THREE.Color().setRGB(...(DEBUG_LINEAR[type] || DEBUG_LINEAR.palisade));
  return new THREE.Color(tint, tint, tint);
}

const trisOf = g => (g.index ? g.index.count : g.attributes.position.count) / 3;

export function buildSetsGeometries(plan, { debug = false, logWood = true } = {}) {
  const logSides = plan.logs.length > S.logCoarseThreshold ? A.logCoarseSides : A.logSides;
  const log = plan.logs.length ? setsLogGeometry(logSides, debug) : null;
  const bale = plan.bales.length ? setsBaleGeometry(debug) : null;
  const solidNear = plan.solids.length ? setsMergedGeometry(plan.solids, { debug, logWood }) : null;
  const wallNear = plan.wallParts.length ? setsMergedGeometry(plan.wallParts, { debug }) : null;
  const clothNear = plan.cloth.length ? setsMergedGeometry(plan.cloth, { debug, wind: true }) : null;
  const emberNear = plan.embers.length ? setsMergedGeometry(plan.embers, { debug }) : null;
  const solidFar = plan.farSolids.length ? setsMergedGeometry(plan.farSolids, { debug, logWood }) : null;
  const wallFar = plan.farWalls.length ? setsMergedGeometry(plan.farWalls, { debug }) : null;

  const nearTriangles =
    (log ? trisOf(log) * plan.logs.length : 0) +
    (bale ? trisOf(bale) * plan.bales.length : 0) +
    (solidNear ? trisOf(solidNear) : 0) +
    (wallNear ? trisOf(wallNear) : 0) +
    (clothNear ? trisOf(clothNear) : 0) +
    (emberNear ? trisOf(emberNear) : 0);
  const farTriangles =
    (solidFar ? trisOf(solidFar) : 0) +
    (wallFar ? trisOf(wallFar) : 0);
  const nearDraws = [log, bale, solidNear, wallNear, clothNear, emberNear].filter(Boolean).length;
  const farDraws = [solidFar, wallFar].filter(Boolean).length;
  return {
    log, bale, solidNear, wallNear, clothNear, emberNear, solidFar, wallFar,
    stats: { nearTriangles, farTriangles, nearDraws, farDraws, totalDraws: nearDraws + farDraws, logSides },
  };
}
