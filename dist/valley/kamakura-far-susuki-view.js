// WW31.3. Only Kotesashi uses the sand class exclusively for the eleven STRAW patches.
// Read their final outlines (including the road cutouts) without replaying the map generator.
import * as THREE from '../vendor/three.module.min.js';
import { cellRand } from './scatter.js';
import { fbm, smooth } from './terrain-height.js';
import { FIELDS } from './kamakura-fields.js';
import { GUST, gustNoise } from './kamakura-gust.js';

// Overlook tuning. Lengths in metres, colours in sRGB from root to tip.
// W2c-46 tuning, judged on the overlook: whole streaks come and go by the distance to their middle (fade..far), so the
// overlook shows the three nearest (146 to 293 m) whole and none of the fourth (its middle 303 m out). At 400 m four
// streaks and a sliver of a fifth lay across the plain; the far ones were thin lines, the form critics had read as
// stripes (W2c-42). A cut by each stalk's own distance kept the near end of the fourth beside the third.
// Wider, half-plume, paler ribbons: the near streak lies partly in a cloud shadow at the overlook's time, and with
// the first colours its top stood only 36 luma over the grass round it (at least 40 wanted); 74 with these. Since the
// knolls stay bare (see knollTops) its sunlit west end, before the first two knolls, is gone: about 54 now.
// A narrower feather (5 to 3 m) widens each band; density 3.5 to 3 keeps the stalks inside the draw budget.
export const FAR_SUSUKI = Object.freeze({
  seed: 4607, density: 3, sparse: .14,   // stalks/m² before thinning, fraction kept between tufts
  inset: 0, edge: 3, patch: 8,           // trim each side, soften inward, size of tufts
  clearance: 5, tile: 140, link: 8,      // space around troops, north-south length of one batch, gap (a road) inside one streak
  minHeight: 2.1, maxHeight: 3, stem: .07, width: .34, plume: .5, // plume fraction of height
  root: 0x788347, neck: 0xcdb67a, head: 0xf4e2b4, tip: 0xfffcf2,
  lean: .52, swayDeg: 35,                // downwind tip offset and maximum gust angle
  near: FIELDS.radius, full: 90, fade: 280, far: 295, // near..full per stalk; fade..far per streak (its middle)
  stagger: .4,                           // fraction of each transition used to offset individual stalks (0..1 exclusive of 1)
  knollBend: .05, knollStep: 6, knollKeep: 20, // a knoll top curves down faster than this (1/m, over the step); stalks keep this far from it
});
const A = FAR_SUSUKI;
const SAND = 0;

// Knolls stay bare. With plumes over the shaded east face of the third knoll and the east foot of the first, two of
// three critics counted one knoll where the plain has three near ones, the rest "bands of rolling ground" (W2c-46).
// Over 6 m the ground on a knoll top curves down .057 to .103 per metre; on the broad swells, and on every sand cell
// farther than 1.3 radii from a knoll, .030 at most. So the curvature finds the knolls without the map's list. The
// part past the threshold reaches about 0.4 of a knoll's radius: A.knollKeep from it clears the knoll and its foot
// (the nearest stalk stands 1.08 radii out). Only the ground near the sand cells is searched, every 2 cells.
function knollTops(surface, grid, terrain) {
  const { width, height, cell_m: cell } = grid;
  let i0 = width, i1 = -1, j0 = height, j1 = -1;
  for (let k = surface.indexOf(SAND); k >= 0; k = surface.indexOf(SAND, k + 1)) {
    const i = k % width, j = (k - i) / width;
    i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
  }
  const tops = [], s = A.knollStep, pad = A.knollKeep + A.inset + A.edge + cell;
  if (i1 < 0) return tops;
  for (let x = (i0 - (width - 1) / 2) * cell - pad; x <= (i1 - (width - 1) / 2) * cell + pad; x += 2 * cell) {
    for (let z = (j0 - (height - 1) / 2) * cell - pad; z <= (j1 - (height - 1) / 2) * cell + pad; z += 2 * cell) {
      const bend = terrain.heightAt(x + s, z) + terrain.heightAt(x - s, z) + terrain.heightAt(x, z + s) +
        terrain.heightAt(x, z - s) - 4 * terrain.heightAt(x, z);
      if (bend < -A.knollBend * s * s) tops.push(x, z);
    }
  }
  return tops;
}

// Streaks as the grid has them: sand cells joined across gaps up to A.link (a road cuts some streaks in two).
// Returns each sand cell's streak middle (x, z), the point whose distance fades the whole streak in and out.
function streakMiddles(surface, grid) {
  const { width, height, cell_m: cell } = grid;
  const label = new Int32Array(surface.length).fill(-1), middles = [], r = Math.floor(A.link / cell);
  for (let k = surface.indexOf(SAND); k >= 0; k = surface.indexOf(SAND, k + 1)) {
    if (label[k] >= 0) continue;
    const id = middles.length, stack = [k];
    let n = 0, sx = 0, sz = 0;
    label[k] = id;
    while (stack.length) {
      const q = stack.pop(), i = q % width, j = Math.floor(q / width);
      n++; sx += (i - (width - 1) / 2) * cell; sz += (j - (height - 1) / 2) * cell;
      for (let v = Math.max(0, j - r); v <= Math.min(height - 1, j + r); v++) {
        for (let u = Math.max(0, i - r); u <= Math.min(width - 1, i + r); u++) {
          const o = v * width + u;
          if (surface[o] === SAND && label[o] < 0 && (u - i) ** 2 + (v - j) ** 2 <= r * r) { label[o] = id; stack.push(o); }
        }
      }
    }
    middles.push([sx / n, sz / n]);
  }
  return k => middles[label[k]];
}

// A short search from each sand cell suffices: cells deeper than the feather are at full strength.
// The third streak crosses a line of archers on a knoll. Leave their silhouettes clear too.
function cover(surface, grid, i, j, x, z, troops, tops) {
  const { width, height, cell_m: cell } = grid;
  const reach = A.inset + A.edge, n = Math.ceil(reach / cell);
  let depth = reach;
  for (let v = j - n; v <= j + n; v++) for (let u = i - n; u <= i + n; u++) {
    if (u >= 0 && u < width && v >= 0 && v < height && surface[v * width + u] === SAND) continue;
    depth = Math.min(depth, (Math.hypot(u - i, v - j) - .5) * cell);
  }
  // Use the nearest point in the cell: the random offset can put a stalk closer than its centre.
  for (const p of troops) {
    const dx = Math.max(0, Math.abs(x - p.x) - cell / 2);
    const dz = Math.max(0, Math.abs(z + p.y) - cell / 2);
    if (dx < reach + A.clearance && dz < reach + A.clearance) {
      depth = Math.min(depth, Math.hypot(dx, dz) - A.clearance);
    }
  }
  for (let t = 0; t < tops.length; t += 2) {
    const dx = Math.max(0, Math.abs(x - tops[t]) - cell / 2), dz = Math.max(0, Math.abs(z - tops[t + 1]) - cell / 2);
    if (dx < reach + A.knollKeep && dz < reach + A.knollKeep) depth = Math.min(depth, Math.hypot(dx, dz) - A.knollKeep);
  }
  return smooth(A.inset, reach, depth);
}

function scatter({ meta, surface }, terrain) {
  const { width, height, cell_m: cell } = meta.grid;
  const tiles = new Map(), troops = [...(meta.soldiers ?? []), ...(meta.horses?.standing ?? [])];
  const middleOf = streakMiddles(surface, meta.grid), tops = knollTops(surface, meta.grid, terrain);
  for (let k = surface.indexOf(SAND); k >= 0; k = surface.indexOf(SAND, k + 1)) {
    const i = k % width, j = Math.floor(k / width);
    const cx = (i - (width - 1) / 2) * cell, cz = (j - (height - 1) / 2) * cell;
    const edge = cover(surface, meta.grid, i, j, cx, cz, troops, tops);
    if (!edge) continue;
    const middle = middleOf(k);
    const rand = cellRand(A.seed, i, j), count = Math.floor(A.density * cell * cell + rand());
    for (let b = 0; b < count; b++) {
      const x = cx + (rand() - .5) * cell, z = cz + (rand() - .5) * cell;
      const tuft = smooth(-.42, .42, fbm(x / A.patch, z / A.patch, A.seed, 2));
      const size = rand(), breadth = rand(), shade = rand(), stagger = rand();
      if (rand() >= edge * (A.sparse + (1 - A.sparse) * tuft)) continue;
      // The plain runs north-south. Keep each broad sweep across it in a single draw.
      const key = Math.floor(z / A.tile);
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, tile = { roots: [], looks: [], middles: [] });
      const h = A.minHeight + (A.maxHeight - A.minHeight) * (.75 * size + .25 * tuft);
      tile.roots.push(x, terrain.heightAt(x, z), z, h);
      tile.middles.push(middle[0], middle[1]);
      // The noise term of gustPhase is stationary. Sample it once per stalk.
      const noise = gustNoise(x * GUST.noiseScale, z * GUST.noiseScale) * GUST.noiseAmount;
      tile.looks.push(.75 + .5 * breadth, .76 + .32 * shade + .08 * tuft, stagger, noise);
    }
  }
  return tiles;
}

// One indexed ribbon per stalk. Its narrow stem, wider shoulder and pointed tip share vertices.
function geometry({ roots, looks, middles }) {
  const g = new THREE.InstancedBufferGeometry();
  const neck = 1 - A.plume, shoulder = neck + .4 * A.plume;
  const s = A.stem / 2, w = A.width / 2;
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    -s, 0, 0, s, 0, 0, -s * .6, neck, 0, s * .6, neck, 0,
    -w, shoulder, 0, w, shoulder, 0, 0, 1, 0,
  ], 3));
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  const colors = [A.root, A.root, A.neck, A.neck, A.head, A.head, A.tip];
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors.flatMap(c => new THREE.Color(c).toArray()), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(colors.flatMap(() => [0, 1, 0]), 3));
  const root = new THREE.InstancedBufferAttribute(new Float32Array(roots), 4);
  g.setAttribute('aRoot', root);
  g.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(looks), 4));
  const middle = new THREE.InstancedBufferAttribute(new Float32Array(middles), 2);
  g.setAttribute('aMiddle', middle);
  g.instanceCount = root.count;
  // Three's frustum test needs world-space bounds for the shader-positioned instances, including wind.
  g.boundingBox = new THREE.Box3().setFromBufferAttribute(root);
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
  g.boundingSphere.radius += A.maxHeight + 1.25 * (A.lean + w);
  // The streak middles at their stalks' heights: the far fade measures to these, so the batch culls on them too.
  const middles3 = g.userData.middles = new THREE.Box3(), point = new THREE.Vector3();
  for (let i = 0; i < middle.count; i++) middles3.expandByPoint(point.set(middle.getX(i), root.getY(i), middle.getY(i)));
  return g;
}

function glslFloat(value, digits) {
  const literal = digits === undefined ? String(value) : value.toFixed(digits);
  return /[.eE]/.test(literal) ? literal : literal + '.0';
}

function material(uniforms) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.customProgramCacheKey = () => 'kamakura-far-susuki';
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aRoot;
      attribute vec4 aLook;
      attribute vec2 aMiddle;
      uniform vec3 uFieldViewer;
      uniform vec2 uFieldDir;
      uniform float uFieldTime, uFieldWind, uFieldMotion, uFieldRadius;
    `).replace('#include <begin_vertex>', `
      // Match the near cards' horizontal radius. Stagger the handoff by stalk, with no alpha blending.
      // Far out, a whole streak leaves together: the distance is to its middle, so no streak is cut across.
      float enter = (distance(aRoot.xz, uFieldViewer.xz) - uFieldRadius) / ${glslFloat(A.full - A.near, 2)};
      float leave = (${glslFloat(A.far, 2)} - distance(vec3(aMiddle.x, aRoot.y, aMiddle.y), uFieldViewer)) / ${glslFloat(A.far - A.fade, 2)};
      float growth = smoothstep(0.0, ${glslFloat(1 - A.stagger, 3)}, min(enter, leave) - ${glslFloat(A.stagger, 3)} * aLook.z);
      vec3 transformed = aRoot.xyz;
      if (growth > 0.0) {
        float phase = dot(aRoot.xz, uFieldDir) * ${glslFloat(GUST.wave)} - uFieldTime * ${glslFloat(GUST.speed)};
        float band = smoothstep(${glslFloat(GUST.lo)}, ${glslFloat(GUST.hi)}, sin(phase + aLook.w));
        float angle = ${glslFloat(A.swayDeg * Math.PI / 180, 8)} * uFieldMotion * clamp(uFieldWind, 0.0, 1.5) / 1.5
                    * (0.12 + 0.08 * sin(phase) + 0.80 * band) * position.y;
        // Thin the plume faster than it shortens so the transition keeps a tall, rooted silhouette.
        float h = aRoot.w * position.y * sqrt(growth);
        vec2 rightXZ = vec2(viewMatrix[0].x, viewMatrix[2].x);
        // Like the droop drawn into kzFieldCard, lean shapes the plume even in still air. Only angle is wind-driven.
        float lean = ${glslFloat(A.lean, 3)} * aLook.x * position.y * position.y * growth;
        transformed.xz += uFieldDir * (sin(angle) * h + lean) + rightXZ * position.x * aLook.x * growth;
        transformed.y += h * cos(angle);
        vColor.rgb *= aLook.y;
      }
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  return m;
}

export function createFarSusuki({ scene, data, terrain, search }, uniforms) {
  if (data?.meta?.world !== 'kotesashi' || new URLSearchParams(search).get('farsusuki') === '0') return null;
  const { width, height, cell_m: cell } = data.meta.grid ?? {};
  // Kotesashi uses 2 m cells. A 0.5 m floor bounds cover to six cells and streak linking to sixteen each way.
  if (!Number.isInteger(width) || width < 2 || !Number.isInteger(height) || height < 2 ||
      !Number.isFinite(cell) || cell < .5 || !data.meta.surface || !(data.surface instanceof Uint8Array) ||
      data.surface.length !== width * height || !data.surface.includes(SAND)) return null;
  const tiles = scatter(data, terrain);
  if (!tiles.size) return null;
  const group = new THREE.Group(), shared = material(uniforms);
  group.name = 'kamakura-far-susuki';
  group.visible = false;
  for (const tile of tiles.values()) group.add(new THREE.Mesh(geometry(tile), shared));
  scene.add(group);
  return {
    update() {
      group.visible = true;
      const p = uniforms.uFieldViewer.value, radius = uniforms.uFieldRadius.value;
      for (const mesh of group.children) {
        const { boundingBox: box, userData: { middles } } = mesh.geometry;
        const dx = Math.max(p.x - box.min.x, box.max.x - p.x), dz = Math.max(p.z - box.min.z, box.max.z - p.z);
        mesh.visible = dx * dx + dz * dz > radius * radius && middles.distanceToPoint(p) < A.far;
      }
    },
    hide() { group.visible = false; },
    inspect(camera) {
      let draws = 0, triangles = 0;
      if (group.visible) {
        const frustum = camera?.isCamera && new THREE.Frustum().setFromProjectionMatrix(
          new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        for (const mesh of group.children) {
          if (!mesh.visible || (frustum && !frustum.intersectsObject(mesh))) continue;
          draws++;
          triangles += mesh.geometry.instanceCount * mesh.geometry.index.count / 3;
        }
      }
      return { draws, triangles };
    },
    dispose() {
      group.removeFromParent();
      for (const mesh of group.children) mesh.geometry.dispose();
      shared.dispose();
    },
  };
}
