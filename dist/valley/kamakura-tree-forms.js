// Pure Kamakura tree silhouette forms and per-tree width/brightness spread. No Three.js, DOM, clocks or host RNG.
const NAMES = Object.freeze(['cedar', 'zelkova', 'pine', 'maple', 'sapling', 'shrub']);
const LOOK_KEYS = Object.freeze(['forms', 'spread', 'light']);

export const VEG_FORMS = Object.freeze({
  added: Object.freeze([
    Object.freeze([]),
    Object.freeze(['umbrella', 'oval', 'lean', 'twin']),
    Object.freeze(['lean', 'flat']),
    Object.freeze(['umbrella', 'lean', 'twin']),
    Object.freeze([]),
    Object.freeze([]),
  ]),
  species: Object.freeze({
    1: Object.freeze({ H: 12, f: 3.5, cy: 8.0, r: 4.2 }),
    2: Object.freeze({ H: 13, f: 6.0, cy: 9.6, r: 3.0 }),
    3: Object.freeze({ H: 8, f: 2.0, cy: 5.2, r: 3.9 }),
  }),
  lumpK: Object.freeze({
    umbrella: Object.freeze([0.3, 1.1, 2.0]),
    oval: Object.freeze([2.4, 0.2, 1.3]),
    lean: Object.freeze([4.1, 3.3, 0.6]),
    twin: Object.freeze([1.9, 5.2, 3.7]),
    flat: Object.freeze([0.8, 2.6, 4.4]),
  }),
  lumpAmp: 0.10,
  baseShare: 0.36,
  widthSpan: 0.50,
  widthOffset: -0.22,
  gainAmp: 0.18,
});

const clamp = x => Math.max(0, Math.min(1, x));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function hash01(ix, iz, salt) {
  let h = (Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(salt | 0, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

export function validateVegLook(value) {
  if (value === undefined) return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RangeError('meta.veg_look must be an object');
  for (const key of Object.keys(value)) {
    if (!LOOK_KEYS.includes(key)) throw new RangeError(`Invalid meta.veg_look.${key}`);
  }
  if (value.forms !== undefined && typeof value.forms !== 'boolean') throw new RangeError('Invalid meta.veg_look.forms');
  if (value.spread !== undefined && (typeof value.spread !== 'number' || !Number.isFinite(value.spread) || value.spread < 0 || value.spread > 1)) {
    throw new RangeError('Invalid meta.veg_look.spread');
  }
  if (value.light !== undefined && (typeof value.light !== 'number' || !Number.isFinite(value.light) || value.light < 0 || value.light > 1)) {
    throw new RangeError('Invalid meta.veg_look.light');
  }
  return value;
}

export function vegLookOf(meta, search = '') {
  const raw = validateVegLook(meta?.veg_look);
  if (!raw) return null;
  const q = new URLSearchParams(search);
  let forms = raw.forms ?? true;
  if (q.get('vegforms') === '0') forms = false;
  let spread = raw.spread ?? 0;
  const rawSpread = q.get('vegspread');
  if (rawSpread !== null && rawSpread.trim() !== '') {
    const asked = Number(rawSpread);
    if (Number.isFinite(asked) && asked >= 0 && asked <= 1) spread = asked;
  }
  // light (W2c-33h foliage light and dark, kamakura-veg-look.js): only a map that sets it above 0 gets the key; ?veglight=0..1
  // overrides it on such maps for comparison, and 0 drops the key so the foliage shader is main's again. Like ?vegforms, the
  // option only compares: it never adds light to a map whose blueprint leaves it out or at 0.
  let light = raw.light ?? 0;
  const rawLight = q.get('veglight');
  if (raw.light > 0 && rawLight !== null && rawLight.trim() !== '') {
    const asked = Number(rawLight);
    if (Number.isFinite(asked) && asked >= 0 && asked <= 1) light = asked;
  }
  if (light > 0) return { forms, spread, light };
  return !forms && spread === 0 ? null : { forms, spread };
}

export function formVariants(base) {
  return {
    cedar: base.cedar + VEG_FORMS.added[0].length,
    zelkova: base.zelkova + VEG_FORMS.added[1].length,
    pine: base.pine + VEG_FORMS.added[2].length,
    maple: base.maple + VEG_FORMS.added[3].length,
  };
}

export function formOf(species, shape, base) {
  if (!Number.isInteger(species) || species < 0 || species >= NAMES.length) throw new RangeError('tree form species');
  const count = base[NAMES[species]] ?? 1;
  if (!Number.isInteger(shape) || shape < 0) throw new RangeError('tree form shape');
  if (shape < count) return { base: shape, form: null };
  const extras = VEG_FORMS.added[species], k = shape - count;
  if (k >= extras.length) throw new RangeError('tree form shape');
  return { base: k % count, form: extras[k] };
}

export function pickShape(species, x, z, base) {
  if (!Number.isInteger(species) || species < 0 || species >= NAMES.length) throw new RangeError('tree form species');
  if (species >= 4) return 0;
  const ix = Math.round(x * 8), iz = Math.round(z * 8);
  const h = hash01(ix, iz, 101 + species * 37);
  const count = base[NAMES[species]] ?? 1;
  if (species === 0) {
    const chosen = h < 0.45 ? Math.min(2, Math.floor(h / 0.15)) : h < 0.70 ? 3 : 4;
    return Math.min(count - 1, chosen);
  }
  const extras = VEG_FORMS.added[species].length;
  if (extras === 0) return Math.min(count - 1, Math.floor(h * count));
  const share = VEG_FORMS.baseShare;
  if (h < share) return Math.min(count - 1, Math.floor((h / share) * count));
  return count + Math.min(extras - 1, Math.floor(((h - share) / (1 - share)) * extras));
}

export function vegSpread(x, z, spread) {
  if (!spread) return { width: 1, gain: 1 };
  const ix = Math.round(x * 8), iz = Math.round(z * 8);
  const h1 = hash01(ix, iz, 733), h2 = hash01(ix, iz, 1499);
  return {
    width: 1 + (VEG_FORMS.widthSpan * h1 + VEG_FORMS.widthOffset) * spread,
    gain: 1 + (2 * h2 - 1) * VEG_FORMS.gainAmp * spread,
  };
}

export function warpPoint(form, species, p, out = [0, 0, 0], lumps = true) {
  const x0 = p[0], y0 = p[1], z0 = p[2];
  if (!form) { out[0] = x0; out[1] = y0; out[2] = z0; return out; }
  const spec = VEG_FORMS.species[species], k = VEG_FORMS.lumpK[form];
  if (!spec || !k) throw new RangeError('tree warp form/species');
  const { H, f, cy, r } = spec;
  const ramp = smoothstep(0.55 * f, 1.2 * f, y0);
  let x = x0, y = y0, z = z0;
  if (lumps && ramp > 0) {
    const dx = x0, dy = y0 - cy, dz = z0, dist = Math.hypot(dx, dy, dz);
    if (dist > 1e-8) {
      const n = Math.sin(1.7 * x0 + 0.9 * y0 + k[0]) * Math.sin(1.3 * z0 - 0.7 * y0 + k[1])
        + 0.5 * Math.sin(3.1 * x0 - 2.2 * z0 + k[2]);
      const d = VEG_FORMS.lumpAmp * r * n * ramp * smoothstep(0, 0.5 * r, dist);
      x += (dx / dist) * d;
      y += (dy / dist) * d;
      z += (dz / dist) * d;
    }
  }
  if (form === 'umbrella') {
    out[0] = x * (1 + 0.26 * ramp);
    out[1] = y <= f ? 0.80 * y : 0.80 * f + 0.88 * (y - f);
    out[2] = z * (1 + 0.26 * ramp);
  } else if (form === 'oval') {
    out[0] = x * (1 - 0.24 * ramp);
    out[1] = y <= f ? 0.62 * y : 0.62 * f + 1.12 * (y - f);
    out[2] = z * (1 - 0.24 * ramp);
  } else if (form === 'lean') {
    const s = Math.max(0, y - 0.4 * f);
    out[0] = x * (1 + (x > 0 ? 0.22 : -0.14) * ramp) + 0.09 * s + 0.006 * s * s;
    out[1] = y * (1 - 0.04 * ramp);
    out[2] = z * (1 - 0.06 * ramp);
  } else if (form === 'twin') {
    const side = Math.tanh(x / 1.2);
    const notch = Math.exp(-((x / (0.22 * r)) ** 2));
    out[0] = x + 0.20 * r * side * ramp;
    out[1] = y - 0.16 * H * ramp * notch * smoothstep(cy - 0.2 * r, cy + 0.8 * r, y)
      + 0.05 * H * side * smoothstep(f, H, y);
    out[2] = z * (1 - 0.10 * ramp);
  } else if (form === 'flat') {
    const split = 0.6 * H;
    out[0] = x * (1 + 0.28 * ramp);
    out[1] = y <= split ? y : split + 0.78 * (y - split);
    out[2] = z * (1 + 0.28 * ramp);
  } else {
    throw new RangeError('tree warp form');
  }
  return out;
}

export function warpArray(form, species, array, stride = 3, when = null) {
  if (!form) return array;
  const tmp = [0, 0, 0], out = [0, 0, 0];
  for (let i = 0; i < array.length; i += stride) {
    if (when && !when(array, i)) continue;
    tmp[0] = array[i]; tmp[1] = array[i + 1]; tmp[2] = array[i + 2];
    warpPoint(form, species, tmp, out);
    array[i] = out[0]; array[i + 1] = out[1]; array[i + 2] = out[2];
  }
  return array;
}
