// kamakura-story-view.js — 通し版の、地図の上の物語（層）。campaign=1 でこの地図の場所が無いときは null（散策は変えない）。
// 規則は kamakura-story.js。模型は最初の数コマのあと一つずつ読み、読めない人は出さずに続ける。
import * as THREE from '../vendor/three.module.min.js';
import { OPENING } from './opening-data.js';
import { CAST, MODELS } from './campaign-story.js';
import { loadCampaign, saveCampaign, recordChoice, clearStop, campaignFlags, campaignStop, nextStopId, travelUrl, endingUrl } from './campaign.js';
import { nearestFree, freeAt } from './collision.js';
import {
  initialStory, objectivesOpen, guideObjective, exitOpen, nearbyObjectives, spokenNpcs,
  beginTalk, talkFace, advanceTalk, chooseTalk, stepBanter,
} from './kamakura-story.js';

const TITLE_SEC = 3;
const LINE_SEC = 3.5;
const TOAST_SEC = 2.8;
const FOLLOW_GAP = 2;
const FOLLOW_MAX = 30;
const BODY = 0.34;

export function createKamakuraStory(context) {
  const stop = campaignStop(context?.search ?? '', context?.data?.meta?.world);
  if (!stop || !globalThis.document?.createElement) return null;

  const doc = globalThis.document;
  const dialogue = doc.getElementById('dialogue');
  const nameEl = doc.getElementById('dlg-name');
  const textEl = doc.getElementById('dlg-text');
  const toast = doc.getElementById('toast');
  const fade = doc.getElementById('fade');
  const ui = doc.createElement('div');
  ui.className = 'kz-story';
  ui.innerHTML = `<div class="kz-arrival"><p class="kz-arrival-chapter"></p><h2></h2><p class="kz-arrival-meta"></p></div>
    <div class="kz-guide"><p class="kz-objective" hidden><span>目的</span><span class="kz-objective-text"></span></p>
    <p class="kz-keys" hidden><span class="kz-pc">WASD／矢印：歩く · Shift：走る · E：話す · マウス：視点 · Esc：休止</span><span class="kz-keys-touch">指：左半分で歩く · 右半分で視点 · 会話は画面を押して進む</span></p></div>
    <p class="kz-banter" hidden><b></b><span></span></p>
    <div class="kz-choice" hidden><p class="kz-choice-head">選ぶ<span class="kz-pc">（1・2）</span></p><button type="button"></button><button type="button"></button></div>
    <button type="button" class="kz-talk" hidden><span class="kz-pc">E：</span><span class="kz-talk-label">話す</span></button>`;
  (context.hud?.root || doc.body).append(ui);
  const arrivalEl = ui.querySelector('.kz-arrival');
  const chapterEl = ui.querySelector('.kz-arrival-chapter');
  const arrivalTitle = arrivalEl.querySelector('h2');
  const arrivalMeta = ui.querySelector('.kz-arrival-meta');
  const guideEl = ui.querySelector('.kz-objective');
  const guideText = ui.querySelector('.kz-objective-text');
  const keysEl = ui.querySelector('.kz-keys');
  const banterEl = ui.querySelector('.kz-banter');
  const banterName = banterEl.querySelector('b');
  const banterLine = banterEl.querySelector('span');
  const choiceEl = ui.querySelector('.kz-choice');
  const choiceBtns = [...choiceEl.querySelectorAll('button')];
  const talkBtn = ui.querySelector('.kz-talk'), talkLabel = talkBtn.querySelector('.kz-talk-label');

  const qa = new URLSearchParams(context.search || '').get('qa') === '1';
  const hold = context.hold || null;
  if (hold) hold.flight = true;
  let campaign = loadCampaign(globalThis.localStorage);
  let flags = campaignFlags(campaign);
  let story = initialStory(stop);
  let followers = (stop.party || []).slice(0, 2);
  const parked = new Map();
  let arrivalPhase = 'title';
  let arrivalIndex = 0;
  let arrivalT = 0;
  let lineT = 0;
  let leaving = '';
  let left = false;
  let leaveT = 0;
  let paused = false;
  let disposed = false;
  let frames = 0;
  let loading = false;
  const toasts = [];
  let toastText = '';
  let toastT = 0;
  const actors = new Map();
  const ready = new Set();
  const failed = new Set();
  const roster = { templates: new Map(), meta: null };
  let Character = null;
  const pillarGeo = new THREE.CylinderGeometry(0.4, 0.85, 12, 8, 1, true);
  const pillarMat = new THREE.MeshBasicMaterial({ color: 0xe7a090, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const pillarGroup = new THREE.Group();
  pillarGroup.name = 'kz-story-pillars';
  const pillars = new Map();
  context.scene?.add(pillarGroup);

  const flightBox = context.hud?.root?.querySelector('.kz-flight');
  const infoEl = context.hud?.root?.querySelector('.kz-info');
  const infoWas = infoEl?.hidden;
  if (infoEl) infoEl.hidden = true;
  const timeBtn = context.hud?.time;
  const flightWas = flightBox?.hidden;
  const timeWas = timeBtn?.hidden;
  const prevFlight = context.hud?.setFlight;
  if (flightBox) flightBox.hidden = true;
  if (timeBtn) timeBtn.hidden = true;
  if (context.hud && prevFlight) {
    context.hud.setFlight = (active, overview) => {
      prevFlight.call(context.hud, active, overview);
      if (flightBox) flightBox.hidden = true;
      if (timeBtn) timeBtn.hidden = true;
      if (infoEl) infoEl.hidden = true;
    };
  }
  chapterEl.textContent = stop.chapter || '';
  arrivalTitle.textContent = stop.title || '';
  arrivalMeta.textContent = [stop.era, stop.place].filter(Boolean).join('　');

  const ac = new AbortController();
  const signal = ac.signal;
  choiceBtns.forEach((button, index) => {
    button.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); }, { signal });
    button.addEventListener('click', () => onChoose(index), { signal });
  });
  talkBtn.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); }, { signal });
  talkBtn.addEventListener('click', () => {
    if (leaving || paused) return;
    if (!story.arrived) { skipBeat(); return; }
    if (story.talk?.phase === 'choice') return;
    if (story.talk) { goNext(); return; }
    const near = nearestTarget();
    if (near) start(near.id);
  }, { signal });
  doc.addEventListener('keydown', onKey, { signal });
  doc.addEventListener('pointerdown', onPointer, { signal });

  function wantLock() { return !story.arrived || !!story.talk || !!leaving; }
  function applyLock() {
    const lock = wantLock();
    if (hold) hold.input = lock;
    doc.body?.classList.toggle('kz-story-busy', lock);   // 会話・選択・到着の間は、指で押す右下のボタン（斬る・避ける・走る）を隠す
    if (lock) {
      context.input?.setEnabled(false);
      // 行は E・Enter・Space・クリックで送るので、マウスの固定はそのまま。外すのは、ボタンで選ぶときと、ページを移るときだけ
      if (story.talk?.phase === 'choice' || leaving) (context.input?.base || context.keys)?.releaseLock?.();
      if (context.hero && !context.flight?.active) {
        context.hero.speed = 0; context.hero.locoV = 0; context.hero.locoA = 0;
      }
    } else if (!paused) context.input?.setEnabled(true);
    if (context.hud?.dodge) context.hud.dodge.disabled = lock;
    if (context.hud?.cut) context.hud.cut.disabled = lock;
  }
  function terrain() { return context.game?.terrain || context.terrain; }
  function walkableSpot(x, z, maxR) {
    try {
      const col = context.game?.col, ground = terrain();
      if (!col || !ground?.walkable || !Number.isFinite(x) || !Number.isFinite(z)) return { x, z };
      return nearestFree(col, ground, x, z, BODY, maxR) || { x, z };
    } catch { return { x, z }; }
  }
  function standingOK(x, z) {
    try {
      const col = context.game?.col, ground = terrain();
      if (!col || !ground?.walkable || !Number.isFinite(x) || !Number.isFinite(z)) return true;
      return freeAt(col, ground, x, z, BODY);
    } catch { return true; }
  }
  function worldOf(spec) {
    if (!spec) return null;
    let east, north;
    if (spec.en) { east = spec.en[0]; north = spec.en[1]; }
    else if (spec.place) {
      const place = (context.data?.meta?.places || []).find(p => p.name === spec.place);
      if (!place) return null;
      east = place.x; north = place.y;
    } else return null;
    const off = spec.offset || [0, 0];
    return { x: east + (off[0] || 0), z: -(north + (off[1] || 0)) };
  }
  function positions() {
    const out = {};
    for (const p of stop.points || []) { const w = worldOf(p); if (w) out[p.id] = w; }
    if (stop.exit) { const w = worldOf(stop.exit); if (w) out.exit = w; }
    return out;
  }
  function lineText(line) {
    if (line?.ref && OPENING.lines[line.ref]?.text) return OPENING.lines[line.ref].text;
    return line?.text || '';
  }
  function hideDialogue() {
    dialogue?.classList.add('hidden');
    dialogue?.classList.remove('narration');
    if (textEl) textEl.style.color = '';
  }
  function showLine(line) {
    if (!dialogue || !textEl || !nameEl) return;
    const narrator = line.who === 'narrator';
    dialogue.classList.remove('hidden');
    dialogue.classList.toggle('narration', narrator);
    nameEl.textContent = narrator ? '' : (CAST[line.who] || '');
    textEl.textContent = lineText(line);
    textEl.style.color = narrator ? (line.kind === 'fiction' ? OPENING.colors.fiction : OPENING.colors.history) : '';
  }
  function showTalk() {
    const face = talkFace(stop, story, flags);
    if (!face) { hideDialogue(); choiceEl.hidden = true; return; }
    if (face.type === 'choice') {
      hideDialogue();
      choiceEl.hidden = false;
      choiceBtns.forEach((button, i) => {
        const opt = face.options[i];
        button.hidden = !opt;
        button.textContent = opt ? `${i + 1}　${opt.label}` : '';
      });
      return;
    }
    choiceEl.hidden = true;
    showLine(face.line);
  }
  function refreshGuide() {
    keysEl.hidden = !story.arrived || !!leaving || !!story.talk;
    if (!story.arrived || leaving) { guideEl.hidden = true; return; }
    const goal = guideObjective(stop, story.done);
    const spec = goal || (exitOpen(stop, story.done) ? stop.exit : null);
    if (!spec) { guideEl.hidden = true; return; }
    const pos = positions()[goal ? goal.id : 'exit'];
    const hero = context.hero?.pos;
    guideText.textContent = pos && hero ? `${spec.label}（あと ${Math.round(Math.hypot(hero.x - pos.x, hero.z - pos.z))}m）` : spec.label;
    guideEl.hidden = false;
  }
  function nearestTarget() {
    const hero = context.hero?.pos;
    if (!hero) return null;
    const near = nearbyObjectives(stop, story.done, hero, positions());
    const points = near.filter(n => n.kind === 'point');
    const pool = (points.length ? points : near).slice().sort((a, b) => a.distance - b.distance);
    return pool[0] || null;
  }
  function endArrival() {
    if (story.arrived) return;
    story = { ...story, arrived: true };
    arrivalPhase = 'done';
    arrivalEl.hidden = true;
    hideDialogue();
    if (context.flight?.active) context.flight.action('F');
    applyLock();
    refreshGuide();
  }
  function skipBeat() {
    if (story.arrived) return;
    if (arrivalPhase === 'title') {
      arrivalPhase = 'line'; arrivalIndex = 0; arrivalT = 0; arrivalEl.hidden = true;
      const lines = stop.arrival || [];
      if (!lines.length) endArrival(); else showLine(lines[0]);
      return;
    }
    arrivalIndex += 1; arrivalT = 0;
    const lines = stop.arrival || [];
    if (arrivalIndex >= lines.length) endArrival(); else showLine(lines[arrivalIndex]);
  }
  function pushToast(text) { toasts.push(text); }
  function addJoins(ids, pointId) {
    const at = positions()[pointId] || { x: context.hero?.pos?.x || 0, z: context.hero?.pos?.z || 0 };
    for (const id of ids) { if (!followers.includes(id)) followers.push(id); parked.delete(id); }
    while (followers.length > 2) parked.set(followers.shift(), { x: at.x, z: at.z });
  }
  function beginLeave(url) {
    if (leaving) return;
    leaving = url; leaveT = 0;
    fade?.classList.add('on');
    talkBtn.hidden = true; choiceEl.hidden = true; guideEl.hidden = true; banterEl.hidden = true; keysEl.hidden = true;
    applyLock();
    // 暗転のあと時計で移る。描画の毎コマに任せると、休止中は移らずに暗いまま止まる
    setTimeout(() => { if (!left) { left = true; globalThis.location.href = leaving; } }, 620);
  }
  function finishPoint(done) {
    if (done?.joins?.length) addJoins(done.joins, done.id);
    for (const id of done?.recruits || []) pushToast(`${CAST[id] || id}が加わった`);
    hideDialogue();
    choiceEl.hidden = true;
    if (done?.ending || done?.leave) {
      campaign = saveCampaign(globalThis.localStorage, clearStop(campaign, stop.id));
      flags = campaignFlags(campaign);
      const next = nextStopId(stop.id);
      beginLeave(done.ending || !next ? endingUrl({ qa }) : travelUrl(next, { qa }));
      return;
    }
    refreshGuide();
    applyLock();
  }
  function start(id) {
    if (story.talk || !story.arrived) return;
    const begun = beginTalk(stop, story, id, flags);
    story = begun.state;
    lineT = 0;
    if (begun.done) finishPoint(begun.done); else showTalk();
    applyLock();
  }
  function goNext() {
    if (!story.talk || story.talk.phase === 'choice') return;
    const step = advanceTalk(stop, story, flags);
    story = step.state;
    lineT = 0;
    if (step.done) finishPoint(step.done); else showTalk();
    applyLock();
  }
  function onChoose(index) {
    if (paused || leaving) return;
    const face = talkFace(stop, story, flags);
    if (face?.type !== 'choice' || !face.options[index]) return;
    campaign = saveCampaign(globalThis.localStorage, recordChoice(campaign, face.choiceId, face.options[index].value));
    flags = campaignFlags(campaign);
    const picked = chooseTalk(stop, story, index);
    story = picked.state;
    lineT = 0;
    if (picked.done) finishPoint(picked.done); else showTalk();
    applyLock();
  }
  function onKey(e) {
    if (e.repeat || leaving || paused) return;
    if (e.target?.closest?.('input,select,textarea')) return;
    if (story.talk?.phase === 'choice' && (e.code === 'Digit1' || e.code === 'Numpad1' || e.code === 'Digit2' || e.code === 'Numpad2')) {
      e.preventDefault();
      onChoose(e.code === 'Digit2' || e.code === 'Numpad2' ? 1 : 0);
      return;
    }
    const send = e.code === 'KeyE' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space';
    if (!send) return;
    if (!story.arrived) { e.preventDefault(); skipBeat(); return; }
    if (story.talk?.phase === 'choice') return;
    if (story.talk) { e.preventDefault(); goNext(); return; }
    if (e.code === 'KeyE') {
      const near = nearestTarget();
      if (near) { e.preventDefault(); start(near.id); }
    }
  }
  function onPointer(e) {
    if (leaving || paused || e.target?.closest?.('button,a,input,select,textarea')) return;
    if (!story.arrived) { skipBeat(); return; }
    if (story.talk?.phase === 'choice') return;
    if (story.talk) goNext();
  }
  function tickToast(dt) {
    if (!toastText && toasts.length) {
      toastText = toasts.shift(); toastT = 0;
      if (toast) { toast.textContent = toastText; toast.classList.add('on'); }
    }
    if (!toastText) return;
    toastT += dt;
    if (toastT >= TOAST_SEC) {
      toastText = '';
      if (!toasts.length) toast?.classList.remove('on');
    }
  }
  function syncPillars() {
    const want = new Set();
    if (story.arrived && !story.talk && !leaving) {
      for (const p of objectivesOpen(stop, story.done)) want.add(p.id);
      if (exitOpen(stop, story.done)) want.add('exit');
    }
    const pos = positions();
    const hero = context.hero?.pos;
    for (const [id, mesh] of pillars) mesh.visible = want.has(id) && !!pos[id];
    for (const id of want) {
      const at = pos[id];
      if (!at) continue;
      let mesh = pillars.get(id);
      if (!mesh) {
        mesh = new THREE.Mesh(pillarGeo, pillarMat.clone());
        mesh.frustumCulled = false;
        pillarGroup.add(mesh);
        pillars.set(id, mesh);
      }
      const y = terrain()?.heightAt?.(at.x, at.z);
      mesh.position.set(at.x, (Number.isFinite(y) ? y : 0) + 6, at.z);
      mesh.visible = true;
      const d = hero ? Math.hypot(hero.x - at.x, hero.z - at.z) : 40;
      mesh.material.opacity = 0.28 * Math.max(0, Math.min(1, (d - 3) / 14));
    }
  }
  function castIds() {
    const ids = new Set(followers);
    for (const id of parked.keys()) ids.add(id);
    for (const p of stop.points || []) for (const npc of spokenNpcs(p.npcs, flags)) ids.add(npc.id);
    for (const p of stop.points || []) for (const id of p.joins || []) ids.add(id);
    return ids;
  }
  function ensure(id) {
    if (actors.has(id)) return actors.get(id);
    const model = MODELS[id];
    if (!model || !Character || !ready.has(model) || failed.has(model) || !context.scene) return null;
    try {
      const ch = new Character(roster, model, { style: 'villager' });
      ch.model.traverse(o => { if (o.isMesh) o.castShadow = false; });
      ch.root.visible = false;
      context.scene.add(ch.root);
      const actor = { ch, x: context.hero?.pos?.x || 0, z: context.hero?.pos?.z || 0, yaw: context.hero?.yaw || 0, seen: false, anchored: false, anchorId: '' };
      actors.set(id, actor);
      return actor;
    } catch (error) {
      console.warn('kamakura story actor skipped:', id, error);
      failed.add(model);
      return null;
    }
  }
  function pose(actor, moving, speed, dt) {
    const clip = moving ? 'Casual_Walk' : 'Stand_and_Chat';
    const scale = clip === 'Casual_Walk' ? Math.max(0.55, Math.min(1.8, speed / 0.65)) : 1;
    if (actor.ch.currentName !== clip) actor.ch.play(clip, { fade: 0.18, timeScale: scale });
    else if (actor.ch.current) actor.ch.current.timeScale = scale;
    actor.ch.update(dt); // 会話と歩行でも、動作の再生後に腕を自然な位置へ下ろす。
    const y = terrain()?.heightAt?.(actor.x, actor.z);
    actor.ch.root.position.set(actor.x, Number.isFinite(y) ? y : 0, actor.z);
    actor.ch.root.rotation.y = actor.yaw + Math.PI;
    const cam = context.camera?.position;
    actor.ch.root.visible = !cam || Math.hypot(cam.x - actor.x, cam.z - actor.z) > 1.3;
  }
  function moveFollow(id, actor, dt) {
    const hero = context.hero;
    if (!hero?.pos) return;
    const index = Math.max(0, followers.indexOf(id));
    const yaw = hero.yaw || 0;
    // 真後ろはカメラの線上なので、斜め後ろ（左右に1.5m）を歩かせる。真後ろだと画面の手前を人がふさいだ（親の確認・ブラウザ）
    const back = FOLLOW_GAP * (0.55 + 0.15 * index);
    const side = index % 2 === 0 ? 2 : -2;
    const goal = walkableSpot(hero.pos.x + Math.sin(yaw) * back + Math.cos(yaw) * side, hero.pos.z + Math.cos(yaw) * back - Math.sin(yaw) * side, 6);
    const gap = Math.hypot(actor.x - hero.pos.x, actor.z - hero.pos.z);
    if (!actor.seen || gap > FOLLOW_MAX || !standingOK(actor.x, actor.z)) {
      actor.x = goal.x; actor.z = goal.z; actor.yaw = yaw; actor.seen = true;
      pose(actor, false, 0, dt);
      return;
    }
    const dx = goal.x - actor.x, dz = goal.z - actor.z, dist = Math.hypot(dx, dz);
    if (dist > 0.18) {
      const speed = Math.min(3.2, Math.max(1.15, dist * 1.5));
      const step = Math.min(dist, speed * dt);
      actor.x += dx / dist * step; actor.z += dz / dist * step;
      actor.yaw = Math.atan2(-dx, -dz);
      pose(actor, true, speed, dt);
    } else {
      actor.yaw = yaw;
      pose(actor, false, 0, dt);
    }
  }
  function syncActors(dt) {
    const want = new Map();
    followers.forEach(id => want.set(id, { mode: 'follow' }));
    for (const [id, pos] of parked) if (!want.has(id)) want.set(id, { mode: 'park', pos });
    for (const p of stop.points || []) for (const npc of spokenNpcs(p.npcs, flags)) {
      if (!want.has(npc.id)) want.set(npc.id, { mode: 'stand', point: p, at: npc.at });
    }
    for (const [id, actor] of actors) if (!want.has(id)) actor.ch.root.visible = false;
    for (const [id, spec] of want) {
      const actor = ensure(id);
      if (!actor) continue;
      const hero = context.hero;
      if (spec.mode === 'follow') { actor.anchored = false; moveFollow(id, actor, dt); continue; }
      if (spec.mode === 'park') {
        if (!actor.anchored) { actor.x = spec.pos.x; actor.z = spec.pos.z; actor.anchored = true; actor.anchorId = 'park'; }
      } else if (!actor.anchored || actor.anchorId !== spec.point.id) {
        const spot = worldOf(spec.point);
        if (!spot) continue;
        const at = spec.at || [0, 0];
        const placed = walkableSpot(spot.x + (at[0] || 0), spot.z - (at[1] || 0), 6);
        actor.x = placed.x; actor.z = placed.z; actor.anchored = true; actor.anchorId = spec.point.id; actor.seen = true;
      }
      if (hero?.pos && story.talk && (story.talk.id === spec.point?.id || spec.mode === 'park')) {
        actor.yaw = Math.atan2(-(hero.pos.x - actor.x), -(hero.pos.z - actor.z));
      }
      pose(actor, false, 0, dt);
    }
  }
  async function loadModels() {
    let api;
    try { api = await import('./characters.js'); }
    catch (error) { console.warn('kamakura story models skipped:', error); return; }
    if (disposed) return;
    Character = api.Character;
    const names = [...new Set([...castIds()].map(id => MODELS[id]).filter(Boolean))];
    for (const name of names) {
      if (disposed) return;
      try {
        const part = await api.loadRoster({ names: [name] });
        if (disposed) { releaseRoster(part); return; }
        roster.meta = part.meta;
        for (const [key, tpl] of part.templates) roster.templates.set(key, tpl);
        part.templates.clear();
        ready.add(name);
      } catch (error) {
        console.warn('kamakura story model skipped:', name, error);
        failed.add(name);
      }
    }
  }
  function jump(id) {
    const pos = positions()[id];
    if (!pos || !context.hero?.place) return false;
    if (context.flight?.active) context.flight.action('F');
    const hero = context.hero.pos;
    let dx = (hero?.x ?? pos.x) - pos.x, dz = (hero?.z ?? pos.z) - pos.z, d = Math.hypot(dx, dz);
    if (d < 0.5) { dx = 0; dz = 1; d = 1; }
    const spot = walkableSpot(pos.x + dx / d * 3, pos.z + dz / d * 3, 6);
    const yaw = Math.atan2(-(pos.x - spot.x), -(pos.z - spot.z));
    context.hero.place(spot.x, spot.z, yaw);
    if (context.rig) { context.rig.yaw = yaw; context.rig.pitch = 0.2; context.rig.snap?.(); }
    for (const actor of actors.values()) actor.seen = false;
    return true;
  }
  const api = {
    state: () => ({
      place: stop.id,
      done: [...story.done],
      open: objectivesOpen(stop, story.done).map(p => p.id),
      talking: !!story.talk,
      choosing: story.talk?.phase === 'choice',
      exit: exitOpen(stop, story.done),
      leaving: !!leaving,
      arrival: !story.arrived,
      followers: [...followers],
      actors: [...actors.entries()].filter(([, a]) => a.ch.root.visible).map(([id, a]) => ({ id, x: Math.round(a.x * 10) / 10, z: Math.round(a.z * 10) / 10 })),
      hero: context.hero?.pos ? { x: Math.round(context.hero.pos.x * 10) / 10, z: Math.round(context.hero.pos.z * 10) / 10 } : null,
      choice: { ...campaign.choices },
    }),
    skipArrival: () => { if (!story.arrived) endArrival(); },
    jump,
    talk: () => {
      if (!story.arrived || story.talk) return false;
      const id = nearestTarget()?.id || guideObjective(stop, story.done)?.id || (exitOpen(stop, story.done) ? 'exit' : null);
      if (!id) return false;
      start(id);
      return true;
    },
    advance: () => {
      if (leaving) return false;
      if (!story.arrived) { skipBeat(); return true; }
      if (story.talk?.phase === 'choice') return false;
      if (!story.talk) return false;
      goNext();
      return true;
    },
    choose: onChoose,
  };
  if (qa) globalThis.__kzStory = api;

  applyLock();
  return {
    beforeHero() { if (!disposed) applyLock(); },
    update(frame) {
      if (disposed) return;
      const dt = Math.max(0, Math.min(0.1, frame?.dt || 0));
      frames += 1;
      if (frames >= 3 && !loading) { loading = true; void loadModels(); }
      if (leaving) {
        leaveT += dt;
        if (!left && leaveT >= 0.62) { left = true; globalThis.location.href = leaving; }
        applyLock();
        return;
      }
      if (!story.arrived) {
        arrivalT += dt;
        if (arrivalT >= (arrivalPhase === 'title' ? TITLE_SEC : LINE_SEC)) skipBeat();
      } else {
        const face = story.talk && story.talk.phase !== 'choice' ? talkFace(stop, story, flags) : null;
        if (face?.type === 'line' && face.pause > 0) { lineT += dt; if (lineT >= face.pause) goNext(); }
        const stepped = stepBanter(stop, story, dt, { flags });
        story = stepped.state;
        if (stepped.cue) {
          banterEl.hidden = false;
          banterName.textContent = stepped.cue.who === 'narrator' ? '' : (CAST[stepped.cue.who] || '');
          banterLine.textContent = stepped.cue.text;
        } else banterEl.hidden = true;
      }
      tickToast(dt);
      syncActors(dt);
      syncPillars();
      refreshGuide();
      const near = story.arrived && !story.talk ? nearestTarget() : null;
      talkBtn.hidden = !near;
      if (near) talkLabel.textContent = near.kind === 'exit' ? near.label : '話す';
      applyLock();
    },
    setPaused(on) { paused = !!on; if (!paused && !disposed) applyLock(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      ac.abort();
      ui.remove();
      if (hold) { hold.flight = false; hold.input = false; }
      doc.body?.classList.remove('kz-story-busy');
      if (!paused) context.input?.setEnabled(true);   // 層が途中で閉じても、主人公を止めたままにしない
      hideDialogue();
      toast?.classList.remove('on');
      fade?.classList.remove('on');
      if (context.hud && prevFlight) context.hud.setFlight = prevFlight;
      if (flightBox) flightBox.hidden = !!flightWas;
      if (timeBtn) timeBtn.hidden = !!timeWas;
      if (infoEl) infoEl.hidden = !!infoWas;
      if (context.hud?.dodge) context.hud.dodge.disabled = false;
      if (context.hud?.cut) context.hud.cut.disabled = false;
      for (const actor of actors.values()) actor.ch.dispose();
      actors.clear();
      releaseRoster(roster);
      for (const mesh of pillars.values()) mesh.material.dispose();
      pillars.clear();
      pillarGeo.dispose();
      pillarMat.dispose();
      pillarGroup.removeFromParent();
      if (qa && globalThis.__kzStory === api) delete globalThis.__kzStory;
    },
  };
}

function releaseRoster(roster) {
  if (!roster?.templates) return;
  const geometries = new Set(), materials = new Set(), textures = new Set(), skeletons = new Set();
  for (const tpl of roster.templates.values()) tpl.scene?.traverse(o => {
    if (o.geometry) geometries.add(o.geometry);
    if (o.skeleton) skeletons.add(o.skeleton);
    for (const m of [].concat(o.material || [])) {
      materials.add(m);
      for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
    }
  });
  for (const v of skeletons) v.dispose?.();
  for (const v of geometries) v.dispose?.();
  for (const v of textures) v.dispose?.();
  for (const v of materials) v.dispose?.();
  roster.templates.clear();
}
