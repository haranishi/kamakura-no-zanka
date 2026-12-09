// Kamakura-only warped tree geometry cache. Shared valley templates are never mutated.
import { TREES } from './config.js';
import { treeGeometry } from './tree-geometry.js';
import { formOf, warpArray, warpPoint } from './kamakura-tree-forms.js';

const cache = new Map();

function warpGeometry(source, form, species) {
  const g = source.clone();
  warpArray(form, species, g.attributes.position.array, 3);
  g.attributes.position.needsUpdate = true;
  if (g.attributes.aPivot) {
    warpArray(form, species, g.attributes.aPivot.array, 4, (a, i) => a[i + 3] > 0.5);
    g.attributes.aPivot.needsUpdate = true;
  }
  g.userData = { ...source.userData };
  if (Array.isArray(source.userData?.parts)) {
    g.userData.parts = source.userData.parts.map(part => part.center
      ? { ...part, center: warpPoint(form, species, part.center, [0, 0, 0]) }
      : { ...part });
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function kamakuraTreeGeometry(species, level, shape = 0) {
  const { base, form } = formOf(species, shape, TREES.variants);
  if (!form) return treeGeometry(species, level, base);
  const key = `${species}/${level}/${shape}`;
  if (cache.has(key)) return cache.get(key);
  const source = treeGeometry(species, level, base);
  const result = {
    wood: warpGeometry(source.wood, form, species),
    leaf: warpGeometry(source.leaf, form, species),
    height: source.height,
    tris: { ...source.tris },
  };
  cache.set(key, result);
  return result;
}
