// Procedural bamboo geometries (near culms, near leaf sprays, mid clump cards, far plume mass)
// and matching CPU card evaluators for renderer-free tests and SVG previews.
import * as THREE from '../vendor/three.module.min.js';

const linear = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const srgb3 = (r, g, b) => Object.freeze([linear(r), linear(g), linear(b)]);

export const BAMBOO_ART = Object.freeze({
  culmSides: 6,
  culmRings: Object.freeze([
    Object.freeze([-0.02, 1.00, 0.72]), // [t height, radius scale, vertex shade]
    Object.freeze([0.20, 0.88, 0.86]),
    Object.freeze([0.44, 0.72, 0.92]),
    Object.freeze([0.68, 0.52, 0.96]),
    Object.freeze([0.88, 0.30, 0.99]),
  ]),
  culmTipY: 1.00,
  culmTipShade: 1.00,
  // Lighter and paler than the broadleaf, cedar and pine around it, but not a pure yellow-green: with the full green of
  // the first table (leaf tip .68/.81/.34) the grove glowed like a lamp among the trees at 150 m (real Chrome, 2026-12-08).
  culmGreen: srgb3(0.37, 0.47, 0.22),
  culmOld: srgb3(0.53, 0.53, 0.29),
  culmNode: srgb3(0.24, 0.33, 0.13),
  twigColor: srgb3(0.32, 0.40, 0.18),
  leafBase: srgb3(0.35, 0.45, 0.22),
  leafMid: srgb3(0.52, 0.62, 0.34),
  leafTip: srgb3(0.66, 0.74, 0.46),
  // The far mounds, matched by eye and by measure to the cards of the middle level at 380 to 440 m: with the first pair
  // (.37/.47/.24 and .59/.67/.40) a mound was a tenth brighter and yellower than the cards it replaced.
  farBase: srgb3(0.31, 0.43, 0.20),
  farTip: srgb3(0.52, 0.64, 0.355),
  // Flat diagnostic colours for &bamboodebug=1.
  debugNear: 0x00ff66,
  debugMid: 0xffee00,
  debugFar: 0xff00cc,
  // Near leaf spray placements along one unit culm (10 cards = 20 triangles per culm).
  // Lower 45% stays bare vertical cane; tiered drooping branch sprays build a soft feathery plume in the upper third.
  spraySpecs: Object.freeze([
    Object.freeze({ t: 0.46, az: 0.35, len: 1.05, wid: 0.92, pitch: -0.24, roll: 0.36, seed: 0.11 }),
    Object.freeze({ t: 0.54, az: 2.75, len: 1.22, wid: 1.04, pitch: -0.28, roll: -0.34, seed: 0.23 }),
    Object.freeze({ t: 0.61, az: 5.10, len: 1.38, wid: 1.16, pitch: -0.28, roll: 0.30, seed: 0.37 }),
    Object.freeze({ t: 0.68, az: 1.25, len: 1.56, wid: 1.32, pitch: -0.32, roll: -0.36, seed: 0.49 }),
    Object.freeze({ t: 0.74, az: 3.65, len: 1.68, wid: 1.42, pitch: -0.34, roll: 0.30, seed: 0.58 }),
    Object.freeze({ t: 0.80, az: 5.95, len: 1.72, wid: 1.46, pitch: -0.36, roll: -0.28, seed: 0.67 }),
    Object.freeze({ t: 0.86, az: 2.10, len: 1.66, wid: 1.42, pitch: -0.40, roll: 0.34, seed: 0.74 }),
    Object.freeze({ t: 0.91, az: 0.20, len: 1.58, wid: 1.36, pitch: -0.36, roll: -0.24, seed: 0.83 }),
    Object.freeze({ t: 0.96, az: -0.55, len: 1.48, wid: 1.28, pitch: -0.42, roll: 0.26, seed: 0.91 }),
    Object.freeze({ t: 1.00, az: 0.45, len: 1.38, wid: 1.18, pitch: -0.46, roll: -0.22, seed: 0.97 }),
  ]),
});

// W2c-46 (`bamboo2`, on by default): the middle level as the overlook sees it, 190 to 420 m off. There a culm of 4 to 9 cm
// is under half a pixel and drew as broken dots, and the leaf cards over the upper half made a pale mass that critics
// took for broadleaf or pine. So the culms are held to a visible width, the inside of the grove between them is dim,
// and the leaves keep to the tops: light upright culms on shade, crowned with hanging leaves.
export const BAMBOO_ART2 = Object.freeze({
  culmsPerCard: 5,
  culmMinPx: 0.8,           // half width a culm keeps on screen, in pixels (so at least 1.6 px wide)
  culmMaxHalf: 0.26,        // cap on that half width, as a share of the culm's cell (at grazing angles)
  culmLight: srgb3(0.60, 0.68, 0.32),
  culmOld: srgb3(0.70, 0.68, 0.36),
  culmShade: srgb3(0.13, 0.18, 0.08),
  culmFoot: 0.35,           // share of a culm's light kept at the ground, rising to all of it between these heights
  culmFootFrom: 0.08,
  culmFootTo: 0.30,
  leafBase: srgb3(0.40, 0.52, 0.21),
  leafMid: srgb3(0.55, 0.67, 0.29),
  leafTip: srgb3(0.70, 0.78, 0.40),
  plumes: 3,                // leaf plumes across one crown card
});

const A = BAMBOO_ART;
const A2 = BAMBOO_ART2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const fract = v => v - Math.floor(v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rand = n => fract(Math.sin(n * 91.3458) * 47453.5453);

// Exact culm arch curve shared between CPU layout/preview and vertex shader.
// Local +X is outward lean direction, Y is height; arch bends gracefully in upper half.
export function bambooCulmCurve(t, height, lean, arch) {
  const ct = clamp(t, 0, 1);
  const archPow = ct * ct * Math.sqrt(Math.max(ct, 1e-4));
  const bend = (lean * ct + arch * archPow) * height;
  const drop = (lean * lean * 0.42 * ct + arch * arch * 0.58 * archPow * ct) * height;
  return { x: bend, y: t * height - drop };
}

// 1. Near culm geometry: 6-sided tapered tube with buried foot and closed slender tip (54 triangles).
export function bambooCulmGeometry() {
  const sides = A.culmSides;
  const rings = A.culmRings;
  const positions = [], normals = [], uvs = [], colors = [], indices = [];
  for (let r = 0; r < rings.length; r++) {
    const [t, rad, shade] = rings[r];
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const invN = 1 / Math.hypot(1, 0.08);
      positions.push(ca * rad, t, sa * rad);
      normals.push(ca * invN, 0.08 * invN, sa * invN);
      uvs.push(s / sides, clamp(t, 0, 1));
      colors.push(shade, shade, shade);
    }
  }
  const stride = sides + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < sides; s++) {
      const a = r * stride + s, b = a + 1, c = a + stride, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const tipIndex = positions.length / 3;
  positions.push(0, A.culmTipY, 0);
  normals.push(0, 1, 0);
  uvs.push(0.5, 1);
  colors.push(A.culmTipShade, A.culmTipShade, A.culmTipShade);
  const topRing = (rings.length - 1) * stride;
  for (let s = 0; s < sides; s++) {
    indices.push(topRing + s, tipIndex, topRing + s + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// 2. Near leaf spray geometry: 10 drooping lateral branch-and-leaf cards along t = 0.46..1.00 (20 triangles).
// Position holds local offset from the culm node at t; aSprayNode = (t, cardSeed).
export function bambooSprayGeometry() {
  const positions = [], normals = [], uvs = [], nodes = [], indices = [];
  let vBase = 0;
  for (const sp of A.spraySpecs) {
    const ca = Math.cos(sp.az), sa = Math.sin(sp.az);
    const cp = Math.cos(sp.pitch), spitch = Math.sin(sp.pitch);
    // Outward drooping branch axis (u = 0 at culm node -> u = 1 at drooping tip).
    const fx = ca * cp, fy = spitch, fz = sa * cp;
    // Lateral card axis across the spray width, tilted by roll so cards read in 3D from every angle.
    const rx0 = -sa, ry0 = 0, rz0 = ca;
    const ux0 = -ca * spitch, uy0 = cp, uz0 = -sa * spitch;
    const cr = Math.cos(sp.roll), sr = Math.sin(sp.roll);
    const lx = rx0 * cr + ux0 * sr, ly = ry0 * cr + uy0 * sr, lz = rz0 * cr + uz0 * sr;
    // Soft upward-and-outward normal avoids harsh dark undersides on double-sided sprays.
    const nx = ca * 0.45, ny = 0.85, nz = sa * 0.45;
    const nLen = Math.hypot(nx, ny, nz);
    const halfW = sp.wid * 0.5;
    // Attach slightly inside the culm (u = -0.05) so branches never float away from thin upper canes.
    const corners = [
      [-0.05, -0.58, 0, 0],
      [1.00, -0.58, 1, 0],
      [1.00, 0.42, 1, 1],
      [-0.05, 0.42, 0, 1],
    ];
    for (const [cu, cv, u, v] of corners) {
      const dist = cu * sp.len;
      const side = cv * sp.wid;
      // Slight downward droop along the card tip.
      const droop = -0.12 * cu * cu * sp.len;
      positions.push(
        fx * dist + lx * side,
        fy * dist + ly * side + droop,
        fz * dist + lz * side,
      );
      normals.push(nx / nLen, ny / nLen, nz / nLen);
      uvs.push(u, v);
      nodes.push(sp.t, sp.seed);
    }
    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    vBase += 4;
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aSprayNode', new THREE.Float32BufferAttribute(nodes, 2));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// 3. Mid clump geometry: 3 crossed vertical culm cards + 4 feathery upper plume cards (14 triangles).
// Unit clump space: radius 1 = clump.radius, height 0..1 = clump.height. aBambooPart = (partId 0|1, cardSeed).
export function bambooMidGeometry() {
  const positions = [], normals = [], uvs = [], parts = [], indices = [];
  let vBase = 0;
  const addQuad = (a, b, c, d, norm, part, seed) => {
    for (const pt of [a, b, c, d]) {
      positions.push(pt[0], pt[1], pt[2]);
      normals.push(norm[0], norm[1], norm[2]);
      parts.push(part, seed);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    vBase += 4;
  };
  // 3 crossed vertical culm bundle cards (lower trunk wall reads as slender vertical canes).
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    const dx = Math.cos(a) * 0.92, dz = Math.sin(a) * 0.92;
    const nx = -Math.sin(a) * 0.35, nz = Math.cos(a) * 0.35;
    const nl = Math.hypot(nx, 0.94, nz);
    addQuad(
      [-dx, -0.02, -dz],
      [dx, -0.02, dz],
      [dx * 1.18, 0.84, dz * 1.18],
      [-dx * 1.18, 0.84, -dz * 1.18],
      [nx / nl, 0.94 / nl, nz / nl],
      0,
      0.13 + k * 0.31,
    );
  }
  // 4 feathery plume cards on top (matching near clump's arching top spread so near->mid handover does not jump).
  const plumeCards = [
    { az: 0.15, tilt: 0.16, botW: 1.48, topW: 2.52, y0: 0.42, y1: 1.04, seed: 0.19 },
    { az: 1.72, tilt: -0.14, botW: 1.48, topW: 2.46, y0: 0.44, y1: 1.03, seed: 0.43 },
    { az: 0.94, tilt: 0.22, botW: 1.40, topW: 2.38, y0: 0.47, y1: 1.02, seed: 0.67 },
    { az: 2.51, tilt: -0.20, botW: 1.40, topW: 2.42, y0: 0.45, y1: 1.05, seed: 0.89 },
  ];
  for (const p of plumeCards) {
    const ca = Math.cos(p.az), sa = Math.sin(p.az);
    const tx = -sa * p.tilt, tz = ca * p.tilt;
    const nl = Math.hypot(-sa * 0.3, 0.95, ca * 0.3);
    addQuad(
      [-ca * p.botW, p.y0, -sa * p.botW],
      [ca * p.botW, p.y0, sa * p.botW],
      [ca * p.topW + tx, p.y1, sa * p.topW + tz],
      [-ca * p.topW + tx, p.y1, -sa * p.topW + tz],
      [-sa * 0.3 / nl, 0.95 / nl, ca * 0.3 / nl],
      1,
      p.seed,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aBambooPart', new THREE.Float32BufferAttribute(parts, 2));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// 3b. Middle level for `bamboo2`: the same 7 cards (14 triangles), the culm cards up to the culm tips and the crown cards
// narrowed to the top third, so that the culms show below and beside the leaves (crowns over the top two fifths still
// read as round broadleaf crowns behind the camp of onakage).
export function bambooMidGeometry2() {
  const positions = [], normals = [], uvs = [], parts = [], indices = [];
  let vBase = 0;
  const addQuad = (a, b, c, d, norm, part, seed) => {
    for (const pt of [a, b, c, d]) {
      positions.push(pt[0], pt[1], pt[2]);
      normals.push(norm[0], norm[1], norm[2]);
      parts.push(part, seed);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    vBase += 4;
  };
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    const dx = Math.cos(a) * 0.92, dz = Math.sin(a) * 0.92;
    const nx = -Math.sin(a) * 0.35, nz = Math.cos(a) * 0.35;
    const nl = Math.hypot(nx, 0.94, nz);
    addQuad(
      [-dx, -0.02, -dz],
      [dx, -0.02, dz],
      [dx * 1.14, 0.97, dz * 1.14],
      [-dx * 1.14, 0.97, -dz * 1.14],
      [nx / nl, 0.94 / nl, nz / nl],
      0,
      0.13 + k * 0.31,
    );
  }
  const crownCards = [
    { az: 0.15, tilt: 0.12, botW: 0.82, topW: 1.60, y0: 0.70, y1: 1.04, seed: 0.19 },
    { az: 1.72, tilt: -0.10, botW: 0.86, topW: 1.55, y0: 0.72, y1: 1.03, seed: 0.43 },
    { az: 0.94, tilt: 0.16, botW: 0.80, topW: 1.50, y0: 0.73, y1: 1.02, seed: 0.67 },
    { az: 2.51, tilt: -0.14, botW: 0.84, topW: 1.58, y0: 0.71, y1: 1.05, seed: 0.89 },
  ];
  for (const p of crownCards) {
    const ca = Math.cos(p.az), sa = Math.sin(p.az);
    const tx = -sa * p.tilt, tz = ca * p.tilt;
    const nl = Math.hypot(-sa * 0.3, 0.95, ca * 0.3);
    addQuad(
      [-ca * p.botW, p.y0, -sa * p.botW],
      [ca * p.botW, p.y0, sa * p.botW],
      [ca * p.topW + tx, p.y1, sa * p.topW + tz],
      [-ca * p.topW + tx, p.y1, -sa * p.topW + tz],
      [-sa * 0.3 / nl, 0.95 / nl, ca * 0.3 / nl],
      1,
      p.seed,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aBambooPart', new THREE.Float32BufferAttribute(parts, 2));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// 4. Far 24 m cell plume mass: low mound with broken, pointed bamboo-plume top edge (30 triangles).
export function bambooFarGeometry(variant = 0) {
  const sides = 6;
  const positions = [], colors = [], indices = [];
  const turn = variant * 0.57;
  const addVert = (x, y, z, shade) => {
    positions.push(x, y, z);
    const t = clamp((y + 0.3) / 1.35, 0, 1);
    const r = (A.farBase[0] + (A.farTip[0] - A.farBase[0]) * t) * shade;
    const g = (A.farBase[1] + (A.farTip[1] - A.farBase[1]) * t) * shade;
    const b = (A.farBase[2] + (A.farTip[2] - A.farBase[2]) * t) * shade;
    colors.push(r, g, b);
  };
  // A grove seen from far off is a wall of culms with a soft, uneven top. The first shape was a crown of three spires:
  // at 400 m it read as pale tents among the trees (real Chrome, 2026-12-08).
  // Ring 0 (indices 0..5): a skirt below the ground, so that no underside shows on a slope.
  for (let k = 0; k < sides; k++) {
    const a = (k / sides) * Math.PI * 2 + turn;
    const rad = 1.02 + 0.05 * Math.sin(k * 2.3 + variant * 1.9);
    addVert(Math.cos(a) * rad, -0.18, Math.sin(a) * rad, 0.74);
  }
  // Ring 1 (indices 6..11): the shoulder. The side stands steep up to here, as the edge of a grove does.
  for (let k = 0; k < sides; k++) {
    const a = ((k + 0.2) / sides) * Math.PI * 2 + turn;
    const rad = 0.95 + 0.06 * Math.cos(k * 3.1 + variant);
    const y = 0.60 + 0.09 * Math.sin(k * 2.7 + variant * 2.3);
    addVert(Math.cos(a) * rad, y, Math.sin(a) * rad, 0.94);
  }
  // Ring 2 (indices 12..17): the crown, uneven in height like the tops of the culms.
  for (let k = 0; k < sides; k++) {
    const a = ((k + 0.55) / sides) * Math.PI * 2 + turn;
    const rad = 0.58 + 0.09 * Math.sin(k * 4.1 + variant * 1.3);
    const y = 0.93 + 0.08 * Math.cos(k * 2.3 + variant * 1.7);
    addVert(Math.cos(a) * rad, y, Math.sin(a) * rad, 1.05);
  }
  // Vertex 18: the top, a little off the middle.
  addVert(0.10 * Math.cos(turn + 1), 0.98, 0.10 * Math.sin(turn + 1), 1.0);

  for (let k = 0; k < sides; k++) {
    const n = (k + 1) % sides;
    // Skirt band (12 tris)
    indices.push(k, 6 + k, n, n, 6 + k, 6 + n);
    // Shoulder to crown (12 tris)
    indices.push(6 + k, 12 + k, 6 + n, 6 + n, 12 + k, 12 + n);
    // Top facets (6 tris)
    indices.push(12 + k, 18, 12 + n);
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// CPU procedural twins of the GLSL bamboo card evaluators (used by tests and preview-plants.mjs).
// Returns 0 = empty, 1 = dark twig/node, 2 = bamboo green/leaf, 3 = sunlit tip / yellowish cane.
export function bambooSprayPattern(u, v, seed) {
  // Slender arching side twig from (0.0, 0.60) drooping to (0.95, 0.36).
  const twigY = 0.60 - 0.16 * u - 0.12 * u * u + 0.04 * Math.sin(u * 5.0 + seed * 6.283);
  if (u >= 0.0 && u <= 0.95 && Math.abs(v - twigY) < 0.015 * (1.0 - 0.50 * u)) return 1;
  // 7 paired/whorled clusters of dense narrow drooping lanceolate bamboo leaves along the twig.
  for (let i = 0; i < 7; i++) {
    const fi = i;
    const h1 = rand(fi * 3.7 + seed * 29.0);
    const h2 = rand(fi * 5.3 + seed * 41.0 + 3.0);
    const bu = 0.08 + fi * 0.128 + (h1 - 0.5) * 0.035;
    const bv = 0.60 - 0.16 * bu - 0.12 * bu * bu + 0.04 * Math.sin(bu * 5.0 + seed * 6.283);
    const side = (i & 1) === 0 ? 1 : -1;
    // Each cluster radiates 4 slender pointed bamboo leaves fanning and drooping softly.
    for (let j = 0; j < 4; j++) {
      const ang = side * (0.22 + j * 0.28) - 0.38 - 0.14 * bu + (h2 - 0.5) * 0.18;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const dx = u - bu, dy = v - bv;
      const along = dx * ca + dy * sa;
      const across = -dx * sa + dy * ca;
      const len = (0.30 + 0.13 * rand(fi * 7.1 + j * 2.9 + seed * 17.0)) * (1.0 - 0.18 * Math.abs(bu - 0.50));
      if (along > 0.0 && along < len) {
        const s = along / len;
        // Graceful drooping narrow lanceolate blade (aspect ~5:1, tapering sharply to a point).
        const curve = across + 0.052 * s * s;
        const halfW = 0.048 * Math.sin(Math.PI * Math.pow(s, 0.68));
        if (Math.abs(curve) < halfW) {
          return s > 0.58 ? 3 : 2;
        }
      }
    }
  }
  return 0;
}

export function bambooMidCulmPattern(u, v, seed) {
  // 5 slender vertical bamboo culms fanning slightly outward with height, wide sky gaps between them.
  const count = 5.0;
  const cells = u * count;
  const cell = Math.floor(cells);
  const c = fract(cells) - 0.5;
  const h1 = rand(cell * 4.3 + seed * 23.0);
  const h2 = rand(cell * 7.1 + seed * 37.0 + 5.0);
  const outward = ((cell + 0.5) / count - 0.5) * 0.42;
  const swayX = c - outward * v * v * 0.85 - (h1 - 0.5) * 0.28;
  const halfW = (0.042 + 0.022 * h1) * (1.0 - 0.52 * v);
  if (Math.abs(swayX) > halfW) return 0;
  if (v > 0.88 + 0.10 * h2) return 0;
  // Subtle dark bamboo node rings along the cane.
  const node = fract(v * 16.0 + h1 * 3.0);
  if (node < 0.11) return 1;
  return h2 < 0.20 ? 3 : 2;
}

export function bambooMidPlumePattern(u, v, seed) {
  const x = u * 2.0 - 1.0;
  // Tapered, airy upper plume envelope (narrower at lower 42%, feathery arching crown above).
  const widthEnv = smooth(0.0, 0.36, v) * (1.0 - 0.32 * smooth(0.68, 1.02, v));
  if (Math.abs(x) > widthEnv * 0.96) return 0;
  // Overlapping drooping feathery bamboo spray clusters (never a solid circle or ball).
  for (let i = 0; i < 8; i++) {
    const fi = i;
    const h1 = rand(fi * 3.1 + seed * 31.0);
    const h2 = rand(fi * 5.7 + seed * 47.0 + 2.0);
    const cx = (h1 * 2.0 - 1.0) * 0.56 * widthEnv;
    const cy = 0.16 + fi * 0.10 + (h2 - 0.5) * 0.06;
    const side = cx >= 0 ? 1 : -1;
    // Drooping feathery arc extending outward from (cx, cy).
    for (let j = 0; j < 2; j++) {
      const ang = side * (0.15 + j * 0.42) - 0.35 - 0.18 * h2;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const dx = (x - cx) * 0.5, dy = v - cy;
      const along = dx * ca + dy * sa;
      const across = -dx * sa + dy * ca;
      const len = 0.24 + 0.16 * rand(fi * 6.3 + j * 3.1 + seed * 19.0);
      if (along > -0.04 && along < len) {
        const s = clamp((along + 0.04) / (len + 0.04), 0, 1);
        const curve = across + 0.065 * s * s;
        const halfW = 0.072 * Math.sin(Math.PI * Math.pow(s, 0.65));
        // Fine feathery comb notches break up edges into drooping leaf sprays.
        const notch = fract(s * 9.0 + across * 16.0 + h1 * 5.0);
        if (Math.abs(curve) < halfW && (Math.abs(curve) < halfW * 0.45 || notch < 0.72)) {
          return v > 0.62 && s > 0.45 ? 3 : v < 0.34 ? 1 : 2;
        }
      }
    }
  }
  return 0;
}

// CPU twins of the `bamboo2` middle-level cards (kzBambooMidCulm2 / kzBambooMidCrown2 in kamakura-bamboo-view.js).
// Culm card: 0 = empty, 1 = the dim inside of the grove, 2.x = culm, 3.x = older yellow culm (x: its tone, 0..0.45).
// `px` is how far u moves across one pixel (fwidth(uv.x)); 0 draws the culms at their own thickness.
export function bambooMidCulmPattern2(u, v, seed, px = 0) {
  const count = A2.culmsPerCard;
  const cells = u * count;
  const cell = Math.floor(cells);
  const c = fract(cells) - 0.5;
  const h1 = rand(cell * 4.3 + seed * 23.0);
  const h2 = rand(cell * 7.1 + seed * 37.0 + 5.0);
  const outward = ((cell + 0.5) / count - 0.5) * 0.30;
  const swayX = c - outward * v * v * 0.85 - (h1 - 0.5) * 0.34;
  const lift = smooth(A2.culmFootFrom, A2.culmFootTo, v);
  const halfW = Math.min(Math.max((0.042 + 0.022 * h1) * (1 - 0.45 * v), A2.culmMinPx * px * count * lift), A2.culmMaxHalf);
  const h3 = rand(cell * 11.3 + seed * 7.0 + 3.0);
  if (Math.abs(swayX) < halfW && v < 0.90 + 0.09 * h2) return (h2 < 0.22 ? 3 : 2) + 0.45 * h3;
  const edge = Math.abs(u * 2 - 1);
  const hf = rand(cell * 13.7 + Math.floor(v * 7.0) * 3.1 + seed * 19.0);
  const hg = rand(Math.floor(u * 12.0) * 5.9 + Math.floor(v * 9.0) * 2.7 + seed * 23.0);
  if (v > A2.culmFootFrom && v < 0.60 + 0.22 * h1 && edge < (0.80 - 0.28 * v) * (0.80 + 0.30 * hg) && hf > 0.22) return 1;
  return 0;
}

// How much of its light a `bamboo2` culm keeps at height v (0 at the ground, 1 at the tip of the card).
export function bambooMidCulmFoot2(v) {
  return A2.culmFoot + (1 - A2.culmFoot) * smooth(A2.culmFootFrom, A2.culmFootTo, v);
}

// Crown card: 0 = empty, 2 = leaves, 3 = sunlit tips. Three plumes lean outward, the leaves drooping from each axis.
export function bambooMidCrownPattern2(u, v, seed) {
  const x = u * 2 - 1;
  const k = A2.plumes;
  const fi = Math.floor(u * k);
  const h1 = rand(fi * 3.7 + seed * 29.0);
  const h2 = rand(fi * 5.3 + seed * 41.0);
  const ax = (fi + 0.5) / k * 2 - 1;
  const dx = x - (ax + ax * 0.25 * v * v);
  const v0 = 0.08 + 0.20 * h1;
  const v1 = 0.92 + 0.08 * h2 - 0.25 * Math.abs(ax);
  if (v < v0 || v > v1) return 0;
  const t = (v - v0) / (v1 - v0);
  if (Math.abs(dx) > 1.05 / k * Math.sin(Math.PI * Math.pow(t, 0.7))) return 0;
  if (fract((v + Math.abs(dx) * 0.8) * 9.0 + h1) > 0.62) return 0;
  return t > 0.75 ? 3 : 2;
}

export function bambooKitBudgets() {
  const culm = bambooCulmGeometry();
  const spray = bambooSprayGeometry();
  const mid = bambooMidGeometry();
  const far = bambooFarGeometry(0);
  const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const result = Object.freeze({
    nearCulm: tris(culm),
    nearSpray: tris(spray),
    nearPerCulm: tris(culm) + tris(spray),
    midPerClump: tris(mid),
    farPerCell: tris(far),
  });
  culm.dispose();
  spray.dispose();
  mid.dispose();
  far.dispose();
  return result;
}
