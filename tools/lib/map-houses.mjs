// House sites: overlap rules against roads, rivers, paddies and lakes, and level pads applied after roads and rivers.
import { houseIntersects } from '../../dist/valley/kamakura-houses.js';
import { mix, smoothstep, houseFootprint, pointInPoly } from './map-geometry.mjs';

// Margin by which a footprint is grown before testing overlaps: closer than this the pad could not stay level
// without regrading the neighbour.
export const HOUSE_CLEARANCE = 0.5;
// Largest allowed spread of ground heights under one footprint after every stage, sampled as the game samples it.
export const HOUSE_FLAT_TOLERANCE = 0.2;
const PAD_BLEND = 3.0;

const toGame = (coords, x, y) => ({ x: coords.toGameEast(x), z: coords.toGameZ(y) });

function basinOverlap(fp, poly, grow) {
  // Dense samples over the grown footprint (1 m apart, edges included) plus the polygon's own vertices
  // catch both a footprint dipping into the lake and a thin lake spike reaching under the footprint.
  const hw = fp.hw + grow, hd = fp.hd + grow;
  const nu = Math.max(1, Math.ceil(2 * hw)), nv = Math.max(1, Math.ceil(2 * hd));
  for (let a = 0; a <= nu; a++) {
    for (let b = 0; b <= nv; b++) {
      const [x, y] = fp.toDesign(-hw + 2 * hw * a / nu, -hd + 2 * hd * b / nv);
      if (pointInPoly(x, y, poly)) return true;
    }
  }
  for (const [x, y] of poly) if (fp.signedDistance(x, y, grow) <= 0) return true;
  return false;
}

export function checkHouseSites(placements, coords, { roads, rivers, plotOf, basins }) {
  const { width, height, cell, west, north } = coords;
  for (let idx = 0; idx < placements.length; idx++) {
    const p = placements[idx], box = p.box;
    const fp = houseFootprint(box, coords);
    const where = `House houses.list[${idx}] (${p.houseType}) at (${p.designX}, ${p.designY})`;
    for (const road of roads) {
      const s = road.samples;
      for (let i = 1; i < s.length; i++) {
        if (houseIntersects(box, toGame(coords, s[i - 1].x, s[i - 1].y), toGame(coords, s[i].x, s[i].y), road.width / 2 + HOUSE_CLEARANCE)) {
          throw new Error(`${where}: footprint grown by ${HOUSE_CLEARANCE} m overlaps road "${road.id}"`);
        }
      }
    }
    for (const river of rivers) {
      const s = river.samples;
      for (let i = 1; i < s.length; i++) {
        const half = Math.max(s[i - 1].width, s[i].width) / 2;
        if (houseIntersects(box, toGame(coords, s[i - 1].x, s[i - 1].y), toGame(coords, s[i].x, s[i].y), half + HOUSE_CLEARANCE)) {
          throw new Error(`${where}: footprint grown by ${HOUSE_CLEARANCE} m overlaps the channel of river "${river.id}"`);
        }
      }
    }
    const b = fp.bounds(HOUSE_CLEARANCE + cell);
    const i0 = Math.max(0, Math.floor((b.minX - west) / cell)), i1 = Math.min(width - 1, Math.ceil((b.maxX - west) / cell));
    const j0 = Math.max(0, Math.floor((north - b.maxY) / cell)), j1 = Math.min(height - 1, Math.ceil((north - b.minY) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const e = plotOf[j * width + i];
        if (!e) continue;
        // A plot cell is treated as its square, approximated by its centre grown by half a cell.
        const c = toGame(coords, coords.cellX(i), coords.cellY(j));
        if (houseIntersects(box, c, c, HOUSE_CLEARANCE + cell / 2)) {
          throw new Error(`${where}: footprint grown by ${HOUSE_CLEARANCE} m overlaps the paddy plot landuse[${e - 1}]`);
        }
      }
    }
    for (const basin of basins) {
      const sb = basin.shape;
      if (b.maxX < sb.minX || b.minX > sb.maxX || b.maxY < sb.minY || b.minY > sb.maxY) continue;
      if (basinOverlap(fp, basin.op.poly, HOUSE_CLEARANCE)) {
        throw new Error(`${where}: footprint grown by ${HOUSE_CLEARANCE} m overlaps lake water`);
      }
    }
  }
}

// Grid nodes the game's bilinear lookup touches anywhere on the footprint: setting exactly these to one height
// makes the sampled ground under the house flat, at any yaw.
function footprintNodes(fp, coords) {
  const { width, height, cell, west, north } = coords;
  const nodes = new Set();
  const step = cell / 4;
  const nu = Math.max(1, Math.ceil(2 * fp.hw / step)), nv = Math.max(1, Math.ceil(2 * fp.hd / step));
  for (let a = 0; a <= nu; a++) {
    for (let b = 0; b <= nv; b++) {
      const [x, y] = fp.toDesign(-fp.hw + 2 * fp.hw * a / nu, -fp.hd + 2 * fp.hd * b / nv);
      const fx = Math.min(width - 1, Math.max(0, (x - west) / cell - 0.5));
      const fy = Math.min(height - 1, Math.max(0, (north - y) / cell - 0.5));
      const i = Math.floor(fx), j = Math.floor(fy);
      const ii = Math.min(i + 1, width - 1), jj = Math.min(j + 1, height - 1);
      nodes.add(j * width + i); nodes.add(j * width + ii); nodes.add(jj * width + i); nodes.add(jj * width + ii);
    }
  }
  return [...nodes].sort((p, q) => p - q);
}

// Pads run after road grading, river carving and the land floor so nothing disturbs them afterwards.
// They never change protected cells (`isProtected` bits from PROTECT: road, river channel and bank, paddy plot,
// basin; or an earlier pad);
// when such cells lie under a footprint the pad takes their mean height so the house meets them.
// `mirrors` receive the same values (the river-patch source must see the same pads as the grid).
export const PROTECT = Object.freeze({ road: 1, river: 2, paddy: 4, basin: 8 });
const describeFixed = (nodes, isProtected, padded) => {
  const parts = [];
  for (const [name, bit] of Object.entries(PROTECT)) {
    const n = nodes.filter(k => isProtected[k] & bit).length;
    if (n) parts.push(`${n} ${name}`);
  }
  const n = nodes.filter(k => padded[k]).length;
  if (n) parts.push(`${n} earlier pad`);
  return parts.join(', ');
};

export function applyHousePads(heights, mirrors, placements, coords, isProtected) {
  const { width, height, cell, west, north, cellX, cellY } = coords;
  const padded = new Uint8Array(width * height);
  const pads = [];
  for (const p of placements) {
    const fp = houseFootprint(p.box, coords);
    const nodes = footprintNodes(fp, coords);
    const fixed = nodes.filter(k => isProtected[k] || padded[k]);
    const source = fixed.length ? fixed : nodes;
    let sum = 0;
    for (const k of source) sum += heights[k];
    const target = sum / source.length;
    const isNode = new Set(nodes);
    for (const k of nodes) {
      if (isProtected[k] || padded[k]) continue;
      heights[k] = target;
      for (const m of mirrors) m[k] = target;
    }
    const b = fp.bounds(2 * cell + PAD_BLEND);
    const i0 = Math.max(0, Math.floor((b.minX - west) / cell)), i1 = Math.min(width - 1, Math.ceil((b.maxX - west) / cell));
    const j0 = Math.max(0, Math.floor((north - b.maxY) / cell)), j1 = Math.min(height - 1, Math.ceil((north - b.minY) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * width + i;
        if (isNode.has(k) || isProtected[k] || padded[k]) continue;
        const d = fp.signedDistance(cellX(i), cellY(j));
        // Nodes within one cell are already pad nodes or harmless; ease the rest back to natural ground.
        const t = smoothstep(cell, cell + PAD_BLEND, d);
        if (t >= 1) continue;
        const h = mix(target, heights[k], t);
        heights[k] = h;
        for (const m of mirrors) m[k] = h;
      }
    }
    pads.push({ target, nodes: nodes.length, fixed: fixed.length, fixedBy: describeFixed(fixed, isProtected, padded) });
    for (const k of nodes) padded[k] = 1;
  }
  return pads;
}

// Footprint spread measured on the decoded game terrain (patches included): corners, edge midpoints and centre.
export function houseGroundSpread(box, heightAt) {
  const co = Math.cos(box.rotY), si = Math.sin(box.rotY);
  let lo = Infinity, hi = -Infinity;
  for (const fu of [-0.5, 0, 0.5]) {
    for (const fv of [-0.5, 0, 0.5]) {
      const u = fu * box.w, v = fv * box.d;
      const h = heightAt(box.x + co * u + si * v, box.z - si * u + co * v);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }
  return hi - lo;
}

