import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as THREE from '../dist/vendor/three.module.min.js';
import { SETS as S, SET_ITEM_TYPES, SET_WALL_TYPES, decodeSets, setsEnabled, setsPolicy, setsWorld, prepareSets, setsPlacementBatches } from '../dist/valley/kamakura-sets.js';
import { SETS_ART, buildSetsGeometries } from '../dist/valley/kamakura-sets-kit.js';
import { createKamakuraSets, installSetsShader, SETS_ATTRIBUTE_SLOTS, SETS_SHADER_PARS, SETS_BEGIN_VERTEX, SETS_EMBER_FRAGMENT } from '../dist/valley/kamakura-sets-view.js';
import { loadKamakura } from '../dist/valley/kamakura-data.js';
import { buildColliders, moveActor, segmentBlocked } from '../dist/valley/collision.js';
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

function makeContext(source = allTypesSource(), { search = '?debug=1', quality = 'standard', terrain = flatTerrain, wind = makeWind() } = {}) {
  return {
    data: { sets: decodeSets(source) }, search, quality, terrain, wind,
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    colliders: buildColliders({ bounds: { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 } }),
  };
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
      { type: 'torii', x: 0, y: 0, width: 2 }, { type: 'torii', x: 0, y: 0, width: 5 },
      { type: 'shrine', x: 0, y: 0, size: [3, 3] }, { type: 'shrine', x: 0, y: 0, size: [8, 8] },
      { type: 'shimenawa', x: 0, y: 0, radius: .3 }, { type: 'shimenawa', x: 0, y: 0, radius: 2 },
      { type: 'steps', xy_m: [[0, 0], [1, 0]], width: 1 }, { type: 'steps', xy_m: [[0, 0], [0, 1]], width: 5 },
    ],
    walls: [
      { type: 'palisade', xy_m: [[0, 0], [1000, 0]], height: 1.6 },
      { type: 'palisade', xy_m: [[0, 10], [1000, 10]], height: 3.2 },
      { type: 'bamboo_fence', xy_m: [[0, 20], [500, 20]], height: .8 },
      { type: 'bamboo_fence', xy_m: [[0, 30], [500, 30]], height: 1.6 },
      { type: 'curtain', xy_m: [[0, 40], [500, 40]], height: 1.4 },
      { type: 'curtain', xy_m: [[0, 50], [200, 50]], height: 2.4 },
      { type: 'stakes', xy_m: [[0, 60], [150, 60]], height: .9 },
      { type: 'stakes', xy_m: [[0, 70], [150, 70]], height: 1.8 },
    ],
  });
  assert.equal(bounds.walls.length, 8);
  // Exact 600 items, 64 walls, 128 points, 4000 m total wall length accepted.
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
    { schema: 'kz-sets/0.1', walls: [{ type: 'palisade', xy_m: [[0, 0], [4001, 0]] }] },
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

test('policy: standard and light quality distances and adapt steps 0..3', () => {
  const s0 = setsPolicy('standard', 0), l0 = setsPolicy('light', 0);
  near(s0.near, 350); near(s0.far, 4000); near(s0.keep, 1);
  near(l0.near, 175); near(l0.far, 2500); near(l0.keep, .75);
  for (const q of ['standard', 'light']) {
    let prev = setsPolicy(q, 0);
    for (let step = 1; step <= 3; step++) {
      const cur = setsPolicy(q, step);
      assert(cur.near < prev.near && cur.far < prev.far && cur.keep < prev.keep);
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

  // Quality adapt step 3 shrinks policy and visible counts.
  const beforeAdapt = farInfo.drawn.far;
  layer.setAdapt(3);
  layer.update(frame);
  assert(globalThis.__kzSets().drawn.far < beforeAdapt);
  assert.equal(globalThis.__kzSets().policy.step, 3);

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
  const chunks = [SETS_SHADER_PARS, SETS_BEGIN_VERTEX, SETS_EMBER_FRAGMENT].join('\n');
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
    instanced: 1 + 1 + 1 + 4 + 1 + 1 + 1, // position, normal, color, instanceMatrix(4), instanceColor, aSetsCenter, aSetsRank = 10
    merged: 1 + 1 + 1 + 1 + 1,            // position, normal, color, aSetsCenter, aSetsRank = 5
    cloth: 1 + 1 + 1 + 1 + 1 + 1,         // position, normal, color, aSetsCenter, aSetsRank, aSetsWind = 6
    ember: 1 + 1 + 1 + 1,                 // position, color, aSetsCenter, aSetsRank = 4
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
