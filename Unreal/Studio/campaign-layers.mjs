import { SETS, footprintOf, prepareSets } from '../../dist/valley/kamakura-sets.js';
import { prepareSoldiers } from '../../dist/valley/kamakura-soldiers.js';
import { HORSE_LOADS, prepareHorses } from '../../dist/valley/kamakura-horses.js';
import { paddyGroups, paddyOrigin, paddySettings } from '../../dist/valley/kamakura-paddy-water.js';
import { bearing, heading, placement } from './placement.mjs';

function groundLine(points, terrain, steps = false) {
  const xyz_m = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1], [e, n] = points[i];
    const length = Math.hypot(e - a, n - b);
    const count = steps ? Math.max(1, Math.round(length / SETS.tread)) : Math.ceil(length / terrain.cell);
    for (let j = 0; j < count; j++) {
      const x = a + (e - a) * j / count, north = b + (n - b) * j / count;
      xyz_m.push([x, north, terrain.heightAt(x, -north)]);
    }
  }
  const [x, north] = points.at(-1);
  xyz_m.push([x, north, terrain.heightAt(x, -north)]);
  return xyz_m;
}

function camp(source, terrain) {
  if (!source) return { sets: { items: [], walls: [] }, boxes: [] };
  const plan = prepareSets(source, terrain);
  const { at } = placement(terrain);
  const items = plan.items.map(p => {
    // loadKamakura already decoded the defaults. Keep local shape parameters separate from world dimensions.
    const item = source.items[p.index];
    const { type, x, y, yaw, xy_m, ...options } = item;
    if (type === 'steps') {
      const [[a,b],[e,n]] = xy_m;
      return { kind: type, ...at(p, heading(e-a, b-n)), width_m: item.width, depth_m: Math.hypot(e-a, n-b),
        xyz_m: groundLine(xy_m, terrain, true), options };
    }
    const [width_m, depth_m] = footprintOf(item);
    return { kind: type, ...at(p, -p.yawDeg * Math.PI / 180), width_m, depth_m,
      ...(item.height && { height_m: item.height }), skirt_m: p.skirt, options };
  });
  const walls = source.walls.map(w => ({ kind: w.type, height_m: w.height, xyz_m: groundLine(w.xy_m, terrain) }));
  return { sets: { items, walls }, boxes: plan.boxes };
}

function rice({ meta, surface }, terrain) {
  if (!meta.paddy) return null;
  const settings = paddySettings(meta.paddy);
  const { width, height, cell_m: cell } = meta.grid;
  const [x0, z0] = paddyOrigin(width, height, cell);
  const heightAt = (i, j) => terrain.heightAt(x0 + i * cell, z0 + j * cell);
  const { groups } = paddyGroups({ width, height, cell, surface, heightAt, depth_m: settings.depth_m });
  return { ...settings, cell_m: cell, groups: groups.map(g => ({
    id: g.id, up: g.level, bearing: bearing(heading(...g.axis)),
    cells_m: g.cells.map(({ i, j }) => [x0 + i * cell, -(z0 + j * cell)]),
  })) };
}

const loads = new Map(Object.entries(HORSE_LOADS).map(([name, code]) => [code, name]));

export function campaignLayers(data, terrain, walking = terrain) {
  const { sets, boxes } = camp(data.sets, terrain);
  const context = { data, terrain, game: { terrain: walking } };
  const { at, xyz } = placement(walking);
  const soldiers = prepareSoldiers(context).soldiers.map(p => ({
    ...at(p), id: p.id, kind: p.kind, pose: p.pose, cape: p.cape, scale: p.scale, watch: p.watch, tint: p.tint,
  }));
  const horses = prepareHorses(context).horses.map(p => ({
    ...at(p), id: p.id, kind: p.kind, group: p.group, pose: p.pose, load: p.load, visual_load: loads.get(p.loadCode),
    rider: p.rider, scale: p.scale, coat: p.coat, crest: p.crest, lacing: p.lacing, pitch_rad: p.pitch,
    speed_mps: p.speed, start_m: p.s0, side_m: p.side, route_m: p.route?.map(xyz) ?? [],
  }));
  return { boxes, layers: { sets, soldiers, horses, paddy: rice(data, terrain) } };
}
