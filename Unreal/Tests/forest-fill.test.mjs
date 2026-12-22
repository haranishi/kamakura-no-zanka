import test from 'node:test';
import assert from 'node:assert/strict';
import { forestFill } from '../Studio/forest-fill.mjs';
import { surfaceClasses } from '../Studio/heightfield.mjs';

const code = Object.fromEntries(surfaceClasses.map(c => [c.name, c.code]));
// 400m 四方。西の半分は林、東の半分は木のデータが無い森。北の端 40m は草地。
const grid = { width: 200, height: 200, cell_m: 2 };
const surface = Uint8Array.from({ length: 200 * 200 }, (_, i) => i < 20 * 200 ? code.grass : code.forest);
const data = { meta: { grid }, surface }, heightAt = (x, z) => 100 + .1 * x - .05 * z;
const tree = (id, east, north) => ({ id, east, north, up: heightAt(east, -north), bearing: 10, height_m: 9, species: id % 3 });
const west = [];
for (let e = -195; e < 0; e += 10) for (let n = -195; n < 160; n += 10) west.push(tree(west.length, e, n));

test('木の無い広い森だけに、同じ密さで植える', () => {
  const added = forestFill(west, data, heightAt);
  assert.ok(Math.abs(added.length - west.length) < 40, String(added.length));
  assert.ok(added.every(t => t.east > 0 && t.north < 160));
  assert.deepEqual(added.map(t => t.id), added.map((_, i) => west.length + i));
  for (const t of added) {
    assert.ok(Math.abs(t.up - heightAt(t.east, -t.north)) < 1e-9);
    assert.equal(t.height_m, 9);
  }
  assert.deepEqual(forestFill(west, data, heightAt), added);
});

test('道や家のまわりの狭い空きは、そのまま残す', () => {
  const everywhere = [...west, ...forestFill(west, data, heightAt)];
  const cleared = everywhere.filter(t => Math.hypot(t.east - 60, t.north) > 45);
  assert.ok(cleared.length < everywhere.length);
  assert.deepEqual(forestFill(cleared, data, heightAt), []);
  assert.deepEqual(forestFill([], data, heightAt), []);
});
