// Kamakura-only warped tree geometry cache. Shared valley templates are never mutated.
import { TREES } from './config.js';
import { treeGeometry } from './tree-geometry.js';
import { formOf, warpArray, warpPoint } from './kamakura-tree-forms.js';

const cache = new Map();
const STEP = 1e-3;

// Carries each shading normal through the warp with the cofactor of the warp's local Jacobian (taken by finite differences
// at the unwarped point), so a widened or leaning crown and trunk shade like their new shape. The cofactor is the inverse
// transpose times the determinant: where the crown lumps fold the shell over (the determinant turns negative), it keeps
// the normal on the side the warped triangle faces. The leaf normals are designed crown normals, not face normals, so
// they are transported rather than recomputed from faces.
export function warpNormals(form, species, positions, normals) {
  const p = [0, 0, 0], w0 = [0, 0, 0], wx = [0, 0, 0], wy = [0, 0, 0], wz = [0, 0, 0];
  for (let i = 0; i < normals.length; i += 3) {
    p[0] = positions[i]; p[1] = positions[i + 1]; p[2] = positions[i + 2];
    warpPoint(form, species, p, w0);
    p[0] += STEP; warpPoint(form, species, p, wx); p[0] -= STEP;
    p[1] += STEP; warpPoint(form, species, p, wy); p[1] -= STEP;
    p[2] += STEP; warpPoint(form, species, p, wz);
    const a = [wx[0] - w0[0], wx[1] - w0[1], wx[2] - w0[2]];
    const b = [wy[0] - w0[0], wy[1] - w0[1], wy[2] - w0[2]];
    const c = [wz[0] - w0[0], wz[1] - w0[1], wz[2] - w0[2]];
    const bc = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]];
    const ca = [c[1] * a[2] - c[2] * a[1], c[2] * a[0] - c[0] * a[2], c[0] * a[1] - c[1] * a[0]];
    const ab = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const nx = normals[i], ny = normals[i + 1], nz = normals[i + 2];
    const mx = nx * bc[0] + ny * ca[0] + nz * ab[0];
    const my = nx * bc[1] + ny * ca[1] + nz * ab[1];
    const mz = nx * bc[2] + ny * ca[2] + nz * ab[2];
    const length = Math.hypot(mx, my, mz);
    if (!(length > 1e-12)) continue;
    normals[i] = mx / length; normals[i + 1] = my / length; normals[i + 2] = mz / length;
  }
}

function warpGeometry(source, form, species) {
  const g = source.clone();
  if (g.attributes.normal) {
    warpNormals(form, species, source.attributes.position.array, g.attributes.normal.array);
    g.attributes.normal.needsUpdate = true;
  }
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
