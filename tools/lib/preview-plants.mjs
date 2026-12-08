// CPU 3D orthographic/perspective Z-buffered plant previews (SVG with embedded lossless PNG + vector scale guides).
// Renders bamboo (near, mid, far, row of five), reeds (yoshi), and white-flowering shrubs (utsugi) using the exact
// geometries and CPU procedural card twins used by the game's shaders.
import fs from 'node:fs/promises';
import path from 'node:path';
import { encodePNG } from './png.mjs';
import { culmLayout, buildBambooFarCells } from '../../dist/valley/kamakura-bamboo.js';
import {
  BAMBOO_ART as BA, bambooCulmCurve, bambooCulmGeometry, bambooSprayGeometry,
  bambooMidGeometry, bambooFarGeometry, bambooSprayPattern, bambooMidCulmPattern, bambooMidPlumePattern,
} from '../../dist/valley/kamakura-bamboo-kit.js';
import {
  FIELD_HEIGHTS, FIELD_CARD_WIDTHS, FIELD_REED_COLORS, FIELD_SHRUB_COLORS,
  fieldReedKit, fieldShrubKit, reedCardPattern, shrubCardPattern,
} from '../../dist/valley/kamakura-fields-kit.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const fract = v => v - Math.floor(v);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const srgbByte = v => {
  const c = clamp(v, 0, 1);
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * (c ** (1 / 2.4)) - 0.055;
  return Math.round(clamp(s, 0, 1) * 255);
};
const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const VIEWS = {
  side: [0, 0.04, 1],
  oblique: [0.68, 0.28, 0.68],
  high: [0.55, 0.62, 0.55],
};
const LIGHT = norm3([-0.55, 0.78, 0.36]);
const FILL = norm3([0.48, 0.32, -0.58]);
const HUMAN_H = 1.66;

// Rasterize 3D triangles with per-pixel fragment shader callback and Z-buffer onto an orthographic canvas.
function renderScene(tris, { view = 'side', width = 680, height = 740, bounds = null, humanAt = null, label = '', rulerStep = 2 } = {}) {
  const fwd = norm3(VIEWS[view] || VIEWS.side);
  const right = norm3(cross3([0, 1, 0], fwd));
  const up = cross3(fwd, right);

  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  if (bounds) {
    [minU, maxU, minV, maxV] = bounds;
  } else {
    for (const tri of tris) {
      for (const p of tri.p) {
        const u = dot3(p, right), v = dot3(p, up);
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    minV = Math.min(minV, -0.05);
    const padU = Math.max(0.25, (maxU - minU) * 0.14);
    const padV = Math.max(0.20, (maxV - minV) * 0.10);
    minU -= padU; maxU += padU; minV -= padV * 0.5; maxV += padV;
  }
  const spanU = Math.max(0.4, maxU - minU), spanV = Math.max(0.4, maxV - minV);
  const scale = Math.min((width - 56) / spanU, (height - 76) / spanV);
  const cx = (minU + maxU) / 2, cy = (minV + maxV) / 2;
  const proj = p => [
    width / 2 + (dot3(p, right) - cx) * scale,
    height / 2 + 16 - (dot3(p, up) - cy) * scale,
    dot3(p, fwd),
  ];

  // Background sky + subtle warm ground band below y = 0.
  const pixels = new Uint8Array(width * height * 4);
  const depth = new Float64Array(width * height).fill(-Infinity);
  const tagBuf = new Uint8Array(width * height); // 0 bg, 1 stem/twig/culm, 2 foliage, 3 flower/plume, 4 straw/old
  const groundY = proj([0, 0, 0])[1];
  for (let y = 0; y < height; y++) {
    const t = y / Math.max(1, height - 1);
    const below = y >= groundY;
    const r = below ? 198 : Math.round(212 + 22 * t);
    const g = below ? 193 : Math.round(220 + 14 * t);
    const b = below ? 180 : Math.round(226 + 6 * t);
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      pixels[k] = r; pixels[k + 1] = g; pixels[k + 2] = b; pixels[k + 3] = 255;
    }
  }

  for (const tri of tris) {
    const qa = proj(tri.p[0]), qb = proj(tri.p[1]), qc = proj(tri.p[2]);
    const area = (qb[0] - qa[0]) * (qc[1] - qa[1]) - (qb[1] - qa[1]) * (qc[0] - qa[0]);
    if (Math.abs(area) < 0.05) continue;
    if (!tri.doubleSide) {
      const ab = [tri.p[1][0] - tri.p[0][0], tri.p[1][1] - tri.p[0][1], tri.p[1][2] - tri.p[0][2]];
      const ac = [tri.p[2][0] - tri.p[0][0], tri.p[2][1] - tri.p[0][1], tri.p[2][2] - tri.p[0][2]];
      if (dot3(cross3(ab, ac), fwd) < -1e-6) continue;
    }
    const x0 = Math.max(0, Math.floor(Math.min(qa[0], qb[0], qc[0])));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(qa[0], qb[0], qc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(qa[1], qb[1], qc[1])));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(qa[1], qb[1], qc[1])));
    if (x0 > x1 || y0 > y1) continue;
    const invA = 1 / area;
    const nrm = tri.n;
    const litBase = 0.30 + 0.58 * Math.max(0, dot3(nrm, LIGHT)) + 0.16 * Math.max(0, dot3(nrm, FILL));

    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const w0 = ((qb[0] - px) * (qc[1] - py) - (qb[1] - py) * (qc[0] - px)) * invA;
        const w1 = ((qc[0] - px) * (qa[1] - py) - (qc[1] - py) * (qa[0] - px)) * invA;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const z = w0 * qa[2] + w1 * qb[2] + w2 * qc[2];
        const idx = y * width + x;
        if (z <= depth[idx]) continue;
        const u = tri.uv ? w0 * tri.uv[0][0] + w1 * tri.uv[1][0] + w2 * tri.uv[2][0] : 0;
        const v = tri.uv ? w0 * tri.uv[0][1] + w1 * tri.uv[1][1] + w2 * tri.uv[2][1] : 0;
        const shaded = tri.shade(u, v, w0, w1, w2, litBase);
        if (!shaded) continue;
        depth[idx] = z;
        tagBuf[idx] = shaded.tag || 1;
        const o = idx * 4;
        pixels[o] = srgbByte(shaded.c[0]);
        pixels[o + 1] = srgbByte(shaded.c[1]);
        pixels[o + 2] = srgbByte(shaded.c[2]);
        pixels[o + 3] = 255;
      }
    }
  }

  // Compute pixel-accurate silhouette and band metrics for automated visual checks.
  let minPx = width, maxPx = -1, minPy = height, maxPy = -1;
  const counts = { total: 0, stem: 0, foliage: 0, accent: 0, straw: 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = tagBuf[y * width + x];
      if (!t) continue;
      if (x < minPx) minPx = x;
      if (x > maxPx) maxPx = x;
      if (y < minPy) minPy = y;
      if (y > maxPy) maxPy = y;
      counts.total++;
      if (t === 1) counts.stem++;
      else if (t === 2) counts.foliage++;
      else if (t === 3) counts.accent++;
      else if (t === 4) counts.straw++;
    }
  }
  const hSpan = Math.max(1, maxPy - minPy + 1);
  const wSpan = Math.max(1, maxPx - minPx + 1);
  let lowerStem = 0, lowerFoliage = 0, upperFoliage = 0, upperAccent = 0, lowerAccent = 0;
  for (let y = minPy; y <= maxPy; y++) {
    const relY = 1 - (y - minPy) / hSpan; // 0 = bottom, 1 = top
    for (let x = minPx; x <= maxPx; x++) {
      const t = tagBuf[y * width + x];
      if (!t) continue;
      if (relY < 0.42) {
        if (t === 1 || t === 4) lowerStem++;
        if (t === 2) lowerFoliage++;
        if (t === 3) lowerAccent++;
      } else {
        if (t === 2) upperFoliage++;
        if (t === 3) upperAccent++;
      }
    }
  }

  const png = encodePNG({ width, height, data: pixels });
  const b64 = png.toString('base64');

  // Vector ground line, height ruler ticks, and 1.66 m human silhouette guide.
  let guides = `<line x1="12" y1="${groundY.toFixed(1)}" x2="${width - 12}" y2="${groundY.toFixed(1)}" stroke="#7a7265" stroke-width="1.4" stroke-dasharray="6,4"/>`;
  const maxMeter = Math.ceil(maxV);
  for (let m = rulerStep; m <= maxMeter; m += rulerStep) {
    const ry = proj([0, m, 0])[1];
    if (ry < 36 || ry > height - 18) continue;
    guides += `<line x1="12" y1="${ry.toFixed(1)}" x2="26" y2="${ry.toFixed(1)}" stroke="#6b6458" stroke-width="1"/>`;
    guides += `<text x="30" y="${(ry + 4).toFixed(1)}" font-family="sans-serif" font-size="11" fill="#544f46">${m}m</text>`;
  }
  if (humanAt) {
    const foot = proj([humanAt[0], 0, humanAt[1]]);
    const head = proj([humanAt[0], HUMAN_H, humanAt[1]]);
    const sh = proj([humanAt[0], HUMAN_H * 0.78, humanAt[1]]);
    const hip = proj([humanAt[0], HUMAN_H * 0.48, humanAt[1]]);
    const pxH = Math.max(4, foot[1] - head[1]);
    const headR = Math.max(2, pxH * 0.085);
    guides += `<g stroke="#a83e32" stroke-width="${Math.max(1.5, pxH * 0.045).toFixed(1)}" stroke-linecap="round" fill="#a83e32">`;
    guides += `<circle cx="${head[0].toFixed(1)}" cy="${(head[1] + headR).toFixed(1)}" r="${headR.toFixed(1)}"/>`;
    guides += `<line x1="${sh[0].toFixed(1)}" y1="${sh[1].toFixed(1)}" x2="${hip[0].toFixed(1)}" y2="${hip[1].toFixed(1)}"/>`;
    guides += `<line x1="${hip[0].toFixed(1)}" y1="${hip[1].toFixed(1)}" x2="${(foot[0] - headR).toFixed(1)}" y2="${foot[1].toFixed(1)}"/>`;
    guides += `<line x1="${hip[0].toFixed(1)}" y1="${hip[1].toFixed(1)}" x2="${(foot[0] + headR).toFixed(1)}" y2="${foot[1].toFixed(1)}"/>`;
    guides += `</g>`;
    guides += `<text x="${(foot[0] - 18).toFixed(1)}" y="${(foot[1] + 15).toFixed(1)}" font-family="sans-serif" font-size="11" fill="#a83e32">1.66m</text>`;
  }

  const panel = `<rect width="${width}" height="${height}" fill="#ddd8ce" stroke="#b9b2a6" stroke-width="1"/>`
    + `<image href="data:image/png;base64,${b64}" width="${width}" height="${height}"/>`
    + guides
    + `<text x="14" y="24" font-family="sans-serif" font-size="15" font-weight="600" fill="#23201c">${label}</text>`;

  return {
    panel,
    metrics: {
      view,
      bboxPx: [minPx, minPy, maxPx, maxPy],
      aspectHOverW: Number((hSpan / wSpan).toFixed(3)),
      fillRatio: Number((counts.total / (wSpan * hSpan)).toFixed(3)),
      counts,
      lowerStemShare: counts.stem + lowerFoliage > 0 ? Number((lowerStem / Math.max(1, lowerStem + lowerFoliage)).toFixed(3)) : 0,
      upperAccentShare: upperFoliage + upperAccent > 0 ? Number((upperAccent / Math.max(1, upperFoliage + upperAccent)).toFixed(3)) : 0,
      lowerAccentShare: lowerFoliage + lowerAccent > 0 ? Number((lowerAccent / Math.max(1, lowerFoliage + lowerAccent)).toFixed(3)) : 0,
    },
  };
}

function sheet(cols, w, h, panels, meta = {}) {
  const rows = Math.ceil(panels.length / cols);
  const body = panels.map((p, i) => `<g transform="translate(${(i % cols) * w},${Math.floor(i / cols) * h})">${p}</g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * w}" height="${rows * h}" viewBox="0 0 ${cols * w} ${rows * h}" data-metrics='${JSON.stringify(meta)}'>${body}</svg>`;
}

// Build near bamboo clump triangles (real 6-sided tapered arching culms with nodes + 10 drooping spray cards per culm).
function buildBambooNearTris(clumps) {
  const culmGeo = bambooCulmGeometry();
  const sprayGeo = bambooSprayGeometry();
  const cPos = culmGeo.attributes.position, cNorm = culmGeo.attributes.normal, cCol = culmGeo.attributes.color, cIdx = culmGeo.index.array;
  const sPos = sprayGeo.attributes.position, sNorm = sprayGeo.attributes.normal, sUv = sprayGeo.attributes.uv, sNode = sprayGeo.attributes.aSprayNode, sIdx = sprayGeo.index.array;
  const tris = [];

  for (const clump of clumps) {
    const culms = culmLayout(clump);
    const clumpGain = 1 + 0.12 * (clump.tint || 0);
    for (const c of culms) {
      const ca = Math.cos(c.leanAngle), sa = Math.sin(c.leanAngle);
      const wx = clump.x + c.ox, wz = clump.z + c.oz;
      const toWorld = (lx, ly, lz) => [wx + ca * lx - sa * lz, ly, wz + sa * lx + ca * lz];
      const baseRgb = c.old ? BA.culmOld : BA.culmGreen;
      const gC = clumpGain * c.tone;

      for (let i = 0; i < cIdx.length; i += 3) {
        const pts = [], nSum = [0, 0, 0], meters = [], angles = [], shades = [];
        for (let k = 0; k < 3; k++) {
          const vi = cIdx[i + k];
          const px = cPos.getX(vi), py = cPos.getY(vi), pz = cPos.getZ(vi);
          const curve = bambooCulmCurve(py, c.height, c.lean, c.arch);
          pts.push(toWorld(px * c.baseDia * 0.5 + curve.x, curve.y, pz * c.baseDia * 0.5));
          const nx = cNorm.getX(vi), ny = cNorm.getY(vi), nz = cNorm.getZ(vi);
          nSum[0] += ca * nx - sa * nz; nSum[1] += ny; nSum[2] += sa * nx + ca * nz;
          meters.push(py * c.height);
          angles.push(Math.atan2(pz, px));
          shades.push(cCol.getX(vi));
        }
        const n = norm3(nSum);
        tris.push({
          p: pts, n, doubleSide: false,
          shade(_u, _v, w0, w1, w2, lit) {
            const m = Math.max(0, w0 * meters[0] + w1 * meters[1] + w2 * meters[2]);
            const ang = w0 * angles[0] + w1 * angles[1] + w2 * angles[2];
            const sh = w0 * shades[0] + w1 * shades[1] + w2 * shades[2];
            const phase = m * 2.7 + 1.6 * Math.log(1 + m * 0.7);
            const f = fract(phase);
            const ring = 1 - smoothstep(0, 0.055, Math.min(f, 1 - f));
            const chalk = smoothstep(0.05, 0.09, f) * (1 - smoothstep(0.09, 0.16, f));
            const grain = 0.95 + 0.05 * Math.sin(ang * 14);
            let rgb = [baseRgb[0] * gC * sh * grain, baseRgb[1] * gC * sh * grain, baseRgb[2] * gC * sh * grain];
            rgb = mix3(rgb, BA.culmNode, ring * 0.72);
            rgb = [rgb[0] + 0.045 * chalk, rgb[1] + 0.050 * chalk, rgb[2] + 0.032 * chalk];
            return { c: [rgb[0] * lit, rgb[1] * lit, rgb[2] * lit], tag: c.old ? 4 : 1 };
          },
        });
      }

      const sprayScale = 0.45 + 0.55 * (c.height / 12);
      const gL = clumpGain * (0.92 + 0.16 * c.seed);
      for (let i = 0; i < sIdx.length; i += 3) {
        const pts = [], uvs = [], nSum = [0, 0, 0];
        const tNode = sNode.getX(sIdx[i]);
        const cardSeed = fract(c.seed + sNode.getY(sIdx[i]));
        const curve = bambooCulmCurve(tNode, c.height, c.lean, c.arch);
        for (let k = 0; k < 3; k++) {
          const vi = sIdx[i + k];
          const px = sPos.getX(vi) * sprayScale + curve.x;
          const py = sPos.getY(vi) * sprayScale + curve.y;
          const pz = sPos.getZ(vi) * sprayScale;
          pts.push(toWorld(px, py, pz));
          uvs.push([sUv.getX(vi), sUv.getY(vi)]);
          const nx = sNorm.getX(vi), ny = sNorm.getY(vi), nz = sNorm.getZ(vi);
          nSum[0] += ca * nx - sa * nz; nSum[1] += ny; nSum[2] += sa * nx + ca * nz;
        }
        const n = norm3(nSum);
        const leafCol = mix3(BA.leafBase, BA.leafMid, smoothstep(0.45, 0.95, tNode));
        tris.push({
          p: pts, uv: uvs, n, doubleSide: true,
          shade(u, v, _w0, _w1, _w2, lit) {
            const id = bambooSprayPattern(u, v, cardSeed);
            if (!id) return null;
            const col = id === 1 ? BA.twigColor : id === 3 ? BA.leafTip : leafCol;
            return { c: [col[0] * gL * lit, col[1] * gL * lit, col[2] * gL * lit], tag: id === 1 ? 1 : 2 };
          },
        });
      }
    }
  }
  culmGeo.dispose();
  sprayGeo.dispose();
  return tris;
}

function buildBambooMidTris(clump) {
  const g = bambooMidGeometry();
  const pos = g.attributes.position, norm = g.attributes.normal, uv = g.attributes.uv, part = g.attributes.aBambooPart, idx = g.index.array;
  const ca = Math.cos(clump.yaw), sa = Math.sin(clump.yaw);
  const gain = 1 + 0.12 * (clump.tint || 0);
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    const pts = [], uvs = [], nSum = [0, 0, 0];
    const partId = part.getX(idx[i]);
    const seed = fract((clump.id % 997) / 997 + part.getY(idx[i]));
    for (let k = 0; k < 3; k++) {
      const vi = idx[i + k];
      const lx = pos.getX(vi) * clump.radius, ly = pos.getY(vi) * clump.height, lz = pos.getZ(vi) * clump.radius;
      pts.push([clump.x + ca * lx - sa * lz, ly, clump.z + sa * lx + ca * lz]);
      uvs.push([uv.getX(vi), uv.getY(vi)]);
      const nx = norm.getX(vi), ny = norm.getY(vi), nz = norm.getZ(vi);
      nSum[0] += ca * nx - sa * nz; nSum[1] += ny; nSum[2] += sa * nx + ca * nz;
    }
    const n = norm3(nSum);
    tris.push({
      p: pts, uv: uvs, n, doubleSide: true,
      shade(u, v, _w0, _w1, _w2, lit) {
        const id = partId < 0.5 ? bambooMidCulmPattern(u, v, seed) : bambooMidPlumePattern(u, v, seed);
        if (!id) return null;
        let col, tag;
        if (partId < 0.5) {
          col = id === 1 ? BA.culmNode : id === 3 ? BA.culmOld : BA.culmGreen;
          tag = id === 3 ? 4 : 1;
        } else {
          col = id === 1 ? BA.leafBase : id === 3 ? BA.leafTip : BA.leafMid;
          tag = 2;
        }
        return { c: [col[0] * gain * lit, col[1] * gain * lit, col[2] * gain * lit], tag };
      },
    });
  }
  g.dispose();
  return tris;
}

function buildBambooFarTris(cell) {
  const g = bambooFarGeometry(cell.variant || 0);
  const pos = g.attributes.position, norm = g.attributes.normal, colAttr = g.attributes.color, idx = g.index.array;
  const ca = Math.cos(cell.yaw), sa = Math.sin(cell.yaw);
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    const pts = [], cols = [], nSum = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const vi = idx[i + k];
      const lx = pos.getX(vi) * cell.radius, ly = pos.getY(vi) * cell.height, lz = pos.getZ(vi) * cell.radius;
      pts.push([ca * lx - sa * lz, ly, sa * lx + ca * lz]);
      cols.push([colAttr.getX(vi), colAttr.getY(vi), colAttr.getZ(vi)]);
      const nx = norm.getX(vi), ny = norm.getY(vi), nz = norm.getZ(vi);
      nSum[0] += ca * nx - sa * nz; nSum[1] += ny; nSum[2] += sa * nx + ca * nz;
    }
    const n = norm3(nSum);
    tris.push({
      p: pts, n, doubleSide: false,
      shade(_u, _v, w0, w1, w2, lit) {
        const r = w0 * cols[0][0] + w1 * cols[1][0] + w2 * cols[2][0];
        const gr = w0 * cols[0][1] + w1 * cols[1][1] + w2 * cols[2][1];
        const b = w0 * cols[0][2] + w1 * cols[1][2] + w2 * cols[2][2];
        return { c: [r * lit, gr * lit, b * lit], tag: 2 };
      },
    });
  }
  g.dispose();
  return tris;
}

function buildReedTris(seed = 0.37) {
  const kit = fieldReedKit();
  const w = FIELD_CARD_WIDTHS[5], h = FIELD_HEIGHTS[5];
  const tris = [];
  for (let i = 0; i < kit.positions.length; i += 9) {
    const ui = (i / 9) * 6;
    const pts = [], uvs = [];
    for (let k = 0; k < 3; k++) {
      pts.push([kit.positions[i + k * 3] * w, kit.positions[i + k * 3 + 1] * h, kit.positions[i + k * 3 + 2] * w]);
      uvs.push([kit.uvs[ui + k * 2], kit.uvs[ui + k * 2 + 1]]);
    }
    const cardSeed = fract(seed + Math.floor(i / 18) * 0.29);
    tris.push({
      p: pts, uv: uvs, n: [0, 1, 0], doubleSide: true,
      shade(u, v, _w0, _w1, _w2, lit) {
        const id = reedCardPattern(u, v, cardSeed, 0, 1);
        if (!id) return null;
        let col, tag;
        if (id === 2) { col = mix3(FIELD_REED_COLORS.plume, FIELD_REED_COLORS.plumeTip, smoothstep(0.75, 0.98, v)); tag = 3; }
        else if (id === 3) { col = mix3(FIELD_REED_COLORS.strawBase, FIELD_REED_COLORS.strawTip, smoothstep(0.05, 0.85, v)); tag = 4; }
        else { col = mix3(FIELD_REED_COLORS.greenBase, FIELD_REED_COLORS.greenTip, smoothstep(0.05, 0.85, v)); tag = 2; }
        return { c: [col[0] * lit, col[1] * lit, col[2] * lit], tag };
      },
    });
  }
  return tris;
}

function buildShrubTris(seed = 0.41) {
  const kit = fieldShrubKit();
  const w = FIELD_CARD_WIDTHS[6], h = FIELD_HEIGHTS[6];
  const tris = [];
  for (let i = 0; i < kit.positions.length; i += 9) {
    const vi0 = i / 3;
    const ui = vi0 * 2;
    const partId = kit.parts[vi0];
    const pts = [], uvs = [], nSum = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      pts.push([kit.positions[i + k * 3] * w, kit.positions[i + k * 3 + 1] * h, kit.positions[i + k * 3 + 2] * w]);
      uvs.push([kit.uvs[ui + k * 2], kit.uvs[ui + k * 2 + 1]]);
      nSum[0] += kit.normals[i + k * 3]; nSum[1] += kit.normals[i + k * 3 + 1]; nSum[2] += kit.normals[i + k * 3 + 2];
    }
    const cardSeed = fract(seed + Math.floor(i / 18) * 0.19);
    const n = norm3(nSum);
    tris.push({
      p: pts, uv: uvs, n, doubleSide: true,
      shade(u, v, _w0, _w1, _w2, lit) {
        const id = shrubCardPattern(u, v, cardSeed, partId, 0);
        if (!id) return null;
        let col, tag;
        if (id === 1) { col = FIELD_SHRUB_COLORS.twig; tag = 1; }
        else if (id === 2) {
          col = mix3(FIELD_SHRUB_COLORS.leafDark, mix3(FIELD_SHRUB_COLORS.leafMid, FIELD_SHRUB_COLORS.leafSun, smoothstep(0.45, 0.95, v)), smoothstep(0.08, 0.72, v));
          tag = 2;
        } else if (id === 3) {
          const bVar = 0.90 + 0.16 * fract(Math.sin((Math.floor(u * 6) + Math.floor(v * 6) * 11 + cardSeed * 43) * 91.3458) * 47453.5453);
          col = FIELD_SHRUB_COLORS.blossom.map(c => c * bVar);
          tag = 3;
        } else {
          col = FIELD_SHRUB_COLORS.heart;
          tag = 3;
        }
        return { c: [col[0] * lit, col[1] * lit, col[2] * lit], tag };
      },
    });
  }
  return tris;
}

export async function writePlantsPreviews(directory) {
  await fs.mkdir(directory, { recursive: true });
  const files = [];
  const report = {};
  const save = async (name, svg, meta) => {
    const out = path.join(directory, name);
    await fs.writeFile(out, svg);
    files.push(out);
    report[name] = meta;
  };

  const sampleClump = { id: 7, x: 0, z: 0, y: 0, yaw: 0.4, height: 12, radius: 1.5, variant: 1, tint: 0.05, phase: 0.2, lean: 0.02, rank: 0.3 };

  // 1. Bamboo near clump (side large + oblique).
  const nearTris = buildBambooNearTris([sampleClump]);
  const nearSide = renderScene(nearTris, { view: 'side', width: 680, height: 760, humanAt: [3.2, 0], label: 'bamboo near (h=12m, r=1.5m), side', rulerStep: 2 });
  const nearObl = renderScene(nearTris, { view: 'oblique', width: 680, height: 760, humanAt: [3.2, 0], label: 'bamboo near, oblique', rulerStep: 2 });
  await save('bamboo-near.svg', sheet(2, 680, 760, [nearSide.panel, nearObl.panel], { side: nearSide.metrics, oblique: nearObl.metrics }), { side: nearSide.metrics, oblique: nearObl.metrics });

  // 2. Bamboo mid clump (side large + oblique).
  const midTris = buildBambooMidTris(sampleClump);
  const midSide = renderScene(midTris, { view: 'side', width: 680, height: 760, humanAt: [3.2, 0], label: 'bamboo mid (7 crossed cards = 14 tris), side', rulerStep: 2 });
  const midObl = renderScene(midTris, { view: 'oblique', width: 680, height: 760, humanAt: [3.2, 0], label: 'bamboo mid, oblique', rulerStep: 2 });
  await save('bamboo-mid.svg', sheet(2, 680, 760, [midSide.panel, midObl.panel], { side: midSide.metrics, oblique: midObl.metrics }), { side: midSide.metrics, oblique: midObl.metrics });

  // 3. Bamboo far 24 m cell (all clumps inside one 24 m cell [0..24] x [0..24], side large + oblique).
  const groveClumps = [
    { ...sampleClump, id: 1, x: 4, z: 5, height: 11, radius: 1.5 },
    { ...sampleClump, id: 2, x: 10, z: 14, height: 14, radius: 1.8 },
    { ...sampleClump, id: 3, x: 18, z: 7, height: 13, radius: 1.6 },
    { ...sampleClump, id: 4, x: 20, z: 19, height: 10.5, radius: 1.4 },
    { ...sampleClump, id: 5, x: 7, z: 20, height: 12.5, radius: 1.6 },
    { ...sampleClump, id: 6, x: 14, z: 12, height: 13.5, radius: 1.7 },
  ];
  const farCell = buildBambooFarCells(groveClumps)[0];
  const farTris = buildBambooFarTris(farCell);
  const farSide = renderScene(farTris, { view: 'side', width: 680, height: 640, humanAt: [farCell.radius + 2.5, 0], label: `bamboo far 24m cell (${farCell.count} clumps merged, 30 tris), side`, rulerStep: 4 });
  const farObl = renderScene(farTris, { view: 'oblique', width: 680, height: 640, humanAt: [farCell.radius + 2.5, 0], label: 'bamboo far 24m cell, oblique', rulerStep: 4 });
  await save('bamboo-far.svg', sheet(2, 680, 640, [farSide.panel, farObl.panel], { side: farSide.metrics, oblique: farObl.metrics }), { side: farSide.metrics, oblique: farObl.metrics });

  // 4. Row of five bamboo clumps (near level, wide side view).
  const rowClumps = [
    { id: 11, x: -9.5, z: 0.4, y: 0, yaw: 0.3, height: 9.5, radius: 1.15, variant: 0, tint: -0.25, phase: 0.1, lean: 0, rank: 0.1 },
    { id: 12, x: -4.8, z: -0.5, y: 0, yaw: 1.2, height: 13.8, radius: 1.65, variant: 1, tint: 0.15, phase: 0.3, lean: 0.02, rank: 0.2 },
    { id: 13, x: 0.0, z: 0.6, y: 0, yaw: 2.4, height: 11.4, radius: 1.4, variant: 2, tint: -0.05, phase: 0.5, lean: 0, rank: 0.4 },
    { id: 14, x: 5.0, z: -0.4, y: 0, yaw: 3.9, height: 15.2, radius: 1.9, variant: 0, tint: 0.22, phase: 0.7, lean: 0.01, rank: 0.6 },
    { id: 15, x: 9.8, z: 0.3, y: 0, yaw: 5.1, height: 10.6, radius: 1.3, variant: 1, tint: -0.15, phase: 0.9, lean: 0, rank: 0.8 },
  ];
  const rowTris = buildBambooNearTris(rowClumps);
  const rowSide = renderScene(rowTris, { view: 'side', width: 1360, height: 760, humanAt: [-13.2, 0.5], label: 'bamboo row of five clumps (near level, heights 9.5..15.2m), side', rulerStep: 2 });
  await save('bamboo-row.svg', sheet(1, 1360, 760, [rowSide.panel], { side: rowSide.metrics }), { side: rowSide.metrics });

  // 5. Reed cluster (yoshi, 2.2 m tall).
  const reedTris = buildReedTris(0.37);
  const reedSide = renderScene(reedTris, { view: 'side', width: 620, height: 700, humanAt: [1.05, 0], label: 'reeds (yoshi, h=2.2m, 3 crossed cards = 6 tris), side', rulerStep: 0.5 });
  const reedObl = renderScene(reedTris, { view: 'oblique', width: 620, height: 700, humanAt: [1.05, 0], label: 'reeds (yoshi), oblique', rulerStep: 0.5 });
  await save('reed.svg', sheet(2, 620, 700, [reedSide.panel, reedObl.panel], { side: reedSide.metrics, oblique: reedObl.metrics }), { side: reedSide.metrics, oblique: reedObl.metrics });

  // 6. White-flowering shrub (utsugi, 1.4 m tall x 1.45 m wide).
  const shrubTris = buildShrubTris(0.41);
  const shrubSide = renderScene(shrubTris, { view: 'side', width: 560, height: 600, humanAt: [1.2, 0], label: 'shrub (utsugi, h=1.4m, 32 tris), side', rulerStep: 0.5 });
  const shrubObl = renderScene(shrubTris, { view: 'oblique', width: 560, height: 600, humanAt: [1.2, 0], label: 'shrub (utsugi), oblique', rulerStep: 0.5 });
  const shrubHigh = renderScene(shrubTris, { view: 'high', width: 560, height: 600, humanAt: [1.2, 0], label: 'shrub (utsugi), elevated 3/4', rulerStep: 0.5 });
  await save('shrub.svg', sheet(3, 560, 600, [shrubSide.panel, shrubObl.panel, shrubHigh.panel], { side: shrubSide.metrics, oblique: shrubObl.metrics, high: shrubHigh.metrics }), { side: shrubSide.metrics, oblique: shrubObl.metrics, high: shrubHigh.metrics });

  return { files, metrics: report };
}
