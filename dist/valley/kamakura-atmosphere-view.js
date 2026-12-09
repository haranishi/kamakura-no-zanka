// Own the existing atmosphere without changing the valley implementation.
import * as THREE from 'three';
import { LEGACY_ATMOS as ATMOS, installFog, createAtmosphere, skyMaterial } from './atmosphere.js';
import { atmosphereOptions, atmospherePolicy, kamakuraAtmosphere, eveningEnabled, isEveningLike, visualSun, SUN_DISC, CLOUDS2, CLOUDS2_GLSL, clouds2Enabled, duskAirEnabled } from './kamakura-atmosphere.js';
import { SKY_HEAP, SKY_HEAP_GLSL, heapRows } from './kamakura-sky-heap.js';
import { SCALES } from './kamakura-adapt.js';
import { FLIGHT_SHADOW, createFlightShadowState, flightShadowBox, flightShadowEnabled } from './kamakura-flight-shadow.js';
import { contactShadowChunk, softShadowEnabled } from './kamakura-shadow.js';
// An optional sky factory keeps the shared valley sky byte-identical when omitted.
export function kamakuraSkyMaterial(a, time, disc, dusk = false, debug = false, clouds = null) {
  const m = skyMaterial(a, time);
  if (!disc) return lowCloudMaterial(m, clouds);
  const C = SUN_DISC, radius = C.diameterDeg * Math.PI / 360;
  Object.assign(m.uniforms, {
    uDiscDir: { value: new THREE.Vector3(...disc.dir) }, uDiscRadius: { value: radius },
    uDiscHalo: { value: radius * C.haloRadius }, uDiscGain: { value: disc.enabled ? C.radiance : 0 },
    uDiscHaloGain: { value: disc.enabled ? C.haloGain : 0 }, uDiscDebug: { value: +debug },
  });
  const old = 'col += sunColor * (pow(sd, 5.0) * 0.20 + pow(sd, 40.0) * 0.55);';
  const core = 'col += sunColor * 22.0 * smoothstep(0.99965, 0.9999, sd);';
  const end = 'col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;';
  for (const mark of [old, core, end]) if (!m.fragmentShader.includes(mark)) throw new Error('Sky sun anchor missing');
  m.fragmentShader = m.fragmentShader.replace('uniform float uTime;', `uniform float uTime;
    uniform vec3 uDiscDir; uniform float uDiscRadius; uniform float uDiscHalo; uniform float uDiscGain; uniform float uDiscHaloGain; uniform float uDiscDebug;`)
    .replace(old, '').replace(core, '')
    .replace(end, `float separation = length(d - uDiscDir);
      float discEdge = max(fwidth(separation), ${C.edgeRad.toFixed(8)});
      float discCore = 1.0 - smoothstep(uDiscRadius-discEdge, uDiscRadius+discEdge, separation);
      float discHalo = pow(1.0-smoothstep(0.0,uDiscHalo,separation),2.0);
      col += sunColor * (discCore*uDiscGain + discHalo*uDiscHaloGain);
      if(uDiscDebug>.5 && uDiscGain>0.0) col = mix(col, discCore>.5 ? vec3(1.0,1.0,0.0) : vec3(1.0,0.0,1.0), max(discCore,discHalo));
      ${end}`);
  if (dusk) m.fragmentShader = m.fragmentShader.replace('mix(vec3(0.78, 0.74, 0.74), sunColor * 1.15,', 'mix(mid, horizon,');
  return lowCloudMaterial(m, clouds);
}
function lowCloudMaterial(m, clouds) {
  if (!clouds) return m;
  const C=CLOUDS2, end='col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;';
  if(!m.fragmentShader.includes(end))throw new Error('Sky cloud anchor missing');
  Object.assign(m.uniforms,{uClouds2:{value:clouds.gain},uClouds2Debug:{value:+clouds.debug},uCloudLayers:{value:clouds.layers??C.heightsDeg.length}});
  m.fragmentShader=m.fragmentShader.replace('void main(){',`uniform float uClouds2;uniform float uClouds2Debug;uniform float uCloudLayers;
${CLOUDS2_GLSL}
void main(){`)
    .replace(end,`float cloudHeight=degrees(asin(clamp(d.y,-1.0,1.0)));
      if(cloudHeight>${C.minDeg.toFixed(8)}&&cloudHeight<${C.maxDeg.toFixed(8)}){
      float cloudBearing=degrees(atan(d.x,-d.z));
      float cloudMask=cloudCoverage2(cloudBearing,cloudHeight,uTime,uCloudLayers,0.0);
      float cloudRim=cloudCoverage2(cloudBearing,cloudHeight,uTime,uCloudLayers,1.0)*${C.rimGain.toFixed(8)};
      float cloudSunward=max(0.0,dot(normalize(d.xz),normalize(sunDir.xz)));
      float cloudWarm=1.0-smoothstep(0.0,radians(${C.sunWidthDeg.toFixed(8)}),acos(clamp(cloudSunward,-1.0,1.0)));
      vec3 cloudShade=mix(mid,fogColor,${C.shadeMix.toFixed(8)})*${C.shadeGain.toFixed(8)};
      vec3 cloudLit=mix(horizon,sunColor,cloudWarm)*${C.warmGain.toFixed(8)};
      vec3 cloudColour=mix(cloudShade,cloudLit,clamp(cloudRim*cloudWarm,0.0,1.0));
      col=mix(col,cloudColour,cloudMask*${C.opacity.toFixed(8)}*uClouds2);
      if(uClouds2Debug>.5)col=mix(col,vec3(0.0,0.3,1.0),cloudMask*uClouds2);
      }
      ${end}`);
  return m;
}
export function skyHeapMaterial(m, sky, rows = SKY_HEAP.rows) {
  if (!sky) return m;
  const hasBlue = sky.blue > 1, hasHeap = sky.heap > 0;
  if (!hasBlue && !hasHeap) return m;
  const mainMark = 'void main(){';
  if (hasBlue) {
    const marks = [
      ['smoothstep(0.0, 0.22, h)', 'smoothstep(0.0, 0.22, h*uSkyBlue)'],
      ['smoothstep(0.12, 0.85, h)', 'smoothstep(0.12, 0.85, h*uSkyBlue)'],
      ['smoothstep(0.0, 0.09, abs(h))', 'smoothstep(0.0, 0.09, abs(h)*uSkyBlue)'],
    ];
    if (!m.fragmentShader.includes(mainMark) || marks.some(([old]) => !m.fragmentShader.includes(old))) {
      throw new Error('Sky blue anchor missing');
    }
    m.uniforms.uSkyBlue = { value: sky.blue };
    let shader = m.fragmentShader.replace(mainMark, `uniform float uSkyBlue;\n${mainMark}`);
    for (const [old, next] of marks) shader = shader.replace(old, next);
    m.fragmentShader = shader;
  }
  if (hasHeap) {
    const end = 'col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;';
    if (!m.fragmentShader.includes(mainMark) || !m.fragmentShader.includes(end)) {
      throw new Error('Sky heap anchor missing');
    }
    Object.assign(m.uniforms, { uSkyHeap: { value: sky.heap }, uSkyRows: { value: rows }, uSkyTurn: { value: sky.turn ?? 0 } });
    m.fragmentShader = m.fragmentShader
      .replace(mainMark, `uniform float uSkyHeap; uniform float uSkyRows; uniform float uSkyTurn;\n${SKY_HEAP_GLSL}\n${mainMark}`)
      .replace(end, `col = kzHeapApply(col, d, sunDir, sunColor, mid, zenith, hz, uTime, uSkyHeap, uSkyRows, uSkyTurn);\n      ${end}`);
  }
  return m;
}
const FOG_CHUNKS = ['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment'];

// The bundled PMREM generator exposes no owner through createAtmosphere. Capture
// its rendered geometry/materials and render targets during this synchronous call.
// No caller-owned objects/targets are passed through this renderer facade.
function captureRenderer(renderer, resources) {
  const previousTarget = renderer.getRenderTarget();
  const own = resource => {
    if (!resource || resources.has(resource)) return;
    resources.add(resource);
    resource.addEventListener('dispose', () => resources.delete(resource));
  };
  const render = (object, camera) => {
    object.traverse(o => { own(o.geometry); for (const m of [].concat(o.material || [])) own(m); });
    return renderer.render(object, camera);
  };
  const setRenderTarget = (target, ...args) => {
    if (target !== previousTarget) own(target);
    return renderer.setRenderTarget(target, ...args);
  };
  return new Proxy(renderer, { get(target, key) {
    if (key === 'render') return render;
    if (key === 'setRenderTarget') return setRenderTarget;
    const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
  } });
}
// W2c-9r1 light: inherited valley fog bands -> continuous distance/height haze.
// No fog planes are created; preserve the shared valley chunks and the legacy A/B.
export function installKamakuraFog(a, enhanced = true, evening = false) {
  installFog(a);
  if (!enhanced) return;
  const shader = THREE.ShaderChunk.fog_fragment;
  const start = shader.indexOf('    // 谷の壁にかかる霧の帯');
  const end = shader.indexOf('  #else', start);
  if (start < 0 || end < 0) throw new Error('Kamakura fog band boundary missing');
  THREE.ShaderChunk.fog_fragment = shader.slice(0, start) + shader.slice(end);
  if (evening) THREE.ShaderChunk.fog_pars_fragment = THREE.ShaderChunk.fog_pars_fragment
    .replace('smoothstep(0.93, 0.998, s) * 0.55', 'smoothstep(0.65, 0.995, s) * 0.55');
}
// sunPlace: where the map moves the sun to ({ turn, lift } in degrees); mapAir: how much it thickens the air ({ haze, mist });
// mapSky: the low cumulus rows and the blueness of a daylight sky ({ heap, blue, turn } from skyOf; null = the sky as it was).
export function createKamakuraAtmosphere({ scene, renderer, search = '', quality = 'standard', sunPlace = undefined, mapAir = undefined, mapSky = undefined }) {
  const cloudOn=clouds2Enabled(search), cloudDebug=new URLSearchParams(search).get('clouds2debug')==='1';
  const options = atmosphereOptions(search), resources = new Set(), before = new Set(scene.children);
  const previous = { background: scene.background, fog: scene.fog, environment: scene.environment, environmentIntensity: scene.environmentIntensity,
    shadowEnabled: renderer.shadowMap.enabled, shadowType: renderer.shadowMap.type };
  const shadowChunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  let shadowPatched = false;
  const fogChunks = Object.fromEntries(FOG_CHUNKS.map(k => [k, THREE.ShaderChunk[k]]));
  const state = { target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), level: renderer.getActiveMipmapLevel(),
    xr: renderer.xr.enabled, toneMapping: renderer.toneMapping, autoClear: renderer.autoClear };
  let atmosphere = null, disposed = false, installed = false, notice = '';
  let policy = atmospherePolicy(quality, options.enabled);
  const target = new THREE.Vector3(), forward = new THREE.Vector3();
  const flightBox = createFlightShadowState(), sunArray = [0,0,0];
  const flightEnabled = flightShadowEnabled(search), debug = new URLSearchParams(search).get('debug') === '1';
  let lastCamera = null, sunPreparationWork = 0;
  let usingFlightBox = false, adaptPolicy = {};
  const softAvailable = softShadowEnabled(search,quality);
  const air = { flying: false, shadow: flightBox, mist: { ready:false,enabled:false,strength:0,cells:0 }, cloud: { scale:1,strength:0,height:0 } };
  const debugClouds = () => ({enabled:cloudOn&&!!atmosphere,count:atmosphere?.sky.material.uniforms.uCloudLayers?.value??0,
    triangles:atmosphere?.sky.geometry.index.count/3||0,draws:atmosphere?1:0,addedDraws:0,preparationWork:0,
    nearest:{distance:atmosphere?.sky.geometry.parameters.radius??null,bearing:lastCamera?(Math.atan2(-lastCamera.matrixWorld.elements[8],lastCamera.matrixWorld.elements[10])*180/Math.PI+360)%360:null},strength:atmosphere?.sky.material.uniforms.uClouds2?.value??0});
  if(debug&&cloudOn)globalThis.__kzClouds2=debugClouds;
  const debugAir = () => air;
  const debugSun = () => {
    const u = atmosphere?.sky.material.uniforms, dir = u?.uDiscDir?.value;
    return { enabled: !!u?.uDiscGain?.value, count: u?.uDiscGain?.value ? 1 : 0, triangles: atmosphere?.sky.geometry.index.count / 3 || 0,
      draws: atmosphere ? 1 : 0, addedDraws: 0, preparationWork: sunPreparationWork, step: Math.max(0, SCALES.indexOf(adaptPolicy.scale ?? 1)),
      nearest: { distance: lastCamera && dir ? atmosphere.sky.geometry.parameters.radius : null,
        bearing: dir ? (Math.atan2(dir.x, -dir.z) * 180 / Math.PI + 360) % 360 : null },
      lightDirection: sunDir?.toArray(), discDirection: dir?.toArray(), diameterDeg: SUN_DISC.diameterDeg, haloRadius: SUN_DISC.haloRadius };
  };
  if (debug) { globalThis.__kzAir = debugAir; globalThis.__kzSun = debugSun; }
  function release() {
    atmosphere?.sun.shadow.dispose();
    for (const object of [...scene.children]) if (!before.has(object)) {
      object.traverse(o => { if (o.geometry) resources.add(o.geometry); for (const m of [].concat(o.material || [])) resources.add(m); });
      object.removeFromParent();
    }
    for (const resource of [...resources]) resource.dispose(); resources.clear();
    Object.assign(scene, { background: previous.background, fog: previous.fog, environment: previous.environment, environmentIntensity: previous.environmentIntensity });
    renderer.shadowMap.enabled = previous.shadowEnabled; renderer.shadowMap.type = previous.shadowType;
    if (installed) for (const key of FOG_CHUNKS) THREE.ShaderChunk[key] = fogChunks[key];
    installed = false;
    if (shadowPatched) THREE.ShaderChunk.shadowmap_pars_fragment = shadowChunk;
    shadowPatched = false;
  }
  try {
    if (options.enabled) {
      const a = kamakuraAtmosphere(options.time, { ...ATMOS, sunDir: ATMOS.sunDir.toArray() }, eveningEnabled(search), quality === 'light' ? .55 : 1, sunPlace, { ...mapAir, legacyDusk: !duskAirEnabled(search) });
      a.sunDir = new THREE.Vector3(...a.sunDir);
      installed = true; installKamakuraFog(a, eveningEnabled(search), isEveningLike(options.time)); // Before terrain, sea, houses and vegetation materials.
      scene.background = null;
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      const disc = visualSun(options.time, a.sunDir.toArray(), sunPlace);
      const skyHeap = mapSky && !isEveningLike(options.time) ? mapSky : null;
      atmosphere = createAtmosphere({ scene, renderer: captureRenderer(renderer, resources), quality, a,
        ...(disc || cloudOn || skyHeap ? { makeSky: (params, time) => {
          const material = kamakuraSkyMaterial(params, time, disc, options.time === 'dusk', new URLSearchParams(search).get('sundebug') === '1', cloudOn ? { gain: (options.time==='dusk'?1:CLOUDS2.eveningGain)*(quality==='light'?CLOUDS2.reducedGain:1), debug:cloudDebug, layers:quality==='light'?CLOUDS2.reducedLayers:CLOUDS2.heightsDeg.length } : null);
          if (skyHeap) skyHeapMaterial(material, skyHeap, heapRows(quality));
          sunPreparationWork++; return material;
        } } : {}) });
      if (softShadowEnabled(search, quality)) {
        THREE.ShaderChunk.shadowmap_pars_fragment = contactShadowChunk(shadowChunk);
        shadowPatched = true; atmosphere.sun.shadow.radius = 2;
      }
      // PMREM scratch targets, environment sky and blur draws are initialization-only.
      for (const resource of [...resources]) if (resource.texture !== scene.environment) resource.dispose();
    }
  } catch {
    release(); atmosphere = null; policy = atmospherePolicy(quality, false);
    notice = '空と光を準備できませんでした。従来の空と光で散策を続けます';
  } finally {
    renderer.setRenderTarget(state.target, state.face, state.level);
    renderer.xr.enabled = state.xr; renderer.toneMapping = state.toneMapping; renderer.autoClear = state.autoClear;
  }
  let sunDir = atmosphere?.params.sunDir;
  if (!atmosphere) {
    scene.background = new THREE.Color(0xacc3cb); scene.fog = null;
    renderer.shadowMap.enabled = false;
    const hemi = new THREE.HemisphereLight(0xe4f0ff, 0x615a3d, 2);
    const sun = new THREE.DirectionalLight(0xfff3dd, 2.5); sun.position.set(-100, 160, 50);
    scene.add(hemi, sun); sunDir = sun.position.clone().normalize();
  }
  // Only objects created here belong to this controller (later scene additions do not).
  const owned = scene.children.filter(o => !before.has(o));
  const shadow = atmosphere?.sun.shadow, shadowCamera = shadow?.camera;
  const walking = shadow ? { left:shadowCamera.left,right:shadowCamera.right,top:shadowCamera.top,bottom:shadowCamera.bottom,
    near:shadowCamera.near,far:shadowCamera.far,bias:shadow.bias,normalBias:shadow.normalBias } : null;
  function restoreWalking() {
    if (!usingFlightBox) return;
    shadowCamera.left=walking.left; shadowCamera.right=walking.right; shadowCamera.top=walking.top; shadowCamera.bottom=walking.bottom;
    shadowCamera.near=walking.near; shadowCamera.far=walking.far; shadow.bias=walking.bias; shadow.normalBias=walking.normalBias;
    shadowCamera.updateProjectionMatrix(); usingFlightBox=false; flightBox.size=0;
  }
  return { atmosphere, policy, notice, sunDir,
    setAdapt(next) {
      if (disposed || !atmosphere) return;
      adaptPolicy = next;
      const u = atmosphere.sky.material.uniforms;
      if(u.uCloudLayers)u.uCloudLayers.value=next.scale<=SCALES[3]?CLOUDS2.minimumLayers:quality==='light'||next.scale<=SCALES[2]?CLOUDS2.reducedLayers:CLOUDS2.heightsDeg.length;
      if(u.uClouds2)u.uClouds2.value=(options.time==='dusk'?1:CLOUDS2.eveningGain)*(quality==='light'||next.scale<=.7?CLOUDS2.reducedGain:1);
      if(u.uSkyRows)u.uSkyRows.value=heapRows(quality,next.scale);
      if (u.uDiscHaloGain) u.uDiscHaloGain.value = u.uDiscGain.value ? SUN_DISC.haloGain * (quality === 'light' || next.scale <= .7 ? SUN_DISC.seaReduced : 1) : 0;
      atmosphere.sun.castShadow = next.shadows;
      atmosphere.sun.shadow.radius = shadowPatched && (!usingFlightBox || flightBox.soft) && softShadowEnabled(search, quality, next) ? 2 : 1;
    },
    update(camera, dt, hero, yaw, flying = false, terrain = null) {
      if (disposed) return;
      air.flying = flying; lastCamera = camera;
      if (!atmosphere) return;
      atmosphere.update(camera, dt);
      if (flying && flightEnabled && terrain && quality !== 'light' && atmosphere.sun.castShadow) {
        camera.getWorldDirection(forward);
        sunArray[0]=sunDir.x; sunArray[1]=sunDir.y; sunArray[2]=sunDir.z;
        flightShadowBox(camera.position,forward,terrain,sunArray,shadow.mapSize.x,flightBox);
        shadowCamera.left=shadowCamera.bottom=-flightBox.size/2;
        shadowCamera.right=shadowCamera.top=flightBox.size/2;
        shadowCamera.near=flightBox.near; shadowCamera.far=flightBox.far;
        shadow.bias=flightBox.bias; shadow.normalBias=flightBox.normalBias;
        shadowCamera.updateProjectionMatrix();
        atmosphere.sun.target.position.fromArray(flightBox.snapped);
        atmosphere.sun.position.copy(atmosphere.sun.target.position).addScaledVector(sunDir,flightBox.sunDistance);
        atmosphere.sun.target.updateMatrixWorld(); usingFlightBox=true;
      } else {
        restoreWalking();
        target.set(hero.x - Math.sin(yaw) * 8, hero.y, hero.z - Math.cos(yaw) * 8);
        atmosphere.follow(target);
        flightBox.size=shadowCamera.right-shadowCamera.left;
        flightBox.texel=flightBox.size/shadow.mapSize.x;
        flightBox.centerDistance=camera.position.distanceTo(atmosphere.sun.target.position);
        flightBox.bias=shadow.bias;
      }
      shadow.radius=shadowPatched && (!usingFlightBox || flightBox.soft) && softAvailable && (adaptPolicy.scale ?? 1) > .7 && adaptPolicy.shadows !== false ? 2 : 1;
      flightBox.soft=shadow.radius>1.5;
      renderer.shadowMap.type=usingFlightBox && flightBox.size>FLIGHT_SHADOW.softLimit ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    },
    dispose() {
      if (disposed) return; disposed = true;
      // Protect unrelated objects which were added after initialization.
      for (const object of scene.children) if (!owned.includes(object)) before.add(object);
      release(); atmosphere = null;
      if(globalThis.__kzClouds2===debugClouds)delete globalThis.__kzClouds2;
      if (debug && globalThis.__kzAir === debugAir) delete globalThis.__kzAir;
      if (debug && globalThis.__kzSun === debugSun) delete globalThis.__kzSun;
    },
  };
}
