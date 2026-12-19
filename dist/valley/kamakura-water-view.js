import { PHOTO_GLSL, PHOTO_TEX_DATA, photoSampler, photoBlendUniform } from './kamakura-photo-tex.js';
import { shore6Enabled, SHORE_R6_GLSL } from './kamakura-shore-r6.js';
// Valley water appearance copied unchanged in style; distance gate and standard fog added for Kamakura.
// Keep water.js independent. MeshStandardMaterial includes the installed atmosphere fog chunks.
import * as THREE from 'three';
import { shore2Enabled, shore3Enabled, FOAM_LINEAR_MAX, SHORE_GLSL, bankCrossingDistance } from './kamakura-shore.js';
import { WATER_ALPHA } from './kamakura-fx.js';
import { shore4Enabled, riverFlow, FOAM_LINEAR_MAX5, SHORE_R4_GLSL } from './kamakura-shore-r4.js';
import { atmosphereOptions, kamakuraAtmosphere, eveningEnabled, visualSun, sunPlace } from './kamakura-atmosphere.js';
import { LEGACY_ATMOS as ATMOS } from './atmosphere.js';
import { waterLookOf, riverLookOn, riverBedSlope, riverWhiteSlope, applyWaterLookSwaps, whiteFlowEnabled, whiteFarEnabled, whiteWideEnabled, WATER_LOOK as WL } from './kamakura-water-look.js';
const g33 = v => Number.isInteger(v) ? v.toFixed(1) : String(v);
// W2c-33f: what meta.water_look adds to the river surface (sky: reflection, coarse streaks, dark rim; white: white water on
// steep beds). Every target is checked first and either all are applied or none (applyWaterLookSwaps).
// `flow` (W2c-40): the white flecks on the flow's axes, unturned; false gives the turned lattice of W2c-39b.
// `far` (W2c-41): the flecks' contrast and the fine ripples' tilt fall off with distance; false gives W2c-40.
// `wide` (W2c-42): only on a wide river (the ribbon's half width, WATER_LOOK.whiteWideM); false gives W2c-41 (every river).
// `froth` (W2c-46): meta.water_look.froth, 0 leaves the text as before (WATER_LOOK.frothBright, frothBoost).
export function riverLookSwaps(flow = true, far = true, wide = true, froth = 0) {
  const F = 'fragmentShader', V = 'vertexShader';
  const cut = flow ? WL.whiteFlowCut : WL.whiteCut;
  const turn = flow ? '' : `
            lookFleckP=mat2(${g33(+Math.cos(WL.whiteTurn).toFixed(4))},${g33(+Math.sin(WL.whiteTurn).toFixed(4))},${g33(-Math.sin(WL.whiteTurn).toFixed(4))},${g33(+Math.cos(WL.whiteTurn).toFixed(4))})*lookFleckP;`;
  const foamCap = `if(foam>.04)outgoingLight=min(outgoingLight,vec3(uShore4>.0?${FOAM_LINEAR_MAX5}:${FOAM_LINEAR_MAX}));}`;
  const finalCap = 'if(uShore3>.5&&foam>.04)gl_FragColor.rgb=min(gl_FragColor.rgb,vec3(.85));';
  const gate = wide ? `*smoothstep(${g33(WL.whiteWideM[0])},${g33(WL.whiteWideM[1])},vWHalf)` : '';
  const ripple = far ? `
            slope*=1.0-${g33(WL.rippleMidCut)}*smoothstep(${g33(WL.rippleMidM[0])},${g33(WL.rippleMidM[1])},waterDistance)${gate};` : '';
  const soften = far ? `
            lookFleck=mix(${g33(WL.whiteFarMean)},lookFleck,mix(1.0,${g33(WL.whiteFarContrast)},smoothstep(${g33(WL.whiteNearM[0])},${g33(WL.whiteNearM[1])},waterDistance)*(1.0-smoothstep(${g33(WL.whiteFallSlope[0])},${g33(WL.whiteFallSlope[1])},vWSlope))${gate}));` : '';
  const boost = froth > 0 ? `
            lookFleck=min(1.0,lookFleck*(1.0+${g33(+(froth * WL.frothBoost).toFixed(4))}*(1.0-lookFar)));` : '';
  const whiteColor = froth > 0 ? WL.whiteColor.map(c => +(c * (1 + froth * WL.frothBright)).toFixed(4)) : WL.whiteColor;
  return [
    [V, 'attribute float waterDepth;', 'attribute float waterDepth; attribute float waterSlope; varying float vWSlope;'],
    [V, 'vWDepth = waterDepth;', 'vWDepth = waterDepth; vWSlope = waterSlope;'],
    [F, 'uniform vec3 SUN_DIR_W;', 'uniform vec3 SUN_DIR_W;\n        uniform float uWaterLookSky,uWaterLookWhite,uWaterLookDay;varying float vWSlope;'],
    // Coarse streaks 4-8 m apart, stretched along the flow: in at 40-80 m (the fine ripples go at 60-200 m), out at 300-600 m,
    // and gone where half a gap is under 3 pixels.
    [F, 'slope*=mix(1.0,1.0-smoothstep(.16,.9,flowPixel6),uShore6);', `slope*=mix(1.0,1.0-smoothstep(.16,.9,flowPixel6),uShore6);${ripple}
            {
              float lookGap=${g33(WL.streakGapM[0])}+${g33(WL.streakGapM[1] - WL.streakGapM[0])}*broad5;
              float lookFade=smoothstep(${g33(WL.streakNearM[0])},${g33(WL.streakNearM[1])},waterDistance)*(1.0-smoothstep(${g33(WL.streakFarM[0])},${g33(WL.streakFarM[1])},waterDistance))*smoothstep(${g33(WL.streakMinPx)},${g33(WL.streakMinPx * 2)},.5*lookGap/flowPixel6);
              if(lookFade*uWaterLookSky*uShore4>0.0){
                vec2 lookP=vec2(vWUv.x*vWHalf,vWUv.y-uTime*vWFlow.z*${g33(WL.streakDrift)})/vec2(lookGap,lookGap*${g33(WL.streakAlong)});
                float lookH=shoreNoise(lookP),lookHa=shoreNoise(lookP+vec2(.25,0.0)),lookHl=shoreNoise(lookP+vec2(0.0,.25));
                slope+=(acrossDir*(lookH-lookHa)+tangent*(lookH-lookHl)/${g33(WL.streakAlong)})/.25*${g33(WL.streakTilt)}*uWaterLookSky*uShore4*lookFade;
              }
            }`],
    // Reflection weight .42 -> .42 + .58 sky; beyond the wet bank band the last .6 m of water darkens by up to 35% x sky.
    [F, 'outgoingLight=mix(outgoingLight,mix(uWaterSkyMid,uWaterSkyHorizon,1.0-abs(vdir.y)),f4*.42);}',
      `outgoingLight=mix(outgoingLight,mix(uWaterSkyMid,uWaterSkyHorizon,1.0-abs(vdir.y)),f4*(${g33(WL.skyBase)}+${g33(WL.skyGain)}*uWaterLookSky));outgoingLight*=1.0-(1.0-smoothstep(0.0,${g33(WL.rimM)},bankD))*smoothstep(${g33(WL.rimNearM[0])},${g33(WL.rimNearM[1])},waterDistance)*${g33(WL.rimDark)}*uWaterLookSky;}`],
    // White water after the foam caps (which would hold it at a grey .42); linear light, so the fog still covers it, and the
    // .85 cap below holds it too.
    [F, foamCap, `${foamCap}
        // W2c-33f look: white water where the bed falls 2.5 to 6 in 100, in flecks that run with the flow.
        float lookWhite=0.0;
        float lookSteep=uShore4*uWaterLookWhite*step(${g33(WL.whiteSlope[0])},vWSlope)*(1.0-smoothstep(.9,1.0,edge));
        if(lookSteep>0.0){
          // W2c-39b: the white's outline is a slow noise patch, not the ribbon's cross-sections: where the carried slope
          // fades out (and toward the banks) the noise decides, so the ends are ragged; where it is whole the white stays.
          // The noise is held to [soft, 1 - soft]: no white where the reach is 0, all of it where the reach is whole.
          float lookPatch=mix(${g33(WL.whitePatchSoft)},${g33(1 - WL.whitePatchSoft)},shoreNoise(vec2(vWUv.x*vWHalf/${g33(WL.whitePatchM[0])},vWUv.y/${g33(WL.whitePatchM[1])})+vec2(6.7,2.9)));
          float lookReach=clamp((vWSlope-${g33(WL.whiteSlope[0])})/${g33(+(WL.whiteSlope[1] - WL.whiteSlope[0]).toFixed(4))},0.0,1.0)*(1.0-${g33(WL.whiteBankCut)}*smoothstep(.5,1.0,edge));
          lookSteep*=smoothstep(lookPatch-${g33(WL.whitePatchSoft)},lookPatch+${g33(WL.whitePatchSoft)},lookReach);
          // A fleck under a pixel is only its mean: the two noises are read only nearer than that.
          float lookFar=smoothstep(.35,1.0,riverPixel6),lookFleck=${g33(WL.whiteFarMean)};
          if(lookFar<1.0){
            vec2 lookFleckP=vec2(vWUv.x*vWHalf/${g33(WL.whiteFleckM[0])},(vWUv.y-uTime*vWFlow.z*${g33(WL.whiteFleckSpeed)})/${g33(WL.whiteFleckM[1])});
            lookFleckP+=(vec2(shoreNoise(lookFleckP/${g33(WL.whiteBendCells)}+vec2(3.1,7.7)),shoreNoise(lookFleckP/${g33(WL.whiteBendCells)}+vec2(9.4,1.3)))-.5)*${g33(WL.whiteBendShift)};${turn}
            float lookCut=.65*shoreNoise(lookFleckP)+.35*shoreNoise(lookFleckP*2.3+vec2(5.3,1.7));
            lookFleck=mix(smoothstep(${g33(cut)},${g33(+(cut + 0.3).toFixed(3))},lookCut)*(.55+.45*shoreNoise(lookFleckP*1.7+vec2(8.1,4.4))),lookFleck,lookFar);${soften}${boost}
          }
          lookWhite=lookSteep*lookFleck;
          outgoingLight=mix(outgoingLight,vec3(${whiteColor.map(g33).join(',')})*mix(${g33(WL.whiteNight)},1.0,uWaterLookDay),lookWhite);
        }`],
    [F, finalCap, `${finalCap}
        if(lookWhite>.04)gl_FragColor.rgb=min(gl_FragColor.rgb,vec3(${g33(WL.whiteCap)}));`],
  ];
}
// Bed slope of every ribbon point, by river id. A ribbon holds each centre point twice (left, right) at the water level;
// the slope is measured on the map's own heights (the vertical scale taken out).
function riverSlopes(prepared, vscale) {
  const lines = new Map();
  for (const r of prepared.ribbons || []) {
    const n = Math.floor(r.positions.length / 6), along = new Float64Array(n), height = new Float64Array(n);
    for (let i = 0; i < n; i++) { along[i] = r.uvs[i * 4 + 1]; height[i] = r.positions[i * 6 + 1] / vscale; }
    lines.set(r.id, riverWhiteSlope(along, height, riverBedSlope(along, height)));
  }
  return { lines, vscale };
}
// Each chunk vertex takes the slope of its ribbon point; a chunk without that link (made by hand) measures its own pairs.
function chunkSlopes(chunk, { lines, vscale }) {
  const count = chunk.positions.length / 3, out = new Float32Array(count), line = lines.get(chunk.riverId);
  if (line && chunk.sourceVertices?.length === count) {
    for (let v = 0; v < count; v++) out[v] = line[chunk.sourceVertices[v] >> 1] ?? 0;
    return out;
  }
  const n = count >> 1, along = new Float64Array(n), height = new Float64Array(n);
  for (let i = 0; i < n; i++) { along[i] = chunk.uvs[i * 4 + 1]; height[i] = chunk.positions[i * 6 + 1] / vscale; }
  const own = riverWhiteSlope(along, height, riverBedSlope(along, height));
  for (let v = 0; v < count; v++) out[v] = own[Math.min(n - 1, v >> 1)] ?? 0;
  return out;
}
export function buildKamakuraWater(prepared, { sunDir = new THREE.Vector3(.5, .17, .85), terrain = null, search = '', quality = 'standard', disc = undefined } = {}) {
  const shore6=shore6Enabled(search),shore2=shore2Enabled(search),shore3=shore3Enabled(search),shore4=shore4Enabled(search);
  const sky=kamakuraAtmosphere(atmosphereOptions(search).time,{...ATMOS,sunDir:ATMOS.sunDir.toArray()},eveningEnabled(search),quality==='light'?.55:1);
  const flows=new Map((shore4?prepared.ribbons||[]:[]).map(r=>[r.id,riverFlow(r,terrain)]));
  const group = new THREE.Group(); group.name = 'kamakura-rivers';
  disc ??= visualSun(atmosphereOptions(search).time, sunDir.toArray(), sunPlace(terrain?.meta, search));
  const visualDir = disc ? new THREE.Vector3(...disc.dir) : sunDir;
  const uniforms = { uRiverPebbles6:photoSampler('groundPebbles'),uPhotoBlend:photoBlendUniform, uShore6:{value:shore6?(quality==='light'?.5:1):0}, uShore4:{value:+shore4},uShore4Detail:{value:quality==='light'?0:1},uWaterSkyMid:{value:new THREE.Color(sky.mid)},uWaterSkyHorizon:{value:new THREE.Color(sky.horizon)},uWaterSun:{value:new THREE.Color(disc?.enabled === false ? '#000000' : sky.sunColor)}, uShore3:{value:+shore3},uShore2:{value:+shore2},uRiverBands:{value:quality==='light'?1:2}, uTime: { value: 0 } };
  // W2c-33f: only a map with meta.water_look (sky or white) gets the look's uniforms, attribute, shader text and cache key.
  const look = waterLookOf(terrain?.meta, search), lookOn = riverLookOn(look), whiteFlow = whiteFlowEnabled(search), whiteFar = whiteFarEnabled(search), whiteWide = whiteWideEnabled(search);
  // Daylight as the sea measures it (kamakura-sea-view.js): the white water dims toward dusk.
  if (lookOn) Object.assign(uniforms, { uWaterLookSky: { value: look.sky }, uWaterLookWhite: { value: look.white }, uWaterLookDay: { value: Math.max(.28, Math.min(1, sky.sunDir[1] / .7)) } });
  const slopes = lookOn ? riverSlopes(prepared, terrain?.vscale || 1) : null;
  const material = new THREE.MeshStandardMaterial({ color: shore4?0xffffff:0x23565c, roughness: 0.09, metalness: 0.0, transparent: true, opacity: 1, depthWrite: false, envMapIntensity: shore3?.95:shore2?(quality==='light'?1.2:1.65):0.95 });
  material.fog = true;
  material.onBeforeCompile = shader => {
    shader.uniforms.uWaterAlpha = { value: new THREE.Vector3(WATER_ALPHA.shallow, WATER_ALPHA.deep, WATER_ALPHA.depth) };
    Object.assign(shader.uniforms,uniforms); shader.uniforms.uTime = uniforms.uTime; shader.uniforms.uWaterDistance = { value: prepared.policy.maxDistance }; shader.uniforms.SUN_DIR_W = { value: visualDir.clone().normalize() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 waterFlow;varying vec4 vWFlow;attribute float waterTurn;varying float vWTurn;attribute vec3 waterFoamShape;varying vec3 vWFoamShape;attribute vec2 waterBanks; varying vec2 vWBanks; attribute float waterDepth; attribute float waterHalfWidth; varying float vWHalf; varying vec2 vWUv; varying vec3 vWPos; varying float vWDepth;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWFlow=waterFlow;vWTurn=waterTurn;vWFoamShape=waterFoamShape;vWBanks=waterBanks; vWHalf=waterHalfWidth; vWDepth = waterDepth; vWUv = uv; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${SHORE_GLSL}
        ${SHORE_R4_GLSL}
        ${SHORE_R6_GLSL}
        ${PHOTO_GLSL}
        uniform sampler2D uRiverPebbles6;uniform float uPhotoBlend;
        varying vec4 vWFlow;varying float vWTurn;uniform vec3 uWaterSun;
        uniform float uRiverBands;varying vec3 vWFoamShape;varying float vWHalf;varying vec2 vWBanks;
        uniform vec3 uWaterAlpha; uniform float uWaterDistance; uniform float uTime; varying vec2 vWUv; varying vec3 vWPos; varying float vWDepth; uniform vec3 SUN_DIR_W;
        float w_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float w_noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(w_hash(i), w_hash(i + vec2(1., 0.)), f.x), mix(w_hash(i + vec2(0., 1.)), w_hash(i + vec2(1.)), f.x), f.y); }
        float w_fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * w_noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
        float w_height(vec2 p) { return w_fbm(p * vec2(0.9, 0.55) + vec2(0.0, -uTime * 0.55)) + 0.5 * w_fbm(p * 2.1 + vec2(uTime * 0.18, -uTime * 0.9)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Derivatives precede the distance discard and all effect branches.
        float riverPixel6=max(length(fwidth(vWPos.xz)),.001);
        vec2 bedUv6=vWPos.xz/${PHOTO_TEX_DATA.groundPebbles.meters.toFixed(2)};
        vec2 bedDx6=dFdx(bedUv6),bedDy6=dFdy(bedUv6);
        float waterDistance = length(vWPos.xz - cameraPosition.xz);
        if (waterDistance >= uWaterDistance) discard;
        diffuseColor.a *= 1.0 - smoothstep(uWaterDistance - 128.0, uWaterDistance, waterDistance);
        float edge = abs(vWUv.x);
        // W2c-9d: uniform opacity -> depth/edge transparency, retain the existing distance and bank fades.
        diffuseColor.a *= mix(uWaterAlpha.x, uWaterAlpha.y, (1.0-clamp(edge,0.0,1.0))*clamp(vWDepth/uWaterAlpha.z,0.0,1.0));
        vec3 deep = vec3(0.035, 0.12, 0.15), shallow = vec3(0.14, 0.27, 0.26);
        diffuseColor.rgb = mix(deep, shallow, smoothstep(0.35, 1.0, edge));
        // W2c-9r2 shore: lower diffuse wash / gentler ripples restore PMREM cloud contrast.
        // W2c-9r1 shore: normalized channel edge -> shared bank distance in metres.
        float bankD=max(0.0,min(vWBanks.x+vWUv.x*vWHalf,vWBanks.y-vWUv.x*vWHalf));
        if(uShore2>.5)diffuseColor.rgb=mix(vec3(.11,.14,.12),deep,smoothstep(0.0,5.0,bankD));
        // W2c-9r3 shore: blue-green depth pigment, translucent sand at shallow banks.
        float tone3=smoothstep(0.0,1.0,min(bankD/3.0,vWDepth/.8));
        if(uShore3>.5){diffuseColor.rgb=mix(vec3(.16,.21,.13),vec3(.025,.145,.20),tone3);diffuseColor.a=mix(.32,.85,tone3)*(1.0-smoothstep(uWaterDistance-128.0,uWaterDistance,waterDistance));}
        // W2c-10 shore4: opaque fixed bank pigment -> depth absorption with sky-derived light.
        float waterCosine=abs(normalize(cameraPosition-vWPos).y);
        if(uShore4>.0){
          float depth4=max(0.0,min(vWDepth,bankD*.6));
          diffuseColor.rgb=mix(riverColor4(depth4),riverColor5(depth4),uShore4);
          diffuseColor.a=mix(waterAlpha4(vWDepth,bankD,waterCosine),waterOpacity5(vWDepth,bankD,waterCosine),uShore4)*(1.0-smoothstep(uWaterDistance-128.0,uWaterDistance,waterDistance));
        }
        // W2c-11 shore6: uniform pigment -> sand-visible shallows and blue-green depth.
        if(uShore6>0.0){
          float depthTone6=riverDepth6(vWDepth,bankD);
          vec3 depthColor6=mix(vec3(.18,.20,.12),vec3(.02,.085,.105),depthTone6);
          // Photo-derived bottom detail: mean-one ratio only, no source photograph colour.
          float bedGain6=.35*uPhotoBlend*(1.0-depthTone6)*(1.0-smoothstep(.15,1.0,riverPixel6));
          if(bedGain6>0.0){vec3 bed6=kzPhotoHexGrad(uRiverPebbles6,bedUv6,1.2,1.0,bedDx6,bedDy6);depthColor6*=mix(1.0,bed6.z,bedGain6);}
          diffuseColor.rgb=mix(diffuseColor.rgb,depthColor6,uShore6);
        }
        float foam=0.0,streak=0.0,rapid=0.0;
        if(uShore2<.5){
        foam = smoothstep(0.80, 0.98, edge) * smoothstep(0.35, 0.8, w_fbm(vWPos.xz * 1.6 + vec2(0.0, -uTime * 0.6)));
        streak = smoothstep(0.72, 0.9, w_fbm(vWPos.xz * vec2(2.4, 0.7) + vec2(0.0, -uTime * 0.8))) * 0.35;
        // 白波：流れの筋に沿った細い泡の帯を、中ほどにも散らす（平らな灰青の面に見えた）。瀬の位置は川に沿った低周波のむらで決める
        rapid = smoothstep(0.55, 0.8, w_fbm(vec2(vWUv.y * 0.035, 3.7))) * smoothstep(0.35, 0.7, w_fbm(vWPos.xz * vec2(3.6, 1.1) + vec2(0.0, -uTime * 1.3))) * (1.0 - smoothstep(0.75, 1.0, edge)) * 0.75;
        }
        if(uShore2>.5&&uShore3<.5){
          foam=0.0;rapid=0.0;streak=0.0;
          if(uRiverBands>.5)foam=riverBankFoam(bankD,vWPos.xz,uTime,length(fwidth(vWPos.xz)));
          if(uRiverBands>1.5)foam+=.22*riverBankFoam(bankD-.7,vWPos.xz+vec2(13.7,8.3),uTime,length(fwidth(vWPos.xz)));
        }
        if(uShore3>.5){
          float slope3=vWBanks.x+vWUv.x*vWHalf<vWBanks.y-vWUv.x*vWHalf?vWFoamShape.y:vWFoamShape.z;
          float bend3=vWFoamShape.x;
          if(uShore4>.0){
            // Positive turn bends toward ribbon right (+across): outer bank is the opposite side.
            bend3*=1.0+max(0.0,-sign(vWTurn)*vWUv.x)*1.4;
            slope3=max(slope3,min(1.0,abs(vWFlow.z)/max(1.0,vWHalf)));
          }
          foam=uRiverBands>.5?riverBankFoam3(bankD,vWPos.xz,uTime,length(fwidth(vWPos.xz)),bend3,slope3)*(uRiverBands>1.5?1.0:.55):0.0;
        }
        // W2c-10b shore5: uniform luminous rim -> energetic shallow patches only.
        if(uShore4>.0){
          float bankSlope5=vWBanks.x+vWUv.x*vWHalf<vWBanks.y-vWUv.x*vWHalf?vWFoamShape.y:vWFoamShape.z;
          float depth5=max(0.0,min(vWDepth,bankD*.6));
          float localSpeed5=abs(vWFlow.z)*(1.0-.6*edge*edge);
          foam*=riverFoam5(depth5,bankSlope5,localSpeed5,vWTurn)*uShore4;
          rapid=0.0;streak=0.0;
        }
        if(uShore6>0.0)foam=mix(foam,riverFoam6(bankD,vWPos.xz,uTime,riverPixel6,vWTurn,vWUv.x)*uShore4,uShore6);
        if(uShore4<=0.0)diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.88), clamp(foam + rapid + streak * (1.0 - edge), 0.0, 0.88));
        if(uShore3>.5&&uShore4<=0.0)diffuseColor.rgb=mix(mix(vec3(.16,.21,.13),vec3(.025,.145,.20),tone3),vec3(.53,.59,.57),foam*.65);
        if(uShore4>.0)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.32,.36,.33),foam*.45);
        // W2c-11 shore6: fixed .18m rim -> irregular .15–.4m feather; physical buffers unchanged.
        float rim6=uShore2>.5?smoothstep(0.0,.18,bankD):1.0-smoothstep(0.93,1.0,edge);
        diffuseColor.a *= uShore6>0.0?mix(rim6,edgeAlpha6(bankD,vWPos.xz),uShore6):rim6;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 p = vWPos.xz; float e = 0.16;
          float flowPixel6=max(length(fwidth(vec2(vWUv.x*vWHalf,vWUv.y))),.001);
          // W2c-10 shore4: finite differences in channel metres, then rotate slopes back to world XZ.
          if(uShore4>.0){
            vec2 channel=vec2(vWUv.x*vWHalf,vWUv.y);
            // W2c-10b shore5: equal stripes -> 48m strength/spacing variation.
            float broad5=riverMacro5(vWPos.xz);
            channel.x=channel.x*(.65+.7*broad5)+3.0*(broad5-.5);
            float h,ha,hl;
            if(uShore6>0.0){
              vec2 gains6=vec2(.35+.65*shoreNoise(p/16.0),.65*(.35+.65*shoreNoise(p/16.0+11.0)));
              vec2 channel6=vec2(vWUv.x*vWHalf,vWUv.y);
              gains6*=uShore6;
              float speed6=vWFlow.z*(1.0-.6*edge*edge);
              h=riverHeight6(channel6,uTime,speed6,gains6);
              ha=riverHeight6(channel6+vec2(e,0.0),uTime,speed6,gains6);
              hl=riverHeight6(channel6+vec2(0.0,e),uTime,speed6,gains6);
            }else{
              h=riverHeight4(channel,uTime,vWFlow.z,vWUv.x);
              ha=riverHeight4(channel+vec2(e,0.0),uTime,vWFlow.z,vWUv.x);
              hl=riverHeight4(channel+vec2(0.0,e),uTime,vWFlow.z,vWUv.x);
            }
            vec2 tangent=normalize(vWFlow.xy),acrossDir=vec2(-tangent.y,tangent.x);
            vec2 slope=(acrossDir*(h-ha)+tangent*(h-hl))*vWFlow.w/e;
            slope*=riverStreak5(vWFlow.z,vWUv.x,broad5)*uShore4*(1.0-smoothstep(60.0,200.0,waterDistance));
            slope*=mix(1.0,1.0-smoothstep(.16,.9,flowPixel6),uShore6);
            vec3 nw4=normalize(vec3(slope.x,1.0,slope.y));
            normal=normalize(mix(normal,normalize((viewMatrix*vec4(nw4,0.0)).xyz),.65));
          }else{
          float h0 = w_height(p), hx = w_height(p + vec2(e, 0.0)), hz = w_height(p + vec2(0.0, e));
          vec3 nw = normalize(vec3((h0 - hx) * (uShore2>.5?.45:.9), 1.0, (h0 - hz) * (uShore2>.5?.45:.9)));
          normal = normalize(mix(normal, normalize((viewMatrix * vec4(nw, 0.0)).xyz), uShore2>.5?.65:.85));
          }
        }`)
      // 夕日の照り返し：太陽の方向へ細い光の筋が水面に伸びる（波の法線で割れる）。見る角度が浅いほど強い
      .replace('#include <opaque_fragment>', `
        {
          vec3 vdir = normalize(vWPos - cameraPosition);
          vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          vec3 rf = reflect(vdir, wn);
          float glint = pow(max(dot(rf, SUN_DIR_W), 0.0), 90.0) * 3.0 + pow(max(dot(rf, SUN_DIR_W), 0.0), 14.0) * 0.35;
          // W2c-10b shore5: retain PMREM sky reflection; grazing sky fills its horizon.
          if(uShore4>.0){float f4=waterFresnel4(dot(-vdir,wn));outgoingLight=mix(outgoingLight,mix(uWaterSkyMid,uWaterSkyHorizon,1.0-abs(vdir.y)),f4*.42);}

          outgoingLight += (uShore4>.0?uWaterSun:vec3(1.0, 0.78, 0.55)) * glint * (1.0 - abs(vdir.y));
        }
        // Bound the complete reflected/lit foam film before tone mapping; water reflection stays intact.
        if(uShore3>.5){outgoingLight=mix(outgoingLight,uShore4>.0?vec3(.32,.36,.33):vec3(.49,.56,.53),foam*.65);if(foam>.04)outgoingLight=min(outgoingLight,vec3(uShore4>.0?${FOAM_LINEAR_MAX5}:${FOAM_LINEAR_MAX}));}
        #include <opaque_fragment>`).replace('#include <premultiplied_alpha_fragment>',`
        if(uShore3>.5&&foam>.04)gl_FragColor.rgb=min(gl_FragColor.rgb,vec3(.85));
        #include <premultiplied_alpha_fragment>`);
    if(disc?.enabled === false) shader.fragmentShader = shader.fragmentShader.replace('(uShore4>.0?uWaterSun:vec3(1.0, 0.78, 0.55)) * glint', 'vec3(0.0) * glint');
    if(lookOn) applyWaterLookSwaps(shader, 'river', riverLookSwaps(whiteFlow, whiteFar, whiteWide, look.froth ?? 0));
  };
  material.customProgramCacheKey = () => 'kamakura-water-11-shore6' + (disc?.enabled === false ? '-disc-off' : '') + (lookOn ? '-look-33f' + (whiteFlow ? '-wflow' : '') + (whiteFar ? '-wfar' + (whiteWide ? '-wwide' : '') : '') + (look.froth ? '-froth' + look.froth : '') : '');
  let disposed = false,bankCursor=0,bankBudget=quality==='light'?.15:.35;
  const bankJobs=[];
  function dispose() {
    if (disposed) return; disposed = true;
    for (const mesh of group.children) mesh.geometry.dispose();
    group.clear(); group.removeFromParent(); material.dispose();bankJobs.length=0;
  }
  try {
    for (const chunk of prepared.chunks) {
      const geometry = new THREE.BufferGeometry();
      // Attach before filling so that partial construction is also owned by dispose().
      const mesh = new THREE.Mesh(geometry, material); group.add(mesh);
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(chunk.positions, 3));
      const banks=new Float32Array(chunk.positions.length/3*2);
      const widths=new Float32Array(chunk.positions.length/3);
      const shapes=new Float32Array(chunk.positions.length);
      const flowData=new Float32Array(chunk.positions.length/3*4),turns=new Float32Array(chunk.positions.length/3);
      const flow=shore4?(flows.get(chunk.riverId)||riverFlow(chunk,terrain)):{sign:1,speed:.12,amplitude:.18};
      const depths = new Float32Array(chunk.positions.length / 3);
      // Ribbon vertices are stored in left/right pairs, so sample the channel bed once per pair.
      for (let i = 0; i < depths.length; i += 2) {
        const k = i * 3, x = (chunk.positions[k] + chunk.positions[k + 3]) / 2, z = (chunk.positions[k + 2] + chunk.positions[k + 5]) / 2;
        widths[i]=widths[i+1]=Math.hypot(chunk.positions[k]-chunk.positions[k+3],chunk.positions[k+2]-chunk.positions[k+5])/2;
        // W2c-9r3 shore: physical bend and each bank slope modulate the irregular foam.
        const prev=Math.max(0,k-6),next=Math.min(chunk.positions.length-6,k+6),p=chunk.positions;
        const ax=x-(p[prev]+p[prev+3])/2,az=z-(p[prev+2]+p[prev+5])/2;
        const bx=(p[next]+p[next+3])/2-x,bz=(p[next+2]+p[next+5])/2-z;
        const bend=Math.abs(ax*bz-az*bx)/Math.max(.001,Math.hypot(ax,az)*Math.hypot(bx,bz));
        const turn=(ax*bz-az*bx)/Math.max(.001,Math.hypot(ax,az)*Math.hypot(bx,bz));
        const tx=(p[k+5]-p[k+2])/(2*Math.max(.001,widths[i])),tz=-(p[k+3]-p[k])/(2*Math.max(.001,widths[i]));
        for(let side=0;side<2;side++){const f=(i+side)*4;flowData[f]=tx;flowData[f+1]=tz;flowData[f+2]=flow.sign*flow.speed;flowData[f+3]=flow.amplitude;turns[i+side]=turn;}
        for(let side=0;side<2;side++){const q=(i+side)*3;shapes[q]=bend;shapes[q+1]=shapes[q+2]=.3;}
        banks[i*2]=banks[i*2+1]=banks[(i+1)*2]=banks[(i+1)*2+1]=widths[i];
        depths[i] = depths[i + 1] = terrain ? Math.max(0, chunk.positions[k + 1] - terrain.heightAt(x, z)) : .5;
      }
      geometry.setAttribute('waterFlow',new THREE.Float32BufferAttribute(flowData,4));
      geometry.setAttribute('waterTurn',new THREE.Float32BufferAttribute(turns,1));
      geometry.setAttribute('waterFoamShape',new THREE.Float32BufferAttribute(shapes,3));
      geometry.setAttribute('waterBanks',new THREE.Float32BufferAttribute(banks,2));
      geometry.setAttribute('waterHalfWidth',new THREE.Float32BufferAttribute(widths,1));
      geometry.setAttribute('waterDepth', new THREE.Float32BufferAttribute(depths, 1));
      if (slopes) geometry.setAttribute('waterSlope', new THREE.Float32BufferAttribute(chunkSlopes(chunk, slopes), 1));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(chunk.uvs, 2));
      geometry.setIndex(chunk.indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
      mesh.updateMatrix(); mesh.matrixAutoUpdate = false;
      if(shore2&&terrain)bankJobs.push({geometry,positions:chunk.positions,banks:geometry.attributes.waterBanks.array,shapes:geometry.attributes.waterFoamShape.array,widths,cursor:0});
      mesh.name = 'kamakura-water'; mesh.renderOrder = 2; mesh.frustumCulled = true;
    }
    return { group, material, uniforms, setAdapt(step){uniforms.uShore6.value=shore6&&step<3?(quality==='light'||step>=2?.5:1):0;uniforms.uShore4.value=shore4&&step<3?(step>=2?.45:1):0;uniforms.uShore4Detail.value=quality==='light'||step>=2?0:1;uniforms.uShore3.value=shore3&&step<3?1:0;bankBudget=step>=3?0:quality==='light'||step>=2?.15:.35;material.envMapIntensity=shore3||!shore2||step>=3?.95:quality==='light'||step>=2?1.2:1.65;uniforms.uRiverBands.value=step>=3?0:quality==='light'||step>=2?1:2;}, get preparedBanks(){return bankCursor>=bankJobs.length;}, update(time) {
      if(disposed)return;uniforms.uTime.value=time;if(bankCursor>=bankJobs.length||bankBudget===0)return;
      // W2c-9r2 shore: avoid blocking startup on all cross-sections; neutral nominal
      // widths render immediately, each completed chunk publishes once, no frame allocations.
      const start=performance.now();
      for(let n=0;n<64&&bankCursor<bankJobs.length&&performance.now()-start<bankBudget;n++){
        const job=bankJobs[bankCursor],i=job.cursor,k=i*3,p=job.positions;
        const x=(p[k]+p[k+3])/2,z=(p[k+2]+p[k+5])/2,half=job.widths[i];
        for(let side=0;side<2;side++){
          const nx=(p[k+side*3]-x)/half,nz=(p[k+side*3+2]-z)/half;
          const reach=bankCrossingDistance(terrain,x,z,p[k+1],nx,nz,half);
          if(shore3){
            const a=terrain.heightAt(x+nx*(reach+.3),z+nz*(reach+.3)),b=terrain.heightAt(x+nx*(reach-.3),z+nz*(reach-.3));
            const slope=Math.min(1,Math.abs(a-b)/.6);
            job.shapes[i*3+1+side]=job.shapes[(i+1)*3+1+side]=slope;
          }
          job.banks[i*2+side]=job.banks[(i+1)*2+side]=reach;
        }
        job.cursor+=2;
        if(job.cursor===job.widths.length){job.geometry.attributes.waterBanks.needsUpdate=true;job.geometry.attributes.waterFoamShape.needsUpdate=true;bankCursor++;}
      }
    }, dispose };
  } catch (error) { dispose(); throw error; }
}
