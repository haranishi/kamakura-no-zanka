import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadKamakura } from '../dist/valley/kamakura-data.js';
import { listenMessage } from '../tools/serve.mjs';
import { collectValleyClosure } from '../tools/build-pages.mjs';

const read = rel => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('loadKamakura uses /worlds-private/<map>/ only for a safe map name', async () => {
  const calls = [];
  const fetcher = async url => { calls.push(url); return { ok: false }; };
  await assert.rejects(loadKamakura(fetcher, '?map=suwa'));
  assert.equal(calls[0], '/worlds-private/suwa/meta.json');
  calls.length = 0;
  await assert.rejects(loadKamakura(fetcher, '?world=kamakura&map=kamakura-escape&roads=0'));
  assert.equal(calls[0], '/worlds-private/kamakura-escape/meta.json');
  for (const search of ['', '?roads=0', '?map=', '?map=Suwa', '?map=../x', '?map=suwa/meta', '?map=a_b', '?map=-no', '?map=a.b', '?map=' + 'a'.repeat(42)]) {
    calls.length = 0;
    await assert.rejects(loadKamakura(fetcher, search), search);
    assert.ok(calls[0].startsWith('/world-private/'), `${search} -> ${calls[0]}`);
  }
});

test('result-next stays hidden, and the public closure does not carry campaign files', () => {
  const html = read('dist/valley/index.html');
  const actions = html.slice(html.indexOf('class="result-actions"'));
  assert.match(actions, /^class="result-actions"><button id="result-next" hidden>第二章へ（諏訪）<\/button>/);
  const main = read('dist/valley/main.js');
  assert.match(main, /game\.campaignMode = !!campaignApi/);
  assert.match(main, /q\.get\('campaign'\) === '1' \? import\(campaignSpec\)\.catch\(\(\) => null\)/);
  assert.doesNotMatch(main, /from\s+['"]\.\/campaign(?:-story)?\.js['"]/);
  assert.doesNotMatch(main, /import\(\s*['"]\.\/campaign\.js['"]\s*\)/);
  const game = read('dist/valley/game.js');
  assert.match(game, /this\.campaignMode \? 'campaign' : \(seen \? 'short' : 'full'\)/);
  const files = collectValleyClosure(fileURLToPath(new URL('../dist/', import.meta.url)));
  assert.equal(files.some(f => f.toLowerCase().includes('campaign')), false);
});

test('campaign page is local-only and the startup line appears only when worlds are configured', () => {
  const html = read('dist/campaign/index.html');
  const css = read('dist/campaign/campaign.css');
  const page = read('dist/campaign/campaign-page.js');
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /href="\.\/campaign\.css"/);
  assert.match(html, /src="\.\/campaign-page\.js"/);
  assert.doesNotMatch(html + css + page, /https?:\/\//);
  assert.doesNotMatch(page, /from\s+['"]three['"]/);
  assert.match(page, /はじめから（序幕から）/);
  assert.match(page, /章を選ぶ/);
  assert.match(page, /この地図のデータが手元にありません/);
  assert.match(page, /読み込みに時間がかかります/);
  assert.match(css, /Yu Mincho/);
  assert.match(css, /Hiragino Kaku Gothic ProN/);
  const port = 8470;
  assert.equal(listenMessage(port, {}).includes('/campaign/'), false);
  assert.match(listenMessage(port, { KZ_WORLDS_DIR: 'set' }), new RegExp(`http://127\\.0\\.0\\.1:${port}/campaign/  \\(通し版\\)`));
});
