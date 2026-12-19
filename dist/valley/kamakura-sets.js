// Optional camp and village set pieces (14th-century Kamakura period, summer 1335).
// Data uses east/north metres; scene space is east/up/south (z = -north).
// Local front is -Z; yaw is degrees clockwise from north (Three.js rotation.y = -yaw).
import { riverlifeHash as hash } from './kamakura-river-rocks.js';

export const SETS = Object.freeze({
  items: 400, walls: 64, wallPoints: 128, wallLength: 2500, // counts / m: hard input limits.
  balesTotal: 2000, logsTotal: 800, cartBales: 6, // counts: bales over all bales items + loaded carts, lumber logs over all lumber items, bales on one loaded cart.
  stepsLength: 150, stepsTotal: 1000, // m: longest flight of steps / all flights together; one tread per `tread` (~93 near triangles per metre).
  coordinate: 1e6, // m: finite east/north coordinate envelope.
  seatSpan: 1.5, skirtMax: 1.5, embed: .12, // m: slope seating span, max downward skirt/leg drop, ground bury.
  near: 350, nearLight: 175, far: 4000, farLight: 2500, // m: near/far LOD switch and cull distances.
  adaptDistance: .16, // fraction: distance shortened per quality step 0..3 (set pieces are never thinned, only culled by distance).
  nearTriangles: 220000, draws: 14, // submitted near triangles and main draws, shadows excluded.
  batch: 48, // placement items/walls processed per preparation frame.
  logCoarseThreshold: 9000, // logs: reduce cylinder sides beyond this count to protect budget.
  wallChunk: 10, // m: wall LOD/cull chunk span so logs, rails and far strip switch together.
  logPitch: .28, logPitchMin: .26, logPitchMax: .30, logMin: .16, logMax: .22, // m: palisade centres & diameters.
  logJitter: .2, logLean: 3.5, logEmbed: .15, // m / degrees / m: natural stockade scatter.
  lashLow: .3, lashHigh: .7, lashSpan: 2.5, lashRadius: .042, lashOffset: .11, // height fractions / m: lashing rails.
  bambooPost: 1.5, bambooUpright: .3, bambooRadius: .036, bambooRail: .022, bambooThin: .014, // m: yotsume-gaki.
  curtainPost: 2.4, curtainPanel: .65, curtainRadius: .032, curtainRope: .014, // m: jinmaku camp curtain.
  stakePitch: .45, stakeLeanMin: 25, stakeLeanMax: 40, stakeMin: .065, stakeMax: .10, // m / degrees / m: sharpened stakes.
  wallColliderSpacing: .20, wallColliderRadius: .13, stakeColliderSpacing: .22, stakeColliderRadius: .12, // m: blocking circles.
  farPalisadeStep: 1.5, farWallStep: 2.5, farStakeStep: 1.8, // m: simplified far wall strip samples.
  baleDiameter: .42, baleLength: .75, balePitch: .44, baleRise: .364, baleRankPitch: .78, // m: tawara rice bales.
  lumberPitch: .32, lumberRise: .25, lumberMin: .22, lumberMax: .34, // m: peeled log pile.
  tread: .34, // m: rough stone step spacing along the flight line.
  ridgeHeight: 2.4, awningHigh: 2.55, awningLow: 2.2, leanHeight: 2.35, clothSag: .15, // m: canvas tents.
  shadeFront: 1.9, shadeBack: 3.5, shadeSag: .3, // m: the raked sun shade (W2c-46, style 'shade'): low edge in front, high at the back, and its sag.
  marketStripe: 1, // m: about the width of one strip, indigo or linen, of a market stall's raked awning (W2c-46, style 'market').
  boldRim: .15, boldTread: .12, boldSpoke: .042, boldHub: .13, // m: the rim, tread, spoke and hub of a larger cart's wheel (W2c-46, &cartwheel).
  bannerCloth: .6, bannerDrop: .65, bannerRod: .72, // m / height fraction / m: nagare-bata war banner.
  noboriWidth: .18, noboriLift: 3, // height fraction / lean of the normal: the nobori of &clothband (W2c-42), its cloth's width and soft light.
  awningStripeFrom: 8, // m: leave small market stalls and the white canopy at the supply base plain.
  // (W2c-46) The rows of a nobori with the crest of two bars (crest 'hikiryo'): its cloth's height fractions, and the rows drawn
  // dark (the bars).
  noboriCrestRows: Object.freeze([0, .1, .2, .3, .4, .5, .7, .85, 1]), noboriCrestBars: Object.freeze([2, 4]),
  noboriPole: .09, noboriBar: .06, noboriTop: .45, noboriDrop: .78, // m / m / m / height fraction: the nobori's pole radius (at its foot), crossbar radius, how far the pole rises above the cloth, and how much of the pole the cloth covers.
  gateHeight: 3.2, gatePost: .32, gateLeaf: 2.35, gateOpen: 82, // m / m / m / degrees inward: kabuki-mon.
  toriiRatio: 1.15, toriiLean: .06, // ratio / height fraction: shrine gate proportions (plain weathered or vermilion).
  shrineFloor: .7, shrineWall: 1.85, shrineRidge: 1.4, // m: raised village shrine hall.
  ropeHeight: 1.5, // m: sacred-tree shimenawa height above ground.
  campRadius: .5, tripodHeight: 2.0, // m: campfire stone ring radius and tripod apex.
  wheelDiameter: 1.2, bedWidth: 1.1, bedLength: 2.2, shaftLength: 1.8, // m: two-wheeled cargo cart.
  shedEave: 2.2, shedRidge: 1.4, shedPostSpan: 2.5, // m: open-sided shed roof.
  thatchRidge: 1.8, thatchThick: .34, // m: rise and eave thickness of a thatched shed roof (W2c-41; 1.4 and .26 with &shedthatch=0).
  thatchCourseTone: .78, thatchCoursesMax: 8, // ratio / count: the darker courses of a shed roof with `courses` (W2c-46), and the most a shed may ask.
  towerFoot: 3.0, towerHead: 2.4, // m: watchtower footprint at ground and platform.
  colliderPole: .11, // m: default radius for a pole/post circle collider.
});

export const SET_ITEM_TYPES = Object.freeze([
  'banner', 'tent', 'tower', 'lookout', 'bales', 'lumber', 'cart',
  'campfire', 'shed', 'gate', 'torii', 'shrine', 'shimenawa', 'steps',
]);
export const SET_WALL_TYPES = Object.freeze(['palisade', 'bamboo_fence', 'curtain', 'stakes']);

const S = SETS, RAD = Math.PI / 180;
const fail = () => { throw new Error('陣営の作り物の形式・範囲が不正です'); };
const groundFail = () => { throw new Error('陣営の地面の高さが読めません'); };
const num = (v, lo, hi) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) fail(); return v; };
const int = (v, lo, hi) => { if (!Number.isInteger(v)) fail(); return num(v, lo, hi); };
const keysOk = (obj, allowed) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail();
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) fail();
};
const optional = (obj, key, read, fallback) => obj[key] === undefined ? fallback : read(obj[key]);

function setsHash(index, x, z, salt) {
  const mixed = (salt + (Math.imul(Math.round(x * 10), 13) ^ Math.imul(Math.round(z * 10), 29))) | 0;
  return hash((index | 0) + 1, mixed);
}
// Transform local coordinates (-Z front, +X right, +Y up) into scene space (east/up/south).
export function setsWorld(x, z, yawDeg, lx, ly, lz) {
  const yaw = yawDeg * RAD, c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: x + lx * c - lz * s, y: ly, z: z + lx * s + lz * c };
}
// Neat pyramid of rows (bottom to top), each upper row strictly shorter than the row below.
export function setsPyramidRows(count) {
  let n = 1;
  while (n * (n + 1) / 2 < count) n++;
  const rows = [];
  let left = count;
  for (let r = n; r >= 1 && left > 0; r--) { const take = Math.min(r, left); rows.push(take); left -= take; }
  return rows;
}
function pair(v, lo0, hi0, lo1, hi1) {
  if (!Array.isArray(v) || v.length !== 2) fail();
  return [num(v[0], lo0, hi0), num(v[1], lo1, hi1)];
}
function lineOf(value, limit) {
  if (!Array.isArray(value) || value.length < 2 || value.length > limit) fail();
  let length = 0;
  const pts = [];
  for (let i = 0; i < value.length; i++) {
    const p = value[i];
    if (!Array.isArray(p) || p.length !== 2) fail();
    const x = num(p[0], -S.coordinate, S.coordinate), y = num(p[1], -S.coordinate, S.coordinate);
    if (i) { const d = Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]); if (!(d > 0)) fail(); length += d; }
    pts.push([x, y]);
  }
  return { pts, length };
}

const ITEM_EXTRAS = Object.freeze({
  banner: ['height', 'crest'], tent: ['style', 'size'], tower: ['height'], lookout: ['height', 'size'],
  bales: ['count', 'stack', 'width', 'size'], lumber: ['count', 'length'], cart: ['load', 'size'], campfire: [],
  shed: ['size', 'roof', 'wall', 'courses'], gate: ['width'], torii: ['width', 'color'], shrine: ['size'], shimenawa: ['radius'],
});
const WALL_HEIGHTS = Object.freeze({
  palisade: [1.6, 3.2, 2.2], bamboo_fence: [.8, 1.6, 1.1], curtain: [1.4, 2.4, 1.8], stakes: [.9, 1.8, 1.3],
});

// (W2c-41) `size` on a cart or a bale stack: the whole piece built 1 to 1.3 times larger (the design's limit), for camps
// seen from far off. Left off the decoded item at 1.
function readScale(item, base) {
  const size = optional(item, 'size', v => num(v, 1, 1.3), 1);
  if (size !== 1) base.size = size;
}
const scaleOf = item => ((item.type === 'cart' || item.type === 'bales') && typeof item.size === 'number' ? item.size : 1);
function decodeItem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item) || !SET_ITEM_TYPES.includes(item.type)) fail();
  if (item.type === 'steps') {
    keysOk(item, ['type', 'xy_m', 'width']);
    const span = lineOf(item.xy_m, 2);
    if (span.pts.length !== 2 || span.length > S.stepsLength) fail();
    return { type: 'steps', xy_m: span.pts, width: optional(item, 'width', v => num(v, 1, 5), 2) };
  }
  keysOk(item, ['type', 'x', 'y', 'yaw', ...ITEM_EXTRAS[item.type]]);
  const base = {
    type: item.type,
    x: num(item.x, -S.coordinate, S.coordinate),
    y: num(item.y, -S.coordinate, S.coordinate),
    yaw: optional(item, 'yaw', v => num(v, 0, 360), 0),
  };
  if (item.type === 'banner') {
    base.height = optional(item, 'height', v => num(v, 3, 8), 5);
    // (W2c-46) 'hikiryo': two dark bars across the cloth (the Ashikaga's crest). Left off the decoded item when absent.
    if (item.crest !== undefined) base.crest = item.crest === 'hikiryo' ? 'hikiryo' : fail();
  }
  else if (item.type === 'tent') {
    base.style = optional(item, 'style', v => (['ridge', 'awning', 'lean', 'shade', 'market'].includes(v) ? v : fail()), 'ridge');
    base.size = optional(item, 'size', v => pair(v, 3, 12, 2.5, 8), [7, 4.5]);
  } else if (item.type === 'tower') base.height = optional(item, 'height', v => num(v, 4, 10), 6);
  else if (item.type === 'lookout') {
    base.height = optional(item, 'height', v => num(v, .5, 3), 1.2);
    base.size = optional(item, 'size', v => pair(v, 2, 6, 2, 6), [3, 3]);
  } else if (item.type === 'bales') {
    base.count = optional(item, 'count', v => int(v, 1, 80), 12);
    // (W2c-41) 'wall': rows of equal length stacked straight up, so the stack keeps square sides; 'pyramid' (the
    // default) shortens each row by one. The keys stay off the decoded item unless the stack is a wall.
    const stack = optional(item, 'stack', v => (v === 'pyramid' || v === 'wall' ? v : fail()), 'pyramid');
    if (stack === 'wall') { base.stack = stack; base.width = optional(item, 'width', v => int(v, 2, 12), 6); }
    else if (item.width !== undefined) fail();
    readScale(item, base);
  }
  else if (item.type === 'lumber') {
    base.count = optional(item, 'count', v => int(v, 3, 40), 9);
    base.length = optional(item, 'length', v => num(v, 2, 8), 5);
  } else if (item.type === 'cart') {
    base.load = optional(item, 'load', v => (v === 'none' || v === 'bales' ? v : fail()), 'none');
    readScale(item, base);
  }
  else if (item.type === 'shed') {
    base.size = optional(item, 'size', v => pair(v, 4, 16, 2.5, 7), [8, 4]);
    base.roof = optional(item, 'roof', v => (v === 'thatch' || v === 'board' ? v : fail()), 'thatch');
    base.wall = optional(item, 'wall', v => (v === 'none' || v === 'back' ? v : fail()), 'none');
    // (W2c-46) `courses`: a thatched roof laid in this many bands, every second one darker (0 or absent: one plain slope).
    // Left off the decoded item when absent, so a shed without it decodes as it did.
    if (item.courses !== undefined) base.courses = Number.isInteger(item.courses) && item.courses >= 0 && item.courses <= S.thatchCoursesMax ? item.courses : fail();
  } else if (item.type === 'gate') base.width = optional(item, 'width', v => num(v, 2.5, 6), 3.6);
  else if (item.type === 'torii') {
    base.width = optional(item, 'width', v => num(v, 2, 5), 3);
    base.color = optional(item, 'color', v => (v === 'plain' || v === 'vermilion' ? v : fail()), 'plain');
  }
  else if (item.type === 'shrine') base.size = optional(item, 'size', v => pair(v, 3, 8, 3, 8), [4.5, 5]);
  else if (item.type === 'shimenawa') base.radius = optional(item, 'radius', v => num(v, .3, 2), .8);
  return base;
}

export function decodeSets(source) {
  keysOk(source, ['schema', 'items', 'walls']);
  if (source.schema !== 'kz-sets/0.1') fail();
  const rawItems = source.items === undefined ? [] : source.items;
  const rawWalls = source.walls === undefined ? [] : source.walls;
  if (!Array.isArray(rawItems) || !Array.isArray(rawWalls) || rawItems.length > S.items || rawWalls.length > S.walls) fail();
  const items = rawItems.map(decodeItem), walls = [];
  // Whole-file ceilings: per-item maxima alone accept millions of near triangles (400 flights of 150 m steps alone make ~5.6 M).
  let bales = 0, logs = 0, flights = 0;
  for (const it of items) {
    if (it.type === 'steps') flights += Math.hypot(it.xy_m[1][0] - it.xy_m[0][0], it.xy_m[1][1] - it.xy_m[0][1]);
    if (it.type === 'bales') bales += it.count;
    else if (it.type === 'cart' && it.load === 'bales') bales += S.cartBales;
    else if (it.type === 'lumber') logs += it.count;
  }
  if (bales > S.balesTotal || logs > S.logsTotal || flights > S.stepsTotal) fail();
  let length = 0;
  for (const w of rawWalls) {
    keysOk(w, ['type', 'xy_m', 'height']);
    if (!SET_WALL_TYPES.includes(w.type)) fail();
    const span = lineOf(w.xy_m, S.wallPoints);
    length += span.length;
    const [lo, hi, def] = WALL_HEIGHTS[w.type];
    walls.push({ type: w.type, xy_m: span.pts, height: optional(w, 'height', v => num(v, lo, hi), def) });
  }
  if (length > S.wallLength) fail();
  return { schema: source.schema, items, walls };
}

export function setsEnabled(search = '') {
  const q = new URLSearchParams(search);
  return q.get('sets') !== '0' && q.get('layers') !== '0';
}
export function setsPolicy(quality = 'standard', step = 0) {
  const s = Math.max(0, Math.min(3, Number.isFinite(step) ? step : 0));
  const light = quality === 'light', dist = 1 - s * S.adaptDistance;
  return {
    near: (light ? S.nearLight : S.near) * dist,
    far: (light ? S.farLight : S.far) * dist,
  };
}

function emptyPlan() {
  const counts = {};
  for (const t of [...SET_ITEM_TYPES, ...SET_WALL_TYPES]) counts[t] = 0;
  return {
    counts, items: [], wallCount: 0, anchors: [],
    logs: [], bales: [], solids: [], wallParts: [], cloth: [], embers: [], farSolids: [], farWalls: [],
    circles: [], boxes: [],
    work: { placements: 0, heightTests: 0, batches: 0 },
  };
}
function sampleGround(terrain, x, z, out) {
  const h = terrain.heightAt(x, z);
  if (!Number.isFinite(h)) groundFail();
  out.work.heightTests++;
  return h;
}
function makeFrame(x, north, yawDeg, k = 1) {
  const o = { x, y: 0, z: -north, yawDeg };
  return {
    o, k,
    world: (lx, ly, lz) => setsWorld(o.x, o.z, yawDeg, lx * k, o.y + ly * k, lz * k),
    rotY: (extra = 0) => -yawDeg * RAD + extra,
  };
}
// Rows of `width` bales, the last one shorter (a wall stack).
export function setsWallRows(count, width) {
  const rows = [];
  for (let left = count; left > 0; left -= width) rows.push(Math.min(width, left));
  return rows;
}
function baleLayout(count, wallWidth = 0) {
  const ranks = count <= 21 ? 1 : count <= 45 ? 2 : 3;
  const perRank = [];
  let rem = count;
  for (let r = 0; r < ranks; r++) {
    const share = Math.ceil(rem / (ranks - r));
    perRank.push(wallWidth ? setsWallRows(share, wallWidth) : setsPyramidRows(share));
    rem -= share;
  }
  const maxCols = Math.max(...perRank.map(rows => rows[0]));
  const maxRows = Math.max(...perRank.map(rows => rows.length));
  // A wall's rows stand straight on the row below (a full diameter up); a pyramid's rows sit in its grooves.
  const rise = wallWidth ? S.baleDiameter : S.baleRise;
  return { ranks, perRank, w: maxCols * S.balePitch, d: ranks * S.baleRankPitch, maxRows, rise };
}
const baleWallWidth = item => (item.stack === 'wall' ? item.width : 0);
// Exported so the map tool checks the same ground rectangle the game seats an item on.
export function footprintOf(item) {
  // The ground rectangle is centred on the pole, but a nobori's cloth (&clothband) hangs up to 1.45 m to one side of it
  // (a sixth of the height, from the pole's face) and the crossbar a little past that. The map tool does not check that
  // reach: keep a wall or a tent clear of a banner's cloth by hand. (Widening this changes every map's placement checks
  // and where trees stand beside a banner, so it waits for a round that re-reads every overlook.)
  if (item.type === 'banner') return [.6, .2];
  if (item.type === 'campfire') return [1.1, 1.1];
  if (item.type === 'shimenawa') return [item.radius * 2, item.radius * 2];
  if (item.type === 'tent' || item.type === 'lookout' || item.type === 'shed' || item.type === 'shrine') return item.size;
  if (item.type === 'tower') return [S.towerFoot, S.towerFoot];
  if (item.type === 'bales') { const l = baleLayout(item.count, baleWallWidth(item)), k = scaleOf(item); return [l.w * k, l.d * k]; }
  if (item.type === 'lumber') return [setsPyramidRows(item.count)[0] * S.lumberPitch + .2, item.length];
  if (item.type === 'cart') return [1.5 * scaleOf(item), 4.0 * scaleOf(item)];
  if (item.type === 'gate') return [item.width + S.gatePost, 1.0];
  if (item.type === 'torii') return [item.width, .6];
  return [1, 1];
}
function seatItem(fr, item, terrain, out) {
  const centre = sampleGround(terrain, fr.o.x, fr.o.z, out);
  if (item.type === 'shimenawa' || item.type === 'banner' || item.type === 'campfire') {
    return { deck: centre, skirt: 0, lo: centre, hi: centre };
  }
  const fp = footprintOf(item), span = Math.max(fp[0], fp[1]);
  if (span <= S.seatSpan) return { deck: centre, skirt: 0, lo: centre, hi: centre };
  // The corners are local metres: fr.world scales them by the piece's size (the footprint is already in scaled metres).
  const hx = fp[0] / 2 / fr.k, hz = fp[1] / 2 / fr.k;
  const corners = item.type === 'cart'
    ? [[-.66, .15], [.66, .15], [-.38, -2.9], [.38, -2.9]]
    : [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]];
  let lo = centre, hi = centre;
  for (const [lx, lz] of corners) {
    const p = fr.world(lx, 0, lz);
    const h = sampleGround(terrain, p.x, p.z, out);
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  const skirt = Math.min(S.skirtMax, hi - lo);
  // Deck sits at uphill height (capped at skirtMax above lowest corner) so legs/skirts reach lo without floating or sinking.
  return { deck: lo + skirt, skirt, lo, hi };
}

function pushPart(ctx, bucket, rec) {
  const k = ctx.fr?.k ?? 1; // steps have no frame
  if (k !== 1) {
    for (const f of ['w', 'h', 'd', 'r0', 'r1', 'r']) if (rec[f] !== undefined) rec[f] *= k;
    if (rec.op === 'wheel') rec.s = k;
  }
  rec.type = ctx.type; rec.tint = rec.tint ?? ctx.tint;
  rec.cx = ctx.cx; rec.cy = ctx.cy; rec.cz = ctx.cz;
  ctx.out[bucket].push(rec);
}
function addBox(ctx, lx, ly, lz, w, h, d, role, bucket = 'solids', extraYaw = 0, tone = 1) {
  const p = ctx.fr.world(lx, ly, lz);
  pushPart(ctx, bucket, { op: 'box', x: p.x, y: p.y, z: p.z, w, h, d, rotY: ctx.fr.rotY(extraYaw), role, tint: ctx.tint * tone });
}
function addPole(ctx, ax, ay, az, bx, by, bz, r0, r1, role, bucket = 'solids', sides = 5, capTop = false, capBot = false, tone = 1) {
  const a = ctx.fr.world(ax, ay, az), b = ctx.fr.world(bx, by, bz);
  pushPart(ctx, bucket, { op: 'pole', ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, r0, r1, sides, capTop, capBot, role, tint: ctx.tint * tone });
}
function addQuad(ctx, pts, role, bucket = 'solids', wind = null, tone = 1) {
  const wp = pts.map((p, i) => ({ ...ctx.fr.world(p[0], p[1], p[2]), w: wind ? wind[i] : null }));
  pushPart(ctx, bucket, { op: 'quad', pts: wp, role, tint: ctx.tint * tone });
}
function addTri(ctx, a, b, c, role, bucket = 'solids', wind = null, tone = 1) {
  const wp = [a, b, c].map((p, i) => ({ ...ctx.fr.world(p[0], p[1], p[2]), w: wind ? wind[i] : null }));
  pushPart(ctx, bucket, { op: 'tri', pts: wp, role, tint: ctx.tint * tone });
}
function groundLocal(ctx, lx, lz) {
  const p = ctx.fr.world(lx, 0, lz);
  return (sampleGround(ctx.terrain, p.x, p.z, ctx.out) - ctx.fr.o.y) / ctx.fr.k;
}
function clampedDrop(ctx, lx, lz) {
  const gl = groundLocal(ctx, lx, lz);
  return Math.max(-S.skirtMax, Math.min(0, gl));
}
function addLeg(ctx, lx, lz, top, r, role = 'woodDark', collide = true, sides = 5) {
  const drop = clampedDrop(ctx, lx, lz);
  const foot = Math.min(drop - S.embed, top - .15);
  addPole(ctx, lx, foot, lz, lx, top, lz, r, r * .94, role, 'solids', sides, true);
  if (collide) {
    const p = ctx.fr.world(lx, 0, lz);
    ctx.out.circles.push({ x: p.x, z: p.z, r: Math.max(S.colliderPole, r + .02), height: Math.max(1, top + .2) });
  }
}
function addBoxCollider(ctx, lx, lz, w, d, height, extraYaw = 0) {
  const p = ctx.fr.world(lx, 0, lz);
  ctx.out.boxes.push({ x: p.x, z: p.z, w, d, rotY: ctx.fr.rotY(extraYaw), height });
}
function addClothGrid(ctx, grid, role = 'cloth', tone = 1) {
  // grid[row][col] = [lx, ly, lz, [amp, flutter, phase, mode]]
  for (let j = 1; j < grid.length; j++) for (let i = 1; i < grid[0].length; i++) {
    const a = grid[j - 1][i - 1], b = grid[j - 1][i], c = grid[j][i], d = grid[j][i - 1];
    addQuad(ctx, [a, d, c, b], role, 'cloth', [a[3], d[3], c[3], b[3]], tone);
  }
}
function addBale(ctx, lx, ly, lz, rotX = 0, rotZ = 0) {
  const p = ctx.fr.world(lx, ly, lz);
  ctx.out.bales.push({
    type: ctx.type, x: p.x, y: p.y, z: p.z, rotY: ctx.fr.rotY(), rotX, rotZ, ...(ctx.fr.k !== 1 ? { s: ctx.fr.k } : {}),
    tint: ctx.tint, cx: ctx.cx, cy: ctx.cy, cz: ctx.cz,
  });
}
function addShide(ctx, x, topY, z, phaseBase, facingAngle = 0) {
  // Three-segment white zigzag paper strip hanging downward from (x, topY, z).
  const c = Math.cos(facingAngle), s = Math.sin(facingAngle);
  const pt = (u, dy) => [x + u * c, topY + dy, z + u * s];
  const w0 = [0, 0, phaseBase, 1], w1 = [.04, .015, phaseBase + 1.1, 1], w2 = [.09, .03, phaseBase + 2.2, 1], w3 = [.15, .045, phaseBase + 3.4, 1];
  addQuad(ctx, [pt(.028, 0), pt(-.028, 0), pt(-.045, -.11), pt(.011, -.11)], 'paper', 'cloth', [w0, w0, w1, w1]);
  addQuad(ctx, [pt(.011, -.11), pt(-.045, -.11), pt(-.005, -.23), pt(.051, -.23)], 'paper', 'cloth', [w1, w1, w2, w2]);
  addQuad(ctx, [pt(.051, -.23), pt(-.005, -.23), pt(-.042, -.35), pt(.014, -.35)], 'paper', 'cloth', [w2, w2, w3, w3]);
}

// ---- Item builders ----

function buildBanner(ctx) {
  const h = ctx.item.height, drop = h * S.bannerDrop;
  if (ctx.look.cloth) {
    buildNobori(ctx, h);
    return;
  }
  addPole(ctx, 0, -S.embed * 2, 0, 0, h + .08, 0, .034, .022, 'woodDark', 'solids', 5, true);
  addPole(ctx, -S.bannerRod / 2, h - .04, -.04, S.bannerRod / 2, h - .04, -.04, .018, .018, 'wood', 'solids', 4, true, true);
  const rows = 6, cols = 2, hw = S.bannerCloth / 2, z = -.046, grid = [];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows, y = h - .05 - drop * t;
    const wind = [t === 0 ? 0 : .38 * t * t, .065 * t, t * 4.5, 1];
    const line = [];
    for (let i = 0; i <= cols; i++) line.push([-hw + S.bannerCloth * i / cols, y, z, wind]);
    grid.push(line);
  }
  addClothGrid(ctx, grid, 'cloth');
  const p = ctx.fr.world(0, 0, 0);
  ctx.out.circles.push({ x: p.x, z: p.z, r: .10, height: h });
  addBox(ctx, 0, h * .5, 0, .08, h, .08, 'woodDark', 'farSolids');
  addQuad(ctx, [[hw, h - .05 - drop, z], [-hw, h - .05 - drop, z], [-hw, h - .05, z], [hw, h - .05, z]], 'cloth', 'farSolids');
}

// (W2c-42, &clothband) A nobori: the cloth hangs beside the pole, from a crossbar at the head and tied along the pole, and
// is a sixth of the height wide (1.35 m on a 7.5 m pole). From the overlooks, main's cloth, 0.6 m wide and hung centred on
// its pole, was a strip of 5 or 6 pixels that the pole split into two pale threads; W2c-41's dark band at its head and
// stouter pole read as a bare post. And where the sun stands beside the cloth or behind it, the side the overlook sees lay
// in the cloth's own shadow and took only the blue sky light, and the cloth read as a pale blue board one sees through:
// that side now takes some of the sun, as thin cloth does (`lift`, SETS_CLOTH_LIGHT in kamakura-sets-view.js).
// (W2c-42, second pass) The pole and the crossbar are what the overlooks must see, too: at 100 m a pixel is 10 cm or more
// (19 cm at 200 m), and the first nobori's pole (9 cm) and bar (4 cm, a pale wood) were under a pixel, so three maps' evaluators
// saw the cloth hang in the air with no pole ("浮いて見える", "半透明の板"). The pole is now 18 cm across at its foot, dark, and
// rises above the cloth; the crossbar is 12 cm, dark, and overhangs both sides; and the cloth hangs lower (`noboriDrop`), so
// that less of the pole, which the far overlooks still cannot see, stands bare under it. The cloth begins at the pole's face.
function buildNobori(ctx, h) {
  const w = Math.max(S.bannerCloth, h * S.noboriWidth), x0 = S.noboriPole + .01, top = h - .06, drop = h * S.noboriDrop;
  addPole(ctx, 0, -S.embed * 2, 0, 0, h + S.noboriTop, 0, S.noboriPole, S.noboriPole * .7, 'woodDark', 'solids', 5, true);
  addPole(ctx, -.14, h - .04, 0, x0 + w + .1, h - .04, 0, S.noboriBar, S.noboriBar, 'woodDark', 'solids', 4, true, true);
  // (W2c-46, &bannercrest) With the crest the cloth's rows end at the bars' edges, and the bars' rows are dark: a white
  // cloth 1 m wide seen face on from fuchu's overlook read as a white board crossing the palisade and the gate.
  const crest = ctx.look.crest && ctx.item.crest === 'hikiryo';
  const ts = crest ? S.noboriCrestRows : [0, 1, 2, 3, 4, 5, 6].map(j => j / 6);
  const cols = 3, grid = [];
  for (const t of ts) {
    const line = [];
    for (let i = 0; i <= cols; i++) {
      // Held at the head and along the pole: the free corner, low and away from the pole, moves most.
      const s = i / cols, a = t * s;
      line.push([x0 + w * s, top - drop * t, 0, [a > 0 ? .3 * a : 0, .05 * a, (t + s) * 3, 1]]);
    }
    grid.push(line);
  }
  const first = ctx.out.cloth.length;
  if (crest) for (let j = 1; j < grid.length; j++) addClothGrid(ctx, [grid[j - 1], grid[j]], S.noboriCrestBars.includes(j) ? 'clothBand' : 'cloth');
  else addClothGrid(ctx, grid, 'cloth');
  for (let i = first; i < ctx.out.cloth.length; i++) ctx.out.cloth[i].lift = S.noboriLift;
  const p = ctx.fr.world(0, 0, 0);
  ctx.out.circles.push({ x: p.x, z: p.z, r: .10, height: h });
  addBox(ctx, 0, (h + S.noboriTop) * .5, 0, .14, h + S.noboriTop, .14, 'woodDark', 'farSolids');
  addQuad(ctx, [[x0 + w, top - drop, 0], [x0, top - drop, 0], [x0, top, 0], [x0 + w, top, 0]], 'cloth', 'farSolids');
}

function buildTent(ctx) {
  const [w, d] = ctx.item.size, hw = w / 2, hd = d / 2, style = ctx.item.style;
  if (style === 'ridge') {
    const H = S.ridgeHeight;
    addLeg(ctx, 0, -hd, H + .06, .055, 'woodDark', true);
    addLeg(ctx, 0, hd, H + .06, .055, 'woodDark', true);
    addPole(ctx, 0, H, -hd - .14, 0, H, hd + .14, .042, .042, 'woodDark', 'solids', 5, true, true);
    const cols = 5, rows = 3;
    for (const side of [-1, 1]) {
      const grid = [];
      for (let j = 0; j <= rows; j++) {
        const v = j / rows, x = side * hw * v, line = [];
        for (let i = 0; i <= cols; i++) {
          const u = i / cols, z = -hd + d * u;
          const sag = Math.sin(Math.PI * v) * S.clothSag * (i > 0 && i < cols ? 1 : .35);
          const gy = clampedDrop(ctx, x, z) - .04;
          const y = j === rows ? gy : H * (1 - v) + gy * v - sag;
          const edgeAmp = (j > 0 && j < rows) ? (i === 0 ? .09 : .045) : 0;
          line.push([x, y, z, [edgeAmp, edgeAmp * .4, u * 3 + v * 2, 0]]);
        }
        grid.push(line);
      }
      // Keep outward-up normals on both left and right slopes.
      for (let j = 1; j <= rows; j++) for (let i = 1; i <= cols; i++) {
        const a = grid[j - 1][i - 1], b = grid[j - 1][i], c = grid[j][i], e = grid[j][i - 1];
        const pts = side > 0 ? [e, a, b, c] : [c, b, a, e];
        addQuad(ctx, pts, 'cloth', 'cloth', pts.map(q => q[3]), j === rows ? .95 : 1);
      }
    }
    // Closed back gable (+Z) extending down to local ground.
    const gBL = clampedDrop(ctx, -hw, hd) - .04, gBR = clampedDrop(ctx, hw, hd) - .04;
    addTri(ctx, [-hw, gBL, hd - .01], [hw, gBR, hd - .01], [0, H, hd - .01], 'clothShade', 'cloth');
    // Open front gable (-Z): flaps tied neatly back on left and right sides.
    for (const side of [-1, 1]) {
      const gF = clampedDrop(ctx, side * hw, -hd) - .04;
      const topIn = [side * .12, H * .88, -hd + .02];
      const topOut = [side * hw * .48, H * .50, -hd + .02];
      const tieOut = [side * hw * .94, gF + .28, -hd + .02];
      const tieIn = [side * hw * .68, gF + .12, -hd + .08];
      const pts = side > 0 ? [tieIn, tieOut, topOut, topIn] : [topIn, topOut, tieOut, tieIn];
      const wArr = side > 0
        ? [[.08, .03, 1.5, 1], [.04, .02, 1.2, 1], [0, 0, 0, 1], [0, 0, 0, 1]]
        : [[0, 0, 0, 1], [0, 0, 0, 1], [.04, .02, 1.2, 1], [.08, .03, 1.5, 1]];
      addQuad(ctx, pts, 'clothShade', 'cloth', wArr);
      // Two guy ropes and pegs per long side, seated at local ground.
      for (const rz of [-hd * .45, hd * .45]) {
        const px = side * (hw + .65), pg = clampedDrop(ctx, px, rz);
        addPole(ctx, side * hw * .68, H * .34, rz, px, pg + .06, rz, .011, .011, 'rope', 'solids', 4);
        addPole(ctx, px, pg - .08, rz, px + side * .06, pg + .18, rz, .026, .02, 'woodDark', 'solids', 4, true);
      }
    }
    // Front and back ridge guy ropes + pegs.
    for (const sz of [-1, 1]) {
      const pz = sz * (hd + .85), pg = clampedDrop(ctx, 0, pz);
      addPole(ctx, 0, H, sz * hd, 0, pg + .06, pz, .012, .012, 'rope', 'solids', 4);
      addPole(ctx, 0, pg - .08, pz, 0, pg + .18, pz + sz * .05, .026, .02, 'woodDark', 'solids', 4, true);
    }
    // Colliders: thin walls along closed long sides & back, front mouth left passable.
    const sideThick = Math.min(.42, hw * .28);
    addBoxCollider(ctx, -hw + sideThick / 2, 0, sideThick, d, 1.4);
    addBoxCollider(ctx, hw - sideThick / 2, 0, sideThick, d, 1.4);
    addBoxCollider(ctx, 0, hd - .14, w, .28, 1.8);
    // Clean triangular prism far shape (no twisted quads).
    addQuad(ctx, [[hw, 0, -hd], [0, H, -hd], [0, H, hd], [hw, 0, hd]], 'cloth', 'farSolids');
    addQuad(ctx, [[-hw, 0, hd], [0, H, hd], [0, H, -hd], [-hw, 0, -hd]], 'cloth', 'farSolids');
    addTri(ctx, [-hw, 0, hd], [hw, 0, hd], [0, H, hd], 'clothShade', 'farSolids');
    addTri(ctx, [hw, 0, -hd], [-hw, 0, -hd], [0, H, -hd], 'clothShade', 'farSolids');
    return;
  }
  // (W2c-46) 'shade': a sun shade of plain linen raked toward the front, low at the front edge and high at the back, so
  // that a viewer before it sees the whole top of the cloth over the poles. A flat awning seen from 160 m and 11 degrees
  // above showed as a strip 8 pixels high. With &campshade=0 a shade is built as the awning it replaced.
  // (W2c-46) 'market': a market stall's awning, raked like the shade, in strips of indigo and linen about a metre wide. From
  // fuchu's overlook the town's flat stalls, 4 by 3 m and 120 m off, were pale slips of 6 to 8 pixels over the pale road, and
  // one critic of two could not tell a cloth market there. With &marketshade=0 a market awning is built as the flat awning.
  if (style === 'awning' || style === 'shade' || style === 'market') {
    const market = style === 'market' && ctx.look.market;
    const shade = (style === 'shade' && ctx.look.shade) || market;
    const yFront = shade ? S.shadeFront : S.awningHigh, yBack = shade ? S.shadeBack : S.awningLow;
    const mid = w > 5.8;
    const xs = mid ? [-hw, 0, hw] : [-hw, hw];
    const hAt = z => yFront + (yBack - yFront) * ((z + hd) / d);
    for (const lx of xs) for (const lz of [-hd, hd]) addLeg(ctx, lx, lz, hAt(lz), .05, 'woodDark', true);
    addPole(ctx, -hw, yFront, -hd, hw, yFront, -hd, .036, .036, 'wood', 'solids', 4);
    addPole(ctx, -hw, yBack, hd, hw, yBack, hd, .036, .036, 'wood', 'solids', 4);
    addPole(ctx, -hw, yFront, -hd, -hw, yBack, hd, .034, .034, 'wood', 'solids', 4);
    addPole(ctx, hw, yFront, -hd, hw, yBack, hd, .034, .034, 'wood', 'solids', 4);
    // Paired indigo and linen strips, about 1.5 m each, distinguish camp canopies from banners in the overlook.
    const striped = market || (!shade && ctx.look.cloth && ctx.look.awningStripes && w >= S.awningStripeFrom);
    // A shade's panels are sewn widths of linen, every other one a shade darker: seams that read as cloth, not boards.
    const cols = market ? 2 * Math.max(1, Math.round(w / (2 * S.marketStripe))) : striped || shade ? 2 * Math.round(w / 3) : 4, rows = 3, grid = [];
    const panel = i => (striped && i % 2 === 0 ? 'clothDye' : shade && i % 2 === 0 ? 'clothShade' : 'cloth');
    const sagDepth = shade ? S.shadeSag : S.clothSag;
    for (let j = 0; j <= rows; j++) {
      const v = j / rows, z = -hd + d * v, line = [];
      for (let i = 0; i <= cols; i++) {
        const u = i / cols, x = -hw + w * u;
        // Pin the entire seam to the valance. Its upper edge has no wind displacement.
        const pinned = (j === 0 || j === rows) && (striped || shade || i === 0 || i === cols || (mid && i === cols / 2));
        const sag = Math.sin(Math.PI * u) * Math.sin(Math.PI * v) * sagDepth;
        const amp = pinned ? 0 : (i === 0 || i === cols || j === 0 || j === rows) ? .06 : .045;
        line.push([x, hAt(z) - sag, z, [amp, amp * .4, u * 3 + v * 2, 0]]);
      }
      grid.push(line);
    }
    for (let j = 1; j <= rows; j++) for (let i = 1; i <= cols; i++) {
      const a = grid[j - 1][i - 1], b = grid[j - 1][i], c = grid[j][i], e = grid[j][i - 1];
      addQuad(ctx, [e, c, b, a], panel(i), 'cloth', [e[3], c[3], b[3], a[3]]);
    }
    // Short fluttering eave valance along front and back edges.
    for (const [lz, y0, flip] of [[-hd, yFront, false], [hd, yBack, true]]) {
      const topL = [-hw, y0, lz], topR = [hw, y0, lz], botL = [-hw, y0 - .22, lz], botR = [hw, y0 - .22, lz];
      const wTop = [0, 0, 0, 1], wBot = [.10, .035, 1.8, 1];
      const pts = flip ? [botL, botR, topR, topL] : [botR, botL, topL, topR];
      // (W2c-41) A dark valance unless &clothband=0: the pale canopy alone read as a see-through sheet from afar.
      addQuad(ctx, pts, ctx.look.cloth ? 'clothBand' : 'clothShade', 'cloth', [wBot, wBot, wTop, wTop]);
    }
    // Keep the same stripe boundaries across the LOD switch, without the sag or wind grid.
    const farCols = striped ? cols : 1;
    for (let i = 1; i <= farCols; i++) {
      const a = -hw + w * ((i - 1) / farCols), b = -hw + w * (i / farCols);
      addQuad(ctx, [[a, yBack, hd], [b, yBack, hd], [b, yFront, -hd], [a, yFront, -hd]], panel(i), 'farSolids');
    }
    for (const lx of [-hw, hw]) for (const lz of [-hd, hd]) addBox(ctx, lx, hAt(lz) * .5, lz, .12, hAt(lz), .12, 'woodDark', 'farSolids');
    return;
  }
  // style === 'lean': high front edge on poles, low back edge pegged to ground.
  const xs = w > 5.8 ? [-hw, 0, hw] : [-hw, hw];
  for (const lx of xs) addLeg(ctx, lx, -hd, S.leanHeight, .05, 'woodDark', true);
  addPole(ctx, -hw - .08, S.leanHeight, -hd, hw + .08, S.leanHeight, -hd, .038, .038, 'wood', 'solids', 4, true, true);
  const cols = 4, rows = 3, grid = [];
  for (let j = 0; j <= rows; j++) {
    const v = j / rows, z = -hd + d * v, line = [];
    for (let i = 0; i <= cols; i++) {
      const u = i / cols, x = -hw + w * u;
      const gy = clampedDrop(ctx, x, z) - .04;
      const sag = Math.sin(Math.PI * v) * S.clothSag * (i > 0 && i < cols ? .9 : .4);
      const y = j === rows ? gy : S.leanHeight * (1 - v) + gy * v - sag;
      const amp = (j > 0 && j < rows) ? (i === 0 || i === cols ? .08 : .045) : 0;
      line.push([x, y, z, [amp, amp * .4, u * 3 + v * 2, 0]]);
    }
    grid.push(line);
  }
  for (let j = 1; j <= rows; j++) for (let i = 1; i <= cols; i++) {
    const a = grid[j - 1][i - 1], b = grid[j - 1][i], c = grid[j][i], e = grid[j][i - 1];
    addQuad(ctx, [e, c, b, a], 'cloth', 'cloth', [e[3], c[3], b[3], a[3]]);
  }
  for (const lx of [-hw, hw]) {
    const pgBack = clampedDrop(ctx, lx, hd + .12);
    addPole(ctx, lx, pgBack - .08, hd + .12, lx, pgBack + .16, hd + .18, .025, .02, 'woodDark', 'solids', 4, true);
    const pgFront = clampedDrop(ctx, lx, -hd - .75);
    addPole(ctx, lx, S.leanHeight, -hd, lx, pgFront + .06, -hd - .75, .011, .011, 'rope', 'solids', 4);
    addPole(ctx, lx, pgFront - .08, -hd - .75, lx, pgFront + .16, -hd - .80, .025, .02, 'woodDark', 'solids', 4, true);
  }
  addBoxCollider(ctx, 0, hd - .18, w, .36, .9);
  addQuad(ctx, [[-hw, 0, hd], [hw, 0, hd], [hw, S.leanHeight, -hd], [-hw, S.leanHeight, -hd]], 'cloth', 'farSolids');
  for (const lx of [-hw, hw]) addBox(ctx, lx, S.leanHeight * .5, -hd, .12, S.leanHeight, .12, 'woodDark', 'farSolids');
}

function buildTower(ctx) {
  const H = ctx.item.height, foot = S.towerFoot / 2, head = S.towerHead / 2;
  const lerpXY = t => foot + (head - foot) * t;
  // Four slightly splayed log legs extending below deck to local ground on slopes.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const drop = clampedDrop(ctx, sx * foot, sz * foot) - S.embed;
    const tBot = drop / H;
    const bx = sx * lerpXY(tBot), bz = sz * lerpXY(tBot);
    addPole(ctx, bx, drop, bz, sx * head, H, sz * head, .10, .085, 'woodDark', 'solids', 6, true);
    const p = ctx.fr.world(sx * foot, 0, sz * foot);
    ctx.out.circles.push({ x: p.x, z: p.z, r: .15, height: H });
  }
  // Horizontal girts & X cross-braces on all 4 sides (1 or 2 tiers by height).
  const tiers = H > 5.5 ? 2 : 1;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let tier = 0; tier < tiers; tier++) {
    const t0 = .10 + tier * (.84 / tiers), t1 = .10 + (tier + 1) * (.84 / tiers);
    const y0 = H * t0, y1 = H * t1, s0 = lerpXY(t0), s1 = lerpXY(t1);
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4];
      const nx = -(b[1] - a[1]) * .012, nz = (b[0] - a[0]) * .012; // tiny offset prevents X-brace z-fighting
      addPole(ctx, a[0] * s0, y0, a[1] * s0, b[0] * s0, y0, b[1] * s0, .048, .048, 'wood', 'solids', 4);
      addPole(ctx, a[0] * s0 + nx, y0, a[1] * s0 + nz, b[0] * s1 + nx, y1, b[1] * s1 + nz, .042, .042, 'wood', 'solids', 4);
      addPole(ctx, b[0] * s0 - nx, y0, b[1] * s0 - nz, a[0] * s1 - nx, y1, a[1] * s1 - nz, .042, .042, 'wood', 'solids', 4);
    }
  }
  // Plank platform with under-joists (closed bottom) and waist-high rail on all 4 sides (ladder gap at front).
  const platW = S.towerHead + .18;
  for (const lz of [-head, 0, head]) addBox(ctx, 0, H - .07, lz, platW, .10, .10, 'woodDark');
  for (let i = 0; i < 5; i++) {
    const lz = -platW / 2 + platW * (i + .5) / 5;
    addBox(ctx, 0, H + .04, lz, platW, .08, platW / 5 - .015, 'woodPale', 'solids', 0, .94 + (i % 2) * .08);
  }
  // Four roof support posts rising from platform corners, serving also as rail posts.
  const roofEave = H + 2.0, roofPeak = H + 2.95, rPost = head - .04;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addPole(ctx, sx * rPost, H + .06, sz * rPost, sx * rPost, roofEave + .05, sz * rPost, .068, .062, 'woodDark', 'solids', 5);
  }
  // Waist-high rails (two rails per side; front side leaves a 0.78m entry gap for the ladder).
  for (const ry of [H + .48, H + .94]) {
    addPole(ctx, -rPost, ry, rPost, rPost, ry, rPost, .035, .035, 'wood', 'solids', 4);
    addPole(ctx, -rPost, ry, -rPost, -rPost, ry, rPost, .035, .035, 'wood', 'solids', 4);
    addPole(ctx, rPost, ry, -rPost, rPost, ry, rPost, .035, .035, 'wood', 'solids', 4);
    addPole(ctx, -rPost, ry, -rPost, -.39, ry, -rPost, .035, .035, 'wood', 'solids', 4);
    addPole(ctx, .39, ry, -rPost, rPost, ry, -rPost, .035, .035, 'wood', 'solids', 4);
  }
  for (const rx of [-.39, .39]) addPole(ctx, rx, H + .06, -rPost, rx, H + .98, -rPost, .036, .036, 'woodDark', 'solids', 4, true);
  // Eaves tie beams beneath the thatched hip roof.
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    addPole(ctx, a[0] * rPost, roofEave - .04, a[1] * rPost, b[0] * rPost, roofEave - .04, b[1] * rPost, .052, .052, 'wood', 'solids', 4);
  }
  // Small thatched hip roof with thick fascia and closed dark soffit underside.
  const eave = head + .48, fascia = .20, ridgeHalf = .26;
  const eY = roofEave, bY = roofEave - fascia;
  // Four clean hip roof faces (front & back trapezoids, left & right triangles) with outward-up normals.
  addQuad(ctx, [[-eave, eY, -eave], [-ridgeHalf, roofPeak, 0], [ridgeHalf, roofPeak, 0], [eave, eY, -eave]], 'thatch');
  addQuad(ctx, [[eave, eY, eave], [ridgeHalf, roofPeak, 0], [-ridgeHalf, roofPeak, 0], [-eave, eY, eave]], 'thatch');
  addTri(ctx, [eave, eY, -eave], [ridgeHalf, roofPeak, 0], [eave, eY, eave], 'thatch', 'solids', null, .95);
  addTri(ctx, [-eave, eY, eave], [-ridgeHalf, roofPeak, 0], [-eave, eY, -eave], 'thatch', 'solids', null, .95);
  addPole(ctx, -ridgeHalf - .06, roofPeak + .03, 0, ridgeHalf + .06, roofPeak + .03, 0, .09, .09, 'thatchDark', 'solids', 5, true, true);
  // Thick eave fascia on all 4 sides + closed soffit underside.
  addQuad(ctx, [[eave, bY, -eave], [-eave, bY, -eave], [-eave, eY, -eave], [eave, eY, -eave]], 'thatchDark');
  addQuad(ctx, [[-eave, bY, eave], [eave, bY, eave], [eave, eY, eave], [-eave, eY, eave]], 'thatchDark');
  addQuad(ctx, [[eave, bY, eave], [eave, bY, -eave], [eave, eY, -eave], [eave, eY, eave]], 'thatchDark');
  addQuad(ctx, [[-eave, bY, -eave], [-eave, bY, eave], [-eave, eY, eave], [-eave, eY, -eave]], 'thatchDark');
  addQuad(ctx, [[-eave, bY, -eave], [eave, bY, -eave], [eave, bY, eave], [-eave, bY, eave]], 'thatchDark');
  // Front ladder (-Z) leaning from ground to platform edge with evenly spaced rungs along the rail line.
  const ladBotZ = -(foot + .36), ladTopZ = -(head + .06), ladBotY = clampedDrop(ctx, 0, ladBotZ) - S.embed;
  const ladTopY = H + .16, railX = .22;
  for (const sx of [-1, 1]) addPole(ctx, sx * railX, ladBotY, ladBotZ, sx * railX, ladTopY, ladTopZ, .032, .032, 'woodDark', 'solids', 4, true);
  const rungCount = Math.max(4, Math.floor((H - .25) / .36));
  for (let i = 1; i <= rungCount; i++) {
    const t = i / (rungCount + .6);
    const ry = ladBotY + (ladTopY - ladBotY) * t, rz = ladBotZ + (ladTopZ - ladBotZ) * t;
    addPole(ctx, -railX, ry, rz, railX, ry, rz, .022, .022, 'woodPale', 'solids', 4);
  }
  // Far watchtower: tapered 4-sided shaft + 4-triangle pyramidal thatch roof.
  const fS = foot * .78, hS = head * .88;
  addQuad(ctx, [[fS, 0, -fS], [-fS, 0, -fS], [-hS, H, -hS], [hS, H, -hS]], 'woodDark', 'farSolids');
  addQuad(ctx, [[-fS, 0, fS], [fS, 0, fS], [hS, H, hS], [-hS, H, hS]], 'woodDark', 'farSolids');
  addQuad(ctx, [[fS, 0, fS], [fS, 0, -fS], [hS, H, -hS], [hS, H, hS]], 'wood', 'farSolids');
  addQuad(ctx, [[-fS, 0, -fS], [-fS, 0, fS], [-hS, H, hS], [-hS, H, -hS]], 'wood', 'farSolids');
  addTri(ctx, [-eave, eY, -eave], [0, roofPeak, 0], [eave, eY, -eave], 'thatch', 'farSolids');
  addTri(ctx, [eave, eY, eave], [0, roofPeak, 0], [-eave, eY, eave], 'thatch', 'farSolids');
  addTri(ctx, [eave, eY, -eave], [0, roofPeak, 0], [eave, eY, eave], 'thatch', 'farSolids');
  addTri(ctx, [-eave, eY, eave], [0, roofPeak, 0], [-eave, eY, -eave], 'thatch', 'farSolids');
}

function buildLookout(ctx) {
  const [w, d] = ctx.item.size, h = ctx.item.height, hw = w / 2, hd = d / 2;
  const px = w > 3.8 ? [-hw + .1, 0, hw - .1] : [-hw + .1, hw - .1];
  const pz = d > 3.8 ? [-hd + .1, 0, hd - .1] : [-hd + .1, hd - .1];
  for (const lx of px) for (const lz of pz) {
    if (lx === 0 && lz === 0) continue;
    const isBackOrSide = lz > 0 || Math.abs(lx) > hw - .2;
    addLeg(ctx, lx, lz, isBackOrSide ? h + .92 : h, .07, 'woodDark', false);
  }
  // Under-deck frame beams and plank platform.
  addBox(ctx, 0, h - .08, -hd + .1, w - .1, .09, .09, 'woodDark');
  addBox(ctx, 0, h - .08, hd - .1, w - .1, .09, .09, 'woodDark');
  addBox(ctx, -hw + .1, h - .08, 0, .09, .09, d - .1, 'woodDark');
  addBox(ctx, hw - .1, h - .08, 0, .09, .09, d - .1, 'woodDark');
  const planks = Math.max(4, Math.round(d / .42));
  for (let i = 0; i < planks; i++) {
    const lz = -hd + d * (i + .5) / planks;
    addBox(ctx, 0, h + .03, lz, w, .07, d / planks - .014, 'woodPale', 'solids', 0, .93 + (i % 3) * .045);
  }
  // Waist-high rails on three sides (back +Z, left -X, right +X); front -Z open.
  for (const ry of [h + .46, h + .88]) {
    addPole(ctx, -hw + .1, ry, hd - .1, hw - .1, ry, hd - .1, .036, .036, 'wood', 'solids', 4);
    addPole(ctx, -hw + .1, ry, -hd + .1, -hw + .1, ry, hd - .1, .036, .036, 'wood', 'solids', 4);
    addPole(ctx, hw - .1, ry, -hd + .1, hw - .1, ry, hd - .1, .036, .036, 'wood', 'solids', 4);
  }
  // Front steps or short ladder on -Z reaching local ground.
  const frontG = clampedDrop(ctx, 0, -(hd + .6));
  const rise = h - frontG;
  if (h <= 1.5) {
    const n = Math.max(2, Math.round(rise / .26)), stepW = Math.min(1.2, w * .45), run = Math.max(.45, n * .26);
    for (const sx of [-stepW / 2, stepW / 2]) addPole(ctx, sx, frontG - .06, -(hd + run), sx, h, -hd, .042, .042, 'woodDark', 'solids', 4);
    for (let i = 1; i <= n; i++) {
      const t = i / (n + .3), sy = frontG + rise * t, sz = -(hd + run * (1 - t));
      addBox(ctx, 0, sy, sz, stepW, .06, .24, 'woodPale');
    }
  } else {
    const ladZ0 = -(hd + .48), ladZ1 = -(hd + .04), rx = .22;
    for (const sx of [-rx, rx]) addPole(ctx, sx, frontG - S.embed, ladZ0, sx, h + .1, ladZ1, .03, .03, 'woodDark', 'solids', 4, true);
    const n = Math.max(3, Math.round(rise / .32));
    for (let i = 1; i <= n; i++) {
      const t = i / (n + .5);
      addPole(ctx, -rx, frontG + rise * t, ladZ0 + (ladZ1 - ladZ0) * t, rx, frontG + rise * t, ladZ0 + (ladZ1 - ladZ0) * t, .02, .02, 'woodPale', 'solids', 4);
    }
  }
  addBoxCollider(ctx, 0, 0, w, d, h + .9);
  addBox(ctx, 0, h * .5, 0, w, h, d, 'wood', 'farSolids');
  addBox(ctx, 0, h + .45, hd - .05, w, .9, .12, 'woodDark', 'farSolids');
}

function buildBales(ctx) {
  const wallW = baleWallWidth(ctx.item), layout = baleLayout(ctx.item.count, wallW);
  const { ranks, perRank, w, d, maxRows, rise } = layout;
  // On a gentle slope, a low timber dunnage skirt seats the stack level without floating.
  if (ctx.skirt >= .04) {
    const skirtH = ctx.skirt + S.embed;
    addBox(ctx, 0, -skirtH / 2 + .02, 0, w + .08, skirtH, d + .06, 'woodDark');
  }
  for (let r = 0; r < ranks; r++) {
    const z = (r - (ranks - 1) / 2) * S.baleRankPitch;
    const rows = perRank[r];
    for (let row = 0; row < rows.length; row++) {
      const n = rows[row], y = S.baleDiameter / 2 + row * rise;
      // A pyramid row is centred (its rows nest in the grooves of the row below); a wall's rows stand straight up, so a short
      // row keeps the columns of the full rows: shifted by whole columns, never by half one, which would leave it hanging.
      const first = wallW ? Math.floor((wallW - n) / 2) - (wallW - 1) / 2 : -(n - 1) / 2;
      for (let k = 0; k < n; k++) addBale(ctx, (first + k) * S.balePitch, y, z);
    }
  }
  const top = S.baleDiameter + (maxRows - 1) * rise;
  addBoxCollider(ctx, 0, 0, w + .06, d + .04, top);
  // Far bale stack: one straw-coloured block.
  addBox(ctx, 0, top * .5, 0, w, top, d, 'straw', 'farSolids');
}

function buildLumber(ctx) {
  const rows = setsPyramidRows(ctx.item.count), len = ctx.item.length;
  const hw = rows[0] * S.lumberPitch / 2, bearerR = .07, bearerY = bearerR;
  // Two transverse cross bearers with short chock legs to local ground on slopes.
  for (const lz of [-len * .30, len * .30]) {
    addPole(ctx, -(hw + .18), bearerY, lz, hw + .18, bearerY, lz, bearerR, bearerR, 'woodDark', 'solids', 5, true, true);
    if (ctx.skirt >= .03) {
      for (const lx of [-(hw + .08), hw + .08]) {
        const drop = clampedDrop(ctx, lx, lz) - S.embed;
        if (drop < 0) addPole(ctx, lx, drop, lz, lx, bearerY, lz, .065, .065, 'woodDark', 'solids', 4);
      }
    }
  }
  // Triangular pile of peeled logs with paler cut ends.
  let maxY = bearerY + bearerR;
  for (let row = 0; row < rows.length; row++) {
    const n = rows[row];
    for (let k = 0; k < n; k++) {
      const s = setsHash(ctx.index * 41 + row * 9 + k, ctx.fr.o.x, ctx.fr.o.z, 11);
      const diam = S.lumberMin + (S.lumberMax - S.lumberMin) * s, r = diam / 2;
      const lx = (k - (n - 1) / 2) * S.lumberPitch;
      const ly = bearerY + bearerR + r + row * S.lumberRise;
      const tone = .92 + s * .16;
      const a = ctx.fr.world(lx, ly, -len / 2), b = ctx.fr.world(lx, ly, len / 2);
      pushPart(ctx, 'solids', {
        op: 'pole', ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z,
        r0: r, r1: r * .96, sides: 6, capTop: true, capBot: true, role: 'logSide', capRole: 'logEnd', tint: ctx.tint * tone,
      });
      if (ly + r > maxY) maxY = ly + r;
    }
  }
  // Retaining stakes at each side holding the pile.
  const stakeH = Math.max(.55, maxY * .85);
  for (const sx of [-1, 1]) for (const lz of [-len * .30, len * .30]) {
    const lx = sx * (hw + .14);
    addPole(ctx, lx, clampedDrop(ctx, lx, lz) - S.embed, lz, lx, stakeH, lz, .042, .036, 'woodDark', 'solids', 5, true);
  }
  addBoxCollider(ctx, 0, 0, hw * 2 + .32, len, Math.max(.9, maxY));
  // Far lumber pile: triangular prism. (Log roles: the palette draws them as wood unless &logwood=0, see sets-kit.)
  addQuad(ctx, [[hw, 0, -len / 2], [0, maxY, -len / 2], [0, maxY, len / 2], [hw, 0, len / 2]], 'logSide', 'farSolids');
  addQuad(ctx, [[-hw, 0, len / 2], [0, maxY, len / 2], [0, maxY, -len / 2], [-hw, 0, -len / 2]], 'logSide', 'farSolids');
  addTri(ctx, [-hw, 0, len / 2], [hw, 0, len / 2], [0, maxY, len / 2], 'logEnd', 'farSolids');
  addTri(ctx, [hw, 0, -len / 2], [-hw, 0, -len / 2], [0, maxY, -len / 2], 'logEnd', 'farSolids');
}

function buildCart(ctx) {
  const rW = S.wheelDiameter / 2, hw = S.bedWidth / 2, hd = S.bedLength / 2, wheelZ = .15, axleX = hw + .11;
  // Seat each wheel on its own ground height and rest front shaft tips directly on terrain.
  const gL = groundLocal(ctx, -axleX, wheelZ), gR = groundLocal(ctx, axleX, wheelZ);
  const gMid = (gL + gR) / 2, bedY = gMid + rW + .09;
  const roll = Math.max(-.25, Math.min(.25, Math.atan2(gR - gL, axleX * 2)));
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const localToRolled = (lx, ly, lz) => [lx * cr - (ly - bedY) * sr, bedY + lx * sr + (ly - bedY) * cr, lz];
  // Axle and two spoked wooden wheels.
  addPole(ctx, -axleX - .06, gL + rW, wheelZ, axleX + .06, gR + rW, wheelZ, .045, .045, 'woodDark', 'solids', 5, true, true);
  for (const [sx, gy] of [[-1, gL], [1, gR]]) {
    const p = ctx.fr.world(sx * axleX, gy + rW, wheelZ);
    // (W2c-46, &cartwheel) A cart built larger (seen from far off) has a stout dark rim, tread, spokes and hub: its 6 cm rim
    // in pale wood drew a ring under a pixel wide from the overlook, and the cart read as a box of bales.
    const bold = ctx.look.cartWheel && ctx.fr.k > 1;
    pushPart(ctx, 'solids', { op: 'wheel', x: p.x, y: p.y, z: p.z, rotY: ctx.fr.rotY(), r: rW, role: bold ? 'woodDark' : 'wood', hubRole: 'woodDark',
      ...(bold ? { rim: S.boldRim, tread: S.boldTread, spoke: S.boldSpoke, hub: S.boldHub } : {}) });
  }
  // Plank bed and low side rails.
  for (let i = 0; i < 4; i++) {
    const lx = -hw + S.bedWidth * (i + .5) / 4;
    const [rx, ry, rz] = localToRolled(lx, bedY, 0);
    addBox(ctx, rx, ry, rz, S.bedWidth / 4 - .015, .07, S.bedLength, 'woodPale', 'solids', 0, .94 + (i % 2) * .08);
  }
  for (const sx of [-1, 1]) {
    const [rx, ry, rz] = localToRolled(sx * (hw - .025), bedY + .18, 0);
    addBox(ctx, rx, ry, rz, .05, .28, S.bedLength, 'wood');
    for (const lz of [-hd + .08, 0, hd - .08]) {
      const [px, py, pz] = localToRolled(sx * (hw - .025), bedY + .18, lz);
      addBox(ctx, px, py, pz, .07, .34, .07, 'woodDark');
    }
  }
  { const [rx, ry, rz] = localToRolled(0, bedY + .16, hd - .025); addBox(ctx, rx, ry, rz, S.bedWidth, .24, .05, 'wood'); }
  // Two forward shafts reaching 1.8 m forward and resting on local ground.
  const tipZ = -hd - S.shaftLength;
  for (const sx of [-.38, .38]) {
    const gTip = Math.max(-S.skirtMax, Math.min(S.skirtMax, groundLocal(ctx, sx, tipZ)));
    addPole(ctx, sx, bedY - .02, -hd, sx, gTip + .04, tipZ, .036, .032, 'woodDark', 'solids', 4, true, true);
  }
  {
    const gCross = Math.max(-S.skirtMax, Math.min(S.skirtMax, groundLocal(ctx, 0, tipZ + .35)));
    const crossY = gCross + .04 + (bedY - .02 - (gCross + .04)) * (.35 / S.shaftLength);
    addPole(ctx, -.38, crossY, tipZ + .35, .38, crossY, tipZ + .35, .028, .028, 'wood', 'solids', 4);
  }
  // Six roped rice bales when load === 'bales'.
  if (ctx.item.load === 'bales') {
    const bY0 = bedY + .04 + S.baleDiameter / 2, bY1 = bY0 + S.baleRise;
    for (const lz of [-.42, .42]) for (const lx of [-.23, .23]) {
      const [bx, by, bz] = localToRolled(lx, bY0, lz);
      addBale(ctx, bx, by, bz, 0, roll);
    }
    for (const lz of [-.42, .42]) {
      const [bx, by, bz] = localToRolled(0, bY1, lz);
      addBale(ctx, bx, by, bz, 0, roll);
    }
    // Two lashing ropes arching over the stacked bales to the side rails.
    for (const lz of [-.42, .42]) {
      addPole(ctx, -hw, bedY + .28, lz, -.24, bY1 + .16, lz, .013, .013, 'rope', 'solids', 4);
      addPole(ctx, -.24, bY1 + .16, lz, .24, bY1 + .16, lz, .013, .013, 'rope', 'solids', 4);
      addPole(ctx, .24, bY1 + .16, lz, hw, bedY + .28, lz, .013, .013, 'rope', 'solids', 4);
    }
  }
  addBoxCollider(ctx, 0, 0, S.bedWidth + .34, S.bedLength + .1, ctx.item.load === 'bales' ? 1.55 : 1.05);
  for (const sx of [-.38, .38]) {
    const p = ctx.fr.world(sx, 0, tipZ + .5);
    ctx.out.circles.push({ x: p.x, z: p.z, r: .12, height: .6 });
  }
  addBox(ctx, 0, bedY + .08, -.2, S.bedWidth + .28, .45, S.bedLength + .6, 'wood', 'farSolids');
  if (ctx.item.load === 'bales') addBox(ctx, 0, bedY + .55, 0, .92, .72, 1.6, 'straw', 'farSolids');
}

function buildCampfire(ctx) {
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, s = setsHash(ctx.index * 17 + i, ctx.fr.o.x, ctx.fr.o.z, 13);
    const lx = Math.cos(a) * S.campRadius, lz = Math.sin(a) * S.campRadius;
    const gy = groundLocal(ctx, lx, lz);
    addBox(ctx, lx, gy + .06 + s * .03, lz, .20 + s * .07, .14 + s * .05, .16 + s * .04, i % 2 ? 'stone' : 'stoneDark', 'solids', a + s * .5, .9 + s * .2);
  }
  // Crossed firewood logs in the stone ring.
  addPole(ctx, -.36, .06, -.10, .36, .16, .12, .042, .036, 'woodChar', 'solids', 5, true, true);
  addPole(ctx, -.12, .07, -.34, .10, .18, .34, .038, .034, 'woodChar', 'solids', 5, true, true);
  addPole(ctx, -.26, .08, .24, .28, .15, -.22, .035, .032, 'woodDark', 'solids', 5, true, true);
  // Glowing ember core (emissive slow flicker in sets-ember-near).
  const em = ctx.fr.world(0, .12, 0);
  pushPart(ctx, 'embers', { op: 'box', x: em.x, y: em.y, z: em.z, w: .32, h: .14, d: .30, rotY: ctx.fr.rotY(.3), role: 'ember', tint: 1 });
  pushPart(ctx, 'embers', { op: 'box', x: em.x, y: em.y + .06, z: em.z, w: .18, h: .10, d: .20, rotY: ctx.fr.rotY(1.1), role: 'ember', tint: 1 });
  // Tripod of three poles (2 m apex, tips extending slightly past the lashing knot).
  const apexY = S.tripodHeight, spread = .78;
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * Math.PI * 2 + .35;
    const fx = Math.cos(a) * spread, fz = Math.sin(a) * spread, fg = groundLocal(ctx, fx, fz) - .08;
    const dx = -fx, dy = apexY - fg, dz = -fz, over = .12;
    addPole(ctx, fx, fg, fz, dx * over, apexY + dy * over, dz * over, .034, .026, 'woodDark', 'solids', 5, true);
  }
  addPole(ctx, -.05, apexY, 0, .05, apexY, 0, .055, .055, 'rope', 'solids', 6);
  // Iron hanging hook/rod and round-bellied iron pot above the fire.
  addPole(ctx, 0, apexY, 0, 0, 1.04, 0, .012, .012, 'iron', 'solids', 4);
  const potP = ctx.fr.world(0, .90, 0);
  pushPart(ctx, 'solids', { op: 'pot', x: potP.x, y: potP.y, z: potP.z, r: .19, h: .24, role: 'iron' });
  const p = ctx.fr.world(0, 0, 0);
  ctx.out.circles.push({ x: p.x, z: p.z, r: .48, height: 1.6 });
  addBox(ctx, 0, .14, 0, 1.0, .28, 1.0, 'stoneDark', 'farSolids');
  addPole(ctx, 0, 0, 0, 0, apexY, 0, .06, .03, 'woodDark', 'farSolids', 4);
}

function buildShed(ctx) {
  const [w, d] = ctx.item.size, alongX = w >= d;
  const span = alongX ? w : d, across = alongX ? d : w;
  // (W2c-41) A thatched roof, unless &shedthatch=0: steeper and thicker, in straw with pale cut ends along the eaves.
  // Seen from the overlook, the thin grey-brown roof read as a dark flat board, not as thatch.
  const straw = ctx.look.thatch && ctx.item.roof !== 'board';
  const eave = S.shedEave, ridge = eave + (straw ? S.thatchRidge : S.shedRidge);
  const n = Math.max(1, Math.ceil(span / S.shedPostSpan));
  const halfSpan = span / 2, halfAcross = across / 2, inset = .12;
  const map = (u, v) => alongX ? [u, v] : [v, u];
  // Posts along both long sides + transverse tie beams + king posts.
  for (let i = 0; i <= n; i++) {
    const u = -halfSpan + inset + (span - inset * 2) * i / n;
    for (const side of [-1, 1]) {
      const [lx, lz] = map(u, side * (halfAcross - inset));
      addLeg(ctx, lx, lz, eave, .085, 'woodDark', true);
    }
    const [ax, az] = map(u, -(halfAcross - inset)), [bx, bz] = map(u, halfAcross - inset);
    addPole(ctx, ax, eave - .04, az, bx, eave - .04, bz, .06, .06, 'wood', 'solids', 4);
    const [kx, kz] = map(u, 0);
    addPole(ctx, kx, eave - .04, kz, kx, ridge - .08, kz, .055, .055, 'wood', 'solids', 4);
  }
  // Longitudinal eave plates and ridge beam.
  for (const side of [-1, 1]) {
    const [ax, az] = map(-halfSpan, side * (halfAcross - inset)), [bx, bz] = map(halfSpan, side * (halfAcross - inset));
    addPole(ctx, ax, eave, az, bx, eave, bz, .065, .065, 'woodDark', 'solids', 4);
  }
  {
    const [ax, az] = map(-halfSpan - .35, 0), [bx, bz] = map(halfSpan + .35, 0);
    addPole(ctx, ax, ridge - .05, az, bx, ridge - .05, bz, .07, .07, 'woodDark', 'solids', 4);
  }
  const oS = halfSpan + .40, oA = halfAcross + .38;
  const pt3 = (u, y, v) => alongX ? [u, y, v] : [v, y, u];
  // Helper to emit a gable slope with guaranteed outward-up normal regardless of alongX.
  // (W2c-46) f0 and f1 are the band's start and end as fractions of the way from the eave to the ridge (the whole slope by default).
  const emitRoofSlope = (vEdge, yEdge, yRidge, role, bucket = 'solids', tone = 1, f0 = 0, f1 = 1) => {
    const v0 = vEdge * (1 - f0), y0 = yEdge + (yRidge - yEdge) * f0, v1 = vEdge * (1 - f1), y1 = yEdge + (yRidge - yEdge) * f1;
    const a = pt3(-oS, y0, v0), b = pt3(-oS, y1, v1), c = pt3(oS, y1, v1), e = pt3(oS, y0, v0);
    // For alongX: vEdge < 0 (front -Z) wants [a,b,c,e]; vEdge > 0 (+Z) wants [e,c,b,a].
    // For !alongX (swap u/v): reflection flips handedness, so reverse order.
    const flip = (vEdge > 0) !== !alongX;
    addQuad(ctx, flip ? [e, c, b, a] : [a, b, c, e], role, bucket, null, tone);
  };
  if (ctx.item.roof === 'board') {
    // Overlapping plank tiers on both slopes + closed underside + battens + weight stones.
    const tiers = 4;
    for (const side of [-1, 1]) {
      for (let t = 0; t < tiers; t++) {
        const f0 = Math.max(0, t / tiers - .03), f1 = (t + 1) / tiers;
        const v0 = side * oA * (1 - f0), v1 = side * oA * (1 - f1);
        const stepLift = .028;
        const y0 = eave + S.shedRidge * f0 + stepLift, y1 = eave + S.shedRidge * f1;
        const a = pt3(-oS, y0, v0), b = pt3(-oS, y1, v1), c = pt3(oS, y1, v1), e = pt3(oS, y0, v0);
        const flip = (side > 0) !== !alongX;
        addQuad(ctx, flip ? [e, c, b, a] : [a, b, c, e], 'woodPale', 'solids', null, .90 + (t % 2) * .09);
      }
      // Underside boards so looking up from inside shows wood.
      const ua = pt3(-oS, eave - .04, side * oA), ub = pt3(-oS, ridge - .04, 0), uc = pt3(oS, ridge - .04, 0), ue = pt3(oS, eave - .04, side * oA);
      const uflip = (side < 0) !== !alongX;
      addQuad(ctx, uflip ? [ue, uc, ub, ua] : [ua, ub, uc, ue], 'woodDark');
      // Three longitudinal battens holding the boards down + weight stones.
      for (const bf of [.22, .52, .82]) {
        const bv = side * oA * (1 - bf), by = eave + S.shedRidge * bf + .06;
        const [bx0, bz0] = map(-oS + .06, bv), [bx1, bz1] = map(oS - .06, bv);
        addPole(ctx, bx0, by, bz0, bx1, by, bz1, .035, .035, 'woodDark', 'solids', 4);
      }
      const stones = Math.max(2, Math.round(span / 2.6));
      for (let k = 0; k < stones; k++) {
        const su = -halfSpan * .75 + span * .75 * (k + .5) / stones;
        const sf = .32 + (k % 2) * .30;
        const sv = side * oA * (1 - sf), sy = eave + S.shedRidge * sf + .11;
        const [sx, sz] = map(su, sv);
        addBox(ctx, sx, sy, sz, .24, .12, .19, k % 2 ? 'stone' : 'stoneDark', 'solids', k * .7);
      }
    }
    const [rx0, rz0] = map(-oS, 0), [rx1, rz1] = map(oS, 0);
    addPole(ctx, rx0, ridge + .06, rz0, rx1, ridge + .06, rz1, .06, .06, 'woodDark', 'solids', 4, true, true);
  } else {
    // Thick grey-brown thatched gable roof with soffit underside, fascia, gable fills, rounded ridge.
    const thick = straw ? S.thatchThick : .26;
    const slopeRole = straw ? 'thatchStraw' : 'thatch', cutRole = straw ? 'thatchCut' : 'thatchDark';
    // (W2c-46, &thatchcourses) A shed with `courses` lays its straw in bands, every second one darker: from the overlook the
    // roof was one flat tan plane, and two critics of three could not tell it as thatch.
    const courses = straw && ctx.look.courses ? ctx.item.courses || 0 : 0;
    for (const side of [-1, 1]) {
      if (courses >= 2) {
        for (let j = 0; j < courses; j++) emitRoofSlope(side * oA, eave, ridge, slopeRole, 'solids', j % 2 ? S.thatchCourseTone : 1, j / courses, (j + 1) / courses);
      } else emitRoofSlope(side * oA, eave, ridge, slopeRole);
      // Underside soffit (reversed normal).
      const ua = pt3(-oS, eave - thick, side * oA), ub = pt3(-oS, ridge - thick, 0), uc = pt3(oS, ridge - thick, 0), ue = pt3(oS, eave - thick, side * oA);
      const uflip = (side < 0) !== !alongX;
      addQuad(ctx, uflip ? [ue, uc, ub, ua] : [ua, ub, uc, ue], 'thatchDark');
      // Thick eave fascia.
      const fa = pt3(-oS, eave - thick, side * oA), fb = pt3(-oS, eave, side * oA), fc = pt3(oS, eave, side * oA), fe = pt3(oS, eave - thick, side * oA);
      const fflip = (side > 0) !== !alongX;
      addQuad(ctx, fflip ? [fa, fe, fc, fb] : [fe, fa, fb, fc], cutRole);
    }
    // Gable end triangles (closed timber/thatch ends).
    for (const end of [-1, 1]) {
      const a = pt3(end * oS, eave - thick, -oA), b = pt3(end * oS, eave - thick, oA), c = pt3(end * oS, ridge, 0);
      const flip = (end > 0) !== !alongX;
      addTri(ctx, flip ? b : a, flip ? a : b, c, 'thatchDark');
    }
    const [rx0, rz0] = map(-oS, 0), [rx1, rz1] = map(oS, 0);
    addPole(ctx, rx0, ridge + .07, rz0, rx1, ridge + .07, rz1, .14, .14, 'thatchDark', 'solids', 6, true, true);
  }
  // Optional back plank wall along one long side (+Z if alongX, else +X), extending down by skirt on slopes.
  if (ctx.item.wall === 'back') {
    const skirtDrop = ctx.skirt > .02 ? ctx.skirt + S.embed : S.embed;
    const wallH = eave + skirtDrop, wallY = (eave - skirtDrop) / 2;
    const [wx, wz] = map(0, halfAcross - .06);
    addBox(ctx, wx, wallY, wz, alongX ? w : .08, wallH, alongX ? .08 : d, 'wood');
    addBoxCollider(ctx, wx, wz, alongX ? w : .20, alongX ? .20 : d, eave);
  }
  // Far shed: gable roof prism + 4 corner posts.
  const roofRole = ctx.item.roof === 'board' ? 'woodPale' : straw ? 'thatchStraw' : 'thatch';
  emitRoofSlope(-oA, eave, ridge, roofRole, 'farSolids');
  emitRoofSlope(oA, eave, ridge, roofRole, 'farSolids');
  for (const end of [-1, 1]) {
    const a = pt3(end * oS, eave, -oA), b = pt3(end * oS, eave, oA), c = pt3(end * oS, ridge, 0);
    const flip = (end > 0) !== !alongX;
    addTri(ctx, flip ? b : a, flip ? a : b, c, 'thatchDark', 'farSolids');
  }
  for (const su of [-halfSpan + inset, halfSpan - inset]) for (const sv of [-halfAcross + inset, halfAcross - inset]) {
    const [lx, lz] = map(su, sv);
    addBox(ctx, lx, eave * .5, lz, .18, eave, .18, 'woodDark', 'farSolids');
  }
}

function buildGate(ctx) {
  const w = ctx.item.width, h = S.gateHeight, postR = S.gatePost / 2, px = w / 2 + postR;
  const open = S.gateOpen * RAD, leafW = w / 2 - .06;
  for (const s of [-1, 1]) {
    addLeg(ctx, s * px, 0, h, postR, 'woodDark', true, 6);
    // Open door leaf hinged at inner post edge, swung open inward (+Z) leaving the opening passable.
    const hingeX = s * (w / 2), dx = -s * Math.cos(open) * leafW / 2, dz = Math.sin(open) * leafW / 2;
    const extraYaw = s < 0 ? -open : open;
    addBox(ctx, hingeX + dx, S.gateLeaf / 2 + .06, dz, leafW, S.gateLeaf, .06, 'woodPale', 'solids', extraYaw);
    // Two horizontal cross-battens on each door leaf.
    for (const by of [.55, 1.85]) addBox(ctx, hingeX + dx, by, dz, leafW - .06, .10, .09, 'woodDark', 'solids', extraYaw);
    addBoxCollider(ctx, hingeX + dx, dz, leafW, .14, S.gateLeaf, extraYaw);
  }
  // Overhanging kabuki lintel beam + secondary upper cap beam.
  addBox(ctx, 0, h - .26, 0, w + S.gatePost + 1.15, .24, .22, 'wood');
  addBox(ctx, 0, h - .06, 0, w + S.gatePost + .95, .10, .28, 'woodDark');
  // Far gate: two stout posts + overhanging lintel.
  addBox(ctx, -px, h * .5, 0, S.gatePost, h, S.gatePost, 'woodDark', 'farSolids');
  addBox(ctx, px, h * .5, 0, S.gatePost, h, S.gatePost, 'woodDark', 'farSolids');
  addBox(ctx, 0, h - .22, 0, w + S.gatePost + 1.15, .28, .24, 'wood', 'farSolids');
}

function buildTorii(ctx) {
  const w = ctx.item.width, h = w * S.toriiRatio, x = w / 2, lean = h * S.toriiLean;
  // (&toriibold) Members in proportion to the width: posts 0.1 of it across, the top lintel 0.07 deep, the tie beam
  // 0.045 (a 5 m torii had 0.32 m posts and a 0.16 m lintel, one or two pixels from a distant overlook).
  const bold = ctx.look?.toriiBold !== false;
  const r = bold ? Math.max(.10, w * .05) : Math.max(.10, Math.min(.16, w * .042));
  const kasagi = bold ? Math.max(.16, w * .07) : .16, nuki = bold ? Math.max(.11, w * .045) : .11;
  // One role for posts and beams; the model has no separate cap on the top beam, so nothing keeps the dark colour in the vermilion variant.
  const role = ctx.item.color === 'vermilion' ? 'vermilion' : 'woodWeathered';
  for (const s of [-1, 1]) {
    const drop = clampedDrop(ctx, s * x, 0) - S.embed;
    addPole(ctx, s * x, drop, 0, s * (x - lean), h - .04, 0, r, r * .90, role, 'solids', 6, true);
    const p = ctx.fr.world(s * x, 0, 0);
    ctx.out.circles.push({ x: p.x, z: p.z, r: Math.max(.14, r + .03), height: h });
  }
  // Straight overhanging top lintel (kasagi) and lower tie beam (nuki).
  addBox(ctx, 0, h, 0, w * 1.56, kasagi, Math.max(.18, kasagi), role);
  addBox(ctx, 0, h * .78, 0, w * 1.24, nuki, Math.max(.09, nuki * .8), role, 'solids', 0, .92);
  // Far torii: two leaning posts + lintels.
  for (const s of [-1, 1]) addPole(ctx, s * x, 0, 0, s * (x - lean), h, 0, r, r, role, 'farSolids', 4);
  addBox(ctx, 0, h, 0, w * 1.56, Math.max(.18, kasagi), Math.max(.18, kasagi), role, 'farSolids');
  addBox(ctx, 0, h * .78, 0, w * 1.24, nuki, Math.max(.10, nuki * .8), role, 'farSolids');
}

function buildShrine(ctx) {
  const [w, d] = ctx.item.size, hw = w / 2, hd = d / 2, floor = S.shrineFloor;
  const wallH = S.shrineWall, eave = floor + wallH, ridge = eave + S.shrineRidge;
  // Short foundation posts extending down to local ground on slopes.
  for (const lx of [-hw + .14, 0, hw - .14]) for (const lz of [-hd + .14, hd - .14]) {
    addLeg(ctx, lx, lz, floor, .085, 'woodDark', false);
  }
  // Raised plank floor + perimeter verandah trim.
  addBox(ctx, 0, floor - .05, 0, w + .16, .10, d + .16, 'woodPale');
  // Enclosed left, right, back plank walls + front corner frame with open front doorway.
  addBox(ctx, -hw + .06, floor + wallH / 2, 0, .10, wallH, d - .12, 'wood');
  addBox(ctx, hw - .06, floor + wallH / 2, 0, .10, wallH, d - .12, 'wood');
  addBox(ctx, 0, floor + wallH / 2, hd - .06, w, wallH, .10, 'wood');
  // Recessed dark interior backing inside open front so shadows read cleanly.
  addBox(ctx, 0, floor + wallH / 2, hd - .20, w - .24, wallH - .08, .08, 'woodChar');
  const openW = Math.min(w * .56, Math.max(1.4, w - 1.2)), wingW = Math.max(.22, (w - openW) / 2);
  for (const s of [-1, 1]) {
    addBox(ctx, s * (hw - wingW / 2), floor + wallH / 2, -hd + .06, wingW, wallH, .10, 'wood');
    addPole(ctx, s * (openW / 2), floor, -hd + .06, s * (openW / 2), eave, -hd + .06, .065, .065, 'woodDark', 'solids', 4);
  }
  addBox(ctx, 0, eave - .10, -hd + .06, openW + .12, .18, .12, 'woodDark');
  // Deep-eaved thatched gable roof (ridge along X, front overhang over steps).
  const eX = hw + .58, eFront = hd + .80, eBack = hd + .58, thick = .26;
  addQuad(ctx, [[-eX, eave, -eFront], [-eX, ridge, 0], [eX, ridge, 0], [eX, eave, -eFront]], 'thatch');
  addQuad(ctx, [[eX, eave, eBack], [eX, ridge, 0], [-eX, ridge, 0], [-eX, eave, eBack]], 'thatch');
  // Underside soffit + thick eave fascia + closed gable ends + rounded ridge.
  addQuad(ctx, [[eX, eave - thick, -eFront], [eX, ridge - thick, 0], [-eX, ridge - thick, 0], [-eX, eave - thick, -eFront]], 'thatchDark');
  addQuad(ctx, [[-eX, eave - thick, eBack], [-eX, ridge - thick, 0], [eX, ridge - thick, 0], [eX, eave - thick, eBack]], 'thatchDark');
  addQuad(ctx, [[eX, eave - thick, -eFront], [-eX, eave - thick, -eFront], [-eX, eave, -eFront], [eX, eave, -eFront]], 'thatchDark');
  addQuad(ctx, [[-eX, eave - thick, eBack], [eX, eave - thick, eBack], [eX, eave, eBack], [-eX, eave, eBack]], 'thatchDark');
  addTri(ctx, [eX, eave - thick, -eFront], [eX, eave - thick, eBack], [eX, ridge, 0], 'thatchDark');
  addTri(ctx, [-eX, eave - thick, eBack], [-eX, eave - thick, -eFront], [-eX, ridge, 0], 'thatchDark');
  addPole(ctx, -eX, ridge + .08, 0, eX, ridge + .08, 0, .14, .14, 'thatchDark', 'solids', 6, true, true);
  // Three or four front wooden steps descending to local ground.
  const stepCount = 3 + Math.floor(setsHash(ctx.index, ctx.fr.o.x, ctx.fr.o.z, 19) * 2);
  const stepW = Math.min(1.8, openW + .2), stepRun = stepCount * .28;
  const stepFoot = clampedDrop(ctx, 0, -(hd + stepRun));
  const stepRise = floor - stepFoot;
  for (const sx of [-stepW / 2 - .04, stepW / 2 + .04]) addPole(ctx, sx, stepFoot - .06, -(hd + stepRun), sx, floor, -hd, .05, .05, 'woodDark', 'solids', 4);
  for (let i = 0; i < stepCount; i++) {
    const t = (i + .5) / stepCount;
    const sy = stepFoot + stepRise * (1 - t), sz = -(hd + .16 + i * .28);
    addBox(ctx, 0, sy, sz, stepW, .08, .28, 'woodPale');
  }
  // Shimenawa straw rope across open front + 4 white zigzag shide paper strips.
  const ropeY = floor + wallH - .26, ropeZ = -hd - .02, halfRope = openW * .48;
  const ropeSegs = 6;
  for (let i = 0; i < ropeSegs; i++) {
    const t0 = i / ropeSegs, t1 = (i + 1) / ropeSegs;
    const x0 = -halfRope + openW * .96 * t0, x1 = -halfRope + openW * .96 * t1;
    const y0 = ropeY - Math.sin(t0 * Math.PI) * .12, y1 = ropeY - Math.sin(t1 * Math.PI) * .12;
    const r0 = .032 + Math.sin(t0 * Math.PI) * .032, r1 = .032 + Math.sin(t1 * Math.PI) * .032;
    addPole(ctx, x0, y0, ropeZ, x1, y1, ropeZ, r0, r1, 'straw', 'solids', 5);
  }
  for (let i = 0; i < 4; i++) {
    const u = (i + 1) / 5, sx = -halfRope + openW * .96 * u, sy = ropeY - Math.sin(u * Math.PI) * .12 - .03;
    addShide(ctx, sx, sy, ropeZ - .01, i * .9);
  }
  addBoxCollider(ctx, 0, 0, w + .12, d + .12, eave);
  // Far shrine: raised hall block + thatched gable prism.
  addBox(ctx, 0, eave * .5, 0, w, eave, d, 'wood', 'farSolids');
  addQuad(ctx, [[-eX, eave, -eFront], [-eX, ridge, 0], [eX, ridge, 0], [eX, eave, -eFront]], 'thatch', 'farSolids');
  addQuad(ctx, [[eX, eave, eBack], [eX, ridge, 0], [-eX, ridge, 0], [-eX, eave, eBack]], 'thatch', 'farSolids');
  addTri(ctx, [eX, eave, -eFront], [eX, eave, eBack], [eX, ridge, 0], 'thatchDark', 'farSolids');
  addTri(ctx, [-eX, eave, eBack], [-eX, eave, -eFront], [-eX, ridge, 0], 'thatchDark', 'farSolids');
}

function buildShimenawa(ctx) {
  const r = ctx.item.radius + .08, segs = 12, y = S.ropeHeight;
  for (let i = 0; i < segs; i++) {
    const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
    const rad0 = .052 + .018 * Math.max(0, -Math.sin(a0));
    const rad1 = .052 + .018 * Math.max(0, -Math.sin(a1));
    addPole(ctx, Math.cos(a0) * r, y, Math.sin(a0) * r, Math.cos(a1) * r, y, Math.sin(a1) * r, rad0, rad1, i % 3 === 0 ? 'rope' : 'straw', 'solids', 6);
  }
  // Five white zigzag paper strips spaced around the rope ring.
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + i * (Math.PI * 2 / 5);
    const sx = Math.cos(a) * (r + .03), sz = Math.sin(a) * (r + .03);
    addShide(ctx, sx, y - .04, sz, i * 1.1, -a + Math.PI / 2);
  }
  // Far shimenawa: 8-segment straw ring.
  for (let i = 0; i < 8; i++) {
    const a0 = i / 8 * Math.PI * 2, a1 = (i + 1) / 8 * Math.PI * 2;
    addPole(ctx, Math.cos(a0) * r, y, Math.sin(a0) * r, Math.cos(a1) * r, y, Math.sin(a1) * r, .065, .065, 'straw', 'farSolids', 4);
  }
}

function buildSteps(item, index, terrain, out) {
  const [a, b] = item.xy_m, ax = a[0], az = -a[1], bx = b[0], bz = -b[1];
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const rx = -uz, rz = ux; // right perpendicular to travel direction
  const rotY = Math.atan2(ux, uz); // local +Z along (ux, uz), local +X along (rx, rz)
  const n = Math.max(1, Math.round(len / S.tread)), treadD = len / n;
  const y0 = sampleGround(terrain, ax, az, out), y1 = sampleGround(terrain, bx, bz, out);
  const cx = (ax + bx) / 2, cy = (y0 + y1) / 2, cz = (az + bz) / 2;
  const tint = .94 + setsHash(index, ax, az, 9) * .12;
  const ctx = { out, type: 'steps', tint, cx, cy, cz };
  for (let i = 0; i < n; i++) {
    const t = (i + .5) / n, x = ax + dx * t, z = az + dz * t;
    const hC = sampleGround(terrain, x, z, out);
    const hPrev = sampleGround(terrain, ax + dx * (i / n), az + dz * (i / n), out);
    const hNext = sampleGround(terrain, ax + dx * ((i + 1) / n), az + dz * ((i + 1) / n), out);
    const rise = Math.abs(hNext - hPrev);
    const slabH = Math.max(.14, rise + .10);
    const j = setsHash(index * 131 + i, x, z, 23);
    const slabW = item.width * (.94 + j * .12);
    const slabY = Math.max(hC, (hPrev + hNext) / 2) + .05 - slabH / 2;
    pushPart(ctx, 'solids', { op: 'box', x, y: slabY, z, w: slabW, h: slabH, d: treadD * .96, rotY: rotY + (j - .5) * .04, role: 'stone', tint: tint * (.92 + j * .16) });
    // Irregular edge stones on both sides of the flight.
    for (const side of [-1, 1]) {
      const s = setsHash(index * 197 + i * 3 + (side > 0 ? 1 : 0), x, z, 31);
      if (i % 2 === 1 && s < .35) continue;
      const ex = x + rx * side * (slabW / 2 + .09 + s * .04), ez = z + rz * side * (slabW / 2 + .09 + s * .04);
      const ey = sampleGround(terrain, ex, ez, out);
      const eh = .14 + s * .09;
      pushPart(ctx, 'solids', { op: 'box', x: ex, y: ey + eh * .35, z: ez, w: .18 + s * .10, h: eh, d: treadD * (.85 + s * .45), rotY: rotY + (s - .5) * .45, role: 'stoneDark', tint: tint * (.90 + s * .18) });
    }
  }
  // Far stone steps: segmented stone ribbon following the terrain.
  const farN = Math.max(1, Math.ceil(len / 3.0));
  for (let i = 0; i < farN; i++) {
    const t0 = i / farN, t1 = (i + 1) / farN;
    const x0 = ax + dx * t0, z0 = az + dz * t0, x1 = ax + dx * t1, z1 = az + dz * t1;
    const fy0 = sampleGround(terrain, x0, z0, out) + .06, fy1 = sampleGround(terrain, x1, z1, out) + .06;
    const hw = item.width / 2;
    const pts = [
      { x: x0 - rx * hw, y: fy0, z: z0 - rz * hw, w: null },
      { x: x0 + rx * hw, y: fy0, z: z0 + rz * hw, w: null },
      { x: x1 + rx * hw, y: fy1, z: z1 + rz * hw, w: null },
      { x: x1 - rx * hw, y: fy1, z: z1 - rz * hw, w: null },
    ];
    pushPart(ctx, 'farSolids', { op: 'quad', pts, role: 'stone', tint });
  }
  out.counts.steps++;
  out.items.push({ type: 'steps', index, x: cx, y: cy, z: cz, yawDeg: 0, skirt: 0, deck: y0, lo: Math.min(y0, y1), hi: Math.max(y0, y1) });
  out.anchors.push({ x: cx, y: cy, z: cz, type: 'steps', kind: 'item' });
}

const ITEM_BUILDERS = {
  banner: buildBanner, tent: buildTent, tower: buildTower, lookout: buildLookout,
  bales: buildBales, lumber: buildLumber, cart: buildCart, campfire: buildCampfire,
  shed: buildShed, gate: buildGate, torii: buildTorii, shrine: buildShrine, shimenawa: buildShimenawa,
};

function placeItem(item, index, terrain, out, look) {
  if (item.type === 'steps') { buildSteps(item, index, terrain, out); out.work.placements++; return; }
  const fr = makeFrame(item.x, item.y, item.yaw, scaleOf(item));
  const seated = seatItem(fr, item, terrain, out);
  const circles0 = out.circles.length, boxes0 = out.boxes.length;
  fr.o.y = seated.deck;
  const tint = .94 + setsHash(index, fr.o.x, fr.o.z, 9) * .12;
  const ctx = { fr, item, index, terrain, out, look, type: item.type, tint, cx: fr.o.x, cy: seated.deck, cz: fr.o.z, skirt: seated.skirt };
  ITEM_BUILDERS[item.type](ctx);
  if (fr.k !== 1) {
    // Colliders of a larger piece: positions come scaled from the frame, sizes here.
    for (let i = circles0; i < out.circles.length; i++) { out.circles[i].r *= fr.k; out.circles[i].height *= fr.k; }
    for (let i = boxes0; i < out.boxes.length; i++) { const b = out.boxes[i]; b.w *= fr.k; b.d *= fr.k; b.height *= fr.k; }
  }
  out.counts[item.type]++;
  out.items.push({ type: item.type, index, x: fr.o.x, y: seated.deck, z: fr.o.z, yawDeg: item.yaw, skirt: seated.skirt, deck: seated.deck, lo: seated.lo, hi: seated.hi });
  out.anchors.push({ x: fr.o.x, y: seated.deck, z: fr.o.z, type: item.type, kind: 'item' });
  out.work.placements++;
}

// ---- Wall builders ----

function buildPolyline(xy) {
  const pts = xy.map(([e, n]) => ({ x: e, z: -n }));
  const segs = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], len = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
    segs.push({ a, b, len, start: total, ux, uz, leftX: uz, leftZ: -ux });
    total += len;
  }
  return { pts, segs, total };
}
function chunkMapFor(poly, wallIndex, wallType, terrain, out) {
  const count = Math.max(1, Math.ceil(poly.total / S.wallChunk));
  const chunks = [];
  for (let c = 0; c < count; c++) {
    const midDist = Math.min(poly.total, (c + .5) * S.wallChunk);
    let seg = poly.segs[poly.segs.length - 1];
    for (const s of poly.segs) if (midDist <= s.start + s.len) { seg = s; break; }
    const t = Math.max(0, Math.min(1, (midDist - seg.start) / seg.len));
    const cx = seg.a.x + (seg.b.x - seg.a.x) * t, cz = seg.a.z + (seg.b.z - seg.a.z) * t;
    const cy = sampleGround(terrain, cx, cz, out) + 1;
    const chunk = { cx, cy, cz };
    chunks.push(chunk);
    out.anchors.push({ x: cx, y: cy, z: cz, type: wallType, kind: 'wall' });
  }
  return dist => chunks[Math.min(chunks.length - 1, Math.floor(Math.max(0, dist) / S.wallChunk))];
}
function addWallColliders(poly, spacing, r, height, out) {
  for (const seg of poly.segs) {
    const n = Math.max(1, Math.ceil(seg.len / spacing));
    for (let j = 0; j <= n; j++) {
      // Avoid duplicating corner circles between consecutive segments.
      if (j === 0 && seg.start > 0) continue;
      out.circles.push({ x: seg.a.x + (seg.b.x - seg.a.x) * j / n, z: seg.a.z + (seg.b.z - seg.a.z) * j / n, r, height });
    }
  }
}

function placeWall(wall, index, terrain, out) {
  const poly = buildPolyline(wall.xy_m);
  const chunkAt = chunkMapFor(poly, index, wall.type, terrain, out);
  const h = wall.height;

  if (wall.type === 'palisade' || wall.type === 'stakes') {
    const stake = wall.type === 'stakes';
    let logSerial = 0;
    for (let si = 0; si < poly.segs.length; si++) {
      const seg = poly.segs[si];
      const pitch = stake ? S.stakePitch : S.logPitch;
      let count = Math.max(1, Math.round(seg.len / pitch));
      if (!stake) {
        if (seg.len / count > S.logPitchMax) count = Math.ceil(seg.len / S.logPitchMax);
        if (count > 1 && seg.len / count < S.logPitchMin) count = Math.max(1, Math.floor(seg.len / S.logPitchMin));
      }
      for (let j = si === 0 ? 0 : 1; j <= count; j++) {
        const s0 = setsHash(index * 4099 + logSerial, seg.a.x + j, seg.a.z - si, stake ? 41 : 37);
        const s1 = setsHash(index * 4099 + logSerial, seg.b.x - j, seg.b.z + si, 43);
        const s2 = setsHash(index * 4099 + logSerial, seg.a.x + si, seg.b.z - j, 47);
        const jitterT = stake && j > 0 && j < count ? (s0 - .5) * .22 / count : 0;
        const t = Math.max(0, Math.min(1, j / count + jitterT));
        const x = seg.a.x + (seg.b.x - seg.a.x) * t, z = seg.a.z + (seg.b.z - seg.a.z) * t;
        const g = sampleGround(terrain, x, z, out);
        const chunk = chunkAt(seg.start + seg.len * t);
        const height = h + (s0 - .5) * 2 * (stake ? .14 : S.logJitter);
        const diameter = stake ? S.stakeMin + (S.stakeMax - S.stakeMin) * s1 : S.logMin + (S.logMax - S.logMin) * s1;
        const leanDeg = stake ? S.stakeLeanMin + (S.stakeLeanMax - S.stakeLeanMin) * s2 : (s2 - .5) * 2 * S.logLean;
        const leanRad = leanDeg * RAD;
        let hx, hz;
        if (stake) {
          const yawJ = (s1 - .5) * .24;
          const lx = seg.leftX * Math.cos(yawJ) - seg.leftZ * Math.sin(yawJ);
          const lz = seg.leftX * Math.sin(yawJ) + seg.leftZ * Math.cos(yawJ);
          hx = lx * Math.sin(leanRad) * height;
          hz = lz * Math.sin(leanRad) * height;
        } else {
          const dirA = s1 * Math.PI * 2;
          hx = Math.cos(dirA) * Math.sin(leanRad) * height;
          hz = Math.sin(dirA) * Math.sin(leanRad) * height;
        }
        const up = Math.cos(leanRad) * height + S.logEmbed;
        const len = Math.hypot(hx, up, hz);
        out.logs.push({
          type: wall.type, x, y: g - S.logEmbed, z, len, diameter,
          dx: hx / len, dy: up / len, dz: hz / len,
          tint: .86 + s0 * .26, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
        });
        logSerial++;
      }
      // Two lashing rails on one side of palisade at 0.3h and 0.7h.
      if (!stake) {
        const spans = Math.max(1, Math.ceil(seg.len / S.lashSpan));
        for (let j = 0; j < spans; j++) {
          const t0 = j / spans, t1 = (j + 1) / spans;
          const ax = seg.a.x + (seg.b.x - seg.a.x) * t0 + seg.leftX * S.lashOffset;
          const az = seg.a.z + (seg.b.z - seg.a.z) * t0 + seg.leftZ * S.lashOffset;
          const bx = seg.a.x + (seg.b.x - seg.a.x) * t1 + seg.leftX * S.lashOffset;
          const bz = seg.a.z + (seg.b.z - seg.a.z) * t1 + seg.leftZ * S.lashOffset;
          const ag = sampleGround(terrain, ax, az, out), bg = sampleGround(terrain, bx, bz, out);
          const chunk = chunkAt(seg.start + seg.len * (t0 + t1) / 2);
          for (const ratio of [S.lashLow, S.lashHigh]) {
            out.wallParts.push({
              op: 'pole', ax, ay: ag + h * ratio, az, bx, by: bg + h * ratio, bz,
              r0: S.lashRadius, r1: S.lashRadius, sides: 4, capTop: false, capBot: false,
              role: 'woodDark', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
            });
          }
        }
      }
      // Far serrated low-triangle strip for palisade / leaning stakes.
      const farStep = stake ? S.farStakeStep : S.farPalisadeStep;
      const fn = Math.max(1, Math.ceil(seg.len / farStep));
      const shift = stake ? Math.sin(32 * RAD) * h : 0;
      const topH = stake ? Math.cos(32 * RAD) * h : h;
      for (let j = 0; j < fn; j++) {
        const t0 = j / fn, t1 = (j + 1) / fn, tm = (t0 + t1) / 2;
        const x0 = seg.a.x + (seg.b.x - seg.a.x) * t0, z0 = seg.a.z + (seg.b.z - seg.a.z) * t0;
        const x1 = seg.a.x + (seg.b.x - seg.a.x) * t1, z1 = seg.a.z + (seg.b.z - seg.a.z) * t1;
        const xm = (x0 + x1) / 2, zm = (z0 + z1) / 2;
        const g0 = sampleGround(terrain, x0, z0, out), g1 = sampleGround(terrain, x1, z1, out), gm = (g0 + g1) / 2;
        const chunk = chunkAt(seg.start + seg.len * tm);
        const hPeak = topH + .16, hDip = topH - .18;
        const role = stake ? 'woodDark' : 'wood';
        // Base band + sawtooth peak triangle -> genuine serrated top silhouette in 3 tris per ~1.5 m!
        out.farWalls.push({
          op: 'quad', role, tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
          pts: [
            { x: x0, y: g0 - .05, z: z0, w: null },
            { x: x1, y: g1 - .05, z: z1, w: null },
            { x: x1 + seg.leftX * shift, y: g1 + hDip, z: z1 + seg.leftZ * shift, w: null },
            { x: x0 + seg.leftX * shift, y: g0 + hDip, z: z0 + seg.leftZ * shift, w: null },
          ],
        });
        out.farWalls.push({
          op: 'tri', role: 'woodPale', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
          pts: [
            { x: x0 + seg.leftX * shift, y: g0 + hDip, z: z0 + seg.leftZ * shift, w: null },
            { x: x1 + seg.leftX * shift, y: g1 + hDip, z: z1 + seg.leftZ * shift, w: null },
            { x: xm + seg.leftX * shift * 1.15, y: gm + hPeak, z: zm + seg.leftZ * shift * 1.15, w: null },
          ],
        });
      }
    }
    addWallColliders(poly, stake ? S.stakeColliderSpacing : S.wallColliderSpacing, stake ? S.stakeColliderRadius : S.wallColliderRadius, h, out);
    out.work.placements += logSerial;
  } else if (wall.type === 'bamboo_fence') {
    let posts = 0;
    for (let si = 0; si < poly.segs.length; si++) {
      const seg = poly.segs[si];
      const spans = Math.max(1, Math.round(seg.len / S.bambooPost));
      for (let j = 0; j < spans; j++) {
        const t0 = j / spans, t1 = (j + 1) / spans;
        const ax = seg.a.x + (seg.b.x - seg.a.x) * t0, az = seg.a.z + (seg.b.z - seg.a.z) * t0;
        const bx = seg.a.x + (seg.b.x - seg.a.x) * t1, bz = seg.a.z + (seg.b.z - seg.a.z) * t1;
        const ag = sampleGround(terrain, ax, az, out), bg = sampleGround(terrain, bx, bz, out);
        const chunk = chunkAt(seg.start + seg.len * (t0 + t1) / 2);
        if (j === 0 && si === 0) {
          out.wallParts.push({ op: 'pole', ax, ay: ag - .10, az, bx: ax, by: ag + h, bz: az, r0: S.bambooRadius, r1: S.bambooRadius * .92, sides: 5, capTop: true, capBot: false, role: 'bambooDry', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz });
          posts++;
        }
        out.wallParts.push({ op: 'pole', ax: bx, ay: bg - .10, az: bz, bx, by: bg + h, bz, r0: S.bambooRadius, r1: S.bambooRadius * .92, sides: 5, capTop: true, capBot: false, role: 'bambooDry', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz });
        posts++;
        // Three horizontal bamboo rails (dull yellow-green & grey-brown).
        const rOff = .026;
        for (let ri = 0; ri < 3; ri++) {
          const ratio = [.22, .55, .86][ri];
          out.wallParts.push({
            op: 'pole', ax: ax + seg.leftX * rOff, ay: ag + h * ratio, az: az + seg.leftZ * rOff,
            bx: bx + seg.leftX * rOff, by: bg + h * ratio, bz: bz + seg.leftZ * rOff,
            r0: S.bambooRail, r1: S.bambooRail, sides: 4, capTop: false, capBot: false,
            role: ri % 2 ? 'bambooDry' : 'bamboo', tint: .94 + (ri * .04), type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
          });
        }
        // Thin vertical bamboo uprights about every 0.3 m.
        const spanLen = Math.hypot(bx - ax, bz - az), upN = Math.max(1, Math.round(spanLen / S.bambooUpright));
        for (let k = 1; k < upN; k++) {
          const u = k / upN, ux = ax + (bx - ax) * u, uz = az + (bz - az) * u, ug = ag + (bg - ag) * u;
          const uOff = -.018;
          out.wallParts.push({
            op: 'pole', ax: ux + seg.leftX * uOff, ay: ug - .05, az: uz + seg.leftZ * uOff,
            bx: ux + seg.leftX * uOff, by: ug + h * .94, bz: uz + seg.leftZ * uOff,
            r0: S.bambooThin, r1: S.bambooThin, sides: 3, capTop: false, capBot: false,
            role: k % 2 ? 'bamboo' : 'bambooDry', tint: .92 + (k % 3) * .05, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
          });
        }
      }
      // Far bamboo strip.
      const fn = Math.max(1, Math.ceil(seg.len / S.farWallStep));
      for (let j = 0; j < fn; j++) {
        const t0 = j / fn, t1 = (j + 1) / fn;
        const x0 = seg.a.x + (seg.b.x - seg.a.x) * t0, z0 = seg.a.z + (seg.b.z - seg.a.z) * t0;
        const x1 = seg.a.x + (seg.b.x - seg.a.x) * t1, z1 = seg.a.z + (seg.b.z - seg.a.z) * t1;
        const g0 = sampleGround(terrain, x0, z0, out), g1 = sampleGround(terrain, x1, z1, out);
        const chunk = chunkAt(seg.start + seg.len * (t0 + t1) / 2);
        out.farWalls.push({
          op: 'quad', role: 'bamboo', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
          pts: [{ x: x0, y: g0, z: z0, w: null }, { x: x1, y: g1, z: z1, w: null }, { x: x1, y: g1 + h, z: z1, w: null }, { x: x0, y: g0 + h, z: z0, w: null }],
        });
      }
    }
    addWallColliders(poly, S.wallColliderSpacing, S.wallColliderRadius, h, out);
    out.work.placements += posts;
  } else {
    // curtain (jinmaku): slim posts every ~2.4 m, rope at top, plain white cloth + darker upper band, NO collider!
    let posts = 0;
    for (let si = 0; si < poly.segs.length; si++) {
      const seg = poly.segs[si];
      const spans = Math.max(1, Math.round(seg.len / S.curtainPost));
      for (let j = 0; j < spans; j++) {
        const t0 = j / spans, t1 = (j + 1) / spans;
        const ax = seg.a.x + (seg.b.x - seg.a.x) * t0, az = seg.a.z + (seg.b.z - seg.a.z) * t0;
        const bx = seg.a.x + (seg.b.x - seg.a.x) * t1, bz = seg.a.z + (seg.b.z - seg.a.z) * t1;
        const ag = sampleGround(terrain, ax, az, out), bg = sampleGround(terrain, bx, bz, out);
        const chunk = chunkAt(seg.start + seg.len * (t0 + t1) / 2);
        if (j === 0 && si === 0) {
          out.wallParts.push({ op: 'pole', ax, ay: ag - .12, az, bx: ax, by: ag + h + .10, bz: az, r0: S.curtainRadius, r1: S.curtainRadius * .85, sides: 4, capTop: true, capBot: false, role: 'woodDark', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz });
          posts++;
        }
        out.wallParts.push({ op: 'pole', ax: bx, ay: bg - .12, az: bz, bx, by: bg + h + .10, bz, r0: S.curtainRadius, r1: S.curtainRadius * .85, sides: 4, capTop: true, capBot: false, role: 'woodDark', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz });
        posts++;
        // Top rope and subdivided hanging cloth panels with slight sag and free waving bottom hem.
        const spanLen = Math.hypot(bx - ax, bz - az), panels = Math.max(2, Math.round(spanLen / S.curtainPanel));
        const offX = seg.leftX * .036, offZ = seg.leftZ * .036;
        for (let k = 0; k < panels; k++) {
          const u0 = k / panels, u1 = (k + 1) / panels;
          const p0x = ax + (bx - ax) * u0 + offX, p0z = az + (bz - az) * u0 + offZ, g0 = ag + (bg - ag) * u0;
          const p1x = ax + (bx - ax) * u1 + offX, p1z = az + (bz - az) * u1 + offZ, g1 = ag + (bg - ag) * u1;
          const dip0 = Math.sin(u0 * Math.PI) * .05, dip1 = Math.sin(u1 * Math.PI) * .05;
          const top0 = g0 + h - dip0, top1 = g1 + h - dip1;
          const band0 = top0 - h * .14, band1 = top1 - h * .14;
          const mid0 = g0 + h * .46 - dip0 * .5, mid1 = g1 + h * .46 - dip1 * .5;
          const bot0 = g0 + .14, bot1 = g1 + .14;
          const d0 = seg.start + seg.len * (t0 + (t1 - t0) * u0), d1 = seg.start + seg.len * (t0 + (t1 - t0) * u1);
          // Top rope segment.
          out.wallParts.push({
            op: 'pole', ax: p0x, ay: top0 + .01, az: p0z, bx: p1x, by: top1 + .01, bz: p1z,
            r0: S.curtainRope, r1: S.curtainRope, sides: 4, capTop: false, capBot: false,
            role: 'rope', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
          });
          // Upper dark band (anchored at top rope).
          const wTop0 = [0, 0, d0 * 1.3, 1], wTop1 = [0, 0, d1 * 1.3, 1];
          const wBand0 = [.02, .008, d0 * 1.3 + .6, 1], wBand1 = [.02, .008, d1 * 1.3 + .6, 1];
          const wMid0 = [.09, .025, d0 * 1.3 + 1.6, 1], wMid1 = [.09, .025, d1 * 1.3 + 1.6, 1];
          const wBot0 = [.24, .055, d0 * 1.3 + 2.8, 1], wBot1 = [.24, .055, d1 * 1.3 + 2.8, 1];
          out.cloth.push({
            op: 'quad', role: 'clothBand', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
            pts: [{ x: p0x, y: band0, z: p0z, w: wBand0 }, { x: p1x, y: band1, z: p1z, w: wBand1 }, { x: p1x, y: top1, z: p1z, w: wTop1 }, { x: p0x, y: top0, z: p0z, w: wTop0 }],
          });
          out.cloth.push({
            op: 'quad', role: 'cloth', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
            pts: [{ x: p0x, y: mid0, z: p0z, w: wMid0 }, { x: p1x, y: mid1, z: p1z, w: wMid1 }, { x: p1x, y: band1, z: p1z, w: wBand1 }, { x: p0x, y: band0, z: p0z, w: wBand0 }],
          });
          out.cloth.push({
            op: 'quad', role: 'cloth', tint: .97, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
            pts: [{ x: p0x, y: bot0, z: p0z, w: wBot0 }, { x: p1x, y: bot1, z: p1z, w: wBot1 }, { x: p1x, y: mid1, z: p1z, w: wMid1 }, { x: p0x, y: mid0, z: p0z, w: wMid0 }],
          });
        }
      }
      // Far curtain strip with dark top band.
      const fn = Math.max(1, Math.ceil(seg.len / S.farWallStep));
      for (let j = 0; j < fn; j++) {
        const t0 = j / fn, t1 = (j + 1) / fn;
        const x0 = seg.a.x + (seg.b.x - seg.a.x) * t0, z0 = seg.a.z + (seg.b.z - seg.a.z) * t0;
        const x1 = seg.a.x + (seg.b.x - seg.a.x) * t1, z1 = seg.a.z + (seg.b.z - seg.a.z) * t1;
        const g0 = sampleGround(terrain, x0, z0, out), g1 = sampleGround(terrain, x1, z1, out);
        const chunk = chunkAt(seg.start + seg.len * (t0 + t1) / 2);
        const b0 = g0 + h * .84, b1 = g1 + h * .84;
        out.farWalls.push({
          op: 'quad', role: 'cloth', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
          pts: [{ x: x0, y: g0 + .12, z: z0, w: null }, { x: x1, y: g1 + .12, z: z1, w: null }, { x: x1, y: b1, z: z1, w: null }, { x: x0, y: b0, z: z0, w: null }],
        });
        out.farWalls.push({
          op: 'quad', role: 'clothBand', tint: 1, type: wall.type, cx: chunk.cx, cy: chunk.cy, cz: chunk.cz,
          pts: [{ x: x0, y: b0, z: z0, w: null }, { x: x1, y: b1, z: z1, w: null }, { x: x1, y: g1 + h, z: z1, w: null }, { x: x0, y: g0 + h, z: z0, w: null }],
        });
      }
    }
    out.work.placements += posts;
  }
  out.counts[wall.type]++;
  out.wallCount++;
  out.work.placements++;
}

// Looks added after main, each with its flag (on unless the flag is 0): `thatch` (&shedthatch) draws thatched sheds
// in straw with a steeper, thicker roof; `baleWall` (&balewall) builds bale stacks marked `stack: 'wall'` as walls;
// `cloth` (&clothband) builds banners as nobori (buildNobori: W2c-42; in W2c-41 it gave them a dark head band) and
// gives awnings a dark valance. &awningstripes=0 clears just the new stripes, keeping that trim and the nobori.
// `size` (&setsize) builds carts and bale stacks at their `size` (at 1 when off);
// `toriiBold` (&toriibold) builds torii posts and beams in proportion to the width (W2c-42, see buildTorii).
// With a look off, the plan is the one main made.
// `shade` (&campshade) builds tents of style 'shade' as raked sun shades (W2c-46; as flat awnings when off).
// `cartWheel` (&cartwheel) gives the wheels of a cart built larger a stout dark rim (W2c-46).
// `crest` (&bannercrest) draws the two bars of a banner with crest 'hikiryo' (W2c-46; a plain cloth when off).
// `market` (&marketshade) builds tents of style 'market' as raked, striped market awnings (W2c-46; as flat awnings when off).
// `courses` (&thatchcourses) lays a thatched shed's roof in the bands its `courses` asks for (W2c-46; one plain slope when off).
export const SETS_LOOK = Object.freeze({ thatch: true, baleWall: true, cloth: true, awningStripes: true, size: true, toriiBold: true, shade: true, cartWheel: true, market: true, crest: true, courses: true });
export function setsLook(search = '') {
  const q = new URLSearchParams(search);
  return {
    thatch: q.get('shedthatch') !== '0', baleWall: q.get('balewall') !== '0', cloth: q.get('clothband') !== '0',
    awningStripes: q.get('awningstripes') !== '0',
    size: q.get('setsize') !== '0', toriiBold: q.get('toriibold') !== '0', shade: q.get('campshade') !== '0',
    cartWheel: q.get('cartwheel') !== '0', market: q.get('marketshade') !== '0', crest: q.get('bannercrest') !== '0', courses: q.get('thatchcourses') !== '0',
  };
}
const asPyramid = item => {
  if (item.stack !== 'wall') return item;
  const { stack, width, ...rest } = item;
  return rest;
};
const atMainSize = item => {
  if (scaleOf(item) === 1) return item;
  const { size, ...rest } = item;
  return rest;
};
export function* setsPlacementBatches(source, terrain, look = SETS_LOOK) {
  const data = decodeSets(source), out = emptyPlan();
  let items = look.baleWall ? data.items : data.items.map(asPyramid);
  if (!look.size) items = items.map(atMainSize);
  let pending = 0;
  const flush = () => { if (++pending >= S.batch) { pending = 0; out.work.batches++; return true; } return false; };
  for (let i = 0; i < items.length; i++) { placeItem(items[i], i, terrain, out, look); if (flush()) yield out; }
  for (let i = 0; i < data.walls.length; i++) { placeWall(data.walls[i], i, terrain, out); if (flush()) yield out; }
  out.work.batches++;
  return out;
}
export function prepareSets(source, terrain, look = SETS_LOOK) {
  const job = setsPlacementBatches(source, terrain, look);
  let next;
  do { next = job.next(); } while (!next.done);
  return next.value;
}
