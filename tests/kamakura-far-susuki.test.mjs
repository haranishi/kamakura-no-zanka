import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../dist/vendor/three.module.min.js';
import { createFarSusuki, FAR_SUSUKI as A } from '../dist/valley/kamakura-far-susuki-view.js';
import { createKamakuraFields } from '../dist/valley/kamakura-fields-view.js';
import { FIELDS, fieldLodScale } from '../dist/valley/kamakura-fields.js';
import { GUST, gustPhase } from '../dist/valley/kamakura-gust.js';
import { createFly } from '../dist/valley/kamakura-fly.js';
import { createHabitat } from '../dist/valley/kamakura-habitat.js';
import { createSurfaceCodeAt } from '../dist/valley/kamakura-surface.js';
import { createKamakuraTerrain } from '../dist/valley/kamakura-terrain.js';
import { loadKamakura } from '../dist/valley/kamakura-data.js';
import { MAP } from '../tools/worlds/kotesashi.mjs';
import { mapWorld } from '../tools/make-map-world.mjs';
import { mapFetcher } from '../tools/lib/map-checks.mjs';
import { balanced, expand } from './helpers/kamakura-glsl-lint.mjs';

// One 40 x 20 m streak in a single draw batch. The outside 2 m and inner 28 x 8 m have equal area.
function strip() {
  const grid = { width: 32, height: 32, cell_m: 2 }, surface = new Uint8Array(32 * 32).fill(2);
  for (let j = 16; j < 26; j++) surface.fill(0, j * 32 + 6, j * 32 + 26);
  return { meta: { world: 'kotesashi', grid, surface: {} }, surface };
}

function fields(t, search = '') {
  const scene = new THREE.Scene(), terrain = { heightAt: () => 0 };
  const map = {
    mayIntersect: (x, z) => x === 0 && z === 0,
    fieldAt(x, z, out) { out.kind = 'susuki'; out.strength = 1; return out; },
  };
  const layer = createKamakuraFields({ scene, terrain, data: strip(), search }, { map, now: () => 0, reducedMotion: true });
  t.after(() => layer?.dispose());
  const update = (z = 0, time = 1, y = 0) => layer.update({ pos: { x: 0, y, z }, time, yaw: 0, wind: 1, windDir: [.8, .6] });
  return { layer, scene, update, near: scene.getObjectByName('kamakura-fields-far'), far: scene.getObjectByName('kamakura-far-susuki') };
}

function shader(mesh) {
  const program = { ...THREE.ShaderLib.lambert, uniforms: {} };
  mesh.material.onBeforeCompile(program);
  return program;
}

test('off switches, other maps and absent streaks skip even the terrain queries', t => {
  const scene = new THREE.Scene(), terrain = { heightAt: () => assert.fail('unexpected far root') };
  const data = strip();
  const absent = (d, search = '') => assert.equal(createFarSusuki({ data: d, scene, terrain, search }, {}), null);
  absent(data, '?fly=1&cam=overlook&farsusuki=0');
  for (const world of ['suwa', 'toge', 'onakage', 'fuchu', 'idesawa', 'kamakura-return', 'kamakura-escape', undefined]) {
    absent({ ...data, meta: { ...data.meta, world } });
  }
  absent({ ...data, surface: null });
  absent({ ...data, surface: data.surface.subarray(1) });
  absent({ ...data, surface: new Uint8Array(data.surface.length).fill(2) });
  assert.equal(scene.children.length, 0);
  assert.equal(fields(t, '?fields=0').layer, null);
});

test('repeatable, feathered streaks have their own seed and leave the near cards byte-identical', t => {
  const on = fields(t), off = fields(t, '?farsusuki=0'), otherSeed = fields(t, '?fieldseed=7');
  assert.equal(off.far, undefined);
  const { aRoot, aLook } = on.far.children[0].geometry.attributes;
  for (const a of ['aRoot', 'aLook']) {
    assert.deepEqual(on.far.children[0].geometry.attributes[a].array, otherSeed.far.children[0].geometry.attributes[a].array);
  }
  let edge = 0, core = 0;
  for (let i = 0; i < aRoot.count; i++) {
    const x = aRoot.getX(i), z = aRoot.getZ(i), depth = Math.min(20 - Math.abs(x), z, 20 - z);
    assert.ok(depth >= 0);
    if (depth < 2) edge++;
    if (depth >= 6) core++;
    const phase = (.8 * x + .6 * z) * GUST.wave - 3 * GUST.speed + aLook.getW(i);
    assert.ok(Math.abs(phase - gustPhase(x, z, 3, .8, .6)) < 1e-5);
  }
  assert.ok(edge > 0 && core > 3 * edge, `edge ${edge}, core ${core}`);
  for (let i = 0; i < 16; i++) { on.update(); off.update(); }
  assert.ok(on.near.count > 0);
  assert.equal(on.near.count, off.near.count);
  assert.deepEqual(on.near.instanceMatrix.array, off.near.instanceMatrix.array);
  for (const key of ['aFieldShape', 'aFieldTint', 'aFieldHeight']) {
    assert.deepEqual(on.near.geometry.attributes[key].array, off.near.geometry.attributes[key].array);
  }
});

test('whole batches cull at both ends, mixed batches fade each stem with the shared field wind', t => {
  const { near, far, update } = fields(t);
  assert.equal(far.children.length, 1);
  const mesh = far.children[0], { uniforms, vertexShader, fragmentShader } = shader(mesh);
  const cards = shader(near);
  for (const key of ['uFieldViewer', 'uFieldTime', 'uFieldWind', 'uFieldDir', 'uFieldMotion']) {
    assert.ok(uniforms[key] && uniforms[key] === cards.uniforms[key], key);
  }
  assert.equal(uniforms.uFieldMotion.value, .4);
  assert.equal(A.near, 70);
  assert.equal(fieldLodScale(A.near), 0);
  update(-45);
  assert.equal(mesh.visible, false, 'all roots within 70 m');
  update(-65);
  assert.equal(mesh.visible, true, 'strip straddles 70 m');
  update(-100);
  assert.equal(mesh.visible, true);
  update(-A.far);
  assert.equal(mesh.visible, false);
  update(-100, 2, A.far + 50);
  assert.equal(mesh.visible, false, 'high flight');
  for (const source of [vertexShader, fragmentShader]) balanced(expand(source));
  // Recover the compiled transition intervals so tuning the outer range only takes one edit.
  const numbers = pattern => vertexShader.match(pattern).slice(1).map(Number);
  const [start, rise] = numbers(/distance\(aRoot\.xz, uFieldViewer\.xz\) - ([\d.]+)\) \/ ([\d.]+)/);
  const [end, fall] = numbers(/([\d.]+) - distance\(aRoot\.xyz, uFieldViewer\)\) \/ ([\d.]+)/);
  const [span, offset] = numbers(/smoothstep\(0\.0, ([\d.]+), min\(enter, leave\) - ([\d.]+) \* aLook\.z\)/);
  assert.deepEqual([start, start + rise, end - fall, end], [A.near, A.full, A.fade, A.far]);
  assert.ok(rise > 0 && fall > 0 && span > 0 && offset >= 0 && span + offset === 1);
  assert.match(vertexShader, /vec3 transformed = aRoot.xyz;\s*if \(growth > 0\.0\)/);
  assert.match(vertexShader, /sin\(phase \+ aLook.w\)/);
  assert.match(fragmentShader, /#include <fog_fragment>/);
});

test('pausing, adapting and unloading the fields also control far ribbons without re-uploading them', t => {
  const { scene, layer, far, update } = fields(t);
  const { geometry, material } = far.children[0];
  let releases = 0;
  for (const resource of [geometry, material]) resource.addEventListener('dispose', () => releases++);
  const { uFieldTime } = shader(far.children[0]).uniforms;
  update(-120);
  layer.setPaused(true); update(-130, 2);
  assert.equal(uFieldTime.value, 1);
  layer.setPaused(false); layer.setAdapt(3); update(-140, 3);
  assert.equal(far.visible, false);
  layer.setAdapt(1); update(-150, 4);
  assert.equal(far.visible, true);
  assert.equal(uFieldTime.value, 4);
  assert.equal(geometry.attributes.aRoot.version, 0);
  assert.equal(geometry.attributes.aLook.version, 0);
  layer.dispose(); layer.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(releases, 2);
});

test('Kotesashi overlook: grounded on STRAW, clear of troops, bounded opaque draws in the camera frustum', async t => {
  const { files } = await mapWorld(MAP);
  const data = await loadKamakura(mapFetcher(files), ''), terrain = createKamakuraTerrain(data);
  const { meta, surface } = data, codeAt = createSurfaceCodeAt(meta, surface);
  const troops = [...meta.soldiers, ...meta.horses.standing];
  const scene = new THREE.Scene(), search = '?fly=1&cam=overlook';
  const { pose, fov } = createFly(search, terrain, meta.spawn);
  const camera = new THREE.PerspectiveCamera(fov, 1600 / 900, .15, 30000);
  camera.position.copy(pose.pos);
  camera.rotation.set(-pose.pitch, pose.yaw, 0, 'YXZ');
  const frustum = new THREE.Frustum();
  function visibleBatches(group) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return group.children.filter(mesh => mesh.visible && frustum.intersectsObject(mesh));
  }
  const habitat = createHabitat({ terrain, meta, surface });
  const layer = createKamakuraFields({ data, terrain, habitat, scene, search }, { now: () => 0 });
  t.after(() => layer.dispose());
  layer.update({ ...pose, time: 3, wind: 1, windDir: [1, 0] });
  const group = scene.getObjectByName('kamakura-far-susuki');
  assert.ok(group.visible);
  const visible = visibleBatches(group);
  assert.ok(visible.length > 0 && visible.length <= 3);
  assert.ok(group.children.length + 2 <= FIELDS.maxDraws, 'reserve a draw each for near flowers and shrubs');
  const point = new THREE.Vector3();
  let vertices = 0, submitted = 0, firstStreak = 0;
  for (const mesh of group.children) {
    const { geometry: g, material } = mesh, { aRoot, aLook, position } = g.attributes;
    assert.ok(mesh.frustumCulled && g.isInstancedBufferGeometry && !g.groups.length);
    assert.equal(material, visible[0].material);
    assert.ok(!material.transparent && material.depthWrite && !mesh.castShadow);
    assert.equal(g.instanceCount, aRoot.count);
    assert.equal(aLook.count, aRoot.count);
    assert.ok(g.index.count <= 15 && position.count <= 7);
    vertices += g.instanceCount * position.count;
    if (visible.includes(mesh)) submitted += g.instanceCount * position.count;
    for (let i = 0; i < aRoot.count; i++) {
      point.fromBufferAttribute(aRoot, i);
      const { x, y, z } = point;
      assert.equal(codeAt(x, z), 0);
      assert.ok(Math.abs(terrain.heightAt(x, z) - y) < .001);
      assert.ok(troops.every(p => (p.x - x) ** 2 + (p.y + z) ** 2 >= A.clearance ** 2));
      assert.ok(aRoot.getW(i) >= A.minHeight - 1e-6 && aRoot.getW(i) <= A.maxHeight + 1e-6);
      assert.ok(g.boundingSphere.containsPoint(point));
      if (point.distanceTo(camera.position) < 200 && frustum.containsPoint(point)) {
        assert.ok(visible.includes(mesh));
        firstStreak++;
      }
    }
  }
  assert.ok(firstStreak > 1000, 'a dense foreground streak is in the overlook frame');
  assert.ok(vertices <= 180000 && submitted <= 90000);
  camera.rotation.y += Math.PI;
  assert.equal(visibleBatches(group).length, 0);
  assert.deepEqual(surface, new Uint8Array(files.get(meta.surface.file)));
  t.diagnostic(JSON.stringify({ batches: group.children.length, vertices, overlookBatches: visible.length, submitted, firstStreak }));
});
