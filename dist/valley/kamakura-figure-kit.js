// Shared procedural 14th-century Japanese warrior & scout geometry used by both horse riders and foot soldiers.
import * as THREE from '../vendor/three.module.min.js';
import { SOLDIER_RIG } from './kamakura-soldiers.js';

export const FIGURE_ART = Object.freeze({
  iron: 0x26282c, // sRGB: lacquered iron plates and helmet bowl.
  darkLeather: 0x32261e, // sRGB: lacquered leather jingasa hat, bindings and boots.
  skin: 0xb08a69, // sRGB: shaded skin tone (no face detail).
  clothDark: 0x31363c, // sRGB: under-robe (hitoe / hakama) beneath armour.
  clothWrap: 0x6b6050, // sRGB: shin wraps (kyahan) and foot bindings.
  straw: 0xa9925c, // sRGB: dry straw rain cape (mino) and scout straw hat.
  strawShade: 0x826d42, // sRGB: shaded straw underside.
  minoLight: 0xbd9546, // sRGB: sunlit fresh straw on the watch-archer's shoulders (W2c-45: lighter than W2c-44's 0x947438, so the cape reads as straw from an overlook).
  minoMid: 0x8e6c2e, // sRGB: straw body of the wide mino (W2c-45; was 0x6b4f24).
  minoBright: 0xe8c476, // sRGB: the watch-archer's straw when the whole mino is pale (W2c-46, `&minobright=0` reverts).
  minoDark: 0x3c2a10, // sRGB: shaded straw hem tier and fringe notches, dark enough to edge the cape against the stone.
  wood: 0x4b3320, // sRGB: oak polearm shaft, bow stave and scout staff.
  bowLacquer: 0x16120f, // sRGB: black-lacquered, rattan-bound bow (W2c-41: the foot archer's stave reads at a distance).
  bowString: 0x3b2f22, // sRGB: dark hemp bowstring on the watch-archer's raised bow (W2c-44).
  // Match the ordinary archer's radii in metres. The map's size of 1.3 brings both to the cap.
  watchBowRadius: .013,
  watchStringRadius: .004,
  bamboo: 0x8c7244, // sRGB: lacquered/natural bamboo bow and arrow shafts.
  steel: 0x9ea5ad, // sRGB: naginata blade and fittings.
  brass: 0xc8a248, // sRGB: kuwagata horn crests and sword fittings.
  fletch: 0xd8d2c4, // sRGB: arrow fletching feathers.
  scabbard: 0x1d1a19, // sRGB: dark lacquered tachi/wakizashi scabbard.
  riderHipPivot: Object.freeze([0, 1.28, .02]), // m: rider hip pitch pivot in horse local coordinates.
});

const A = FIGURE_ART;
const rgb = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

// Indexed geometry builder with smooth normals per lofted piece and explicit per-vertex vec3 metadata.
export function createFigureBuilder(metaName = 'aFigurePart') {
  const pos = [], col = [], meta = [], idx = [];
  const pushV = (p, c, m) => {
    const id = pos.length / 3;
    pos.push(p[0], p[1], p[2]);
    col.push(c[0], c[1], c[2]);
    meta.push(m[0], m[1], m[2]);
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
  // Smooth indexed loft across concentric rings. Outward winding assumes cross(d/dtheta, +t) points outward.
  function loft(rings, m, { capStart = true, capEnd = true, flip = false } = {}) {
    if (rings.length < 2) return;
    const n = rings[0].pts.length;
    const base = [];
    for (const r of rings) {
      const row = [];
      for (let i = 0; i < n; i++) {
        const c = typeof r.color === 'function' ? r.color(i, n) : r.color;
        const mv = r.meta ? (typeof r.meta === 'function' ? r.meta(i, n) : r.meta) : m;
        row.push(pushV(r.pts[i], c, mv));
      }
      base.push(row);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = base[r][i], b = base[r][j], c = base[r + 1][j], d = base[r + 1][i];
        if (flip) idx.push(a, c, b, a, d, c);
        else idx.push(a, b, c, a, c, d);
      }
    }
    if (capStart && n >= 3) {
      const r0 = rings[0];
      const m0 = r0.meta ? (typeof r0.meta === 'function' ? r0.meta(0, n) : r0.meta) : m;
      const rim = r0.pts.map((p, i) => pushV(p, typeof r0.color === 'function' ? r0.color(i, n) : r0.color, m0));
      for (let i = 1; i < n - 1; i++) {
        if (flip) idx.push(rim[0], rim[i], rim[i + 1]);
        else idx.push(rim[0], rim[i + 1], rim[i]);
      }
    }
    if (capEnd && n >= 3) {
      const r1 = rings[rings.length - 1];
      const m1 = r1.meta ? (typeof r1.meta === 'function' ? r1.meta(0, n) : r1.meta) : m;
      const rim = r1.pts.map((p, i) => pushV(p, typeof r1.color === 'function' ? r1.color(i, n) : r1.color, m1));
      for (let i = 1; i < n - 1; i++) {
        if (flip) idx.push(rim[0], rim[i + 1], rim[i]);
        else idx.push(rim[0], rim[i], rim[i + 1]);
      }
    }
  }
  // Vertical elliptical ring in XZ at (cx, y, cz); theta=0 at +x, theta=PI/2 at -z -> outward normals when rings ascend in +y.
  function yRing(cx, y, cz, rx, rz, sides, color, metaOverride = null) {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * rx, y, cz - Math.sin(a) * rz]);
    }
    return { pts, color, meta: metaOverride };
  }
  // Tube along arbitrary 3D polyline with outward normals (binormal = cross(tangent, right)).
  function tube(points, radii, sides, color, m, { capStart = true, capEnd = true } = {}) {
    const rings = [];
    const up = [0, 1, 0], alt = [1, 0, 0];
    for (let k = 0; k < points.length; k++) {
      const prev = points[Math.max(0, k - 1)], next = points[Math.min(points.length - 1, k + 1)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      const ref = Math.abs(tx * up[0] + ty * up[1] + tz * up[2]) > .92 ? alt : up;
      // right = cross(tangent, ref); binormal = cross(tangent, right) so cross(d/da, tangent) = +right (outward!).
      let rx = ty * ref[2] - tz * ref[1], ry = tz * ref[0] - tx * ref[2], rz = tx * ref[1] - ty * ref[0];
      const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
      const bx = ty * rz - tz * ry, by = tz * rx - tx * rz, bz = tx * ry - ty * rx;
      const rad = radii[k];
      const r1 = Array.isArray(rad) ? rad[0] : rad, r2 = Array.isArray(rad) ? rad[1] : rad;
      const c = Array.isArray(color[0]) ? color[k] : color;
      const pts = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2, ca = Math.cos(a) * r1, sa = Math.sin(a) * r2;
        pts.push([points[k][0] + rx * ca + bx * sa, points[k][1] + ry * ca + by * sa, points[k][2] + rz * ca + bz * sa]);
      }
      rings.push({ pts, color: c });
    }
    loft(rings, m, { capStart, capEnd });
  }
  // Oriented 3D box (12 triangles).
  function box(cx, cy, cz, w, h, d, color, m, { rx = 0, ry = 0, rz = 0 } = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    if (ry) g.rotateY(ry);
    g.translate(cx, cy, cz);
    const p = g.attributes.position, gi = g.index;
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) pushV([p.getX(i), p.getY(i), p.getZ(i)], color, m);
    for (let i = 0; i < gi.count; i++) idx.push(base + gi.getX(i));
    g.dispose();
  }
  function finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute(metaName, new THREE.Float32BufferAttribute(meta, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) {
      if (Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) < 1e-6) n.setXYZ(i, 0, 1, 0);
    }
    g.computeBoundingSphere();
    return g;
  }
  return { tri, quad, loft, yRing, tube, box, finish, triangles: () => idx.length / 3 };
}

// Shared armour/weapon helpers used by both mounted warrior and foot soldiers.
// mLace: metadata of the laced lower rows of the neck guard (the rider and the soldier keep the tint flag in different slots).
function addKabuto(b, headY, headZ, sides, mHead, mCrest, withShikoro, withCrest, far, mLace) {
  const iron = rgb(A.iron), lace = [1, 1, 1], brass = rgb(A.brass);
  const bowlRings = far
    ? [
        b.yRing(0, headY + .065, headZ + .005, .112, .120, sides, iron, mHead),
        b.yRing(0, headY + .175, headZ + .005, .085, .092, sides, iron, mHead),
        b.yRing(0, headY + .225, headZ + .005, .026, .028, sides, brass, mHead),
      ]
    : [
        b.yRing(0, headY + .07, headZ + .005, .108, .118, sides, iron, mHead),
        b.yRing(0, headY + .14, headZ + .005, .104, .112, sides, iron, mHead),
        b.yRing(0, headY + .20, headZ + .005, .074, .080, sides, iron, mHead),
        b.yRing(0, headY + .23, headZ + .005, .024, .026, sides, brass, mHead),
      ];
  b.loft(bowlRings, mHead, { capStart: false, capEnd: true });
  if (!far) b.box(0, headY + .075, headZ - .118, .12, .016, .048, iron, mHead, { rx: .22 });
  if (withShikoro) {
    // Wide flared lamellar neck guard (open across front face, wrapping sides and back, outward winding).
    const segs = far ? 4 : Math.max(5, sides - 1);
    const a0 = Math.PI * .74, a1 = Math.PI * 2.26;
    const topPts = [], midPts = [], botPts = [];
    for (let i = 0; i <= segs; i++) {
      const a = a0 + (a1 - a0) * (i / segs);
      const ca = Math.cos(a), sa = Math.sin(a);
      topPts.push([ca * .108, headY + .078, headZ - sa * .112]);
      midPts.push([ca * .148, headY + .012, headZ - sa * .145]);
      botPts.push([ca * .182, headY - .052, headZ - sa * .172]);
    }
    for (let i = 0; i < segs; i++) {
      if (far) {
        b.quad(topPts[i], botPts[i], botPts[i + 1], topPts[i + 1], lace, mLace);
      } else {
        b.quad(topPts[i], midPts[i], midPts[i + 1], topPts[i + 1], iron, mHead);
        b.quad(midPts[i], botPts[i], botPts[i + 1], midPts[i + 1], lace, mLace);
      }
    }
  }
  if (withCrest && !far) {
    // Flat golden horn-like kuwagata crests rising from the brow.
    b.box(0, headY + .11, headZ - .118, .04, .036, .016, brass, mCrest);
    for (const s of [-1, 1]) {
      const p0 = [s * .016, headY + .115, headZ - .122];
      const p1 = [s * .085, headY + .205, headZ - .132];
      const p2 = [s * .145, headY + .295, headZ - .115];
      const p3 = [s * .095, headY + .285, headZ - .108];
      const p4 = [s * .055, headY + .205, headZ - .116];
      const p5 = [s * .010, headY + .138, headZ - .116];
      if (s > 0) {
        b.quad(p0, p5, p4, p1, brass, mCrest);
        b.quad(p1, p4, p3, p2, brass, mCrest);
      } else {
        b.quad(p0, p1, p4, p5, brass, mCrest);
        b.quad(p1, p2, p3, p4, brass, mCrest);
      }
    }
  }
}

function addOSode(b, shY, shZ, mLace, mIron, far, withCaps = true) {
  const iron = rgb(A.iron), lace = [1, 1, 1];
  for (const s of [-1, 1]) {
    if (far) {
      const x = s * .255, y0 = shY - .20, y1 = shY + .04;
      const z0 = shZ - .10, z1 = shZ + .10;
      if (s > 0) b.quad([x, y0, z0], [x, y0, z1], [x - .02, y1, z1], [x - .02, y1, z0], lace, mLace);
      else b.quad([x, y0, z1], [x, y0, z0], [x + .02, y1, z0], [x + .02, y1, z1], lace, mLace);
    } else {
      b.box(s * .265, shY - .09, shZ, .036, .25, .21, lace, mLace, { rz: s * .14 });
      if (withCaps) b.box(s * .252, shY + .032, shZ, .055, .028, .21, iron, mIron, { rz: s * .14 });
    }
  }
}

function addAsymmetricBow(b, gx, gy, gz, mBow, mDetail, far, lower = .718, stave = A.wood) {
  // Traditional Japanese yumi (~2.1-2.2 m): the grip is about a third from the bottom (gy - lower to gy + 1.40).
  const wood = rgb(stave), stringCol = rgb(A.clothWrap);
  const pts = far
    ? [
        [gx, gy - lower, gz],
        [gx, gy + .45, gz - .07],
        [gx, gy + 1.40, gz + .09],
      ]
    : [
        [gx, gy - lower, gz],
        [gx, gy - lower * .64, gz - .04],
        [gx, gy - .10, gz - .05],
        [gx, gy + .45, gz - .06],
        [gx, gy + 1.05, gz - .02],
        [gx, gy + 1.40, gz + .10],
      ];
  const r = far ? .015 : .013;
  const radii = pts.map((_, i) => (i === 0 || i === pts.length - 1) ? r * .65 : r);
  b.tube(pts, radii, 3, wood, mBow, { capStart: true, capEnd: true });
  if (!far) {
    b.tube([pts[0], pts[pts.length - 1]], [.004, .004], 3, stringCol, mDetail, { capStart: false, capEnd: false });
  }
}

function addQuiver(b, qx, qy, qz, mQuiver, mDetail, far, arrows = 3) {
  const leather = rgb(A.darkLeather), bamboo = rgb(A.bamboo), fletch = rgb(A.fletch);
  if (far) {
    // Two crossed quads (double-sided material) stand in for the quiver box at distance.
    b.quad([qx - .04, qy - .11, qz + .02], [qx + .04, qy - .11, qz + .02], [qx + .05, qy + .11, qz + .07], [qx - .03, qy + .11, qz + .07], leather, mQuiver);
    b.quad([qx, qy - .11, qz - .05], [qx, qy - .11, qz + .07], [qx + .01, qy + .11, qz + .11], [qx + .01, qy + .11, qz - .01], leather, mQuiver);
  } else b.box(qx, qy, qz, .08, .22, .12, leather, mQuiver, { rx: -.22, rz: -.12 });
  if (!far) {
    const offsets = arrows >= 3 ? [[-.02, -.02], [.018, -.01], [0, .025]] : [[-.016, -.01], [.016, .018]];
    for (const [dx, dz] of offsets) {
      const a0 = [qx + dx, qy + .06, qz + dz];
      const a1 = [qx + dx + .04, qy + .42, qz + dz + .10];
      b.tube([a0, a1], [.005, .005], 3, bamboo, mDetail, { capStart: false, capEnd: false });
      // Light double-sided fletching vane.
      b.quad([a1[0] - .014, a1[1] - .07, a1[2]], [a1[0] + .014, a1[1] - .07, a1[2]],
        [a1[0] + .012, a1[1], a1[2] + .016], [a1[0] - .012, a1[1], a1[2] + .016], fletch, mDetail);
    }
  } else {
    b.quad([qx - .02, qy + .10, qz + .01], [qx + .04, qy + .10, qz + .01],
      [qx + .06, qy + .36, qz + .09], [qx, qy + .36, qz + .09], fletch, mQuiver);
  }
}

function addSword(b, sx, sy, sz, length, mSword, mDetail, far, detailedGuard = true) {
  const scabbard = rgb(A.scabbard), brass = rgb(A.brass), leather = rgb(A.darkLeather);
  const pts = far
    ? [[sx, sy + .04, sz - .22], [sx - .03, sy - .16, sz + length - .22]]
    : [[sx, sy + .04, sz - .22], [sx - .02, sy - .05, sz + .15], [sx - .03, sy - .16, sz + length - .22]];
  b.tube(pts, far ? [.017, .013] : [.018, .017, .013], 3, scabbard, mSword, { capStart: !far, capEnd: !far });
  if (!far) {
    b.tube([[sx, sy + .04, sz - .22], [sx + .01, sy + .11, sz - .40]], [.015, .014], 3, leather, mDetail, { capStart: false, capEnd: true });
    if (detailedGuard) b.box(sx, sy + .045, sz - .23, .055, .055, .012, brass, mDetail, { rx: .3 });
    else b.quad([sx - .025, sy + .02, sz - .23], [sx + .025, sy + .02, sz - .23], [sx + .025, sy + .07, sz - .23], [sx - .025, sy + .07, sz - .23], brass, mDetail);
  }
}

function addPolearm(b, px, pz, mWeap, far) {
  // 2.60 m naginata: dark wooden shaft from y = 0.00 to 2.05, brass collar, long curved steel blade to 2.60.
  const wood = rgb(A.wood), steel = rgb(A.steel), brass = rgb(A.brass);
  const sides = far ? 3 : 4;
  const shaft = far ? [[px, 0, pz], [px, 2.06, pz]] : [[px, 0, pz], [px, 1.05, pz], [px, 2.05, pz]];
  b.tube(shaft, far ? [.018, .017] : [.017, .017, .016], sides, wood, mWeap, { capStart: !far, capEnd: false });
  if (far) {
    // Clean curved blade silhouette (2 double-sided tris).
    b.tri([px, 2.06, pz - .018], [px, 2.06, pz + .018], [px, 2.40, pz - .045], steel, mWeap);
    b.tri([px, 2.06, pz + .018], [px, 2.40, pz - .045], [px, 2.60, pz - .078], steel, mWeap);
    return;
  }
  b.tube([[px, 2.04, pz], [px, 2.11, pz]], [.021, .021], 4, brass, mWeap, { capStart: false, capEnd: false });
  const bladePts = [
    [px, 2.09, pz],
    [px, 2.34, pz - .022],
    [px, 2.60, pz - .072],
  ];
  const bladeR = [[.006, .020], [.005, .032], [.003, .006]];
  b.tube(bladePts, bladeR, 4, steel, mWeap, { capStart: false, capEnd: true });
}

// Mounted 14th-century warrior seated in the riding saddle (horse local frame, scale 1.0).
// Attribute aFigurePart = vec3(partId, laceMask, detailFlag):
//   partId: 0 legs/hips (sits on saddle), 1 torso/skirt/o-sode/quiver/sword, 2 head/kabuto/shikoro,
//           3 kuwagata horn crests, 4 left arm + upright bow, 5 right arm (reins).
export function riderGeometry(far = false, extra = null) {
  const b = createFigureBuilder('aFigurePart');
  const iron = rgb(A.iron), lace = [1, 1, 1], skin = rgb(A.skin), cloth = rgb(A.clothDark), leather = rgb(A.darkLeather);
  const sides = far ? 5 : 8;
  const legSides = far ? 3 : 6;

  // 1. Torso & cuirass (do): sits on saddle at y = 1.27, z = 0.02.
  const mTorsoLace = [1, 1, 0], mTorsoIron = [1, 0, 0];
  const torsoRings = far
    ? [
        b.yRing(0, 1.27, .02, .16, .11, sides, lace, mTorsoLace),
        b.yRing(0, 1.54, .01, .195, .12, sides, lace, mTorsoLace),
        b.yRing(0, 1.76, .01, .21, .11, sides, iron, mTorsoIron),
      ]
    : [
        b.yRing(0, 1.26, .02, .165, .115, sides, cloth, mTorsoIron),
        b.yRing(0, 1.38, .02, .175, .125, sides, lace, mTorsoLace),
        b.yRing(0, 1.56, .01, .195, .130, sides, lace, mTorsoLace),
        b.yRing(0, 1.72, .01, .210, .118, sides, lace, mTorsoLace),
        b.yRing(0, 1.78, .01, .160, .095, sides, iron, mTorsoIron),
      ];
  b.loft(torsoRings, mTorsoLace, { capStart: true, capEnd: true });

  // 4-plate lamellar skirt (kusazuri) flaring cleanly over saddle front, back and thighs.
  if (far) {
    b.quad([-.11, 1.33, -.09], [.11, 1.33, -.09], [.11, 1.13, -.16], [-.11, 1.13, -.16], lace, mTorsoLace);
    b.quad([.11, 1.33, .13], [-.11, 1.33, .13], [-.11, 1.13, .20], [.11, 1.13, .20], lace, mTorsoLace);
    b.quad([-.18, 1.32, -.09], [-.18, 1.32, .13], [-.27, 1.09, .13], [-.27, 1.09, -.09], lace, mTorsoLace);
    b.quad([.18, 1.32, .13], [.18, 1.32, -.09], [.27, 1.09, -.09], [.27, 1.09, .13], lace, mTorsoLace);
  } else {
    b.box(0, 1.23, -.12, .22, .20, .035, lace, mTorsoLace, { rx: .34 });
    b.box(0, 1.23, .16, .22, .20, .035, lace, mTorsoLace, { rx: -.34 });
    b.box(-.22, 1.20, .02, .035, .24, .22, lace, mTorsoLace, { rz: -.38 });
    b.box(.22, 1.20, .02, .035, .24, .22, lace, mTorsoLace, { rz: .38 });
  }

  // Large square o-sode shoulder guards.
  addOSode(b, 1.72, .01, mTorsoLace, mTorsoIron, far, true);

  // 2. Neck, head, kabuto helmet + wide shikoro + optional kuwagata horn crests.
  const mHead = [2, 0, 0], mCrest = [3, 0, 1];
  const headY = 1.88, headZ = -.01;
  if (!far) {
    b.loft([
      b.yRing(0, 1.75, 0, .055, .055, 6, skin, mHead),
      b.yRing(0, 1.83, -.01, .058, .062, 6, skin, mHead),
    ], mHead, { capStart: false, capEnd: false });
  }
  const headRings = far
    ? [
        b.yRing(0, headY - .06, headZ, .065, .072, 5, skin, mHead),
        b.yRing(0, headY + .03, headZ, .088, .095, 5, skin, mHead),
      ]
    : [
        b.yRing(0, headY - .075, headZ - .005, .055, .064, 7, skin, mHead),
        b.yRing(0, headY - .02, headZ - .008, .086, .095, 7, skin, mHead),
        b.yRing(0, headY + .05, headZ, .094, .102, 7, skin, mHead),
        b.yRing(0, headY + .10, headZ, .076, .084, 7, iron, mHead),
      ];
  b.loft(headRings, mHead, { capStart: !far, capEnd: !far });
  addKabuto(b, headY, headZ, far ? 5 : 8, mHead, mCrest, true, !far, far, [2, 1, 0]);

  // 3. Parted seated legs straddling the horse's barrel (+/-0.26..0.30) with shins in the box stirrups at y=0.66.
  const mLeg = [0, 0, 0], mLegLace = [0, 1, 0];
  for (const s of [-1, 1]) {
    const hip = [s * .20, 1.24, .02];
    const knee = [s * .295, .96, -.15];
    const ankle = [s * .305, .69, -.07];
    const toe = [s * .305, .66, -.17];
    b.tube([hip, knee], [.076, .062], legSides, cloth, mLeg, { capStart: !far, capEnd: !far });
    b.tube([knee, ankle], [.058, .048], legSides, iron, mLeg, { capStart: false, capEnd: false });
    if (!far) b.box(s * .305, .82, -.12, .05, .20, .065, lace, mLegLace, { rx: -.22 });
    b.tube([ankle, toe], [.044, .038], 3, leather, mLeg, { capStart: false, capEnd: true });
  }

  // 4. Left arm (part 4) holding upright asymmetric Japanese bow (yumi) beside horse's left shoulder.
  const mLArm = [4, 0, 0], mLDetail = [4, 0, 1];
  const lSh = [-.23, 1.71, .01], lElb = [-.31, 1.50, -.10], lHand = [-.33, 1.52, -.28];
  b.tube([lSh, lElb], [.054, .046], far ? 3 : 5, cloth, mLArm, { capStart: !far, capEnd: false });
  b.tube([lElb, lHand], [.048, .038], far ? 3 : 5, iron, mLArm, { capStart: false, capEnd: !far });
  addAsymmetricBow(b, -.34, 1.52, -.30, mLArm, mLDetail, far);

  // 5. Right arm (part 5) reaching forward to the reins.
  const mRArm = [5, 0, 0];
  const rSh = [.23, 1.71, .01], rElb = [.27, 1.49, -.10], rHand = [.16, 1.43, -.32];
  b.tube([rSh, rElb], [.054, .046], far ? 3 : 5, cloth, mRArm, { capStart: !far, capEnd: false });
  b.tube([rElb, rHand], [.048, .038], far ? 3 : 5, iron, mRArm, { capStart: false, capEnd: !far });

  // 6. Quiver at right hip and curved tachi sword at left hip.
  addQuiver(b, .22, 1.32, .16, mTorsoIron, [1, 0, 1], far, 3);
  addSword(b, -.24, 1.24, .04, .92, mTorsoIron, [1, 0, 1], far, true);

  extra?.(b); // the riding saddle joins the rider batch (kamakura-horses-kit.js) so the layer stays within six draws.
  return b.finish();
}

// Unified foot soldier geometry supporting all 4 kinds (spear, archer, guard, scout), all 3 poses (stand, sit, kneel)
// via SOLDIER_POSE_GLSL, and optional straw rain cape.
// Attribute aSoldierPart = vec3(partId, equipTag, tintMask):
//   partId: 0 torso, 1 head, 2 lThigh, 3 lShin, 4 rThigh, 5 rShin, 6 lArm, 7 lForearm, 8 rArm, 9 rForearm, 10 weapon.
//   equipTag: 0 shared body, 1 conical hat (spear/archer/scout), 2 heavy kabuto+o-sode (guard),
//             3 2.6m polearm (spear/guard), 4 2.1m bow+quiver (archer), 5 armour skirt (spear/archer/guard),
//             6 scout staff+short sword+robe hem (scout), 7 straw rain cape (when cape > 0.5).
//   tintMask: 0 fixed colour, 1 armour lacing / scout robe tint, 2 conical hat tint (lacquer vs scout straw).
// lacquerBow: the archer's stave in black lacquer (W2c-41, `&soldierbow=0` keeps the oak colour of the riders' bows).
export function soldierGeometry(far = false, filterKind = null, includeCape = true, lacquerBow = false) {
  const b = createFigureBuilder('aSoldierPart');
  const P = SOLDIER_RIG.pivots;
  const iron = rgb(A.iron), lace = [1, 1, 1], skin = rgb(A.skin), cloth = rgb(A.clothDark);
  const wrap = rgb(A.clothWrap), leather = rgb(A.darkLeather), wood = rgb(A.wood);
  const straw = rgb(A.straw), strawShade = rgb(A.strawShade);
  const sides = far ? 5 : 7;
  const limbSides = far ? 3 : 5;

  const want = tag => {
    if (filterKind === null) return includeCape || tag !== 7;
    if (tag === 0) return true;
    if (tag === 7) return includeCape;
    if (filterKind === 'spear') return tag === 1 || tag === 3 || tag === 5;
    if (filterKind === 'archer') return tag === 1 || tag === 4 || tag === 5;
    if (filterKind === 'guard') return tag === 2 || tag === 3 || tag === 5;
    if (filterKind === 'scout') return tag === 1 || tag === 6;
    return true;
  };

  // 0. Shared body torso (part 0, equipTag 0).
  const mBodyTint = [0, 0, 1], mBodyDark = [0, 0, 0];
  const torsoRings = far
    ? [
        b.yRing(0, .74, 0, .16, .11, sides, lace, mBodyTint),
        b.yRing(0, 1.34, 0, .20, .11, sides, lace, mBodyTint),
      ]
    : [
        b.yRing(0, .78, 0, .145, .105, sides, cloth, mBodyDark),
        b.yRing(0, .96, 0, .158, .112, sides, lace, mBodyTint),
        b.yRing(0, 1.18, 0, .188, .118, sides, lace, mBodyTint),
        b.yRing(0, 1.35, 0, .202, .108, sides, lace, mBodyTint),
        b.yRing(0, 1.38, 0, .142, .085, sides, iron, mBodyDark),
      ];
  b.loft(torsoRings, mBodyTint, { capStart: true, capEnd: true });

  // 5. Armour skirt (kusazuri) for spear/archer/guard (part 0, equipTag 5).
  if (want(5)) {
    const mSkirt = [0, 5, 1];
    if (far) {
      b.loft([
        b.yRing(0, .62, 0, .19, .14, 5, lace, mSkirt),
        b.yRing(0, .82, 0, .16, .11, 5, lace, mSkirt),
      ], mSkirt, { capStart: false, capEnd: false });
    } else {
      // Four flared lamellar tassets (double-sided material).
      b.quad([-.105, .86, -.10], [.105, .86, -.10], [.115, .64, -.135], [-.115, .64, -.135], lace, mSkirt);
      b.quad([.105, .86, .10], [-.105, .86, .10], [-.115, .64, .135], [.115, .64, .135], lace, mSkirt);
      b.quad([-.15, .86, -.09], [-.15, .86, .09], [-.185, .64, .10], [-.185, .64, -.10], lace, mSkirt);
      b.quad([.15, .86, .09], [.15, .86, -.09], [.185, .64, -.10], [.185, .64, .10], lace, mSkirt);
    }
  }

  // 6a. Scout robe lower hem (part 0, equipTag 6).
  if (want(6)) {
    const mRobe = [0, 6, 1];
    b.loft([
      b.yRing(0, .62, 0, .175, .13, far ? 4 : 6, lace, mRobe),
      b.yRing(0, .85, 0, .150, .108, far ? 4 : 6, lace, mRobe),
    ], mRobe, { capStart: false, capEnd: false });
  }

  // 1. Head & neck (part 1, equipTag 0).
  const mHead = [1, 0, 0];
  if (!far) {
    b.loft([
      b.yRing(0, 1.35, 0, .052, .052, 5, skin, mHead),
      b.yRing(0, 1.43, 0, .054, .056, 5, skin, mHead),
    ], mHead, { capStart: false, capEnd: false });
  }
  const headRings = far
    ? [
        b.yRing(0, 1.40, 0, .07, .075, 4, skin, mHead),
        b.yRing(0, 1.59, 0, .07, .075, 4, leather, mHead),
      ]
    : [
        b.yRing(0, 1.40, -.005, .052, .060, 6, skin, mHead),
        b.yRing(0, 1.47, -.008, .084, .092, 6, skin, mHead),
        b.yRing(0, 1.55, 0, .092, .098, 6, skin, mHead),
        b.yRing(0, 1.61, 0, .066, .072, 6, leather, mHead),
      ];
  b.loft(headRings, mHead, { capStart: true, capEnd: true });

  // 1b. Conical hat (part 1, equipTag 1, tintMask 2: lacquered jingasa for spear/archer, widened straw sugegasa for scout).
  if (want(1)) {
    const hatSides = far ? 5 : 8;
    // One hat for all kinds: the scout's wide straw brim is the same ring widened and recoloured per instance
    // (SOLDIERS.scoutHatScale / scoutHat, applied by soldierEquipPoint and the vertex shader).
    const rBrim = .21;
    const hatCol = leather;
    const mHat = [1, 1, 2];
    const brim = b.yRing(0, 1.56, 0, rBrim, rBrim, hatSides, hatCol, mHat);
    const mid = b.yRing(0, 1.62, 0, rBrim * .48, rBrim * .48, hatSides, hatCol, mHat);
    const tip = b.yRing(0, 1.675, 0, .014, .014, hatSides, hatCol, mHat);
    if (far) {
      // Single 5-tri cone pointing cleanly up.
      const pts = brim.pts;
      for (let i = 0; i < hatSides; i++) b.tri(pts[i], pts[(i + 1) % hatSides], [0, 1.675, 0], hatCol, mHat);
    } else {
      b.loft([brim, mid, tip], mHat, { capStart: false, capEnd: true });
    }
  }

  // 2. Heavy guard helmet (kabuto + shikoro) & large square o-sode shoulder guards (equipTag 2).
  if (want(2)) {
    addKabuto(b, 1.49, 0, far ? 4 : 6, [1, 2, 0], [1, 2, 0], !far, false, far, [1, 2, 1]);
    addOSode(b, 1.32, 0, [0, 2, 1], [0, 2, 0], far, false);
  }

  // 2..5. Legs & feet (soles at exact y = 0.000!).
  for (const s of [-1, 1]) {
    const x = s * .10;
    const mThigh = [s < 0 ? 2 : 4, 0, 0];
    const mShin = [s < 0 ? 3 : 5, 0, 0];
    const hipY = P.hipL[1], kneeY = P.kneeL[1];
    b.loft(far
      ? [
          b.yRing(x, kneeY - .01, 0, .054, .058, limbSides, cloth, mThigh),
          b.yRing(x, hipY + .03, 0, .068, .072, limbSides, cloth, mThigh),
        ]
      : [
          b.yRing(x, kneeY - .01, 0, .054, .058, limbSides, cloth, mThigh),
          b.yRing(x, (hipY + kneeY) / 2, 0, .064, .068, limbSides, cloth, mThigh),
          b.yRing(x, hipY + .04, 0, .068, .072, limbSides, cloth, mThigh),
        ], mThigh, { capStart: !far, capEnd: !far });
    b.loft(far
      ? [
          b.yRing(x, 0, -.02, .044, .055, limbSides, leather, mShin),
          b.yRing(x, kneeY + .01, 0, .048, .052, limbSides, wrap, mShin),
        ]
      : [
          b.yRing(x, .06, 0, .042, .046, limbSides, wrap, mShin),
          b.yRing(x, .25, 0, .048, .052, limbSides, wrap, mShin),
          b.yRing(x, kneeY + .01, 0, .052, .056, limbSides, wrap, mShin),
        ], mShin, { capStart: far, capEnd: !far });
    if (!far) {
      // Foot wedge/box: bottom face at EXACT y = 0.000, top at y = 0.065, toe forward to z = -0.135.
      b.box(x, .0325, -.04, .085, .065, .19, leather, mShin);
    }
  }

  // 6..9. Arms (two segments each: upper arm + forearm/hand).
  for (const s of [-1, 1]) {
    const sh = s < 0 ? P.shL : P.shR;
    const el = s < 0 ? P.elL : P.elR;
    const mArm = [s < 0 ? 6 : 8, 0, 0];
    const mFore = [s < 0 ? 7 : 9, 0, 0];
    b.tube([[sh[0], sh[1] + .02, sh[2]], [el[0], el[1] - .01, el[2]]], [.054, .046], limbSides, cloth, mArm, { capStart: !far, capEnd: false });
    b.tube([[el[0], el[1] + .01, el[2]], [el[0] + s * .01, el[1] - .26, el[2]]], [.046, .036], limbSides, iron, mFore, { capStart: false, capEnd: true });
  }

  // 7. Optional straw rain cape (mino) over shoulders (part 0, equipTag 7, DoubleSide material).
  if (want(7)) {
    const capeSides = far ? 5 : 8;
    const mCape = [0, 7, 0];
    const cRings = far
      ? [
          b.yRing(0, .86, .02, .30, .23, capeSides, straw, mCape),
          b.yRing(0, 1.34, 0, .14, .11, capeSides, strawShade, mCape),
        ]
      : [
          b.yRing(0, .86, .02, .31, .24, capeSides, (i) => (i % 2 ? straw : strawShade), mCape),
          b.yRing(0, 1.12, .01, .27, .20, capeSides, (i) => (i % 2 ? strawShade : straw), mCape),
          b.yRing(0, 1.35, 0, .14, .11, capeSides, straw, mCape),
        ];
    b.loft(cRings, mCape, { capStart: false, capEnd: false });
  }

  // 3. 2.6 m polearm (naginata) for spear & guard (part 10, equipTag 3), butt at EXACT y = 0.000!
  if (want(3)) addPolearm(b, .27, -.15, [10, 3, 0], far);

  // 4. 2.12 m asymmetric bow (butt at EXACT y = 0.000, z = -0.15!) + hip quiver for archer (equipTag 4).
  if (want(4)) {
    // Lower tip on the ground; the grip sits at the hanging left hand (0.78 m), see SOLDIER_RIG.arms.archerStand.
    addAsymmetricBow(b, -.26, .78, -.05, [10, 4, 0], [10, 4, 0], far, .78, lacquerBow ? A.bowLacquer : A.wood);
    addQuiver(b, .19, .94, .12, [0, 4, 0], [0, 4, 0], far, 2);
  }

  // 6b. Scout wooden staff (1.76 m, butt at EXACT y = 0.000!) + short sword at left hip (equipTag 6).
  if (want(6)) {
    const staffSides = far ? 3 : 4;
    b.tube([[.27, 0, -.15], [.27, 1.76, -.15]], [.018, .015], staffSides, wood, [10, 6, 0], { capStart: !far, capEnd: !far });
    addSword(b, -.18, .88, .02, .56, [0, 6, 0], [0, 6, 0], far, false);
  }

  return b.finish();
}

// Opt-in watch-archer figure (W2c-44, `watch: true`, switched off by `&archerwatch=0`): holds the curved yumi out in
// profile, clear in front of the body, and wears a tiered triangular straw mino with a fringed hem, so both read as shapes
// from an overlook. Build at the ordinary archer's scale so the map can enlarge the whole figure once, up to x1.3.
// (W2c-45) He also wears a straw hat like the scout's, the mino is pale straw on the shoulders and dark at the hem, and the
// body under it is plain dark cloth: from an overlook the straw is what reads as a mino, not the soldier's tinted lacing.
// (W2c-46, `bright`) The whole mino is pale straw down to the hem, in paler straw than before, and only the fringe's notches
// stay dark: with a dark hem tier only the shoulders read as straw from the overlook (a patch 10 pixels across over the dark
// body), and the rest of the cape went with the body.
export function watchArcherGeometry(lacquerBow = false, bright = false) {
  const b = createFigureBuilder('aSoldierPart');
  const P = SOLDIER_RIG.pivots;
  const iron = rgb(A.iron), skin = rgb(A.skin), cloth = rgb(A.clothDark);
  const wrap = rgb(A.clothWrap), leather = rgb(A.darkLeather), hatStraw = rgb(A.straw);
  const bowCol = rgb(lacquerBow ? A.bowLacquer : A.wood), stringCol = rgb(A.bowString);
  const minoLight = rgb(bright ? A.minoBright : A.minoLight), minoMid = rgb(A.minoMid), minoDark = rgb(A.minoDark);
  const sides = 7, limbSides = 5;

  // 0. Torso, slimmed inside the cape so that nothing dark pokes through the pale shoulders: the map's size draws the body at
  // x1.3 but the cape (built at 1/1.3) at its W2c-44 drawn size, so from 1.3 m up the torso must be narrower than the cape's
  // upper tier (0.148 m half-width at 1.34 m, 0.117 m at 1.38 m). Plain dark cloth: the mino hem ends near 1.0 m, so the
  // torso below it shows, and the soldier's tinted lacing (red for some) would read as a coloured skirt.
  const mBodyTint = [0, 0, 1], mBodyDark = [0, 0, 0];
  b.loft([
    b.yRing(0, .74, 0, .14, .10, sides, cloth, mBodyDark),
    b.yRing(0, .96, 0, .15, .105, sides, cloth, mBodyDark),
    b.yRing(0, 1.18, 0, .175, .11, sides, cloth, mBodyDark),
    b.yRing(0, 1.34, 0, .125, .085, sides, cloth, mBodyDark),
    b.yRing(0, 1.38, 0, .105, .07, sides, iron, mBodyDark),
  ], mBodyTint, { capStart: true, capEnd: true });

  // 1. Head, neck & straw hat (part 1 keeps the standard idle look-around animation).
  const mHead = [1, 0, 0];
  b.loft([
    b.yRing(0, 1.35, 0, .052, .052, 5, skin, mHead),
    b.yRing(0, 1.43, 0, .054, .056, 5, skin, mHead),
  ], mHead, { capStart: false, capEnd: false });
  b.loft([
    b.yRing(0, 1.40, -.005, .052, .060, 6, skin, mHead),
    b.yRing(0, 1.47, -.008, .084, .092, 6, skin, mHead),
    b.yRing(0, 1.55, 0, .092, .098, 6, skin, mHead),
    b.yRing(0, 1.61, 0, .066, .072, 6, leather, mHead),
  ], mHead, { capStart: true, capEnd: true });
  const mHat = [1, 1, 2];
  const rBrim = .21;
  b.loft([
    b.yRing(0, 1.56, 0, rBrim, rBrim, 8, hatStraw, mHat),
    b.yRing(0, 1.62, 0, rBrim * .48, rBrim * .48, 8, hatStraw, mHat),
    b.yRing(0, 1.675, 0, .014, .014, 8, hatStraw, mHat),
  ], mHat, { capStart: false, capEnd: true });

  // 2..5. Legs & feet (soles at exact y = 0.000).
  for (const s of [-1, 1]) {
    const x = s * .10;
    const mThigh = [s < 0 ? 2 : 4, 0, 0];
    const mShin = [s < 0 ? 3 : 5, 0, 0];
    const hipY = P.hipL[1], kneeY = P.kneeL[1];
    b.loft([
      b.yRing(x, kneeY - .01, 0, .054, .058, limbSides, cloth, mThigh),
      b.yRing(x, (hipY + kneeY) / 2, 0, .064, .068, limbSides, cloth, mThigh),
      b.yRing(x, hipY + .04, 0, .068, .072, limbSides, cloth, mThigh),
    ], mThigh, { capStart: true, capEnd: true });
    b.loft([
      b.yRing(x, .06, 0, .042, .046, limbSides, wrap, mShin),
      b.yRing(x, .25, 0, .048, .052, limbSides, wrap, mShin),
      b.yRing(x, kneeY + .01, 0, .052, .056, limbSides, wrap, mShin),
    ], mShin, { capStart: false, capEnd: true });
    b.box(x, .0325, -.04, .085, .065, .19, leather, mShin);
  }

  // Arms (part 0 so the grip stays locked to the bow during idle sway/breath):
  // Left arm reaches forward with a slight outward elbow bend (clear of the bowstring at x = -0.12).
  const lSh = [-.18, 1.28, -.06], lEl = [-.21, 1.07, -.28], grip = [-.12, 1.06, -.61];
  b.tube([lSh, lEl], [.050, .042], limbSides, cloth, [0, 0, 0], { capStart: true, capEnd: false });
  b.tube([lEl, grip], [.042, .034], limbSides, iron, [0, 0, 0], { capStart: false, capEnd: true });
  // Right arm tucked naturally under the cape at the waist so the cape silhouette stays unbroken.
  const rSh = [.15, 1.26, .02], rEl = [.16, 1.02, .05], rHand = [.14, .88, -.06];
  b.tube([rSh, rEl], [.045, .038], limbSides, cloth, [0, 0, 0], { capStart: true, capEnd: false });
  b.tube([rEl, rHand], [.038, .030], limbSides, iron, [0, 0, 0], { capStart: false, capEnd: true });

  // 7. Wide triangular two-tier straw rain cape (mino) with notched fringe hem (part 0, equipTag 7).
  // Built at the ordinary mino's own dimensions (0.62 m wide, 0.48 m deep, 0.49 m long), scaled about the neck. The map's
  // size of 1.3 then draws it at the cap: the W2c-44 silhouette, fringe included, at the same drawn size as before.
  const mCape = [0, 7, 0];
  const capeN = 12;
  const NECK = 1.41, CAPE_SX = .9 / 1.3, CAPE_SZ = .77 / 1.3, CAPE_SY = .715 / 1.3;
  const capeY = y => NECK - (NECK - y) * CAPE_SY;
  const capeRing = (y, cz, rx, rz, color) => b.yRing(0, capeY(y), cz * CAPE_SZ, rx * CAPE_SX, rz * CAPE_SZ, capeN, color, mCape);
  // Pale straw on the shoulders (the top and the upper tier, which an overlook looks down on), darker at the hem tier.
  const shoulderCol = i => (i % 3 === 1 ? minoMid : minoLight);
  b.loft([
    capeRing(1.02, .07, .32, .30, shoulderCol),
    capeRing(1.24, .03, .24, .21, shoulderCol),
    capeRing(1.41, 0, .135, .12, () => minoLight),
  ], mCape, { capStart: false, capEnd: false });
  const hemRing = capeRing(.67, .12, .41, .37, bright ? i => (i % 3 === 1 ? minoLight : minoMid) : i => (i % 2 ? minoDark : minoMid));
  b.loft([
    hemRing,
    capeRing(.87, .09, .35, .32, bright ? i => (i % 3 === 1 ? minoLight : minoMid) : i => (i % 2 ? minoMid : minoDark)),
    capeRing(1.08, .05, .26, .24, i => (i % 3 === 0 ? minoLight : minoMid)),
  ], mCape, { capStart: false, capEnd: false });
  const hp = hemRing.pts;
  for (let i = 0; i < capeN; i++) {
    const a = hp[i], c = hp[(i + 1) % capeN];
    const ang = ((i + .5) / capeN) * Math.PI * 2;
    const len = i % 2 === 0 ? .15 : .10;
    const tip = [Math.cos(ang) * .445 * CAPE_SX, capeY(.67 - len), (.125 - Math.sin(ang) * .405) * CAPE_SZ];
    const mx = (a[0] + c[0]) * .5, mz = (a[2] + c[2]) * .5, hemEdgeY = capeY(.685);
    const p1 = [a[0] * .76 + mx * .24, hemEdgeY, a[2] * .76 + mz * .24];
    const p2 = [c[0] * .76 + mx * .24, hemEdgeY, c[2] * .76 + mz * .24];
    b.tri(p1, tip, p2, i % 2 === 0 ? minoDark : minoMid, mCape);
  }

  // 4. Asymmetric Japanese yumi (~2.02 m, a little shorter than the default 2.12 m) held forward clear of the cape (part 0,
  // equipTag 4). The raised arc stands out in profile with the ordinary stave and string radii.
  const bx = grip[0];
  const bowPts = [
    [bx, .22, -.37],
    [bx, .48, -.54],
    [bx, .78, -.61],
    [bx, 1.06, -.63],
    [bx, 1.38, -.69],
    [bx, 1.72, -.66],
    [bx, 2.02, -.53],
    [bx, 2.24, -.34],
  ];
  const mBow = [0, 4, 0];
  const bowRings = [];
  for (let k = 0; k < bowPts.length; k++) {
    const prev = bowPts[Math.max(0, k - 1)], next = bowPts[Math.min(bowPts.length - 1, k + 1)];
    let ty = next[1] - prev[1], tz = next[2] - prev[2];
    const tl = Math.hypot(ty, tz) || 1;
    ty /= tl; tz /= tl;
    const ny = -tz, nz = ty;
    const taper = (k === 0 || k === bowPts.length - 1) ? .62 : (k === 1 || k === bowPts.length - 2) ? .88 : 1;
    const rz = A.watchBowRadius * taper, rx = A.watchBowRadius * taper;
    const pts = [];
    // Match the regular stave's triangular section and outward winding. Its width is sqrt(3) times the radius.
    for (let s = 0; s < 3; s++) {
      const ang = (s / 3) * Math.PI * 2;
      const cx = -Math.sin(ang) * rx, cn = -Math.cos(ang) * rz;
      pts.push([bowPts[k][0] + cx, bowPts[k][1] + ny * cn, bowPts[k][2] + nz * cn]);
    }
    bowRings.push({ pts, color: bowCol });
  }
  b.loft(bowRings, mBow, { capStart: true, capEnd: true });
  b.tube([bowPts[0], bowPts[bowPts.length - 1]], [A.watchStringRadius, A.watchStringRadius], 3, stringCol, mBow, { capStart: false, capEnd: false });

  return b.finish();
}
