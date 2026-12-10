// W2c-41: looks added to the set pieces after main, each behind its own flag: thatched sheds in straw (&shedthatch),
// bale stacks built as walls (&balewall, only where a map asks for `stack: 'wall'`), a dark band on banners and
// awnings (&clothband), and carts and bale stacks built up to 1.3 times larger (&setsize, where a map gives `size`).
// With every flag at 0 the plan is the one main made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SETS as S, SETS_LOOK, decodeSets, footprintOf, prepareSets, setsLook, setsWallRows } from '../dist/valley/kamakura-sets.js';
import { SETS_ART, buildSetsGeometries } from '../dist/valley/kamakura-sets-kit.js';

const flat = { bounds: { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 }, heightAt: () => 5, waterAt: () => 0, slopeAt: () => 0, walkable: () => true };
const OFF = Object.freeze({ thatch: false, baleWall: false, cloth: false, size: false });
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
  const ON = { thatch: true, baleWall: true, cloth: true, size: true };
  assert.deepEqual(setsLook(''), ON);
  assert.deepEqual(setsLook('?shedthatch=0&balewall=0&clothband=0&setsize=0'), OFF);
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
  const wheel = plan => buildSetsGeometries(plan).solidNear.attributes.position.count;
  assert.equal(wheel(one({ type: 'cart', x: 0, y: 0, size: k })), wheel(one({ type: 'cart', x: 0, y: 0 })));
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

test('banners get a dark head band and a stouter pole; awnings a dark valance', () => {
  const on = prepareSets(source(), flat), off = prepareSets(source(), flat, OFF);
  const banner = 4, awning = 5, ridge = 6;
  const bandOn = ofItem(on, 'cloth', banner).filter(r => r.role === 'clothBand');
  assert.equal(bandOn.length, 2, 'the top row of the cloth, both columns');
  assert(bandOn.every(r => Math.min(...r.pts.map(p => p.y)) > 5 + 5 * (1 - S.bannerDrop / 2)), 'the band is at the head');
  assert.equal(ofItem(on, 'cloth', banner).length, ofItem(off, 'cloth', banner).length);
  assert.deepEqual(ofItem(on, 'farSolids', banner), ofItem(off, 'farSolids', banner), 'the far banner is unchanged');
  const pole = plan => ofItem(plan, 'solids', banner).find(r => r.op === 'pole' && r.role === 'woodDark');
  assert(pole(on).r0 > pole(off).r0 && pole(on).r0 / pole(off).r0 <= 1.3);
  const valance = plan => ofItem(plan, 'cloth', awning).filter(r => r.role === 'clothBand').length;
  assert.equal(valance(on), 2);
  assert.equal(valance(off), 0);
  assert.deepEqual(ofItem(on, 'cloth', ridge), ofItem(off, 'cloth', ridge));
  // The palette has the band colour, and it is dark against the cloth.
  const sum = c => c[0] + c[1] + c[2];
  assert(sum(SETS_ART.palette.clothBand) * 3 < sum(SETS_ART.palette.cloth));
  assert(buildSetsGeometries(on).clothNear);
});
