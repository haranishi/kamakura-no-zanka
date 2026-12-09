// House kit loading (real private kit folder or mathematical box substitutes) and placement matrices.
import fs from 'node:fs/promises';
import path from 'node:path';
import { box, makeGlb } from './synthetic-glb.mjs';
import { parseGlb, readAccessor, buildGlb, align4 } from './glb.mjs';
import { houseBounds, houseBox, houseNodeName } from '../../dist/valley/kamakura-houses.js';
import { DEG2RAD } from './map-geometry.mjs';
import { buildHouseForms } from './map-house-forms.mjs';

// Node names carry family keywords read by kamakura-house-build.js:houseFamily.
// Dimensions are invented box substitutes for CI/no-kit runs, roughly matching typical footprints.
const SUBSTITUTE_SPECS = Object.freeze({
  machiya:   { node: 'map_machiya',            w: 5.4, h: 4.5, d: 12.0, roof: 2.5 },
  machiya_b: { node: 'map_machiya_b',          w: 5.6, h: 5.5, d: 12.2, roof: 2.6 },
  machiya_c: { node: 'map_machiya_c',          w: 6.0, h: 4.5, d: 13.0, roof: 2.5 },
  machiya_d: { node: 'map_machiya_d',          w: 5.8, h: 4.2, d: 13.0, roof: 2.4 },
  koya:      { node: 'map_cottage_koya',       w: 3.8, h: 3.0, d: 4.2,  roof: 2.0 },
  koya_b:    { node: 'map_cottage_koya_b',     w: 4.8, h: 3.4, d: 5.4,  roof: 2.2 },
  koya_c:    { node: 'map_cottage_koya_c',     w: 4.4, h: 3.0, d: 4.4,  roof: 2.0 },
  koya_d:    { node: 'map_cottage_koya_d',     w: 4.0, h: 3.0, d: 4.8,  roof: 2.0 },
  kura:      { node: 'map_kura',               w: 5.4, h: 5.8, d: 5.8,  roof: 2.4 },
  kura_b:    { node: 'map_kura_b',             w: 6.6, h: 6.8, d: 8.0,  roof: 2.8 },
  banya:     { node: 'map_boathouse_banya',    w: 3.8, h: 2.8, d: 8.6,  roof: 1.8 },
  banya_b:   { node: 'map_boathouse_banya_b',  w: 4.2, h: 4.6, d: 9.4,  roof: 2.4 },
  yashiki:   { node: 'map_mansion_yashiki',    w: 15.0, h: 6.0, d: 12.4, roof: 3.2 },
  yashiki_b: { node: 'map_mansion_yashiki_b',  w: 16.0, h: 6.2, d: 15.0, roof: 3.4 },
});
const SKIRT = 1.5;

function buildSubstitutes(types) {
  const nodes = [], kinds = [];
  for (const [index, type] of types.entries()) {
    const spec = SUBSTITUTE_SPECS[type];
    if (!spec) throw new Error(`Unknown house type: ${type}`);
    const eave = 1.2;
    const parts = [
      { geometry: box(0, -SKIRT, 0, spec.w, spec.h + SKIRT, spec.d) },
      { geometry: box(0, spec.h, 0, spec.w + eave, spec.roof, spec.d + eave, true) },
    ];
    const triangles = parts.reduce((n, p) => n + p.geometry.positions.length / 9, 0);
    nodes.push({ name: spec.node, parts });
    kinds.push({
      index,
      node: spec.node,
      house_type: type,
      bbox_min: [-(spec.w + eave) / 2, -(spec.d + eave) / 2, -SKIRT],
      bbox_max: [(spec.w + eave) / 2, (spec.d + eave) / 2, spec.h + spec.roof],
      triangles,
    });
  }
  return { houseGlb: makeGlb(nodes), kinds };
}

function repackHouseGlb(doc, selections) {
  const chunks = [], views = [], accessors = [], meshes = [], nodes = [];
  let bytes = 0;
  function copyAccessor(index) {
    const src = doc.json.accessors[index];
    const values = readAccessor(doc, index).array;
    const buf = Buffer.from(values.buffer, values.byteOffset, values.byteLength);
    const aligned = Buffer.alloc(align4(buf.length));
    buf.copy(aligned);
    chunks.push(aligned);
    const a = { bufferView: views.length, componentType: src.componentType, count: src.count, type: src.type };
    if (src.normalized) a.normalized = true;
    if (src.min) a.min = src.min;
    if (src.max) a.max = src.max;
    views.push({ buffer: 0, byteOffset: bytes, byteLength: buf.length });
    bytes += aligned.length;
    accessors.push(a);
    return accessors.length - 1;
  }
  if (doc.json.textures?.length || doc.json.images?.length) {
    throw new Error('House kit must use embedded colour materials, not texture references');
  }
  const materials = (doc.json.materials || []).map(({ extras, ...m }) => m);
  for (const s of selections) {
    const src = doc.json.nodes.find(n => n.name === s.original || houseNodeName(n.name || '') === s.original);
    if (!src || src.mesh === undefined || src.matrix || src.translation || src.rotation || src.scale) {
      throw new Error(`Kit mesh must have baked transforms: ${s.original}`);
    }
    const mesh = doc.json.meshes[src.mesh];
    // Only the drawing keys travel; authoring extras in the private kit (names, notes, paths) stay behind.
    const primitives = mesh.primitives.map(p => {
      const attrs = {};
      for (const [key, idx] of Object.entries(p.attributes)) attrs[key] = copyAccessor(idx);
      return {
        ...(p.mode !== undefined ? { mode: p.mode } : {}),
        material: p.material || 0,
        attributes: attrs,
        ...(p.indices !== undefined ? { indices: copyAccessor(p.indices) } : {}),
      };
    });
    nodes.push({ name: s.name, mesh: meshes.length });
    meshes.push({ primitives });
  }
  return buildGlb({
    json: {
      asset: { version: '2.0', generator: 'map world house kit subset' },
      scene: 0,
      scenes: [{ nodes: nodes.map((_, i) => i) }],
      nodes,
      meshes,
      materials,
      buffers: [{ byteLength: bytes }],
      bufferViews: views,
      accessors,
    },
    bin: Buffer.concat(chunks),
  });
}

const ROOF_FORMS = Object.freeze(['hip', 'gable', 'irimoya']);
// The keys the game reads from a houses.json kind (kamakura-houses.js, kamakura-house-build.js). Copying the private
// catalogue entry whole would carry authoring fields (and possibly local paths) into the public world folder.
function gameKind(src, index, node) {
  const keyOnly = v => (v && typeof v.key === 'string' ? { key: v.key } : undefined);
  const kind = {
    index,
    node,
    house_type: src.house_type,
    bbox_min: src.bbox_min.slice(0, 3),
    bbox_max: src.bbox_max.slice(0, 3),
    triangles: src.triangles,
  };
  const wall = keyOnly(src.wall), roof = keyOnly(src.roof);
  if (wall) kind.wall = wall;
  if (roof) kind.roof = roof;
  // W2c-34: a named roof form (only the three the game knows) travels with the key; other authoring values stay behind.
  if (ROOF_FORMS.includes(src.roof?.form)) kind.roof = { ...(kind.roof || {}), form: src.roof.form };
  return kind;
}

// forms: blueprint houses.forms. The kit is then built in code (map-house-forms.mjs) from the placed houses, with or
// without a private kit folder, and result.placementKinds names the kind of every house in list order.
export async function loadMapHouseKit(kitDir, usedTypes, roofs = {}, { forms = false, houses = null } = {}) {
  const types = [...new Set(usedTypes)];
  if (!types.length) return null;
  let result;
  if (forms) {
    result = buildHouseForms(houses ?? usedTypes.map(type => [type, 0, 0, 0]), roofs);
  } else if (kitDir) {
    // Allowlist: read only houses.json and houses_kit.glb.
    const [catalogBytes, glbBytes] = await Promise.all([
      fs.readFile(path.join(kitDir, 'houses.json')),
      fs.readFile(path.join(kitDir, 'houses_kit.glb')),
    ]);
    const catalog = JSON.parse(catalogBytes);
    const byType = new Map(catalog.kinds.map(k => [k.house_type, k]));
    const selectedKinds = [];
    const selections = [];
    for (const [index, type] of types.entries()) {
      const src = byType.get(type);
      if (!src) throw new Error(`House kit does not provide kind: ${type}`);
      const safeNode = /^(5_|6_|k14_)/.test(src.node) ? `map_${src.node}` : src.node;
      selections.push({ original: src.node, name: safeNode });
      selectedKinds.push(gameKind(src, index, safeNode));
    }
    const doc = parseGlb(glbBytes);
    result = { houseGlb: repackHouseGlb(doc, selections), kinds: selectedKinds };
  } else {
    result = buildSubstitutes(types);
  }
  for (const k of result.kinds) {
    if (Object.hasOwn(roofs, k.house_type)) {
      k.roof = { ...(k.roof || {}), key: roofs[k.house_type] };
    }
  }
  return result;
}

// Compass bearing (deg clockwise from north, 0=N 90=E 180=S 270=W) -> Three.js Matrix4.
// House models face local +z, which maps to (sin(rotY), cos(rotY)) in game (east, south).
// Setting rotY = pi - bearing maps local +z to (sin(bearing), -cos(bearing)) = (east, -north).
export function housePlacement(kind, designX, designY, yawDeg, coords) {
  const rotY = Math.PI - yawDeg * DEG2RAD;
  const co = Math.cos(rotY), si = Math.sin(rotY);
  const b = houseBounds(kind);
  const u = (b.min[0] + b.max[0]) / 2;
  const v = (b.min[2] + b.max[2]) / 2;
  const gx = coords.toGameEast(designX);
  const gz = coords.toGameZ(designY);
  const matrix = [
    co, 0, -si, 0,
    0, 1, 0, 0,
    si, 0, co, 0,
    gx - co * u - si * v, 0, gz + si * u - co * v, 1,
  ];
  const boxObj = houseBox(kind, matrix);
  return { kind: kind.index, houseType: kind.house_type, designX, designY, yawDeg, rotY, matrix, box: boxObj };
}
