// W2c-40: log piles drawn in wood colours (brown sides, pale cut ends); &logwood=0 draws them as on main.
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareSets } from '../dist/valley/kamakura-sets.js';
import { SETS_ART, LOG_ROLES_PLAIN, buildSetsGeometries, setsLogWood } from '../dist/valley/kamakura-sets-kit.js';

const flatTerrain = { bounds: { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 }, heightAt: () => 5, waterAt: () => 0, slopeAt: () => 0, walkable: () => true };
const source = () => ({
  schema: 'kz-sets/0.1',
  items: [
    { type: 'lumber', x: 0, y: 0, yaw: 30, length: 5, count: 12 },
    { type: 'lookout', x: 12, y: 0, yaw: 180, height: 2, size: [4, 3] },
    { type: 'shed', x: 24, y: 0, roof: 'board' },
    { type: 'bales', x: 36, y: 0, count: 10 },
  ],
});
// The plan as main made it: log parts in woodPale with clothShade ends.
const asMain = plan => {
  const back = r => ({ ...r, role: LOG_ROLES_PLAIN[r.role] ?? r.role, ...(r.capRole ? { capRole: LOG_ROLES_PLAIN[r.capRole] ?? r.capRole } : {}) });
  return { ...plan, solids: plan.solids.map(back), farSolids: plan.farSolids.map(back) };
};
const colours = g => Array.from(g.attributes.color.array);

test('the flag is on unless logwood=0', () => {
  assert.equal(setsLogWood(''), true);
  assert.equal(setsLogWood('?logwood=1'), true);
  assert.equal(setsLogWood('?a=1&logwood=0'), false);
});

test('log parts use their own roles, and only log parts', () => {
  const plan = prepareSets(source(), flatTerrain);
  const logParts = [...plan.solids, ...plan.farSolids].filter(r => r.role === 'logSide' || r.role === 'logEnd' || r.capRole === 'logEnd');
  assert(logParts.length > 12);
  assert(logParts.every(r => r.type === 'lumber'));
  assert(SETS_ART.palette.logSide && SETS_ART.palette.logEnd);
});

// Pinned from main, so that neither the mapping nor the two colours it falls back to can move with the code under test.
test('the roles logwood=0 falls back to, and their colours, are the ones main used', () => {
  assert.deepEqual({ ...LOG_ROLES_PLAIN }, { logSide: 'woodPale', logEnd: 'clothShade' });
  const near = (a, b) => a.length === 3 && a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  assert(near(SETS_ART.palette.woodPale, [0.444271294082367, 0.3517353634037007, 0.21339864335049008]));
  assert(near(SETS_ART.palette.clothShade, [0.5209955732043543, 0.4793201831008268, 0.38132601143253014]));
});

test('logwood=0 draws exactly the colours main drew', () => {
  const plan = prepareSets(source(), flatTerrain);
  const off = buildSetsGeometries(plan, { logWood: false }), main = buildSetsGeometries(asMain(plan));
  assert.deepEqual(colours(off.solidNear), colours(main.solidNear));
  assert.deepEqual(colours(off.solidFar), colours(main.solidFar));
  assert.deepEqual(Array.from(off.solidNear.attributes.position.array), Array.from(main.solidNear.attributes.position.array));
});

test('with the flag on, the logs are brown with paler ends, and nothing else changes', () => {
  const plan = prepareSets(source(), flatTerrain);
  const on = buildSetsGeometries(plan), main = buildSetsGeometries(asMain(plan));
  const a = colours(on.solidNear), b = colours(main.solidNear);
  assert.equal(a.length, b.length);
  // Vertices of the other items keep their colours: the changed ones are all logs.
  const logVerts = new Set();
  let v = 0;
  for (const r of plan.solids) {
    const g = buildSetsGeometries({ ...plan, solids: [r], farSolids: [] }).solidNear;
    const n = g ? g.attributes.position.count : 0;
    if (r.type === 'lumber') for (let i = 0; i < n; i++) logVerts.add(v + i);
    v += n;
  }
  let changed = 0;
  for (let i = 0; i < a.length / 3; i++) {
    const same = a[i * 3] === b[i * 3] && a[i * 3 + 1] === b[i * 3 + 1] && a[i * 3 + 2] === b[i * 3 + 2];
    if (!same) { changed++; assert(logVerts.has(i), `vertex ${i} is not a log`); }
  }
  assert(changed > 0);
  const [sr, sg, sb] = SETS_ART.palette.logSide, [er, eg, eb] = SETS_ART.palette.logEnd;
  assert(sr > sb * 1.5, 'log sides are warm brown');
  assert(er + eg + eb > (sr + sg + sb) * 2, 'cut ends are much paler than the sides');
});
