// W2c-26: posted foot soldiers. Two instanced batches (near, far) of one shared figure; the vertex shader picks each kind's equipment,
// poses the parts with SOLDIER_POSE_GLSL (generated from the same constants as soldierPose) and adds the idle life from the clock.
// The figures never move, so the CPU only re-sorts them between the two levels when the viewer has moved.
import * as THREE from '../vendor/three.module.min.js';
import { SOLDIERS as S, SOLDIER_POSE_GLSL, soldiersEnabled, soldiersPolicy, prepareSoldiers, soldierCircles, soldierBowLacquered, soldierMinoBright, soldierDistanceScale } from './kamakura-soldiers.js';
import { soldierGeometry, watchArcherGeometry } from './kamakura-figure-kit.js';
import { addColliderCircles } from './collision.js';

const gl = n => { const s = Number(n).toFixed(6); return s === '-0.000000' ? '0.000000' : s; };
const glColor = hex => { const c = new THREE.Color(hex); return `vec3(${gl(c.r)}, ${gl(c.g)}, ${gl(c.b)})`; };
const REFRESH = 1; // m the viewer may move before the near/far split is redone.

// position, normal, color, aSoldierPart, instanceMatrix (4), aSoldierState, aSoldierLook = 10 attribute slots.
export const SOLDIERS_ATTRIBUTE_SLOTS = 10;
export const SOLDIERS_VERTEX_PARS = `
attribute vec3 aSoldierPart;  // part, equipment tag, tint mask (1 lacing or robe, 2 hat)
attribute vec4 aSoldierState; // kind, pose, seed, cape
attribute vec4 aSoldierLook;  // lacing or robe linear RGB, 0
uniform float uSoldierTime;
${SOLDIER_POSE_GLSL}
`;
export const SOLDIERS_VERTEX_STATE = `
KzSoldierPose kzSol = kzEvalSoldierPose(aSoldierState.x, aSoldierState.y, uSoldierTime, aSoldierState.z);
float kzSolShown = kzSoldierShows(aSoldierState.x, aSoldierPart.y, aSoldierState.w);
float kzSolScout = 1.0 - step(0.5, abs(aSoldierState.x - 3.0));
float kzSolHat = 1.0 - step(0.5, abs(aSoldierPart.y - 1.0));
`;
export const SOLDIERS_VERTEX_NORMAL = `
objectNormal = kzSoldierApplyNorm(objectNormal, aSoldierPart.x, kzSol);
`;
export const SOLDIERS_VERTEX_POSITION = `
// The scout's wide straw brim: the shared hat ring widened about the head axis and lowered a little.
float kzBrim = kzSolScout * kzSolHat;
transformed.xz *= mix(1.0, ${gl(S.scoutHatScale)}, kzBrim);
transformed.y -= ${gl(S.scoutHatDrop)} * kzBrim;
transformed = kzSoldierApplyPos(transformed, aSoldierPart.x, kzSol);
transformed *= kzSolShown;
`;
export const SOLDIERS_VERTEX_COLOR = `
#ifdef SOLDIER_DEBUG
vColor.rgb = ${glColor(S.debugColors.spear)};
if (aSoldierState.x > 0.5) vColor.rgb = ${glColor(S.debugColors.archer)};
if (aSoldierState.x > 1.5) vColor.rgb = ${glColor(S.debugColors.guard)};
if (aSoldierState.x > 2.5) vColor.rgb = ${glColor(S.debugColors.scout)};
#else
vColor.rgb *= mix(vec3(1.0), aSoldierLook.rgb, 1.0 - step(0.5, abs(aSoldierPart.z - 1.0)));
vColor.rgb = mix(vColor.rgb, ${glColor(S.scoutHat)}, kzBrim);
#endif
`;

export function installSoldiersShader(material, uniforms, debug = false, depth = false) {
  if (debug) material.defines = { ...material.defines, SOLDIER_DEBUG: 1 };
  material.onBeforeCompile = shader => {
    for (const name of ['common', 'batching_vertex', 'begin_vertex', ...(depth ? [] : ['beginnormal_vertex'])])
      if (!shader.vertexShader.includes(`#include <${name}>`)) throw new Error('Soldiers shader hook missing: ' + name);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + SOLDIERS_VERTEX_PARS)
      .replace('#include <batching_vertex>', '#include <batching_vertex>\n' + SOLDIERS_VERTEX_STATE)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SOLDIERS_VERTEX_POSITION + (depth ? '' : SOLDIERS_VERTEX_COLOR));
    if (!depth) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + SOLDIERS_VERTEX_NORMAL);
  };
  material.customProgramCacheKey = () => `kamakura-soldiers-${+debug}-${+depth}-1`;
}

const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;

export function createKamakuraSoldiers(context) {
  if (!context?.data?.meta?.soldiers || !soldiersEnabled(context.search)) return null;
  const q = new URLSearchParams(context.search), debug = q.get('soldiersdebug') === '1';
  const prepared = prepareSoldiers(context); // throws the Japanese validation message for malformed data.
  const soldiers = prepared.soldiers, capacity = Math.max(1, soldiers.length);
  const group = new THREE.Group(); group.name = 'kamakura-soldiers'; context.scene.add(group);
  const uniforms = { uSoldierTime: { value: 0 } };
  let policy = soldiersPolicy(context.quality, 0);
  const matrices = new Float32Array(soldiers.length * 16), m = new THREE.Matrix4(), e = new THREE.Euler(), quat = new THREE.Quaternion();
  const tints = (S.lacing.concat(S.scoutCloth)).map(c => new THREE.Color(c));
  for (let i = 0; i < soldiers.length; i++) {
    const s = soldiers[i]; e.set(0, s.yaw, 0); quat.setFromEuler(e);
    m.compose(new THREE.Vector3(s.x, s.y, s.z), quat, new THREE.Vector3(s.scale, s.scale, s.scale)); m.toArray(matrices, i * 16);
  }
  const batches = [];
  function batch(name, geometry, shadow) {
    const material = debug ? new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    installSoldiersShader(material, uniforms, debug);
    const state = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const look = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aSoldierState', state); geometry.setAttribute('aSoldierLook', look);
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = `soldiers-${name}`; mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false;
    mesh.castShadow = shadow; mesh.receiveShadow = shadow;
    if (shadow) {
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
      installSoldiersShader(mesh.customDepthMaterial, uniforms, false, true);
    }
    group.add(mesh);
    const b = { name, mesh, state, look, triangles: tris(geometry), count: 0 };
    batches.push(b); return b;
  }
  const lacquer = soldierBowLacquered(context.search);
  const near = batch('near', soldierGeometry(false, null, true, lacquer), true), far = batch('far', soldierGeometry(true, null, true, lacquer), false);
  const watch = soldiers.some(s => s.watch) ? batch('watch', watchArcherGeometry(lacquer, soldierMinoBright(context.search)), true) : null;
  const release = context.colliders ? addColliderCircles(context.colliders, soldierCircles(soldiers)) : null;
  const viewer = { x: Infinity, y: Infinity, z: Infinity }, drawn = { near: 0, far: 0, triangles: 0, draws: 0 };
  let disposed = false, paused = false, refresh = true;

  function put(b, i, grow = 1) {
    const s = soldiers[i], k = b.count++, j = k * 4, arr = b.mesh.instanceMatrix.array;
    arr.set(matrices.subarray(i * 16, i * 16 + 16), k * 16);
    // A watch archer's growth with distance (W2c-46): scale the rotation-scale columns about his feet.
    if (grow !== 1) for (let c = 0; c < 11; c++) if ((c & 3) !== 3) arr[k * 16 + c] *= grow;
    b.state.array[j] = s.kindId; b.state.array[j + 1] = s.poseId; b.state.array[j + 2] = s.seed; b.state.array[j + 3] = s.cape ? 1 : 0;
    const c = tints[s.kind === 'scout' ? S.lacing.length + s.tintIndex : s.tintIndex];
    b.look.array[j] = c.r; b.look.array[j + 1] = c.g; b.look.array[j + 2] = c.b; b.look.array[j + 3] = 0;
  }
  function split() {
    near.count = 0; far.count = 0;
    if (watch) watch.count = 0;
    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i], d = Math.hypot(s.x - viewer.x, s.y + .9 - viewer.y, s.z - viewer.z);
      if (d >= policy.cullDist) continue;
      // The watch figure (490 triangles, with shadow) is drawn only inside the near band; beyond it the default far figure
      // takes over, so the far-field triangle budget does not change however many watch archers a map holds.
      const nearBand = d < policy.farDist;
      put(s.watch && watch && nearBand ? watch : nearBand ? near : far, i, soldierDistanceScale(s, d));
    }
    drawn.near = near.count + (watch ? watch.count : 0); drawn.far = far.count; drawn.triangles = 0; drawn.draws = 0;
    for (const b of batches) {
      b.mesh.count = b.count; b.mesh.visible = b.count > 0;
      if (b.count) { b.mesh.instanceMatrix.needsUpdate = true; b.state.needsUpdate = true; b.look.needsUpdate = true; drawn.triangles += b.triangles * b.count; drawn.draws++; }
    }
  }
  function update(frame) {
    if (disposed || paused) return;
    if (Number.isFinite(frame?.time)) uniforms.uSoldierTime.value = frame.time; else uniforms.uSoldierTime.value += Math.max(0, frame?.dt || 0);
    const eye = frame?.camera?.position || context.camera?.position || frame?.pos;
    if (eye && (refresh || Math.hypot(eye.x - viewer.x, (eye.y ?? 0) - viewer.y, eye.z - viewer.z) >= REFRESH)) {
      viewer.x = eye.x; viewer.y = eye.y ?? 0; viewer.z = eye.z; refresh = false; split();
    }
  }
  function inspect() {
    return { total: prepared.counts.total, byKind: { ...prepared.counts.byKind }, byPose: { ...prepared.counts.byPose }, dropped: prepared.dropped,
      drawn: { near: drawn.near, far: drawn.far }, triangles: drawn.triangles, draws: drawn.draws, policy: { ...policy }, time: uniforms.uSoldierTime.value };
  }
  if (q.get('debug') === '1') globalThis.__kzSoldiers = inspect;
  return {
    update, inspect,
    setAdapt(value) { if (disposed) return; policy = soldiersPolicy(context.quality, Math.max(0, Math.min(3, Math.floor(value) || 0))); refresh = true; },
    setPaused(on) { paused = !!on; },
    debugText() { return disposed ? '' : `兵 ${drawn.near + drawn.far}/${soldiers.length}`; },
    dispose() {
      if (disposed) return; disposed = true;
      release?.(); group.removeFromParent();
      for (const b of batches) { b.mesh.dispose?.(); b.mesh.geometry.dispose(); b.mesh.material.dispose(); b.mesh.customDepthMaterial?.dispose(); }
      if (globalThis.__kzSoldiers === inspect) delete globalThis.__kzSoldiers;
    },
  };
}
