import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { availableParallelism } from 'node:os';
import { Worker, workerData } from 'node:worker_threads';
import { WORLD } from '../../dist/valley/world-data.js';
import { createTerrain } from '../../dist/valley/terrain-height.js';
import { insidePlot, scatterTrees, scatterRocks, ROCK_MODEL } from '../../dist/valley/scatter.js';
import { assignTreeSpecies, scatterUnderstory, SPECIES } from '../../dist/valley/tree-species.js';
import { TREES } from '../../dist/valley/config.js';
import { createPaddyLayout, paddyAt } from '../../dist/valley/paddy.js';
import { RIVER_ART, riverLayout, riverSamples, riverPoint } from '../../dist/valley/river-rocks.js';
import { shotOverride } from '../../dist/valley/shots.js';
import { lifeScene } from '../../dist/valley/life-rules.js';
import { SOLDIERS } from '../../dist/valley/kamakura-soldiers.js';
import { SETS, decodeSets } from '../../dist/valley/kamakura-sets.js';
import { BRIDGES, deckHeight } from '../../dist/valley/kamakura-bridges.js';
import { waterfront } from './waterfront.mjs';
import { campaignLayers } from './campaign-layers.mjs';
import { describeWorld, surfaceClasses } from './heightfield.mjs';
import { bearing, heading, placement } from './placement.mjs';
import { sha256 } from './stage.mjs';

const side = 1024, half = side / 2;
const base = new URL('../../dist/valley/', import.meta.url);
const degrees = 180 / Math.PI;

// Web の importmap を、描画側の純関数を読み込む間だけ使う。
async function views() {
  const hook = registerHooks({ resolve(name, context, next) {
    if (name === 'three' && context.parentURL?.startsWith(base.href)) {
      return next(new URL('../vendor/three.module.min.js', base).href, context);
    }
    return next(name, context);
  } });
  try {
    const names = workerData?.valleyRows ? ['terrain'] : ['terrain', 'atmosphere', 'ridges', 'tree-geometry', 'tree-view', 'life-view'];
    return Object.assign({}, ...await Promise.all(names.map(name => import(new URL(name + '.js', base)))));
  } finally {
    hook.deregister();
  }
}

function valleyTerrain() {
  // main.js では散布の前に buildTerrain が両方を有効にする。
  return Object.assign(createTerrain(WORLD, { forest3: true }), { fort2: true, cell: 1 });
}

// terrain/*_c.jpg の sRGB 平均。泥は畑と同じ土のマスクに載せる。
const textures = [
  ['grass', 2, [110, 96, 62]], ['dirt', 4, [182, 140, 100]], ['rock', 5, [110, 92, 52]],
  ['gravel', 6, [121, 108, 91]], ['litter', 3, [157, 128, 101]], ['mud', 4, [77, 68, 55]],
];

function sampleRows({ first, end, heights, ground, surface }, { canopyColorAt }) {
  const terrain = valleyTerrain();
  // 斜度を面と樹冠で共有し、同じ升の周囲の標高を二度引かない。
  let slope;
  const canopy = { ...terrain, slopeAt: () => slope };
  for (let row = first; row < end; row++) {
    const z = row - half + .5;
    for (let col = 0; col < side; col++) {
      const x = col - half + .5, i = row * side + col;
      heights[i] = terrain.heightAt(x, z);
      slope = terrain.slopeAt(x, z);
      const weights = terrain.surfaceAt(x, z, slope);
      let best = -1, r = 0, g = 0, b = 0;
      for (const [key, code, rgb] of textures) {
        const w = weights[key];
        if (w > best) { best = w; surface[i] = code; }
        r += w * rgb[0]; g += w * rgb[1]; b += w * rgb[2];
      }
      if (terrain.waterAt(x, z) > 0) surface[i] = 1;
      else if (WORLD.plots.some(p => insidePlot(p, x, z))) surface[i] = 4;
      const { color, weight } = canopyColorAt(WORLD, canopy, x, z);
      color.convertLinearToSRGB();
      const mix = (v, c) => Math.round(v * (1 - weight) + 255 * c * weight);
      ground[3*i] = mix(r, color.r);
      ground[3*i+1] = mix(g, color.g);
      ground[3*i+2] = mix(b, color.b);
    }
  }
}

async function raster() {
  const cells = side * side;
  const heights = new Float64Array(new SharedArrayBuffer(cells * 8));
  const surface = new Uint8Array(new SharedArrayBuffer(cells));
  const ground = new Uint8Array(new SharedArrayBuffer(cells * 3));
  const count = Math.min(8, availableParallelism());
  const start = i => Math.floor(side * i / count);
  await Promise.all(Array.from({ length: count }, (_, i) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      execArgv: [],
      workerData: { valleyRows: true, first: start(i), end: start(i+1), heights, ground, surface },
    });
    worker.once('error', reject);
    worker.once('exit', code => code ? reject(Error('valley worker: ' + code)) : resolve());
  })));
  let min_m = Infinity, max_m = -Infinity;
  for (const h of heights) { min_m = Math.min(min_m, h); max_m = Math.max(max_m, h); }
  const grid = { width: side, height: side, cell_m: 1 };
  const meta = { world: 'valley', grid, height: { min_m, max_m } };
  return { meta, ground, surface, heights: Uint16Array.from(heights,
    h => Math.round((h - min_m) * 65535 / (max_m - min_m))) };
}

function rice(terrain, surface, plots) {
  const groups = new Map();
  const { x0, x1, z0, z1 } = WORLD.terraces;
  for (let z = z0 + .5; z < z1; z++) for (let x = x0 + .5; x < x1; x++) {
    const field = paddyAt(plots, x, z);
    if (!field?.cultivated || field.bund || terrain.roadInfo(x, z)?.dist <= 0) continue;
    surface[(z + half - .5) * side + x + half - .5] = 7;
    if (field.cut) continue;
    const { id } = field.plot;
    if (!groups.has(id)) groups.set(id, { id, up: terrain.heightAt(x, z), bearing: 90, cells_m: [] });
    groups.get(id).cells_m.push([x, -z]);
  }
  return { water: false, ripe: true, rows_m: .5, depth_m: 0, cell_m: 1, groups: [...groups.values()] };
}

function forest(terrain, { treeGeometry, treeShape }) {
  const d = scatterTrees(WORLD, terrain);
  const species = assignTreeSpecies(WORLD, terrain, d);
  const under = scatterUnderstory(WORLD, terrain, d);
  const trees = [], radii = new Map();
  for (const [i, x] of d.x.entries()) {
    const z = d.z[i];
    if (Math.abs(x) > half || Math.abs(z) > half) continue;
    const sp = species.species[i], t = d.tint[i], shape = treeShape(sp, t);
    const { leaf, height } = treeGeometry(sp, 0, shape);
    if (!radii.has(leaf)) {
      let radius = 0;
      const pos = leaf.attributes.position;
      for (let j = 0; j < pos.count; j++) radius = Math.max(radius, Math.hypot(pos.getX(j), pos.getZ(j)));
      radii.set(leaf, radius);
    }
    // tree-view.js の個体差。歩行域の外では杉の枝張りと木の丈に群落ごとの補正が入る。
    const far = species.outside[i];
    const width = far && sp === SPECIES.cedar ? species.width[i] : .85 + .5 * (t * 7.31 % 1);
    const tall = far ? species.height[i] : .85 + .45 * (t * 3.17 % 1);
    trees.push({ id: i, east: x, north: -z, up: terrain.heightAt(x, z), bearing: bearing(d.rot[i]),
      height_m: height * d.s[i] * tall, crown_radius_m: radii.get(leaf) * d.s[i] * width,
      species: [1, 0, 2, 3][sp], tier: far ? 1 : 0, variant: shape % 4,
      tint: far ? Math.max(-1, Math.min(1, (species.brightness[i] - 1) / .12)) : t * 2 - 1,
      wind_phase: d.rot[i] / (2 * Math.PI), lean_rad: ((t * 17.7 % 1) * 2 - 1) * Math.PI / 60, thin_rank: t });
  }
  const stands = under.x.map((east, i) => {
    const height_m = under.s[i], up = under.y[i];
    const radius_m = height_m * (under.species[i] === SPECIES.shrub ? TREES.shrub : TREES.sapling).crown;
    return { id: i, east, north: -under.z[i], up, bearing: bearing(under.rot[i]), pivot_up_m: up + .3 * height_m,
      species: under.variant[i] ? 3 : 0, tier: 0, count: 1, radius_m, height_m,
      scale_m: { east: radius_m, north: radius_m, up: .7 * height_m } };
  });
  return { trees, stands };
}

// kit_manifest.json の dimensions_m。書き出しだけの環境にはキットが無い。
const kit = { koya: [4.9, 5.2], koya_b: [6.5, 7.1], koya_c: [6.3, 5.5], koya_d: [5.1, 6.5], kura: [7, 7.4] };

function buildings(at) {
  const houses = [], facilities = [];
  const fit = v => Math.min(1.4, Math.max(.7, v));
  for (const b of WORLD.buildings) {
    const pose = at(b, b.rotY), { w, d } = b.footprint;
    if (b.kind === 'temple') {
      facilities.push({ node: 'jochiji:hall', facility: 'jochiji', part: 'hall', ...pose, width_m: w, depth_m: d, soft: false });
      continue;
    }
    const house_type = b.kind === 'farmhouse' ? ['koya', 'koya_b', 'koya_c'][b.variant]
      : b.kind === 'granary' ? 'kura' : 'koya_d';
    const [width, depth] = kit[house_type];
    const east = fit(w / width), north = fit(d / depth);
    houses.push({ id: houses.length, ...pose, scale: { east, north, up: Math.sqrt(east * north) },
      house_type, roof: house_type === 'kura' ? 'planks' : 'thatch', wall: 'plaster' });
  }
  return { houses, facilities };
}

function roads(terrain) {
  const names = { forest: '林道', lane: '里の道', north: '北の道', south: '南の道', temple: '参道' };
  return terrain.roads.map(({ id, line, half }) => ({
    id, name: names[id], kind: 'local_road', route_id: id, width_m: 2 * half,
    // 合流点は各道の tread を混ぜた高さが実際の踏み面になる。
    xyz_m: line.map(({ x, z }) => [x, -z, terrain.heightAt(x, z)]),
  }));
}

function river(terrain) {
  const line = terrain.riverLine;
  const water_elev_m = line.map(p => terrain.waterLevelAt(p.x, p.z));
  const bed_m = line.map(p => terrain.heightAt(p.x, p.z));
  return { id: 'kiyose', name: '清瀬川', enters_sea: false, xy_m: line.map(p => [p.x, -p.z]),
    width_m: line.map(() => WORLD.river.halfWidth * 2), depth_m: bed_m.map((h, i) => water_elev_m[i] - h),
    bed_m, water_elev_m };
}

function crossing(terrain, river, at, xyz) {
  const { x, z, rotY, scale } = WORLD.distant.find(p => p.kind === 'bridge');
  const ux = Math.cos(rotY), uz = -Math.sin(rotY);
  const end = RIVER_ART.bridgeModelLength * scale[0] / 2, width = RIVER_ART.bridgeModelWidth * scale[2];
  const point = (u, v = 0) => ({ x: x + ux*u - uz*v, z: z + uz*u + ux*v });
  const elevation = u => terrain.heightAt(point(u).x, point(u).z);
  const span = end * 2, water = terrain.waterLevelAt(x, z);
  const deck = Math.max(elevation(-end), elevation(end), water + BRIDGES.thickness);
  const site = { road: 'lane', river: river.id, x, z, ux, uz, width, roadWidth: width,
    start: -end, end, left: -end, right: end, span, deck, rise: Math.min(BRIDGES.crownMax, span * BRIDGES.crownRatio),
    piers: [] };
  const rows = Math.floor(span / BRIDGES.pierSpacing);
  for (let i = 0; i < rows; i++) for (const sign of [-1, 1]) {
    const u = (i - (rows - 1) / 2) * BRIDGES.pierSpacing;
    site.piers.push({ ...point(u, sign * (width / 2 - BRIDGES.pierInset)), top: deckHeight(site, u) - BRIDGES.thickness });
  }
  // 川の岩と泡は谷の riverLayout で決まる。ここでは橋の床と欄干だけを組む。
  const { bridges } = waterfront({ data: { meta: {} }, terrain, at, xyz }, [site]);
  return { bridges, west: point(-end) };
}

const en = ({ x, z }) => [x, -z];

function camp(terrain, life, layout) {
  const items = [], walls = [];
  const add = (type, p, options = {}) => items.push({ type, x: p.x, y: -p.z, yaw: bearing(p.rotY ?? 0), ...options });
  const wall = (type, height, points) => walls.push({ type, height, xy_m: points.map(en) });
  for (const p of [...WORLD.props, ...WORLD.dress, ...life]) {
    switch (p.kind) {
      case 'banner': case 'flag': add('banner', p); break;
      case 'cart': add('cart', p, { size: p.scale }); break;
      case 'bonfire': add('campfire', p); break;
      case 'bale': case 'bale_torn': add('bales', p, { count: 1 }); break;
      case 'firewood': add('lumber', p, { count: 5, length: 2 }); break;
      case 'shrine': add('shrine', p, { size: [3, 3] }); break;
      case 'rope_cut': case 'rope_tied': add('shimenawa', p, { radius: 1.05 }); break;
    }
  }
  const gate = WORLD.distant.find(p => p.kind === 'gatehouse');
  const barrier = WORLD.distant.find(p => p.kind === 'barricade');
  const across = (p, u) => ({ x: p.x + u * Math.cos(p.rotY), z: p.z - u * Math.sin(p.rotY) });
  add('gate', gate, { width: RIVER_ART.gateOpening });
  for (const sign of [-1, 1]) {
    const edge = RIVER_ART.gateOpening / 2 + RIVER_ART.gatePost;
    wall('palisade', RIVER_ART.fenceHeight, [edge, edge + RIVER_ART.fenceLength].map(v => across(gate, sign * v)));
  }
  wall('stakes', 1.8, [-.5, .5].map(v => across(barrier, barrier.collider.w * v)));
  const fort = WORLD.distant.find(p => p.kind === 'fort');
  const entrance = layout.gates.find(p => p.group === 'fort');
  add('gate', entrance, { width: entrance.opening });
  const [dx, dz] = RIVER_ART.towerOffset;
  for (const sign of [-1, 1]) add('tower', { x: fort.x + sign * dx, z: fort.z + dz }, { height: 10 });
  for (const p of layout.banners) add('banner', p, { height: Math.min(8, p.height) });
  // 柵の折れ点は128点まで。門の両端を残して円周を間引く。
  const ring = layout.fences.filter(p => p.group === 'fort');
  const step = Math.ceil(ring.length / (SETS.wallPoints - 1));
  const points = ring.filter((_, i) => i % step === 0).map(p => p.from);
  wall('palisade', 3.2, [...points, ring.at(-1).to]);
  const sets = decodeSets({ schema: 'kz-sets/0.1', items, walls });
  return campaignLayers({ meta: {}, sets }, terrain).layers.sets;
}

function population(at) {
  const { road_scout, village_enemies, escort_ambush, villagers, captive } = WORLD.spawns;
  const kind = { soldier: 'spear', archer: 'archer', officer: 'guard' };
  const soldiers = [...road_scout, ...village_enemies, ...escort_ambush].map((p, i) => ({
    ...at(p), id: p.id, kind: kind[p.kind], pose: 'stand', cape: false, scale: 1, watch: false,
    tint: SOLDIERS.lacing[i % SOLDIERS.lacing.length],
  }));
  const people = [...villagers, captive].filter(p => p.id !== 'boy').map(p => ({
    ...at(p), id: p.id, group: p.id, role: p.role ?? 'captive', type: p.who === 'archer' ? 'villager_m' : p.who,
    variant: 0, moving: false, scale: 1,
  }));
  const { x, z, y, count, peak } = WORLD.life.crows;
  const center = at({ x, z }, heading(peak[0] - x, peak[1] - z));
  return { soldiers, people, crows: [{ ...center, count, size_m: 1.3, flight_up_m: center.up + y }] };
}

function stones(terrain, at, layout, river) {
  const rocks = [...layout.rocks, ...layout.fortRocks].map((p, i) => ({
    ...at(p, p.rot), width_m: p.size, height_m: p.height, variant: i % 4, group: i,
    river: p.wet ? river.id : null, water_up_m: p.wet ? terrain.waterLevelAt(p.x, p.z) : null,
  }));
  const samples = riverSamples(terrain);
  const foam = layout.foam.map((f, i) => {
    const p = riverPoint(samples, f.along + f.length / 2, f.offset);
    return { ...at({ ...p, y: terrain.waterLevelAt(p.x, p.z) }, heading(p.tx, p.tz)),
      width_m: f.width, length_m: f.length, group: i, kind: f.kind, slope: WORLD.river.surfaceSlope * p.tz,
      speed_mps: RIVER_ART.foamSpeed };
  });
  const d = scatterRocks(WORLD, terrain);
  function boulder(x, z, rot, scale, width, sink) {
    const height_m = ROCK_MODEL.height * scale;
    rocks.push({ ...at({ x, z, y: terrain.heightAt(x, z) - sink }, rot), width_m: ROCK_MODEL.width * scale * width,
      height_m, variant: rocks.length % 4, group: rocks.length, river: null, water_up_m: null });
  }
  d.x.forEach((x, i) => boulder(x, d.z[i], d.rot[i], d.s[i], d.sx[i], d.sink[i] * d.s[i]));
  for (const p of WORLD.props) if (p.kind === 'boulder_big') boulder(p.x, p.z, p.x * 7.13, p.vr * .72, 1, .35);
  for (const [x, z, s, rot] of WORLD.life.stones) boulder(x, z, rot, s, 1, .15 * s);
  return { rocks, foam };
}

function village(at, xyz, life, racks) {
  const lanterns = [], jizo = [], yards = [], fences = [];
  const drying = racks.map(p => ({ ...at(p, p.turn), width_m: p.length, depth_m: 1.6, height_m: p.height }));
  for (const p of [...WORLD.props, ...life]) {
    const prop = { ...at(p, p.rotY), group: p.id, scale: p.scale ?? 1, variant: 0, age: 0,
      tilt_x_rad: p.tilt?.[0] ?? 0, tilt_z_rad: p.tilt?.[1] ?? 0 };
    if (p.kind === 'stone_lantern') lanterns.push({ ...prop, lit: true });
    if (p.kind === 'jizo') jizo.push(prop);
    if (p.kind === 'bucket') yards.push({ ...prop, variant: 1 });
    if (p.kind === 'drying_rack') drying.push({ ...at(p, p.rotY), width_m: 2 * p.r, depth_m: 1, height_m: 1.5 });
    if (p.kind === 'hedge' || p.kind === 'fence') {
      const w = p.hit?.w ?? 2.4;
      const ends = [-.5, .5].map(t => xyz({ x: p.x + t*w*Math.cos(p.rotY), z: p.z - t*w*Math.sin(p.rotY) }));
      fences.push({ ...at(p, p.rotY), plot: p.id, kind: p.kind === 'hedge' ? 'bamboo' : 'log', xyz_m: ends,
        width_m: w, depth_m: .12, height_m: p.hit?.height ?? (p.id === 'fence_down' ? .15 : 1.2),
        slope_x: (ends[1][2] - ends[0][2]) / w, slope_z: 0 });
    }
  }
  const gardens = WORLD.plots.map(p => ({ ...at(p, -p.rot), plot: p.id, width_m: p.hx * 2, depth_m: p.hz * 2,
    slope_x: 0, slope_z: 0, stakes: true }));
  return { lanterns, jizo, yards, fences, gardens, racks: drying.map((p, group) => ({
    ...p, group, bundle: false, tilt_x_rad: 0, tilt_z_rad: 0, afloat: false,
  })) };
}

function works() {
  const fences = WORLD.dress.filter(p => p.kind === 'fence_line').map(({ from, to }, i) => ({
    id: 'fence-' + i, kind: 'rail', xy_m: [from, to].map(([x, z]) => [x, -z]), height_m: 1.2,
  }));
  return { schema: 'kz-works/0.1', fences, rocks: [], piers: [], moorings: [] };
}

function sky(terrain, { SKY, valleyAtmosphere, RIDGES, ridgeHeight, MIST, mistSites }) {
  const preset = valleyAtmosphere('');
  // UE は方位と仰角で山を置くため、Web の各稜線を重なり合う短い区間に分ける。
  const horizon = RIDGES.layers.flatMap((layer, i) => Array.from({ length: 24 }, (_, k) => {
    const angle = k * Math.PI / 12;
    const top = ridgeHeight(layer, angle, preset.sunDir);
    return { kind: 'range', bearing_deg: (90 + k * 15) % 360, width_deg: 36,
      height_deg: Math.atan2(top, layer.radius) * degrees, depth: (i + 1) / RIDGES.layers.length };
  }));
  const atmosphere = { sun: null, air: null, mist: null, sea: null, horizon, backdrop: null, time: 'golden', fires: null,
    preset: { ...preset, sunDir: { ...preset.sunDir } },
    sun_azimuth_deg: SKY.bearingDeg, sun_elevation_deg: SKY.elevationDeg };
  const wisps = mistSites(WORLD, terrain).map(p => {
    const up = terrain.heightAt(p.x, p.z);
    return { east: p.x, north: -p.z, up, lift_m: p.y - up, height_m: p.thickness, radius_m: p.width / 2, strength: MIST.opacity };
  });
  return { atmosphere, wisps };
}

function staging(terrain, west) {
  const locate = ({ x, z }) => ({ east: x, north: -z, up: terrain.heightAt(x, z) });
  function camera(id, shot) {
    const { pos: [x, height, z], look: [a, y, b], fov } = shotOverride(shot, terrain);
    return { id, east: x, north: -z, height, bearing: bearing(heading(a-x, b-z)),
      pitch: Math.atan2(height-y, Math.hypot(a-x, b-z)) * degrees, fov };
  }
  const names = { temple_yard: '廃寺の庭', temple_steps: '廃寺の石段', viewpoint: '見晴らし岩',
    village_front: '里の入口', village_center: '水穂の里', village_north: '北の入口', village_south: '南の入口' };
  const places = Object.entries(names).map(([id, name]) => ({ id, name, ...locate(WORLD.zones[id]) }));
  const { x0, x1, z0, z1 } = WORLD.terraces;
  places.push({ id: 'bridge_west', name: '橋の西詰', ...locate(west) },
    { id: 'terraces', name: '棚田', ...locate({ x: (x0+x1)/2, z: (z0+z1)/2 }) });
  return { story: null, sites: [{ id: 'spawn', ...locate(WORLD.start), radius_m: 1 }], route: [],
    cameras: [camera('overlook', 'concept'), camera('walk', 'overlook')], places };
}

function inputs() {
  const names = [
    'main', 'world', 'buildings', 'water', 'props', 'world-data', 'terrain-height', 'config', 'scatter', 'tree-species', 'world-colliders', 'tree-geometry',
    'tree-branches', 'tree-view', 'tree-materials', 'tree-textures', 'tree-lod', 'tree-bake', 'tree-impostor',
    'terrain', 'paddy', 'paddy-view', 'atmosphere', 'shadow-snap', 'ridges', 'shots', 'river-rocks',
    'life-rules', 'story-data', 'life-view', 'batch', 'life-kit', 'weapons', 'kamakura-sets', 'kamakura-soldiers',
    'kamakura-bridges', 'kamakura-riverlife-kit', 'kamakura-river-rocks', 'kamakura-surface',
    'kamakura-rivers', 'kamakura-shore', 'kamakura-shore-r3', 'kamakura-shore-r4', 'kamakura-horses',
    'kamakura-paddy-water', 'kamakura-harbor', 'kamakura-bank-wet', 'kamakura-shore-props',
  ];
  return Object.fromEntries(names.sort().map(key => {
    const name = key + '.js';
    return [name, sha256(readFileSync(new URL(name, base)))];
  }));
}

export async function buildValley(size = 2017) {
  const view = await views(), terrain = valleyTerrain(), { at, xyz } = placement(terrain);
  const rasterJob = raster();
  const { trees, stands } = forest(terrain, view);
  const { soldiers, people, crows } = population(at);
  const raid = lifeScene({ beat: 'b3' });
  const life = WORLD.life.items.filter(p => view.shows(p.show, raid));
  const layout = riverLayout(WORLD, terrain), { plots, racks } = createPaddyLayout(WORLD, terrain);
  const water = river(terrain), { bridges, west } = crossing(terrain, water, at, xyz);
  const data = await rasterJob;
  const scene = {
    schema: 'zanka-scene/1', world: describeWorld(data, size),
    surface_classes: surfaceClasses.map(s => s.code === 7 ? { ...s, role: 'paddy' } : s),
    ...sky(terrain, view), looks: { sky: null, water: null, house: null, veg: null },
    ...staging(terrain, west), fires: [], ...buildings(at), lights: { rate: 0, houses: [] },
    trees, roads: roads(terrain), rivers: [water], works: works(),
    sets: camp(terrain, life, layout), soldiers, horses: [], paddy: rice(terrain, data.surface, plots),
    dressing: {
      pines: [], torii: [], berms: [], tufts: [], pavers: [], gorinto: [], banners: [], boats: [], hearth_smoke: [],
      burnt: [], repair: [], tents: [], smoke: [], lanes: [], burnt_hall: [], buddha_ruins: [],
      bridges, beach_boats: [], sails: [], harbor_boats: [], harbor_props: [], shore: [], wet_banks: [],
      ...village(at, xyz, life, racks), ...stones(terrain, at, layout, water),
      fields: [], stands, fire_sources: [], burning_houses: [], people, crowds: [], kites: [], crows,
      flocks: [], butterflies: [], dragonflies: [], drift: [],
    },
  };
  return { scene, data, inputs: inputs() };
}

if (workerData?.valleyRows) sampleRows(workerData, await views());
