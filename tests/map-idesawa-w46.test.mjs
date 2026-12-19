// W2c-46 (requirement WW31): Idesawa's camp shades and smoke, and the lookout's mossy slope, as the overlook must read them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../tools/worlds/idesawa.mjs';
import { decodeSets } from '../dist/valley/kamakura-sets.js';

const ov = MAP.meta.overlook;
const bearingTo = (x, y) => ((Math.atan2(ov.east - x, ov.north - y) * 180) / Math.PI + 360) % 360;
const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const items = MAP.sets.items;

test('the camp has two raked linen shades, low front edge to the overlook, on the old awnings\' footprints', () => {
  const shades = items.filter(i => i.type === 'tent' && i.style === 'shade');
  assert.equal(shades.length, 2);
  assert.equal(items.filter(i => i.type === 'tent' && i.style === 'awning').length, 0);
  for (const s of shades) {
    assert.deepEqual(s.size, [6.5, 5.2], 'the footprint of the awning it replaced');
    assert.ok(turn(s.yaw, bearingTo(s.x, s.y)) <= 10, `front (yaw ${s.yaw}) toward the overlook`);
  }
  decodeSets(MAP.sets);
});

test('the two fires over dark wood are cooking places of six, the rings clear of each other and inside the palisade', () => {
  const fires = items.filter(i => i.type === 'campfire');
  for (const [cx, cy] of [[40.4, 165.3], [66.1, 153.6]]) {
    const ring = fires.filter(f => Math.hypot(f.x - cx, f.y - cy) <= 1.3);
    assert.equal(ring.length, 6, `six fires round (${cx}, ${cy})`);
    for (const a of ring) for (const b of ring) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 1.1, 'stone rings 1 m across do not overlap');
    for (const f of ring) assert.ok(f.x >= 38.6 && f.x <= 67.4 && f.y >= 148.6 && f.y <= 177.4, 'inside the palisade');
  }
});

test('the new mossy outcrops come after every older rock group, so those keep their places', () => {
  const ids = MAP.works.rocks.map(r => r.id);
  const added = ['slope_outcrop', 'corner_outcrop'];
  assert.deepEqual(ids.slice(-added.length), added);
  for (const id of added) assert.equal(MAP.works.rocks.find(r => r.id === id).moss, 1);
});

test('the two camp huts lay their thatch in five bands, and the lookout\'s two men are drawn at the largest size an entry may take', () => {
  const huts = items.filter(i => i.type === 'shed');
  assert.equal(huts.length, 2);
  for (const h of huts) {
    assert.equal(h.roof, 'thatch');
    assert.equal(h.courses, 5);
    // The footprints are the ones the camp was laid out with: the forest round it keeps its places.
    assert.ok(h.size[0] === 8 && h.size[1] === 4.5 || h.size[0] === 7 && h.size[1] === 4.5, `size ${h.size}`);
  }
  const decoded = decodeSets(MAP.sets).items.filter(i => i.type === 'shed');
  assert.deepEqual(decoded.map(i => i.courses), [5, 5]);
  const watch = MAP.soldiers.filter(e => Math.hypot(e.x + 12, e.y - 32) < 3);
  assert.equal(watch.length, 2, 'the man with the spear and the one seated beside him');
  for (const e of watch) assert.equal(e.size, 1.3);
});
