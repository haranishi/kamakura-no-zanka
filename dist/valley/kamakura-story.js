// kamakura-story.js — 一つの場所の進み（純粋層）。地図の上の見せ方は kamakura-story-view.js。
// 目的は after が全部済むと開く。1行の案内は、データの順で最初の開いた目的。全部済んで出口の after がそろえば出口が開く。
// 位置は呼ぶ側が世界の x,z に直して渡す。会話の行と話し相手は matchesWhen。選択のあとは、選んだ options の lines。
// 掛け合いは一度だけ。after（null は到着の場面のあと）から delay 秒、when を満たし、会話・到着・選択の最中でなければ始める。
// 止める理由が出たら、その掛け合いは次の機会に頭から。状態は JSON にできる素の値だけ。
import { matchesWhen } from './campaign.js';

const list = value => value == null ? [] : (Array.isArray(value) ? value : [value]);
const has = (done, id) => done.includes(id);

export function lineSeconds(text) {
  return Math.max(2.4, Math.min(4.6, 1.4 + 0.11 * String(text ?? '').length));
}

export function initialStory(stop) {
  return {
    done: [],
    arrived: false,
    talk: null,
    banter: (stop?.banter || []).map(() => ({ waited: 0, line: 0, lineT: 0, done: false, live: false })),
  };
}

export function objectivesOpen(stop, done) {
  return (stop?.points || []).filter(p => !has(done, p.id) && list(p.after).every(id => has(done, id)));
}

export function guideObjective(stop, done) {
  return objectivesOpen(stop, done)[0] || null;
}

export function exitOpen(stop, done) {
  const exit = stop?.exit;
  if (!exit) return false;
  const points = stop.points || [];
  return points.every(p => has(done, p.id)) && list(exit.after).every(id => has(done, id));
}

// positions[id] = { x, z }。出口は positions.exit。半径 r の中の、開いた目的（と開いた出口）を返す。
export function nearbyObjectives(stop, done, hero, positions = {}) {
  const out = [];
  const hx = hero?.x || 0, hz = hero?.z || 0;
  for (const p of objectivesOpen(stop, done)) {
    const pos = positions[p.id];
    if (!pos) continue;
    const distance = Math.hypot(hx - pos.x, hz - pos.z);
    if (distance <= p.r) out.push({ id: p.id, kind: 'point', distance, label: p.label });
  }
  if (exitOpen(stop, done) && positions.exit && stop.exit) {
    const pos = positions.exit, distance = Math.hypot(hx - pos.x, hz - pos.z);
    if (distance <= stop.exit.r) out.push({ id: 'exit', kind: 'exit', distance, label: stop.exit.label });
  }
  return out;
}

export const spokenLines = (lines, flags) => (lines || []).filter(line => matchesWhen(line.when, flags));
export const spokenNpcs = (npcs, flags) => (npcs || []).filter(npc => matchesWhen(npc.when, flags));

const nodeOf = (stop, id) => id === 'exit' ? stop?.exit : (stop?.points || []).find(p => p.id === id) || null;

function activeLines(stop, talk, flags) {
  const node = nodeOf(stop, talk.id);
  if (!node) return [];
  if (talk.phase === 'option') {
    const opt = node.choice?.options.find(o => o.value === talk.value);
    return spokenLines(opt?.lines, flags);
  }
  return spokenLines(node.lines, flags);
}

function finish(state, node, id) {
  if (id === 'exit') {
    return { state: { ...state, talk: null }, done: { id: 'exit', leave: true, joins: [], recruits: [], ending: false } };
  }
  const done = state.done.includes(id) ? state.done : [...state.done, id];
  return {
    state: { ...state, done, talk: null },
    done: { id, leave: false, joins: node?.joins ? [...node.joins] : [], recruits: node?.recruits ? [...node.recruits] : [], ending: !!node?.ending },
  };
}

export function beginTalk(stop, state, id, flags) {
  if (state.talk) return { state, done: null };
  const node = nodeOf(stop, id);
  if (!node) return { state, done: null };
  const lines = spokenLines(node.lines, flags);
  if (!lines.length && node.choice) return { state: { ...state, talk: { id, phase: 'choice', index: 0, value: null } }, done: null };
  if (!lines.length) return finish(state, node, id);
  return { state: { ...state, talk: { id, phase: 'lines', index: 0, value: null } }, done: null };
}

export function talkFace(stop, state, flags) {
  const talk = state.talk;
  if (!talk) return null;
  const node = nodeOf(stop, talk.id);
  if (!node) return null;
  if (talk.phase === 'choice' && node.choice) {
    return { type: 'choice', id: talk.id, choiceId: node.choice.id, options: node.choice.options.map(o => ({ value: o.value, label: o.label })) };
  }
  const lines = activeLines(stop, talk, flags);
  const line = lines[talk.index];
  if (!line) return null;
  return { type: 'line', id: talk.id, line, index: talk.index, pause: line.pause };
}

export function advanceTalk(stop, state, flags) {
  const talk = state.talk;
  if (!talk || talk.phase === 'choice') return { state, done: null };
  const node = nodeOf(stop, talk.id);
  const lines = activeLines(stop, talk, flags);
  if (talk.index + 1 < lines.length) return { state: { ...state, talk: { ...talk, index: talk.index + 1 } }, done: null };
  if (talk.phase === 'lines' && node?.choice) return { state: { ...state, talk: { ...talk, phase: 'choice', index: 0 } }, done: null };
  return finish(state, node, talk.id);
}

// 選んだ値を返す。呼ぶ側は、この戻りを画面に出す前に recordChoice と saveCampaign を行う。
export function chooseTalk(stop, state, index) {
  const talk = state.talk;
  if (!talk || talk.phase !== 'choice') return { state, value: null, choiceId: null, done: null };
  const node = nodeOf(stop, talk.id);
  const opt = node?.choice?.options[index];
  if (!opt) return { state, value: null, choiceId: null, done: null };
  const choiceId = node.choice.id;
  const lines = opt.lines || [];
  if (!lines.length) {
    const end = finish(state, node, talk.id);
    return { state: end.state, value: opt.value, choiceId, done: end.done };
  }
  return { state: { ...state, talk: { id: talk.id, phase: 'option', index: 0, value: opt.value } }, value: opt.value, choiceId, done: null };
}

function freshBanter(stop) {
  return (stop?.banter || []).map(() => ({ waited: 0, line: 0, lineT: 0, done: false, live: false }));
}

// 到着が終わっているかは state.arrived。会話と選択は state.talk。env.blocked でも止める。delay は止まっていても進む。
export function stepBanter(stop, state, dt, env = {}) {
  const step = dt > 0 ? dt : 0;
  const flags = env.flags || {};
  const list = stop?.banter || [];
  const banter = (state.banter?.length === list.length ? state.banter : freshBanter(stop)).map(b => ({ ...b }));
  const blocked = !!env.blocked || !state.arrived || state.talk != null;
  const ready = i => list[i].after == null ? !!state.arrived : has(state.done, list[i].after);
  for (let i = 0; i < list.length; i++) {
    if (banter[i].done || !ready(i)) continue;
    const delay = list[i].delay || 0;
    if (banter[i].waited < delay) banter[i].waited = Math.min(delay, banter[i].waited + step);
  }
  const wasLive = banter.map(b => b.live);
  for (let i = 0; i < list.length; i++) {
    if (!banter[i].live) continue;
    if (banter[i].done || blocked || !ready(i) || !matchesWhen(list[i].when, flags)) {
      banter[i].live = false; banter[i].line = 0; banter[i].lineT = 0;
    }
  }
  let live = banter.findIndex(b => b.live && !b.done);
  if (live < 0 && !blocked) {
    for (let i = 0; i < list.length; i++) {
      const spec = list[i];
      if (banter[i].done || !ready(i) || banter[i].waited < (spec.delay || 0) || !matchesWhen(spec.when, flags)) continue;
      banter[i].live = true; live = i; break;
    }
  }
  let cue = null;
  if (live >= 0) {
    const lines = list[live].lines || [];
    const b = banter[live];
    let left = wasLive[live] ? step : 0;
    while (b.live && left > 0) {
      const line = lines[b.line];
      if (!line) { b.done = true; b.live = false; break; }
      const room = lineSeconds(line.text) - b.lineT;
      if (left < room) { b.lineT += left; left = 0; }
      else {
        left -= room; b.lineT = 0; b.line += 1;
        if (b.line >= lines.length) { b.done = true; b.live = false; }
      }
    }
    if (b.live && lines[b.line]) cue = { who: lines[b.line].who, text: lines[b.line].text, index: live, line: b.line };
  }
  return { state: { ...state, banter }, cue };
}
