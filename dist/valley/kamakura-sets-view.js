// Optional camp and village sets layer: up to 8 fixed batches, shared wind cloth sway, shader LOD, colliders and debug reader.
import * as THREE from '../vendor/three.module.min.js';
import { SETS as S, setsEnabled, setsLook, setsPlacementBatches, setsPolicy } from './kamakura-sets.js';
import { buildSetsGeometries, setsInstanceColor, setsLogWood } from './kamakura-sets-kit.js';
import { GUST_GLSL } from './kamakura-gust.js';
import { addColliderCircles, buildColliders } from './collision.js';

export const SETS_ATTRIBUTE_SLOTS = 12; // max vertex-attribute slots per sets program (WebGL guarantees 16; mat4 uses 4).

export const SETS_SHADER_PARS = `
uniform vec3 uSetsViewer;
uniform float uSetsNear, uSetsFar;
attribute vec3 aSetsCenter;
#ifdef SETS_CLOTH
uniform float uTime, uWind;
uniform vec2 uWindDir;
attribute vec4 aSetsWind;
attribute float aSetsLift;
varying float vSetsLift;
${GUST_GLSL}
#endif
#ifdef SETS_EMBER
uniform float uTime;
varying float vSetsEmber;
#endif
`;

export const SETS_BEGIN_VERTEX = `
vec3 transformed = vec3(position);
float setsDist = distance(aSetsCenter, uSetsViewer);
float setsNear = 1.0 - step(uSetsNear, setsDist);
#ifdef SETS_FAR
float setsVis = 1.0 - setsNear;
#else
float setsVis = setsNear;
#endif
// Set pieces are a designed layout, so only distance culls them: the colliders never thin out, and neither may the drawing.
setsVis *= 1.0 - step(uSetsFar, setsDist);
#ifdef SETS_CLOTH
vSetsLift = aSetsLift;
float setsAmp = aSetsWind.x;
if (setsAmp > 0.0001) {
  float setsGust = kzGustBand(aSetsCenter.xz, uTime, uWindDir);
  float setsStrength = uWind * (0.45 + 0.85 * setsGust);
  float setsPhase = aSetsWind.z - uTime * 3.4 + (aSetsCenter.x * 0.23 + aSetsCenter.z * 0.19);
  float setsWave = sin(setsPhase) * 0.65 + sin(setsPhase * 1.9 + 1.1) * 0.35;
  float setsBillow = setsAmp * setsStrength * (0.35 + 0.45 * setsWave);
  vec2 setsCross = vec2(-uWindDir.y, uWindDir.x);
  float setsRipple = aSetsWind.y * setsStrength * sin(setsPhase * 1.6 + position.y * 2.8);
  transformed.xz += uWindDir * setsBillow * aSetsWind.w + setsCross * setsRipple;
  transformed.y += (1.0 - aSetsWind.w) * setsAmp * setsStrength * setsWave * 0.55 - aSetsWind.w * abs(setsBillow) * 0.12;
}
#endif
#ifdef SETS_EMBER
float setsSeed = fract(sin(dot(aSetsCenter.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
vSetsEmber = 0.82 + 0.24 * sin(uTime * 2.6 + setsSeed) + 0.14 * sin(uTime * 5.3 + setsSeed * 2.1);
#endif
#ifdef SETS_INSTANCED
transformed *= setsVis;
#else
transformed = mix(aSetsCenter, transformed, setsVis);
#endif
`;

export const SETS_EMBER_FRAGMENT = `
#ifndef SETS_MASK
diffuseColor.rgb *= vSetsEmber;
#endif
`;

// Cloth with a lift (the nobori of &clothband, W2c-42), seen from the side away from the sun: that side faces away from
// the sun and lies in the cloth's own shadow, and took only the sky's blue light, so that a banner with the sun beside or
// behind it read as a pale blue board. It takes the sun as a cloth whose normal leans toward the sky by the lift would
// (1 = 45 degrees), unshadowed, as light through thin cloth. The side toward the sun is lit as before. The soft light
// fades in over the first 0.1 (of the cosine) past edge-on, so that the cloth shows no line where the sun's direction
// crosses its plane (a step there was found by the W2c-42 review). (The sun is the first directional light: it casts the
// shadows, which three.js puts first, and it is added before the fill light.)
export const SETS_CLOTH_FRAGMENT_PARS = `
varying float vSetsLift;
`;
export const SETS_CLOTH_LIGHT = `
#if NUM_DIR_LIGHTS > 0 && ! defined( SETS_MASK )
float setsFacing = dot(normal, directionalLights[0].direction);
if (vSetsLift > 0.0 && setsFacing < 0.0) {
  vec3 setsSoft = normalize(normal + vSetsLift * normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
  float setsBack = 1.0 - smoothstep(-0.1, 0.0, setsFacing);
  reflectedLight.directDiffuse += setsBack * saturate(dot(setsSoft, directionalLights[0].direction)) * directionalLights[0].color * BRDF_Lambert(material.diffuseColor);
}
#endif
`;

export function installSetsShader(material, uniforms, mode, far = false, debug = false) {
  material.defines = {
    ...material.defines,
    ...(mode === 'instanced' ? { SETS_INSTANCED: 1 } : {}),
    ...(mode === 'cloth' ? { SETS_CLOTH: 1 } : {}),
    ...(mode === 'ember' ? { SETS_EMBER: 1 } : {}),
    ...(far ? { SETS_FAR: 1 } : {}),
    ...(debug ? { SETS_MASK: 1 } : {}),
  };
  material.onBeforeCompile = shader => {
    for (const hook of ['common', 'begin_vertex']) {
      if (!shader.vertexShader.includes('#include <' + hook + '>')) throw new Error('Sets shader hook missing: ' + hook);
    }
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + SETS_SHADER_PARS)
      .replace('#include <begin_vertex>', SETS_BEGIN_VERTEX);
    if (mode === 'ember') {
      if (!shader.fragmentShader.includes('#include <color_fragment>')) throw new Error('Sets shader hook missing: color_fragment');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vSetsEmber;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + SETS_EMBER_FRAGMENT);
    }
    // Lit cloth only: the debug (basic) and depth programs take no light.
    if (mode === 'cloth' && shader.fragmentShader.includes('#include <lights_fragment_end>')) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + SETS_CLOTH_FRAGMENT_PARS)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + SETS_CLOTH_LIGHT);
    }
  };
  material.customProgramCacheKey = () => `sets-${mode}-${+far}-${+debug}-2`;
}

// Register oriented box colliders into the shared collision index and remove only our own on dispose.
export function addSetsBoxes(col, boxes) {
  if (!boxes.length) return () => {};
  const own = buildColliders({ bounds: col.bounds, extraBoxes: boxes }), owned = new Set(own.boxes);
  for (const b of own.boxes) col.boxes.push(b);
  for (const [key, list] of own.grid) {
    if (col.grid.has(key)) for (const b of list) col.grid.get(key).push(b);
    else col.grid.set(key, list);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    let write = 0;
    for (const b of col.boxes) if (!owned.has(b)) col.boxes[write++] = b;
    col.boxes.length = write;
    for (const key of own.grid.keys()) {
      const next = col.grid.get(key)?.filter(b => !owned.has(b));
      if (next?.length) col.grid.set(key, next);
      else col.grid.delete(key);
    }
  };
}

const PART_LISTS = ['logs', 'bales', 'solids', 'wallParts', 'cloth', 'embers', 'farSolids', 'farWalls', 'circles', 'boxes'];

export function createKamakuraSets(context) {
  if (!setsEnabled(context.search) || !context.data?.sets) return null;
  const q = new URLSearchParams(context.search), debug = q.get('setsdebug') === '1';
  if (debug) context.post?.setAdapt?.(2);
  const group = new THREE.Group();
  group.name = 'kamakura-sets';
  context.scene.add(group);

  const job = setsPlacementBatches(context.data.sets, context.terrain, setsLook(context.search));
  const batches = [], viewer = new THREE.Vector3();
  const sharedWind = !!(context.wind?.uTime && context.wind?.uWind && context.wind?.uWindDir);
  const windUniforms = sharedWind
    ? { uTime: context.wind.uTime, uWind: context.wind.uWind, uWindDir: context.wind.uWindDir }
    : { uTime: { value: 0 }, uWind: { value: 1 }, uWindDir: { value: new THREE.Vector2(1, 0) } };
  let step = 0;
  const policy = setsPolicy(context.quality, step);
  const uniforms = {
    uSetsViewer: { value: viewer },
    uSetsNear: { value: policy.near },
    uSetsFar: { value: policy.far },
    ...windUniforms,
  };

  const drawn = { near: 0, far: 0, triangles: 0, nearTriangles: 0, farTriangles: 0, draws: 0 };
  const submitted = { nearTriangles: 0, farTriangles: 0, draws: 0 };
  const colliderStats = { circles: 0, boxes: 0, total: 0 };
  const work = { distanceTests: 0 };
  let result = null, ready = false, started = false, disposed = false, paused = false;
  let releaseCircles = null, releaseBoxes = null, nearestIndex = -1, nearestDistance = Infinity, text = '陣 配置中';
  let hasWallLogs = false, hasBales = false, hasCloth = false, hasEmbers = false;

  function addBatch(tag, mode, far, geometry, items = null, fillMatrix = null) {
    if (!geometry) return;
    const isBasic = debug || mode === 'ember';
    const material = isBasic
      ? new THREE.MeshBasicMaterial({ vertexColors: true, fog: !debug, toneMapped: !debug, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    material.forceSinglePass = true;
    installSetsShader(material, uniforms, mode, far, debug);
    const instanced = mode === 'instanced';
    const mesh = instanced ? new THREE.InstancedMesh(geometry, material, items.length) : new THREE.Mesh(geometry, material);
    mesh.name = `sets-${tag}-${far ? 'far' : 'near'}`;
    mesh.frustumCulled = false;
    mesh.visible = false;
    const casts = !far && mode !== 'ember';
    mesh.castShadow = casts;
    mesh.receiveShadow = !far && mode !== 'ember';
    if (casts) {
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
      installSetsShader(mesh.customDepthMaterial, uniforms, mode, far, debug);
    }
    if (instanced) {
      const centers = new Float32Array(items.length * 3);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        centers[i * 3] = it.cx; centers[i * 3 + 1] = it.cy; centers[i * 3 + 2] = it.cz;
        fillMatrix(mesh, i, it);
        mesh.setColorAt(i, setsInstanceColor(it.type, it.tint, debug));
      }
      geometry.setAttribute('aSetsCenter', new THREE.InstancedBufferAttribute(centers, 3));
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    const perUnit = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
    const totalTris = perUnit * (instanced ? items.length : 1);
    group.add(mesh);
    batches.push({ tag, mode, far, mesh, totalTris });
  }

  function build() {
    const built = buildSetsGeometries(result, { debug, logWood: setsLogWood(context.search) });
    const dummy = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();

    addBatch('log', 'instanced', false, built.log, result.logs, (mesh, i, it) => {
      dir.set(it.dx, it.dy, it.dz);
      dummy.position.set(it.x, it.y, it.z);
      dummy.quaternion.setFromUnitVectors(up, dir);
      dummy.scale.set(it.diameter, it.len, it.diameter);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    addBatch('bale', 'instanced', false, built.bale, result.bales, (mesh, i, it) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rotX || 0, it.rotY || 0, it.rotZ || 0, 'YXZ');
      const k = it.s ?? 1; // bales of a cart or stack built larger (W2c-41)
      dummy.scale.set(k, k, k);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    addBatch('solid', 'merged', false, built.solidNear);
    addBatch('wall', 'merged', false, built.wallNear);
    addBatch('cloth', 'cloth', false, built.clothNear);
    addBatch('ember', 'ember', false, built.emberNear);
    addBatch('solid', 'merged', true, built.solidFar);
    addBatch('wall', 'merged', true, built.wallFar);

    submitted.nearTriangles = built.stats.nearTriangles;
    submitted.farTriangles = built.stats.farTriangles;
    submitted.draws = batches.length;
    hasWallLogs = result.logs.length > 0;
    hasBales = result.bales.length > 0;
    hasCloth = result.cloth.length > 0;
    hasEmbers = result.embers.length > 0;

    if (context.colliders) {
      if (result.circles.length) releaseCircles = addColliderCircles(context.colliders, result.circles);
      if (result.boxes.length) releaseBoxes = addSetsBoxes(context.colliders, result.boxes);
      colliderStats.circles = result.circles.length;
      colliderStats.boxes = result.boxes.length;
      colliderStats.total = result.circles.length + result.boxes.length;
    }
    text = `陣 物${result.items.length}・柵${result.wallCount}`;
    // Geometry, instance matrices and colliders now own their data. A large camp holds hundreds of thousands of part records,
    // so drop them; only counts, items, anchors and work stay for update() and inspect().
    for (const key of PART_LISTS) result[key] = [];
  }

  function inspect() {
    let nearest = null;
    if (nearestIndex >= 0 && result?.anchors[nearestIndex]) {
      const a = result.anchors[nearestIndex];
      nearest = { type: a.type, distance: nearestDistance, bearing: (Math.atan2(a.x - viewer.x, viewer.z - a.z) * 180 / Math.PI + 360) % 360 };
    }
    return {
      ready,
      counts: result ? { ...result.counts } : {},
      items: result?.items.length ?? 0,
      walls: result?.wallCount ?? 0,
      drawn: { ...drawn },
      submitted: { ...submitted },
      policy: { near: uniforms.uSetsNear.value, far: uniforms.uSetsFar.value, quality: context.quality || 'standard', step },
      colliders: { ...colliderStats },
      nearest,
      work: { ...(result?.work || {}), ...work },
      // Prepared part records still referenced after the build; stays 0 once ready (a leak guard for tests).
      retainedParts: result ? PART_LISTS.reduce((n, key) => n + result[key].length, 0) : 0,
    };
  }
  if (q.get('debug') === '1') globalThis.__kzSets = inspect;

  return {
    update(frame) {
      if (disposed || paused) return;
      if (!started) { started = true; return; }
      if (!ready) {
        const next = job.next();
        result = next.value;
        if (!next.done) return;
        build();
        ready = true;
      }
      const pos = frame?.camera?.position || context.camera?.position || frame?.pos;
      if (pos) viewer.set(pos.x, pos.y ?? 0, pos.z);
      if (!sharedWind && frame) {
        if (Number.isFinite(frame.time)) windUniforms.uTime.value = frame.time;
        if (Number.isFinite(frame.wind)) windUniforms.uWind.value = frame.wind;
        if (frame.windDir) windUniforms.uWindDir.value.set(frame.windDir[0], frame.windDir[1]);
      }
      const nearD = uniforms.uSetsNear.value, farD = uniforms.uSetsFar.value;
      drawn.near = 0; drawn.far = 0; drawn.triangles = 0; drawn.nearTriangles = 0; drawn.farTriangles = 0; drawn.draws = 0;
      work.distanceTests = 0;
      nearestIndex = -1; nearestDistance = Infinity;
      let itemNear = 0, itemFar = 0, wallNear = 0, wallFar = 0, clothNear = 0, emberNear = 0, baleNear = 0, logNear = 0;
      const anchors = result.anchors;
      for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i];
        work.distanceTests++;
        const d = Math.hypot(a.x - viewer.x, a.y - viewer.y, a.z - viewer.z);
        if (d >= farD) continue;
        if (d < nearestDistance) { nearestDistance = d; nearestIndex = i; }
        if (d < nearD) {
          drawn.near++;
          if (a.kind === 'wall') {
            if (a.type !== 'stakes') wallNear++;
            if (a.type === 'palisade' || a.type === 'stakes') logNear++;
            if (a.type === 'curtain') clothNear++;
          } else {
            itemNear++;
            if (a.type === 'bales' || a.type === 'cart') baleNear++;
            if (a.type === 'banner' || a.type === 'tent' || a.type === 'shrine' || a.type === 'shimenawa') clothNear++;
            if (a.type === 'campfire') emberNear++;
          }
        } else {
          drawn.far++;
          if (a.kind === 'wall') wallFar++;
          else itemFar++;
        }
      }
      for (let i = 0; i < batches.length; i++) {
        const b = batches[i];
        let show = false;
        const tris = b.totalTris;
        if (b.tag === 'log') show = logNear > 0 && hasWallLogs;
        else if (b.tag === 'bale') show = baleNear > 0 && hasBales;
        else if (b.tag === 'solid' && !b.far) show = itemNear > 0;
        else if (b.tag === 'wall' && !b.far) show = wallNear > 0;
        else if (b.tag === 'cloth') show = clothNear > 0 && hasCloth;
        else if (b.tag === 'ember') show = emberNear > 0 && hasEmbers;
        else if (b.tag === 'solid' && b.far) show = itemFar > 0;
        else if (b.tag === 'wall' && b.far) show = wallFar > 0;
        b.mesh.visible = show;
        if (show) {
          drawn.draws++;
          drawn.triangles += tris;
          if (b.far) drawn.farTriangles += tris;
          else drawn.nearTriangles += tris;
        }
      }
    },
    setAdapt(next) {
      step = Math.max(0, Math.min(3, Number.isFinite(next) ? next : 0));
      const p = setsPolicy(context.quality, step);
      uniforms.uSetsNear.value = p.near;
      uniforms.uSetsFar.value = p.far;
    },
    setPaused(on) { paused = !!on; },
    debugText() { return disposed ? '' : text; },
    dispose() {
      if (disposed) return;
      disposed = true;
      job.return();
      releaseCircles?.(); releaseCircles = null;
      releaseBoxes?.(); releaseBoxes = null;
      group.removeFromParent();
      for (const b of batches) {
        b.mesh.dispose?.();
        b.mesh.geometry.dispose();
        b.mesh.material.dispose();
        b.mesh.customDepthMaterial?.dispose();
      }
      if (globalThis.__kzSets === inspect) delete globalThis.__kzSets;
    },
  };
}
