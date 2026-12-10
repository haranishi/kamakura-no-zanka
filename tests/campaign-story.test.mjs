// 通し版の物語データ（campaign-story.js）の検査：順番・台詞の長さ・話し手・参照先・選択・条件（campaign-through の CT1・CT7・CT8・CT11）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STOPS, CAST, MODELS, CHOICE_IDS, ENDING, ROUTE } from '../dist/valley/campaign-story.js';
import { OPENING } from '../dist/valley/opening-data.js';

const mapStops = STOPS.filter(s => s.kind === 'map');
const allLines = function* () {
  for (const s of STOPS) {
    for (const l of s.travel || []) yield [s.id, 'travel', l];
    for (const l of s.arrival || []) yield [s.id, 'arrival', l];
    for (const p of s.points || []) {
      for (const l of p.lines) yield [s.id, p.id, l];
      for (const o of p.choice?.options || []) for (const l of o.lines) yield [s.id, `${p.id}/${o.value}`, l];
    }
    for (const l of s.exit?.lines || []) yield [s.id, 'exit', l];
    for (const b of s.banter || []) for (const l of b.lines) yield [s.id, 'banter', l];
  }
  for (const l of ENDING.lines) yield ['ending', 'lines', l];
};
const textOf = l => (l.ref ? OPENING.lines[l.ref]?.text : l.text);
const len = t => [...t].length;
const WHEN_KEYS = new Set([...CHOICE_IDS, 'people']);

test('場所の順は要件 CT1 のとおり（序幕→第一章→諏訪→峠→女影原→小手指原→府中→井出沢→鎌倉）', () => {
  assert.deepEqual(STOPS.map(s => s.id), ['prologue', 'ch1', 'ch2', 'pass', 'ch3a', 'ch3b', 'ch4a', 'ch4b', 'ch5']);
  assert.deepEqual(mapStops.map(s => s.map), ['kamakura-escape', 'suwa', 'toge', 'onakage', 'kotesashi', 'fuchu', 'idesawa', 'kamakura-return']);
  assert.equal(STOPS.find(s => s.id === 'ch1').kind, 'valley');
  assert.equal(new Set(STOPS.map(s => s.id)).size, STOPS.length);
});

test('台詞と語りは一画面40字以内で、空でない。ref はオープニングの語りにある', () => {
  for (const [stop, where, l] of allLines()) {
    const t = textOf(l);
    assert.ok(typeof t === 'string' && t.length > 0, `${stop}/${where}: 文が無い（ref=${l.ref}）`);
    assert.ok(len(t) <= 40, `${stop}/${where}: 40字を超える（${len(t)}字）「${t}」`);
    if (l.ref) assert.equal(l.text, '', `${stop}/${where}: ref と text を両方持たない`);
  }
  for (const s of STOPS) for (const p of s.points || []) {
    assert.ok(len(p.label) <= 40, `${s.id}/${p.id}: 目的の文が長い`);
    for (const o of p.choice?.options || []) assert.ok(len(o.label) <= 40, `${s.id}/${p.id}: 選択肢の文が長い`);
  }
});

test('話し手は人物表にいて、語りは史実か創作のどちらかを持つ。実在の人物に台詞がない', () => {
  for (const [stop, where, l] of allLines()) {
    assert.ok(Object.hasOwn(CAST, l.who), `${stop}/${where}: 人物表に無い話し手 ${l.who}`);
    if (l.who === 'narrator') assert.ok(['history', 'fiction'].includes(l.kind), `${stop}/${where}: 語りの種類が無い`);
    else assert.equal(l.kind, undefined, `${stop}/${where}: 台詞に語りの種類を付けない`);
  }
  for (const name of Object.values(CAST)) assert.ok(!/時行|直義|尊氏/.test(name), `実在の人物を話し手にしない: ${name}`);
  for (const [stop, where, l] of allLines()) assert.ok(!/若君/.test(textOf(l)), `${stop}/${where}: 「若君」と呼ばない`);
});

test('人の模型は同梱の人物の模型を指し、話し相手と仲間は人物表にいる', () => {
  const have = new Set(fs.readdirSync(new URL('../dist/assets/characters/', import.meta.url)).filter(f => f.endsWith('.glb')).map(f => f.slice(0, -4)));
  for (const [id, model] of Object.entries(MODELS)) { assert.ok(Object.hasOwn(CAST, id), id); assert.ok(have.has(model), `${id} の模型 ${model}.glb が無い`); }
  for (const s of mapStops) {
    assert.ok(s.party.length <= 2, `${s.id}: 後ろを歩くのは最大2人`);
    for (const who of s.party) assert.ok(Object.hasOwn(MODELS, who), `${s.id}: 仲間 ${who}`);
    for (const p of s.points) {
      for (const n of p.npcs || []) assert.ok(Object.hasOwn(MODELS, n.id), `${s.id}/${p.id}: 話し相手 ${n.id}`);
      for (const who of p.joins || []) assert.ok((p.npcs || []).some(n => n.id === who), `${s.id}/${p.id}: 付いて来る ${who} は、その場の話し相手から選ぶ`);
      for (const who of p.recruits || []) assert.ok(Object.hasOwn(CAST, who), `${s.id}/${p.id}: 加わる ${who}`);
    }
  }
});

test('目的は位置を持ち、前提は同じ場所の目的を指す。出口か結末のどちらか一つがある', () => {
  for (const s of mapStops) {
    const ids = new Set(s.points.map(p => p.id));
    assert.equal(ids.size, s.points.length, `${s.id}: 目的の id が重複`);
    for (const p of [...s.points, ...(s.exit ? [s.exit] : [])]) {
      assert.ok((typeof p.place === 'string') !== Array.isArray(p.en), `${s.id}/${p.id || 'exit'}: place か en のどちらか一つ`);
      if (p.en) assert.ok(p.en.length === 2 && p.en.every(Number.isFinite));
      assert.ok(p.r >= 4 && p.r <= 10, `${s.id}/${p.id || 'exit'}: 近さの半径`);
      for (const a of p.after || []) assert.ok(ids.has(a), `${s.id}/${p.id || 'exit'}: 前提 ${a} が無い`);
    }
    const endings = s.points.filter(p => p.ending);
    assert.equal(!!s.exit + endings.length, 1, `${s.id}: 出口か結末のどちらか一つ`);
    assert.ok(s.arrival.length >= 2 && s.arrival.length <= 4, `${s.id}: 到着の語りは2〜4行`);
    for (const b of s.banter) assert.ok(b.after === null || ids.has(b.after), `${s.id}: 掛け合いの after`);
  }
  assert.equal(STOPS.at(-1).points.at(-1).ending, true, '最後の場所の最後の目的が結末');
});

test('選択は5か所・二択で、id は CHOICE_IDS の順。人を先にする側は選択2〜5に一つずつ', () => {
  const choices = mapStops.flatMap(s => s.points.filter(p => p.choice).map(p => p.choice));
  assert.deepEqual(choices.map(c => c.id), [...CHOICE_IDS]);
  for (const [i, c] of choices.entries()) {
    assert.equal(c.options.length, 2, c.id);
    assert.equal(new Set(c.options.map(o => o.value)).size, 2, c.id);
    assert.equal(c.options.filter(o => o.people).length, i === 0 ? 0 : 1, `${c.id}: people の数`);
  }
});

test('when の条件は既知の選択の値か people の範囲だけを使う', () => {
  const values = Object.fromEntries(mapStops.flatMap(s => s.points.filter(p => p.choice).map(p => [p.choice.id, new Set(p.choice.options.map(o => o.value))])));
  const check = (where, when) => {
    if (!when) return;
    for (const [k, v] of Object.entries(when)) {
      assert.ok(WHEN_KEYS.has(k), `${where}: 知らない条件 ${k}`);
      if (k === 'people') assert.ok(Array.isArray(v) && v.length === 2 && v[0] <= v[1] && v[1] <= 4, `${where}: people の範囲`);
      else assert.ok(values[k].has(v), `${where}: ${k} の値 ${v}`);
    }
  };
  for (const [stop, where, l] of allLines()) check(`${stop}/${where}`, l.when);
  for (const s of mapStops) { for (const p of s.points) for (const n of p.npcs || []) check(`${s.id}/${p.id}`, n.when); for (const b of s.banter) check(`${s.id}/banter`, b.when); }
  for (const t of ENDING.tiers) check('ending', { people: t.people });
  const covered = new Set(ENDING.tiers.flatMap(t => Array.from({ length: t.people[1] - t.people[0] + 1 }, (_, i) => t.people[0] + i)));
  assert.deepEqual([...covered].sort(), [0, 1, 2, 3, 4], '結末の段が0〜4の全部を覆う');
});

test('作戦画面の道筋は場所の点を全部つなぎ、各場所の点がある', () => {
  for (const s of STOPS) assert.ok(Object.hasOwn(ROUTE.nodes, s.node), `${s.id}: 点 ${s.node}`);
  const order = STOPS.map(s => s.node);
  assert.deepEqual(ROUTE.legs.map(l => [l.from, l.to]), order.slice(1).map((n, i) => [order[i], n]));
  for (const n of Object.values(ROUTE.nodes)) assert.ok(n.x >= 0 && n.x <= 100 && n.y >= 0 && n.y <= 100);
});
