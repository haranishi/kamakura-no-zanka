// Pure-JS 1600x900 perspective preview renderer (overlook.png) and report.json writer.
import fs from 'node:fs/promises';
import path from 'node:path';
import { encodePNG } from './png.mjs';
import { mapVeg } from '../../dist/valley/kamakura-veg.js';
import { prepareWorks } from '../../dist/valley/kamakura-works.js';
import { clamp, DEG2RAD } from './map-geometry.mjs';

const W = 1600, H = 900;

function makeCamera(blueprint, coords, heights) {
  const ov = blueprint.meta?.overlook;
  let east, north, height, bearing, pitch, fov;
  if (ov && Object.hasOwn(ov, 'east')) {
    ({ east, north, height, bearing, pitch, fov } = ov);
  } else {
    east = blueprint.spawn.x;
    north = blueprint.spawn.y;
    height = coords.sampleGrid(heights, east, north) + 25;
    bearing = blueprint.spawn.yaw;
    pitch = 12;
    fov = 42;
  }
  const bRad = bearing * DEG2RAD, pRad = pitch * DEG2RAD;
  const ex = Math.sin(bRad), ny = Math.cos(bRad);
  const co = Math.cos(pRad), si = Math.sin(pRad);
  const f = H / (2 * Math.tan(fov * DEG2RAD / 2));
  return {
    origin: [east, north, height],
    project(x, y, z) {
      const dx = x - east, dy = y - north, dz = z - height;
      const forward = dx * ex + dy * ny;
      const right = dx * ny - dy * ex;
      const d = forward * co - dz * si;
      return [W / 2 + right * f / d, H / 2 - (forward * si + dz * co) * f / d, d];
    },
  };
}

export async function writeOverlookPreview(directory, blueprint, coords, built, checked) {
  const { heights, rgb, rivers, housePlacements, veg } = built;
  const { data, baseTerrain, sites, report } = checked;
  const pixels = new Uint8Array(W * H * 4);
  const depth = new Float64Array(W * H);
  depth.fill(Infinity);

  // Sky gradient.
  const morning = blueprint.meta?.time === 'morning';
  const topSky = morning ? [116, 152, 192] : [110, 154, 200];
  const botSky = morning ? [228, 214, 198] : [205, 220, 232];
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const r = Math.round(topSky[0] + (botSky[0] - topSky[0]) * t);
    const g = Math.round(topSky[1] + (botSky[1] - topSky[1]) * t);
    const b = Math.round(topSky[2] + (botSky[2] - topSky[2]) * t);
    for (let x = 0; x < W; x++) {
      const k = (y * W + x) * 4;
      pixels[k] = r; pixels[k + 1] = g; pixels[k + 2] = b; pixels[k + 3] = 255;
    }
  }

  const cam = makeCamera(blueprint, coords, heights);
  const light = morning ? [0.78, -0.35, 0.52] : [-0.65, 0.45, 0.61];
  const lLen = Math.hypot(...light);
  const lx = light[0] / lLen, ly = light[1] / lLen, lz = light[2] / lLen;
  const project = (x, y, z) => cam.project(x, y, z);

  function tri(a, b, c, colour) {
    if (Math.min(a[2], b[2], c[2]) <= 0.2) return;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-6) return;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (x0 > x1 || y0 > y1) return;
    const invA = 1 / area;
    const ia = 1 / a[2], ib = 1 / b[2], ic = 1 / c[2];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) * invA;
        const v = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) * invA;
        const t = 1 - u - v;
        if (u < 0 || v < 0 || t < 0) continue;
        const z = 1 / (u * ia + v * ib + t * ic);
        const k = y * W + x;
        if (z < depth[k]) {
          depth[k] = z;
          const o = k * 4;
          pixels[o] = colour[0]; pixels[o + 1] = colour[1]; pixels[o + 2] = colour[2]; pixels[o + 3] = 255;
        }
      }
    }
  }
  const quad = (a, b, c, d, colour) => { tri(a, b, c, colour); tri(a, c, d, colour); };

  // 1. Terrain surface (coarse grid + fine 5x5 patch cells + water at y=0).
  const { width: w, height: h, cell } = coords;
  const waterTint = [42, 108, 126];
  const patchIndex = data.patches?.index;
  const point = (i, j) => project(coords.cellX(i), coords.cellY(j), Math.max(0, heights[j * w + i]));
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const k = j * w + i;
      if (patchIndex?.has(k)) continue;
      const z = heights[k];
      const dx = (heights[k + 1] - z) / cell;
      const dy = (z - heights[k + w]) / cell;
      const sun = Math.max(0, (-dx * lx - dy * ly + lz) / Math.hypot(dx, dy, 1));
      const gain = 0.42 + 0.58 * sun;
      let col;
      if (z <= 0) {
        const trans = Math.exp(z * 0.65);
        col = [0, 1, 2].map(q => Math.round(waterTint[q] + (rgb[k * 3 + q] - waterTint[q]) * trans));
      } else {
        col = [0, 1, 2].map(q => Math.round(clamp(rgb[k * 3 + q] * gain, 0, 255)));
      }
      const a = point(i, j), b = point(i + 1, j), d = point(i, j + 1), e = point(i + 1, j + 1);
      tri(a, b, d, col);
      tri(b, e, d, col);
    }
  }
  if (patchIndex) {
    const ph = data.patches.heights;
    const sub = cell / 4;
    const rgbAt = (ii, jj, u, v, q) => {
      const i1 = Math.min(w - 1, ii + 1), j1 = Math.min(h - 1, jj + 1);
      const a = rgb[(jj * w + ii) * 3 + q], b = rgb[(jj * w + i1) * 3 + q];
      const c = rgb[(j1 * w + ii) * 3 + q], d = rgb[(j1 * w + i1) * 3 + q];
      return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
    };
    for (const [key, pk] of patchIndex) {
      const j = Math.floor(key / w), i = key % w;
      const baseX = coords.cellX(i), baseY = coords.cellY(j);
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          const h00 = ph[pk * 25 + r * 5 + c], h10 = ph[pk * 25 + r * 5 + c + 1];
          const h01 = ph[pk * 25 + (r + 1) * 5 + c], h11 = ph[pk * 25 + (r + 1) * 5 + c + 1];
          const dx = (h10 - h00) / sub, dy = (h00 - h01) / sub;
          const sun = Math.max(0, (-dx * lx - dy * ly + lz) / Math.hypot(dx, dy, 1));
          const gain = 0.48 + 0.52 * sun;
          const u = (c + 0.5) / 4, v = (r + 0.5) / 4;
          const col = [0, 1, 2].map(q => Math.round(clamp(rgbAt(i, j, u, v, q) * gain, 0, 255)));
          const a = project(baseX + c * sub, baseY - r * sub, Math.max(0, h00));
          const b = project(baseX + (c + 1) * sub, baseY - r * sub, Math.max(0, h10));
          const d = project(baseX + c * sub, baseY - (r + 1) * sub, Math.max(0, h01));
          const e = project(baseX + (c + 1) * sub, baseY - (r + 1) * sub, Math.max(0, h11));
          tri(a, b, d, col);
          tri(b, e, d, col);
        }
      }
    }
  }

  // 2. River ribbons.
  for (const r of rivers || []) {
    for (let i = 1; i < r.samples.length; i++) {
      const a = r.samples[i - 1], b = r.samples[i];
      if (r.into === 'basin' && a.water <= 0 && b.water <= 0) continue;
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l, ny = dx / l;
      const ha = a.width / 2 + 0.5, hb = b.width / 2 + 0.5;
      quad(
        project(a.x - nx * ha, a.y - ny * ha, Math.max(0, a.water) + 0.06),
        project(a.x + nx * ha, a.y + ny * ha, Math.max(0, a.water) + 0.06),
        project(b.x + nx * hb, b.y + ny * hb, Math.max(0, b.water) + 0.06),
        project(b.x - nx * hb, b.y - ny * hb, Math.max(0, b.water) + 0.06),
        [44, 118, 128],
      );
    }
  }

  function block(x, y, base, bw, bd, bh, wallCol, roofCol = null, yawRad = 0) {
    const co = Math.cos(yawRad), si = Math.sin(yawRad);
    const p = (u, v, z) => project(x + co * u + si * v, y + si * u - co * v, z);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const bot = corners.map(([u, v]) => p(u * bw / 2, v * bd / 2, base));
    const top = corners.map(([u, v]) => p(u * bw / 2, v * bd / 2, base + bh));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const shade = i % 2 === 0 ? 0.85 : 0.7;
      quad(bot[i], bot[j], top[j], top[i], wallCol.map(c => Math.round(c * shade)));
    }
    if (roofCol) {
      const rh = Math.max(1.4, Math.min(3.5, Math.min(bw, bd) * 0.45));
      const r0 = p(0, -bd * 0.54, base + bh + rh);
      const r1 = p(0, bd * 0.54, base + bh + rh);
      const e = corners.map(([u, v]) => p(u * bw * 0.56, v * bd * 0.54, base + bh));
      quad(e[0], r0, r1, e[3], roofCol);
      quad(r0, e[1], e[2], r1, roofCol.map(c => Math.round(c * 0.8)));
      tri(e[0], e[1], r0, roofCol.map(c => Math.round(c * 0.72)));
      tri(e[2], e[3], r1, roofCol.map(c => Math.round(c * 0.72)));
    } else {
      quad(top[0], top[1], top[2], top[3], wallCol);
    }
  }

  // 3. Bridges, works, sets (walls + items), and houses.
  for (const s of sites || []) {
    const [dx, dy] = coords.fromGame(s.x, -s.z);
    block(dx, dy, s.deck - 0.25, s.span, s.width, 0.35, [138, 102, 62], null, Math.atan2(-s.uz, s.ux));
  }
  if (data.works) {
    const works = prepareWorks(data.works, baseTerrain);
    for (const p of works.piers) for (const s of p.spans) {
      const [dx, dy] = coords.fromGame(s.x, -s.z);
      block(dx, dy, p.deck - 0.12, p.width, s.length, 0.16, [132, 98, 60], null, Math.atan2(s.ux, -s.uz));
    }
    for (const b of works.moorings) {
      const [dx, dy] = coords.fromGame(b.x, -b.z);
      block(dx, dy, -0.1, b.w, b.d, 0.85, [92, 62, 36], null, b.yaw);
    }
    for (const r of works.rocks) {
      const [dx, dy] = coords.fromGame(r.x, -r.z);
      block(dx, dy, r.ground, r.size, r.size, r.height, [118, 114, 102]);
    }
    for (const f of works.fences) for (let i = 1; i < f.posts.length; i++) {
      const a = f.posts[i - 1], b = f.posts[i];
      const [ax, ay] = coords.fromGame(a.x, -a.z), [bx, by] = coords.fromGame(b.x, -b.z);
      quad(project(ax, ay, a.y), project(bx, by, b.y), project(bx, by, b.y + f.height), project(ax, ay, a.y + f.height), [128, 96, 62]);
    }
  }
  for (const wall of blueprint.sets?.walls || []) {
    const wh = wall.type.includes('palisade') ? 2.6 : 1.3;
    const wcol = wall.type.includes('palisade') ? [116, 86, 52] : [142, 132, 84];
    for (let i = 1; i < wall.xy_m.length; i++) {
      const a = wall.xy_m[i - 1], b = wall.xy_m[i];
      const ha = coords.sampleGrid(heights, a[0], a[1]), hb = coords.sampleGrid(heights, b[0], b[1]);
      quad(project(a[0], a[1], ha), project(b[0], b[1], hb), project(b[0], b[1], hb + wh), project(a[0], a[1], ha + wh), wcol);
    }
  }
  for (const it of blueprint.sets?.items || []) {
    if (it.type === 'steps') {
      const a = it.xy_m[0], b = it.xy_m[1], wHalf = (it.width || 2) / 2;
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l * wHalf, ny = dx / l * wHalf;
      const ha = coords.sampleGrid(heights, a[0], a[1]) + 0.12, hb = coords.sampleGrid(heights, b[0], b[1]) + 0.12;
      quad(project(a[0] - nx, a[1] - ny, ha), project(a[0] + nx, a[1] + ny, ha), project(b[0] + nx, b[1] + ny, hb), project(b[0] - nx, b[1] - ny, hb), [182, 176, 164]);
    } else {
      const base = coords.sampleGrid(heights, it.x, it.y);
      const yaw = (it.yaw || 0) * DEG2RAD;
      const [bw, bd, bh, col] = it.type === 'tower' ? [3.6, 3.6, 8.5, [120, 88, 52]]
        : it.type === 'gate' ? [it.width || 5, 2.2, 4.8, [126, 86, 48]]
        : it.type === 'tent' ? [4.5, 3.2, 2.8, [224, 214, 192]]
        : it.type === 'shrine' ? [5.0, 4.2, 4.8, [156, 72, 44]]
        : it.type === 'torii' ? [4.2, 0.8, 4.5, [186, 52, 34]]
        : it.type === 'shed' ? [it.size?.[0] || 8, it.size?.[1] || 4, 3.0, [132, 106, 72]]
        : it.type === 'banner' ? [0.6, 0.2, 4.2, [226, 220, 198]]
        : [2.2, 1.8, 1.5, [166, 136, 82]];
      block(it.x, it.y, base, bw, bd, bh, col, null, Math.PI - yaw);
    }
  }
  const roofs = blueprint.houses?.roofs || {};
  for (const p of housePlacements || []) {
    const base = coords.sampleGrid(heights, p.designX, p.designY);
    const thatch = /thatch/.test(roofs[p.houseType] || '') || p.houseType.startsWith('koya');
    const wallH = Math.max(2.6, (p.box.height || 5.5) * 0.58);
    const roofCol = thatch ? [136, 118, 86] : [104, 88, 70];
    const wallCol = p.houseType.startsWith('kura') ? [216, 210, 198] : [146, 116, 82];
    block(p.designX, p.designY, base, p.box.w, p.box.d, wallH, wallCol, roofCol, p.rotY);
  }

  // 4. Trees: trunks + cones for cedar/pine, shaded crowns for broadleaf/maple.
  const TREE_RGB = {
    0: [52, 76, 46],   // evergreen
    1: [54, 82, 54],   // pine
    2: [40, 66, 44],   // cedar
    3: [92, 118, 54],  // deciduous
    6: [132, 86, 44],  // maple
  };
  for (const t of veg?.vegRows || []) {
    const [tx, ty] = coords.fromGame(t[0], -t[1]);
    const base = coords.sampleGrid(heights, tx, ty);
    const sp = t[6], treeH = t[4], crown = t[5];
    if (sp === 5) {
      // Bamboo clump: slender green culm bundle + slim pale yellow-green plume (taller than wide).
      const tone = 1 + 0.14 * t[9];
      const stemCol = [108, 138, 56].map(v => Math.round(clamp(v * tone, 0, 255)));
      const plumeCol = [152, 194, 78].map(v => clamp(v * tone, 0, 255));
      const stemW = Math.max(0.28, crown * 0.28);
      block(tx, ty, base, stemW, stemW, treeH * 0.58, stemCol);
      const apex = project(tx, ty, base + treeH);
      if (apex[2] <= 1) continue;
      const baseZ = base + treeH * 0.42;
      const cr = Math.min(crown * 0.72, treeH * 0.20);
      const pL = project(tx - cr, ty, baseZ), pR = project(tx + cr, ty, baseZ);
      const pF = project(tx, ty - cr, baseZ), pB = project(tx, ty + cr, baseZ);
      tri(apex, pL, pF, plumeCol.map(v => Math.round(v * 1.0)));
      tri(apex, pF, pR, plumeCol.map(v => Math.round(v * 0.86)));
      tri(apex, pR, pB, plumeCol.map(v => Math.round(v * 0.72)));
      tri(apex, pB, pL, plumeCol.map(v => Math.round(v * 0.90)));
      continue;
    }
    const mapped = mapVeg({ sourceSpecies: sp, tier: 0, variant: t[8], tint: t[9] });
    if (!mapped) continue;
    const tone = 1 + 0.14 * t[9];
    const baseCol = (TREE_RGB[sp] || TREE_RGB[3]).map(v => clamp(v * tone, 0, 255));
    const trunkW = Math.max(0.35, crown * 0.14);
    block(tx, ty, base, trunkW, trunkW, treeH * 0.55, [86, 62, 42]);
    if (sp === 2 || sp === 1) {
      // Conifer cone.
      const apex = project(tx, ty, base + treeH);
      if (apex[2] <= 1) continue;
      const baseZ = base + treeH * 0.25;
      const cr = crown * 0.75;
      const pL = project(tx - cr, ty, baseZ), pR = project(tx + cr, ty, baseZ);
      const pF = project(tx, ty - cr, baseZ), pB = project(tx, ty + cr, baseZ);
      tri(apex, pL, pF, baseCol.map(v => Math.round(v * 0.96)));
      tri(apex, pF, pR, baseCol.map(v => Math.round(v * 0.80)));
      tri(apex, pR, pB, baseCol.map(v => Math.round(v * 0.65)));
      tri(apex, pB, pL, baseCol.map(v => Math.round(v * 0.86)));
    } else {
      // Broadleaf crown blob.
      const center = project(tx, ty, base + treeH * 0.68);
      if (center[2] <= 1) continue;
      const cr = crown * 0.82;
      const edge = project(tx + cr, ty, base + treeH * 0.68);
      const r = Math.max(0.8, Math.min(80, Math.abs(edge[0] - center[0])));
      const y0 = Math.max(0, Math.floor(center[1] - r)), y1 = Math.min(H - 1, Math.ceil(center[1] + r));
      const x0 = Math.max(0, Math.floor(center[0] - r)), x1 = Math.min(W - 1, Math.ceil(center[0] + r));
      for (let v = y0; v <= y1; v++) {
        for (let u = x0; u <= x1; u++) {
          const nx = (u - center[0]) / r, ny = -(v - center[1]) / r;
          const q = nx * nx + ny * ny;
          if (q > 1) continue;
          const nz = Math.sqrt(1 - q);
          const z = center[2] - nz * cr;
          const k = v * W + u;
          if (z < depth[k]) {
            depth[k] = z;
            const sun = Math.max(0, nx * lx + ny * lz - nz * ly);
            const g = 0.45 + 0.55 * sun;
            const o = k * 4;
            pixels[o] = Math.round(clamp(baseCol[0] * g, 0, 255));
            pixels[o + 1] = Math.round(clamp(baseCol[1] * g, 0, 255));
            pixels[o + 2] = Math.round(clamp(baseCol[2] * g, 0, 255));
            pixels[o + 3] = 255;
          }
        }
      }
    }
  }

  await fs.writeFile(path.join(directory, 'overlook.png'), encodePNG({ width: W, height: H, data: pixels }));
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
