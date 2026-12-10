// W2c-40: the near model hands over to the middle one by the camera's straight-line distance to the tree's foot. From the
// Onakage overlook (30-40 m above the trees) a tree 49 m away along the ground was drawn as the near model, whose loose tufts
// seen from above read as a torn crown. The middle/far band, the range and the boards stay on the ground distance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { THREE, load } from './helpers/tree-modules.mjs';
import { wind } from './helpers/tree-field.mjs';
import { TREES } from '../dist/valley/config.js';
import { lodMembership, uLodFor } from '../dist/valley/tree-lod.js';
import { vegPolicy, vegFoldKeep, vegNear3dEnabled, vegMembership, VEG_NEAR3D_SLACK, selectVeg, prepareVeg, decodeVeg, VEG_FIELDS } from '../dist/valley/kamakura-veg.js';

const { buildKamakuraVeg } = await load('kamakura-veg-view.js');
const SHRUB = { lod: [TREES.shrub.split, 1e9], blend: 0 }; // (1e9: the view's Infinity, kept finite for the mirrors)
const info = n => ({ schema: 'kz-veg-web/0.1', file: 'veg_f32.bin', encoding: 'float32-le (N,16)', count: n, fields: VEG_FIELDS });
const row = (over = {}) => Object.assign([10, 10, 9999, .7, 12, 3, 0, 0, 3, -.2, .25, .07, .4, 0, 0, 0], over);
const bin = rows => { const b = new ArrayBuffer(rows.length * 64), v = new DataView(b); rows.flat().forEach((x, k) => v.setFloat32(k * 4, x, true)); return b; };
const ground = 40, terrain = { heightAt: () => ground, waterAt: () => 0, insideA: () => true };
const oneTree = x => prepareVeg(decodeVeg(info(1), bin([row({ 0: x, 1: 0 })])), terrain);

test('the flag: on unless the address turns it off', () => {
  assert.equal(vegNear3dEnabled(''), true); assert.equal(vegNear3dEnabled('?vnear3d=1'), true); assert.equal(vegNear3dEnabled('?vnear3d=0'), false);
});

test('the onakage case: a tree 49 m along the ground and 38 m below the eye is the middle model alone', () => {
  const policy = vegPolicy(), [a, b] = policy.lod, near = Math.hypot(49.1, 37.9), mid = uLodFor(1, policy);
  assert.equal(vegFoldKeep(near, uLodFor(0, policy), 1e9), 0);
  assert.equal(vegFoldKeep(near, [mid[0], mid[1], -1, -1], 1e9) * vegFoldKeep(49.1, [-1, -1, mid[2], mid[3]], policy.range), 1);
  assert(near > a + 2 * policy.blend && 49.1 < b);
  // On the ground distance (main) it was 95% the near model, laid over the whole middle one.
  assert(vegFoldKeep(49.1, uLodFor(0, policy), policy.range) > .9);
  assert.deepEqual(vegMembership(49.1, 37.9, policy), [true, true, false]);
});

test('membership covers every level the shader draws, for any camera height within the slack of the selection', () => {
  for (const quality of ['standard', 'light']) for (const band of [vegPolicy(quality), SHRUB]) {
    const range = vegPolicy(quality).range, nearW = uLodFor(0, band), midW = uLodFor(1, band), farW = uLodFor(2, band);
    for (let d = 0; d <= range; d += 1.7) for (const rise of [-60, -20, 0, 5, 20, 38, 60, 120]) for (const later of [-VEG_NEAR3D_SLACK, -7, 0, 7, VEG_NEAR3D_SLACK]) {
      // As the shader: the near band on the straight-line distance, the middle/far band and the range fade on the ground one.
      const member = vegMembership(d, rise, band), near = Math.hypot(d, rise + later), fade = vegFoldKeep(d, [-1, -1, -1, -1], range);
      const keep = [vegFoldKeep(near, nearW, 1e9) * fade, vegFoldKeep(near, [midW[0], midW[1], -1, -1], 1e9) * vegFoldKeep(d, [-1, -1, midW[2], midW[3]], range), vegFoldKeep(d, farW, range)];
      keep.forEach((k, level) => { if (k > 0 && (band !== SHRUB || level < 2)) assert(member[level], `${quality} ${band === SHRUB ? 'shrub' : 'tree'} level ${level} at ${d} m, ${rise}${later >= 0 ? '+' : ''}${later} m`); });
      // One level is always whole (the incoming level grows on the same distance as the outgoing one shrinks).
      if (band !== SHRUB && d < range) assert.equal(Math.max(...keep), 1, `${quality}: no level whole at ${d} m, ${rise + later} m`);
    }
    // On level ground it never drops a level that main would draw.
    for (let d = 0; d <= range; d += 1.3) lodMembership(d, band).forEach((m, level) => { if (m) assert(vegMembership(d, 0, band)[level]); });
  }
});

test('selection: the camera height moves the near band, and off it is main\'s selection', () => {
  const p = oneTree(25), policy = vegPolicy(); // 25 m: clear of the middle band on foot, even with the slack
  const low = selectVeg(p.grid, { x: 0, y: ground + 1.7, z: 0 }, policy, true), high = selectVeg(p.grid, { x: 0, y: ground + 45, z: 0 }, policy, true);
  assert.deepEqual(low.levels.map(l => l.length), [1, 0, 0]);
  assert.deepEqual(high.levels.map(l => l.length), [1, 1, 0]);
  for (const y of [ground + 1.7, ground + 45]) assert.deepEqual(selectVeg(p.grid, { x: 0, y, z: 0 }, policy, false).levels.map(l => l.length), [1, 0, 0]);
  assert.deepEqual(selectVeg(p.grid, { x: 0, y: ground + 45, z: 0 }, policy).levels.map(l => l.length), [1, 0, 0]);
});

test('the view selects again when the camera climbs 5 m, and only with the near band on', () => {
  const sunDir = new THREE.Vector3(1, 1, 1);
  for (const [search, climbs] of [['', true], ['?vnear3d=0', false], ['?vfold=0', false]]) {
    const v = buildKamakuraVeg(oneTree(25), { wind, sunDir, search });
    assert.deepEqual(v.update({ position: { x: 0, y: ground + 1.7, z: 0 } }).counts, [1, 0, 0]);
    const after = v.update({ position: { x: 0, y: ground + 45, z: 0 } }).counts;
    assert.deepEqual(after, climbs ? [1, 1, 0] : [1, 0, 0], search || 'default');
    v.dispose();
  }
});
