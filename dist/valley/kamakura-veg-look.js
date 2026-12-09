// W2c-10b veg5: flat trunks/crowns -> metric bark and species-aware foliage, Kamakura only.
import { PHOTO_GLSL, PHOTO_TEX_DATA, photoSampler, photoBlendUniform } from './kamakura-photo-tex.js';
export const vegLookEnabled = search => new URLSearchParams(search).get('veg5') !== '0';
const clamp = x => Math.max(0, Math.min(1, x));
// W2c-33h light (meta.veg_look.light, 0..1): when it is absent or 0, every mirror below and the shader text keep main's arithmetic.
const lit = light => Number.isFinite(light) && light > 0;
const mix = (a, b, t) => a + (b - a) * t;
export const crownGradient = (radius, light = 0) => {
  const t = clamp(radius), s = t * t * (3 - 2 * t);
  return lit(light) ? mix(.72, .58, clamp(light)) + mix(.28, .42, clamp(light)) * s : .72 + .28 * s;
};
// Per-tree value spread ±15% -> ±28% and hue spread ±2.5% -> ±6% as light goes 0 -> 1 (same hash as the vertex shader).
export function vegVariation(x, z, species, light = 0) {
  const hash = salt => { const n = Math.sin(x * 12.9898 + z * 78.233 + salt) * 43758.5453; return n - Math.floor(n); };
  const on = lit(light), l = clamp(light);
  const gain = on ? 1 + (hash(0) - .5) * mix(.3, .56, l) : .85 + .3 * hash(0), hue = (hash(19.7) - .5) * (on ? mix(.05, .12, l) : .05);
  return [gain * (1 + hue + (species === 0 ? -.025 : .025)), gain, gain * (1 - hue + (species === 0 ? .04 : -.025))];
}
export function foliageColor(rgb) {
  // HSV saturation reduction of 18%, preserving the maximum channel (value).
  const hi = Math.max(...rgb); return rgb.map(v => v * .82 + hi * .18);
}
// W2c-33h light mirrors of the fragment terms. Leaf normals are too noisy at 100-300 m to separate sunlit crown tops from the
// dark gaps between crowns, so each crown also carries a smooth normal: its own offset from the crown centre (near trees and
// stands) or a dome drawn on the far board. The gains read that normal mixed with the leaf normal (LEAF_CROWN_MIX of the crown).
// up: normal . view-space up (-1..1); facing: normal . sun (0..1); sunVisible: the directional shadow lookup (0 in shadow).
// One gain on every light term, the leaves' self-glow included (most of the light under a crown): LEAF_GAIN[0] under the crown
// and on the side away from the sun, LEAF_GAIN[1] tinted LEAF_WARM on the sunlit top. Brightening only the sun's direct light
// changed the far forest by a few percent; the forest was too dark for its crowns to show.
export const LEAF_CROWN_MIX = .85;
export const LEAF_GAIN = Object.freeze([.55, 1.9]); // under the crown .. sunlit top, at light 1
export const LEAF_WARM = Object.freeze([1.04, 1.02, .88]); // the sunlit top leans yellow-green
export const LEAF_SHADOW_KEEP = .35; // share of the sun-side gain a shadowed leaf keeps
export const BOARD_CROWN = Object.freeze([.25, .75]); // the far board's crown: centre and half height (board -1 bottom .. 1 top)
const signed = x => Math.max(-1, Math.min(1, x));
const glslNumber = v => v.toFixed(3);
const glslList = a => a.map(glslNumber).join(',');
export function leafLightGain({ leafUp = 0, crownUp = 0, leafFacing = 0, crownFacing = 0, sunVisible = 1 } = {}, light = 0) {
  if (!lit(light)) return [1, 1, 1];
  const w = clamp(light), up = mix(signed(leafUp), signed(crownUp), LEAF_CROWN_MIX);
  const side = mix(clamp(leafFacing), clamp(crownFacing), LEAF_CROWN_MIX);
  const t = clamp(.5 * (.5 + .5 * up) + .5 * side * mix(LEAF_SHADOW_KEEP, 1, clamp(sunVisible)));
  return LEAF_WARM.map(k => mix(1, mix(LEAF_GAIN[0], LEAF_GAIN[1] * k, t), w));
}
// The far board's dome normal in its own frame (right, up, toward the viewer); x and y are board coordinates (-1..1).
export function boardCrownNormal(x, y) {
  const u = x, v = (y - BOARD_CROWN[0]) / BOARD_CROWN[1], z = Math.sqrt(Math.max(0, 1 - u * u - v * v)), n = Math.hypot(u, v, z) || 1;
  return [u / n, v / n, z / n];
}
export const leafTransmission = (sunVisible, rim, facing, backlight, strength = 1) => Math.min(.035, .035 * clamp(rim) * clamp(facing) * (.35 + .65 * clamp(backlight))) * clamp(sunVisible) * strength;
// Decode each original tube's rings on the CLONED geometry. Its old UV rounds the
// circumference to repeats; arc length and ring-centre distance recover metres instead.
// Cores have UV (-1,-1), and remain untextured. No changes to cached valley templates.
export function barkMeters(geometry) {
  const p = geometry.attributes.position, uv = geometry.attributes.uv, result = new Float32Array(p.count * 2);
  let previous = null, along = 0;
  for (let start = 0; start < p.count;) {
    if (uv.getX(start) < 0) { result[start * 2] = -1; start++; previous = null; continue; }
    let end = start + 1;
    while (end < p.count && Math.abs(uv.getY(end) - uv.getY(start)) < 1e-6 && uv.getX(end) > uv.getX(end - 1)) end++;
    const centre = [0, 0, 0], n = Math.max(1, end - start - 1);
    for (let i = start; i < start + n; i++) { centre[0] += p.getX(i) / n; centre[1] += p.getY(i) / n; centre[2] += p.getZ(i) / n; }
    if (!previous || uv.getY(start) <= 1e-6) along = 0;
    else along += Math.hypot(...centre.map((v, k) => v - previous[k]));
    let arc = 0;
    for (let i = start; i < end; i++) {
      if (i > start) arc += Math.hypot(p.getX(i) - p.getX(i - 1), p.getY(i) - p.getY(i - 1), p.getZ(i) - p.getZ(i - 1));
      result[i * 2] = arc; result[i * 2 + 1] = along;
    }
    previous = centre; start = end;
  }
  return result;
}
// The caller supplies THREE's vector as the live sun uniform; all new effects share
// the photo blend (neutral before readiness, reduced in light/step 2, off in step 3).
// light (W2c-33h, meta.veg_look.light): leaves only. Without it (absent, 0 or not a number) the shader text, uniforms and cache
// key are exactly main's (tests/kamakura-veg-light.test.mjs holds main's fingerprints). Its declaration joins the one shared
// declaration line, which goes once into each stage; the cache key gains '-light' so the two programs never share a cache entry.
export function applyVegLook(material, { species, leaf, geometry, sunDir, strength, impostor = false, stand = false, lightsChunk, light = null }) {
  const original = material.onBeforeCompile, key = material.customProgramCacheKey(), lighted = leaf && lit(light);
  const uLight = lighted ? { value: clamp(light) } : null;
  geometry.computeBoundingBox(); const b = geometry.boundingBox;
  const center = [0, 1, 2].map(k => (b.min.getComponent(k) + b.max.getComponent(k)) / 2);
  const radius = center.map((v, k) => Math.max(.01, b.max.getComponent(k) - v));
  material.onBeforeCompile = shader => {
    original(shader);
    Object.assign(shader.uniforms, { uKzVeg: strength, uKzPhoto: photoBlendUniform, uKzSun: { value: sunDir } }, lighted ? { uKzLight: uLight } : {});
    const decl = 'uniform float uKzVeg; uniform float uKzPhoto; uniform vec3 uKzSun; varying vec3 vKzCrown; varying vec3 vKzTint;' + (lighted ? ' uniform float uKzLight;' + (impostor ? '' : ' varying vec3 vKzCrownView;') : '');
    shader.vertexShader = (stand ? 'attribute float aKzSpecies;\n' : '') + decl + (leaf ? '' : 'attribute vec2 aKzBarkMeters; varying vec2 vKzBark;') + '\n' + shader.vertexShader;
    shader.fragmentShader = decl + (leaf ? '' : 'uniform sampler2D uKzBark; varying vec2 vKzBark;') + '\n' + shader.fragmentShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 kzOrigin = vec3(0.0);
      #ifdef USE_INSTANCING
        kzOrigin = (modelMatrix*instanceMatrix[3]).xyz;
      #endif
      float kzSeed = dot(kzOrigin.xz,vec2(12.9898,78.233));
      ${lighted ? `float kzGain = 1.0+(fract(sin(kzSeed)*43758.5453)-.5)*mix(.3,.56,uKzLight);
      float kzHue = (fract(sin(kzSeed+19.7)*43758.5453)-.5)*mix(.05,.12,uKzLight);` : `float kzGain = .85+.3*fract(sin(kzSeed)*43758.5453);
      float kzHue = (fract(sin(kzSeed+19.7)*43758.5453)-.5)*.05;`}
      float kzCedar = ${stand ? '1.0-step(.5,aKzSpecies)' : species === 0 ? '1.0' : '0.0'};
      vKzTint = kzGain*vec3(1.0+kzHue+mix(.025,-.025,kzCedar),1.0,1.0-kzHue+mix(-.025,.04,kzCedar));
      vKzCrown = (position - vec3(${center.map(v => v.toFixed(6)).join(',')})) / vec3(${radius.map(v => v.toFixed(6)).join(',')});${lighted && !impostor ? `
      vec3 kzCrownDir = (position - vec3(${center.map(v => v.toFixed(6)).join(',')})) / vec3(${radius.map(v => v.toFixed(6)).join(',')});
      #ifdef USE_INSTANCING
        kzCrownDir = mat3(instanceMatrix)*kzCrownDir;
      #endif
      vKzCrownView = mat3(viewMatrix)*(mat3(modelMatrix)*kzCrownDir);` : ''}
      ${leaf ? '' : `float kzScale = 1.0;
      #ifdef USE_INSTANCING
        kzScale = length(instanceMatrix[0].xyz);
      #endif
      vKzBark = aKzBarkMeters * kzScale / ${PHOTO_TEX_DATA[species === 0 ? 'barkCedar' : 'barkPine'].meters.toFixed(2)};`}`);
    if (!leaf) {
      shader.uniforms.uKzBark = photoSampler(species === 0 ? 'barkCedar' : 'barkPine');
      shader.fragmentShader = PHOTO_GLSL + '\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 kzBarkDetail = kzPhoto(uKzBark, vKzBark);
        float kzBarkWeight = uKzVeg * uKzPhoto * step(0.0, vKzBark.x);
        normal = kzPerturbNormal(normal, -vViewPosition, vKzBark, kzBarkDetail.xy,
          .65 * kzBarkWeight * (1.0-smoothstep(15.0,60.0,length(vViewPosition))));
        diffuseColor.rgb *= mix(1.0,kzBarkDetail.z,.65*kzBarkWeight*(1.0-smoothstep(40.0,150.0,length(vViewPosition))));`);
      return;
    }
    // Fade the old backlight only as the new look arrives; readiness/step 3 keep the old light.
    shader.fragmentShader = shader.fragmentShader.replace(/(totalEmissiveRadiance \+= min\([^;]+)\;/, '$1 * (1.0-uKzVeg*uKzPhoto);');
    // Actual shadow visibility, before the shared leaf shadow floor (.4), gates new light.
    if (lightsChunk) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', lightsChunk);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_lambert_fragment>', 'float kzSunVisibility = 1.0;\n#include <lights_lambert_fragment>')
      .replace(/getShadow\( directionalShadowMap\[ i \],[^;]+?vDirectionalShadowCoord\[ i \] \)/g, '(kzSunVisibility = $&)');
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `
      float kzLeafMask = ${impostor ? 'step(.5,impNormal.a)' : '1.0'};
      float kzLook = uKzVeg*uKzPhoto*kzLeafMask;
      float kzOuter = smoothstep(0.0,1.0,length(vKzCrown));
      diffuseColor.rgb *= mix(vec3(1.0),vKzTint,kzLook);
      float kzValue = max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b));
      diffuseColor.rgb = mix(diffuseColor.rgb,mix(diffuseColor.rgb,vec3(kzValue),.18)*${lighted ? '(mix(.72,.58,uKzLight)+mix(.28,.42,uKzLight)*kzOuter)' : '(.72+.28*kzOuter)'},kzLook);
      #include <normal_fragment_begin>`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      vec3 kzSunView = normalize((viewMatrix*vec4(uKzSun,0.0)).xyz);
      float kzFacing = max(0.0,dot(normal,kzSunView));
      float kzRim = pow(1.0-abs(dot(normal,normalize(vViewPosition))),2.0)*kzOuter;
      float kzBack = pow(max(0.0,dot(-normalize(vViewPosition),kzSunView)),3.0);
      float kzVisible = kzSunVisibility;
      // Small multiplicative cool shade; never adds light in shadow.
      reflectedLight.indirectDiffuse *= mix(vec3(1.0),vec3(.96,.98,1.0),kzLook*(1.0-kzFacing));
      reflectedLight.directDiffuse += min(vec3(.035),diffuseColor.rgb*vec3(1.0,.85,.48)*kzRim*(.35+.65*kzBack)) * kzFacing*kzVisible*kzLook;
    ${lighted ? `  // W2c-33h light: each crown's smooth normal carries sunlit tops and dark gaps; the leaf normal keeps the detail.
      float kzLightW = uKzLight*kzLook;
      vec3 kzUpView = normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz);
      ${impostor ? `vec2 kzDome = vec2(vKzCrown.x,(vKzCrown.y-(${glslNumber(BOARD_CROWN[0])}))/${glslNumber(BOARD_CROWN[1])});
      vec3 kzCrownN = normalize(kzDome.x*vImpRight+kzDome.y*vImpUp+sqrt(max(0.0,1.0-dot(kzDome,kzDome)))*vImpFwd);` : 'vec3 kzCrownN = normalize(vKzCrownView+kzUpView*.001);'}
      float kzSkyUp = mix(dot(normal,kzUpView),dot(kzCrownN,kzUpView),${glslNumber(LEAF_CROWN_MIX)});
      float kzSunSide = mix(kzFacing,max(0.0,dot(kzCrownN,kzSunView)),${glslNumber(LEAF_CROWN_MIX)});
      // 0 under the crown and on the side away from the sun .. 1 on the sunlit top; shadow keeps a part of the sun side dark.
      float kzLit = clamp(.5*(.5+.5*kzSkyUp)+.5*kzSunSide*mix(${glslNumber(LEAF_SHADOW_KEEP)},1.0,kzVisible),0.0,1.0);
      // Every light term, the leaves' self-glow included (most of the light under a crown), takes the same gain.
      vec3 kzLeafGain = mix(vec3(1.0),mix(vec3(${glslNumber(LEAF_GAIN[0])}),vec3(${glslNumber(LEAF_GAIN[1])})*vec3(${glslList(LEAF_WARM)}),kzLit),kzLightW);
      reflectedLight.directDiffuse *= kzLeafGain;
      reflectedLight.indirectDiffuse *= kzLeafGain;
      totalEmissiveRadiance *= kzLeafGain;
    ` : ''}`);
  };
  material.customProgramCacheKey = () => `${key}-veg5-${species}-${leaf}-${impostor}-${stand}${lighted ? '-light' : ''}`;
}
