import { BRIDGES, deckHeight } from '../../dist/valley/kamakura-bridges.js';
import { RIVERLIFE_ART as ART } from '../../dist/valley/kamakura-riverlife-kit.js';
import { riverRocks } from '../../dist/valley/kamakura-river-rocks.js';
import { prepareRivers } from '../../dist/valley/kamakura-rivers.js';
import { BANK_WIDTH, bankWaterlineRibbon } from '../../dist/valley/kamakura-bank-wet.js';
import { createSignedShoreJob, shoreHash, shorePropAt, riverPropAt } from '../../dist/valley/kamakura-shore.js';
import { shorePropShape } from '../../dist/valley/kamakura-shore-props.js';
import { HARBOR, prepareHarbor, harborMotion } from '../../dist/valley/kamakura-harbor.js';
import { heading } from './placement.mjs';

// 元の決まりは、床の高さを「道と川が交わる点」の水位から決める。流れの急な所では、床の上流側の角が水に沈む。
// 床の下でいちばん高い水位から決め直し、岸への取り付けも同じ傾きの上限で引き直す。
export function liftDecks(sites, rivers, terrain) {
  const { bankClearance, thickness, sample, rampDeg, rampMax } = BRIDGES;
  const steps = rivers.flatMap(r => r.xy_m.slice(1).map((b, i) => ({ a: r.xy_m[i], b,
    width: [r.width_m[i], r.width_m[i+1]], level: [r.water_elev_m[i], r.water_elev_m[i+1]] })));
  const waterAt = (x, z) => Math.max(...steps.map(({ a, b, width, level }) => {
    const e = b[0] - a[0], n = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * e + (-z - a[1]) * n) / (e*e + n*n)));
    const mix = ([p, q]) => p + (q - p) * t;
    return Math.hypot(x - a[0] - e*t, -z - a[1] - n*t) <= mix(width) / 2 ? mix(level) * (terrain.vscale ?? 1) : -Infinity;
  }));
  for (const s of sites) {
    const spot = (u, v = 0) => [s.x + s.ux*u - s.uz*v, s.z + s.uz*u + s.ux*v];
    let deck = s.deck;
    for (let u = s.start; u <= s.end; u += sample) for (const v of [-s.width / 2, 0, s.width / 2]) {
      const water = waterAt(...spot(u, v));
      if (water > terrain.heightAt(...spot(u, v))) deck = Math.max(deck, water + bankClearance + thickness);
    }
    if (deck === s.deck) continue;
    const land = (bank, sign) => {
      for (let run = sample; run <= rampMax; run += sample) {
        const u = bank + sign * run, y = terrain.heightAt(...spot(u));
        if (Math.abs(deck - y) / run <= Math.tan(rampDeg * Math.PI / 180)) return [u, y];
      }
      throw Error(`${s.road}: no gentle approach for the raised deck`);
    };
    const [start, startY] = land(s.left, -1), [end, endY] = land(s.right, 1);
    Object.assign(s, { deck, start, startY, end, endY });
    for (const p of s.piers) p.top = deckHeight(s, p.u) - thickness;
    const edge = s.width / 2 + BRIDGES.railWidth, corners = [start, end].flatMap(u => [-edge, edge].map(v => spot(u, v)));
    Object.assign(s, { minX: Math.min(...corners.map(c => c[0])), maxX: Math.max(...corners.map(c => c[0])),
      minZ: Math.min(...corners.map(c => c[1])), maxZ: Math.max(...corners.map(c => c[1])) });
  }
  return sites;
}

function bridge(s, { at, xyz }) {
  const length = s.end - s.start, yaw = heading(s.ux, s.uz);
  const point = (u, v = 0, lift = 0) => ({ x: s.x + s.ux*u - s.uz*v, z: s.z + s.uz*u + s.ux*v,
    y: deckHeight(s, u) + lift });
  // bridgeGeometry in kamakura-riverlife-kit: the visible rails sit on the deck edges.
  // bridgeRailBoxes are offset farther out to leave the whole deck walkable.
  const boards = Math.min(ART.plankMax, Math.ceil(length / ART.plankLength));
  const n = Math.min(ART.postMax - 1, Math.ceil(length / ART.postSpacing));
  const rails = [-1, 1].map(side => {
    const v = side * s.width / 2;
    const posts = Array.from({ length: n + 1 }, (_, i) => ({
      ...at(point(s.start + length * i / n, v), yaw), height_m: BRIDGES.railHeight,
      width_m: (i === 0 || i === n) && s.roadWidth >= BRIDGES.maxWidth ? ART.mainPostWidth : ART.postWidth,
    }));
    const levels_m = Array.from({ length: ART.railLevels }, (_, k) => Array.from({ length: 4 }, (_, i) =>
      xyz(point(s.start + length * i / 3, v, BRIDGES.railHeight * (k+1) / ART.railLevels))));
    return { side, posts, levels_m, thickness_m: ART.railDepth };
  });
  return { ...at(s, yaw), road: s.road, river: s.river, length_m: length, span_m: s.span,
    width_m: s.width, thickness_m: BRIDGES.thickness, deck_up_m: s.deck, rise_m: s.rise,
    start_m: s.start, banks_m: [s.left, s.right], plank_gap_m: ART.plankGap,
    deck_m: Array.from({ length: boards + 1 }, (_, i) => xyz(point(s.start + length * i / boards))),
    rails, piers: s.piers.map(p => ({ ...at(p, yaw), top_up_m: p.top, width_m: ART.pierWidth })) };
}

// At the head of a river one bank can start beyond the last grid sample.
// Intersect the edge with the terrain, preserving its direction.
function clipBank(a, b, { bounds }) {
  let lo = 0, hi = 1;
  for (const [k, min, max] of [['x', bounds.minX, bounds.maxX], ['z', bounds.minZ, bounds.maxZ]]) {
    const d = b[k] - a[k];
    if (!d) {
      if (a[k] < min || a[k] > max) return null;
      continue;
    }
    const u = (min - a[k]) / d, v = (max - a[k]) / d;
    lo = Math.max(lo, Math.min(u, v));
    hi = Math.min(hi, Math.max(u, v));
  }
  const sample = t => ({ x: a.x + (b.x - a.x)*t, z: a.z + (b.z - a.z)*t });
  return hi > lo ? [sample(lo), sample(hi)] : null;
}

function banks({ terrain, data, at, xyz, quality }) {
  const out = [];
  for (const r of prepareRivers(data.rivers, terrain.vscale, quality).ribbons) {
    const { positions, indices } = bankWaterlineRibbon(r, terrain);
    const vertex = i => ({ x: positions[3*i], z: positions[3*i+2] });
    // bankSurfaceRibbonSteps extrudes each surviving waterline edge outwards.
    for (let k = 0; k < indices.length; k += 6) for (const side of [0,1]) {
      const edge = clipBank(vertex(indices[k] + side), vertex(indices[k+2] + side), terrain);
      if (!edge) continue;
      const [a,b] = edge, dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
      if (length < 1e-5) continue;
      out.push({ ...at({ x: (a.x+b.x)/2, z: (a.z+b.z)/2 }, heading(dx, dz)),
        river: r.id, side: side ? 'right' : 'left', xyz_m: edge.map(xyz), length_m: length, width_m: BANK_WIDTH });
    }
  }
  return out;
}

function shore({ data, terrain, at, cells }) {
  if (!data.meta.sea && !data.rivers) return [];
  // buildKamakuraSea swaps in this signed field after the coarse preview.
  const job = createSignedShoreJob(terrain, { sea: data.meta.sea });
  while (!job.done) job.step(4096);
  const t = { ...terrain, shoreSigned: job.field };
  const out = [], kinds = ['pebble', 'weed', 'wood', 'shell'];
  // buildShoreProps.update scans a moving 2 m lattice. Visit each site once,
  // before the per-view limits of 60 objects and two pieces of driftwood.
  for (const [i,j] of cells(2)) {
    const x = 2*i, z = 2*j, river = !!t.riverDistanceAt && riverPropAt(t, x, z);
    if (!river && (shoreHash(x,z) > .22 || !shorePropAt(t, null, x, z))) continue;
    let { type, size } = shorePropShape(x,z);
    const distance = (a,b) => job.field.signedDistanceAt(a,b);
    if (river) {
      type = shoreHash(x,z,34) < .3 ? 1 : 0;
      size = type ? .42 + shoreHash(x,z,35)*.30 : .18 + shoreHash(x,z,36)*.23;
    } else if (type === 1 && -distance(x,z) < 7) {
      type = 0;
      size = .05;
    }
    let yaw = shoreHash(x,z,3)*6.283;
    if (type === 2) yaw = Math.atan2(distance(x+1,z)-distance(x-1,z), distance(x,z+1)-distance(x,z-1))
      + (.5 - shoreHash(x,z,4))*.35;
    const thick = type === 2 ? .03 + shoreHash(x,z,9)*.02 : type === 3 ? size*.35 : size;
    out.push({ ...at({ x, z, yaw }), kind: kinds[type], river, width_m: size, depth_m: type === 2 ? thick : size,
      height_m: river && type === 1 ? size*3 : thick });
  }
  return out;
}

export function harborItems({ items = [], infra = [] }, { at, xyz }) {
  const out = { beach_boats: [], racks: [], sails: [], harbor_boats: [], harbor_props: [] };
  const keys = { beach: 'beach_boats', rack: 'racks', sail: 'sails', harbour: 'harbor_boats' };
  for (const p of items) {
    const pose = p.afloat ? harborMotion(p, 0, {}) : p;
    const item = { ...at(p, pose.yaw), width_m: p.w, depth_m: p.d, group: p.group, bundle: p.bundle,
      ...(p.kind === 'rack' && { height_m: HARBOR.rackHeight }),
      ...(p.afloat && { start_m: xyz(pose), phase_rad: p.phase, period_s: p.period }),
      tilt_x_rad: pose.tiltX ?? 0, tilt_z_rad: pose.tiltZ ?? 0, afloat: p.afloat };
    if (p.kind === 'sail') {
      item.route_m = [-.5, .5].map(k => xyz({ x: p.x + p.tx*k*HARBOR.routeSpan, y: p.y, z: p.z + p.tz*k*HARBOR.routeSpan }));
      item.speed_mps = HARBOR.speed;
    }
    out[keys[p.kind]].push(item);
  }
  for (const p of infra) {
    if (p.kind === 'rope') {
      const dx = p.endX - p.x, dz = p.endZ - p.z;
      out.harbor_props.push({ ...at(p, heading(dx,dz)), kind: p.kind, length_m: Math.hypot(dx, p.endY-p.y, dz),
        end_m: [p.endX, -p.endZ, p.endY] });
    } else out.harbor_props.push({ ...at(p), kind: p.kind, width_m: p.w, depth_m: p.d });
  }
  return out;
}

export function waterfront(ctx, sites) {
  const { data, terrain, quality, at } = ctx;
  const { rocks, foam } = riverRocks(data, terrain, sites, quality);
  const harbor = data.meta.sea && prepareHarbor(ctx);
  return { bridges: sites.map(s => bridge(s, ctx)), ...harborItems(harbor ?? {}, ctx),
    shore: shore(ctx), wet_banks: banks(ctx),
    rocks: rocks.map(p => ({ ...at(p), width_m: p.width, height_m: p.height, variant: p.variant,
      group: p.group, river: p.river, water_up_m: p.water })),
    foam: foam.map(p => ({ ...at(p, heading(p.tx,p.tz)), width_m: p.width, length_m: p.length,
      group: p.group, kind: p.kind, slope: p.slope ?? 0, speed_mps: p.speed })) };
}
