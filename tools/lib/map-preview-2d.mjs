// Pure-JS 2D preview renderer (no browser or external rasterizer): plan.png and height.png.
import fs from 'node:fs/promises';
import path from 'node:path';
import { encodePNG } from './png.mjs';
import { clamp, DEG2RAD } from './map-geometry.mjs';

// Minimal 5x7 uppercase/ASCII bitmap glyphs for labels on plan.png.
const FONT = {
  A: [0x0e,0x11,0x11,0x1f,0x11,0x11,0x11], B: [0x1e,0x11,0x11,0x1e,0x11,0x11,0x1e],
  C: [0x0e,0x11,0x10,0x10,0x10,0x11,0x0e], D: [0x1e,0x11,0x11,0x11,0x11,0x11,0x1e],
  E: [0x1f,0x10,0x10,0x1e,0x10,0x10,0x1f], F: [0x1f,0x10,0x10,0x1e,0x10,0x10,0x10],
  G: [0x0e,0x11,0x10,0x17,0x11,0x11,0x0e], H: [0x11,0x11,0x11,0x1f,0x11,0x11,0x11],
  I: [0x0e,0x04,0x04,0x04,0x04,0x04,0x0e], J: [0x07,0x02,0x02,0x02,0x12,0x12,0x0c],
  K: [0x11,0x12,0x14,0x18,0x14,0x12,0x11], L: [0x10,0x10,0x10,0x10,0x10,0x10,0x1f],
  M: [0x11,0x1b,0x15,0x15,0x11,0x11,0x11], N: [0x11,0x19,0x15,0x13,0x11,0x11,0x11],
  O: [0x0e,0x11,0x11,0x11,0x11,0x11,0x0e], P: [0x1e,0x11,0x11,0x1e,0x10,0x10,0x10],
  Q: [0x0e,0x11,0x11,0x11,0x15,0x12,0x0d], R: [0x1e,0x11,0x11,0x1e,0x14,0x12,0x11],
  S: [0x0f,0x10,0x10,0x0e,0x01,0x01,0x1e], T: [0x1f,0x04,0x04,0x04,0x04,0x04,0x04],
  U: [0x11,0x11,0x11,0x11,0x11,0x11,0x0e], V: [0x11,0x11,0x11,0x11,0x11,0x0a,0x04],
  W: [0x11,0x11,0x11,0x15,0x15,0x1b,0x11], X: [0x11,0x11,0x0a,0x04,0x0a,0x11,0x11],
  Y: [0x11,0x11,0x0a,0x04,0x04,0x04,0x04], Z: [0x1f,0x01,0x02,0x04,0x08,0x10,0x1f],
  '0': [0x0e,0x11,0x13,0x15,0x19,0x11,0x0e], '1': [0x04,0x0c,0x04,0x04,0x04,0x04,0x0e],
  '2': [0x0e,0x11,0x01,0x06,0x08,0x10,0x1f], '3': [0x1e,0x01,0x01,0x0e,0x01,0x01,0x1e],
  '4': [0x02,0x06,0x0a,0x12,0x1f,0x02,0x02], '5': [0x1f,0x10,0x1e,0x01,0x01,0x11,0x0e],
  '6': [0x0e,0x10,0x1e,0x11,0x11,0x11,0x0e], '7': [0x1f,0x01,0x02,0x04,0x08,0x08,0x08],
  '8': [0x0e,0x11,0x11,0x0e,0x11,0x11,0x0e], '9': [0x0e,0x11,0x11,0x0f,0x01,0x01,0x0e],
  '-': [0x00,0x00,0x00,0x1f,0x00,0x00,0x00], '_': [0x00,0x00,0x00,0x00,0x00,0x00,0x1f],
  '.': [0x00,0x00,0x00,0x00,0x00,0x0c,0x0c], ':': [0x00,0x0c,0x0c,0x00,0x0c,0x0c,0x00],
  ' ': [0x00,0x00,0x00,0x00,0x00,0x00,0x00],
};

function makeCanvas(W, H) {
  const data = new Uint8Array(W * H * 4);
  const put = (x, y, col, a = 1) => {
    const ix = x | 0, iy = y | 0;
    if (ix < 0 || ix >= W || iy < 0 || iy >= H) return;
    const k = (iy * W + ix) * 4;
    if (a >= 0.999) {
      data[k] = col[0]; data[k + 1] = col[1]; data[k + 2] = col[2]; data[k + 3] = 255;
    } else {
      data[k] = Math.round(data[k] * (1 - a) + col[0] * a);
      data[k + 1] = Math.round(data[k + 1] * (1 - a) + col[1] * a);
      data[k + 2] = Math.round(data[k + 2] * (1 - a) + col[2] * a);
      data[k + 3] = 255;
    }
  };
  const disk = (cx, cy, r, col, a = 1) => {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) put(x, y, col, a);
      }
    }
  };
  const line = (x0, y0, x1, y1, col, width = 1, a = 1) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
    const r = Math.max(0.5, width / 2);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      if (width <= 1.2) put(Math.round(x), Math.round(y), col, a);
      else disk(x, y, r, col, a);
    }
  };
  const polyLine = (pts, col, width = 1, closed = false, a = 1) => {
    for (let i = 1; i < pts.length; i++) line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], col, width, a);
    if (closed && pts.length > 2) line(pts.at(-1)[0], pts.at(-1)[1], pts[0][0], pts[0][1], col, width, a);
  };
  const text = (x, y, str, col = [255, 255, 255], halo = [16, 20, 24], scale = 2) => {
    const s = String(str).toUpperCase();
    for (let pass = 0; pass < 2; pass++) {
      let cx = Math.round(x);
      for (const ch of s) {
        const g = FONT[ch] || FONT[' '];
        for (let row = 0; row < 7; row++) {
          for (let colBit = 0; colBit < 5; colBit++) {
            if (!(g[row] & (1 << (4 - colBit)))) continue;
            for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
              const px = cx + colBit * scale + sx, py = Math.round(y) + row * scale + sy;
              if (pass === 0) {
                for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) put(px + ox, py + oy, halo, 0.85);
              } else put(px, py, col, 1);
            }
          }
        }
        cx += 6 * scale;
      }
    }
  };
  return { data, put, disk, line, polyLine, text };
}

export async function write2DPreviews(directory, blueprint, coords, built, checked) {
  const { width: w, height: h, cell } = coords;
  const { heights, surface, rgb, roads, rivers, housePlacements, veg } = built;
  const { sites } = checked;
  const scale = Math.max(1, Math.min(3, Math.round(960 / Math.max(w, h))));
  const W = w * scale, H = h * scale;
  const px = x => (x - coords.west) / cell * scale;
  const py = y => (coords.north - y) / cell * scale;

  // --- 1. plan.png ---
  const plan = makeCanvas(W, H);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const isWater = heights[k] <= 0;
      const col = isWater
        ? [36, 108, 148]
        : [rgb[k * 3], rgb[k * 3 + 1], rgb[k * 3 + 2]];
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) plan.put(i * scale + sx, j * scale + sy, col);
      }
    }
  }
  // Trees as subtle dark-green dots; bamboo clumps (species 5) as distinct pale yellow-green dots.
  for (const t of veg?.vegRows || []) {
    const [dx, dy] = coords.fromGame(t[0], -t[1]);
    if (t[6] === 5) plan.disk(px(dx), py(dy), Math.max(1, scale * 0.75), [168, 212, 78], 0.85);
    else plan.disk(px(dx), py(dy), Math.max(1, scale * 0.7), [18, 66, 32], 0.55);
  }
  // Rivers.
  for (const r of rivers || []) {
    for (let i = 1; i < r.samples.length; i++) {
      const a = r.samples[i - 1], b = r.samples[i];
      plan.line(px(a.x), py(a.y), px(b.x), py(b.y), [38, 152, 232], Math.max(2, a.width / cell * scale));
    }
  }
  // Roads.
  for (const r of roads || []) {
    const col = r.kind === 'trail' ? [232, 206, 140] : [252, 232, 152];
    const pts = r.samples.map(p => [px(p.x), py(p.y)]);
    plan.polyLine(pts, col, Math.max(1.5, r.width / cell * scale));
  }
  // Bridges.
  for (const s of sites || []) {
    const [dx, dy] = coords.fromGame(s.x, -s.z);
    plan.disk(px(dx), py(dy), Math.max(4, scale * 2.5), [240, 32, 192]);
  }
  // Works: piers, fences, moorings.
  for (const p of blueprint.works?.piers || []) {
    plan.polyLine(p.xy_m.map(([x, y]) => [px(x), py(y)]), [168, 118, 66], Math.max(2, p.width_m / cell * scale));
  }
  for (const f of blueprint.works?.fences || []) {
    plan.polyLine(f.xy_m.map(([x, y]) => [px(x), py(y)]), [245, 245, 245], 1.5);
  }
  for (const m of blueprint.works?.moorings || []) {
    plan.disk(px(m.x), py(m.y), Math.max(2.5, scale * 1.3), [138, 86, 44]);
  }
  // Sets: walls and items.
  for (const wall of blueprint.sets?.walls || []) {
    plan.polyLine(wall.xy_m.map(([x, y]) => [px(x), py(y)]), [255, 196, 82], Math.max(2, scale));
  }
  for (const it of blueprint.sets?.items || []) {
    if (it.type === 'steps') {
      plan.polyLine(it.xy_m.map(([x, y]) => [px(x), py(y)]), [220, 220, 235], Math.max(2, (it.width || 2) / cell * scale));
    } else {
      const r = Array.isArray(it.size) ? Math.max(2, Math.hypot(it.size[0], it.size[1]) / (2 * cell) * scale) : Math.max(2.5, scale * 1.4);
      plan.disk(px(it.x), py(it.y), r, [255, 118, 46], 0.9);
    }
  }
  // Houses as rotated outlined footprints.
  for (const p of housePlacements || []) {
    const co = Math.cos(p.rotY), si = Math.sin(p.rotY);
    const hw = p.box.w / 2, hd = p.box.d / 2;
    const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [
      px(p.designX + co * u + si * v),
      py(p.designY + si * u - co * v),
    ]);
    // Fill interior via bounding box scan.
    const minX = Math.max(0, Math.floor(Math.min(...corners.map(c => c[0]))));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(...corners.map(c => c[0]))));
    const minY = Math.max(0, Math.floor(Math.min(...corners.map(c => c[1]))));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(...corners.map(c => c[1]))));
    for (let yy = minY; yy <= maxY; yy++) {
      for (let xx = minX; xx <= maxX; xx++) {
        const dx = (xx / scale) * cell + coords.west - p.designX;
        const dy = coords.north - (yy / scale) * cell - p.designY;
        const u = co * dx + si * dy, v = si * dx - co * dy;
        if (Math.abs(u) <= hw && Math.abs(v) <= hd) plan.put(xx, yy, [122, 64, 34]);
      }
    }
    plan.polyLine(corners, [255, 255, 255], 1.2, true);
  }
  // Walk rectangle.
  const [ww, we, ws, wn] = blueprint.grid.walk;
  plan.polyLine([[px(ww), py(ws)], [px(we), py(ws)], [px(we), py(wn)], [px(ww), py(wn)]], [255, 255, 255], 2, true);
  // Spawn marker + direction arrow.
  const spx = px(blueprint.spawn.x), spy = py(blueprint.spawn.y);
  const sRad = blueprint.spawn.yaw * DEG2RAD;
  plan.disk(spx, spy, 5, [48, 232, 92]);
  plan.line(spx, spy, spx + Math.sin(sRad) * 16, spy - Math.cos(sRad) * 16, [48, 232, 92], 2);
  // Overlook camera + FOV wedge.
  const ov = blueprint.meta?.overlook;
  if (ov && Object.hasOwn(ov, 'east')) {
    const cx = px(ov.east), cy = py(ov.north);
    const hFov = 2 * Math.atan(Math.tan(ov.fov * DEG2RAD / 2) * (16 / 9));
    const bRad = ov.bearing * DEG2RAD, wedgeLen = Math.min(W, H) * 0.22;
    const a1 = bRad - hFov / 2, a2 = bRad + hFov / 2;
    const p1 = [cx + Math.sin(a1) * wedgeLen, cy - Math.cos(a1) * wedgeLen];
    const p2 = [cx + Math.sin(a2) * wedgeLen, cy - Math.cos(a2) * wedgeLen];
    plan.line(cx, cy, p1[0], p1[1], [0, 235, 255], 2, 0.9);
    plan.line(cx, cy, p2[0], p2[1], [0, 235, 255], 2, 0.9);
    plan.line(p1[0], p1[1], p2[0], p2[1], [0, 235, 255], 1.5, 0.6);
    plan.disk(cx, cy, 5, [0, 235, 255]);
    plan.text(cx + 8, cy - 6, 'CAM', [0, 235, 255], [12, 16, 20], 2);
  }
  // Place IDs.
  for (const pl of blueprint.places || []) {
    const x = px(pl.x), y = py(pl.y);
    plan.disk(x, y, 3.5, [255, 240, 96]);
    plan.text(x + 6, y - 6, pl.id || pl.name, [255, 250, 210], [16, 18, 22], 2);
  }
  plan.text(12, 12, 'N', [255, 255, 255], [16, 18, 22], 2);
  await fs.writeFile(path.join(directory, 'plan.png'), encodePNG({ width: W, height: H, data: plan.data }));

  // --- 2. height.png (hillshade + 5m / 25m contours) ---
  const ht = makeCanvas(W, H);
  const light = [-0.7, 0.55, 0.45];
  const lLen = Math.hypot(...light);
  const lx = light[0] / lLen, ly = light[1] / lLen, lz = light[2] / lLen;
  for (let j = 0; j < h; j++) {
    const jm = Math.max(0, j - 1), jp = Math.min(h - 1, j + 1);
    for (let i = 0; i < w; i++) {
      const k = j * w + i, z = heights[k];
      const im = Math.max(0, i - 1), ip = Math.min(w - 1, i + 1);
      const dx = (heights[j * w + ip] - heights[j * w + im]) / ((ip - im) * cell);
      const dy = (heights[jm * w + i] - heights[jp * w + i]) / ((jp - jm) * cell);
      const shade = clamp(0.42 + 0.58 * Math.max(0, (-dx * lx - dy * ly + lz) / Math.hypot(dx, dy, 1)), 0.25, 1.05);
      let col;
      if (z <= 0) {
        const d = clamp(-z / 6, 0, 1);
        col = [Math.round(52 - 22 * d), Math.round(126 - 38 * d), Math.round(160 - 24 * d)];
      } else {
        const t = clamp(z / Math.max(40, blueprint.grid.maxHeight * 0.7), 0, 1);
        const base = [108 + 112 * t, 148 + 68 * t - 26 * t * t, 96 + 98 * t];
        col = base.map(v => Math.round(clamp(v * shade, 0, 255)));
      }
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) ht.put(i * scale + sx, j * scale + sy, col);
      }
    }
  }
  // Marching-squares contours: 5m thin, 25m darker and thicker.
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const k = j * w + i;
      const v = [heights[k], heights[k + 1], heights[k + 1 + w], heights[k + w]];
      const lo = Math.min(...v), hi = Math.max(...v);
      const start = Math.max(5, Math.ceil(lo / 5) * 5);
      const xy = [[(i + 0.5) * scale, (j + 0.5) * scale], [(i + 1.5) * scale, (j + 0.5) * scale], [(i + 1.5) * scale, (j + 1.5) * scale], [(i + 0.5) * scale, (j + 1.5) * scale]];
      for (let level = start; level <= hi; level += 5) {
        const pts = [];
        for (let e = 0; e < 4; e++) {
          const n = (e + 1) % 4;
          if ((v[e] < level) !== (v[n] < level)) {
            const t = (level - v[e]) / (v[n] - v[e]);
            pts.push([xy[e][0] + (xy[n][0] - xy[e][0]) * t, xy[e][1] + (xy[n][1] - xy[e][1]) * t]);
          }
        }
        if (pts.length === 2) {
          const major = level % 25 === 0;
          ht.line(pts[0][0], pts[0][1], pts[1][0], pts[1][1], major ? [34, 42, 24] : [54, 72, 46], major ? 1.8 : 1, major ? 0.85 : 0.45);
        }
      }
    }
  }
  ht.polyLine([[px(ww), py(ws)], [px(we), py(ws)], [px(we), py(wn)], [px(ww), py(wn)]], [255, 255, 255], 1.5, true, 0.7);
  await fs.writeFile(path.join(directory, 'height.png'), encodePNG({ width: W, height: H, data: ht.data }));
}
