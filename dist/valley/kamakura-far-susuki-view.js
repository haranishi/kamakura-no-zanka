// WW31.3. Only Kotesashi uses the sand class exclusively for the eleven STRAW patches.
// Read their final outlines (including the road cutouts) without replaying the map generator.
import * as THREE from '../vendor/three.module.min.js';
import { cellRand } from './scatter.js';
import { fbm, smooth } from './terrain-height.js';
import { FIELDS } from './kamakura-fields.js';
import { GUST, gustNoise } from './kamakura-gust.js';

// Overlook tuning. Lengths in metres, colours in sRGB from root to tip.
export const FAR_SUSUKI = Object.freeze({
  seed: 4607, density: 3.5, sparse: .14, // stalks/m² before thinning, fraction kept between tufts
  inset: 0, edge: 5, patch: 8,         // trim each side, soften inward, size of tufts
  clearance: 5, tile: 140,             // space around troops, north-south length of one batch
  minHeight: 2, maxHeight: 2.9, stem: .07, width: .24, plume: .42, // plume fraction of height
  root: 0x788347, neck: 0xc4a45d, head: 0xf5da96, tip: 0xfff8df,
  lean: .52, swayDeg: 35,              // downwind tip offset and maximum gust angle
  near: FIELDS.radius, full: 90, fade: 340, far: 400,
  stagger: .4,                         // fraction of each transition used to offset individual stalks (0..1 exclusive of 1)
});
const A = FAR_SUSUKI;
const SAND = 0;

// A short search from each sand cell suffices: cells deeper than the feather are at full strength.
// The third streak crosses a line of archers on a knoll. Leave their silhouettes clear too.
function cover(surface, grid, i, j, x, z, troops) {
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
  return smooth(A.inset, reach, depth);
}

function scatter({ meta, surface }, terrain) {
  const { width, height, cell_m: cell } = meta.grid;
  const tiles = new Map(), troops = [...(meta.soldiers ?? []), ...(meta.horses?.standing ?? [])];
  for (let k = surface.indexOf(SAND); k >= 0; k = surface.indexOf(SAND, k + 1)) {
    const i = k % width, j = Math.floor(k / width);
    const cx = (i - (width - 1) / 2) * cell, cz = (j - (height - 1) / 2) * cell;
    const edge = cover(surface, meta.grid, i, j, cx, cz, troops);
    if (!edge) continue;
    const rand = cellRand(A.seed, i, j), count = Math.floor(A.density * cell * cell + rand());
    for (let b = 0; b < count; b++) {
      const x = cx + (rand() - .5) * cell, z = cz + (rand() - .5) * cell;
      const tuft = smooth(-.42, .42, fbm(x / A.patch, z / A.patch, A.seed, 2));
      const size = rand(), breadth = rand(), shade = rand(), stagger = rand();
      if (rand() >= edge * (A.sparse + (1 - A.sparse) * tuft)) continue;
      // The plain runs north-south. Keep each broad sweep across it in a single draw.
      const key = Math.floor(z / A.tile);
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, tile = { roots: [], looks: [] });
      const h = A.minHeight + (A.maxHeight - A.minHeight) * (.75 * size + .25 * tuft);
      tile.roots.push(x, terrain.heightAt(x, z), z, h);
      // The noise term of gustPhase is stationary. Sample it once per stalk.
      const noise = gustNoise(x * GUST.noiseScale, z * GUST.noiseScale) * GUST.noiseAmount;
      tile.looks.push(.75 + .5 * breadth, .76 + .32 * shade + .08 * tuft, stagger, noise);
    }
  }
  return tiles;
}

// One indexed ribbon per stalk. Its narrow stem, wider shoulder and pointed tip share vertices.
function geometry({ roots, looks }) {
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
  g.instanceCount = root.count;
  // Three's frustum test needs world-space bounds for the shader-positioned instances, including wind.
  g.boundingBox = new THREE.Box3().setFromBufferAttribute(root);
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
  g.boundingSphere.radius += A.maxHeight + 1.25 * (A.lean + w);
  return g;
}

function material(uniforms) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.customProgramCacheKey = () => 'kamakura-far-susuki';
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aRoot;
      attribute vec4 aLook;
      uniform vec3 uFieldViewer;
      uniform vec2 uFieldDir;
      uniform float uFieldTime, uFieldWind, uFieldMotion;
    `).replace('#include <begin_vertex>', `
      // Match the near cards' horizontal radius. Stagger the handoff by stalk, with no alpha blending.
      float enter = (distance(aRoot.xz, uFieldViewer.xz) - ${A.near.toFixed(2)}) / ${(A.full - A.near).toFixed(2)};
      float leave = (${A.far.toFixed(2)} - distance(aRoot.xyz, uFieldViewer)) / ${(A.far - A.fade).toFixed(2)};
      float growth = smoothstep(0.0, ${(1 - A.stagger).toFixed(3)}, min(enter, leave) - ${A.stagger.toFixed(3)} * aLook.z);
      vec3 transformed = aRoot.xyz;
      if (growth > 0.0) {
        float phase = dot(aRoot.xz, uFieldDir) * ${GUST.wave} - uFieldTime * ${GUST.speed};
        float band = smoothstep(${GUST.lo}, ${GUST.hi}, sin(phase + aLook.w));
        float angle = ${(A.swayDeg * Math.PI / 180).toFixed(8)} * uFieldMotion * clamp(uFieldWind, 0.0, 1.5) / 1.5
                    * (0.12 + 0.08 * sin(phase) + 0.80 * band) * position.y;
        // Thin the plume faster than it shortens so the transition keeps a tall, rooted silhouette.
        float h = aRoot.w * position.y * sqrt(growth);
        vec2 rightXZ = vec2(viewMatrix[0].x, viewMatrix[2].x);
        float lean = ${A.lean.toFixed(3)} * aLook.x * position.y * position.y * growth;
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
  const grid = data.meta.grid;
  if (!data.meta.surface || !(data.surface instanceof Uint8Array) || !(grid?.cell_m > 0) ||
      data.surface.length !== grid.width * grid.height) return null;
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
      const p = uniforms.uFieldViewer.value;
      for (const mesh of group.children) {
        const box = mesh.geometry.boundingBox;
        const dx = Math.max(p.x - box.min.x, box.max.x - p.x), dz = Math.max(p.z - box.min.z, box.max.z - p.z);
        mesh.visible = dx * dx + dz * dz > A.near * A.near && box.distanceToPoint(p) < A.far;
      }
    },
    hide() { group.visible = false; },
    dispose() {
      group.removeFromParent();
      for (const mesh of group.children) mesh.geometry.dispose();
      shared.dispose();
    },
  };
}
