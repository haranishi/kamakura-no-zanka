// Coordinate conversion, game-side validation, and binary/JSON file serialization for a generated map.
import { validateMeta } from '../../dist/valley/kamakura-data.js';
import { decodeWorks } from '../../dist/valley/kamakura-works.js';
import { configureVegPolicy } from '../../dist/valley/kamakura-veg.js';
import { fieldMapDensity } from '../../dist/valley/kamakura-fields.js';

const f32 = values => {
  const out = Buffer.alloc(values.length * 4);
  for (let i = 0; i < values.length; i++) out.writeFloatLE(values[i], i * 4);
  return out;
};
const jsonBuf = value => Buffer.from(JSON.stringify(value) + '\n');

export function convertWorks(works, coords) {
  if (!works) return null;
  const shiftPt = ([x, y]) => [coords.toGameEast(x), coords.toGameNorth(y)];
  const rocks = (works.rocks || []).map(r => (
    r.shape === 'line'
      ? { ...r, xy_m: r.xy_m.map(shiftPt) }
      : { ...r, x: coords.toGameEast(r.x), y: coords.toGameNorth(r.y) }
  ));
  const piers = (works.piers || []).map(p => ({ ...p, xy_m: p.xy_m.map(shiftPt) }));
  const moorings = (works.moorings || []).map(m => ({ ...m, x: coords.toGameEast(m.x), y: coords.toGameNorth(m.y) }));
  const fences = (works.fences || []).map(f => ({ ...f, xy_m: f.xy_m.map(shiftPt) }));
  const crags = (works.crags || []).map(c => ({ ...c, xy_m: c.xy_m.map(shiftPt) }));
  if (!rocks.length && !piers.length && !moorings.length && !fences.length && !crags.length) return null;
  const payload = {
    schema: 'kz-works/0.1',
    ...(rocks.length ? { rocks } : {}),
    ...(piers.length ? { piers } : {}),
    ...(moorings.length ? { moorings } : {}),
    ...(fences.length ? { fences } : {}),
    ...(crags.length ? { crags } : {}),
  };
  decodeWorks(payload);
  return payload;
}

export function convertSets(sets, coords) {
  if (!sets) return null;
  const shiftPt = ([x, y]) => [coords.toGameEast(x), coords.toGameNorth(y)];
  const items = (sets.items || []).map(it => (
    it.type === 'steps'
      ? { ...it, xy_m: it.xy_m.map(shiftPt) }
      : { ...it, x: coords.toGameEast(it.x), y: coords.toGameNorth(it.y) }
  ));
  const walls = (sets.walls || []).map(w => ({ ...w, xy_m: w.xy_m.map(shiftPt) }));
  if (!items.length && !walls.length) return null;
  const byType = {};
  for (const it of items) byType[it.type] = (byType[it.type] || 0) + 1;
  return {
    data: { schema: 'kz-sets/0.1', items, walls },
    stats: { itemsTotal: items.length, byType, wallsTotal: walls.length },
  };
}

const runGameMeta = meta => {
  validateMeta(meta);
  if (meta.fields !== undefined) fieldMapDensity(meta);
  if (meta.veg_policy !== undefined) {
    try { configureVegPolicy(meta.veg_policy); } finally { configureVegPolicy(null); }
  }
};

// The game's validators stay the judge, but their messages rarely name the key. When they reject, find the
// blueprint meta key whose removal makes the rest pass and name it.
function gameCheckMeta(meta, blueprintKeys) {
  try {
    runGameMeta(meta);
  } catch (err) {
    for (const key of blueprintKeys) {
      const trial = structuredClone(meta);
      delete trial[key];
      try { runGameMeta(trial); } catch { continue; }
      throw new Error(`Invalid blueprint at meta.${key}: rejected by the game (${err.message})`);
    }
    throw new Error(`Generated meta.json rejected by the game: ${err.message}`);
  }
}

export function buildFiles(blueprint, coords, built) {
  const { heights, surface, rgb, roadsJson, rivers, patches, houseKit, housePlacements, veg, works, sets } = built;
  const { width, height, cell } = coords;
  const g = blueprint.grid;
  const n = width * height;
  const files = new Map();

  // Height (uint16-le) and walk mask (uint8: 0 outside walk rect, 1 land, 2 water <= 0).
  const heightBuf = Buffer.alloc(n * 2);
  const walkBuf = Buffer.alloc(n);
  const scale = 65535 / (g.maxHeight - g.minHeight);
  const [ww, we, ws, wn] = g.walk;
  for (let j = 0; j < height; j++) {
    const y = coords.cellY(j);
    const inWalkY = y >= ws && y <= wn;
    for (let i = 0; i < width; i++) {
      const k = j * width + i, h = heights[k];
      const u16 = Math.max(0, Math.min(65535, Math.round((h - g.minHeight) * scale)));
      heightBuf.writeUInt16LE(u16, k * 2);
      const x = coords.cellX(i);
      walkBuf[k] = (inWalkY && x >= ww && x <= we) ? (h <= 0 ? 2 : 1) : 0;
    }
  }
  files.set('height_u16.bin', heightBuf);
  files.set('walk_u8.bin', walkBuf);
  files.set('surface_class_u8.bin', Buffer.from(surface.buffer, surface.byteOffset, surface.byteLength));
  files.set('ground_rgb.bin', rgb);

  const spawnH = coords.sampleGrid(heights, blueprint.spawn.x, blueprint.spawn.y);
  const places = (blueprint.places || []).map(p => ({
    ...(p.id !== undefined ? { id: p.id } : {}),
    name: p.name,
    ...(p.kind !== undefined ? { kind: p.kind } : {}),
    x: coords.toGameEast(p.x),
    y: coords.toGameNorth(p.y),
  }));

  const meta = {
    schema: 'kz-world-web/0.9',
    world: blueprint.id,
    title: blueprint.meta?.title ?? blueprint.title ?? blueprint.id,
    design_origin: { east_offset_m: coords.offsetX, north_offset_m: coords.offsetY },
    grid: {
      width,
      height,
      cell_m: cell,
      row0: 'north',
      col0: 'west',
      sample_position: 'cell_center',
      x_axis: 'east',
      y_axis: 'north',
      z_axis: 'up',
    },
    height: { file: 'height_u16.bin', encoding: 'uint16-le', min_m: g.minHeight, max_m: g.maxHeight },
    walk: {
      file: 'walk_u8.bin',
      polygon_m: [
        [coords.toGameEast(ww), coords.toGameNorth(ws)],
        [coords.toGameEast(we), coords.toGameNorth(ws)],
        [coords.toGameEast(we), coords.toGameNorth(wn)],
        [coords.toGameEast(ww), coords.toGameNorth(wn)],
      ],
    },
    ground: { file: 'ground_rgb.bin' },
    surface: { file: 'surface_class_u8.bin', encoding: 'uint8' },
    spawn: {
      x: coords.toGameEast(blueprint.spawn.x),
      y: coords.toGameNorth(blueprint.spawn.y),
      z: spawnH,
      yaw_deg_clockwise_from_north: blueprint.spawn.yaw,
    },
    places,
  };

  // Optional per-map meta keys (with coordinate conversion for position-bearing keys). The validator has checked
  // the containers these conversions rely on; the content itself is judged by the game's validateMeta below.
  const srcMeta = blueprint.meta || {};
  for (const [k, v] of Object.entries(srcMeta)) {
    if (k === 'overlook') {
      meta.overlook = Object.hasOwn(v, 'east')
        ? { ...v, east: coords.toGameEast(v.east), north: coords.toGameNorth(v.north) }
        : { ...v };
    } else if (k === 'wisps') {
      meta.wisps = v.map(w => ({ ...w, x: coords.toGameEast(w.x), y: coords.toGameNorth(w.y) }));
    } else if (k === 'fires') {
      meta.fires = v.map(f => ({ ...f, x: coords.toGameEast(f.x), y: coords.toGameNorth(f.y) }));
    } else if (k === 'fields' && Array.isArray(v?.shrubs_at)) {
      // Only a real number is moved into the game frame. A null or a string would become a number in the subtraction and
      // pass the game's check below; left as it is, it is rejected there.
      const east = x => (typeof x === 'number' ? coords.toGameEast(x) : x), north = y => (typeof y === 'number' ? coords.toGameNorth(y) : y);
      meta.fields = { ...structuredClone(v), shrubs_at: v.shrubs_at.map(p => (p !== null && typeof p === 'object' ? { ...p, x: east(p.x), y: north(p.y) } : p)) };
    } else if (k === 'title') {
      meta.title = v;
    } else {
      meta[k] = structuredClone(v);
    }
  }

  // Horse and soldier layers: copied for the game to judge, positions moved into the game frame like places.
  const shiftXY = it => ({ ...it, x: coords.toGameEast(it.x), y: coords.toGameNorth(it.y) });
  if (blueprint.horses !== undefined) {
    const horses = structuredClone(blueprint.horses);
    if (Array.isArray(horses.standing)) horses.standing = horses.standing.map(shiftXY);
    meta.horses = horses;
  }
  if (blueprint.soldiers !== undefined) meta.soldiers = structuredClone(blueprint.soldiers).map(shiftXY);

  // Optional blocks: roads, rivers, patches, houses, veg, works, sets.
  if (roadsJson && roadsJson.count > 0) {
    files.set('roads.json', jsonBuf(roadsJson));
    meta.roads = { file: 'roads.json', schema: roadsJson.schema, count: roadsJson.count };
  }
  if (rivers && rivers.length > 0) {
    const riversOut = rivers.map(r => ({
      id: r.id,
      name: r.name,
      enters_sea: r.into === 'basin',
      xy_m: r.samples.map(p => [coords.toGameEast(p.x), coords.toGameNorth(p.y)]),
      width_m: r.samples.map(p => p.width),
      depth_m: r.samples.map(p => p.depth),
      bed_m: r.samples.map(p => p.bed),
      water_elev_m: r.samples.map(p => p.water),
    }));
    const totalPoints = riversOut.reduce((s, r) => s + r.xy_m.length, 0);
    files.set('rivers.json', jsonBuf({ schema: 'kz-rivers/0.1', rivers: riversOut }));
    meta.rivers = { file: 'rivers.json', count: riversOut.length, points: totalPoints };
  }
  if (patches) {
    files.set('patch_cells_i32.bin', patches.cellsBuf);
    files.set('patch_h_f32.bin', patches.hBuf);
    files.set('patch_axes.json', jsonBuf(patches.axes));
    meta.patches = {
      cells_file: 'patch_cells_i32.bin',
      h_file: 'patch_h_f32.bin',
      axes_file: 'patch_axes.json',
      subdivisions: 4,
      total_cells: patches.totalCells,
      items: patches.items,
    };
  }
  if (houseKit && housePlacements.length > 0) {
    const count_by_kind = {};
    for (const k of houseKit.kinds) count_by_kind[k.node] = 0;
    for (const p of housePlacements) {
      const k = houseKit.kinds[p.kind];
      count_by_kind[k.node]++;
    }
    files.set('houses.json', jsonBuf({ count: housePlacements.length, kinds: houseKit.kinds, count_by_kind }));
    files.set('houses_f32.bin', f32(housePlacements.flatMap(p => [p.kind, ...p.matrix])));
    files.set('houses_kit.glb', houseKit.houseGlb);
    meta.houses = { file: 'houses.json', instances: 'houses_f32.bin', kit: 'houses_kit.glb' };
  }
  if (veg && veg.vegRows.length > 0) {
    files.set('veg_f32.bin', veg.bin);
    files.set('veg.json', jsonBuf(veg.info));
    meta.veg = { file: 'veg_f32.bin', info: 'veg.json', count: veg.vegRows.length };
  }
  if (works) {
    files.set('works.json', jsonBuf(works));
    meta.works = { file: 'works.json' };
  }
  if (sets) {
    files.set('sets.json', jsonBuf(sets.data));
    meta.sets = { file: 'sets.json' };
  }

  // Validate meta with game validators (including veg_policy and fields which validateMeta does not run).
  gameCheckMeta(meta, Object.keys(srcMeta));
  files.set('meta.json', jsonBuf(meta));
  return { files, meta };
}
