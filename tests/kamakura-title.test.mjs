import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateMeta } from '../dist/valley/kamakura-data.js';
import { validateTitle, walkingPlaceName } from '../dist/valley/kamakura-title.js';
import { createKamakuraHUD } from '../dist/valley/hud-kamakura.js';
import { fixture } from './helpers/kamakura-fixture.mjs';

const source = name => fs.readFileSync(new URL(`../dist/valley/${name}`, import.meta.url), 'utf8');

test('meta.title validates 1..20 code points and rejects empty, blank, long or non-string values', () => {
  validateTitle(undefined);
  for (const title of ['湖', '山湖の里', 'A', 'あ'.repeat(20), '諏訪 湖畔']) {
    const f = fixture(); f.meta.title = title;
    assert.equal(validateMeta(f.meta), f.meta);
    assert.equal(walkingPlaceName(f.meta), title);
  }
  // One line of the screen and a spoken label: no line break, tab, control character or direction mark, no space at an end.
  for (const bad of ['', '   ', 'あ'.repeat(21), null, 42, true, {}, [], '湖\n山', '湖\t山', ' 湖', '湖 ', '\u3000湖', '湖\u202e山', '湖\u0000', '湖\u2028山']) {
    const f = fixture(); f.meta.title = bad;
    assert.throws(() => validateMeta(f.meta));
    assert.equal(walkingPlaceName(f.meta), '鎌倉');
  }
  assert.equal(walkingPlaceName({}), '鎌倉');
  assert.equal(walkingPlaceName(null), '鎌倉');
});

test('HUD uses meta.title for aria-label and fallback place, and preserves exact Kamakura text when absent', () => {
  const oldDocument = globalThis.document;
  globalThis.document = {
    body: { append() {} },
    createElement() {
      const attrs = {}, nodes = new Map();
      return {
        attrs,
        setAttribute(k, v) { attrs[k] = v; },
        querySelector(name) {
          if (!nodes.has(name)) nodes.set(name, { style: {}, innerHTML: '' });
          return nodes.get(name);
        },
      };
    },
  };
  try {
    const terrain = { slopeAt: () => 0, heightAt: () => 0, vscale: 1 };
    const withoutTitle = createKamakuraHUD({ places: [] }, false, false);
    withoutTitle.update({ x: 0, y: 1, z: 0 }, 0, terrain);
    assert.equal(withoutTitle.root.attrs['aria-label'], '鎌倉散策');
    assert.equal(withoutTitle.root.querySelector('.kz-place').textContent, '鎌倉');

    const withTitle = createKamakuraHUD({ title: '山湖の里', places: [{ x: 1000, y: 0, name: '遠い場所' }] }, false, false);
    withTitle.update({ x: 0, y: 1, z: 0 }, 0, terrain);
    assert.equal(withTitle.root.attrs['aria-label'], '山湖の里散策');
    assert.equal(withTitle.root.querySelector('.kz-place').textContent, '山湖の里');
    // Nearby place still overrides the fallback title.
    withTitle.update({ x: 1000, y: 1, z: 0 }, 0, terrain);
    assert.equal(withTitle.root.querySelector('.kz-place').textContent, '遠い場所');
  } finally { globalThis.document = oldDocument; }
});

test('world-kamakura.js derives loading status and scene aria-label from walkingPlaceName while keeping entry/html untouched', () => {
  const world = source('world-kamakura.js');
  assert(world.includes('placeName = walkingPlaceName(meta)'));
  assert(world.includes('`${placeName}の地形と家を準備しています`'));
  assert(world.includes('`${placeName}を歩く3Dシーン`'));
  assert(source('entry.js').includes('鎌倉を読み込めませんでした'));
  assert(source('world.html').includes('世界の確認 | 残火の鎌倉'));
});
