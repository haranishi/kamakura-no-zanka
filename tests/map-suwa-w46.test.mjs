// W2c-46 (requirement WW31): Suwa's camp banners, the boats by the landing and the switchback's colour, as the overlook must read them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../tools/worlds/suwa.mjs';
import { decodeSets } from '../dist/valley/kamakura-sets.js';
import { decodeWorks, WORKS as W } from '../dist/valley/kamakura-works.js';
import { validateBlueprint } from '../tools/lib/map-validate.mjs';
import { distPointToSegment } from '../tools/lib/map-geometry.mjs';

test('the six camp banners are 6 m and carry the crest of two dark bars; they keep their places', () => {
  const banners = MAP.sets.items.filter(i => i.type === 'banner');
  assert.deepEqual(banners.map(b => [b.x, b.y]), [[24, 76], [32, 76], [12, 100], [48, 118], [11, 122], [44, 84]]);
  for (const b of banners) {
    assert.equal(b.height, 6, `banner at (${b.x}, ${b.y})`);
    assert.equal(b.crest, 'hikiryo');
  }
  assert.deepEqual(decodeSets(MAP.sets).items.filter(i => i.type === 'banner').map(i => i.crest), Array(6).fill('hikiryo'));
});

test('the four boats in the window by the landing are drawn half as large again, in the places they had', () => {
  const window = MAP.works.moorings.filter(m => m.yaw_deg === 318);
  assert.deepEqual(window.map(m => [m.x, m.y]), [[-55, 220], [-46, 220], [-52, 236], [-40, 201]]);
  for (const m of window) assert.equal(m.size, 1.5);
  assert.ok(1.5 <= W.boatSizeMax);
  const decoded = decodeWorks(MAP.works).moorings;
  assert.equal(decoded.length, MAP.works.moorings.length);
  // At that size no two of the four touch (the hulls are 11.25 m long and 2.7 m wide), nor the landing's last deck.
  const L = W.boatLength * 1.5, Wd = W.boatWidth * 1.5, a = (318 * Math.PI) / 180;
  const axis = [Math.sin(-a + Math.PI) * -1, Math.cos(-a + Math.PI)]; // the hull's long axis in (east, north)
  const along = (p, q) => (q[0] - p[0]) * axis[0] + (q[1] - p[1]) * axis[1], across = (p, q) => (q[0] - p[0]) * axis[1] - (q[1] - p[1]) * axis[0];
  for (const [i, m] of window.entries()) {
    for (const n of window.slice(i + 1)) {
      const p = [m.x, m.y], q = [n.x, n.y];
      assert.ok(Math.abs(along(p, q)) > L || Math.abs(across(p, q)) > Wd, `boats at ${p} and ${q} touch`);
    }
    // Even pointing straight at a deck, a hull's half length and the deck's half width leave it clear of every pier.
    for (const pier of MAP.works.piers) {
      for (let k = 1; k < pier.xy_m.length; k++) {
        const [ax, ay] = pier.xy_m[k - 1], [bx, by] = pier.xy_m[k];
        const d = distPointToSegment(m.x, m.y, ax, ay, bx, by).dist;
        assert.ok(d > L / 2 + pier.width_m / 2, `boat at (${m.x}, ${m.y}) is ${d.toFixed(1)} m from ${pier.id}`);
      }
    }
  }
});

test('the switchback is painted 25 percent darker than the road colour, and the validator keeps tone in 0.4 to 1', () => {
  const track = MAP.tracks.find(t => t.id === 'switchback');
  assert.equal(track.tone, 0.75);
  const bad = tone => { const bp = structuredClone(MAP); bp.tracks[0].tone = tone; return () => validateBlueprint(bp); };
  assert.throws(bad(0.3), /tracks\[0\]\.tone/);
  assert.throws(bad(1.1), /tracks\[0\]\.tone/);
});
