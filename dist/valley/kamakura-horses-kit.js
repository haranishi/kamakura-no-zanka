// Procedural 14th-century Japanese native horse, pack loads (bales, bundles, riding saddle), halter and lead rope.
import * as THREE from '../vendor/three.module.min.js';
import { HORSE_RIG } from './kamakura-horses.js';
import { riderGeometry } from './kamakura-figure-kit.js';

export const HORSES_ART = Object.freeze({
  hoof: 0x1e1a18, // sRGB: dark horn hooves.
  points: 0x3a3029, // sRGB: dark lower legs (mixed with the coat by pointsCoat).
  pointsCoat: .25, // ratio: how much of the coat shows through the dark lower legs.
  mane: 0x4a3e36, // sRGB: mane, forelock and tail (mixed with the coat by maneCoat).
  maneCoat: .5, // ratio: a bay's mane comes out near black, a chestnut's stays reddish, a grey's dark grey.
  eye: 0x100e0d, // sRGB: dark eyes and nostrils.
  rope: 0x8d7652, // sRGB: hemp halter, lead rope and lashing cords.
  ropeDark: 0x5c4a30, // sRGB: bale binding bands.
  straw: 0xb69e63, // sRGB: woven straw bale & matting body.
  strawEnd: 0xd4c38e, // sRGB: paler straw bale ends.
  strawPad: 0x99834e, // sRGB: pack saddle straw under-pad.
  packWood: 0x5a3e26, // sRGB: wooden pack saddle forks and bars.
  lacquer: 0x261a14, // sRGB: dark lacquered riding saddle & box stirrups (abumi).
  lacquerGold: 0x8a6d36, // sRGB: modest gold-lacquer trim on pommel/cantle.
  saddleCloth: 0x3b444f, // sRGB: indigo-grey saddle cloth & mudguards (aori).
  strap: 0x36241a, // sRGB: leather stirrup straps, breast strap & crupper.
  tassel: 0x7c251d, // sRGB: dark vermilion crupper tassels (shirigai-fusa).
  dustColor: 0xb59f7a, // sRGB: dry road-soil dust colour.
  debugHorse: 0xe83090, // sRGB: diagnostic magenta.
  debugLoad: 0xffe030, // sRGB: diagnostic yellow.
  debugRider: 0x20e0ff, // sRGB: diagnostic cyan.
  debugDust: 0x40ff60, // sRGB: diagnostic bright green.
});

const A = HORSES_ART;
const P = HORSE_RIG.pivots;
const rgb = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

function createHorseBuilder(metaSize = 2, metaName = 'aHorsePart') {
  const pos = [], col = [], meta = [], idx = [];
  const pushV = (p, c, m) => {
    const id = pos.length / 3;
    pos.push(p[0], p[1], p[2]);
    col.push(c[0], c[1], c[2]);
    if (metaSize === 1) meta.push(m);
    else if (metaSize === 2) meta.push(m[0], m[1]);
    else meta.push(m[0], m[1], m[2]);
    return id;
  };
  function tri(a, b, c, color, m) {
    const ia = pushV(a, color, m), ib = pushV(b, color, m), ic = pushV(c, color, m);
    idx.push(ia, ib, ic);
  }
  function quad(a, b, c, d, color, m) {
    const ia = pushV(a, color, m), ib = pushV(b, color, m), ic = pushV(c, color, m), id = pushV(d, color, m);
    idx.push(ia, ib, ic, ia, ic, id);
  }
  function loft(rings, m, { capStart = true, capEnd = true, flip = false } = {}) {
    const n = rings[0].pts.length;
    const rows = [];
    for (const r of rings) {
      const row = [];
      for (let i = 0; i < n; i++) {
        const c = typeof r.color === 'function' ? r.color(i, n) : r.color;
        const mv = r.meta ? (typeof r.meta === 'function' ? r.meta(i, n) : r.meta) : m;
        row.push(pushV(r.pts[i], c, mv));
      }
      rows.push(row);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = rows[r][i], b = rows[r][j], c = rows[r + 1][j], d = rows[r + 1][i];
        if (flip) idx.push(a, c, b, a, d, c);
        else idx.push(a, b, c, a, c, d);
      }
    }
    if (capStart) {
      const r0 = rings[0], cx = [0, 0, 0];
      for (const p of r0.pts) { cx[0] += p[0] / n; cx[1] += p[1] / n; cx[2] += p[2] / n; }
      const c0 = r0.capColor || (typeof r0.color === 'function' ? r0.color(0, n) : r0.color);
      const m0 = r0.capMeta ?? (r0.meta ? (typeof r0.meta === 'function' ? r0.meta(0, n) : r0.meta) : m);
      const center = pushV(cx, c0, m0);
      const rim = r0.pts.map((p, i) => pushV(p, r0.capColor || (typeof r0.color === 'function' ? r0.color(i, n) : r0.color), m0));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (flip) idx.push(center, rim[i], rim[j]);
        else idx.push(center, rim[j], rim[i]);
      }
    }
    if (capEnd) {
      const r1 = rings[rings.length - 1], cx = [0, 0, 0];
      for (const p of r1.pts) { cx[0] += p[0] / n; cx[1] += p[1] / n; cx[2] += p[2] / n; }
      const c1 = r1.capColor || (typeof r1.color === 'function' ? r1.color(0, n) : r1.color);
      const m1 = r1.capMeta ?? (r1.meta ? (typeof r1.meta === 'function' ? r1.meta(0, n) : r1.meta) : m);
      const center = pushV(cx, c1, m1);
      const rim = r1.pts.map((p, i) => pushV(p, r1.capColor || (typeof r1.color === 'function' ? r1.color(i, n) : r1.color), m1));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (flip) idx.push(center, rim[j], rim[i]);
        else idx.push(center, rim[i], rim[j]);
      }
    }
  }
  function tube(points, radii, sides, color, m, { capStart = true, capEnd = true, flip = false } = {}) {
    const rings = [];
    const up = [0, 1, 0], alt = [1, 0, 0];
    for (let k = 0; k < points.length; k++) {
      const prev = points[Math.max(0, k - 1)], next = points[Math.min(points.length - 1, k + 1)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      const ref = Math.abs(tx * up[0] + ty * up[1] + tz * up[2]) > .92 ? alt : up;
      let rx = ty * ref[2] - tz * ref[1], ry = tz * ref[0] - tx * ref[2], rz = tx * ref[1] - ty * ref[0];
      const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
      const bx = ry * tz - rz * ty, by = rz * tx - rx * tz, bz = rx * ty - ry * tx;
      const rad = radii[k];
      const r1 = Array.isArray(rad) ? rad[0] : rad, r2 = Array.isArray(rad) ? rad[1] : rad;
      const c = typeof color === 'function' ? color(k) : (Array.isArray(color[0]) ? color[k] : color);
      const mk = typeof m === 'function' ? m(k) : m;
      const pts = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2, ca = Math.cos(a) * r1, sa = Math.sin(a) * r2;
        pts.push([points[k][0] + rx * ca + bx * sa, points[k][1] + ry * ca + by * sa, points[k][2] + rz * ca + bz * sa]);
      }
      rings.push({ pts, color: c, meta: mk });
    }
    loft(rings, typeof m === 'function' ? m(0) : m, { capStart, capEnd, flip });
  }
  function box(cx, cy, cz, w, h, d, color, m, { rx = 0, ry = 0, rz = 0 } = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    if (ry) g.rotateY(ry);
    g.translate(cx, cy, cz);
    const p = g.attributes.position, gi = g.index, base = pos.length / 3;
    for (let i = 0; i < p.count; i++) pushV([p.getX(i), p.getY(i), p.getZ(i)], color, m);
    for (let i = 0; i < gi.count; i++) idx.push(base + gi.getX(i));
    g.dispose();
  }
  function finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute(metaName, new THREE.Float32BufferAttribute(meta, metaSize));
    g.setIndex(idx);
    g.computeVertexNormals();
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) {
      if (Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) < 1e-6) n.setXYZ(i, 0, 1, 0);
    }
    g.computeBoundingSphere();
    return g;
  }
  return { tri, quad, loft, tube, box, finish, triangles: () => idx.length / 3 };
}

// Sculpted vertical YZ cross-section ring at longitudinal z (rings ordered front -z -> rear +z, outward normals).
function barrelRing(z, yTop, yBot, halfW, sides, spineSharp = .14) {
  const yc = (yTop + yBot) / 2, hh = (yTop - yBot) / 2;
  const pts = [];
  for (let i = 0; i < sides; i++) {
    // theta=0 top spine, PI/2 left (-x), PI belly, 3PI/2 right (+x) -> cross(d/dtheta, +z) points outward!
    const a = (i / sides) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const widthProfile = 1 + .07 * sa * sa - spineSharp * Math.max(0, ca);
    pts.push([-sa * halfW * widthProfile, yc + ca * hh, z]);
  }
  const color = (i, n) => {
    const ca = Math.cos((i / n) * Math.PI * 2);
    // Slightly lighter warm belly and subtle dorsal shading.
    const belly = Math.max(0, -ca - .35) / .65;
    const back = Math.max(0, ca - .5) / .5;
    const gain = 1 + .16 * belly - .08 * back;
    return [gain, gain * (1 - .02 * belly), gain * (1 - .05 * belly)];
  };
  return { pts, color };
}

// Tilted elliptical cross-section perpendicular to an axis in the YZ plane (for neck and head lofts).
// Tangent points along (0, ty, tz). Outward normals when rings progress along +tangent.
function sagittalRing(cx, cy, cz, ty, tz, halfW, halfHTop, halfHBot, sides, colorFn, metaOverride = null) {
  const l = Math.hypot(ty, tz) || 1;
  ty /= l; tz /= l;
  // Normal in YZ plane pointing "up/dorsal" relative to forward-ish tangent: (0, -tz, ty) when tz < 0.
  const ny = -tz, nz = ty;
  const pts = [];
  for (let i = 0; i < sides; i++) {
    // a=0 dorsal (+n), a=PI/2 right (+x), a=PI ventral (-n), a=3PI/2 left (-x).
    // Check cross(d/da, tangent): at a=0, d/da = (+1,0,0), cross((1,0,0), (0,ty,tz)) = (0,-tz,ty) = +n (OUTWARD!).
    const a = (i / sides) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const h = ca >= 0 ? halfHTop : halfHBot;
    const squeeze = 1 - .12 * Math.max(0, ca);
    pts.push([cx + sa * halfW * squeeze, cy + ca * h * ny, cz + ca * h * nz]);
  }
  return { pts, color: colorFn, meta: metaOverride };
}

// Leg vertical ring in XZ at (cx, y, cz); rings ordered from bottom -> top (+y) gives outward normals.
function legRing(cx, y, cz, rx, rz, sides, color, metaOverride = null) {
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, y, cz - Math.sin(a) * rz]);
  }
  return { pts, color, meta: metaOverride };
}

// Procedural 14th-century Japanese native horse (withers 1.30 m, chest-to-rump 1.45 m, hooves at y = 0.000).
// Attribute aHorsePart = vec2(partId, coatMask): colour = vertex colour * mix(1, coat, coatMask).
// Parts: 0 body, 1 neck and mane, 2 head, 3/4 ears, 5 tail, 6/7 fore left upper/lower, 8/9 fore right, 10/11 hind left, 12/13 hind right,
// 14 lead rope (collapsed unless the instance is led).
export function horseGeometry(far = false, { includeLead = true } = {}) {
  const b = createHorseBuilder(2, 'aHorsePart');
  const coat = [1, 1, 1];
  const muzzle = [1.14, 1.09, 1.02];
  const darkPoint = rgb(A.points);
  const maneCol = rgb(A.mane);
  const hoofCol = rgb(A.hoof);
  const eyeCol = rgb(A.eye);
  const ropeCol = rgb(A.rope);
  const M = A.maneCoat, L = A.pointsCoat;

  // 1. Body barrel, chest, withers (1.30 m), saddle back (1.22 m), round rump (1.275 m). Length: -0.70 to +0.75 = 1.45 m.
  const bodySides = far ? 6 : 12;
  const bodySpecs = far
    ? [
        [-.70, 1.00, .82, .08],
        [-.48, 1.24, .70, .24],
        [-.34, 1.30, .68, .245], // withers peak 1.30 m
        [.06, 1.22, .68, .255],  // saddle dip
        [.46, 1.275, .76, .25],  // round rump peak
        [.75, 1.08, .92, .08],
      ]
    : [
        [-.70, 1.01, .84, .065],
        [-.62, 1.14, .74, .20],
        [-.48, 1.24, .70, .24],
        [-.34, 1.30, .68, .245], // withers peak 1.30 m exact
        [-.14, 1.24, .67, .26],
        [.06, 1.22, .68, .255],  // back dip
        [.26, 1.24, .72, .24],
        [.46, 1.275, .76, .25],  // croup / round rump
        [.63, 1.21, .83, .21],
        [.75, 1.09, .94, .075],
      ];
  b.loft(bodySpecs.map(([z, yt, yb, w]) => barrelRing(z, yt, yb, w, bodySides)), [0, 1], { capStart: true, capEnd: true });

  // 2. Thick arched neck (part 1).
  const neckSides = far ? 5 : 10;
  const neckRings = far
    ? [
        sagittalRing(0, 1.01, -.47, .46, -.34, .165, .21, .19, neckSides, coat),
        sagittalRing(0, 1.52, -.85, .44, -.34, .095, .115, .10, neckSides, coat),
      ]
    : [
        sagittalRing(0, .99, -.45, .46, -.34, .165, .215, .19, neckSides, coat),
        sagittalRing(0, 1.11, -.54, .47, -.34, .155, .205, .18, neckSides, coat),
        sagittalRing(0, 1.26, -.65, .47, -.34, .138, .18, .16, neckSides, coat),
        sagittalRing(0, 1.40, -.76, .45, -.34, .118, .148, .132, neckSides, coat),
        sagittalRing(0, 1.52, -.85, .42, -.34, .094, .115, .102, neckSides, coat),
      ];
  b.loft(neckRings, [1, 1], { capStart: !far, capEnd: true });

  // Short dark mane lying along the crest of the neck (part 1): a low ridge from the withers to the poll.
  // The crest line is the dorsal edge of the neck rings above (centre + n * halfHeightTop, n = (0, .59, .80)).
  const crest = far
    ? [[1.24, -.37], [1.59, -.76]]
    : [[1.23, -.37], [1.36, -.50], [1.48, -.63], [1.58, -.75]];
  const maneH = far ? .05 : .045, maneW = far ? .03 : .028;
  for (let i = 0; i < crest.length - 1; i++) {
    const [y0, z0] = crest[i], [y1, z1] = crest[i + 1];
    const h0 = maneH * (i === 0 ? .7 : 1), h1 = maneH;
    const t0 = [0, y0 + .59 * h0 + .02, z0 + .80 * h0 * .3], t1 = [0, y1 + .59 * h1 + .02, z1 + .80 * h1 * .3];
    b.quad([-maneW, y0 - .01, z0], [-maneW, y1 - .01, z1], t1, t0, maneCol, [1, M]);
    b.quad([maneW, y1 - .01, z1], [maneW, y0 - .01, z0], t0, t1, maneCol, [1, M]);
  }

  // 3. Long native horse head with curved jowl/jaw, straight nasal bridge, soft lighter muzzle (part 2).
  // Axis from poll (0, 1.53, -0.85) down-forward to muzzle (0, 1.14, -1.24): tangent (0, -0.71, -0.71).
  const headSides = far ? 5 : 10;
  const headRings = far
    ? [
        sagittalRing(0, 1.54, -.84, -.71, -.71, .095, .09, .10, headSides, coat),
        sagittalRing(0, 1.43, -.95, -.71, -.71, .105, .09, .155, headSides, coat), // deep jowl/cheek
        sagittalRing(0, 1.15, -1.23, -.71, -.71, .052, .055, .058, headSides, muzzle),
      ]
    : [
        sagittalRing(0, 1.55, -.83, -.71, -.71, .092, .085, .095, headSides, coat),
        sagittalRing(0, 1.48, -.90, -.71, -.71, .108, .092, .160, headSides, coat), // prominent cheek/jowl
        sagittalRing(0, 1.41, -.97, -.71, -.71, .098, .088, .138, headSides, coat), // brow / eye region
        sagittalRing(0, 1.32, -1.06, -.71, -.71, .076, .078, .096, headSides, coat), // nasal bridge
        sagittalRing(0, 1.22, -1.16, -.71, -.71, .068, .068, .074, headSides, muzzle), // nostril flare
        sagittalRing(0, 1.15, -1.23, -.71, -.71, .052, .054, .058, headSides, muzzle), // soft muzzle tip
      ];
  b.loft(headRings, [2, 1], { capStart: true, capEnd: true });

  // Forelock tuft, eyes and nostrils (part 2).
  if (!far) {
    b.tri([-.028, 1.58, -.88], [.028, 1.58, -.88], [0, 1.47, -.98], maneCol, [2, M]);
    b.tri([.028, 1.58, -.88], [-.028, 1.58, -.88], [0, 1.47, -.98], maneCol, [2, M]);
    for (const s of [-1, 1]) {
      b.box(s * .092, 1.46, -.965, .022, .028, .032, eyeCol, [2, 0]);
      b.box(s * .050, 1.21, -1.195, .022, .026, .028, eyeCol, [2, 0]);
    }
  }

  // 4. Pointed alert ears (part 3 left, part 4 right).
  for (const s of [-1, 1]) {
    const pEar = s < 0 ? P.earL : P.earR;
    const mEar = [s < 0 ? 3 : 4, 1];
    const ex = pEar[0], ey = pEar[1], ez = pEar[2];
    const tip = [ex + s * .028, ey + .125, ez - .022];
    const basePts = far
      ? [[ex - s * .022, ey - .015, ez + .02], [ex + s * .024, ey - .015, ez - .024]]
      : [
          [ex - s * .022, ey - .015, ez + .022],
          [ex + s * .026, ey - .015, ez + .014],
          [ex + s * .024, ey - .015, ez - .026],
          [ex - s * .018, ey - .015, ez - .020],
        ];
    const n = basePts.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (s > 0) b.tri(basePts[i], basePts[j], tip, coat, mEar);
      else b.tri(basePts[j], basePts[i], tip, coat, mEar);
    }
  }

  // 5. Simple hemp rope halter on every horse (part 2, coatMask 0).
  if (!far) {
    const nb = sagittalRing(0, 1.25, -1.13, -.71, -.71, .077, .079, .086, 8, ropeCol, [2, 0]);
    const nb2 = sagittalRing(0, 1.23, -1.15, -.71, -.71, .077, .079, .086, 8, ropeCol, [2, 0]);
    b.loft([nb, nb2], [2, 0], { capStart: false, capEnd: false });
    for (const s of [-1, 1]) {
      b.tube([[s * .074, 1.24, -1.14], [s * .102, 1.44, -.95], [s * .088, 1.56, -.85]], [.009, .009, .009], 3, ropeCol, [2, 0], { capStart: false, capEnd: false });
    }
    b.tube([[-.088, 1.56, -.85], [0, 1.60, -.82], [.088, 1.56, -.85]], [.009, .009, .009], 3, ropeCol, [2, 0], { capStart: false, capEnd: false });
    b.box(0, P.halterChin[1], P.halterChin[2], .032, .032, .032, ropeCol, [2, 0]);
  }

  // 6. Long flowing dark tail (part 5).
  const tailSides = far ? 4 : 6;
  const tailPts = far
    ? [[0, 1.15, .72], [0, 1.0, .86], [0, .35, .86]]
    : [[0, 1.15, .71], [0, 1.13, .81], [0, 1.02, .86], [0, .82, .88], [0, .58, .87], [0, .35, .85]];
  const tailR = far
    ? [[.042, .042], [.058, .052], [.018, .016]]
    : [[.042, .042], [.052, .048], [.062, .054], [.060, .050], [.046, .040], [.016, .014]];
  b.tube(tailPts, tailR, tailSides, maneCol, [5, M], { capStart: !far, capEnd: true });

  // 7. Four two-segment legs + hooves (hoof soles at exactly y = 0).
  const legSides = far ? 5 : 8;
  for (const s of [-1, 1]) {
    const x = s * .17;
    const mUp = [s < 0 ? 6 : 8, 1];
    const mLo = [s < 0 ? 7 : 9, L];
    const mHoof = [s < 0 ? 7 : 9, 0];
    // Upper foreleg (shoulder/forearm down to the knee at y = 0.40, z = -0.47).
    const uRings = far
      ? [legRing(x, .39, -.47, .044, .048, legSides, coat, mUp), legRing(x, .95, -.46, .088, .112, legSides, coat, mUp)]
      : [
          legRing(x, .385, -.47, .042, .046, legSides, coat, mUp),
          legRing(x, .43, -.47, .046, .052, legSides, coat, mUp),
          legRing(x, .62, -.465, .064, .078, legSides, coat, mUp),
          legRing(x, .80, -.46, .082, .102, legSides, coat, mUp),
          legRing(x, .96, -.455, .092, .118, legSides, coat, mUp),
        ];
    b.loft(uRings, mUp, { capStart: !far, capEnd: !far });
    // Lower foreleg: knee -> dark cannon -> fetlock -> angled pastern -> flared dark hoof at y = 0.
    const lRings = far
      ? [
          legRing(x, 0, -.52, .046, .054, legSides, hoofCol, mHoof),
          legRing(x, .16, -.47, .037, .044, legSides, darkPoint, mLo),
          legRing(x, .41, -.47, .044, .048, legSides, darkPoint, mLo),
        ]
      : [
          legRing(x, 0, -.52, .046, .054, legSides, hoofCol, mHoof),
          legRing(x, .068, -.508, .037, .042, legSides, hoofCol, mHoof),
          legRing(x, .085, -.502, .033, .037, legSides, darkPoint, mLo),
          legRing(x, .145, -.466, .040, .047, legSides, darkPoint, mLo),
          legRing(x, .24, -.47, .032, .039, legSides, darkPoint, mLo),
          legRing(x, .36, -.47, .036, .042, legSides, darkPoint, mLo),
          legRing(x, .415, -.47, .044, .048, legSides, darkPoint, mLo),
        ];
    b.loft(lRings, mLo, { capStart: !far, capEnd: !far });
  }
  // Hindlegs: muscular thigh -> stifle forward -> hock point back -> cannon -> hoof.
  for (const s of [-1, 1]) {
    const x = s * .18;
    const mUp = [s < 0 ? 10 : 12, 1];
    const mLo = [s < 0 ? 11 : 13, L];
    const mHoof = [s < 0 ? 11 : 13, 0];
    const uRings = far
      ? [legRing(x, .43, .57, .044, .056, legSides, coat, mUp), legRing(x, .72, .41, .078, .112, legSides, coat, mUp), legRing(x, 1.00, .46, .098, .145, legSides, coat, mUp)]
      : [
          legRing(x, .425, .57, .042, .054, legSides, coat, mUp),
          legRing(x, .55, .51, .056, .074, legSides, coat, mUp),
          legRing(x, .72, .40, .078, .114, legSides, coat, mUp),
          legRing(x, .86, .45, .094, .138, legSides, coat, mUp),
          legRing(x, 1.02, .47, .100, .148, legSides, coat, mUp),
        ];
    b.loft(uRings, mUp, { capStart: !far, capEnd: !far });
    const lRings = far
      ? [
          legRing(x, 0, .485, .046, .054, legSides, hoofCol, mHoof),
          legRing(x, .16, .535, .038, .046, legSides, darkPoint, mLo),
          legRing(x, .45, .57, .044, .056, legSides, darkPoint, mLo),
        ]
      : [
          legRing(x, 0, .485, .046, .054, legSides, hoofCol, mHoof),
          legRing(x, .068, .498, .037, .042, legSides, hoofCol, mHoof),
          legRing(x, .085, .506, .033, .038, legSides, darkPoint, mLo),
          legRing(x, .145, .536, .040, .047, legSides, darkPoint, mLo),
          legRing(x, .25, .548, .033, .042, legSides, darkPoint, mLo),
          legRing(x, .38, .564, .038, .048, legSides, darkPoint, mLo),
          legRing(x, .455, .57, .045, .058, legSides, darkPoint, mLo),
        ];
    b.loft(lRings, mLo, { capStart: !far, capEnd: !far });
  }

  // 8. Sagging lead rope from the halter to the handler's hand (part 14, collapsed unless the instance is led).
  if (includeLead && !far) {
    const c = P.halterChin, h = P.handlerHand;
    const ropePts = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const sag = -4 * t * (1 - t) * .22;
      ropePts.push([c[0] + (h[0] - c[0]) * t, c[1] + (h[1] - c[1]) * t + sag, c[2] + (h[2] - c[2]) * t]);
    }
    b.tube(ropePts, [.010, .010, .010, .010, .010, .010], 3, ropeCol, [14, 0], { capStart: false, capEnd: false });
  }

  return b.finish();
}

// One straw rice bale lying along Z (about 0.42 m across, 0.75 m long), paler ends, three rope bands.
function addStrawBale(b, cx, cy, cz, radius, length, tag, far) {
  const straw = rgb(A.straw), endCol = rgb(A.strawEnd), rope = rgb(A.ropeDark);
  const sides = far ? 6 : 7;
  const hl = length / 2;
  const ringAt = (z, r, col) => {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([cx - Math.sin(a) * r, cy + Math.cos(a) * r, cz + z]);
    }
    return { pts, color: col, capColor: endCol };
  };
  const specs = far
    ? [[-hl, radius * .9, straw], [hl, radius * .9, straw]]
    : [
        [-hl, radius * .9, endCol],
        [-hl + .05, radius, straw],
        [-.22, radius * 1.04, rope],
        [-.17, radius, straw],
        [0, radius * 1.04, rope],
        [.17, radius, straw],
        [.22, radius * 1.04, rope],
        [hl - .05, radius, straw],
        [hl, radius * .9, endCol],
      ];
  b.loft(specs.map(([z, r, c]) => ringAt(z, r, c)), tag, { capStart: true, capEnd: true });
}

// Wooden pack saddle on a straw pad: two arched forks joined by side bars (tag 0, shared by bales and bundles).
function addPackSaddle(b, tag) {
  const pad = rgb(A.strawPad), wood = rgb(A.packWood);
  const padProfile = [[-.275, 1.00], [-.262, 1.14], [-.175, 1.245], [0, 1.275], [.175, 1.245], [.262, 1.14], [.275, 1.00]];
  const zs = [-.24, .28];
  for (let zi = 0; zi < zs.length - 1; zi++) {
    const z0 = zs[zi], z1 = zs[zi + 1];
    for (let i = 0; i < padProfile.length - 1; i++) {
      const p0 = padProfile[i], p1 = padProfile[i + 1];
      b.quad([p0[0], p0[1], z0], [p1[0], p1[1], z0], [p1[0], p1[1], z1], [p0[0], p0[1], z1], pad, tag);
    }
  }
  for (const zf of [-.17, .21]) {
    b.tube([[-.25, 1.14, zf], [-.19, 1.28, zf], [0, 1.36, zf], [.19, 1.28, zf], [.25, 1.14, zf]], [.024, .026, .028, .026, .024], 3, wood, tag);
  }
  for (const s of [-1, 1]) b.box(s * .235, 1.20, .02, .035, .048, .50, wood, tag);
}

// Riding saddle of the period: high pommel and cantle, saddle cloth, wide box-like wooden stirrups, breast strap and crupper with tassels.
// m is the builder's metadata for every vertex (the rider batch passes its saddle part id).
export function addRidingSaddle(b, m, far) {
  const lacquer = rgb(A.lacquer), gold = rgb(A.lacquerGold), cloth = rgb(A.saddleCloth);
  const strap = rgb(A.strap), tassel = rgb(A.tassel);
  for (const s of [-1, 1]) {
    // Saddle cloth and mudguard hanging over each flank (y 0.86..1.24), outward facing.
    const x0 = s * .262, x1 = s * .300, y0 = 1.24, y1 = .86, z0 = -.25, z1 = .27;
    if (s > 0) b.quad([x0, y0, z1], [x1, y1, z1], [x1, y1, z0], [x0, y0, z0], cloth, m);
    else b.quad([x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1], cloth, m);
  }
  b.box(0, 1.255, .02, .34, .045, .36, lacquer, m);
  for (const [z, h] of [[-.15, 1.41], [.19, 1.42]]) {
    if (far) {
      b.quad([-.19, 1.23, z], [.19, 1.23, z], [.12, h, z], [-.12, h, z], lacquer, m);
      b.quad([.19, 1.23, z], [-.19, 1.23, z], [-.12, h, z], [.12, h, z], lacquer, m);
      continue;
    }
    b.tube([[-.20, 1.23, z], [-.15, h - .03, z], [0, h, z], [.15, h - .03, z], [.20, 1.23, z]], [.020, .024, .026, .024, .020], 3, lacquer, m);
    b.quad([-.08, h + .02, z - .014], [.08, h + .02, z - .014], [.08, h - .005, z - .016], [-.08, h - .005, z - .016], gold, m);
  }
  for (const s of [-1, 1]) {
    // Box-like stirrup (abumi) with a hooded toe on a leather strap: the rider's feet rest at y = 0.66.
    if (!far) {
      const x = s * .29;
      if (s > 0) b.quad([x, 1.22, -.035], [x, .68, -.035], [x, .68, -.065], [x, 1.22, -.065], strap, m);
      else b.quad([x, 1.22, -.065], [x, .68, -.065], [x, .68, -.035], [x, 1.22, -.035], strap, m);
    }
    b.box(s * .30, .645, -.11, .11, .025, .21, lacquer, m);
    if (!far) b.box(s * .30, .705, -.20, .11, .11, .028, lacquer, m, { rx: -.22 });
  }
  if (!far) {
    b.tube([[-.22, 1.18, -.20], [-.22, 1.00, -.58], [0, .94, -.71], [.22, 1.00, -.58], [.22, 1.18, -.20]],
      [.014, .014, .016, .014, .014], 3, strap, m, { capStart: false, capEnd: false });
    b.tube([[0, 1.27, .22], [0, 1.28, .48], [0, 1.20, .71]], [.014, .014, .014], 3, strap, m, { capStart: false, capEnd: false });
    for (const s of [-1, 1]) {
      b.tube([[0, 1.25, .48], [s * .23, 1.16, .56], [s * .14, 1.07, .70]], [.012, .012, .012], 3, strap, m, { capStart: false, capEnd: false });
      b.box(s * .24, 1.07, .56, .04, .14, .04, tassel, m);
    }
    b.box(0, .86, -.71, .045, .13, .045, tassel, m);
  }
}

// Pack loads. kind: 'pack' (the merged batch: tag 0 pack saddle, 1 side bales, 2 third bale on top, 3 bundles), or one load alone
// ('bales', 'bales3', 'bundles') for previews and tests, or 'saddle' (the riding saddle alone, tag 4).
// The shader keeps the tags that match each instance's load (horseLoadVisible) and collapses the rest.
export function horseLoadGeometry(kind = 'pack', far = false) {
  const b = createHorseBuilder(1, 'aLoadTag');
  const rope = rgb(A.rope), straw = rgb(A.straw), strawEnd = rgb(A.strawEnd), ropeDark = rgb(A.ropeDark);
  const pack = kind === 'pack';
  if (kind === 'saddle') { addRidingSaddle(b, 4, far); return b.finish(); }
  if (!far && (pack || kind === 'bales' || kind === 'bales3' || kind === 'bundles')) addPackSaddle(b, 0);
  if (pack || kind === 'bales' || kind === 'bales3') {
    for (const s of [-1, 1]) addStrawBale(b, s * .45, 1.09, .02, .21, .75, 1, far);
    if (!far) {
      for (const zl of [-.14, .18]) {
        b.tube([[-.55, 1.19, zl], [-.34, 1.34, zl], [0, 1.37, zl], [.34, 1.34, zl], [.55, 1.19, zl]],
          [.011, .011, .011, .011, .011], 3, rope, 1, { capStart: false, capEnd: false });
      }
    }
  }
  if (pack || kind === 'bales3') {
    addStrawBale(b, 0, 1.50, .02, .195, .75, 2, far); // rests on the two forks of the pack saddle
    if (!far) b.tube([[-.38, 1.24, -.12], [-.2, 1.70, -.12], [.2, 1.70, -.12], [.38, 1.24, -.12]], [.010, .010, .010, .010], 3, rope, 2, { capStart: false, capEnd: false });
  }
  if (pack || kind === 'bundles') {
    // Long bundles wrapped in straw matting along both sides (1.12 m long, about 0.27 m across).
    const sides = far ? 5 : 6;
    for (const s of [-1, 1]) {
      const cx = s * .42, cy = 1.06;
      const pts = far ? [[cx, cy, -.54], [cx, cy, .54]] : [[cx, cy, -.56], [cx, cy, -.46], [cx, cy, .46], [cx, cy, .56]];
      const rads = far ? [.12, .12] : [.07, .135, .135, .07];
      const cols = far ? [straw, straw] : [strawEnd, straw, straw, strawEnd];
      b.tube(pts, rads, sides, cols, 3, { capStart: true, capEnd: true });
    }
    if (!far) {
      for (const zl of [-.24, .24]) {
        b.tube([[-.56, 1.10, zl], [-.30, 1.33, zl], [.30, 1.33, zl], [.56, 1.10, zl]], [.010, .010, .010, .010], 3, ropeDark, 3, { capStart: false, capEnd: false });
      }
    }
  }
  return b.finish();
}

// Mounted warrior plus riding saddle in one batch (aFigurePart = vec3(part, laceMask, detail); the saddle is part 6).
export function horseRiderGeometry(far = false) {
  return riderGeometry(far, b => addRidingSaddle(b, [6, 0, 0], far));
}

// Far pack loads and far rider with saddle in one batch, so the whole horses layer stays within six draws.
// aExtraTag = vec3(code, laceMask, detail): code 0..3 = pack load tag, 10 + part = rider or saddle (part 6).
export function horseFarExtraGeometry() {
  const loads = horseLoadGeometry('pack', true);
  const rider = horseRiderGeometry(true);
  const lp = loads.attributes.position, ln = loads.attributes.normal, lc = loads.attributes.color, lt = loads.attributes.aLoadTag;
  const rp = rider.attributes.position, rn = rider.attributes.normal, rc = rider.attributes.color, rt = rider.attributes.aFigurePart;
  const vCount = lp.count + rp.count;
  const pos = new Float32Array(vCount * 3), norm = new Float32Array(vCount * 3), col = new Float32Array(vCount * 3), tag = new Float32Array(vCount * 3);
  pos.set(lp.array, 0); norm.set(ln.array, 0); col.set(lc.array, 0);
  for (let i = 0; i < lp.count; i++) tag[i * 3] = lt.getX(i);
  pos.set(rp.array, lp.count * 3); norm.set(rn.array, lp.count * 3); col.set(rc.array, lp.count * 3);
  for (let i = 0; i < rp.count; i++) {
    const o = (lp.count + i) * 3;
    tag[o] = 10 + rt.getX(i); tag[o + 1] = rt.getY(i); tag[o + 2] = rt.getZ(i);
  }
  const li = loads.index.array, ri = rider.index.array;
  const idx = new Uint32Array(li.length + ri.length);
  idx.set(li, 0);
  for (let i = 0; i < ri.length; i++) idx[li.length + i] = ri[i] + lp.count;
  loads.dispose(); rider.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aExtraTag', new THREE.BufferAttribute(tag, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}
