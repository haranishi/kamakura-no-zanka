import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../dist/vendor/three.module.min.js';
import { createFly } from '../dist/valley/kamakura-fly.js';
import { createKamakuraTerrain } from '../dist/valley/kamakura-terrain.js';
import { loadKamakura } from '../dist/valley/kamakura-data.js';
import { prepareHorses, sampleHorse, horseDistanceScale, HORSES as H } from '../dist/valley/kamakura-horses.js';
import { MAP } from '../tools/worlds/kotesashi.mjs';
import { mapWorld } from '../tools/make-map-world.mjs';
import { mapFetcher } from '../tools/lib/map-checks.mjs';

// W2c-46 (requirement WW31, checklist 7-6): on the east road the overlook's riders were 10 to 14 px tall and came one
// column every 68 m, so that at some moments no rider was within 140 m in the frame and the critics could not tell a man on a horse.
// Whenever the overlook is taken, a file of grown riders in pale armour must ride the near stretch of the east road.
test('Kotesashi overlook: a file of grown, pale-armoured riders is always on the near stretch of the east road', async () => {
  const north = MAP.roads.find(r => r.id === 'east_road_north'), far = MAP.roads.find(r => r.id === 'east_road_far');
  assert.deepEqual(north.xy.at(-1), far.xy[0], 'the two parts of the east road meet');
  const entry = MAP.horses.riders.find(r => r.road === 'east_road_north');
  assert.equal(entry.far_size, 1.5); assert.equal(entry.bright, true);

  const { files } = await mapWorld(MAP);
  const data = await loadKamakura(mapFetcher(files), ''), terrain = createKamakuraTerrain(data);
  const { pose, fov } = createFly('?fly=1&cam=overlook', terrain, data.meta.spawn);
  const camera = new THREE.PerspectiveCamera(fov, 1600 / 900, .15, 30000);
  camera.position.copy(pose.pos);
  camera.rotation.set(-pose.pitch, pose.yaw, 0, 'YXZ');
  camera.updateMatrixWorld();
  const horses = prepareHorses({ data, search: '', terrain }).horses.filter(h => h.kind === 'rider' && h.reverse && h.farScale > 1);
  assert.equal(horses.length, 32);
  for (const h of horses) assert(H.brightLacing.includes(h.lacing), h.id);
  const at = {}, foot = new THREE.Vector3(), head = new THREE.Vector3();
  let fewest = Infinity, shortest = Infinity;
  for (let t = 0; t <= 90; t += .5) {
    let near = 0;
    for (const h of horses) {
      sampleHorse(h, t, terrain, null, at);
      if (!(at.alpha >= 1)) continue;
      const d = camera.position.distanceTo(foot.set(at.x, at.y, at.z));
      if (d > 140) continue;
      const k = h.scale * horseDistanceScale(h, d);
      foot.project(camera); head.set(at.x, at.y + 2 * k, at.z).project(camera);
      const px = (foot.x + 1) * 800, py = (1 - foot.y) * 450;
      if (px < 0 || px > 1600 || py < 0 || py > 900) continue;
      near++; shortest = Math.min(shortest, (head.y - foot.y) * 450);
    }
    fewest = Math.min(fewest, near);
  }
  // (On the whole 560 m road, before W2c-46, there were moments with none.)
  assert(fewest >= 3, `fewest riders in frame within 140 m: ${fewest}`);
  assert(shortest >= 25, `shortest near rider ${shortest.toFixed(1)} px`);
});
