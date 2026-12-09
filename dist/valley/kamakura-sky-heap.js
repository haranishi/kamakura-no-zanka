// Low cumulus rows and sky blueness for the daylight maps (meta.sky). Pure: the numbers, the map value, a CPU mirror of the
// silhouette for the tests, and the GLSL the sky material takes in. Angles in degrees, time in seconds, colours linear.
// A row is a bank of cumulus seen from the side, far away: round heads of three sizes standing on one flat base. The heads are
// placed in cells counted round the whole horizon, so the row closes on itself and has no seam at any bearing.
export const SKY_HEAP = Object.freeze({
  baseDeg: Object.freeze([1.0, 2.1, 4.0]), // elevation of each row's flat base, far row first
  towers: Object.freeze([240, 144, 80]), // cells round the horizon for the largest heads (1.5 / 2.5 / 4.5 degrees each)
  nodes: Object.freeze([48, 24, 16]), // points round the horizon of the noise that gathers the heads into banks with clear gaps
  haze: Object.freeze([0.55, 0.32, 0.12]), // share of the horizon haze colour in each row (the far row is the palest)
  reach: 1.2, // no head stands higher above its base than this share of its row's largest cell
  minDeg: 0.9, maxDeg: 9.4, // no cloud is drawn outside these elevations (4.0 + 1.2 * 4.5 is the top of the near row)
  gate: Object.freeze([0.85, 0.30]), // bank noise above which heads stand, at amount 0 and 1
  gateSoft: 0.2, // width of the rise from the smallest head to a full one
  edgeSize: 0.5, // size of a head at the very edge of a bank, as a share of its full size (no head thins away to a sliver)
  swell: Object.freeze([0.5, 0.5]), swellNodes: 4, // height of a whole bank (least, plus this much by chance) / bank nodes per swell node
  // radius as a share of the cell, height as a share of the radius (each: least, plus this much by chance), share of cells left empty
  tower: Object.freeze({ cells: 1, size: Object.freeze([0.45, 0.35]), tall: Object.freeze([0.8, 0.5]), empty: 0.35 }),
  head: Object.freeze({ cells: 2, size: Object.freeze([0.45, 0.65]), tall: Object.freeze([0.55, 0.6]), empty: 0.1 }),
  bump: Object.freeze({ cells: 6, size: Object.freeze([0.6, 0.5]), tall: Object.freeze([0.8, 0]), empty: 0 }),
  fore: Object.freeze({ cells: 3, size: Object.freeze([0.6, 0.45]), tall: Object.freeze([0.9, 0.5]), empty: 0.15, scale: 0.62 }), // billows in front
  bumpFrom: 0.25, // the small bumps reach full size where the cloud is this share of a cell tall (thin edges stay smooth)
  crease: 0.3, creaseDeg: 0.12, // shade just above the edge of a billow in front / its height as a share of a cell
  driftDegS: 0.006, driftRowStep: 0.5, // degrees/s of the far row, and how much faster each nearer row moves (1 + 0.5 * row)
  opacity: 0.94, // share of the sky a cloud covers
  heapMin: 0, heapMax: 1, blueMin: 1, blueMax: 3, turnMin: 0, turnMax: 360, // allowed map values
  rows: 3, reducedRows: 2, reduceScale: 0.7, // rows drawn / in light quality or at this render scale and below
  edgeDeg: 0.03, // softness of the outline where the screen gives none (CPU mirror)
});

const KEYS = Object.freeze({ heap: ['heapMin', 'heapMax'], blue: ['blueMin', 'blueMax'], turn: ['turnMin', 'turnMax'] });
export function validateSky(value) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !Object.hasOwn(KEYS, k))) throw new RangeError('Invalid sky');
  for (const [key, [lo, hi]] of Object.entries(KEYS)) {
    if (Object.hasOwn(value, key) && (!Number.isFinite(value[key]) || value[key] < SKY_HEAP[lo] || value[key] > SKY_HEAP[hi])) throw new RangeError('Invalid sky ' + key);
  }
  return value;
}
// heap: how much of the horizon carries cloud (0 = none). blue: how fast the sky turns from the pale horizon to its blue (1 = as it
// is). turn: turns the whole pattern round the horizon, so that each map shows its own banks. `&skyheap=0` in the address takes the
// clouds away, `&skyblue=` and `&skyturn=` replace the map's values (for comparison and tuning). null = the sky as it was.
export function skyOf(meta, search = '') {
  const sky = meta?.sky;
  if (sky === undefined) return null;
  validateSky(sky);
  const q = new URLSearchParams(search);
  const asked = (name, lo, hi, value) => {
    const raw = q.get(name), n = Number(raw);
    return raw !== null && raw.trim() !== '' && Number.isFinite(n) && n >= lo && n <= hi ? n : value;
  };
  const heap = q.get('skyheap') === '0' ? 0 : sky.heap ?? 0;
  const blue = asked('skyblue', SKY_HEAP.blueMin, SKY_HEAP.blueMax, sky.blue ?? 1);
  const turn = asked('skyturn', SKY_HEAP.turnMin, SKY_HEAP.turnMax, sky.turn ?? 0);
  if (heap === 0 && blue === 1) return null;
  return { heap, blue, turn };
}

export function heapRows(quality, scale = 1) {
  return quality === 'light' || scale <= SKY_HEAP.reduceScale ? SKY_HEAP.reducedRows : SKY_HEAP.rows;
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const fract = x => x - Math.floor(x);
const mod = (x, y) => x - y * Math.floor(x / y);
// The rows' own hash, made for them from three plain steps: keep the fraction of the number times (root two less one), so that
// cell numbers one apart land far apart, then fold twice, p -> fraction of p * (p + c). Each step is one sum and one product,
// which the GPU and this mirror round alike, and the two c are exact in binary. The three numbers were chosen by scoring
// candidates on the very inputs the rows feed in: evenness, a cell against its neighbours, a cell's four draws against each other.
export const HEAP_HASH = Object.freeze({ step: 0.4142136, fold: Object.freeze([172.625, 40.75]) });
// The mirror works it step by step in 32-bit floats, as the GPU does. In doubles the answer would be another number
// once the cell number passes about a thousand (the hash magnifies the last digits), and this mirror would stand its heads
// where the picture has none. The rest of the mirror is smooth arithmetic: doubles agree with the shader in shape.
const f32 = Math.fround, F_STEP = f32(HEAP_HASH.step), F_FOLD = HEAP_HASH.fold.map(f32);
export function heapHash(p) {
  p = f32(f32(p) * F_STEP); p = f32(p - Math.floor(p));
  for (const c of F_FOLD) { p = f32(p * f32(p + c)); p = f32(p - Math.floor(p)); }
  return p;
}
// The hash of one cell's number plus a small offset, summed in 32-bit floats as `id + 0.13` is in the shader.
const cellHash = (id, offset) => heapHash(f32(id) + f32(offset));
function bank(deg, nodes, seed) {
  const g = deg / 360 * nodes, i = Math.floor(g); let f = g - i; f = f * f * (3 - 2 * f);
  return mix(heapHash(mod(i, nodes) + seed), heapHash(mod(i + 1, nodes) + seed), f);
}
function heads(x, cells, nodes, bankSeed, seed, lo, kind) {
  const C = SKY_HEAP, w = 360 / cells, k = Math.floor(x / w); let top = 0;
  for (let j = -1; j <= 1; j++) {
    const n = k + j, id = mod(n, cells) + seed;
    const c = (n + 0.5 + (cellHash(id, 0.13) - 0.5) * 0.7) * w;
    const g = smoothstep(lo, lo + C.gateSoft, bank(c, nodes, bankSeed));
    if (!(g > 0) || cellHash(id, 0.71) < kind.empty) continue;
    const r = w * (kind.size[0] + kind.size[1] * cellHash(id, 0.37)) * mix(C.edgeSize, 1, g);
    const q = (x - c) / r, swell = C.swell[0] + C.swell[1] * bank(c, nodes / C.swellNodes, bankSeed + 17);
    top = Math.max(top, swell * r * (kind.tall[0] + kind.tall[1] * cellHash(id, 0.59)) * Math.sqrt(Math.max(0, 1 - q * q)));
  }
  return top;
}
// One row at one point of the sky: { inside: share covered, light: 0 shaded base .. 1 lit top, top: height of the outline above the base }.
export function heapRow(row, bearingDeg, heightDeg, timeS, amount, edge = SKY_HEAP.edgeDeg) {
  const C = SKY_HEAP, towers = C.towers[row], cell = 360 / towers, e = heightDeg - C.baseDeg[row];
  if (e < -edge || e > C.reach * cell) return { inside: 0, light: 0, top: 0 };
  const x = bearingDeg - timeS * C.driftDegS * (1 + C.driftRowStep * row), lo = mix(C.gate[0], C.gate[1], amount);
  const bankSeed = 100 + 50 * row, seed = 1000 * row, nodes = C.nodes[row];
  const big = Math.max(heads(x, towers * C.tower.cells, nodes, bankSeed, seed + 100, lo, C.tower), heads(x, towers * C.head.cells, nodes, bankSeed, seed + 400, lo, C.head));
  if (big <= 0) return { inside: 0, light: 0, top: 0 };
  const top = big + heads(x, towers * C.bump.cells, nodes, bankSeed, seed + 700, lo, C.bump) * clamp(big / (C.bumpFrom * cell), 0, 1);
  const inside = smoothstep(-edge, edge, e) * smoothstep(-edge, edge, top - e) * smoothstep(0, 0.06 * cell, top);
  const t = clamp(e / Math.max(top, 0.02 * cell), 0, 1);
  const front = C.fore.scale * heads(x, towers * C.fore.cells, nodes, bankSeed, seed + 900, lo, C.fore);
  const body = smoothstep(0, 0.8, t), fore = smoothstep(0, 0.85, e / Math.max(front, 0.02 * cell));
  const under = smoothstep(-edge, edge, front - e);
  const crease = (1 - under) * (1 - smoothstep(0, C.creaseDeg * cell, e - front)) * (front > 0.001 ? 1 : 0);
  return { inside, light: clamp(mix(body, Math.max(body * 0.6, fore), under) - C.crease * crease * (1 - t), 0, 1), top };
}
// All rows together, the far one first and each nearer one over it: what the shader mixes into the sky.
export function heapCoverage(bearingDeg, heightDeg, timeS, amount, rows = SKY_HEAP.rows, turnDeg = 0) {
  const C = SKY_HEAP;
  if (!(amount > 0) || heightDeg < C.minDeg || heightDeg > C.maxDeg) return { cover: 0, light: 0, haze: 0 };
  let cover = 0, light = 0, haze = 0;
  for (let i = 0; i < C.baseDeg.length && rows > i + 0.5; i++) {
    const r = heapRow(i, bearingDeg + turnDeg, heightDeg, timeS, amount), alpha = r.inside * C.opacity;
    if (alpha <= 0) continue;
    cover = cover * (1 - alpha) + alpha; light = light * (1 - alpha) + r.light * alpha; haze = haze * (1 - alpha) + C.haze[i] * alpha;
  }
  return cover > 0 ? { cover, light: light / cover, haze: haze / cover } : { cover: 0, light: 0, haze: 0 };
}

const f = n => Number(n).toFixed(6);
const v2 = a => `vec2(${f(a[0])}, ${f(a[1])})`;
const C = SKY_HEAP;
const headsCall = (kind, seed) => `kzHeapHeads(x, towers * ${f(kind.cells)}, nodes, bankSeed, seed + ${f(seed)}, lo, ${v2(kind.size)}, ${v2(kind.tall)}, ${f(kind.empty)})`;
const rowBlocks = C.baseDeg.map((base, i) => `  if (rows > ${(i + 0.5).toFixed(1)}) {
    vec2 r = kzHeapRow(bearing, elev, time, amount, ${i.toFixed(1)}, ${f(base)}, ${f(C.towers[i])}, ${f(C.nodes[i])}, edge);
    col = mix(col, mix(mix(shade, lit, r.y), hz, ${f(C.haze[i])}), r.x * ${f(C.opacity)});
  }`).join('\n');

export const SKY_HEAP_GLSL = `
float kzHeapHash(float p) { p = fract(p * ${HEAP_HASH.step}); p = fract(p * (p + ${HEAP_HASH.fold[0]})); return fract(p * (p + ${HEAP_HASH.fold[1]})); }
float kzHeapBank(float deg, float nodes, float seed) {
  float g = deg / 360.0 * nodes, i = floor(g), f = g - i; f = f * f * (3.0 - 2.0 * f);
  return mix(kzHeapHash(mod(i, nodes) + seed), kzHeapHash(mod(i + 1.0, nodes) + seed), f);
}
float kzHeapHeads(float x, float cells, float nodes, float bankSeed, float seed, float lo, vec2 size, vec2 tall, float empty) {
  float w = 360.0 / cells, k = floor(x / w), top = 0.0;
  for (int j = -1; j <= 1; j++) {
    float n = k + float(j), id = mod(n, cells) + seed;
    float c = (n + 0.5 + (kzHeapHash(id + 0.13) - 0.5) * 0.7) * w;
    float g = smoothstep(lo, lo + ${f(C.gateSoft)}, kzHeapBank(c, nodes, bankSeed));
    float r = w * (size.x + size.y * kzHeapHash(id + 0.37)) * mix(${f(C.edgeSize)}, 1.0, g);
    float q = (x - c) / r, swell = ${f(C.swell[0])} + ${f(C.swell[1])} * kzHeapBank(c, nodes / ${f(C.swellNodes)}, bankSeed + 17.0);
    float stands = step(0.000001, g) * step(empty, kzHeapHash(id + 0.71));
    top = max(top, stands * swell * r * (tall.x + tall.y * kzHeapHash(id + 0.59)) * sqrt(max(0.0, 1.0 - q * q)));
  }
  return top;
}
vec2 kzHeapRow(float bearing, float elev, float time, float amount, float idx, float baseDeg, float towers, float nodes, float edge) {
  float cell = 360.0 / towers, e = elev - baseDeg;
  if (e < -edge || e > ${f(C.reach)} * cell) return vec2(0.0);
  float x = bearing - time * ${f(C.driftDegS)} * (1.0 + ${f(C.driftRowStep)} * idx), lo = mix(${f(C.gate[0])}, ${f(C.gate[1])}, amount);
  float bankSeed = 100.0 + 50.0 * idx, seed = 1000.0 * idx;
  float big = max(${headsCall(C.tower, 100)}, ${headsCall(C.head, 400)});
  if (big <= 0.0) return vec2(0.0);
  float top = big + ${headsCall(C.bump, 700)} * clamp(big / (${f(C.bumpFrom)} * cell), 0.0, 1.0);
  float inside = smoothstep(-edge, edge, e) * smoothstep(-edge, edge, top - e) * smoothstep(0.0, 0.06 * cell, top);
  float t = clamp(e / max(top, 0.02 * cell), 0.0, 1.0);
  float front = ${f(C.fore.scale)} * ${headsCall(C.fore, 900)};
  float body = smoothstep(0.0, 0.8, t), fore = smoothstep(0.0, 0.85, e / max(front, 0.02 * cell));
  float under = smoothstep(-edge, edge, front - e);
  float crease = (1.0 - under) * (1.0 - smoothstep(0.0, ${f(C.creaseDeg)} * cell, e - front)) * step(0.001, front);
  return vec2(inside, clamp(mix(body, max(body * 0.6, fore), under) - ${f(C.crease)} * crease * (1.0 - t), 0.0, 1.0));
}
vec3 kzHeapApply(vec3 col, vec3 d, vec3 sunDir, vec3 sunColor, vec3 mid, vec3 zenith, vec3 hz, float time, float amount, float rows, float turn) {
  float elev = degrees(asin(clamp(d.y, -1.0, 1.0))), edge = max(fwidth(elev) * 1.2, 0.012); // the outline is as soft as one pixel
  if (elev < ${f(C.minDeg)} || elev > ${f(C.maxDeg)}) return col;
  float bearing = degrees(atan(d.x, -d.z)) + turn;
  float sunSide = max(0.0, dot(normalize(d.xz + vec2(1e-5)), normalize(sunDir.xz + vec2(1e-5))));
  vec3 lit = mix(vec3(1.0), sunColor, 0.35) * 1.12 * (0.90 + 0.12 * sunSide);
  vec3 shade = mix(mid, zenith, 0.30);
  shade = mix(vec3(dot(shade, vec3(0.2126, 0.7152, 0.0722))), shade, 0.7) * 0.84; // the shaded base: greyer and darker than the sky behind it
${rowBlocks}
  return col;
}
`;
