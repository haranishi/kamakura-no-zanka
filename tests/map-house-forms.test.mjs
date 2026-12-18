// W2c-34: code-made house forms (blueprint houses.forms), irimoya roofs, thatch thickness and the straw pattern
// (meta.house_look.thatch / .straw). The forms are read back through the game's own houseFrame; worlds without the new keys
// are compared with fingerprints recorded on main before any of this changed (tests/fixtures/house-forms-main-prints.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseGlb, readAccessor } from '../tools/lib/glb.mjs';
import { allHouseForms, buildHouseForms, formVariant } from '../tools/lib/map-house-forms.mjs';
import { loadMapHouseKit } from '../tools/lib/map-kits.mjs';
import { validateBlueprint } from '../tools/lib/map-validate.mjs';
import { mapWorld } from '../tools/make-map-world.mjs';
import { houseFrame, buildHouse, houseTriangleLimit, houseVolumes, HOUSE2 } from '../dist/valley/kamakura-house-build.js';
import { HOUSE_LOOK, validateHouseLook, houseLookOf, houseStrawShade, houseStrawHash } from '../dist/valley/kamakura-house-look.js';
import { loadKamakura, validateMeta } from '../dist/valley/kamakura-data.js';
import { createKamakuraTerrain } from '../dist/valley/kamakura-terrain.js';
import { overlookPose } from '../dist/valley/kamakura-fly.js';
import { mapFetcher } from '../tools/lib/map-checks.mjs';
import * as prints from './helpers/house-fingerprint.mjs';
import { fixture } from './helpers/kamakura-fixture.mjs';
import { THREE, loadHouseMaterials, loadHouseView } from './helpers/kamakura-house-view.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MAIN = JSON.parse(await fs.readFile(new URL('./fixtures/house-forms-main-prints.json', import.meta.url), 'utf8'));

// The table of the requirement, written out again here so that a change in the module cannot also change what it is held to.
const TABLE = {
  koya: [8.4, 5.6, 2.1, 1.0, 52, 'thatch', 'plaster', 'irimoya'], koya_b: [10.8, 6.6, 2.3, 1.1, 50, 'thatch', 'plaster', 'irimoya'],
  koya_c: [7.2, 5.0, 2.2, 0.9, 48, 'thatch', 'plaster', 'gable'], koya_d: [5.6, 4.6, 1.9, 0.9, 50, 'thatch', 'plaster', 'irimoya'],
  machiya: [6.4, 8.0, 3.0, 0.8, 24, 'planks', 'siding', 'gable'], machiya_b: [7.2, 9.0, 3.2, 0.8, 26, 'planks', 'siding', 'gable'],
  machiya_c: [5.6, 8.4, 2.9, 0.7, 22, 'planks', 'siding', 'gable'], machiya_d: [6.8, 7.6, 2.6, 0.9, 46, 'thatch', 'siding', 'hip'],
  kura: [5.4, 4.4, 3.6, 0.6, 26, 'planks', 'plaster', 'gable'], kura_b: [6.6, 5.4, 4.2, 0.6, 28, 'planks', 'plaster', 'gable'],
  banya: [7.2, 4.0, 2.4, 0.8, 24, 'reed', 'brown_planks', 'gable'], banya_b: [8.4, 4.8, 2.6, 0.8, 30, 'reed', 'brown_planks', 'hip'],
  yashiki: [15.0, 10.8, 3.2, 1.2, 30, 'planks', 'siding', 'irimoya'], yashiki_b: [16.2, 12.0, 3.4, 1.2, 30, 'planks', 'siding', 'irimoya'],
};
const VARIANT_TYPES = ['koya', 'koya_b', 'koya_c', 'koya_d', 'machiya', 'machiya_b', 'machiya_c', 'machiya_d'];
const PORCH_TYPES = ['machiya', 'machiya_b', 'machiya_c'];
const FAMILY = { koya: 'small', machiya: 'town', kura: 'store', banya: 'shed', yashiki: 'mansion' };
// Node names keep the keywords houseFamily() reads.
const NODE = { koya: 'cottage_koya', koya_b: 'cottage_koya_b', koya_c: 'cottage_koya_c', koya_d: 'cottage_koya_d', machiya: 'machiya',
  machiya_b: 'machiya_b', machiya_c: 'machiya_c', machiya_d: 'machiya_d', kura: 'kura', kura_b: 'kura_b', banya: 'boathouse_banya',
  banya_b: 'boathouse_banya_b', yashiki: 'mansion_yashiki', yashiki_b: 'mansion_yashiki_b' };
function expected(type, variant) {
  const [w, d, eave, overhang, pitch, roof, wall, form] = TABLE[type], b = variant === 'b';
  // Variant b: 10% larger, 3 degrees flatter; a thatch roof never below 45 degrees (the thatch rule below).
  const p = b ? pitch - 3 : pitch;
  return { w: b ? w * 1.1 : w, d: b ? d * 1.1 : d, eave, overhang, pitch: roof === 'thatch' ? Math.max(45, p) : p, roof, wall, form };
}
const deg = Math.PI / 180;

function kitSurfaces(glb, node) {
  const doc = parseGlb(glb), n = doc.json.nodes.find(x => x.name === node);
  return doc.json.meshes[n.mesh].primitives.map(p => ({ positions: readAccessor(doc, p.attributes.POSITION).array }));
}
const FORMS = allHouseForms();
const readBack = (kind, glb = FORMS.houseGlb) => {
  const surfaces = kitSurfaces(glb, kind.node), positions = surfaces.flatMap(s => Array.from(s.positions));
  return { surfaces, positions, frame: houseFrame(kind, positions, 1, surfaces) };
};
// A type built with the roof a map's houses.roofs gives it: four houses on one spot of the wanted variant (variants need four).
const SPOT = Object.fromEntries(['a', 'b'].map(v => [v, [Array.from({ length: 200 }, (_, i) => i).find(x => formVariant(x, 0) === v), 0]]));
function roofed(type, variant, roof) {
  const kit = buildHouseForms(Array.from({ length: 4 }, () => [type, ...SPOT[variant], 0]), { [type]: roof });
  assert.equal(kit.kinds.length, 1, `${type}_${variant} ${roof}`);
  const kind = { ...kit.kinds[0], variant };
  return { kind, ...readBack(kind, kit.houseGlb) };
}
// Closed: after welding, every edge of the primitive belongs to exactly two of its triangles.
function closed(positions) {
  const key = i => [0, 1, 2].map(k => positions[i * 3 + k].toFixed(5)).join(','), edges = new Map();
  for (let t = 0; t < positions.length / 9; t++) for (let e = 0; e < 3; e++) {
    const a = key(t * 3 + e), b = key(t * 3 + (e + 1) % 3), k = a < b ? a + '|' + b : b + '|' + a;
    edges.set(k, (edges.get(k) ?? 0) + 1);
  }
  return [...edges.values()].every(n => n === 2);
}

test('forms: every type and variant reads back through houseFrame as the table says', () => {
  const seen = new Set();
  for (const kind of FORMS.kinds) {
    const type = kind.house_type, variant = kind.variant, e = expected(type, variant), name = `${type}_${variant}`;
    seen.add(name);
    assert.equal(kind.node, `map_form_${NODE[type]}_${variant}`, name);
    assert.deepEqual([kind.wall.key, kind.roof.key, kind.roof.form], [e.wall, e.roof, e.form], name);
    const { surfaces, positions, frame: f } = readBack(kind);
    assert.equal(f.family, FAMILY[type.split('_')[0]], name);
    assert.equal(f.roofForm, e.form, name);
    assert.equal(f.front, '+z', name);
    // Eave edge, ridge height and pitch from rise over the half depth across the ridge plus the overhang.
    const run = (f.v1 - f.v0) / 2 + f.overhang;
    assert(Math.abs(f.eave - e.eave) < 1e-4, `${name}: eave ${f.eave}`);
    assert(Math.abs(Math.atan((f.top - f.eave) / run) / deg - e.pitch) < 0.01, `${name}: pitch`);
    assert(Math.abs(f.top - (e.eave + Math.tan(e.pitch * deg) * run)) < 1e-3, `${name}: ridge ${f.top}`);
    assert(f.overhang >= e.overhang - 1e-4, `${name}: overhang ${f.overhang}`);
    // Footprint: the walls are W x D (ridge along the depth only for machiya_c and the deep machiya_d hip).
    assert(Math.abs(f.width - e.w) < 1e-4 && Math.abs(f.depth - e.d) < 1e-4, `${name}: walls ${f.width} x ${f.depth}`);
    assert.equal(f.alongX, !(type === 'machiya_c' || type === 'machiya_d'), `${name}: ridge direction`);
    assert(Math.abs(f.body.min[1] + 1.5) < 1e-6, `${name}: buried skirt`);
    // Hip, gable, irimoya.
    const long = Math.max(e.w, e.d), short = Math.min(e.w, e.d), half = (f.ridgeHi - f.ridgeLo) / 2;
    assert.equal(f.hipped, e.form !== 'gable', `${name}: hipped`);
    if (e.form === 'hip') assert(Math.abs(half - (long - short) / 2) < 1e-4, `${name}: hip ridge half-length ${half}`);
    if (e.form === 'irimoya') {
      const outer = e.w / 2 + e.overhang, R = Math.max((type.startsWith('yashiki') ? 0.55 : 0.62) * outer, (e.w - e.d) / 2 + 0.6);
      assert(Math.abs(f.ridgeHi - R) < 1e-4 && Math.abs(f.ridgeLo + R) < 1e-4, `${name}: gable lines at +-R`);
      // Vertical triangular gables stand at x = +-R between the hip part (top at Eh) and the gable part (ridge).
      const eh = e.eave + Math.tan(e.pitch * deg) * (outer - R), roofPositions = surfaces[1].positions;
      for (const side of [-1, 1]) {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < roofPositions.length; i += 9) {
          const xs = [0, 3, 6].map(k => roofPositions[i + k]);
          if (xs.every(x => Math.abs(x - side * R) < 1e-4)) for (const k of [1, 4, 7]) { lo = Math.min(lo, roofPositions[i + k]); hi = Math.max(hi, roofPositions[i + k]); }
        }
        assert(Math.abs(hi - f.top) < 1e-3 && lo <= eh + 1e-3 && lo > eh - 1, `${name}: gable at ${side * R} spans ${lo}..${hi}`);
      }
    }
    // Porch: only the three town houses, a sloped plank slab outside the front wall.
    if (PORCH_TYPES.includes(type)) {
      assert.equal(f.porches.length, 1, `${name}: porch`);
      const p = f.porches[0];
      assert.equal(p.face, '+z');
      assert(Math.abs(p.width - (e.w - 0.6)) < 1e-4 && Math.abs(p.projection - 1.5) < 1e-4, `${name}: porch size`);
      assert(Math.abs(p.top - (2.3 + 1.5 * Math.tan(16 * deg))) < 1e-4 && Math.abs(p.eave - 2.2) < 1e-4, `${name}: porch slope`);
    } else assert.equal(f.porches?.length ?? 0, 0, `${name}: no porch`);
    // The requirement's thatch rule.
    if (e.roof === 'thatch') {
      assert(f.top - f.eave >= 1.2 * f.eave, `${name}: thatch rise ${f.top - f.eave} for eave ${f.eave}`);
      assert(e.pitch >= 45, `${name}: thatch pitch`);
    }
    // Wall body, main roof (and porch) are each one closed welded component; the game finds one volume.
    assert.equal(surfaces.length, PORCH_TYPES.includes(type) ? 3 : 2, name);
    for (const s of surfaces) assert(closed(s.positions), `${name}: open part`);
    assert.equal(houseVolumes(surfaces).volumes.length, 1, `${name}: volumes`);
    assert.equal(kind.triangles, positions.length / 9);
  }
  const want = Object.keys(TABLE).flatMap(t => (VARIANT_TYPES.includes(t) ? [`${t}_a`, `${t}_b`] : [`${t}_a`]));
  assert.deepEqual([...seen].sort(), want.sort());
});

test('forms: variants come from the design position, never from list order, and only for four or more houses', () => {
  const list = [];
  for (let i = 0; i < 9; i++) list.push(['koya', 10 + i * 13.7, 40 + (i % 3) * 21.3, i * 40]);
  for (let i = 0; i < 4; i++) list.push(['machiya_c', -50 + i * 9.1, 12.5 * i, 90]);
  list.push(['kura', 3, 4, 0], ['kura', 30, 4, 0], ['kura', 60, 4, 0], ['yashiki', 0, -40, 180], ['koya_d', 5, 5, 0], ['koya_d', 25, 5, 0]);
  const a = buildHouseForms(list);
  const order = list.map((_, i) => i).sort((i, j) => ((i * 7919) % 23) - ((j * 7919) % 23));
  const b = buildHouseForms(order.map(i => list[i]));
  assert.deepEqual(Buffer.from(a.houseGlb), Buffer.from(b.houseGlb), 'kit bytes depend on the list order');
  assert.deepEqual(a.kinds, b.kinds);
  order.forEach((i, at) => assert.equal(b.kinds[b.placementKinds[at]].node, a.kinds[a.placementKinds[i]].node, `house ${i}`));
  const nodes = type => new Set(list.map((h, i) => (h[0] === type ? a.kinds[a.placementKinds[i]].node : null)).filter(Boolean));
  assert.deepEqual([...nodes('koya_d')], ['map_form_cottage_koya_d_a'], 'fewer than four houses: variant a only');
  assert.deepEqual([...nodes('kura')], ['map_form_kura_a']);
  for (const [i, h] of list.entries()) if (h[0] === 'koya' || h[0] === 'machiya_c') assert(a.kinds[a.placementKinds[i]].node.endsWith('_' + formVariant(h[1], h[2])));
  // The own hash splits positions about evenly.
  let bs = 0;
  for (let x = 0; x < 40; x++) for (let y = 0; y < 40; y++) bs += formVariant(x * 3.7 - 60, y * 2.9 + 11) === 'b';
  assert(bs > 1600 * 0.4 && bs < 1600 * 0.6, `variant b share ${bs / 1600}`);
});

test('forms: loadMapHouseKit uses the forms with or without --kits, and builds each with the roof houses.roofs gives it', async () => {
  const houses = [['koya', 0, 0, 0], ['banya', 20, 0, 0], ['machiya', 40, 0, 0]];
  const plain = await loadMapHouseKit(undefined, houses.map(h => h[0]), { banya: 'thatch' }, { forms: true, houses });
  const kits = await loadMapHouseKit('/nonexistent-kit-folder', houses.map(h => h[0]), { banya: 'thatch' }, { forms: true, houses });
  assert.deepEqual(Buffer.from(plain.houseGlb), Buffer.from(kits.houseGlb));
  assert.deepEqual(plain.kinds.map(k => [k.node, k.roof]), [
    ['map_form_machiya_a', { key: 'planks', form: 'gable' }], ['map_form_cottage_koya_a', { key: 'thatch', form: 'irimoya' }],
    ['map_form_boathouse_banya_a', { key: 'thatch', form: 'gable' }]]);
  const doc = parseGlb(plain.houseGlb);
  assert.deepEqual(doc.json.nodes.map(n => n.name), plain.kinds.map(k => k.node));
});

test('forms: houses.roofs sets the roof a form is built with, and the pitch follows that roof (requirement 27.2)', () => {
  for (const type of Object.keys(TABLE)) for (const variant of VARIANT_TYPES.includes(type) ? ['a', 'b'] : ['a']) {
    for (const roof of ['thatch', 'planks', 'reed']) {
      const { kind, frame: f } = roofed(type, variant, roof), e = expected(type, variant), name = `${type}_${variant} ${roof}`;
      assert.equal(kind.node, `map_form_${NODE[type]}_${variant}`, name);
      assert.deepEqual([kind.wall.key, kind.roof.key, kind.roof.form], [e.wall, roof, e.form], name);
      // Walls and eave height stay the table's; the rise changes, and a thatch eave reaches 0.9 m.
      assert(Math.abs(f.eave - e.eave) < 1e-4 && Math.abs(f.width - e.w) < 1e-4 && Math.abs(f.depth - e.d) < 1e-4, `${name}: walls`);
      const pitch = Math.atan((f.top - f.eave) / ((f.v1 - f.v0) / 2 + f.overhang)) / deg;
      if (roof === 'thatch') assert(pitch >= 45 - 0.01 && f.top - f.eave >= 1.2 * f.eave - 1e-4, `${name}: thatch ${pitch}° rise ${f.top - f.eave}`);
      if (roof === 'thatch') assert(f.overhang >= 0.9 - 1e-4, `${name}: thatch eave ${f.overhang} m`);
      if (roof === 'planks') assert(pitch <= 30 + 0.01, `${name}: planks ${pitch}°`);
      // Its own roof keeps the table (thatch variants held at 45°); reed keeps the table's pitch, 3° flatter for variant b.
      const keep = roof === e.roof ? e.pitch : roof === 'reed' ? TABLE[type][4] - (variant === 'b' ? 3 : 0) : null;
      if (keep !== null) assert(Math.abs(pitch - keep) < 0.01, `${name}: keeps ${keep}° (${pitch}°)`);
    }
  }
  // The steepening is the least that meets the rule: a storehouse (eave 3.6 m) turned to thatch needs 55° to rise 1.2 eaves.
  const store = roofed('kura', 'a', 'thatch').frame;
  assert(Math.abs(Math.atan((store.top - store.eave) / ((store.v1 - store.v0) / 2 + store.overhang)) / deg - 55) < 0.01);
  assert.throws(() => buildHouseForms([['koya', 0, 0, 0]], { koya: 'bark' }), /thatch, reed or planks/);
});

test('forms: a forms blueprint builds, and houses.json names each house\'s form', async () => {
  const bp = prints.smallBlueprint();
  bp.houses.forms = true;
  const out = await mapWorld(bp), json = JSON.parse(out.files.get('houses.json'));
  for (const k of json.kinds) {
    assert.match(k.node, /^map_form_/);
    assert(['hip', 'gable', 'irimoya'].includes(k.roof.form), k.node);
    assert.deepEqual(Object.keys(k.roof).sort(), ['form', 'key']);
  }
  const f32 = out.files.get('houses_f32.bin'), data = new Float32Array(f32.buffer, f32.byteOffset, f32.byteLength / 4);
  const kit = buildHouseForms(bp.houses.list);
  bp.houses.list.forEach((h, i) => assert.equal(json.kinds.find(k => k.index === data[i * 17]).node, kit.kinds[kit.placementKinds[i]].node, `house ${i}`));
});

test('validation: houses.forms, meta.house_look.thatch and meta.house_look.straw', async () => {
  const bp = () => { const b = prints.smallBlueprint(); b.meta = { house_look: { roofs: true, vary: 1.6 } }; return b; };
  const meta = fixture({ width: 2, height: 2 }).meta;
  for (const forms of [true, false]) { const b = bp(); b.houses.forms = forms; validateBlueprint(b); }
  for (const bad of ['yes', 1, null, {}]) { const b = bp(); b.houses.forms = bad; assert.throws(() => validateBlueprint(b), /houses\.forms: expected boolean/); }
  for (const look of [{ thatch: 0.3 }, { thatch: 1.2 }, { thatch: 0.85, straw: 0 }, { straw: 1 }, { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8 }]) {
    assert.equal(validateHouseLook(look), look);
    assert.deepEqual(validateMeta({ ...meta, house_look: look }).house_look, look);
    const b = bp(); b.meta.house_look = look; validateBlueprint(b);
  }
  for (const [look, key] of [[{ thatch: 0.29 }, 'thatch'], [{ thatch: 1.21 }, 'thatch'], [{ thatch: '0.8' }, 'thatch'], [{ thatch: NaN }, 'thatch'],
    [{ thatch: null }, 'thatch'], [{ straw: -0.01 }, 'straw'], [{ straw: 1.01 }, 'straw'], [{ straw: true }, 'straw'], [{ straw: Infinity }, 'straw']]) {
    const message = new RegExp(`^Invalid meta\\.house_look\\.${key}$`);
    assert.throws(() => validateHouseLook(look), e => e instanceof RangeError && message.test(e.message));
    assert.throws(() => validateMeta({ ...meta, house_look: look }), e => e instanceof RangeError && message.test(e.message));
  }
  // The map build hands meta to the game's validateMeta (tools/lib/map-output.mjs).
  const b = bp(); b.meta.house_look = { roofs: true, straw: 2 };
  await assert.rejects(() => mapWorld(b), /meta\.house_look: rejected by the game \(Invalid meta\.house_look\.straw\)/);
  // Present keys reach the view; absent keys stay absent (houseLookOf keeps main's shape for main's worlds).
  assert.deepEqual(houseLookOf({ house_look: { roofs: true, vary: 1.6 } }), { roofs: true, vary: 1.6 });
  assert.deepEqual(houseLookOf({ house_look: { thatch: 0.85, straw: 0.8 } }), { roofs: true, vary: 1, thatch: 0.85, straw: 0.8 });
  assert.equal(houseLookOf({ house_look: { thatch: 0.85, straw: 0.8 } }, '?houselook=0'), null);
});

test('main fingerprints: without houses.forms, thatch and straw the kit, houses.json, house shaders and geometry are main\'s', async () => {
  for (const id of prints.SHIPPED_MAPS) {
    if (prints.REPLACED_MAPS.includes(id)) continue; // W2c-35 laid these rows out again; the other maps and the small blueprint still hold
    assert.deepEqual(await prints.worldHousePrints(await prints.shippedBlueprint(id)), MAIN.maps[id], id);
  }
  assert.deepEqual(await prints.smallWorldPrints(), MAIN.small);
  assert.deepEqual(await prints.substituteKitPrints(), MAIN.substitutes);
  assert.deepEqual(await prints.privateKitPrint(), MAIN.private);
  assert.deepEqual(await prints.buildPrints(), MAIN.build);
  assert.deepEqual(await prints.materialPrints(), MAIN.materials);
  assert.deepEqual(await prints.viewPrints(), MAIN.view);
});

test('shipped maps: forms on, the map look, and every moved house listed with its place on main', async () => {
  for (const id of prints.SHIPPED_MAPS) {
    const shipped = (await import(new URL(`../tools/worlds/${id}.mjs`, import.meta.url).href)).MAP, main = await prints.shippedBlueprint(id);
    assert.equal(shipped.houses.forms, true, id);
    // kotesashi (W2c-42): its hut roof read as blotchy patches from the overlook, so it alone takes more thatch and less straw.
    const expectedLook = id === 'kotesashi' ? { roofs: true, vary: 1.6, thatch: 1.2, straw: 0.3 } : { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8 };
    if (id === 'toge') expectedLook.distant_thatch = true;
    assert.deepEqual(shipped.meta.house_look, expectedLook, id);
    // W2c-35 laid the rows of REPLACED_MAPS out again: no house-by-house comparison with main there.
    if (!prints.REPLACED_MAPS.includes(id)) {
      assert.equal(shipped.houses.list.length, main.houses.list.length, id);
      const moved = prints.MAIN_HOUSES[id] ?? {}, retyped = prints.RETYPED_HOUSES[id] ?? {};
      const relocated = prints.RELOCATED_HOUSES[id] ?? {};
      shipped.houses.list.forEach((h, k) => {
        const was = main.houses.list[k];
        if (!(k in moved)) return assert.deepEqual(h, was, `${id} house ${k}`);
        // A relocated house stands exactly where it is listed, as the type listed (W2c-39).
        if (k in relocated) return assert.deepEqual(h, relocated[k], `${id} house ${k} relocated`);
        // A retyped house keeps main's place and turn; only its type is the one listed.
        if (k in retyped) return assert.deepEqual(h, [retyped[k], ...was.slice(1)], `${id} house ${k} retyped`);
        assert.equal(h[0], was[0], `${id} house ${k} type`);
        const d = Math.hypot(h[1] - was[1], h[2] - was[2]);
        // A move of at most 3 m or a turn.
        assert((d > 0 || h[3] !== was[3]) && d <= 3 + 1e-9, `${id} house ${k} moved ${d.toFixed(2)} m`);
      });
    }
    // 27.2: two roof forms or more in one map (kotesashi has a single house, so a single form).
    const kit = buildHouseForms(shipped.houses.list, shipped.houses.roofs ?? {}), forms = new Set(kit.kinds.map(k => k.roof.form));
    assert(forms.size >= Math.min(2, shipped.houses.list.length), `${id}: roof forms ${[...forms]}`);
    // W2c-37: a thatch roof with hip ends has a ridge of at least 40% of its length, as the game reads the kit. From the overlook
    // the critics read the steep thatch hips with short ridges as pyramids (koya: 27% of the roof, koya_d: 14%).
    for (const kind of kit.kinds) {
      const { frame: f } = readBack(kind, kit.houseGlb);
      if (kind.roof.key !== 'thatch' || !f.hipped) continue;
      const k = f.alongX ? 0 : 2, share = (f.ridgeHi - f.ridgeLo) / (f.sourceRoof.max[k] - f.sourceRoof.min[k]);
      assert(share >= 0.4, `${id} ${kind.node}: ridge ${(share * 100).toFixed(0)}% of the roof`);
    }
  }
});

test('toge: separate pitched roofs in the valley opening at 1600×900, distantthatch=0 restores the usual kit and fog', async () => {
  assert.throws(() => validateHouseLook({ distant_thatch: 1 }), /house_look\.distant_thatch/);
  const { MAP } = await import('../tools/worlds/toge.mjs');
  const { files } = await mapWorld(MAP);
  const data = await loadKamakura(mapFetcher(files), ''), terrain = createKamakuraTerrain(data);
  const { pos, yaw, pitch, fov } = overlookPose([], data.meta.overlook);
  const camera = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 14000);
  camera.position.copy(pos);
  camera.rotation.set(-pitch, yaw, 0, 'YXZ');
  camera.updateMatrixWorld(true);
  const { buildKamakuraHouses } = await loadHouseView();
  async function shot(search, look) {
    const scene = new THREE.Scene(), slopes = new Map(), draws = [], materials = new Map();
    const view = await buildKamakuraHouses(data.houses, terrain, scene, { search, look });
    try {
      scene.onAfterRender();
      for (let i = 0; i < 20; i++) view.update(pos);
      scene.traverseVisible(mesh => {
        if (!mesh.isMesh) return;
        const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
        const shader = { uniforms: {}, vertexShader, fragmentShader };
        mesh.material.onBeforeCompile(shader);
        const key = mesh.material.customProgramCacheKey();
        if (key.includes('-distant-thatch')) materials.set(key, mesh.material);
        const { position, normal } = mesh.geometry.attributes;
        draws.push({
          key, slopeFog: shader.vertexShader.includes('hThatchSlope'),
          hash: prints.digest([position.array, normal.array, shader.vertexShader, shader.fragmentShader]),
        });
        if (!mesh.isInstancedMesh) return;
        // Count a cottage once even if its pitched faces span several primitives. Exclude the hidden side.
        const matrix = new THREE.Matrix4();
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, matrix);
          const site = matrix.elements.slice(12, 15).join(',');
          for (let j = 0; j < position.count; j++) {
            if (normal.getY(j) < 0.55 || normal.getY(j) > 0.72) continue;
            const point = new THREE.Vector3().fromBufferAttribute(position, j).applyMatrix4(matrix);
            const n = new THREE.Vector3().fromBufferAttribute(normal, j).transformDirection(matrix);
            if (n.dot(camera.position.clone().sub(point)) <= 0) continue;
            point.project(camera);
            if (!slopes.has(site)) slopes.set(site, new THREE.Box2());
            slopes.get(site).expandByPoint(new THREE.Vector2(800 * (1 + point.x), 450 * (1 - point.y)));
          }
        }
      });
      if (materials.size) await glslc(materials.values(), true);
      return { draws, roofs: [...slopes.values()] };
    } finally { view.dispose(); }
  }
  const on = await shot(''), off = await shot('?distantthatch=0');
  const { distant_thatch, ...original } = data.meta.house_look;
  assert.equal(distant_thatch, true);
  assert.deepEqual(off, await shot('', houseLookOf({ house_look: original })));
  assert(off.draws.every(d => !d.slopeFog));
  for (const batch of ['-look-1-', '-look-far-']) {
    assert(on.draws.some(d => d.slopeFog && d.key.includes('-distant-thatch') && d.key.includes(batch)), batch);
  }
  const opening = new THREE.Box2(new THREE.Vector2(1210, 330), new THREE.Vector2(1400, 420));
  const clear = on.roofs.filter(b => opening.containsBox(b) && b.max.x - b.min.x >= 10 && b.max.y - b.min.y >= 6);
  const separate = clear.filter(b => clear.every(other => other === b || !other.intersectsBox(b)));
  assert(separate.length >= 6, `only ${separate.length} clear roof silhouettes`);
});

// ---- runtime: irimoya ----
function rayDown(shape, label, x, z) {
  let best = -Infinity; const P = shape.positions;
  for (const s of shape.solids) if (s.label === label) for (let i = s.start; i < s.start + s.count; i += 3) {
    const a = P.subarray(i * 3, i * 3 + 3), b = P.subarray(i * 3 + 3, i * 3 + 6), c = P.subarray(i * 3 + 6, i * 3 + 9);
    const d = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]); if (Math.abs(d) < 1e-12) continue;
    const l1 = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / d, l2 = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / d;
    if (l1 >= -1e-9 && l2 >= -1e-9 && l1 + l2 <= 1 + 1e-9) best = Math.max(best, a[1] + l1 * (b[1] - a[1]) + l2 * (c[1] - a[1]));
  }
  return best;
}
function rayAcross(shape, y, z, sign) {
  let best = Infinity, label = null; const P = shape.positions;
  for (const s of shape.solids) for (let i = s.start; i < s.start + s.count; i += 3) {
    const a = P.subarray(i * 3, i * 3 + 3), b = P.subarray(i * 3 + 3, i * 3 + 6), c = P.subarray(i * 3 + 6, i * 3 + 9);
    const d = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]); if (Math.abs(d) < 1e-12) continue;
    const l1 = ((y - a[1]) * (c[2] - a[2]) - (z - a[2]) * (c[1] - a[1])) / d, l2 = ((b[1] - a[1]) * (z - a[2]) - (b[2] - a[2]) * (y - a[1])) / d;
    if (l1 < -1e-9 || l2 < -1e-9 || l1 + l2 > 1 + 1e-9) continue;
    const x = (a[0] + l1 * (b[0] - a[0]) + l2 * (c[0] - a[0])) * sign;
    if (x > 0 && x < best) { best = x; label = s.label; }
  }
  return { x: best, label };
}
export const RUNTIME_TRIANGLES = {};
test('irimoya at runtime: one continuous roof with two vertical gables, no NaN, bounded triangles', () => {
  // Each irimoya kind as the table has it and built with every other roof (houses.roofs may turn a plank mansion to thatch).
  const cases = FORMS.kinds.filter(k => k.roof.form === 'irimoya').flatMap(k => [{ kind: k, ...readBack(k) },
    ...['thatch', 'planks', 'reed'].filter(r => r !== k.roof.key).map(r => roofed(k.house_type, k.variant, r))]);
  // The runtime places the gable lines from the eave it builds (at least HOUSE2.eave out); a kit eave below it would move them.
  for (const k of cases) assert(expected(k.kind.house_type, k.kind.variant).overhang >= HOUSE2.eave, k.kind.node);
  for (const { kind, surfaces, positions } of cases) {
    const f = houseFrame(kind, positions, 1, surfaces), e = expected(kind.house_type, kind.variant);
    const grand = kind.house_type.startsWith('yashiki');
    const Ao = e.w / 2 + e.overhang, Bo = e.d / 2 + e.overhang, R = f.ridgeHi, E = f.eave, H = f.top, run = Bo, h = (Ao - R) / run, Eh = E + (H - E) * h;
    for (const look of [null, { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8 }]) for (const variant of [0, 1]) {
      // A world with house_look.thatch builds reed as thatch; without it reed is built like planks.
      const thatched = kind.roof.key === 'thatch' || (kind.roof.key === 'reed' && look?.thatch !== undefined);
      const shape = buildHouse(f, variant, look), name = `${kind.node} ${kind.roof.key} v${variant}${look ? ' look' : ''}`;
      assert(shape.positions.every(Number.isFinite) && shape.normals.every(Number.isFinite), `${name}: NaN`);
      assert(shape.triangles <= houseTriangleLimit(f), `${name}: ${shape.triangles} triangles`);
      RUNTIME_TRIANGLES[name] = shape.triangles;
      // From above: every point of the roof footprint is covered, at the irimoya height (plus the course lifts of a plank roof).
      const lift = thatched ? 0 : ((grand ? HOUSE2.barkCourses : HOUSE2.courses) + variant) * HOUSE2.courseLift;
      const want = (x, z) => E + (H - E) * Math.min(1, Math.max(0, (Math.abs(x) <= R ? Bo - Math.abs(z) : Math.min(Ao - Math.abs(x), Bo - Math.abs(z))) / run));
      for (let x = -Ao + 0.05; x < Ao; x += 0.2) for (let z = -Bo + 0.05; z < Bo; z += 0.2) {
        if (Math.abs(Math.abs(x) - R) < 0.05) continue;
        const y = rayDown(shape, 'roof course', x, z);
        assert(Number.isFinite(y), `${name}: hole at ${x.toFixed(2)}, ${z.toFixed(2)}`);
        assert(y >= want(x, z) - 1e-3 && y <= want(x, z) + lift + 1e-3, `${name}: roof at ${x.toFixed(2)}, ${z.toFixed(2)} is ${y} not ${want(x, z)}`);
      }
      // Two vertical gables at the gable lines; from inside the roof space nothing looks out through a gable line.
      const gables = shape.solids.filter(s => s.label === 'gable');
      assert.equal(gables.length, 2, `${name}: gables`);
      const thick = thatched ? (look?.thatch ?? HOUSE2.thatchRoof) : HOUSE2.boardRoof * (grand ? 2 : 1);
      let onGable = 0, rays = 0;
      for (const sign of [-1, 1]) for (let y = Eh + 0.05; y < H - thick - 0.05; y += 0.1) {
        const half = Bo - run * (y + thick + 0.05 - E) / (H - E);
        for (let z = -half; z <= half; z += 0.1) {
          const hit = rayAcross(shape, y, z, sign);
          rays++;
          assert(hit.x <= R + 1e-3 && ['gable', 'roof course', 'bargeboard'].includes(hit.label), `${name}: open at y ${y.toFixed(2)} z ${z.toFixed(2)} (${hit.label} ${hit.x})`);
          if (hit.label === 'gable' && hit.x >= R - HOUSE2.wall - 1e-3) onGable++;
        }
      }
      assert(rays > 100 && onGable / rays > 0.85, `${name}: ${onGable}/${rays} rays end on the gables`);
    }
  }
});

test('every form, with any roof houses.roofs may give it and any thatch thickness, stays within the view\'s triangle limit', () => {
  for (const kind0 of FORMS.kinds) for (const key of ['thatch', 'planks', 'reed']) {
    const { kind, surfaces, positions } = roofed(kind0.house_type, kind0.variant, key), f = houseFrame(kind, positions, 1, surfaces);
    assert.equal(houseTriangleLimit(f), { mansion: 4000, store: 1400 }[f.family] ?? (f.roofForm === 'irimoya' ? 1900 : 1800), kind.node);
    for (const look of [null, { roofs: true, vary: 1.6, thatch: 0.3 }, { roofs: true, vary: 1.6, thatch: 0.85 }, { roofs: true, vary: 1.6, thatch: 1.2 }]) {
      for (const variant of [0, 1]) {
        const shape = buildHouse(f, variant, look);
        assert(shape.triangles <= houseTriangleLimit(f), `${kind.node} ${key} v${variant} thatch ${look?.thatch}: ${shape.triangles}`);
      }
    }
  }
  // Main's kinds have no roof form and keep their limits (tests/kamakura-house-build.test.mjs covers them).
  assert.equal(houseTriangleLimit({ family: 'small' }), 1800);
});

test('thatch thickness: thatch and reed roofs take meta.house_look.thatch, plank roofs and worlds without it do not change', () => {
  const kit = buildHouseForms([['koya', 0, 0, 0], ['banya', 20, 0, 0], ['kura', 40, 0, 0]]);
  const doc = parseGlb(kit.houseGlb);
  const frameOf = kind => {
    const n = doc.json.nodes.find(x => x.name === kind.node), surfaces = doc.json.meshes[n.mesh].primitives.map(p => ({ positions: readAccessor(doc, p.attributes.POSITION).array }));
    return houseFrame(kind, surfaces.flatMap(s => Array.from(s.positions)), 1, surfaces);
  };
  const courseDrop = shape => { // vertical thickness of the first roof course: its eave edge stands at the frame's eave
    const s = shape.solids.find(x => x.label === 'roof course'), P = shape.positions, ys = [];
    for (let i = s.start; i < s.start + s.count; i++) ys.push(P[i * 3 + 1]);
    return shape.frame.eave - Math.min(...ys);
  };
  const [koya, banya, kura] = ['koya', 'banya', 'kura'].map(t => frameOf(kit.kinds.find(k => k.house_type === t)));
  const look = { roofs: true, vary: 1.6, thatch: 0.85 };
  assert.deepEqual(prints.digest(buildHouse(koya, 0, { roofs: true, vary: 1.6 })), prints.digest(buildHouse(koya, 0)));
  assert(Math.abs(courseDrop(buildHouse(koya, 0)) - HOUSE2.thatchRoof) < 0.02);
  assert(Math.abs(courseDrop(buildHouse(koya, 0, look)) - 0.85) < 0.02);
  // Reed: plank courses without the key, thick thatch with it.
  assert.equal(buildHouse(banya, 0).frame.roofThatch, false);
  assert.equal(buildHouse(banya, 0, look).frame.roofThatch, true);
  assert(Math.abs(courseDrop(buildHouse(banya, 0, look)) - 0.85) < 0.02);
  assert.deepEqual(prints.digest(buildHouse(kura, 1, look)), prints.digest(buildHouse(kura, 1)), 'plank roof changed');
});

export const STRAW_SPREAD = {};
test('straw: the CPU twin keeps the mean, the cap and the fade distances; GLSL compiles where glslc exists', async () => {
  const base = [0.31, 0.27, 0.17], L = HOUSE_LOOK;
  // Own hash: about uniform.
  let sum = 0, bins = new Array(8).fill(0);
  for (let x = -120; x < 120; x++) for (let y = -120; y < 120; y++) { const v = houseStrawHash(x, y); sum += v; bins[Math.floor(v * 8)]++; }
  assert(Math.abs(sum / 57600 - 0.5) < 0.01 && bins.every(b => Math.abs(b / 57600 - 0.125) < 0.01));
  const mean = (dist, north = 0) => {
    const acc = [0, 0, 0]; let n = 0;
    for (let i = 0; i < 60000; i++) {
      const u = (i % 300) * 0.0571 + Math.floor(i / 300) * 0.013, v = Math.floor(i / 300) * 0.0613 + (i % 300) * 0.0021;
      const aa = [0.02 * dist / 10, 0.003 * dist / 10];
      houseStrawShade(base, u, v, aa, dist, north, 0.8, 1).forEach((c, k) => (acc[k] += c));
      n++;
    }
    return acc.map((a, k) => a / n / base[k]);
  };
  for (const d of [10, 80, 200, 350]) for (const r of mean(d)) assert(Math.abs(r - 1) < 0.02, `mean at ${d} m: ${r}`);
  // 27.3: at 100 m a thatch roof is not one flat colour (spread of the brightness over a roof, relative to its mean).
  const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const spread = dist => {
    let s = 0, s2 = 0, n = 0;
    for (let i = 0; i < 20000; i++) {
      const u = (i % 200) * 0.061, v = Math.floor(i / 200) * 0.083, y = lum(houseStrawShade(base, u, v, [0.002 * dist, 0.0003 * dist], dist, 0, 0.8, 1)) / lum(base);
      s += y; s2 += y * y; n++;
    }
    return Math.sqrt(s2 / n - (s / n) ** 2);
  };
  STRAW_SPREAD.near = spread(100); STRAW_SPREAD.far = spread(280);
  assert(STRAW_SPREAD.near >= 0.1, `brightness spread at 100 m: ${STRAW_SPREAD.near}`);
  // Moss darkens and greens north faces only.
  const north = mean(10, 1), south = mean(10, 0);
  assert(north[1] / north[0] > south[1] / south[0] && north[0] < south[0]);
  // Gone at their distances: streaks beyond 120 m, everything beyond the patch distance; nothing at strength 0.
  for (let i = 0; i < 400; i++) {
    const u = i * 0.031, v = i * 0.017;
    assert.deepEqual(houseStrawShade(base, u, v, [0.01, 0.001], 5, 1, 0, 0.45), base);
    assert.deepEqual(houseStrawShade(base, u, v, [5, 1], L.strawPatchFarM + 1, 1, 1, 0.45), base);
    const c = houseStrawShade([0.44, 0.4, 0.2], u, v, [0.05, 0.01], 20, 0, 1, 0.45);
    assert(Math.max(...c) <= 0.45 + 1e-12);
  }
  // Streaks are the fine part: neighbours 3 cm apart differ near, hardly at all past 120 m (patches change over metres).
  const fine = dist => { let d = 0; for (let i = 1; i < 400; i++) d += Math.abs(houseStrawShade(base, i * 0.03, 0.45, [0.02, 0.002], dist, 0, 1, 1)[0] - houseStrawShade(base, (i - 1) * 0.03, 0.45, [0.02, 0.002], dist, 0, 1, 1)[0]); return d; };
  assert(fine(30) > 5 * fine(121), `streaks still there beyond 120 m: ${fine(30)} vs ${fine(121)}`);

  // Shaders: straw only when the look has it, gated to thatch and reed roofs, and valid GLSL.
  const { createHouseMaterial, createHouse2Material, createHouseTextures } = await loadHouseMaterials();
  const texture = await createHouseTextures({ parts: true }), mat = new THREE.MeshStandardMaterial({ color: 0x6b5842 }), made = [];
  try {
    const look = { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8 };
    const v4 = a => new THREE.Vector4(...a), v3 = a => new THREE.Vector3(...a);
    const farLook = { count: 2, roofNew: [v4([0.2, 0.18, 0.12, 1]), v4([0.05, 0.05, 0.04, 2])], roofOld: [v3([0.15, 0.14, 0.1]), v3([0.04, 0.04, 0.035])],
      wallNew: [v4([0.1, 0.08, 0.05, 1]), v4([0, 0, 0, 0])], wallOld: [v3([0.07, 0.06, 0.04]), v3([0, 0, 0])] };
    const near = createHouseMaterial(mat, { texture, parts: true, look, lookKind: { roof: { key: 'thatch' }, wall: { key: 'plaster' } } });
    const far = createHouseMaterial(mat, { texture, parts: true, look, farLook });
    const frame = { floor: 0.3, wallHeight: 2.7, eave: 3, top: 5, roofThatch: true, roofKey: 'thatch', wallKey: 'plaster' };
    const h2 = createHouse2Material(mat, { texture, constants: HOUSE2, frame, look });
    made.push(near, far, h2);
    assert.match(near.customProgramCacheKey(), /-look-1-straw$/);
    assert.match(far.customProgramCacheKey(), /-look-far-2-straw$/);
    assert.match(h2.customProgramCacheKey(), /-look-straw$/);
    assert.equal(near.userData.houseUniforms.houseLookStraw.value, 0.8);
    assert.equal(h2.userData.house2Uniforms.house2LookStraw.value, 0.8);
    for (const m of [near, far, h2]) {
      const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      m.onBeforeCompile(sh);
      assert.equal(sh.fragmentShader.match(/houseStraw\(/g).length, 2, 'one definition, one use');
      assert.match(sh.fragmentShader, /\(1\.0 ?- ?(?:h|house2)Look(?:Plank|plank)\)|\(1\.0-house2LookPlank\)/, 'plank roofs are left out');
      assert(!/sin\(dot\([^)]*12\.9898/.test(sh.fragmentShader.slice(sh.fragmentShader.indexOf('W2c-34 straw'), sh.fragmentShader.indexOf('W2c-34 straw') + 2500)), 'straw uses its own hash');
    }
    const glsl = await glslc([near, far, h2]);
    if (glsl === null) console.log('glslc not found: straw GLSL compile not checked');
  } finally { for (const m of made) m.dispose(); texture.dispose(); mat.dispose(); }
});

// Compiles the materials' shaders with glslc as tests/kamakura-house-look.test.mjs does; null when glslc is absent.
async function glslc(materials, fog = false) {
  if (spawnSync('glslc', ['--version']).error?.code === 'ENOENT') return null;
  const dir = await fs.mkdtemp(path.join((await import('node:os')).tmpdir(), 'house-forms-glsl-'));
  const expand = s => s.replace(/#include <(\w+)>/g, (_, k) => expand(THREE.ShaderChunk[k]));
  try {
    for (const m of materials) {
      const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      m.onBeforeCompile(sh);
      for (const [prop, stage] of [['vertexShader', 'vert'], ['fragmentShader', 'frag']]) {
        const instanced = !m.customProgramCacheKey().includes('-look-far-');
        const head = `#version 310 es\nprecision highp float;precision highp int;\n#define varying ${stage === 'vert' ? 'out' : 'in'}\n#define attribute in\n#define texture2D texture\n#define textureCube texture\n#define texture2DGradEXT textureGrad\n#define texture2DLodEXT textureLod\n#define TEXTURE_LOD_EXT\n#define HIGH_PRECISION\n#define USE_COLOR\n${instanced ? '#define USE_INSTANCING\n#define USE_INSTANCING_COLOR\n' : ''}#define OPAQUE\nuniform mat4 modelMatrix,modelViewMatrix,projectionMatrix,viewMatrix;\nuniform mat3 normalMatrix;uniform vec3 cameraPosition;uniform bool isOrthographic;\n${stage === 'vert' ? `in vec3 position,normal,color${instanced ? ',instanceColor;in mat4 instanceMatrix' : ''};in vec2 uv;` : 'out vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\nvec4 linearToOutputTexel(vec4 v){return v;}'}\n`;
        const defs = Object.entries(m.defines ?? {}).map(([k, v]) => `#define ${k} ${v}`).join('\n');
        let code = head + (fog ? '#define USE_FOG\n#define FOG_EXP2\n' : '') + defs + '\n' + expand(sh[prop]);
        code = code.replace(/\baverage\b/g, 'threeAverage').replace(/\bNUM_\w+\b/g, n => (['NUM_DIR_LIGHTS', 'NUM_DIR_LIGHT_SHADOWS'].includes(n) ? '1' : '0'));
        code = code.replace(/#pragma unroll_loop_start\s+for \( int i = (\d+); i < (\d+); i \+\+ \) \{([\s\S]+?)\}\s+#pragma unroll_loop_end/g, (_, a, b, body) => {
          let s = ''; for (let i = +a; i < +b; i++) s += body.replace(/\[\s*i\s*\]/g, '[ ' + i + ' ]').replace(/UNROLLED_LOOP_INDEX/g, String(i)); return s;
        });
        const file = path.join(dir, 'shader.' + stage);
        await fs.writeFile(file, code);
        const res = spawnSync('glslc', ['--target-env=opengl', '-fauto-bind-uniforms', '-fauto-map-locations', '-fshader-stage=' + stage, file, '-o', path.join(dir, 'shader.spv')], { encoding: 'utf8' });
        assert.equal(res.status, 0, `${m.customProgramCacheKey()} ${stage}: ${res.stderr}`);
      }
    }
    return true;
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

test('the public valley game does not reach the house modules changed here', async () => {
  // entry.js opens the valley through world-entry.js and main.js; Kamakura is a separate branch only taken with a world folder.
  const seen = new Set(), queue = ['dist/valley/main.js', 'dist/valley/world-entry.js'];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const src = await fs.readFile(path.join(ROOT, file), 'utf8');
    // Static imports and re-exports, and dynamic imports of a literal path.
    for (const m of src.matchAll(/(?:import|export)\s[^;]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) {
      queue.push(path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1] ?? m[2])));
    }
  }
  assert(seen.size > 20, `only ${seen.size} modules found`);
  for (const f of ['kamakura-house-build.js', 'kamakura-house-look.js', 'kamakura-house-materials.js', 'kamakura-house-view.js']) assert(!seen.has('dist/valley/' + f), f);
});

test('distant_thatch: a steep reed roof in the far batch keeps its full fog depth', async () => {
  const { MAP } = await import('../tools/worlds/toge.mjs');
  const bp = structuredClone(MAP);
  bp.houses.roofs.koya_c = 'reed'; // Keeps the cottage pitch of 48 degrees.
  const { files } = await mapWorld(bp);
  const data = await loadKamakura(mapFetcher(files), ''), terrain = createKamakuraTerrain(data);
  const { buildKamakuraHouses } = await loadHouseView();
  const scene = new THREE.Scene(), view = await buildKamakuraHouses(data.houses, terrain, scene);
  try {
    scene.onAfterRender();
    for (let i = 0; i < 24; i++) view.update({ x: -590, y: 160, z: 1140 });
    const far = scene.getObjectByName('house-far');
    assert.ok(far.visible);
    const { houseFarFrame, houseFarNormal, houseFarThatch } = far.geometry.attributes;
    assert.ok(houseFarThatch, 'far fog needs the roof material as well as the slope');
    const steep = new Set();
    for (let i = 0; i < houseFarFrame.count; i++) {
      const key = data.houses.kinds.get(houseFarFrame.getX(i)).roof.key;
      assert.equal(houseFarThatch.getX(i), Number(key === 'thatch'));
      const ny = houseFarNormal.getY(i);
      if (ny > .55 && ny < .72) steep.add(key);
    }
    assert.deepEqual(steep, new Set(['thatch', 'reed']));
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const shader = { vertexShader, fragmentShader, uniforms: {} };
    far.material.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /hThatchSlope = houseFarThatch \*/);
  } finally { view.dispose(); }
});
