// Kamakura-only allocation. The valley TreeField and shared templates remain unchanged.
import * as THREE from 'three';
import { applyVegLook, barkMeters, vegLookEnabled } from './kamakura-veg-look.js';
import { crownAttributes, crownLookEnabled } from './kamakura-crown.js';
import { applyCrownLook } from './kamakura-crown-look.js';
import { TREES } from './config.js';
import { treeGeometry } from './tree-geometry.js';
import { treeMaterials } from './tree-materials.js';
import { createTreeSet, createImpostorSet } from './tree-view.js';
import { treeImpostors } from './tree-bake.js';
import { uLodFor } from './tree-lod.js';
import { selectVeg, vegPolicy, vegCircles, vegTrunkHandover, vegTrunkLod, vegFoldEnabled, vegCoverageStepsEnabled, VEG_COVERAGE_STEPS, vegGapAboveEnabled, vegNear3dEnabled } from './kamakura-veg.js';
import { formOf, formVariants } from './kamakura-tree-forms.js';
import { kamakuraTreeGeometry } from './kamakura-tree-forms-view.js';
export const vegHeight = (species, shape = 0) => treeGeometry(species, 0, formOf(species, shape, TREES.variants).base).height;
// foliage: a gain on leaf colours for the time of day (kamakura-atmosphere.js); trunks keep their own brightness.
// shadeAt(x, z): a gain for the leaves of a tree standing there (the slope under it, kamakura-veg.js); asked once for each tree.
export function buildKamakuraVeg(prepared, { wind, sunDir, quality = 'standard', renderer = null, families = [], search = '', foliage = null, shadeAt = null, look: vegLook = null }) {
  const policy = vegPolicy(quality), group = new THREE.Group(), sets = new Map(), trunkHandover = vegTrunkHandover(search);
  const fold = vegFoldEnabled(search), steps = quality !== 'light' && vegCoverageStepsEnabled(search);
  // W2c-40 (kamakura-veg.js vegNear3dEnabled): the near band on the straight-line distance, with the fold only.
  const near3d = fold && vegNear3dEnabled(search);
  const useForms = !!vegLook?.forms;
  const materials = treeMaterials({ wind, sunDir, quality });
  // W2c-10b veg5: shared valley shaders stay untouched; this uniform controls only Kamakura.
  const look = { value: quality === 'light' ? .65 : 1 }, lookEnabled = vegLookEnabled(search);
  let farScale = 1;
  const leafGain = foliage ?? [1, 1, 1];
  let impostors = null, disposed = false, last = null, stats = null;
  const circles = vegCircles(prepared, vegHeight);
  function dispose() {
    if (disposed) return; disposed = true;
    for (const set of sets.values()) for (const mesh of [set.leaf, set.wood]) if (mesh) { mesh.geometry.dispose(); mesh.dispose(); }
    materials.dispose(); impostors?.dispose(); group.removeFromParent(); group.clear(); sets.clear();
  }
  try {
    if (renderer) {
      const candidate = useForms
        ? treeImpostors({ wind, sunDir, quality, materials, variants: formVariants(TREES.variants), geometry: kamakuraTreeGeometry })
        : treeImpostors({ wind, sunDir, quality, materials });
      try { candidate.bake(renderer); impostors = candidate; }
      catch { candidate.dispose(); console.warn('木の遠景板を生成できないため、遠景も木のメッシュで続けます'); }
    }
    const counts = new Map();
    for (const i of prepared.active) { const k = `${i.species}/${i.shape}`; counts.set(k, (counts.get(k) || 0) + 1); }
    for (const family of families) counts.set(family, Math.max(...policy.capacities));
    for (const [key, count] of counts) {
      const [species, shape] = key.split('/').map(Number);
      for (let level = 0; level < (species === 5 ? 2 : 3); level++) {
        const capacity = Math.min(count, policy.capacities[level]);
        const set = level === 2 && impostors ? createImpostorSet({ impostors, species, shape, capacity })
          // Each form takes its own materials (asked for by its own shape number): the look below is fitted to the mesh it is given,
          // and wraps the material's compile step once per mesh, so two forms must never share one material.
          : useForms ? createTreeSet({ species, shape, level, capacity, materials, geometry: kamakuraTreeGeometry })
          : createTreeSet({ species, shape, level, capacity, materials });
        sets.set(`${key}/${level}`, set);
        for (const mesh of [set.leaf, set.wood]) if (mesh) {
          mesh.geometry.setAttribute('aKzPhase', new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
          const range = species === 5 ? (quality === 'light' ? TREES.shrub.lightDistance : TREES.shrub.distance) : policy.range;
          let values = species === 5 ? (level === 0 ? [-1, -1, TREES.shrub.split, TREES.shrub.split + .01] : [TREES.shrub.split, TREES.shrub.split + .01, -1, -1]) : uLodFor(level, policy);
          // W2c-9r1 veg: only the trunk hands over late; crowns keep entering early so alpha-cut crowns leave no holes.
          if (trunkHandover && species !== 5 && level === 1 && mesh === set.wood) values = vegTrunkLod(policy);
          mesh.material.userData.uLod.value.set(...values);
          const original = mesh.material.onBeforeCompile, originalKey = mesh.material.customProgramCacheKey();
          // W2c-39b (kamakura-veg.js vegFoldEnabled): the band's weight folds the parts; the fragment keeps no part alpha.
          const board = !!set.impostor, boardMid = { value: 0 };
          if (fold && board) { mesh.geometry.computeBoundingBox(); boardMid.value = (mesh.geometry.boundingBox.min.y + mesh.geometry.boundingBox.max.y) / 2; }
          const fade = `(1.0-smoothstep(${range.toFixed(1)},${(range + 5).toFixed(1)},`;
          // The near model leaves and the middle one enters on kzLodNear; the middle/far band and the range stay on the ground.
          const nearBand = near3d && !board && level < 2, enter = nearBand && level === 1 ? 'kzLodNear' : 'kzLodDist', leave = nearBand && level === 0 ? 'kzLodNear' : 'kzLodDist';
          const keep = `float kzLodDist = distance(treeOrigin.xz,cameraPosition.xz);${nearBand ? `
              float kzLodNear = distance(treeOrigin,cameraPosition);` : ''}
              float kzLodKeep = (uLod.x < 0.0 ? 1.0 : smoothstep(uLod.x,uLod.y,${enter}))*(uLod.z < 0.0 ? 1.0 : 1.0-smoothstep(uLod.z,uLod.w,${leave}))*${fade}kzLodDist));`;
          mesh.material.onBeforeCompile = shader => {
            original(shader);
            let vertex = 'attribute float aKzPhase;\n' + shader.vertexShader
              .replaceAll('distance(treeOrigin,cameraPosition)', 'distance(treeOrigin.xz,cameraPosition.xz)')
              .replace('float ph = treeOrigin.x*.37+treeOrigin.z*.21;', 'float ph = treeOrigin.x*.37+treeOrigin.z*.21+aKzPhase*6.283185;');
            if (!fold) vertex = vertex.replace('vTreeWeight = enter*leave;', `vTreeWeight = enter*leave*${fade}vTreeDistance));`);
            else if (board) {
              // The board shrinks toward its middle (no pivot): seen through a gap of the middle crown it stays in the crown.
              shader.uniforms.uKzBoardMid = boardMid;
              vertex = ('uniform float uKzBoardMid;\n' + vertex).replace('vec4 treeWorld = vec4(transformed,1.0);', `${keep}
              transformed = vec3(0.0,uKzBoardMid,0.0) + (transformed - vec3(0.0,uKzBoardMid,0.0))*kzLodKeep;
              vec4 treeWorld = vec4(transformed,1.0);`).replace('vTreeWeight = enter*leave;', 'vTreeWeight = 1.0;');
            } else {
              // Before the camera's own fold, wind and the cedar profile: a part folds to its pivot, a trunk toward its axis.
              vertex = vertex.replace('treeOrigin = (modelMatrix*vec4(treeOrigin,1.0)).xyz;', `treeOrigin = (modelMatrix*vec4(treeOrigin,1.0)).xyz;
              ${keep}
              transformed = aPivot.w > .5 ? aPivot.xyz + (transformed - aPivot.xyz)*kzLodKeep : transformed*vec3(kzLodKeep,1.0,kzLodKeep);`)
                .replace('vTreeWeight = enter*leave;', 'vTreeWeight = 1.0;');
            }
            shader.vertexShader = vertex;
            if (steps) shader.fragmentShader = shader.fragmentShader.replace('diffuseColor.a *= vTreeWeight;',
              `diffuseColor.a = floor(diffuseColor.a*${fold ? '' : 'vTreeWeight*'}${VEG_COVERAGE_STEPS.toFixed(1)}+.5)/${VEG_COVERAGE_STEPS.toFixed(1)};`);
          };
          mesh.material.customProgramCacheKey = () => `${originalKey}-kamakura-${range}${fold ? '-fold' : ''}${nearBand ? '-near3d' : ''}${steps ? '-steps' : ''}`;
          if (mesh.customDepthMaterial) {
            const depth = mesh.customDepthMaterial, compileDepth = depth.onBeforeCompile, depthKey = depth.customProgramCacheKey();
            depth.onBeforeCompile = shader => {
              compileDepth(shader);
              shader.vertexShader = 'attribute float aKzPhase;\n' + shader.vertexShader.replace('float ph = treeOrigin.x*.37+treeOrigin.z*.21;', 'float ph = treeOrigin.x*.37+treeOrigin.z*.21+aKzPhase*6.283185;');
            };
            depth.customProgramCacheKey = () => `${depthKey}-kamakura-phase`;
          }
          if (lookEnabled) {
            if (mesh === set.wood) mesh.geometry.setAttribute('aKzBarkMeters', new THREE.BufferAttribute(barkMeters(mesh.geometry), 2));
            applyVegLook(mesh.material, { lightsChunk: THREE.ShaderChunk.lights_fragment_begin, species, leaf: mesh === set.leaf, geometry: mesh.geometry, sunDir, strength: look, impostor: !!set.impostor, ...(vegLook?.light ? { light: vegLook.light } : {}) });
            if (mesh === set.leaf && crownLookEnabled(search)) {
              if (!set.impostor) {
                const attributes = crownAttributes(mesh.geometry);
                mesh.geometry.setAttribute('aKzCard', new THREE.BufferAttribute(attributes.card, 3));
                mesh.geometry.setAttribute('aKzCrownNormal', new THREE.BufferAttribute(attributes.normals, 3));
              }
              applyCrownLook(mesh.material, { geometry: mesh.geometry, light: quality === 'light', impostor: !!set.impostor, gapAbove: vegGapAboveEnabled(search) });
            }
          }
          group.add(mesh);
        }
      }
    }
  } catch (error) { dispose(); throw error; }
  const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), scale = new THREE.Vector3(), color = new THREE.Color();
  function update(camera, force = false) {
    if (disposed) return;
    const pos = camera.position;
    // With the near band on the straight-line distance, rising or sinking 5 m moves the band too.
    if (!force && last && Math.hypot(pos.x - last.x, pos.z - last.z, near3d && Number.isFinite(pos.y) ? pos.y - last.y : 0) < 5) return stats;
    last = { x: pos.x, y: pos.y, z: pos.z };
    const selection = selectVeg(prepared.grid, pos, policy, near3d); let triangles = 0;
    for (const set of sets.values()) for (const mesh of [set.leaf, set.wood]) if (mesh) mesh.count = 0;
    selection.levels.forEach((items, level) => {
      for (const item of items) {
        if (level === 2 && Math.hypot(item.x - pos.x, item.z - pos.z) > policy.range * farScale) continue;
        const set = sets.get(`${item.species}/${item.shape}/${level}`), k = set.leaf.count, size = item.height / vegHeight(item.species, item.shape);
        q.setFromEuler(e.set(item.lean, item.yaw, 0, 'YXZ')); p.set(item.x, item.y, item.z);
        if (item.kzWidth) scale.set(size * item.kzWidth, size, size * item.kzWidth); else scale.setScalar(size);
        matrix.compose(p, q, scale);
        for (const mesh of [set.leaf, set.wood]) if (mesh) {
          if (k >= mesh.instanceMatrix.count) throw new RangeError('木の容量を超えました');
          mesh.setMatrixAt(k, matrix);
          if (mesh === set.leaf) { const s = (shadeAt ? (item.slopeShade ??= shadeAt(item.x, item.z)) : 1) * (item.kzGain ?? 1); color.setRGB(item.color[0] * leafGain[0] * s, item.color[1] * leafGain[1] * s, item.color[2] * leafGain[2] * s); } else color.setScalar(1 + .12 * item.tint);
          mesh.setColorAt(k, color); mesh.geometry.attributes.aKzPhase.array[k] = item.phase; mesh.count++;
          triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
        }
        if (set.impostor) set.leaf.geometry.attributes.aImpWood.array[k] = 1 + .12 * item.tint;
      }
    });
    for (const set of sets.values()) for (const mesh of [set.leaf, set.wood]) if (mesh) {
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = mesh.geometry.attributes.aKzPhase.needsUpdate = true;
      if (set.impostor) mesh.geometry.attributes.aImpWood.needsUpdate = true;
    }
    stats = { counts: selection.levels.map(v => v.length), triangles, dropped: selection.dropped, cells: selection.cells, scanned: selection.scanned };
    return stats;
  }
  return { group, circles, update, dispose, sets, policy, setAdapt(next) { farScale = next.impostorRange; last = null; }, replacePrepared(next) { prepared = next; last = null; }, get stats() { return stats; } };
}
