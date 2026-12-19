// W2c-41: looks added to the set pieces after main, each behind its own flag: thatched sheds in straw (&shedthatch),
// bale stacks built as walls (&balewall, only where a map asks for `stack: 'wall'`), banners built as nobori and a dark
// valance on awnings (&clothband; W2c-42 made the banners nobori, W2c-41 gave them a dark head band), and carts and bale
// stacks built up to 1.3 times larger (&setsize, where a map gives `size`).
// W2c-42: torii members in proportion to the width (&toriibold).
// With every flag at 0 the plan is the one main made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SETS as S, SETS_LOOK, decodeSets, footprintOf, prepareSets, setsLook, setsWallRows } from '../dist/valley/kamakura-sets.js';
import { SETS_ART, buildSetsGeometries } from '../dist/valley/kamakura-sets-kit.js';

const flat = { bounds: { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 }, heightAt: () => 5, waterAt: () => 0, slopeAt: () => 0, walkable: () => true };
const OFF = Object.freeze({ thatch: false, baleWall: false, cloth: false, awningStripes: false, size: false, toriiBold: false, shade: false, cartWheel: false, market: false, crest: false, courses: false });
const source = (extra = []) => ({
  schema: 'kz-sets/0.1',
  items: [
    { type: 'shed', x: 0, y: 0, yaw: 150, size: [10, 5], roof: 'thatch', wall: 'back' },
    { type: 'shed', x: 20, y: 0, yaw: 80, size: [12, 4], roof: 'thatch' },
    { type: 'shed', x: 40, y: 0, yaw: 270, size: [6, 4], roof: 'board' },
    { type: 'bales', x: 60, y: 0, yaw: 30, count: 44 },
    { type: 'banner', x: 80, y: 0, yaw: 10, height: 5 },
    { type: 'tent', x: 100, y: 0, yaw: 20, style: 'awning', size: [6, 4] },
    { type: 'tent', x: 120, y: 0, yaw: 20, style: 'ridge', size: [7, 4.5] },
    ...extra,
  ],
});
const digest = plan => createHash('sha256')
  .update(['solids', 'farSolids', 'cloth', 'bales', 'boxes', 'circles'].map(k => JSON.stringify(plan[k])).join('|'))
  .digest('hex').slice(0, 16);
const ofItem = (plan, list, index) => plan[list].filter(r => r.cx === plan.items[index].x && r.cz === plan.items[index].z);

test('each look is on unless its flag is 0', () => {
  const ON = { thatch: true, baleWall: true, cloth: true, awningStripes: true, size: true, toriiBold: true, shade: true, cartWheel: true, market: true, crest: true, courses: true };
  assert.deepEqual(setsLook(''), ON);
  assert.deepEqual(setsLook('?shedthatch=0&balewall=0&clothband=0&awningstripes=0&setsize=0&toriibold=0&campshade=0&cartwheel=0&marketshade=0&bannercrest=0&thatchcourses=0'), OFF);
  assert.deepEqual(setsLook('?thatchcourses=0'), { ...ON, courses: false });
  assert.deepEqual(setsLook('?marketshade=0'), { ...ON, market: false });
  assert.deepEqual(setsLook('?bannercrest=0'), { ...ON, crest: false });
  assert.deepEqual(setsLook('?campshade=0'), { ...ON, shade: false });
  assert.deepEqual(setsLook('?cartwheel=0'), { ...ON, cartWheel: false });
  assert.deepEqual(setsLook('?awningstripes=0'), { ...ON, awningStripes: false });
  assert.deepEqual(setsLook('?toriibold=0'), { ...ON, toriiBold: false });
  assert.deepEqual(setsLook('?balewall=0'), { ...ON, baleWall: false });
  assert.deepEqual(setsLook('?setsize=0'), { ...ON, size: false });
  assert.deepEqual({ ...SETS_LOOK }, ON);
});

test('with every flag at 0 the plan is the one main made', () => {
  // The digest of this source's plan on main (dist/valley/kamakura-sets.js before W2c-41).
  assert.equal(digest(prepareSets(source(), flat, OFF)), '264fe373ed7f5056');
  // A wall stack falls back to main's pyramid of the same count.
  const wall = { type: 'bales', x: 140, y: 0, yaw: 30, count: 44, stack: 'wall', width: 6 };
  const pyramid = { type: 'bales', x: 140, y: 0, yaw: 30, count: 44 };
  assert.equal(digest(prepareSets(source([wall]), flat, OFF)), digest(prepareSets(source([pyramid]), flat, OFF)));
  // Carts and stacks given a size are built at main's size, to the vertex (main's digest with the same pieces unsized).
  const sized = [{ type: 'cart', x: 140, y: 0, yaw: 60, load: 'bales', size: 1.3 }, { type: 'bales', x: 160, y: 0, yaw: 30, count: 30, size: 1.2 }];
  const plain = sized.map(({ size, ...rest }) => rest);
  const off = prepareSets(source(sized), flat, OFF);
  assert.equal(digest(off), '6f9b95b7dd5de480');
  const positions = plan => Array.from(buildSetsGeometries(plan).solidNear.attributes.position.array);
  assert.deepEqual(positions(off), positions(prepareSets(source(plain), flat, OFF)));
});

test('size builds a cart or a bale stack larger about its own place, colliders and all', () => {
  const k = 1.3;
  const one = item => prepareSets({ schema: 'kz-sets/0.1', items: [item] }, flat);
  for (const base of [{ type: 'cart', x: 7, y: -3, yaw: 60, load: 'bales' }, { type: 'bales', x: 7, y: -3, yaw: 30, count: 30 }]) {
    const a = one(base), b = one({ ...base, size: k });
    const ox = a.items[0].x, oz = a.items[0].z, oy = a.items[0].deck;
    assert.equal(b.items[0].x, ox);
    const near = (u, v) => Math.abs(u - v) < 1e-9;
    // Every box and pole of the piece lies k times as far from its place, k times as large.
    assert.equal(a.solids.length, b.solids.length);
    a.solids.forEach((r, i) => {
      const s = b.solids[i];
      if (r.op === 'box') {
        assert(near(s.x - ox, (r.x - ox) * k) && near(s.y - oy, (r.y - oy) * k) && near(s.z - oz, (r.z - oz) * k));
        assert(near(s.w, r.w * k) && near(s.h, r.h * k) && near(s.d, r.d * k));
      } else if (r.op === 'pole') {
        assert(near(s.ax - ox, (r.ax - ox) * k) && near(s.r0, r.r0 * k));
      } else if (r.op === 'wheel') assert(near(s.r, r.r * k) && s.s === k);
    });
    a.bales.forEach((r, i) => assert(near(b.bales[i].y - oy, (r.y - oy) * k) && b.bales[i].s === k));
    a.boxes.forEach((r, i) => assert(near(b.boxes[i].w, r.w * k) && near(b.boxes[i].height, r.height * k)));
    a.circles.forEach((r, i) => assert(near(b.circles[i].r, r.r * k)));
    const fa = footprintOf(decodeSets({ schema: 'kz-sets/0.1', items: [base] }).items[0]);
    const fb = footprintOf(decodeSets({ schema: 'kz-sets/0.1', items: [{ ...base, size: k }] }).items[0]);
    assert(near(fb[0], fa[0] * k) && near(fb[1], fa[1] * k));
  }
  // A larger wheel keeps its proportions: the rim and the tread grow with it.
  // Every vertex of the cart as the kit builds it lies k times as far from the piece's place as at size 1: the wheel's tread, rim
  // and hub included (a tread left at its old thickness would put its vertices off this). With &cartwheel=0: the stout wheel
  // of a larger cart (W2c-46) is a different shape, tested on its own.
  const slim = { ...SETS_LOOK, cartWheel: false };
  const verts = plan => Array.from(buildSetsGeometries(plan).solidNear.attributes.position.array);
  const p1 = prepareSets({ schema: 'kz-sets/0.1', items: [{ type: 'cart', x: 0, y: 0 }] }, flat, slim);
  const pk = prepareSets({ schema: 'kz-sets/0.1', items: [{ type: 'cart', x: 0, y: 0, size: k }] }, flat, slim);
  const [cx, cy, cz] = [p1.items[0].x, p1.items[0].deck, p1.items[0].z], v1 = verts(p1), vk = verts(pk);
  assert.equal(vk.length, v1.length);
  const off = [];
  for (let i = 0; i < v1.length; i += 3) {
    const ok = Math.abs(vk[i] - cx - (v1[i] - cx) * k) < 1e-4 && Math.abs(vk[i + 1] - cy - (v1[i + 1] - cy) * k) < 1e-4 && Math.abs(vk[i + 2] - cz - (v1[i + 2] - cz) * k) < 1e-4;
    if (!ok) off.push(i / 3);
  }
  assert.deepEqual(off, [], 'every vertex scales about the piece\'s place');
});

test('size is checked and stays off the decoded item at 1', () => {
  const dec = item => decodeSets({ schema: 'kz-sets/0.1', items: [{ x: 0, y: 0, ...item }] }).items[0];
  assert.equal(dec({ type: 'cart', size: 1.2 }).size, 1.2);
  assert.equal(dec({ type: 'bales', size: 1.3 }).size, 1.3);
  assert.equal(dec({ type: 'cart', size: 1 }).size, undefined);
  assert.equal(dec({ type: 'bales' }).size, undefined);
  for (const bad of [{ type: 'cart', size: 1.31 }, { type: 'cart', size: .9 }, { type: 'bales', size: '1.2' }, { type: 'campfire', size: 1.2 }]) {
    assert.throws(() => dec(bad));
  }
  const d = decodeSets(source([{ type: 'cart', x: 1, y: 1, size: 1.25 }]));
  assert.deepEqual(decodeSets(d), d, 'a decoded source decodes to itself');
});

test('thatched sheds are straw with pale cut eaves and a steeper roof; board roofs keep their look', () => {
  const on = prepareSets(source(), flat), off = prepareSets(source(), flat, OFF);
  const roles = (plan, i) => new Set(ofItem(plan, 'solids', i).map(r => r.role));
  for (const i of [0, 1]) {
    assert(roles(on, i).has('thatchStraw') && roles(on, i).has('thatchCut'));
    assert(!roles(on, i).has('thatch'));
    const top = plan => Math.max(...ofItem(plan, 'solids', i).filter(r => r.op === 'quad').flatMap(r => r.pts.map(p => p.y)));
    assert(Math.abs(top(on) - top(off) - (S.thatchRidge - S.shedRidge)) < 1e-9, 'the ridge rises by the extra pitch');
    assert(S.thatchRidge / S.shedRidge <= 1.3 && S.thatchThick / .26 <= 1.31, 'at most 1.3 times the old size');
  }
  assert.deepEqual(ofItem(on, 'solids', 2), ofItem(off, 'solids', 2));
  const [sr, sg, sb] = SETS_ART.palette.thatchStraw, [cr, cg, cb] = SETS_ART.palette.thatchCut, [tr, tg, tb] = SETS_ART.palette.thatch;
  assert(sr + sg + sb > tr + tg + tb, 'straw is lighter than the old thatch');
  assert(cr + cg + cb > sr + sg + sb, 'the cut ends are paler than the slopes');
  assert(sr > sb * 1.6, 'straw is warm');
});

test('a wall stack has rows of equal length, stands straight, and its footprint matches', () => {
  assert.deepEqual(setsWallRows(22, 6), [6, 6, 6, 4]);
  assert.deepEqual(setsWallRows(18, 6), [6, 6, 6]);
  const wall = { type: 'bales', x: 0, y: 0, yaw: 0, count: 66, stack: 'wall', width: 6 };
  const item = decodeSets({ schema: 'kz-sets/0.1', items: [wall] }).items[0];
  assert.deepEqual(footprintOf(item), [6 * S.balePitch, 3 * S.baleRankPitch]);
  const plan = prepareSets({ schema: 'kz-sets/0.1', items: [wall] }, flat);
  assert.equal(plan.bales.length, 66);
  const heights = [...new Set(plan.bales.map(b => Math.round((b.y - 5) * 1000)))].sort((a, b) => a - b);
  assert.deepEqual(heights, [0, 1, 2, 3].map(r => Math.round((S.baleDiameter / 2 + r * S.baleDiameter) * 1000)));
  // Each bale above the first row stands on one below it.
  const key = b => `${b.x.toFixed(3)},${b.z.toFixed(3)}`;
  const byRow = new Map();
  for (const b of plan.bales) {
    const r = Math.round((b.y - 5 - S.baleDiameter / 2) / S.baleDiameter);
    if (!byRow.has(r)) byRow.set(r, new Set());
    byRow.get(r).add(key(b));
  }
  for (let r = 1; r < 4; r++) for (const k of byRow.get(r)) assert(byRow.get(r - 1).has(k), `bale ${k} in row ${r} has nothing under it`);
});

test('the stack keys stay off pyramids and are checked', () => {
  const decoded = decodeSets(source([{ type: 'bales', x: 1, y: 1, count: 30, stack: 'wall', width: 5 }]));
  assert.equal(decoded.items[3].stack, undefined);
  assert.equal(decoded.items.at(-1).stack, 'wall');
  assert.deepEqual(decodeSets(decoded), decoded, 'a decoded source decodes to itself');
  assert.equal(decodeSets(source([{ type: 'bales', x: 1, y: 1, stack: 'pyramid' }])).items.at(-1).stack, undefined);
  for (const bad of [{ stack: 'cone' }, { width: 5 }, { stack: 'wall', width: 1 }, { stack: 'wall', width: 13 }, { stack: 'wall', width: 4.5 }]) {
    assert.throws(() => decodeSets(source([{ type: 'bales', x: 1, y: 1, ...bad }])));
  }
});

test('banners are built as nobori: the cloth beside a pole and crossbar the overlooks can see, a sixth of the height wide and lit as thin cloth; awnings get a dark valance', () => {
  const on = prepareSets(source(), flat), off = prepareSets(source(), flat, OFF);
  const banner = 4, awning = 5, ridge = 6, height = 5, top = 5 + height - .06, drop = height * S.noboriDrop;
  const width = Math.max(S.bannerCloth, height * S.noboriWidth), x0 = S.noboriPole + .01; // the cloth begins at the pole's face
  const cloth = ofItem(on, 'cloth', banner);
  assert.equal(cloth.length, 18, 'six rows of three');
  assert(cloth.every(r => r.role === 'cloth' && r.lift === S.noboriLift), 'plain cloth, with a lift');
  assert(ofItem(off, 'cloth', banner).every(r => r.role === 'cloth' && r.lift === undefined), 'main\'s cloth has no lift');
  // Beside the pole, not across it: every point lies on one side of the pole's axis, in one vertical plane, from the
  // pole's face to one width beyond it.
  const { x: cx, z: cz } = on.items[banner];
  const pts = cloth.flatMap(r => r.pts);
  const far = pts.reduce((a, p) => (Math.hypot(p.x - cx, p.z - cz) > Math.hypot(a.x - cx, a.z - cz) ? p : a));
  const dir = [(far.x - cx) / Math.hypot(far.x - cx, far.z - cz), (far.z - cz) / Math.hypot(far.x - cx, far.z - cz)];
  for (const p of pts) {
    const along = (p.x - cx) * dir[0] + (p.z - cz) * dir[1], across = (p.x - cx) * dir[1] - (p.z - cz) * dir[0];
    assert(along > x0 - .001 && along < x0 + width + 1e-9 && Math.abs(across) < 1e-9, `point ${p.x},${p.z} off the cloth's plane`);
  }
  assert(Math.abs(Math.hypot(far.x - cx, far.z - cz) - (x0 + width)) < 1e-9);
  const ys = pts.map(p => p.y);
  assert(Math.abs(Math.max(...ys) - top) < 1e-9 && Math.abs(Math.min(...ys) - (top - drop)) < 1e-9);
  // Held at the head and along the pole: only points below the head and away from the pole move in the wind.
  for (const p of pts) {
    const along = (p.x - cx) * dir[0] + (p.z - cz) * dir[1];
    if (Math.abs(p.y - top) < 1e-9 || along < x0 + .001) assert.equal(p.w[0], 0);
  }
  assert(pts.some(p => p.w[0] > .29), 'the free corner moves');
  // A pole the overlooks can see: 2.5 times main's thickness at the foot (18 cm across; main's 7 cm and the first nobori's 9 cm
  // were under a pixel from 100 m, and the cloth read as a board hanging in the air), rising above the cloth, with a dark
  // crossbar at the head that overhangs both sides; the cloth hanging lower, so that less of the pole stands bare under it;
  // and the far banner the same cloth as the near one.
  const poles = plan => ofItem(plan, 'solids', banner).filter(r => r.op === 'pole' && r.role === 'woodDark');
  const upright = plan => poles(plan).find(r => r.ax === r.bx && r.az === r.bz);
  assert(upright(on).r0 === S.noboriPole && upright(on).r0 / upright(off).r0 > 2.2 && upright(on).r0 / upright(off).r0 < 3);
  assert(Math.abs(upright(on).by - (5 + height + S.noboriTop)) < 1e-9, 'the pole rises above the cloth');
  const crossbar = poles(on).find(r => r.ay === r.by && (r.ax !== r.bx || r.az !== r.bz));
  assert(crossbar && crossbar.r0 === S.noboriBar && Math.abs(crossbar.ay - (5 + height - .04)) < 1e-9, 'a dark crossbar at the head');
  const farCloth = ofItem(on, 'farSolids', banner).find(r => r.op === 'quad');
  const span = q => q.pts.map(p => Math.hypot(p.x - cx, p.z - cz));
  assert(Math.abs(Math.min(...span(farCloth)) - x0) < 1e-9 && Math.abs(Math.max(...span(farCloth)) - (x0 + width)) < 1e-9);
  assert(Math.abs(Math.max(...farCloth.pts.map(p => p.y)) - top) < 1e-9);
  // The lift reaches the cloth's vertices: the banner's only; nothing else's, and nothing with the flag at 0.
  const lifts = plan => Array.from(buildSetsGeometries(plan).clothNear.attributes.aSetsLift.array);
  assert.equal(lifts(on).filter(v => v === S.noboriLift).length, 18 * 6);
  assert(lifts(on).every(v => v === 0 || v === S.noboriLift));
  assert(lifts(off).every(v => v === 0));
  // Awnings: the dark valance (W2c-41) stays.
  const valance = plan => ofItem(plan, 'cloth', awning).filter(r => r.role === 'clothBand').length;
  assert.equal(valance(on), 2);
  assert.equal(valance(off), 0);
  assert.deepEqual(ofItem(on, 'cloth', ridge), ofItem(off, 'cloth', ridge));
  // The palette has the valance colour, and it is dark against the cloth.
  const sum = c => c[0] + c[1] + c[2];
  assert(sum(SETS_ART.palette.clothBand) * 3 < sum(SETS_ART.palette.cloth));
});

test('wide awnings retain their indigo panels at distance and stay pinned to the trim in wind', () => {
  const awning = (width, query = '') => prepareSets({ schema: 'kz-sets/0.1', items: [
    { type: 'tent', x: 0, y: 0, yaw: 25, style: 'awning', size: [width, 6] },
  ] }, flat, setsLook(query));
  const canopy = plan => plan.cloth.filter(r => r.role !== 'clothBand');
  const far = plan => plan.farSolids.filter(r => r.op === 'quad');
  const edge = p => [p.x, p.y, p.z];
  for (const w of [5, 6.5, 7.99]) {
    const plain = awning(w);
    assert.equal(canopy(plain).length, 12);
    assert(canopy(plain).every(q => q.role === 'cloth'));
    assert.deepEqual(far(plain).map(q => q.role), ['cloth']);
  }
  for (const [w, n] of [[8, 6], [11, 8], [12, 8]]) {
    const plan = awning(w), near = canopy(plan), distant = far(plan);
    assert.equal(near.length, n * 3);
    assert.equal(distant.length, n);
    for (let i = 0; i < n; i++) {
      const column = [near[i], near[n + i], near[2 * n + i]];
      assert.equal(distant[i].role, i % 2 ? 'clothDye' : 'cloth');
      assert(column.every(q => q.role === distant[i].role));
      const seam = [...column[2].pts.slice(0, 2), ...column[0].pts.slice(2)];
      assert(seam.every(p => p.w[0] === 0), 'the front and back edges meet the stationary trim');
      assert.deepEqual(seam.map(edge), distant[i].pts.map(edge));
      assert(column[1].pts.some(p => p.w[0] > 0), 'the canopy still moves');
      if (i) assert.deepEqual(near[i - 1].pts[1], near[i].pts[0], 'adjacent panels share wind and position');
    }
    const off = awning(w, '?awningstripes=0');
    assert.equal(off.cloth.filter(q => q.role === 'clothBand').length, 2);
    assert.equal(canopy(off).length, 12);
    assert(canopy(off).every(q => q.role === 'cloth'));
    assert.deepEqual(far(off).map(q => q.role), ['cloth']);
    assert.deepEqual(plan.circles, off.circles);
    assert(!awning(w, '?clothband=0').cloth.some(q => q.role === 'clothDye'));
  }
  const sum = c => c[0] + c[1] + c[2];
  assert(sum(SETS_ART.palette.clothDye) * 3 < sum(SETS_ART.palette.cloth));
});

test('a larger piece is seated by the ground under its own corners: the size is applied once, not twice', () => {
  const k = 1.3, lift = 1;
  const deck = (item, outside) => prepareSets({ schema: 'kz-sets/0.1', items: [item] }, { ...flat, heightAt: (x, z) => 5 + (outside(x, z) ? lift : 0) }).items[0].deck;
  // Ground a little past the piece's own extent is a metre higher; ground under it is level. The piece must not feel it.
  const bales = { type: 'bales', x: 0, y: 0, yaw: 0, count: 66, stack: 'wall', width: 6, size: k };
  const fp = footprintOf(decodeSets({ schema: 'kz-sets/0.1', items: [bales] }).items[0]);
  assert.equal(deck(bales, (x, z) => Math.abs(x) > fp[0] / 2 + .05 || Math.abs(z) > fp[1] / 2 + .05), 5);
  // The cart's farthest corner (the shaft's tip, 2.925 m from its place at size 1).
  const cart = { type: 'cart', x: 0, y: 0, yaw: 0, load: 'bales', size: k };
  assert.equal(deck(cart, (x, z) => Math.hypot(x, z) > 2.926 * k + .05), 5);
  // And the ground under a corner still counts: a metre higher right at the corner lifts the piece.
  assert(deck(cart, (x, z) => Math.hypot(x, z) > 2.926 * k - .3) > 5);
});

test('a short top row of a wall stack keeps the columns of the rows below it: no bale hangs half a column off', () => {
  // 23 bales, 6 wide: the stack is laid in ranks, and a rank whose last row is short (5 over 6) would, centred, sit half a
  // column off the row below it.
  const plan = prepareSets({ schema: 'kz-sets/0.1', items: [{ type: 'bales', x: 0, y: 0, yaw: 0, count: 23, stack: 'wall', width: 6 }] }, flat);
  assert.equal(plan.bales.length, 23);
  const near = (a, b) => Math.abs(a - b) < 1e-6, round = v => Math.round(v * 1e4) / 1e4;
  const ranks = new Map();
  for (const b of plan.bales) {
    const rank = ranks.get(round(b.z)) ?? new Map();
    rank.set(round(b.y), [...(rank.get(round(b.y)) ?? []), b]);
    ranks.set(round(b.z), rank);
  }
  let shortRows = 0;
  for (const rank of ranks.values()) {
    const rows = [...rank.entries()].sort((p, q) => p[0] - q[0]).map(([, row]) => row);
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].length < rows[i - 1].length) shortRows++;
      for (const b of rows[i]) assert(rows[i - 1].some(u => near(u.x, b.x)), `a bale of row ${i} rests on one of the row below`);
    }
  }
  assert(shortRows >= 1, 'the stack has a short row to test');
});

test('toriibold: thicker posts and beams in proportion to the width; at 0 the torii are the ones main made', () => {
  const torii = { schema: 'kz-sets/0.1', items: [
    { type: 'torii', x: 0, y: 0, yaw: 140, width: 5, color: 'vermilion' },
    { type: 'torii', x: 20, y: 0, yaw: 0, width: 3 },
    { type: 'torii', x: 40, y: 0, yaw: 90, width: 2 },
  ] };
  // The digest of these three torii on dist/valley/kamakura-sets.js before W2c-42.
  assert.equal(digest(prepareSets(torii, flat, OFF)), 'cf407780d21658dd');
  const radii = plan => plan.circles.map(c => Math.round(c.r * 1000) / 1000);
  assert.deepEqual(radii(prepareSets(torii, flat, OFF)), [0.19, 0.19, 0.156, 0.156, 0.14, 0.14]);
  // On: a 5 m torii has 0.5 m posts (0.32 m before); the smallest keeps its size.
  assert.deepEqual(radii(prepareSets(torii, flat)), [0.28, 0.28, 0.18, 0.18, 0.14, 0.14]);
  // The beams keep to the posts: on, a 5 m torii's top lintel is 0.35 m deep and its tie beam 0.225 m (0.16 m and 0.11 m before).
  const beams = plan => ofItem(plan, 'solids', 0).filter(r => r.op === 'box').map(r => [Math.round(r.w * 100) / 100, Math.round(r.h * 1000) / 1000]);
  assert.deepEqual(beams(prepareSets(torii, flat, OFF)), [[7.8, 0.16], [6.2, 0.11]]);
  assert.deepEqual(beams(prepareSets(torii, flat)), [[7.8, 0.35], [6.2, 0.225]]);
  assert.notEqual(digest(prepareSets(torii, flat)), digest(prepareSets(torii, flat, OFF)));
});

// (W2c-46) The raked sun shade and the stout wheels of a larger cart, for the camp the overlook sees from 160 m.
test('a shade is plain linen raked low in front and high at the back; &campshade=0 builds the awning it replaced', () => {
  const item = { type: 'tent', x: 3, y: 4, yaw: 160, style: 'shade', size: [12, 6] };
  assert.equal(decodeSets({ schema: 'kz-sets/0.1', items: [item] }).items[0].style, 'shade');
  const plan = prepareSets({ schema: 'kz-sets/0.1', items: [item] }, flat);
  const cloth = plan.cloth.filter(q => q.role === 'cloth' || q.role === 'clothShade' || q.role === 'clothDye');
  assert(cloth.length > 0);
  assert(!plan.cloth.some(q => q.role === 'clothDye'), 'no indigo stripes: the shade is linen');
  assert(cloth.some(q => q.role === 'clothShade') && cloth.some(q => q.role === 'cloth'), 'sewn widths of linen, every other one a shade darker');
  // The legs: front pair (local -Z, toward the yaw) at shadeFront, back pair at shadeBack.
  const legTops = plan.solids.filter(r => r.op === 'pole' && Math.abs(r.ax - r.bx) < 1e-9 && Math.abs(r.az - r.bz) < 1e-9).map(r => Math.max(r.ay, r.by));
  const deck = plan.items[0].deck;
  assert(legTops.some(y => Math.abs(y - deck - S.shadeFront) < 1e-6), 'front legs at the low edge');
  assert(legTops.some(y => Math.abs(y - deck - S.shadeBack) < 1e-6), 'back legs at the high edge');
  assert(S.shadeBack - S.shadeFront >= 1.4, 'raked enough to show its top to a viewer in front');
  // Off: the same piece as an awning of the same size, to the record.
  const off = prepareSets({ schema: 'kz-sets/0.1', items: [item] }, flat, { ...SETS_LOOK, shade: false });
  const awning = prepareSets({ schema: 'kz-sets/0.1', items: [{ ...item, style: 'awning' }] }, flat);
  assert.equal(digest(off), digest(awning));
  assert.throws(() => decodeSets({ schema: 'kz-sets/0.1', items: [{ ...item, style: 'canopy' }] }));
});

test('a larger cart has stout dark wheels; an unsized cart and &cartwheel=0 keep the slim ones', () => {
  const wheels = (item, look) => prepareSets({ schema: 'kz-sets/0.1', items: [item] }, flat, look).solids.filter(r => r.op === 'wheel');
  const big = wheels({ type: 'cart', x: 0, y: 0, load: 'bales', size: 1.3 });
  assert.equal(big.length, 2);
  for (const w of big) {
    assert.equal(w.role, 'woodDark');
    assert.deepEqual([w.rim, w.tread, w.spoke, w.hub], [S.boldRim, S.boldTread, S.boldSpoke, S.boldHub]);
    // The drawn rim is over 20 cm: from the overlook (7.5 pixels a metre) the wheel reads as a dark ring, not a hairline.
    assert(w.rim * w.s >= .19, `rim ${w.rim * w.s} m`);
  }
  for (const w of [...wheels({ type: 'cart', x: 0, y: 0, load: 'bales' }), ...wheels({ type: 'cart', x: 0, y: 0, size: 1.3 }, { ...SETS_LOOK, cartWheel: false })]) {
    assert.equal(w.role, 'wood');
    assert.equal(w.rim, undefined);
  }
  // The kit builds the stout wheel: its rim's inner radius is smaller than the slim wheel's at the same size.
  const radii = look => {
    const g = buildSetsGeometries(prepareSets({ schema: 'kz-sets/0.1', items: [{ type: 'cart', x: 0, y: 0, size: 1.3 }] }, flat, look)).solidNear;
    return g.attributes.position.count;
  };
  assert.equal(radii(SETS_LOOK), radii({ ...SETS_LOOK, cartWheel: false }), 'the same vertex count: only the proportions change');
});

// (W2c-46) Fuchu's market and camp banners, as the overlook must read them (120 m and 35 m off).
test('a market awning is raked like the shade, in strips of indigo and linen; &marketshade=0 builds the flat awning', () => {
  const item = { type: 'tent', x: 3, y: 4, yaw: 200, style: 'market', size: [5, 3.5] };
  assert.equal(decodeSets({ schema: 'kz-sets/0.1', items: [item] }).items[0].style, 'market');
  const plan = prepareSets({ schema: 'kz-sets/0.1', items: [item] }, flat);
  const panels = plan.cloth.filter(q => q.role === 'cloth' || q.role === 'clothDye');
  const dyed = panels.filter(q => q.role === 'clothDye').length, linen = panels.filter(q => q.role === 'cloth').length;
  assert(dyed > 0 && dyed === linen, `as many indigo strips as linen (${dyed}, ${linen})`);
  assert(!plan.cloth.some(q => q.role === 'clothShade'), 'no darker linen widths: the strips are the pattern');
  // Strips about a metre wide, an even count: 6 on 5 m.
  assert.equal(2 * Math.max(1, Math.round(5 / (2 * S.marketStripe))), 6);
  const legTops = plan.solids.filter(r => r.op === 'pole' && Math.abs(r.ax - r.bx) < 1e-9 && Math.abs(r.az - r.bz) < 1e-9).map(r => Math.max(r.ay, r.by));
  const deck = plan.items[0].deck;
  assert(legTops.some(y => Math.abs(y - deck - S.shadeFront) < 1e-6), 'front legs at the shade\'s low edge');
  assert(legTops.some(y => Math.abs(y - deck - S.shadeBack) < 1e-6), 'back legs at the shade\'s high edge');
  // The far LOD keeps the strips' boundaries.
  assert(plan.farSolids.filter(q => q.role === 'clothDye').length > 0);
  const off = prepareSets({ schema: 'kz-sets/0.1', items: [item] }, flat, { ...SETS_LOOK, market: false });
  assert.equal(digest(off), digest(prepareSets({ schema: 'kz-sets/0.1', items: [{ ...item, style: 'awning' }] }, flat)));
  // A shade stays plain linen with the market look on.
  const shade = prepareSets({ schema: 'kz-sets/0.1', items: [{ ...item, style: 'shade' }] }, flat);
  assert(!shade.cloth.some(q => q.role === 'clothDye'));
});

test('a banner with crest hikiryo draws two dark bars across its cloth; without the key or at &bannercrest=0 the plain nobori', () => {
  const item = { type: 'banner', x: 0, y: 0, height: 4.5, crest: 'hikiryo' };
  assert.equal(decodeSets({ schema: 'kz-sets/0.1', items: [item] }).items[0].crest, 'hikiryo');
  assert.equal(decodeSets({ schema: 'kz-sets/0.1', items: [{ ...item, crest: undefined }] }).items[0].crest, undefined);
  assert.throws(() => decodeSets({ schema: 'kz-sets/0.1', items: [{ ...item, crest: 'mon' }] }));
  const plan = prepareSets({ schema: 'kz-sets/0.1', items: [item] }, flat);
  const bars = plan.cloth.filter(q => q.role === 'clothBand'), cloth = plan.cloth.filter(q => q.role === 'cloth');
  // Three columns across, two bar rows, six cloth rows.
  assert.equal(bars.length, 3 * S.noboriCrestBars.length);
  assert.equal(cloth.length, 3 * (S.noboriCrestRows.length - 1 - S.noboriCrestBars.length));
  for (const q of plan.cloth) assert.equal(q.lift, S.noboriLift, 'the bars take the cloth\'s soft light too');
  // Each bar is a tenth of the cloth's drop: 0.35 m on a 4.5 m banner, some 9 pixels from fuchu's overlook 35 m off.
  for (const j of S.noboriCrestBars) assert(Math.abs(S.noboriCrestRows[j] - S.noboriCrestRows[j - 1] - .1) < 1e-9);
  const plain = { type: 'banner', x: 0, y: 0, height: 4.5 };
  assert.equal(digest(prepareSets({ schema: 'kz-sets/0.1', items: [item] }, flat, { ...SETS_LOOK, crest: false })),
    digest(prepareSets({ schema: 'kz-sets/0.1', items: [plain] }, flat)));
  assert(!prepareSets({ schema: 'kz-sets/0.1', items: [plain] }, flat).cloth.some(q => q.role === 'clothBand'));
});

test('a thatched shed with courses lays each slope in bands, every second one darker; without the key or at &thatchcourses=0 one plain slope (W2c-46)', () => {
  const shed = { type: 'shed', x: 0, y: 0, yaw: 150, size: [8, 4.5], roof: 'thatch', wall: 'back' };
  const banded = { ...shed, courses: 5 };
  const wrap = item => ({ schema: 'kz-sets/0.1', items: [item] });
  assert.equal(decodeSets(wrap(banded)).items[0].courses, 5);
  assert.equal(decodeSets(wrap(shed)).items[0].courses, undefined);
  assert.equal(decodeSets(wrap({ ...shed, courses: 0 })).items[0].courses, 0);
  for (const bad of [-1, S.thatchCoursesMax + 1, 2.5, '5', null]) assert.throws(() => decodeSets(wrap({ ...shed, courses: bad })), `courses ${bad}`);
  assert.throws(() => decodeSets(wrap({ type: 'bales', x: 0, y: 0, count: 10, courses: 3 })), 'only a shed takes courses');
  const slopes = plan => plan.solids.filter(r => r.op === 'quad' && r.role === 'thatchStraw');
  const plain = prepareSets(wrap(shed), flat), laid = prepareSets(wrap(banded), flat);
  assert.equal(slopes(plain).length, 2, 'one quad on each side');
  assert.equal(slopes(laid).length, 10, 'five bands on each side');
  // Per side the bands alternate between the slope's own tint and the darker course tone.
  const base = slopes(plain)[0].tint;
  for (const side of [0, 1]) {
    const tints = slopes(laid).slice(side * 5, side * 5 + 5).map(r => r.tint);
    tints.forEach((t, j) => assert(Math.abs(t - (j % 2 ? base * S.thatchCourseTone : base)) < 1e-9, `band ${j} of side ${side}: ${t}`));
  }
  // The bands tile the slope: their rings of corners meet edge to edge from eave to ridge, none above the plain slope's ridge.
  const top = plan => Math.max(...slopes(plan).flatMap(r => r.pts.map(q => q.y)));
  const low = plan => Math.min(...slopes(plan).flatMap(r => r.pts.map(q => q.y)));
  assert(Math.abs(top(laid) - top(plain)) < 1e-9 && Math.abs(low(laid) - low(plain)) < 1e-9, 'the roof keeps its height and its eaves');
  // Only the roof changes: the same colliders, and the same pieces other than the bands.
  assert.deepEqual(laid.circles, plain.circles);
  const without = plan => plan.solids.filter(r => !(r.op === 'quad' && r.role === 'thatchStraw'));
  assert.deepEqual(without(laid), without(plain));
  // Off, or with the board roof, the plan is the plain one to the byte.
  assert.equal(digest(prepareSets(wrap(banded), flat, { ...SETS_LOOK, courses: false })), digest(plain));
  assert.equal(digest(prepareSets(wrap(banded), flat, { ...SETS_LOOK, thatch: false })), digest(prepareSets(wrap(shed), flat, { ...SETS_LOOK, thatch: false })));
  const board = { ...shed, roof: 'board' };
  assert.equal(digest(prepareSets(wrap({ ...board, courses: 5 }), flat)), digest(prepareSets(wrap(board), flat)));
  // A single band is the plain slope.
  assert.equal(digest(prepareSets(wrap({ ...shed, courses: 1 }), flat)), digest(plain));
});

test('thatch courses: the bands of a slope meet edge to edge from eave to ridge and face as the plain slope does, for any count and either ridge direction (W2c-46)', () => {
  const wrap = item => ({ schema: 'kz-sets/0.1', items: [item] });
  const slopes = plan => plan.solids.filter(r => r.op === 'quad' && r.role === 'thatchStraw');
  const key = p => [p.x, p.y, p.z].map(v => v.toFixed(6)).join();
  const edge = (r, top) => r.pts.slice().sort((a, b) => top ? b.y - a.y : a.y - b.y).slice(0, 2).map(key).sort().join('|');
  const normal = r => {
    const [a, b, c] = r.pts, u = [b.x - a.x, b.y - a.y, b.z - a.z], v = [c.x - a.x, c.y - a.y, c.z - a.z];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], m = Math.hypot(...n);
    return n.map(x => x / m);
  };
  for (const size of [[8, 4.5], [4.5, 6.5]]) { // wider than deep, and deeper than wide (a shed is 4-16 by 2.5-7 m)
    const shed = { type: 'shed', x: 0, y: 0, yaw: 150, size, roof: 'thatch', wall: 'back' };
    const plain = slopes(prepareSets(wrap(shed), flat));
    for (const courses of [2, 5, S.thatchCoursesMax]) {
      const all = slopes(prepareSets(wrap({ ...shed, courses }), flat));
      assert.equal(all.length, 2 * courses, `size ${size}, courses ${courses}`);
      for (const side of [0, 1]) {
        const bands = all.slice(side * courses, (side + 1) * courses), n0 = normal(plain[side]);
        assert(n0[1] > 0, 'the plain slope faces up');
        for (const [j, band] of bands.entries()) {
          const n = normal(band);
          assert(n[0] * n0[0] + n[1] * n0[1] + n[2] * n0[2] > 0.999, `size ${size}, courses ${courses}, side ${side}: band ${j} faces another way`);
          if (j) assert.equal(edge(bands[j - 1], true), edge(band, false), `size ${size}, courses ${courses}, side ${side}: band ${j - 1} does not meet band ${j}`);
        }
        assert.equal(edge(bands[0], false), edge(plain[side], false), 'the first band starts at the plain slope\'s eave');
        assert.equal(edge(bands[courses - 1], true), edge(plain[side], true), 'the last band ends at the plain slope\'s ridge');
      }
    }
  }
});
