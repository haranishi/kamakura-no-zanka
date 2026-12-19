// Instanced bamboo groves (near culms + leaf sprays, mid clump cards, far 24 m plume bands).
// At most 4 main-pass draw calls, shared wind uniforms, dithered LOD hand-over, walking colliders and debug hooks.
import * as THREE from '../vendor/three.module.min.js';
import { GUST_GLSL } from './kamakura-gust.js';
import { addColliderCircles } from './collision.js';
import {
  BAMBOO as B, bambooEnabled, bambooDebug, bamboo2Enabled, bambooPolicy, prepareBamboo, createBambooSelection, selectBamboo,
} from './kamakura-bamboo.js';
import {
  BAMBOO_ART as A, BAMBOO_ART2 as A2, bambooCulmGeometry, bambooSprayGeometry, bambooMidGeometry, bambooMidGeometry2,
  bambooFarGeometry,
} from './kamakura-bamboo-kit.js';

export const BAMBOO_ATTRIBUTE_SLOTS = 12; // max vertex-attribute slots per bamboo program (WebGL guarantees 16; mat4 uses 4).

const glsl3 = c => `vec3(${c.map(v => v.toFixed(6)).join(', ')})`;

export const BAMBOO_COMMON_GLSL = `
${GUST_GLSL}
float kzBambooRand(float n) {
  return fract(sin(n * 91.3458) * 47453.5453);
}
float kzBambooDither(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}
vec2 kzBambooWindXZ(vec2 worldXZ, float t, float heightM, float phase, float uTimeVal, float uWindVal, vec2 uWindDirVal) {
  float ct = clamp(t, 0.0, 1.0);
  float bend = ct * ct * sqrt(max(ct, 0.0001));
  float ph = phase * 6.2831853 + worldXZ.x * 0.27 + worldXZ.y * 0.19;
  float slow = sin(uTimeVal * 1.15 + ph) * 0.24 * bend;
  float band = kzGustBand(worldXZ, uTimeVal, uWindDirVal);
  float gust = (0.14 + 0.44 * band) * bend;
  float crossWave = sin(uTimeVal * 2.35 + ph * 1.7 + ct * 2.4) * 0.09 * bend;
  vec2 crossDir = vec2(-uWindDirVal.y, uWindDirVal.x);
  float amp = clamp(uWindVal, 0.0, 1.5) * heightM * 0.088;
  return (uWindDirVal * (slow + gust) + crossDir * crossWave) * amp;
}
`;

export const BAMBOO_NEAR_CULM_VERT_PARS = `
uniform float uTime, uWind;
uniform vec2 uWindDir, uBambooNearFade;
uniform vec3 uBambooViewer;
attribute vec4 aBambooCulm;
attribute vec4 aBambooAnim;
varying float vBambooMeter;
varying float vBambooAngle;
varying float vBambooFade;
${BAMBOO_COMMON_GLSL}
`;

export const BAMBOO_NEAR_CULM_VERT_BODY = `
float bT = clamp(position.y, 0.0, 1.0);
float bH = aBambooCulm.y;
float bLean = aBambooCulm.z;
float bArch = aBambooCulm.w;
float bArchPow = bT * bT * sqrt(max(bT, 0.0001));
float bBend = (bLean * bT + bArch * bArchPow) * bH;
float bDrop = (bLean * bLean * 0.42 * bT + bArch * bArch * 0.58 * bArchPow * bT) * bH;
vec3 transformed = vec3(position.x * aBambooCulm.x + bBend, position.y * bH - bDrop, position.z * aBambooCulm.x);
vec2 bWorldXZ = instanceMatrix[3].xz;
vec2 bWindW = kzBambooWindXZ(bWorldXZ, bT, bH, aBambooAnim.x, uTime, uWind, uWindDir);
vec2 bLocalW = vec2(dot(bWindW, normalize(instanceMatrix[0].xz + vec2(0.0001, 0.0))), dot(bWindW, normalize(instanceMatrix[2].xz + vec2(0.0001, 0.0))));
transformed.xz += bLocalW;
transformed.y -= dot(bWindW, bWindW) / max(bH * 1.8, 1.0);
vBambooMeter = position.y * bH;
float bHaveXZ = step(0.0001, abs(position.x) + abs(position.z));
vBambooAngle = bHaveXZ > 0.5 ? atan(position.z, mix(1.0, position.x, bHaveXZ)) : 0.0;
float bDist = distance(aBambooAnim.zw, uBambooViewer.xz);
vBambooFade = smoothstep(uBambooNearFade.x, uBambooNearFade.y, bDist);
`;

export const BAMBOO_NEAR_CULM_FRAG_PARS = `
uniform float uBambooDebug;
varying float vBambooMeter;
varying float vBambooAngle;
varying float vBambooFade;
float kzBambooDitherFrag(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}
`;

export const BAMBOO_NEAR_CULM_FRAG_ALPHA = `
if (vBambooFade > 0.0 && (vBambooFade >= 1.0 || kzBambooDitherFrag(gl_FragCoord.xy) < vBambooFade)) discard;
`;

export const BAMBOO_NEAR_CULM_FRAG_COLOR = `
if (uBambooDebug < 0.5) {
  // Internodes tighten near the base (~26 cm) and lengthen upward (~36 cm); dark ring + pale chalky lip below each node.
  float bM = max(0.0, vBambooMeter);
  float bNodePhase = bM * 2.7 + 1.6 * log(1.0 + bM * 0.7);
  float bFrac = fract(bNodePhase);
  float bRing = 1.0 - smoothstep(0.0, 0.055, min(bFrac, 1.0 - bFrac));
  float bChalk = smoothstep(0.05, 0.09, bFrac) * (1.0 - smoothstep(0.09, 0.16, bFrac));
  float bGrain = 0.95 + 0.05 * sin(vBambooAngle * 14.0);
  diffuseColor.rgb = mix(diffuseColor.rgb * bGrain, ${glsl3(A.culmNode)}, bRing * 0.72);
  diffuseColor.rgb += vec3(0.045, 0.050, 0.032) * bChalk;
}
`;

export const BAMBOO_NEAR_SPRAY_VERT_PARS = `
uniform float uTime, uWind;
uniform vec2 uWindDir, uBambooNearFade;
uniform vec3 uBambooViewer;
attribute vec2 aSprayNode;
attribute vec4 aBambooCulm;
attribute vec4 aBambooAnim;
varying vec2 vBambooUv;
varying float vBambooSeed;
varying float vBambooHeightT;
varying float vBambooFade;
${BAMBOO_COMMON_GLSL}
`;

export const BAMBOO_NEAR_SPRAY_VERT_BODY = `
float bT = clamp(aSprayNode.x, 0.0, 1.0);
float bH = aBambooCulm.y;
float bLean = aBambooCulm.z;
float bArch = aBambooCulm.w;
float bArchPow = bT * bT * sqrt(max(bT, 0.0001));
float bBend = (bLean * bT + bArch * bArchPow) * bH;
float bDrop = (bLean * bLean * 0.42 * bT + bArch * bArch * 0.58 * bArchPow * bT) * bH;
float bSprayScale = 0.45 + 0.55 * (bH / 12.0);
vec3 bAnchor = vec3(bBend, bT * bH - bDrop, 0.0);
float bFlutter = sin(uTime * 6.2 + aBambooAnim.x * 18.0 + aSprayNode.y * 13.0) * 0.042 * clamp(uWind, 0.0, 1.5) * bT * uv.x;
vec3 transformed = bAnchor + position * bSprayScale + vec3(0.0, bFlutter * 0.4, bFlutter);
vec2 bWorldXZ = instanceMatrix[3].xz;
vec2 bWindW = kzBambooWindXZ(bWorldXZ, bT, bH, aBambooAnim.x, uTime, uWind, uWindDir);
vec2 bLocalW = vec2(dot(bWindW, normalize(instanceMatrix[0].xz + vec2(0.0001, 0.0))), dot(bWindW, normalize(instanceMatrix[2].xz + vec2(0.0001, 0.0))));
transformed.xz += bLocalW;
transformed.y -= dot(bWindW, bWindW) / max(bH * 1.8, 1.0);
vBambooUv = uv;
vBambooSeed = fract(aBambooAnim.y + aSprayNode.y);
vBambooHeightT = bT;
float bDist = distance(aBambooAnim.zw, uBambooViewer.xz);
vBambooFade = smoothstep(uBambooNearFade.x, uBambooNearFade.y, bDist);
`;

export const BAMBOO_NEAR_SPRAY_FRAG_PARS = `
uniform float uBambooDebug;
varying vec2 vBambooUv;
varying float vBambooSeed;
varying float vBambooHeightT;
varying float vBambooFade;
float kzSprayRand(float n) {
  return fract(sin(n * 91.3458) * 47453.5453);
}
float kzSprayDither(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}
float kzBambooSprayPart(vec2 uv, float seed) {
  float u = uv.x;
  float v = uv.y;
  float twigY = 0.60 - 0.16 * u - 0.12 * u * u + 0.04 * sin(u * 5.0 + seed * 6.2831853);
  if (u >= 0.0 && u <= 0.95 && abs(v - twigY) < 0.015 * (1.0 - 0.50 * u)) return 1.0;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float h1 = kzSprayRand(fi * 3.7 + seed * 29.0);
    float h2 = kzSprayRand(fi * 5.3 + seed * 41.0 + 3.0);
    float bu = 0.08 + fi * 0.128 + (h1 - 0.5) * 0.035;
    float bv = 0.60 - 0.16 * bu - 0.12 * bu * bu + 0.04 * sin(bu * 5.0 + seed * 6.2831853);
    float side = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
    for (int j = 0; j < 4; j++) {
      float fj = float(j);
      float ang = side * (0.22 + fj * 0.28) - 0.38 - 0.14 * bu + (h2 - 0.5) * 0.18;
      float ca = cos(ang);
      float sa = sin(ang);
      float dx = u - bu;
      float dy = v - bv;
      float along = dx * ca + dy * sa;
      float across = -dx * sa + dy * ca;
      float len = (0.30 + 0.13 * kzSprayRand(fi * 7.1 + fj * 2.9 + seed * 17.0)) * (1.0 - 0.18 * abs(bu - 0.50));
      if (along > 0.0 && along < len) {
        float s = clamp(along / len, 0.0001, 0.9999);
        float curve = across + 0.052 * s * s;
        float halfW = 0.048 * sin(3.1415926 * pow(s, 0.68));
        if (abs(curve) < halfW) return s > 0.58 ? 3.0 : 2.0;
      }
    }
  }
  return 0.0;
}
`;

export const BAMBOO_NEAR_SPRAY_FRAG_ALPHA = `
if (vBambooFade > 0.0 && (vBambooFade >= 1.0 || kzSprayDither(gl_FragCoord.xy) < vBambooFade)) discard;
float bSprayId = kzBambooSprayPart(vBambooUv, vBambooSeed);
if (bSprayId < 0.5) discard;
`;

export const BAMBOO_NEAR_SPRAY_FRAG_COLOR = `
if (vBambooFade > 0.0 && (vBambooFade >= 1.0 || kzSprayDither(gl_FragCoord.xy) < vBambooFade)) discard;
float bSprayId = kzBambooSprayPart(vBambooUv, vBambooSeed);
if (bSprayId < 0.5) discard;
if (uBambooDebug < 0.5) {
  vec3 bLeafCol = mix(${glsl3(A.leafBase)}, ${glsl3(A.leafMid)}, smoothstep(0.45, 0.95, vBambooHeightT));
  vec3 bPartCol = bSprayId < 1.5 ? ${glsl3(A.twigColor)} : bSprayId > 2.5 ? ${glsl3(A.leafTip)} : bLeafCol;
  diffuseColor.rgb *= bPartCol;
}
`;

export const BAMBOO_MID_VERT_PARS = `
uniform float uTime, uWind;
uniform vec2 uWindDir, uBambooNearFade, uBambooMidFade;
uniform vec3 uBambooViewer;
attribute vec2 aBambooPart;
attribute vec4 aBambooAnim;
varying vec2 vBambooUv;
varying float vBambooPartId;
varying float vBambooSeed;
varying vec2 vBambooFade;
${BAMBOO_COMMON_GLSL}
`;

export const BAMBOO_MID_VERT_BODY = `
float bT = clamp(position.y, 0.0, 1.0);
float bH = aBambooAnim.z;
float bR = aBambooAnim.w;
vec3 transformed = vec3(position.x * bR, position.y * bH, position.z * bR);
vec2 bWorldXZ = instanceMatrix[3].xz;
vec2 bWindW = kzBambooWindXZ(bWorldXZ, bT, bH, aBambooAnim.x, uTime, uWind, uWindDir);
vec2 bLocalW = vec2(dot(bWindW, normalize(instanceMatrix[0].xz + vec2(0.0001, 0.0))), dot(bWindW, normalize(instanceMatrix[2].xz + vec2(0.0001, 0.0))));
transformed.xz += bLocalW;
vBambooUv = uv;
vBambooPartId = aBambooPart.x;
vBambooSeed = fract(aBambooAnim.y + aBambooPart.y);
float bDist = distance(bWorldXZ, uBambooViewer.xz);
float bEnter = smoothstep(uBambooNearFade.x, uBambooNearFade.y, bDist);
float bLeave = smoothstep(uBambooMidFade.x, uBambooMidFade.y, bDist);
vBambooFade = vec2(bEnter, bLeave);
`;

export const BAMBOO_MID_FRAG_PARS = `
uniform float uBambooDebug;
varying vec2 vBambooUv;
varying float vBambooPartId;
varying float vBambooSeed;
varying vec2 vBambooFade;
float kzMidRand(float n) {
  return fract(sin(n * 91.3458) * 47453.5453);
}
float kzMidDither(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}
float kzBambooMidCulm(vec2 uv, float seed) {
  float count = 5.0;
  float cells = uv.x * count;
  float cell = floor(cells);
  float c = fract(cells) - 0.5;
  float h1 = kzMidRand(cell * 4.3 + seed * 23.0);
  float h2 = kzMidRand(cell * 7.1 + seed * 37.0 + 5.0);
  float outward = ((cell + 0.5) / count - 0.5) * 0.42;
  float swayX = c - outward * uv.y * uv.y * 0.85 - (h1 - 0.5) * 0.28;
  float halfW = (0.042 + 0.022 * h1) * (1.0 - 0.52 * uv.y);
  if (abs(swayX) > halfW || uv.y > 0.88 + 0.10 * h2) return 0.0;
  float node = fract(uv.y * 16.0 + h1 * 3.0);
  if (node < 0.11) return 1.0;
  return h2 < 0.20 ? 3.0 : 2.0;
}
float kzBambooMidPlume(vec2 uv, float seed) {
  float x = uv.x * 2.0 - 1.0;
  float v = uv.y;
  float widthEnv = smoothstep(0.0, 0.36, v) * (1.0 - 0.32 * smoothstep(0.68, 1.02, v));
  if (abs(x) > widthEnv * 0.96) return 0.0;
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float h1 = kzMidRand(fi * 3.1 + seed * 31.0);
    float h2 = kzMidRand(fi * 5.7 + seed * 47.0 + 2.0);
    float cx = (h1 * 2.0 - 1.0) * 0.56 * widthEnv;
    float cy = 0.16 + fi * 0.10 + (h2 - 0.5) * 0.06;
    float side = cx >= 0.0 ? 1.0 : -1.0;
    for (int j = 0; j < 2; j++) {
      float fj = float(j);
      float ang = side * (0.15 + fj * 0.42) - 0.35 - 0.18 * h2;
      float ca = cos(ang);
      float sa = sin(ang);
      float dx = (x - cx) * 0.5;
      float dy = v - cy;
      float along = dx * ca + dy * sa;
      float across = -dx * sa + dy * ca;
      float len = 0.24 + 0.16 * kzMidRand(fi * 6.3 + fj * 3.1 + seed * 19.0);
      if (along > -0.04 && along < len) {
        float s = clamp((along + 0.04) / (len + 0.04), 0.0001, 0.9999);
        float curve = across + 0.065 * s * s;
        float halfW = 0.072 * sin(3.1415926 * pow(s, 0.65));
        float notch = fract(s * 9.0 + across * 16.0 + h1 * 5.0);
        if (abs(curve) < halfW && (abs(curve) < halfW * 0.45 || notch < 0.72)) {
          return v > 0.62 && s > 0.45 ? 3.0 : v < 0.34 ? 1.0 : 2.0;
        }
      }
    }
  }
  return 0.0;
}
`;

export const BAMBOO_MID_FRAG_ALPHA = `
float bMidDither = kzMidDither(gl_FragCoord.xy);
if (vBambooFade.x < 1.0 && (vBambooFade.x <= 0.0 || bMidDither >= vBambooFade.x)) discard;
if (vBambooFade.y > 0.0 && (vBambooFade.y >= 1.0 || bMidDither < vBambooFade.y)) discard;
float bMidId = vBambooPartId < 0.5 ? kzBambooMidCulm(vBambooUv, vBambooSeed) : kzBambooMidPlume(vBambooUv, vBambooSeed);
if (bMidId < 0.5) discard;
`;

export const BAMBOO_MID_FRAG_COLOR = `
float bMidDither = kzMidDither(gl_FragCoord.xy);
if (vBambooFade.x < 1.0 && (vBambooFade.x <= 0.0 || bMidDither >= vBambooFade.x)) discard;
if (vBambooFade.y > 0.0 && (vBambooFade.y >= 1.0 || bMidDither < vBambooFade.y)) discard;
float bMidId = vBambooPartId < 0.5 ? kzBambooMidCulm(vBambooUv, vBambooSeed) : kzBambooMidPlume(vBambooUv, vBambooSeed);
if (bMidId < 0.5) discard;
if (uBambooDebug < 0.5) {
  vec3 bCol = vec3(1.0);
  if (vBambooPartId < 0.5) {
    bCol = bMidId < 1.5 ? ${glsl3(A.culmNode)} : bMidId > 2.5 ? ${glsl3(A.culmOld)} : ${glsl3(A.culmGreen)};
  } else {
    bCol = bMidId < 1.5 ? ${glsl3(A.leafBase)} : bMidId > 2.5 ? ${glsl3(A.leafTip)} : ${glsl3(A.leafMid)};
  }
  diffuseColor.rgb *= bCol;
}
`;

// W2c-46 (`bamboo2`): the middle level as the overlook sees it. The pixel size comes from fwidth before any discard.
export const BAMBOO_MID2_FRAG_PARS = `
uniform float uBambooDebug;
varying vec2 vBambooUv;
varying float vBambooPartId;
varying float vBambooSeed;
varying vec2 vBambooFade;
float kzMidRand(float n) {
  return fract(sin(n * 91.3458) * 47453.5453);
}
float kzMidDither(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}
float kzBambooMidCulm2(vec2 uv, float seed, float px) {
  float count = ${A2.culmsPerCard.toFixed(1)};
  float cells = uv.x * count;
  float cell = floor(cells);
  float c = fract(cells) - 0.5;
  float h1 = kzMidRand(cell * 4.3 + seed * 23.0);
  float h2 = kzMidRand(cell * 7.1 + seed * 37.0 + 5.0);
  float outward = ((cell + 0.5) / count - 0.5) * 0.30;
  float swayX = c - outward * uv.y * uv.y * 0.85 - (h1 - 0.5) * 0.34;
  // Held to a visible width above the foot of the grove only: at the foot the culms keep their own thickness and the
  // grove stays as before, dark and open, for riders and banners passing in front of it.
  float bLift = smoothstep(${A2.culmFootFrom.toFixed(3)}, ${A2.culmFootTo.toFixed(3)}, uv.y);
  float halfW = min(max((0.042 + 0.022 * h1) * (1.0 - 0.45 * uv.y), ${A2.culmMinPx.toFixed(3)} * px * count * bLift), ${A2.culmMaxHalf.toFixed(3)});
  float h3 = kzMidRand(cell * 11.3 + seed * 7.0 + 3.0);
  if (abs(swayX) < halfW && uv.y < 0.90 + 0.09 * h2) return (h2 < 0.22 ? 3.0 : 2.0) + 0.45 * h3;
  // The dim inside between the culms, with a ragged outline and gaps (a solid panel read as a dark post on a lone clump).
  float edge = abs(uv.x * 2.0 - 1.0);
  float hf = kzMidRand(cell * 13.7 + floor(uv.y * 7.0) * 3.1 + seed * 19.0);
  float hg = kzMidRand(floor(uv.x * 12.0) * 5.9 + floor(uv.y * 9.0) * 2.7 + seed * 23.0);
  if (uv.y > ${A2.culmFootFrom.toFixed(3)} && uv.y < 0.48 + 0.22 * h1 && edge < (0.80 - 0.28 * uv.y) * (0.80 + 0.30 * hg) && hf > 0.22) return 1.0;
  return 0.0;
}
// Three plumes leaning outward over the culm tops, the leaves as chevrons drooping from each plume's axis (a hanging
// strand read as a willow, a dome of speckles as a broadleaf on a pole, short layered strands as a broadleaf crown).
float kzBambooMidCrown2(vec2 uv, float seed) {
  float x = uv.x * 2.0 - 1.0;
  float v = uv.y;
  float k = ${A2.plumes.toFixed(1)};
  float fi = floor(uv.x * k);
  float h1 = kzMidRand(fi * 3.7 + seed * 29.0);
  float h2 = kzMidRand(fi * 5.3 + seed * 41.0);
  float ax = (fi + 0.5) / k * 2.0 - 1.0;
  float dx = x - (ax + ax * 0.25 * v * v);
  float v0 = 0.08 + 0.20 * h1;
  float v1 = 0.92 + 0.08 * h2 - 0.25 * abs(ax);
  if (v < v0 || v > v1) return 0.0;
  float t = (v - v0) / (v1 - v0);
  if (abs(dx) > 1.05 / k * sin(3.1415926 * pow(t, 0.7))) return 0.0;
  if (fract((v + abs(dx) * 0.8) * 9.0 + h1) > 0.62) return 0.0;
  return t > 0.75 ? 3.0 : 2.0;
}
`;

export const BAMBOO_MID2_FRAG_ALPHA = `
float bMidPx = fwidth(vBambooUv.x);
float bMidDither = kzMidDither(gl_FragCoord.xy);
if (vBambooFade.x < 1.0 && (vBambooFade.x <= 0.0 || bMidDither >= vBambooFade.x)) discard;
if (vBambooFade.y > 0.0 && (vBambooFade.y >= 1.0 || bMidDither < vBambooFade.y)) discard;
float bMidId = vBambooPartId < 0.5 ? kzBambooMidCulm2(vBambooUv, vBambooSeed, bMidPx) : kzBambooMidCrown2(vBambooUv, vBambooSeed);
if (bMidId < 0.5) discard;
`;

export const BAMBOO_MID2_FRAG_COLOR = BAMBOO_MID2_FRAG_ALPHA + `
if (uBambooDebug < 0.5) {
  vec3 bCol = vec3(1.0);
  if (vBambooPartId < 0.5) {
    // The foot of the grove stays dark and calm: the culms light up from a quarter of their height (riders and banners
    // in front of a grove are read against its foot).
    float bTone = 0.80 + 0.5 * fract(bMidId);
    float bFoot = mix(${A2.culmFoot.toFixed(3)}, 1.0, smoothstep(${A2.culmFootFrom.toFixed(3)}, ${A2.culmFootTo.toFixed(3)}, vBambooUv.y));
    bCol = bMidId < 1.5 ? ${glsl3(A2.culmShade)} * (0.7 + 0.6 * vBambooUv.y)
      : (bMidId >= 3.0 ? ${glsl3(A2.culmOld)} : ${glsl3(A2.culmLight)}) * bTone * bFoot;
  } else {
    bCol = bMidId < 1.5 ? ${glsl3(A2.leafBase)} : bMidId > 2.5 ? ${glsl3(A2.leafTip)} : ${glsl3(A2.leafMid)};
  }
  diffuseColor.rgb *= bCol;
}
`;

export const BAMBOO_FAR_VERT_PARS = `
uniform float uTime, uWind;
uniform vec2 uWindDir;
uniform vec3 uBambooViewer;
uniform vec4 uBambooFarFade;
attribute vec4 aBambooAnim;
varying vec3 vBambooLocal;
varying float vBambooTop;
varying vec2 vBambooFade;
${BAMBOO_COMMON_GLSL}
`;

export const BAMBOO_FAR_VERT_BODY = `
float bT = clamp(position.y, 0.0, 1.0);
float bH = aBambooAnim.z;
float bR = aBambooAnim.w;
vec3 bRest = vec3(position.x * bR, position.y * bH, position.z * bR);
vec3 transformed = bRest;
vec2 bWorldXZ = instanceMatrix[3].xz;
vec2 bWindW = kzBambooWindXZ(bWorldXZ, bT, bH, aBambooAnim.x, uTime, uWind, uWindDir) * 0.45;
vec2 bLocalW = vec2(dot(bWindW, normalize(instanceMatrix[0].xz + vec2(0.0001, 0.0))), dot(bWindW, normalize(instanceMatrix[2].xz + vec2(0.0001, 0.0))));
transformed.xz += bLocalW;
vBambooLocal = bRest;
vBambooTop = position.y;
// A mound stands for every clump of its cell, and each clump leaves the middle level by its own distance. So the mound
// enters by the distance of its farthest clump (aBambooAnim.y metres beyond its centre at most): where that clump's card
// is dropped the mound is already drawn, and so it is for every nearer clump of the cell.
float bDist = distance(bWorldXZ, uBambooViewer.xz);
float bEnter = smoothstep(uBambooFarFade.x, uBambooFarFade.y, bDist + aBambooAnim.y);
float bLeave = smoothstep(uBambooFarFade.z, uBambooFarFade.w, bDist);
vBambooFade = vec2(bEnter, bLeave);
`;

export const BAMBOO_FAR_FRAG_PARS = `
uniform float uBambooDebug;
varying vec3 vBambooLocal;
varying float vBambooTop;
varying vec2 vBambooFade;
float kzFarHash(vec3 p) {
  return fract(sin(dot(p, vec3(12.9898, 37.719, 78.233))) * 43758.5453);
}
float kzFarNoise(vec3 p) {
  vec3 b = floor(p);
  vec3 t = fract(p);
  t = t * t * (3.0 - 2.0 * t);
  return mix(
    mix(mix(kzFarHash(b), kzFarHash(b + vec3(1.0, 0.0, 0.0)), t.x),
        mix(kzFarHash(b + vec3(0.0, 1.0, 0.0)), kzFarHash(b + vec3(1.0, 1.0, 0.0)), t.x), t.y),
    mix(mix(kzFarHash(b + vec3(0.0, 0.0, 1.0)), kzFarHash(b + vec3(1.0, 0.0, 1.0)), t.x),
        mix(kzFarHash(b + vec3(0.0, 1.0, 1.0)), kzFarHash(b + vec3(1.0, 1.0, 1.0)), t.x), t.y),
    t.z
  );
}
float kzFarDither(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}
`;

export const BAMBOO_FAR_FRAG_ALPHA = `
float bFarDither = kzFarDither(gl_FragCoord.xy);
if (vBambooFade.x < 1.0 && (vBambooFade.x <= 0.0 || bFarDither >= vBambooFade.x)) discard;
if (vBambooFade.y > 0.0 && (vBambooFade.y >= 1.0 || bFarDither < vBambooFade.y)) discard;
`;

export const BAMBOO_FAR_FRAG_RIM = `
float bRim = 1.0 - abs(dot(normalize(vViewPosition), normal));
if (bRim > 0.48 && kzFarNoise(vBambooLocal * 0.45 + vec3(5.3)) < (bRim - 0.48) * 1.65) discard;
// Leaves take the light from above whichever way the side of the mound faces, as the cards of the middle level do. Lit by
// its own facets, a mound showed one pale side and one dark side where the cards before it were even.
normal = normalize(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, 0.78));
`;

export const BAMBOO_FAR_FRAG_COLOR = `
float bFarDither = kzFarDither(gl_FragCoord.xy);
if (vBambooFade.x < 1.0 && (vBambooFade.x <= 0.0 || bFarDither >= vBambooFade.x)) discard;
if (vBambooFade.y > 0.0 && (vBambooFade.y >= 1.0 || bFarDither < vBambooFade.y)) discard;
// The top of a grove is tips of culms, not an edge: the crown thins out towards the top.
if (vBambooTop > 0.74 && kzFarNoise(vec3(vBambooLocal.x * 0.9, vBambooLocal.y * 0.5, vBambooLocal.z * 0.9) + vec3(3.7)) < (vBambooTop - 0.74) * 1.9) discard;
if (uBambooDebug < 0.5) {
  // Sprays of leaves with the dark between them, at about the size the cards of the middle level show them, and the
  // culms as upright streaks on the lower side: an even surface read as cloth or moss, not as a grove.
  float bMass = kzFarNoise(vBambooLocal * 0.20) * 0.30;
  float bSpray = kzFarNoise(vec3(vBambooLocal.x * 1.2, vBambooLocal.y * 0.6, vBambooLocal.z * 1.2) + vec3(9.1));
  float bCane = kzFarNoise(vec3(vBambooLocal.x * 1.3, vBambooLocal.y * 0.06, vBambooLocal.z * 1.3) + vec3(2.3));
  float bLower = 1.0 - smoothstep(0.35, 0.62, vBambooTop);
  diffuseColor.rgb *= (0.80 + bMass) * mix(0.62, 1.10, smoothstep(0.30, 0.62, bSpray)) * mix(1.0, 0.70 + 0.42 * bCane, bLower);
}
`;

// W2c-46 (`bamboo2`): a far mound with the culms of its lower part as light upright streaks on the shade of the grove,
// in the yellow green of the middle level's cards beside it (the soft green mound read as a willow beside them).
export const BAMBOO_FAR2_FRAG_COLOR = `
// Upright lines around the mound (by bearing from its axis), held to a visible width like the culms of the cards. The
// pixel size is taken before any discard.
float bCells = (atan(vBambooLocal.z, vBambooLocal.x + 0.0001) * 0.1591549 + 0.5) * 40.0;
float bCellPx = fwidth(bCells);
float bFarDither = kzFarDither(gl_FragCoord.xy);
if (vBambooFade.x < 1.0 && (vBambooFade.x <= 0.0 || bFarDither >= vBambooFade.x)) discard;
if (vBambooFade.y > 0.0 && (vBambooFade.y >= 1.0 || bFarDither < vBambooFade.y)) discard;
if (vBambooTop > 0.74 && kzFarNoise(vec3(vBambooLocal.x * 0.9, vBambooLocal.y * 0.5, vBambooLocal.z * 0.9) + vec3(3.7)) < (vBambooTop - 0.74) * 1.9) discard;
if (uBambooDebug < 0.5) {
  float bMass = kzFarNoise(vBambooLocal * 0.20) * 0.30;
  float bSpray = kzFarNoise(vec3(vBambooLocal.x * 1.2, vBambooLocal.y * 0.6, vBambooLocal.z * 1.2) + vec3(9.1));
  float bH = kzFarHash(vec3(floor(bCells), 1.7, 3.1));
  float bCulm = step(abs(fract(bCells) - 0.5 + 0.3 * (bH - 0.5)), min(max(0.10 + 0.08 * bH, 0.7 * bCellPx), 0.35));
  float bLower = 1.0 - smoothstep(0.50, 0.78, vBambooTop);
  diffuseColor.rgb *= vec3(1.10, 1.05, 0.80) * (0.80 + bMass)
    * mix(mix(0.62, 1.15, smoothstep(0.30, 0.62, bSpray)), mix(0.50, 1.35, bCulm), bLower);
}
`;

export function installBambooShader(material, uniforms, kind, { depth = false, debug = false, v2 = false } = {}) {
  // The middle and far levels have a `bamboo2` form; the near level is the same either way.
  const mid2 = v2 && kind === 'mid';
  const far2 = v2 && kind === 'far' && !depth; // the far level casts no shadow: only its colour pass changes
  const specs = {
    culm: {
      vp: BAMBOO_NEAR_CULM_VERT_PARS, vb: BAMBOO_NEAR_CULM_VERT_BODY,
      fp: BAMBOO_NEAR_CULM_FRAG_PARS, fa: BAMBOO_NEAR_CULM_FRAG_ALPHA, fc: BAMBOO_NEAR_CULM_FRAG_ALPHA + '\n' + BAMBOO_NEAR_CULM_FRAG_COLOR,
      useUv: false,
    },
    spray: {
      vp: BAMBOO_NEAR_SPRAY_VERT_PARS, vb: BAMBOO_NEAR_SPRAY_VERT_BODY,
      fp: BAMBOO_NEAR_SPRAY_FRAG_PARS, fa: BAMBOO_NEAR_SPRAY_FRAG_ALPHA, fc: BAMBOO_NEAR_SPRAY_FRAG_COLOR,
      useUv: true,
    },
    mid: mid2 ? {
      vp: BAMBOO_MID_VERT_PARS, vb: BAMBOO_MID_VERT_BODY,
      fp: BAMBOO_MID2_FRAG_PARS, fa: BAMBOO_MID2_FRAG_ALPHA, fc: BAMBOO_MID2_FRAG_COLOR,
      useUv: true,
    } : {
      vp: BAMBOO_MID_VERT_PARS, vb: BAMBOO_MID_VERT_BODY,
      fp: BAMBOO_MID_FRAG_PARS, fa: BAMBOO_MID_FRAG_ALPHA, fc: BAMBOO_MID_FRAG_COLOR,
      useUv: true,
    },
    far: {
      vp: BAMBOO_FAR_VERT_PARS, vb: BAMBOO_FAR_VERT_BODY,
      fp: BAMBOO_FAR_FRAG_PARS, fa: BAMBOO_FAR_FRAG_ALPHA, fc: far2 ? BAMBOO_FAR2_FRAG_COLOR : BAMBOO_FAR_FRAG_COLOR,
      useUv: false,
    },
  };
  const sp = specs[kind];
  if (!sp) throw new RangeError(`Unknown bamboo shader kind: ${kind}`);
  if (sp.useUv) material.defines = { ...material.defines, USE_UV: '' };
  material.onBeforeCompile = shader => {
    for (const hook of ['common', 'begin_vertex']) {
      if (!shader.vertexShader.includes('#include <' + hook + '>')) throw new Error('Bamboo shader hook missing: ' + hook);
    }
    if (!shader.fragmentShader.includes('#include <common>')) throw new Error('Bamboo fragment common hook missing');
    if (depth && !shader.fragmentShader.includes('#include <alphatest_fragment>')) throw new Error('Bamboo depth alphatest hook missing');
    if (!depth && !shader.fragmentShader.includes('#include <color_fragment>')) throw new Error('Bamboo fragment color hook missing');
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + sp.vp)
      .replace('#include <begin_vertex>', sp.vb);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + sp.fp);
    if (depth) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <alphatest_fragment>', sp.fa + '\n#include <alphatest_fragment>');
    } else {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + sp.fc);
      if (!debug && kind === 'far' && shader.fragmentShader.includes('#include <normal_fragment_maps>')) {
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + BAMBOO_FAR_FRAG_RIM);
      }
      if (!debug && (kind === 'spray' || kind === 'mid') && shader.fragmentShader.includes('#include <normal_fragment_begin>')) {
        // Keep double-sided foliage lit smoothly from both sides without dark flipped undersides.
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
      }
    }
  };
  material.customProgramCacheKey = () => `kz-bamboo-${kind}-${+depth}-${+debug}-v${mid2 || far2 ? 2 : 1}`;
}

export function createKamakuraBamboo(context) {
  const search = context?.search || '';
  if (!bambooEnabled(search)) return null;
  const prepared = prepareBamboo(context?.data?.veg, context?.terrain);
  if (!prepared) return null;

  const quality = context.quality || 'standard';
  const q = new URLSearchParams(search);
  const debug = q.get('debug') === '1';
  const colorDebug = bambooDebug(search);
  const v2 = bamboo2Enabled(search);

  let step = 0;
  let policy = bambooPolicy(quality, step);
  let disposed = false;
  let paused = false;
  let lastX = Infinity, lastZ = Infinity;
  let dirty = true;

  const group = new THREE.Group();
  group.name = 'kamakura-bamboo';
  context.scene?.add(group);

  const viewer = new THREE.Vector3();
  const sharedWind = !!(context.wind?.uTime && context.wind?.uWind && context.wind?.uWindDir);
  const windUniforms = sharedWind
    ? { uTime: context.wind.uTime, uWind: context.wind.uWind, uWindDir: context.wind.uWindDir }
    : { uTime: { value: 0 }, uWind: { value: 1 }, uWindDir: { value: new THREE.Vector2(1, 0) } };

  const uniforms = {
    ...windUniforms,
    uBambooViewer: { value: viewer },
    uBambooNearFade: { value: new THREE.Vector2(policy.near - policy.nearBlend * 0.5, policy.near + policy.nearBlend * 0.5) },
    uBambooMidFade: { value: new THREE.Vector2(policy.mid - policy.midBlend * 0.5, policy.mid + policy.midBlend * 0.5) },
    uBambooFarFade: { value: new THREE.Vector4(policy.mid - policy.midBlend * 0.5, policy.mid + policy.midBlend * 0.5, policy.far - policy.farFade, policy.far) },
    uBambooDebug: { value: colorDebug ? 1 : 0 },
  };

  const nearCap = Math.min(prepared.totalCulms, bambooPolicy(quality, 0).nearMaxCulms);
  const midCap = Math.min(prepared.clumps.length, bambooPolicy(quality, 0).midMaxClumps);
  const farCap = Math.min(prepared.farCells.length, bambooPolicy(quality, 0).farMaxCells);

  const owned = [];
  const makeMat = (kind, { doubleSide = false, vertexColors = false, debugHex }) => {
    const m = colorDebug
      ? new THREE.MeshBasicMaterial({ color: debugHex, vertexColors: false, fog: false, toneMapped: false, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide })
      : new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide });
    installBambooShader(m, uniforms, kind, { depth: false, debug: colorDebug, v2 });
    owned.push(m);
    return m;
  };
  const makeDepth = (kind, doubleSide) => {
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide });
    installBambooShader(d, uniforms, kind, { depth: true, v2 });
    owned.push(d);
    return d;
  };

  // 1. Near culms (per culm, casts shadow)
  const culmGeo = bambooCulmGeometry();
  const culmGeomAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nearCap) * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const culmAnimAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nearCap) * 4), 4).setUsage(THREE.DynamicDrawUsage);
  culmGeo.setAttribute('aBambooCulm', culmGeomAttr);
  culmGeo.setAttribute('aBambooAnim', culmAnimAttr);
  const culmMat = makeMat('culm', { doubleSide: false, vertexColors: true, debugHex: A.debugNear });
  const culmMesh = new THREE.InstancedMesh(culmGeo, culmMat, Math.max(1, nearCap));
  culmMesh.name = 'bamboo-near-culms';
  culmMesh.count = 0;
  culmMesh.visible = false;
  culmMesh.frustumCulled = false;
  culmMesh.castShadow = true;
  culmMesh.receiveShadow = true;
  culmMesh.customDepthMaterial = makeDepth('culm', false);
  culmMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  owned.push(culmGeo, culmMesh);
  group.add(culmMesh);

  // 2. Near leaf sprays (per culm, casts shadow)
  const sprayGeo = bambooSprayGeometry();
  const sprayGeomAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nearCap) * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const sprayAnimAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nearCap) * 4), 4).setUsage(THREE.DynamicDrawUsage);
  sprayGeo.setAttribute('aBambooCulm', sprayGeomAttr);
  sprayGeo.setAttribute('aBambooAnim', sprayAnimAttr);
  const sprayMat = makeMat('spray', { doubleSide: true, vertexColors: false, debugHex: A.debugNear });
  const sprayMesh = new THREE.InstancedMesh(sprayGeo, sprayMat, Math.max(1, nearCap));
  sprayMesh.name = 'bamboo-near-sprays';
  sprayMesh.count = 0;
  sprayMesh.visible = false;
  sprayMesh.frustumCulled = false;
  sprayMesh.castShadow = true;
  sprayMesh.receiveShadow = true;
  sprayMesh.customDepthMaterial = makeDepth('spray', true);
  sprayMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  owned.push(sprayGeo, sprayMesh);
  group.add(sprayMesh);

  // 3. Mid clumps (per clump, casts shadow)
  const midGeo = v2 ? bambooMidGeometry2() : bambooMidGeometry();
  const midAnimAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, midCap) * 4), 4).setUsage(THREE.DynamicDrawUsage);
  midGeo.setAttribute('aBambooAnim', midAnimAttr);
  const midMat = makeMat('mid', { doubleSide: true, vertexColors: false, debugHex: A.debugMid });
  const midMesh = new THREE.InstancedMesh(midGeo, midMat, Math.max(1, midCap));
  midMesh.name = 'bamboo-mid';
  midMesh.count = 0;
  midMesh.visible = false;
  midMesh.frustumCulled = false;
  midMesh.castShadow = true;
  midMesh.receiveShadow = true;
  midMesh.customDepthMaterial = makeDepth('mid', true);
  midMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  owned.push(midGeo, midMesh);
  group.add(midMesh);

  // 4. Far 24 m cells (static instances, NO shadows)
  const farGeo = bambooFarGeometry(0);
  const farAnimAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, farCap) * 4), 4);
  farGeo.setAttribute('aBambooAnim', farAnimAttr);
  const farMat = makeMat('far', { doubleSide: false, vertexColors: true, debugHex: A.debugFar });
  const farMesh = new THREE.InstancedMesh(farGeo, farMat, Math.max(1, farCap));
  farMesh.name = 'bamboo-far';
  farMesh.count = 0;
  farMesh.visible = false;
  farMesh.frustumCulled = false;
  farMesh.castShadow = false;
  farMesh.receiveShadow = true;
  farMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  owned.push(farGeo, farMesh);
  group.add(farMesh);

  const trisOf = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const culmTris = trisOf(culmGeo), sprayTris = trisOf(sprayGeo), midTris = trisOf(midGeo), farTris = trisOf(farGeo);

  // Attach walking collider circles (r = clump radius * 0.6; excludeRadius = clump radius for grass).
  const releaseColliders = context.colliders ? addColliderCircles(context.colliders, prepared.circles) : null;

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const axisY = new THREE.Vector3(0, 1, 0);
  const posV = new THREE.Vector3();
  const scaleV = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();
  const leafGain = context.atmosphere?.atmosphere?.params?.foliage ?? [1, 1, 1];
  const selOut = createBambooSelection();
  if (!colorDebug) {
    // Allocate instanceColor buffers once up front so steady moves never allocate typed arrays.
    culmMesh.setColorAt(0, color);
    sprayMesh.setColorAt(0, color);
    midMesh.setColorAt(0, color);
    farMesh.setColorAt(0, color);
  }

  const stats = {
    clumps: prepared.clumps.length,
    drawn: { near: 0, nearCulms: 0, mid: 0, far: 0 },
    droppedNear: 0,
    droppedMid: 0,
    droppedFar: 0,
    triangles: { near: 0, mid: 0, far: 0, shadow: 0, total: 0 },
    draws: 0,
    colliders: prepared.circles.length,
    policy,
  };

  function syncFadeUniforms(effectiveNear, midFadeStart, midFadeEnd, farFadeStart, farFadeEnd) {
    if (policy.near <= 0) {
      uniforms.uBambooNearFade.value.set(-2, -1);
    } else {
      const nh = policy.nearBlend * 0.5;
      uniforms.uBambooNearFade.value.set(effectiveNear - nh, effectiveNear + nh);
    }
    uniforms.uBambooMidFade.value.set(midFadeStart, midFadeEnd);
    uniforms.uBambooFarFade.value.set(midFadeStart, midFadeEnd, farFadeStart, farFadeEnd);
  }

  function rebuild(pos) {
    const sel = selectBamboo(prepared, pos, policy, selOut);
    syncFadeUniforms(sel.effectiveNear, sel.midFadeStart, sel.midFadeEnd, sel.farFadeStart, sel.farFadeEnd);

    // Populate near culms + near leaf sprays.
    let kCulm = 0;
    for (let i = 0; i < sel.nearClumps.length; i++) {
      const clump = sel.nearClumps[i];
      const clumpGain = 1 + 0.12 * clump.tint;
      for (let j = 0; j < clump.culms.length; j++) {
        if (kCulm >= nearCap) break;
        const c = clump.culms[j];
        const wx = clump.x + c.ox;
        const wz = clump.z + c.oz;
        const wy = context.terrain?.heightAt ? context.terrain.heightAt(wx, wz) : clump.y;
        posV.set(wx, wy, wz);
        // Rotate local +X toward (leanDirX, leanDirZ) so outward lean and arch align radially.
        quat.setFromAxisAngle(axisY, -c.leanAngle);
        scaleV.set(1, 1, 1);
        matrix.compose(posV, quat, scaleV);
        culmMesh.setMatrixAt(kCulm, matrix);
        sprayMesh.setMatrixAt(kCulm, matrix);

        if (!colorDebug) {
          const baseRgb = c.old ? A.culmOld : A.culmGreen;
          const gC = clumpGain * c.tone;
          color.setRGB(baseRgb[0] * gC, baseRgb[1] * gC, baseRgb[2] * gC);
          culmMesh.setColorAt(kCulm, color);

          const gL = clumpGain * (0.92 + 0.16 * c.seed);
          color.setRGB(leafGain[0] * gL, leafGain[1] * gL, leafGain[2] * gL);
          sprayMesh.setColorAt(kCulm, color);
        }

        const o = kCulm * 4;
        culmGeomAttr.array[o] = c.baseDia * 0.5;
        culmGeomAttr.array[o + 1] = c.height;
        culmGeomAttr.array[o + 2] = c.lean;
        culmGeomAttr.array[o + 3] = c.arch;
        sprayGeomAttr.array[o] = c.baseDia * 0.5;
        sprayGeomAttr.array[o + 1] = c.height;
        sprayGeomAttr.array[o + 2] = c.lean;
        sprayGeomAttr.array[o + 3] = c.arch;

        culmAnimAttr.array[o] = c.phase;
        culmAnimAttr.array[o + 1] = c.seed;
        culmAnimAttr.array[o + 2] = clump.x;
        culmAnimAttr.array[o + 3] = clump.z;
        sprayAnimAttr.array[o] = c.phase;
        sprayAnimAttr.array[o + 1] = c.seed;
        sprayAnimAttr.array[o + 2] = clump.x;
        sprayAnimAttr.array[o + 3] = clump.z;
        kCulm++;
      }
    }
    culmMesh.count = kCulm;
    sprayMesh.count = kCulm;
    culmMesh.visible = kCulm > 0;
    sprayMesh.visible = kCulm > 0;
    if (kCulm > 0) {
      culmMesh.instanceMatrix.needsUpdate = true;
      sprayMesh.instanceMatrix.needsUpdate = true;
      if (culmMesh.instanceColor) culmMesh.instanceColor.needsUpdate = true;
      if (sprayMesh.instanceColor) sprayMesh.instanceColor.needsUpdate = true;
      culmGeomAttr.needsUpdate = true;
      culmAnimAttr.needsUpdate = true;
      sprayGeomAttr.needsUpdate = true;
      sprayAnimAttr.needsUpdate = true;
    }

    // Populate mid clumps.
    let kMid = 0;
    for (let i = 0; i < sel.midClumps.length && kMid < midCap; i++) {
      const clump = sel.midClumps[i];
      posV.set(clump.x, clump.y, clump.z);
      quat.setFromAxisAngle(axisY, clump.yaw);
      scaleV.set(1, 1, 1);
      matrix.compose(posV, quat, scaleV);
      midMesh.setMatrixAt(kMid, matrix);
      if (!colorDebug) {
        const gM = 1 + 0.12 * clump.tint;
        color.setRGB(leafGain[0] * gM, leafGain[1] * gM, leafGain[2] * gM);
        midMesh.setColorAt(kMid, color);
      }
      const o = kMid * 4;
      midAnimAttr.array[o] = clump.phase;
      midAnimAttr.array[o + 1] = (clump.id % 997) / 997;
      midAnimAttr.array[o + 2] = clump.height;
      midAnimAttr.array[o + 3] = clump.radius;
      kMid++;
    }
    midMesh.count = kMid;
    midMesh.visible = kMid > 0;
    if (kMid > 0) {
      midMesh.instanceMatrix.needsUpdate = true;
      if (midMesh.instanceColor) midMesh.instanceColor.needsUpdate = true;
      midAnimAttr.needsUpdate = true;
    }

    // Populate far 24 m cells.
    let kFar = 0;
    for (let i = 0; i < sel.farCells.length && kFar < farCap; i++) {
      const fc = sel.farCells[i];
      posV.set(fc.x, fc.y, fc.z);
      quat.setFromAxisAngle(axisY, fc.yaw);
      scaleV.set(1, 1, 1);
      matrix.compose(posV, quat, scaleV);
      farMesh.setMatrixAt(kFar, matrix);
      if (!colorDebug) {
        const gF = 1 + 0.12 * fc.tint;
        color.setRGB(leafGain[0] * gF, leafGain[1] * gF, leafGain[2] * gF);
        farMesh.setColorAt(kFar, color);
      }
      const o = kFar * 4;
      farAnimAttr.array[o] = fc.seed;
      farAnimAttr.array[o + 1] = fc.reach;
      farAnimAttr.array[o + 2] = fc.height;
      farAnimAttr.array[o + 3] = fc.radius;
      kFar++;
    }
    farMesh.count = kFar;
    farMesh.visible = kFar > 0;
    if (kFar > 0) {
      farMesh.instanceMatrix.needsUpdate = true;
      if (farMesh.instanceColor) farMesh.instanceColor.needsUpdate = true;
      farAnimAttr.needsUpdate = true;
    }

    const nearTri = kCulm * (culmTris + sprayTris);
    const midTri = kMid * midTris;
    const farTri = kFar * farTris;
    const shadowTri = (culmMesh.castShadow ? kCulm * culmTris : 0)
      + (sprayMesh.castShadow ? kCulm * sprayTris : 0)
      + (midMesh.castShadow ? midTri : 0)
      + (farMesh.castShadow ? farTri : 0);
    stats.drawn.near = sel.nearClumps.length;
    stats.drawn.nearCulms = kCulm;
    stats.drawn.mid = kMid;
    stats.drawn.far = kFar;
    stats.droppedNear = sel.droppedNear;
    stats.droppedMid = sel.droppedMid;
    stats.droppedFar = sel.droppedFar;
    stats.triangles.near = nearTri;
    stats.triangles.mid = midTri;
    stats.triangles.far = farTri;
    stats.triangles.shadow = shadowTri;
    stats.triangles.total = nearTri + midTri + farTri;
    stats.draws = (culmMesh.visible ? 1 : 0) + (sprayMesh.visible ? 1 : 0) + (midMesh.visible ? 1 : 0) + (farMesh.visible ? 1 : 0);
    stats.policy = policy;
  }

  function inspect() {
    return {
      clumps: stats.clumps,
      drawn: { ...stats.drawn },
      droppedNear: stats.droppedNear,
      droppedMid: stats.droppedMid,
      droppedFar: stats.droppedFar,
      triangles: { ...stats.triangles },
      draws: stats.draws,
      colliders: stats.colliders,
      policy: { ...stats.policy },
      // The hand-over distances the shaders hold now (metres): near to middle, middle to far, and where the far level ends.
      fade: {
        near: uniforms.uBambooNearFade.value.toArray(),
        mid: uniforms.uBambooMidFade.value.toArray(),
        far: uniforms.uBambooFarFade.value.toArray(),
      },
    };
  }
  if (debug) globalThis.__kzBamboo = inspect;

  return {
    group,
    update(frame) {
      if (disposed || paused) return;
      const pos = frame?.camera?.position || context.camera?.position || frame?.pos;
      if (!pos) return;
      const px = pos.x;
      const py = pos.y === undefined ? 0 : pos.y;
      const pz = pos.z;
      if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) return;
      if (!sharedWind && frame) {
        if (Number.isFinite(frame.time)) windUniforms.uTime.value = frame.time;
        if (Number.isFinite(frame.wind)) windUniforms.uWind.value = frame.wind;
        if (frame.windDir && Number.isFinite(frame.windDir[0]) && Number.isFinite(frame.windDir[1])) {
          windUniforms.uWindDir.value.set(frame.windDir[0], frame.windDir[1]);
        }
      }
      viewer.set(px, py, pz);
      if (dirty || Math.hypot(px - lastX, pz - lastZ) >= B.moveThreshold) {
        lastX = px;
        lastZ = pz;
        dirty = false;
        rebuild(pos);
      }
    },
    setAdapt(next) {
      if (disposed) return;
      const nextStep = Math.max(0, Math.min(3, Number.isFinite(next) ? Math.round(next) : 0));
      step = nextStep;
      policy = bambooPolicy(quality, step);
      stats.policy = policy;
      dirty = true;
    },
    setPaused(on) { paused = !!on; },
    debugText() {
      if (disposed) return '';
      return `竹 ${stats.drawn.near}/${stats.drawn.mid}/${stats.drawn.far} (${stats.clumps})`;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      releaseColliders?.();
      group.removeFromParent();
      for (const res of owned) res.dispose?.();
      owned.length = 0;
      if (globalThis.__kzBamboo === inspect) delete globalThis.__kzBamboo;
    },
  };
}
