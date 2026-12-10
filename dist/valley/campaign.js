// campaign.js — 通し版の進み（純粋層）。保存・場所の順・URL・選択の記録・条件の判定・結末の段。
// 物語の本文は campaign-story.js。地図の上の進みは kamakura-story.js、作戦画面は dist/campaign/。
// 保存は渡された storage（getItem/setItem を持つもの）に書く。キーは第一章の保存（save.js）と分ける（CT9）。
// Three.js・DOM・乱数・時計に触れない。
import { STOPS, CHOICE_IDS, ENDING } from './campaign-story.js';

export const CAMPAIGN_KEY = 'kamakura-campaign';
export const CAMPAIGN_VERSION = 1;
export const END = 'end';
export const PEOPLE_CHOICES = Object.freeze(CHOICE_IDS.filter(id => id !== 'home'));
const TRUST = ['high', 'mid', 'low'];
const choiceOf = id => {
  for (const s of STOPS) for (const p of s.points || []) if (p.choice?.id === id) return p.choice;
  return null;
};

export const stopIndex = id => STOPS.findIndex(s => s.id === id);
export const stopById = id => STOPS.find(s => s.id === id) || null;
export const nextStopId = id => { const i = stopIndex(id); return i >= 0 && i + 1 < STOPS.length ? STOPS[i + 1].id : null; };

export function initialCampaign() { return { v: CAMPAIGN_VERSION, at: STOPS[0].id, cleared: [], choices: {}, ch1: null }; }

// 知らない値・壊れた値は捨てて既定に戻す。版が違えば最初から（移行が要るほどの版はまだ無い）。
export function sanitizeCampaign(raw) {
  const out = initialCampaign();
  if (!raw || typeof raw !== 'object' || raw.v !== CAMPAIGN_VERSION) return out;
  if (raw.at === END || stopIndex(raw.at) >= 0) out.at = raw.at;
  if (Array.isArray(raw.cleared)) out.cleared = STOPS.map(s => s.id).filter(id => raw.cleared.includes(id));
  if (raw.choices && typeof raw.choices === 'object') {
    for (const id of CHOICE_IDS) {
      const value = raw.choices[id], c = choiceOf(id);
      if (c?.options.some(o => o.value === value)) out.choices[id] = value;
    }
  }
  const ch1 = raw.ch1;
  if (ch1 && TRUST.includes(ch1.trust) && Number.isInteger(ch1.fragments) && ch1.fragments >= 0 && ch1.fragments <= 5) out.ch1 = { trust: ch1.trust, fragments: ch1.fragments };
  return out;
}

export function loadCampaign(storage) {
  try { return sanitizeCampaign(JSON.parse(storage?.getItem(CAMPAIGN_KEY) ?? 'null')); } catch { return initialCampaign(); }
}
export function saveCampaign(storage, state) {
  const clean = sanitizeCampaign(state);
  try { storage?.setItem(CAMPAIGN_KEY, JSON.stringify(clean)); } catch { /* 保存できない環境（容量・閲覧の制限）でも遊びは続ける */ }
  return clean;
}
export const hasProgress = state => state.cleared.length > 0 || state.at !== STOPS[0].id;

// 場所を済ませる：済みに足し、次の場所へ。最後の場所なら END。
export function clearStop(state, id) {
  if (stopIndex(id) < 0) return state;
  const cleared = STOPS.map(s => s.id).filter(s => s === id || state.cleared.includes(s));
  return { ...state, cleared, at: nextStopId(id) ?? END };
}
// 章選び：その場所から始める。済みの記録と選択は残す（後の台詞は、選ばれていない選択の行を出さない）。
export const startAt = (state, id) => (stopIndex(id) < 0 ? state : { ...state, at: id });
export function recordChoice(state, id, value) {
  const c = choiceOf(id);
  return c?.options.some(o => o.value === value) ? { ...state, choices: { ...state.choices, [id]: value } } : state;
}
export function recordChapter1(state, { trust, fragments }) {
  const ch1 = TRUST.includes(trust) && Number.isInteger(fragments) ? { trust, fragments: Math.max(0, Math.min(5, fragments)) } : null;
  return clearStop({ ...state, ch1 }, 'ch1');
}

// 人を先にした数（選択2〜5）。選択1（home）は数えない（story-outline.md「選択と結末」）。
export function peopleCount(choices = {}) {
  let n = 0;
  for (const id of PEOPLE_CHOICES) if (choiceOf(id)?.options.find(o => o.value === choices[id])?.people) n++;
  return n;
}
export const campaignFlags = state => ({ ...state.choices, people: peopleCount(state.choices) });
// when の判定：people は [最小, 最大]（両端を含む）、ほかは選んだ値と同じか。選ばれていない選択の条件は満たさない。
export function matchesWhen(when, flags) {
  if (!when) return true;
  for (const [key, want] of Object.entries(when)) {
    const have = flags[key];
    if (key === 'people') { if (!(Number.isInteger(have) && have >= want[0] && have <= want[1])) return false; }
    else if (have !== want) return false;
  }
  return true;
}
export const endingTier = state => { const n = peopleCount(state.choices); return ENDING.tiers.find(t => n >= t.people[0] && n <= t.people[1]); };

// URL（サーバーの根からの道）。地図は見渡しの視点で開き、到着の場面のあと主人公へ降りる（design.md）。
export function stopUrl(id, { qa = false } = {}) {
  const s = stopById(id);
  if (!s) return travelUrl(STOPS[0].id, { qa });
  const tail = qa ? '&qa=1' : '';
  if (s.kind === 'valley') return `/valley/index.html?campaign=1${tail}`;
  return `/valley/index.html?world=kamakura&map=${s.map}&campaign=1&stop=${s.id}&fly=1&cam=overlook${tail}`;
}
// qa=1（試験用の口）は、作戦画面と結末へも引き継ぐ。落とすと、次の地図で試験の口が出ない
const qaTail = qa => qa ? '&qa=1' : '';
export const travelUrl = (id, { qa = false } = {}) => `/campaign/?to=${encodeURIComponent(id)}${qaTail(qa)}`;
export const endingUrl = ({ qa = false } = {}) => `/campaign/?end=1${qaTail(qa)}`;
export const worldDataUrl = map => `/worlds-private/${map}/meta.json`;

// 地図のページで、通し版の場所を読む。campaign=1・stop が地図の場所で、その地図（meta.world）と合うときだけ返す。
export function campaignStop(search, world) {
  const q = new URLSearchParams(search);
  if (q.get('campaign') !== '1') return null;
  const s = stopById(q.get('stop'));
  return s && s.kind === 'map' && s.map === world ? s : null;
}
export const campaignActive = search => new URLSearchParams(search).get('campaign') === '1';
