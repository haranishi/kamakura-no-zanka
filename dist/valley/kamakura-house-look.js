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

const LOOK_KEYS = new Set(['roofs', 'vary']);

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
  return value;
}

export function houseLookOf(meta, search = '') {
  if (new URLSearchParams(search).get('houselook') === '0') return null;
  const raw = meta?.house_look;
  if (raw === undefined) return null;
  validateHouseLook(raw);
  return Object.freeze({
    roofs: raw.roofs ?? HOUSE_LOOK.defaultRoofs,
    vary: raw.vary ?? HOUSE_LOOK.defaultVary,
  });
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
