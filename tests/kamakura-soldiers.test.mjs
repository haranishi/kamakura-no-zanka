// W2c-26: posted foot soldiers — pure rules, the shared figure, the view and its shader text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from '../dist/vendor/three.module.min.js';
import { SOLDIERS as S, SOLDIER_RIG, SOLDIER_POSE_GLSL, validateSoldiers, soldiersEnabled, soldiersPolicy, prepareSoldiers, soldierPose,
  applySoldierPosePoint, soldierShows, soldierCircles, soldierBowLacquered, soldierWatchEnabled, soldierMinoBright, soldierFarSizeEnabled,
  soldierDistanceScale } from '../dist/valley/kamakura-soldiers.js';
import { soldierGeometry, watchArcherGeometry, riderGeometry, FIGURE_ART } from '../dist/valley/kamakura-figure-kit.js';
import { createKamakuraSoldiers, installSoldiersShader, SOLDIERS_ATTRIBUTE_SLOTS, SOLDIERS_VERTEX_PARS, SOLDIERS_VERTEX_STATE,
  SOLDIERS_VERTEX_NORMAL, SOLDIERS_VERTEX_POSITION, SOLDIERS_VERTEX_COLOR } from '../dist/valley/kamakura-soldiers-view.js';
import { buildColliders } from '../dist/valley/collision.js';
import { expand, balanced, glslLint } from './helpers/kamakura-glsl-lint.mjs';

const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
const BOUNDS = { minX: -500, maxX: 500, minZ: -500, maxZ: 500 };
const ground = (extra = {}) => ({ bounds: BOUNDS, heightAt: () => 2, waterAt: () => 0, walkable: () => true, ...extra });
const entry = () => ({ x: 30, y: 100, yaw: 180, kind: 'spear', count: 6, spread: 3, form: 'cluster', pose: 'stand', cape: .3 });
function context(soldiers = [entry()], { search = '?debug=1', terrain = ground() } = {}) {
  return { data: { meta: { soldiers } }, search, quality: 'standard', terrain, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    colliders: buildColliders({ bounds: BOUNDS }) };
}

test('validation: every key, type, range and limit; defaults; one Japanese message', () => {
  assert.equal(validateSoldiers(undefined), null); assert.equal(validateSoldiers(null), null);
  const d = validateSoldiers([{ x: 0, y: 0, kind: 'scout' }])[0];
  assert.deepEqual([d.yaw, d.count, d.spread, d.form, d.pose, d.cape, d.size], [0, 1, 0, 'cluster', 'stand', 0, 1]);
  assert.equal(validateSoldiers([{ x: 0, y: 0, kind: 'guard', count: 3 }])[0].spread, 1.5);
  for (const kind of S.kinds) for (const pose of S.poses) for (const form of S.forms) validateSoldiers([{ ...entry(), kind, pose, form }]);
  const bad = [e => e.extra = 1, e => e.x = NaN, e => e.y = Infinity, e => e.x = '1', e => e.yaw = NaN, e => e.kind = 'cavalry', e => delete e.kind,
    e => e.count = 0, e => e.count = 13, e => e.count = 2.5, e => e.spread = -.1, e => e.spread = 10.1, e => e.form = 'square', e => e.pose = 'lie',
    e => e.cape = -.1, e => e.cape = 1.1, e => e.cape = '0', e => e.size = .99, e => e.size = 1.31, e => e.size = '1.2', e => e.size = NaN];
  for (const mutate of bad) { const e = entry(); mutate(e); assert.throws(() => validateSoldiers([e]), /兵の指定が不正です/, mutate.toString()); }
  for (const v of [{}, 'x', 3, [null], [[]]]) assert.throws(() => validateSoldiers(v), /兵の指定が不正です/);
  assert.throws(() => validateSoldiers(Array.from({ length: 49 }, () => ({ x: 0, y: 0, kind: 'spear' }))), /兵の指定が不正です/);
  assert.equal(validateSoldiers(Array.from({ length: 48 }, () => ({ x: 0, y: 0, kind: 'spear' }))).length, 48);
  assert.throws(() => validateSoldiers(Array.from({ length: 17 }, () => ({ x: 0, y: 0, kind: 'spear', count: 12 }))), /兵の指定が不正です/, '204 figures');
  assert.equal(validateSoldiers(Array.from({ length: 20 }, () => ({ x: 0, y: 0, kind: 'spear', count: 10 }))).length, 20, 'exactly 200');
});

test('determinism', () => {
  const pick = p => JSON.stringify(p.soldiers.map(s => [s.id, s.x, s.z, s.yaw, s.scale, s.seed, s.cape, s.tintIndex]));
  const list = [entry(), { ...entry(), x: -40, form: 'ring', kind: 'archer', count: 8 }];
  assert.equal(pick(prepareSoldiers(context(list))), pick(prepareSoldiers(context(list))));
});

const angle = a => Math.atan2(Math.sin(a), Math.cos(a));
// W2c-41: an entry's size multiplies its figures' scale (at most 1.3); `&soldiersize=0` drops it and nothing else moves.
test('size: scales only its own entry, bounded, and switched off by soldiersize=0', () => {
  const list = [{ ...entry(), size: 1.3 }, { ...entry(), x: -40 }];
  const big = prepareSoldiers(context(list)).soldiers, off = prepareSoldiers(context(list, { search: '?debug=1&soldiersize=0' })).soldiers;
  const plain = prepareSoldiers(context(list.map(({ size, ...e }) => e))).soldiers;
  assert.equal(big.length, plain.length); assert.equal(off.length, plain.length);
  big.forEach((s, i) => {
    const p = plain[i];
    assert.deepEqual([s.x, s.z, s.yaw, s.seed, s.cape, s.tintIndex], [p.x, p.z, p.yaw, p.seed, p.cape, p.tintIndex]);
    assert(Math.abs(s.scale - p.scale * (s.entry === 0 ? 1.3 : 1)) < 1e-12);
    assert(s.scale <= S.scaleMax * S.sizeMax + 1e-12);
  });
  assert.deepEqual(off.map(s => s.scale), plain.map(s => s.scale));
  assert(Math.abs(soldierCircles(big)[0].height - S.standHeight * big[0].scale) < 1e-12);
});

// W2c-41: the foot archer's stave in black lacquer; `&soldierbow=0` and the default argument keep the oak geometry byte for byte.
test('bow: lacquered stave only on the bow, switched off by soldierbow=0', () => {
  assert(soldierBowLacquered('') && soldierBowLacquered('?debug=1') && !soldierBowLacquered('?soldierbow=0'));
  for (const far of [false, true]) {
    const oak = soldierGeometry(far), same = soldierGeometry(far, null, true, false), lac = soldierGeometry(far, null, true, true);
    assert.deepEqual(Array.from(same.attributes.color.array), Array.from(oak.attributes.color.array));
    assert.deepEqual(Array.from(lac.attributes.position.array), Array.from(oak.attributes.position.array));
    const part = oak.attributes.aSoldierPart.array, a = oak.attributes.color.array, b = lac.attributes.color.array;
    const wood = new THREE.Color(FIGURE_ART.wood), black = new THREE.Color(FIGURE_ART.bowLacquer);
    let changed = 0;
    for (let v = 0; v < part.length / 3; v++) {
      const same3 = a[v * 3] === b[v * 3] && a[v * 3 + 1] === b[v * 3 + 1] && a[v * 3 + 2] === b[v * 3 + 2];
      if (same3) continue;
      changed++;
      assert.deepEqual([part[v * 3], part[v * 3 + 1]], [10, 4], 'only bow vertices change');
      assert(Math.abs(a[v * 3] - wood.r) < 1e-6 && Math.abs(b[v * 3] - black.r) < 1e-6);
    }
    assert(changed > 0);
  }
});

test('forms keep the 0.8 m gap and the facing rule', () => {
  for (const spread of [0, .5, 1.5, 4, 10]) for (const count of [1, 2, 5, 12]) {
    const list = S.forms.map((form, i) => ({ x: i * 60, y: 0, yaw: 37, kind: 'spear', count, spread, form }));
    const p = prepareSoldiers(context(list));
    for (let i = 0; i < p.soldiers.length; i++) for (let j = i + 1; j < p.soldiers.length; j++)
      assert(Math.hypot(p.soldiers[i].x - p.soldiers[j].x, p.soldiers[i].z - p.soldiers[j].z) >= S.minGap - 1e-9);
    const base = -37 * Math.PI / 180;
    for (const s of p.soldiers) {
      const e = list[s.entry];
      if (e.form === 'line') { assert(Math.abs(angle(s.yaw - base)) < 1e-9); }
      if (e.form === 'cluster') { assert(Math.abs(angle(s.yaw - base)) <= 35 * Math.PI / 180 + 1e-9); assert(Math.hypot(s.x - e.x, s.z + e.y) <= spread + 1e-9); }
      if (e.form === 'ring' && count > 1 && spread > 0) {
        const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), tx = e.x - s.x, tz = -e.y - s.z, l = Math.hypot(tx, tz);
        assert(Math.abs(fx * tx / l + fz * tz / l - 1) < 1e-9, 'faces the centre');
      }
    }
  }
  // a line is a rank 1.1 m apart across the facing direction
  const line = prepareSoldiers(context([{ x: 0, y: 0, yaw: 0, kind: 'guard', count: 4, form: 'line' }])).soldiers;
  assert.deepEqual(line.map(s => +s.x.toFixed(6)), [-1.65, -.55, .55, 1.65]); assert(line.every(s => Math.abs(s.z) < 1e-9));
});

test('figures on water or outside the walkable ground are dropped and counted', () => {
  const t = ground({ waterAt: x => x > 5 ? .5 : 0, walkable: x => x > -5 });
  const p = prepareSoldiers(context([{ x: 0, y: 0, kind: 'spear', count: 12, form: 'line' }], { terrain: t }));
  assert(p.dropped > 0); assert.equal(p.soldiers.length + p.dropped, 12);
  for (const s of p.soldiers) assert(s.x <= 5 && s.x > -5);
  const outside = prepareSoldiers(context([{ x: 900, y: 0, kind: 'scout' }]));
  assert.equal(outside.dropped, 1); assert.equal(outside.soldiers.length, 0);
  assert.equal(prepareSoldiers(context([entry()])).soldiers[0].y, 2, 'stands on the terrain height');
});

function lowest(g, kind, pose, parts) {
  const p = g.attributes.position, a = g.attributes.aSoldierPart, o = {}, ps = soldierPose(kind, pose, 0, .3);
  let m = Infinity;
  for (let i = 0; i < p.count; i++) {
    const part = Math.round(a.getX(i)); if (!soldierShows(kind, Math.round(a.getY(i)), true) || (parts && !parts.includes(part))) continue;
    m = Math.min(m, applySoldierPosePoint(p.getX(i), p.getY(i), p.getZ(i), part, ps, o).y);
  }
  return m;
}
test('feet on the ground in every pose (2 cm) and the weapon butt stays on the ground', () => {
  const g = soldierGeometry(false);
  for (const kind of S.kinds) for (const pose of S.poses) {
    assert(Math.abs(lowest(g, kind, pose, [3, 5])) < .02, `${kind} ${pose} feet ${lowest(g, kind, pose, [3, 5])}`);
    assert(lowest(g, kind, pose) > -.02, `${kind} ${pose} nothing under the ground`);
    assert(Math.abs(lowest(g, kind, pose, [10])) < .02, `${kind} ${pose} weapon butt`);
    for (const t of [0, 3.3, 9.1, 17]) {
      const a = soldierPose(kind, pose, t, .3), b = soldierPose(kind, pose, 0, .3);
      assert.equal(a.weaponTilt, b.weaponTilt); assert.equal(a.weaponZ, b.weaponZ);
    }
  }
  const far = soldierGeometry(true);
  for (const kind of S.kinds) for (const pose of S.poses) assert(Math.abs(lowest(far, kind, pose, [3, 5])) < .04, `far ${kind} ${pose}`);
});

test('soldierPose: periodic over its idle period, continuous and bounded', () => {
  const P = SOLDIER_RIG.idle.period;
  for (const kind of S.kinds) for (const pose of S.poses) for (let t = 0; t < 2 * P; t += .173) {
    const a = soldierPose(kind, pose, t, .41), b = soldierPose(kind, pose, t + P, .41), c = soldierPose(kind, pose, t + .01, .41);
    for (const k of Object.keys(a)) { assert(Number.isFinite(a[k])); assert(Math.abs(a[k] - b[k]) < 1e-9, `${k} periodic`); assert(Math.abs(a[k] - c[k]) < .02, `${k} continuous`); }
    assert(Math.abs(a.headYaw) <= SOLDIER_RIG.idle.lookAmp + 1e-9 && Math.abs(a.swayX) < .03 && Math.abs(a.headPitch) < .05);
  }
  let turned = false; for (let t = 0; t < P; t += .1) if (Math.abs(soldierPose('spear', 'stand', t, .2).headYaw) > .3) turned = true;
  assert(turned, 'looks around now and then');
});

test('triangle budgets of the shared figure; one figure for rider and soldier code', () => {
  assert(tris(soldierGeometry(false)) <= S.nearTris); assert(tris(soldierGeometry(true)) <= S.farTris);
  assert(tris(riderGeometry(false)) > 0);
  const a = soldierGeometry(false).attributes.aSoldierPart;
  for (let i = 0; i < a.count; i++) { assert(Number.isInteger(a.getX(i)) && a.getX(i) >= 0 && a.getX(i) <= 10); assert(a.getY(i) >= 0 && a.getY(i) <= 7); }
  for (const v of soldierGeometry(false).attributes.position.array) assert(Number.isFinite(v));
  assert.deepEqual(S.kinds.map(k => [1, 2, 3, 4, 5, 6].filter(t => soldierShows(k, t))), [[1, 3, 5], [1, 4, 5], [2, 3, 5], [1, 6]]);
  assert(soldierShows('scout', 7, true) && !soldierShows('scout', 7, false) && soldierShows('guard', 0));
});

test('policy, switches and the factory: null without data, colliders added and removed, at most three draws', () => {
  const s = soldiersPolicy('standard', 0), l = soldiersPolicy('light', 0);
  assert.deepEqual([s.farDist, l.farDist, s.cullDist], [S.farDist, S.farDistLight, S.cullDist]);
  assert(soldiersPolicy('standard', 3).farDist < soldiersPolicy('standard', 2).farDist && soldiersPolicy('standard', 2).farDist < s.farDist);
  assert(soldiersEnabled('') && !soldiersEnabled('?soldiers=0') && !soldiersEnabled('?layers=0'));
  assert.equal(createKamakuraSoldiers({ data: { meta: {} }, search: '' }), null);
  assert.equal(createKamakuraSoldiers(context([entry()], { search: '?soldiers=0' })), null);
  assert.equal(createKamakuraSoldiers(context([entry()], { search: '?layers=0' })), null);
  assert.throws(() => createKamakuraSoldiers(context({ x: 1 })), /兵の指定が不正です/);
  const list = Array.from({ length: 20 }, (_, i) => ({ x: (i % 5) * 20, y: Math.floor(i / 5) * 20, kind: S.kinds[i % 4], pose: S.poses[i % 3], count: 10, spread: 4, form: S.forms[i % 3], cape: .5 }));
  const ctx = context(list), layer = createKamakuraSoldiers(ctx), n = prepareSoldiers(ctx).soldiers.length;
  assert.equal(ctx.colliders.circles.length, n); assert.equal(soldierCircles(prepareSoldiers(ctx).soldiers)[0].r, S.colliderRadius);
  ctx.camera.position.set(40, 2, -30); layer.update({ dt: .016, time: 3, camera: ctx.camera });
  let r = globalThis.__kzSoldiers();
  assert.equal(r.total, n); assert.equal(r.drawn.near, n); assert(r.draws <= S.maxDraws); assert.equal(r.triangles, n * tris(soldierGeometry(false)));
  assert.deepEqual(Object.values(r.byKind).reduce((a, b) => a + b, 0), n);
  ctx.camera.position.set(40, 2, -600); layer.update({ dt: .016, time: 4, camera: ctx.camera });
  r = globalThis.__kzSoldiers(); assert.equal(r.drawn.far, n); assert.equal(r.triangles, n * tris(soldierGeometry(true)));
  layer.setPaused(true); layer.update({ dt: .016, time: 50, camera: ctx.camera }); assert.equal(globalThis.__kzSoldiers().time, 4, 'frozen while paused');
  layer.dispose(); layer.dispose();
  assert.equal(ctx.colliders.circles.length, 0); assert.equal(ctx.scene.children.length, 0); assert.equal(globalThis.__kzSoldiers, undefined);
});

test('steady update owns no arrays, objects, closures or Three constructors', async () => {
  const src = await fs.readFile(new URL('../dist/valley/kamakura-soldiers-view.js', import.meta.url), 'utf8');
  const section = src.slice(src.indexOf('  function put(b, i, grow = 1) {'), src.indexOf('  function inspect() {'));
  assert(section.length > 400);
  assert.doesNotMatch(section.replace('.subarray(', '.SUB('), /\bnew\b|=>|\.map\(|\.filter\(|\.slice\(|\.clone\(|\.\.\./);
  assert.doesNotMatch(section, /=\s*\[|=\s*\{/);
});

test('GLSL: hooks, brackets, reserved words, float literals, declared identifiers, at most twelve slots', () => {
  glslLint([SOLDIERS_VERTEX_PARS, SOLDIERS_VERTEX_STATE, SOLDIERS_VERTEX_NORMAL, SOLDIERS_VERTEX_POSITION, SOLDIERS_VERTEX_COLOR].join('\n'),
    new Set(['uniform', 'attribute', 'varying', 'const', 'return', 'if', 'else', 'vec2', 'vec3', 'vec4', 'float', 'struct', 'normal', 'position',
      'transformed', 'objectNormal', 'vColor']));
  for (const key of ['lambert', 'basic', 'depth']) {
    const base = THREE.ShaderLib[key], m = key === 'depth' ? new THREE.MeshDepthMaterial() : new THREE.MeshLambertMaterial();
    installSoldiersShader(m, {}, key === 'basic', key === 'depth');
    const shader = { uniforms: {}, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader }; m.onBeforeCompile(shader);
    const v = expand(shader.vertexShader); balanced(v);
    assert(v.indexOf('KzSoldierPose kzSol') < v.indexOf('kzSoldierApplyPos(transformed'));
    m.dispose();
  }
  const custom = [...SOLDIERS_VERTEX_PARS.matchAll(/^attribute \w+ (\w+);/gm)].map(m => m[1]);
  assert.deepEqual(custom, ['aSoldierPart', 'aSoldierState', 'aSoldierLook']);
  assert(3 + custom.length + 4 <= SOLDIERS_ATTRIBUTE_SLOTS && SOLDIERS_ATTRIBUTE_SLOTS <= 12);
  for (const [k, v] of Object.entries(SOLDIER_RIG.sit)) if (v) assert(SOLDIER_POSE_GLSL.includes(Math.abs(v).toFixed(6)), k);
});

test('worst case: 200 soldiers all near, then all far, stay inside measured limits', t => {
  const list = Array.from({ length: 20 }, (_, i) => ({ x: (i % 5) * 20, y: Math.floor(i / 5) * 20, kind: S.kinds[i % 4], pose: S.poses[i % 3], count: 10, spread: 4, form: S.forms[i % 3], cape: .5 }));
  const ctx = context(list), layer = createKamakuraSoldiers(ctx);
  ctx.camera.position.set(40, 2, -30); layer.update({ dt: .016, time: 3, camera: ctx.camera });
  const near = globalThis.__kzSoldiers();
  ctx.camera.position.set(40, 2, -600); layer.update({ dt: .016, time: 4, camera: ctx.camera });
  const far = globalThis.__kzSoldiers();
  t.diagnostic(JSON.stringify({ total: near.total, near: { drawn: near.drawn, triangles: near.triangles, draws: near.draws }, far: { drawn: far.drawn, triangles: far.triangles, draws: far.draws } }));
  assert.equal(near.total, 200); assert.equal(near.drawn.near, 200); assert.equal(far.drawn.far, 200);
  // Measured on 2026-12-08 (see .kiro/specs/world-map/w2c-26-horses-validation.md) times 1.10.
  assert(near.triangles <= LIMITS.nearTriangles && near.draws <= LIMITS.nearDraws, `near ${near.triangles} tris ${near.draws} draws`);
  assert(far.triangles <= LIMITS.farTriangles && far.draws <= LIMITS.farDraws, `far ${far.triangles} tris ${far.draws} draws`);
  assert(near.draws <= S.maxDraws && far.draws <= S.maxDraws);
  layer.dispose();
});
const LIMITS = { nearTriangles: 137500, nearDraws: 1, farTriangles: 38500, farDraws: 1 }; // measured 125,000 / 1 and 35,000 / 1

// W2c-44: opt-in watch archer (`watch: true`), switched off by `&archerwatch=0`; default soldiers and other maps stay identical.
test('watch archer: validation, opt-in batch, archerwatch=0 revert, silhouette geometry, and zero effect on default archers', () => {
  assert(soldierWatchEnabled('') && soldierWatchEnabled('?debug=1') && !soldierWatchEnabled('?archerwatch=0'));
  assert.equal(validateSoldiers([{ x: 0, y: 0, kind: 'archer' }])[0].watch, false);
  assert.equal(validateSoldiers([{ x: 0, y: 0, kind: 'archer', watch: true }])[0].watch, true);
  assert.equal(validateSoldiers([{ x: 0, y: 0, kind: 'archer', pose: 'stand', watch: true }])[0].watch, true);
  assert.equal(validateSoldiers([{ x: 0, y: 0, kind: 'spear', watch: false }])[0].watch, false);
  for (const bad of [
    { x: 0, y: 0, kind: 'archer', watch: 1 },
    { x: 0, y: 0, kind: 'archer', watch: 'yes' },
    { x: 0, y: 0, kind: 'archer', watch: null },
    { x: 0, y: 0, kind: 'spear', watch: true },
    { x: 0, y: 0, kind: 'guard', watch: true },
    { x: 0, y: 0, kind: 'scout', watch: true },
    { x: 0, y: 0, kind: 'archer', pose: 'sit', watch: true },
    { x: 0, y: 0, kind: 'archer', pose: 'kneel', watch: true },
  ]) {
    assert.throws(() => validateSoldiers([bad]), /兵の指定が不正です/, JSON.stringify(bad));
  }

  // Geometry checks: triangle budget, finite coords, valid part/tag ranges, grounded feet, lacquer switch, wide mino & curved bow.
  const gOak = watchArcherGeometry(false), gLac = watchArcherGeometry(true);
  assert(tris(gLac) <= S.nearTris, `watch tris ${tris(gLac)}`);
  assert.deepEqual(Array.from(gLac.attributes.position.array), Array.from(gOak.attributes.position.array));
  const pos = gLac.attributes.position, part = gLac.attributes.aSoldierPart;
  const cOak = gOak.attributes.color.array, cLac = gLac.attributes.color.array;
  let bowChanged = 0;
  const range = () => [Infinity, -Infinity];
  const grow = (r, v) => { r[0] = Math.min(r[0], v); r[1] = Math.max(r[1], v); };
  const cape = { x: range(), y: range(), z: range(), topX: range(), hemX: range() };
  let bowX = range(), bowY = range(), bowZ = range();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    assert(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    const pid = part.getX(i), tag = part.getY(i);
    assert(Number.isInteger(pid) && pid >= 0 && pid <= 10);
    assert(Number.isInteger(tag) && tag >= 0 && tag <= 7);
    if (cOak[i * 3] !== cLac[i * 3] || cOak[i * 3 + 1] !== cLac[i * 3 + 1] || cOak[i * 3 + 2] !== cLac[i * 3 + 2]) {
      assert.equal(tag, 4, 'lacquerBow changes only bow vertices');
      bowChanged++;
    }
    if (tag === 7) {
      grow(cape.x, x); grow(cape.y, y); grow(cape.z, z);
      if (y >= 1.38) grow(cape.topX, x);
      if (y <= .95) grow(cape.hemX, x); // the fringe tips: the hem hangs 0.92 m above the feet before the map's size scales it
    }
    if (tag === 4) { grow(bowX, x); grow(bowY, y); grow(bowZ, z); }
  }
  assert(bowChanged > 0);
  // W2c-45: a straw hat like the scout's, plain dark cloth under the mino, and a mino pale on the shoulders and dark at the
  // hem tier (what an overlook reads).
  const wcol = gLac.attributes.color, wpos = gLac.attributes.position, wpart = gLac.attributes.aSoldierPart;
  const sameColor = (i, hex) => { const c = new THREE.Color(hex); return Math.abs(wcol.getX(i) - c.r) < 1e-6 && Math.abs(wcol.getY(i) - c.g) < 1e-6 && Math.abs(wcol.getZ(i) - c.b) < 1e-6; };
  const lumOf = i => .2126 * wcol.getX(i) + .7152 * wcol.getY(i) + .0722 * wcol.getZ(i);
  const shoulder = [], hem = [], torso = {};
  let hatN = 0;
  for (let i = 0; i < wpos.count; i++) {
    const id = wpart.getX(i), tag = wpart.getY(i), y = wpos.getY(i);
    if (id === 1 && tag === 1) { hatN++; assert(sameColor(i, FIGURE_ART.straw), 'hat is straw'); }
    if (id === 0 && tag === 0 && [.96, 1.18, 1.34].some(l => Math.abs(y - l) < 1e-6)) {
      assert(sameColor(i, FIGURE_ART.clothDark) && wpart.getZ(i) === 0, `torso at ${y.toFixed(2)} m is plain dark cloth, not the soldier's tinted lacing`);
      torso[y.toFixed(2)] = (torso[y.toFixed(2)] || 0) + 1;
    }
    if (tag !== 7) continue;
    (y >= 1.25 ? shoulder : y <= 1.02 ? hem : []).push(lumOf(i));
  }
  assert(hatN > 0, 'watch archer has a hat');
  assert.deepEqual(Object.keys(torso).sort(), ['0.96', '1.18', '1.34'], 'torso rings found');
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  assert(shoulder.length > 0 && hem.length > 0, 'cape has shoulder and hem vertices');
  assert(mean(shoulder) > mean(hem) * 1.4, `pale shoulders (${mean(shoulder).toFixed(3)}) over a dark hem (${mean(hem).toFixed(3)})`);
  // The body must stay inside the cape's upper tier, or its dark cloth shows through the pale shoulders (the map's size draws
  // the body at x1.3 but the cape at its W2c-44 size, so the cape is relatively narrower than the ordinary archer's).
  const outline = y => { // cape cross-section at height y: x and z extents of where its triangles cross that height
    const r = { x: 0, zMin: Infinity, zMax: -Infinity }, idx = gLac.index, n = (idx ? idx.count : wpos.count) / 3, at = k => (idx ? idx.getX(k) : k);
    for (let t = 0; t < n; t++) {
      const v = [at(t * 3), at(t * 3 + 1), at(t * 3 + 2)];
      if (v.some(i => wpart.getY(i) !== 7)) continue;
      for (let e = 0; e < 3; e++) {
        const i = v[e], j = v[(e + 1) % 3], yi = wpos.getY(i), yj = wpos.getY(j);
        if (yi === yj || (yi - y) * (yj - y) > 0) continue;
        const u = (y - yi) / (yj - yi), z = wpos.getZ(i) + (wpos.getZ(j) - wpos.getZ(i)) * u;
        r.x = Math.max(r.x, Math.abs(wpos.getX(i) + (wpos.getX(j) - wpos.getX(i)) * u)); r.zMin = Math.min(r.zMin, z); r.zMax = Math.max(r.zMax, z);
      }
    }
    return r;
  };
  for (const level of [1.34, 1.38]) {
    const body = { x: 0, zMin: Infinity, zMax: -Infinity };
    for (let i = 0; i < wpos.count; i++) {
      if (wpart.getX(i) !== 0 || wpart.getY(i) !== 0 || Math.abs(wpos.getY(i) - level) > 1e-6) continue;
      body.x = Math.max(body.x, Math.abs(wpos.getX(i))); body.zMin = Math.min(body.zMin, wpos.getZ(i)); body.zMax = Math.max(body.zMax, wpos.getZ(i));
    }
    const cape = outline(level);
    assert(body.x > 0 && cape.x > 0, `body and cape found at ${level} m`);
    assert(body.x + .004 <= cape.x && body.zMin - .004 >= cape.zMin && body.zMax + .004 <= cape.zMax,
      `body inside the cape at ${level} m: half-width ${body.x.toFixed(3)} vs ${cape.x.toFixed(3)}, z ${body.zMin.toFixed(3)}..${body.zMax.toFixed(3)} vs ${cape.zMin.toFixed(3)}..${cape.zMax.toFixed(3)}`);
  }
  assert(Math.abs(lowest(gLac, 'archer', 'stand', [3, 5])) < .02, 'watch feet grounded');
  assert(lowest(gLac, 'archer', 'stand') > -.02, 'watch nothing under ground');

  // Size cap: the mino, the stave and the string are built within the default archer's own dimensions, so that the map's
  // size (at most x1.3) draws them at no more than x1.3 of it (measured here, not typed in).
  const base = soldierGeometry(false, null, true, true), bpos = base.attributes.position, bpart = base.attributes.aSoldierPart;
  const baseCape = { x: range(), y: range(), z: range() };
  for (let i = 0; i < bpos.count; i++) {
    if (bpart.getY(i) !== 7) continue;
    grow(baseCape.x, bpos.getX(i)); grow(baseCape.y, bpos.getY(i)); grow(baseCape.z, bpos.getZ(i));
  }
  const ext = r => r[1] - r[0];
  for (const axis of ['x', 'y', 'z']) {
    assert(ext(cape[axis]) <= ext(baseCape[axis]) + 1e-6, `watch mino ${axis} ${ext(cape[axis]).toFixed(3)} m vs default ${ext(baseCape[axis]).toFixed(3)} m (built at x1, the map's size scales it)`);
  }
  assert(ext(cape.x) * S.sizeMax > ext(baseCape.x) * 1.15, `watch mino is wider than the default once drawn at x${S.sizeMax} (${(ext(cape.x) * S.sizeMax).toFixed(3)} vs ${ext(baseCape.x).toFixed(3)} m)`);
  assert(ext(cape.hemX) > ext(cape.topX) * 2.5, `triangular mino flares: neck ${ext(cape.topX).toFixed(2)} -> hem ${ext(cape.hemX).toFixed(2)} m`);
  assert(FIGURE_ART.watchBowRadius <= .013 + 1e-9 && FIGURE_ART.watchStringRadius <= .004 + 1e-9, 'bow stave and string radius within the default (x1 before the map size)');
  assert(ext(bowX) <= 2 * .013 + 1e-6, `bow stave width ${ext(bowX).toFixed(4)} m (x1 before the map size)`);
  assert(ext(bowY) >= S.standHeight, `bow taller than body (${ext(bowY).toFixed(2)} m)`);
  assert(ext(bowY) <= 2.12, `bow not longer than the default before the map size (${ext(bowY).toFixed(2)} m)`);
  assert(ext(bowZ) >= .30, `bow has clear curve depth (${ext(bowZ).toFixed(2)} m)`);
  assert(bowZ[1] < cape.z[0], `bow stands clear in front of cape (${bowZ[1].toFixed(2)} vs ${cape.z[0].toFixed(2)})`);

  // Opt-in view batch and `&archerwatch=0` exact revert.
  const list = [
    { x: -11, y: 32, yaw: 95, kind: 'archer', count: 1, cape: 1, size: 1.3, watch: true },
    { x: 18, y: 100, yaw: 90, kind: 'archer', count: 6, spread: 3.5, form: 'ring' }, // Suwa archer ring
    { x: -5, y: 46, yaw: 33, kind: 'scout', count: 1, cape: 1 }, // Toge caped scout
  ];
  const plainList = list.map(({ watch, ...rest }) => rest);
  const ctxOn = context(list, { search: '?debug=1' });
  const layerOn = createKamakuraSoldiers(ctxOn);
  ctxOn.camera.position.set(5, 30, 15);
  layerOn.update({ dt: .016, time: 0, camera: ctxOn.camera });
  const rOn = globalThis.__kzSoldiers();
  assert.equal(rOn.total, 8);
  assert.equal(rOn.drawn.near, 8);
  assert.equal(rOn.draws, 2, 'near + watch batch');
  assert(rOn.draws <= S.maxDraws);
  assert.equal(rOn.triangles, 7 * tris(soldierGeometry(false)) + tris(gLac));
  assert(ctxOn.scene.getObjectByName('soldiers-watch'), 'watch mesh created only when opted in');
  layerOn.dispose();

  const ctxOff = context(list, { search: '?debug=1&archerwatch=0' });
  const layerOff = createKamakuraSoldiers(ctxOff);
  ctxOff.camera.position.set(5, 30, 15);
  layerOff.update({ dt: .016, time: 0, camera: ctxOff.camera });
  const rOff = globalThis.__kzSoldiers();
  assert.equal(ctxOff.scene.getObjectByName('soldiers-watch'), undefined, 'no watch mesh when archerwatch=0');
  layerOff.dispose();

  const ctxPlain = context(plainList, { search: '?debug=1' });
  const layerPlain = createKamakuraSoldiers(ctxPlain);
  ctxPlain.camera.position.set(5, 30, 15);
  layerPlain.update({ dt: .016, time: 0, camera: ctxPlain.camera });
  const rPlain = globalThis.__kzSoldiers();
  assert.equal(ctxPlain.scene.getObjectByName('soldiers-watch'), undefined, 'default archers never create watch mesh');
  assert.deepEqual(rOff, rPlain, 'archerwatch=0 matches default view identically');
  const pOff = prepareSoldiers(context(list, { search: '?archerwatch=0' })).soldiers;
  const pPlain = prepareSoldiers(context(plainList, { search: '' })).soldiers;
  assert.deepEqual(pOff, pPlain, 'archerwatch=0 matches default prepared soldiers identically');
  layerPlain.dispose();
});

// Review (W2c-44): the watch figure is for the near band only. Beyond farDist it falls back to the default far figure, so a
// map with many watch archers cannot push the far-field triangle count past what the same map holds without `watch`.
test('watch archer: drawn as the watch figure only inside the near band, the default far figure beyond it', () => {
  const list = [{ x: 0, y: 0, yaw: 0, kind: 'archer', count: 1, watch: true }];
  const gLac = watchArcherGeometry(soldierBowLacquered('?debug=1'));
  const run = (cameraZ, search = '?debug=1') => {
    const ctx = context(list, { search });
    const layer = createKamakuraSoldiers(ctx);
    ctx.camera.position.set(0, 20, cameraZ);
    layer.update({ dt: .016, time: 0, camera: ctx.camera });
    const r = globalThis.__kzSoldiers();
    const watchMesh = ctx.scene.getObjectByName('soldiers-watch');
    const out = { drawn: r.drawn, triangles: r.triangles, draws: r.draws, watchCount: watchMesh ? watchMesh.count : 0 };
    layer.dispose();
    return out;
  };
  const near = run(S.farDist - 30), far = run(S.farDist + 30), off = run(S.farDist - 30, '?debug=1&archerwatch=0');
  assert.deepEqual([near.drawn.near, near.drawn.far, near.watchCount, near.triangles], [1, 0, 1, tris(gLac)], 'near band: the watch figure');
  assert.deepEqual([far.drawn.near, far.drawn.far, far.watchCount, far.triangles], [0, 1, 0, tris(soldierGeometry(true, null, true, soldierBowLacquered('?debug=1')))], 'beyond the near band: the default far figure');
  assert.deepEqual([off.drawn.near, off.watchCount, off.triangles], [1, 0, tris(soldierGeometry(false, null, true, soldierBowLacquered('?debug=1')))], '&archerwatch=0: the default near figure');
});

test('Onakage: the final watch cape and bow fit the ordinary archer at the same seed', async () => {
  const { MAP } = await import('../tools/worlds/onakage.mjs');
  const archer = MAP.soldiers.find(s => s.watch);
  assert.ok(archer);
  // (W2c-46) Measured from 10 m: the cap of x1.3 holds near the viewer, where the archer's `far_size` does not apply.
  function measure(search, name, entry = archer) {
    const ctx = context([entry], { search });
    const layer = createKamakuraSoldiers(ctx);
    try {
      ctx.camera.position.set(entry.x, 2, -entry.y + 10);
      layer.update({ dt: 0, camera: ctx.camera });
      const mesh = ctx.scene.getObjectByName(name);
      assert.equal(mesh.count, 1);
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(0, matrix);
      // Undo just the facing direction. The tag for the regular bow also includes the hip quiver.
      const scale = new THREE.Vector3().setFromMatrixScale(matrix);
      const { position, aSoldierPart: part } = mesh.geometry.attributes;
      const cape = new THREE.Box3(), bow = new THREE.Box3();
      const body = { head: new THREE.Box3(), hat: new THREE.Box3(), legs: new THREE.Box3() };
      for (let i = 0; i < position.count; i++) {
        const p = new THREE.Vector3().fromBufferAttribute(position, i).multiply(scale);
        const id = part.getX(i), tag = part.getY(i);
        // The shared mesh also carries the guard's helmet on part 1.
        if (id === 1 && tag === 0) body.head.expandByPoint(p);
        if (id === 1 && tag === 1) body.hat.expandByPoint(p);
        if (id >= 2 && id <= 5) body.legs.expandByPoint(p);
        if (part.getY(i) === 7) cape.expandByPoint(p);
        if (part.getY(i) === 4 && p.x < 0) bow.expandByPoint(p);
      }
      const c = cape.getSize(new THREE.Vector3()), b = bow.getSize(new THREE.Vector3());
      const dimensions = { width: c.x, length: c.y, depth: c.z, stave: b.x, height: b.y };
      for (const [name, box] of Object.entries(body)) {
        const size = box.getSize(new THREE.Vector3());
        for (const axis of ['x', 'y', 'z']) dimensions[name + '.' + axis] = size[axis];
      }
      return dimensions;
    } finally { layer.dispose(); }
  }
  const original = measure('?archerwatch=0&soldiersize=0', 'soldiers-near');
  const watch = measure('', 'soldiers-watch');
  for (const k of Object.keys(watch)) {
    assert.ok(watch[k] > 0 && watch[k] <= original[k] * S.sizeMax + 1e-6, k + ' x' + watch[k] / original[k]);
  }
  const unit = measure('', 'soldiers-watch', { ...archer, size: 1 });
  assert.deepEqual(measure('?soldiersize=0', 'soldiers-watch'), unit);
  // The cape and the stave keep the dimensions they were drawn at in W2c-44 (metres, with this same entry and seed): the
  // body now takes the rest of the size allowance, and these two must not shrink to make room for it.
  const kept = { width: .791382005, length: .650887410, depth: .616210898, stave: .029940376 };
  const differences = [];
  for (const k of Object.keys(watch)) {
    assert.ok(Math.abs(watch[k] - unit[k] * S.sizeMax) < 1e-6, k + ' must scale with size');
    if (k in kept) {
      if (Math.abs(watch[k] / kept[k] - 1) >= .01) differences.push(`${k}: ${kept[k]} -> ${watch[k]} m`);
    } else if (k === 'height') {
      // The bow keeps its curve and length, so it grows with the body: longer than before, still within the cap.
      assert.ok(watch[k] >= 2.079 && watch[k] <= original[k] * S.sizeMax + 1e-6, `bow height ${watch[k]} m`);
    } else {
      assert.ok(Math.abs(watch[k] - original[k] * S.sizeMax) < 1e-6, k + ' must reach the cap');
      assert.ok(Math.abs(unit[k] - original[k]) < 1e-6, `size 1 ${k}: ${unit[k]} vs ordinary ${original[k]} m`);
    }
    // Whatever the map's size, nothing is built larger than the ordinary archer's own dimension.
    assert.ok(unit[k] <= original[k] + 1e-6, `size 1 ${k}: ${unit[k]} vs ordinary ${original[k]} m`);
  }
  assert.deepEqual(differences, []);
});

// (W2c-46, requirement WW31.5) The watch archer may grow with distance up to x1.7 of the ordinary figure, and wears a mino
// pale to its hem.
test('far_size: only on a watch archer, between his size and x1.7; flags archerfar=0 and soldiersize=0 turn it off', () => {
  const w = { x: 0, y: 0, kind: 'archer', watch: true, size: 1.3 };
  assert.equal(validateSoldiers([w])[0].farSize, 1.3, 'defaults to his size');
  assert.equal(validateSoldiers([{ ...w, far_size: 1.7 }])[0].farSize, 1.7);
  for (const bad of [{ ...w, far_size: 1.71 }, { ...w, far_size: 1.2 }, { ...w, far_size: '1.5' }, { ...w, watch: false, far_size: 1.5 },
    { x: 0, y: 0, kind: 'spear', size: 1.3, far_size: 1.5 }]) assert.throws(() => validateSoldiers([bad]), /兵の指定が不正です/);
  assert.equal(S.farSizeMax, 1.7);
  assert.equal(soldierFarSizeEnabled(''), true); assert.equal(soldierFarSizeEnabled('?archerfar=0'), false);
  const grown = search => prepareSoldiers(context([{ ...w, far_size: 1.7 }], { search })).soldiers[0].farScale;
  assert.ok(Math.abs(grown('') - 1.7 / 1.3) < 1e-12);
  assert.equal(grown('?archerfar=0'), 1);
  assert.equal(grown('?soldiersize=0'), 1);
  assert.equal(grown('?archerwatch=0'), 1, 'only the watch figure grows');
  // The ramp: his size up to farSizeNear, the far size from farSizeFar on, smooth and rising between.
  const s = { farScale: 1.7 / 1.3 };
  assert.equal(soldierDistanceScale(s, 0), 1); assert.equal(soldierDistanceScale(s, S.farSizeNear), 1);
  assert.ok(Math.abs(soldierDistanceScale(s, S.farSizeFar) - 1.7 / 1.3) < 1e-12);
  let last = 1;
  for (let d = S.farSizeNear; d <= S.farSizeFar; d += .5) { const k = soldierDistanceScale(s, d); assert(k >= last - 1e-12); last = k; }
  assert.equal(soldierDistanceScale({ farScale: 1 }, 100), 1);
  assert(S.farSizeNear >= 20, 'at the rock (6 to 13 m) he is drawn at x1.3');
});

test('Onakage: the watch archer is x1.3 near the viewer and at most x1.7 of the ordinary archer from the overlook', async () => {
  const { MAP } = await import('../tools/worlds/onakage.mjs');
  const archer = MAP.soldiers.find(e => e.watch);
  assert.equal(archer.far_size, 1.7);
  const scaleAt = (dist, search = '') => {
    const ctx = context([archer], { search });
    const layer = createKamakuraSoldiers(ctx);
    try {
      ctx.camera.position.set(archer.x, 2.9, -archer.y + dist);
      layer.update({ dt: 0, camera: ctx.camera });
      const mesh = ctx.scene.getObjectByName('soldiers-watch'), m = new THREE.Matrix4();
      assert.equal(mesh.count, 1);
      mesh.getMatrixAt(0, m);
      return new THREE.Vector3().setFromMatrixScale(m).y;
    } finally { layer.dispose(); }
  };
  const placed = prepareSoldiers(context([archer], { search: '' })).soldiers[0].scale;
  const ordinary = placed / archer.size; // the same seed's height variation at size 1
  assert.ok(Math.abs(scaleAt(10) - placed) < 1e-6, 'x1.3 at 10 m');
  assert.ok(Math.abs(scaleAt(S.farSizeNear - 1) - placed) < 1e-6, 'x1.3 just inside the ramp');
  // The overlook stands 58 m from him.
  const far = scaleAt(58);
  assert.ok(Math.abs(far / ordinary - 1.7) < 1e-6 && far / ordinary <= S.farSizeMax + 1e-9, `x${far / ordinary} from the overlook`);
  assert.ok(Math.abs(scaleAt(58, '?archerfar=0') - placed) < 1e-6, '&archerfar=0: his size at every distance');
  const mid = scaleAt(35);
  assert(mid > placed && mid < far, 'between the two inside the ramp');
});

test('bright mino: pale straw to the hem with darker straw streaks, only the fringe dark; minobright=0 keeps W2c-45', () => {
  assert.equal(soldierMinoBright(''), true); assert.equal(soldierMinoBright('?minobright=0'), false);
  const lum = hex => { const c = new THREE.Color(hex); return .2126 * c.r + .7152 * c.g + .0722 * c.b; };
  const tiers = g => {
    const col = g.attributes.color, pos = g.attributes.position, part = g.attributes.aSoldierPart, out = { shoulder: [], hem: [], dark: 0, n: 0 };
    for (let i = 0; i < pos.count; i++) {
      if (part.getY(i) !== 7) continue;
      const y = pos.getY(i), l = .2126 * col.getX(i) + .7152 * col.getY(i) + .0722 * col.getZ(i);
      out.n++;
      if (Math.abs(l - lum(FIGURE_ART.minoDark)) < 1e-6) out.dark++;
      if (y >= 1.25) out.shoulder.push(l); else if (y <= 1.02 && y > 1.0) out.hem.push(l);
    }
    return out;
  };
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const old = tiers(watchArcherGeometry(true, false)), bright = tiers(watchArcherGeometry(true, true));
  assert.equal(bright.n, old.n, 'the same mino shape');
  assert(mean(bright.hem) > mean(old.hem) * 1.5, `hem tier straw (${mean(bright.hem).toFixed(3)}) not dark (${mean(old.hem).toFixed(3)})`);
  assert(mean(bright.shoulder) > mean(old.shoulder), 'shoulders paler than W2c-45');
  assert(mean(bright.shoulder) > mean(bright.hem), 'still paler on the shoulders: two tiers of straw');
  assert(bright.dark > 0 && bright.dark < old.dark, 'only the fringe notches stay dark');
  assert(lum(FIGURE_ART.minoBright) > lum(FIGURE_ART.minoLight));
  // Geometry identical apart from the colours.
  const a = watchArcherGeometry(true, false), b = watchArcherGeometry(true, true);
  assert.deepEqual(Array.from(a.attributes.position.array), Array.from(b.attributes.position.array));
});
