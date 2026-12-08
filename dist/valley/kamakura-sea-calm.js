// Still water for an enclosed lake. Injected only when calm > 0, so a map that never asks for it keeps the sea shader bytes.
// The paddy sheet calls the same functions with calm fixed at 1. No second copy of the ripple, mirror or glitter.
export const SEA_CALM = Object.freeze({
  ripple: 0.012, // normal slope tilt: fine slow ripples, never a swell
  rippleKillM: 0.12, rippleGoneM: 0.7, // metres per pixel where fine ripples average out
  edgeM: 0.45, // metres offshore for the still wet edge (<= 0.6 m)
  shoreWetM: 0.6, // metres inland for the still wet shore band
  bankM: 60, // metres offshore reached by the wooded-bank reflection tone
  glitterWide: 40, glitterNarrow: 160, // reflection power: today's path to a narrower calm path
  facingWide: 8, facingNarrow: 28,
  glitterGain: 0.55, glitterCalm: 0.28,
  planeCellM: 128, planeMarginM: 512, planeHalfM: 100000, // the sheet: cell width over the map, how far past the map it stays that fine, half its full width
});
const C = SEA_CALM;
// Where the still-water sheet is cut along one axis. A single sheet with corners 100 km away has its depth rounded by a few
// percent of the distance (the clip coordinates of far corners are that coarse), so a pass that reads the depth back cannot tell
// water from shore: the lake mirror dropped out in patches. Cells stay small wherever the camera can stand, and further out
// each is no wider than its distance from that area plus one cell, so the rounding keeps in step with the distance.
export function calmPlaneLines(min, max) {
  const cell = C.planeCellM, half = C.planeHalfM;
  if (!(Number.isFinite(min) && Number.isFinite(max) && min <= max)) return [-half, half];
  const inside = v => Math.max(-half, Math.min(half, v)); // a map that lies past the sheet still gets lines in order, fine at the near side
  const from = inside(Math.floor((min - C.planeMarginM) / cell) * cell), to = inside(Math.ceil((max + C.planeMarginM) / cell) * cell);
  const lines = [];
  for (let v = from; v < to; v += cell) lines.push(v);
  lines.push(to);
  for (let step = cell, v = from; v > -half; step *= 2) { v = Math.max(-half, v - step); lines.unshift(v); }
  for (let step = cell, v = to; v < half; step *= 2) { v = Math.min(half, v + step); lines.push(v); }
  return lines;
}
// The sheet itself: flat at sea level, facing up, the same surface as the single sheet it replaces.
export function calmPlaneArrays(bounds) {
  const xs = calmPlaneLines(bounds.minX, bounds.maxX), zs = calmPlaneLines(bounds.minZ, bounds.maxZ), nx = xs.length, nz = zs.length;
  const positions = new Float32Array(nx * nz * 3), normals = new Float32Array(nx * nz * 3), uvs = new Float32Array(nx * nz * 2), indices = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const at = j * nx + i;
    positions[at * 3] = xs[i]; positions[at * 3 + 2] = zs[j]; normals[at * 3 + 1] = 1;
    uvs[at * 2] = 0.5 + xs[i] / (2 * C.planeHalfM); uvs[at * 2 + 1] = 0.5 - zs[j] / (2 * C.planeHalfM);
    if (i + 1 < nx && j + 1 < nz) indices.push(at, at + nx, at + 1, at + 1, at + nx, at + nx + 1);
  }
  return { positions, normals, uvs, indices };
}
export const SEA_CALM_GLSL = `
vec2 kzCalmRipple(vec2 p, float time, float footprint) {
  float kill = 1.0 - smoothstep(${C.rippleKillM.toFixed(2)}, ${C.rippleGoneM.toFixed(2)}, footprint);
  float nx = shoreNoise(p * 0.35 + vec2(time * 0.04, -time * 0.03)) - 0.5;
  float nz = shoreNoise(p * 0.35 + vec2(8.4 - time * 0.03, 2.2 + time * 0.035)) - 0.5;
  return vec2(nx, nz) * ${C.ripple.toFixed(3)} * kill;
}
float kzCalmEdge(float landDistance) {
  return 1.0 - smoothstep(0.0, ${C.edgeM.toFixed(2)}, max(landDistance, 0.0));
}
vec3 kzCalmShade(vec3 light, vec3 eye, vec3 sunDir, vec3 skyHorizon, vec3 skyCool, vec3 skyWarm, float landDistance, float calm) {
  float absY = clamp(abs(eye.y), 0.0, 1.0);
  float grazing = pow(1.0 - absY, 4.5);
  float exz = length(eye.xz);
  float sxz = length(sunDir.xz);
  float sunward = 0.5;
  if (exz > 0.0001 && sxz > 0.0001) sunward = clamp(dot(-eye.xz / exz, sunDir.xz / sxz) * 0.5 + 0.5, 0.0, 1.0);
  vec3 skyLow = mix(skyCool, skyWarm, pow(sunward, 2.2));
  vec3 sky = mix(skyHorizon, skyLow, 0.65);
  vec3 mirror = mix(light, sky, 0.06 + 0.94 * grazing);
  float bank = (1.0 - smoothstep(0.0, ${C.bankM.toFixed(1)}, max(landDistance, 0.0))) * mix(0.28, 0.88, grazing);
  vec3 shaded = mix(mirror, vec3(0.045, 0.095, 0.055), bank * 0.72);
  return mix(light, shaded, calm);
}
float kzCalmGlitter(vec3 eye, vec3 worldN, vec3 sunDir, float calm) {
  float exz = length(eye.xz);
  float sxz = length(sunDir.xz);
  if (exz < 0.0001 || sxz < 0.0001) return 0.0;
  vec3 reflected = reflect(-eye, normalize(worldN));
  float align = max(dot(normalize(reflected), normalize(sunDir)), 0.0);
  float facing = max(dot(-eye.xz / exz, sunDir.xz / sxz), 0.0);
  float powerA = mix(${C.glitterWide.toFixed(1)}, ${C.glitterNarrow.toFixed(1)}, calm);
  float powerF = mix(${C.facingWide.toFixed(1)}, ${C.facingNarrow.toFixed(1)}, calm);
  float gain = mix(${C.glitterGain.toFixed(2)}, ${C.glitterCalm.toFixed(2)}, calm) * calm;
  return pow(align, powerA) * pow(facing, powerF) * gain;
}
`;
// Old glitter is faded, then one narrow path is added after the mirror. Doing both in place would stack two suns at half calm.
function swap(fragment, from, to, required = false) {
  const n = fragment.split(from).length - 1;
  if (n === 0) {
    if (required) throw new Error('calm sea anchor missing');
    return fragment;
  }
  if (n !== 1) throw new Error('calm sea anchor repeated');
  return fragment.replace(from, to);
}
export function seaCalmFragment(fragment) {
  fragment = swap(fragment, '#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\nuniform float uSeaCalm;\nuniform vec3 uCalmSkyCool, uCalmSkyWarm;\n${SEA_CALM_GLSL}`, true);
  fragment = swap(fragment, 'vec3 nw=normalize(vec3(slopes.x,1.0,slopes.y));', `float calmFoot=max(length(fwidth(vSeaWorld.xz)),0.001);
          slopes*=(1.0-uSeaCalm);
          slopes+=kzCalmRipple(p,uShoreTime,calmFoot)*uSeaCalm;
          vec3 nw=normalize(vec3(slopes.x,1.0,slopes.y));`, true);
  fragment = swap(fragment, 'outgoingLight=mix(outgoingLight,(uShore3>.5?vec3(.56,.63,.60):vec3(.72,.78,.76))*mix(.55,1.0,uSeaDay),seaFoam);', `bool calmInside=all(greaterThanEqual(seaUV,vec2(0.0)))&&all(lessThanEqual(seaUV,vec2(1.0)));
        float calmLandD=calmInside?landDistance:3000.0;
        seaFoam*=(1.0-uSeaCalm);
        seaFoam=max(seaFoam,kzCalmEdge(calmLandD)*uSeaCalm*0.28);
        outgoingLight=mix(outgoingLight,(uShore3>.5?vec3(.56,.63,.60):vec3(.72,.78,.76))*mix(.55,1.0,uSeaDay),seaFoam);`, true);
  fragment = swap(fragment, 'pow(alignment,12.0)*.7)*pow(1.0-abs(vd.y),2.0);', 'pow(alignment,12.0)*.7)*pow(1.0-abs(vd.y),2.0)*(1.0-uSeaCalm);');
  fragment = swap(fragment, 'outgoingLight+=uSeaSun*discPath;', 'outgoingLight+=uSeaSun*discPath*(1.0-uSeaCalm);');
  fragment = swap(fragment, '*(1.0-sea2G)*sea2SwellGain(seaRange);', '*(1.0-sea2G)*sea2SwellGain(seaRange)*(1.0-uSeaCalm);');
  fragment = swap(fragment, '*sea4Glitter(', '*(1.0-uSeaCalm)*sea4Glitter(');
  fragment = swap(fragment, '*seaGlint6(eye6,worldN6,SUN_DIR_W)*uShore6;', '*seaGlint6(eye6,worldN6,SUN_DIR_W)*uShore6*(1.0-uSeaCalm);');
  fragment = swap(fragment, '*sea2Brightness;', '*sea2Brightness*(1.0-uSeaCalm);');
  fragment = swap(fragment, 'outgoingLight=mix(outgoingLight,uWaterSkyHorizon,horizon4);', 'outgoingLight=mix(outgoingLight,uWaterSkyHorizon,horizon4*(1.0-uSeaCalm));');
  fragment = swap(fragment, 'outgoingLight=mix(outgoingLight,uSea2>.5?sea2Sky(vSeaWorld-cameraPosition):uWaterSkyHorizon,horizon4);', 'outgoingLight=mix(outgoingLight,uSea2>.5?sea2Sky(vSeaWorld-cameraPosition):uWaterSkyHorizon,horizon4*(1.0-uSeaCalm));');
  return swap(fragment, '#include <opaque_fragment>', `{
          vec3 calmEye=normalize(cameraPosition-vSeaWorld);
          vec3 calmNormal=normalize((vec4(normal,0.0)*viewMatrix).xyz);
          outgoingLight=kzCalmShade(outgoingLight,calmEye,SUN_DIR_W,uWaterSkyHorizon,uCalmSkyCool,uCalmSkyWarm,calmLandD,uSeaCalm);
          outgoingLight+=uSeaSun*kzCalmGlitter(calmEye,calmNormal,SUN_DIR_W,uSeaCalm);
        }
        #include <opaque_fragment>`, true);
}
