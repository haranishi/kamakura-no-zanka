import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { STOPS } from '../../dist/valley/campaign-story.js';
import { OPENING } from '../../dist/valley/opening-data.js';
import { getMap, makeStage, readStop } from '../Studio/stage.mjs';
import { describeWorld, heightField, groundImages } from '../Studio/heightfield.mjs';
import { exportScene } from '../Studio/export-ue.mjs';

const worlds = process.env.KZ_WORLDS_DIR;
const real = { skip: !worlds && 'KZ_WORLDS_DIR is unset' };
const map = 'kamakura-escape';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const near = (actual, expected, tol = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${actual} vs ${expected} (±${tol})`);

function scratch(t) {
  const parent = fileURLToPath(new URL('../Generated/', import.meta.url));
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, 'stage-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('report missing inputs by name, without absolute paths', async t => {
  const dir = scratch(t);
  await assert.rejects(() => getMap(dir, map), /^Error: meta\.json: ENOENT$/);
  assert.throws(() => readStop({ places: [] }), /浄智寺/);
  await assert.rejects(() => makeStage(dir, 'other'), /Unknown campaign map/);
  await assert.rejects(() => makeStage(dir, 'suwa'), /meta\.json: ENOENT/);
});

test('resolve story references, objectives, banter and ordered lines', () => {
  const source = STOPS[0], story = readStop({ places: [{ name: '浄智寺', x: 1, y: 10 }] });
  assert.equal(story.arrival[0].text, OPENING.lines.op_n1.text);
  assert.equal(story.exit.lines.at(-1).text, OPENING.lines.op_n4.text);
  assert.equal(story.points[1].en[1], 4);
  assert.equal(story.banter.map(b => b.delay).join(), '6,30');
  const groups = s => [s.travel, s.arrival, ...s.points.map(p => p.lines), s.exit.lines, ...s.banter.map(b => b.lines)];
  const expected = groups(source).map(lines => lines.map(l => l.ref ? { ...l, text: OPENING.lines[l.ref].text } : l));
  assert.equal(hash(JSON.stringify(groups(story))), hash(JSON.stringify(expected)));
  for (const [i, point] of [...source.points, source.exit].entries()) {
    const p = [...story.points, story.exit][i];
    assert.equal(p.label, point.label);
    assert.equal(p.after?.join(), point.after?.join());
  }
});

function fixture(values, low = 0, high = 1) {
  const width = Math.sqrt(values.length);
  return { meta: { grid: { width, height: width, cell_m: 2 }, height: { min_m: low, max_m: high } },
    heights: Uint16Array.from(values) };
}

test('asymmetric centres, clamped borders, Catmull-Rom midpoint and saturation', () => {
  const src = fixture([1, 2, 3, 4], 0, 65535);
  const world = describeWorld(src, 9);
  assert.equal(world.landscape.spacing_m, .5);
  assert.equal(world.landscape.origin_m.east, -2);
  const { raw } = heightField(src, 9);
  const at = (row, col) => (raw.readUInt16LE((row * 9 + col) * 2) - 32768) / 128;
  assert.equal(at(0, 0), 3);
  assert.equal(at(0, 8), 1);
  assert.equal(at(8, 0), 4);
  assert.equal(at(8, 8), 2);
  assert.equal(at(2, 6), 1);
  assert.equal(at(4, 4), 2.5);
  // Interior samples of x² at 0,1,2,3. Linear interpolation would give 2.5.
  const parabola = fixture(Array(4).fill([0, 1, 4, 9]).flat(), 0, 65535);
  assert.equal(heightField(parabola, 5).raw.readUInt16LE(2 * 10), 32768 + 128 * 2.25);
  const clipped = heightField(fixture([0, 0, 65535, 65535], -300, 300), 2);
  assert.equal(clipped.clamped, 4);
  assert.equal(clipped.raw.readUInt16LE(0), 65535);
  assert.equal(clipped.raw.readUInt16LE(2), 0);
  assert.throws(() => describeWorld(src, 1), /size/);
});

function unpack(bytes, size, rgb = false) {
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16), size);
  assert.equal(bytes.readUInt32BE(20), size);
  assert.equal(bytes[24], 8);
  assert.equal(bytes[25], rgb ? 2 : 0);
  const chunks = [];
  for (let i = 8; i < bytes.length;) {
    const end = i + 8 + bytes.readUInt32BE(i);
    let crc = 0xffffffff;
    for (const byte of bytes.subarray(i + 4, end)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    assert.equal(bytes.readUInt32BE(end), ~crc >>> 0);
    if (bytes.toString('ascii', i + 4, i + 8) === 'IDAT') chunks.push(bytes.subarray(i + 8, end));
    i = end + 4;
  }
  const pixels = inflateSync(Buffer.concat(chunks));
  const stride = size * (rgb ? 3 : 1) + 1;
  assert.equal(pixels.length, stride * size);
  for (let i = 0; i < size; i++) assert.equal(pixels[i * stride], 0);
  return (row, col, channel = 0) => pixels[row * stride + 1 + col * (rgb ? 3 : 1) + channel];
}

test('mask transition spans 2 m, RGB and masks share south-west origin', () => {
  const data = { ...fixture([0, 0, 0, 0]), surface: Uint8Array.of(7, 2, 4, 3),
    ground: Uint8Array.of(1,2,3, 4,5,6, 7,8,9, 10,11,12) };
  const files = new Map(groundImages(data, 9));
  const soil = unpack(files.get('mask_soil.png'), 9);
  assert.equal(soil(0, 0), 255);
  assert.equal(soil(2, 2), 255);
  assert.equal(soil(2, 4), 128);
  assert.equal(soil(2, 6), 0);
  assert.equal(unpack(files.get('mask_riverbed.png'), 9)(0, 8), 255);
  const rgb = unpack(files.get('ground_color.png'), 1024, true);
  assert.equal(rgb(0, 0), 7);
  assert.equal(rgb(0, 1023, 2), 3);
  assert.equal(rgb(1023, 0, 1), 11);
});

test('river banks soak the land side of the ground masks, and only there', () => {
  const data = { ...fixture(Array(400).fill(0)), surface: new Uint8Array(400).fill(2), ground: new Uint8Array(1200) };
  // Runs north along east = 0. The water lies to the east, so the land is on the left.
  const bank = { side: 'left', xyz_m: [[0, -10, 0], [0, 10, 0]] };
  const files = new Map(groundImages(data, 81, [bank]));
  const wet = unpack(files.get('mask_wet.png'), 81), grass = unpack(files.get('mask_grass.png'), 81);
  const at = (mask, east, north) => mask(40 + 2 * east, 40 + 2 * north);
  for (const north of [-8, 0, 8]) {
    assert.equal(at(wet, -.5, north), 255);
    assert.equal(at(wet, -3, north), 0);
    assert.ok(at(wet, .5, north) > 0 && at(wet, .5, north) < 255);
    assert.equal(at(wet, 1, north), 0);
    for (const east of [-3, -1.5, 0, .5, 3]) assert.equal(at(wet, east, north) + at(grass, east, north), 255);
  }
  assert.equal(at(wet, -.5, 14), 0);
  const plain = new Map(groundImages(data, 81));
  assert.equal(unpack(plain.get('mask_wet.png'), 81)(39, 40), 0);
});

test('grass and forest under a bridge deck become soil, and nothing else moves', () => {
  // 西半分は草、東半分は林、南端だけ水ぎわ。
  const surface = Uint8Array.from({ length: 400 }, (_, i) => i >= 380 ? 1 : i % 20 < 10 ? 2 : 3);
  const data = { ...fixture(Array(400).fill(0)), surface, ground: new Uint8Array(1200) };
  const deck = { width_m: 4, deck_m: [[-6, -6, 0], [0, 0, 0], [6, 6, 0]] };
  const read = (...args) => new Map([...groundImages(data, 81, ...args)].filter(([name]) => name.startsWith('mask_'))
    .map(([name, image]) => [name.slice(5, -4), unpack(image, 81)]));
  const before = read(), after = read([], [deck]);
  let cleared = 0;
  for (let row = 0; row < 81; row++) for (let col = 0; col < 81; col++) {
    const e = (row - 40) / 2, n = (col - 40) / 2;
    const along = Math.max(0, Math.abs(e + n) / Math.SQRT2 - 6 * Math.SQRT2), across = Math.max(0, Math.abs(e - n) / Math.SQRT2 - 2);
    const plants = before.get('grass')(row, col) + before.get('forest')(row, col);
    const under = Math.hypot(along, across) <= 1.1;
    assert.equal(after.get('grass')(row, col) + after.get('forest')(row, col), under ? 0 : plants, `${e},${n}`);
    assert.equal(after.get('soil')(row, col), under ? Math.min(255, plants) : 0);
    for (const name of ['sand', 'wet', 'rock', 'gravel', 'riverbed']) assert.equal(after.get(name)(row, col), before.get(name)(row, col));
    cleared += under;
  }
  assert.ok(cleared > 250);
});

test('rectangular source keeps its north and east extents for RGB, masks and height', () => {
  for (const [width, height] of [[3, 5], [5, 3]]) {
    const values = Array.from({ length: width * height }, (_, i) => i);
    const data = fixture(values, 0, 65535);
    data.meta.grid = { width, height, cell_m: 2 };
    data.surface = Uint8Array.from(values, i => i % 8);
    data.ground = Uint8Array.from(values.flatMap(i => [i, 80, 100 + i]));
    const { landscape, bounds_m } = describeWorld(data, 3);
    assert.deepEqual(bounds_m, { east: width, west: -width, north: height, south: -height });
    assert.equal(landscape.spacing_east_m, width);
    assert.equal(landscape.spacing_north_m, height);
    assert.ok(!('spacing_m' in landscape));
    const { raw } = heightField(data, 3);
    const files = new Map(groundImages(data, 3));
    const rgb = unpack(files.get('ground_color.png'), 1024, true);
    for (const r of [0, 1, 2]) for (const c of [0, 1, 2]) {
      const i = (height - 1) * (1 - c/2) * width + r/2 * (width - 1);
      assert.equal(raw.readUInt16LE(2 * (r * 3 + c)), 32768 + 128*i);
      assert.equal(rgb(Math.round(r * 511.5), Math.round(c * 511.5), 2), 100 + i);
      assert.equal(unpack([...files.values()][i % 8], 3)(r, c), 255);
    }
  }
});

test('height origin uses measured extrema, including negative terrain and the 250 m boundary', () => {
  for (const [low, high, expected] of [[210, 291, 251], [-304, -200, -252], [-250, 250, 0]]) {
    const data = fixture([0, 65535, 0, 65535], low, high);
    const { up } = describeWorld(data, 2).landscape.origin_m;
    assert.equal(up, expected);
    const { raw, clamped } = heightField(data, 2);
    assert.equal(clamped, 0);
    assert.equal(up + (raw.readUInt16LE(0) - 32768) / 128, low);
    assert.equal(up + (raw.readUInt16LE(6) - 32768) / 128, high);
  }
});

test('height origin ignores an encoded range wider than the terrain', () => {
  // 符号化の幅は ±250 m を越えるが、実際の高さは収まっている。幅の端を見ると基準がずれる。
  const data = fixture([30000, 36000, 31000, 35000], -400, 400);
  assert.equal(describeWorld(data, 2).landscape.origin_m.up, 0);
  const { raw, clamped } = heightField(data, 2);
  assert.equal(clamped, 0);
  const low = -400 + 800 * 30000 / 65535;
  assert.ok(Math.abs((Math.min(...[0, 2, 4, 6].map(i => raw.readUInt16LE(i))) - 32768) / 128 - low) < .01);
});

test('reconstruct filled town, source trees, facility axes, sites and centreline', real, async () => {
  const s = await makeStage(worlds);
  const { data, ground, files } = await getMap(worlds);
  assert.equal(s.schema, 'zanka-scene/1');
  assert.equal(JSON.parse(files.get('houses.json')).count, 42);
  assert.equal(s.houses.length, 169);
  assert.equal(s.trees.length, 12922);
  assert.equal(s.fires.length, 4);
  assert.equal(s.facilities.length, 15);
  assert.equal(s.roads.length, 21);
  assert.equal(s.rivers[0].xy_m.length, 193);
  assert.equal(s.lights.houses.length, 123);
  assert.equal(s.cameras.length, 4);
  assert.equal(s.cameras[0].bearing, 156);
  near(s.cameras[1].height, 51.6);
  near(s.facilities.find(n => n.facility === 'jochiji' && n.part === 'hall').bearing, 53.5, .01);
  for (const i of [0, 300, 12921]) {
    const tree = s.trees[i], field = j => files.get('veg_f32.bin').readFloatLE(i * 64 + j * 4);
    near(tree.east, field(0)); near(tree.north, -field(1)); near(tree.up, field(2));
    near(Math.sin(tree.bearing * Math.PI / 180), -Math.sin(field(3)));
    near(tree.thin_rank, field(12));
  }
  for (const i of [0, 42, 168]) {
    const m = data.houses.instances[i].matrix, h = s.houses[i];
    near(h.east, m[12]); near(h.north, -m[14]);
    near(Math.sin(h.bearing * Math.PI / 180) * h.scale.east, m[2]);
    assert.ok(h.house_type && h.roof && h.wall && Number.isFinite(h.up));
  }
  const { sites, route } = s;
  assert.equal(sites.slice(1).map(p => [p.east, p.north].join()).join('|'), '-96,144|-92,1|-113,163');
  assert.ok(route.length > 120 && route.length < 512);
  for (const site of sites) {
    const [e,n,h] = route[site.route_index];
    near(e, site.east); near(n, site.north); near(h, site.up);
    assert.ok(site.radius_m > 0);
  }
  const trail = data.roads['valley-trail'];
  assert.equal(trail.width_m, 2);
  assert.ok(route.some(p => p[3] === trail.width_m));
  for (const [i, [e,n,h,w]] of route.entries()) {
    assert.ok([e,n,h,w].every(Number.isFinite) && w >= trail.width_m);
    assert.ok(ground.walkable(e, -n), 'terrain ' + i);
    if (!i) continue;
    const [x,y,z] = route[i - 1], dist = Math.hypot(x-e, y-n);
    assert.ok(dist > .1 && dist <= 1.6, 'route step ' + i);
    assert.ok(Math.abs(z-h)/dist < .68, 'grade ' + i);
  }
});

test('all eight map stops retain 31 walkable objectives and exits', real, async () => {
  const maps = STOPS.filter(s => s.map);
  assert.equal(maps.length, 8);
  let count = 0;
  for (const s of maps) {
    const { data, ground } = await getMap(worlds, s.map);
    for (const p of [...s.points, s.exit].filter(Boolean)) {
      const place = data.meta.places.find(q => q.name === p.place);
      const [e, n] = p.en ?? [place.x, place.y], [de, dn] = p.offset ?? [0, 0];
      assert.ok(ground.walkable(e + de, -n - dn), s.map + ' ' + p.label);
      count++;
    }
  }
  assert.equal(count, 31);
});

test('CLI accepts a custom size and reports a missing optional Web layer', real, async t => {
  const dir = scratch(t);
  const cli = fileURLToPath(new URL('../Studio/export-ue.mjs', import.meta.url));
  const run = (root, out) => spawnSync(process.execPath,
    [cli, '--worlds', root, '--map', map, '--out', out, '--size', '65'], { encoding: 'utf8' });
  const out = join(dir, 'small');
  const ok = run(worlds, out);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /65x65 clamped=0/);
  assert.equal(readFileSync(join(out, 'height_r16.raw')).length, 65 * 65 * 2);
  unpack(readFileSync(join(out, 'mask_grass.png')), 65);
  const { files } = await getMap(worlds);
  mkdirSync(join(dir, map));
  for (const [name, bytes] of files) {
    if (name !== 'ground_rgb.bin') writeFileSync(join(dir, map, name), bytes);
  }
  const fail = run(dir, join(dir, 'incomplete'));
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /ground_rgb\.bin: ENOENT/);
  assert.ok(!fail.stderr.includes(dir));
  assert.ok(!readdirSync(dir).includes('incomplete'));
});

test('two complete exports match on disk including manifest, orientation and Web heights', real, async t => {
  const dir = scratch(t);
  const a = join(dir, 'a'), b = join(dir, 'b');
  await exportScene({ worlds, map, out: a });
  await exportScene({ worlds, map, out: b, size: 2017 });
  const read = name => readFileSync(join(a, name));
  const scene = JSON.parse(read('scene.json')), manifest = JSON.parse(read('manifest.json'));
  const { files, data, ground } = await getMap(worlds);
  assert.equal(manifest.schema, scene.schema);
  assert.equal(Object.keys(manifest.inputs).length, files.size + 2);
  for (const [name, bytes] of files) assert.equal(manifest.inputs[name], hash(bytes), name);
  for (const name of ['campaign-story.js', 'opening-data.js']) {
    assert.equal(manifest.inputs[name], hash(readFileSync(new URL('../../dist/valley/' + name, import.meta.url))));
  }
  const names = readdirSync(a).sort();
  assert.equal(names.length, 14);
  assert.equal(names.join(), readdirSync(b).sort().join());
  for (const name of names) {
    const bytes = read(name), digest = hash(bytes);
    assert.equal(bytes.includes('/Users/'), false, name);
    assert.equal(digest, hash(readFileSync(join(b, name))), name);
    if (name === 'manifest.json') continue;
    assert.equal(manifest.outputs[name].bytes, bytes.length);
    assert.equal(manifest.outputs[name].sha256, digest);
  }
  const { height, grid, bounds_m, landscape: l } = scene.world;
  assert.equal(grid.width, 440); assert.equal(grid.height, 440); assert.equal(grid.cell_m, 2);
  near(height.min_m, -12, .01); near(height.max_m, 131.98, .01);
  assert.equal(bounds_m.west, -440); assert.equal(bounds_m.south, -440);
  assert.equal(bounds_m.east, 440); assert.equal(bounds_m.north, 440);
  assert.equal(l.size, 2017); assert.equal(l.clamped, 0);
  near(l.spacing_m, 880 / 2016);
  const raw = read('height_r16.raw');
  assert.equal(raw.length, 2 * l.size ** 2);
  const value = (r,c) => (raw.readUInt16LE(2 * (r * l.size + c)) - 32768) / 128;
  for (const { east, north } of scene.sites) {
    const r = Math.round((east - l.origin_m.east) / l.spacing_m);
    const c = Math.round((north - l.origin_m.north) / l.spacing_m);
    near(value(r,c), ground.heightAt(east, -north), .3);
  }
  const preview = unpack(read('height_preview.png'), l.size);
  for (const r of [0, 2016]) for (const c of [0, 2016]) {
    const i = (c === 0 ? 439 : 0) * 440 + (r === 0 ? 0 : 439);
    near(value(r,c), -16 + data.heights[i] * 216 / 65535, 1/256);
    near(preview(r,c), data.heights[i] * 255 / 65535, .51);
  }
  for (const { mask, code } of scene.surface_classes) {
    const sample = unpack(read(mask), l.size);
    const i = data.surface.indexOf(code);
    assert.ok(i >= 0);
    const r = Math.round((i % 440 + .5) * 2016 / 440);
    const c = Math.round((439.5 - Math.floor(i / 440)) * 2016 / 440);
    assert.ok(sample(r,c) >= 200, mask);
  }
  assert.equal(hash(JSON.stringify(scene.story)), hash(JSON.stringify(readStop(data.meta))));
});
