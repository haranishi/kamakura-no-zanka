import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseGlb, readAccessor } from '../../tools/lib/glb.mjs';
import { loadKamakura } from '../../dist/valley/kamakura-data.js';
import { DEFAULT_TIME, KAMAKURA_TIMES, kamakuraAtmosphere, sunPlace } from '../../dist/valley/kamakura-atmosphere.js';
import { createKamakuraTerrain } from '../../dist/valley/kamakura-terrain.js';
import { bridgeSites, withBridgeDecks } from '../../dist/valley/kamakura-bridges.js';
import { withStairRamps } from '../../dist/valley/kamakura-stairs.js';
import { houseBodyBounds, houseBox, houseMatrix, houseNodeName } from '../../dist/valley/kamakura-houses.js';
import { selectLampHouses } from '../../dist/valley/kamakura-lamps.js';
import { facilityFootprint, facilitySolid } from '../../dist/valley/kamakura-facilities.js';
import { buildColliders } from '../../dist/valley/collision.js';
import { describeWorld, surfaceClasses } from './heightfield.mjs';
import { bearing, heading } from './placement.mjs';
import { dressing, dressingContext } from './dressing.mjs';
import { walkers } from './life.mjs';
import { campaignLayers } from './campaign-layers.mjs';
import { forestFill } from './forest-fill.mjs';
import { mapId, mapIds, staging } from './story.mjs';
import { liftDecks } from './waterfront.mjs';
export { readStop } from './story.mjs';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// The Web loader tolerates missing scenery. Record failures even when the loader
// falls back, and require every advertised layer before producing any output.
export async function getMap(worlds, map = mapId) {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(map)) throw Error('Invalid map id');
  const files = new Map(), errors = [];
  async function fetchLocal(url) {
    const prefix = `/worlds-private/${map}/`, name = url.slice(prefix.length);
    if (!url.startsWith(prefix) || !/^[\w-]+\.(json|glb|bin)$/.test(name)) throw Error('Invalid world file name');
    try {
      const bytes = readFileSync(join(worlds, map, name));
      if (!bytes.length) throw Error('empty');
      const json = name.endsWith('.json') ? JSON.parse(bytes.toString('utf8')) : null;
      files.set(name, bytes);
      return { ok: true, json: () => json,
        arrayBuffer: () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
    } catch (e) {
      const failure = Error(`${name}: ${e.code ?? (e instanceof SyntaxError ? 'invalid JSON' : 'empty file')}`);
      errors.push(failure);
      throw failure;
    }
  }
  const data = await loadKamakura(fetchLocal, '?map=' + map);
  if (errors.length) throw errors[0];
  const { meta } = data;
  if (meta.world !== map) throw Error('meta.json: world id mismatch');
  for (const key of ['surface', 'ground', 'houses', 'veg', 'facilities', 'roads', 'rivers', 'works']) {
    if (map === mapId && !meta[key]) throw Error(`meta.json: missing ${key}`);
    if (meta[key] && !data[key]) throw Error(`Invalid ${key} data (${meta[key].file})`);
  }
  if (data.sandoNotice) throw Error('facilities.json: sando generation failed');
  const terrain = createKamakuraTerrain(data);
  const sites = bridgeSites(data, terrain);
  // The sites are cached per terrain, so the dressing reads the raised decks too.
  liftDecks(sites, data.rivers?.rivers ?? [], terrain);
  const ground = withBridgeDecks(terrain, sites);
  return { data, ground, terrain, files };
}

function treesFromSource(bytes) {
  // prepareAvenue changes the decoded list, and decodeVeg drops y_up_m.
  // The Web loader already checked all 16 columns of every source record.
  return Array.from({ length: bytes.length / 64 }, (_, id) => {
    const field = col => bytes.readFloatLE(64 * id + 4 * col);
    return { id, east: field(0), north: -field(1), up: field(2), bearing: bearing(field(3)),
      height_m: field(4), crown_radius_m: field(5), species: field(6), tier: field(7),
      variant: field(8), tint: field(9), wind_phase: field(10), lean_rad: field(11), thin_rank: field(12) };
  });
}

function kitNodes(kit, name) {
  const doc = parseGlb(Buffer.from(kit));
  const nodes = new Map();
  for (const node of doc.json.nodes) {
    if (node.mesh === undefined) continue;
    if (node.matrix || node.rotation || node.translation || node.scale) throw Error(name + ': unexpected node transform');
    nodes.set(houseNodeName(node.name), doc.json.meshes[node.mesh]);
  }
  return nodeName => {
    const mesh = nodes.get(nodeName);
    if (!mesh) throw Error(name + ': missing mesh');
    const positions = [];
    for (const part of mesh.primitives) {
      const pos = readAccessor(doc, part.attributes.POSITION);
      for (const v of pos.array) positions.push(v);
    }
    return positions;
  };
}

function town({ houses, meta }, terrain) {
  const positions = kitNodes(houses.kit, 'houses_kit.glb');
  const bodies = new Map(), boxes = [];
  const placements = houses.instances.map(item => {
    const kind = houses.kinds.get(item.kind);
    if (!bodies.has(kind.index)) {
      bodies.set(kind.index, houseBodyBounds(positions(kind.node)));
    }
    const body = bodies.get(kind.index);
    const m = houseMatrix(item, terrain, body);
    item.grounded = m;
    const box = houseBox(kind, m, body);
    boxes.push({ ...box, id: 'house-' + item.id });
    return { id: item.id, east: m[12], north: -m[14], up: m[13], bearing: bearing(box.rotY),
      scale: { east: Math.hypot(m[0], m[2]), north: Math.hypot(m[8], m[10]), up: m[5] },
      house_type: kind.house_type, roof: kind.roof.key, wall: kind.wall.key };
  });
  const lamps = selectLampHouses(boxes, houses, meta.lights, meta.fires);
  return { boxes, houses: placements, lights: { rate: meta.lights?.rate ?? 0, houses: lamps.map(lamp => ({
    house_id: Number(lamp.id.slice(6)), east: lamp.x, north: -lamp.z, up: lamp.y,
    bearing: bearing(lamp.yaw), width_m: lamp.w, depth_m: lamp.d, phase: lamp.phase,
  })) } };
}

function facilitiesFromKit(facilities, terrain, boxes, records) {
  if (!facilities) return [];
  // The shipped meshes have their heading baked into their vertices.
  const positions = kitNodes(facilities.kit, 'facilities.glb');
  return facilities.nodes.map(n => {
    const vertices = positions(n.node);
    const box = facilityFootprint(n, vertices, n.part !== 'stairs');
    records.push({ node: n, base: box, bounds: facilityFootprint(n, vertices, false) });
    if (facilitySolid(n)) boxes.push(box);
    const [east, south] = n.anchor_xz;
    return { node: n.node, facility: n.facility, part: n.part, east, north: -south,
      up: terrain.heightAt(east, south) + n.rel_anchor, bearing: bearing(box.rotY),
      width_m: box.w, depth_m: box.d, soft: n.soft,
      ...(n.ruin && { ruin: n.ruin }) };
  });
}

function sky(meta) {
  const keys = ['sun', 'air', 'mist', 'sea', 'horizon', 'backdrop', 'time', 'fires'];
  if (meta.world === mapId) {
    for (const key of [...keys, 'wisps', 'lights', 'overlook', 'town_fill', 'patches']) {
      if (meta[key] == null) throw Error('meta.json: missing ' + key);
    }
  }
  const time = meta.time ?? DEFAULT_TIME;
  const [x, y, z] = kamakuraAtmosphere(time, {}, true, 1, sunPlace(meta)).sunDir;
  return { ...Object.fromEntries(keys.map(k => [k, meta[k] ?? null])), time, preset: KAMAKURA_TIMES[time],
    sun_azimuth_deg: bearing(heading(x, z)), sun_elevation_deg: Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI };
}

export async function buildStage(worlds, map = mapId, size = 2017) {
  if (!mapIds.includes(map)) throw Error('Unknown campaign map');
  const { data, terrain, ground, files } = await getMap(worlds, map);
  const { meta } = data;
  const atmosphere = sky(meta);
  // loadKamakura runs prepareTownFill once, after the approach and avenue passes.
  if (meta.town_fill && (!data.townPlots || data.houses.instances.length <= JSON.parse(files.get('houses.json')).count)) {
    throw Error('prepareTownFill: no additional houses');
  }
  const locate = ({ x, y, ...rest }) => ({ ...rest, east: x, north: y, up: terrain.heightAt(x, -y) });
  const { houses, lights, boxes } = town(data, terrain);
  const houseBoxes = boxes.slice(), records = [];
  const facilities = facilitiesFromKit(data.facilities, terrain, boxes, records);
  const colliders = buildColliders({ bounds: ground.bounds, extraBoxes: boxes });
  const walking = withStairRamps(ground, data.facilities?.nodes);
  const { layers, boxes: setBoxes } = campaignLayers(data, terrain, walking);
  const trees = treesFromSource(files.get('veg_f32.bin'));
  if (map !== mapId) for (const t of forestFill(trees, data, (x, z) => terrain.heightAt(x, z))) trees.push(t);
  const ctx = dressingContext(data, terrain, houseBoxes, records, walking, setBoxes);
  const scene = {
    schema: 'zanka-scene/1', world: describeWorld(data, size),
    surface_classes: surfaceClasses.map(s => s.code === 7 && meta.paddy ? { ...s, role: 'paddy' } : s),
    atmosphere, looks: { sky: meta.sky ?? null, water: meta.water_look ?? null,
      house: meta.house_look ?? null, veg: meta.veg_look ?? null },
    ...staging(data, ground, colliders), places: meta.places.map(locate),
    fires: (meta.fires ?? []).map(locate), wisps: (meta.wisps ?? []).map(locate),
    houses, lights, facilities,
    trees,
    roads: Object.keys(data.roads).sort().map(id => ({ id, ...data.roads[id] })),
    rivers: data.rivers?.rivers ?? [], works: data.works ?? {},
    ...layers,
    dressing: dressing(ctx),
  };
  if (scene.story) {
    for (const name of ['campaign-story.js', 'opening-data.js']) {
      files.set(name, readFileSync(new URL('../../dist/valley/' + name, import.meta.url)));
    }
  }
  const inputs = Object.fromEntries([...files.keys()].sort().map(name => [name, sha256(files.get(name))]));
  return { scene, data, inputs, people: walkers(ctx) };
}

export async function makeStage(...args) {
  return (await buildStage(...args)).scene;
}
