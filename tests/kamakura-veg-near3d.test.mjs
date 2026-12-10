// W2c-40: the near model hands over to the middle one by the camera's straight-line distance to the tree's foot. From the
// Onakage overlook (30-40 m above the trees) a tree 49 m away along the ground was drawn as the near model, whose loose tufts
// seen from above read as a torn crown. The middle/far band, the range and the boards stay on the ground distance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { THREE, load } from './helpers/tree-modules.mjs';
import { wind, stubRenderer } from './helpers/tree-field.mjs';
import { prepareStands } from '../dist/valley/kamakura-stands.js';
import { buildColliders } from '../dist/valley/collision.js';
import { TREES } from '../dist/valley/config.js';
import { lodMembership, uLodFor } from '../dist/valley/tree-lod.js';
import { vegPolicy, vegFoldKeep, vegNear3dEnabled, vegMembership, VEG_NEAR3D_SLACK, selectVeg, prepareVeg, decodeVeg, VEG_FIELDS } from '../dist/valley/kamakura-veg.js';

const { buildKamakuraVeg } = await load('kamakura-veg-view.js');
const { buildKamakuraStands } = await load('kamakura-stand-view.js');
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

test('the levels held for a change of height take only what the levels drawn now leave', () => {
  // Light capacities: 600 middle trees. 600 trees stand where only the middle model is drawn; one shrub at the camera's foot
  // is drawn as the near model now and would be the middle one for a camera higher by the slack.
  const policy = vegPolicy('light'), mid = policy.capacities[1], band = SHRUB;
  const shrubAt = r => { const now = vegMembership(2, r, band, 6, 0), held = vegMembership(2, r, band); return now[0] && !now[1] && held[0] && held[1]; };
  let rise = 0; while (rise < 100 && !shrubAt(rise)) rise++;
  assert(rise < 100, 'a height where the shrub only holds a middle place');
  let radius = 20; while (radius < 300 && JSON.stringify(vegMembership(radius, rise, policy, 6, 0)) !== '[false,true,false]') radius++;
  assert(radius < 300, 'a ring where the tree is the middle model alone');
  const rows = Array.from({ length: mid }, (_, k) => row({ 0: radius * Math.cos(k * 2 * Math.PI / mid), 1: radius * Math.sin(k * 2 * Math.PI / mid) }));
  rows.push(row({ 0: 2, 1: 0, 4: 1.2, 5: 1.1, 6: 4 })); // (source species 4 is the shrub, species 5)
  const grid = prepareVeg(decodeVeg(info(rows.length), bin(rows)), terrain).grid, camera = { x: 0, y: ground + rise, z: 0 };
  const on = selectVeg(grid, camera, policy, true), off = selectVeg(grid, camera, policy, false);
  assert.equal(on.dropped[1], 0);
  assert.equal(on.levels[1].filter(i => i.species !== 5).length, mid, 'every tree drawn now keeps its place');
  assert.equal(on.levels[1].some(i => i.species === 5), false, 'the shrub gets none while there is no room');
  assert.equal(on.levels[0].some(i => i.species === 5), true);
  assert.equal(off.levels[1].length, mid);
});

test('a climb in place chooses the stand trees again; a few metres do not (the walk alone left the near ones folded away)', () => {
  const stand = (over = {}) => ({ id: 1, x: 40, z: 40, height: 20, crown: 12, tier: 1, sourceSpecies: 0, tint: .2, rank: .1, ...over });
  const bounds = { minX: -10000, maxX: 10000, minZ: -10000, maxZ: 10000 };
  const flat = { bounds, heightAt: () => 10, insideA: () => true, waterAt: () => 0, slopeAt: () => 0, walkable: () => true };
  const run = search => {
    const view = buildKamakuraStands(prepareStands([stand(), stand({ id: 3, x: 280 }), stand({ id: 4, x: -280 })], flat),
      { wind, sunDir: new THREE.Vector3(1, 1, 1), colliders: buildColliders({ bounds }), renderer: stubRenderer(), search });
    const at = y => ({ position: { x: 0, y, z: 0 } });
    let s = view.update(at(20)); while (s.pending) s = view.update(at(20));
    let calls = 0; const update = view.children.update; view.children.update = (...a) => { calls++; return update(...a); };
    view.update(at(20 + VEG_NEAR3D_SLACK / 4)); const few = calls;
    view.update(at(20 + VEG_NEAR3D_SLACK)); const many = calls;
    view.dispose();
    return [few, many];
  };
  assert.deepEqual(run(''), [0, 1]);
  assert.deepEqual(run('?vnear3d=0'), [0, 0]);
});
