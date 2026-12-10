// Flooded rice paddies: one merged still-water mesh (reusing SEA_CALM_GLSL at calm = 1) plus one instanced seedling mesh.
import * as THREE from '../vendor/three.module.min.js';
import { SHORE_GLSL } from './kamakura-shore.js';
import { SEA_CALM, SEA_CALM_GLSL } from './kamakura-sea-calm.js';
import { atmosphereOptions, KAMAKURA_TIMES } from './kamakura-atmosphere.js';
import { PADDY, PADDY_SHEEN, paddyEnabled, paddySheenEnabled, paddySettings, paddyPolicy, paddyOrigin, paddyGroups, paddyTuftsInCell, paddyTuftsPerCell, paddyReach, paddyCover } from './kamakura-paddy-water.js';
import { waterLookOf, rowsLookOn, applyWaterLookSwaps, PADDY_ROWS_PLAIN_GLSL, PADDY_ROWS_COARSE_GLSL } from './kamakura-water-look.js';

const BUCKET_M = 16; // spatial bucket width in metres for incremental seedling streaming
const EVENING_FALLBACK = Object.freeze({
  horizon: '#f6c096', hazeCool: '#949baf', hazeWarm: '#e8c08c', sunColor: '#ffd890',
});
const ZERO_SCALE = new THREE.Matrix4().makeScale(0, 0, 0);

export const PADDY_WATER_VERTEX_PARS = `
attribute vec2 aPaddyAcross;
attribute float aPaddyShore;
varying vec3 vPaddyWorld;
varying vec2 vPaddyAcross;
varying float vPaddyShore;
`;
export const PADDY_WATER_VERTEX_BODY = `
vPaddyWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vPaddyAcross = aPaddyAcross;
vPaddyShore = aPaddyShore;
`;
export const PADDY_WATER_FRAGMENT_PARS = `
varying vec3 vPaddyWorld;
varying vec2 vPaddyAcross;
varying float vPaddyShore;
uniform float uPaddyTime, uPaddyRowM, uPaddyStripeStart, uPaddyStripeFull, uPaddyDebug, uPaddyDay;
uniform vec2 uPaddyCover;
uniform vec3 uPaddySun, uPaddySkyHorizon, uPaddySkyCool, uPaddySkyWarm, SUN_DIR_W;
${SHORE_GLSL}
${SEA_CALM_GLSL}
`;
export const PADDY_WATER_COLOR = `
vec3 paddyEye = normalize(cameraPosition - vPaddyWorld);
float paddyFresnel = pow(1.0 - clamp(abs(paddyEye.y), 0.0, 1.0), 4.0);
float paddyRange = length(vPaddyWorld.xz - cameraPosition.xz);
float paddyNear = 1.0 - smoothstep(10.0, 50.0, paddyRange);
diffuseColor.rgb = vec3(0.10, 0.13, 0.075);
diffuseColor.a = clamp(mix(mix(${PADDY.waterFarAlpha.toFixed(2)}, 0.36, paddyNear), 0.94, paddyFresnel), 0.25, 0.96);
`;
export const PADDY_WATER_NORMAL = `
float paddyFoot = max(length(fwidth(vPaddyWorld.xz)), 0.001);
vec2 paddySlope = kzCalmRipple(vPaddyWorld.xz, uPaddyTime, paddyFoot);
vec3 paddyNw = normalize(vec3(paddySlope.x, 1.0, paddySlope.y));
normal = normalize((viewMatrix * vec4(paddyNw, 0.0)).xyz);
`;
export const PADDY_WATER_LIGHT = `
{
  vec3 paddyWorldN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  // A lake mirrors its wooded bank ${SEA_CALM.bankM} m out; a bund a hand high only its first ${PADDY.bankM} m.
  // The low sky on the water at every angle (PADDY.skyLift), before the mirror and the bund's dark reflection.
  outgoingLight = mix(outgoingLight, mix(uPaddySkyHorizon, uPaddySkyCool, 0.65), ${PADDY.skyLift.toFixed(2)});
  outgoingLight = kzCalmShade(outgoingLight, paddyEye, SUN_DIR_W, uPaddySkyHorizon, uPaddySkyCool, uPaddySkyWarm, vPaddyShore * ${(SEA_CALM.bankM / PADDY.bankM).toFixed(1)}, 1.0);
  outgoingLight += uPaddySun * kzCalmGlitter(paddyEye, paddyWorldN, SUN_DIR_W, 1.0);
  float paddyStripeFade = smoothstep(uPaddyStripeStart, uPaddyStripeFull, paddyRange);
  vec2 paddyAcrossN = normalize(vPaddyAcross + vec2(0.00001, 0.0));
  float paddyRowPhase = dot(vPaddyWorld.xz, paddyAcrossN) / max(uPaddyRowM, 0.05);
  float paddyRowPx = max(fwidth(paddyRowPhase), 0.001);
  float paddyWave = 0.5 + 0.5 * cos(paddyRowPhase * 6.2831853);
  float paddyStripeRaw = smoothstep(0.32, 0.86, paddyWave);
  float paddyPatch = 0.82 + 0.36 * shoreNoise(vPaddyWorld.xz / 9.0);
  float paddyRows = mix(paddyStripeRaw, 0.36, smoothstep(0.35, 1.10, paddyRowPx));
  // Rows too fine to tell apart from a hill close to their mean (PADDY.rowsCalmPx), after either rows line.
  paddyRows = mix(paddyRows, 0.36, smoothstep(${PADDY.rowsCalmPx[0].toFixed(4)}, ${PADDY.rowsCalmPx[1].toFixed(4)}, paddyRowPx));
  // The tufts hide the water by their own shape (uPaddyCover: leaf area per square metre from the side and from above; the
  // sum is paddyHidden's): thin rows from straight above, green fields from a hill, a green haze along the surface.
  float paddyDip = clamp(abs(paddyEye.y), ${PADDY.dipMin.toFixed(2)}, 1.0);
  float paddySide = uPaddyCover.x * sqrt(1.0 - paddyDip * paddyDip);
  float paddyTop = uPaddyCover.y * paddyDip * 0.6366198;
  float paddyLeaf = paddyTop >= paddySide ? paddyTop * 1.5707963 : sqrt(paddySide * paddySide - paddyTop * paddyTop) + paddyTop * asin(paddyTop / paddySide);
  float paddyCover = 1.0 - exp(-paddyLeaf / paddyDip);
  paddyCover *= ${PADDY.farCoverShare.toFixed(2)};
  // The rows carry the whole share while they can be told apart (0.36 is their mean) and close up as it grows.
  float paddyStripeAmt = clamp(paddyStripeFade * paddyPatch * paddyCover * mix(paddyRows / 0.36, 1.0, paddyCover), 0.0, 0.8);
  outgoingLight = mix(outgoingLight, vec3(0.18, 0.33, 0.055) * uPaddyDay, paddyStripeAmt);
  diffuseColor.a = max(diffuseColor.a, paddyStripeAmt * 0.85);
  diffuseColor.a = max(diffuseColor.a, paddyStripeFade * ${PADDY.hillAlpha.toFixed(2)});
  if (uPaddyDebug > 0.5) {
    outgoingLight = vec3(1.0, 0.0, 1.0);
    diffuseColor.a = 0.85;
  }
}
`;
// W2c-40 (PADDY_SHEEN): spliced into PADDY_WATER_LIGHT before the debug colour when the sheen is on; main's text otherwise.
export const PADDY_SHEEN_ANCHOR = '  if (uPaddyDebug > 0.5) {';
export const PADDY_SHEEN_PARS = `uniform vec3 uPaddySkyMid, uPaddySkyZenith;
`;
const SH = PADDY_SHEEN;
export const PADDY_SHEEN_LIGHT = `  // The sky the ripple's reflection points at, graded as the sky dome grades it (low sky as kzCalmShade's, then mid, zenith).
  float paddyRise = clamp(reflect(-paddyEye, paddyWorldN).y, 0.0, 1.0);
  float paddyEyeXz = length(paddyEye.xz);
  float paddySunXz = length(SUN_DIR_W.xz);
  float paddySunward = paddyEyeXz > 0.0001 && paddySunXz > 0.0001 ? clamp(dot(-paddyEye.xz / paddyEyeXz, SUN_DIR_W.xz / paddySunXz) * 0.5 + 0.5, 0.0, 1.0) : 0.5;
  vec3 paddySky = mix(uPaddySkyHorizon, mix(uPaddySkyCool, uPaddySkyWarm, pow(paddySunward, 2.2)), 0.65);
  paddySky = mix(paddySky, uPaddySkyMid, smoothstep(0.0, 0.22, paddyRise));
  paddySky = mix(paddySky, uPaddySkyZenith, smoothstep(0.12, 0.85, paddyRise));
  float paddySchlick = 0.02 + 0.98 * pow(1.0 - clamp(abs(paddyEye.y), 0.0, 1.0), 5.0);
  float paddyMirror = clamp(mix(${SH.floor.toFixed(2)}, 1.0, paddySchlick) * (1.0 + ${SH.patch.toFixed(2)} * (2.0 * shoreNoise(vPaddyWorld.xz / ${SH.patchM.toFixed(1)}) - 1.0)), 0.0, 1.0);
  float paddySheen = smoothstep(${SH.nearM[0].toFixed(1)}, ${SH.nearM[1].toFixed(1)}, paddyRange);
  outgoingLight = mix(outgoingLight, mix(outgoingLight * ${SH.body.toFixed(2)}, paddySky, paddyMirror), paddySheen);
  diffuseColor.a = max(diffuseColor.a, paddySheen * ${SH.alpha.toFixed(2)});
`;

export const PADDY_RICE_VERTEX_PARS = `
uniform float uPaddyTime, uPaddyWind, uPaddyRange;
uniform vec2 uPaddyWindDir;
uniform vec3 uPaddyViewer;
`;
export const PADDY_RICE_VERTEX_BODY = `
vec3 paddyRoot = instanceMatrix[3].xyz;
float paddyDist = distance(paddyRoot.xz, uPaddyViewer.xz);
float paddyFade = 1.0 - smoothstep(max(0.0, uPaddyRange - 8.0), max(0.5, uPaddyRange), paddyDist);
vec3 transformed = position * paddyFade;
float paddyBend = clamp(position.y, 0.0, 1.0);
float paddyPhase = dot(paddyRoot.xz, uPaddyWindDir) * 0.35 - uPaddyTime * 2.1;
float paddySway = sin(paddyPhase) * 0.032 * clamp(uPaddyWind, 0.0, 1.5) * paddyBend * paddyBend * paddyFade;
vec2 paddyLocalW = vec2(dot(uPaddyWindDir, normalize(instanceMatrix[0].xz + vec2(0.0001, 0.0))), dot(uPaddyWindDir, normalize(instanceMatrix[2].xz + vec2(0.0001, 0.0))));
transformed.xz += paddyLocalW * paddySway;
`;
export const PADDY_RICE_FRAGMENT_PARS = `
uniform float uPaddyDebug;
`;
export const PADDY_RICE_FRAGMENT_LIGHT = `
if (uPaddyDebug > 0.5) outgoingLight = vec3(1.0, 1.0, 0.0);
`;

// Splayed leaves, one triangle each (height 0..1, width in metres). The shape is PADDY's: the far rows are worked out from it.
export function paddyTuftGeometry() {
  const blades = PADDY.blades, positions = new Float32Array(blades * 9), normals = new Float32Array(blades * 9), colors = new Float32Array(blades * 9);
  const baseColor = [0.11, 0.21, 0.03], tipColor = [0.27, 0.45, 0.065];
  const halfBase = PADDY.bladeBaseM / 2, splay = PADDY.bladeM * 0.55;
  for (let b = 0; b < blades; b++) {
    const a = b * Math.PI * 0.5 + 0.35, ca = Math.cos(a), sa = Math.sin(a), tx = -sa, tz = ca;
    const tipH = PADDY.tipLow + (b % 2) * (1 - PADDY.tipLow);
    const o = b * 9;
    positions[o] = tx * halfBase; positions[o + 1] = 0; positions[o + 2] = tz * halfBase;
    positions[o + 3] = -tx * halfBase; positions[o + 4] = 0; positions[o + 5] = -tz * halfBase;
    positions[o + 6] = ca * splay; positions[o + 7] = tipH; positions[o + 8] = sa * splay;
    for (let v = 0; v < 3; v++) {
      const vo = o + v * 3, c = v === 2 ? tipColor : baseColor;
      normals[vo] = ca * 0.25; normals[vo + 1] = 0.968; normals[vo + 2] = sa * 0.25;
      colors[vo] = c[0]; colors[vo + 1] = c[1]; colors[vo + 2] = c[2];
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function buildWaterGeometry(groups) {
  let totalCells = 0;
  for (const g of groups) totalCells += g.cells.length;
  const positions = new Float32Array(totalCells * 12), normals = new Float32Array(totalCells * 12);
  const across = new Float32Array(totalCells * 8), shore = new Float32Array(totalCells * 4);
  const indices = totalCells * 4 > 65535 ? new Uint32Array(totalCells * 6) : new Uint16Array(totalCells * 6);
  let v = 0, idx = 0;
  for (const g of groups) {
    const half = g.cell * 0.5, [px, pz] = g.across;
    // Metres from the bund at each corner, the same number for every cell that meets there: the bank's reflection then has
    // no step from cell to cell. A corner that touches a cell outside the paddy is on the bund.
    const inside = new Map();
    for (const c of g.cells) inside.set(c.i + ',' + c.j, c.shoreM);
    const cornerShore = (i, j, si, sj) => {
      let least = Infinity;
      for (const [di, dj] of [[0, 0], [si, 0], [0, sj], [si, sj]]) {
        const m = inside.get((i + di) + ',' + (j + dj));
        if (m === undefined) return 0;
        if (m < least) least = m;
      }
      return least + half;
    };
    for (const c of g.cells) {
      const cx = g.x0 + c.i * g.cell, cz = g.z0 + c.j * g.cell, y = g.level;
      const base = v;
      // NW, SW, SE, NE -> counter-clockwise from above (+Y normal).
      for (const [si, sj] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
        positions[v * 3] = cx + si * half; positions[v * 3 + 1] = y; positions[v * 3 + 2] = cz + sj * half;
        normals[v * 3] = 0; normals[v * 3 + 1] = 1; normals[v * 3 + 2] = 0;
        across[v * 2] = px; across[v * 2 + 1] = pz;
        shore[v] = cornerShore(c.i, c.j, si, sj);
        v++;
      }
      indices[idx++] = base; indices[idx++] = base + 1; indices[idx++] = base + 2;
      indices[idx++] = base; indices[idx++] = base + 2; indices[idx++] = base + 3;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('aPaddyAcross', new THREE.BufferAttribute(across, 2));
  geometry.setAttribute('aPaddyShore', new THREE.BufferAttribute(shore, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

export function createKamakuraPaddyWater(context, options = {}) {
  const search = context?.search || '';
  if (!paddyEnabled(search)) return null;
  const meta = context?.data?.meta;
  if (meta?.paddy?.water !== true) return null;
  const grid = meta.grid, surface = context?.data?.surface, terrain = context?.terrain;
  if (!grid || !(surface instanceof Uint8Array) || !terrain) return null;

  const settings = paddySettings(meta.paddy);
  const quality = context.quality || 'standard';
  const q = new URLSearchParams(search), debug = q.get('debug') === '1', colorDebug = q.get('paddydebug') === '1';
  // W2c-33f: meta.water_look.rows keeps rows in the far paddies (&paddyrows=0 / &waterlook=0 restore the plain rows).
  const rowsLook = rowsLookOn(waterLookOf(meta, search));
  const sheen = paddySheenEnabled(search);
  const now = options.now ?? (() => performance.now());
  const [x0, z0] = paddyOrigin(grid.width, grid.height, grid.cell_m);
  const prep = paddyGroups({
    width: grid.width, height: grid.height, cell: grid.cell_m, surface,
    heightAt: (i, j) => terrain.heightAt(x0 + i * grid.cell_m, z0 + j * grid.cell_m),
    depth_m: settings.depth_m,
  });

  const sky = context.atmosphere?.atmosphere?.params || KAMAKURA_TIMES[atmosphereOptions(search).time] || EVENING_FALLBACK;
  // The sun on the water is the sun in the sky: like the sea, a moved or hidden disc replaces the light's own direction.
  const disc = context.disc ?? null;
  const sunDir = disc ? new THREE.Vector3().fromArray(disc.dir).normalize()
    : context.sunDir?.clone ? context.sunDir.clone().normalize() : new THREE.Vector3(0.5, 0.17, 0.85).normalize();
  const group = new THREE.Group(); group.name = 'kamakura-paddy-water';
  let step = 0, policy = paddyPolicy(quality, step), disposed = false, paused = false;
  const stripeBounds = (p, reach = p.rangeM) => p.instances && reach > 0 ? [Math.max(0, reach - 10), reach] : [-2, -1];
  const [stripeStart, stripeFull] = stripeBounds(policy);

  const farCover = paddyCover(settings.rows_m);
  const waterUniforms = {
    uPaddyTime: { value: 0 },
    uPaddyRowM: { value: settings.rows_m },
    uPaddyCover: { value: new THREE.Vector2(farCover.side, farCover.top) },
    uPaddyStripeStart: { value: stripeStart },
    uPaddyStripeFull: { value: stripeFull },
    uPaddyDebug: { value: colorDebug ? 1 : 0 },
    uPaddyDay: { value: Math.max(0.28, Math.min(1, (context.sunDir?.y ?? sunDir.y) / 0.7)) }, // the sea's measure of daylight, for the rows' own green
    uPaddySun: { value: new THREE.Color(disc && !disc.enabled ? 0x000000 : sky.sunColor || EVENING_FALLBACK.sunColor) },
    uPaddySkyHorizon: { value: new THREE.Color(sky.horizon || EVENING_FALLBACK.horizon) },
    uPaddySkyCool: { value: new THREE.Color(sky.hazeCool || sky.fogColor || EVENING_FALLBACK.hazeCool) },
    uPaddySkyWarm: { value: new THREE.Color(sky.hazeWarm || sky.horizon || EVENING_FALLBACK.hazeWarm) },
    SUN_DIR_W: { value: sunDir },
  };
  if (sheen) {
    waterUniforms.uPaddySkyMid = { value: new THREE.Color(sky.mid || sky.hazeCool || EVENING_FALLBACK.hazeCool) };
    waterUniforms.uPaddySkyZenith = { value: new THREE.Color(sky.zenith || sky.mid || sky.hazeCool || EVENING_FALLBACK.hazeCool) };
  }

  let waterMesh = null, seedlingMesh = null;
  const riceUniforms = {
    uPaddyTime: context.wind?.uTime || { value: 0 },
    uPaddyWind: context.wind?.uWind || { value: 1 },
    uPaddyWindDir: context.wind?.uWindDir || { value: new THREE.Vector2(1, 0) },
    uPaddyRange: { value: policy.rangeM },
    uPaddyViewer: { value: new THREE.Vector3() },
    uPaddyDebug: { value: colorDebug ? 1 : 0 },
  };
  const ownWind = !context.wind?.uTime;

  const baseCapacity = quality === 'light' ? PADDY.lightCapacity : PADDY.capacity;
  const buckets = new Map(), allCells = [];
  if (prep.groups.length > 0) {
    const waterGeo = buildWaterGeometry(prep.groups);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.16, metalness: 0.0, transparent: true, opacity: 1,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, envMapIntensity: 0.5,
    });
    waterMat.fog = true;
    waterMat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, waterUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + PADDY_WATER_VERTEX_PARS)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + PADDY_WATER_VERTEX_BODY);
      const light = sheen ? PADDY_WATER_LIGHT.replace(PADDY_SHEEN_ANCHOR, () => PADDY_SHEEN_LIGHT + PADDY_SHEEN_ANCHOR) : PADDY_WATER_LIGHT;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + PADDY_WATER_FRAGMENT_PARS + (sheen ? PADDY_SHEEN_PARS : ''))
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + PADDY_WATER_COLOR)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + PADDY_WATER_NORMAL)
        .replace('#include <opaque_fragment>', light + '\n#include <opaque_fragment>');
      if (rowsLook) applyWaterLookSwaps(shader, 'paddy', [['fragmentShader', PADDY_ROWS_PLAIN_GLSL, PADDY_ROWS_COARSE_GLSL]]);
    };
    waterMat.customProgramCacheKey = () => 'kamakura-paddy-water-v2' + (rowsLook ? '-rows-33f' : '') + (sheen ? '-sheen-40' : '');
    waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.name = 'kamakura-paddy-water';
    waterMesh.renderOrder = 2;
    waterMesh.castShadow = false;
    waterMesh.receiveShadow = false;
    waterMesh.updateMatrix();
    waterMesh.matrixAutoUpdate = false;
    group.add(waterMesh);

    const tuftGeo = paddyTuftGeometry();
    const riceMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, fog: true });
    riceMat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, riceUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + PADDY_RICE_VERTEX_PARS)
        .replace('#include <begin_vertex>', PADDY_RICE_VERTEX_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + PADDY_RICE_FRAGMENT_PARS)
        .replace('#include <opaque_fragment>', PADDY_RICE_FRAGMENT_LIGHT + '\n#include <opaque_fragment>');
    };
    riceMat.customProgramCacheKey = () => 'kamakura-paddy-rice-v1';
    seedlingMesh = new THREE.InstancedMesh(tuftGeo, riceMat, baseCapacity);
    seedlingMesh.name = 'kamakura-paddy-rice';
    seedlingMesh.count = 0;
    seedlingMesh.visible = false;
    seedlingMesh.frustumCulled = false;
    seedlingMesh.castShadow = false;
    seedlingMesh.receiveShadow = false;
    seedlingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(seedlingMesh);

    for (const g of prep.groups) {
      for (const c of g.cells) {
        const x = g.x0 + c.i * g.cell, z = g.z0 + c.j * g.cell;
        const entry = { group: g, i: c.i, j: c.j, x, z, key: `${c.i},${c.j}` };
        allCells.push(entry);
        const bk = `${Math.floor(x / BUCKET_M)},${Math.floor(z / BUCKET_M)}`;
        let list = buckets.get(bk);
        if (!list) buckets.set(bk, list = []);
        list.push(entry);
      }
    }
  }
  context.scene?.add(group);

  const built = new Map(), queue = [], free = [];
  let activeCap = Math.min(baseCapacity, policy.capacity), used = 0, planX = Infinity, planZ = Infinity, job = null, dirty = false;
  // reachTarget: how far the pool can pay for seedlings from where the viewer stands. reachM follows it at a walking pace, and
  // the seedlings' fade and the shader's rows both key off reachM, so a change of reach is a slide and not a pop.
  const perCell = paddyTuftsPerCell(grid.cell_m, settings.rows_m);
  let reachTarget = policy.rangeM, reachM = policy.rangeM, snapReach = true;
  const matrix = new THREE.Matrix4(), quat = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), posV = new THREE.Vector3(), scaleV = new THREE.Vector3();

  function applyReach() {
    riceUniforms.uPaddyRange.value = reachM;
    const [s0, s1] = stripeBounds(policy, reachM);
    waterUniforms.uPaddyStripeStart.value = s0;
    waterUniforms.uPaddyStripeFull.value = s1;
  }
  function resetPool() {
    built.clear(); queue.length = 0; job = null; free.length = 0; used = 0; planX = Infinity; planZ = Infinity; dirty = false;
    activeCap = Math.min(baseCapacity, policy.capacity);
    reachTarget = reachM = policy.rangeM; snapReach = true;
    for (let i = activeCap - 1; i >= 0; i--) free.push(i);
    if (seedlingMesh) { seedlingMesh.count = 0; seedlingMesh.visible = false; }
  }
  resetPool();

  function releaseSlot(slot) {
    if (slot < 0 || !seedlingMesh) return;
    seedlingMesh.setMatrixAt(slot, ZERO_SCALE);
    free.push(slot); used--; dirty = true;
  }
  function evictCell(entry) {
    for (const slot of entry.slots) releaseSlot(slot);
    built.delete(entry.key);
  }
  // Frees places for a nearer cell: the farthest cells that hold seedlings go first, and never one nearer than `beyond`.
  function makeRoom(need, beyond, x, z) {
    while (free.length < need) {
      let farthest = null, best = beyond;
      for (const c of built.values()) {
        if (!c.slots.length) continue;
        const d = Math.hypot(c.x - x, c.z - z);
        if (d > best) { best = d; farthest = c; }
      }
      if (!farthest) return;
      evictCell(farthest);
    }
  }
  function placeTuft(tuft, level) {
    if (!free.length || !seedlingMesh) return -1;
    const slot = free.pop(); used++;
    // Rooted just under the water; where the mud stands above the water (a basin is level to within unevenM) on the mud.
    posV.set(tuft.x, Math.max(level - 0.02, terrain.heightAt(tuft.x, tuft.z) - 0.01), tuft.z);
    quat.setFromAxisAngle(up, tuft.yaw);
    scaleV.set(1, tuft.h, 1);
    matrix.compose(posV, quat, scaleV);
    seedlingMesh.setMatrixAt(slot, matrix);
    seedlingMesh.count = Math.max(seedlingMesh.count, slot + 1);
    dirty = true;
    return slot;
  }
  function plan(x, z, yaw) {
    planX = x; planZ = z; queue.length = 0;
    const full = policy.rangeM + grid.cell_m, near = [];
    const bx0 = Math.floor((x - full) / BUCKET_M), bx1 = Math.floor((x + full) / BUCKET_M);
    const bz0 = Math.floor((z - full) / BUCKET_M), bz1 = Math.floor((z + full) / BUCKET_M);
    for (let bz = bz0; bz <= bz1; bz++) for (let bx = bx0; bx <= bx1; bx++) {
      const list = buckets.get(`${bx},${bz}`);
      if (!list) continue;
      for (const cell of list) {
        const dx = cell.x - x, dz = cell.z - z, d = Math.hypot(dx, dz);
        if (d <= full) near.push({ cell, dx, dz, d });
      }
    }
    near.sort((a, b) => a.d - b.d);
    reachTarget = paddyReach(near.map(n => n.d), { capacity: activeCap, perCell, rangeM: policy.rangeM, cell: grid.cell_m });
    if (snapReach) { reachM = reachTarget; snapReach = false; applyReach(); }
    // Cells past a reach that has just shortened stay until reachM has faded them out.
    const evictR = Math.max(reachTarget, reachM) + grid.cell_m + 8;
    for (const c of built.values()) if (Math.hypot(c.x - x, c.z - z) > evictR) evictCell(c);
    if (job && Math.hypot(job.cell.x - x, job.cell.z - z) > evictR) {
      for (const s of job.slots) releaseSlot(s);
      job = null;
    }
    const reach = reachTarget + grid.cell_m * PADDY.edge, fx = -Math.sin(yaw || 0), fz = -Math.cos(yaw || 0);
    for (const n of near) {
      if (n.d > reach) break;
      if (built.has(n.cell.key) || job?.cell.key === n.cell.key) continue;
      queue.push({ cell: n.cell, priority: n.d - (n.dx * fx + n.dz * fz) * 0.25 });
    }
    queue.sort((a, b) => a.priority - b.priority);
  }

  function inspect() {
    return {
      groups: { found: prep.found, active: prep.groups.length, skipped: prep.skipped, skippedSmall: prep.skippedSmall, skippedUneven: prep.skippedUneven },
      waterTriangles: prep.waterTriangles,
      instances: used,
      draws: (waterMesh?.visible ? 1 : 0) + (seedlingMesh?.visible ? 1 : 0),
      policy: { ...policy },
      settings: { ...settings },
      cells: { total: allCells.length, built: built.size, pending: queue.length + (job ? 1 : 0) },
      reach: { targetM: reachTarget, nowM: reachM },
    };
  }
  if (debug) globalThis.__kzPaddy = inspect;

  return {
    group, waterMesh, seedlingMesh, waterUniforms, riceUniforms,
    update(frame) {
      if (disposed || paused) return;
      const t = frame?.time ?? 0;
      waterUniforms.uPaddyTime.value = t;
      if (ownWind) {
        riceUniforms.uPaddyTime.value = t;
        riceUniforms.uPaddyWind.value = frame?.wind ?? 1;
        if (frame?.windDir) riceUniforms.uPaddyWindDir.value.set(frame.windDir[0], frame.windDir[1]);
      }
      const p = frame?.pos;
      if (!p || !seedlingMesh || !policy.instances || policy.rangeM <= 0) return;
      const x = p.x, z = p.z;
      riceUniforms.uPaddyViewer.value.set(x, p.y ?? 0, z);
      if (Math.hypot(x - planX, z - planZ) >= 4) plan(x, z, frame.yaw);
      if (reachM !== reachTarget) {
        const stepM = PADDY.reachSpeedM * Math.max(0, Math.min(0.1, frame.dt ?? 0));
        reachM += Math.max(-stepM, Math.min(stepM, reachTarget - reachM));
        applyReach();
      }
      const start = now();
      let ops = 0, completed = 0;
      while (ops < PADDY.work && completed < PADDY.cellsPerFrame && now() - start < PADDY.budgetMs) {
        if (!job) {
          const next = queue.shift();
          if (!next) break;
          const tufts = paddyTuftsInCell(next.cell.group, next.cell.i, next.cell.j, settings.rows_m);
          ops += 8;
          // A cell past the reach is free to take; one inside it only when it lies clearly farther than the new cell.
          if (tufts.length > free.length) makeRoom(tufts.length, Math.min(Math.hypot(next.cell.x - x, next.cell.z - z) + 6, reachTarget + grid.cell_m * PADDY.edge), x, z);
          // Still short: the pool is full of nearer cells. No cell is left half planted; the next plan asks again.
          if (tufts.length > free.length) { queue.length = 0; break; }
          job = { cell: next.cell, tufts, cursor: 0, slots: [] };
        }
        const end = Math.min(job.tufts.length, job.cursor + PADDY.tuftsPerCommit);
        for (; job.cursor < end; job.cursor++) {
          const slot = placeTuft(job.tufts[job.cursor], job.cell.group.level);
          if (slot >= 0) job.slots.push(slot);
          ops++;
        }
        if (job.cursor >= job.tufts.length) {
          built.set(job.cell.key, { key: job.cell.key, x: job.cell.x, z: job.cell.z, slots: job.slots });
          job = null; completed++;
        }
      }
      if (dirty) {
        seedlingMesh.instanceMatrix.needsUpdate = true;
        dirty = false;
      }
      seedlingMesh.visible = policy.instances && used > 0;
    },
    setAdapt(next) {
      if (disposed) return;
      step = Math.max(0, Math.min(3, next | 0));
      policy = paddyPolicy(quality, step);
      resetPool();
      applyReach();
    },
    setPaused(on) { paused = !!on; },
    debugText() { return disposed ? '' : `田 ${prep.groups.length}面 稲${(used / 1000).toFixed(1)}k${step >= 3 ? ' 縞のみ' : ''}`; },
    dispose() {
      if (disposed) return; disposed = true;
      group.removeFromParent();
      if (waterMesh) { waterMesh.geometry.dispose(); waterMesh.material.dispose(); }
      if (seedlingMesh) { seedlingMesh.geometry.dispose(); seedlingMesh.material.dispose(); seedlingMesh.dispose(); }
      built.clear(); queue.length = 0; free.length = 0; job = null;
      if (globalThis.__kzPaddy === inspect) delete globalThis.__kzPaddy;
    },
  };
}
