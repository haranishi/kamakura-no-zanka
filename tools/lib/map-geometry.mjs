// Pure geometry, coordinate transforms, deterministic noise and polyline helpers for map blueprints.
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  if (a === b) return v < a ? 0 : 1;
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function hash2(x, y, salt = 0, seed = 0) {
  let n = Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(y | 0, 0x85ebca77) ^ Math.imul(salt | 0, 0x27d4eb2d) ^ (seed | 0);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function createRng(seed) {
  let s = (seed | 0) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function valueNoise(x, y, seed = 0, salt = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const ux = smoothstep(0, 1, x - ix), uy = smoothstep(0, 1, y - iy);
  const a = hash2(ix, iy, salt, seed), b = hash2(ix + 1, iy, salt, seed);
  const c = hash2(ix, iy + 1, salt, seed), d = hash2(ix + 1, iy + 1, salt, seed);
  return mix(mix(a, b, ux), mix(c, d, ux), uy) * 2 - 1;
}

export function fbm(x, y, octaves = 2, seed = 0, salt = 0) {
  let sum = 0, norm = 0, amp = 1, freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, y * freq, seed, salt + o * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

export function createCoords(grid) {
  const { west, east, south, north, cell } = grid;
  const width = Math.round((east - west) / cell);
  const height = Math.round((north - south) / cell);
  const offsetX = (west + east) / 2;
  const offsetY = (south + north) / 2;
  const cellX = i => west + (i + 0.5) * cell;
  const cellY = j => north - (j + 0.5) * cell;
  const toGameEast = x => x - offsetX;
  const toGameNorth = y => y - offsetY;
  const toGameZ = y => offsetY - y;
  const fromGame = (gx, gn) => [gx + offsetX, gn + offsetY];
  const sampleGrid = (arr, x, y) => {
    const fx = clamp((x - west) / cell - 0.5, 0, width - 1);
    const fy = clamp((north - y) / cell - 0.5, 0, height - 1);
    const i = Math.floor(fx), j = Math.floor(fy);
    const ii = Math.min(i + 1, width - 1), jj = Math.min(j + 1, height - 1);
    const u = fx - i, v = fy - j;
    return mix(mix(arr[j * width + i], arr[j * width + ii], u), mix(arr[jj * width + i], arr[jj * width + ii], u), v);
  };
  return { west, east, south, north, cell, width, height, offsetX, offsetY, cellX, cellY, toGameEast, toGameNorth, toGameZ, fromGame, sampleGrid };
}

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[i][0], ay = poly[i][1], bx = poly[j][0], by = poly[j][1];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

export function distPointToSegment(x, y, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / len2, 0, 1) : 0;
  const px = ax + dx * t, py = ay + dy * t;
  return { dist: Math.hypot(x - px, y - py), t, px, py };
}

export function polyBounds(poly) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY };
}

export function polySignedDistance(x, y, poly) {
  let minDist2 = Infinity;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[i][0], ay = poly[i][1], bx = poly[j][0], by = poly[j][1];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / len2, 0, 1) : 0;
    const ex = x - (ax + dx * t), ey = y - (ay + dy * t);
    const d2 = ex * ex + ey * ey;
    if (d2 < minDist2) minDist2 = d2;
  }
  return (inside ? -1 : 1) * Math.sqrt(minDist2);
}

export function rectSignedDistance(x, y, rect) {
  const [w, e, s, n] = rect;
  const dx = Math.max(w - x, 0, x - e);
  const dy = Math.max(s - y, 0, y - n);
  if (dx > 0 || dy > 0) return Math.hypot(dx, dy);
  return -Math.min(x - w, e - x, y - s, n - y);
}

export function circleSignedDistance(x, y, circle) {
  return Math.hypot(x - circle[0], y - circle[1]) - circle[2];
}

export function prepareShape(spec) {
  if (spec.poly) {
    const b = polyBounds(spec.poly);
    return { kind: 'poly', poly: spec.poly, ...b };
  }
  if (spec.rect) {
    const [w, e, s, n] = spec.rect;
    return { kind: 'rect', rect: spec.rect, minX: w, maxX: e, minY: s, maxY: n };
  }
  if (spec.circle) {
    const [cx, cy, r] = spec.circle;
    return { kind: 'circle', circle: spec.circle, minX: cx - r, maxX: cx + r, minY: cy - r, maxY: cy + r };
  }
  throw new Error('Invalid shape specification');
}

export function shapeSignedDistance(x, y, shape) {
  if (shape.kind === 'poly') return polySignedDistance(x, y, shape.poly);
  if (shape.kind === 'rect') return rectSignedDistance(x, y, shape.rect);
  return circleSignedDistance(x, y, shape.circle);
}

export function shapeContains(x, y, shape) {
  if (x < shape.minX || x > shape.maxX || y < shape.minY || y > shape.maxY) return false;
  if (shape.kind === 'rect') return true;
  if (shape.kind === 'circle') {
    const dx = x - shape.circle[0], dy = y - shape.circle[1];
    return dx * dx + dy * dy <= shape.circle[2] * shape.circle[2];
  }
  return pointInPoly(x, y, shape.poly);
}

export function segmentIntersect2D(a, b, c, d) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const ex = d[0] - c[0], ey = d[1] - c[1];
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-10) return null;
  const cx = c[0] - a[0], cy = c[1] - a[1];
  const t = (cx * ey - cy * ex) / den;
  const u = (cx * dy - cy * dx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, x: a[0] + dx * t, y: a[1] + dy * t };
}

// Smooth Catmull-Rom resampling with chord-length clamping to avoid cusps and sharp hairpins.
export function smoothResamplePolyline(xy, step) {
  return smoothResamplePolylineKnots(xy, step).points;
}

// Same resampling, plus the fraction of the curve length at which each authored point lies
// (knots[i] for xy[i]), so per-point attributes such as river widths can follow the curve.
export function smoothResamplePolylineKnots(xy, step) {
  if (xy.length < 2) throw new Error('Polyline requires at least 2 points');
  const pts = [xy[0].slice()];
  const keptOf = [0];
  for (let i = 1; i < xy.length; i++) {
    if (Math.hypot(xy[i][0] - pts.at(-1)[0], xy[i][1] - pts.at(-1)[1]) > 1e-6) pts.push(xy[i].slice());
    keptOf.push(pts.length - 1);
  }
  if (pts.length < 2) throw new Error('Polyline has zero length');
  const knotS = new Float64Array(pts.length);
  const fine = [];
  if (pts.length === 2) {
    const len = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
    const n = Math.max(1, Math.round(len / step));
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      out.push({ x: mix(pts[0][0], pts[1][0], t), y: mix(pts[0][1], pts[1][1], t), s: len * t });
    }
    return { points: out, knots: keptOf.map(k => (k === 0 ? 0 : 1)) };
  }
  const tangents = pts.map((p, i) => {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    const tx = next[0] - prev[0], ty = next[1] - prev[1], l = Math.hypot(tx, ty);
    return l > 1e-9 ? [tx / l, ty / l] : [1, 0];
  });
  let totalS = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i], p1 = pts[i + 1];
    const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const mScale = segLen * 0.85;
    const m0x = tangents[i][0] * mScale, m0y = tangents[i][1] * mScale;
    const m1x = tangents[i + 1][0] * mScale, m1y = tangents[i + 1][1] * mScale;
    const sub = Math.max(4, Math.ceil(segLen / Math.min(0.5, step / 4)));
    for (let k = i === 0 ? 0 : 1; k <= sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      const x = h00 * p0[0] + h10 * m0x + h01 * p1[0] + h11 * m1x;
      const y = h00 * p0[1] + h10 * m0y + h01 * p1[1] + h11 * m1y;
      if (fine.length) totalS += Math.hypot(x - fine.at(-1).x, y - fine.at(-1).y);
      fine.push({ x, y, s: totalS });
    }
    knotS[i + 1] = totalS;
  }
  const count = Math.max(1, Math.round(totalS / step));
  const actualStep = totalS / count;
  const out = [{ x: fine[0].x, y: fine[0].y, s: 0 }];
  let cursor = 1;
  for (let k = 1; k < count; k++) {
    const target = k * actualStep;
    while (cursor < fine.length - 1 && fine[cursor].s < target) cursor++;
    const a = fine[cursor - 1], b = fine[cursor];
    const t = b.s > a.s ? (target - a.s) / (b.s - a.s) : 0;
    const x = mix(a.x, b.x, t), y = mix(a.y, b.y, t);
    const ds = Math.hypot(x - out.at(-1).x, y - out.at(-1).y);
    if (ds > 1e-4) out.push({ x, y, s: out.at(-1).s + ds });
  }
  const last = fine.at(-1);
  const endDist = Math.hypot(last.x - out.at(-1).x, last.y - out.at(-1).y);
  if (endDist > 1e-4) out.push({ x: last.x, y: last.y, s: out.at(-1).s + endDist });
  else { out[out.length - 1].x = last.x; out[out.length - 1].y = last.y; }
  return { points: out, knots: keptOf.map(k => (totalS > 0 ? knotS[k] / totalS : 0)) };
}

// Locale-independent ordering by UTF-16 code units (localeCompare depends on the host ICU data).
export const compareCodeUnits = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function insideGrid(x, y, grid) {
  return x >= grid.west && x <= grid.east && y >= grid.south && y <= grid.north;
}

// House footprint frame from a game house box (x east, z south, rotY): local (u, v) <-> design (x north-up).
// Mirrors kamakura-houses.js:houseIntersects so the generator and the game agree on which ground a house covers.
export function houseFootprint(box, coords) {
  const co = Math.cos(box.rotY), si = Math.sin(box.rotY);
  const hw = box.w / 2, hd = box.d / 2;
  return {
    hw, hd,
    toDesign(u, v) {
      const gx = box.x + co * u + si * v, gz = box.z - si * u + co * v;
      return [gx + coords.offsetX, coords.offsetY - gz];
    },
    toLocal(x, y) {
      const dx = x - coords.offsetX - box.x, dz = coords.offsetY - y - box.z;
      return [dx * co - dz * si, dx * si + dz * co];
    },
    // Signed distance (metres) from the footprint rectangle grown by `grow`.
    signedDistance(x, y, grow = 0) {
      const [u, v] = this.toLocal(x, y);
      return rectSignedDistance(u, v, [-hw - grow, hw + grow, -hd - grow, hd + grow]);
    },
    // Design-frame bounds of the footprint grown by `grow`.
    bounds(grow = 0) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const [x, y] = this.toDesign(u * (hw + grow), v * (hd + grow));
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      return { minX, maxX, minY, maxY };
    },
  };
}

export function buildSpatialSegmentIndex(segments, pad = 0, cellSize = 32) {
  const buckets = new Map();
  for (let id = 0; id < segments.length; id++) {
    const s = segments[id];
    const r = (s.pad ?? pad);
    const i0 = Math.floor((Math.min(s.ax, s.bx) - r) / cellSize);
    const i1 = Math.floor((Math.max(s.ax, s.bx) + r) / cellSize);
    const j0 = Math.floor((Math.min(s.ay, s.by) - r) / cellSize);
    const j1 = Math.floor((Math.max(s.ay, s.by) + r) / cellSize);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = `${i},${j}`;
      let list = buckets.get(k);
      if (!list) buckets.set(k, list = []);
      list.push(s);
    }
  }
  return {
    cellSize,
    at(x, y) {
      return buckets.get(`${Math.floor(x / cellSize)},${Math.floor(y / cellSize)}`) || [];
    },
  };
}
