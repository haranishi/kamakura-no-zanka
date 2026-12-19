// Flooded rice: connected class-7 cells share one still water level. No Three.js, clock or randomness.
export const PADDY = Object.freeze({
  code: 7, minCells: 3, unevenM: 0.25, // metres of ground rise that means the basin was not levelled
  depthDefault: 0.06, depthMin: 0.03, depthMax: 0.15, // metres of water over the lowest mud
  rowsDefault: 0.3, rowsMin: 0.2, rowsMax: 0.6, alongM: 0.25, jitterM: 0.04, // row spacing / along-row pitch / deterministic offset
  // A tuft is rice of early summer, a few weeks after planting: four leaves a hand and a half to two hands high, each as
  // wide at its foot as `bladeBaseM` and leaning out by 0.55 of `bladeM`; every other leaf stops at `tipLow` of the height.
  heightMin: 0.30, heightMax: 0.44, bladeM: 0.16, blades: 4, bladeBaseM: 0.06, tipLow: 0.86,
  rangeM: 50, lightRangeM: 30, capacity: 24000, lightCapacity: 8000,
  fill: 0.9, reachSpeedM: 16, // share of the pool a plan may count on / metres per second the reach moves when that changes
  edge: 0.75, // a cell whose centre lies this share of a cell past the reach can still hold a seedling inside it (half a diagonal)
  bankM: 4, dipMin: 0.03, // metres of water that mirror the bund / the flattest look (sine of its dip) the far rows are worked out for
  // W2c-39: the water seen from a hill. Far from the viewer it hides the mud (at 0.62 a third of the green ground showed
  // through, and with the rows on it the plots read as green glass), and it holds this share of the low sky at every
  // angle: the paintings' flooded plots shine, and the mirror alone gave them 0.14 to 0.28 of the sky from the overlooks.
  waterFarAlpha: 0.86, skyLift: 0.35,
  // W2c-39b: rows per pixel over which the far rows close to their mean. From a hill, rows 4 to 8 px apart drawn at full
  // depth read as a ruled, see-through sheet (all three reviewers of the overlooks); they show whole only 16 px apart.
  rowsCalmPx: Object.freeze([0.0625, 0.125]),
  // Past the tufts' reach, where the rows stand in for them: the water hides the ground this much (at 0.86 the grass showed
  // through and the plots read as see-through boards), and the rows take this share of the leaf-area sum (paddyHidden): from
  // a hill the drawn tufts, leaves thinner than a pixel, hide less than their area says, and the whole sum made plots grass.
  hillAlpha: 0.96, farCoverShare: 0.6,
  work: 384, budgetMs: 1.5, cellsPerFrame: 4, tuftsPerCommit: 24,
  // step 0 full, 1 and 2 thinner, 3 stripes only (the water shader keeps the rows)
  steps: Object.freeze([
    Object.freeze({ range: 1, cap: 1, instances: true }),
    Object.freeze({ range: 0.7, cap: 0.5, instances: true }),
    Object.freeze({ range: 0.45, cap: 0.25, instances: true }),
    Object.freeze({ range: 0, cap: 0, instances: false }),
  ]),
});
const KEYS = ['water', 'rows_m', 'depth_m', 'rim'];
export function validatePaddy(paddy) {
  if (paddy === undefined) return;
  if (!paddy || typeof paddy !== 'object' || Array.isArray(paddy) || Object.keys(paddy).some(k => !KEYS.includes(k)) || paddy.water !== true) throw new Error('水田の指定が不正です');
  if (paddy.rows_m !== undefined && (!Number.isFinite(paddy.rows_m) || paddy.rows_m < PADDY.rowsMin || paddy.rows_m > PADDY.rowsMax)) throw new Error('水田の指定が不正です');
  if (paddy.depth_m !== undefined && (!Number.isFinite(paddy.depth_m) || paddy.depth_m < PADDY.depthMin || paddy.depth_m > PADDY.depthMax)) throw new Error('水田の指定が不正です');
  if (paddy.rim !== undefined && paddy.rim !== true) throw new Error('水田の指定が不正です');
}
// How much of the water a stand of tufts hides, from their own shape and spacing. `side` is the leaf area over one square
// metre of paddy as it shows from the side (the mean over a tuft's turn), `top` as it shows from straight above.
export function paddyCover(rows_m = PADDY.rowsDefault) {
  const half = PADDY.bladeBaseM / 2, lean = PADDY.bladeM * 0.55;
  const tip = (PADDY.heightMin + PADDY.heightMax) / 2 * (PADDY.tipLow + 1) / 2;
  const leaves = PADDY.blades / (rows_m * PADDY.alongM);
  return { side: leaves * half * tip * 2 / Math.PI, top: leaves * half * lean };
}
// The share of the water hidden along a look that dips by the angle whose sine is `dip`: an eighth from straight above, half
// from a hill, all of it along the surface. A leaf shows |side' cos t + top'| of itself as the tuft turns by t (side' and top'
// its heights across and along the look); the mean of that over the turn is the leaf area in the way of the look, and
// tufts scattered over the water hide 1 - exp(-area / dip) of it. The far rows of the water are drawn with this share (the
// shader holds the same sum) times PADDY.farCoverShare.
export function paddyHidden(cover, dip) {
  const s = Math.min(1, Math.max(Math.abs(dip), PADDY.dipMin));
  const side = cover.side * Math.sqrt(1 - s * s), top = cover.top * s * 2 / Math.PI;
  const leaf = top >= side ? top * Math.PI / 2 : Math.sqrt(side * side - top * top) + top * Math.asin(top / side);
  return 1 - Math.exp(-leaf / s);
}
export function paddySettings(paddy) {
  return { water: true, rows_m: paddy?.rows_m ?? PADDY.rowsDefault, depth_m: paddy?.depth_m ?? PADDY.depthDefault };
}
// `&layers=0` already skips every factory. `&paddy=0` is this layer's own switch, so the other mode's flag is not reused by name alone.
export function paddyEnabled(search = '') {
  const q = new URLSearchParams(search);
  return q.get('paddy') !== '0' && q.get('layers') !== '0';
}
// W2c-40: the water mirrors the sky at the height it is seen at (the sky dome's own low, mid and zenith colours) instead of
// one low-sky colour, by Schlick's share lifted to `floor`, over the water's own colour darkened by `body`, the share moved
// +-`patch` by wind patches `patchM` across. In the golden light of fuchu the one low-sky colour was a warm grey: with the
// rice's green over it the plots took the grass's own brightness and read as flat grey-green boards, half see-through
// near the overlook. The sheen comes in past `nearM` from the eye (the water at a walker's feet stays as it was); where
// whole it hides the ground to `alpha`. It keeps no edge of its own along the bund: a plot of 2 m cells lies mostly
// within a cell of its bund, so a sheen fading in over the first 1.6 m left grey frames round a blue middle, and a thin
// dark rim drew dark triangles in the corner cells (the distance is one number per corner, 0 on the outline).
// W2c-41 (review of W2c-40): the grade is the dome's own formula, the map's blueness included (meta.sky.blue speeds the
// dome's climb from the haze to the blue; the water climbed at its own pace and mirrored a paler sky than the one overhead),
// and `nearM` is the straight distance from the eye (in plan, the water under an eye high over a plot had no sheen).
// `&paddysheen=0` keeps W2c-39's water.
export const PADDY_SHEEN = Object.freeze({
  nearM: Object.freeze([8, 20]), floor: 0.5, body: 0.6, patchM: 9, patch: 0.12, alpha: 0.96,
});
export const paddySheenEnabled = (search = '') => new URLSearchParams(search).get('paddysheen') !== '0';
// W2c-41: from fuchu's overlook the sheen's plots still read as flat blue boards placed on the grass (two reviewers of three):
// one colour edge to edge, nothing in them that a mirror shows, nothing to say the water lies below its bunds, and the
// nearest plots full of dark tufts that read as stripes. With the sheen on, the water also shows
// - the sky dome's thin high cloud through the mirror (the dome's own pattern, cover and colour; `cloud` 1 is the dome's share);
// - the far bund mirrored along each plot's far waterline: `bankM` metres of bund and grass over the water, seen over the
//   tangent of the look's dip and kept within `bandM`, mixed in by `shade` toward `bankColor` (linear), only where the look
//   dips by more than `dip` (a walker's water stays as it was);
// - the sky taking at least `floor` of the mirror (W2c-40's 0.5 left the plots half the water's own dark colour);
// - from `highM` metres above the water, the rows the water draws instead of the tufts (from a hill the tufts, dark V's a few
//   pixels apart, read as the grass seen through the water in stripes).
// The waterline is where the ground between a cell's centre and the bund's rises through the water's level (paddyWaterline);
// a side that meets more water of the plot is `openM` metres away. `&paddyshine=0` keeps W2c-40's sheen (as reviewed).
export const PADDY_SHINE = Object.freeze({
  cloud: 1, bankM: 0.3, bandM: Object.freeze([0.25, 1.5]), shade: 0.75, bankColor: Object.freeze([0.05, 0.085, 0.04]),
  dip: Object.freeze([0.08, 0.16]), floor: 0.7, highM: Object.freeze([6, 10]), openM: 64,
});
export const paddyShineEnabled = (search = '') => paddySheenEnabled(search) && new URLSearchParams(search).get('paddyshine') !== '0';
// W2c-46 (PADDY_RIM, a map's meta.paddy.rim): from fuchu's overlook the far waterlines' band, the far bund mirrored and faded
// in from the waterline, read as a blurred dark border where water and grass ran into each other, and the plots as
// see-through (two reviewers of two). With the rim the water meets its bund in a hard line on every side: the bund's
// earthen foot (`color`, linear, `m` metres wide and never under `minPx` pixels), and the far bund's mirror inside it as
// one band of even shade with a sharp inner edge (`shade` of the shine's). Only on maps that ask for it, with the shine;
// `&paddyrim=0` keeps the shine's water.
export const PADDY_RIM = Object.freeze({
  m: 0.35, minPx: 2.5, color: Object.freeze([0.42, 0.3, 0.15]), shade: 0.3,
});
export const paddyRimEnabled = (paddy, search = '') => paddy?.rim === true && paddyShineEnabled(search) && new URLSearchParams(search).get('paddyrim') !== '0';
// Metres from each cell's centre to the waterline on its four sides (-x, +x, -z, +z), null where the next cell is water of the
// same plot. The ground between the centre and the next cell's centre is one straight edge of the terrain, so the water meets
// it where that edge passes the level; never past the cell's own edge, where the water's mesh ends (a next cell no higher than
// the water), and 0 where the cell's own mud stands above the water. `heightAt(i, j)`: the ground at a cell's centre.
export function paddyWaterline(group, heightAt) {
  const half = group.cell / 2, inside = new Set(group.cells.map(c => c.i + ',' + c.j));
  return group.cells.map(c => {
    const own = heightAt(c.i, c.j);
    return [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([di, dj]) => {
      if (inside.has((c.i + di) + ',' + (c.j + dj))) return null;
      if (!Number.isFinite(own) || own >= group.level) return 0;
      const next = heightAt(c.i + di, c.j + dj);
      if (!Number.isFinite(next) || next <= group.level) return half;
      return Math.min(half, (group.level - own) / (next - own) * group.cell);
    });
  });
}
export function paddyPolicy(quality = 'standard', step = 0) {
  const s = Math.max(0, Math.min(3, step | 0));
  const row = PADDY.steps[s];
  const range = quality === 'light' ? PADDY.lightRangeM : PADDY.rangeM;
  const cap = quality === 'light' ? PADDY.lightCapacity : PADDY.capacity;
  return { rangeM: row.instances ? range * row.range : 0, capacity: row.instances ? Math.floor(cap * row.cap) : 0, instances: row.instances, stripes: true };
}
export const paddyOrigin = (width, height, cell) => [-(width - 1) * cell / 2, -(height - 1) * cell / 2];
// Seedlings one cell holds on average (the lattice is rows_m by alongM).
export const paddyTuftsPerCell = (cell, rows_m = PADDY.rowsDefault) => cell * cell / (rows_m * PADDY.alongM);
// How far the seedlings reach from the viewer. A wide paddy holds more seedlings inside the policy range than the pool has
// places (a pool of 24,000 covers about 1,800 m2). The reach then shortens to the cells the pool can pay for, nearest first,
// and the rows drawn by the water shader take over from there. `distances`: centre distances of the paddy cells inside the
// policy range, nearest first.
export function paddyReach(distances, { capacity, perCell, rangeM, cell }) {
  const afford = Math.floor(capacity * PADDY.fill / Math.max(1, perCell));
  if (distances.length <= afford) return rangeM;
  return Math.max(0, Math.min(rangeM, distances[afford] - cell * PADDY.edge));
}
function hash01(a, b, salt) {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ (salt | 0);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
// Longer principal axis of the cell centres. Sign is fixed so a repeat of the same cells cannot flip the rows.
function principal(cells, x0, z0, cell) {
  let sx = 0, sz = 0;
  for (const c of cells) { sx += x0 + c.i * cell; sz += z0 + c.j * cell; }
  const n = cells.length, mx = sx / n, mz = sz / n;
  let cxx = 0, czz = 0, cxz = 0;
  for (const c of cells) {
    const x = x0 + c.i * cell - mx, z = z0 + c.j * cell - mz;
    cxx += x * x; czz += z * z; cxz += x * z;
  }
  let ax, az;
  if (cxx + czz < 1e-8) { ax = 1; az = 0; }
  else if (Math.abs(cxz) <= 1e-9) { if (cxx >= czz) { ax = 1; az = 0; } else { ax = 0; az = 1; } }
  else {
    const tr = cxx + czz, disc = Math.sqrt(Math.max(0, tr * tr / 4 - (cxx * czz - cxz * cxz)));
    const l1 = tr / 2 + disc, vx = cxz, vy = l1 - cxx, len = Math.hypot(vx, vy) || 1;
    ax = vx / len; az = vy / len;
  }
  if (ax < -1e-9 || (Math.abs(ax) <= 1e-9 && az < 0)) { ax = -ax; az = -az; }
  let px = -az, pz = ax;
  if (px < -1e-9 || (Math.abs(px) <= 1e-9 && pz < 0)) { px = -px; pz = -pz; }
  return { axis: [ax, az], across: [px, pz] };
}
function shoreMetres(cells, width, height, cell) {
  let minI = width, maxI = -1, minJ = height, maxJ = -1;
  for (const c of cells) {
    if (c.i < minI) minI = c.i; if (c.i > maxI) maxI = c.i;
    if (c.j < minJ) minJ = c.j; if (c.j > maxJ) maxJ = c.j;
  }
  const bw = maxI - minI + 1, bh = maxJ - minJ + 1;
  const inside = new Uint8Array(bw * bh), shore = new Float32Array(bw * bh).fill(-1);
  for (const c of cells) inside[(c.j - minJ) * bw + (c.i - minI)] = 1;
  const q = [];
  const outside = (li, lj) => li < 0 || lj < 0 || li >= bw || lj >= bh || !inside[lj * bw + li];
  for (const c of cells) {
    const li = c.i - minI, lj = c.j - minJ;
    if (outside(li - 1, lj) || outside(li + 1, lj) || outside(li, lj - 1) || outside(li, lj + 1)) {
      shore[lj * bw + li] = cell * 0.5;
      q.push(li, lj);
    }
  }
  for (let h = 0; h < q.length; h += 2) {
    const li = q[h], lj = q[h + 1], next = shore[lj * bw + li] + cell;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = li + di, nj = lj + dj;
      if (outside(ni, nj) || shore[nj * bw + ni] >= 0) continue;
      shore[nj * bw + ni] = next;
      q.push(ni, nj);
    }
  }
  return cells.map(c => ({ i: c.i, j: c.j, shoreM: shore[(c.j - minJ) * bw + (c.i - minI)] }));
}
// 4-neighbour groups. A basin whose mud rises more than unevenM is skipped: the sheet would cut the bank.
export function paddyGroups({ width, height, cell, surface, heightAt, depth_m = PADDY.depthDefault }) {
  const groups = [];
  let found = 0, skippedSmall = 0, skippedUneven = 0;
  if (!width || !height || !(surface instanceof Uint8Array)) return { groups, found, skippedSmall, skippedUneven, skipped: 0, waterTriangles: 0 };
  const seen = new Uint8Array(width * height), stack = [];
  const [x0, z0] = paddyOrigin(width, height, cell);
  for (let j0 = 0; j0 < height; j0++) for (let i0 = 0; i0 < width; i0++) {
    const start = j0 * width + i0;
    if (seen[start] || surface[start] !== PADDY.code) continue;
    stack.length = 0; stack.push(i0, j0); seen[start] = 1;
    const cells = [];
    let minH = Infinity, maxH = -Infinity, finite = true, minK = start;
    while (stack.length) {
      const j = stack.pop(), i = stack.pop(), k = j * width + i;
      const h = heightAt(i, j);
      if (!Number.isFinite(h)) finite = false;
      else { if (h < minH) minH = h; if (h > maxH) maxH = h; }
      if (k < minK) minK = k;
      cells.push({ i, j });
      if (i > 0 && !seen[k - 1] && surface[k - 1] === PADDY.code) { seen[k - 1] = 1; stack.push(i - 1, j); }
      if (i + 1 < width && !seen[k + 1] && surface[k + 1] === PADDY.code) { seen[k + 1] = 1; stack.push(i + 1, j); }
      if (j > 0 && !seen[k - width] && surface[k - width] === PADDY.code) { seen[k - width] = 1; stack.push(i, j - 1); }
      if (j + 1 < height && !seen[k + width] && surface[k + width] === PADDY.code) { seen[k + width] = 1; stack.push(i, j + 1); }
    }
    found++;
    if (cells.length < PADDY.minCells) { skippedSmall++; continue; }
    if (!finite || maxH - minH > PADDY.unevenM) { skippedUneven++; continue; }
    const { axis, across } = principal(cells, x0, z0, cell);
    const tagged = shoreMetres(cells, width, height, cell);
    groups.push({
      id: minK, level: minH + depth_m, axis, across, x0, z0, cell, width, height,
      cells: tagged,
    });
  }
  const waterTriangles = groups.reduce((n, g) => n + g.cells.length * 2, 0);
  return { groups, found, skippedSmall, skippedUneven, skipped: skippedSmall + skippedUneven, waterTriangles };
}
// Same cell rounding as createSurfaceCodeAt: a tuft that jitters onto a bund is emitted by nobody.
function cellOf(group, x, z) {
  return [Math.round(x / group.cell + (group.width - 1) / 2), Math.round(z / group.cell + (group.height - 1) / 2)];
}
export function paddyTuftsInCell(group, i, j, rows_m = PADDY.rowsDefault) {
  const { cell, axis, across, x0, z0 } = group;
  const cx = x0 + i * cell, cz = z0 + j * cell, half = cell / 2;
  const [ax, az] = axis, [px, pz] = across;
  let minA = Infinity, maxA = -Infinity, minC = Infinity, maxC = -Infinity;
  for (const [x, z] of [[cx - half, cz - half], [cx + half, cz - half], [cx - half, cz + half], [cx + half, cz + half]]) {
    const a = x * ax + z * az, c = x * px + z * pz;
    if (a < minA) minA = a; if (a > maxA) maxA = a; if (c < minC) minC = c; if (c > maxC) maxC = c;
  }
  const pad = PADDY.jitterM, along = PADDY.alongM, salt = group.id;
  const out = [];
  for (let ia = Math.floor((minA - pad) / along); ia <= Math.ceil((maxA + pad) / along); ia++) {
    for (let ic = Math.floor((minC - pad) / rows_m); ic <= Math.ceil((maxC + pad) / rows_m); ic++) {
      const a = ia * along + (hash01(ia, ic, salt) * 2 - 1) * pad;
      const c = ic * rows_m + (hash01(ia, ic, salt ^ 0x9e3779b9) * 2 - 1) * pad;
      const x = a * ax + c * px, z = a * az + c * pz;
      const [ii, jj] = cellOf(group, x, z);
      if (ii !== i || jj !== j) continue;
      out.push({
        x, z, ia, ic, yaw: hash01(ia, ic, salt ^ 0x85ebca6b) * Math.PI,
        h: PADDY.heightMin + hash01(ia, ic, salt ^ 0xc2b2ae35) * (PADDY.heightMax - PADDY.heightMin),
      });
    }
  }
  return out;
}
export function paddySeedlings(group, { rows_m = PADDY.rowsDefault } = {}) {
  const out = [];
  for (const c of group.cells) for (const t of paddyTuftsInCell(group, c.i, c.j, rows_m)) out.push(t);
  return out;
}
