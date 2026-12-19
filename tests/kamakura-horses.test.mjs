// W2c-26: horses (pack trains, riders, standing horses, handlers, dust) — pure rules, kit, view and shader text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from '../dist/vendor/three.module.min.js';
import { HORSES as H, HORSE_RIG, HORSE_GAITS, HORSE_LOADS, validateHorses, horsesEnabled, horseDustEnabled, horsesPolicy, prepareHorses, sampleHorse,
  horseDistanceScale, riderFarSizeEnabled, riderBrightEnabled,
  horsePose, applyHorsePosePoint, ropeHandShift, gaitForSpeed, strideForGait, horseHandlerSpots, createHorseDustBuffer, sampleHorseDust, horseCircles,
  HORSE_POSE_GLSL } from '../dist/valley/kamakura-horses.js';
import { horseGeometry, horseLoadGeometry, horseRiderGeometry, horseFarExtraGeometry } from '../dist/valley/kamakura-horses-kit.js';
import { createKamakuraHorses, installHorsesShader, installHorsesDustShader, HORSES_ATTRIBUTE_SLOTS, HORSES_VERTEX_PARS, HORSES_VERTEX_STATE,
  HORSES_VERTEX_NORMAL, HORSES_VERTEX_POSITION, HORSES_VERTEX_SHADOW, HORSES_VERTEX_COLOR, HORSES_DUST_VERTEX, HORSES_DUST_PROJECT, HORSES_DUST_FRAGMENT_PARS,
  HORSES_DUST_FRAGMENT } from '../dist/valley/kamakura-horses-view.js';
import { prepareFlight, sampleFlight } from '../dist/valley/kamakura-people.js';
import { buildColliders } from '../dist/valley/collision.js';
import { expand, balanced, glslLint } from './helpers/kamakura-glsl-lint.mjs';

const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
const BOUNDS = { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 };
function terrain(height = () => 0, extra = {}) { return { bounds: BOUNDS, heightAt: height, waterAt: () => 0, walkable: () => true, ...extra }; }
const straight = (length = 400, width = 4) => ({ route_id: 'k', name: 'k', kind: 'kaido', width_m: width, xyz_m: [[0, 0, 0], [0, length, 0]] });
const config = () => ({
  trains: [{ road: 'kaido', count: 3, size: [1, 3], speed: .9, load: 'bales', handler: true, reverse: false }],
  riders: [{ road: 'kaido', count: 2, size: [3, 6], speed: 7, reverse: false }],
  standing: [{ x: 12.5, y: 40, yaw: 90, pose: 'stand', load: 'none', rider: false }],
});
function context(horses = config(), { search = '?debug=1', roads = { kaido: straight() }, ground = terrain(), quality = 'standard' } = {}) {
  return { data: { meta: { horses }, roads }, search, quality, terrain: ground, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    colliders: buildColliders({ bounds: BOUNDS }) };
}

test('validation: every key, type, range and limit; defaults filled; one Japanese message', () => {
  const ok = validateHorses(config());
  assert.equal(ok.trains[0].load, 'bales'); assert.equal(ok.riders.length, 1); assert.equal(ok.standing[0].pose, 'stand');
  assert.equal(validateHorses(undefined), null); assert.equal(validateHorses(null), null);
  const d = validateHorses({ trains: [{ road: 'kaido', count: 1, size: [2, 2], speed: 1 }], standing: [{ x: 0, y: 0 }] });
  assert.deepEqual([d.trains[0].load, d.trains[0].handler, d.trains[0].reverse], ['bales', true, false]);
  assert.deepEqual([d.standing[0].yaw, d.standing[0].pose, d.standing[0].load, d.standing[0].rider], [0, 'stand', 'none', false]);
  assert.deepEqual(validateHorses({}), { trains: [], riders: [], standing: [], total: 0 });
  const bad = [
    c => c.extra = 1, c => c.trains = {}, c => c.riders = 'x', c => c.standing = null,
    c => c.trains[0].extra = 1, c => c.trains[0].road = '', c => c.trains[0].road = 3, c => c.trains[0].count = 0, c => c.trains[0].count = 13,
    c => c.trains[0].count = 1.5, c => c.trains[0].size = [0, 2], c => c.trains[0].size = [3, 2], c => c.trains[0].size = [1, 5], c => c.trains[0].size = [1],
    c => c.trains[0].size = [1, 2.5], c => c.trains[0].speed = .39, c => c.trains[0].speed = 2.01, c => c.trains[0].speed = NaN, c => c.trains[0].speed = '1',
    c => c.trains[0].load = 'saddle', c => c.trains[0].load = 3, c => c.trains[0].handler = 1, c => c.trains[0].reverse = 'no',
    c => c.riders[0].extra = 1, c => c.riders[0].load = 'none', c => c.riders[0].count = 9, c => c.riders[0].count = 0, c => c.riders[0].size = [1, 9],
    c => c.riders[0].size = [4, 3], c => c.riders[0].speed = 2.4, c => c.riders[0].speed = 9.1, c => c.riders[0].speed = Infinity, c => c.riders[0].reverse = 0,
    c => c.riders[0].road = null,
    c => c.standing[0].extra = 1, c => c.standing[0].x = NaN, c => c.standing[0].y = Infinity, c => c.standing[0].y = '4', c => c.standing[0].yaw = NaN,
    c => c.standing[0].pose = 'walk', c => c.standing[0].load = 'cart', c => c.standing[0].rider = 'yes',
    c => { c.standing[0].rider = true; c.standing[0].pose = 'graze'; }, c => { c.standing[0].rider = true; c.standing[0].load = 'bales'; },
    c => c.trains = Array.from({ length: 5 }, () => c.trains[0]), c => c.riders = Array.from({ length: 5 }, () => c.riders[0]),
    c => c.standing = Array.from({ length: 61 }, () => c.standing[0]),
    c => { c.trains = Array.from({ length: 4 }, () => ({ road: 'kaido', count: 12, size: [4, 4], speed: 1 })); c.standing = [c.standing[0]]; },
  ];
  for (const mutate of bad) { const c = config(); mutate(c); assert.throws(() => validateHorses(c), /馬の指定が不正です/, mutate.toString()); }
  for (const v of [[], 'x', 3, true]) assert.throws(() => validateHorses(v), /馬の指定が不正です/);
  // exactly 120 after expansion is accepted
  const max = { trains: Array.from({ length: 2 }, () => ({ road: 'kaido', count: 12, size: [4, 4], speed: 1 })), standing: Array.from({ length: 24 }, () => ({ x: 0, y: 0 })) };
  assert.equal(validateHorses(max).total, 120);
  assert.throws(() => validateHorses({ ...max, standing: [...max.standing, { x: 0, y: 0 }] }), /馬の指定が不正です/, '121 horses');
});

test('a missing road switches only that entry off and is counted', () => {
  const c = config(); c.riders[0].road = 'nowhere';
  const p = prepareHorses(context(c));
  assert.equal(p.counts.switchedOff, 1); assert.equal(p.counts.riders, 0); assert(p.counts.trains > 0); assert.equal(p.counts.standing, 1);
  assert(p.horses.every(h => h.kind !== 'rider'));
  // patch paths are found like the travellers' roads
  const ctx = context(config(), { roads: {} }); ctx.data.patches = { paths: { kaido: straight() } };
  assert.equal(prepareHorses(ctx).counts.switchedOff, 0);
});

test('determinism: the same data gives the same horses, handlers and poses', () => {
  const pick = p => JSON.stringify(p.horses.map(h => [h.id, h.s0, h.side, h.scale, h.seed, h.coatIndex, h.loadCode, h.crest, h.laceIndex, h.x, h.z]).concat(p.handlers.map(h => [h.id, h.s0, h.side])));
  assert.equal(pick(prepareHorses(context())), pick(prepareHorses(context())));
  const coats = new Set(prepareHorses(context({ standing: Array.from({ length: 60 }, (_, i) => ({ x: i, y: 0 })) })).horses.map(h => h.coatIndex));
  assert(coats.size >= 6, 'a small palette is actually used');
});

test('spacing: 3.0 m inside a train, no overlap between trains or riders at several times', () => {
  const c = { trains: [{ road: 'kaido', count: 12, size: [4, 4], speed: 1.2 }], riders: [{ road: 'kaido', count: 8, size: [8, 8], speed: 7 }] };
  const ctx = context(c, { roads: { kaido: straight(2400, 4) } });
  const p = prepareHorses(ctx), out = {};
  for (const g of new Set(p.horses.filter(h => h.kind === 'train').map(h => h.group))) {
    const m = p.horses.filter(h => h.group === g);
    for (let i = 1; i < m.length; i++) assert(Math.abs(m[i - 1].s0 - m[i].s0 - 3) < 1e-9);
  }
  for (const time of [0, 7.3, 60, 333, 2000]) {
    const at = p.horses.map(h => ({ ...sampleHorse(h, time, ctx.terrain, null, out), group: h.group, kind: h.kind, alpha: out.alpha }));
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
      const a = at[i], b = at[j]; if (a.kind !== b.kind || a.alpha < .3 || b.alpha < .3) continue;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (a.group === b.group && a.kind === 'train') assert(d > 2.9, `train members ${d}`);
      else if (a.group === b.group) assert(d >= 1.5, `riders ${d}`);
      else assert(d >= 2.9, `groups ${a.group} ${b.group} ${d} at ${time}`);
    }
  }
  // riders: 3.5..6 m along the road inside a group, two abreast on a road 3 m or wider, single file on a narrow road
  const wide = prepareHorses(context({ riders: [{ road: 'kaido', count: 1, size: [6, 6], speed: 6 }] })).horses;
  assert(new Set(wide.map(h => Math.sign(h.side))).size === 2);
  for (const h of wide) assert(Math.abs(h.side) <= 4 / 2 - H.riderEdge + 1e-9);
  const narrow = prepareHorses(context({ riders: [{ road: 'kaido', count: 1, size: [4, 4], speed: 6 }] }, { roads: { kaido: straight(400, 2) } })).horses;
  for (let i = 1; i < narrow.length; i++) { const gap = narrow[i - 1].s0 - narrow[i].s0; assert(gap >= 3.5 - 1e-9 && gap <= 6 + 1e-9, `gap ${gap}`); }
});

test('wrap, fade at both ends and reverse', () => {
  const ctx = context({ trains: [{ road: 'kaido', count: 1, size: [1, 1], speed: 1, handler: false }] }, { roads: { kaido: straight(100) } });
  const h = prepareHorses(ctx).horses[0], out = {};
  const tEnd = (100 - h.s0 - .5) / h.speed + 100; // half a metre before the far end, one lap later
  sampleHorse(h, tEnd, ctx.terrain, null, out); assert(out.alpha < .05 && out.z < -99);
  sampleHorse(h, tEnd + 1, ctx.terrain, null, out); assert(out.alpha < .05 && out.z > -1, 'wrapped to the first point');
  sampleHorse(h, tEnd + 6.5, ctx.terrain, null, out); assert(Math.abs(out.alpha - .5) < 1e-6);
  sampleHorse(h, tEnd + 50, ctx.terrain, null, out); assert.equal(out.alpha, 1);
  const rev = prepareHorses(context({ trains: [{ road: 'kaido', count: 1, size: [1, 1], speed: 1, handler: false, reverse: true }] }, { roads: { kaido: straight(100) } })).horses[0];
  const a = sampleHorse(rev, 10, ctx.terrain, null, {}), b = sampleHorse(rev, 11, ctx.terrain, null, {});
  assert(b.z > a.z, 'reverse travels from the last point (north) to the first (south)');
  assert(Math.abs(Math.abs(a.yaw) - Math.PI) < 1e-9, 'faces south');
  const f = sampleHorse(h, 10, ctx.terrain, null, {}); assert(Math.abs(f.yaw) < 1e-9, 'forward faces north');
});

test('slope pitch along the heading, clamped to 20 degrees; ground height from the terrain', () => {
  const incline = terrain((x, z) => -z * .2);
  const fwd = prepareHorses(context({ trains: [{ road: 'kaido', count: 1, size: [1, 1], speed: 1, handler: false }] }, { ground: incline })).horses[0];
  const out = sampleHorse(fwd, 30, incline, null, {});
  assert(Math.abs(out.pitch - Math.atan(.2)) < 1e-6); assert(Math.abs(out.y + out.z * .2) < 1e-9);
  const back = prepareHorses(context({ trains: [{ road: 'kaido', count: 1, size: [1, 1], speed: 1, handler: false, reverse: true }] }, { ground: incline })).horses[0];
  assert(Math.abs(sampleHorse(back, 30, incline, null, {}).pitch + Math.atan(.2)) < 1e-6);
  const cliff = terrain((x, z) => -z * 3);
  assert(Math.abs(sampleHorse(fwd, 30, cliff, null, {}).pitch - 20 * Math.PI / 180) < 1e-9);
  const stand = prepareHorses(context({ standing: [{ x: 5, y: 10, yaw: 0 }] }, { ground: incline })).horses[0];
  assert(Math.abs(stand.pitch - Math.atan(.2)) < 1e-6); assert(Math.abs(stand.y - 2) < 1e-9);
});

test('courtesy: within 2.5 m of the hero a moving horse yields sideways, at most 1.2 m, and never jumps', () => {
  const ctx = context({ trains: [{ road: 'kaido', count: 1, size: [1, 1], speed: 1, handler: false }] });
  const h = prepareHorses(ctx).horses[0], base = sampleHorse(h, 40, ctx.terrain, null, {});
  const lean = H.courtesyBias + H.courtesySoft; // lateral offset from which the horse gives way completely
  for (let off = -3; off <= 3.0001; off += .01) {
    const hero = { pos: { x: base.x + off, z: base.z } }, s = sampleHorse(h, 40, ctx.terrain, hero, {});
    const shift = s.x - base.x;
    assert(Math.abs(shift) <= H.courtesyShift + 1e-9); assert.equal(s.z, base.z);
    if (Math.abs(off) >= H.courtesyRange) assert.equal(shift, 0);
    else if (Math.abs(off) >= lean) assert(Math.sign(shift) === -Math.sign(off), `away from the hero at ${off}`);
  }
  const ahead = sampleHorse(h, 40, ctx.terrain, { pos: { x: base.x, z: base.z - 1 } }, {});
  assert(ahead.x - base.x > 0, 'a hero straight ahead: the horse leans to its own (right) side');
  const standing = prepareHorses(context({ standing: [{ x: 0, y: 0 }] })).horses[0];
  assert.equal(sampleHorse(standing, 3, ctx.terrain, { pos: { x: .2, z: 0 } }, {}).x, 0, 'a standing horse keeps its place');
});

test('courtesy never teleports a horse: the position moves by at most 5 mm per millimetre of hero travel', () => {
  const ctx = context({ trains: [{ road: 'kaido', count: 1, size: [1, 1], speed: 1, handler: false }], riders: [{ road: 'kaido', count: 1, size: [1, 1], speed: 6 }] });
  const all = prepareHorses(ctx).horses, out = {}, prev = {};
  for (const h of all) {
    const base = sampleHorse(h, 40, ctx.terrain, null, {});
    let worst = 0, last = false;
    const probe = (hx, hz) => {
      sampleHorse(h, 40, ctx.terrain, { pos: { x: hx, z: hz } }, out);
      if (last) worst = Math.max(worst, Math.hypot(out.x - prev.x, out.z - prev.z));
      prev.x = out.x; prev.z = out.z; last = true;
    };
    // across the horse's front at 0.3, 1 and 2 m, both ways (1 mm steps)
    for (const ahead of [.3, 1, 2]) for (const sign of [1, -1]) {
      last = false;
      for (let off = -3; off <= 3; off += .001) probe(base.x + off * sign, base.z - ahead);
    }
    // from far outside the range to the horse itself, from four directions
    for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      last = false;
      for (let r = 4; r >= 0; r -= .001) probe(base.x + ux * r, base.z + uz * r);
    }
    assert(worst <= .005, `${h.id} jumped ${worst} m in one step`);
    assert(worst > 1e-4, 'the probe really sees the horse move');
  }
});

test('a train with a handler never yields sideways, wherever the hero stands; a train without one does', () => {
  const led = prepareHorses(context({ trains: [{ road: 'kaido', count: 1, size: [3, 3], speed: 1 }] })).horses;
  const free = prepareHorses(context({ trains: [{ road: 'kaido', count: 1, size: [3, 3], speed: 1, handler: false }] })).horses;
  assert(led.every(h => h.handled) && free.every(h => !h.handled));
  for (const h of led) {
    const base = sampleHorse(h, 40, null, null, {});
    for (let dx = -3; dx <= 3; dx += .25) for (let dz = -3; dz <= 3; dz += .25) {
      const s = sampleHorse(h, 40, null, { pos: { x: base.x + dx, z: base.z + dz } }, {});
      assert.equal(s.x, base.x); assert.equal(s.z, base.z);
    }
  }
  const moved = free.some(h => { const b = sampleHorse(h, 40, null, null, {}); return sampleHorse(h, 40, null, { pos: { x: b.x + 1, z: b.z } }, {}).x !== b.x; });
  assert(moved, 'a train without a handler gives way');
});

test('gait from speed and phase proportional to distance (no sliding hooves)', () => {
  assert.deepEqual([.4, 1.99, 2, 5, 5.01, 9].map(gaitForSpeed), ['walk', 'walk', 'trot', 'trot', 'gallop', 'gallop']);
  assert.deepEqual(['walk', 'trot', 'gallop', 'stand'].map(strideForGait), [1.5, 2.2, 3.4, 0]);
  for (const speed of [.9, 3.5, 8]) {
    const h = prepareHorses(context({ riders: [{ road: 'kaido', count: 1, size: [1, 1], speed: Math.max(2.5, speed) }], trains: speed < 2 ? [{ road: 'kaido', count: 1, size: [1, 1], speed, handler: false }] : [] })).horses[0];
    const a = sampleHorse(h, 3, null, null, {}).phase, b = sampleHorse(h, 5, null, null, {}).phase;
    assert(Math.abs(b - a - h.speed * 2 / (strideForGait(h.gait) * h.scale)) < 1e-9);
  }
});

const GAITS = ['walk', 'trot', 'gallop'];
const JOINTS = ['flUpper', 'flLower', 'frUpper', 'frLower', 'hlUpper', 'hlLower', 'hrUpper', 'hrLower', 'neckPitch', 'headPitch', 'earL', 'earR', 'tailPitch', 'tailSway', 'bob', 'bodyPitch', 'swayX', 'riderLean'];
test('horsePose: periodic, continuous across the wrap, finite and inside sane joint limits', () => {
  for (const g of GAITS) for (let i = 0; i < 200; i++) {
    const p = i / 200, a = horsePose(g, p), b = horsePose(g, p + 1), c = horsePose(g, p + 1e-4);
    for (const k of JOINTS) { assert(Number.isFinite(a[k])); assert(Math.abs(a[k] - b[k]) < 1e-9, `${g} ${k} periodic`); assert(Math.abs(a[k] - c[k]) < .01, `${g} ${k} continuous`); }
    for (const k of ['flUpper', 'frUpper', 'hlUpper', 'hrUpper']) assert(Math.abs(a[k]) < .9);
    for (const k of ['flLower', 'frLower']) assert(a[k] <= 1e-9 && a[k] > -1.6, 'fore knee folds backwards only');
    assert(Math.abs(a.bodyPitch) < .2 && a.bob > -.06 && a.bob < .2);
    assert(a.neckPitch > -.5 && a.neckPitch < .5);
  }
  const w0 = horsePose('walk', .9999), w1 = horsePose('walk', 0);
  for (const k of JOINTS) assert(Math.abs(w0[k] - w1[k]) < .01);
  for (const g of ['stand', 'graze']) for (let t = 0; t < 60; t += .05) {
    const a = horsePose(g, t, { seed: .37 }), b = horsePose(g, t + .01, { seed: .37 });
    for (const k of JOINTS) { assert(Number.isFinite(a[k])); assert(Math.abs(a[k] - b[k]) < .06, `${g} ${k} continuous in time`); }
    if (g === 'graze') assert(a.neckPitch < -1.6, 'head down');
  }
  // walk: lateral sequence, a quarter cycle apart (left hind, left fore, right hind, right fore)
  const W = HORSE_RIG.walk; assert.deepEqual([W.lhOff, W.lfOff, W.rhOff, W.rfOff], [0, .25, .5, .75]);
  const T = HORSE_RIG.trot; assert.equal(T.lhOff, T.rfOff); assert.equal(T.rhOff, T.lfOff);
});

function hooves(g) {
  const p = g.attributes.position, part = g.attributes.aHorsePart, out = [];
  for (let i = 0; i < p.count; i++) { const id = Math.round(part.getX(i)); if ([7, 9, 11, 13].includes(id) && p.getY(i) < .001) out.push([p.getX(i), p.getY(i), p.getZ(i), id]); }
  return out;
}
test('hooves never more than 3 cm below the ground in walk and stand (and graze); gallop has a short suspension', () => {
  const soles = hooves(horseGeometry(false)), o = {};
  const lowest = pose => { let m = Infinity; for (const [x, y, z, id] of soles) m = Math.min(m, applyHorsePosePoint(x, y, z, id, pose, o).y); return m; };
  for (let i = 0; i < 128; i++) {
    assert(lowest(horsePose('walk', i / 128)) > -.03);
    assert(lowest(horsePose('walk', i / 128)) < .06, 'a walking horse keeps a hoof on the ground');
    assert(lowest(horsePose('trot', i / 128)) > -.03);
  }
  for (let t = 0; t < 40; t += .25) { assert(lowest(horsePose('stand', t, { seed: .6 })) > -.03); assert(lowest(horsePose('graze', t, { seed: .6 })) > -.03); }
  const gallop = Array.from({ length: 64 }, (_, i) => lowest(horsePose('gallop', i / 64)));
  assert(Math.min(...gallop) > -.03 && Math.max(...gallop) < .15 && Math.max(...gallop) > .05);
});

test('kit: 1.30 m withers, about 1.45 m chest to rump, ground contact at y = 0 within 1 cm, part ids valid, no NaN', () => {
  const g = horseGeometry(false), p = g.attributes.position, n = g.attributes.normal, part = g.attributes.aHorsePart, o = {}, pose = horsePose('stand', 0);
  let withers = -Infinity, zMin = Infinity, zMax = -Infinity, ground = Infinity;
  for (let i = 0; i < p.count; i++) {
    const id = part.getX(i);
    assert(Number.isInteger(id) && id >= 0 && id <= 14, `part ${id}`);
    for (const v of [p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), part.getY(i)]) assert(Number.isFinite(v));
    if (id === 0) { withers = Math.max(withers, p.getY(i)); zMin = Math.min(zMin, p.getZ(i)); zMax = Math.max(zMax, p.getZ(i)); }
    if (id !== 14) ground = Math.min(ground, applyHorsePosePoint(p.getX(i), p.getY(i), p.getZ(i), id, pose, o).y);
  }
  assert(Math.abs(withers - H.withersHeight) < .01, `withers ${withers}`);
  assert(Math.abs(zMax - zMin - H.bodyLength) < .02, `length ${zMax - zMin}`);
  assert(Math.abs(ground) < .01, `ground ${ground}`);
  const far = horseGeometry(true);
  for (let i = 0; i < far.attributes.aHorsePart.count; i++) assert(far.attributes.aHorsePart.getX(i) <= 13);
});

test('triangle budgets near and far for horse, loads and rider; tags inside their ranges', () => {
  assert(tris(horseGeometry(false)) <= H.nearHorseTris); assert(tris(horseGeometry(true)) <= H.farHorseTris);
  assert(tris(horseLoadGeometry('pack', false)) <= H.nearLoadTris); assert(tris(horseLoadGeometry('pack', true)) <= H.farLoadTris);
  assert(tris(horseRiderGeometry(false)) <= H.nearRiderTris, 'rider and riding saddle together within the rider budget');
  assert(tris(horseRiderGeometry(true)) <= H.farRiderTris);
  assert(tris(horseFarExtraGeometry()) <= H.farLoadTris + H.farRiderTris);
  for (const k of ['bales', 'bales3', 'bundles', 'saddle']) assert(tris(horseLoadGeometry(k)) <= H.nearLoadTris);
  const tags = new Set(Array.from(horseLoadGeometry('pack').attributes.aLoadTag.array)); assert.deepEqual([...tags].sort(), [0, 1, 2, 3]);
  const parts = new Set();
  const r = horseRiderGeometry().attributes.aFigurePart; for (let i = 0; i < r.count; i++) parts.add(r.getX(i));
  assert.deepEqual([...parts].sort(), [0, 1, 2, 3, 4, 5, 6]);
  const e = horseFarExtraGeometry().attributes.aExtraTag; for (let i = 0; i < e.count; i++) { const v = e.getX(i); assert((v >= 0 && v <= 3) || (v >= 10 && v <= 16)); }
  for (const g of [horseLoadGeometry('pack'), horseRiderGeometry(), horseFarExtraGeometry()]) for (const v of g.attributes.position.array) assert(Number.isFinite(v));
});

test('loads sit on the back: bales and saddle rest on the horse, the rider sits on the saddle', () => {
  const box = g => new THREE.Box3().setFromBufferAttribute(g.attributes.position);
  const bales = box(horseLoadGeometry('bales3')), saddle = box(horseLoadGeometry('saddle'));
  assert(bales.min.y > .8 && bales.min.y < 1.0 && bales.max.y < 1.8);
  assert(saddle.min.y > .6 && saddle.max.y < 1.5);
  const rider = horseRiderGeometry(), p = rider.attributes.position, part = rider.attributes.aFigurePart;
  let seat = Infinity; for (let i = 0; i < p.count; i++) if (part.getX(i) === 1) seat = Math.min(seat, p.getY(i));
  assert(seat > 1.05 && seat < 1.3, `the cuirass skirt ends at the saddle ${seat}`);
});

test('handlers: same road, speed and direction as their train, 3 m ahead; gone with &horses=0 or handler:false', () => {
  const ctx = context();
  const p = prepareHorses(ctx), handlers = p.handlers;
  assert.equal(handlers.length, 3); assert.equal(p.counts.handlers, 3);
  for (const h of handlers) {
    const lead = p.horses.find(x => x.group === h.group.replace('horse-', '') && x.member === 0);
    assert.equal(h.route, lead.route); assert.equal(h.speed, lead.speed); assert(Math.abs(h.s0 - lead.s0 - H.handlerAhead) < 1e-9);
    assert(Math.abs(h.side) <= H.handlerSide + 1e-9); assert(h.flight && h.staff && h.carry === 'staff');
    for (const t of [0, 13, 70]) {
      const a = sampleFlight(h, t, ctx.terrain, {}), b = sampleHorse(lead, t, ctx.terrain, null, {});
      if (a.alpha < 1 || b.alpha < 1) continue;
      assert(Math.abs(Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(H.handlerAhead, h.side)) < 1e-6); assert(Math.abs(a.yaw - b.yaw) < 1e-9);
    }
  }
  // the people module receives them even on a map without meta.flight, and loses them with the horses switch
  assert.equal(ctx.data.meta.flight, undefined);
  assert.equal(prepareFlight(ctx).filter(s => s.handler).length, 3);
  assert.equal(prepareFlight({ ...ctx, search: '?horses=0' }).length, 0);
  assert.equal(prepareFlight({ ...ctx, search: '?flight=0' }).length, 3, 'the handlers belong to the horses, not to meta.flight');
  const off = config(); off.trains[0].handler = false;
  assert.equal(horseHandlerSpots(context(off)).length, 0);
  assert.deepEqual(horseHandlerSpots({ ...ctx, data: { ...ctx.data, meta: { horses: { trains: 3 } } } }), [], 'malformed data never breaks the people');
});

test('a train can specify exactly one cloth colour per handler, including index zero', () => {
  const train = { ...config().trains[0], handler_cloth: [4, 0, 2] };
  const variants = (t, search = '') => prepareHorses(context({ trains: [t] }, { search })).handlers.map(p => p.variant);
  assert.deepEqual(variants(train), [4, 0, 2]);
  assert.deepEqual(variants(train, '?handlercloth=0'), [0, 1, 2]);
  assert.deepEqual(variants(config().trains[0]), [0, 1, 2]);
  for (const handler_cloth of [null, 0, '402', [0, 1], [0, 1, 2, 3], [0, , 2], [0, -1, 2], [0, 5, 2], [0, 1.5, 2], ['0', 1, 2]]) {
    assert.throws(() => variants({ ...train, handler_cloth }), /馬の指定が不正です/);
  }
  assert.throws(() => variants({ ...train, handler: false }), /馬の指定が不正です/);
});

test('dust: bounded ring, deterministic, only fast horses on dry ground, smaller and paler at a trot', () => {
  const c = { riders: Array.from({ length: 4 }, () => ({ road: 'kaido', count: 8, size: [8, 8], speed: 9 })) };
  const ctx = context({ riders: c.riders.map(r => ({ ...r, count: 2, size: [8, 8] })) });
  const p = prepareHorses(ctx), policy = horsesPolicy('standard', 0), viewer = { x: 0, y: 2, z: -200 };
  for (const h of p.horses) sampleHorse(h, 50, ctx.terrain, null, h);
  const a = createHorseDustBuffer(), b = createHorseDustBuffer();
  const n = sampleHorseDust(p.horses, 50, ctx.terrain, viewer, policy, true, [1, 0], a);
  assert(n > 0 && n <= H.dustMax); assert.equal(a.pos.length, H.dustMax * 4);
  sampleHorseDust(p.horses, 50, ctx.terrain, viewer, policy, true, [1, 0], b); assert.deepEqual(a.pos, b.pos); assert.deepEqual(a.meta, b.meta);
  for (let i = 0; i < n; i++) { assert(a.meta[i * 4] > 0 && a.meta[i * 4] <= 1); assert(a.pos[i * 4 + 3] > 0); }
  assert.equal(sampleHorseDust(p.horses, 50, ctx.terrain, viewer, horsesPolicy('standard', 3), true, [1, 0], a), 0, 'off at step 3');
  assert.equal(sampleHorseDust(p.horses, 50, ctx.terrain, viewer, policy, false, [1, 0], a), 0);
  assert.equal(sampleHorseDust(p.horses, 50, terrain(() => 0, { waterAt: () => .4 }), viewer, policy, true, [1, 0], a), 0, 'no dust on water');
  const walk = prepareHorses(context({ trains: [{ road: 'kaido', count: 4, size: [4, 4], speed: 2 }] })).horses;
  assert.equal(sampleHorseDust(walk, 50, ctx.terrain, viewer, policy, true, [1, 0], a), 0, 'below 3 m/s no dust');
  const mean = speed => {
    const hs = prepareHorses(context({ riders: [{ road: 'kaido', count: 4, size: [2, 2], speed }] })).horses, buf = createHorseDustBuffer();
    for (const h of hs) sampleHorse(h, 40, ctx.terrain, null, h);
    const k = sampleHorseDust(hs, 40, ctx.terrain, viewer, policy, true, [0, 0], buf); let size = 0, alpha = 0, tint = 0;
    for (let i = 0; i < k; i++) { size += buf.pos[i * 4 + 3]; alpha += buf.meta[i * 4]; tint += buf.meta[i * 4 + 3]; }
    return { size: size / k, alpha: alpha / k, tint: tint / k };
  };
  const trot = mean(3.5), gallop = mean(8);
  assert(trot.size < gallop.size && trot.alpha < gallop.alpha && trot.tint < gallop.tint);
  // the puff a frame later is the same puff, one frame older (birth from distance, not from a frame counter)
  const one = createHorseDustBuffer(), two = createHorseDustBuffer();
  sampleHorseDust(p.horses, 50, ctx.terrain, viewer, policy, true, [0, 0], one);
  sampleHorseDust(p.horses, 50.0001, ctx.terrain, viewer, policy, true, [0, 0], two);
  assert(Math.abs(one.pos[0] - two.pos[0]) < .01);
});

test('policy per quality and automatic step', () => {
  const s = horsesPolicy('standard', 0), l = horsesPolicy('light', 0);
  assert.deepEqual([s.farDist, l.farDist, s.cullDist], [H.farDist, H.farDistLight, H.cullDist]);
  assert(s.riderDetail && s.dust && s.farLoads);
  const two = horsesPolicy('standard', 2), three = horsesPolicy('standard', 3);
  assert.equal(two.farDist, H.farDist / 2); assert.equal(two.riderDetail, false); assert(two.dust && two.farLoads);
  assert.equal(three.dust, false); assert.equal(three.farLoads, false);
  assert.equal(horsesPolicy('standard', 9).step, 3); assert.equal(horsesPolicy('standard', NaN).step, 0);
  assert(horsesEnabled('?world=kamakura')); assert(!horsesEnabled('?horses=0')); assert(!horsesEnabled('?layers=0'));
  assert(horseDustEnabled('')); assert(!horseDustEnabled('?horsedust=0')); assert(!horseDustEnabled('?horses=0'));
});

function sixty() {
  return {
    trains: Array.from({ length: 3 }, () => ({ road: 'kaido', count: 10, size: [1, 1], speed: 1, load: 'bales', handler: false })),
    riders: Array.from({ length: 2 }, () => ({ road: 'kaido', count: 5, size: [2, 2], speed: 6 })),
    standing: Array.from({ length: 10 }, (_, i) => ({ x: 6 + i * 2, y: 100, yaw: 90 })),
  };
}
test('factory: null without meta.horses or when switched off; sixty horses within draws and triangles; colliders and dispose', t => {
  assert.equal(createKamakuraHorses({ data: { meta: {} }, search: '' }), null);
  assert.equal(createKamakuraHorses({ data: {}, search: '' }), null);
  assert.equal(createKamakuraHorses(context(config(), { search: '?horses=0' })), null);
  assert.equal(createKamakuraHorses(context(config(), { search: '?layers=0' })), null);
  assert.throws(() => createKamakuraHorses(context({ trains: 4 })), /馬の指定が不正です/);
  const ctx = context(sixty(), { roads: { kaido: straight(200, 4) } }), layer = createKamakuraHorses(ctx);
  assert.equal(ctx.colliders.circles.length, 10); assert.equal(horseCircles(prepareHorses(ctx).horses).length, 10);
  const frame = { dt: 1 / 60, time: 30, pos: { x: 0, y: 2, z: -100 }, camera: ctx.camera, hero: { pos: { x: 500, z: 500 } }, windDir: [1, 0] };
  ctx.camera.position.set(0, 3, -100); layer.update(frame);
  const near = globalThis.__kzHorses();
  assert.equal(near.total, 60); assert.equal(near.drawn.near, 60); assert(near.draws <= H.maxDraws); assert(near.triangles <= H.sixtyHorseMaxTris, `${near.triangles}`);
  assert.equal(ctx.scene.children[0].children.length, 6);
  ctx.camera.position.set(0, 3, -1500); frame.time = 31; layer.update(frame);
  const far = globalThis.__kzHorses();
  assert.equal(far.drawn.far, 60); assert.equal(far.drawn.near, 0); assert(far.draws <= H.maxDraws);
  t.diagnostic(JSON.stringify({ near: { triangles: near.triangles, draws: near.draws, puffs: near.puffs }, far: { triangles: far.triangles, draws: far.draws } }));
  ctx.camera.position.set(0, 3, -4000); layer.update(frame); assert.equal(globalThis.__kzHorses().draws, 0, 'culled beyond 2500 m');
  layer.setAdapt(2); assert.equal(globalThis.__kzHorses().policy.riderDetail, false);
  layer.setPaused(true); const before = globalThis.__kzHorses().time; frame.time = 99; layer.update(frame); assert.equal(globalThis.__kzHorses().time, before);
  layer.dispose(); layer.dispose();
  assert.equal(ctx.colliders.circles.length, 0); assert.equal(ctx.scene.children.length, 0); assert.equal(globalThis.__kzHorses, undefined);
});

test('a world whose roads are all missing keeps the standing horses and reports the switched-off entries', () => {
  const ctx = context(config(), { roads: {} }), layer = createKamakuraHorses(ctx);
  layer.update({ dt: .016, time: 1, camera: ctx.camera });
  const r = globalThis.__kzHorses(); assert.equal(r.switchedOff, 2); assert.equal(r.standing, 1); assert.equal(r.handlers, 0);
  layer.dispose();
});

test('steady update owns no arrays, objects, closures or Three constructors', async () => {
  const src = await fs.readFile(new URL('../dist/valley/kamakura-horses-view.js', import.meta.url), 'utf8');
  const section = src.slice(src.indexOf('  function put(b, h) {'), src.indexOf('  function inspect() {'));
  assert(section.length > 500);
  assert.doesNotMatch(section, /\bnew\b|=>|\.map\(|\.filter\(|\.slice\(|\.clone\(|\.\.\./);
  assert.doesNotMatch(section, /=\s*\[|=\s*\{/);
  const rules = await fs.readFile(new URL('../dist/valley/kamakura-horses.js', import.meta.url), 'utf8');
  for (const [a, b] of [['export function sampleHorse', 'export function horseCircles'], ['export function sampleHorseDust', '\n}\n']]) {
    const i = rules.indexOf(a), body = rules.slice(i, rules.indexOf(b, i + 10));
    assert.doesNotMatch(body, /\bnew\b|=>|=\s*\[|=\s*\{/);
  }
});

const GLSL_KNOWN = new Set(['uniform', 'attribute', 'varying', 'const', 'return', 'if', 'else', 'vec2', 'vec3', 'vec4', 'float', 'struct', 'normal', 'position',
  'transformed', 'objectNormal', 'vColor', 'diffuseColor', 'modelViewMatrix', 'projectionMatrix', 'gl_Position', 'mvPosition']);
test('GLSL: hooks exist in Lambert, basic and depth; balanced; no reserved words or integer literals; identifiers declared; at most twelve slots', () => {
  const chunks = [HORSES_VERTEX_PARS, HORSES_VERTEX_STATE, HORSES_VERTEX_NORMAL, HORSES_VERTEX_POSITION, HORSES_VERTEX_SHADOW, HORSES_VERTEX_COLOR,
    HORSES_DUST_VERTEX, HORSES_DUST_PROJECT, HORSES_DUST_FRAGMENT_PARS, HORSES_DUST_FRAGMENT].join('\n');
  glslLint(chunks, GLSL_KNOWN);
  assert(HORSE_POSE_GLSL.includes(HORSE_RIG.walk.fAmp.toFixed(6)), 'the shader is generated from the same constants');
  for (const kind of ['body', 'load', 'rider', 'extra']) for (const key of ['lambert', 'basic', 'depth']) {
    const base = THREE.ShaderLib[key], m = key === 'depth' ? new THREE.MeshDepthMaterial() : new THREE.MeshLambertMaterial();
    installHorsesShader(m, {}, kind, key === 'basic', key === 'depth');
    const shader = { uniforms: {}, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader }; m.onBeforeCompile(shader);
    assert(shader.vertexShader.includes('kzEvalHorsePose(aHorseState.x'));
    const v = expand(shader.vertexShader); balanced(v);
    assert(v.indexOf('KzHorsePose kzPose') < v.indexOf('transformed = kzHorse'), 'state before use');
    if (key !== 'depth') assert(v.indexOf('KzHorsePose kzPose') < v.indexOf('vColor.rgb *= mix') || key === 'basic');
    // Only the shadow pass drops the travelling horses, and only after the parts that are not shown have been folded away.
    assert.equal(v.includes(HORSES_VERTEX_SHADOW.trim()), key === 'depth', `${kind} ${key}`);
    if (key === 'depth') assert(v.indexOf('transformed *= kzShown;') < v.indexOf(HORSES_VERTEX_SHADOW.trim()));
    m.dispose();
  }
  for (const key of ['lambert', 'basic']) {
    const base = THREE.ShaderLib[key], m = key === 'basic' ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial();
    installHorsesDustShader(m, key === 'basic');
    const shader = { uniforms: {}, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader }; m.onBeforeCompile(shader);
    balanced(expand(shader.vertexShader)); balanced(expand(shader.fragmentShader)); assert(shader.vertexShader.includes('aDustPos.w')); m.dispose();
  }
  const broken = new THREE.MeshLambertMaterial(); installHorsesShader(broken, {}, 'body');
  assert.throws(() => broken.onBeforeCompile({ vertexShader: '', fragmentShader: '', uniforms: {} }), /hook missing/);
  // Slots: position, normal, color, the part attribute, instanceMatrix (4) and the three per-instance vec4.
  const custom = [...HORSES_VERTEX_PARS.matchAll(/^attribute \w+ (\w+);/gm)].map(m => m[1]);
  assert.deepEqual(custom.slice(0, 3), ['aHorseState', 'aHorseLook', 'aHorseFlags']);
  for (const part of custom.slice(3)) assert(3 + 1 + 4 + 3 <= HORSES_ATTRIBUTE_SLOTS && HORSES_ATTRIBUTE_SLOTS <= 12, part);
  assert.equal(custom.length, 7, 'one part attribute per batch kind, chosen by define');
});

test('the shader pose matches horsePose: constants for every gait appear in the generated GLSL', () => {
  for (const g of ['walk', 'trot', 'gallop']) for (const [k, v] of Object.entries(HORSE_RIG[g])) if (typeof v === 'number' && v !== 0)
    assert(HORSE_POSE_GLSL.includes(Math.abs(v).toFixed(6)), `${g}.${k}`);
  for (const [k, v] of Object.entries(HORSE_RIG.pivots)) assert(HORSE_POSE_GLSL.includes(v[1].toFixed(6)), k);
  assert.equal(HORSE_LOADS.saddle, 4);
});

test('while the camera flies, only the horses that keep their place cast into the scene shadow', () => {
  // The shadow pass tells the travelling horses from the others by their gait.
  assert.equal(HORSES_VERTEX_SHADOW.trim(), `transformed *= 1.0 - uHorseStillShadow * step(${(HORSE_GAITS.walk - .5).toFixed(6)}, aHorseState.x);`);
  for (const g of ['stand', 'graze']) assert(HORSE_GAITS[g] < HORSE_GAITS.walk - .5, g);
  for (const g of ['walk', 'trot', 'gallop']) assert(HORSE_GAITS[g] > HORSE_GAITS.walk - .5, g);
  const ctx = context(config()), layer = createKamakuraHorses(ctx), horses = prepareHorses(ctx).horses;
  assert(horses.some(h => h.moving) && horses.some(h => !h.moving));
  for (const h of horses) assert.equal(h.gaitId >= HORSE_GAITS.walk, h.moving, h.id);
  // Every casting mesh reads the same switch as the layer.
  const casters = ctx.scene.children[0].children.filter(m => m.castShadow);
  assert.deepEqual(casters.map(m => m.name).sort(), ['horses-body-near', 'horses-load-near', 'horses-rider-near']);
  const switches = casters.map(m => {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader };
    m.customDepthMaterial.onBeforeCompile(shader);
    assert(shader.vertexShader.includes(HORSES_VERTEX_SHADOW.trim()), m.name);
    return shader.uniforms.uHorseStillShadow;
  });
  const frame = { dt: 1 / 60, time: 1, camera: ctx.camera, flying: false };
  layer.update(frame); const walking = globalThis.__kzHorses();
  assert.equal(walking.stillShadow, false); for (const u of switches) assert.equal(u.value, 0);
  frame.flying = true; layer.update(frame); const flying = globalThis.__kzHorses();
  assert.equal(flying.stillShadow, true); for (const u of switches) assert.equal(u.value, 1);
  // Nothing else changes: the same horses are drawn, and the meshes go on casting for the horses that stand.
  assert.deepEqual(flying.drawn, walking.drawn); assert.deepEqual(flying.batches, walking.batches);
  assert.deepEqual(ctx.scene.children[0].children.filter(m => m.castShadow), casters);
  frame.flying = false; layer.update(frame); for (const u of switches) assert.equal(u.value, 0);
  delete frame.flying; layer.update(frame); for (const u of switches) assert.equal(u.value, 0);
  // The switch follows the camera even while the layer is paused.
  layer.setPaused(true); frame.flying = true; layer.update(frame); for (const u of switches) assert.equal(u.value, 1);
  layer.dispose();
});

// The surface people walk on: a bridge deck 1 m up between z = -90 and z = -30.
const deck = (x, z) => (z < -30 && z > -90 ? 1 : 0);
function bodyMatrixY(ctx, name) {
  const mesh = ctx.scene.children[0].children.find(m => m.name === name), m = new THREE.Matrix4(), p = new THREE.Vector3();
  const rows = [];
  for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); p.setFromMatrixPosition(m); rows.push({ x: p.x, y: p.y, z: p.z }); }
  return rows;
}
test('the view puts moving horses on the walking surface (bridge deck), and on the bare ground when there is none', () => {
  const horses = { trains: [{ road: 'kaido', count: 1, size: [1, 1], speed: 1, handler: false }], riders: [{ road: 'kaido', count: 1, size: [1, 1], speed: 6 }] };
  const plain = context(horses), bridged = context(horses);
  bridged.game = { terrain: terrain(deck) };
  const a = createKamakuraHorses(plain), b = createKamakuraHorses(bridged);
  let onDeck = 0;
  for (let time = 0; time < 120; time += 1.5) {
    const frame = { dt: .016, time, camera: plain.camera };
    a.update(frame); b.update(frame);
    const bare = bodyMatrixY(plain, 'horses-body-near'), walking = bodyMatrixY(bridged, 'horses-body-near');
    assert.equal(bare.length, walking.length);
    for (let i = 0; i < walking.length; i++) {
      assert(Math.abs(bare[i].y) < 1e-6, 'no game: the bare ground (flat 0 here)');
      assert(Math.abs(walking[i].y - deck(walking[i].x, walking[i].z)) < 1e-6, `deck height at z=${walking[i].z}`);
      if (walking[i].z < -30 && walking[i].z > -90) onDeck++;
    }
  }
  assert(onDeck > 10, 'the horses really cross the deck during the run');
  a.dispose(); b.dispose();
});

test('a short road holds fewer groups so that neighbours never overlap (40 m, 100 m, 2,400 m)', () => {
  const entries = { trains: [{ road: 'kaido', count: 4, size: [4, 4], speed: 1.2 }], riders: [{ road: 'kaido', count: 4, size: [4, 4], speed: 7 }] };
  const out = {};
  for (const [length, trainsKept, ridersKept] of [[40, 2, 4], [100, 4, 4], [2400, 4, 4]]) {
    const ctx = context(entries, { roads: { kaido: straight(length, 4) } }), p = prepareHorses(ctx);
    assert.equal(p.horses.filter(h => h.kind === 'train').length, trainsKept * 4, `${length} m trains`);
    assert.equal(p.horses.filter(h => h.kind === 'rider').length, ridersKept * 4, `${length} m riders`);
    assert.equal(p.counts.trimmed, (4 - trainsKept) * 4 + (4 - ridersKept) * 4); assert.equal(p.handlers.length, trainsKept);
    assert.equal(p.counts.switchedOff, 0);
    const groups = new Set(p.horses.filter(h => h.kind === 'train').map(h => h.group));
    assert.deepEqual([...groups].sort(), Array.from({ length: trainsKept }, (_, g) => `train-0-${g}`), 'the lowest-numbered groups stay');
    for (const time of [0, 3.3, 17, 41, 120, 900, 5000]) {
      const at = p.horses.map(h => { sampleHorse(h, time, ctx.terrain, null, out); return { x: out.x, z: out.z, kind: h.kind, group: h.group }; });
      for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
        const a = at[i], c = at[j]; if (a.kind !== c.kind) continue;
        const d = Math.hypot(a.x - c.x, a.z - c.z);
        // two-abreast riders of one party stand side by side (about 1.7 m apart); every other pair keeps 2.2 m
        const sideBySide = a.kind === 'rider' && a.group === c.group;
        assert(d >= (sideBySide ? 1.5 : 2.2), `${length} m, t=${time}: ${a.kind} ${a.group}/${c.group} ${d.toFixed(2)} m`);
      }
    }
  }
  // a road too short for even one group switches that entry off; the other entries stay
  const tiny = context({ trains: [{ road: 'kaido', count: 2, size: [4, 4], speed: 1 }, { road: 'kaido', count: 1, size: [1, 1], speed: 1, handler: false }] }, { roads: { kaido: straight(8, 4) } });
  const p = prepareHorses(tiny); assert.equal(p.counts.switchedOff, 1); assert.equal(p.counts.trains, 1);
  const layer = createKamakuraHorses(context(entries, { roads: { kaido: straight(40, 4) } })); layer.update({ dt: .016, time: 1 });
  assert.equal(globalThis.__kzHorses().trimmed, 8); layer.dispose();
});

test('standing horses are not put on water, off the map or on unwalkable ground', () => {
  const standing = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 50 }, { x: 2500, y: 0 }, { x: 80, y: 80 }, { x: -3000, y: 10 }];
  const ground = terrain(() => 0, { waterAt: (x, z) => (x > 40 && x < 60 ? .5 : 0), walkable: (x, z) => !(x === 0 && z === -50) });
  const ctx = context({ standing }, { ground }), p = prepareHorses(ctx);
  assert.deepEqual(p.horses.map(h => h.id), ['horse-stand-0', 'horse-stand-4']);
  assert.equal(p.counts.standing, 2); assert.equal(p.counts.standingDropped, 4); assert.equal(p.counts.total, 2);
  assert.equal(horseCircles(p.horses).length, 2, 'dropped horses get no collider');
  const layer = createKamakuraHorses(ctx); assert.equal(ctx.colliders.circles.length, 2);
  layer.update({ dt: .016, time: 0, camera: ctx.camera }); assert.equal(globalThis.__kzHorses().standingDropped, 4); layer.dispose();
  // the walking surface from the game decides, like the soldiers do
  const game = context({ standing }, { ground: terrain() }); game.game = { terrain: ground };
  assert.equal(prepareHorses(game).counts.standing, 2);
});

test('broken roads switch only their own entry off: no exception, no NaN', () => {
  const cases = {
    nullPoint: [[0, 0, 0], null, [0, 50, 0]], infinity: [[0, 0, 0], [Infinity, 50, 0]], huge: [[0, 0, 0], [1e308, 1e308, 0]], hugePair: [[-1e308, 0, 0], [1e308, 0, 0]],
    nan: [[0, 0, 0], [NaN, 5, 0]], onePoint: [[0, 0, 0]], empty: [], twoMetres: [[0, 0, 0], [0, 1.5, 0]], sameSpot: [[3, 3, 0], [3, 3, 0], [3, 3, 0]],
    shortPoint: [[0, 0, 0], [0, 50]], text: [[0, 0, 0], ['0', '50', '0']], notAnArray: 'abc', object: { length: 2 },
  };
  for (const [name, xyz_m] of Object.entries(cases)) {
    const roads = { kaido: straight(400, 4), bad: { name, width_m: 4, xyz_m } };
    const ctx = context({ trains: [{ road: 'bad', count: 2, size: [2, 2], speed: 1 }, { road: 'kaido', count: 2, size: [1, 1], speed: 1 }],
      riders: [{ road: 'bad', count: 1, size: [2, 2], speed: 6 }], standing: [{ x: 5, y: 5 }] }, { roads });
    let p; assert.doesNotThrow(() => { p = prepareHorses(ctx); }, name);
    assert.equal(p.counts.switchedOff, 2, name); assert.equal(p.handlers.length, 2, name);
    assert.equal(p.counts.standing, 1, name); assert.equal(p.counts.trains, 2, name);
    for (const h of p.horses) { const o = sampleHorse(h, 12.5, ctx.terrain, null, {}); for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'phase', 'alpha']) assert(Number.isFinite(o[k]), `${name} ${k}`); }
    assert.doesNotThrow(() => horseHandlerSpots(ctx), name);
  }
  const lone = context({ trains: [{ road: 'bad', count: 1, size: [1, 1], speed: 1 }] }, { roads: { bad: { xyz_m: [[0, 0, 0]] } } });
  assert.equal(prepareHorses(lone).counts.switchedOff, 1);
});

test('the lead rope ends on the handler\'s hand for every horse size, and fades with the handler', () => {
  const P = HORSE_RIG.pivots.handlerHand, pose = horsePose('walk', .3), o = {}, shift = {}, rest = HORSE_RIG.pivots.halterChin;
  for (const width of [4, 1]) for (const scale of [.94, 1, 1.06]) {
    const ctx = context({ trains: [{ road: 'kaido', count: 2, size: [2, 2], speed: 1.2 }] }, { roads: { kaido: straight(400, width) } });
    const p = prepareHorses(ctx), lead = p.horses.find(h => h.led);
    lead.scale = scale;
    for (const time of [0, 10, 77]) {
      const h = p.horses.find(x => x.led && x.group === lead.group), handler = p.handlers.find(x => x.group === 'horse-' + h.group);
      sampleHorse(h, time, ctx.terrain, null, h);
      const hs = sampleFlight(handler, time, ctx.terrain, {});
      ropeHandShift(h, h.scale * h.alpha, shift);
      applyHorsePosePoint(P[0], P[1], P[2], 14, pose, o, h.rope, shift.x, shift.z);
      // the end of the rope in the world: the horse's frame, scaled by the horse's size, turned by its heading
      const lx = o.x * h.scale, lz = o.z * h.scale, sin = Math.sin(h.yaw), cos = Math.cos(h.yaw);
      const wx = h.x + lx * cos + lz * sin, wz = h.z - lx * sin + lz * cos;
      const handX = hs.x + H.handlerHandBack * sin, handZ = hs.z + H.handlerHandBack * cos; // the hand is a little nearer the horse than the handler's centre
      if (h.rope > .99) assert(Math.hypot(wx - handX, wz - handZ) < .05, `width ${width} scale ${scale} t=${time}: ${Math.hypot(wx - handX, wz - handZ)}`);
      assert(Math.abs(h.rope - hs.alpha) < 1e-9, 'the rope fades exactly with the handler');
    }
  }
  // old behaviour for comparison: a fixed local end drifts with the horse size
  const spread = Math.abs(P[2] * 1.06 - P[2] * .94); assert(spread > .15);
  // at the road's end the handler is gone first: the rope is drawn back to the halter
  const ctx = context({ trains: [{ road: 'kaido', count: 1, size: [1, 1], speed: 1 }] }, { roads: { kaido: straight(100, 4) } });
  const p = prepareHorses(ctx), h = p.horses[0], tail = (100 - 2 - h.s0) / h.speed; // 2 m before the end: the handler (3 m ahead) has wrapped
  sampleHorse(h, tail, ctx.terrain, null, h); assert(h.alpha > .1 && h.rope < .1, `horse ${h.alpha} rope ${h.rope}`);
  applyHorsePosePoint(P[0], P[1], P[2], 14, pose, o, h.rope, 0, 0);
  assert(Math.hypot(o.x - rest[0], o.z - rest[2]) < .3, 'collapsed onto the halter');
  assert.deepEqual(applyHorsePosePoint(P[0], P[1], P[2], 14, pose, {}, 0), { x: 0, y: 0, z: 0 });
});

test('worst case: 120 horses all near, then all far, stay inside measured limits', t => {
  const entries = {
    trains: [12, 12, 4].map(count => ({ road: 'kaido', count, size: [1, 1], speed: 1, load: 'bales', handler: false })),
    riders: [0, 1].map(() => ({ road: 'kaido', count: 8, size: [2, 2], speed: 6 })),
    standing: Array.from({ length: 60 }, (_, i) => ({ x: -20 + (i % 10) * 4, y: 195 + Math.floor(i / 10) * 4, yaw: i * 17, rider: i % 3 === 0, load: i % 3 === 0 ? 'saddle' : i % 3 === 1 ? 'bales' : 'bundles', pose: 'stand' })),
  };
  entries.standing.forEach(s => { if (s.rider) s.load = 'saddle'; });
  const ctx = context(entries, { roads: { kaido: straight(400, 4) } }), layer = createKamakuraHorses(ctx);
  assert.equal(prepareHorses(ctx).counts.total, 120);
  const frame = { dt: 1 / 60, time: 30, camera: ctx.camera, windDir: [1, 0] };
  ctx.camera.position.set(0, 3, -200); layer.update(frame);
  const near = globalThis.__kzHorses();
  ctx.camera.position.set(0, 3, -1500); frame.time = 31; layer.update(frame);
  const far = globalThis.__kzHorses();
  t.diagnostic(JSON.stringify({ near: { drawn: near.drawn, triangles: near.triangles, draws: near.draws, puffs: near.puffs }, far: { drawn: far.drawn, triangles: far.triangles, draws: far.draws, puffs: far.puffs } }));
  assert.equal(near.drawn.near + near.drawn.far, near.total, 'every horse is drawn'); assert(near.drawn.near >= 100, `${near.drawn.near} near`);
  assert.equal(far.drawn.far, far.total); assert.equal(far.drawn.near, 0);
  assert(near.triangles <= LIMITS.nearTriangles && near.draws <= LIMITS.nearDraws, `near ${near.triangles} tris ${near.draws} draws`);
  assert(far.triangles <= LIMITS.farTriangles && far.draws <= LIMITS.farDraws, `far ${far.triangles} tris ${far.draws} draws`);
  assert(near.draws <= H.maxDraws && far.draws <= H.maxDraws);
  layer.dispose();
});
// Measured on 2026-12-08 (see .kiro/specs/world-map/w2c-26-horses-validation.md) times 1.10.
const LIMITS = { nearTriangles: 291597, nearDraws: 4, farTriangles: 80784, farDraws: 2 }; // measured 265,088 / 4 and 73,440 / 2

// W2c-46 (requirement WW31): a riding party may grow with distance (`far_size`, at most 1.5) and wear pale armour (`bright`).
test('far_size and bright: validation, defaults and the switches', () => {
  const base = () => ({ riders: [{ road: 'kaido', count: 1, size: [2, 2], speed: 6 }] });
  const d = validateHorses(base()).riders[0];
  assert.equal(d.farSize, 1); assert.equal(d.bright, false);
  for (const v of [1, 1.2, H.riderFarSizeMax]) { const c = base(); c.riders[0].far_size = v; assert.equal(validateHorses(c).riders[0].farSize, v); }
  assert.equal(H.riderFarSizeMax, 1.5);
  for (const v of [.99, 1.51, 2, '1.5', NaN, Infinity, null]) {
    const c = base(); c.riders[0].far_size = v; assert.throws(() => validateHorses(c), /馬の指定が不正です/, String(v));
  }
  for (const v of [1, 'yes', null]) { const c = base(); c.riders[0].bright = v; assert.throws(() => validateHorses(c), /馬の指定が不正です/, String(v)); }
  assert.equal(riderFarSizeEnabled(''), true); assert.equal(riderFarSizeEnabled('?riderfar=0'), false);
  assert.equal(riderBrightEnabled(''), true); assert.equal(riderBrightEnabled('?riderbright=0'), false);
});

test('far_size: a rider keeps his size within 60 m and grows smoothly to far_size from 110 m; other horses never grow', () => {
  const party = { riders: [{ road: 'kaido', count: 1, size: [2, 2], speed: 6, far_size: 1.5 }, { road: 'kaido', count: 1, size: [2, 2], speed: 6, reverse: true }],
    standing: [{ x: 5, y: 5, rider: true, load: 'saddle' }] };
  const hs = prepareHorses(context(party)).horses;
  const grown = hs.filter(h => h.entry === 0 && h.kind === 'rider'), plain = hs.filter(h => !(h.entry === 0 && h.kind === 'rider'));
  assert.equal(grown.length, 2); assert(plain.length >= 3);
  let last = 0;
  for (const d of [0, 30, 60, 70, 85, 100, 110, 150, 400]) {
    const k = horseDistanceScale(grown[0], d);
    assert(k >= last - 1e-12, `monotone at ${d}`); last = k;
    if (d <= H.riderFarNear) assert.equal(k, 1, `${d} m`);
    if (d >= H.riderFarFar) assert.equal(k, 1.5, `${d} m`);
    for (const h of plain) assert.equal(horseDistanceScale(h, d), 1, `${h.id} at ${d} m`);
  }
  const off = prepareHorses(context(party, { search: '?debug=1&riderfar=0' })).horses;
  for (const h of off) assert.equal(horseDistanceScale(h, 300), 1, h.id);
});

test('far_size in the view: the drawn scale of a far rider is 1.5 times his own, of a near one his own', () => {
  const party = { riders: [{ road: 'kaido', count: 1, size: [1, 1], speed: 6, far_size: 1.5 }] };
  for (const [dist, want] of [[20, 1], [180, 1.5]]) {
    const ctx = context(party), layer = createKamakuraHorses(ctx), h = prepareHorses(ctx).horses[0];
    const at = sampleHorse(h, 5, ctx.terrain, null, {});
    ctx.camera.position.set(at.x + dist, at.y, at.z);
    layer.update({ dt: 1 / 60, time: 5, camera: ctx.camera });
    const mesh = ctx.scene.children[0].children.find(m => m.name === 'horses-body-near'), m = new THREE.Matrix4(), s = new THREE.Vector3();
    assert.equal(mesh.count, 1); mesh.getMatrixAt(0, m); s.setFromMatrixScale(m);
    assert(Math.abs(s.x - h.scale * at.alpha * want) < 1e-5, `${dist} m: ${s.x} vs ${h.scale * at.alpha * want}`);
    layer.dispose();
  }
});

test('bright: a party in pale armour takes its lacing from the pale colours, and &riderbright=0 gives back the ordinary ones', () => {
  const party = b => ({ riders: [{ road: 'kaido', count: 4, size: [4, 4], speed: 6, ...(b ? { bright: true } : {}) }] });
  const on = prepareHorses(context(party(true))).horses, plain = prepareHorses(context(party(false))).horses;
  const off = prepareHorses(context(party(true), { search: '?debug=1&riderbright=0' })).horses;
  assert.equal(on.length, 16);
  for (const h of on) { assert(h.laceIndex >= H.lacing.length, h.id); assert(H.brightLacing.includes(h.lacing), h.id); }
  assert.deepEqual(off.map(h => [h.laceIndex, h.lacing, h.x, h.z]), plain.map(h => [h.laceIndex, h.lacing, h.x, h.z]));
  // The pale colours are light (white lacing) or saturated (scarlet): each at least 0.3 brighter or redder than any ordinary dark lacing.
  const lum = c => ((c >> 16 & 255) * .299 + (c >> 8 & 255) * .587 + (c & 255) * .114) / 255;
  for (const c of H.brightLacing) assert(lum(c) > .6 || (c >> 16 & 255) - (c & 255) > 120, c.toString(16));
});

test('far_size: a growing party keeps its gaps in proportion (5.25 to 9 m at 1.5), and &riderfar=0 gives back 3.5 to 6 m', () => {
  const party = { riders: [{ road: 'kaido', count: 3, size: [6, 6], speed: 6, far_size: 1.5 }] };
  for (const [search, lo, hi] of [['?debug=1', H.riderGapMin * 1.5, H.riderGapMax * 1.5], ['?debug=1&riderfar=0', H.riderGapMin, H.riderGapMax]]) {
    const hs = prepareHorses(context(party, { roads: { kaido: straight(400, 2) }, search })).horses;
    assert.equal(hs.length, 18);
    for (let g = 0; g < 3; g++) {
      const group = hs.filter(h => h.group === `rider-0-${g}`).sort((a, b) => a.member - b.member);
      for (let i = 1; i < group.length; i++) {
        const gap = group[i - 1].s0 - group[i].s0;
        assert(gap >= lo - 1e-9 && gap <= hi + 1e-9, `${search} gap ${gap}`);
      }
    }
  }
});
