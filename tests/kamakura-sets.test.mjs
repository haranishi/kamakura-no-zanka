import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as THREE from '../dist/vendor/three.module.min.js';
import { SETS as S, SET_ITEM_TYPES, SET_WALL_TYPES, decodeSets, setsEnabled, setsPolicy, setsWorld, prepareSets, setsPlacementBatches } from '../dist/valley/kamakura-sets.js';
import { SETS_ART, buildSetsGeometries } from '../dist/valley/kamakura-sets-kit.js';
import { createKamakuraSets, addSetsBoxes, installSetsShader, SETS_ATTRIBUTE_SLOTS, SETS_SHADER_PARS, SETS_BEGIN_VERTEX, SETS_EMBER_FRAGMENT, SETS_CLOTH_FRAGMENT_PARS, SETS_CLOTH_LIGHT } from '../dist/valley/kamakura-sets-view.js';
import { loadKamakura } from '../dist/valley/kamakura-data.js';
import { addColliderCircles, buildColliders, moveActor, segmentBlocked } from '../dist/valley/collision.js';
import { fixture } from './helpers/kamakura-fixture.mjs';
import { writeSetsPreviews } from '../tools/preview-mesh.mjs';

const makeWind = () => ({ uTime: { value: 0 }, uWind: { value: 1 }, uWindDir: { value: new THREE.Vector2(1, 0) }, uGuideMix: { value: 0 } });

const near = (a, b, tol = 1e-6) => assert(Math.abs(a - b) < tol, `${a} != ${b}`);
const flatTerrain = { bounds: { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 }, heightAt: () => 5, waterAt: () => 0, slopeAt: () => 0, walkable: () => true };

function allTypesSource() {
  return {
    schema: 'kz-sets/0.1',
    items: [
      { type: 'banner', x: 0, y: 0, yaw: 0, height: 5 },
      { type: 'tent', x: 10, y: 0, yaw: 15, style: 'ridge', size: [7.5, 4.5] },
      { type: 'tent', x: 22, y: 0, yaw: 0, style: 'awning', size: [6.5, 4] },
      { type: 'tent', x: 34, y: 0, yaw: 90, style: 'lean', size: [5, 3.5] },
      { type: 'tower', x: 46, y: 0, yaw: 0, height: 6 },
      { type: 'lookout', x: 56, y: 0, yaw: 180, height: 1.2, size: [3, 3] },
      { type: 'bales', x: 66, y: 0, yaw: 45, count: 14 },
      { type: 'lumber', x: 76, y: 0, yaw: 30, count: 9, length: 5 },
      { type: 'cart', x: 86, y: 0, yaw: 0, load: 'none' },
      { type: 'cart', x: 92, y: 0, yaw: 270, load: 'bales' },
      { type: 'campfire', x: 100, y: 0, yaw: 0 },
      { type: 'shed', x: 112, y: 0, yaw: 0, size: [8, 4], roof: 'thatch', wall: 'none' },
      { type: 'shed', x: 124, y: 0, yaw: 90, size: [6, 4], roof: 'board', wall: 'back' },
      { type: 'gate', x: 136, y: 0, yaw: 0, width: 3.6 },
      { type: 'torii', x: 146, y: 0, yaw: 0, width: 3 },
      { type: 'shrine', x: 158, y: 0, yaw: 0, size: [4.5, 5] },
      { type: 'shimenawa', x: 170, y: 0, yaw: 0, radius: .8 },
      { type: 'steps', xy_m: [[180, 0], [180, 8]], width: 2 },
    ],
    walls: [
      { type: 'palisade', xy_m: [[0, 20], [20, 20], [20, 35]], height: 2.2 },
      { type: 'bamboo_fence', xy_m: [[30, 20], [45, 20]], height: 1.1 },
      { type: 'curtain', xy_m: [[50, 20], [65, 20]], height: 1.8 },
      { type: 'stakes', xy_m: [[70, 20], [85, 20]], height: 1.3 },
    ],
  };
}

const bigBounds = { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 };
function makeContext(source = allTypesSource(), { search = '?debug=1', quality = 'standard', terrain = flatTerrain, wind = makeWind(), colliders = buildColliders({ bounds: bigBounds }) } = {}) {
  const c = {
    data: { sets: decodeSets(source) }, search, quality, terrain,
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
  };
  if (wind) c.wind = wind;
  if (colliders) c.colliders = colliders;
  return c;
}
function finish(layer, c) {
  c.camera.position.set(0, 10, 0);
  const frame = { dt: 1 / 60, time: 0, wind: 1, windDir: [1, 0], pos: c.camera.position, camera: c.camera };
  for (let i = 0; i < 200; i++) {
    layer.update(frame);
    if (globalThis.__kzSets?.().ready) return frame;
  }
  assert.fail('sets preparation did not finish');
}

test('decoder: accepts all 14 item types, 4 wall types, defaults, boundaries, and empty arrays', () => {
  const empty = decodeSets({ schema: 'kz-sets/0.1' });
  assert.deepEqual(empty, { schema: 'kz-sets/0.1', items: [], walls: [] });

  // Verify every default when optional keys are omitted.
  const defaults = decodeSets({
    schema: 'kz-sets/0.1',
    items: [
      { type: 'banner', x: 1, y: 2 },
      { type: 'tent', x: 1, y: 2 },
      { type: 'tower', x: 1, y: 2 },
      { type: 'lookout', x: 1, y: 2 },
      { type: 'bales', x: 1, y: 2 },
      { type: 'lumber', x: 1, y: 2 },
      { type: 'cart', x: 1, y: 2 },
      { type: 'campfire', x: 1, y: 2 },
      { type: 'shed', x: 1, y: 2 },
      { type: 'gate', x: 1, y: 2 },
      { type: 'torii', x: 1, y: 2 },
      { type: 'shrine', x: 1, y: 2 },
      { type: 'shimenawa', x: 1, y: 2 },
      { type: 'steps', xy_m: [[0, 0], [3, 4]] },
    ],
    walls: [
      { type: 'palisade', xy_m: [[0, 0], [10, 0]] },
      { type: 'bamboo_fence', xy_m: [[0, 0], [10, 0]] },
      { type: 'curtain', xy_m: [[0, 0], [10, 0]] },
      { type: 'stakes', xy_m: [[0, 0], [10, 0]] },
    ],
  });
  assert.equal(defaults.items[0].height, 5);
  assert.equal(defaults.items[0].yaw, 0);
  assert.equal(defaults.items[1].style, 'ridge');
  assert.deepEqual(defaults.items[1].size, [7, 4.5]);
  assert.equal(defaults.items[2].height, 6);
  assert.equal(defaults.items[3].height, 1.2);
  assert.deepEqual(defaults.items[3].size, [3, 3]);
  assert.equal(defaults.items[4].count, 12);
  assert.equal(defaults.items[5].count, 9);
  assert.equal(defaults.items[5].length, 5);
  assert.equal(defaults.items[6].load, 'none');
  assert.deepEqual(defaults.items[8].size, [8, 4]);
  assert.equal(defaults.items[8].roof, 'thatch');
  assert.equal(defaults.items[8].wall, 'none');
  assert.equal(defaults.items[9].width, 3.6);
  assert.equal(defaults.items[10].width, 3);
  assert.equal(defaults.items[10].color, 'plain');
  assert.deepEqual(defaults.items[11].size, [4.5, 5]);
  assert.equal(defaults.items[12].radius, .8);
  assert.equal(defaults.items[13].width, 2);
  assert.deepEqual(defaults.walls.map(w => w.height), [2.2, 1.1, 1.8, 1.3]);

  // Exact range boundaries and input limits accepted.
  const bounds = decodeSets({
    schema: 'kz-sets/0.1',
    items: [
      { type: 'banner', x: -1e6, y: 1e6, yaw: 360, height: 3 },
      { type: 'banner', x: 1e6, y: -1e6, yaw: 0, height: 8 },
      { type: 'tent', x: 0, y: 0, style: 'awning', size: [3, 2.5] },
      { type: 'tent', x: 0, y: 0, style: 'lean', size: [12, 8] },
      { type: 'tower', x: 0, y: 0, height: 4 }, { type: 'tower', x: 0, y: 0, height: 10 },
      { type: 'lookout', x: 0, y: 0, height: .5, size: [2, 2] }, { type: 'lookout', x: 0, y: 0, height: 3, size: [6, 6] },
      { type: 'bales', x: 0, y: 0, count: 1 }, { type: 'bales', x: 0, y: 0, count: 80 },
      { type: 'lumber', x: 0, y: 0, count: 3, length: 2 }, { type: 'lumber', x: 0, y: 0, count: 40, length: 8 },
      { type: 'cart', x: 0, y: 0, load: 'bales' },
      { type: 'shed', x: 0, y: 0, size: [4, 2.5], roof: 'board', wall: 'back' },
      { type: 'shed', x: 0, y: 0, size: [16, 7], roof: 'thatch', wall: 'none' },
      { type: 'gate', x: 0, y: 0, width: 2.5 }, { type: 'gate', x: 0, y: 0, width: 6 },
      { type: 'torii', x: 0, y: 0, width: 2 }, { type: 'torii', x: 0, y: 0, width: 5, color: 'vermilion' },
      { type: 'shrine', x: 0, y: 0, size: [3, 3] }, { type: 'shrine', x: 0, y: 0, size: [8, 8] },
      { type: 'shimenawa', x: 0, y: 0, radius: .3 }, { type: 'shimenawa', x: 0, y: 0, radius: 2 },
      { type: 'steps', xy_m: [[0, 0], [1, 0]], width: 1 }, { type: 'steps', xy_m: [[0, 0], [0, 1]], width: 5 },
      { type: 'steps', xy_m: [[0, 0], [90, 120]], width: 2 }, // exactly 150 m long: the longest accepted flight.
    ],
    walls: [
      { type: 'palisade', xy_m: [[0, 0], [600, 0]], height: 1.6 },
      { type: 'palisade', xy_m: [[0, 10], [600, 10]], height: 3.2 },
      { type: 'bamboo_fence', xy_m: [[0, 20], [300, 20]], height: .8 },
      { type: 'bamboo_fence', xy_m: [[0, 30], [300, 30]], height: 1.6 },
      { type: 'curtain', xy_m: [[0, 40], [300, 40]], height: 1.4 },
      { type: 'curtain', xy_m: [[0, 50], [200, 50]], height: 2.4 },
      { type: 'stakes', xy_m: [[0, 60], [100, 60]], height: .9 },
      { type: 'stakes', xy_m: [[0, 70], [100, 70]], height: 1.8 },
    ],
  });
  assert.equal(bounds.walls.length, 8);
  // Exact item, wall, point and total wall length limits accepted (400 items, 64 walls, 128 points, 2,500 m).
  assert.equal(decodeSets({ schema: 'kz-sets/0.1', items: Array.from({ length: S.items }, (_, i) => ({ type: 'campfire', x: i, y: 0 })) }).items.length, S.items);
  assert.equal(decodeSets({ schema: 'kz-sets/0.1', walls: Array.from({ length: S.walls }, (_, i) => ({ type: 'curtain', xy_m: [[i, 0], [i, 10]] })) }).walls.length, S.walls);
  assert.equal(decodeSets({ schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: Array.from({ length: S.wallPoints }, (_, i) => [i, 0]) }] }).walls[0].xy_m.length, S.wallPoints);
});

test('decoder: strictly rejects unknown schema/types/keys, bad types, out-of-range values and limits', () => {
  const bad = [
    null, undefined, [], {}, { schema: 'kz-sets/0.2' }, { schema: 'kz-sets/0.1', extra: 1 },
    { schema: 'kz-sets/0.1', items: null }, { schema: 'kz-sets/0.1', items: {} },
    { schema: 'kz-sets/0.1', walls: null }, { schema: 'kz-sets/0.1', walls: {} },
    { schema: 'kz-sets/0.1', items: [null] },
    { schema: 'kz-sets/0.1', items: [{ type: 'cannon', x: 0, y: 0 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'campfire', x: 0, y: 0, extra: 1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'banner', x: NaN, y: 0 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'banner', x: Infinity, y: 0 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'banner', x: 1e6 + 1, y: 0 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'banner', x: 0, y: -1e6 - 1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'banner', x: 0, y: 0, yaw: -1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'banner', x: 0, y: 0, yaw: 361 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'banner', x: 0, y: 0, height: 2.9 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'banner', x: 0, y: 0, height: 8.1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'banner', x: 0, y: 0, height: '5' }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'tent', x: 0, y: 0, style: 'dome' }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'tent', x: 0, y: 0, size: [2.9, 4] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'tent', x: 0, y: 0, size: [12.1, 4] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'tent', x: 0, y: 0, size: [5, 2.4] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'tent', x: 0, y: 0, size: [5, 8.1] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'tent', x: 0, y: 0, size: [5] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'tower', x: 0, y: 0, height: 3.9 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'tower', x: 0, y: 0, height: 10.1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'lookout', x: 0, y: 0, height: .49 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'lookout', x: 0, y: 0, height: 3.1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'lookout', x: 0, y: 0, size: [1.9, 3] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'lookout', x: 0, y: 0, size: [3, 6.1] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'bales', x: 0, y: 0, count: 0 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'bales', x: 0, y: 0, count: 81 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'bales', x: 0, y: 0, count: 3.5 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'lumber', x: 0, y: 0, count: 2 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'lumber', x: 0, y: 0, count: 41 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'lumber', x: 0, y: 0, count: 4.2 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'lumber', x: 0, y: 0, length: 1.9 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'lumber', x: 0, y: 0, length: 8.1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'cart', x: 0, y: 0, load: 'stone' }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shed', x: 0, y: 0, size: [3.9, 4] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shed', x: 0, y: 0, size: [16.1, 4] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shed', x: 0, y: 0, size: [8, 2.4] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shed', x: 0, y: 0, size: [8, 7.1] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shed', x: 0, y: 0, roof: 'tile' }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shed', x: 0, y: 0, wall: 'all' }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'gate', x: 0, y: 0, width: 2.4 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'gate', x: 0, y: 0, width: 6.1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'torii', x: 0, y: 0, width: 1.9 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'torii', x: 0, y: 0, width: 5.1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shrine', x: 0, y: 0, size: [2.9, 4] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shrine', x: 0, y: 0, size: [4, 8.1] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shimenawa', x: 0, y: 0, radius: .29 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'shimenawa', x: 0, y: 0, radius: 2.1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'steps', xy_m: [[0, 0]] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'steps', xy_m: [[0, 0], [1, 0], [2, 0]] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'steps', xy_m: [[0, 0], [0, 0]] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'steps', xy_m: [[0, 0], [1, 0]], width: .9 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'steps', xy_m: [[0, 0], [1, 0]], width: 5.1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'steps', x: 0, y: 0, xy_m: [[0, 0], [1, 0]] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'steps', yaw: 0, xy_m: [[0, 0], [1, 0]] }] },
    { schema: 'kz-sets/0.1', walls: [null] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'stone_wall', xy_m: [[0, 0], [5, 0]] }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: [[0, 0], [5, 0]], extra: 1 }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: [[0, 0]] }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: [[0, 0], [0, 0]] }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: [[0, 0], [5, 0]], height: 1.59 }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: [[0, 0], [5, 0]], height: 3.21 }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'bamboo_fence', xy_m: [[0, 0], [5, 0]], height: .79 }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'bamboo_fence', xy_m: [[0, 0], [5, 0]], height: 1.61 }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'curtain', xy_m: [[0, 0], [5, 0]], height: 1.39 }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'curtain', xy_m: [[0, 0], [5, 0]], height: 2.41 }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'stakes', xy_m: [[0, 0], [5, 0]], height: .89 }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'stakes', xy_m: [[0, 0], [5, 0]], height: 1.81 }] },
    { schema: 'kz-sets/0.1', items: Array.from({ length: S.items + 1 }, (_, i) => ({ type: 'campfire', x: i, y: 0 })) },
    { schema: 'kz-sets/0.1', walls: Array.from({ length: S.walls + 1 }, (_, i) => ({ type: 'curtain', xy_m: [[i, 0], [i, 1]] })) },
    { schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: Array.from({ length: S.wallPoints + 1 }, (_, i) => [i, 0]) }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: [[0, 0], [2500.01, 0]] }] },
    { schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: [[0, 0], [1250, 0]] }, { type: 'curtain', xy_m: [[0, 5], [1250.01, 5]] }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'torii', x: 0, y: 0, color: 'red' }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'torii', x: 0, y: 0, color: 1 }] },
    { schema: 'kz-sets/0.1', items: [{ type: 'gate', x: 0, y: 0, color: 'plain' }] },
  ];
  for (const sample of bad) assert.throws(() => decodeSets(sample), /陣営の作り物/);
});

test('loader and activation: absent/off never fetches sets.json; factory returns null; invalid meta/file rejected', async () => {
  const f = fixture({ width: 3, height: 3 }), calls = [], sample = allTypesSource();
  const fetcher = async url => {
    calls.push(path.basename(url));
    return { ok: true, json: async () => url.endsWith('meta.json') ? f.meta : sample, arrayBuffer: async () => url.endsWith('height_u16.bin') ? f.heights.buffer : f.walk.buffer };
  };
  const old = await loadKamakura(fetcher, '?townfill=0');
  assert.equal(old.sets, undefined);
  assert(!calls.includes('sets.json'));
  assert.equal(createKamakuraSets({ data: old, search: '' }), null);

  f.meta.sets = { file: 'sets.json' };
  calls.length = 0;
  const offSets = await loadKamakura(fetcher, '?sets=0&townfill=0');
  assert.equal(offSets.sets, undefined);
  assert(!calls.includes('sets.json'));
  assert.equal(setsEnabled('?sets=0'), false);
  assert.equal(setsEnabled('?layers=0'), false);
  assert.equal(setsEnabled('?debug=1'), true);
  assert.equal(createKamakuraSets({ data: { sets: decodeSets(sample) }, search: '?sets=0' }), null);
  assert.equal(createKamakuraSets({ data: { sets: decodeSets(sample) }, search: '?layers=0' }), null);

  const on = await loadKamakura(fetcher, '?townfill=0');
  assert.deepEqual(on.sets, decodeSets(sample));
  assert(calls.includes('sets.json'));

  f.meta.sets.file = '../sets.json';
  await assert.rejects(loadKamakura(fetcher), /陣営の作り物/);
  f.meta.sets.file = 'sets.json';
  await assert.rejects(loadKamakura(async u => u.endsWith('sets.json') ? { ok: true, json: async () => ({ schema: 'bad' }) } : fetcher(u)));
});

test('determinism, yaw convention and stakes left-side lean', () => {
  const src = allTypesSource();
  assert.deepEqual(prepareSets(src, flatTerrain), prepareSets(src, flatTerrain));
  // Front (0, 0, -1) faces north at yaw 0, east at yaw 90, south at yaw 180, west at yaw 270.
  for (const [yaw, ex, ez] of [[0, 0, -1], [90, 1, 0], [180, 0, 1], [270, -1, 0]]) {
    const p = setsWorld(0, 0, yaw, 0, 0, -1);
    near(p.x, ex); near(p.z, ez);
  }
  // Stakes going north ((0,0)->(0,10)): left side is west (-x), leaning 25..40 deg.
  const stakePlan = prepareSets({ schema: 'kz-sets/0.1', walls: [{ type: 'stakes', xy_m: [[0, 0], [0, 10]], height: 1.3 }] }, flatTerrain);
  assert(stakePlan.logs.length >= 20);
  for (const st of stakePlan.logs) {
    assert(st.dx < -0.35, `stake should lean toward west (-x), got dx=${st.dx}`);
    const deg = Math.acos(Math.min(1, st.dy)) * 180 / Math.PI;
    assert(deg >= 20 && deg <= 45, `stake lean angle ${deg} out of expected range`);
  }
  const job = setsPlacementBatches(src, flatTerrain);
  assert.equal(job.next().done, true); // small source finishes in 1 batch
  const big = { schema: 'kz-sets/0.1', items: Array.from({ length: 120 }, (_, i) => ({ type: 'banner', x: i * 2, y: 0 })) };
  const bigJob = setsPlacementBatches(big, flatTerrain);
  assert.equal(bigJob.next().done, false);
  bigJob.return();
});

test('slope seating: pieces > 1.5m do not float or sink on gentle slopes, and still place beyond limit', () => {
  const gentle = { heightAt: (x, z) => 10 + .10 * x - .06 * z };
  const steep = { heightAt: (x, z) => 10 + .60 * x };
  const types = [
    { type: 'tent', x: 0, y: 0, style: 'ridge', size: [6, 4] },
    { type: 'tent', x: 10, y: 0, style: 'awning', size: [5, 4] },
    { type: 'tent', x: 20, y: 0, style: 'lean', size: [5, 4] },
    { type: 'tower', x: 30, y: 0, height: 6 },
    { type: 'lookout', x: 40, y: 0, height: 1.2, size: [3, 3] },
    { type: 'bales', x: 50, y: 0, count: 16 },
    { type: 'lumber', x: 60, y: 0, count: 9, length: 5 },
    { type: 'cart', x: 70, y: 0, load: 'bales' },
    { type: 'shed', x: 80, y: 0, size: [6, 4], roof: 'thatch', wall: 'back' },
    { type: 'gate', x: 90, y: 0, width: 3.6 },
    { type: 'torii', x: 100, y: 0, width: 3 },
    { type: 'shrine', x: 110, y: 0, size: [4.5, 5] },
  ];
  for (const item of types) {
    const plan = prepareSets({ schema: 'kz-sets/0.1', items: [item] }, gentle);
    const placed = plan.items[0];
    assert(placed.hi - placed.lo > .1, `${item.type} should span a slope`);
    assert(placed.skirt > 0 && placed.skirt <= S.skirtMax);
    near(placed.deck, placed.hi, 1e-6); // uphill side sits on ground (no sinking)
    const built = buildSetsGeometries(plan);
    let minY = Infinity;
    for (const g of [built.solidNear, built.clothNear]) {
      if (!g) continue;
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) minY = Math.min(minY, pos.getY(i));
    }
    if (item.type !== 'cart') assert(minY <= placed.lo + .05, `${item.type} lowest geometry ${minY} floated above lo ${placed.lo}`);
    for (const g of [built.log, built.bale, built.solidNear, built.wallNear, built.clothNear, built.emberNear, built.solidFar, built.wallFar]) g?.dispose();
  }
  // Steep slope exceeding skirtMax still places cleanly without throwing.
  const onSteep = prepareSets({ schema: 'kz-sets/0.1', items: [{ type: 'shed', x: 0, y: 0, size: [8, 4] }] }, steep);
  assert.equal(onSteep.items.length, 1);
  assert.equal(onSteep.items[0].skirt, S.skirtMax);
  // Non-finite terrain height throws Japanese error.
  assert.throws(() => prepareSets({ schema: 'kz-sets/0.1', items: [{ type: 'banner', x: 0, y: 0 }] }, { heightAt: () => NaN }), /高さ/);
});

test('geometry integrity: non-degenerate triangles, unit normals, bounded linear colors, wind anchors and far reduction', () => {
  const plan = prepareSets(allTypesSource(), flatTerrain);
  const built = buildSetsGeometries(plan);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (const [name, g] of Object.entries(built)) {
    if (name === 'stats' || !g) continue;
    const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color;
    assert(p.count > 0 && p.count % 3 === 0, `${name} triangle count`);
    for (let i = 0; i < p.count; i++) {
      near(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)), 1, 1e-4);
      for (let k = 0; k < 3; k++) {
        const v = c.array[i * 3 + k];
        assert(Number.isFinite(v) && v >= 0 && v <= 1, `${name} color[${k}]=${v}`);
      }
    }
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); d.fromBufferAttribute(p, i + 2);
      b.sub(a); d.sub(a);
      assert(b.cross(d).lengthSq() > 1e-16, `${name} degenerate triangle at ${i}`);
    }
  }
  // Cloth has both anchored vertices (aSetsWind.x == 0) and moving free edges (aSetsWind.x > 0).
  const wAttr = built.clothNear.attributes.aSetsWind;
  let anchored = 0, free = 0;
  for (let i = 0; i < wAttr.count; i++) { if (wAttr.getX(i) === 0) anchored++; else if (wAttr.getX(i) > 0) free++; }
  assert(anchored > 0 && free > 0, `cloth must have anchored (${anchored}) and free (${free}) vertices`);
  assert(built.stats.farTriangles < built.stats.nearTriangles * .25, 'far shapes must be much simpler than near shapes');
  for (const g of [built.log, built.bale, built.solidNear, built.wallNear, built.clothNear, built.emberNear, built.solidFar, built.wallFar]) g?.dispose();
});

test('budgets: 300 items + 1,000m palisade stays <=14 draws and <=220,000 near triangles (kit & view)', t => {
  const items = [];
  for (let i = 0; i < 300; i++) {
    const x = (i % 20) * 14 - 140, y = Math.floor(i / 20) * 14 - 100, yaw = (i * 37) % 360;
    const mod = i % 15;
    if (mod === 0) items.push({ type: 'banner', x, y, yaw, height: 5 });
    else if (mod === 1) items.push({ type: 'tent', x, y, yaw, style: 'ridge', size: [7, 4.5] });
    else if (mod === 2) items.push({ type: 'tent', x, y, yaw, style: 'awning', size: [6, 4] });
    else if (mod === 3) items.push({ type: 'tent', x, y, yaw, style: 'lean', size: [5, 3.5] });
    else if (mod === 4) items.push({ type: 'tower', x, y, yaw, height: 6 });
    else if (mod === 5) items.push({ type: 'lookout', x, y, yaw, height: 1.2, size: [3, 3] });
    else if (mod === 6) items.push({ type: 'bales', x, y, yaw, count: 16 });
    else if (mod === 7) items.push({ type: 'lumber', x, y, yaw, count: 9, length: 5 });
    else if (mod === 8) items.push({ type: 'cart', x, y, yaw, load: i % 2 ? 'bales' : 'none' });
    else if (mod === 9) items.push({ type: 'campfire', x, y, yaw });
    else if (mod === 10) items.push({ type: 'shed', x, y, yaw, size: [8, 4], roof: i % 2 ? 'board' : 'thatch', wall: i % 4 === 0 ? 'back' : 'none' });
    else if (mod === 11) items.push({ type: 'gate', x, y, yaw, width: 3.6 });
    else if (mod === 12) items.push({ type: 'torii', x, y, yaw, width: 3 });
    else if (mod === 13) items.push({ type: 'shrine', x, y, yaw, size: [4.5, 5] });
    else if (i % 30 === 14) items.push({ type: 'shimenawa', x, y, yaw, radius: .8 });
    else items.push({ type: 'steps', xy_m: [[x, y], [x, y + 5]], width: 2 });
  }
  // 1,000 m palisade rectangle (250 m per side).
  const source = {
    schema: 'kz-sets/0.1', items,
    walls: [{ type: 'palisade', xy_m: [[-160, -120], [90, -120], [90, 130], [-160, 130], [-160, -120]], height: 2.2 }],
  };
  const plan = prepareSets(source, flatTerrain);
  const built = buildSetsGeometries(plan);
  assert(built.stats.totalDraws <= S.draws, `draws ${built.stats.totalDraws} > ${S.draws}`);
  assert(built.stats.nearTriangles <= S.nearTriangles, `nearTriangles ${built.stats.nearTriangles} > ${S.nearTriangles}`);
  assert(built.stats.farTriangles < 25000, `farTriangles ${built.stats.farTriangles} too high`);
  t.diagnostic(JSON.stringify({ items: plan.items.length, logs: plan.logs.length, bales: plan.bales.length, ...built.stats }));
  for (const g of [built.log, built.bale, built.solidNear, built.wallNear, built.clothNear, built.emberNear, built.solidFar, built.wallFar]) g?.dispose();

  // Also verify through createKamakuraSets view.
  const c = makeContext(source), layer = createKamakuraSets(c), frame = finish(layer, c);
  const info = globalThis.__kzSets();
  assert(info.submitted.draws <= S.draws);
  assert(info.submitted.nearTriangles <= S.nearTriangles);
  assert(info.drawn.draws <= S.draws);
  c.camera.position.set(0, 800, 0);
  layer.update(frame);
  const farInfo = globalThis.__kzSets();
  assert.equal(farInfo.drawn.near, 0);
  assert(farInfo.drawn.far > 0);
  assert(farInfo.drawn.draws <= 2);
  assert.equal(farInfo.drawn.triangles, built.stats.farTriangles);
  layer.dispose();
});

test('policy: standard and light quality distances and adapt steps 0..3; nothing is thinned', () => {
  const s0 = setsPolicy('standard', 0), l0 = setsPolicy('light', 0);
  near(s0.near, 350); near(s0.far, 4000);
  near(l0.near, 175); near(l0.far, 2500);
  // Set pieces are a designed layout and the colliders never thin, so the policy carries distances only.
  assert.deepEqual(Object.keys(s0).sort(), ['far', 'near']);
  assert.deepEqual(Object.keys(l0).sort(), ['far', 'near']);
  for (const k of ['keepLight', 'adaptKeep', 'keep']) assert(!(k in S), `SETS.${k} must be gone`);
  for (const q of ['standard', 'light']) {
    let prev = setsPolicy(q, 0);
    for (let step = 1; step <= 3; step++) {
      const cur = setsPolicy(q, step);
      assert(cur.near < prev.near && cur.far < prev.far);
      near(cur.near, setsPolicy(q, 0).near * (1 - step * S.adaptDistance));
      near(cur.far, setsPolicy(q, 0).far * (1 - step * S.adaptDistance));
      prev = cur;
    }
  }
});

test('colliders: walls block, gate/torii/open sides passable, steps/curtain none, dispose clears all', () => {
  // 1. Gate & Torii openings are passable; posts block.
  const gateSrc = { schema: 'kz-sets/0.1', items: [{ type: 'gate', x: 0, y: 0, yaw: 0, width: 3.6 }, { type: 'torii', x: 20, y: 0, yaw: 0, width: 3 }] };
  const cGate = makeContext(gateSrc), lGate = createKamakuraSets(cGate); finish(lGate, cGate);
  const walkGate = moveActor(cGate.colliders, flatTerrain, { x: 0, y: 5, z: 3 }, 0, -6);
  assert(walkGate.z < -2.5 && !walkGate.blocked, `gate opening blocked at z=${walkGate.z} (${walkGate.blocked})`);
  assert(segmentBlocked(cGate.colliders, flatTerrain, { x: -1.96, y: 6, z: 2 }, { x: -1.96, y: 6, z: -2 }), 'gate post must block');
  const walkTorii = moveActor(cGate.colliders, flatTerrain, { x: 20, y: 5, z: 3 }, 0, -6);
  assert(walkTorii.z < -2.5 && !walkTorii.blocked, `torii opening blocked at z=${walkTorii.z}`);
  assert(segmentBlocked(cGate.colliders, flatTerrain, { x: 21.5, y: 6, z: 2 }, { x: 21.5, y: 6, z: -2 }), 'torii post must block');
  lGate.dispose();
  assert.equal(cGate.colliders.circles.length, 0);
  assert.equal(cGate.colliders.boxes.length, 0);

  // 2. Narrowest gate (2.5m) is still passable.
  const narrow = makeContext({ schema: 'kz-sets/0.1', items: [{ type: 'gate', x: 0, y: 0, yaw: 0, width: 2.5 }] });
  const lNarrow = createKamakuraSets(narrow); finish(lNarrow, narrow);
  assert(moveActor(narrow.colliders, flatTerrain, { x: 0, y: 5, z: 3 }, 0, -6).z < -2.5);
  lNarrow.dispose();

  // 3. Ridge tent open front passable, closed side & back blocked.
  const tentC = makeContext({ schema: 'kz-sets/0.1', items: [{ type: 'tent', x: 0, y: 0, yaw: 0, style: 'ridge', size: [7, 4.5] }] });
  const lTent = createKamakuraSets(tentC); finish(lTent, tentC);
  const enterTent = moveActor(tentC.colliders, flatTerrain, { x: 1, y: 5, z: -4 }, 0, 4);
  assert(enterTent.z > -.5, `open tent front should be passable, stopped at z=${enterTent.z}`);
  assert(segmentBlocked(tentC.colliders, flatTerrain, { x: -5, y: 5.5, z: 0 }, { x: 0, y: 5.5, z: 0 }), 'closed tent side must block');
  assert(segmentBlocked(tentC.colliders, flatTerrain, { x: 0, y: 5.5, z: 4 }, { x: 0, y: 5.5, z: 0 }), 'closed tent back must block');
  lTent.dispose();

  // 4. Blocking walls (palisade, bamboo_fence, stakes) vs non-blocking (curtain, steps).
  const wallC = makeContext({
    schema: 'kz-sets/0.1',
    items: [{ type: 'steps', xy_m: [[0, -30], [0, -20]], width: 2 }],
    walls: [
      { type: 'palisade', xy_m: [[-5, 0], [5, 0]] },
      { type: 'bamboo_fence', xy_m: [[-5, 10], [5, 10]] },
      { type: 'stakes', xy_m: [[-5, 20], [5, 20]] },
      { type: 'curtain', xy_m: [[-5, 30], [5, 30]] },
    ],
  });
  const lWall = createKamakuraSets(wallC); finish(lWall, wallC);
  assert(segmentBlocked(wallC.colliders, flatTerrain, { x: 0, y: 5.5, z: 2 }, { x: 0, y: 5.5, z: -2 }), 'palisade blocks');
  assert(segmentBlocked(wallC.colliders, flatTerrain, { x: 0, y: 5.5, z: -8 }, { x: 0, y: 5.5, z: -12 }), 'bamboo_fence blocks');
  assert(segmentBlocked(wallC.colliders, flatTerrain, { x: 0, y: 5.5, z: -18 }, { x: 0, y: 5.5, z: -22 }), 'stakes blocks');
  assert(!segmentBlocked(wallC.colliders, flatTerrain, { x: 0, y: 5.5, z: -28 }, { x: 0, y: 5.5, z: -32 }), 'curtain does not block');
  lWall.dispose();
  assert.equal(wallC.colliders.circles.length, 0);
  assert.equal(wallC.colliders.boxes.length, 0);

  // Pure steps + curtain produce 0 colliders.
  const noCol = prepareSets({ schema: 'kz-sets/0.1', items: [{ type: 'steps', xy_m: [[0, 0], [0, 5]] }], walls: [{ type: 'curtain', xy_m: [[10, 0], [20, 0]] }] }, flatTerrain);
  assert.equal(noCol.circles.length, 0);
  assert.equal(noCol.boxes.length, 0);
});

test('view lifecycle: LOD switch, cull, adapt, debug colors, shared wind, pause and exact disposal', () => {
  const wind = makeWind(), posts = [];
  const c = makeContext(allTypesSource(), { search: '?debug=1&setsdebug=1', wind });
  c.post = { setAdapt: n => posts.push(n) };
  const layer = createKamakuraSets(c), frame = finish(layer, c);
  assert.deepEqual(posts, [2]);
  const group = c.scene.children[0], events = new Map();
  assert.equal(group.name, 'kamakura-sets');
  assert.equal(group.children.length, 8);
  for (const m of group.children) {
    assert(m.material.isMeshBasicMaterial);
    assert.equal(m.material.fog, false);
    assert.equal(m.material.toneMapped, false);
    for (const r of [typeof m.dispose === 'function' ? m : null, m.geometry, m.material, m.customDepthMaterial].filter(Boolean)) {
      events.set(r, 0);
      r.addEventListener('dispose', () => events.set(r, events.get(r) + 1));
    }
  }
  // Check debug color map covers every single item and wall type with distinct hex values.
  const allTypes = [...SET_ITEM_TYPES, ...SET_WALL_TYPES];
  assert.equal(allTypes.length, 18);
  assert.equal(new Set(allTypes.map(k => SETS_ART.debug[k])).size, 18);

  const info = globalThis.__kzSets();
  assert.equal(info.ready, true);
  assert.equal(info.items, 18);
  assert.equal(info.walls, 4);
  assert(info.drawn.near > 0 && info.drawn.draws > 0);
  assert(info.colliders.total > 0 && info.colliders.circles > 0 && info.colliders.boxes > 0);
  assert(info.nearest && info.nearest.distance >= 0 && info.nearest.bearing >= 0 && info.nearest.bearing < 360);
  assert.match(layer.debugText(), /陣 物18・柵4/);

  // Far LOD at 700 m.
  c.camera.position.set(0, 700, 0);
  layer.update(frame);
  const farInfo = globalThis.__kzSets();
  assert.equal(farInfo.drawn.near, 0);
  assert(farInfo.drawn.far > 0);

  // Quality adapt step 3 shortens the cull distance only: at 2,500 m everything is far-drawn at step 0 and culled at step 3 (far 2,080 m).
  c.camera.position.set(0, 2500, 0);
  layer.update(frame);
  const beforeAdapt = globalThis.__kzSets().drawn.far;
  assert(beforeAdapt > 0);
  layer.setAdapt(3);
  layer.update(frame);
  assert.equal(globalThis.__kzSets().drawn.far, 0);
  assert.equal(globalThis.__kzSets().drawn.draws, 0);
  assert.equal(globalThis.__kzSets().policy.step, 3);
  assert.deepEqual(Object.keys(globalThis.__kzSets().policy).sort(), ['far', 'near', 'quality', 'step']);

  // Culled beyond far distance (5000 m).
  layer.setAdapt(0);
  c.camera.position.set(0, 5000, 0);
  layer.update(frame);
  assert.equal(globalThis.__kzSets().drawn.draws, 0);

  // Pause stops update processing cleanly.
  c.camera.position.set(0, 10, 0);
  layer.setPaused(true);
  layer.update(frame);
  assert.equal(globalThis.__kzSets().drawn.draws, 0); // stayed at previous culled state while paused
  layer.setPaused(false);
  layer.update(frame);
  assert(globalThis.__kzSets().drawn.draws > 0);

  // Exact idempotent disposal.
  layer.dispose();
  layer.dispose();
  assert.equal(c.scene.children.length, 0);
  assert.equal(globalThis.__kzSets, undefined);
  assert.equal(c.colliders.circles.length, 0);
  assert.equal(c.colliders.boxes.length, 0);
  assert.equal(layer.debugText(), '');
  for (const count of events.values()) assert.equal(count, 1);
});

function expand(s) { return s.replace(/#include <(\w+)>/g, (_, name) => expand(THREE.ShaderChunk[name] ?? assert.fail('unknown shader hook ' + name))); }
function balanced(s) {
  const stack = [];
  for (const c of s) {
    if ('({['.includes(c)) stack.push(c);
    if (')}]'.includes(c)) assert.equal(stack.pop(), '({['[')}]'.indexOf(c)]);
  }
  assert.equal(stack.length, 0);
}

test('GLSL: attribute slots <=12, valid Three.js shader hooks, balanced brackets, no reserved words', () => {
  const chunks = [SETS_SHADER_PARS, SETS_BEGIN_VERTEX, SETS_EMBER_FRAGMENT, SETS_CLOTH_FRAGMENT_PARS, SETS_CLOTH_LIGHT].join('\n');
  balanced(chunks);
  const broken = new THREE.MeshLambertMaterial();
  installSetsShader(broken, {}, 'merged');
  assert.throws(() => broken.onBeforeCompile({ vertexShader: '', fragmentShader: '', uniforms: {} }), /hook missing/);
  broken.dispose();
  assert.doesNotMatch(chunks, /--\d|\d(?:\.\d+)?[A-Za-z_]\w*|\b(?:input|output|sample|filter|half|fixed)\b/);
  const code = chunks.replace(/^#.*$/gm, '').replace(/\[\d+\]/g, '');
  assert.doesNotMatch(code, /(?<![\w.])\d+(?![\w.])/);

  // Attribute slot count check per program mode.
  const slotsOf = {
    instanced: 1 + 1 + 1 + 4 + 1 + 1, // position, normal, color, instanceMatrix(4), instanceColor, aSetsCenter = 9
    merged: 1 + 1 + 1 + 1,            // position, normal, color, aSetsCenter = 4
    cloth: 1 + 1 + 1 + 1 + 1 + 1,     // position, normal, color, aSetsCenter, aSetsWind, aSetsLift = 6
    ember: 1 + 1 + 1,                 // position, color, aSetsCenter = 3
  };
  for (const [mode, slots] of Object.entries(slotsOf)) assert(slots <= SETS_ATTRIBUTE_SLOTS, `${mode} uses ${slots} slots`);

  // Verify shader expansion against real Three.js ShaderLib templates.
  for (const mode of ['instanced', 'merged', 'cloth', 'ember']) {
    for (const far of mode === 'merged' ? [false, true] : [false]) {
      const keys = mode === 'ember' ? ['basic'] : ['lambert', 'basic', 'depth'];
      for (const key of keys) {
        const base = THREE.ShaderLib[key];
        const m = key === 'depth' ? new THREE.MeshDepthMaterial() : key === 'basic' ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial();
        installSetsShader(m, {}, mode, far);
        const shader = { uniforms: {}, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
        m.onBeforeCompile(shader);
        balanced(expand(shader.vertexShader));
        balanced(expand(shader.fragmentShader));
        // The lit cloth (W2c-42 nobori) takes the light through thin cloth after the lights, and declares its varying.
        const lit = mode === 'cloth' && key === 'lambert';
        assert.equal(shader.fragmentShader.includes(SETS_CLOTH_LIGHT), lit, `${mode} ${key}`);
        if (lit) {
          assert(shader.fragmentShader.indexOf('#include <lights_fragment_end>') < shader.fragmentShader.indexOf(SETS_CLOTH_LIGHT));
          assert(shader.fragmentShader.indexOf('varying float vSetsLift;') < shader.fragmentShader.indexOf('void main'));
          assert(shader.vertexShader.includes('vSetsLift = aSetsLift;'));
        }
        m.dispose();
      }
    }
  }
});

test('steady update owns no heap allocations, closures or Three constructors', async () => {
  const src = await fs.readFile(new URL('../dist/valley/kamakura-sets-view.js', import.meta.url), 'utf8');
  const section = src.slice(src.indexOf('    update(frame)'), src.indexOf('    setAdapt(next)'));
  assert.doesNotMatch(section, /\bnew\b|=>|\.map\(|\.filter\(|\.slice\(|\.clone\(/);
  assert.doesNotMatch(section.replace(/if\([^\n]*\)\{/g, ''), /=\s*\[|=\s*\{/);
});

test('preview tool --sets generates one non-empty SVG per item type (14) and wall type (4)', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kz-sets-preview-test-'));
  try {
    const out = await writeSetsPreviews(dir);
    assert.equal(out.items, 14);
    assert.equal(out.walls, 4);
    assert.equal(out.files.length, 18);
    for (const type of [...SET_ITEM_TYPES, ...SET_WALL_TYPES]) {
      const svg = await fs.readFile(path.join(dir, type + '.svg'), 'utf8');
      assert(svg.startsWith('<svg') && svg.includes('<polygon'), `${type}.svg missing rendered polygons`);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

// ---- Review fixes: limits, no thinning, release, vermilion torii, yaw/slope/foreign-collider/optional-context coverage ----

const SRC = (items = [], walls = []) => ({ schema: 'kz-sets/0.1', items, walls });
const gentle = { heightAt: (x, z) => 10 + .10 * x - .06 * z };

test('decoder: a flight of steps is at most 150 m (and 1,000 m in total) on both sides of the limit', () => {
  const flight = (dx, dy) => SRC([{ type: 'steps', xy_m: [[0, 0], [dx, dy]] }]);
  assert.equal(S.stepsLength, 150);
  assert.equal(decodeSets(flight(150, 0)).items.length, 1);
  assert.equal(decodeSets(flight(90, 120)).items.length, 1); // 3-4-5: exactly 150 m on the diagonal
  assert.equal(decodeSets(flight(-150, 0)).items.length, 1);
  for (const [dx, dy] of [[150.01, 0], [0, -150.01], [91, 120], [1e6, 0], [2e6, 2e6]]) assert.throws(() => decodeSets(flight(dx, dy)), /陣営の作り物/);
  // The part count is bounded: a longest flight is a few hundred treads, not millions.
  const longest = prepareSets(flight(150, 0), flatTerrain);
  assert(longest.solids.length < 2000, `parts ${longest.solids.length}`);
  // Total length over all flights.
  const six = Array.from({ length: 6 }, (_, i) => ({ type: 'steps', xy_m: [[0, i * 5], [150, i * 5]] }));
  assert.equal(decodeSets(SRC([...six, { type: 'steps', xy_m: [[0, 40], [100, 40]] }])).items.length, 7);
  assert.throws(() => decodeSets(SRC([...six, { type: 'steps', xy_m: [[0, 40], [100.01, 40]] }])), /陣営の作り物/);
});

test('decoder: whole-file ceilings for items, wall length, bales (loaded carts count), lumber logs', () => {
  assert.deepEqual([S.items, S.walls, S.wallLength, S.balesTotal, S.logsTotal], [400, 64, 2500, 2000, 800]);
  const stacks = n => Array.from({ length: n }, () => ({ type: 'bales', x: 0, y: 0, count: 80 }));
  assert.equal(decodeSets(SRC(stacks(25))).items.length, 25); // exactly 2,000 bales
  assert.throws(() => decodeSets(SRC([...stacks(25), { type: 'bales', x: 0, y: 0, count: 1 }])), /陣営の作り物/);
  // A cart carrying bales spends 6 of the 2,000; an empty cart spends none.
  const cart = load => ({ type: 'cart', x: 0, y: 0, load });
  assert.equal(decodeSets(SRC([...stacks(24), { type: 'bales', x: 0, y: 0, count: 74 }, cart('bales')])).items.length, 26);
  assert.throws(() => decodeSets(SRC([...stacks(24), { type: 'bales', x: 0, y: 0, count: 75 }, cart('bales')])), /陣営の作り物/);
  assert.equal(decodeSets(SRC([...stacks(25), cart('none')])).items.length, 26);
  const piles = n => Array.from({ length: n }, () => ({ type: 'lumber', x: 0, y: 0, count: 40 }));
  assert.equal(decodeSets(SRC(piles(20))).items.length, 20); // exactly 800 logs
  assert.throws(() => decodeSets(SRC([...piles(20), { type: 'lumber', x: 0, y: 0, count: 3 }])), /陣営の作り物/);
  assert.throws(() => decodeSets(SRC([...piles(19), { type: 'lumber', x: 0, y: 0, count: 40 }, { type: 'lumber', x: 0, y: 0, count: 3 }])), /陣営の作り物/);
  // A loaded cart really puts S.cartBales bales into the plan.
  assert.equal(prepareSets(SRC([cart('bales')]), flatTerrain).bales.length, S.cartBales);
  // Item count and wall length edges.
  assert.equal(decodeSets(SRC(Array.from({ length: 400 }, (_, i) => ({ type: 'campfire', x: i, y: 0 })))).items.length, 400);
  assert.throws(() => decodeSets(SRC(Array.from({ length: 401 }, (_, i) => ({ type: 'campfire', x: i, y: 0 })))), /陣営の作り物/);
  assert.equal(decodeSets(SRC([], [{ type: 'palisade', xy_m: [[0, 0], [2500, 0]] }])).walls.length, 1);
});

test('no thinning: light quality and adapt steps draw every anchor in range, and the layer carries no rank', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ ...(i % 5 === 0 ? { type: 'bales', count: 20 } : { type: 'banner' }), x: (i % 8) * 8 - 28, y: Math.floor(i / 8) * 8 - 16 }));
  const src = SRC(items, [{ type: 'palisade', xy_m: [[-40, 30], [40, 30]] }, { type: 'curtain', xy_m: [[-40, -30], [40, -30]] }]);
  const plan = prepareSets(src, flatTerrain);
  assert(plan.anchors.length > 50);
  // Part, anchor and item records have no rank any more.
  for (const list of [plan.logs, plan.bales, plan.solids, plan.wallParts, plan.cloth, plan.farSolids, plan.farWalls, plan.anchors, plan.items]) {
    for (const rec of list) assert(!('rank' in rec), `rank left on ${JSON.stringify(rec).slice(0, 80)}`);
  }
  const built = buildSetsGeometries(plan);
  for (const g of [built.log, built.bale, built.solidNear, built.wallNear, built.clothNear, built.emberNear, built.solidFar, built.wallFar]) {
    if (g) assert(!g.attributes.aSetsRank, 'aSetsRank attribute must be gone');
    g?.dispose();
  }
  assert(!/uSetsKeep|aSetsRank/.test([SETS_SHADER_PARS, SETS_BEGIN_VERTEX, SETS_EMBER_FRAGMENT].join('\n')));
  for (const quality of ['light', 'standard']) {
    for (const step of [0, 3]) {
      const c = makeContext(src, { quality, terrain: flatTerrain }), layer = createKamakuraSets(c), frame = finish(layer, c);
      layer.setAdapt(step);
      layer.update(frame);
      const info = globalThis.__kzSets();
      assert.equal(info.drawn.near, plan.anchors.length, `${quality} step ${step}: every anchor within ${info.policy.near} m must be drawn`);
      assert.equal(info.drawn.far, 0);
      const group = c.scene.children[0];
      assert.equal(group.children.find(m => m.name === 'sets-log-near').count, plan.logs.length);
      assert.equal(group.children.find(m => m.name === 'sets-bale-near').count, plan.bales.length);
      assert(group.children.find(m => m.name === 'sets-log-near').visible);
      assert.equal(info.drawn.nearTriangles, info.submitted.nearTriangles, 'all submitted near triangles are drawn');
      layer.dispose();
    }
  }
});

test('worst accepted input: bounded near triangles, draws, colliders and build time', t => {
  // Candidate mixes were measured; the heaviest per slot is: 80-bale stacks (6,080 tris), then 10 m towers (792), 150 m steps (93 per metre),
  // 40-log piles (884) and palisade (71 per metre, just below the 9,000-log coarse switch).
  const items = [];
  const at = i => ({ x: (i % 20) * 30, y: Math.floor(i / 20) * 30 });
  for (let i = 0; i < 25; i++) items.push({ type: 'bales', ...at(items.length), count: 80 });
  for (let i = 0; i < 20; i++) items.push({ type: 'lumber', ...at(items.length), count: 40, length: 8 });
  for (let i = 0; i < 6; i++) items.push({ type: 'steps', xy_m: [[i * 10, 700], [i * 10, 850]], width: 5 });
  items.push({ type: 'steps', xy_m: [[100, 700], [100, 800]], width: 5 });
  while (items.length < S.items) items.push({ type: 'tower', ...at(items.length), height: 10 });
  const walls = Array.from({ length: S.walls }, (_, i) => ({ type: 'palisade', xy_m: [[0, 1000 + i * 3], [39, 1000 + i * 3]], height: 3.2 }));
  const source = SRC(items, walls);
  const data = decodeSets(source);
  // The input really sits on every limit it can reach.
  assert.equal(data.items.length, S.items);
  assert.equal(data.walls.length, S.walls);
  assert.equal(data.items.filter(i => i.type === 'bales').reduce((n, i) => n + i.count, 0), S.balesTotal);
  assert.equal(data.items.filter(i => i.type === 'lumber').reduce((n, i) => n + i.count, 0), S.logsTotal);
  const MEASURED = { nearTriangles: 717524, farTriangles: 10256, circles: 13936, boxes: 45, draws: 8 }; // gentle slope, measured 2026-12-08
  const CEILING = k => Math.ceil(MEASURED[k] * 1.1);

  const t0 = performance.now();
  const plan = prepareSets(source, gentle);
  const t1 = performance.now();
  const built = buildSetsGeometries(plan);
  const t2 = performance.now();
  const s = built.stats;
  t.diagnostic(JSON.stringify({ ...s, logs: plan.logs.length, bales: plan.bales.length, circles: plan.circles.length, boxes: plan.boxes.length, prepareMs: Math.round(t1 - t0), geometryMs: Math.round(t2 - t1) }));
  assert.equal(plan.bales.length, S.balesTotal);
  assert(plan.logs.length < S.logCoarseThreshold, 'palisade logs must stay on the full 6-sided shape for the worst case');
  assert(s.nearTriangles <= CEILING('nearTriangles'), `near ${s.nearTriangles} > ${CEILING('nearTriangles')}`);
  assert(s.farTriangles <= CEILING('farTriangles'), `far ${s.farTriangles}`);
  assert(s.totalDraws <= S.draws);
  assert(plan.circles.length <= CEILING('circles') && plan.boxes.length <= CEILING('boxes'));
  for (const g of [built.log, built.bale, built.solidNear, built.wallNear, built.clothNear, built.emberNear, built.solidFar, built.wallFar]) g?.dispose();

  // Through the view: same bound, colliders registered, records released.
  const c = makeContext(source, { terrain: gentle }), layer = createKamakuraSets(c);
  finish(layer, c);
  const info = globalThis.__kzSets();
  assert(info.submitted.nearTriangles <= CEILING('nearTriangles'));
  assert(info.submitted.draws <= S.draws);
  assert(info.colliders.circles <= CEILING('circles') && info.colliders.boxes <= CEILING('boxes'));
  assert.equal(info.retainedParts, 0);
  layer.dispose();
});

test('release: after the build the layer holds no prepared part records, and inspect() is unchanged', () => {
  const src = allTypesSource(), plan = prepareSets(src, flatTerrain);
  const c = makeContext(src), layer = createKamakuraSets(c), frame = finish(layer, c);
  const info = globalThis.__kzSets();
  assert.equal(info.retainedParts, 0);
  assert.deepEqual(info.counts, plan.counts);
  assert.equal(info.items, plan.items.length);
  assert.equal(info.walls, plan.wallCount);
  assert.equal(info.colliders.circles, plan.circles.length);
  assert.equal(info.colliders.boxes, plan.boxes.length);
  assert.equal(info.submitted.nearTriangles, buildSetsGeometries(plan).stats.nearTriangles);
  assert.match(layer.debugText(), /陣 物18・柵4/);
  // Drawing, culling and the nearest-anchor read keep working off anchors alone.
  c.camera.position.set(0, 700, 0);
  layer.update(frame);
  const far = globalThis.__kzSets();
  assert(far.drawn.far > 0 && far.nearest && far.work.distanceTests === plan.anchors.length);
  c.camera.position.set(0, 10, 0);
  layer.update(frame);
  assert(globalThis.__kzSets().drawn.near > 0);
  assert.equal(globalThis.__kzSets().retainedParts, 0);
  layer.dispose();
});

test('torii colour: plain by default, vermilion on request, in decoder, parts and geometry colours', () => {
  assert.equal(decodeSets(SRC([{ type: 'torii', x: 0, y: 0 }])).items[0].color, 'plain');
  assert.equal(decodeSets(SRC([{ type: 'torii', x: 0, y: 0, color: 'plain' }])).items[0].color, 'plain');
  assert.equal(decodeSets(SRC([{ type: 'torii', x: 0, y: 0, color: 'vermilion' }])).items[0].color, 'vermilion');
  for (const color of ['red', 'Vermilion', '', null, 3, true]) assert.throws(() => decodeSets(SRC([{ type: 'torii', x: 0, y: 0, color }])), /陣営の作り物/);
  const pal = SETS_ART.palette;
  assert(pal.vermilion[0] > pal.vermilion[1] * 3 && pal.vermilion[0] > pal.vermilion[2] * 3, 'vermilion must read red');
  const ratio = c => c[0] / c[1];
  const roles = color => {
    const plan = prepareSets(SRC([{ type: 'torii', x: 0, y: 0, width: 3.4, ...(color ? { color } : {}) }]), flatTerrain);
    return { plan, set: new Set([...plan.solids, ...plan.farSolids].map(p => p.role)) };
  };
  const plain = roles(), red = roles('vermilion');
  assert.deepEqual([...plain.set], ['woodWeathered']);
  assert.deepEqual([...red.set], ['vermilion']);
  // Same shape either way: only the colour changes, and the colliders match.
  assert.equal(red.plan.solids.length, plain.plan.solids.length);
  assert.deepEqual(red.plan.circles, plain.plan.circles);
  for (const [plan, expected] of [[plain.plan, pal.woodWeathered], [red.plan, pal.vermilion]]) {
    const built = buildSetsGeometries(plan);
    for (const g of [built.solidNear, built.solidFar]) {
      const col = g.attributes.color;
      for (let i = 0; i < col.count; i++) {
        const got = [col.getX(i), col.getY(i), col.getZ(i)];
        near(ratio(got), ratio(expected), 1e-3 * ratio(expected)); // tint scales all channels equally
      }
      g.dispose();
    }
  }
  assert(Math.abs(ratio(pal.vermilion) - ratio(pal.woodWeathered)) > 1, 'the two variants must be clearly different colours');
});

test('colliders keep working with yaw 37 and 200: gate and torii openings pass, posts block', () => {
  const place = [['gate', 0, 37], ['gate', 100, 200], ['torii', 200, 37], ['torii', 300, 200]];
  const items = place.map(([type, x, yaw]) => ({ type, x, y: 0, yaw, ...(type === 'gate' ? { width: 3.6 } : { width: 3 }) }));
  const c = makeContext(SRC(items)), layer = createKamakuraSets(c);
  finish(layer, c);
  for (const [type, x, yaw] of place) {
    const w = (lx, lz) => { const p = setsWorld(x, 0, yaw, lx, 0, lz); return { x: p.x, y: 6, z: p.z }; };
    const a = w(0, 3), b = w(0, -3);
    const walked = moveActor(c.colliders, flatTerrain, { x: a.x, y: 5, z: a.z }, b.x - a.x, b.z - a.z);
    const along = Math.hypot(walked.x - a.x, walked.z - a.z);
    assert(along > 5.9 && !walked.blocked, `${type} yaw ${yaw}: walked ${along.toFixed(2)} m, blocked ${walked.blocked}`);
    assert(!segmentBlocked(c.colliders, flatTerrain, w(0, 2), w(0, -2)), `${type} yaw ${yaw}: opening must be clear`);
    const postX = type === 'gate' ? 1.96 : 1.5;
    for (const s of [-1, 1]) assert(segmentBlocked(c.colliders, flatTerrain, w(s * postX, 2), w(s * postX, -2)), `${type} yaw ${yaw}: post at ${s * postX} must block`);
  }
  layer.dispose();
});

test('slope seating: cart wheels and shaft tips, palisade and bamboo posts, and steps meet the ground', () => {
  const ground = (x, z) => gentle.heightAt(x, z);
  const cart = prepareSets(SRC([{ type: 'cart', x: 20, y: 0, yaw: 0, load: 'bales' }]), gentle);
  const wheels = cart.solids.filter(p => p.op === 'wheel');
  assert.equal(wheels.length, 2);
  for (const wh of wheels) near(wh.y - wh.r, ground(wh.x, wh.z), 1e-9); // tread touches the ground under each wheel
  assert(Math.abs(wheels[0].y - wheels[1].y) > .1, 'wheels sit at different heights on the slope');
  const tipZ = 0 - (S.bedLength / 2 + S.shaftLength);
  for (const sx of [-.38, .38]) {
    const shaft = cart.solids.find(p => p.op === 'pole' && Math.abs(p.bx - (20 + sx)) < 1e-9 && Math.abs(p.bz - tipZ) < 1e-9);
    assert(shaft, `shaft at ${sx}`);
    near(shaft.by, ground(20 + sx, tipZ) + .04, 1e-9); // tip rests just above the ground
  }
  // Palisade logs and bamboo posts are bedded into the ground at every foot.
  const fence = prepareSets(SRC([], [
    { type: 'palisade', xy_m: [[0, 0], [30, 5], [40, 25]], height: 2.2 },
    { type: 'bamboo_fence', xy_m: [[0, 40], [30, 45]], height: 1.1 },
    { type: 'stakes', xy_m: [[0, 60], [30, 62]], height: 1.3 },
  ]), gentle);
  assert(fence.logs.length > 100);
  for (const l of fence.logs) near(l.y + S.logEmbed, ground(l.x, l.z), 1e-9);
  const posts = fence.wallParts.filter(p => p.type === 'bamboo_fence' && p.role === 'bambooDry' && p.sides === 5);
  assert(posts.length >= 5);
  for (const p of posts) near(p.ay + .10, ground(p.ax, p.az), 1e-9);
  // Stone treads bury their base and reach above the ground at their centre.
  const flight = prepareSets(SRC([{ type: 'steps', xy_m: [[0, 0], [20, 0]], width: 2 }]), gentle);
  const slabs = flight.solids.filter(p => p.op === 'box' && p.role === 'stone');
  assert(slabs.length >= 50);
  for (const sl of slabs) {
    const g = ground(sl.x, sl.z);
    assert(sl.y - sl.h / 2 <= g + 1e-9, `slab base ${sl.y - sl.h / 2} above ground ${g}`);
    assert(sl.y + sl.h / 2 >= g + .04, `slab top ${sl.y + sl.h / 2} not above ground ${g}`);
  }
});

test('a wall with three points builds its last segment, has one log at the corner and colliders to the end', () => {
  const plan = prepareSets(SRC([], [{ type: 'palisade', xy_m: [[0, 0], [10, 0], [10, 10]], height: 2.2 }]), flatTerrain);
  // Scene z = -north: the legs run (0,0)->(10,0) and (10,0)->(10,-10).
  const atCorner = plan.logs.filter(l => Math.hypot(l.x - 10, l.z) < .05);
  assert.equal(atCorner.length, 1);
  const lastLeg = plan.logs.filter(l => Math.abs(l.x - 10) < 1e-9 && l.z < -.05);
  assert(lastLeg.length >= 30, `last segment logs ${lastLeg.length}`);
  near(Math.min(...plan.logs.map(l => l.z)), -10, 1e-9);
  assert.equal(plan.logs.length, 37 + 36); // 10 m / 36 logs per leg; the corner is shared
  const reach = (x, z) => plan.circles.filter(o => Math.hypot(o.x - x, o.z - z) < 1e-9).length;
  assert.equal(reach(0, 0), 1);
  assert.equal(reach(10, 0), 1); // corner circle is not doubled
  assert.equal(reach(10, -10), 1); // reaches the last point
  assert(plan.wallParts.some(p => p.op === 'pole' && Math.abs(p.bz + 10) < .5), 'lashing rails reach the last leg');
  assert.equal(plan.wallCount, 1);
  // The last leg blocks movement across it.
  const c = makeContext(SRC([], [{ type: 'palisade', xy_m: [[0, 0], [10, 0], [10, 10]], height: 2.2 }])), layer = createKamakuraSets(c);
  finish(layer, c);
  assert(segmentBlocked(c.colliders, flatTerrain, { x: 8, y: 5.5, z: -9 }, { x: 12, y: 5.5, z: -9 }), 'last leg blocks');
  assert(segmentBlocked(c.colliders, flatTerrain, { x: 10, y: 5.5, z: -9 }, { x: 10, y: 5.5, z: -11 }), 'the end of the last leg blocks');
  layer.dispose();
});

test('colliders registered by other layers in the same cells survive this layer dispose', () => {
  const colliders = buildColliders({ bounds: bigBounds, extraCircles: [{ x: 1.96, z: 0, r: .5 }], extraBoxes: [{ x: 0, z: -1, w: 2, d: 2, rotY: .3 }] });
  const src = SRC([{ type: 'gate', x: 0, y: 0, width: 3.6 }, { type: 'tent', x: 0, y: 0, size: [7, 4.5] }], [{ type: 'palisade', xy_m: [[-3, 1], [3, 1]] }]);
  const gridOf = col => new Map([...col.grid].map(([k, v]) => [k, new Set(v)]));
  const before = gridOf(colliders), circles0 = colliders.circles.slice(), boxes0 = colliders.boxes.slice();
  const c = makeContext(src, { colliders }), layer = createKamakuraSets(c);
  finish(layer, c);
  assert(colliders.circles.length > circles0.length && colliders.boxes.length > boxes0.length);
  // A later layer registers into the same cells on top of ours.
  const releaseLateCircles = addColliderCircles(colliders, [{ x: .5, z: .5, r: .3, height: 2 }]);
  const releaseLateBoxes = addSetsBoxes(colliders, [{ x: -.5, z: .5, w: 1, d: 1, rotY: 0, height: 2 }]);
  const late = { circle: colliders.circles.at(-1), box: colliders.boxes.at(-1) };
  layer.dispose();
  assert.equal(colliders.circles.length, circles0.length + 1);
  assert.equal(colliders.boxes.length, boxes0.length + 1);
  for (const o of [...circles0, late.circle]) assert(colliders.circles.includes(o));
  for (const o of [...boxes0, late.box]) assert(colliders.boxes.includes(o));
  const now = gridOf(colliders);
  for (const [key, set] of before) for (const o of set) assert(now.get(key)?.has(o), `foreign collider lost from cell ${key}`);
  releaseLateCircles(); releaseLateBoxes();
  const after = gridOf(colliders);
  assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort());
  for (const [key, set] of before) assert.deepEqual([...after.get(key)], [...set]);
  assert.equal(colliders.circles.length, circles0.length);
  assert.equal(colliders.boxes.length, boxes0.length);
});

test('the layer builds without context.wind and without context.colliders', () => {
  const c = makeContext(allTypesSource(), { wind: null, colliders: null });
  assert.equal(c.wind, undefined);
  assert.equal(c.colliders, undefined);
  const layer = createKamakuraSets(c), frame = finish(layer, c);
  const info = globalThis.__kzSets();
  assert.equal(info.ready, true);
  assert.equal(info.colliders.total, 0);
  assert(info.drawn.draws > 0 && info.drawn.near > 0);
  // Own wind uniforms follow the frame when no shared wind is given.
  layer.update({ ...frame, time: 3.5, wind: .4, windDir: [0, 1] });
  layer.update({ ...frame, time: NaN, wind: NaN });
  assert(globalThis.__kzSets().drawn.draws > 0);
  layer.dispose();
  assert.equal(c.scene.children.length, 0);
  assert.equal(globalThis.__kzSets, undefined);
});
