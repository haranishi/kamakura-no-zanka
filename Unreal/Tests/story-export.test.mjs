import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CAST, MODELS } from '../../dist/valley/campaign-story.js';
import { encounters } from '../Studio/encounters.mjs';
import { exportStory, sceneFile } from '../Studio/export-story.mjs';

const scene = existsSync(sceneFile) && JSON.parse(readFileSync(sceneFile, 'utf8'));
const options = { skip: scene ? false : 'scene.json not generated' };
test('deterministic Web and scene export', options, () => {
  const { story, sites, route } = scene;
  const output = exportStory(scene);
  assert.equal(output, exportStory(JSON.parse(readFileSync(sceneFile, 'utf8'))));
  assert.deepEqual(JSON.parse(output), { schema: 'zanka-story/1', cast: CAST, models: MODELS, story, sites,
    encounters: encounters(route, sites) });
  // 上の比較は同じ関数どうしなので、空を返しても通る。中身が在ることを別に確かめる。
  assert.deepEqual(JSON.parse(output).encounters.map(({ id, after, foes }) => [id, after, foes.length]),
    [['descent', 'elder', 1], ['return', 'stragglers', 2]]);
});

for (const [name, mutate] of Object.entries({
  line: s => s.story.points[0].lines.pop(),
  reference: s => delete s.story.arrival.find(l => l.ref).ref,
  prerequisite: s => s.story.exit.after.push('unknown'),
  speaker: s => delete s.cast[s.story.banter[0].lines[0].who],
  model: s => delete s.models[s.story.points[0].npcs[0].id],
  NPC: s => s.sites.find(site => site.npcs).npcs.pop(),
  coordinate: s => delete s.sites.find(site => site.npcs).npcs[0].up,
})) {
  test('reject missing ' + name, options, () => {
    const { story, sites, places, route } = scene;
    const copy = structuredClone({ story, sites, places, route, cast: CAST, models: MODELS });
    // 欠けの無い写しは通る。通らないなら、下の拒否は別の理由で起きている。
    exportStory(copy, copy.cast, copy.models);
    mutate(copy);
    assert.throws(() => exportStory(copy, copy.cast, copy.models), assert.AssertionError);
  });
}
