// Fingerprints of what the river water, the paddy water and the rock-wake layer hand to the GPU (W2c-33f): shader text
// after onBeforeCompile, uniform names and values, geometry attributes, program cache keys and mesh counts. Imports only
// modules main already had: copied into a checkout of main, this file recorded the values tests/kamakura-water-look.test.mjs
// compares with (node <script> that prints waterPrint / paddyPrint / riverlifePrint for the same cases).
import { createHash } from 'node:crypto';
import { THREE, load } from './tree-modules.mjs';
import { prepareRivers } from '../../dist/valley/kamakura-rivers.js';
import { createKamakuraPaddyWater } from '../../dist/valley/kamakura-paddy-water-view.js';
import { createKamakuraRiverlife } from '../../dist/valley/kamakura-riverlife-view.js';
import { paddyOrigin } from '../../dist/valley/kamakura-paddy-water.js';
import { buildColliders } from '../../dist/valley/collision.js';

// Numbers are rounded to 9 digits before hashing: the last bits of Math.pow and the like differ between Node 22 and 24.
const round = (k, x) => typeof x === 'number' ? Number(x.toPrecision(9)) : x;
export const digest = v => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v, round)).digest('hex').slice(0, 16);
const valueOf = v => v === null || v === undefined ? null
  : typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' ? v
  : v.isTexture ? 'texture'
  : v.isColor ? ['color', v.r, v.g, v.b]
  : v.isVector2 || v.isVector3 || v.isVector4 || v.isMatrix3 || v.isMatrix4 ? v.toArray()
  : Array.isArray(v) ? v.map(valueOf) : String(v);
export const uniformList = uniforms => Object.entries(uniforms).map(([name, u]) => [name, valueOf(u?.value)]);
export const attributeList = g => [...Object.entries(g.attributes).map(([name, a]) => [name, a.itemSize, a.count, digest(Array.from(a.array))]),
  ['index', g.index ? digest(Array.from(g.index.array)) : null], ['instances', g.instanceCount ?? null]];
export function compile(material, lib) {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: THREE.ShaderLib[lib].fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
}
const shaderPrint = sh => digest(sh.vertexShader + '\n@@\n' + sh.fragmentShader);

// A 600 m river that bends and falls 8 in 100 (two chunks), on a tilted plane.
export function waterRiver() {
  const xy = Array.from({ length: 61 }, (_, i) => [i * 10, 30 * Math.sin(i / 7)]);
  return { id: 'w', name: null, enters_sea: false, xy_m: xy, width_m: xy.map((_, i) => 3 + i * .05), depth_m: xy.map(() => .6),
    bed_m: xy.map((_, i) => 9 - i * .8), water_elev_m: xy.map((_, i) => 9.6 - i * .8) };
}
export const waterTerrain = meta => ({ meta, vscale: 1, heightAt: (x, z) => 9 - x * .08 + Math.abs(z) * .01 });
export async function waterView({ meta = {}, search = '', quality = 'standard', disc } = {}) {
  const { buildKamakuraWater } = await load('kamakura-water-view.js');
  return buildKamakuraWater(prepareRivers({ rivers: [waterRiver()] }, 1, quality),
    { sunDir: new THREE.Vector3(.5, .3, .8).normalize(), terrain: waterTerrain(meta), search, quality, ...(disc ? { disc } : {}) });
}
export async function waterPrint(options = {}) {
  const view = await waterView(options), shader = compile(view.material, 'standard');
  const out = { meshes: view.group.children.length, key: view.material.customProgramCacheKey(), shader: shaderPrint(shader),
    uniformNames: Object.keys(shader.uniforms), uniforms: digest(uniformList(shader.uniforms)),
    attributes: digest(view.group.children.map(m => attributeList(m.geometry))) };
  view.dispose();
  return out;
}

// A 6 by 4 cell paddy on a 16 by 16 grid of 4 m cells (the paddy test's layout).
export function paddyContext({ meta = {}, search = '', quality = 'standard' } = {}) {
  const width = 16, height = 16, cell = 4, surface = new Uint8Array(width * height).fill(2), heights = new Float32Array(width * height).fill(5);
  for (let j = 5; j <= 8; j++) for (let i = 5; i <= 10; i++) { surface[j * width + i] = 7; heights[j * width + i] = 4; }
  const [x0, z0] = paddyOrigin(width, height, cell);
  const terrain = { cell, bounds: { minX: x0, maxX: -x0, minZ: z0, maxZ: -z0 }, heightAt(x, z) {
    const i = Math.max(0, Math.min(width - 1, Math.round((x - x0) / cell))), j = Math.max(0, Math.min(height - 1, Math.round((z - z0) / cell)));
    return heights[j * width + i];
  } };
  return { scene: new THREE.Scene(), terrain, search, quality, sunDir: new THREE.Vector3(.5, .3, .8).normalize(),
    wind: { uTime: { value: 0 }, uWind: { value: 1 }, uWindDir: { value: new THREE.Vector2(1, 0) } },
    data: { meta: { grid: { width, height, cell_m: cell }, surface: { file: 'surface_class_u8.bin', encoding: 'uint8' }, paddy: { water: true, rows_m: 0.35 }, ...meta }, surface } };
}
export function paddyLayer(options = {}) { return createKamakuraPaddyWater(paddyContext(options), { now: () => 0 }); }
export function paddyPrint(options = {}) {
  const layer = paddyLayer(options), ws = compile(layer.waterMesh.material, 'standard'), rs = compile(layer.seedlingMesh.material, 'lambert');
  const out = { meshes: layer.group.children.length, keys: [layer.waterMesh.material.customProgramCacheKey(), layer.seedlingMesh.material.customProgramCacheKey()],
    shaders: [shaderPrint(ws), shaderPrint(rs)], uniformNames: [Object.keys(ws.uniforms), Object.keys(rs.uniforms)],
    uniforms: digest([uniformList(ws.uniforms), uniformList(rs.uniforms)]),
    attributes: digest([attributeList(layer.waterMesh.geometry), attributeList(layer.seedlingMesh.geometry)]) };
  layer.dispose();
  return out;
}

// An 8 m river down a slope, crossed by a road (one bridge) and wide enough for rocks with foam cards (the riverlife test's).
export function riverlifeContext({ meta, search = '', quality = 'standard' } = {}) {
  const river = { id: 'analytic', enters_sea: true, xy_m: [[0, 500], [0, -500]], width_m: [8, 8], bed_m: [25, 1], water_elev_m: [26, 2] };
  const data = { roads: { road: { route_id: 'crossing', width_m: 4, xyz_m: [[-20, 0, 0], [20, 0, 0]] } }, rivers: { rivers: [river] }, ...(meta ? { meta } : {}) };
  const terrain = { vscale: 1, heightAt: (x, z) => 14 - z * .024 + Math.min(1, Math.max(0, (Math.abs(x) - 4) / 2)), bounds: { minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000 } };
  return { search, quality, data, terrain, scene: new THREE.Scene(), colliders: buildColliders({ bounds: terrain.bounds }), hero: { pos: { x: 0, y: 15, z: 0 } } };
}
export function riverlifePrint(options = {}) {
  const c = riverlifeContext(options), layer = createKamakuraRiverlife(c), group = c.scene.children[0];
  const meshes = group.children.map(m => {
    const lib = m.material.isMeshLambertMaterial ? 'lambert' : 'basic', sh = compile(m.material, lib);
    return [m.name, lib, m.material.customProgramCacheKey(), shaderPrint(sh), uniformList(sh.uniforms), m.material.color?.toArray() ?? null,
      m.material.opacity, m.material.transparent, m.material.toneMapped, attributeList(m.geometry)];
  });
  layer.dispose();
  return { meshes: meshes.length, names: meshes.map(m => m[0]), keys: meshes.map(m => m[2]), print: digest(meshes) };
}
