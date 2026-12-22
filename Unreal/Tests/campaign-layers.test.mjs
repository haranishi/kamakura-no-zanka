import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSets, prepareSets } from '../../dist/valley/kamakura-sets.js';
import { FIELD_KINDS, createFieldCell, stepFieldCell } from '../../dist/valley/kamakura-fields.js';
import { campaignLayers } from '../Studio/campaign-layers.mjs';
import { finishFieldCell } from '../Studio/life.mjs';

const terrain = {
  cell: 2, bounds: { minX: -80, maxX: 80, minZ: -80, maxZ: 80 },
  heightAt: (x,z) => 10 + x * .02 + z * .01,
  waterAt: (x,z) => Math.abs(z - 20) < 2 ? 1 : 0,
};

test('camps preserve slope seating, scaled footprints, wall bends and the direction of stairs', () => {
  const sets = decodeSets({ schema: 'kz-sets/0.1', items: [
    { type: 'tent', x: 12, y: 6, yaw: 90, size: [6, 4], style: 'awning' },
    { type: 'bales', x: 18, y: 6, count: 12, stack: 'wall', width: 4, size: 1.2 },
    { type: 'steps', xy_m: [[5, 5], [2, 5]], width: 2 },
  ], walls: [{ type: 'curtain', xy_m: [[1, 2], [1, 7], [-1, 7]], height: 2 }] });
  const { layers, boxes } = campaignLayers({ sets, meta: {} }, terrain);
  const { items, walls } = layers.sets;
  assert.equal(items.length, sets.items.length);
  assert.equal(walls.length, sets.walls.length);
  assert.ok(boxes.length > 0);
  assert.equal(items[0].bearing, 90);
  assert.equal(items[0].north, 6);
  assert.equal(items[0].pivot_up_m, prepareSets(sets, terrain).items[0].deck);
  assert.ok(items[0].pivot_up_m > items[0].up);
  assert.deepEqual([items[0].width_m, items[0].depth_m], [6, 4]);
  assert.deepEqual(items[1].options, { count: 12, width: 4, stack: 'wall', size: 1.2 });
  assert.equal(items[2].bearing, 270);
  assert.equal(items[2].depth_m, 3);
  assert.ok(walls[0].xyz_m.some(([x,n]) => x === 1 && n === 7));
  for (const [x,n,h] of [...walls[0].xyz_m, ...items[2].xyz_m]) assert.equal(h, terrain.heightAt(x, -n));
});

test('water and spacing exclusions survive conversion, moving horses follow the road over the deck', () => {
  const data = { meta: {
    soldiers: [
      { x: 9, y: 6, yaw: 90, kind: 'guard', pose: 'kneel', cape: 1 },
      { x: 9, y: 6, kind: 'scout' }, { x: 9, y: -20, kind: 'spear' },
    ],
    horses: {
      standing: [{ x: 4, y: -20 }, { x: 4, y: 6, pose: 'graze', load: 'bundles' }],
      trains: [{ road: 'lane', count: 1, size: [2, 2], speed: 1, reverse: true }],
      riders: [{ road: 'lane', count: 1, size: [1, 1], speed: 3 }],
    },
  }, roads: { lane: { xyz_m: [[0, 60, 0], [0, -20, 0], [0, -60, 0]], width_m: 3 } } };
  const walking = { ...terrain, heightAt: (x,z) => x === 0 && z === 20 ? 15 : terrain.heightAt(x,z) };
  const { soldiers, horses } = campaignLayers(data, terrain, walking).layers;
  assert.equal(soldiers.length, 1);
  const [s] = soldiers;
  assert.deepEqual([s.east, s.north, s.bearing, s.kind, s.pose, s.cape], [9, 6, 90, 'guard', 'kneel', true]);
  assert.equal(horses.length, 4);
  const [a,b,rider,grazer] = horses;
  assert.equal(a.bearing, 0);
  assert.equal(a.group, b.group);
  assert.equal(a.route_m[0][1], -60);
  assert.equal(a.route_m[1][2], 15);
  assert.equal(rider.bearing, 180);
  assert.equal(rider.rider, true);
  assert.deepEqual(rider.route_m, a.route_m.toReversed());
  assert.equal(grazer.pose, 'graze');
  assert.equal(grazer.load, 'bundles');
  assert.deepEqual(grazer.route_m, []);
  for (const p of [s, grazer]) {
    assert.ok(Math.abs(p.east) > data.roads.lane.width_m / 2);
    assert.equal(terrain.waterAt(p.east, -p.north), 0);
  }
});

test('only connected, level plots are flooded at the lowest mud plus depth', () => {
  const data = { meta: { grid: { width: 5, height: 3, cell_m: 2 }, paddy: { water: true, depth_m: .1 } },
    surface: Uint8Array.of(7,7,0,0,7, 7,0,0,0,0, 0,0,7,7,7) };
  const ground = { ...terrain, heightAt: (x,z) => z === 2 ? x : 5 + x * .05 };
  const { paddy } = campaignLayers(data, ground).layers;
  assert.equal(paddy.groups.length, 1);
  assert.equal(paddy.cell_m, 2);
  assert.equal(paddy.groups[0].up, 4.8 + .1);
  assert.deepEqual(paddy.groups[0].cells_m, [[-4, 2], [-4, -0], [-2, 2]]);
});

test('the field shortcut matches every Web record, including hand-set shrubs', () => {
  const map = { mayIntersect: () => true, handAt: () => [{ x: 2, z: 3, scale: 1 }],
    fieldAt: (x,z) => ({ kind: FIELD_KINDS[Math.floor(x) % FIELD_KINDS.length], strength: z / 10 }) };
  for (const density of [.1, .5, 1, 2, 3]) {
    const expected = createFieldCell(map, 0, 0, { density });
    const actual = createFieldCell(map, 0, 0, { density });
    stepFieldCell(map, expected, expected.total);
    finishFieldCell(map, actual);
    assert.deepEqual(actual.records, expected.records);
  }
});
