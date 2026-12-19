// W2c-46 (requirement WW31.5): Onakage's camp shade, the highway's band and the archer's rock, as the overlook must read them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../tools/worlds/onakage.mjs';
import { decodeSets } from '../dist/valley/kamakura-sets.js';

const ov = MAP.meta.overlook;
const bearingTo = (x, y) => ((Math.atan2(ov.east - x, ov.north - y) * 180) / Math.PI + 360) % 360;
const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test('the camp shade is the raked linen style, its low front edge turned to the overlook', () => {
  const shade = MAP.sets.items.find(i => i.type === 'tent' && i.style === 'shade');
  assert.ok(shade, 'a sun shade in the camp');
  assert.deepEqual(shade.size, [12, 6], 'the footprint of the awning it replaced (a new footprint moves the wood)');
  assert.ok(turn(shade.yaw, bearingTo(shade.x, shade.y)) <= 10, `front (yaw ${shade.yaw}) toward the overlook`);
  assert.equal(MAP.sets.items.filter(i => i.type === 'tent' && i.style === 'awning').length, 0);
  const carts = MAP.sets.items.filter(i => i.type === 'cart');
  assert.equal(carts.length, 2);
  for (const c of carts) assert.deepEqual([c.load, c.size], ['bales', 1.3], 'loaded and at the size cap, so the stout wheels apply');
});

test('the highway is a wide band of brown earth from the knoll foot to the gate; its first leg keeps the old band', () => {
  const sand = MAP.landuse.filter(u => u.class === 'sand');
  assert.ok(sand.length >= 20, 'every leg and bend up to the gate');
  for (const u of sand) if (u.circle) assert.ok(u.circle[2] >= 4, 'bends 8 m across');
  // The first leg (out of the frame, through the open wood) keeps the mud band of 3 m a side: wider, its cells change the
  // ground the wood's shuffle may use, and some 760 trees of the map move.
  const mud = MAP.landuse.filter(u => u.class === 'mud' && u.poly && u.feather === 0.5);
  assert.equal(mud.length, 1);
  const { grass, sand: earth, road } = MAP.ground;
  assert.deepEqual(earth, road, 'the painted road cells match the band');
  assert.ok(lum(grass) - lum(earth) >= 70, `earth (${lum(earth).toFixed(0)}) darker than the grass (${lum(grass).toFixed(0)})`);
  assert.ok(earth[0] - earth[2] >= 60, 'a warm brown, not grey');
});

test('the archer stands on mid-grey stone, darker than his pale straw', () => {
  const stone = MAP.ground.gravel;
  assert.ok(lum(stone) <= 150 && lum(stone) >= 120, `stone ${lum(stone).toFixed(0)}`);
  assert.ok(Math.max(...stone) - Math.min(...stone) <= 12, 'grey');
  const archer = MAP.soldiers.find(s => s.watch);
  assert.equal(archer.far_size, 1.7);
  assert.equal(archer.size, 1.3);
});

test('every banner of the gate and the camp carries the crest of two dark bars, and the camp\'s two stand 6.5 m (final check of W2c-46)', () => {
  const banners = MAP.sets.items.filter(i => i.type === 'banner');
  assert.equal(banners.length, 4, 'two at the gate, two at the camp');
  for (const b of banners) assert.equal(b.crest, 'hikiryo', `banner at (${b.x}, ${b.y})`);
  const camp = banners.filter(b => b.x < 0), gate = banners.filter(b => b.x > 0);
  assert.equal(camp.length, 2);
  for (const b of camp) assert.equal(b.height, 6.5);
  for (const b of gate) assert.equal(b.height, 7, 'the gate\'s banners keep their height and so their footprint');
  assert.deepEqual(decodeSets(MAP.sets).items.filter(i => i.type === 'banner').map(i => i.crest), Array(4).fill('hikiryo'));
});
