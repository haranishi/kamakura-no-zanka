import assert from 'node:assert/strict';

const fights = [
  { id: 'descent', after: 'elder', to: 'stragglers', fraction: .55, count: 1, hint: true },
  { id: 'return', after: 'stragglers', to: 'exit', fraction: .45, count: 2, hint: false },
];
const objective = '行く手の兵を退ける';
const controls = '斬る：左クリック／RB　受ける：Q／LB　転がる：スペース／X';

function leg(route, from, to) {
  assert(from !== to, 'empty encounter leg');
  const step = Math.sign(to - from);
  const segments = [];
  let length = 0;
  for (let i = from; i !== to; i += step) {
    const a = route[i], b = route[i + step];
    const de = b[0] - a[0], dn = b[1] - a[1], up = b[2] - a[2];
    const distance = Math.hypot(de, dn, up);
    if (!distance) continue;
    const flat = Math.hypot(de, dn);
    assert(flat > 0, 'vertical encounter segment');
    segments.push({ a, b, start: length, distance, east: de / flat, north: dn / flat });
    length += distance;
  }
  function sample(metres, side = 0) {
    assert(metres >= 0 && metres <= length, 'encounter outside route');
    const { a, b, start, distance, east, north } = segments.find(s => metres < s.start + s.distance)
      ?? segments.at(-1);
    const t = (metres - start) / distance;
    const at = i => a[i] + (b[i] - a[i]) * t;
    // 道の端に人物の半幅を残す。方位は北から時計回り。
    const offset = side * Math.max(0, Math.min(1.2, at(3) / 2 - .34));
    const bearing = (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
    return { east: at(0) + offset * north, north: at(1) - offset * east, up: at(2), bearing };
  }
  return { length, sample };
}

export function encounters(route, sites) {
  assert(Array.isArray(route) && route.every(p => Array.isArray(p) && p.length === 4
    && p.every(Number.isFinite) && p[3] > 0), 'invalid encounter route');
  function index(id) {
    const i = sites.find(site => site.id === id)?.route_index;
    assert(Number.isInteger(i) && i >= 0 && i < route.length, 'missing route index ' + id);
    return i;
  }
  return fights.map(({ id, after, to, fraction, count, hint }) => {
    const { length, sample } = leg(route, index(after), index(to));
    const at = fraction * length;
    const { east, north, up } = sample(at);
    const foes = Array.from({ length: count }, (_, i) => {
      const p = sample(at + 9 + 2 * i, i ? -1 : 1);
      return { ...p, bearing: (p.bearing + 180) % 360 };
    });
    return { id, after, objective, hint, ...(hint && { hint_text: controls }),
      center: { east, north, up }, radius_m: 14, retry: sample(at - 12), foes };
  });
}
