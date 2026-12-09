// Code-made house forms for the map worlds (W2c-34, blueprint houses.forms: true). Every kit node is built here from the
// table below: a closed wall body, one thick roof (hip, gable or irimoya) with deep eaves, and for the town houses a plank
// porch roof. Nothing is read from a model or image. The game measures these meshes as it measures any kit
// (houseFrame in dist/valley/kamakura-house-build.js), so pitch, eave and ridge come out of the triangles below.
import { makeGlb } from './synthetic-glb.mjs';
import { HOUSE_TYPES } from './map-validate.mjs';

// Local frame of every node: x across the front, z depth, the front faces +z, y up, ground datum y = 0.
export const FORM_SKIRT = 1.5; // metres of wall below the datum, as the box substitutes
// w x d: wall footprint; eave: height of the eave edge; overhang: eave beyond the walls; pitch: degrees.
// ridge 'z' turns a gable roof so its gable faces the front. Hip roofs run their ridge along the longer side.
const form = (node, w, d, eave, overhang, pitch, roof, wall, shape, extra = {}) =>
  Object.freeze({ node, w, d, eave, overhang, pitch, roof, wall, form: shape, ridge: 'x', porch: false, ...extra });
// koya and koya_d are irimoya (W2c-37). They were hips: with all four slopes at one pitch a hip's ridge is only W - D long
// (2.8 m of koya's 10.4 m roof, 1.0 m of koya_d's 7.4 m), and the critics read these steep thatch roofs from the overlook
// as pyramids. The thatched houses of the paintings have long ridges with a small gable at each end; as irimoya the ridge
// spans 62% of the roof (irimoyaHouse). Steeper hip ends would lengthen the ridge as well, but leave a gap over the end walls.
export const HOUSE_FORMS = Object.freeze({
  koya: form('cottage_koya', 8.4, 5.6, 2.1, 1.0, 52, 'thatch', 'plaster', 'irimoya'),
  koya_b: form('cottage_koya_b', 10.8, 6.6, 2.3, 1.1, 50, 'thatch', 'plaster', 'irimoya'),
  koya_c: form('cottage_koya_c', 7.2, 5.0, 2.2, 0.9, 48, 'thatch', 'plaster', 'gable'),
  koya_d: form('cottage_koya_d', 5.6, 4.6, 1.9, 0.9, 50, 'thatch', 'plaster', 'irimoya'),
  machiya: form('machiya', 6.4, 8.0, 3.0, 0.8, 24, 'planks', 'siding', 'gable', { porch: true }),
  machiya_b: form('machiya_b', 7.2, 9.0, 3.2, 0.8, 26, 'planks', 'siding', 'gable', { porch: true }),
  machiya_c: form('machiya_c', 5.6, 8.4, 2.9, 0.7, 22, 'planks', 'siding', 'gable', { porch: true, ridge: 'z' }),
  machiya_d: form('machiya_d', 6.8, 7.6, 2.6, 0.9, 46, 'thatch', 'siding', 'hip'),
  kura: form('kura', 5.4, 4.4, 3.6, 0.6, 26, 'planks', 'plaster', 'gable'),
  kura_b: form('kura_b', 6.6, 5.4, 4.2, 0.6, 28, 'planks', 'plaster', 'gable'),
  banya: form('boathouse_banya', 7.2, 4.0, 2.4, 0.8, 24, 'reed', 'brown_planks', 'gable'),
  banya_b: form('boathouse_banya_b', 8.4, 4.8, 2.6, 0.8, 30, 'reed', 'brown_planks', 'hip'),
  yashiki: form('mansion_yashiki', 15.0, 10.8, 3.2, 1.2, 30, 'planks', 'siding', 'irimoya'),
  yashiki_b: form('mansion_yashiki_b', 16.2, 12.0, 3.4, 1.2, 30, 'planks', 'siding', 'irimoya'),
});
export const FORM_RULES = Object.freeze({
  variantTypes: Object.freeze(['koya', 'koya_b', 'koya_c', 'koya_d', 'machiya', 'machiya_b', 'machiya_c', 'machiya_d']),
  variantMinHouses: 4, // houses of one type in a map before its second variant is built
  variantGrow: 1.1, // variant b: wall width and depth
  variantFlatter: 3, // variant b: degrees less pitch, eave height unchanged
  thatchMinPitch: 45, // degrees: a thatch roof never drains flatter than this, variant b included (machiya_d_b stays at 45)
  thatchRise: 1.2, // eave heights: a thatch roof rises at least this much from eave to ridge (requirement 27.2)
  plankMaxPitch: 30, // degrees: a plank roof is never steeper than this (requirement 27.2)
  thatchMinOverhang: 0.9, // metres: a thatch eave stands at least this far out from the wall (requirement 27.2)
  verge: 0.5, // metres: gable ends overhang the gable wall
  thatchVerge: 0.7,
  roofThick: Object.freeze({ thatch: 0.6, reed: 0.4, planks: 0.15 }), // metres, vertical, at the kit's eave edge
  irimoyaHouse: 0.62, irimoyaMansion: 0.55, // R as a share of (W/2 + O)
  irimoyaGable: 0.6, // metres: R is at least the hip ridge half-length plus this
  porchInset: 0.6, porchDepth: 1.5, porchEdge: 2.3, porchPitch: 16, porchThick: 0.1, // metres, degrees
});

// Own 32-bit scramble (shifts and odd multipliers picked for this file). The variant of a house depends only on where it
// stands, so reordering houses.list never moves a house to the other variant.
function scramble(h) {
  h = Math.imul(h ^ (h >>> 15), 0x2f6b9d13);
  h = Math.imul(h ^ (h >>> 12), 0x7a3c51e9);
  return (h ^ (h >>> 15)) >>> 0;
}
export function formVariant(x, y) {
  return (scramble(scramble(Math.round(x * 100) ^ 0x5bd1) ^ Math.round(y * 100)) >>> 11) & 1 ? 'b' : 'a';
}
// roof: the roof a map's houses.roofs gives the type (thatch, reed or planks), when it is not the table's. The pitch follows the
// roof the house is built with, so a plank town house turned to thatch gets a steep thatch roof and a thatched cottage turned to
// planks a flat one; without it, and for every type in the table, the result is the table's (variant b: 10% larger, 3° flatter).
export function formSpec(type, variant = 'a', roof = undefined) {
  const table = HOUSE_FORMS[type], R = FORM_RULES;
  if (!table) throw new Error(`Unknown house type: ${type}`);
  if (roof !== undefined && !Object.hasOwn(R.roofThick, roof)) {
    throw new Error(`houses.roofs.${type}: house forms build thatch, reed or planks roofs, not ${roof}`);
  }
  if ((roof === undefined || roof === table.roof) && variant === 'a') return table;
  const s = { ...table, roof: roof ?? table.roof };
  if (s.roof === 'thatch') s.overhang = Math.max(R.thatchMinOverhang, s.overhang);
  if (variant !== 'a') Object.assign(s, { w: table.w * R.variantGrow, d: table.d * R.variantGrow });
  return Object.freeze({ ...s, pitch: roofPitch(s, table.pitch - (variant === 'a' ? 0 : R.variantFlatter)) });
}
// Thatch: eaves 0.9 m or deeper (formSpec), 45° or steeper, and steep enough to rise thatchRise eave heights over the run (half the span across the ridge plus
// the overhang, as buildNode lays the roof out). Planks: 30° or flatter. Reed keeps the pitch it is given.
function roofPitch(s, pitch) {
  const R = FORM_RULES;
  if (s.roof === 'planks') return Math.min(R.plankMaxPitch, pitch);
  if (s.roof !== 'thatch') return pitch;
  const run = (s.form === 'gable' ? (s.ridge === 'z' ? s.w : s.d) : Math.min(s.w, s.d)) / 2 + s.overhang;
  return Math.max(R.thatchMinPitch, Math.ceil(Math.atan(R.thatchRise * s.eave / run) * 180 / Math.PI), pitch);
}
export const formNodeName = (type, variant) => `map_form_${HOUSE_FORMS[type].node}_${variant}`;

// ---- geometry: flat-normal triangles, each wound so that its normal points along `out` ----
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function addTriangle(mesh, a, b, c, out) {
  let n = cross(sub(b, a), sub(c, a));
  if (dot(n, out) < 0) { [b, c] = [c, b]; n = n.map(v => -v); }
  const len = Math.hypot(...n);
  if (!(len > 1e-9)) throw new Error('House form has a degenerate face');
  for (const p of [a, b, c]) { mesh.positions.push(...p); mesh.normals.push(n[0] / len, n[1] / len, n[2] / len); }
}
// Convex polygon (or one whose fan from the first corner stays inside), triangulated from its first corner.
function addPolygon(mesh, points, out) {
  for (let i = 1; i < points.length - 1; i++) addTriangle(mesh, points[0], points[i], points[i + 1], out);
}
const down = (p, t) => [p[0], p[1] - t, p[2]];

// Roof top surface in a canonical frame (ridge along x, half-length a, half-depth b): faces [points, outward].
// The first corner of every sloping face lies on the eave, so the face the game measures for the eave starts there.
function roofTop(shape, a, b, s) {
  const tan = Math.tan(s.pitch * Math.PI / 180), O = s.overhang, E = s.eave, Bo = b + O, H = E + tan * Bo;
  const up = side => [0, 1, side], faces = [];
  if (shape === 'gable') {
    const X = a + (s.roof === 'thatch' ? FORM_RULES.thatchVerge : FORM_RULES.verge);
    faces.push([[[-X, E, Bo], [X, E, Bo], [X, H, 0], [-X, H, 0]], up(1)], [[[X, E, -Bo], [-X, E, -Bo], [-X, H, 0], [X, H, 0]], up(-1)]);
    return { faces, H, extent: X };
  }
  const Ao = a + O, r = a - b;
  if (shape === 'hip') {
    const front = r > 1e-6 ? [[-Ao, E, Bo], [Ao, E, Bo], [r, H, 0], [-r, H, 0]] : [[-Ao, E, Bo], [Ao, E, Bo], [0, H, 0]];
    const back = r > 1e-6 ? [[Ao, E, -Bo], [-Ao, E, -Bo], [-r, H, 0], [r, H, 0]] : [[Ao, E, -Bo], [-Ao, E, -Bo], [0, H, 0]];
    faces.push([front, up(1)], [back, up(-1)], [[[Ao, E, Bo], [Ao, E, -Bo], [r, H, 0]], [1, 1, 0]], [[[-Ao, E, -Bo], [-Ao, E, Bo], [-r, H, 0]], [-1, 1, 0]]);
    return { faces, H, extent: Ao, ridge: r };
  }
  // Irimoya, one height field: gable part E + tan*dv for |x| <= R, hip part E + tan*min(du, dv) beyond, vertical gables at x = +-R.
  const k = /mansion/.test(s.node) ? FORM_RULES.irimoyaMansion : FORM_RULES.irimoyaHouse;
  const R = Math.max(k * Ao, r + FORM_RULES.irimoyaGable), du = Ao - R, zR = Bo - du, Eh = E + tan * du;
  if (!(du > 0 && zR > 0)) throw new Error(`Irimoya form cannot fit: ${s.node}`);
  for (const side of [1, -1]) {
    // One slope: eave corners A B, hip-line ends C F at x = +-R, ridge ends D G. (A B C) (A C D) (F A D) stay inside the
    // slope and keep an eave corner; (F D G) is the small top piece.
    const P = (x, y, z) => [side * x, y, side * z];
    const A = P(-Ao, E, Bo), B = P(Ao, E, Bo), C = P(R, Eh, zR), D = P(R, H, 0), G = P(-R, H, 0), F = P(-R, Eh, zR);
    for (const tri of [[A, B, C], [A, C, D], [F, A, D], [F, D, G]]) faces.push([tri, up(side)]);
    faces.push([[P(Ao, E, Bo), P(Ao, E, -Bo), P(R, Eh, -zR), P(R, Eh, zR)], [side, 1, 0]]); // hip end
    faces.push([[P(R, Eh, zR), P(R, Eh, -zR), P(R, H, 0)], [side, 0, 0]]); // vertical gable
  }
  return { faces, H, extent: Ao, R, Eh, zR };
}

// The roof as one closed shell: top faces, the same faces lowered by the thickness, and fascia strips along every open edge.
function roofShell(mesh, faces, t, map) {
  const key = p => p.map(v => v.toFixed(6)).join(','), edges = new Map();
  for (const [points] of faces) for (let i = 0; i < points.length; i++) {
    const p = points[i], q = points[(i + 1) % points.length], k = [key(p), key(q)].sort().join('|');
    edges.set(k, edges.has(k) ? null : [p, q]);
  }
  for (const [points, out] of faces) {
    addPolygon(mesh, points.map(map), map(out));
    addPolygon(mesh, points.map(p => map(down(p, t))), map(out.map(v => -v)));
  }
  for (const edge of edges.values()) if (edge) {
    const [p, q] = edge;
    addPolygon(mesh, [p, q, down(q, t), down(p, t)].map(map), map([(p[0] + q[0]) / 2, 0, (p[2] + q[2]) / 2]));
  }
}

function buildNode(type, variant, roofKey) {
  const s = formSpec(type, variant, roofKey), R = FORM_RULES;
  const t = R.roofThick[s.roof], tan = Math.tan(s.pitch * Math.PI / 180);
  // Canonical frame: the ridge runs along x. A gable turned to the front, or a hip on a deep plan, swaps x and z.
  const swap = s.form === 'gable' ? s.ridge === 'z' : s.w < s.d;
  const a = (swap ? s.d : s.w) / 2, b = (swap ? s.w : s.d) / 2;
  const map = swap ? p => [p[2], p[1], p[0]] : p => p;
  const top = roofTop(s.form, a, b, s);
  const roof = { positions: [], normals: [] }, body = { positions: [], normals: [] };
  roofShell(roof, top.faces, t, map);
  // Wall body: closed, from the buried skirt up to the roof underside at the wall line (a gable wall follows the slope).
  const y0 = -FORM_SKIRT, yw = s.eave + tan * s.overhang - t, ya = top.H - t;
  const centre = map([0, (y0 + yw) / 2, 0]);
  const face = points => {
    const p = points.map(map), c = p.reduce((m, q) => m.map((v, k) => v + q[k] / p.length), [0, 0, 0]);
    addPolygon(body, p, sub(c, centre));
  };
  face([[-a, y0, -b], [a, y0, -b], [a, y0, b], [-a, y0, b]]);
  face([[-a, y0, b], [a, y0, b], [a, yw, b], [-a, yw, b]]);
  face([[a, y0, -b], [-a, y0, -b], [-a, yw, -b], [a, yw, -b]]);
  if (s.form === 'gable') {
    for (const x of [a, -a]) face([[x, y0, -b], [x, y0, b], [x, yw, b], [x, ya, 0], [x, yw, -b]]);
    face([[-a, yw, b], [a, yw, b], [a, ya, 0], [-a, ya, 0]]);
    face([[a, yw, -b], [-a, yw, -b], [-a, ya, 0], [a, ya, 0]]);
  } else {
    for (const x of [a, -a]) face([[x, y0, -b], [x, y0, b], [x, yw, b], [x, yw, -b]]);
    face([[-a, yw, -b], [a, yw, -b], [a, yw, b], [-a, yw, b]]);
  }
  const parts = [{ geometry: body }, { geometry: roof }];
  if (s.porch) {
    // 庇: a separate plank slab outside the front wall, rising toward it. The game reads it as a porch and adds posts.
    const porch = { positions: [], normals: [] }, half = (s.w - R.porchInset) / 2, z0 = s.d / 2, z1 = z0 + R.porchDepth;
    const yo = R.porchEdge, yi = yo + R.porchDepth * Math.tan(R.porchPitch * Math.PI / 180), th = R.porchThick;
    const v = [[-half, yi, z0], [half, yi, z0], [half, yo, z1], [-half, yo, z1]], c = [0, (yo + yi - th) / 2, (z0 + z1) / 2];
    const slab = [...v, ...v.map(p => down(p, th))];
    for (const f of [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]]) {
      const p = f.map(i => slab[i]), m = p.reduce((q, r) => q.map((x, k) => x + r[k] / 4), [0, 0, 0]);
      addPolygon(porch, p, sub(m, c));
    }
    parts.push({ geometry: porch });
  }
  const all = parts.flatMap(p => p.geometry.positions), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < all.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], all[i + k]); max[k] = Math.max(max[k], all[i + k]); }
  const name = formNodeName(type, variant);
  return {
    node: { name, parts },
    // houses.json bounds are Blender order (east, north, up); north is -z of the glTF frame.
    kind: { node: name, house_type: type, bbox_min: [min[0], -max[2], min[1]], bbox_max: [max[0], -min[2], max[1]],
      triangles: all.length / 9, wall: { key: s.wall }, roof: { key: s.roof, form: s.form } },
  };
}

// houses: blueprint houses.list entries [type, x, y, yaw]. Kinds come in a fixed order (type order of the vocabulary, then
// variant), so the kit does not depend on the order of the list either. roofs: the blueprint's houses.roofs; a type it names
// is built with that roof (formSpec).
export function buildHouseForms(houses, roofs = {}) {
  const count = new Map();
  for (const [type] of houses) count.set(type, (count.get(type) ?? 0) + 1);
  const variantOf = ([type, x, y]) => (FORM_RULES.variantTypes.includes(type) && count.get(type) >= FORM_RULES.variantMinHouses ? formVariant(x, y) : 'a');
  const used = new Set(houses.map(h => `${h[0]}|${variantOf(h)}`)), nodes = [], kinds = [], byKey = new Map();
  for (const type of HOUSE_TYPES) for (const variant of ['a', 'b']) {
    if (!used.has(`${type}|${variant}`)) continue;
    const built = buildNode(type, variant, Object.hasOwn(roofs, type) ? roofs[type] : undefined);
    byKey.set(`${type}|${variant}`, kinds.length);
    nodes.push(built.node);
    kinds.push({ index: kinds.length, ...built.kind });
  }
  return { houseGlb: makeGlb(nodes), kinds, placementKinds: houses.map(h => byKey.get(`${h[0]}|${variantOf(h)}`)) };
}

// Every type in both variants, for checks and reports.
export function allHouseForms() {
  const nodes = [], kinds = [];
  for (const type of HOUSE_TYPES) for (const variant of ['a', 'b']) {
    if (variant === 'b' && !FORM_RULES.variantTypes.includes(type)) continue;
    const built = buildNode(type, variant);
    nodes.push(built.node);
    kinds.push({ index: kinds.length, variant, spec: formSpec(type, variant), ...built.kind });
  }
  return { houseGlb: makeGlb(nodes), kinds };
}
