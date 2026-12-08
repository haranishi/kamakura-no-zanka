// Strict declarative blueprint validator. Every violation throws an error naming the offending path.
export const HOUSE_TYPES = Object.freeze([
  'machiya', 'machiya_b', 'machiya_c', 'machiya_d',
  'koya', 'koya_b', 'koya_c', 'koya_d',
  'kura', 'kura_b', 'banya', 'banya_b', 'yashiki', 'yashiki_b',
]);
export const SPECIES_NAMES = Object.freeze(['evergreen', 'pine', 'cedar', 'deciduous', 'maple']);
export const LANDUSE_CLASSES = Object.freeze(['grass', 'forest', 'soil', 'rock', 'gravel', 'sand', 'mud', 'paddy']);
export const ROAD_KINDS = Object.freeze(['kaido', 'local_road', 'trail']);
export const GROUND_KEYS = Object.freeze(['sand', 'mud', 'grass', 'forest', 'soil', 'rock', 'gravel', 'paddy', 'road', 'lakeBed', 'riverbed']);
export const ALLOWED_META_KEYS = Object.freeze([
  'time', 'sun', 'air', 'mist', 'backdrop', 'horizon', 'fields',
  'veg_policy', 'house_policy', 'sea', 'town_fill', 'flight', 'lights',
  'overlook', 'wisps', 'fires', 'title', 'paddy',
]);

const TOP_KEYS = new Set([
  'id', 'title', 'seed', 'grid', 'terrain', 'rivers', 'roads', 'landuse',
  'forest', 'trees', 'houses', 'works', 'sets', 'places', 'spawn', 'ground', 'meta',
]);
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

function validateRiversAndRoads(bp) {
  if (bp.rivers !== undefined) {
    if (!Array.isArray(bp.rivers)) fail('rivers', 'expected array');
    const ids = new Set(), keys = new Set(['id', 'name', 'xy', 'width', 'depth', 'bank', 'into']);
    for (let i = 0; i < bp.rivers.length; i++) {
      const r = bp.rivers[i], p = `rivers[${i}]`;
      checkKeys(r, keys, p);
      if (typeof r.id !== 'string' || !r.id.trim() || ids.has(r.id)) fail(`${p}.id`, 'expected unique non-empty id');
      ids.add(r.id);
      if (r.name !== undefined && r.name !== null && typeof r.name !== 'string') fail(`${p}.name`, 'expected string or null');
      checkLine(r.xy, `${p}.xy`);
      if (Array.isArray(r.width)) {
        if (r.width.length !== 2 || !isFiniteNum(r.width[0]) || !isFiniteNum(r.width[1]) || !(r.width[0] > 0 && r.width[1] > 0)) fail(`${p}.width`, 'expected [start>0, end>0]');
      } else checkNum(r.width, `${p}.width`, 1e-3);
      if (r.depth !== undefined) checkNum(r.depth, `${p}.depth`, 1e-3);
      if (r.bank !== undefined) checkNum(r.bank, `${p}.bank`, 0);
      if (r.into !== 'basin' && r.into !== 'edge') fail(`${p}.into`, 'expected basin or edge');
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
      if (r.grade !== undefined) checkNum(r.grade, `${p}.grade`, 0.1, 85);
    }
  }
}

function validateLanduseForestTrees(bp) {
  if (bp.landuse !== undefined) {
    if (!Array.isArray(bp.landuse)) fail('landuse', 'expected array');
    const keys = new Set(['class', 'poly', 'rect', 'circle', 'level', 'bund']);
    for (let i = 0; i < bp.landuse.length; i++) {
      const u = bp.landuse[i], p = `landuse[${i}]`;
      checkKeys(u, keys, p);
      if (!LANDUSE_CLASSES.includes(u.class)) fail(`${p}.class`, `unknown class: ${u.class}`);
      checkShape(u, p);
      if (u.level !== undefined && u.level !== 'auto') checkNum(u.level, `${p}.level`);
      if (u.bund !== undefined) checkNum(u.bund, `${p}.bund`, 1e-6);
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
      for (const [k, v] of Object.entries(bp.forest.margin)) checkNum(v, `forest.margin.${k}`, 0);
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
      checkNum(t.height, `${p}.height`, 1e-3); checkNum(t.crown, `${p}.crown`, 0);
    }
  }
}

function validateHousesWorksSetsPlaces(bp) {
  if (bp.houses !== undefined) {
    checkKeys(bp.houses, new Set(['roofs', 'list']), 'houses');
    if (bp.houses.roofs !== undefined) {
      if (!isObj(bp.houses.roofs)) fail('houses.roofs', 'expected object');
      for (const [k, v] of Object.entries(bp.houses.roofs)) {
        if (!HOUSE_TYPES.includes(k)) fail(`houses.roofs.${k}`, 'unknown house kind');
        if (typeof v !== 'string' || !v.trim()) fail(`houses.roofs.${k}`, 'expected non-empty roof key string');
      }
    }
    if (!Array.isArray(bp.houses.list)) fail('houses.list', 'expected array');
    for (let i = 0; i < bp.houses.list.length; i++) {
      const h = bp.houses.list[i], p = `houses.list[${i}]`;
      if (!Array.isArray(h) || h.length !== 4) fail(p, 'expected [kind, x, y, yaw]');
      if (!HOUSE_TYPES.includes(h[0])) fail(`${p}[0]`, `unknown house kind: ${h[0]}`);
      checkNum(h[1], `${p}[1]`); checkNum(h[2], `${p}[2]`); checkNum(h[3], `${p}[3]`);
    }
  }
  if (bp.works !== undefined) {
    checkKeys(bp.works, new Set(['schema', 'rocks', 'piers', 'moorings', 'fences', 'crags']), 'works');
    if (bp.works.schema !== undefined && bp.works.schema !== 'kz-works/0.1') fail('works.schema', 'expected kz-works/0.1');
  }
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
        } else {
          checkNum(it.x, `${p}.x`); checkNum(it.y, `${p}.y`);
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
      if (pl.reach !== undefined && typeof pl.reach !== 'boolean') fail(`${p}.reach`, 'expected boolean');
    }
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
  checkKeys(bp.spawn, new Set(['x', 'y', 'yaw']), 'spawn');
  checkNum(bp.spawn.x, 'spawn.x'); checkNum(bp.spawn.y, 'spawn.y'); checkNum(bp.spawn.yaw, 'spawn.yaw');
  validateTerrain(bp.terrain ?? []);
  validateRiversAndRoads(bp);
  validateLanduseForestTrees(bp);
  validateHousesWorksSetsPlaces(bp);
  if (bp.ground !== undefined) {
    checkKeys(bp.ground, new Set(GROUND_KEYS), 'ground');
    for (const [k, v] of Object.entries(bp.ground)) {
      if (!Array.isArray(v) || v.length !== 3 || !v.every(n => isFiniteNum(n) && n >= 0 && n <= 255)) fail(`ground.${k}`, 'expected [r, g, b] in 0..255');
    }
  }
  if (bp.meta !== undefined) {
    checkKeys(bp.meta, new Set(ALLOWED_META_KEYS), 'meta');
    if (bp.meta.title !== undefined && (typeof bp.meta.title !== 'string' || bp.meta.title.length < 1 || bp.meta.title.length > 20)) fail('meta.title', 'expected string of 1..20 chars');
    if (bp.meta.paddy !== undefined && !isObj(bp.meta.paddy)) fail('meta.paddy', 'expected plain object');
  }
}
