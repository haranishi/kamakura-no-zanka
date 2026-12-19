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

function fields(t, search = '', quality = 'standard') {
  const scene = new THREE.Scene(), terrain = { heightAt: () => 0 };
  const map = {
    mayIntersect: (x, z) => x === 0 && z === 0,
    fieldAt(x, z, out) { out.kind = 'susuki'; out.strength = 1; return out; },
  };
  const layer = createKamakuraFields({ scene, terrain, data: strip(), search, quality }, { map, now: () => 0, reducedMotion: true });
  t.after(() => layer?.dispose());
  const update = (z = 0, time = 1, y = 0) => layer.update({ pos: { x: 0, y, z }, time, yaw: 0, wind: 1, windDir: [.8, .6] });
  return { layer, scene, update, near: scene.getObjectByName('kamakura-fields-far'), far: scene.getObjectByName('kamakura-far-susuki') };
}

function shader(mesh) {
  const program = { ...THREE.ShaderLib.lambert, uniforms: {} };
  mesh.material.onBeforeCompile(program);
  return program;
}

// Run the material's actual begin_vertex chunk in Node. Translate vector operations component by
// component, leaving the distance, wind, matrix indices and signs in the shader under test.
function vertexProbe(mesh, view = new THREE.Matrix4()) {
  const program = { vertexShader: '#include <begin_vertex>', fragmentShader: '', uniforms: {} };
  mesh.material.onBeforeCompile(program);
  const glsl = {
    sin: Math.sin, cos: Math.cos, sqrt: Math.sqrt, min: Math.min,
    clamp: THREE.MathUtils.clamp, smoothstep: (lo, hi, x) => THREE.MathUtils.smoothstep(x, lo, hi),
    vec2: (x, y) => new THREE.Vector2(x, y), vec3: (x, y, z) => new THREE.Vector3(x, y, z),
    xz: v => new THREE.Vector2(v.x, v.z), distance: (a, b) => a.distanceTo(b), dot: (a, b) => a.dot(b),
    viewMatrix: [0, 1, 2, 3].map(i => new THREE.Vector4().fromArray(view.elements, i * 4)),
  };
  const body = program.vertexShader
    .replace(/\b(float|vec[23])\s+/g, 'let ')
    .replace(/transformed\.xz\s*\+=\s*([^;]+);/g, (_, expr) =>
      ['x', 'z'].map((axis, i) => 'transformed.' + axis + ' += ' +
        expr.replace(/\b(uFieldDir|rightXZ)\b/g, '$1.' + 'xy'[i]) + ';').join('\n'))
    .replace(/(\w+)\.xz\b/g, 'xz($1)').replace('aRoot.xyz', 'vec3(aRoot.x, aRoot.y, aRoot.z)');
  const uniforms = Object.keys(program.uniforms);
  const run = new Function(...Object.keys(glsl), ...uniforms, 'aRoot', 'aLook', 'aMiddle', 'position', 'vColor',
    body + '\nreturn { transformed, growth };');
  const tip = new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, 6);
  return (root, look, middle, position = tip) => run(...Object.values(glsl), ...uniforms.map(k => program.uniforms[k].value),
    root, look, middle, position, { rgb: 1 });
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
  absent({ meta: data.meta });
  absent({ ...data, meta: { ...data.meta, surface: undefined } });
  absent({ ...data, meta: { world: 'kotesashi', surface: {} } });
  for (const grid of [{ width: 0 }, { height: 0 }, { width: -32, height: -32 }, { width: .5, height: 2048 },
    { width: NaN }, { height: NaN }, ...[0, -1, NaN, Infinity, 1e-9].map(cell_m => ({ cell_m }))]) {
    absent({ ...data, meta: { ...data.meta, grid: { ...data.meta.grid, ...grid } } });
  }
  absent({ ...data, surface: data.surface.subarray(1) });
  absent({ ...data, surface: new Uint8Array(data.surface.length).fill(2) });
  assert.equal(scene.children.length, 0);
  assert.equal(fields(t, '?fields=0').layer, null);
});

test('repeatable, feathered streaks have their own seed and leave the near cards byte-identical', t => {
  const on = fields(t), off = fields(t, '?farsusuki=0'), otherSeed = fields(t, '?fieldseed=7');
  assert.equal(off.far, undefined);
  const { aRoot, aLook } = on.far.children[0].geometry.attributes;
  for (const a of ['aRoot', 'aLook', 'aMiddle']) {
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
  for (const key of ['uFieldViewer', 'uFieldTime', 'uFieldWind', 'uFieldDir', 'uFieldMotion', 'uFieldRadius']) {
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
  assert.match(fragmentShader, /#include <fog_fragment>/);
});

test('light and live adaptation hand off at 45 m, standard at 70 m, with a 20 m staggered rise', t => {
  for (const quality of ['standard', 'light']) {
    const { layer, near, far, update } = fields(t, '', quality);
    const mesh = far.children[0], probe = vertexProbe(mesh), radius = shader(near).uniforms.uFieldRadius;
    const check = expected => {
      update(-40); // The strip extends past 45 m, but every corner is inside 70 m.
      assert.equal(mesh.visible, expected === 45);
      assert.equal(radius.value, expected);
      const tipHeight = (d, stagger) => probe(new THREE.Vector4(0, 0, d - 40, 3),
        new THREE.Vector4(1, 1, stagger, 0), new THREE.Vector2(0, 10)).transformed.y;
      assert.ok(fieldLodScale(expected - .1, radius.value) > 0);
      assert.equal(fieldLodScale(expected, radius.value), 0);
      shader(mesh).uniforms.uFieldWind.value = 0;
      assert.equal(tipHeight(expected, 0), 0);
      assert.ok(tipHeight(expected + .1, 0) > 0);
      assert.equal(tipHeight(expected + 8, 1), 0);
      assert.ok(tipHeight(expected + 8.1, 1) > 0);
      assert.ok(tipHeight(expected + 19.9, 1) < 3);
      assert.equal(tipHeight(expected + 20, 1), 3);
    };
    check(quality === 'light' ? 45 : 70);
    layer.setAdapt(2); check(45);
    layer.setAdapt(0); check(quality === 'light' ? 45 : 70);
  }
});

test('the ribbon faces the camera, gusts push its tip downwind and the whole streak fades by its middle', t => {
  const { far, update } = fields(t);
  update(-100, 0);
  const mesh = far.children[0], { uFieldWind, uFieldDir } = shader(mesh).uniforms;
  const camera = new THREE.PerspectiveCamera();
  camera.rotation.set(-.3, .8, 0, 'YXZ');
  camera.updateMatrixWorld();
  const probe = vertexProbe(mesh, camera.matrixWorldInverse);
  const root = new THREE.Vector4(0, 0, 0, 3), look = new THREE.Vector4(1, 1, 0, 0);
  const at = (d, position) => probe(root, look, new THREE.Vector2(0, d - 100), position);
  assert.equal(at(A.far).growth, 0);
  assert.deepEqual(at(A.far).transformed.toArray(), [0, 0, 0]);
  assert.ok(at(A.far - .1).growth > 0);
  assert.equal(at(A.fade).growth, 1);
  look.z = 1;
  assert.equal(at(A.fade).growth, 1);
  assert.ok(at(A.fade + .1).growth < 1);
  assert.equal(at(A.far - 1).growth, 0);
  const shoulder = i => at(100, new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, i)).transformed;
  const across = shoulder(5).sub(shoulder(4)).transformDirection(camera.matrixWorldInverse);
  assert.ok(across.x > .99999, 'shoulders span screen right even with yaw and pitch');
  uFieldWind.value = 0;
  const still = at(100).transformed;
  assert.equal(still.y, root.w);
  assert.ok(still.x > 0, 'the resting plume droops');
  uFieldWind.value = 1;
  const breeze = at(100).transformed;
  look.w = Math.PI / 2;
  const gust = at(100).transformed;
  const downwind = v => v.x * uFieldDir.value.x + v.z * uFieldDir.value.y;
  assert.ok(downwind(gust) > downwind(breeze) && downwind(breeze) > downwind(still));
  assert.ok(gust.y < breeze.y && breeze.y < still.y);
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

test('Kotesashi: grounded on STRAW, clear of troops and knolls, bounded draws overlooking and walking', async t => {
  const { files } = await mapWorld(MAP);
  const data = await loadKamakura(mapFetcher(files), ''), terrain = createKamakuraTerrain(data);
  const { meta, surface } = data, codeAt = createSurfaceCodeAt(meta, surface);
  const troops = [...meta.soldiers, ...meta.horses.standing];
  // The map's knolls (the swells are broader or lower), in world x, z: the component finds them in the ground alone.
  const { east_offset_m: east, north_offset_m: north } = meta.design_origin;
  const knolls = MAP.terrain.filter(o => o.op === 'mound' && Math.max(...o.radius) <= 30 && o.height >= 3)
    .map(({ at: [x, y], radius: [rx, rz] }) => ({ x: x - east, z: north - y, rx, rz }));
  assert.equal(knolls.length, 6);
  let nearestKnoll = Infinity;
  const scene = new THREE.Scene(), search = '?fly=1&cam=overlook&debug=1';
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
  const layer = createKamakuraFields({ data, terrain, habitat, scene, search, camera }, { now: () => 0 });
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
      for (const k of knolls) nearestKnoll = Math.min(nearestKnoll, Math.hypot((x - k.x) / k.rx, (z - k.z) / k.rz));
      assert.ok(aRoot.getW(i) >= A.minHeight - 1e-6 && aRoot.getW(i) <= A.maxHeight + 1e-6);
      assert.ok(g.boundingSphere.containsPoint(point));
      if (point.distanceTo(camera.position) < 200 && frustum.containsPoint(point)) {
        assert.ok(visible.includes(mesh));
        firstStreak++;
      }
    }
  }
  assert.ok(firstStreak > 1000, 'a dense foreground streak is in the overlook frame');
  assert.ok(nearestKnoll >= 1.05, `no stalk on a knoll or its foot: the nearest ${nearestKnoll.toFixed(2)} radii from a centre`);
  assert.ok(vertices <= 180000 && submitted <= 90000);
  const facing = globalThis.__kzFields();
  camera.rotation.y += Math.PI;
  assert.equal(visibleBatches(group).length, 0);
  const away = globalThis.__kzFields();
  assert.equal(facing.draws - away.draws, visible.length);
  assert.equal(facing.triangles - away.triangles, visible.reduce((n, m) => n + 5 * m.geometry.instanceCount, 0));
  layer.setAdapt(3);
  camera.rotation.y -= Math.PI;
  camera.updateMatrixWorld();
  assert.equal(globalThis.__kzFields().draws, 0);
  layer.setAdapt(0);

  // Walk north across the streaks at eye level. Turn around at each stop, including where all four batches meet.
  camera.fov = 58;
  camera.updateProjectionMatrix();
  let walkDraws = 0, walkVertices = 0;
  for (const distance of [100, 160, 220, 280, 340, 400, 460, 520]) {
    const x = -east, z = north - distance;
    camera.position.set(x, terrain.heightAt(x, z) + 1.7, z);
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      camera.rotation.set(0, yaw, 0, 'YXZ');
      layer.update({ pos: camera.position, yaw, time: 3, wind: 1, windDir: [1, 0] });
      const batches = visibleBatches(group);
      walkDraws = Math.max(walkDraws, batches.length);
      walkVertices = Math.max(walkVertices, batches.reduce((n, { geometry: g }) => n + g.instanceCount * g.attributes.position.count, 0));
    }
  }
  assert.ok(walkDraws > 0 && walkDraws <= 4);
  assert.ok(walkVertices > 0 && walkVertices <= 160000);
  t.diagnostic(JSON.stringify({ walkDraws, walkVertices }));
  assert.deepEqual(surface, new Uint8Array(files.get(meta.surface.file)));
  t.diagnostic(JSON.stringify({ batches: group.children.length, vertices, overlookBatches: visible.length, submitted, firstStreak, nearestKnoll }));
});

// W2c-46 tuning. The overlook shows the three nearest streaks whole and nothing of the fourth: at a 400 m reach four bands
// and a sliver of a fifth lay across the plain, the far ones as thin lines (the form critics read as stripes in W2c-42).
test('Kotesashi overlook: the three nearest streaks stand whole and no stalk of the streaks behind them grows', async t => {
  const { files } = await mapWorld(MAP);
  const data = await loadKamakura(mapFetcher(files), ''), terrain = createKamakuraTerrain(data);
  const habitat = createHabitat({ terrain, meta: data.meta, surface: data.surface });
  const scene = new THREE.Scene(), search = '?fly=1&cam=overlook';
  const { pose } = createFly(search, terrain, data.meta.spawn);
  const layer = createKamakuraFields({ data, terrain, habitat, scene, search }, { now: () => 0 });
  t.after(() => layer.dispose());
  layer.update({ ...pose, time: 3, wind: 1, windDir: [1, 0] });
  const cam = new THREE.Vector3(pose.pos.x, pose.pos.y, pose.pos.z);
  const streaks = new Map(), middle = new THREE.Vector3();
  const root = new THREE.Vector4(), look = new THREE.Vector4(), centre = new THREE.Vector2();
  for (const mesh of scene.getObjectByName('kamakura-far-susuki').children) {
    const probe = vertexProbe(mesh);
    const { aRoot, aLook, aMiddle } = mesh.geometry.attributes;
    for (let i = 0; i < aRoot.count; i++) {
      const { growth } = probe(root.fromBufferAttribute(aRoot, i), look.fromBufferAttribute(aLook, i), centre.fromBufferAttribute(aMiddle, i));
      const reach = middle.set(centre.x, root.y, centre.y).distanceTo(cam);
      const key = `${centre.x},${centre.y}`;
      if (!streaks.has(key)) streaks.set(key, { reach, stalks: 0, grown: 0, partly: 0, meshes: new Set() });
      const s = streaks.get(key);
      s.reach = Math.min(s.reach, reach); s.stalks++;
      if (growth >= 1) s.grown++; else if (growth > 0) s.partly++;
      if (growth > 0) s.meshes.add(mesh);
    }
  }
  const order = [...streaks.values()].sort((a, b) => a.reach - b.reach);
  assert.ok(order.length >= 5, `${order.length} streaks`);
  for (const s of order.slice(0, 3)) {
    assert.ok(s.stalks > 500, `a broad streak, not a crumb: ${s.stalks} stalks`);
    assert.equal(s.grown, s.stalks, `whole streak ${s.reach.toFixed(0)} m out`);
    for (const mesh of s.meshes) assert.ok(mesh.visible);
  }
  for (const s of order.slice(3)) {
    assert.equal(s.grown + s.partly, 0, `streak ${s.reach.toFixed(0)} m out stays down`);
    assert.ok(s.reach > A.far);
  }
  assert.ok(order[2].reach < A.fade && order[3].reach > A.far, `margins: ${order[2].reach.toFixed(1)} / ${order[3].reach.toFixed(1)} m`);
  t.diagnostic(JSON.stringify(order.slice(0, 5).map(s => ({ reach: +s.reach.toFixed(1), stalks: s.stalks }))));
});

test('pieces of one streak across a road share one middle; a streak beyond the link keeps its own', t => {
  // 2 m cells, 8 rows: a 20 m piece, a 2 m road, a 12 m piece (one streak), 14 m of grass, then a 16 m streak.
  const grid = { width: 48, height: 16, cell_m: 2 }, surface = new Uint8Array(48 * 16).fill(2);
  for (let j = 4; j < 12; j++) {
    surface.fill(0, j * 48 + 2, j * 48 + 12);
    surface.fill(0, j * 48 + 13, j * 48 + 19);
    surface.fill(0, j * 48 + 26, j * 48 + 34);
  }
  const scene = new THREE.Scene(), data = { meta: { world: 'kotesashi', grid, surface: {} }, surface };
  const far = createFarSusuki({ scene, data, terrain: { heightAt: () => 0 }, search: '' }, {});
  t.after(() => far.dispose());
  const seen = [new Set(), new Set(), new Set()];
  for (const mesh of scene.getObjectByName('kamakura-far-susuki').children) {
    const { aRoot, aMiddle } = mesh.geometry.attributes;
    for (let i = 0; i < aRoot.count; i++) {
      const x = aRoot.getX(i), piece = x < -24 ? 0 : x < -8 ? 1 : 2;
      seen[piece].add(`${aMiddle.getX(i).toFixed(3)},${aMiddle.getY(i).toFixed(3)}`);
    }
  }
  assert.ok(seen.every(s => s.size === 1), 'each piece has stalks and a single middle');
  const [a, b, c] = seen.map(s => [...s][0]);
  assert.equal(a, b, 'the road does not split the streak');
  assert.notEqual(a, c);
  // The middles of the cells: i 2-11 and 13-18 together, and i 26-33; every row from 4 to 11.
  assert.equal(a, `${((158 / 16 - 23.5) * 2).toFixed(3)},0.000`);
  assert.equal(c, `${((29.5 - 23.5) * 2).toFixed(3)},0.000`);
});

// With the first, darker plume on two fifths of the ribbon, the near streak's top stood 36 luma over the grass round it
// in the overlook (part of it lies in a cloud shadow then); the paler half plume stood 74 over it, and about 54 since
// its sunlit west end before the first two knolls stays bare.
test('pale plumes on the top half of every ribbon, 2 to 3 m tall, on a darker stem', t => {
  const srgb = hex => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map(v => v / 255);
  const luma = hex => { const [r, g, b] = srgb(hex); return .299 * r + .587 * g + .114 * b; };
  for (const key of ['head', 'tip']) {
    const [r, g, b] = srgb(A[key]);
    assert.ok(luma(A[key]) >= .85, `${key} pale`);
    assert.ok(r >= g && g >= b, `${key} straw to silver, not green or blue`);
  }
  assert.ok(luma(A.root) < luma(A.neck) && luma(A.neck) < luma(A.head));
  assert.ok(A.minHeight >= 2 && A.maxHeight <= 3 && A.minHeight < A.maxHeight);
  const scene = new THREE.Scene(), grid = { width: 8, height: 8, cell_m: 2 }, surface = new Uint8Array(64);
  const far = createFarSusuki({ scene, data: { meta: { world: 'kotesashi', grid, surface: {} }, surface }, terrain: { heightAt: () => 0 }, search: '' }, {});
  t.after(() => far.dispose());
  const { position, color } = scene.getObjectByName('kamakura-far-susuki').children[0].geometry.attributes;
  // The neck pair starts the pale part, at half the height or lower; the tip and shoulders are paler than the stem.
  assert.ok(position.getY(2) <= .5 && position.getY(3) <= .5);
  for (const v of [4, 5, 6]) assert.ok(color.getY(v) > color.getY(0) && color.getX(v) > color.getX(0));
});

// W2c-46: plumes over a knoll hid its shape (two critics saw one knoll of three). A knoll as steep as the map's
// (5 m over 22 m) loses its stalks and its foot's; a broad swell (3.2 m over 45 x 30 m, as under the streaks) keeps
// every stalk it has on flat ground. The knoll rule only takes stalks away, so the rest stand where they stood.
test('knolls stay bare, broad swells keep their stalks', t => {
  const grid = { width: 128, height: 48, cell_m: 2 }, surface = new Uint8Array(128 * 48);
  const mound = (x, z, cx, rx, rz, h) => {
    const d = Math.hypot((x - cx) / rx, z / rz);
    return d < 1 ? h * (1 + Math.cos(Math.PI * d)) / 2 : 0;
  };
  const stalks = heightAt => {
    const scene = new THREE.Scene();
    const far = createFarSusuki({ scene, data: { meta: { world: 'kotesashi', grid, surface: {} }, surface }, terrain: { heightAt }, search: '' }, {});
    t.after(() => far.dispose());
    const out = new Set();
    for (const mesh of scene.getObjectByName('kamakura-far-susuki').children) {
      const { aRoot } = mesh.geometry.attributes;
      for (let i = 0; i < aRoot.count; i++) out.add(`${aRoot.getX(i)},${aRoot.getZ(i)}`);
    }
    return out;
  };
  const flat = stalks(() => 0), hilly = stalks((x, z) => mound(x, z, -80, 22, 22, 5) + mound(x, z, 60, 45, 30, 3.2));
  const at = key => key.split(',').map(Number), fromKnoll = key => Math.hypot(at(key)[0] + 80, at(key)[1]);
  let nearest = Infinity, swell = 0;
  for (const key of hilly) {
    assert.ok(flat.has(key));
    nearest = Math.min(nearest, fromKnoll(key));
  }
  assert.ok(nearest > 22 * 1.1, `the nearest stalk ${nearest.toFixed(1)} m from the knoll's centre`);
  for (const key of flat) {
    if (fromKnoll(key) <= 36) continue;
    assert.ok(hilly.has(key));
    if (Math.abs(at(key)[0] - 60) < 20) swell++;
  }
  assert.ok(swell > 1000, `${swell} stalks on the swell's crest`);
  t.diagnostic(JSON.stringify({ flat: flat.size, hilly: hilly.size, nearest: +nearest.toFixed(1), swell }));
});
