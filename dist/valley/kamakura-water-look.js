// Pure water-look rules (W2c-33f): the map's meta.water_look and its address flags, the bed slope along a river's centre
// line, the CPU twin of the paddy's coarse rows, and the all-or-nothing shader swaps the river, foam and paddy views share.
// No Three.js, DOM, clock or random state.
export const WATER_LOOK = Object.freeze({
  skyBase: 0.42, // reflection weight of the plain river water (f4 * 0.42)
  skyGain: 0.58, // added to it at sky = 1, so the grazing water shows the whole sky
  streakGapM: Object.freeze([4, 8]), // metres between the coarse flow streaks; a 48 m patch picks the gap
  streakAlong: 4, // a coarse streak is this many times longer along the flow than across
  streakDrift: 0.5, // share of the flow speed the coarse streaks drift with
  streakNearM: Object.freeze([40, 80]), // the coarse streaks come in over this distance (the fine ripples fade at 60-200 m)
  streakFarM: Object.freeze([300, 600]), // and go out over this
  streakMinPx: 3, // a streak (half a gap) thinner than this many pixels is gone; at twice this it is whole
  streakTilt: 0.08, // normal tilt per unit of noise gradient at sky = 1 (up to about 0.12)
  rimM: 0.6, // metres from the bank: the edge of the water that is darkened
  rimNearM: Object.freeze([50, 90]), // the darkening comes in over this distance (the wet bank band ends at 64-80 m)
  rimDark: 0.35, // darkest share at sky = 1
  slopeReachM: 4, // the bed slope is measured this far up- and downstream of each point
  whiteSlope: Object.freeze([0.025, 0.06]), // white water comes in over this bed slope (2.5 to 6 in 100)
  whiteColor: Object.freeze([0.86, 0.90, 0.88]), // linear white of the water film at full day
  whiteNight: 0.55, // its share at the lowest daylight (the sea's foam uses the same measure)
  whiteFleckM: Object.freeze([0.9, 2.4]), // metres across / along the flow of one fleck of white
  whiteFleckSpeed: 1.6, // the flecks run this many times the water's own drift
  whiteFarMean: 0.35, // where a fleck is under a pixel the white keeps its mean (0.353 over 485,730 points of the pattern)
  // W2c-39: the flecks' places are bent by a second noise this many flecks across, by up to half the shift each way. Cut
  // at .35-.7, the bare lattice of the value noise kept its straight edges and corners, and from the overlook the white
  // read as squares (also at twice the resolution: the shapes, not the pixels). Bent, the mean stays (0.3551 against
  // 0.3556 plain, over 490,000 points).
  whiteBendCells: 4, whiteBendShift: 1.6,
  // W2c-39b: the bed slope is carried this far down- and upstream (fading to 0), so the white trails off below a step
  // instead of ending on the cross-section where the step does. A step 6-9 m long had made a full-width white band with
  // straight ends (the overlook of idesawa read it as white rectangles and stripes).
  whiteTailM: 14, whiteLeadM: 10,
  // and where it comes in and goes out is cut by a slow noise in patches this many metres across / along the flow, with
  // the banks' side cut first: the outline of the white is a ragged patch, not the band of the ribbon's triangles.
  whitePatchM: Object.freeze([3.5, 6]), whitePatchSoft: 0.2, whiteBankCut: 0.5,
  // W2c-39b: the fleck is cut from two octaves (0.65 + 0.35 at 2.3 times) on a lattice turned whiteTurn radians off the
  // flow, and cut at whiteCut + 0.3. One octave on the flow's own axes kept straight sides across and along the river at
  // the overlook's grazing angle (dark and white blocks); whiteCut keeps the mean (0.3552 over 490,000 points).
  whiteTurn: 0.6, whiteCut: 0.368,
  // W2c-40 (`&wflow=0`: the turned lattice above): the two octaves on the flow's own axes, unturned, cut at whiteFlowCut
  // (mean 0.3552 over 490,000 points, as above). Turned, the flecks lay in parallel streaks slanted across the flow, and
  // the overlook of idesawa read them as stripes; the bend alone keeps the lattice's straight sides away.
  whiteFlowCut: 0.369,
  // W2c-41 (`&wfar=0`: W2c-40): the overlook sees the near threads 40-70 m off. There each fleck is 15-25 pixels, and
  // two reviewers read the field of hard-cut flecks as slanted stripes across the water, in every fleck shape tried
  // (longer along the flow made concentric bands round the bends). Over whiteNearM the flecks' light and dark close to
  // whiteFarContrast of itself, about the far mean (so the mean, and the white seen from afar, stay); a walker's water
  // keeps its flecks. Steep water keeps them too, over whiteFallSlope (the falls of toge, 0.1 to 0.55 against idesawa's
  // 0.025 to 0.055): a fall is seen face on, its flecks did not line up, and softened it read as a pale see-through sheet.
  whiteNearM: Object.freeze([20, 45]), whiteFarContrast: 0.3, whiteFallSlope: Object.freeze([0.07, 0.12]),
  // and the fine ripples (shore6) lose rippleMidCut of their tilt over rippleMidM, before the coarse streaks come in:
  // under the sky's reflection their crossed lattices drew fine parallel light lines across the near threads.
  rippleMidM: Object.freeze([25, 50]), rippleMidCut: 0.65,
  // W2c-42 (`&wwide=0`: W2c-41): both reach only a wide river, over this half width of the ribbon (half the river's width
  // plus the 1.2 m onto its banks): idesawa's river and its west arm (6 to 36 m wide: 4.2 to 19.2) in full, the brooks of
  // suwa (4 m: 3.2) and toge (1.2 to 5 m: up to 3.7) not at all. The stripes were a field of flecks across a wide river;
  // on a brook the flecks are the white running between its rocks, and softened, two reviewers no longer saw it.
  whiteWideM: Object.freeze([3.8, 4.2]),
  whiteCap: 0.85, // the shown colour never passes this (the river foam's own last cap)
  // W2c-46 (`&waterfroth=0`: W2c-45): meta.water_look.froth (0..1, only suwa's brook asks for it). Two reviewers read
  // the brook's flecks as a pale grey-blue: at full white a fleck reached about 185 of 255 on water near 145. Froth
  // lifts the white's colour by up to frothBright of itself (the .85 cap still holds it) and the fleck's share by up to
  // frothBoost of itself, only where the flecks are drawn (nearer than a fleck per pixel): the far reach keeps its mean.
  frothBright: 0.45, frothBoost: 0.9,
  foamColor: Object.freeze([0.82, 0.86, 0.84]), // the rock-wake card at white = 1 (0.32, 0.36, 0.33 without)
  foamOpacityGain: 0.2, // card opacity 0.7 -> 0.9 at white = 1
  foamCapGain: 0.43, // card colour ceiling 0.42 -> 0.85 at white = 1
  rowsStartPx: 0.35, // rows per pixel where the plain stripes start to close (the paddy shader's own edges)
  rowsEndPx: 1.10, // rows per pixel where they are closed
  rowsLevels: 4, // the coarse rows go up to 2^4 = 16 times the row spacing
  rowsContrast: 0.7, // depth of the coarse rows, against the plain ones
  // Mean of smoothstep(0.32, 0.86, 0.5 + 0.5 cos(2 pi phase)) over one period, measured. The paddy shader's comment calls
  // 0.36 the rows' mean, but 0.36 is only the value the closed rows take; the open stripes average this.
  rowsRawMean: 0.4404,
  rowsFarMean: 0.36, // the value the plain rows close to: the far paddies' mean, which the coarse rows keep
});
const L = WATER_LOOK;
const KEYS = new Set(['sky', 'white', 'rows', 'froth']);
const unit = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

export function validateWaterLook(value) {
  if (value === undefined) return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RangeError('meta.water_look must be an object');
  for (const key of Object.keys(value)) if (!KEYS.has(key)) throw new RangeError('Invalid meta.water_look.' + key);
  for (const key of ['sky', 'white', 'froth']) if (value[key] !== undefined && !unit(value[key])) throw new RangeError('Invalid meta.water_look.' + key);
  if (value.rows !== undefined && typeof value.rows !== 'boolean') throw new RangeError('Invalid meta.water_look.rows');
  return value;
}

// An address value in 0..1 replaces the map's; anything else is ignored.
function asked(q, key) {
  const raw = q.get(key);
  if (raw === null || raw.trim() === '') return null;
  const v = Number(raw);
  return unit(v) ? v : null;
}
// The look a map asks for, after the address flags: null when the map has none, with &waterlook=0, or when none of the
// three parts is left (sky 0, white 0, rows off). Omitted parts are off.
export function waterLookOf(meta, search = '') {
  const q = new URLSearchParams(search);
  if (q.get('waterlook') === '0') return null;
  const raw = validateWaterLook(meta?.water_look);
  if (raw === undefined) return null;
  const sky = asked(q, 'watersky') ?? raw.sky ?? 0;
  const white = asked(q, 'waterwhite') ?? raw.white ?? 0;
  const rows = q.get('paddyrows') === '0' ? false : raw.rows ?? false;
  // W2c-46: froth only with white; `&waterfroth=0` drops it, and a map without it keeps the three parts alone.
  const froth = white > 0 && q.get('waterfroth') !== '0' ? asked(q, 'waterfroth') ?? raw.froth ?? 0 : 0;
  return sky === 0 && white === 0 && !rows ? null : Object.freeze({ sky, white, rows, ...(froth > 0 ? { froth } : {}) });
}
// W2c-40: the white flecks on the flow's axes (WATER_LOOK.whiteFlowCut); `&wflow=0` keeps the turned lattice of W2c-39b.
export const whiteFlowEnabled = (search = '') => new URLSearchParams(search).get('wflow') !== '0';
// W2c-41: the flecks and fine ripples soften with distance (WATER_LOOK.whiteNearM, rippleMidM); `&wfar=0` keeps W2c-40.
export const whiteFarEnabled = (search = '') => new URLSearchParams(search).get('wfar') !== '0';
// W2c-42: that softening only on wide rivers (WATER_LOOK.whiteWideM); `&wwide=0` keeps W2c-41 (every river with the look).
export const whiteWideEnabled = (search = '') => new URLSearchParams(search).get('wwide') !== '0';
// Which views the look reaches: the river surface (sky or white), the rock-wake cards (white) and the paddies (rows).
export const riverLookOn = look => !!look && (look.sky > 0 || look.white > 0);
export const foamLookOn = look => !!look && look.white > 0;
export const rowsLookOn = look => !!look && look.rows === true;

// Bed slope at each point of a centre line: the fall over the stretch `reach` metres up- and downstream (shortened at the
// ends), divided by its length. `along`: metres, non-decreasing; `height`: the water surface or the bed.
export function riverBedSlope(along, height, reach = L.slopeReachM) {
  const n = Math.min(along.length, height.length), out = new Float32Array(n);
  if (n < 2) return out;
  const first = along[0], last = along[n - 1];
  const value = (s, j) => {
    const a = along[j], b = along[j + 1];
    return b > a ? height[j] + (height[j + 1] - height[j]) * Math.min(1, Math.max(0, (s - a) / (b - a))) : height[j];
  };
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {
    const s0 = Math.max(first, along[i] - reach), s1 = Math.min(last, along[i] + reach);
    while (lo < n - 2 && along[lo + 1] <= s0) lo++;
    while (hi < n - 2 && along[hi + 1] < s1) hi++;
    out[i] = s1 > s0 ? Math.abs(value(s0, lo) - value(s1, hi)) / (s1 - s0) : 0;
  }
  return out;
}

// The bed slope as the white water reads it: each point takes the largest white within whiteTailM upstream and
// whiteLeadM downstream of it (the slope over whiteSlope[0], capped at whiteSlope[1]), faded linearly with the distance, so the white begins a little above a step and trails
// off below it. Downstream is the way the water surface falls between the two ends. Same arrays as riverBedSlope.
export function riverWhiteSlope(along, height, slope, tail = L.whiteTailM, lead = L.whiteLeadM) {
  const n = Math.min(along.length, height.length, slope.length), out = new Float32Array(n);
  if (n === 0) return out;
  const down = height[0] >= height[n - 1] ? 1 : -1, reach = Math.max(tail, lead), [start, top] = L.whiteSlope;
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {
    while (lo < i && along[i] - along[lo] > reach) lo++;
    while (hi < n - 1 && along[hi + 1] - along[i] <= reach) hi++;
    let best = slope[i];
    for (let j = lo; j <= hi; j++) {
      // d > 0: point j lies upstream of point i.
      // What fades is the part of the slope over the start of the white (capped at its full), so the white amount, not
      // the slope, falls linearly over the reach.
      const d = (along[i] - along[j]) * down, span = d > 0 ? tail : lead, fade = 1 - Math.abs(d) / span;
      const over = Math.min(slope[j], top) - start;
      if (fade > 0 && over > 0 && start + over * fade > best) best = start + over * fade;
    }
    out[i] = best;
  }
  return out;
}

// CPU twins of the paddy rows (tests only; the shader holds the same sums). `phase`: rows across the paddy (one row per
// unit); `rowPx`: rows per pixel, what the shader takes from fwidth.
const clamp01 = x => Math.max(0, Math.min(1, x));
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
export const paddyStripe = phase => smoothstep(0.32, 0.86, 0.5 + 0.5 * Math.cos(phase * 6.2831853));
// The rows the paddy shader draws without the look: the stripes close to 0.36 as they shrink under a pixel.
export const paddyRowsPlain = (phase, rowPx) => mix(paddyStripe(phase), L.rowsFarMean, smoothstep(L.rowsStartPx, L.rowsEndPx, rowPx));
// With the look, the stripes close instead to rows 2, 4, 8 and 16 times as far apart, two neighbouring steps blended by
// fract(log2(...)). Each step closes to its own mean, and the coarse rows are moved from that mean onto 0.36: at every
// size the mean is the plain rows' mean, and only the light and dark of the rows is added.
export function paddyRowsCoarse(phase, rowPx) {
  const level = Math.min(L.rowsLevels, Math.max(0, Math.log2(Math.max(rowPx, 1e-9) / L.rowsStartPx)));
  const k = Math.floor(level), t = level - k, a = 2 ** k, b = a * 2;
  const near = mix(paddyStripe(phase / a), L.rowsRawMean, smoothstep(L.rowsStartPx, L.rowsEndPx, rowPx / a));
  const far = mix(paddyStripe(phase / b), L.rowsRawMean, smoothstep(L.rowsStartPx, L.rowsEndPx, rowPx / b));
  const coarse = L.rowsFarMean + L.rowsContrast * (mix(near, far, t) - L.rowsRawMean);
  return mix(paddyStripe(phase), coarse, smoothstep(L.rowsStartPx, L.rowsEndPx, rowPx));
}
const g = v => Number.isInteger(v) ? v.toFixed(1) : String(v);
// The paddy shader's rows line, and the line that replaces it (same names as the shader: paddyRowPhase, paddyRowPx).
export const PADDY_ROWS_PLAIN_GLSL = 'float paddyRows = mix(paddyStripeRaw, 0.36, smoothstep(0.35, 1.10, paddyRowPx));';
export const PADDY_ROWS_COARSE_GLSL = `// W2c-33f look: closed rows give way to rows 2-16 times as far apart (same mean, see paddyRowsCoarse).
  float paddyRowLevel = clamp(log2(paddyRowPx / ${g(L.rowsStartPx)}), 0.0, ${g(L.rowsLevels)});
  float paddyRowStep = exp2(floor(paddyRowLevel)), paddyRowBlend = fract(paddyRowLevel);
  float paddyRowNear = mix(smoothstep(0.32, 0.86, 0.5 + 0.5 * cos(paddyRowPhase / paddyRowStep * 6.2831853)), ${g(L.rowsRawMean)}, smoothstep(${g(L.rowsStartPx)}, ${L.rowsEndPx.toFixed(2)}, paddyRowPx / paddyRowStep));
  float paddyRowFar = mix(smoothstep(0.32, 0.86, 0.5 + 0.5 * cos(paddyRowPhase / (2.0 * paddyRowStep) * 6.2831853)), ${g(L.rowsRawMean)}, smoothstep(${g(L.rowsStartPx)}, ${L.rowsEndPx.toFixed(2)}, paddyRowPx / (2.0 * paddyRowStep)));
  float paddyRowCoarse = ${g(L.rowsFarMean)} + ${g(L.rowsContrast)} * (mix(paddyRowNear, paddyRowFar, paddyRowBlend) - ${g(L.rowsRawMean)});
  float paddyRows = mix(paddyStripeRaw, paddyRowCoarse, smoothstep(${g(L.rowsStartPx)}, ${L.rowsEndPx.toFixed(2)}, paddyRowPx));`;

// Applies every replacement of a look, or none of them. When one target text is missing (or is not unique) the view keeps
// its old shader and the console says so once: a half-changed shader would still compile and draw wrong with no error.
// Never throws, since it runs while a material compiles.
export function applyWaterLookSwaps(shader, which, swaps) {
  const missing = swaps.find(([stage, from]) => typeof shader?.[stage] !== 'string' || shader[stage].split(from).length !== 2);
  if (missing) {
    console.error(`Water look (${which}): shader anchor missing, the old look stays: ${String(missing[1]).slice(0, 60)}`);
    return false;
  }
  for (const [stage, from, to] of swaps) shader[stage] = shader[stage].replace(from, () => to);
  return true;
}
