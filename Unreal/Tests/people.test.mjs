import test from 'node:test';
import assert from 'node:assert/strict';
import { PEOPLE_ROLES } from '../../dist/valley/kamakura-people.js';
import { buildStage } from '../Studio/stage.mjs';

const worlds = process.env.KZ_WORLDS_DIR;
const real = { skip: !worlds && 'KZ_WORLDS_DIR is unset' };

for (const map of ['kamakura-escape', 'suwa']) {
  test(`${map} の人は、置く人数と同じで、役と道筋を持つ`, real, async () => {
    const { scene: { dressing }, people: { routes, people } } = await buildStage(worlds, map, 65);
    assert.deepEqual(people.filter(p => !p.crowd).map(p => p.id), dressing.people.map(p => p.id));
    assert.equal(new Set(people.map(p => p.id)).size, people.length);
    const counts = {};
    for (const { group, crowd } of people) if (crowd) counts[group] = (counts[group] ?? 0) + 1;
    assert.deepEqual(counts, Object.fromEntries(dressing.crowds.map(c => [c.group, c.count])));
    const used = new Set();
    for (const p of people) {
      assert.ok([...PEOPLE_ROLES, 'traveller'].includes(p.role), p.role);
      assert.ok([p.east, p.north, p.up, p.bearing, p.phase_s, p.scale].every(Number.isFinite), p.id);
      assert.equal(!!p.route, ['walker', 'child', 'traveller'].includes(p.role), p.id);
      assert.equal('speed_mps' in p, p.role === 'traveller', p.id);
      if (!p.route) continue;
      const points = routes[p.route];
      assert.ok(points.every(q => q.length === 3 && q.every(Number.isFinite)), p.route);
      used.add(p.route);
      const lengths = points.slice(1).map((b, i) => Math.hypot(b[0] - points[i][0], b[1] - points[i][1]));
      const total = lengths.reduce((a, b) => a + b, 0);
      // 道筋は 1m おきの点なので、曲がり角のぶんだけ短くなる。
      assert.ok(total <= p.length_m + 1e-6 && total > p.length_m * .99, p.id);
      // 旅をする人のほかは、道筋の上から始まる。
      if (p.role !== 'traveller') assert.ok(points.some(q => Math.hypot(q[0] - p.east, q[1] - p.north) < 1.01), p.id);
    }
    assert.equal(used.size, Object.keys(routes).length);
    // 子を連れた人は、同じ道を歩く。
    for (const p of people) if (p.guardian) assert.equal(people.find(q => q.id === p.guardian).route, p.route);
  });
}
