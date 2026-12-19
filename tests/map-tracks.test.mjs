// Hillside tracks cut through the forest after placement (W2c-46, WW31.2): tools/lib/map-tracks.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapWorld } from '../tools/make-map-world.mjs';
import { validateBlueprint } from '../tools/lib/map-validate.mjs';
import { createCoords, distPointToSegment } from '../tools/lib/map-geometry.mjs';
import { prepareTracks, cutTracks, BAMBOO_MIN_HEIGHT } from '../tools/lib/map-tracks.mjs';

const SOIL = 4, FOREST = 3, BAMBOO = 5;

// A slope rising north (1 m + 0.2 m per metre) under a forest, seen from a camera 19 m over its foot. A bamboo grove and
// the forest stand between the camera and the track, so both are in the way of the sight lines.
function slope() {
  return {
    id: 'track_fixture',
    seed: 11,
    grid: { west: -40, east: 260, south: -40, north: 300, cell: 2, minHeight: -10, maxHeight: 120, walk: [-30, 250, -30, 290] },
    terrain: [{ op: 'plane', height: 1, at: [0, 0], tilt: [0, 0.2] }],
    forest: {
      regions: [{ where: [[-30, 20], [250, 20], [250, 290], [-30, 290]], density: 250, mix: { cedar: 0.5, pine: 0.3, deciduous: 0.2 }, height: [14, 22] }],
    },
    bamboo: [{ where: [[30, 60], [60, 60], [60, 90], [30, 90]], density: 300, height: [8, 12] }],
    trees: [{ species: 'maple', x: -20, y: 250, height: 12, crown: 4 }],
    spawn: { x: 0, y: 5, yaw: 0 },
    meta: { overlook: { east: 0, north: 0, height: 20, bearing: 20, pitch: 10, fov: 44 } },
  };
}
const TRACK = {
  id: 'zig',
  xy: [[60, 120], [70, 180], [100, 165], [110, 230]],
  width: [4, 8, 4],
  clear: 1,
  view: { margin: 0.5, floor: 2 },
  shade: { radius: 6, dim: 0.6 },
  fill: { spacing: 3, radius: 6, height: [3, 8], gap: 2 },
};
const withTrack = (bp, track = TRACK) => ({ ...bp, tracks: [structuredClone(track)] });

const rowsOf = files => {
  const f = new Float32Array(Uint8Array.from(files.get('veg_f32.bin')).buffer);
  return Array.from({ length: f.length / 16 }, (_, i) => Array.from(f.subarray(i * 16, i * 16 + 16)));
};
const gridOf = (files, name) => Uint8Array.from(files.get(name));
const legsOf = track => {
  const widths = Array.isArray(track.width) ? track.width : track.xy.slice(1).map(() => track.width);
  return track.xy.slice(1).map((b, i) => ({ a: track.xy[i], b, half: widths[i] / 2 }));
};
const edgeDist = (legs, x, y) => Math.min(...legs.map(L => distPointToSegment(x, y, L.a[0], L.a[1], L.b[0], L.b[1]).dist - L.half));
// Design-frame position of a row (rows hold the game frame: east from the grid centre, z south).
const posOf = (coords, row) => coords.fromGame(row[0], -row[1]);

// Independent visibility check: march every sight line from the eye to points on the track (each metre, at the middle
// and 0.8 m inside each edge) and look for a crown (a cylinder of the row's crown radius up to its height) around it.
// Only trees standing in front of the point count: a crown beside the road behind the point leans over it, not across
// the line to it, and the corridor test keeps those trunks off the road.
function hiddenShare(bp, rows, track) {
  const coords = createCoords(bp.grid), o = bp.meta.overlook, eye = [o.east, o.north, o.height];
  const bins = new Map(), size = 8;
  for (const row of rows) {
    const [x, y] = posOf(coords, row);
    const key = `${Math.floor(x / size)},${Math.floor(y / size)}`;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push({ x, y, r: row[5], top: row[2] + row[4] });
  }
  const groundAt = (x, y) => bp.__ground(x, y);
  let hidden = 0, total = 0;
  for (const L of legsOf(track)) {
    const len = Math.hypot(L.b[0] - L.a[0], L.b[1] - L.a[1]), nx = -(L.b[1] - L.a[1]) / len, ny = (L.b[0] - L.a[0]) / len;
    for (let s = 0; s <= Math.ceil(len); s++) {
      for (const off of [-(L.half - 0.8), 0, L.half - 0.8]) {
        const t0 = s / Math.ceil(len), px = L.a[0] + (L.b[0] - L.a[0]) * t0 + nx * off, py = L.a[1] + (L.b[1] - L.a[1]) * t0 + ny * off;
        const pz = groundAt(px, py) + 0.3, dist = Math.hypot(px - eye[0], py - eye[1]);
        let blocked = false;
        for (let d = 0.02 * dist; d < 0.999 * dist && !blocked; d += 0.5) {
          const t = d / dist, x = eye[0] + (px - eye[0]) * t, y = eye[1] + (py - eye[1]) * t, z = eye[2] + (pz - eye[2]) * t;
          const bx = Math.floor(x / size), by = Math.floor(y / size);
          for (let j = by - 1; j <= by + 1 && !blocked; j++) {
            for (let i = bx - 1; i <= bx + 1 && !blocked; i++) {
              for (const c of bins.get(`${i},${j}`) || []) {
                if ((x - c.x) ** 2 + (y - c.y) ** 2 > c.r * c.r || z >= c.top - 0.05) continue;
                if (((c.x - eye[0]) * (px - eye[0]) + (c.y - eye[1]) * (py - eye[1])) / (dist * dist) >= 0.999) continue;
                blocked = true;
                break;
              }
            }
          }
        }
        total++;
        if (blocked) hidden++;
      }
    }
  }
  return hidden / total;
}
const groundFn = (bp, files) => {
  const coords = createCoords(bp.grid), meta = JSON.parse(files.get('meta.json'));
  const raw = new Uint16Array(Uint8Array.from(files.get('height_u16.bin')).buffer), hm = meta.height;
  const heights = Float32Array.from(raw, v => hm.min_m + v / 65535 * (hm.max_m - hm.min_m));
  return (x, y) => coords.sampleGrid(heights, x, y);
};

const plain = await mapWorld(slope());
const cut = await mapWorld(withTrack(slope()));

test('tracks: absent and empty give the same bytes; a track changes only the trees, ground and classes', async () => {
  const empty = await mapWorld({ ...slope(), tracks: [] });
  for (const [name, bytes] of plain.files) assert(bytes.equals(empty.files.get(name)), `${name} differs with tracks: []`);
  for (const [name, bytes] of plain.files) {
    const changes = !bytes.equals(cut.files.get(name));
    assert.equal(changes, ['veg_f32.bin', 'veg.json', 'meta.json', 'ground_rgb.bin', 'surface_class_u8.bin'].includes(name), name);
  }
  const again = await mapWorld(withTrack(slope()));
  for (const [name, bytes] of cut.files) assert(bytes.equals(again.files.get(name)), `${name} differs between two builds`);
});

test('tracks: only trees on the track or across its sight lines change; every other row keeps its bytes and order', () => {
  const bp = slope(), coords = createCoords(bp.grid), legs = legsOf(TRACK);
  const a = rowsOf(plain.files), b = rowsOf(cut.files);
  const key = r => r.join(',');
  const inB = new Map(b.map((r, i) => [key(r), i]));
  const kept = a.map(r => inB.get(key(r))).filter(i => i !== undefined);
  for (let i = 1; i < kept.length; i++) assert(kept[i] > kept[i - 1], 'kept rows changed order');
  bp.__ground = groundFn(bp, plain.files);
  const o = bp.meta.overlook;
  // A removed or lowered row stood in the corridor, or its crown rose above the line from the eye to some track point.
  const crossesView = row => {
    const [x, y] = posOf(coords, row);
    for (const L of legs) {
      for (let s = 0; s <= 1.0001; s += 0.01) {
        for (const off of [-(L.half - 0.8), 0, L.half - 0.8]) {
          const len = Math.hypot(L.b[0] - L.a[0], L.b[1] - L.a[1]);
          const px = L.a[0] + (L.b[0] - L.a[0]) * s - (L.b[1] - L.a[1]) / len * off, py = L.a[1] + (L.b[1] - L.a[1]) * s + (L.b[0] - L.a[0]) / len * off;
          const vx = px - o.east, vy = py - o.north, t = ((x - o.east) * vx + (y - o.north) * vy) / (vx * vx + vy * vy);
          if (t <= 0.02 || t >= 0.999) continue;
          if (Math.hypot(x - o.east - vx * t, y - o.north - vy * t) > row[5] + 0.3 + 0.6) continue;
          if (o.height + (bp.__ground(px, py) + 0.3 - o.height) * t - row[2] < row[4] + 0.6) return true;
        }
      }
    }
    return false;
  };
  const inA = new Map(a.map((r, i) => [key(r), i]));
  const gone = a.filter(r => !inB.has(key(r)));
  const fresh = b.filter(r => !inA.has(key(r)));
  assert(gone.length > 40 && fresh.length > 40, `too few changes: ${gone.length} gone, ${fresh.length} new`);
  for (const r of gone) {
    const [x, y] = posOf(coords, r);
    assert(edgeDist(legs, x, y) <= TRACK.clear + 1e-3 || crossesView(r), `row at (${x.toFixed(1)}, ${y.toFixed(1)}) changed but was out of the way`);
  }
  const goneAt = new Map(gone.map(r => [`${r[0]},${r[1]}`, r]));
  let lowered = 0, planted = 0;
  for (const r of fresh) {
    const was = goneAt.get(`${r[0]},${r[1]}`);
    if (was) {
      lowered++;
      assert(r[4] < was[4] && r[2] === was[2] && r[6] === was[6], 'a lowered tree must keep its spot, ground and species');
      continue;
    }
    planted++;
    const [x, y] = posOf(coords, r);
    assert(r[4] <= TRACK.fill.height[1] + 1e-4 && r[4] >= TRACK.view.floor - 1e-4, `planted tree ${r[4]} m tall`);
    assert(edgeDist(legs, x, y) > TRACK.fill.gap, 'planted tree on the track');
    assert(gone.some(g => Math.hypot(x - posOf(coords, g)[0], y - posOf(coords, g)[1]) <= TRACK.fill.radius + 1e-6), 'planted tree away from every opened spot');
  }
  const stats = cut.report.trees.tracks[0];
  assert.deepEqual(stats, { id: 'zig', felled: gone.length - lowered, lowered, planted });
  assert.equal(cut.report.trees.total, b.length);
  assert.equal(JSON.parse(cut.files.get('veg.json')).count, b.length);
});

test('tracks: the overlook sees the whole track, which it could not before', () => {
  const bp = slope();
  bp.__ground = groundFn(bp, plain.files);
  const before = hiddenShare(bp, rowsOf(plain.files), TRACK), after = hiddenShare(bp, rowsOf(cut.files), TRACK);
  assert(before > 0.5, `control: only ${(before * 100).toFixed(0)} % of the track was hidden without the cut`);
  assert.equal(after, 0, `${(after * 100).toFixed(1)} % of the track is still hidden`);
});

test('tracks: the corridor is clear, the track is bare soil in the road colour, the opened floor is shaded', () => {
  const bp = slope(), coords = createCoords(bp.grid), legs = legsOf(TRACK);
  for (const r of rowsOf(cut.files)) {
    const [x, y] = posOf(coords, r);
    assert(edgeDist(legs, x, y) > TRACK.clear, `tree at (${x.toFixed(1)}, ${y.toFixed(1)}) in the corridor`);
  }
  const sA = gridOf(plain.files, 'surface_class_u8.bin'), sB = gridOf(cut.files, 'surface_class_u8.bin');
  const cA = gridOf(plain.files, 'ground_rgb.bin'), cB = gridOf(cut.files, 'ground_rgb.bin');
  let onTrack = 0, shadedA = 0, shadedB = 0;
  const after = new Set(rowsOf(cut.files).map(r => r.join()));
  const opened = rowsOf(plain.files).filter(r => !after.has(r.join())).map(r => posOf(coords, r));
  for (let j = 0; j < coords.height; j++) {
    for (let i = 0; i < coords.width; i++) {
      const k = j * coords.width + i, x = coords.cellX(i), y = coords.cellY(j), e = edgeDist(legs, x, y);
      if (e <= -1) {
        onTrack++;
        assert.equal(sB[k], SOIL, `cell (${x}, ${y}) on the track is not soil`);
        const [r, g, b] = cB.subarray(k * 3, k * 3 + 3);
        assert(r > 140 && r > g && g > b, `cell (${x}, ${y}) on the track is not road-coloured: ${[r, g, b]}`);
      } else if (e > 3) {
        assert.equal(sB[k], sA[k], 'a class changed off the track');
        if (sB[k] === FOREST && opened.some(([ox, oy]) => Math.hypot(x - ox, y - oy) < 3)) {
          shadedA += cA[k * 3 + 1]; shadedB += cB[k * 3 + 1];
        }
      }
    }
  }
  assert(onTrack > 100, 'too few track cells');
  assert(shadedB < 0.7 * shadedA, `opened floor ${(shadedB / shadedA).toFixed(2)} of its old brightness`);
});

test('tracks: bamboo never stands under 4 m, authored trees are never touched, and one on a track fails the build', async () => {
  const a = rowsOf(plain.files), b = rowsOf(cut.files);
  const bambooA = a.filter(r => r[6] === BAMBOO), bambooB = b.filter(r => r[6] === BAMBOO);
  assert(bambooB.length > 0 && bambooB.every(r => r[4] >= 4), 'a bamboo clump under 4 m');
  const changed = bambooA.filter(r => !bambooB.some(q => q.join() === r.join())).length;
  assert(changed > 0, 'control: the grove in front of the track was not in the way');
  assert.deepEqual(b[0], a[0], 'the authored tree changed');
  const bp = withTrack(slope());
  bp.trees.push({ species: 'cedar', x: 65, y: 150, height: 20, crown: 4 });
  await assert.rejects(() => mapWorld(bp), /trees\[1\].*track "zig"/);
});

test('tracks: a crown across the sight line is lowered under it, a bamboo clump that would end under 4 m is felled', () => {
  // Flat ground 1 m high, the eye 6 m over (50, 0), a 10 m track running away from it at y 80-90. The line to the track's
  // near end passes 3.65 m over the ground at y 40, so a tree there may stand 3.65 - 1 - 0.5 = 2.15 m tall.
  const coords = createCoords({ west: 0, east: 100, south: 0, north: 100, cell: 2 });
  const heights = new Float32Array(coords.width * coords.height).fill(1);
  const row = (x, y, h, crown, sp) => [coords.toGameEast(x), coords.toGameZ(y), 1, 0, h, crown, sp, 0, 0, 0, 0.5, 0, 0.5, 0, 0, 0];
  const rows = [row(90, 10, 15, 4, 6), row(50, 40, 18, 2, 2), row(48.5, 40, 9, 1.2, 5), row(10, 40, 18, 2, 2), row(50, 85, 18, 2, 1)];
  const before = structuredClone(rows);
  const tracks = prepareTracks({ tracks: [{ id: 't', xy: [[50, 80], [50, 90]], width: 4, view: {} }] });
  const out = cutTracks(tracks, { coords, heights, vegRows: rows, authoredCount: 1, eye: { x: 50, y: 0, z: 6 }, canGrow: () => true, makeRow: row, seed: 1 });
  assert.deepEqual(out.stats, [{ id: 't', felled: 2, lowered: 1, planted: 0 }]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], before[0], 'authored row changed');
  assert(Math.abs(rows[1][4] - 2.15) < 0.02, `crossing cedar ${rows[1][4].toFixed(2)} m, not 2.15 m`);
  assert.equal(rows[1][5], 1, 'its crown shrinks with it, to no less than 1 m');
  assert(!rows.some(r => r[6] === 5), `the bamboo clump was left ${BAMBOO_MIN_HEIGHT} m or lower`);
  assert.deepEqual(rows[2], before[3], 'a tree off the sight lines changed');
  assert.deepEqual(out.opened[0].map(s => [s.x, s.y]), [[50, 85], [50, 40], [48.5, 40]]);
});

test('tracks: the validator names the bad key', () => {
  const bad = (mutate, pattern) => {
    const bp = withTrack(slope());
    mutate(bp);
    assert.throws(() => validateBlueprint(bp), pattern);
  };
  bad(bp => { bp.tracks[0].width = [4, 8]; }, /tracks\[0\]\.width/);
  bad(bp => { bp.tracks[0].width = 30; }, /tracks\[0\]\.width/);
  bad(bp => { bp.tracks[0].xy[1] = [70, 999]; }, /tracks\[0\]\.xy\[1\]/);
  bad(bp => { bp.tracks[0].clear = -1; }, /tracks\[0\]\.clear/);
  bad(bp => { bp.tracks[0].nope = 1; }, /tracks\[0\]\.nope/);
  bad(bp => { bp.tracks.push(structuredClone(TRACK)); }, /tracks\[1\]\.id.*duplicate/);
  bad(bp => { delete bp.meta.overlook.east; }, /tracks\[0\]\.view.*overlook/);
  bad(bp => { bp.tracks[0].fill.height = [5, 2]; }, /tracks\[0\]\.fill\.height/);
  bad(bp => { bp.tracks[0].shade.dim = 2; }, /tracks\[0\]\.shade\.dim/);
  bad(bp => { bp.tracks[0].view.floor = 11; }, /tracks\[0\]\.view\.floor/);
  bad(bp => { bp.tracks = {}; }, /tracks: expected array/);
});
