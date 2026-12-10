// 地図の上の物語（kamakura-story.js）の進み。通し版でない層は何もしない。
import test from 'node:test';
import assert from 'node:assert/strict';
import { STOPS } from '../dist/valley/campaign-story.js';
import {
  lineSeconds, initialStory, objectivesOpen, guideObjective, exitOpen, nearbyObjectives,
  spokenLines, spokenNpcs, beginTalk, talkFace, advanceTalk, chooseTalk, stepBanter,
} from '../dist/valley/kamakura-story.js';

const stopBy = id => STOPS.find(s => s.id === id);
const mapStops = STOPS.filter(s => s.kind === 'map');
const arrived = (stop, done = []) => ({ ...initialStory(stop), arrived: true, done: [...done] });

function finishNode(stop, state, id, flags) {
  let cur = beginTalk(stop, state, id, flags);
  state = cur.state;
  let result = cur.done;
  for (let n = 0; n < 80 && state.talk; n++) {
    const face = talkFace(stop, state, flags);
    assert.ok(face, `${stop.id}/${id} の行が無い`);
    if (face.type === 'choice') {
      const node = (stop.points || []).find(p => p.id === face.id);
      const opt = node.choice.options[0];
      const picked = chooseTalk(stop, state, 0);
      assert.equal(picked.value, opt.value);
      assert.equal(picked.choiceId, face.choiceId);
      flags = { ...flags, [picked.choiceId]: picked.value, people: flags.people + (opt.people ? 1 : 0) };
      state = picked.state;
      result = picked.done;
    } else {
      const adv = advanceTalk(stop, state, flags);
      state = adv.state;
      result = adv.done;
    }
  }
  assert.equal(state.talk, null, `${stop.id}/${id} が終わらない`);
  assert.ok(result, `${stop.id}/${id} の完了が無い`);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
  return { state, result, flags };
}

test('目的は前提が済んだ順に開き、案内は最初の1件。出口は全部の目的と after がそろってから', () => {
  const prologue = stopBy('prologue');
  assert.deepEqual(objectivesOpen(prologue, []).map(p => p.id), ['elder']);
  assert.equal(guideObjective(prologue, []).id, 'elder');
  assert.equal(exitOpen(prologue, []), false);
  assert.deepEqual(objectivesOpen(prologue, ['elder']).map(p => p.id), ['stragglers']);
  assert.equal(guideObjective(prologue, ['elder']).id, 'stragglers');
  assert.equal(exitOpen(prologue, ['stragglers']), false);
  assert.equal(exitOpen(prologue, ['elder', 'stragglers']), true);
  assert.equal(guideObjective(prologue, ['elder', 'stragglers']), null);

  const ch2 = stopBy('ch2');
  assert.equal(guideObjective(ch2, []).id, 'envoy');
  assert.deepEqual(objectivesOpen(ch2, ['envoy']).map(p => p.id), ['chizuru', 'genroku']);
  assert.equal(guideObjective(ch2, ['envoy']).id, 'chizuru');
  assert.equal(exitOpen(ch2, ['envoy', 'chizuru', 'genroku']), false);
  assert.equal(exitOpen(ch2, ['shrine']), false);
  assert.equal(exitOpen(ch2, ['envoy', 'chizuru', 'genroku', 'shrine']), true);

  const ch5 = stopBy('ch5');
  assert.equal(ch5.exit, null);
  assert.equal(exitOpen(ch5, ['avenue', 'gate', 'temple', 'beach']), false);
});

test('半径の中の、開いた目的だけを返す。境界は含む。出口は開くまで入らない', () => {
  const prologue = stopBy('prologue');
  const positions = { elder: { x: 0, z: 0 }, stragglers: { x: 10, z: 0 }, exit: { x: 0, z: 0 } };
  const onEdge = nearbyObjectives(prologue, [], { x: 3, z: 4 }, positions);
  assert.deepEqual(onEdge.map(n => n.id), ['elder']);
  assert.equal(onEdge[0].kind, 'point');
  assert.ok(Math.abs(onEdge[0].distance - 5) < 1e-9);
  assert.deepEqual(nearbyObjectives(prologue, [], { x: 3, z: 4.01 }, positions), []);
  assert.deepEqual(nearbyObjectives(prologue, [], { x: 10, z: 0 }, positions).map(n => n.id), []);
  assert.deepEqual(nearbyObjectives(prologue, ['elder'], { x: 10, z: 0 }, positions).map(n => n.id), ['stragglers']);
  assert.deepEqual(nearbyObjectives(prologue, [], { x: 0, z: 0 }, { elder: { x: 30, z: 0 }, exit: { x: 0, z: 0 } }), []);
  const opened = nearbyObjectives(prologue, ['elder', 'stragglers'], { x: 0, z: 0 }, positions);
  assert.deepEqual(opened.map(n => n.kind), ['exit']);
  assert.equal(opened[0].label, prologue.exit.label);
  assert.deepEqual(nearbyObjectives(prologue, ['elder', 'stragglers'], { x: 0, z: 6.01 }, positions), []);
});

test('when を満たす行と話し相手だけを残す', () => {
  const farm = stopBy('ch3a').points.find(p => p.id === 'farm');
  const texts = flags => spokenLines(farm.lines, flags).map(l => l.text);
  const medic = { home: 'medic', people: 0 };
  const stay = { home: 'tsubaki', people: 0 };
  const none = { people: 0 };
  assert.ok(texts(medic).includes('傷の浅い人から手当てします。重い人は営へ。'));
  assert.equal(texts(medic).some(t => t.includes('土間')), false);
  assert.ok(texts(stay).some(t => t.includes('土間')));
  assert.equal(texts(stay).some(t => t.includes('手当て')), false);
  assert.equal(texts(none).some(t => t.includes('土間') || t.includes('手当て')), false);
  assert.deepEqual(spokenNpcs(farm.npcs, medic).map(n => n.id), ['farmer', 'tsubaki']);
  assert.deepEqual(spokenNpcs(farm.npcs, stay).map(n => n.id), ['farmer']);
  assert.deepEqual(spokenNpcs(farm.npcs, none).map(n => n.id), ['farmer']);
});

test('選択のあと、選んだ選択肢の行が続く', () => {
  const ch2 = stopBy('ch2');
  let state = arrived(ch2, ['envoy', 'chizuru', 'genroku']);
  let step = beginTalk(ch2, state, 'shrine', {});
  state = step.state;
  assert.equal(step.done, null);
  while (state.talk?.phase !== 'choice') {
    step = advanceTalk(ch2, state, {});
    state = step.state;
    assert.equal(step.done, null);
  }
  const face = talkFace(ch2, state, {});
  assert.equal(face.type, 'choice');
  assert.equal(face.choiceId, 'home');
  assert.deepEqual(face.options.map(o => o.value), ['tsubaki', 'medic']);
  const picked = chooseTalk(ch2, state, 1);
  assert.equal(picked.value, 'medic');
  assert.equal(picked.choiceId, 'home');
  assert.equal(picked.done, null);
  assert.equal(talkFace(ch2, picked.state, { home: 'medic' }).line.text, 'つばきを呼ぼう。傷を負う者が、必ず出る。');
  const other = chooseTalk(ch2, state, 0);
  assert.equal(talkFace(ch2, other.state, { home: 'tsubaki' }).line.text, '隠れ谷は、つばきに任せる。');
});

test('済ませると joins・recruits・ending を返し、出口は場所を済みにしない', () => {
  const prologue = stopBy('prologue');
  const joined = finishNode(prologue, arrived(prologue, ['elder']), 'stragglers', { people: 0 });
  assert.deepEqual(joined.result.joins, ['woman', 'porter']);
  assert.deepEqual(joined.result.recruits, []);
  assert.equal(joined.result.ending, false);
  assert.equal(joined.result.leave, false);

  const ch2 = stopBy('ch2');
  const recruited = finishNode(ch2, arrived(ch2, ['envoy']), 'chizuru', { people: 0 });
  assert.deepEqual(recruited.result.recruits, ['chizuru']);

  const ch5 = stopBy('ch5');
  const end = finishNode(ch5, arrived(ch5, ['avenue', 'gate', 'temple']), 'beach', { people: 0, home: 'tsubaki' });
  assert.equal(end.result.ending, true);
  assert.equal(end.result.leave, false);
  assert.ok(end.state.done.includes('beach'));

  const left = finishNode(prologue, arrived(prologue, ['elder', 'stragglers']), 'exit', { people: 0 });
  assert.equal(left.result.leave, true);
  assert.equal(left.result.id, 'exit');
  assert.equal(left.state.done.includes('exit'), false);
});

test('掛け合いは一度だけ。delay のあと、会話中は始めず、止まると頭から。行の秒数は字数で決まる', () => {
  assert.equal(lineSeconds(''), 2.4);
  assert.equal(lineSeconds('あ'.repeat(10)), 1.4 + 0.11 * 10);
  assert.equal(lineSeconds('あ'.repeat(50)), 4.6);
  const long = 'あ'.repeat(20);
  const short = 'い'.repeat(10);
  assert.equal(lineSeconds(long), 3.6);
  assert.equal(lineSeconds(short), 2.5);
  const stop = {
    points: [{ id: 'a', r: 1, label: 'A' }],
    banter: [
      { after: null, delay: 3, lines: [{ who: 'hero', text: long }, { who: 'yajuro', text: short }] },
      { after: 'a', delay: 1, when: { road: 'detour' }, lines: [{ who: 'chizuru', text: 'う' }, { who: 'hero', text: 'え' }] },
    ],
  };
  let state = initialStory(stop);
  let step = stepBanter(stop, state, 5);
  assert.equal(step.cue, null);
  assert.equal(step.state.banter[0].waited, 0);

  state = { ...step.state, arrived: true, talk: { id: 'a', phase: 'lines', index: 0, value: null } };
  step = stepBanter(stop, state, 5);
  assert.equal(step.cue, null);
  assert.equal(step.state.banter[0].live, false);
  assert.equal(step.state.banter[0].waited, 3);
  assert.equal(step.state.banter[0].line, 0);

  state = { ...step.state, talk: null };
  step = stepBanter(stop, state, 0.4);
  assert.equal(step.cue.text, long);
  assert.equal(step.cue.line, 0);
  assert.equal(step.state.banter[0].lineT, 0);
  assert.equal(step.state.banter[1].live, false);

  step = stepBanter(stop, step.state, 1.2);
  assert.equal(step.state.banter[0].line, 0);
  assert.ok(Math.abs(step.state.banter[0].lineT - 1.2) < 1e-9);

  step = stepBanter(stop, step.state, 0.2, { blocked: true });
  assert.equal(step.cue, null);
  assert.equal(step.state.banter[0].live, false);
  assert.equal(step.state.banter[0].line, 0);
  assert.equal(step.state.banter[0].lineT, 0);
  assert.equal(step.state.banter[0].waited, 3);

  step = stepBanter(stop, step.state, 0.01);
  assert.equal(step.cue.line, 0);
  assert.equal(step.state.banter[0].lineT, 0);
  step = stepBanter(stop, step.state, lineSeconds(long));
  assert.equal(step.cue.text, short);
  assert.equal(step.state.banter[0].line, 1);
  assert.equal(step.state.banter[0].lineT, 0);
  step = stepBanter(stop, step.state, lineSeconds(short) - 0.05);
  assert.equal(step.cue.text, short);
  step = stepBanter(stop, step.state, 0.05);
  assert.equal(step.cue, null);
  assert.equal(step.state.banter[0].done, true);
  step = stepBanter(stop, step.state, 30);
  assert.equal(step.cue, null);
  assert.equal(step.state.banter[0].done, true);
  assert.equal(step.state.banter[1].waited, 0);

  state = { ...step.state, done: ['a'] };
  step = stepBanter(stop, state, 5, { flags: { road: 'fast' } });
  assert.equal(step.cue, null);
  assert.equal(step.state.banter[1].waited, 1);
  assert.equal(step.state.banter[1].live, false);
  step = stepBanter(stop, step.state, 0.2, { flags: { road: 'detour' } });
  assert.equal(step.cue.text, 'う');
  assert.equal(step.state.banter[1].lineT, 0);
  step = stepBanter(stop, step.state, 1, { flags: { road: 'detour' } });
  assert.equal(step.state.banter[1].line, 0);
  assert.ok(Math.abs(step.state.banter[1].lineT - 1) < 1e-9);
  step = stepBanter(stop, step.state, 0.1, { flags: { road: 'fast' } });
  assert.equal(step.cue, null);
  assert.equal(step.state.banter[1].line, 0);
  assert.equal(step.state.banter[1].lineT, 0);
  step = stepBanter(stop, step.state, 0.01, { flags: { road: 'detour' } });
  assert.equal(step.cue.text, 'う');
  assert.equal(step.cue.line, 0);
});

test('各地図の場所は、開いた目的から順に済ませると出口まで通る', () => {
  assert.deepEqual(mapStops.map(s => s.id), ['prologue', 'ch2', 'pass', 'ch3a', 'ch3b', 'ch4a', 'ch4b', 'ch5']);
  for (const stop of mapStops) {
    let state = arrived(stop);
    let flags = { people: 0 };
    let ending = false;
    const seen = [];
    while (objectivesOpen(stop, state.done).length) {
      const id = guideObjective(stop, state.done).id;
      const point = stop.points.find(p => p.id === id);
      for (const need of point.after || []) assert.ok(state.done.includes(need), `${stop.id}/${id} の前提 ${need}`);
      const out = finishNode(stop, state, id, flags);
      state = out.state;
      flags = out.flags;
      if (out.result.ending) ending = true;
      seen.push(id);
      assert.ok(seen.length <= stop.points.length, `${stop.id} がループした`);
    }
    assert.deepEqual(seen, stop.points.map(p => p.id));
    if (stop.exit) {
      assert.equal(exitOpen(stop, state.done), true, stop.id);
      const out = finishNode(stop, state, 'exit', flags);
      assert.equal(out.result.leave, true, stop.id);
      assert.equal(out.state.done.includes('exit'), false);
    } else {
      assert.equal(ending, true, stop.id);
      assert.equal(exitOpen(stop, state.done), false, stop.id);
    }
  }
});

test('createKamakuraStory は通し版の地図でない context では null', async () => {
  const { createKamakuraStory } = await import('../dist/valley/kamakura-story-view.js');
  const world = name => ({ search: '', data: { meta: { world: name } } });
  assert.equal(createKamakuraStory(world('suwa')), null);
  assert.equal(createKamakuraStory({ search: '?world=kamakura', data: { meta: { world: 'suwa' } } }), null);
  assert.equal(createKamakuraStory({ search: '?campaign=1&stop=ch2', data: { meta: { world: 'toge' } } }), null);
  assert.equal(createKamakuraStory({ search: '?campaign=1&stop=ch1', data: { meta: { world: 'kamakura-escape' } } }), null);
  assert.equal(createKamakuraStory(null), null);
});
