// Set-piece collider spatial index and placement checks (land/houses, road clearance).
import { houseIntersects } from '../../dist/valley/kamakura-houses.js';
import { prepareSets, footprintOf, setsWorld, SET_WALL_TYPES } from '../../dist/valley/kamakura-sets.js';

const CIRCLE_CELL = 4;
const BOX_CELL = 16;
const INDEX_PAD = 0.5;
const HOUSE_GROW = 0.5;
const ROAD_PAD = 0.3;
const ROAD_SAMPLE_STEP = 0.5;
const WALL_SAMPLE_STEP = 1.0;
const EDGE_SAMPLE_STEP = 1.0;
const SETS_SCHEMA = 'kz-sets/0.1';

// Integer key for 2D grid cells (fits safely within JS safe integers across the +-1e6 m coordinate envelope).
const CELL_BIAS = 1048576;
const CELL_STRIDE = 2097152;
const cellKey = (ix, iz) => (ix + CELL_BIAS) * CELL_STRIDE + (iz + CELL_BIAS);

function addToGrid(grid, minX, maxX, minZ, maxZ, cellSize, item) {
  const ix0 = Math.floor(minX / cellSize), ix1 = Math.floor(maxX / cellSize);
  const iz0 = Math.floor(minZ / cellSize), iz1 = Math.floor(maxZ / cellSize);
  for (let ix = ix0; ix <= ix1; ix++) {
    for (let iz = iz0; iz <= iz1; iz++) {
      const k = cellKey(ix, iz);
      let list = grid.get(k);
      if (!list) grid.set(k, list = []);
      list.push(item);
    }
  }
}

function pointHitsCircle(c, x, z, pad) {
  const dx = x - c.x, dz = z - c.z, rr = c.r + pad;
  return dx * dx + dz * dz <= rr * rr;
}

function segmentHitsCircle(c, ax, az, bx, bz, pad) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((c.x - ax) * dx + (c.z - az) * dz) / len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const ex = c.x - (ax + dx * t), ez = c.z - (az + dz * t), rr = c.r + pad;
  return ex * ex + ez * ez <= rr * rr;
}

// Spatial index over game-prepared set colliders ({ x, z, r } circles and { x, z, w, d, rotY } boxes).
// Valid for any query pad <= INDEX_PAD (0.5 m); covers both walk (0.25 m) and road (0.3 m) checks.
export function createSetColliderIndex(circles, boxes) {
  const hasCircles = circles.length > 0;
  const hasBoxes = boxes.length > 0;
  const circleGrid = new Map();
  const boxGrid = new Map();

  for (const c of circles) {
    const r = c.r + INDEX_PAD;
    addToGrid(circleGrid, c.x - r, c.x + r, c.z - r, c.z + r, CIRCLE_CELL, c);
  }
  for (const b of boxes) {
    // Upper bound on rotated box extent expanded by INDEX_PAD along both local axes.
    const r = Math.hypot(b.w / 2 + INDEX_PAD, b.d / 2 + INDEX_PAD);
    addToGrid(boxGrid, b.x - r, b.x + r, b.z - r, b.z + r, BOX_CELL, b);
  }

  function pointBlocked(x, z, pad) {
    if (hasCircles) {
      const list = circleGrid.get(cellKey(Math.floor(x / CIRCLE_CELL), Math.floor(z / CIRCLE_CELL)));
      if (list) {
        for (let i = 0; i < list.length; i++) if (pointHitsCircle(list[i], x, z, pad)) return true;
      }
    }
    if (hasBoxes) {
      const list = boxGrid.get(cellKey(Math.floor(x / BOX_CELL), Math.floor(z / BOX_CELL)));
      if (list) {
        const pt = { x, z };
        for (let i = 0; i < list.length; i++) if (houseIntersects(list[i], pt, pt, pad)) return true;
      }
    }
    return false;
  }

  function segmentBlocked(ax, az, bx, bz, pad) {
    if (!hasCircles && !hasBoxes) return false;
    const minX = ax < bx ? ax : bx, maxX = ax < bx ? bx : ax;
    const minZ = az < bz ? az : bz, maxZ = az < bz ? bz : az;
    if (hasCircles) {
      const ix0 = Math.floor(minX / CIRCLE_CELL), ix1 = Math.floor(maxX / CIRCLE_CELL);
      const iz0 = Math.floor(minZ / CIRCLE_CELL), iz1 = Math.floor(maxZ / CIRCLE_CELL);
      for (let ix = ix0; ix <= ix1; ix++) {
        for (let iz = iz0; iz <= iz1; iz++) {
          const list = circleGrid.get(cellKey(ix, iz));
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            if (segmentHitsCircle(list[i], ax, az, bx, bz, pad)) return true;
          }
        }
      }
    }
    if (hasBoxes) {
      const a = { x: ax, z: az }, b = { x: bx, z: bz };
      const ix0 = Math.floor(minX / BOX_CELL), ix1 = Math.floor(maxX / BOX_CELL);
      const iz0 = Math.floor(minZ / BOX_CELL), iz1 = Math.floor(maxZ / BOX_CELL);
      for (let ix = ix0; ix <= ix1; ix++) {
        for (let iz = iz0; iz <= iz1; iz++) {
          const list = boxGrid.get(cellKey(ix, iz));
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            if (houseIntersects(list[i], a, b, pad)) return true;
          }
        }
      }
    }
    return false;
  }

  return { pointBlocked, segmentBlocked, isEmpty: !hasCircles && !hasBoxes };
}

// Which wall types stop a walker is the game's business, so ask its module once (on flat ground) instead of keeping
// a second list here that could drift from it (curtains, for one, are cloth without colliders).
const FLAT_GROUND = { heightAt: () => 0 };
export const COLLIDING_WALL_TYPES = new Set(SET_WALL_TYPES.filter(type => {
  const plan = prepareSets({ schema: SETS_SCHEMA, walls: [{ type, xy_m: [[0, 0], [2, 0]] }] }, FLAT_GROUND);
  return plan.circles.length + plan.boxes.length > 0;
}));

function planBlocksPoint(plan, x, z, pad) {
  for (const c of plan.circles) if (pointHitsCircle(c, x, z, pad)) return true;
  const pt = { x, z };
  for (const b of plan.boxes) if (houseIntersects(b, pt, pt, pad)) return true;
  return false;
}

// Names the item or wall whose own colliders cover a game point (x, z), or null. Each piece is prepared alone with the
// game module; item and wall colliders do not depend on the piece's index, only its tint and jitter do. Error path only.
export function setBlockerAt(gameSets, terrain, x, z, pad) {
  const items = gameSets?.items || [];
  for (let i = 0; i < items.length; i++) {
    const plan = prepareSets({ schema: SETS_SCHEMA, items: [items[i]] }, terrain);
    if (planBlocksPoint(plan, x, z, pad)) return `sets.items[${i}] (${items[i].type})`;
  }
  const walls = gameSets?.walls || [];
  for (let j = 0; j < walls.length; j++) {
    const plan = prepareSets({ schema: SETS_SCHEMA, walls: [walls[j]] }, terrain);
    if (planBlocksPoint(plan, x, z, pad)) return `sets.walls[${j}] (${walls[j].type})`;
  }
  return null;
}

// Corners (game x/z, counter-clockwise from back left) of the rectangle the game seats an item on, placed with the
// game's own transform so the check sees the item exactly where it is drawn.
export function setFootprintCorners(it) {
  const [w, d] = footprintOf(it), hw = w / 2, hd = d / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => {
    const p = setsWorld(it.x, -it.y, it.yaw, lx, 0, lz);
    return { x: p.x, z: p.z };
  });
}

function insideRect(corners, x, z) {
  // Convex quad: a point is inside when it lies on the same side of all four edges.
  let sign = 0;
  for (let k = 0; k < 4; k++) {
    const a = corners[k], b = corners[(k + 1) % 4];
    const cross = (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x);
    if (cross === 0) continue;
    const sg = cross > 0 ? 1 : -1;
    if (sign && sg !== sign) return false;
    sign = sg;
  }
  return true;
}

function nearestOnSegment(a, b, x, z) {
  const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2)) : 0;
  return { x: a.x + dx * t, z: a.z + dz * t };
}

// Set pieces stay out of water and river channels and outside every house grown by 0.5 m. Items are checked over the
// footprint rectangle the game seats them on (a centre alone let a 12 m tent reach into a lake); wall and steps lines
// are sampled no more than 1 m apart, ends included. `gameSets` is the decoded sets.json (game frame, defaults filled),
// whose items line up index for index with the blueprint's.
export function checkSetsOnLandAndOutsideHouses(sets, gameSets, coords, baseTerrain, houseBoxes, houseTypes) {
  if (!sets) return;
  const at = (dx, dy) => `(${dx.toFixed(1)}, ${dy.toFixed(1)})`;
  const design = (px, pz) => coords.fromGame(px, -pz);
  const checkGround = (px, pz, dx, dy, label) => {
    if (baseTerrain.heightAt(px, pz) <= 0 || baseTerrain.isSea(px, pz)) {
      throw new Error(`Set piece ${label} at ${at(dx, dy)} stands in water`);
    }
    if (baseTerrain.riverDistanceAt(px, pz, 0) === 0) {
      throw new Error(`Set piece ${label} at ${at(dx, dy)} stands in a river channel`);
    }
  };
  const checkHousePoint = (px, pz, dx, dy, label) => {
    const pt = { x: px, z: pz };
    for (let h = 0; h < houseBoxes.length; h++) {
      if (houseIntersects(houseBoxes[h], pt, pt, HOUSE_GROW)) {
        throw new Error(`Set piece ${label} at ${at(dx, dy)} is inside house #${h} (${houseTypes[h]})`);
      }
    }
  };
  const checkLine = (pts, label, checkHouses) => {
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(len / WALL_SAMPLE_STEP));
      for (let s = k === 1 ? 0 : 1; s <= n; s++) {
        const t = s / n;
        const dx = a[0] + (b[0] - a[0]) * t, dy = a[1] + (b[1] - a[1]) * t;
        const px = coords.toGameEast(dx), pz = coords.toGameZ(dy);
        checkGround(px, pz, dx, dy, label);
        if (checkHouses) checkHousePoint(px, pz, dx, dy, label);
      }
    }
  };

  const items = sets.items || [];
  const gameItems = gameSets?.items || [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const label = `sets.items[${i}] (${it.type})`;
    if (it.type === 'steps') {
      checkLine(it.xy_m, label, false);
      continue;
    }
    // The centre first, so an item that stands wholly in water or in a house is named at its own position.
    const cx = coords.toGameEast(it.x), cz = coords.toGameZ(it.y);
    checkGround(cx, cz, it.x, it.y, label);
    checkHousePoint(cx, cz, it.x, it.y, label);
    const corners = setFootprintCorners(gameItems[i]);
    for (let k = 0; k < 4; k++) {
      const a = corners[k], b = corners[(k + 1) % 4];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / EDGE_SAMPLE_STEP));
      for (let s = 0; s < n; s++) {
        const px = a.x + (b.x - a.x) * s / n, pz = a.z + (b.z - a.z) * s / n;
        const [dx, dy] = design(px, pz);
        checkGround(px, pz, dx, dy, label);
      }
    }
    // Overlap either way: an edge that cuts or lies in a grown house, or a house that lies wholly inside the rectangle.
    for (let h = 0; h < houseBoxes.length; h++) {
      const box = houseBoxes[h];
      let hit = null;
      for (let k = 0; k < 4 && !hit; k++) {
        const a = corners[k], b = corners[(k + 1) % 4];
        if (houseIntersects(box, a, b, HOUSE_GROW)) hit = nearestOnSegment(a, b, box.x, box.z);
      }
      if (!hit && insideRect(corners, box.x, box.z)) hit = { x: box.x, z: box.z };
      if (hit) {
        const [dx, dy] = design(hit.x, hit.z);
        throw new Error(`Set piece ${label} at ${at(dx, dy)} is inside house #${h} (${houseTypes[h]})`);
      }
    }
  }

  const walls = sets.walls || [];
  for (let j = 0; j < walls.length; j++) {
    checkLine(walls[j].xy_m, `sets.walls[${j}] (${walls[j].type})`, true);
  }
}

// Road centrelines stay clear of set colliders by 0.3 m so pack horses and riders do not clip through them.
export function checkRoadsClearOfSets(roads, gameSets, coords, setIndex, terrain) {
  if (!roads || setIndex.isEmpty) return;
  for (const [roadId, road] of Object.entries(roads)) {
    const pts = road.xyz_m;
    for (let i = 1; i < pts.length; i++) {
      const ax = pts[i - 1][0], az = -pts[i - 1][1];
      const bx = pts[i][0], bz = -pts[i][1];
      const len = Math.hypot(bx - ax, bz - az);
      const subs = Math.max(1, Math.ceil(len / ROAD_SAMPLE_STEP));
      for (let s = i === 1 ? 0 : 1; s <= subs; s++) {
        const t = s / subs;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (setIndex.pointBlocked(x, z, ROAD_PAD)) {
          const [dx, dy] = coords.fromGame(x, -z);
          const which = setBlockerAt(gameSets, terrain, x, z, ROAD_PAD) ?? 'sets (no single piece found)';
          throw new Error(`Set piece blocks road "${roadId}" near (${dx.toFixed(1)}, ${dy.toFixed(1)}): ${which}`);
        }
      }
    }
  }
}
