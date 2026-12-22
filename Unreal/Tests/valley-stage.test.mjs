import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { WORLD } from '../../dist/valley/world-data.js';
import { createTerrain } from '../../dist/valley/terrain-height.js';
import { insideFootprint, scatterTrees } from '../../dist/valley/scatter.js';
import { assignTreeSpecies } from '../../dist/valley/tree-species.js';
import { createPaddyPlots, paddyAt } from '../../dist/valley/paddy.js';
import { shotOverride } from '../../dist/valley/shots.js';
import { decodeRivers } from '../../dist/valley/kamakura-rivers.js';
import { decodeRoads } from '../../dist/valley/kamakura-roads.js';
import { decodeSets } from '../../dist/valley/kamakura-sets.js';
import { sourceOf } from '../Studio/sets-mesh.mjs';
import { landscape } from '../Studio/export-sets.mjs';
import { heightField } from '../Studio/heightfield.mjs';
import { buildValley } from '../Studio/valley.mjs';

const terrain = createTerrain(WORLD, { forest3: true });
const size = 1009;
const { scene, data, inputs } = await buildValley(size);
const index = (x, z) => Math.floor(z + 512) * 1024 + Math.floor(x + 512);
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('隠れ谷は建設用の全層と入力のハッシュを持つ', () => {
  const keys = ['schema', 'world', 'surface_classes', 'atmosphere', 'looks', 'story', 'sites', 'route', 'cameras',
    'places', 'fires', 'wisps', 'houses', 'lights', 'facilities', 'trees', 'roads', 'rivers', 'works', 'sets',
    'soldiers', 'horses', 'paddy', 'dressing'];
  assert.deepEqual(Object.keys(scene).sort(), keys.sort());
  assert.equal(scene.schema, 'zanka-scene/1');
  assert.equal(scene.world.id, 'valley');
  assert.equal(scene.story, null);
  assert.deepEqual(scene.route, []);
  assert.equal(scene.places.length, 9);
  assert.equal(Object.keys(scene.dressing).length, 43);
  assert.equal(scene.atmosphere.time, 'golden');
  assert.equal(scene.atmosphere.sea, null);
  assert.ok(scene.wisps.length);
  for (const file of ['world-data', 'terrain-height', 'paddy', 'scatter', 'tree-species', 'shots', 'ridges', 'atmosphere']) {
    assert.ok(inputs[file + '.js']);
  }
  for (const [name, hash] of Object.entries(inputs)) {
    assert.match(name, /^[\w-]+\.js$/);
    const bytes = readFileSync(new URL('../../dist/valley/' + name, import.meta.url));
    assert.equal(hash, createHash('sha256').update(bytes).digest('hex'));
  }
});

test('升の中心は西から東、北から南。川底・畑・田面を区別する', () => {
  assert.deepEqual(data.meta.grid, { width: 1024, height: 1024, cell_m: 1 });
  assert.equal(data.heights.length, 1024 ** 2);
  assert.equal(data.ground.length, 3 * data.heights.length);
  assert.equal(data.surface.length, data.heights.length);
  assert.ok(data.surface.every(v => v <= 7));
  const { min_m, max_m } = data.meta.height;
  for (const x of [-511.5, -100.5, .5, 511.5]) for (const z of [-511.5, -89.5, 51.5, 511.5]) {
    near(min_m + data.heights[index(x,z)] / 65535 * (max_m-min_m), terrain.heightAt(x,z), 1/256);
  }
  for (const { x, z } of WORLD.plots) assert.equal(data.surface[index(x,z)], 4);
  assert.equal(scene.surface_classes[7].role, 'paddy');
  assert.equal(scene.paddy.water, false);
  assert.equal(scene.paddy.ripe, true);
  const plots = createPaddyPlots(WORLD, terrain);
  const rice = new Set();
  for (const group of scene.paddy.groups) for (const [x,north] of group.cells_m) {
    const i = index(x,-north);
    assert.equal(data.surface[i], 7);
    assert.equal(paddyAt(plots,x,-north).plot.id, group.id);
    rice.add(i);
  }
  let cut = 0;
  data.surface.forEach((code, i) => {
    if (code !== 7) return;
    const s = paddyAt(plots, i % 1024 - 511.5, Math.floor(i / 1024) - 511.5);
    assert.ok(s.cultivated && !s.bund);
    assert.equal(rice.has(i), !s.cut);
    if (s.cut) cut++;
  });
  assert.ok(cut && rice.size);
});

test('出発点、道、建物、兵、橋が書き出した地形と合う', () => {
  const { raw, clamped } = heightField(data, size);
  assert.equal(clamped, 0);
  const ground = landscape(scene.world.landscape, raw);
  const check = ({ east, north, up }) => {
    near(up, terrain.heightAt(east, -north));
    near(up, ground.heightAt(east, -north), .1);
  };
  const [spawn] = scene.sites;
  assert.deepEqual([spawn.id, spawn.east, spawn.north], ['spawn', WORLD.start.x, -WORLD.start.z]);
  assert.equal(scene.facilities[0].part, 'hall');
  assert.equal(scene.houses.length, WORLD.buildings.length - 1);
  for (const h of scene.houses) assert.ok(Object.values(h.scale).every(s => s >= .7 && s <= 1.4));
  const [bridge] = scene.dressing.bridges;
  for (const p of [spawn, ...scene.houses, ...scene.facilities, ...scene.soldiers, bridge]) check(p);
  assert.equal(scene.roads.length, terrain.roads.length);
  decodeRoads({ schema: 'kz-roads/0.1', count: scene.roads.length,
    roads: Object.fromEntries(scene.roads.map(r => [r.id, r])) });
  for (const r of scene.roads) {
    assert.equal(r.width_m, WORLD.roads[r.id].halfWidth * 2);
    for (const [east, north, up] of r.xyz_m) check({ east, north, up });
  }
  for (const [x, n, y] of bridge.deck_m) assert.ok(y > terrain.waterLevelAt(x,-n) && y >= terrain.heightAt(x,-n) - .001);
  for (const [x,n] of [bridge.deck_m[0],bridge.deck_m.at(-1)]) assert.equal(terrain.waterAt(x,-n), 0);
});

test('清瀬川は川底より高く両岸より低い', () => {
  decodeRivers({ schema: 'kz-rivers/0.1', rivers: scene.rivers });
  const [river] = scene.rivers;
  assert.equal(river.xy_m.length, terrain.riverLine.length);
  river.xy_m.forEach(([x,n], i, line) => {
    const level = river.water_elev_m[i];
    near(level, terrain.waterLevelAt(x,-n));
    near(river.bed_m[i], terrain.heightAt(x,-n));
    assert.ok(river.bed_m[i] < level);
    assert.equal(data.surface[index(x,-n)], 1);
    const a = line[Math.max(0,i-1)], b = line[Math.min(line.length-1,i+1)];
    const dx = b[0]-a[0], dn = b[1]-a[1], k = (river.width_m[i]/2 + 1) / Math.hypot(dx,dn);
    for (const sign of [-1,1]) assert.ok(terrain.heightAt(x+sign*dn*k, -n+sign*dx*k) > level);
  });
});

test('木の位置と樹種はWeb版に従い、道、家、川を避ける', () => {
  const d = scatterTrees(WORLD, terrain), s = assignTreeSpecies(WORLD, terrain, d);
  const ids = d.x.map((_,i) => i).filter(i => Math.max(Math.abs(d.x[i]), Math.abs(d.z[i])) <= 512);
  assert.deepEqual(scene.trees.map(t => t.id), ids);
  for (const t of scene.trees) {
    const x = t.east, z = -t.north;
    assert.equal(x, d.x[t.id]);
    assert.equal(z, d.z[t.id]);
    assert.equal(t.species, [1,0,2,3][s.species[t.id]]);
    assert.ok(t.height_m > 0 && t.crown_radius_m > 0);
    assert.ok(!WORLD.buildings.some(b => insideFootprint(b,x,z)));
    assert.ok((terrain.roadInfo(x,z)?.dist ?? 1) > 0);
    assert.ok(terrain.riverInfo(x,z).d > WORLD.river.halfWidth);
  }
});

test('襲撃中の兵と住民、山砦、橋の関所、夕方の画角を引き継ぐ', () => {
  const { road_scout, village_enemies, escort_ambush, villagers, captive } = WORLD.spawns;
  assert.deepEqual(scene.soldiers.map(p => p.id), [...road_scout,...village_enemies,...escort_ambush].map(p => p.id));
  assert.ok(scene.soldiers.every(p => p.pose === 'stand'));
  assert.deepEqual(scene.dressing.people.map(p => p.id), [...villagers,captive].map(p => p.id).filter(id => id !== 'boy'));
  assert.equal(scene.dressing.crows[0].count, WORLD.life.crows.count);
  decodeSets(sourceOf(scene.sets));
  assert.equal(scene.sets.items.filter(p => p.kind === 'tower').length, 2);
  assert.ok(scene.sets.items.some(p => p.kind === 'shimenawa'));
  assert.ok(scene.sets.walls.some(p => p.kind === 'stakes'));
  for (const [id,name] of [['overlook','concept'],['walk','overlook']]) {
    const c = scene.cameras.find(p => p.id === id);
    const { pos: [x,y,z], look: [a,b,d], fov } = shotOverride(name,terrain);
    assert.deepEqual([c.east,c.north,c.height,c.fov], [x,-z,y,fov]);
    near(c.pitch, Math.atan2(y-b, Math.hypot(x-a,z-d)) * 180/Math.PI);
    near(c.bearing, (Math.atan2(a-x,z-d) * 180/Math.PI + 360) % 360);
  }
});
