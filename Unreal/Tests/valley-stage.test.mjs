import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { WORLD } from '../../dist/valley/world-data.js';
import { createTerrain } from '../../dist/valley/terrain-height.js';
import { insideFootprint, scatterTrees } from '../../dist/valley/scatter.js';
import { assignTreeSpecies, forestProtected, scatterUnderstory, SPECIES } from '../../dist/valley/tree-species.js';
import { createPaddyPlots, paddyAt } from '../../dist/valley/paddy.js';
import { shotOverride } from '../../dist/valley/shots.js';
import { decodeRivers } from '../../dist/valley/kamakura-rivers.js';
import { decodeRoads } from '../../dist/valley/kamakura-roads.js';
import { decodeSets } from '../../dist/valley/kamakura-sets.js';
import { sourceOf } from '../Studio/sets-mesh.mjs';
import { landscape } from '../Studio/export-sets.mjs';
import { heightField } from '../Studio/heightfield.mjs';
import { buildValley, household, leaning } from '../Studio/valley.mjs';
import { Euler, Matrix4 } from '../../dist/vendor/three.module.min.js';

const terrain = createTerrain(WORLD, { forest3: true });
const size = 1009;
const { scene, data, inputs, people } = await buildValley(size);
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
  assert.equal(Object.keys(scene.dressing).length, 47);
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
  const stubble = new Set(scene.paddy.stubble.flatMap(g => g.cells_m.map(([x,n]) => index(x,-n))));
  let cut = 0;
  data.surface.forEach((code, i) => {
    if (code !== 7) return;
    const s = paddyAt(plots, i % 1024 - 511.5, Math.floor(i / 1024) - 511.5);
    assert.ok(s.cultivated && !s.bund);
    assert.equal(rice.has(i), !s.cut);
    assert.equal(stubble.has(i), s.cut);
    if (s.cut) cut++;
  });
  assert.ok(cut && rice.size);
  assert.equal(stubble.size,cut);
});

test('棚田の石積み、稲架、藁塚の寸法と足元', () => {
  const { terrace, racks, straw } = scene.dressing;
  assert.deepEqual([terrace.length,racks.length,straw.length],[1095,10,28]);
  assert.deepEqual(new Set(terrace.map(r=>r.variant)),new Set([0,1,2]));
  for (const r of [...terrace,...racks,...straw]) {
    assert.ok(Math.min(r.width_m,r.depth_m,r.height_m)>0);
    assert.ok([r.east,r.north,r.up,r.bearing].every(Number.isFinite));
  }
});

test('里に置いてある物は、必ずどこかの段が置く', () => {
  const { props } = scene.dressing, of = kind => props.filter(p => p.kind === kind);
  const count = Object.fromEntries([...new Set(props.map(p => p.kind))].map(kind => [kind, of(kind).length]));
  assert.deepEqual(count, { well: 1, haystack: 6, scarecrow: 3, itabi: 1, stake: 5, rice: 1, door: 1, hearth: 1, embers: 1, pot: 1,
    ladle: 1, mat: 2, post: 2, cutrope: 1, log: 1, pail: 1, basket: 1, veg: 3, brush: 1, sandal: 1, bow: 1, quiver: 1, susuki: 20 });
  assert.throws(() => household(null, terrain, [{ kind: 'new-thing' }]), /new-thing/);
  // 草と柵のほかは、里のために形を起こした部品。
  const made = readFileSync(new URL('../Studio/blender/kit_village.py', import.meta.url), 'utf8').split('VILLAGE = dict(')[1];
  for (const kind of Object.keys(count).filter(k => k !== 'susuki' && k !== 'log')) {
    assert.match(made, new RegExp('\\b' + kind[0].toUpperCase() + kind.slice(1) + '='));
  }
  for (const p of props) {
    near(p.up, terrain.heightAt(p.east, -p.north));
    assert.ok(p.scale.length === 3 && p.scale.every(v => v > 0));
  }
  // 配置表の置き物だけ、4cm 沈む。
  for (const p of [...of('well'), ...of('haystack'), ...of('scarecrow'), ...scene.dressing.lanterns]) near(p.pivot_up_m, p.up - .04);
  // 注連縄は、杭 2 本の間で切れて垂れる。燠は炉の中。
  const [rope] = of('cutrope'), [hearth] = of('hearth'), [embers] = of('embers');
  for (const p of of('post')) near(Math.hypot(p.east - rope.east, p.north - rope.north), 1.05, .01);
  assert.deepEqual([embers.east, embers.north], [hearth.east, hearth.north]);
  assert.ok(!scene.sets.items.some(p => p.kind === 'shimenawa'));
});

test('棚田の石は、通し版と同じ向きへ倒れる', () => {
  for (const [turn, tilt] of [[.4,.2],[-2.1,-.15],[Math.PI/2,.1],[3,.21]]) {
    const r = leaning(turn, tilt);
    const web = new Matrix4().makeRotationX(tilt).multiply(new Matrix4().makeRotationY(turn));
    const ours = new Matrix4().makeRotationFromEuler(
      new Euler(r.tilt_x_rad, -r.bearing * Math.PI / 180, r.tilt_z_rad, 'YXZ'));
    web.elements.forEach((v, i) => near(v, ours.elements[i], 1e-9));
  }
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
  const under = scatterUnderstory(WORLD,terrain,d);
  assert.deepEqual(scene.dressing.stands,[]);
  assert.equal(scene.dressing.understory.length,2657);
  assert.deepEqual(scene.dressing.understory.map(r=>r.kind),
    under.species.map(sp=>sp===SPECIES.shrub ? 'shrub' : 'sapling'));
  const ids = d.x.map((_,i) => i).filter(i => Math.max(Math.abs(d.x[i]), Math.abs(d.z[i])) <= 512);
  const [planted, added] = [scene.trees.filter(t => t.id < 100000), scene.trees.filter(t => t.id >= 100000)];
  assert.deepEqual(planted.map(t => t.id), ids);
  assert.deepEqual(scene.trees.slice(0, ids.length), planted);
  for (const t of planted) {
    const x = t.east, z = -t.north;
    assert.equal(x, d.x[t.id]);
    assert.equal(z, d.z[t.id]);
    assert.equal(t.species, [1,0,2,3][s.species[t.id]]);
    assert.ok(t.height_m > 0 && t.crown_radius_m > 0);
    assert.ok(!WORLD.buildings.some(b => insideFootprint(b,x,z)));
    assert.ok((terrain.roadInfo(x,z)?.dist ?? 1) > 0);
    assert.ok(terrain.riverInfo(x,z).d > WORLD.river.halfWidth);
    // 葉の色を持つのは、紅葉する木だけ。
    assert.equal(/^#[0-9a-f]{6}$/.test(t.leaf ?? ''), [0,3].includes(t.species));
  }
  assert.ok(new Set(planted.map(t => t.leaf)).size >= 5);

  // 足した木は、歩けない斜面の木のそばだけ。元の木より低く、道と川には入らない。
  assert.ok(added.length > ids.length && added.length < 2 * ids.length);
  const parents = new Map(planted.map(t => [t.id, t]));
  for (const t of added) {
    const parent = parents.get(t.id % 100000), x = t.east, z = -t.north;
    assert.ok(s.outside[parent.id] && !forestProtected(WORLD, x, z));
    assert.ok(t.height_m < .7 * parent.height_m && t.leaf === parent.leaf && t.species === parent.species);
    assert.ok(Math.hypot(t.east - parent.east, t.north - parent.north) < 1.4 * parent.crown_radius_m);
    near(t.up, terrain.heightAt(x, z));
    assert.ok(terrain.waterAt(x, z) <= 0 && !((terrain.roadInfo(x,z)?.dist ?? 9) < 3));
  }
  // 幹どうしは重ならない。
  const cells = new Map(), cell = (e, n) => Math.floor(e) + ',' + Math.floor(n);
  for (const t of [...scene.trees, ...scene.dressing.understory.filter(p => p.kind === 'sapling')]) cells.set(cell(t.east, t.north), [...cells.get(cell(t.east, t.north)) ?? [], t]);
  for (const t of added) for (const i of [-1,0,1]) for (const j of [-1,0,1]) for (const o of cells.get(cell(t.east + i, t.north + j)) ?? []) {
    assert.ok(o === t || Math.hypot(o.east - t.east, o.north - t.north) >= .6);
  }
});

test('遠い稜線はWeb版と同じ4段の輪で、日は山の端より上に出る', () => {
  const { horizon, sun_azimuth_deg, sun_elevation_deg } = scene.atmosphere;
  const at = WORLD.zones.village_center, eye = terrain.heightAt(at.x, at.z) + 1.6, degrees = 180 / Math.PI;
  assert.deepEqual(horizon.map(r => [r.kind, r.depth, r.heights_deg.length]), [.25,.5,.75,1].map(d => ['ring', d, 240]));
  assert.deepEqual(horizon.map(r => r.away_m), [760,1100,1460,1840]);
  // 奥の段ほど高いか、同じ高さ。手前に隠れきらない。
  const mean = r => r.heights_deg.reduce((a, b) => a + b) / 240;
  assert.ok(mean(horizon[3]) > mean(horizon[0]));
  assert.ok(horizon.every(r => Math.min(...r.heights_deg) > 8 && Math.max(...r.heights_deg) < 24));
  let skyline = 0;
  for (let d = 8; d < 500; d += 2) {
    const x = at.x + d * Math.sin(sun_azimuth_deg / degrees), z = at.z - d * Math.cos(sun_azimuth_deg / degrees);
    if (Math.max(Math.abs(x), Math.abs(z)) < 512) skyline = Math.max(skyline, Math.atan2(terrain.heightAt(x, z) - eye, d) * degrees);
  }
  assert.ok(sun_elevation_deg > skyline + 4 && sun_elevation_deg < skyline + 6);
});

test('木の生える急な斜面は、岩でなく林の地面になる', () => {
  let wooded = 0, bare = 0;
  for (let z = -508; z < 508; z += 8) for (let x = -508; x < 508; x += 8) {
    const slope = terrain.slopeAt(x + .5, z + .5);
    if (slope < 45 || slope > 60 || terrain.forestDensity(x + .5, z + .5) < .55 || terrain.waterAt(x, z) > 0) continue;
    if (data.surface[index(x, z)] === 3) wooded++; else bare++;
  }
  assert.ok(wooded > 20 * bare, `${wooded} / ${bare}`);
});

test('襲撃中の兵と住民、山砦、橋の関所、夕方の画角を引き継ぐ', () => {
  const { road_scout, village_enemies, escort_ambush, villagers, captive } = WORLD.spawns;
  assert.deepEqual(scene.soldiers.map(p => p.id), [...road_scout,...village_enemies,...escort_ambush].map(p => p.id));
  assert.ok(scene.soldiers.every(p => p.pose === 'stand'));
  assert.deepEqual(scene.dressing.people.map(p => p.id), [...villagers,captive].map(p => p.id).filter(id => id !== 'boy'));
  // 里の人は持ち場を離れない。道筋なしで書き出す。
  assert.deepEqual(people.people.map(p => [p.id, p.east, p.north]), scene.dressing.people.map(p => [p.id, p.east, p.north]));
  assert.deepEqual(people.routes, {});
  assert.equal(scene.dressing.crows[0].count, WORLD.life.crows.count);
  // 襲撃中の煙は、炊き場の跡の 1 本と、そこから遠い 2 軒だけ。家の煙は屋根の上から出る。
  const [camp, ...homes] = scene.dressing.hearth_smoke, farms = WORLD.buildings.filter(b => b.kind === 'farmhouse');
  const away = p => Math.hypot(p.east - camp.east, p.north - camp.north);
  assert.equal(homes.length, 2);
  assert.ok(homes.every(p => p.pivot_up_m - p.up > 5));
  assert.equal(farms.filter(b => away({ east: b.x, north: -b.z }) > Math.min(...homes.map(away)) + 1).length, 1);
  decodeSets(sourceOf(scene.sets));
  assert.equal(scene.sets.items.filter(p => p.kind === 'tower').length, 2);
  // 村に立つ襲撃側の旗だけが、染めた布。橋と砦の旗は白のまま。
  const dyed = scene.sets.items.filter(p => p.dye);
  assert.deepEqual(dyed.map(p => p.dye.cloth).sort(), ['#1b2230', '#1b2230', '#7b1f1a', '#7b1f1a', '#7b1f1a', '#7b2a22']);
  assert.ok(dyed.every(p => p.kind === 'banner' && Math.hypot(p.east, p.north) < 45));
  assert.ok(scene.sets.walls.some(p => p.kind === 'stakes'));
  for (const [id,name] of [['overlook','concept'],['walk','overlook']]) {
    const c = scene.cameras.find(p => p.id === id);
    const { pos: [x,y,z], look: [a,b,d], fov } = shotOverride(name,terrain);
    assert.deepEqual([c.east,c.north,c.height,c.fov], [x,-z,y,fov]);
    near(c.pitch, Math.atan2(y-b, Math.hypot(x-a,z-d)) * 180/Math.PI);
    near(c.bearing, (Math.atan2(a-x,z-d) * 180/Math.PI + 360) % 360);
  }
});
