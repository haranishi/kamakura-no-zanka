import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as THREE from '../dist/vendor/three.module.min.js';
import { decodeWorks, prepareWorks, worksMossEnabled } from '../dist/valley/kamakura-works.js';
import { boulderGeometry, worksRockGeometry } from '../dist/valley/kamakura-works-kit.js';
import { createKamakuraWorks } from '../dist/valley/kamakura-works-view.js';
import { convertWorks } from '../tools/lib/map-output.mjs';
import { createCoords } from '../tools/lib/map-geometry.mjs';
import suwa from '../tools/worlds/suwa.mjs';
import toge from '../tools/worlds/toge.mjs';
import onakage from '../tools/worlds/onakage.mjs';
import kotesashi from '../tools/worlds/kotesashi.mjs';
import fuchu from '../tools/worlds/fuchu.mjs';
import idesawa from '../tools/worlds/idesawa.mjs';

const terrain = { heightAt: () => 4 };
const same = (a, b) => assert.deepEqual(Array.from(a.array), Array.from(b.array));
function face(g, i, out) {
  const p = g.attributes.position, c = g.attributes.color;
  const ax = p.getX(i + 1) - p.getX(i), ay = p.getY(i + 1) - p.getY(i), az = p.getZ(i + 1) - p.getZ(i);
  const bx = p.getX(i + 2) - p.getX(i), by = p.getY(i + 2) - p.getY(i), bz = p.getZ(i + 2) - p.getZ(i);
  const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const len = Math.hypot(nx, ny, nz);
  out.ny = len > 1e-8 ? ny / len : 0;
  out.gr = c.getY(i) - c.getX(i);
  return out;
}
function settle(layer, camera) {
  const frame = { dt: 1 / 60, pos: { x: 0, y: 20, z: 0 }, camera };
  camera.position.set(0, 20, 0);
  for (let i = 0; i < 8; i++) layer.update(frame);
}
function host(source, search) {
  const camera = new THREE.PerspectiveCamera();
  const context = { data: { works: source }, search, quality: 'standard', terrain, scene: new THREE.Scene(), camera };
  return { context, layer: createKamakuraWorks(context), camera };
}

// SHA-256 over every attribute and the index of the four near boulders, the near batch model and the far one, taken on
// main at 5850ee5 (before moss existed). Moss 0, no moss argument and the shipped default must all reproduce it exactly.
const BARE_ROCK_DIGEST = 'c140f3b1fbf59de45ed2b6f82743b57d8172e53ba2bad9fc748e79a3d6d535a4';
function rockDigest(withMossArg) {
  const h = crypto.createHash('sha256');
  const feed = g => {
    for (const name of Object.keys(g.attributes).sort()) {
      const a = g.attributes[name].array;
      h.update(name); h.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    }
    if (g.index) h.update(Buffer.from(g.index.array.buffer, g.index.array.byteOffset, g.index.array.byteLength));
    g.dispose();
  };
  for (let v = 0; v < 4; v++) feed(withMossArg ? boulderGeometry(v, 0) : boulderGeometry(v));
  feed(withMossArg ? worksRockGeometry(false, 0) : worksRockGeometry());
  feed(withMossArg ? worksRockGeometry(true, 0) : worksRockGeometry(true));
  return h.digest('hex');
}
test('bare rocks are byte-identical to main before moss (no argument, and moss 0)', () => {
  assert.equal(rockDigest(false), BARE_ROCK_DIGEST);
  assert.equal(rockDigest(true), BARE_ROCK_DIGEST);
});

test('moss 0 keeps the bare boulder bytes; a raised moss greens only upward faces', () => {
  for (let v = 0; v < 4; v++) {
    const bare = boulderGeometry(v), off = boulderGeometry(v, 0);
    assert.ok(bare.index); assert.ok(off.index);
    same(bare.attributes.position, off.attributes.position);
    same(bare.attributes.color, off.attributes.color);
    bare.dispose(); off.dispose();
  }
  const bareNear = worksRockGeometry(), offNear = worksRockGeometry(false, 0);
  same(bareNear.attributes.position, offNear.attributes.position);
  same(bareNear.attributes.color, offNear.attributes.color);
  bareNear.dispose(); offNear.dispose();
  const farBare = worksRockGeometry(true), farMoss = worksRockGeometry(true, 1);
  same(farBare.attributes.color, farMoss.attributes.color);
  farBare.dispose(); farMoss.dispose();
  const moss = worksRockGeometry(false, 1), slot = { ny: 0, gr: 0 };
  let crown = 0, fleck = 0;
  assert.equal(moss.index, null);
  assert.equal(moss.attributes.position.count, moss.attributes.aWorksShape1.count);
  for (let i = 0; i < moss.attributes.position.count; i += 3) {
    face(moss, i, slot);
    if (slot.ny < 0.30) assert.ok(slot.gr < 0.02, `side went green ny ${slot.ny}`);
    if (slot.ny > 0.50 && slot.gr > 0.04) crown++;
    if (slot.ny > 0.50 && slot.gr < 0.02) fleck++;
  }
  assert.ok(crown >= 4, `crown faces ${crown}`);
  assert.ok(fleck >= 1, 'cap is a blotch, not a flat coat');
  moss.dispose();
});

test('moss is opt-in on the rock, copied only when above 0, and &moss=0 draws the bare batch', () => {
  assert.equal(worksMossEnabled(''), true);
  assert.equal(worksMossEnabled('?moss=1'), true);
  assert.equal(worksMossEnabled('?moss=0'), false);
  assert.equal(worksMossEnabled(new URLSearchParams('moss=0')), false);
  const source = { schema: 'kz-works/0.1', rocks: [
    { id: 'bare', shape: 'disc', x: 0, y: 0, radius: 2, count: 2, size_m: [0.6, 1.2] },
    { id: 'cap', shape: 'disc', x: 8, y: 0, radius: 2, count: 3, size_m: [0.8, 1.6], moss: 1 },
  ] };
  assert.equal(decodeWorks(source).rocks[1].moss, 1);
  assert.equal(decodeWorks({ ...source, rocks: source.rocks.map(r => ({ ...r, moss: undefined })) }).rocks[0].moss, undefined);
  for (const moss of [1.5, -0.1, NaN, 0.5, 2, '1', true, null]) { // on or off only: one extra mesh at most
    const bad = structuredClone(source); bad.rocks[1].moss = moss;
    assert.throws(() => decodeWorks(bad));
  }
  const stripped = structuredClone(source); delete stripped.rocks[1].moss;
  const zero = structuredClone(source); zero.rocks[1].moss = 0;
  const withMoss = prepareWorks(source, terrain), without = prepareWorks(stripped, terrain), absent = prepareWorks(zero, terrain);
  assert.deepEqual(absent.rocks, without.rocks);
  for (let i = 0; i < withMoss.rocks.length; i++) {
    const { moss, ...rest } = withMoss.rocks[i];
    assert.deepEqual(rest, without.rocks[i]);
    assert.equal(moss, withMoss.rocks[i].group === 1 ? 1 : undefined);
  }
  const on = host(source, '?works=1');
  settle(on.layer, on.camera);
  const mossMesh = on.context.scene.getObjectByName('works-rock-near-moss');
  assert.ok(mossMesh);
  assert.equal(mossMesh.count, 3);
  assert.ok(Array.from(mossMesh.geometry.attributes.aWorksVariant.array).every(v => v === 0));
  const painted = worksRockGeometry(false, 1);
  same(mossMesh.geometry.attributes.color, painted.attributes.color);
  painted.dispose();
  on.layer.dispose();
  const off = host(source, '?works=1&moss=0');
  settle(off.layer, off.camera);
  assert.equal(off.context.scene.getObjectByName('works-rock-near-moss'), undefined);
  const bare = worksRockGeometry();
  same(off.context.scene.getObjectByName('works-rock-near').geometry.attributes.color, bare.attributes.color);
  assert.equal(off.context.scene.getObjectByName('works-rock-near').count, 5);
  bare.dispose();
  off.layer.dispose();
});

test('shipped maps other than idesawa gain no moss field', () => {
  const mossy = ['lookout_boulders', 'slope_rocks', 'corner_rocks', 'corner_stones', 'slope_rocks_b', 'slope_outcrop', 'corner_outcrop'];
  for (const bp of [suwa, toge, onakage, kotesashi, fuchu]) {
    assert.ok(bp.works.rocks.every(r => r.moss === undefined));
    assert.equal(JSON.stringify(convertWorks(bp.works, createCoords(bp.grid))).includes('"moss"'), false);
  }
  const rocks = idesawa.works.rocks;
  for (const id of mossy) assert.equal(rocks.find(r => r.id === id).moss, 1);
  assert.ok(rocks.filter(r => !mossy.includes(r.id)).every(r => r.moss === undefined));
  const payload = convertWorks(idesawa.works, createCoords(idesawa.grid));
  decodeWorks(payload);
  assert.equal(payload.rocks.filter(r => r.moss === 1).length, mossy.length);
});

test('a bare map keeps its original near/far split and reported distance at the cutoff', () => {
  const rock = { id: 'edge', shape: 'disc', x: 0, y: 0, radius: 2, count: 1, size_m: [2, 2] };
  for (const [moss, search, enabled] of [
    [undefined, '?debug=1', false], [0, '?debug=1', false],
    [1, '?debug=1&moss=0', false], [1, '?debug=1', true],
  ]) {
    const source = { schema: 'kz-works/0.1', rocks: [{ ...rock, moss }] };
    const [p] = prepareWorks(source, terrain).rocks;
    const oldY = p.y + p.size / 2, matrixY = p.y + p.size * p.sy / 2;
    const { layer, camera } = host(source, search);
    try {
      settle(layer, camera);
      camera.position.set(p.x, (oldY + matrixY) / 2 + 400, p.z);
      layer.update({ dt: 0, camera });
      const { drawn, nearest } = globalThis.__kzWorks();
      assert.deepEqual([drawn.near, drawn.far], enabled ? [0, 1] : [1, 0]);
      assert.equal(nearest.distance, camera.position.y - (enabled ? matrixY : oldY));
    } finally { layer.dispose(); }
  }
});
