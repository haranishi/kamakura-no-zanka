import { STOPS } from '../../dist/valley/campaign-story.js';
import { OPENING } from '../../dist/valley/opening-data.js';
import { nearestFree, rayClip } from '../../dist/valley/collision.js';
import { overlookConfig, overlookPose } from '../../dist/valley/kamakura-fly.js';
import { bearing } from './placement.mjs';

const stop = STOPS[0];
export const mapId = stop.map;
export const mapIds = STOPS.filter(s => s.map).map(s => s.map);

function resolveLines(lines) {
  return lines.map(line => {
    if (!line.ref) return line;
    const text = OPENING.lines[line.ref]?.text;
    if (!text) throw Error(`opening-data.js: missing ${line.ref}`);
    return { ...line, text };
  });
}

export function readStop(meta) {
  function objective(p) {
    const place = meta.places.find(q => q.name === p.place);
    if (!p.en && !place) throw Error(`meta.json: missing place ${p.place}`);
    const [e, n] = p.en ?? [place.x, place.y], [de, dn] = p.offset ?? [0, 0];
    return { ...p, id: p.id ?? 'exit', en: [e + de, n + dn], lines: resolveLines(p.lines) };
  }
  return { ...stop, arrival: resolveLines(stop.arrival), travel: resolveLines(stop.travel),
    points: stop.points.map(objective), exit: objective(stop.exit),
    banter: stop.banter.map(b => ({ ...b, lines: resolveLines(b.lines) })) };
}

// The trail ends short of both objectives. Link it to the story markers
// around the summit slope, west end of the fence and west side of the hall.
// These offsets are specific to this map. The exit is uphill of the spawn.
function path(ground, roads, sites) {
  const [start, elder, temple, exit] = sites;
  const trail = roads['valley-trail'];
  if (!trail?.xyz_m?.length) throw Error('roads.json: missing valley-trail');
  const [junction, ...branch] = trail.xyz_m;
  const shift = ([x, n], dx, dn) => [x + dx, n + dn];
  const route = [];
  function append([east, north], width = 2.2) {
    const last = route.at(-1);
    const steps = last ? Math.ceil(Math.hypot(east - last[0], north - last[1]) / 1.25) : 1;
    for (let j = 1; j <= steps; j++) {
      const e = j === steps ? east : last[0] + (east - last[0]) * j / steps;
      const n = j === steps ? north : last[1] + (north - last[1]) * j / steps;
      route.push([e, n, ground.heightAt(e, -n), width]);
    }
  }
  function mark(site) {
    append([site.east, site.north]);
    site.route_index = route.length - 1;
  }
  mark(exit);
  mark(start);
  append([start.east + 5, start.north + 4]);
  mark(elder);
  for (const [dx, dn] of [[4, 17], [-5, 11], [-9, 5], [-9, -4]]) append(shift(junction, dx, dn));
  for (const p of branch) append(p, trail.width_m);
  append(shift(branch.at(-1), -7, -7));
  append([temple.east - 13, temple.north - 6]);
  append([temple.east, temple.north - 5.5]);
  temple.approach_index = route.length - 1;
  mark(temple);
  return route;
}

function overlook(meta) {
  const view = overlookConfig(meta.overlook);
  if ('east' in view) return view;
  const pose = overlookPose(meta.places, view);
  if (!pose) throw Error('meta.json: cannot resolve overlook');
  return { east: pose.pos.x, north: -pose.pos.z, height: pose.pos.y, bearing: bearing(pose.yaw),
    pitch: view.pitch, fov: pose.fov };
}

export function staging({ meta, roads }, ground, colliders) {
  const { spawn } = meta;
  const start = { id: 'spawn', east: spawn.x, north: spawn.y, up: ground.heightAt(spawn.x, -spawn.y), radius_m: 1 };
  const cameras = [
    { id: 'overlook', ...overlook(meta) },
    { id: 'walk', east: start.east, north: start.north, height: start.up + 1.6,
      bearing: spawn.yaw_deg_clockwise_from_north, pitch: 12, fov: 60 },
  ];
  if (meta.world !== mapId) return { story: null, sites: [start], route: [], cameras };
  const story = readStop(meta);
  const sites = [start, ...[...story.points, story.exit]
    .map(({ id, en: [east, north], r }) => ({ id, east, north, up: ground.heightAt(east, -north), radius_m: r }))];
  const route = path(ground, roads, sites);
  const [, elder, temple] = sites;
  function portrait(site, offset, fov) {
    const point = story.points.find(p => p.id === site.id);
    // Match kamakura-story-view's standing radius and search distance. The
    // objective centre is a trigger and can be inside a building footprint.
    site.npcs = point.npcs.map(({ id, at: [de, dn] = [0, 0] }) => {
      const p = nearestFree(colliders, ground, site.east + de, -site.north - dn, .34, 6);
      if (!p) throw Error('No standing room for ' + id);
      return { id, east: p.x, north: -p.z, up: ground.heightAt(p.x, p.z) };
    });
    const north = site.north + offset, height = ground.heightAt(site.east, -north) + 1.6;
    for (const p of site.npcs) {
      for (const lift of [.1, 1.65]) {
        const eye = { x: site.east, y: height, z: -north };
        const target = { x: p.east, y: p.up + lift, z: -p.north };
        if (rayClip(colliders, ground, eye, target, .04) < 1) throw Error('Blocked camera: ' + site.id);
      }
    }
    const distance = Math.min(...site.npcs.map(p => Math.abs(p.north - north)));
    return { id: site.id, east: site.east, north, height, bearing: offset > 0 ? 180 : 0,
      pitch: Math.atan2(height - site.up - .85, distance) * 180 / Math.PI, fov };
  }
  cameras.push(portrait(elder, 4, 50), portrait(temple, -7, 60));
  return { story, sites, route, cameras };
}
