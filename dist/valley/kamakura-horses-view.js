// W2c-26: horses on the walking map. Five instanced batches plus one dust batch (at most six draws outside the shadow pass):
// near horse, far horse, near pack loads, near rider with riding saddle, far loads + far rider, dust. The CPU places each instance
// from the absolute-time rule (sampleHorse) and writes gait and phase; the vertex shader poses the parts with HORSE_POSE_GLSL,
// which is generated from the same constants as horsePose(). Nothing is integrated between frames, so pause and reload agree.
import * as THREE from '../vendor/three.module.min.js';
import { HORSES as H, HORSE_GAITS, HORSE_LOADS, HORSE_POSE_GLSL, horsesEnabled, horseDustEnabled, horsesPolicy, prepareHorses,
  sampleHorse, ropeHandShift, horseCircles, horseDistanceScale, createHorseDustBuffer, sampleHorseDust } from './kamakura-horses.js';
import { HORSES_ART as A, horseGeometry, horseLoadGeometry, horseRiderGeometry, horseFarExtraGeometry } from './kamakura-horses-kit.js';
import { FIGURE_ART } from './kamakura-figure-kit.js';
import { addColliderCircles } from './collision.js';

const gl = n => { const s = Number(n).toFixed(6); return s === '-0.000000' ? '0.000000' : s; };
const PIV = FIGURE_ART.riderHipPivot;

// Vertex attributes per program: position, normal, color, one part attribute, instanceMatrix (4 slots), aHorseState, aHorseLook,
// aHorseFlags = 11 of the 12 allowed (a real browser refused a works program with 16).
export const HORSES_ATTRIBUTE_SLOTS = 11;
export const HORSES_VERTEX_PARS = `
attribute vec4 aHorseState; // gait id, stride phase (or seconds while standing), seed, lead rope amount 0..1 (0 = none, fades with the handler)
attribute vec4 aHorseLook;  // coat (body) or lacing (rider) linear RGB, load code
attribute vec4 aHorseFlags; // rider, horn crest, lead-rope hand shift x and z (body batch only; local units)
uniform float uHorseRiderDetail;
uniform float uHorseStillShadow; // 1 while the camera flies
#ifdef HORSE_BODY
attribute vec2 aHorsePart;
#endif
#ifdef HORSE_LOAD
attribute float aLoadTag;
#endif
#ifdef HORSE_RIDER
attribute vec3 aFigurePart;
#endif
#ifdef HORSE_EXTRA
attribute vec3 aExtraTag;
#endif
${HORSE_POSE_GLSL}
float kzHorseLoadShown(float tag, float load) {
  float packed = step(0.5, load) * (1.0 - step(3.5, load));
  if (tag < 0.5) return packed;
  if (tag < 1.5) return step(0.5, load) * (1.0 - step(2.5, load));
  if (tag < 2.5) return 1.0 - step(0.5, abs(load - 2.0));
  return 1.0 - step(0.5, abs(load - 3.0));
}
float kzHorseRiderShown(float part, float detail, vec4 flags, float load) {
  if (part > 5.5) return 1.0 - step(0.5, abs(load - 4.0));
  float shown = flags.x;
  if (part > 2.5 && part < 3.5) shown *= flags.y;
  if (detail > 0.5) shown *= uHorseRiderDetail;
  return shown;
}
vec3 kzHorseRiderLean(vec3 v, float part, float lean) {
  if (part < 0.5 || part > 5.5) return v;
  return kzHorseRotX(v, vec3(${gl(PIV[0])}, ${gl(PIV[1])}, ${gl(PIV[2])}), -lean);
}
`;
export const HORSES_VERTEX_STATE = `
KzHorsePose kzPose = kzEvalHorsePose(aHorseState.x, aHorseState.y, aHorseState.z);
float kzPart = 0.0;
float kzShown = 1.0;
float kzLace = 0.0;
float kzRiderPart = -1.0;
#ifdef HORSE_BODY
kzPart = aHorsePart.x;
#endif
#ifdef HORSE_LOAD
kzShown = kzHorseLoadShown(aLoadTag, aHorseLook.w);
#endif
#ifdef HORSE_RIDER
kzRiderPart = aFigurePart.x;
kzLace = aFigurePart.y;
kzShown = kzHorseRiderShown(aFigurePart.x, aFigurePart.z, aHorseFlags, aHorseLook.w);
#endif
#ifdef HORSE_EXTRA
if (aExtraTag.x < 9.5) {
  kzShown = kzHorseLoadShown(aExtraTag.x, aHorseLook.w);
} else {
  kzRiderPart = aExtraTag.x - 10.0;
  kzLace = aExtraTag.y;
  kzShown = kzHorseRiderShown(kzRiderPart, aExtraTag.z, aHorseFlags, aHorseLook.w);
}
#endif
`;
export const HORSES_VERTEX_NORMAL = `
#ifdef HORSE_BODY
objectNormal = kzHorseApplyNorm(objectNormal, kzPart, kzPose);
#else
if (kzRiderPart > 0.5 && kzRiderPart < 5.5) objectNormal = kzHorseNormX(objectNormal, -kzPose.riderLean);
objectNormal = kzHorseApplyNorm(objectNormal, 0.0, kzPose);
#endif
`;
export const HORSES_VERTEX_POSITION = `
#ifdef HORSE_BODY
transformed = kzHorseApplyPos(transformed, kzPart, kzPose, aHorseState.w, aHorseFlags.zw);
#else
transformed = kzHorseRiderLean(transformed, kzRiderPart, kzPose.riderLean);
transformed = kzHorseApplyPos(transformed, 0.0, kzPose, 0.0, vec2(0.0));
#endif
transformed *= kzShown;
`;
// While the camera flies, the scene shadow map is drawn until the far shadows are ready and then kept as it is. A horse
// that travels would leave its shadow behind on the road, so only the horses that keep their place cast into it then.
export const HORSES_VERTEX_SHADOW = `
transformed *= 1.0 - uHorseStillShadow * step(${gl(HORSE_GAITS.walk - .5)}, aHorseState.x);
`;
export const HORSES_VERTEX_COLOR = `
#ifdef HORSE_DEBUG
vColor.rgb = kzRiderPart > -0.5 ? vec3(${[A.debugRider >> 16 & 255, A.debugRider >> 8 & 255, A.debugRider & 255].map(v => gl(v / 255)).join(', ')})
  : vec3(${[A.debugLoad >> 16 & 255, A.debugLoad >> 8 & 255, A.debugLoad & 255].map(v => gl(v / 255)).join(', ')});
#ifdef HORSE_BODY
vColor.rgb = vec3(${[A.debugHorse >> 16 & 255, A.debugHorse >> 8 & 255, A.debugHorse & 255].map(v => gl(v / 255)).join(', ')});
#endif
#else
#ifdef HORSE_BODY
vColor.rgb *= mix(vec3(1.0), aHorseLook.rgb, aHorsePart.y);
#else
vColor.rgb *= mix(vec3(1.0), aHorseLook.rgb, kzLace);
#endif
#endif
`;
// Dust: camera-facing quads around each puff centre, a soft round alpha, lit from above by the scene's sun, fogged like the rest.
export const HORSES_DUST_VERTEX = `
attribute vec4 aDustPos;  // centre x, y, z and radius (m)
attribute vec4 aDustMeta; // alpha, tint, spin, gallop mix
varying vec2 vDustUv;
varying float vDustAlpha;
varying float vDustTint;
`;
export const HORSES_DUST_PROJECT = `
vDustUv = position.xy * 2.0;
vDustAlpha = aDustMeta.x;
vDustTint = aDustMeta.w;
float kzDustC = cos(aDustMeta.z);
float kzDustS = sin(aDustMeta.z);
vec2 kzDustQ = vec2(position.x * kzDustC - position.y * kzDustS, position.x * kzDustS + position.y * kzDustC);
vec4 mvPosition = modelViewMatrix * vec4(aDustPos.xyz, 1.0);
mvPosition.xy += kzDustQ * aDustPos.w * 2.0;
gl_Position = projectionMatrix * mvPosition;
`;
export const HORSES_DUST_FRAGMENT_PARS = `
varying vec2 vDustUv;
varying float vDustAlpha;
varying float vDustTint;
`;
export const HORSES_DUST_FRAGMENT = `
float kzDustR = length(vDustUv);
diffuseColor.a *= vDustAlpha * (1.0 - smoothstep(0.35, 1.0, kzDustR));
diffuseColor.rgb *= mix(1.1, 0.94, vDustTint);
#ifdef HORSE_DEBUG
diffuseColor.rgb = vec3(${[A.debugDust >> 16 & 255, A.debugDust >> 8 & 255, A.debugDust & 255].map(v => gl(v / 255)).join(', ')});
#endif
`;

function hook(shader, name, code, after = true) {
  const tag = `#include <${name}>`;
  if (!shader.vertexShader.includes(tag)) throw new Error('Horses shader hook missing: ' + name);
  shader.vertexShader = shader.vertexShader.replace(tag, after ? `${tag}\n${code}` : code);
}
export function installHorsesShader(material, uniforms, kind, debug = false, depth = false) {
  material.defines = { ...material.defines, ['HORSE_' + kind.toUpperCase()]: 1, ...(debug ? { HORSE_DEBUG: 1 } : {}) };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    hook(shader, 'common', HORSES_VERTEX_PARS);
    hook(shader, 'batching_vertex', HORSES_VERTEX_STATE);
    if (!depth) hook(shader, 'beginnormal_vertex', HORSES_VERTEX_NORMAL);
    // The colour lines follow the pose state (color_vertex itself runs before batching_vertex, where the state is not declared yet).
    hook(shader, 'begin_vertex', HORSES_VERTEX_POSITION + (depth ? HORSES_VERTEX_SHADOW : HORSES_VERTEX_COLOR));
  };
  material.customProgramCacheKey = () => `kamakura-horses-${kind}-${+debug}-${+depth}-3`;
}
export function installHorsesDustShader(material, debug = false) {
  if (debug) material.defines = { ...material.defines, HORSE_DEBUG: 1 };
  material.onBeforeCompile = shader => {
    for (const name of ['common', 'beginnormal_vertex', 'project_vertex']) if (!shader.vertexShader.includes(`#include <${name}>`)) throw new Error('Horses shader hook missing: ' + name);
    if (!shader.fragmentShader.includes('#include <color_fragment>')) throw new Error('Horses shader hook missing: color_fragment');
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + HORSES_DUST_VERTEX)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = aDustPos.xyz;')
      .replace('#include <project_vertex>', HORSES_DUST_PROJECT);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + HORSES_DUST_FRAGMENT_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + HORSES_DUST_FRAGMENT);
  };
  material.customProgramCacheKey = () => `kamakura-horses-dust-${+debug}-1`;
}

const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;

export function createKamakuraHorses(context) {
  if (!context?.data?.meta?.horses || !horsesEnabled(context.search)) return null;
  const q = new URLSearchParams(context.search), debug = q.get('horsesdebug') === '1';
  const prepared = prepareHorses(context); // throws the Japanese validation message for malformed data: the seam switches the layer off.
  const horses = prepared.horses, capacity = Math.max(1, horses.length);
  const dustTerrain = context.terrain;
  const group = new THREE.Group(); group.name = 'kamakura-horses'; context.scene.add(group);
  let policy = horsesPolicy(context.quality, 0);
  const uniforms = { uHorseRiderDetail: { value: 1 }, uHorseStillShadow: { value: 0 } };
  const dustOn = horseDustEnabled(context.search);
  const batches = [];
  function batch(name, kind, geometry, { shadow = false, side = THREE.FrontSide } = {}) {
    const material = debug ? new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false, side })
      : new THREE.MeshLambertMaterial({ vertexColors: true, side });
    installHorsesShader(material, uniforms, kind, debug);
    const state = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const look = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const flags = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aHorseState', state); geometry.setAttribute('aHorseLook', look); geometry.setAttribute('aHorseFlags', flags);
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = `horses-${name}`; mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false;
    mesh.castShadow = shadow; mesh.receiveShadow = shadow;
    if (shadow) {
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side });
      installHorsesShader(mesh.customDepthMaterial, uniforms, kind, false, true);
    }
    group.add(mesh);
    const b = { name, kind, mesh, state, look, flags, triangles: tris(geometry), count: 0 };
    batches.push(b); return b;
  }
  const bodyNear = batch('body-near', 'body', horseGeometry(false), { shadow: true });
  const bodyFar = batch('body-far', 'body', horseGeometry(true));
  const loadNear = batch('load-near', 'load', horseLoadGeometry('pack', false), { shadow: true, side: THREE.DoubleSide });
  const riderNear = batch('rider-near', 'rider', horseRiderGeometry(false), { shadow: true, side: THREE.DoubleSide });
  const extraFar = batch('extra-far', 'extra', horseFarExtraGeometry(), { side: THREE.DoubleSide });

  // Dust: a fixed ring of puffs filled from the same absolute time.
  const dust = createHorseDustBuffer(H.dustMax);
  const dustGeometry = new THREE.InstancedBufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]), 3));
  dustGeometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  dustGeometry.setIndex([0, 1, 2, 0, 2, 3]);
  const dustPos = new THREE.InstancedBufferAttribute(dust.pos, 4).setUsage(THREE.DynamicDrawUsage);
  const dustMeta = new THREE.InstancedBufferAttribute(dust.meta, 4).setUsage(THREE.DynamicDrawUsage);
  dustGeometry.setAttribute('aDustPos', dustPos); dustGeometry.setAttribute('aDustMeta', dustMeta);
  dustGeometry.instanceCount = 0;
  const dustMaterial = debug ? new THREE.MeshBasicMaterial({ color: A.debugDust, transparent: true, depthWrite: false, fog: false, toneMapped: false })
    : new THREE.MeshLambertMaterial({ color: A.dustColor, transparent: true, depthWrite: false });
  installHorsesDustShader(dustMaterial, debug);
  const dustMesh = new THREE.Mesh(dustGeometry, dustMaterial);
  dustMesh.name = 'horses-dust'; dustMesh.frustumCulled = false; dustMesh.visible = false; dustMesh.renderOrder = 6;
  group.add(dustMesh);

  const release = context.colliders ? addColliderCircles(context.colliders, horseCircles(horses)) : null;
  const coats = H.coats.map(c => new THREE.Color(c)), laces = [...H.lacing, ...H.brightLacing].map(c => new THREE.Color(c));
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ'), scale = new THREE.Vector3();
  const viewer = { x: 0, y: 0, z: 0 }, heroAt = { x: 0, z: 0 }, windDir = [1, 0], hand = { x: 0, z: 0 };
  const drawn = { near: 0, far: 0, triangles: 0, draws: 0, puffs: 0 };
  let disposed = false, paused = false, time = 0, step = 0;

  function put(b, h) {
    const i = b.count++, j = i * 4;
    b.mesh.setMatrixAt(i, matrix);
    b.state.array[j] = h.gaitId; b.state.array[j + 1] = h.phase; b.state.array[j + 2] = h.seed; b.state.array[j + 3] = h.rope;
    const c = b.kind === 'body' ? coats[h.coatIndex] : laces[h.laceIndex];
    b.look.array[j] = c.r; b.look.array[j + 1] = c.g; b.look.array[j + 2] = c.b; b.look.array[j + 3] = h.loadCode;
    b.flags.array[j] = h.rider ? 1 : 0; b.flags.array[j + 1] = h.crest ? 1 : 0; b.flags.array[j + 2] = 0; b.flags.array[j + 3] = 0;
    if (h.led && b.kind === 'body') { ropeHandShift(h, h.scale * h.alpha, hand); b.flags.array[j + 2] = hand.x; b.flags.array[j + 3] = hand.z; }
  }
  function update(frame) {
    if (disposed) return;
    uniforms.uHorseStillShadow.value = frame?.flying ? 1 : 0;
    if (paused) return;
    time = Number.isFinite(frame?.time) ? frame.time : time + Math.max(0, frame?.dt || 0);
    const eye = frame?.camera?.position || context.camera?.position || frame?.pos || viewer;
    viewer.x = eye.x; viewer.y = eye.y ?? 0; viewer.z = eye.z;
    const hp = frame?.hero?.pos || context.hero?.pos;
    // The surface people walk on (bridge decks, stair ramps) when the game provides it; the bare ground otherwise.
    const ground = context.game?.terrain || context.terrain;
    const hero = hp && !frame?.flying ? (heroAt.x = hp.x, heroAt.z = hp.z, heroAt) : null;
    if (frame?.windDir) { windDir[0] = frame.windDir[0]; windDir[1] = frame.windDir[1]; }
    for (const b of batches) b.count = 0;
    drawn.near = 0; drawn.far = 0;
    for (let i = 0; i < horses.length; i++) {
      const h = horses[i];
      sampleHorse(h, time, ground, hero, h);
      if (!(h.alpha > 0)) continue;
      const d = Math.hypot(h.x - viewer.x, h.y - viewer.y, h.z - viewer.z);
      if (d >= policy.cullDist) continue;
      position.set(h.x, h.y, h.z); euler.set(h.pitch, h.yaw, 0, 'YXZ'); quaternion.setFromEuler(euler);
      scale.setScalar(h.scale * h.alpha * horseDistanceScale(h, d)); matrix.compose(position, quaternion, scale);
      const near = d < policy.farDist;
      if (near) {
        drawn.near++; put(bodyNear, h);
        if (h.loadCode >= HORSE_LOADS.bales && h.loadCode <= HORSE_LOADS.bundles) put(loadNear, h);
        if (h.rider || h.loadCode === HORSE_LOADS.saddle) put(riderNear, h);
      } else {
        drawn.far++; put(bodyFar, h);
        const packed = policy.farLoads && h.loadCode >= HORSE_LOADS.bales && h.loadCode <= HORSE_LOADS.bundles;
        if (packed || h.rider || h.loadCode === HORSE_LOADS.saddle) put(extraFar, h);
      }
    }
    drawn.triangles = 0; drawn.draws = 0;
    for (const b of batches) {
      b.mesh.count = b.count; b.mesh.visible = b.count > 0;
      if (b.count) {
        b.mesh.instanceMatrix.needsUpdate = true; b.state.needsUpdate = true; b.look.needsUpdate = true; b.flags.needsUpdate = true;
        drawn.triangles += b.triangles * b.count; drawn.draws++;
      }
    }
    const puffs = dustOn ? sampleHorseDust(horses, time, dustTerrain, viewer, policy, true, windDir, dust) : 0;
    dustGeometry.instanceCount = puffs; dustMesh.visible = puffs > 0; drawn.puffs = puffs;
    if (puffs) { dustPos.needsUpdate = true; dustMeta.needsUpdate = true; drawn.triangles += puffs * 2; drawn.draws++; }
  }
  function inspect() {
    const c = prepared.counts;
    return { trains: c.trains, riders: c.riders, standing: c.standing, total: c.total, handlers: c.handlers, switchedOff: c.switchedOff, trimmed: c.trimmed, standingDropped: c.standingDropped,
      drawn: { ...drawn }, triangles: drawn.triangles, draws: drawn.draws, puffs: drawn.puffs, policy: { ...policy }, dust: dustOn,
      stillShadow: uniforms.uHorseStillShadow.value === 1,
      batches: batches.map(b => ({ name: b.name, count: b.count, triangles: b.triangles })), time };
  }
  if (q.get('debug') === '1') globalThis.__kzHorses = inspect;
  return {
    update, inspect,
    setAdapt(value) {
      if (disposed) return;
      step = Math.max(0, Math.min(3, Math.floor(value) || 0)); policy = horsesPolicy(context.quality, step);
      uniforms.uHorseRiderDetail.value = policy.riderDetail ? 1 : 0;
    },
    setPaused(on) { paused = !!on; },
    debugText() { return disposed ? '' : `馬 ${drawn.near + drawn.far}/${horses.length}`; },
    dispose() {
      if (disposed) return; disposed = true;
      release?.(); group.removeFromParent();
      for (const b of batches) { b.mesh.dispose?.(); b.mesh.geometry.dispose(); b.mesh.material.dispose(); b.mesh.customDepthMaterial?.dispose(); }
      dustGeometry.dispose(); dustMaterial.dispose();
      if (globalThis.__kzHorses === inspect) delete globalThis.__kzHorses;
    },
  };
}
