// W2c-33f: rivers[].brim lifts a narrow brook's water toward its banks, and the build stops where the lifted water would
// float beside a low bank. A river without a brim builds what main builds (digests recorded on main, 6a2c094 and 423d23c
// alike, Node 22 and 24 alike).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mapWorld } from '../tools/make-map-world.mjs';
import { checkRiverBrims, BRIM_CLEAR_M } from '../tools/lib/map-checks.mjs';
import { validateBlueprint, RIVER_BRIM_MIN, RIVER_BRIM_MAX } from '../tools/lib/map-validate.mjs';

const round = (k, x) => typeof x === 'number' ? Number(x.toPrecision(9)) : x;
const jsonDigest = bytes => createHash('sha256').update(JSON.stringify(JSON.parse(bytes), round)).digest('hex').slice(0, 16);
const bytesDigest = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

// A brook running north down a plane that falls 2 in 100 to the north and rises `cross` to the east: its west bank is the
// low one, 3.5 m out (half the width + bank + 0.5) standing 0.28 m under the centre line at 8 in 100.
function blueprint({ brim, cross = 0.08, noise = false, meta } = {}) {
  return {
    id: 'brim', title: '堤の試験', seed: 3,
    grid: { west: 0, east: 120, south: 0, north: 160, cell: 2, minHeight: -10, maxHeight: 60, walk: [10, 110, 10, 150] },
    terrain: [{ op: 'plane', height: 20, at: [60, 80], tilt: [cross, -0.02] }, ...(noise ? [{ op: 'noise', amp: 0.3, wave: 30, octaves: 2 }] : [])],
    rivers: [{ id: 'brook', xy: [[60, 4], [60, 80], [60, 159]], width: 2, depth: 0.4, bank: 2, ...(brim === undefined ? {} : { brim }), into: 'edge' }],
    spawn: { x: 30, y: 80, yaw: 0 },
    ...(meta ? { meta } : {}),
  };
}
const brookOf = out => JSON.parse(out.files.get('rivers.json')).rivers[0];

test('brim: a river without one builds what main builds', async () => {
  const out = await mapWorld(blueprint({ noise: true }));
  assert.equal(jsonDigest(out.files.get('rivers.json')), 'fcdd44a514caf96e');
  assert.equal(bytesDigest(out.files.get('height_u16.bin')), '92419c1400c0aea7');
  assert.equal(bytesDigest(out.files.get('patch_h_f32.bin')), '6f641869658075e6');
  assert.equal('brim' in out.report.rivers[0], false);
});

test('brim: the water and the bed rise together by 0.75 - brim, and the report gives the lowest bank', async () => {
  const plain = brookOf(await mapWorld(blueprint())), out = await mapWorld(blueprint({ brim: 0.4 })), brook = brookOf(out);
  assert.equal(brook.water_elev_m.length, plain.water_elev_m.length);
  brook.water_elev_m.forEach((w, i) => {
    assert(Math.abs(w - plain.water_elev_m[i] - 0.35) < 1e-6, `water at ${i} rose ${w - plain.water_elev_m[i]}`);
    assert(Math.abs(brook.bed_m[i] - plain.bed_m[i] - 0.35) < 1e-6, `bed at ${i}`);
    assert.equal(brook.depth_m[i], plain.depth_m[i]);
  });
  const report = out.report.rivers[0];
  assert.equal(report.brim, 0.4);
  assert.equal(report.brimSides, 2 * brook.water_elev_m.length);
  assert(report.lowestBankOverWaterM >= BRIM_CLEAR_M && Math.abs(report.lowestBankOverWaterM - 0.12) < 0.02, report.lowestBankOverWaterM);
});

test('brim: the build stops where the lifted water would float beside the low bank, naming the river and the place', async () => {
  await assert.rejects(() => mapWorld(blueprint({ brim: 0.15 })),
    /River "brook" \(brim 0\.15\) floats at point 0 near \(56\.5, 4\.0\): the ground 3\.50 m to the left stands -0\.13\d m over the water \(needs 0\.03\)/);
  // 0.02 m over the water is still too little.
  await assert.rejects(() => mapWorld(blueprint({ brim: 0.3 })), /floats at point 0 .* stands 0\.02\d m over the water/);
  // Level ground across the brook takes the lowest brim.
  const level = await mapWorld(blueprint({ brim: RIVER_BRIM_MIN, cross: 0 }));
  assert(Math.abs(level.report.rivers[0].lowestBankOverWaterM - RIVER_BRIM_MIN) < 0.01);
  // A river without a brim is not looked at, even where its plain water already stands over the low bank.
  const steep = await mapWorld(blueprint({ cross: 0.25 }));
  assert.equal('brimSides' in steep.report.rivers[0], false);
});

test('brim: banks in a lake or the sea, or beyond the grid, are passed over', () => {
  const bp = { grid: { west: 0, east: 100, south: 0, north: 100 }, rivers: [{ id: 'a', brim: 0.3, bank: 1 }, { id: 'b', bank: 1 }] };
  const coords = { fromGame: (x, n) => [x + 50, n + 50] };
  const rivers = [
    { id: 'a', xy_m: [[0, -40], [0, 0], [0, 40]], width_m: [2, 2, 2], water_elev_m: [1, 1, 1] },
    { id: 'b', xy_m: [[20, -40], [20, 40]], width_m: [2, 2], water_elev_m: [9, 9] }, // floats everywhere, but has no brim
  ];
  const lowWest = x => x < 0 ? 0.5 : 1.5;
  assert.deepEqual(checkRiverBrims(bp, rivers, { heightAt: () => 1.5, isSea: () => false }, coords), [{ id: 'a', brim: 0.3, sides: 6, lowestOverWaterM: 0.5 }]);
  assert.throws(() => checkRiverBrims(bp, rivers, { heightAt: lowWest, isSea: () => false }, coords),
    /River "a" \(brim 0\.3\) floats at point 0 near \(47\.5, 10\.0\): the ground 2\.50 m to the left stands -0\.500 m over the water/);
  assert.deepEqual(checkRiverBrims(bp, rivers, { heightAt: lowWest, isSea: x => x < 0 }, coords), [{ id: 'a', brim: 0.3, sides: 3, lowestOverWaterM: 0.5 }]);
  const edge = [{ ...rivers[0], xy_m: [[-49, -40], [-49, 0], [-49, 40]] }];
  assert.deepEqual(checkRiverBrims(bp, edge, { heightAt: x => x < -49 ? 0.5 : 1.5, isSea: () => false }, coords), [{ id: 'a', brim: 0.3, sides: 3, lowestOverWaterM: 0.5 }]);
});

test('brim and water_look: the validator takes brim in 0.15..0.75 only, and the game judges water_look', async () => {
  for (const brim of [RIVER_BRIM_MIN, 0.3, RIVER_BRIM_MAX]) assert.doesNotThrow(() => validateBlueprint(blueprint({ brim })));
  for (const brim of [0.14, 0.76, -1, NaN, Infinity, '0.3', null]) assert.throws(() => validateBlueprint(blueprint({ brim })), /rivers\[0\]\.brim/, String(brim));
  const out = await mapWorld(blueprint({ meta: { water_look: { sky: 0.6, white: 0.5, rows: true } } }));
  assert.deepEqual(JSON.parse(out.files.get('meta.json')).water_look, { sky: 0.6, white: 0.5, rows: true });
  await assert.rejects(() => mapWorld(blueprint({ meta: { water_look: { sky: 2 } } })), /meta\.water_look: rejected by the game \(Invalid meta\.water_look\.sky\)/);
});
