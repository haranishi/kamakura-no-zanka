import { atmosphereOptions, isEveningLike, sceneSearch } from '../../dist/valley/kamakura-atmosphere.js';
import { AVENUE, avenueBerm, avenueSample } from '../../dist/valley/kamakura-avenue.js';
import { bridgeSites, bridgeRailBoxes } from '../../dist/valley/kamakura-bridges.js';
import { buddhaHallMode, buddhaSearch, enclosingBuddhaHalls, facilitySolid, facilityExcludesTrees,
  FACILITY_HELD_BACK, causewayShown, ruinsEnabled } from '../../dist/valley/kamakura-facilities.js';
import { prepareBurntHall, prepareRuinHall, ruinWorld, RUIN_HALL } from '../../dist/valley/kamakura-ruin-hall.js';
import { createHabitat } from '../../dist/valley/kamakura-habitat.js';
import { houseChunks } from '../../dist/valley/kamakura-houses.js';
import { withStairRamps } from '../../dist/valley/kamakura-stairs.js';
import { prepareProps } from '../../dist/valley/kamakura-props.js';
import { prepareTownDress, TOWN_DRESS } from '../../dist/valley/kamakura-town-dress.js';
import { buildColliders } from '../../dist/valley/collision.js';
import { heading, placement } from './placement.mjs';
import { waterfront } from './waterfront.mjs';
import { life } from './life.mjs';

// buildKamakuraFacilities uses whole meshes for props and low footprints for
// collision. Keep the original stage's boxes and camera tests independent.
export function hallPlans(footprints, terrain, search) {
  const buddha = enclosingBuddhaHalls(footprints);
  const gates = footprints.filter(r => ['gate', 'romon', 'nagayamon'].includes(r.node.part)).map(r => r.bounds);
  const records = [], boxes = [], exclusionBoxes = [], plans = [];
  for (const r of footprints) {
    const { node, base, bounds } = r;
    if (FACILITY_HELD_BACK.has(node.part) && !causewayShown(search)) continue;
    const burnt = node.part === 'hall' && node.ruin === 'burnt' && ruinsEnabled(search) && !buddha.includes(r);
    if (burnt || (!buddhaHallMode(search) && buddha.includes(r))) {
      const minY = terrain.heightAt(base.x, base.z);
      const platform = { ...base, minY, maxY: minY + RUIN_HALL.baseHeight,
        height: RUIN_HALL.baseHeight, hollow: RUIN_HALL.baseWidth };
      records.push({ node: { ...node, part: 'platform', soft: true }, bounds: platform });
      exclusionBoxes.push(platform);
      const plan = (burnt ? prepareBurntHall : prepareRuinHall)(
        { ...base, minY, maxY: minY + bounds.height, height: bounds.height }, terrain, gates);
      plans.push(plan);
      boxes.push(...plan.boxes);
    } else {
      records.push(r);
      if (facilitySolid(node)) boxes.push(base);
      if (facilityExcludesTrees(node)) exclusionBoxes.push(base);
    }
  }
  return { records, boxes, exclusionBoxes, plans };
}

export function hallParts(plans, { at, xyz }) {
  const burnt_hall = [], buddha_ruins = [];
  for (const { box, items, burnt } of plans) {
    // ruinHallGeometry stores horizontal offsets in the gate-facing frame, y is absolute.
    const point = ([u, y, v]) => ({ ...ruinWorld(box, u, v), y });
    for (const p of items) {
      const start = point(p.centre ?? [p.u, p.y, p.v]);
      const end = p.end ?? (p.kind === 'post' && [p.u + (p.du || 0), p.y + p.h, p.v + (p.dv || 0)]);
      const tip = end && point(end);
      const yaw = tip && (tip.x !== start.x || tip.z !== start.z)
        ? heading(tip.x - start.x, tip.z - start.z) : box.rotY + (p.yaw || 0);
      const size = p.vertices ? { outline_m: p.vertices.map(v => xyz(point(v))),
        radius_m: Math.max(...p.vertices.map(([u,,v]) => Math.hypot(u - p.centre[0], v - p.centre[2]))) }
        : p.shape === 'beam' ? { width_m: p.w, length_m: Math.hypot(tip.x-start.x, tip.y-start.y, tip.z-start.z) }
        : { width_m: p.w, height_m: p.h, depth_m: p.d };
      (burnt ? burnt_hall : buddha_ruins).push({ ...at(start, yaw), node: box.id, kind: p.kind,
        shape: p.shape, ...size, ...(tip && { end_m: xyz(tip) }) });
    }
  }
  return { burnt_hall, buddha_ruins };
}

function avenue({ data, terrain, at, xyz }) {
  const plan = data.avenue;
  const pines = [], torii = [], berms = [], tufts = [];
  if (plan) {
    for (const p of plan.pines) pines.push({ ...at(p), id: p.id, height_m: p.height, crown_radius_m: p.crown,
      variant: p.variant, lean_rad: p.lean, tint: p.tint, wind_phase: p.phase, thin_rank: p.rank });
    for (const p of plan.torii) torii.push({ ...at(p), number: p.target === AVENUE.fractions[0] * plan.axis.length ? 2 : 1,
      opening_m: p.opening, height_m: p.height, width_m: p.opening * (1 + 2 * AVENUE.beamOverhang),
      posts_m: p.posts.map(xyz), post_radius_m: AVENUE.postRadius });
    const { segments, tufts: { positions } } = avenueBerm(plan, terrain);
    for (const { from, to, side, rows } of segments) {
      const sample = s => avenueSample(plan.axis, s, side * (plan.axis.width / 2 - AVENUE.bermInset));
      const mid = sample((from + to) / 2);
      const sections_m = rows.map(row => row.map(([x,y,z]) => [x,-z,y]));
      berms.push({ ...at(mid, heading(mid.dx, mid.dz)), side, width_m: AVENUE.bermWidth, length_m: to - from,
        height_m: Math.max(0, ...rows.flat().map(([x,y,z]) => y - terrain.heightAt(x,z) - AVENUE.groundLift)),
        xyz_m: [xyz(sample(from)), xyz(sample(to))], sections_m });
    }
    // avenueBerm emits five triangles per tuft. The first edge straddles the shared root.
    for (let i = 0; i < positions.length; i += AVENUE.tuftBlades * 9) {
      const x = (positions[i] + positions[i+3]) / 2, y = positions[i+1], z = (positions[i+2] + positions[i+5]) / 2;
      const tips_m = Array.from({ length: AVENUE.tuftBlades }, (_, j) => {
        const k = i + j * 9 + 6;
        return [positions[k], -positions[k+2], positions[k+1]];
      });
      tufts.push({ ...at({ x, y, z }, heading(tips_m[0][0] - x, -tips_m[0][1] - z)),
        width_m: AVENUE.tuftWidth, height_m: Math.max(...tips_m.map(t => t[2] - y)), tips_m });
    }
  }
  return { pines, torii, berms, tufts };
}

function props(ctx) {
  const { time, at } = ctx;
  const out = { pavers: [], lanterns: [], gorinto: [], jizo: [], banners: [], yards: [], boats: [], hearth_smoke: [] };
  const keys = { paver: 'pavers', lantern: 'lanterns', gorinto: 'gorinto', jizo: 'jizo', nobori: 'banners',
    yard: 'yards', boat: 'boats', smoke: 'hearth_smoke' };
  for (const p of prepareProps(ctx, { time }).items) {
    out[keys[p.kind]].push({ ...at(p), scale: p.scale, variant: p.variant, group: p.group, age: p.age,
      tilt_x_rad: p.tiltX, tilt_z_rad: p.tiltZ,
      ...(p.kind === 'paver' && { width_m: p.w, depth_m: p.d, row: p.row, col: p.col, edge: p.edge }),
      // createKamakuraProps adds a glow mesh to each lantern at these hours.
      ...(p.kind === 'lantern' && { lit: isEveningLike(time) || time === 'golden' }) });
  }
  return out;
}

function town({ data, at, xyz }, dress) {
  const out = { fences: [], burnt: [], repair: [], gardens: [], tents: [], smoke: [], lanes: [] };
  const keys = { burnt: 'burnt', repair: 'repair', garden: 'gardens', tent: 'tents', smoke: 'smoke' };
  for (const p of dress.items) {
    const height = TOWN_DRESS.fenceHeights[p.kind];
    const item = { ...at(p), plot: p.plot, width_m: p.w, depth_m: p.d, slope_x: p.gx, slope_z: p.gz };
    if (height) {
      const xyz_m = [-.5, .5].map(t => xyz({ x: p.x + t * p.w * Math.cos(p.yaw), z: p.z - t * p.w * Math.sin(p.yaw) }));
      out.fences.push({ ...item, kind: p.kind, height_m: height, edge: p.edge, mode: p.mode, xyz_m });
    } else out[keys[p.kind]].push({ ...item, stakes: p.stakes });
  }
  for (const [id, lane] of Object.entries(data.lanes || {})) {
    const points = lane.xyz_m.map(([x,n]) => ({ x, z: -n }));
    const [a,b] = points;
    out.lanes.push({ ...at(a, heading(b.x - a.x, b.z - a.z)), id, width_m: lane.width_m, xyz_m: points.map(xyz) });
  }
  return out;
}

export function dressing(data, terrain, houseBoxes, footprints, ground) {
  const { meta, surface } = data;
  const search = buddhaSearch(meta, sceneSearch(meta));
  const facilities = hallPlans(footprints, terrain, search);
  // buildKamakuraHouses visits boxes in chunk order. Prop occupancy depends on this order.
  const byId = new Map(houseBoxes.map(b => [b.id, b]));
  const boxes = data.houses ? houseChunks(data.houses).flatMap(c => c.items.map(i => byId.get('house-' + i.id))) : [];
  const habitat = createHabitat({ terrain, meta, surface, housePoints: boxes });
  const sites = bridgeSites(data, terrain);
  const dress = prepareTownDress({ data, terrain }) ?? { items: [], boxes: [] };
  // createFieldMap tests only box colliders. Include all layers once their placement jobs have settled.
  const colliders = buildColliders({ bounds: terrain.bounds,
    extraBoxes: [...boxes, ...facilities.boxes, ...bridgeRailBoxes(sites, terrain), ...dress.boxes] });
  const walking = withStairRamps(ground, data.facilities?.nodes, { search });
  const ctx = { data, terrain, walking, facilities, houses: { boxes }, habitat, colliders, search,
    time: atmosphereOptions(search).time, quality: 'standard', ...placement(terrain) };
  return { ...avenue(ctx), ...props(ctx), ...town(ctx, dress), ...hallParts(facilities.plans, ctx),
    ...waterfront(ctx, sites), ...life(ctx) };
}
