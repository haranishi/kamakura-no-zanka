import test from 'node:test';
import assert from 'node:assert/strict';
import { BRIDGES, deckHeight } from '../../dist/valley/kamakura-bridges.js';
import { liftDecks } from '../Studio/waterfront.mjs';

// 南へ流れる幅 10 m の川。岸は高さ 3 m で、橋は東西に架かる。
const terrain = { heightAt: x => Math.abs(x) >= 5.5 ? 3 : -1 };
const river = (north, south) => ({ xy_m: [[0, 20], [0, -20]], width_m: [10, 10], water_elev_m: [north, south] });
const site = () => {
  const s = { road: 'test', x: 0, z: 0, ux: 1, uz: 0, width: 4.5, span: 12, left: -6, right: 6, start: -6, end: 6,
    startY: 3, endY: 3, deck: 3, rise: .36, piers: [{ u: 0, v: -1.9, top: 3.22 }] };
  return s;
};
const lift = BRIDGES.bankClearance + BRIDGES.thickness;

test('a deck already clear of the water stays as the Web map has it', () => {
  const s = site();
  liftDecks([s], [river(2, 2)], terrain);
  assert.deepEqual(s, site());
});

test('a deck over a steep river clears the water at its upstream edge', () => {
  const s = site();
  liftDecks([s], [river(6, 0)], terrain);
  const upstream = 3 + 6 / 40 * (s.width / 2);
  assert.ok(Math.abs(s.deck - upstream - lift) < 1e-9, `deck ${s.deck}`);
  // 両端は地面に着き、坂は決まりの傾きを超えない。
  for (const [end, bank] of [['start', 'left'], ['end', 'right']]) {
    assert.equal(deckHeight(s, s[end]), 3);
    assert.ok((s.deck - 3) / Math.abs(s[end] - s[bank]) <= Math.tan(BRIDGES.rampDeg * Math.PI / 180) + 1e-9);
  }
  assert.ok(s.start < -6 && s.end > 6);
  assert.equal(s.piers[0].top, deckHeight(s, 0) - BRIDGES.thickness);
  assert.ok(s.minX <= s.start && s.maxX >= s.end && s.minZ < -s.width / 2 && s.maxZ > s.width / 2);
});
