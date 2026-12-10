// Fingerprints of what the foliage look (kamakura-veg-look.js) hands to the GPU for near trees, far boards and stands (W2c-33h):
// shader text after onBeforeCompile, uniform names and values, and program cache keys, for every tree set and stand material.
// Imports only modules main already had: copied into a checkout of main, this file recorded the values
// tests/kamakura-veg-light.test.mjs compares with (node <script> that prints vegLightPrint for the same cases).
import { THREE, load } from './tree-modules.mjs';
import { wind, stubRenderer } from './tree-field.mjs';
import { digest, uniformList, compile } from './kamakura-water-fingerprint.mjs';
import { TREES } from '../../dist/valley/config.js';
import { formVariants } from '../../dist/valley/kamakura-tree-forms.js';

const sunDir = new THREE.Vector3(0.4, 0.7, 0.5).normalize();
const NAMES = ['cedar', 'zelkova', 'pine', 'maple'];
export function vegFamilies(look) {
  const variants = look?.forms ? formVariants(TREES.variants) : TREES.variants, families = [];
  NAMES.forEach((name, species) => { for (let shape = 0; shape < variants[name]; shape++) families.push(`${species}/${shape}`); });
  return families;
}
function materialPrint(material, lib = 'lambert') {
  const shader = compile(material, lib);
  return { key: material.customProgramCacheKey(), shader: digest(shader.vertexShader + '\n@@\n' + shader.fragmentShader),
    uniforms: digest(uniformList(shader.uniforms)) };
}
function meshPrint(mesh) {
  return { material: materialPrint(mesh.material), depth: mesh.customDepthMaterial ? materialPrint(mesh.customDepthMaterial, 'depth') : null };
}
// The look object as the world passes it (null on the full Kamakura world, the return and prologue worlds).
export async function vegPrint({ look = null, search = '', quality = 'standard' } = {}) {
  const { buildKamakuraVeg } = await load('kamakura-veg-view.js');
  // The adult families with their far boards (baked through a stub renderer); shrubs have no boards (two levels only).
  const out = {};
  for (const [families, renderer] of [[vegFamilies(look), stubRenderer()], [['5/0'], null]]) {
    const view = buildKamakuraVeg({ active: [], grid: new Map() }, { wind, sunDir, quality, search, renderer, families, ...(look ? { look } : {}) });
    try {
      for (const [key, set] of [...view.sets].sort(([a], [b]) => a.localeCompare(b))) {
        out[`${key}/leaf`] = meshPrint(set.leaf);
        if (set.wood) out[`${key}/wood`] = meshPrint(set.wood);
      }
    } finally { view.dispose(); }
  }
  return digest(out);
}
export function standPrepared(look) {
  const items = [0, 1, 2].flatMap(tier => [0, 1, 2].map(species => ({ id: tier * 3 + species, tier, species, x: tier * 300 + species * 20, y: 0, z: 0,
    height: 20, crown: 6, color: [.1, .2, .1], expandable: true, sourceSpecies: [2, 0, 1][species], tint: 0 })));
  const distant = new Map();
  for (const item of items) { const key = `${item.tier}/0,0`; if (!distant.has(key)) distant.set(key, []); distant.get(key).push(item); }
  return { policy: { hide: [[0, 0], [100, 180], [500, 800]], ranges: [3000, 5000, 8000] }, distant, grid: new Map(), ...(look ? { look } : {}) };
}
export async function standPrint({ look = null, search = '', quality = 'standard' } = {}) {
  const { buildKamakuraStands } = await load('kamakura-stand-view.js');
  const view = buildKamakuraStands(standPrepared(look), { wind, sunDir, quality, search, ...(look ? { look } : {}) });
  try {
    const seen = new Set(), out = [];
    for (const entry of view.distant) for (const material of [entry.mesh.material, entry.nearMaterial, entry.farMaterial]) {
      if (!material || seen.has(material)) continue; seen.add(material); out.push([entry.mesh.name, materialPrint(material)]);
    }
    return digest(out);
  } finally { view.dispose(); }
}
export const LOOKS = Object.freeze({ none: null, forms: Object.freeze({ forms: true, spread: 0.7 }), spread: Object.freeze({ forms: false, spread: 0.5 }) });
export const SEARCHES = Object.freeze(['', '?veg6=0', '?stands2=0&canopy=0']);
// extra: flags added to every address, keyed as without them (main ignores flags it does not know). W2c-39b compares main
// with '&vfold=0&vcov=0&vgap=0': the band fold, the quarter coverage and the closed rim gaps off.
export const withFlags = (search, extra) => !extra ? search : search ? `${search}${extra}` : `?${extra.replace(/^&/, '')}`;
export async function vegLightPrint(extra = '') {
  const out = {};
  for (const [name, look] of Object.entries(LOOKS)) for (const quality of ['standard', 'light']) for (const search of SEARCHES) {
    const id = `${name}/${quality}/${search || 'default'}`, address = withFlags(search, extra);
    out[`veg:${id}`] = await vegPrint({ look, search: address, quality });
    out[`stand:${id}`] = await standPrint({ look, search: address, quality });
  }
  return out;
}
