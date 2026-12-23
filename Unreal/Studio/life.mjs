import { prepareVeg } from '../../dist/valley/kamakura-veg.js';
import { vegLookOf } from '../../dist/valley/kamakura-tree-forms.js';
import { prepareStands, standChildCount } from '../../dist/valley/kamakura-stands.js';
import { kamakuraPaths } from '../../dist/valley/kamakura-roads.js';
import { kamakuraSpawn } from '../../dist/valley/kamakura-spawn.js';
import { FIELDS, FIELD_KINDS, FIELD_DENSITIES, fieldHash, fieldOptions, fieldMapDensity, createFieldMap, createFieldCell,
  stepFieldCell } from '../../dist/valley/kamakura-fields.js';
import { prepareFires, fireCounts } from '../../dist/valley/kamakura-fire.js';
import { createPersonState, resetPerson, stepPerson, preparePeople, peopleAmount } from '../../dist/valley/kamakura-people.js';
import { CROWD, crowdPlacementBatches, crowdMotion, crowdTraits } from '../../dist/valley/kamakura-crowd.js';
import { FAUNA, faunaAmounts, kiteCell, kitePosition, crowCrossing, crowSpan, crowWindow, flockCell, flockAllowed,
  insectSeed, insectPosition } from '../../dist/valley/kamakura-fauna.js';
import { DRIFT, DRIFT_KINDS, driftAmounts, driftSeeds } from '../../dist/valley/kamakura-drift.js';
import { cluster, heading } from './placement.mjs';

function stands({ data, terrain, search, houses, facilities, at, inside }) {
  if (!data.veg) return [];
  const options = { boxes: [...houses.boxes, ...facilities.exclusionBoxes], paths: kamakuraPaths(data) || {},
    spawn: kamakuraSpawn(terrain, search), look: vegLookOf(data.meta, search), search };
  const preparedVeg = prepareVeg(data.veg, terrain, options);
  const { distant } = prepareStands(data.veg, terrain, { ...options, preparedVeg });
  // Keep the original canopy centres. Moving an outlying clump to the edge would stack crowns.
  return [...distant.values()].flat().filter(inside).map(p => {
    // buildKamakuraStands (stands2): same id-keyed aspect and rotation as the instance matrix.
    const seed = Math.imul(p.id + 1, 1664525) >>> 0;
    const noise = salt => {
      const n = Math.imul(seed ^ salt, 2246822519) >>> 0;
      return ((n ^ (n >>> 13)) >>> 0) / 4294967296 * 2 - 1;
    };
    const aspect = salt => 1 + .15 * noise(salt);
    return { ...at({ ...p, y: p.y + .3*p.height }, p.yaw ?? noise(131)*Math.PI),
      id: p.id, tier: p.tier, species: p.sourceSpecies, count: p.trees ?? standChildCount(p.crown),
      radius_m: p.crown, height_m: p.height,
      scale_m: { east: p.crown * aspect(17), north: p.crown * aspect(89), up: p.height * .7 * aspect(43) } };
  });
}

// stepFieldCell's acceptance threshold is density * strength / 24.
// Strength never exceeds 1. Skip only impossible rolls before querying terrain.
export function finishFieldCell(map, job) {
  const limit = Math.max(...FIELD_DENSITIES) * job.density / 24;
  while (job.cursor < job.total) {
    const seed = job.seed + Math.imul(job.cursor + 1, 1013);
    if (fieldHash(job.cx, job.cz, seed + 5) < limit) stepFieldCell(map, job, 1);
    else job.cursor++;
  }
  if (!job.done) stepFieldCell(map, job, 0); // Include hand-placed shrubs.
}

function fields(ctx) {
  const { data, search, at, cells } = ctx;
  const options = fieldOptions(search), map = createFieldMap({ ...ctx, seed: options.seed });
  options.density *= fieldMapDensity(data.meta, search);
  const out = [];
  for (const [ix,iz] of cells(FIELDS.cell)) {
    const job = createFieldCell(map, ix, iz, options);
    finishFieldCell(map, job);
    const groups = new Map();
    for (const p of job.records) {
      if (!groups.has(p.kind)) groups.set(p.kind, []);
      groups.get(p.kind).push(p);
    }
    for (const [kind, plants] of groups) {
      const c = cluster(plants);
      out.push({ ...at(c), kind: FIELD_KINDS[kind], radius_m: c.radius_m, count: c.count,
        cell: [ix,iz], seed: job.seed, density: job.density });
    }
  }
  return out;
}

function fires(ctx) {
  const prepared = prepareFires(ctx), fire_sources = [], burning_houses = [];
  if (prepared) {
    const counts = fireCounts(prepared, ctx.quality).sources;
    // Source ids survive gaps in the filled town. Only the instance order indexes scene.houses.
    const indices = new Map(ctx.data.houses?.instances.map((p, i) => [p.id, i]));
    for (const s of prepared.sources) {
      const { embers, smoke, houses } = counts[s.index];
      fire_sources.push({ ...ctx.at(s), fire_id: s.index, strength: s.strength, radius_m: s.radius,
        embers, smoke, smoke_height_m: s.smokeHeight, ground: s.houses[0].ground });
      // emberOrigin cycles through houses. Smoke is shared by the entire source.
      for (const [i,h] of s.houses.slice(0, houses).entries()) {
        if (h.ground) continue;
        const id = Number(h.id.slice(6));
        if (!indices.has(id)) throw Error('Unknown burning house: ' + id);
        burning_houses.push({ ...ctx.at(h, h.rotY), house_id: id, house_index: indices.get(id), fire_id: s.index,
          width_m: h.w, depth_m: h.d, height_m: h.height, strength: s.strength,
          embers: Math.ceil((embers - i) / houses) });
      }
    }
  }
  return { fire_sources, burning_houses };
}

// 立ち位置（scene.json）と、歩く道筋（people.json）に、同じ配置を使う。
const placed = new WeakMap();
function inhabitants(ctx) {
  if (!placed.has(ctx)) {
    const amount = peopleAmount(ctx.search);
    // createKamakuraCrowd increases town density. Travellers already occur once
    // in the generator, so don't append its separately drawn companion again.
    const job = crowdPlacementBatches(ctx, amount * CROWD.density);
    let next;
    do { next = job.next(); } while (!next.done);
    placed.set(ctx, { ...preparePeople(ctx, amount), bodies: next.value });
  }
  return placed.get(ctx);
}
const groupOf = p => p.role === 'walker' ? p.id : p.group || p.id;
const adultHeight = p => crowdTraits(p).height * (p.child ? p.scale : 1);

function population(ctx) {
  const { spots, site, bodies } = inhabitants(ctx);
  const people = spots.map(p => {
    const state = resetPerson(createPersonState(), p);
    if (p.route) stepPerson(state, { x: Infinity, z: Infinity }, false, 0, 0, site, false);
    if (p.flight) state.y = ctx.walking.heightAt(state.x, state.z);
    return { ...ctx.at(state), id: p.id, group: groupOf(p), role: p.role, type: p.who, variant: p.variant,
      moving: !!p.route, scale: p.scale,
      ...(p.flight && { carry: p.carry, height_m: adultHeight(p) }) };
  });
  const crowds = [], groups = new Map();
  for (const body of bodies) {
    const p = body.spot, group = groupOf(p), motion = crowdMotion(body, 0, {});
    const point = p.flight ? motion : { x: p.x + body.dx * motion.travel, z: p.z + body.dz * motion.travel,
      yaw: heading(body.dx * motion.direction, body.dz * motion.direction) };
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(point);
  }
  for (const [group, members] of groups) {
    const c = cluster(members);
    crowds.push({ ...ctx.at(c, members[0].yaw), group, radius_m: c.radius_m, count: c.count });
  }
  return { people, crowds };
}

// 役・道筋・時刻のずれ。動きの規則（kamakura-people.js）が使う値だけを、そのまま写す。
// 高さは足の着く面で書く。地面の高さだと、橋を渡る人が川底を歩く。
export function walkers(ctx) {
  const { spots, bodies } = inhabitants(ctx), routes = {}, ids = new Map();
  const floor = p => ctx.walking.heightAt(p.x, p.z);
  function routeId(route) {
    if (!ids.has(route)) {
      ids.set(route, 'r' + ids.size);
      routes[ids.get(route)] = route.map(p => [p.x, -p.z, floor(p)]);
    }
    return ids.get(route);
  }
  // 近くの人と群れは別々に抽選されるので、番号だけでは別の人が重なる。
  const named = (id, crowd) => crowd ? 'crowd-' + id : id;
  const record = (p, crowd) => ({ ...ctx.at(p), up: floor(p), id: named(p.id, crowd), group: groupOf(p), crowd, role: p.role, type: p.who,
    variant: p.variant, scale: p.scale, phase_s: p.phase, ...(p.route && { route: routeId(p.route), length_m: p.length }),
    ...(p.harborShore && { harbor: true }),
    ...(p.flight && { speed_mps: p.speed, start_m: p.s0, side_m: p.side, carry: p.carry, height_m: adultHeight(p),
      guardian: p.guardian ? named(p.guardian, crowd) : null, handler: !!p.handler }) });
  return { schema: 'zanka-people/1', routes,
    people: [...spots.map(p => record(p, false)), ...bodies.map(b => record(b.spot, true))] };
}

function birds({ terrain, habitat, time, at, inside, cells }) {
  const kites = [], crows = [], flocks = [];
  const weights = p => habitat.at(p.x, p.z);
  // createKamakuraFauna.sample: clear the highest ground on both orbit axes
  // and the adjacent samples of the crow profile at the crossing centre.
  function ground(p, dx, dz, step, n) {
    let high = 0;
    for (let i = -n; i <= n; i++) high = Math.max(high, terrain.heightAt(p.x + dx*i*step, p.z + dz*i*step));
    return high;
  }
  for (const [i,j] of cells(FAUNA.kiteCell)) {
    const p = kiteCell(i,j);
    if (!inside(p) || p.roll >= faunaAmounts(weights(p), time).kites) continue;
    const step = (p.radius + 12) / 2;
    kites.push({ ...at(p, kitePosition(p, 0, [1,0]).yaw), radius_m: p.radius, count: 1, size_m: FAUNA.kiteSize,
      flight_up_m: p.height + Math.max(ground(p,1,0,step,2), ground(p,0,1,step,2)) });
  }
  for (const [i,j] of cells(FAUNA.crowCell)) {
    const p = crowCrossing(i,j,crowWindow(i,j,0));
    if (!inside(p) || terrain.heightAt(p.x,p.z) <= 0) continue;
    const h = weights(p);
    if (p.roll >= faunaAmounts(h, time).crows) continue;
    crows.push({ ...at(p, heading(p.dx,p.dz)), count: p.count, size_m: FAUNA.crowSize,
      flight_up_m: p.height + ground(p,p.dx,p.dz,crowSpan(p)/4,1) + 9*h.forest });
  }
  for (const [i,j] of cells(FAUNA.flockCell)) {
    const p = flockCell(i,j);
    if (!inside(p)) continue;
    const h = weights(p);
    if (p.roll < faunaAmounts(h, time).flocks && flockAllowed(p,h,terrain))
      flocks.push({ ...at(p), count: p.count, size_m: FAUNA.birdSize });
  }
  return { kites, crows, flocks };
}

// Insects and drift follow the viewer. Sample one stationary viewer per Web
// box, using the initial wind and the local steady-state population.
function airborne({ habitat, time, at, inside, cells }) {
  const butterflies = [], dragonflies = [], drift = [];
  const centre = (i,j,size) => ({ x: (i+.5)*size, z: (j+.5)*size });
  for (const [i,j] of cells(FAUNA.box)) {
    const viewer = centre(i,j,FAUNA.box);
    const amounts = faunaAmounts(habitat.at(viewer.x,viewer.z), time);
    for (const [kind, amount] of [amounts.butterflies, amounts.dragonflies].entries()) {
      // createKamakuraFauna.insects counts a partially faded last insect above .05.
      for (let k = 0; k < Math.ceil(amount); k++) {
        const p = insectPosition(insectSeed(k,kind), 0, [1,0], viewer);
        if (inside(p) && p.fade * Math.min(1, amount-k) > .05) {
          (kind ? dragonflies : butterflies).push({ ...at({ x: p.x, z: p.z, yaw: p.yaw }),
            lift_m: p.y, size_m: kind ? FAUNA.dragonflySize : FAUNA.butterflySize });
        }
      }
    }
  }
  const seeds = driftSeeds(DRIFT.standard);
  for (const [i,j] of cells(DRIFT.width)) {
    const p = centre(i,j,DRIFT.width);
    if (!inside(p)) continue;
    const amounts = driftAmounts(habitat.at(p.x,p.z), time);
    const counts = { leaf: 0, petal: 0, firefly: 0 };
    // createKamakuraDrift vertex shader: count seeds under the full gust threshold.
    for (const s of seeds) {
      const kind = DRIFT_KINDS[s.kind];
      if (kind !== 'dust' && s.roll < amounts[kind]) counts[kind]++;
    }
    if (counts.leaf || counts.petal || counts.firefly) drift.push({ ...at(p), width_m: DRIFT.width,
      height_m: DRIFT.height, bottom_m: DRIFT.bottom, ...counts });
  }
  return { butterflies, dragonflies, drift };
}

export function life(ctx) {
  return { fields: fields(ctx), stands: stands(ctx), ...fires(ctx), ...population(ctx), ...birds(ctx), ...airborne(ctx) };
}
