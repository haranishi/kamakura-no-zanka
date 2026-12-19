// W2c-46 (requirement WW31): Suwa's camp banners, the boats by the landing and the switchback's colour, as the overlook must read them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../tools/worlds/suwa.mjs';
import { decodeSets } from '../dist/valley/kamakura-sets.js';
import { decodeWorks, WORKS as W } from '../dist/valley/kamakura-works.js';
import { validateBlueprint } from '../tools/lib/map-validate.mjs';
import { distPointToSegment, polySignedDistance } from '../tools/lib/map-geometry.mjs';

test('the six camp banners are 6 m and carry the crest of two dark bars; they keep their places', () => {
  const banners = MAP.sets.items.filter(i => i.type === 'banner');
  assert.deepEqual(banners.map(b => [b.x, b.y]), [[24, 76], [32, 76], [12, 100], [48, 118], [11, 122], [44, 84]]);
  for (const b of banners) {
    assert.equal(b.height, 6, `banner at (${b.x}, ${b.y})`);
    assert.equal(b.crest, 'hikiryo');
  }
  assert.deepEqual(decodeSets(MAP.sets).items.filter(i => i.type === 'banner').map(i => i.crest), Array(6).fill('hikiryo'));
});

test('the window by the landing holds two craft with masts (sail), a row apart, clear of the landing', () => {
  const window = MAP.works.moorings.filter(m => m.yaw_deg === 318);
  assert.deepEqual(window.map(m => [m.x, m.y, m.kind, m.size]), [[-52, 240, 'sail', undefined], [-57, 222, 'sail', undefined]]);
  const decoded = decodeWorks(MAP.works).moorings;
  assert.equal(decoded.length, MAP.works.moorings.length);
  // Hulls as drawn: a sail craft is W.sailWidth by W.sailLength. They do not touch each other, and none touches a pier even
  // when it points straight at a deck (its half length and the deck's half width keep it clear).
  const a = (318 * Math.PI) / 180, axis = [Math.sin(-a + Math.PI) * -1, Math.cos(-a + Math.PI)]; // long axis in (east, north), up to sign
  const along = (p, q) => (q[0] - p[0]) * axis[0] + (q[1] - p[1]) * axis[1], across = (p, q) => (q[0] - p[0]) * axis[1] - (q[1] - p[1]) * axis[0];
  const [first, second] = window.map(m => [m.x, m.y]);
  assert.ok(Math.abs(along(first, second)) > W.sailLength || Math.abs(across(first, second)) > W.sailWidth, 'the two craft touch');
  const basin = MAP.terrain.find(t => t.op === 'basin');
  for (const m of window) {
    assert(polySignedDistance(m.x, m.y, basin.poly) < -W.sailLength / 2, `craft at (${m.x}, ${m.y}) is not clear of the shore`);
    for (const pier of MAP.works.piers) {
      for (let j = 1; j < pier.xy_m.length; j++) {
        const [ax, ay] = pier.xy_m[j - 1], [bx, by] = pier.xy_m[j];
        const d = distPointToSegment(m.x, m.y, ax, ay, bx, by).dist;
        assert.ok(d > W.sailLength / 2 + pier.width_m / 2, `craft at (${m.x}, ${m.y}) is ${d.toFixed(1)} m from ${pier.id}`);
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
