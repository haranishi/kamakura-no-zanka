import test from 'node:test';
import assert from 'node:assert/strict';
import { CAST, MODELS } from '../../dist/valley/campaign-story.js';
import { encounters } from '../Studio/encounters.mjs';
import { exportStory } from '../Studio/export-story.mjs';
import { makeStage } from '../Studio/stage.mjs';

const worlds = process.env.KZ_WORLDS_DIR;
const real = { skip: !worlds && 'KZ_WORLDS_DIR is unset' };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8);
const sites = [
  { id: 'elder', route_index: 1 },
  { id: 'stragglers', route_index: 4 },
  { id: 'exit', route_index: 0 },
];
const route = [[-40, 0, 0, 4], [0, 0, 0, 4], [30, 0, 0, 4], [30, 0, 0, 4], [30, 70, 0, 4]];

test('往路は年寄りから100mの55%、帰路は寺から140mの45%', () => {
  const [down, back] = encounters(route, sites);
  assert.deepEqual([down.id, down.after, down.foes.length, down.hint], ['descent', 'elder', 1, true]);
  assert.deepEqual([back.id, back.after, back.foes.length, back.hint], ['return', 'stragglers', 2, false]);
  assert.equal(down.hint_text, '斬る：左クリック／RB　受ける：Q／LB　転がる：スペース／X');
  assert.equal(back.hint_text, undefined);
  for (const fight of [down, back]) {
    assert.equal(fight.radius_m, 14);
    assert.equal(fight.objective, '行く手の兵を退ける');
    near(fight.center.east, 30);
    near(fight.retry.east, 30);
  }
  near(down.center.north, 25);
  near(back.center.north, 7);
  near(down.retry.north, 13);
  near(back.retry.north, 19);
  near(down.retry.bearing, 0);
  near(back.retry.bearing, 180);
  near(down.foes[0].north, 34);
  near(down.foes[0].bearing, 180);
  // 帰路の兵は角を曲がった先なので、北へ向かず東を向く。
  for (const [i, foe] of back.foes.entries()) {
    near(foe.east, 28 - i * 2);
    near(foe.north, i ? -1.2 : 1.2);
    near(foe.bearing, 90);
  }
});

test('斜面の実長で高さも補間し、狭い道では左右の振りを抑える', () => {
  const slope = [[-40, 0, 0, 1], [0, 0, 0, 1], [0, 36, 48, 1], [10, 36, 48, 1], [40, 36, 48, 1]];
  const [down, back] = encounters(slope, sites);
  near(down.center.north, 33);
  near(down.center.up, 44);
  near(down.retry.north, 43 * .6);
  near(down.retry.up, 43 * .8);
  near(down.foes[0].east, 4);
  near(down.foes[0].up, 48);
  near(down.foes[0].bearing, 270);
  assert.ok(Math.abs(down.foes[0].north - 36) < .5);
  assert.ok(back.foes[0].east * back.foes[1].east < 0);
  for (const foe of back.foes) assert.ok(Math.abs(foe.east) < .5);
});

test('同じ入力を変えずに同じ結果を返し、配置できない区間を拒む', () => {
  const copy = structuredClone({ route, sites });
  const first = encounters(route, sites);
  assert.deepEqual({ route, sites }, copy);
  assert.deepEqual(first, encounters(copy.route, copy.sites));
  assert.throws(() => encounters(route, sites.slice(0, 2)), /route index/);
  assert.throws(() => encounters(route.map(([e, n]) => [e / 10, n / 10, 0, 2]), sites), /outside route/);
});

test('実データの台本と配置を保ち、戦いを2件足す', real, async () => {
  const scene = await makeStage(worlds, 'kamakura-escape');
  const { encounters: fights, ...previous } = JSON.parse(exportStory(scene));
  assert.deepEqual(fights.map(f => [f.id, f.foes.length]), [['descent', 1], ['return', 2]]);
  assert.deepEqual(previous, { schema: 'zanka-story/1', cast: CAST, models: MODELS,
    story: scene.story, sites: scene.sites });
});
