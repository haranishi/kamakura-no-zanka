// Fingerprints of what a world without the W2c-34 keys must keep exactly as main had it: the map house kit and houses.json of a
// blueprint without houses.forms, the house shaders and uniforms when meta.house_look has neither thatch nor straw (or there is no
// look at all), and the house geometry built at runtime for kinds without roof.form.
// tests/fixtures/house-forms-main-prints.json holds the values this file printed on main before anything else changed (checked by
// tests/map-house-forms.test.mjs). If this file changes, print them again from a checkout of main (node
// tests/helpers/house-fingerprint.mjs), never from the branch under test.
// Numbers are rounded to 9 significant digits before hashing: the last digits of Math.pow differ between Node versions.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseGlb, readAccessor } from '../../tools/lib/glb.mjs';
import { box, makeGlb } from '../../tools/lib/synthetic-glb.mjs';
import { loadMapHouseKit } from '../../tools/lib/map-kits.mjs';
import { HOUSE_TYPES } from '../../tools/lib/map-validate.mjs';
import { mapWorld } from '../../tools/make-map-world.mjs';
import { houseFrame, buildHouse, HOUSE2 } from '../../dist/valley/kamakura-house-build.js';
import { houseFarShape } from '../../dist/valley/kamakura-house-far.js';
import { houseBodyBounds } from '../../dist/valley/kamakura-houses.js';
import { syntheticHouse } from '../../tools/preview-mesh.mjs';
import { THREE, loadHouseMaterials, loadHouseView } from './kamakura-house-view.mjs';

const round9 = x => (Number.isFinite(x) ? (x === 0 ? '0' : String(Number(x.toPrecision(9)))) : String(x));
export function canonical(v) {
  if (typeof v === 'number') return round9(v);
  if (v === null || typeof v !== 'object') return v;
  if (ArrayBuffer.isView(v)) return Array.from(v, round9);
  if (Array.isArray(v)) return v.map(canonical);
  if (v.isTexture) return 'texture';
  if (v.isVector2 || v.isVector3 || v.isVector4 || v.isColor || v.isMatrix3 || v.isMatrix4) return v.toArray().map(round9);
  const out = {};
  for (const [k, x] of Object.entries(v)) if (typeof x !== 'function') out[k] = canonical(x);
  return out;
}
export const digest = v => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(canonical(v))).digest('hex').slice(0, 16);

// A GLB is compared by its JSON chunk and every accessor's values, so the layout (views, offsets, padding) counts as well.
export function glbPrint(bytes) {
  const doc = parseGlb(bytes);
  return digest({ json: doc.json, accessors: (doc.json.accessors ?? []).map((_, i) => readAccessor(doc, i).array) });
}

// ---- Build time: blueprints and kits without houses.forms ----
export const SHIPPED_MAPS = Object.freeze(['suwa', 'toge', 'onakage', 'kotesashi', 'fuchu', 'idesawa']);
const WORLDS = fileURLToPath(new URL('../../tools/worlds/', import.meta.url));
// Maps whose house rows W2c-35 laid out again for the new forms (count, places and types changed on purpose). Their rows no longer
// map one-to-one onto main's, so the main-fingerprint and moved-house checks skip them; the other shipped maps keep both checks.
export const REPLACED_MAPS = Object.freeze(['suwa', 'fuchu']);
// Houses W2c-34 moved so that the larger code-made forms fit, and houses W2c-36 built as another type (RETYPED_HOUSES), with
// the row each had on main. Putting them back (a no-op on main) gives main's blueprint again; the shipped maps keep the moved
// places and the new types only together with houses.forms. (W2c-34 also moved six houses of suwa and ten of fuchu; those rows
// were laid out again in W2c-35, see REPLACED_MAPS.)
export const MAIN_HOUSES = Object.freeze({
  // W2c-44 moved the nine cottages together onto the banks between the paddies. The granary (8) stays put.
  toge: {
    0: ['koya', 430, 1110, 20], 1: ['koya_b', 452, 1128, 200], 2: ['koya_c', 474, 1108, 110],
    3: ['koya', 446, 1152, 290], 4: ['koya_d', 492, 1138, 60], 5: ['koya_b', 410, 1140, 160],
    6: ['koya_c', 500, 1166, 250], 7: ['koya', 468, 1176, 30], 9: ['koya_d', 520, 1120, 120],
  },
  onakage: { 1: ['koya_b', -58, 114, 120] },
  kotesashi: { 0: ['koya', 14, 60, 90] },
});
// Houses W2c-36 built as another type at main's place and turn: the type each has in the shipped map.
// (W2c-36 retyped kotesashi's hut, the hip cottage read as a pyramid from the overlook; W2c-41 also turned it, see RELOCATED_HOUSES.)
export const RETYPED_HOUSES = Object.freeze({});
// Houses W2c-39 moved to other ground as another type, with the row each has in the shipped map. Onakage's cottage stood on
// the slope behind the farmhouse: its level pad cut 2 to 7 m into the slope and from the overlook the cut read as a grey
// see-through slab. The smallest hut stands on the flat ground east of the farmhouse instead. W2c-41 turned kotesashi's gable
// cottage (W2c-36's type) on its place to face the overlook: side-on, its thin thatch slope read as a see-through roof.
// MAIN_HOUSES keeps main's row.
export const RELOCATED_HOUSES = Object.freeze({
  toge: {
    0: ['koya', 312, 936, 185], 1: ['koya_b', 328, 929, 214], 2: ['koya_c', 322, 905, 163],
    3: ['koya', 362, 928, 195], 4: ['koya_d', 395, 932, 219], 5: ['koya_b', 349, 940, 205],
    6: ['koya_c', 335, 908, 220], 7: ['koya', 382, 938, 192], 9: ['koya_d', 351, 905, 176],
  },
  onakage: { 1: ['koya_d', -39, 95, 15] },
  kotesashi: { 0: ['koya_c', 14, 60, 0] },
});
// houses.roofs on main, for the maps whose roofs changed with a retyped or relocated house (without forms it gives houses.json
// roof keys).
export const MAIN_ROOFS = Object.freeze({
  kotesashi: { koya: 'thatch' },
  onakage: { machiya: 'thatch', koya_b: 'thatch' },
});
export async function shippedBlueprint(id) {
  const bp = structuredClone((await import(pathToFileURL(path.join(WORLDS, id + '.mjs')).href)).MAP);
  delete bp.houses?.forms;
  for (const [k, house] of Object.entries(MAIN_HOUSES[id] ?? {})) bp.houses.list[k] = house.slice();
  if (MAIN_ROOFS[id]) bp.houses.roofs = structuredClone(MAIN_ROOFS[id]);
  return bp;
}
export async function worldHousePrints(bp) {
  const out = await mapWorld(bp);
  return { kit: glbPrint(out.files.get('houses_kit.glb')), json: digest(JSON.parse(out.files.get('houses.json'))) };
}
// A small blueprint of its own: every world file is printed, so the whole generator path without forms is covered.
export function smallBlueprint() {
  return {
    id: 'forms-print', seed: 11,
    grid: { west: 0, east: 240, south: 0, north: 200, cell: 2, minHeight: -10, maxHeight: 60, walk: [10, 230, 10, 190] },
    terrain: [{ op: 'plane', height: 6, at: [120, 100], tilt: [0.004, -0.006] }, { op: 'noise', amp: 0.4, wave: 50, octaves: 2 }],
    roads: [{ id: 'lane', kind: 'local_road', width: 3, xy: [[10, 100], [120, 100], [230, 104]] }],
    houses: {
      roofs: { koya: 'thatch', banya: 'reed' },
      list: [
        ['koya', 40, 130, 180], ['koya', 70, 130, 170], ['machiya', 120, 125, 180], ['kura', 160, 130, 200],
        ['banya', 200, 135, 160], ['yashiki', 120, 165, 180], ['koya_b', 60, 70, 0], ['machiya_c', 150, 72, 10],
      ],
    },
    spawn: { x: 20, y: 100, yaw: 90 },
  };
}
export async function smallWorldPrints() {
  const out = await mapWorld(smallBlueprint()), prints = {};
  for (const [name, bytes] of [...out.files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    prints[name] = name.endsWith('.glb') ? glbPrint(bytes) : name.endsWith('.json') ? digest(JSON.parse(bytes)) : name.endsWith('f32.bin')
      ? digest(new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))) : createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  }
  return prints;
}
export async function substituteKitPrints() {
  const prints = {};
  for (const [name, types, roofs] of [
    ['all', HOUSE_TYPES, {}],
    ['allRoofs', HOUSE_TYPES, { koya: 'thatch', machiya: 'planks', banya: 'reed', yashiki_b: 'planks' }],
    ['reordered', ['kura', 'koya_c', 'koya', 'kura', 'yashiki', 'koya_c'], { koya_c: 'planks' }],
  ]) {
    const kit = await loadMapHouseKit(undefined, types, roofs);
    prints[name] = { kit: glbPrint(kit.houseGlb), kinds: digest(kit.kinds) };
  }
  return prints;
}
// The --kits route: a private catalogue with authoring fields that must stay behind and a node prefix that is renamed.
export async function privateKitPrint() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'house-print-kit-'));
  try {
    const nodes = [
      { name: '5_town_machiya', parts: [{ geometry: box(0, -1.5, 0, 6, 5, 9) }, { geometry: box(0, 3.5, 0, 7.2, 1.8, 10, true) }] },
      { name: 'cottage_koya.001', parts: [{ geometry: box(0, -1.5, 0, 5, 4, 4) }, { geometry: box(0, 2.5, 0, 6, 2.2, 5, true) }] },
      { name: 'k14_storehouse_kura', parts: [{ geometry: box(0, -1.5, 0, 5, 6, 5) }, { geometry: box(0, 4.5, 0, 5.8, 1.6, 5.8, true) }] },
    ];
    const tri = n => n.parts.reduce((s, p) => s + p.geometry.positions.length / 9, 0);
    const catalog = { schema: 'private', source: '/private/authoring/path', kinds: [
      { node: '5_town_machiya', house_type: 'machiya', bbox_min: [-3.6, -5, -1.5], bbox_max: [3.6, 5, 5.3], triangles: tri(nodes[0]), wall: { key: 'siding', note: 'a' }, roof: { key: 'planks', file: 'x.blend' }, author: 'n' },
      { node: 'cottage_koya', house_type: 'koya', bbox_min: [-3, -2.5, -1.5], bbox_max: [3, 2.5, 4.7], triangles: tri(nodes[1]), roof: { key: 'reed' } },
      { node: 'k14_storehouse_kura', house_type: 'kura', bbox_min: [-2.9, -2.9, -1.5], bbox_max: [2.9, 2.9, 6.1], triangles: tri(nodes[2]), wall: { key: 'plaster' } },
    ] };
    await fs.writeFile(path.join(dir, 'houses.json'), JSON.stringify(catalog));
    await fs.writeFile(path.join(dir, 'houses_kit.glb'), makeGlb(nodes));
    const kit = await loadMapHouseKit(dir, ['koya', 'kura', 'machiya', 'koya'], { kura: 'planks' });
    return { kit: glbPrint(kit.houseGlb), kinds: digest(kit.kinds) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

// ---- Runtime: house geometry for kinds without roof.form ----
function kitSurfaces(houseGlb, node) {
  const doc = parseGlb(houseGlb), n = doc.json.nodes.find(x => x.name === node);
  return doc.json.meshes[n.mesh].primitives.map(p => ({ positions: readAccessor(doc, p.attributes.POSITION).array }));
}
export async function buildPrints() {
  const prints = {}, kit = await loadMapHouseKit(undefined, HOUSE_TYPES, { koya: 'thatch', banya: 'reed', machiya: 'planks' });
  for (const kind of kit.kinds) {
    const surfaces = kitSurfaces(kit.houseGlb, kind.node), positions = surfaces.flatMap(s => Array.from(s.positions));
    const frame = houseFrame(kind, positions, 1, surfaces);
    prints[kind.house_type] = {
      frame: digest(frame),
      far: digest(houseFarShape(positions, houseBodyBounds(positions), kind.node, surfaces)),
      build: [0, 1].map(v => digest(buildHouse(frame, v))),
    };
  }
  for (const family of ['townhouse', 'cottage', 'storehouse', 'mansion', 'boathouse']) {
    const frame = syntheticHouse(family);
    prints['synthetic-' + family] = { frame: digest(frame), build: [0, 1].map(v => digest(buildHouse(frame, v))) };
  }
  return prints;
}

// ---- Runtime: house shaders and uniforms ----
const LIB = m => (m.isMeshDepthMaterial ? 'depth' : m.isMeshDistanceMaterial ? 'distanceRGBA' : m.isMeshBasicMaterial ? 'basic' : 'standard');
export function shaderPrint(material) {
  const lib = THREE.ShaderLib[LIB(material)], shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  material.onBeforeCompile(shader);
  return { code: digest(shader.vertexShader + '\n@@\n' + shader.fragmentShader), uniforms: digest(shader.uniforms),
    key: material.customProgramCacheKey(), defines: digest(material.defines ?? {}) };
}
// The look of the six maps as on main, a look with its plain defaults and no look at all.
export const LOOKS = Object.freeze({ none: null, map: Object.freeze({ roofs: true, vary: 1.6 }), plain: Object.freeze({ roofs: false, vary: 1 }) });
const LOOK_KINDS = Object.freeze({
  thatch: { roof: { key: 'thatch' }, wall: { key: 'plaster' } }, planks: { roof: { key: 'planks' }, wall: { key: 'siding' } },
  reed: { roof: { key: 'reed' }, wall: { key: 'brown_planks' } }, bare: {},
});
const FRAMES = Object.freeze({
  thatch: { floor: 0.3, wallHeight: 2.7, eave: 3, top: 5, roofThatch: true, roofKey: 'thatch', wallKey: 'plaster' },
  planks: { floor: 0.3, wallHeight: 2.9, eave: 3.2, top: 4.6, roofThatch: false, roofKey: 'planks', wallKey: 'siding' },
  reed: { floor: 0, wallHeight: 2.4, eave: 2.4, top: 3.6, roofThatch: false, roofKey: 'reed', wallKey: 'brown_planks' },
});
export async function materialPrints() {
  const { createHouseMaterial, createHouse2Material, createHouseTextures, house2DitherMaterial } = await loadHouseMaterials();
  const texture = await createHouseTextures({ parts: true }), base = new THREE.MeshStandardMaterial({ color: 0x6b5842 }), prints = {}, made = [];
  const keep = m => { made.push(m); return m; };
  try {
    for (const [lookName, look] of Object.entries(LOOKS)) {
      for (const parts of [true, false]) for (const quality of ['standard', 'light']) for (const [kindName, lookKind] of Object.entries(LOOK_KINDS)) {
        if (!look && kindName !== 'thatch') continue;
        const m = keep(createHouseMaterial(base, { texture, parts, quality, look, lookKind, kind: 3, eave: 2.6, top: 5.1, foundation: 0.4 }));
        prints[`near-${lookName}-${parts}-${quality}-${kindName}`] = shaderPrint(m);
      }
      if (look) {
        const v4 = a => new THREE.Vector4(...a), v3 = a => new THREE.Vector3(...a);
        const farLook = { count: 3, roofNew: [v4([0.2, 0.18, 0.12, 1]), v4([0.05, 0.05, 0.04, 2]), v4([0, 0, 0, -1])], roofOld: [v3([0.15, 0.14, 0.1]), v3([0.04, 0.04, 0.035]), v3([0, 0, 0])],
          wallNew: [v4([0.1, 0.08, 0.05, 1]), v4([0, 0, 0, 0]), v4([0.07, 0.05, 0.03, 1])], wallOld: [v3([0.07, 0.06, 0.04]), v3([0, 0, 0]), v3([0.05, 0.04, 0.03])] };
        prints[`far-${lookName}`] = shaderPrint(keep(createHouseMaterial(base, { texture, parts: true, look, farLook })));
      }
      for (const [frameName, frame] of Object.entries(FRAMES)) {
        prints[`house2-${lookName}-${frameName}`] = shaderPrint(keep(createHouse2Material(base, { texture, constants: HOUSE2, frame, look })));
        prints[`house2-dither-${lookName}-${frameName}`] = shaderPrint(keep(house2DitherMaterial(createHouse2Material(base, { texture, constants: HOUSE2, frame, look }), true, null)));
        const fine = { pixels: { value: 900 }, constants: { pixels: 1.5, fade: 10 } };
        prints[`house2-fine-${lookName}-${frameName}`] = shaderPrint(keep(house2DitherMaterial(createHouse2Material(base, { texture, constants: HOUSE2, frame, look }), true, fine)));
      }
    }
    prints['dither-depth'] = shaderPrint(keep(house2DitherMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }))));
    prints['dither-distance'] = shaderPrint(keep(house2DitherMaterial(new THREE.MeshDistanceMaterial())));
  } finally {
    for (const m of made) m.dispose();
    texture.dispose(); base.dispose();
  }
  return prints;
}

// The whole house view on a small kit, near and far: every material in the scene and the far and detail geometry.
function viewKit() {
  const body = (w, d, h) => box(0, -1.5, 0, w, h + 1.5, d), roof = (w, d, h, r) => box(0, h, 0, w + 1.2, r, d + 1.2, true);
  const nodes = [
    { name: 'map_machiya', parts: [{ geometry: body(5.4, 12, 4.5) }, { geometry: roof(5.4, 12, 4.5, 2.5) }] },
    { name: 'map_cottage_koya', parts: [{ geometry: body(3.8, 4.2, 3) }, { geometry: roof(3.8, 4.2, 3, 2) }] },
    { name: 'map_boathouse_banya', parts: [{ geometry: body(3.8, 8.6, 2.8) }, { geometry: roof(3.8, 8.6, 2.8, 1.8) }] },
  ];
  const glb = makeGlb(nodes), kinds = new Map();
  const keys = [[{ key: 'planks' }, { key: 'siding' }], [{ key: 'thatch' }, { key: 'plaster' }], [{ key: 'reed' }, { key: 'brown_planks' }]];
  nodes.forEach((n, i) => {
    const p = n.parts.flatMap(x => x.geometry.positions), xs = p.filter((_, j) => j % 3 === 0), ys = p.filter((_, j) => j % 3 === 1), zs = p.filter((_, j) => j % 3 === 2);
    kinds.set(i, { index: i, node: n.name, bbox_min: [Math.min(...xs), -Math.max(...zs), Math.min(...ys)], bbox_max: [Math.max(...xs), -Math.min(...zs), Math.max(...ys)],
      triangles: p.length / 9, roof: keys[i][0], wall: keys[i][1] });
  });
  const instances = [];
  for (let i = 0; i < 9; i++) instances.push({ id: i, kind: i % 3, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (i % 3) * 24 - 24, 0, Math.floor(i / 3) * 30 - 30, 1] });
  const count_by_kind = {};
  for (const k of kinds.values()) count_by_kind[k.node] = 3;
  return { kit: glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), catalog: { count_by_kind }, kinds, instances };
}
export async function viewPrints() {
  const { buildKamakuraHouses } = await loadHouseView(), prints = {};
  for (const [name, meta, search] of [['map', { house_look: { roofs: true, vary: 1.6 } }, ''], ['none', {}, ''], ['off', { house_look: { roofs: true, vary: 1.6 } }, '?houselook=0'],
    ['policy', { house_look: { roofs: true, vary: 1.6 }, house_policy: { full_m: 160, swap_m: 220, cap: 60 } }, '']]) {
    const scene = new THREE.Scene(), view = await buildKamakuraHouses(viewKit(), { heightAt: (x, z) => 2 + x * 0.01 - z * 0.005, meta }, scene, { search });
    try {
      const far = { x: -1800, y: 300, z: 0 }, near = { x: 2, y: 2, z: 8 };
      view.update(far); scene.onAfterRender();
      for (let i = 0; i < 200 && !scene.getObjectByName('house-far')?.geometry.boundingSphere; i++) view.update(far);
      for (let i = 0; i < 400; i++) view.update(near);
      const materials = [], geometry = [];
      scene.traverse(o => {
        for (const m of [o.material, o.customDepthMaterial, o.customDistanceMaterial].flat()) if (m && !materials.some(x => x.m === m)) materials.push({ m, mesh: o.name });
        if (o.name === 'house-far' || o.name === 'house2-instances') {
          const g = o.geometry, attrs = {};
          for (const key of Object.keys(g.attributes).sort()) if (!g.attributes[key].isInstancedBufferAttribute) attrs[key] = g.attributes[key].array;
          geometry.push(o.name + ':' + digest(attrs));
        }
      });
      prints[name] = {
        materials: materials.map(({ m, mesh }) => { const p = shaderPrint(m); return `${mesh}|${p.key}|${p.code}|${p.uniforms}|${p.defines}`; }).sort(),
        geometry: geometry.sort(),
        boxes: digest(view.boxes),
      };
    } finally { view.dispose(); }
  }
  return prints;
}

export async function allPrints() {
  const maps = {};
  for (const id of SHIPPED_MAPS) maps[id] = await worldHousePrints(await shippedBlueprint(id));
  return { maps, small: await smallWorldPrints(), substitutes: await substituteKitPrints(), private: await privateKitPrint(),
    build: await buildPrints(), materials: await materialPrints(), view: await viewPrints() };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await allPrints(), null, 1));
}
