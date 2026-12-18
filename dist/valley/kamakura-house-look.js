// Pure house-look rules and linear palette derived from houses.json kind keys.
// No Three.js, DOM, clock or random state.
const linear = hex => Object.freeze(hex.match(/../g).map(v => {
  const c = parseInt(v, 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}));

export const HOUSE_LOOK = Object.freeze({
  varyMin: 1, // minimum multiplier for per-house brightness and hue variation
  varyMax: 3, // maximum multiplier for per-house brightness and hue variation
  defaultRoofs: true, // default flag: resolve roof/wall colours from kind keys
  defaultVary: 1, // default variation multiplier when omitted
  boardScale: 0.9, // multiplier on board-wall path so plank patterns remain readable
  thatchEaveFrac: 0.16, // lower 16% of roof height darkened for thick thatch/reed eave shadow
  thatchEaveMul: 0.62, // brightness multiplier at thatch/reed eave edge
  thatchRidgeFrac: 0.07, // upper 7% of roof height darkened for ridge cap
  thatchRidgeMul: 0.78, // brightness multiplier at thatch/reed ridge
  plankEaveMul: 0.8, // brightness multiplier at plank roof eave
  plankRidgeMul: 0.85, // brightness multiplier at plank roof ridge
  plankPitchM: 0.42, // metres: downhill plank seam spacing across the eave
  plankWidthFrac: 0.12, // fraction of pitch covered by each dark seam
  plankSeamMul: 0.78, // brightness multiplier inside plank seams
  plankFadeNearM: 90, // metres: distance where plank roof seams begin fading
  plankFadeFarM: 160, // metres: distance where plank roof seams finish fading
  wallEaveDropM: 0.9, // metres below the eave darkened by overhang shadow
  wallEaveMul: 0.68, // brightness multiplier directly under the eave
  wallAboveFadeM: 0.15, // metres above the eave line where the wall shade returns to 1 (gable ends carry no eave overhang)
  // W2c-34 meta.house_look.thatch: runtime thickness of thatch and reed roofs (HOUSE2.thatchRoof when absent).
  thatchMin: 0.3, // metres
  thatchMax: 1.2, // metres
  // W2c-34 meta.house_look.straw (0..1): straw pattern on roofs with a thatch or reed look colour. Every term is a multiplier
  // with mean one, so a pattern that fades with distance leaves the plain roof colour, and the far houses keep their mean.
  strawStreakM: 0.12, // metres across the slope per straw streak (streaks run down the slope)
  strawStreakLenM: 0.9, // metres down the slope: each streak changes brightness at every course
  strawStreakMul: 0.2, // +- brightness of one streak at straw 1
  strawStreakNearM: 60, // metres: streaks start to fade
  strawStreakFarM: 120, // metres: streaks are gone
  strawPatchM: 1.7, // metres: large patch cells (patches read as 0.6..2 m)
  strawPatchFineM: 0.65, // metres: small patch cells
  strawPatchMul: 0.16, // +- brightness, fresh (light) to old (dark) straw, at straw 1
  strawPatchSat: 0.35, // +- saturation: fresh straw warmer, old straw greyer
  strawPatchWarm: 0.05, // +- red over blue on fresh straw
  strawPatchNearM: 300, // metres: patches start to fade (visible from near to 300 m)
  strawPatchFarM: 420, // metres: patches are gone
  strawCourseM: 0.9, // metres down the slope between faint course lines
  strawCourseWidth: 0.12, // fraction of a course taken by its line
  strawCourseMul: 0.18, // darkening inside a line at straw 1 (mean kept by brightening between lines)
  // metres: course lines are gone (they also fade as they shrink below a pixel). W2c-39: was 260. From the overlook a
  // hut 68 m off showed them as 2-pixel lines 18 pixels apart, ruled across the whole roof, and the roof read as glass
  // in a frame; the patches carry the roof's light and dark from there on (27.3).
  strawCourseFarM: 60,
  strawMoss: 0.55, // share of moss colour on old patches of north-facing roof faces at straw 1
  strawMossTint: Object.freeze([0.78, 0.94, 0.74]), // multiplier on the straw luminance: dark green-grey
  strawMossDark: 0.7, // moss brightness against the straw's
  // Pre-gain sRGB targets converted once to linear RGB (gain x1.5 is applied in the shader).
  roofs: Object.freeze({
    // [new, old]: a house's seed runs its roof from old (0) to new (1), and the same seed makes the house brighter, so the
    // newest roof is also the brightest. The new colours leave room for that: x1.5 gain and +12% stay at the 0.45 cap.
    thatch: Object.freeze([linear('897f65'), linear('716b5c')]), // bright straw to grey-brown
    planks: Object.freeze([linear('49443d'), linear('3c3935')]), // dark grey-brown wood planks
    reed: Object.freeze([linear('8a8368'), linear('7d775f')]), // pale yellow reed thatch
  }),
  walls: Object.freeze({
    siding: Object.freeze([linear('5c4f3f'), linear('4a4034')]), // mid brown siding
    brown_planks: Object.freeze([linear('473b2e'), linear('3a3128')]), // dark brown planks
  }),
});

const LOOK_KEYS = new Set(['roofs', 'vary', 'thatch', 'straw', 'distant_thatch']);
const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function validateHouseLook(value) {
  if (value === undefined) return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError('meta.house_look must be an object');
  }
  for (const key of Object.keys(value)) {
    if (!LOOK_KEYS.has(key)) throw new RangeError('Invalid meta.house_look.' + key);
  }
  if (value.roofs !== undefined && typeof value.roofs !== 'boolean') {
    throw new RangeError('Invalid meta.house_look.roofs');
  }
  if (value.vary !== undefined && (typeof value.vary !== 'number' || !Number.isFinite(value.vary) ||
      value.vary < HOUSE_LOOK.varyMin || value.vary > HOUSE_LOOK.varyMax)) {
    throw new RangeError('Invalid meta.house_look.vary');
  }
  if (value.thatch !== undefined && !inRange(value.thatch, HOUSE_LOOK.thatchMin, HOUSE_LOOK.thatchMax)) {
    throw new RangeError('Invalid meta.house_look.thatch');
  }
  if (value.straw !== undefined && !inRange(value.straw, 0, 1)) {
    throw new RangeError('Invalid meta.house_look.straw');
  }
  if (value.distant_thatch !== undefined && typeof value.distant_thatch !== 'boolean') {
    throw new RangeError('Invalid meta.house_look.distant_thatch');
  }
  return value;
}

export function houseLookOf(meta, search = '') {
  const options = new URLSearchParams(search);
  if (options.get('houselook') === '0') return null;
  const raw = meta?.house_look;
  if (raw === undefined) return null;
  validateHouseLook(raw);
  const look = { roofs: raw.roofs ?? HOUSE_LOOK.defaultRoofs, vary: raw.vary ?? HOUSE_LOOK.defaultVary };
  // W2c-34: thatch and straw only when the world sets them; without them every house is built and shaded as before.
  if (raw.thatch !== undefined) look.thatch = raw.thatch;
  if (raw.straw !== undefined) look.straw = raw.straw;
  if (raw.distant_thatch && options.get('distantthatch') !== '0') look.distant_thatch = true;
  return Object.freeze(look);
}

export function houseLookColors(kind) {
  const roofKey = kind?.roof?.key;
  const wallKey = kind?.wall?.key;
  return {
    roof: typeof roofKey === 'string' && Object.hasOwn(HOUSE_LOOK.roofs, roofKey) ? HOUSE_LOOK.roofs[roofKey] : null,
    wall: typeof wallKey === 'string' && Object.hasOwn(HOUSE_LOOK.walls, wallKey) ? HOUSE_LOOK.walls[wallKey] : null,
  };
}

export function houseLookResolved(rgb, gain = 1.5, cap = 0.45, blend = 0.92, base = [0.5, 0.5, 0.5]) {
  return rgb.map((v, i) => Math.min(cap, Math.max(0, (base[i] * (1 - blend) + v * blend) * gain)));
}

// ---- W2c-34 straw pattern (meta.house_look.straw) ----
// One GLSL body for the kit materials (near and far) and the HOUSE2 material, and its CPU twin below for checks. The hash is
// written for this file (xor-shift with odd multipliers picked here); it is not the common sin hash the house shaders use.
const g = x => x.toFixed(4);
export function houseStrawGLSL() {
  const L = HOUSE_LOOK;
  return `// W2c-34 straw: patches, streaks, course lines and north moss on thatch and reed roofs.
highp uint houseStrawMix(highp uint h){h^=h>>15u;h*=0x2f6b9d13u;h^=h>>12u;h*=0x7a3c51e9u;h^=h>>15u;return h;}
float houseStrawHash(vec2 cell){highp uvec2 c=uvec2(ivec2(cell)+ivec2(1048576));return float(houseStrawMix(houseStrawMix(c.x^0x5bd1u)^c.y)>>8u)*5.9604645e-8;}
float houseStrawNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
 return mix(mix(houseStrawHash(i),houseStrawHash(i+vec2(1.0,0.0)),f.x),mix(houseStrawHash(i+vec2(0.0,1.0)),houseStrawHash(i+vec2(1.0,1.0)),f.x),f.y);}
float houseStrawBar(float x,float w){return floor(x)*w+min(fract(x),w);}
// c: shaded roof colour; uv: metres across (x) and down (y) the slope; aa: screen widths of uv.x/streak and uv.y/course;
// dist: metres to the camera; north: 0..1 facing north; amount: straw strength (0 leaves c as it is); cap: colour cap.
vec3 houseStraw(vec3 c,vec2 uv,vec2 aa,float dist,float north,float amount,float cap){
 float y=dot(c,vec3(.2126,.7152,.0722));
 float n=.62*houseStrawNoise(uv/${g(L.strawPatchM)})+.38*houseStrawNoise(uv/${g(L.strawPatchFineM)}+vec2(5.3,1.7));
 float tp=smoothstep(.3,.7,n)*2.0-1.0,pf=amount*(1.0-smoothstep(${g(L.strawPatchNearM)},${g(L.strawPatchFarM)},dist)),t=tp*pf;
 c=mix(vec3(y),c,1.0+${g(L.strawPatchSat)}*t)*(1.0+${g(L.strawPatchMul)}*t)*vec3(1.0+${g(L.strawPatchWarm)}*t,1.0,1.0-${g(L.strawPatchWarm)}*t);
 float sx=uv.x/${g(L.strawStreakM)},sid=floor(sx),sp=fract(sx);
 float s=houseStrawHash(vec2(sid,floor(uv.y/${g(L.strawStreakLenM)}+houseStrawHash(vec2(sid,7.0)))))*2.0-1.0;
 float sw=amount*(1.0-smoothstep(${g(L.strawStreakNearM)},${g(L.strawStreakFarM)},dist))*(1.0-smoothstep(.35,.9,aa.x));
 c*=1.0+${g(L.strawStreakMul)}*sw*(.75*s+.25*(6.0*sp*(1.0-sp)-1.0));
 float cy=uv.y/${g(L.strawCourseM)},ca=max(aa.y,.001);
 float line=clamp((houseStrawBar(cy+ca*.5,${g(L.strawCourseWidth)})-houseStrawBar(cy-ca*.5,${g(L.strawCourseWidth)}))/ca,0.0,1.0);
 c*=1.0+${g(L.strawCourseMul)}*amount*(1.0-smoothstep(${g(L.strawCourseFarM * 0.6)},${g(L.strawCourseFarM)},dist))*(${g(L.strawCourseWidth)}-line)/${g(1 - L.strawCourseWidth)};
 float moss=${g(L.strawMoss)}*pf*smoothstep(.25,.6,north)*(1.0-smoothstep(-.7,-.2,tp));
 c=mix(c,vec3(dot(c,vec3(.2126,.7152,.0722)))*vec3(${L.strawMossTint.map(g).join(',')})*${g(L.strawMossDark)},moss);
 if(amount>0.0)c*=min(1.0,cap/max(max(c.r,c.g),max(c.b,.000001)));
 return c;
}`;
}

// CPU twin of houseStraw (same constants, same order of operations; doubles instead of floats). Used by the tests to check
// that every term keeps the mean, stays under the cap and is gone at the distances above.
const strawMix = h => {
  h = (h ^ (h >>> 15)) >>> 0; h = Math.imul(h, 0x2f6b9d13) >>> 0;
  h = (h ^ (h >>> 12)) >>> 0; h = Math.imul(h, 0x7a3c51e9) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
};
export const houseStrawHash = (x, y) => (strawMix((strawMix(((Math.trunc(x) + 1048576) ^ 0x5bd1) >>> 0) ^ ((Math.trunc(y) + 1048576) >>> 0)) >>> 0) >>> 8) / 16777216;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const fround = x => Math.round(x * 1e4) / 1e4; // the GLSL above carries every constant with four decimals
function strawNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = smooth(0, 1, x - ix), fy = smooth(0, 1, y - iy);
  const a = houseStrawHash(ix, iy), b = houseStrawHash(ix + 1, iy), c = houseStrawHash(ix, iy + 1), d = houseStrawHash(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
const strawBar = (x, w) => Math.floor(x) * w + Math.min(x - Math.floor(x), w);
export function houseStrawShade(rgb, u, v, aa, dist, north, amount, cap) {
  const L = HOUSE_LOOK, k = fround, lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  let c = rgb.slice();
  const y = lum(c);
  const n = 0.62 * strawNoise(u / k(L.strawPatchM), v / k(L.strawPatchM)) + 0.38 * strawNoise(u / k(L.strawPatchFineM) + 5.3, v / k(L.strawPatchFineM) + 1.7);
  const tp = smooth(0.3, 0.7, n) * 2 - 1, pf = amount * (1 - smooth(k(L.strawPatchNearM), k(L.strawPatchFarM), dist)), t = tp * pf;
  const sat = 1 + k(L.strawPatchSat) * t, bright = 1 + k(L.strawPatchMul) * t, warm = k(L.strawPatchWarm) * t;
  c = c.map((x, i) => (y + (x - y) * sat) * bright * (i === 0 ? 1 + warm : i === 2 ? 1 - warm : 1));
  const sx = u / k(L.strawStreakM), sid = Math.floor(sx), sp = sx - sid;
  const s = houseStrawHash(sid, Math.floor(v / k(L.strawStreakLenM) + houseStrawHash(sid, 7))) * 2 - 1;
  const sw = amount * (1 - smooth(k(L.strawStreakNearM), k(L.strawStreakFarM), dist)) * (1 - smooth(0.35, 0.9, aa[0]));
  c = c.map(x => x * (1 + k(L.strawStreakMul) * sw * (0.75 * s + 0.25 * (6 * sp * (1 - sp) - 1))));
  const cy = v / k(L.strawCourseM), ca = Math.max(aa[1], 0.001), w = k(L.strawCourseWidth);
  const line = Math.min(1, Math.max(0, (strawBar(cy + ca * 0.5, w) - strawBar(cy - ca * 0.5, w)) / ca));
  c = c.map(x => x * (1 + k(L.strawCourseMul) * amount * (1 - smooth(k(L.strawCourseFarM * 0.6), k(L.strawCourseFarM), dist)) * (w - line) / k(1 - w)));
  const moss = k(L.strawMoss) * pf * smooth(0.25, 0.6, north) * (1 - smooth(-0.7, -0.2, tp)), m = lum(c);
  c = c.map((x, i) => x + (m * k(L.strawMossTint[i]) * k(L.strawMossDark) - x) * moss);
  if (amount > 0) { const top = Math.max(c[0], c[1], c[2], 0.000001); c = c.map(x => x * Math.min(1, cap / top)); }
  return c;
}
