// Generic declarative blueprint -> walking-world data folder generator and CLI.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCoords } from './lib/map-geometry.mjs';
import { validateBlueprint, MIN_PADDY_LEVEL } from './lib/map-validate.mjs';
import { loadMapHouseKit, housePlacement } from './lib/map-kits.mjs';
import { buildBaseTerrain, applyLanduseLevels, applyLandFloor, floorApplies, LAND_FLOOR } from './lib/map-terrain.mjs';
import { resampleRivers, buildRiverIndex, findCrossings, profileRivers, carveRiversGrid, buildRiverPatches } from './lib/map-rivers.mjs';
import { resampleRoads, gradeRoads, buildRoadsJson } from './lib/map-roads.mjs';
import { checkHouseSites, applyHousePads, PROTECT } from './lib/map-houses.mjs';
import { buildSurfaceAndGround } from './lib/map-landuse.mjs';
import { placeTrees, forestMargins } from './lib/map-placement.mjs';
import { prepareTracks, trackCoverage, finishTracks } from './lib/map-tracks.mjs';
import { convertWorks, convertSets, buildFiles } from './lib/map-output.mjs';
import { runChecksAndReport, scanForLocalPaths } from './lib/map-checks.mjs';
import { write2DPreviews } from './lib/map-preview-2d.mjs';
import { writeOverlookPreview } from './lib/map-preview-3d.mjs';

const USAGE = [
  'Usage: node tools/make-map-world.mjs <outDir> --map <id> [--kits <dir>] [--preview <dir>]',
  '',
  'Options:',
  '  --map <id>       Blueprint id resolved to tools/worlds/<id>.mjs (exporting MAP)',
  '  --kits <dir>     Optional private house kit folder (falls back to KZ_KIT_DIR, then substitutes)',
  '  --preview <dir>  Write plan.png, height.png, overlook.png, and report.json',
  '  --help, -h       Print this usage message',
].join('\n');

// Optional world files this tool can write. A run that does not produce one removes a stale copy left in <outDir>
// by an earlier run (the game would otherwise never see it, but a copied folder would carry it along).
export const OPTIONAL_WORLD_FILES = Object.freeze([
  'roads.json', 'rivers.json', 'patch_cells_i32.bin', 'patch_h_f32.bin', 'patch_axes.json',
  'houses.json', 'houses_f32.bin', 'houses_kit.glb', 'veg_f32.bin', 'veg.json', 'works.json', 'sets.json',
]);

async function generateMapWorld(blueprint, { kits } = {}) {
  const startedMs = performance.now();
  validateBlueprint(blueprint);
  const coords = createCoords(blueprint.grid);
  const margin = forestMargins(blueprint);

  // 1. Load/substitute house kits early so house footprint sizes are known for the site checks and pads.
  const houseList = blueprint.houses?.list || [];
  const usedTypes = houseList.map(h => h[0]);
  const houseKit = houseList.length ? await loadMapHouseKit(kits, usedTypes, blueprint.houses?.roofs || {},
    { forms: blueprint.houses?.forms === true, houses: houseList }) : null;
  const kindByType = new Map((houseKit?.kinds || []).map(k => [k.house_type, k]));
  // Code-made forms may give one type two variants; the kit then names the kind of each house.
  const kindOf = (type, i) => (houseKit.placementKinds ? houseKit.kinds[houseKit.placementKinds[i]] : kindByType.get(type));
  const housePlacements = houseList.map(([type, x, y, yaw], i) => housePlacement(kindOf(type, i), x, y, yaw, coords));

  // 2. Terrain ops -> landuse levels and paddy plots -> road grading -> river carving -> +0.3 land floor -> house pads.
  const base = buildBaseTerrain(blueprint, coords);
  const plots = applyLanduseLevels(base.heights, blueprint.landuse, coords, base.inBasin, MIN_PADDY_LEVEL);

  const rivers = resampleRivers(blueprint);
  const roads = resampleRoads(blueprint);
  const crossings = findCrossings(roads, rivers);
  const prelimRiverIndex = buildRiverIndex(rivers, margin.river);
  checkHouseSites(housePlacements, coords, { roads, rivers, plotOf: plots.plotOf, basins: base.basins });

  const { roadIndex, isRoadCell } = gradeRoads(base.heights, coords, roads, prelimRiverIndex, crossings,
    { plotOf: plots.plotOf, reach: margin.road });

  // Pre-river graded terrain is the source for narrow-river patches; it gets the same land floor and pads as the grid.
  const preRiverHeights = new Float32Array(base.heights);
  profileRivers(rivers, preRiverHeights, coords, base.basins, crossings);
  const riverIndex = buildRiverIndex(rivers, margin.river);
  const { inRiverChannel, inRiverMouth, inRiverReach } = carveRiversGrid(base.heights, coords, riverIndex);
  const landFloor = applyLandFloor(base.heights, base.inBasin, inRiverChannel, blueprint.grid);
  for (let k = 0; k < preRiverHeights.length; k++) {
    if (floorApplies(base.inBasin[k], inRiverChannel[k]) && preRiverHeights[k] < LAND_FLOOR) preRiverHeights[k] = LAND_FLOOR;
  }

  const isProtected = new Uint8Array(base.heights.length);
  for (let k = 0; k < isProtected.length; k++) {
    isProtected[k] = (isRoadCell[k] ? PROTECT.road : 0) | (inRiverReach[k] ? PROTECT.river : 0) |
      (plots.plotOf[k] ? PROTECT.paddy : 0) | (base.inBasin[k] ? PROTECT.basin : 0);
  }
  const pads = applyHousePads(base.heights, [preRiverHeights], housePlacements, coords, isProtected);

  const patches = buildRiverPatches(preRiverHeights, coords, rivers, riverIndex, base.basins, base.heights, blueprint.grid);

  // 3. Surface classes and ground RGB colour (tracks are painted here but stay off the surface classes until the
  // trees are placed, because the classes decide where trees may stand).
  const tracks = prepareTracks(blueprint);
  const trackCover = tracks.length ? trackCoverage(tracks, coords) : null;
  const state = { ...base, inRiverChannel, inRiverMouth, isRoadCell, plotOf: plots.plotOf, isBund: plots.isBund, housePlacements, tracks, trackCover };
  const { surface, rgb, slopes, surfaceAreaM2 } = buildSurfaceAndGround(blueprint, coords, state);
  state.surface = surface;
  state.slopes = slopes;

  // 4. Roads JSON (using final graded heights) and vegetation placement; then tracks become bare ground.
  const { data: roadsJson, stats: roadStats } = buildRoadsJson(roads, crossings, base.heights, coords, riverIndex);
  const veg = placeTrees(blueprint, coords, state, housePlacements, roadIndex, riverIndex);
  if (veg.trackCut) finishTracks(tracks, coords, state, rgb, surfaceAreaM2, veg.trackCut);

  // 5. Works, sets, and complete file bundle.
  const works = convertWorks(blueprint.works, coords);
  const sets = convertSets(blueprint.sets, coords);
  const built = {
    heights: base.heights, surface, rgb, roads, roadsJson, rivers, patches,
    houseKit, housePlacements, veg, works, sets,
  };
  const { files, meta } = buildFiles(blueprint, coords, built);

  // 6. Self-checks via game decoders + structured report.
  const checked = await runChecksAndReport(blueprint, coords, files, {
    meta,
    crossings,
    inBasin: base.inBasin,
    inRiverMouth,
    roadStats,
    vegStats: veg.stats,
    setStats: sets?.stats ?? null,
    surfaceAreaM2,
    landFloor,
    patchStats: patches,
    startedMs,
    roads,
    heights: base.heights,
    basins: base.basins,
    plotOf: plots.plotOf,
    isBund: plots.isBund,
    surface,
    paddies: plots.paddies,
    pads,
  });

  // 7. Last: nothing written may reveal where the build ran.
  scanForLocalPaths(files);

  return { files, report: checked.report, _internal: { coords, built, checked } };
}

export async function mapWorld(blueprint, options = {}) {
  const { files, report } = await generateMapWorld(blueprint, options);
  return { files, report };
}

export async function writeMapWorld(outDir, blueprint, { kits, preview } = {}) {
  const result = await generateMapWorld(blueprint, { kits });
  await fs.mkdir(outDir, { recursive: true });
  for (const [name, bytes] of result.files) {
    await fs.writeFile(path.join(outDir, name), bytes);
  }
  for (const name of OPTIONAL_WORLD_FILES) {
    if (!result.files.has(name)) await fs.rm(path.join(outDir, name), { force: true });
  }
  if (preview) {
    await fs.mkdir(preview, { recursive: true });
    const { coords, built, checked } = result._internal;
    await write2DPreviews(preview, blueprint, coords, built, checked);
    await writeOverlookPreview(preview, blueprint, coords, built, checked);
  }
  return result.report;
}

function parseArgs(argv) {
  let outDir = null;
  const opts = { kits: process.env.KZ_KIT_DIR || undefined, map: undefined, preview: undefined, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { opts.help = true; continue; }
    if (arg.startsWith('--')) {
      if (!['--map', '--kits', '--preview'].includes(arg)) throw new Error(`Unknown flag: ${arg}`);
      const val = argv[++i];
      if (!val || val.startsWith('--')) throw new Error(`Missing value for ${arg}`);
      opts[arg.slice(2)] = val;
    } else if (!outDir) {
      outDir = arg;
    } else {
      throw new Error(`Unexpected positional argument: ${arg}`);
    }
  }
  return { outDir, opts };
}

async function resolveBlueprint(id) {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id)) throw new Error(`Unknown map id: ${id}`);
  const worldsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'worlds');
  const filePath = path.join(worldsDir, `${id}.mjs`);
  try {
    await fs.access(filePath);
  } catch {
    throw new Error(`Unknown map id "${id}": ${filePath} not found`);
  }
  const mod = await import(pathToFileURL(filePath).href);
  if (!mod.MAP) throw new Error(`Blueprint module ${id}.mjs does not export MAP`);
  return mod.MAP;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { outDir, opts } = parseArgs(process.argv.slice(2));
    if (opts.help) { console.log(USAGE); process.exit(0); }
    if (!outDir) throw new Error('Missing <outDir>. Run with --help for usage.');
    if (!opts.map) throw new Error('Missing required --map <id>. Run with --help for usage.');
    const bp = await resolveBlueprint(opts.map);
    const report = await writeMapWorld(outDir, bp, { kits: opts.kits, preview: opts.preview });
    console.log(JSON.stringify(report));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
