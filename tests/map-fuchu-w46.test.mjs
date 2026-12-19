// W2c-46 (requirement WW31): fuchu's market, camp banners, the five by the loaded cart and the paddies' rim, as the overlook
// must read them (checklist ⑧5 and ⑧13).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../tools/worlds/fuchu.mjs';

const ov = MAP.meta.overlook;
const items = MAP.sets.items;
const bearingTo = (x, y) => ((Math.atan2(ov.east - x, ov.north - y) * 180) / Math.PI + 360) % 360;
const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('the market: raked cloth awnings turned toward the overlook, striped in indigo and linen, every other one plain on the east', () => {
  const stalls = items.filter(i => i.type === 'tent' && (i.style === 'market' || i.style === 'shade'));
  assert.equal(stalls.length, 7, 'the seven stalls of the market');
  assert(stalls.filter(i => i.style === 'market').length >= 5);
  for (const s of stalls) {
    assert(s.size[0] >= 5, 'wider than the old 4 m stalls');
    // At most 40 degrees off the overlook (the flat stalls stood side on, 85 to 100 degrees off).
    assert(turn(s.yaw, bearingTo(s.x, s.y)) <= 40, `stall at (${s.x}, ${s.y}) yaw ${s.yaw}`);
  }
  // No two neighbours in the east row alike, so that the row does not read as one chequered board.
  const east = stalls.filter(s => s.size[1] < 3).sort((a, b) => a.y - b.y);
  assert(east.length >= 4);
  for (let i = 1; i < east.length; i++) assert.notEqual(east[i].style, east[i - 1].style);
  // The shops' own awnings stay as they were.
  assert(items.some(i => i.type === 'tent' && i.style === 'awning'));
});

test('the camp banners carry the two bars and stand clear of the gate, the palisade and the tents', () => {
  const banners = items.filter(i => i.type === 'banner');
  assert.equal(banners.length, 2);
  const gate = items.find(i => i.type === 'gate');
  const wall = MAP.sets.walls.find(w => w.type === 'palisade').xy_m;
  const toSegment = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  for (const b of banners) {
    assert.equal(b.crest, 'hikiryo');
    assert(b.height <= 5, 'short enough that the cloth stays below the back palisade from the overlook');
    assert(Math.hypot(b.x - gate.x, b.y - gate.y) >= 6, `banner (${b.x}, ${b.y}) away from the gate`);
    const d = Math.min(...wall.slice(1).map((q, i) => toSegment([b.x, b.y], wall[i], q)));
    assert(d >= 2.5, `banner (${b.x}, ${b.y}) ${d.toFixed(1)} m from the palisade`);
    for (const t of items.filter(i => i.type === 'tent' && i.style === 'ridge')) {
      assert(Math.hypot(b.x - t.x, b.y - t.y) >= 4, `banner (${b.x}, ${b.y}) clear of the tent at (${t.x}, ${t.y})`);
    }
  }
});

test('the group of five stands clear of the loaded cart on the west verge, on the other half of the road', () => {
  const cart = items.find(i => i.type === 'cart' && i.y < 30);
  const group = MAP.soldiers.find(s => s.count === 5 && s.kind === 'scout' && s.y < 30);
  assert(Math.hypot(group.x - cart.x, group.y - cart.y) >= 6, `${Math.hypot(group.x - cart.x, group.y - cart.y).toFixed(1)} m`);
  assert(group.x > cart.x + 5, 'east of the cart');
});

test('the paddies ask for the rim', () => {
  assert.deepEqual(MAP.meta.paddy, { water: true, rows_m: 0.25, depth_m: 0.1, rim: true });
});
