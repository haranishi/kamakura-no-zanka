// 通し版の進み（campaign.js）：保存の読み書きと壊れた値、場所の順、選択と結末の段、URL（campaign-through の CT2・CT8・CT9）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { STOPS, ENDING } from '../dist/valley/campaign-story.js';
import {
  CAMPAIGN_KEY, END, initialCampaign, sanitizeCampaign, loadCampaign, saveCampaign, hasProgress, clearStop, startAt, recordChoice,
  recordChapter1, peopleCount, campaignFlags, matchesWhen, endingTier, stopUrl, travelUrl, endingUrl, campaignStop, nextStopId,
} from '../dist/valley/campaign.js';

const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test('はじめは序幕から。保存して読み直すと同じ状態に戻る', () => {
  const s = initialCampaign();
  assert.equal(s.at, 'prologue'); assert.equal(hasProgress(s), false);
  const store = memory();
  const after = recordChoice(clearStop(s, 'prologue'), 'home', 'medic');
  saveCampaign(store, after);
  assert.deepEqual(loadCampaign(store), after);
  assert.equal(hasProgress(after), true);
  assert.ok(store.m.has(CAMPAIGN_KEY));
});

test('壊れた保存・知らない値・違う版は捨てて既定に戻す', () => {
  assert.deepEqual(loadCampaign(memory({ [CAMPAIGN_KEY]: '{oops' })), initialCampaign());
  assert.deepEqual(loadCampaign(memory()), initialCampaign());
  assert.deepEqual(sanitizeCampaign({ v: 2, at: 'ch3a' }), initialCampaign());
  const s = sanitizeCampaign({ v: 1, at: 'nowhere', cleared: ['ch2', 'x', 'prologue'], choices: { home: 'tsubaki', road: 'teleport', zzz: 1 }, ch1: { trust: 'high', fragments: 9 } });
  assert.equal(s.at, 'prologue');
  assert.deepEqual(s.cleared, ['prologue', 'ch2']);
  assert.deepEqual(s.choices, { home: 'tsubaki' });
  assert.equal(s.ch1, null);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  assert.deepEqual(loadCampaign(throwing), initialCampaign());
  assert.doesNotThrow(() => saveCampaign(throwing, initialCampaign()));
});

test('場所を済ませると次へ進み、最後は END。章選びは済みの記録と選択を残す', () => {
  let s = initialCampaign();
  for (const stop of STOPS) s = clearStop(s, stop.id);
  assert.equal(s.at, END);
  assert.deepEqual(s.cleared, STOPS.map(x => x.id));
  assert.equal(nextStopId('ch5'), null);
  const picked = startAt(recordChoice(initialCampaign(), 'road', 'detour'), 'ch4a');
  assert.equal(picked.at, 'ch4a'); assert.equal(picked.choices.road, 'detour');
  assert.equal(startAt(picked, 'nowhere'), picked);
});

test('第一章の結果を記録して第二章へ進む', () => {
  const s = recordChapter1(clearStop(initialCampaign(), 'prologue'), { trust: 'mid', fragments: 7 });
  assert.deepEqual(s.ch1, { trust: 'mid', fragments: 5 });
  assert.equal(s.at, 'ch2');
  assert.ok(s.cleared.includes('ch1'));
});

test('人を先にした数は選択2〜5だけを数え、結末の段が決まる', () => {
  let s = initialCampaign();
  assert.equal(endingTier(s), ENDING.tiers[0]);
  s = recordChoice(s, 'home', 'tsubaki');
  assert.equal(peopleCount(s.choices), 0);
  for (const [id, v] of [['road', 'detour'], ['hill', 'road']]) s = recordChoice(s, id, v);
  assert.equal(peopleCount(s.choices), 2); assert.equal(endingTier(s), ENDING.tiers[1]);
  for (const [id, v] of [['front', 'regroup'], ['rice', 'buy']]) s = recordChoice(s, id, v);
  assert.equal(peopleCount(s.choices), 4); assert.equal(endingTier(s), ENDING.tiers[2]);
  assert.equal(recordChoice(s, 'rice', 'steal'), s, '知らない値は記録しない');
});

test('when の判定：選んだ値・people の範囲・選ばれていない選択', () => {
  const flags = campaignFlags(recordChoice(recordChoice(initialCampaign(), 'home', 'medic'), 'road', 'detour'));
  assert.equal(matchesWhen(undefined, flags), true);
  assert.equal(matchesWhen({ home: 'medic' }, flags), true);
  assert.equal(matchesWhen({ home: 'tsubaki' }, flags), false);
  assert.equal(matchesWhen({ people: [1, 1] }, flags), true);
  assert.equal(matchesWhen({ people: [2, 4] }, flags), false);
  assert.equal(matchesWhen({ hill: 'road' }, flags), false, '選ばれていない選択の条件は満たさない');
});

test('URL：地図は見渡しの視点で開き、第一章は campaign=1。作戦画面は ?to=', () => {
  assert.equal(stopUrl('ch2'), '/valley/index.html?world=kamakura&map=suwa&campaign=1&stop=ch2&fly=1&cam=overlook');
  assert.equal(stopUrl('ch1', { qa: true }), '/valley/index.html?campaign=1&qa=1');
  assert.equal(travelUrl('ch3b'), '/campaign/?to=ch3b');
  assert.equal(travelUrl('ch3b', { qa: true }), '/campaign/?to=ch3b&qa=1');
  assert.equal(endingUrl(), '/campaign/?end=1');
  assert.equal(endingUrl({ qa: true }), '/campaign/?end=1&qa=1');
  assert.equal(stopUrl('nowhere', { qa: true }), '/campaign/?to=prologue&qa=1');
  assert.equal(stopUrl('nowhere'), '/campaign/?to=prologue');
});

test('地図のページは campaign=1 と、その地図に合う stop のときだけ場所を返す', () => {
  assert.equal(campaignStop('?world=kamakura&map=suwa&campaign=1&stop=ch2', 'suwa').id, 'ch2');
  assert.equal(campaignStop('?world=kamakura&map=suwa&stop=ch2', 'suwa'), null);
  assert.equal(campaignStop('?campaign=1&stop=ch2', 'toge'), null, '地図が違えば物語を出さない');
  assert.equal(campaignStop('?campaign=1&stop=ch1', 'suwa'), null, '第一章は地図の場所ではない');
});
