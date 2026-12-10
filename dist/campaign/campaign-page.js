// 通し版の入口（題名・章選び・作戦画面・結末）。地図は /valley/ で開く。three.js は読まない。
import { STOPS, CAST, ENDING, ROUTE } from '../valley/campaign-story.js';
import {
  END, loadCampaign, saveCampaign, initialCampaign, hasProgress, startAt, stopById, stopIndex,
  endingTier, stopUrl, worldDataUrl,
} from '../valley/campaign.js';

const SLOW_MAPS = new Set(['kamakura-escape', 'kamakura-return']);
const MISSING = 'この地図のデータが手元にありません。地図のフォルダを KZ_WORLDS_DIR に指定して、サーバーを起動してください。';
const app = document.getElementById('app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function store() { try { return localStorage; } catch { return null; } }
function qaOn() { return new URLSearchParams(location.search).get('qa') === '1'; }
function url(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) q.set(k, String(v));
  if (qaOn()) q.set('qa', '1');
  const s = q.toString();
  return s ? `${location.pathname}?${s}` : location.pathname;
}
let left = false;
function leave(href) { if (left) return; left = true; location.href = href; }
// 「戻る」でページがそのまま戻る（bfcache）と left が真のまま残り、どのボタンも効かなかった
addEventListener('pageshow', e => { if (e.persisted) left = false; });
function beginFresh() { saveCampaign(store(), initialCampaign()); leave(url({ to: 'prologue' })); }
function toTitle() { leave(url({})); }

function resumeText(state) {
  if (!hasProgress(state)) return '';
  if (state.at === END) return ENDING.title;
  const stop = stopById(state.at);
  return stop ? `${stop.chapter}　${stop.title}` : '';
}
function chosenLabels(state) {
  const labels = [];
  for (const stop of STOPS) for (const point of stop.points || []) {
    const choice = point.choice;
    if (!choice) continue;
    const opt = choice.options.find(o => o.value === state.choices[choice.id]);
    if (opt) labels.push(opt.label);
  }
  return labels;
}
function choiceBlock(state) {
  const labels = chosenLabels(state);
  const body = labels.length ? `<ul class="choices">${labels.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="small">まだない</p>';
  return `<h3>これまでの選択</h3>${body}`;
}

// 0〜100の箱を広げて描く。場所の順の一つ前の線が、目的地へ入る線（鎌倉は序幕と第五章で同じ点）。
function routeSvg(stop) {
  // 点の広がりに合わせて箱を詰める（縦横の比は保つ）。0〜100の箱のままだと、上下が大きく空く。
  const pts = Object.values(ROUTE.nodes);
  const minX = Math.min(...pts.map(n => n.x)), maxX = Math.max(...pts.map(n => n.x));
  const minY = Math.min(...pts.map(n => n.y)), maxY = Math.max(...pts.map(n => n.y));
  const W = 640, pad = 56, scale = (W - pad * 2) / Math.max(1, maxX - minX);
  const H = Math.round(Math.max(1, maxY - minY) * scale + pad * 2);
  const X = x => pad + (x - minX) * scale;
  const Y = y => pad + (y - minY) * scale;
  const enter = stopIndex(stop.id) - 1;
  const legs = ROUTE.legs.map((leg, i) => {
    const a = ROUTE.nodes[leg.from], b = ROUTE.nodes[leg.to];
    const tone = i === enter ? 'enter' : i < enter ? 'done' : 'ahead';
    const dash = leg.year === 1333 ? ' y1333' : '';
    return `<line class="${tone}${dash}" x1="${X(a.x).toFixed(1)}" y1="${Y(a.y).toFixed(1)}" x2="${X(b.x).toFixed(1)}" y2="${Y(b.y).toFixed(1)}" />`;
  }).join('');
  const nodes = Object.entries(ROUTE.nodes).map(([id, n]) => {
    const left = n.x > 70;
    const x = X(n.x), y = Y(n.y);
    return `<g class="node${id === stop.node ? ' here' : ''}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${id === stop.node ? 7 : 5}" /><text x="${(x + (left ? -12 : 12)).toFixed(1)}" y="${(y - 10).toFixed(1)}" text-anchor="${left ? 'end' : 'start'}">${esc(n.label)}</text></g>`;
  }).join('');
  return `<div class="route-wrap"><svg class="route" viewBox="0 0 ${W} ${H}" role="img" aria-label="道筋の模式図">${legs}${nodes}</svg></div><p class="small">${esc(ROUTE.note)}</p>`;
}

function renderTitle(state) {
  const resume = resumeText(state);
  app.innerHTML = `<section class="sheet"><p class="kicker">通し版（試作）</p><h1>残火の鎌倉</h1>
    <div class="actions"><button type="button" class="act primary" id="begin">はじめから（序幕から）</button>
    ${resume ? `<button type="button" class="act" id="resume">つづきから（${esc(resume)}）</button>` : ''}
    <button type="button" class="act" id="pick">章を選ぶ</button></div>
    <p class="note">この物語の人物と隠れ谷は創作です。史実の語りは、自治体の解説をもとにした要約です。</p></section>`;
  document.getElementById('begin').onclick = beginFresh;
  document.getElementById('pick').onclick = () => leave(url({ select: '1' }));
  if (resume) document.getElementById('resume').onclick = () => leave(state.at === END ? url({ end: '1' }) : url({ to: state.at }));
}

function renderSelect(state) {
  const rows = STOPS.map(s => `<button type="button" class="stop" data-id="${esc(s.id)}"><span class="mark">${state.cleared.includes(s.id) ? '済' : ''}</span><span><span class="line1">${esc(s.chapter)}　${esc(s.title)}</span><span class="line2">${esc(s.place)}　${esc(s.era)}</span></span></button>`).join('');
  app.innerHTML = `<section class="sheet"><p class="kicker">章を選ぶ</p><h1>残火の鎌倉</h1><div class="stops">${rows}</div>
    <div class="actions"><button type="button" class="act" id="back">タイトルへ</button></div></section>`;
  document.getElementById('back').onclick = toTitle;
  for (const button of app.querySelectorAll('.stop')) button.onclick = () => {
    const id = button.dataset.id;
    saveCampaign(store(), startAt(loadCampaign(store()), id));
    leave(url({ to: id }));
  };
}

function renderBrief(state, id) {
  const stop = stopById(id);
  const names = stop.party.map(k => CAST[k]).filter(Boolean);
  const travel = (stop.travel || []).filter(l => l.text).map(l => `<p class="${l.kind === 'history' ? 'hist' : 'fic'}">${esc(l.text)}</p>`).join('');
  const slow = stop.kind === 'map' && SLOW_MAPS.has(stop.map) ? '<p class="note">読み込みに時間がかかります</p>' : '';
  app.innerHTML = `<section class="sheet"><p class="kicker">${esc(stop.chapter)}</p><h2>${esc(stop.title)}</h2>
    <p class="era">${esc(stop.era)}　${esc(stop.place)}</p>
    ${routeSvg(stop)}<div class="travel">${travel}</div>
    ${stop.note ? `<p class="small">${esc(stop.note)}</p>` : ''}
    <h3>同行</h3><p>${names.length ? esc(names.join('、')) : 'なし'}</p>
    ${choiceBlock(state)}${slow}
    <p id="map-missing" class="warn" hidden>${esc(MISSING)}</p>
    <div class="actions"><button type="button" class="act primary" id="depart">出発</button><button type="button" class="act" id="back">タイトルへ</button></div></section>`;
  const depart = document.getElementById('depart');
  document.getElementById('back').onclick = toTitle;
  const go = () => { if (depart.disabled) return; leave(stopUrl(stop.id, { qa: qaOn() })); };
  depart.onclick = go;
  if (stop.kind === 'map') {
    depart.disabled = true;
    const gen = ++renderBrief.gen;
    fetch(worldDataUrl(stop.map), { method: 'HEAD', cache: 'no-store' }).then(res => {
      if (gen !== renderBrief.gen) return;
      if (res.ok) depart.disabled = false;
      else document.getElementById('map-missing').hidden = false;
    }).catch(() => {
      if (gen === renderBrief.gen) document.getElementById('map-missing').hidden = false;
    });
  }
}
renderBrief.gen = 0;

function renderEnd(state) {
  const tier = endingTier(state);
  const lines = (ENDING.lines || []).filter(l => l.text).map(l => `<p class="${l.kind === 'history' ? 'hist' : 'fic'}">${esc(l.text)}</p>`).join('');
  app.innerHTML = `<section class="sheet"><p class="kicker">結末</p><h1>${esc(ENDING.title)}</h1>
    <p class="lead">${esc(tier.text)}</p>${lines}${choiceBlock(state)}<p class="note">${esc(ENDING.note)}</p>
    <div class="actions"><button type="button" class="act primary" id="begin">はじめから</button><button type="button" class="act" id="back">タイトルへ</button></div></section>`;
  document.getElementById('begin').onclick = beginFresh;
  document.getElementById('back').onclick = toTitle;
}

addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.repeat) return;
  const depart = document.getElementById('depart');
  if (!depart || depart.disabled) return;
  const hit = e.target instanceof Element ? e.target.closest('button') : null;
  if (hit && hit !== depart) return;
  e.preventDefault();
  depart.click();
});

const state = loadCampaign(store());
const q = new URLSearchParams(location.search);
if (q.get('end') === '1') renderEnd(state);
else if (q.get('to') && stopById(q.get('to'))) renderBrief(state, q.get('to'));
else if (q.get('select') === '1') renderSelect(state);
else renderTitle(state);
