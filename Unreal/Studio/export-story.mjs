import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { CAST, MODELS } from '../../dist/valley/campaign-story.js';
import { encounters } from './encounters.mjs';
import { readStop } from './story.mjs';

export const sceneFile = new URL('../Generated/kamakura-escape/scene.json', import.meta.url);
const destination = new URL('../Zanka/Content/Zanka/Data/story_prologue.json', import.meta.url);

export function exportStory({ story, sites, places, route }, cast = CAST, models = MODELS) {
  // Re-resolve opening references and compare every line, including order and pauses.
  const expected = readStop({ places: places.map(({ name, east: x, north: y }) => ({ name, x, y })) });
  assert.deepEqual(story, expected, 'story differs from the Web prologue');
  const seen = new Set();
  const hasText = value => typeof value === 'string' && value.trim().length > 0;
  function checkLines(lines) {
    assert(lines.length > 0, 'empty dialogue');
    for (const { who, text, pause } of lines) {
      assert(hasText(cast[who]), 'missing speaker ' + who);
      assert(hasText(text), 'missing text');
      assert(pause === undefined || (Number.isFinite(pause) && pause > 0), 'invalid pause');
    }
  }
  function checkLocation({ east, north, up }) {
    assert([east, north, up].every(Number.isFinite), 'invalid location');
  }
  checkLines(story.travel);
  checkLines(story.arrival);
  assert.equal(new Set(sites.map(s => s.id)).size, sites.length, 'duplicate site');
  checkLocation(sites.find(s => s.id === 'spawn'));
  for (const point of [...story.points, story.exit]) {
    assert(!seen.has(point.id) && (point.after ?? []).every(id => seen.has(id)), 'invalid prerequisite');
    seen.add(point.id);
    checkLines(point.lines);
    const site = sites.find(s => s.id === point.id);
    assert(site, 'missing site ' + point.id);
    checkLocation(site);
    assert.deepEqual([site.east, site.north, site.radius_m], [...point.en, point.r]);
    assert(point.r > 0 && hasText(point.label));
    const ids = (point.npcs ?? []).map(n => n.id);
    assert.deepEqual((site.npcs ?? []).map(n => n.id), ids, 'missing or unexpected NPC');
    for (const npc of site.npcs ?? []) {
      checkLocation(npc);
      assert(hasText(cast[npc.id]) && hasText(models[npc.id]), 'missing NPC ' + npc.id);
    }
    assert((point.joins ?? []).every(id => ids.includes(id)), 'unknown follower');
  }
  for (const b of story.banter) {
    assert(seen.has(b.after) && Number.isFinite(b.delay) && b.delay >= 0, 'invalid banter');
    checkLines(b.lines);
  }
  return JSON.stringify({ schema: 'zanka-story/1', cast, models, story, sites,
    encounters: encounters(route, sites) }, null, 2) + '\n';
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const output = exportStory(JSON.parse(await readFile(sceneFile, 'utf8')));
  await mkdir(new URL('.', destination), { recursive: true });
  await writeFile(destination, output);
}
