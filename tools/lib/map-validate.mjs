// Strict declarative blueprint validator. Every violation throws an error naming the offending path.
//
// Blueprint vocabulary (design frame: x east, y north, metres; "inside" = inside the grid rectangle, edges included):
// id: non-empty string without slashes | title?: string 1..20 chars | seed: finite number
// grid: { west, east, south, north, cell > 0, minHeight < maxHeight, walk: [w, e, s, n] inside the grid }; (east-west)/cell and (north-south)/cell integers >= 2, <= 32e6 cells
// spawn: { x, y inside, yaw: degrees clockwise from north }
// terrain?: ops in order: plane{height, at?, tilt?} noise{amp >= 0, wave > 0, octaves? 1..8} mound{at, radius [rx, ry] > 0, rot?, height, shape? cos|dome}
//   massif{poly, slope 0.1..85, cap > 0, round? > 0, relief?{amp >= 0, wave > 0}} basin{poly, depth >= 0.05, shore > 0, bank? >= 0} flat{poly|rect|circle, height, blend? >= 0}
// rivers?: [{ id unique, name?: string|null, xy: >= 2 points inside (an edge river's last point may lie beyond), depth? > 0, bank? >= 0,
//   brim?: 0.15..0.75 metres the water lies below the surrounding ground at most (0.75 when omitted; checked not to float),
//   width: > 0 | [start, end] (linear) | one width per point (>= 3 points, linear by distance), into: basin (ends inside a basin poly) | edge (ends within one cell of the edge) }]
// roads?: [{ id unique, name?: string, kind: kaido|local_road|trail, width 1..40, xy: >= 2 points inside, grade? 0.1..85 degrees }]
// landuse?: [{ class, exactly one of poly|rect|circle inside, level?: 'auto'|metres, feather?: 0..15 metres (not paddy) }] later entries win
//   class paddy: level 'auto' (default, never below 0.3) or >= 0.3, dikes?: [[[x, y], ...], ...] inside; bunds are automatic (key bund rejected)
// forest?: { regions?: [{ where: 'massifs'|'rest'|poly, density >= 0 trees/ha, mix: {species: weight >= 0, sum > 0}, height: [min > 0, max >= min] }],
//   clearings?: [[x, y, r] | poly | {poly|rect|circle}], margin?: { road, river, house, set, water: 0..30 metres } }
// bamboo?: [{ where: poly inside, density (0, 900] clumps/ha, height: [4..18, min..18], radius?: [0.6..3, min..3] }], total area_ha*density <= 12000
// trees?: [{ species: evergreen|pine|cedar|deciduous|maple, x, y inside, height > 0, crown >= 0 }]
// tracks?: [{ id unique, xy: >= 2 points inside, width: 1..20 metres | one per leg (points - 1), clear?: 0..10 (1) metres felled
//   beyond each edge, tone?: 0.4..1 (1) how much of the road colour the track keeps (darker under 1), view?: { margin?: 0..5 (0.5), floor?: 0..10 (2) } (needs meta.overlook with east, north, height),
//   shade?: { radius?: 1..30 (6), dim?: 0..1 (0.6) }, fill?: { spacing?: 1.5..20 (3), radius?: 0..30 (6), height?: [min >= 1,
//   max >= min] <= 40 ([3, 8]), gap?: 0..10 (2) } }] cut after the trees are placed (map-tracks.mjs); other trees keep their rows
// houses?: { roofs?: {kind: roof key}, apron?: { radius? 0..10 (3), feather? 0..15 (2.5), class? non-paddy class (soil) },
//   forms?: boolean (true: house kit made in code, map-house-forms.mjs, with or without --kits), list: [[kind, x, y inside, yaw]] }
// works?: { schema? kz-works/0.1, rocks?, piers?, moorings?, fences?, crags?: arrays of objects with x, y or xy_m inside } content judged by decodeWorks
// sets?: { schema? kz-sets/0.1, items?: [{ type, x, y inside, yaw? } | { type: 'steps', xy_m: [a, b] inside }], walls?: [{ type, xy_m: line inside }] }
// places?: [{ id? unique, name, kind?, x, y inside, reach?: boolean }]
// horses?: { trains?: [{ road?: road id, ... }], riders?: [{ road?: road id, ... }], standing?: [{ x, y, ... }] } other keys go to the game untouched
// soldiers?: [{ x, y, ... }] other keys go to the game untouched; standing horses and soldiers must stand on walkable land (checked after the build)
// ground?: { sand|mud|grass|forest|soil|rock|gravel|paddy|road|lakeBed|riverbed: [r, g, b] 0..255 }
// meta?: { time, sun, air, sky, mist, backdrop, horizon, fields, veg_policy, veg_look, house_policy, house_look, sea, town_fill, flight, lights, paddy (object),
//   veg_look?: { forms?: boolean, spread?: 0..1, light?: 0..1 } per-tree silhouette forms and width/brightness spread; light = foliage
//     light and dark (sunlit tops, darker undersides and crown interiors, wider per-tree value/hue spread; absent = unchanged)
//   water_look?: { sky?: 0..1, white?: 0..1, rows?: boolean } river sky colour and white water, coarse paddy rows,
//   house_look?: { roofs?: boolean, vary?: 1..3, thatch?: 0.3..1.2 metres, straw?: 0..1 } house colours, thatch thickness, straw pattern,
//   overlook (object), wisps / fires ([{ x, y, ... }]), title 1..20 } content judged by the game's validateMeta
//   sky?: { heap? 0..1, blue? 1..3, turn? 0..360 } low cumulus rows, sky blueness, and which part of the cloud pattern lies north (daylight times only)
import { pointInPoly } from './map-geometry.mjs';

export const HOUSE_TYPES = Object.freeze([
  'machiya', 'machiya_b', 'machiya_c', 'machiya_d',
  'koya', 'koya_b', 'koya_c', 'koya_d',
  'kura', 'kura_b', 'banya', 'banya_b', 'yashiki', 'yashiki_b',
]);
export const SPECIES_NAMES = Object.freeze(['evergreen', 'pine', 'cedar', 'deciduous', 'maple']);
export const LANDUSE_CLASSES = Object.freeze(['grass', 'forest', 'soil', 'rock', 'gravel', 'sand', 'mud', 'paddy']);
export const ROAD_KINDS = Object.freeze(['kaido', 'local_road', 'trail']);
export const GROUND_KEYS = Object.freeze(['sand', 'mud', 'grass', 'forest', 'soil', 'rock', 'gravel', 'paddy', 'road', 'lakeBed', 'riverbed']);
// rivers[].brim: the freeboard the profile keeps between the ground and the water (map-rivers.mjs) has these bounds.
export const RIVER_BRIM_MIN = 0.15, RIVER_BRIM_MAX = 0.75;
export const ALLOWED_META_KEYS = Object.freeze([
  'time', 'sun', 'air', 'sky', 'mist', 'backdrop', 'horizon', 'fields',
  'veg_policy', 'veg_look', 'house_policy', 'house_look', 'sea', 'town_fill', 'flight', 'lights',
  'overlook', 'wisps', 'fires', 'title', 'paddy', 'water_look',
]);

const TOP_KEYS = new Set([
  'id', 'title', 'seed', 'grid', 'terrain', 'rivers', 'roads', 'landuse',
  'forest', 'bamboo', 'trees', 'houses', 'works', 'sets', 'places', 'spawn', 'ground', 'meta',
  'horses', 'soldiers', 'tracks',
]);
// Forest margins are honoured by widening the spatial index padding; beyond this the index would grow unreasonably.
export const MAX_FOREST_MARGIN = 30;
// Cap total estimated bamboo clumps across all groves so a blueprint cannot exceed the bamboo layer's budget.
export const MAX_BAMBOO_CLUMPS = 12000;
function polyArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return Math.abs(a) * 0.5;
}
// Paddy water can never sit below the +0.3 m land floor, so a lower plot could not hold water.
export const MIN_PADDY_LEVEL = 0.3;
export const APRON_DEFAULTS = Object.freeze({ radius: 3, feather: 2.5, class: 'soil' });
const fail = (path, msg) => { throw new Error(`Invalid blueprint at ${path}: ${msg}`); };
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isFiniteNum = v => typeof v === 'number' && Number.isFinite(v);

function checkKeys(obj, allowed, path) {
  if (!isObj(obj)) fail(path, 'expected plain object');
  for (const k of Object.keys(obj)) if (!allowed.has(k)) fail(`${path}.${k}`, 'unknown key');
}
function checkNum(v, path, lo = -Infinity, hi = Infinity) {
  if (!isFiniteNum(v) || v < lo || v > hi) fail(path, `expected finite number in [${lo}, ${hi}]`);
}
function checkPoint(p, path) {
  if (!Array.isArray(p) || p.length !== 2 || !isFiniteNum(p[0]) || !isFiniteNum(p[1])) fail(path, 'expected [x, y] finite numbers');
}
function checkPoly(poly, path) {
  if (!Array.isArray(poly) || poly.length < 3) fail(path, 'expected polygon with at least 3 points');
  for (let i = 0; i < poly.length; i++) checkPoint(poly[i], `${path}[${i}]`);
}
function checkLine(xy, path) {
  if (!Array.isArray(xy) || xy.length < 2) fail(path, 'expected line with at least 2 points');
  for (let i = 0; i < xy.length; i++) {
    checkPoint(xy[i], `${path}[${i}]`);
    if (i > 0 && Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]) <= 1e-9) {
      fail(`${path}[${i}]`, 'consecutive points must differ');
    }
  }
}
function checkRect(r, path) {
  if (!Array.isArray(r) || r.length !== 4 || !r.every(isFiniteNum)) fail(path, 'expected [west, east, south, north]');
  if (!(r[1] > r[0] && r[3] > r[2])) fail(path, 'expected east > west and north > south');
}
function checkCircle(c, path) {
  if (!Array.isArray(c) || c.length !== 3 || !c.every(isFiniteNum) || !(c[2] > 0)) fail(path, 'expected [x, y, r] with r > 0');
}
function checkShape(obj, path) {
  const count = ('poly' in obj ? 1 : 0) + ('rect' in obj ? 1 : 0) + ('circle' in obj ? 1 : 0);
  if (count !== 1) fail(path, 'expected exactly one of poly, rect, circle');
  if ('poly' in obj) checkPoly(obj.poly, `${path}.poly`);
  if ('rect' in obj) checkRect(obj.rect, `${path}.rect`);
  if ('circle' in obj) checkCircle(obj.circle, `${path}.circle`);
}

// Positions outside the grid would be silently clamped by every height lookup, so they are rejected up front.
function makeInside(g) {
  const inside = (x, y) => x >= g.west && x <= g.east && y >= g.south && y <= g.north;
  const outside = path => fail(path, `position lies outside the grid [${g.west}, ${g.east}] x [${g.south}, ${g.north}]`);
  return {
    point(p, path) { if (!inside(p[0], p[1])) outside(path); },
    xy(x, y, path) { if (!inside(x, y)) outside(path); },
    line(xy, path) { for (let i = 0; i < xy.length; i++) if (!inside(xy[i][0], xy[i][1])) outside(`${path}[${i}]`); },
    shape(obj, path) {
      if (obj.poly) this.line(obj.poly, `${path}.poly`);
      if (obj.rect) {
        const [w, e, s, n] = obj.rect;
        if (!inside(w, s) || !inside(e, n)) outside(`${path}.rect`);
      }
      if (obj.circle) {
        const [x, y, r] = obj.circle;
        if (!inside(x - r, y - r) || !inside(x + r, y + r)) outside(`${path}.circle`);
      }
    },
    nearEdge(p, cell) {
      return Math.min(p[0] - g.west, g.east - p[0], p[1] - g.south, g.north - p[1]) <= cell;
    },
  };
}

function validateTerrain(list) {
  if (!Array.isArray(list)) fail('terrain', 'expected array');
  const opKeys = {
    plane: new Set(['op', 'height', 'at', 'tilt']),
    noise: new Set(['op', 'amp', 'wave', 'octaves']),
    mound: new Set(['op', 'at', 'radius', 'rot', 'height', 'shape']),
    massif: new Set(['op', 'poly', 'slope', 'cap', 'round', 'relief']),
    basin: new Set(['op', 'poly', 'depth', 'shore', 'bank']),
    flat: new Set(['op', 'poly', 'rect', 'circle', 'height', 'blend']),
  };
  for (let i = 0; i < list.length; i++) {
    const t = list[i], p = `terrain[${i}]`;
    if (!isObj(t) || typeof t.op !== 'string' || !Object.hasOwn(opKeys, t.op)) fail(`${p}.op`, `unknown terrain op: ${t?.op}`);
    checkKeys(t, opKeys[t.op], p);
    if (t.op === 'plane') {
      checkNum(t.height, `${p}.height`);
      if (t.at !== undefined) checkPoint(t.at, `${p}.at`);
      if (t.tilt !== undefined) checkPoint(t.tilt, `${p}.tilt`);
    } else if (t.op === 'noise') {
      checkNum(t.amp, `${p}.amp`, 0); checkNum(t.wave, `${p}.wave`, 1e-6);
      if (t.octaves !== undefined && (!Number.isInteger(t.octaves) || t.octaves < 1 || t.octaves > 8)) fail(`${p}.octaves`, 'expected integer 1..8');
    } else if (t.op === 'mound') {
      checkPoint(t.at, `${p}.at`); checkPoint(t.radius, `${p}.radius`);
      if (!(t.radius[0] > 0 && t.radius[1] > 0)) fail(`${p}.radius`, 'radii must be > 0');
      if (t.rot !== undefined) checkNum(t.rot, `${p}.rot`);
      checkNum(t.height, `${p}.height`);
      if (t.shape !== undefined && t.shape !== 'cos' && t.shape !== 'dome') fail(`${p}.shape`, 'expected cos or dome');
    } else if (t.op === 'massif') {
      checkPoly(t.poly, `${p}.poly`);
      checkNum(t.slope, `${p}.slope`, 0.1, 85); checkNum(t.cap, `${p}.cap`, 1e-6);
      if (t.round !== undefined) checkNum(t.round, `${p}.round`, 1e-6);
      if (t.relief !== undefined) {
        checkKeys(t.relief, new Set(['amp', 'wave']), `${p}.relief`);
        checkNum(t.relief.amp, `${p}.relief.amp`, 0); checkNum(t.relief.wave, `${p}.relief.wave`, 1e-6);
      }
    } else if (t.op === 'basin') {
      checkPoly(t.poly, `${p}.poly`);
      checkNum(t.depth, `${p}.depth`, 0.05); checkNum(t.shore, `${p}.shore`, 1e-6);
      if (t.bank !== undefined) checkNum(t.bank, `${p}.bank`, 0);
    } else if (t.op === 'flat') {
      checkShape(t, p); checkNum(t.height, `${p}.height`);
      if (t.blend !== undefined) checkNum(t.blend, `${p}.blend`, 0);
    }
  }
}

function validateRiversAndRoads(bp, inside) {
  if (bp.rivers !== undefined) {
    if (!Array.isArray(bp.rivers)) fail('rivers', 'expected array');
    const ids = new Set(), keys = new Set(['id', 'name', 'xy', 'width', 'depth', 'bank', 'brim', 'into']);
    const basinPolys = (bp.terrain || []).filter(t => t.op === 'basin').map(t => t.poly);
    for (let i = 0; i < bp.rivers.length; i++) {
      const r = bp.rivers[i], p = `rivers[${i}]`;
      checkKeys(r, keys, p);
      if (typeof r.id !== 'string' || !r.id.trim() || ids.has(r.id)) fail(`${p}.id`, 'expected unique non-empty id');
      ids.add(r.id);
      if (r.name !== undefined && r.name !== null && typeof r.name !== 'string') fail(`${p}.name`, 'expected string or null');
      checkLine(r.xy, `${p}.xy`);
      if (Array.isArray(r.width)) {
        const n = r.width.length;
        const perPoint = r.xy.length >= 3 && n === r.xy.length;
        if (n !== 2 && !perPoint) {
          fail(`${p}.width`, `expected a number, [start, end] or one width per point (${r.xy.length}), got ${n} values`);
        }
        for (let k = 0; k < n; k++) checkNum(r.width[k], `${p}.width[${k}]`, 1e-3);
      } else checkNum(r.width, `${p}.width`, 1e-3);
      if (r.depth !== undefined) checkNum(r.depth, `${p}.depth`, 1e-3);
      if (r.bank !== undefined) checkNum(r.bank, `${p}.bank`, 0);
      if (r.brim !== undefined) checkNum(r.brim, `${p}.brim`, RIVER_BRIM_MIN, RIVER_BRIM_MAX);
      // Only two endings exist: a basin mouth (the profile cuts the water to 0 at the shore) or the grid edge
      // (the channel simply leaves the map). Any other end would leave a channel that stops on dry land.
      if (r.into !== 'basin' && r.into !== 'edge') fail(`${p}.into`, 'expected basin or edge');
      const last = r.xy.at(-1);
      const pts = r.into === 'edge' ? r.xy.slice(0, -1) : r.xy;
      inside.line(pts, `${p}.xy`);
      if (r.into === 'basin' && !basinPolys.some(poly => pointInPoly(last[0], last[1], poly))) {
        fail(`${p}.into`, `river "${r.id}" must end inside a basin's water, but its last point (${last[0]}, ${last[1]}) is outside every basin`);
      }
      if (r.into === 'edge' && !inside.nearEdge(last, bp.grid.cell)) {
        fail(`${p}.into`, `river "${r.id}" must end within one cell of the grid edge, but its last point (${last[0]}, ${last[1]}) is inland`);
      }
    }
  }
  if (bp.roads !== undefined) {
    if (!Array.isArray(bp.roads)) fail('roads', 'expected array');
    const ids = new Set(), keys = new Set(['id', 'name', 'kind', 'width', 'xy', 'grade']);
    for (let i = 0; i < bp.roads.length; i++) {
      const r = bp.roads[i], p = `roads[${i}]`;
      checkKeys(r, keys, p);
      if (typeof r.id !== 'string' || !r.id.trim() || ids.has(r.id)) fail(`${p}.id`, 'expected unique non-empty id');
      ids.add(r.id);
      if (r.name !== undefined && typeof r.name !== 'string') fail(`${p}.name`, 'expected string');
      if (!ROAD_KINDS.includes(r.kind)) fail(`${p}.kind`, `expected one of ${ROAD_KINDS.join(', ')}`);
      checkNum(r.width, `${p}.width`, 1, 40);
      checkLine(r.xy, `${p}.xy`);
      inside.line(r.xy, `${p}.xy`);
      if (r.grade !== undefined) checkNum(r.grade, `${p}.grade`, 0.1, 85);
    }
  }
}

function validateLanduseForestTrees(bp, inside) {
  if (bp.landuse !== undefined) {
    if (!Array.isArray(bp.landuse)) fail('landuse', 'expected array');
    const keys = new Set(['class', 'poly', 'rect', 'circle', 'level', 'feather', 'dikes', 'bund']);
    for (let i = 0; i < bp.landuse.length; i++) {
      const u = bp.landuse[i], p = `landuse[${i}]`;
      checkKeys(u, keys, p);
      if (!LANDUSE_CLASSES.includes(u.class)) fail(`${p}.class`, `unknown class: ${u.class}`);
      if (u.bund !== undefined) fail(`${p}.bund`, 'bunds are now automatic (every plot cell touching the outside becomes bund); remove the key');
      checkShape(u, p);
      inside.shape(u, p);
      if (u.level !== undefined && u.level !== 'auto') checkNum(u.level, `${p}.level`);
      if (u.class === 'paddy') {
        if (isFiniteNum(u.level) && u.level < MIN_PADDY_LEVEL) fail(`${p}.level`, `paddy level must be 'auto' or >= ${MIN_PADDY_LEVEL} (the land floor)`);
        if (u.feather !== undefined) fail(`${p}.feather`, 'paddy plots keep hard edges; feather is not allowed');
        if (u.dikes !== undefined) {
          if (!Array.isArray(u.dikes)) fail(`${p}.dikes`, 'expected array of polylines');
          for (let d = 0; d < u.dikes.length; d++) {
            checkLine(u.dikes[d], `${p}.dikes[${d}]`);
            inside.line(u.dikes[d], `${p}.dikes[${d}]`);
          }
        }
      } else {
        if (u.dikes !== undefined) fail(`${p}.dikes`, 'dikes are only allowed on paddy entries');
        if (u.feather !== undefined) checkNum(u.feather, `${p}.feather`, 0, 15);
      }
    }
  }
  if (bp.forest !== undefined) {
    checkKeys(bp.forest, new Set(['regions', 'clearings', 'margin']), 'forest');
    if (bp.forest.regions !== undefined) {
      if (!Array.isArray(bp.forest.regions)) fail('forest.regions', 'expected array');
      const rKeys = new Set(['where', 'density', 'mix', 'height']);
      for (let i = 0; i < bp.forest.regions.length; i++) {
        const r = bp.forest.regions[i], p = `forest.regions[${i}]`;
        checkKeys(r, rKeys, p);
        if (r.where !== 'massifs' && r.where !== 'rest') checkPoly(r.where, `${p}.where`);
        checkNum(r.density, `${p}.density`, 0);
        if (!isObj(r.mix)) fail(`${p}.mix`, 'expected object');
        let sum = 0;
        for (const [k, v] of Object.entries(r.mix)) {
          if (!SPECIES_NAMES.includes(k)) fail(`${p}.mix.${k}`, 'unknown species');
          checkNum(v, `${p}.mix.${k}`, 0); sum += v;
        }
        if (!(sum > 0)) fail(`${p}.mix`, 'weights must sum > 0');
        if (!Array.isArray(r.height) || r.height.length !== 2 || !isFiniteNum(r.height[0]) || !isFiniteNum(r.height[1]) || !(r.height[0] > 0 && r.height[1] >= r.height[0])) {
          fail(`${p}.height`, 'expected [min>0, max>=min]');
        }
      }
    }
    if (bp.forest.clearings !== undefined) {
      if (!Array.isArray(bp.forest.clearings)) fail('forest.clearings', 'expected array');
      for (let i = 0; i < bp.forest.clearings.length; i++) {
        const c = bp.forest.clearings[i], p = `forest.clearings[${i}]`;
        if (Array.isArray(c) && c.length === 3 && c.every(isFiniteNum)) checkCircle(c, p);
        else if (Array.isArray(c)) checkPoly(c, p);
        else if (isObj(c)) { checkKeys(c, new Set(['poly', 'rect', 'circle']), p); checkShape(c, p); }
        else fail(p, 'expected polygon or [x, y, r] circle');
      }
    }
    if (bp.forest.margin !== undefined) {
      checkKeys(bp.forest.margin, new Set(['road', 'river', 'house', 'set', 'water']), 'forest.margin');
      for (const [k, v] of Object.entries(bp.forest.margin)) checkNum(v, `forest.margin.${k}`, 0, MAX_FOREST_MARGIN);
    }
  }
  if (bp.bamboo !== undefined) {
    if (!Array.isArray(bp.bamboo)) fail('bamboo', 'expected array');
    const bKeys = new Set(['where', 'density', 'height', 'radius']);
    let totalEstimatedClumps = 0;
    for (let i = 0; i < bp.bamboo.length; i++) {
      const g = bp.bamboo[i], p = `bamboo[${i}]`;
      checkKeys(g, bKeys, p);
      checkPoly(g.where, `${p}.where`);
      inside.line(g.where, `${p}.where`);
      if (!isFiniteNum(g.density) || !(g.density > 0) || g.density > 900) {
        fail(`${p}.density`, 'expected finite number in (0, 900]');
      }
      if (!Array.isArray(g.height) || g.height.length !== 2 || !isFiniteNum(g.height[0]) || !isFiniteNum(g.height[1]) ||
          g.height[0] < 4 || g.height[1] > 18 || g.height[1] < g.height[0]) {
        fail(`${p}.height`, 'expected [min, max] in [4, 18] with min <= max');
      }
      if (g.radius !== undefined && (!Array.isArray(g.radius) || g.radius.length !== 2 || !isFiniteNum(g.radius[0]) || !isFiniteNum(g.radius[1]) ||
          g.radius[0] < 0.6 || g.radius[1] > 3 || g.radius[1] < g.radius[0])) {
        fail(`${p}.radius`, 'expected [min, max] in [0.6, 3] with min <= max');
      }
      totalEstimatedClumps += (polyArea(g.where) / 10000) * g.density;
    }
    if (totalEstimatedClumps > MAX_BAMBOO_CLUMPS) {
      fail('bamboo', `estimated total clumps (${Math.round(totalEstimatedClumps)}) exceeds maximum ${MAX_BAMBOO_CLUMPS}`);
    }
  }
  if (bp.trees !== undefined) {
    if (!Array.isArray(bp.trees)) fail('trees', 'expected array');
    const tKeys = new Set(['species', 'x', 'y', 'height', 'crown']);
    for (let i = 0; i < bp.trees.length; i++) {
      const t = bp.trees[i], p = `trees[${i}]`;
      checkKeys(t, tKeys, p);
      if (!SPECIES_NAMES.includes(t.species)) fail(`${p}.species`, `unknown species: ${t.species}`);
      checkNum(t.x, `${p}.x`); checkNum(t.y, `${p}.y`);
      inside.xy(t.x, t.y, p);
      checkNum(t.height, `${p}.height`, 1e-3); checkNum(t.crown, `${p}.crown`, 0);
      if (bp.bamboo) {
        for (let gIdx = 0; gIdx < bp.bamboo.length; gIdx++) {
          if (pointInPoly(t.x, t.y, bp.bamboo[gIdx].where)) {
            fail(p, `authored tree lies inside bamboo[${gIdx}] grove polygon`);
          }
        }
      }
    }
  }
}

// Works stay the game's business (decodeWorks judges them); only the positions the generator converts are checked here.
function validateWorks(works, inside) {
  checkKeys(works, new Set(['schema', 'rocks', 'piers', 'moorings', 'fences', 'crags']), 'works');
  if (works.schema !== undefined && works.schema !== 'kz-works/0.1') fail('works.schema', 'expected kz-works/0.1');
  const lineLists = new Set(['piers', 'fences', 'crags']);
  for (const key of ['rocks', 'piers', 'moorings', 'fences', 'crags']) {
    const list = works[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) fail(`works.${key}`, 'expected array');
    for (let i = 0; i < list.length; i++) {
      const it = list[i], p = `works.${key}[${i}]`;
      if (!isObj(it)) fail(p, 'expected plain object');
      const usesLine = lineLists.has(key) || (key === 'rocks' && it.shape === 'line');
      if (usesLine) {
        if (!Array.isArray(it.xy_m) || !it.xy_m.length) fail(`${p}.xy_m`, 'expected array of [x, y] points');
        for (let k = 0; k < it.xy_m.length; k++) checkPoint(it.xy_m[k], `${p}.xy_m[${k}]`);
        inside.line(it.xy_m, `${p}.xy_m`);
      } else {
        checkNum(it.x, `${p}.x`); checkNum(it.y, `${p}.y`);
        inside.xy(it.x, it.y, p);
      }
    }
  }
}

function validateHousesWorksSetsPlaces(bp, inside) {
  if (bp.houses !== undefined) {
    checkKeys(bp.houses, new Set(['roofs', 'apron', 'forms', 'list']), 'houses');
    if (bp.houses.forms !== undefined && typeof bp.houses.forms !== 'boolean') fail('houses.forms', 'expected boolean');
    if (bp.houses.roofs !== undefined) {
      if (!isObj(bp.houses.roofs)) fail('houses.roofs', 'expected object');
      for (const [k, v] of Object.entries(bp.houses.roofs)) {
        if (!HOUSE_TYPES.includes(k)) fail(`houses.roofs.${k}`, 'unknown house kind');
        if (typeof v !== 'string' || !v.trim()) fail(`houses.roofs.${k}`, 'expected non-empty roof key string');
        // Code-made forms build the roof with its own thickness and pitch rule (tools/lib/map-house-forms.mjs).
        if (bp.houses.forms === true && !['thatch', 'reed', 'planks'].includes(v)) fail(`houses.roofs.${k}`, 'with houses.forms, expected thatch, reed or planks');
      }
    }
    if (bp.houses.apron !== undefined) {
      const a = bp.houses.apron;
      checkKeys(a, new Set(['radius', 'feather', 'class']), 'houses.apron');
      if (a.radius !== undefined) checkNum(a.radius, 'houses.apron.radius', 0, 10);
      if (a.feather !== undefined) checkNum(a.feather, 'houses.apron.feather', 0, 15);
      if (a.class !== undefined && (!LANDUSE_CLASSES.includes(a.class) || a.class === 'paddy')) {
        fail('houses.apron.class', `expected one of ${LANDUSE_CLASSES.filter(c => c !== 'paddy').join(', ')}`);
      }
    }
    if (!Array.isArray(bp.houses.list)) fail('houses.list', 'expected array');
    for (let i = 0; i < bp.houses.list.length; i++) {
      const h = bp.houses.list[i], p = `houses.list[${i}]`;
      if (!Array.isArray(h) || h.length !== 4) fail(p, 'expected [kind, x, y, yaw]');
      if (!HOUSE_TYPES.includes(h[0])) fail(`${p}[0]`, `unknown house kind: ${h[0]}`);
      checkNum(h[1], `${p}[1]`); checkNum(h[2], `${p}[2]`); checkNum(h[3], `${p}[3]`);
      inside.xy(h[1], h[2], p);
    }
  }
  if (bp.works !== undefined) validateWorks(bp.works, inside);
  if (bp.sets !== undefined) {
    checkKeys(bp.sets, new Set(['schema', 'items', 'walls']), 'sets');
    if (bp.sets.schema !== undefined && bp.sets.schema !== 'kz-sets/0.1') fail('sets.schema', 'expected kz-sets/0.1');
    if (bp.sets.items !== undefined) {
      if (!Array.isArray(bp.sets.items)) fail('sets.items', 'expected array');
      for (let i = 0; i < bp.sets.items.length; i++) {
        const it = bp.sets.items[i], p = `sets.items[${i}]`;
        if (!isObj(it) || typeof it.type !== 'string' || !it.type.trim()) fail(`${p}.type`, 'expected non-empty string');
        if (it.type === 'steps') {
          if (!Array.isArray(it.xy_m) || it.xy_m.length !== 2) fail(`${p}.xy_m`, 'expected [[x, y], [x, y]]');
          checkLine(it.xy_m, `${p}.xy_m`);
          inside.line(it.xy_m, `${p}.xy_m`);
        } else {
          checkNum(it.x, `${p}.x`); checkNum(it.y, `${p}.y`);
          inside.xy(it.x, it.y, p);
          if (it.yaw !== undefined) checkNum(it.yaw, `${p}.yaw`);
        }
      }
    }
    if (bp.sets.walls !== undefined) {
      if (!Array.isArray(bp.sets.walls)) fail('sets.walls', 'expected array');
      for (let i = 0; i < bp.sets.walls.length; i++) {
        const w = bp.sets.walls[i], p = `sets.walls[${i}]`;
        if (!isObj(w) || typeof w.type !== 'string' || !w.type.trim()) fail(`${p}.type`, 'expected non-empty string');
        checkLine(w.xy_m, `${p}.xy_m`);
        inside.line(w.xy_m, `${p}.xy_m`);
      }
    }
  }
  if (bp.places !== undefined) {
    if (!Array.isArray(bp.places)) fail('places', 'expected array');
    const ids = new Set(), pKeys = new Set(['id', 'name', 'kind', 'x', 'y', 'reach']);
    for (let i = 0; i < bp.places.length; i++) {
      const pl = bp.places[i], p = `places[${i}]`;
      checkKeys(pl, pKeys, p);
      if (pl.id !== undefined) {
        if (typeof pl.id !== 'string' || !pl.id.trim() || ids.has(pl.id)) fail(`${p}.id`, 'expected unique non-empty id');
        ids.add(pl.id);
      }
      if (typeof pl.name !== 'string' || !pl.name.trim()) fail(`${p}.name`, 'expected non-empty string');
      if (pl.kind !== undefined && (typeof pl.kind !== 'string' || !pl.kind.trim())) fail(`${p}.kind`, 'expected non-empty string');
      checkNum(pl.x, `${p}.x`); checkNum(pl.y, `${p}.y`);
      inside.xy(pl.x, pl.y, p);
      if (pl.reach !== undefined && typeof pl.reach !== 'boolean') fail(`${p}.reach`, 'expected boolean');
    }
  }
}

// The horse and soldier layers live in the game and judge their own keys; the generator only checks
// what it needs to convert and place: the containers, the positions and the road references.
function validateHorsesSoldiers(bp, inside) {
  const roadIds = new Set((bp.roads || []).map(r => r.id));
  const positioned = (it, p) => {
    if (!isObj(it)) fail(p, 'expected plain object');
    checkNum(it.x, `${p}.x`); checkNum(it.y, `${p}.y`);
    inside.xy(it.x, it.y, p);
  };
  if (bp.horses !== undefined) {
    if (!isObj(bp.horses)) fail('horses', 'expected plain object');
    for (const key of ['trains', 'riders']) {
      const list = bp.horses[key];
      if (list === undefined) continue;
      if (!Array.isArray(list)) fail(`horses.${key}`, 'expected array');
      for (let i = 0; i < list.length; i++) {
        const it = list[i], p = `horses.${key}[${i}]`;
        if (!isObj(it)) fail(p, 'expected plain object');
        if (it.road !== undefined && (typeof it.road !== 'string' || !roadIds.has(it.road))) {
          fail(`${p}.road`, `unknown road id: ${it.road}`);
        }
      }
    }
    if (bp.horses.standing !== undefined) {
      if (!Array.isArray(bp.horses.standing)) fail('horses.standing', 'expected array');
      bp.horses.standing.forEach((it, i) => positioned(it, `horses.standing[${i}]`));
    }
  }
  if (bp.soldiers !== undefined) {
    if (!Array.isArray(bp.soldiers)) fail('soldiers', 'expected array');
    bp.soldiers.forEach((it, i) => positioned(it, `soldiers[${i}]`));
  }
}

function validateTracks(bp, inside) {
  if (bp.tracks === undefined) return;
  if (!Array.isArray(bp.tracks)) fail('tracks', 'expected array');
  const o = bp.meta?.overlook;
  const freeOverlook = isObj(o) && ['east', 'north', 'height'].every(k => isFiniteNum(o[k]));
  const ids = new Set();
  for (let i = 0; i < bp.tracks.length; i++) {
    const t = bp.tracks[i], p = `tracks[${i}]`;
    checkKeys(t, new Set(['id', 'xy', 'width', 'clear', 'tone', 'view', 'shade', 'fill']), p);
    if (typeof t.id !== 'string' || !t.id.trim()) fail(`${p}.id`, 'expected non-empty string');
    if (ids.has(t.id)) fail(`${p}.id`, `duplicate track id: ${t.id}`);
    ids.add(t.id);
    checkLine(t.xy, `${p}.xy`);
    inside.line(t.xy, `${p}.xy`);
    if (Array.isArray(t.width)) {
      if (t.width.length !== t.xy.length - 1) fail(`${p}.width`, 'expected one width per leg (points - 1)');
      t.width.forEach((v, j) => checkNum(v, `${p}.width[${j}]`, 1, 20));
    } else {
      checkNum(t.width, `${p}.width`, 1, 20);
    }
    if (t.clear !== undefined) checkNum(t.clear, `${p}.clear`, 0, 10);
    if (t.tone !== undefined) checkNum(t.tone, `${p}.tone`, 0.4, 1);
    if (t.view !== undefined) {
      checkKeys(t.view, new Set(['margin', 'floor']), `${p}.view`);
      if (t.view.margin !== undefined) checkNum(t.view.margin, `${p}.view.margin`, 0, 5);
      if (t.view.floor !== undefined) checkNum(t.view.floor, `${p}.view.floor`, 0, 10);
      if (!freeOverlook) fail(`${p}.view`, 'needs meta.overlook with east, north and height');
    }
    if (t.shade !== undefined) {
      checkKeys(t.shade, new Set(['radius', 'dim']), `${p}.shade`);
      if (t.shade.radius !== undefined) checkNum(t.shade.radius, `${p}.shade.radius`, 1, 30);
      if (t.shade.dim !== undefined) checkNum(t.shade.dim, `${p}.shade.dim`, 0, 1);
    }
    if (t.fill !== undefined) {
      checkKeys(t.fill, new Set(['spacing', 'radius', 'height', 'gap']), `${p}.fill`);
      if (t.fill.spacing !== undefined) checkNum(t.fill.spacing, `${p}.fill.spacing`, 1.5, 20);
      if (t.fill.radius !== undefined) checkNum(t.fill.radius, `${p}.fill.radius`, 0, 30);
      if (t.fill.gap !== undefined) checkNum(t.fill.gap, `${p}.fill.gap`, 0, 10);
      const fh = t.fill.height;
      if (fh !== undefined && (!Array.isArray(fh) || fh.length !== 2 || !fh.every(isFiniteNum) || fh[0] < 1 || fh[1] < fh[0] || fh[1] > 40)) {
        fail(`${p}.fill.height`, 'expected [min, max] in [1, 40] with min <= max');
      }
    }
  }
}

function validateMetaContainers(meta) {
  checkKeys(meta, new Set(ALLOWED_META_KEYS), 'meta');
  if (meta.title !== undefined && (typeof meta.title !== 'string' || meta.title.length < 1 || meta.title.length > 20)) fail('meta.title', 'expected string of 1..20 chars');
  if (meta.paddy !== undefined && !isObj(meta.paddy)) fail('meta.paddy', 'expected plain object');
  // Only the containers the generator converts are checked; their content is judged by the game's validateMeta.
  if (meta.overlook !== undefined && !isObj(meta.overlook)) fail('meta.overlook', 'expected plain object');
  for (const key of ['wisps', 'fires']) {
    if (meta[key] === undefined) continue;
    if (!Array.isArray(meta[key])) fail(`meta.${key}`, 'expected array of objects with x and y');
    meta[key].forEach((it, i) => { if (!isObj(it)) fail(`meta.${key}[${i}]`, 'expected plain object'); });
  }
}

export function validateBlueprint(bp) {
  checkKeys(bp, TOP_KEYS, 'blueprint');
  if (typeof bp.id !== 'string' || !bp.id.trim() || /[\\/]/.test(bp.id)) fail('id', 'expected non-empty id without slashes');
  if (bp.title !== undefined && (typeof bp.title !== 'string' || bp.title.length < 1 || bp.title.length > 20)) fail('title', 'expected string of 1..20 chars');
  checkNum(bp.seed, 'seed');
  checkKeys(bp.grid, new Set(['west', 'east', 'south', 'north', 'cell', 'minHeight', 'maxHeight', 'walk']), 'grid');
  const g = bp.grid;
  checkNum(g.west, 'grid.west'); checkNum(g.east, 'grid.east');
  checkNum(g.south, 'grid.south'); checkNum(g.north, 'grid.north');
  checkNum(g.cell, 'grid.cell', 1e-3);
  checkNum(g.minHeight, 'grid.minHeight'); checkNum(g.maxHeight, 'grid.maxHeight');
  if (!(g.east > g.west)) fail('grid.east', 'must be > grid.west');
  if (!(g.north > g.south)) fail('grid.north', 'must be > grid.south');
  if (!(g.maxHeight > g.minHeight)) fail('grid.maxHeight', 'must be > grid.minHeight');
  const fw = (g.east - g.west) / g.cell, fh = (g.north - g.south) / g.cell;
  if (Math.abs(fw - Math.round(fw)) > 1e-9 || Math.round(fw) < 2) fail('grid.west', '(east - west) / cell must be an integer >= 2');
  if (Math.abs(fh - Math.round(fh)) > 1e-9 || Math.round(fh) < 2) fail('grid.south', '(north - south) / cell must be an integer >= 2');
  if (Math.round(fw) * Math.round(fh) > 32e6) fail('grid', 'grid cell count exceeds 32e6');
  checkRect(g.walk, 'grid.walk');
  const inside = makeInside(g);
  if (g.walk[0] < g.west || g.walk[1] > g.east || g.walk[2] < g.south || g.walk[3] > g.north) {
    fail('grid.walk', 'walk box must lie inside the grid');
  }
  checkKeys(bp.spawn, new Set(['x', 'y', 'yaw']), 'spawn');
  checkNum(bp.spawn.x, 'spawn.x'); checkNum(bp.spawn.y, 'spawn.y'); checkNum(bp.spawn.yaw, 'spawn.yaw');
  inside.xy(bp.spawn.x, bp.spawn.y, 'spawn');
  validateTerrain(bp.terrain ?? []);
  validateRiversAndRoads(bp, inside);
  validateLanduseForestTrees(bp, inside);
  validateHousesWorksSetsPlaces(bp, inside);
  validateHorsesSoldiers(bp, inside);
  validateTracks(bp, inside);
  if (bp.ground !== undefined) {
    checkKeys(bp.ground, new Set(GROUND_KEYS), 'ground');
    for (const [k, v] of Object.entries(bp.ground)) {
      if (!Array.isArray(v) || v.length !== 3 || !v.every(n => isFiniteNum(n) && n >= 0 && n <= 255)) fail(`ground.${k}`, 'expected [r, g, b] in 0..255');
    }
  }
  if (bp.meta !== undefined) validateMetaContainers(bp.meta);
}
