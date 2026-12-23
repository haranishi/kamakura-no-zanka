import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bridgeSites, deckHeight } from '../../dist/valley/kamakura-bridges.js';
import { HARBOR } from '../../dist/valley/kamakura-harbor.js';
import { hallParts, hallPlans } from '../Studio/dressing.mjs';
import { harborItems } from '../Studio/waterfront.mjs';
import { placement } from '../Studio/placement.mjs';
import { getMap, makeStage } from '../Studio/stage.mjs';
import { exportScene } from '../Studio/export-ue.mjs';

const worlds = process.env.KZ_WORLDS_DIR;
const real = { skip: !worlds && 'KZ_WORLDS_DIR is unset' };
const map = 'kamakura-escape';
const reference = new URL('../Generated/kamakura-escape/scene.json', import.meta.url);
const expected = {
  bridges: 2, pines: 27, torii: 2, berms: 96, tufts: 586,
  pavers: 26, lanterns: 2, gorinto: 48, jizo: 1, banners: 13, yards: 56, boats: 0, hearth_smoke: 0,
  fences: 645, burnt: 0, repair: 0, gardens: 1, tents: 6, smoke: 0, lanes: 12,
  burnt_hall: 0, buddha_ruins: 0, beach_boats: 20, racks: 0, sails: 0, harbor_boats: 0, harbor_props: 0,
  shore: 1631, wet_banks: 378, rocks: 225, foam: 167, fields: 209, stands: 1892,
  fire_sources: 4, burning_houses: 6, people: 119, crowds: 130, kites: 5, crows: 6, flocks: 57,
  butterflies: 0, dragonflies: 1926, drift: 513,
};
const sum = (items, key) => items.reduce((n, p) => n + p[key], 0);
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, a + ' vs ' + b);
function byKind(items) {
  const counts = {};
  for (const { kind } of items) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
}

function checkPlacement(p, terrain, key) {
  const { east, north, up, bearing } = p;
  assert.ok([east, north, up, bearing].every(Number.isFinite), key);
  assert.ok(Math.abs(east) <= 440 && Math.abs(north) <= 440, key);
  assert.ok(bearing >= 0 && bearing < 360, key);
  near(up, terrain.heightAt(east, -north), .3);
  assert.ok([p.width_m, p.length_m, p.height_m, p.size_m, p.scale, p.radius_m].some(n => n > 0)
    || (p.count === 1 && p.radius_m === 0), key);
}

// Polyline heights may be absolute deck, canopy or mesh coordinates.
function checkPoints(array, key) {
  if (typeof array[0] === 'number') {
    assert.equal(array.length, 3, key);
    assert.ok(array.every(Number.isFinite) && Math.abs(array[0]) <= 440 && Math.abs(array[1]) <= 440, key);
  } else for (const part of array) checkPoints(part, key);
}

test('prologue dressing covers all layers and matches Web ground, decks and populations', real, async () => {
  const { dressing: d, houses } = await makeStage(worlds);
  const { data, terrain } = await getMap(worlds);
  assert.deepEqual(Object.keys(d).sort(), Object.keys(expected).sort());
  for (const [key, count] of Object.entries(expected)) {
    assert.ok(Array.isArray(d[key]), key);
    assert.equal(d[key].length, count, key);
    for (const p of d[key]) {
      checkPlacement(p, terrain, key);
      for (const [name, values] of Object.entries(p)) {
        if (name.endsWith('_m') && Array.isArray(values) && name !== 'banks_m') checkPoints(values, key);
      }
    }
  }
  const sites = bridgeSites(data, terrain);
  for (const [i, bridge] of d.bridges.entries()) {
    const s = sites[i], angle = bridge.bearing * Math.PI / 180;
    near(Math.sin(angle), s.ux);
    near(Math.cos(angle), -s.uz);
    for (const [j, [east, north, up]] of bridge.deck_m.entries()) {
      const u = s.start + (s.end - s.start) * j / (bridge.deck_m.length - 1);
      near(east, s.x + u * s.ux);
      near(north, -s.z - u * s.uz);
      near(up, deckHeight(s, u));
    }
    assert.equal(bridge.rails.length, 2);
    for (const rail of bridge.rails) {
      checkPoints(rail.levels_m, 'rail');
      for (const p of rail.posts) checkPlacement(p, terrain, 'post');
    }
    assert.equal(bridge.piers.length, s.piers.length);
    for (const p of bridge.piers) checkPlacement(p, terrain, 'pier');
  }
  assert.ok(d.lanterns.every(p => p.lit));
  assert.deepEqual(d.torii.map(p => p.number), [2, 1]);
  assert.deepEqual(byKind(d.fences), { bamboo: 416, board: 165, log: 64 });
  assert.deepEqual(byKind(d.shore), { pebble: 1142, weed: 306, wood: 4, shell: 179 });
  assert.deepEqual(d.burning_houses.map(p => p.house_id), [44, 45, 43, 79, 58, 118]);
  for (const h of d.burning_houses) {
    const house = houses[h.house_index];
    assert.equal(house.id, h.house_id);
    near(h.east, house.east);
    near(h.north, house.north);
    near(h.bearing, house.bearing);
  }
  for (const f of d.fire_sources) {
    const burning = d.burning_houses.filter(h => h.fire_id === f.fire_id);
    assert.equal(f.smoke, 32);
    assert.equal(sum(burning, 'embers'), f.ground ? 0 : f.embers);
  }
  assert.equal(sum(d.crowds, 'count'), 200);
  assert.equal(d.people.filter(p => p.moving).length, 72);
  assert.equal(sum(d.crows, 'count'), 22);
  assert.equal(sum(d.flocks, 'count'), 542);
  assert.deepEqual(['leaf', 'petal', 'firefly'].map(k => d.drift.filter(p => p[k] > 0).length), [511, 142, 95]);
  assert.equal(sum(d.fields, 'count'), 2467);
  assert.deepEqual(byKind(d.fields), { hamahirugao: 42, kikyo: 24, ominaeshi: 8, susuki: 31, yamayuri: 104 });
});

test('1009 prologue retains all original scene values and the eleven raster digests', {
  skip: real.skip || (!existsSync(reference) && 'private reference scene is absent'),
}, async t => {
  const before = JSON.parse(readFileSync(reference));
  const out = mkdtempSync(fileURLToPath(new URL('../Generated/dressing-test-', import.meta.url)));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const { manifest } = await exportScene({ worlds, map, out, size: 1009 });
  const after = JSON.parse(readFileSync(join(out, 'scene.json')));
  for (const [a, b, keys] of [
    [after, before, ['looks', 'sets', 'soldiers', 'horses', 'paddy']],
    [after.atmosphere, before.atmosphere, ['preset', 'sun_azimuth_deg', 'sun_elevation_deg']],
    [after.world.landscape, before.world.landscape, ['spacing_east_m', 'spacing_north_m']],
  ]) {
    for (const key of keys) if (!Object.hasOwn(b, key)) delete a[key];
  }
  // Keep private scene contents out of assertion diffs.
  assert.ok(isDeepStrictEqual(after, before), 'prologue scene changed');
  const names = Object.keys(manifest.outputs).filter(name => !name.endsWith('.json'));
  assert.equal(names.length, 11);
  const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
  for (const name of names) assert.equal(digest(join(out, name)), digest(new URL(name, reference)), name);
});

const slope = { heightAt: (x,z) => 4 + x * .02 - z * .01, cell: 2,
  bounds: { minX: -439, maxX: 439, minZ: -439, maxZ: 439 } };

test('ruin flags select separate burnt and open-air plans on sloping ground', () => {
  function record(id, part, x, ruin) {
    const base = { id, x, z: 12, w: 32, d: 27, height: 13, rotY: .7 };
    return { node: { node: id, part, ruin }, base, bounds: base };
  }
  const records = [record('east', 'hall', 50, 'burnt'), record('west', 'hall', -50), record('statue', 'buddha', -50)];
  const { plans } = hallPlans(records, slope, '');
  const { burnt_hall, buddha_ruins } = hallParts(plans, placement(slope));
  assert.ok(burnt_hall.some(p => p.kind === 'ash' && p.outline_m.length > 2));
  assert.ok(burnt_hall.some(p => p.kind === 'beam' && p.length_m > 0 && p.end_m));
  assert.ok(buddha_ruins.some(p => p.kind === 'repair' && p.end_m));
  for (const p of [...burnt_hall, ...buddha_ruins]) checkPlacement(p, slope, p.kind);
  assert.equal(hallPlans(records, slope, '?buddha=hall&ruins=0').plans.length, 0);
});

test('offshore shuttle preserves the route centre, initial pose, rack and mooring', () => {
  const sail = { kind: 'sail', x: 10, y: -.25, z: 4, tx: 0, tz: 1, phase: Math.PI/2, period: 5, afloat: true, w: 3, d: 14 };
  const rack = { kind: 'rack', x: 22, z: 21, w: 6, d: 1, yaw: .5 };
  const rope = { kind: 'rope', x: 8, y: 1, z: 2, endX: 11, endY: 1, endZ: 6 };
  const { sails, racks, harbor_props } = harborItems({ items: [sail, rack], infra: [rope] }, placement(slope));
  const span = HARBOR.routeSpan / 2;
  assert.deepEqual(sails[0].route_m, [[10, span-4, -.25], [10, -span-4, -.25]]);
  near(sails[0].start_m[1], -span-4);
  assert.equal(racks[0].height_m, HARBOR.rackHeight);
  assert.equal(harbor_props[0].length_m, 5);
  assert.deepEqual(harbor_props[0].end_m, [11, -6, 1]);
});
