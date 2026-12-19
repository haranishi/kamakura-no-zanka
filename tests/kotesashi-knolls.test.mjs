import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../dist/vendor/three.module.min.js';
import { createFly } from '../dist/valley/kamakura-fly.js';
import { createKamakuraTerrain } from '../dist/valley/kamakura-terrain.js';
import { loadKamakura } from '../dist/valley/kamakura-data.js';
import { MAP } from '../tools/worlds/kotesashi.mjs';
import { mapWorld } from '../tools/make-map-world.mjs';
import { mapFetcher } from '../tools/lib/map-checks.mjs';

// W2c-46: at 5 to 5.5 m the near knolls rose 14 to 17 px over the plain behind them in the overlook, and critics counted
// one knoll and "bands of rolling ground". The crest of each must stand clear of the ground past its far foot, and its
// flanks stay grass (the ground turns to rock from 38 degrees).
test('Kotesashi overlook: the three near knolls stand clear of the plain behind them, on grass flanks', async t => {
  const { files } = await mapWorld(MAP);
  const data = await loadKamakura(mapFetcher(files), ''), terrain = createKamakuraTerrain(data);
  const { meta } = data, { east_offset_m: east, north_offset_m: north } = meta.design_origin;
  const { pose, fov } = createFly('?fly=1&cam=overlook', terrain, meta.spawn);
  const camera = new THREE.PerspectiveCamera(fov, 1600 / 900, .15, 30000);
  camera.position.copy(pose.pos);
  camera.rotation.set(-pose.pitch, pose.yaw, 0, 'YXZ');
  camera.updateMatrixWorld();
  const row = (x, z) => (1 - new THREE.Vector3(x, terrain.heightAt(x, z), z).project(camera).y) * 450;
  // The knolls are the mounds no wider than 30 m and at least 3 m tall; the near three are the closest to the overlook.
  const knolls = MAP.terrain.filter(o => o.op === 'mound' && Math.max(...o.radius) <= 30 && o.height >= 3)
    .sort((a, b) => a.at[1] - b.at[1]).slice(0, 3);
  assert.equal(knolls.length, 3);
  const seen = [];
  for (const { at: [dx, dy], radius: [rx, ry] } of knolls) {
    const x0 = dx - east, z0 = north - dy;
    let crest = Infinity, steepest = 0;
    for (let s = -1; s <= 1.0001; s += .05) {
      for (let u = -1; u <= 1.0001; u += .05) {
        const x = x0 + s * rx, z = z0 - u * ry;
        crest = Math.min(crest, row(x, z));
        const gx = (terrain.heightAt(x + .5, z) - terrain.heightAt(x - .5, z)), gz = (terrain.heightAt(x, z + .5) - terrain.heightAt(x, z - .5));
        steepest = Math.max(steepest, Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI);
      }
    }
    const stands = row(x0, z0 - ry) - crest;
    seen.push({ at: [dx, dy], stands: +stands.toFixed(1), steepest: +steepest.toFixed(1) });
    assert.ok(stands >= 20, `knoll at (${dx}, ${dy}) stands ${stands.toFixed(1)} px over the plain behind it`);
    assert.ok(steepest <= 30, `knoll at (${dx}, ${dy}) has a ${steepest.toFixed(1)} degree flank`);
  }
  t.diagnostic(JSON.stringify(seen));
});
