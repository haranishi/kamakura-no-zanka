// Generic declarative blueprint -> walking-world data folder generator and CLI.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCoords } from './lib/map-geometry.mjs';
import { validateBlueprint } from './lib/map-validate.mjs';
import { loadMapHouseKit, housePlacement } from './lib/map-kits.mjs';
import { buildBaseTerrain, applyLanduseLevels, applyHousePads, applyLandFloor } from './lib/map-terrain.mjs';
import { resampleRivers, buildRiverIndex, findCrossings, profileRivers, carveRiversGrid, buildRiverPatches } from './lib/map-rivers.mjs';
import { resampleRoads, gradeRoads, buildRoadsJson } from './lib/map-roads.mjs';
import { buildSurfaceAndGround } from './lib/map-landuse.mjs';
import { placeTrees } from './lib/map-placement.mjs';
import { convertWorks, convertSets, buildFiles } from './lib/map-output.mjs';
import { runChecksAndReport } from './lib/map-checks.mjs';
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

async function generateMapWorld(blueprint, { kits } = {}) {
  const startedMs = performance.now();
  validateBlueprint(blueprint);
  const coords = createCoords(blueprint.grid);

  // 1. Load/substitute house kits early so house footprint sizes are known for house-pad levelling.
  const houseList = blueprint.houses?.list || [];
  const usedTypes = houseList.map(h => h[0]);
  const houseKit = houseList.length ? await loadMapHouseKit(kits, usedTypes, blueprint.houses?.roofs || {}) : null;
  const kindByType = new Map((houseKit?.kinds || []).map(k => [k.house_type, k]));
  const housePlacements = houseList.map(([type, x, y, yaw]) => housePlacement(kindByType.get(type), x, y, yaw, coords));

  // 2. Terrain ops -> landuse levels -> house pads -> road grading -> river carving -> +0.3 land floor.
  const base = buildBaseTerrain(blueprint, coords);
  applyLanduseLevels(base.heights, blueprint.landuse, coords);
  applyHousePads(base.heights, housePlacements, coords);

  const rivers = resampleRivers(blueprint);
  const roads = resampleRoads(blueprint);
  const crossings = findCrossings(roads, rivers);
  const prelimRiverIndex = buildRiverIndex(rivers);

  const { roadIndex, isRoadCell } = gradeRoads(base.heights, coords, roads, prelimRiverIndex, crossings);

  // Preserve pre-river graded terrain (with +0.3 land floor on non-basin/non-river cells) for narrow-river patches.
  const preRiverHeights = new Float32Array(base.heights);
  profileRivers(rivers, preRiverHeights, coords, base.basins, crossings);
  const riverIndex = buildRiverIndex(rivers);
  const { inRiverChannel, inRiverMouth } = carveRiversGrid(base.heights, coords, riverIndex);
  const landFloor = applyLandFloor(base.heights, base.inBasin, inRiverChannel, blueprint.grid);

  // Apply the same +0.3 land floor to preRiverHeights outside basins/channels so patches align seamlessly at borders.
  for (let k = 0; k < preRiverHeights.length; k++) {
    if (!base.inBasin[k] && !inRiverChannel[k] && !inRiverMouth[k] && preRiverHeights[k] < 0.3) {
      preRiverHeights[k] = 0.3;
    }
  }
  const patches = buildRiverPatches(preRiverHeights, coords, rivers, riverIndex, base.basins);

  // 3. Surface classes and ground RGB colour.
  const state = { ...base, inRiverChannel, inRiverMouth, isRoadCell };
  const { surface, rgb, slopes, surfaceAreaM2 } = buildSurfaceAndGround(blueprint, coords, state);
  state.surface = surface;
  state.slopes = slopes;

  // 4. Roads JSON (using final graded heights) and vegetation placement.
  const { data: roadsJson, stats: roadStats } = buildRoadsJson(roads, crossings, base.heights, coords, riverIndex);
  const veg = placeTrees(blueprint, coords, state, housePlacements, roadIndex, riverIndex);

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
  });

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
