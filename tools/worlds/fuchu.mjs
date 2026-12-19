// Blueprint: Fuchu, a post town on the highway, on a warm early-summer afternoon.
// Design coordinates: x east, y north (metres), origin under the overlook camera.
//
// The lie of the land: a broad valley floor that falls gently to the north-east. The highway crosses it from the south
// and runs north-north-east through the town. A stone-lined brook runs beside it on its east side, with a lane and
// flooded paddies beyond. A fenced camp stands west of the highway in front of the overlook; behind the town, west of
// the highway, a wooded hill carries the shrine. A wooded mountain closes the west (a riders' road climbs it), a higher
// range closes the north, and in the north-east the valley opens onto more paddies and a hamlet below low far ridges.
const freeze = v => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
};

const ROAD = 30; // ground level of the highway under the overlook; the valley floor falls 1.6 m per 100 m to the north
const CAMERA = ROAD + 17; // the overlook stands 17 m above the foreground highway, as measured in the picture
const SHRINE = [-10, 171]; // centre of the shrine hill's top
const SHRINE_TOP = 37; // level of that top: about 9 m above the town at its foot

// The highway. Through the frame it runs on the measured line (-5, 27) .. (79, 196); beyond, it goes on up the valley.
// Round 4: a bend at (-6.2, 15) brings the road into the overlook's bottom edge nearer the middle (it entered at the
// lower-left corner), and beyond the town it bends east so that it leaves the picture towards the upper right (it
// turned back to the middle).
// W2c-35: the measured points stay; between them beyond the plank bridge the line swings 1 to 1.5 m off the straight,
// alternately west and east (it read as one ruled stroke).
const KAIDO = [
  [-20, -150], [-14, -60], [-9, 0], [-6.2, 15], [-5, 27], [-1, 36], [5, 43], [14, 60], [20.1, 73], [28, 85], [35.9, 99.2],
  [40.2, 114.8], [48, 129], [57, 151.9], [69.8, 173.2], [79, 196], [93.1, 233.6], [110, 270],
  [140, 360], [185, 470], [235, 580], [290, 690], [330, 790],
];

// Point and bearing (degrees clockwise from north) of a polyline at a given northing.
const at = (line, y) => {
  for (let i = 1; i < line.length; i++) {
    if (y <= line[i][1]) {
      const [a, b] = [line[i - 1], line[i]], t = (y - a[1]) / (b[1] - a[1]);
      return { x: a[0] + (b[0] - a[0]) * t, y, bearing: (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI };
    }
  }
  throw new Error(`northing ${y} outside the line`);
};
const r1 = v => Math.round(v * 10) / 10;

// A line `d` metres to the right of a polyline in its direction of travel (to the left when negative).
const beside = (xy, d) =>
  xy.map(([x, y], i) => {
    const [ax, ay] = xy[Math.max(0, i - 1)];
    const [bx, by] = xy[Math.min(xy.length - 1, i + 1)];
    const len = Math.hypot(bx - ax, by - ay);
    return [r1(x + ((by - ay) / len) * d), r1(y - ((bx - ax) / len) * d)];
  });

// Trodden earth along a road: the painted road alone is one or two cells wide and fades into the grass. Mud, not soil:
// grass grows on soil, and the highway read as a grassy strip from the overlook.
const trodden = (xy, half) => ({ class: 'mud', poly: [...beside(xy, half), ...beside(xy, -half).reverse()], feather: 1 });
// The same with ragged edges: the line cut every 5 m and each side's half-width swung by up to `swing` metres, the two
// sides out of step (W2c-35: the highway's earth read as two ruled edges).
const WOBBLE = [0.3, -0.5, 0.7, -0.2, 0.5, -0.7, 0.1, 0.6, -0.4, -0.1, 0.4];
const ragged = (xy, half, swing) => {
  const dense = [xy[0]];
  for (let i = 1; i < xy.length; i++) {
    const [ax, ay] = xy[i - 1], [bx, by] = xy[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 5));
    for (let k = 1; k <= n; k++) dense.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  const side = (d, phase) => dense.map((p, i) => beside(dense, d * (half + swing * WOBBLE[(i + phase) % WOBBLE.length]))[i]);
  return { class: 'mud', poly: [...side(1, 0), ...side(-1, 5).reverse()], feather: 1.2 };
};

// A block of flooded paddies, cut into plots by dikes every `stepX` metres east and `stepY` metres north.
const paddyBlock = (w, e, s, n, stepX, stepY) => ({
  class: 'paddy',
  level: 'auto',
  rect: [w, e, s, n],
  dikes: [
    ...Array.from({ length: Math.round((e - w) / stepX) - 1 }, (_, i) => [[w + (i + 1) * stepX, s], [w + (i + 1) * stepX, n]]),
    ...Array.from({ length: Math.round((n - s) / stepY) - 1 }, (_, i) => [[w, s + (i + 1) * stepY], [e, s + (i + 1) * stepY]]),
  ],
});

// W2c-35: the town is laid out again for the code-made house forms (houses.forms). Outer box of each kind used here,
// across its front x front to back (m), roofs, eaves and porch included, the larger variant where a kind has two
// (measured from tools/lib/map-house-forms.mjs with fuchu's roofs).
const BOX = {
  koya_d: [8.3, 7.2], koya_c: [9, 7.3], banya: [8.6, 5.8], machiya_b: [9, 12.2], machiya_c: [8, 11.5], kura: [6.5, 5.6],
  koya: [11.3, 8.2], koya_b: [14.1, 9.5], yashiki: [17.4, 13.2],
};
const KAIDO_WIDTH = 5.5, ROAD_HALF = KAIDO_WIDTH / 2;
const RAD = Math.PI / 180;
// Distance along the highway from its first point; the point and bearing at such a distance; the distance at a northing.
const KAIDO_S = KAIDO.map((p, i) => KAIDO.slice(1, i + 1).reduce((s, q, k) => s + Math.hypot(q[0] - KAIDO[k][0], q[1] - KAIDO[k][1]), 0));
const onKaido = s => {
  const i = Math.max(1, KAIDO_S.findIndex(v => v >= s)), [a, b] = [KAIDO[i - 1], KAIDO[i]];
  const t = (s - KAIDO_S[i - 1]) / (KAIDO_S[i] - KAIDO_S[i - 1]);
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, bearing: Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD };
};
const sAt = y => {
  const i = KAIDO.findIndex(q => y <= q[1]), p = at(KAIDO, y);
  return KAIDO_S[i - 1] + Math.hypot(p.x - KAIDO[i - 1][0], y - KAIDO[i - 1][1]);
};
// Trees mixed in kind and size (the critic read one round broadleaf repeated): never two alike side by side.
const TREE_MIX = [
  ['deciduous', 8, 6], ['cedar', 13, 4], ['pine', 10, 5], ['evergreen', 6, 4.5], ['deciduous', 11, 7], ['pine', 7, 4],
  ['cedar', 9, 3.5], ['evergreen', 12, 6], ['deciduous', 5.5, 4.5],
];
// A market stall (a cloth awning) on the highway's verge, facing the road. side +1 = east, -1 = west.
const stall = (y, side = 1) => {
  const p = at(KAIDO, y), b = (p.bearing * Math.PI) / 180, offset = (KAIDO_WIDTH / 2 + 2.6) * side;
  const yaw = Math.round(p.bearing + (side > 0 ? 270 : 90)) % 360;
  return { type: 'tent', style: 'awning', x: r1(p.x + Math.cos(b) * offset), y: r1(y - Math.sin(b) * offset), yaw, size: [4, 3] };
};
// A point `d` metres right of the highway's centre line (left when negative) at northing `y`.
const verge = (y, d) => {
  const p = at(KAIDO, y), b = (p.bearing * Math.PI) / 180;
  return { x: r1(p.x + Math.cos(b) * d), y: r1(y - Math.sin(b) * d) };
};
// The same beside any line that runs north, with the line's bearing there.
const alongside = (line, y, d) => {
  const p = at(line, y), b = (p.bearing * Math.PI) / 180;
  return { x: r1(p.x + Math.cos(b) * d), y: r1(y - Math.sin(b) * d), bearing: (Math.round(p.bearing) + 360) % 360 };
};

// The approach to the shrine: from the highway west to the torii, then the stone steps up the hill.
const SANDO = [[48.5, 131], [30, 141], [12, 148], [4, 150]];
const STEPS = [[4, 150], [-1.5, 157], [-4.5, 161.5]];

// The brook: it comes from the south under the overlook, runs beside the highway on its east side and turns away
// north-east down the valley to the east edge of the grid.
const BROOK = [
  [-3, -150], [-1, -60], [0, 0], [1, 24], [5, 33], [8, 38], [18, 53], [27, 62], [42, 77], [68, 102], [96, 140],
  [124, 190], [150, 250], [180, 330], [215, 420], [265, 540], [330, 630], [450, 690], [560, 720], [644, 730],
];
const EAST_LANE = [[9, -40], [8, 0], [8, 24], [10, 32], [17, 40], [27, 58], [36, 60], [46, 56]];
// The riders' road: round the camp's west side, along the foot of the west mountain (measured from (-40, 75) to
// (-68, 196)), then up the mountain's face to the north-west.
// Beyond (-150, 380) it goes on up the face at the same slant, so that a stretch of it shows in the upper left of the
// overlook above the shrine hill's grove (24.6: riders go up it).
const MOUNTAIN_ROAD = [
  [-9, 0], [-22, 12], [-36, 22], [-42, 45], [-40, 75], [-44, 94], [-55, 135], [-68, 196], [-78, 235], [-88, 275],
  [-102, 315], [-122, 350], [-150, 380], [-171, 425], [-192, 470],
];
// A band of `cls` ground `half` metres either side of a line.
const band = (cls, xy, half, feather = 1) => ({ class: cls, poly: [...beside(xy, half), ...beside(xy, -half).reverse()], feather });
// W2c-40: one course of bank stones `d` metres right of a stretch of the brook (left when negative), `perM` stones a metre in
// a strip 0.4 m wide. The stones were scattered over a 4.5 m band across the channel and read from the overlook as pebbles in
// a ditch; laid in courses along the banks they read as a stone-lined brook (24.4).
const course = (id, xy, d, perM, size) => {
  const line = beside(xy, d), length = line.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - line[i][0], q[1] - line[i][1]), 0);
  return { id, shape: 'line', xy_m: line, width: 0.4, count: Math.round(length * perM), size_m: size };
};

// Low bushes along the brook beyond the plank bridge, on both banks.
// W2c-35: on to (124, 190), with grass tufts between them (the brook read as a straight ditch); those that would
// stand in a house of the town are left out where they are used (TOWN.clear).
const BROOK_BUSHES = [...beside(BROOK.slice(8, 12), 3), ...beside(BROOK.slice(7, 12), -3), ...beside(BROOK.slice(7, 12), 1.8)].map(([x, y], i) => ({
  species: 'deciduous', x, y, height: i < 9 ? 2.2 + (i % 3) * 0.4 : 1.1, crown: i < 9 ? 2.6 : 1.6,
}));
// A mantle of low broad trees along the west wood's edge, beyond the riders' road at its foot: from the overlook the
// edge read as a wall of bare dark trunks where the picture has a sunny wooded slope.
const WOOD_EDGE = (() => {
  // Set back irregularly (12 to 20 m from the road) and in uneven steps: at an even 11 m on one line they read as a
  // planted row.
  const out = [], OFF = [12, 17, 14, 20, 13, 18], STEP = [9, 13, 8, 12, 10];
  for (let i = 1, k = 0; i < 9 - 3; i++) {
    const a = MOUNTAIN_ROAD[i + 2], b = MOUNTAIN_ROAD[i + 3], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 0; s < len; s += STEP[k % STEP.length], k++) {
      const t = s / len, from = beside([a, b].map(([px, py]) => [px, py]), -OFF[k % OFF.length])[0];
      const [x, y] = from.map((v, q) => v + (b[q] - a[q]) * t);
      const [species, height, crown] = TREE_MIX[(k * 5) % TREE_MIX.length];
      // (Kept low: taller ones hid the riders' road behind them.)
      out.push({ species, x: r1(x), y: r1(y), height: r1(height * 0.7), crown: crown + 0.5 });
    }
  }
  return out;
})();

// Round 4: the right half of the overlook read as one flat green with pale paddy rectangles floating on it. The fields
// there are now small plots (8 to 11 m; smaller ones were mostly bund on the 2 m grid) in five blocks; each block is
// its own entry, so each takes its own level from the falling ground and the blocks step down a little towards the
// north-east. Bare footpaths run between the blocks and along the brook, with bushes, a few trees and a field shed on
// them.
const plots = (poly, xs, ys) => {
  const px = poly.map(p => p[0]), py = poly.map(p => p[1]);
  const [w, e, s, n] = [Math.min(...px), Math.max(...px), Math.min(...py), Math.max(...py)];
  return { class: 'paddy', level: 'auto', poly, dikes: [...xs.map(x => [[x, s], [x, n]]), ...ys.map(y => [[w, y], [e, y]])] };
};
const FIELDS = [
  // Beside the lane, below the plank bridge (the lower right corner of the overlook). W2c-41: one block, where two lay either
  // side of a footpath along y 35.5. With the path's grass and the two blocks' own bunds the plots stood 8 m apart, small
  // and alone in the lawn, and two reviewers of three read flat blue boards placed on the grass. The block's edges run
  // along the grid: on the 2 m grid a slanting edge is a staircase of bund cells, and with the water filled out to its
  // bunds each step showed. It steps back from the lane at the dike along y 35, a plot's width at a time; the dike along
  // x 35 runs its length (and carries the place 田の畦 (35, 42): in x3 it stood in the rice), the one along x 25 lines up
  // with the northern half's west bund. No dike along y 27: two rows of 6 m plots on a 2 m grid were half bund.
  {
    class: 'paddy', level: 'auto',
    poly: [[16, 20], [46, 20], [46, 48], [24, 48], [24, 36], [16, 36]],
    dikes: [[[16, 35], [46, 35]], [[35, 20], [35, 48]], [[25, 20], [25, 36]]],
  },
  // East of the brook beyond the plank bridge, kept 7 m from its line.
  plots([[38, 63], [66, 63], [68, 74], [48, 74]], [48, 57], []),
  plots([[52, 77], [79, 77], [81, 88], [62, 88]], [62, 71], []),
  plots([[73, 97], [96, 97], [100, 110], [83, 110]], [83, 91], []),
];
const FOOTPATHS = [
  beside([[27, 62], [42, 77], [68, 102], [90, 131]], 5),
  [[47, 75.5], [80, 75.5]],
  [[62, 92], [92, 92]],
];
const FIELD_TREES = [
  // Bushes and trees on the footpaths between the blocks (the first three on the dike along y 35 since W2c-41).
  { species: 'deciduous', x: 24, y: 35.5, height: 2, crown: 2.2 },
  { species: 'pine', x: 33, y: 35.6, height: 6, crown: 3.5 },
  { species: 'deciduous', x: 41, y: 35.4, height: 2.4, crown: 2.6 },
  { species: 'deciduous', x: 52, y: 75.5, height: 7.5, crown: 5 },
  { species: 'deciduous', x: 62, y: 75.6, height: 2.2, crown: 2.4 },
  { species: 'cedar', x: 80, y: 92, height: 9, crown: 3.5 },
  { species: 'deciduous', x: 66, y: 92.2, height: 2.3, crown: 2.5 },
  // A line of trees along the far field's east edge, between it and the brook (the far right of the overlook ran out
  // as a blank band).
  ...[310, 321, 331, 342, 352, 363, 374, 384].map((y, i) => ({
    species: ['deciduous', 'cedar', 'evergreen', 'pine'][i % 4],
    x: r1(160 + (30 * (y - 300)) / 90 + 4.5),
    y,
    height: [8, 11, 6.5, 9.5, 7, 12, 8.5, 6][i],
    crown: [5.5, 4, 5, 4.5, 6, 4, 5, 4.5][i],
  })),
  // Copses east of the brook on the far plain.
  ...[[192, 300], [225, 375], [262, 455]].flatMap(([cx, cy], c) =>
    [[0, 0], [5, 3], [-4, 4], [3, -5], [-5, -3], [7, -2], [1, 7]].slice(0, 6 + (c % 2)).map(([dx, dy], i) => {
      const [species, height, crown] = TREE_MIX[(c * 2 + i * 4) % TREE_MIX.length];
      return { species, x: cx + dx, y: cy + dy, height: height + 1, crown: crown + 0.5 };
    })),
];

// W2c-35: the town along the highway, laid out again for the larger code-made house forms. The overlook read the left
// side of the road from the workshop to the market, and the stretch toward the shrine hill, as grass with fences; the
// picture has houses packed on both sides of the highway for about 200 m back to the hill. Front rows stand on both
// sides with 1 to 2 m gaps, fronts 1 to 2.6 m back from the road's edge and turned at most 8 degrees off its line
// (shops 2.4 m further back, with a cloth awning in front); second rows, vegetable plots, firewood and bales lie
// behind. A slot that meets a road, the brook, a fence, a set piece, a hand-placed house, the camp, the paddies or the
// shrine hill's slope is moved along the road 1.5 m at a time until it is clear; the riders' road keeps a 9 m strip.
// The houses placed by hand: the shop, the house being re-thatched, the large house, cottages west of the road and the
// hall on the shrine hill.
const HAND_HOUSES = [
  ['koya_c', 4, 63, 119], // the shingled shop: a small house (a 15.6 m town house filled a fifth of the frame's width)
  // The house being re-thatched (an ordinary thatched house: no ladder or bare rafters). W2c-34: at (16, 78) and any
  // turn it met either the highway or the bales beside it; 7.25 m north along the road it keeps its turn.
  ['koya_b', 16, 85.25, 119],
  ['yashiki', -17, 117, 150], // the large thatched house
  // Cottages on the open ground between the workshop and the large house, and further in.
  ['koya_b', -24, 76, 120], ['koya_c', -2, 80, 110], ['koya_d', -14, 97, 135], ['koya_b', 2, 92, 115], ['koya_c', -42, 117, 100],
  ['koya_d', -12, 71, 125],
  // Outbuildings round the large house and a storehouse (W2c-34: the cottage at (-38, 104) moved off the riders' road).
  ['koya_d', 4, 124, 120], ['koya', -37.75, 104, 150], ['kura', 2, 106, 110],
];
// Thatched cottages, plank-roofed shops (machiya_b), thatched town houses and open work sheds (banya) in turn along the
// front rows; small cottages, storehouses and sheds behind. Turns (at most 8 degrees), set-backs and gaps cycle with
// lengths other than the kinds' so they do not repeat in step with them.
const FRONT_KINDS = ['koya_d', 'machiya_b', 'koya_c', 'banya', 'machiya_c', 'kura', 'koya_d', 'machiya_b', 'banya', 'koya_c'];
const BACK_KINDS = ['koya_d', 'kura', 'banya', 'koya_c', 'koya_d'];
const TURNS = [5, -3, 8, -6, 2, -8, 4, -5, 7, -2, 6, -7];
const SETBACKS = [1.2, 2, 1.5, 2.6, 1, 1.8, 2.3];
const GAPS = [0.8, 1.5, 1.1, 2.2, 0.7, 1.3, 1.8, 1];
const YARDS = [3, 4.5, 3.5];
const SHOP_PORCH = 2.4;
// The market under cloth awnings: east of the highway as before, and now a few stalls opposite.
const MARKET = [stall(90), stall(96), stall(101), stall(107), stall(112), stall(99, -1), stall(105, -1)];
// (W2c-46) The stalls as built: raked awnings in strips of indigo and linen (style 'market'), 5 by 3.5 m, each turned
// halfway from the road toward the overlook (the town's layout above still keeps the 4 by 3 m stalls along the road). Flat and along the road, the
// stalls showed from the overlook as pale slips 6 to 8 pixels high over the pale road, and one critic of two could not
// tell the cloth market (5). `&marketshade=0` builds them as the flat awnings.
const MARKET_FACE = { east: 200, west: 170 };
// The east row stands one behind another from the overlook, its cloths edge to edge: every other one is plain linen
// (style 'shade'), so that each reads as its own awning and the row not as one chequered board.
const MARKET_SHADES = MARKET.map((m, i) => (m.yaw > 180
  ? { ...m, style: i % 2 ? 'shade' : 'market', yaw: MARKET_FACE.east, size: [5, 2.6] }
  : { ...m, style: 'market', yaw: MARKET_FACE.west, size: [5, 3.5] }));
const TOWN_MAX = 90 - HAND_HOUSES.length - 1 - 6; // 90 houses in all: the hand-placed ones, the hall and the hamlet
// Same test as the game's houseIntersects (kamakura-houses.js) in design metres: does a house box (span across its
// front, depth front to back, centred on x, y, turned yaw clockwise from north) come within `radius` of a segment?
const segmentHits = (x, y, yawDeg, span, depth, ax, ay, bx, by, radius) => {
  const yaw = yawDeg * RAD, lx = -Math.cos(yaw), ly = Math.sin(yaw), fx = Math.sin(yaw), fy = Math.cos(yaw);
  const toL = (px, py) => [(px - x) * lx + (py - y) * ly, (px - x) * fx + (py - y) * fy];
  const p = toL(ax, ay), q = toL(bx, by), half = [span / 2 + radius, depth / 2 + radius];
  let lo = 0, hi = 1;
  for (let k = 0; k < 2; k++) {
    const d = q[k] - p[k];
    if (Math.abs(d) < 1e-12) {
      if (Math.abs(p[k]) > half[k]) return false;
    } else {
      const u = (-half[k] - p[k]) / d, v = (half[k] - p[k]) / d;
      lo = Math.max(lo, Math.min(u, v));
      hi = Math.min(hi, Math.max(u, v));
      if (lo > hi) return false;
    }
  }
  return true;
};
// Do two turned boxes ({x, y, yaw, size: [across, front to back]}) come within `pad` metres of each other?
const axesOf = yaw => [[Math.cos(yaw * RAD), -Math.sin(yaw * RAD)], [Math.sin(yaw * RAD), Math.cos(yaw * RAD)]];
const boxesMeet = (a, b, pad) =>
  [...axesOf(a.yaw), ...axesOf(b.yaw)].every(([nx, ny]) => {
    const reach = o => axesOf(o.yaw).reduce((r, [ux, uy], k) => r + (o.size[k] / 2) * Math.abs(ux * nx + uy * ny), 0);
    return Math.abs((b.x - a.x) * nx + (b.y - a.y) * ny) < reach(a) + reach(b) + pad;
  });
const corners = o => {
  const [[ax, ay], [fx, fy]] = axesOf(o.yaw), [w, d] = o.size;
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([u, v]) => [r1(o.x + (ax * w * u + fx * d * v) / 2), r1(o.y + (ay * w * u + fy * d * v) / 2)]);
};
const insidePoly = (x, y, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
// Slots the map build rejects as uneven ground (the house's flat pad would have to meet the road's or a neighbour's):
// left empty, after the layout, so that the rest of it stays where it is.
const UNEVEN = ['93,275.7', '121,279.3', '92.9,211'];
const TOWN = (() => {
  const box = (kind, x, y, yaw) => ({ kind, x, y, yaw, size: BOX[kind] });
  const taken = [
    ...HAND_HOUSES.map(h => box(...h)),
    ...MARKET.map(m => ({ x: m.x, y: m.y, yaw: m.yaw, size: m.size })),
    // Set pieces and places by the workshop, the shop and the torii (see sets).
    { x: -10, y: 61, yaw: 110, size: [8, 5] }, { x: -4, y: 58, yaw: 20, size: [2.6, 6] }, { x: -16.5, y: 64, yaw: 100, size: [2.6, 5] },
    { x: 3, y: 56, yaw: 30, size: [3, 3] }, { ...verge(55, -5.3), yaw: 208, size: [1.5, 4] }, { x: -31, y: 79, yaw: 10, size: [3, 3] },
    { x: -33, y: 88, yaw: 100, size: [6, 4] }, { x: -15.5, y: 87, yaw: 0, size: [8, 7] }, { x: 4, y: 150, yaw: 140, size: [4, 1] },
    { x: -4, y: 63, yaw: 0, size: [3, 3] }, { x: 11, y: 54, yaw: 0, size: [3, 3] },
  ];
  const lines = [
    [KAIDO, ROAD_HALF + 0.8], [EAST_LANE, 2.05], [[[12.5, 57], [18, 53], [21.5, 49.5]], 1.8], [SANDO, 2.05], [STEPS, 1.9],
    // (The brook keeps 3 m from a box: its half-width, the stone bank and room for the house's flat pad.)
    [BROOK, 3], [MOUNTAIN_ROAD, 10.25],
  ];
  const paddies = [...FIELDS.map(f => f.poly), [[50, 24], [82, 24], [82, 44], [50, 44]], [[138, 300], [160, 300], [190, 390], [168, 400]]];
  const blocked = (o, pad = 1.2) => {
    const r = Math.hypot(...o.size) / 2;
    return (
      Math.hypot(o.x + 12, o.y - 174) < 50 || // the shrine hill's slope
      (o.x > -34 - r && o.x < -5 + r && o.y > 24 - r && o.y < 59 + r) || // the camp
      paddies.some(p => insidePoly(o.x, o.y, p) || p.some(([px, py]) => Math.hypot(px - o.x, py - o.y) < r + 4)) ||
      lines.some(([xy, rad]) => xy.some((q, i) => i && segmentHits(o.x, o.y, o.yaw, ...o.size, ...xy[i - 1], ...q, rad))) ||
      taken.some(t => boxesMeet(o, t, pad))
    );
  };
  const houses = [], plots = [], props = [], trees = [], front = [];
  const place = (kind, p, side, off, turn) => {
    const b = p.bearing * RAD;
    return {
      kind, size: BOX[kind], side, off, road: p,
      x: r1(p.x + Math.cos(b) * off * side), y: r1(p.y - Math.sin(b) * off * side),
      yaw: (Math.round(p.bearing - 90 * side + turn) + 360) % 360,
    };
  };
  // Front rows, side -1 west and +1 east, from the workshop and the plank bridge to beyond the shrine hill.
  for (const [side, y0, y1, start] of [[-1, 62, 272, 0], [1, 60, 282, 5]]) {
    for (let s = sAt(y0), i = start; ; ) {
      const kind = FRONT_KINDS[i % FRONT_KINDS.length], [w, d] = BOX[kind], turn = TURNS[i % TURNS.length];
      const p = onKaido(s + w / 2);
      if (p.y > y1) break;
      // Behind a market stall the front stands 3.6 m further back.
      const stallBack = MARKET.some(m => Math.hypot(m.x - p.x, m.y - p.y) < 9 && (m.x - p.x) * side > 0) ? 3.6 : 0;
      const off = ROAD_HALF + 0.8 + SETBACKS[i % SETBACKS.length] + (kind === 'machiya_b' ? SHOP_PORCH : stallBack) + d / 2 +
        (w / 2) * Math.sin(Math.abs(turn) * RAD);
      let h = place(kind, p, side, off, turn);
      // Where the house does not fit, a shallower one: between the plank bridge and the market (the brook runs 12 to 16 m
      // from the road's centre there) a small storehouse or an open shed close to the road and square to it, elsewhere
      // a cottage, an open shed or a storehouse.
      const near = side > 0 && p.y < 92 && !stallBack;
      for (const small of blocked(h) ? (near ? ['kura', 'banya'] : ['koya_c', 'banya', 'kura']) : []) {
        const [ws, ds] = BOX[small];
        const offs = near ? ROAD_HALF + 1.8 + ds / 2
          : ROAD_HALF + 0.8 + SETBACKS[i % SETBACKS.length] + stallBack + ds / 2 + (ws / 2) * Math.sin(Math.abs(turn) * RAD);
        const o = place(small, onKaido(s + ws / 2), side, offs, near ? 0 : turn);
        if (!blocked(o)) {
          h = o;
          break;
        }
      }
      if (blocked(h)) {
        s += 1.5;
        continue;
      }
      houses.push(h);
      taken.push(h);
      front.push(h);
      if (kind === 'machiya_b') {
        // The shop's cloth awning over the ground in front of it, unless a market stall stands there (0.8 m clear of the
        // house: the build keeps set pieces 0.5 m outside every house).
        const [, [fx, fy]] = axesOf(h.yaw), a = { x: r1(h.x + fx * (d / 2 + 2.05)), y: r1(h.y + fy * (d / 2 + 2.05)), yaw: h.yaw, size: [4, 2.5] };
        if (!blocked(a, 0.3)) {
          props.push({ type: 'tent', style: 'awning', ...a });
          taken.push(a);
        }
      }
      s += h.size[0] + GAPS[i % GAPS.length];
      i++;
    }
  }
  // Behind the front rows (nearest the overlook first): a second-row house where there is room, and behind every fourth
  // house (or where no house fits) a vegetable plot, with firewood or bales beside it and a broad tree beyond some.
  front.sort((a, b) => a.road.y - b.road.y);
  let k = 0;
  for (const h of front) {
    k++;
    // (A storehouse, the smallest kind, where the cycle's kind does not fit.)
    const turn = TURNS[(k + 5) % TURNS.length], behindOff = h.off + h.size[1] / 2 + YARDS[k % YARDS.length];
    const back = [BACK_KINDS[k % BACK_KINDS.length], 'kura']
      .map(kind => place(kind, h.road, h.side, behindOff + BOX[kind][1] / 2, turn))
      .find(o => !blocked(o));
    if (k % 4 !== 3 && houses.length < TOWN_MAX && back) {
      houses.push(back);
      taken.push(back);
      continue;
    }
    const [, [fx, fy]] = axesOf(h.yaw), behind = h.size[1] / 2 + 3.6;
    const plot = { x: r1(h.x - fx * behind), y: r1(h.y - fy * behind), yaw: h.yaw, size: [6, 4.4] };
    if (blocked(plot, 0.6)) continue; // (a plot is ground paint: it may come nearer than a set piece)
    plots.push({ class: 'soil', poly: corners(plot), feather: 0.5 });
    taken.push(plot);
    if (k % 3 !== 1) {
      const [[ax, ay]] = axesOf(h.yaw), at2 = { x: r1(plot.x + ax * 5.4), y: r1(plot.y + ay * 5.4), yaw: h.yaw, size: [2.6, 4.2] };
      if (!blocked(at2, 0.9)) {
        props.push(k % 2 ? { type: 'bales', ...at2, count: 6, size: undefined } : { type: 'lumber', ...at2, length: 4, count: 7, size: undefined });
        taken.push(at2);
      }
    }
    if (k % 4 === 1) {
      const [species, height, crown] = TREE_MIX[k % TREE_MIX.length], t = { x: r1(plot.x - fx * 5), y: r1(plot.y - fy * 5), yaw: 0, size: [3, 3] };
      if (!blocked(t, 0.5)) trees.push({ species, x: t.x, y: t.y, height, crown });
    }
  }
  return {
    clear: (x, y, r) => !houses.some(h => boxesMeet({ x, y, yaw: 0, size: [2 * r, 2 * r] }, h, 0.3)),
    houses: houses.filter(h => !UNEVEN.includes(`${h.x},${h.y}`)).map(h => [h.kind, h.x, h.y, h.yaw]),
    plots,
    props: props.map(({ size, ...p }) => (p.type === 'tent' ? { ...p, size } : p)),
    trees,
  };
})();

export const MAP = freeze({
  id: 'fuchu',
  title: '府中',
  seed: 2608,
  grid: {
    west: -640,
    east: 640,
    south: -150,
    north: 1100,
    cell: 2,
    minHeight: 0,
    maxHeight: 220,
    walk: [-160, 260, -130, 430],
  },
  terrain: [
    // The valley floor, falling gently to the north-east.
    { op: 'plane', height: ROAD, at: [0, 0], tilt: [-0.012, -0.016] },
    { op: 'noise', amp: 0.8, wave: 150, octaves: 2 },
    // The wooded mountain in the west, its foot along the camp and the mountain road.
    {
      op: 'massif',
      poly: [
        [-2000, -400], [-60, -400], [-52, -100], [-48, 0], [-50, 60], [-56, 100], [-64, 140], [-70, 200], [-64, 260],
        [-70, 330], [-100, 420], [-140, 600], [-2000, 700],
      ],
      slope: 26,
      cap: 92,
      round: 30,
      relief: { amp: 8, wave: 150 },
    },
    // The range that closes the valley in the north: high behind the shrine hill, it ends east of the middle of the
    // frame so the valley opens to the north-east.
    {
      op: 'massif',
      poly: [[-2000, 700], [-140, 700], [-60, 730], [60, 760], [160, 820], [240, 920], [290, 1050], [320, 1400], [-2000, 1400]],
      slope: 22,
      cap: 110,
      round: 50,
      relief: { amp: 14, wave: 200 },
    },
    // Low far ridges across the north-east, closing the open valley at the far edge of the grid. With their trees they
    // stand 1 to 2 degrees above the overlook's horizon and hide the pale band the game draws beyond the grid.
    {
      op: 'massif',
      poly: [[-300, 900], [120, 860], [300, 840], [560, 820], [2000, 800], [2000, 1400], [-300, 1400]],
      slope: 18,
      cap: 55,
      round: 50,
      relief: { amp: 10, wave: 220 },
    },
    // The shrine hill and its flat top. The hill is wide for its height and the top's edge is eased over 12 m: with a
    // 6 m ease the bank under the hall stood at 45 degrees (bare rock, no trees).
    { op: 'mound', at: [-12, 174], radius: [46, 44], rot: 0, height: 12, shape: 'cos' },
    { op: 'flat', circle: [...SHRINE, 13], height: SHRINE_TOP, blend: 12 },
    // The camp yard.
    { op: 'flat', rect: [-31, -7, 27, 56], height: ROAD - 0.4, blend: 4 },
  ],
  rivers: [
    // Narrow: the water is drawn pale, and at width 3 with 2 m banks it read wider than the highway (24.4: about 3 m).
    // brim: water 0.25 m under the banks (0.75 by default), so that the walk sees the water and not a grey ditch.
    { id: 'brook', name: '小川', xy: BROOK, width: 2.4, depth: 0.4, bank: 1.4, brim: 0.25, into: 'edge' },
  ],
  roads: [
    { id: 'kaido', name: '街道', kind: 'kaido', width: 5.5, xy: KAIDO },
    { id: 'east_lane', name: '小川の東の道', kind: 'trail', width: 2.5, xy: EAST_LANE },
    // The plank bridge: the only crossing of the brook (the generator bridges it where this path crosses).
    { id: 'plank_bridge', name: '板橋の道', kind: 'trail', width: 2, xy: [[12.5, 57], [18, 53], [21.5, 49.5]] },
    { id: 'sando', name: '参道', kind: 'trail', width: 2.5, xy: SANDO },
    { id: 'shrine_steps', name: '石段', kind: 'trail', width: 2.2, grade: 32, xy: STEPS },
    { id: 'mountain_road', name: '山道', kind: 'trail', width: 2.5, grade: 12, xy: MOUNTAIN_ROAD },
  ],
  landuse: [
    // The camp yard is grass (as one trodden face it filled a third of the overlook with flat brown): bare earth only
    // round the tents, the horse and the bales, and on the path from the gate.
    { class: 'mud', circle: [-25, 49, 4.5], feather: 1.5 },
    { class: 'mud', circle: [-16, 50, 4], feather: 1.5 },
    { class: 'mud', circle: [-25, 36, 4.5], feather: 1.5 },
    { class: 'mud', circle: [-15, 33, 4], feather: 1.5 },
    { class: 'mud', circle: [-21, 43, 3], feather: 1.5 },
    { class: 'mud', rect: [-24, -8.5, 40.5, 43.5], feather: 1 },
    // Dark grass banks along the brook (forest-floor colour), under the highway's band where they meet.
    band('forest', BROOK.slice(2, 12), 3, 0.5),
    trodden(EAST_LANE, 1.8),
    // (W2c-35: 2.6 m each side, was 2: the riders' road must read as a strip from the overlook. W2c-40: 3.2, the strip
    // still read too faint to be a road up the mountain.)
    trodden(MOUNTAIN_ROAD, 3.2),
    // Footpaths of bare earth between the field blocks and along the brook (1.5 to 2 m).
    // (Hard-edged: with a 1 m feather they broke into scattered brown dots.)
    ...FOOTPATHS.map(xy => ({ ...trodden(xy, 1.1), feather: 0.2 })),
    // Three small clearings of grass on the west mountain where the riders' road crosses them: the wood there read as
    // one dark mass.
    // (The two on the road are hidden behind the shrine hill's grove from the overlook; the two off it show on the open
    // slope above the camp, joined to the road by a trodden track.)
    { class: 'grass', circle: [-84, 262, 12], feather: 3 },
    { class: 'grass', circle: [-128, 248, 13], feather: 3 },
    { class: 'grass', circle: [-148, 298, 12], feather: 3 },
    { ...trodden([[-78, 235], [-104, 240], [-128, 248], [-140, 272], [-148, 298], [-158, 326]], 1.1), feather: 0.3 },
    { class: 'grass', circle: [-116, 340, 12], feather: 3 },
    { class: 'grass', circle: [-160, 405, 11], feather: 3 },
    // Vegetable plots behind the town's houses (TOWN).
    ...TOWN.plots,
    // The vegetable plot between the camp and the highway.
    { class: 'soil', rect: [-4.3, 0.3, 47.7, 53.8] },
    // The fields beside the lane and east of the brook (see FIELDS), and more in the open valley to the north-east.
    ...FIELDS,
    {
      class: 'paddy',
      level: 'auto',
      rect: [50, 82, 24, 44],
      dikes: [[[55, 24], [55, 44]], [[66, 24], [66, 44]], [[71, 24], [71, 44]], [[50, 33], [82, 33]], [[66, 39], [82, 39]]],
    },
    // Paddies between the highway and the brook up the valley, inside the overlook's frame (the blocks further east lie
    // outside it, and the far right of the frame was an empty lawn). (Round 4: the block beyond it was taken out for the
    // highway's new line to the north-east.)
    {
      class: 'paddy',
      level: 'auto',
      poly: [[138, 300], [160, 300], [190, 390], [168, 400]],
      dikes: [[[150, 300], [178, 397]], [[140, 340], [175, 345]]],
    },
    // A wood at the foot of the north range east of the highway (its floor painted as forest).
    { class: 'forest', poly: [[200, 600], [330, 590], [360, 700], [240, 780], [200, 700]], feather: 6 },
    paddyBlock(225, 315, 340, 410, 30, 35),
    paddyBlock(330, 426, 360, 440, 32, 40),
    paddyBlock(265, 355, 440, 520, 30, 40),
    // The highway's bare earth, one even 7.5 m from the overlook's bottom edge to its far end (round 3: 9 m, ending
    // beyond the town, and lost in the flat earth before the camp; beyond the town it thinned to a line). Last, so that
    // it lies over the brook's banks and the far wood's floor where they meet it.
    // W2c-35: its edges ragged, each side 3.75 m give or take up to 0.42 m (see ragged).
    ragged([[-19.6, -145], ...KAIDO.slice(1)], 3.75, 0.6),
  ],
  forest: {
    regions: [
      { where: 'massifs', density: 260, mix: { deciduous: 4, evergreen: 3, cedar: 2, pine: 1 }, height: [14, 24] },
      // The grove on the shrine hill.
      {
        where: [[-46, 150], [-24, 142], [-6, 146], [14, 160], [16, 186], [-8, 204], [-40, 200]],
        density: 190,
        mix: { cedar: 2, evergreen: 2, deciduous: 1 },
        height: [14, 24],
      },
      {
        where: [[200, 600], [330, 590], [360, 700], [240, 780], [200, 700]],
        density: 110,
        mix: { deciduous: 2, evergreen: 2, cedar: 1 },
        height: [12, 20],
      },
      { where: 'rest', density: 5, mix: { deciduous: 3, evergreen: 1, pine: 0.5 }, height: [8, 14] },
    ],
    clearings: [
      // The hall on the hill top, and the hill's face to the overlook with the torii and the steps: the hall shows
      // against the wood behind it.
      [...SHRINE, 12],
      // A lit strip along the riders' road on the west mountain's foot and face, so that it reads from the overlook.
      // (6 m each side still showed a wall of dark trunks at the frame's upper left; the picture has a sunny slope.)
      // W2c-35: 16 m on the overlook's side (east), so that no trees stand between the camera and the road.
      [...beside(MOUNTAIN_ROAD.slice(4, 8), 16), ...beside(MOUNTAIN_ROAD.slice(4, 8), -11).reverse()],
      // Where it climbs the face, the whole slope below it is open (trees there hid it from the overlook).
      [...beside(MOUNTAIN_ROAD.slice(7), 28), ...beside(MOUNTAIN_ROAD.slice(7), -9).reverse()],
      // Round 4: three small grassy clearings where the road crosses the wood (their floor is grass in landuse).
      [-84, 262, 15], [-116, 340, 15], [-160, 405, 14], [-128, 248, 16], [-148, 298, 15],
      // The hill's face is planted: open only along the steps' axis from the torii to the hall.
      [[9, 148], [1, 145.5], [-8.5, 158], [-2, 164]],
      // W2c-36: and along the line from the overlook to the hall, across the hall's width and 2.5 m beyond. The grove's
      // 14-24 m trees may stand nowhere on it (from y 141 a tree taller than 8-15 m hides the hall's roof, from y 151 one
      // taller than 2-4 m its walls). The grove's seeded scatter decides what stands here and any change elsewhere moves
      // it: on 2026-12-09, before and after the W2c-35 town, a 20 m tree stood on this line and hid the hall.
      [[-19, 140], [1, 140], [1, 146], [-1, 160], [-21, 160]],
      // The camp, and the ground between it and the overlook (the trees there are placed by hand).
      { rect: [-34, -4, 24, 59] },
      [[-30, -10], [12, -10], [12, 24], [-30, 24]],
      // The town along the highway, the brook and the paddies (scattered trees only by hand there).
      [
        [-30, 58], [0, 20], [90, 20], [90, 110], [140, 250], [130, 300], [80, 300], [40, 230], [18, 180], [16, 150], [-6, 140],
        [-30, 140],
      ],
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  trees: [
    // The broad tree at the foot of the frame, between the brook and the lane, and a young one beside it.
    { species: 'deciduous', x: 4.8, y: 22, height: 7.5, crown: 7 },
    { species: 'deciduous', x: 4.6, y: 16.5, height: 5, crown: 5 },
    // Outside the camp's south fence, at the lower left corner.
    { species: 'pine', x: -14, y: 22, height: 5.5, crown: 4 },
    // Behind the workshop.
    { species: 'deciduous', x: -22.7, y: 62, height: 6.5, crown: 6 },
    { species: 'cedar', x: -27, y: 66, height: 9, crown: 3.5 },
    // By the brook beyond the plank bridge, at the right edge.
    { species: 'deciduous', x: 35.7, y: 64.4, height: 8, crown: 7 },
    { species: 'pine', x: 39, y: 68, height: 6.5, crown: 4 },
    // Trees among the houses west of the highway, as in the picture (mixed kinds and heights).
    { species: 'deciduous', x: -8, y: 90, height: 9, crown: 8 },
    { species: 'pine', x: -26, y: 96, height: 11, crown: 5 },
    { species: 'evergreen', x: 12, y: 113, height: 6.5, crown: 5 },
    { species: 'cedar', x: -31, y: 130, height: 14, crown: 5 },
    { species: 'deciduous', x: -30, y: 112, height: 8, crown: 7 },
    // Bushes along the highway's west verge south of the camp.
    { species: 'deciduous', ...verge(12, -7), height: 2.2, crown: 2.4 },
    { species: 'deciduous', ...verge(22.5, -7.4), height: 1.8, crown: 2.2 },
    ...FIELD_TREES,
    // (The broad trees on the slope along the riders' road were taken out: they hid the road from the overlook.)
    // Flanking the shrine's face, clear of the steps.
    { species: 'evergreen', x: -24, y: 158, height: 9, crown: 6 },
    { species: 'evergreen', x: 12, y: 162, height: 9, crown: 6 },
    // Tall trees behind the hall and on both flanks of the hill, so that the hall reads as standing among trees (the
    // hill's east flank lies in the town's clearing and showed as a bare lawn). The steps' axis stays open.
    { species: 'cedar', x: -14, y: 190, height: 17, crown: 7 },
    { species: 'evergreen', x: -2, y: 189, height: 15, crown: 8 },
    { species: 'cedar', x: -26, y: 184, height: 16, crown: 7 },
    { species: 'evergreen', x: 9, y: 184, height: 14, crown: 7 },
    { species: 'deciduous', x: 19, y: 172, height: 12, crown: 7 },
    { species: 'evergreen', x: 24, y: 185, height: 13, crown: 7 },
    { species: 'deciduous', x: -34, y: 167, height: 12, crown: 7 },
    { species: 'cedar', x: -36, y: 181, height: 15, crown: 6 },
    // Behind the market, between the highway and the brook (an empty lawn in the overlook).
    { species: 'cedar', x: 58, y: 104, height: 10, crown: 4 },
    { species: 'deciduous', x: 22, y: 160, height: 11, crown: 6 },
    { species: 'evergreen', x: 28, y: 170, height: 12, crown: 7 },
    // The hill's face either side of the steps (only the steps' axis, the torii and the hall's roof stay open).
    // (W2c-36: these two stood on the line from the overlook to the hall, at (-8, 148) and (-16, 153), and hid its walls.)
    { species: 'evergreen', x: -22, y: 146, height: 8, crown: 5 },
    { species: 'deciduous', x: -27, y: 152, height: 9, crown: 6 },
    { species: 'evergreen', x: -22, y: 161, height: 10, crown: 6 },
    { species: 'deciduous', x: 12, y: 155, height: 8, crown: 5 },
    { species: 'evergreen', x: 10, y: 163, height: 10, crown: 6 },
    // Green between the roofs of the town (behind the vegetable plots), and low bushes between the camp's palisade and
    // the highway.
    ...TOWN.trees,
    { species: 'deciduous', x: 1.8, y: 50.5, height: 2.2, crown: 2.4 },
    { species: 'deciduous', x: -5.4, y: 49, height: 2, crown: 2.2 },
    ...BROOK_BUSHES.filter(t => TOWN.clear(t.x, t.y, t.crown / 2)),
    // W2c-35: bush clumps between the lane and the paddies in the lower right of the overlook.
    ...[[11.5, 20], [12.8, 27], [16.8, 34.4], [19.5, 40.5], [24, 47], [30, 55.5], [33, 56.5]].map(([x, y], i) => ({
      species: i % 3 ? 'deciduous' : 'evergreen', x, y, height: [1.6, 2.2, 1.3, 2.6, 1.8][i % 5], crown: [2.2, 2.8, 1.8, 3, 2.4][i % 5],
    })),
    ...WOOD_EDGE,
  ],
  houses: {
    forms: true, // W2c-34: deep-eaved house shapes made in code (tools/lib/map-house-forms.mjs)
    // Round 4: smaller bare-earth aprons round the houses (radius 3 by default): the road was lost in the bare earth
    // through the town and before the camp.
    apron: { radius: 1.5, feather: 1.5 },
    // Shops (machiya) are shingled; cottages and the large house are thatched.
    // Round 4: half the kinds along the road thatched (machiya and banya too), alternating with plank roofs.
    // With houses.forms each kind is built with the roof given here: thatch 45° or steeper, planks 30° or flatter (W2c-34).
    roofs: {
      koya_c: 'planks', koya: 'thatch', koya_b: 'thatch', koya_d: 'thatch', yashiki: 'thatch', yashiki_b: 'planks',
      machiya_c: 'thatch', machiya: 'thatch', banya: 'thatch',
    },
    list: [
      ...HAND_HOUSES,
      // The hall on the shrine hill: the kit's largest roof.
      ['yashiki_b', ...SHRINE, 145],
      // The town along the highway (TOWN above).
      ...TOWN.houses,
      // The hamlet in the north-east valley.
      ['koya', 380, 462, 40], ['koya_b', 404, 478, 200], ['koya_c', 432, 470, 110], ['koya_d', 452, 494, 300],
      ['koya', 396, 506, 60], ['koya_b', 372, 530, 150],
    ],
  },
  works: {
    schema: 'kz-works/0.1',
    fences: [
      // Log rails on the highway's east verge, up to the plank bridge's path. (W2c-35: the rail beyond it was taken out;
      // the east front row of houses stands there now.)
      { id: 'road_rail', kind: 'rail', height_m: 1.1, xy_m: beside([[-3, 31.5], [-1, 36], [5, 43], [11, 54]], 3.4) },
      // Between the lane and the brook.
      { id: 'lane_rail', kind: 'rail', height_m: 1, xy_m: beside([[8, 20], [8, 24], [10, 32], [16.5, 39.5]], -1.9) },
    ],
    rocks: [
      // The brook's stone-lined banks in front of the overlook, clear of the plank bridge. W2c-40: in courses (see course).
      // The right bank, whose face takes the low sun from the west, has one at the water's edge and one at the bank's top;
      // the left bank one. The channel is 2.4 m wide and its banks 1.4 m (the water reaches about 2 m out from the line).
      ...[['south', [[0.5, 14], [1, 24], [5, 33], [8, 38], [13.5, 46.5]]], ['north', [[22.5, 57.5], [27, 62], [42, 77]]]].flatMap(
        ([name, xy]) => [
          course(`brook_${name}_right_low`, xy, 1.6, 4, [0.5, 0.85]),
          course(`brook_${name}_right_top`, xy, 2.25, 3.6, [0.4, 0.7]),
          course(`brook_${name}_left`, xy, -1.8, 3, [0.4, 0.75]),
        ]),
      // W2c-35: on along the town (the brook read as a straight ditch there). W2c-40: one course on the right bank (most of it
      // lies outside the overlook). 949 stones in all, against the works' 2,000.
      course('brook_town_right', [[42, 77], [68, 102], [96, 140], [124, 190]], 1.8, 2, [0.45, 0.85]),
    ],
  },
  sets: {
    schema: 'kz-sets/0.1',
    items: [
      // The camp: four tents, three banners, bales, a gate on the highway side.
      // (Round 4: the camp's east side 1.5 m further from the highway, with its corner by the road cut off, so that a
      // strip of grass parts the road from the palisade.)
      { type: 'gate', x: -8.5, y: 42, yaw: 90, width: 4 },
      { type: 'tent', style: 'ridge', x: -25, y: 49, yaw: 120 },
      { type: 'tent', style: 'ridge', x: -16, y: 50, yaw: 150 },
      { type: 'tent', style: 'ridge', x: -25, y: 36, yaw: 80 },
      { type: 'tent', style: 'ridge', x: -15, y: 33, yaw: 20 },
      // (W2c-46) Two banners, 4.5 m, with the two dark bars of the crest, where nothing stands before or behind their cloth from the overlook: the camp's ground
      // runs from the pole's foot to the head. The three 6 m banners stood by the gate (-10.5, 46 and 38) and before the
      // back tent (-20, 43): their cloth, a white board 1.1 m wide, met the gate's posts and leaves, the palisade's points and
      // a tent's roof, and the critics read faces crossing one another (two of two in W2c-46's first check, three of three
      // before).
      // Turned 25 degrees, so that the side the overlook sees (bearing 205) takes more of the low sun from 240: face on to the
      // south it took the sun at 60 degrees and the cloth came out no brighter than the yard round it.
      { type: 'banner', x: -11.2, y: 35.2, yaw: 25, height: 4.5, crest: 'hikiryo' },
      { type: 'banner', x: -17.5, y: 39.6, yaw: 25, height: 4.5, crest: 'hikiryo' },
      { type: 'bales', x: -12, y: 47, count: 14 },
      { type: 'bales', x: -28, y: 30.5, count: 10, yaw: 90 },
      // W2c-35: a campfire between the tents and the guards.
      { type: 'campfire', x: -21.5, y: 39.5 },
      // The open-fronted workshop, its timber, and stock along the road.
      // (Its open front faces the highway at yaw 110: turned to 290, the walker by the timber saw the outside of the
      // back wall; at 110 he sees through the open front to the shaded inside of the back wall.)
      { type: 'shed', x: -10, y: 61, yaw: 110, size: [8, 5], roof: 'board', wall: 'back' },
      { type: 'lumber', x: -4, y: 58, yaw: 20, length: 6, count: 10 },
      { type: 'lumber', x: -16.5, y: 64, yaw: 100, length: 5, count: 9 },
      { type: 'bales', x: 3, y: 56, count: 12, yaw: 30 },
      // The cart stands on the road's verge: the centre line stays free for the pack trains.
      // (W2c-40: turned broadside to the overlook, its shafts toward the road: at 35 degrees its wheels were seen edge on
      // and it read as a heap of bales.)
      { type: 'cart', x: 0.5, y: 45, yaw: 92, load: 'bales' },
      // Round 4: the two carts that stood far up the road brought into the foreground, on the west verge, with a bale
      // stack and short stakes marking the road's edge south of the camp.
      { type: 'cart', ...verge(24.5, -4.2), yaw: 186, load: 'bales' },
      { type: 'cart', ...verge(55, -5.3), yaw: 208, load: 'bales' },
      // W2c-35: two loaded carts on the highway through the town, beside its centre line (the trains keep to it).
      { type: 'cart', ...verge(140, -2.6), yaw: 25, load: 'bales' },
      { type: 'cart', ...verge(185, 2.6), yaw: 205, load: 'bales' },
      { type: 'bales', ...verge(18.5, -7.6), count: 6, yaw: 10 },
      // A small field shed between the paddy blocks east of the brook.
      { type: 'shed', x: 72, y: 90.5, yaw: 135, size: [5, 3.5], roof: 'thatch', wall: 'back' },
      // Bales by the cottages west of the road.
      { type: 'bales', x: -31, y: 79, count: 6, yaw: 10 },
      // The market under cloth awnings on both sides of the highway (MARKET), and the shops' awnings, firewood and bale
      // stacks behind the houses (TOWN). (W2c-35: the awnings and bales that stood in the old rows' tree slots, and two
      // bale stacks west of the road at (11, 79.5) and (12, 71.5), gave way to the new front row.)
      ...MARKET_SHADES,
      ...TOWN.props,
      // The shrine: a vermilion torii at the foot of the steps, and a second one a third of the way up them.
      // W2c-42: 5 m wide (3.6 before, beyond the design's x1.3: an exception, see w2c-42-fuchu.md), and two of them: one
      // 3.6 m gate read from the overlook as a small red dot under the hill's trees (3 reviewers of 3).
      { type: 'torii', x: 4, y: 150, yaw: 140, width: 5, color: 'vermilion' },
      { type: 'torii', x: -0.5, y: 156.1, yaw: 140, width: 5, color: 'vermilion' },
      { type: 'steps', xy_m: [[3, 151.2], [-4, 161]], width: 2.4 },
      // An open thatched shed by the cottages at the foot of the west wood.
      { type: 'shed', x: -33, y: 88, yaw: 100, size: [6, 4], roof: 'thatch' },
    ],
    walls: [
      // The vegetable plot between the camp and the highway.
      { type: 'bamboo_fence', xy_m: [[-4.5, 47.5], [0.5, 47.5], [0.5, 54], [-4.5, 54], [-4.5, 47.5]] },
      // A garden fence by the cottages west of the highway.
      { type: 'bamboo_fence', xy_m: [[-19, 90], [-19, 84], [-12, 84]] },
      { type: 'palisade', xy_m: [[-8.5, 44.2], [-8.5, 56], [-31, 56], [-31, 27], [-11, 27], [-8.5, 31], [-8.5, 39.8]] },
      // Short stakes along the highway's west edge south of the camp.
      { type: 'stakes', xy_m: [verge(8, -5.4), verge(14, -5.4), verge(21.5, -5.4)].map(p => [p.x, p.y]) },
    ],
  },
  horses: {
    // (Three entries, seven trains: the engine spreads each entry's trains along the road. This combination puts one
    // train of four horses on the highway between the plank bridge and the re-thatched house when the map opens, and
    // another in the far end of the town.)
    trains: [
      { road: 'kaido', count: 1, size: [3, 4], speed: 0.8, load: 'bales', handler: true },
      { road: 'kaido', count: 3, size: [4, 4], speed: 0.8, load: 'bales', handler: true },
      { road: 'kaido', count: 3, size: [3, 4], speed: 0.8, load: 'bales', handler: true },
      // W2c-35: five short trains more (the picture's highway carries more pack horses). Same direction and speed as the
      // others, so the gaps between trains never change (a slower train is caught and walked through by the next; one
      // walking the other way passes through the trains it meets, all keeping to the centre line). The game spreads the
      // entries of one road over its length, so this entry moved the three above by 40-70 m; with five, one of its trains
      // walks past the camp gate in the overlook's foreground and the third entry's first train is in front of the walking
      // view by the bridge (w1_train), 7.5 m apart at the closest.
      { road: 'kaido', count: 5, size: [2, 3], speed: 0.8, load: 'bales', handler: true },
    ],
    riders: [
      { road: 'mountain_road', count: 1, size: [3, 3], speed: 3 },
      { road: 'mountain_road', count: 1, size: [3, 4], speed: 2.5, reverse: true },
    ],
    // Round 4: two pack horses standing on the highway's west half in the foreground, with men beside them (the pack
    // trains were small in the distance).
    standing: [
      { x: -22, y: 43, yaw: 250, pose: 'stand', load: 'saddle' },
      { ...verge(31, -3), yaw: 204, pose: 'stand', load: 'bales' },
      { ...verge(48, -4), yaw: 28, pose: 'graze', load: 'bundles' },
      // W2c-35: a second saddled horse in the camp, by the west palisade.
      { x: -29.5, y: 43, yaw: 0, pose: 'stand', load: 'saddle' },
      // W2c-40: five riders halted in file on the riders' road where it leaves the valley floor for the west mountain, facing
      // up it, on its west edge (the moving riders keep to its centre line). The moving parties are in the wood or out of the
      // frame when the overlook is taken, and the road read without riders. Here, 90 to 110 m from the overlook, the road is
      // clear of the trees behind the workshop (a 9 m cedar at (-27, 66) hides it from y 100 on).
      ...[72, 77.5, 83, 88.5, 94].map(y => {
        const p = alongside(MOUNTAIN_ROAD, y, -1.3);
        return { x: p.x, y: p.y, yaw: p.bearing, pose: 'stand', load: 'saddle', rider: true };
      }),
    ],
  },
  soldiers: [
    // Three armoured guards in the camp, one beside the gate inside its north post (standing in the opening at (-9.5,
    // 42) he stopped a walker 1.9 m past the gate).
    // Two guards outside the gate, either side of the opening and clear of its posts (y 40 and 44).
    { x: -6.3, y: 38.2, yaw: 90, kind: 'guard', count: 1 },
    { x: -6.3, y: 45.8, yaw: 90, kind: 'guard', count: 1 },
    { x: -18, y: 38, yaw: 120, kind: 'guard', count: 2, spread: 1.6 },
    // W2c-35: a third armoured guard inside the camp, on the path from the gate (the picture has three).
    { x: -14.5, y: 42, yaw: 120, kind: 'guard', count: 1 },
    // On the highway, off its centre line (the pack trains keep to it): spearmen, and men in wide straw hats (the
    // scout figure is the only one with such a hat).
    { x: -3.5, y: 37.5, yaw: 40, kind: 'spear', count: 1 },
    { x: 17.3, y: 71.3, yaw: 25, kind: 'spear', count: 2, spread: 1.4, form: 'line' },
    // (W2c-40: the carter at the loaded cart's shafts; at (1, 41.5) he stood in front of the cart from the overlook.)
    { x: 3, y: 44, yaw: 250, kind: 'scout', count: 1 },
    { x: 7.5, y: 49.5, yaw: 30, kind: 'scout', count: 1 },
    // Further up the highway, toward the market.
    { x: 22.5, y: 82, yaw: 205, kind: 'scout', count: 2, spread: 1.2, form: 'line' },
    { x: 35, y: 104, yaw: 25, kind: 'scout', count: 1 },
    // On the lane east of the brook.
    { x: 13.5, y: 36, yaw: 220, kind: 'scout', count: 1 },
    { x: 9.2, y: 27, yaw: 10, kind: 'scout', count: 2, spread: 1.2, form: 'line' },
    { x: 20.3, y: 46, yaw: 30, kind: 'scout', count: 1 },
    // More people on the highway in the foreground, as in the picture (off the centre line).
    // Groups of three to five within 70 m of the overlook: single figures read as dots at this distance.
    // Round 4: groups of four and five standing close (spread 1.2-1.3 m; at 0.9 only three of five found room) so that
    // each reads as one group, and men beside the two standing pack horses.
    // (W2c-46) The five on the east half of the road, clear of the loaded cart on the west verge: at verge(22.5, -2.2) they
    // stood before the cart and over its bed from the overlook, and a critic read the cart and the men as one piece that did
    // not sit on the ground.
    { ...verge(23.8, 2.1), yaw: 20, kind: 'scout', count: 5, spread: 1.3 },
    { ...verge(45.5, 1.7), yaw: 210, kind: 'spear', count: 5, spread: 1.3 },
    { ...verge(62, -3.2), yaw: 25, kind: 'scout', count: 5, spread: 1.3 },
    { ...verge(74, 3.4), yaw: 205, kind: 'spear', count: 4, spread: 1.2 },
    // W2c-40: a column of six spearmen, two abreast, coming down the east half of the highway in front of the camp gate,
    // where the road is brightest and nearest the overlook (about 35 m). Single spearmen further up read as people with
    // staffs: a shaft is a pixel wide there. (The man at (30, 2) moved to the west half for them.)
    ...[27.6, 29.3, 31].map(y => ({ ...verge(y, 1.85), yaw: 204, kind: 'spear', count: 2, form: 'line' })),
    { ...verge(29.5, -2.4), yaw: 200, kind: 'scout', count: 1 },
    { ...verge(33, -1.6), yaw: 230, kind: 'scout', count: 2, spread: 0.9, form: 'line' },
    { ...verge(50.5, -2.6), yaw: 200, kind: 'scout', count: 2, spread: 0.9, form: 'line' },
    // Through the town, on both edges of the highway (off its centre line and clear of the awnings and bales).
    { ...verge(68, -3.4), yaw: 30, kind: 'scout', count: 1 },
    { ...verge(92, 3.4), yaw: 200, kind: 'spear', count: 1 },
    { ...verge(110, -3.4), yaw: 25, kind: 'scout', count: 2, spread: 1.2, form: 'line' },
    { ...verge(137, 3.4), yaw: 205, kind: 'scout', count: 1 },
    { ...verge(160, -3.4), yaw: 25, kind: 'spear', count: 1 },
    { ...verge(176, 3.4), yaw: 210, kind: 'scout', count: 2, spread: 1.2, form: 'line' },
    // W2c-35: people at the market stalls on both sides (between the stalls and the road), and carriers along the road
    // through the town.
    { ...verge(98, 3), yaw: 295, kind: 'scout', count: 3, spread: 1.1 },
    { ...verge(109, 3), yaw: 290, kind: 'scout', count: 2, spread: 1.1, form: 'line' },
    { ...verge(102, -3), yaw: 110, kind: 'scout', count: 3, spread: 1.1 },
    { ...verge(126, -3.2), yaw: 25, kind: 'scout', count: 2, spread: 1, form: 'line' },
    { ...verge(152, 3.2), yaw: 205, kind: 'scout', count: 2, spread: 1, form: 'line' },
    { ...verge(196, -3.2), yaw: 25, kind: 'scout', count: 2, spread: 1, form: 'line' },
  ],
  places: [
    { id: 'pack_train', name: '荷馬の列の横', x: 11, y: 54, reach: true },
    { id: 'workshop', name: '作業小屋', x: -4, y: 63, reach: true },
    { id: 'plank_bridge', name: '板橋', x: 18, y: 53, reach: true },
    { id: 'camp_gate', name: '営の門', x: -4.5, y: 42, reach: true },
    { id: 'shrine', name: '社寺', kind: 'shrine', x: -4.5, y: 161.5, reach: true },
    { id: 'paddy_dike', name: '田の畦', x: 35, y: 42, reach: true },
    { id: 'north_town', name: '北の町並み', x: 76, y: 190, reach: true },
  ],
  spawn: { x: -9, y: 0, yaw: 15 },
  // Lighter grass and forest floor than the default olive: with the default the overlook's grass and the wooded
  // slope on the left measured 55 to 90 of 255 against the picture's 98 to 120. The trodden earth darker than the
  // default: with the sun behind the viewer the camp yard measured 143 against the picture's 115.
  // The trodden earth lighter again now that the camp yard is grass: the highway must be the lightest line.
  // Round 4: greener grass, lighter and less yellow earth, a darker and more saturated paddy green: the critic read the
  // picture as flat and ochre, with the road lost in the grass and the paddies pale.
  ground: { grass: [120, 154, 74], forest: [102, 110, 66], paddy: [64, 104, 44], mud: [200, 182, 148], road: [204, 186, 150] },
  meta: {
    title: '府中',
    time: 'golden',
    // The painting is drawn with a wider angle than a 36 degree view: with that the camp filled the lower-left 45 % of
    // the frame and the town looked large and sparse. Wider, from a little further east and turned a little west.
    // Round 4: 1.5 m further west and turned 1 degree west, so that the highway enters the bottom edge near x 330 of
    // 1600 (it entered at the lower-left corner).
    overlook: { east: 6.5, north: 0, height: CAMERA, bearing: 357, pitch: 18, fov: 46 },
    veg_policy: { range: 1500, far: 46000 },
    veg_look: { forms: true, spread: 0.7, light: 1 }, // varied tree silhouettes, per-tree width/brightness spread, foliage light and dark (W2c-33h)
    house_policy: { full_m: 160, swap_m: 220, cap: 80 },
    house_look: { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8 }, // per-kind roof/wall colours, wider house variation, thick textured thatch (W2c-34)
    // A warm afternoon. The picture's light comes from the left back, but the game draws faces turned from the sun
    // dark (no glow on back-lit grass): with the golden preset's sun (bearing 240, 22 degrees up) turned to 310 the
    // town measured 62 of 255 against the picture's 99. Turned the other way to 210 (south-south-west, behind the
    // viewer's left shoulder) and raised to 37 degrees, the town measures 94 and the shadows still fall to the right.
    // Round 3: lift 35 gave the most contrast of four variants (town sd 40 vs 34) with the roofs still lit.
    // Round 4: of -30/35, 0/30, 20/28 and -10/22, 0/30 (sun from the west-south-west) throws the shadows of houses and
    // trees across the road rather than along it, with the road and the town almost as light as at -30/35 (town 106
    // vs 110 of 255, sd 39 for both); the lower sun at -10/22 laid the foreground tree's shadow over the road.
    sun: { turn_deg: 0, lift_deg: 30 },
    // Haze 8 as in map 6: with 5 the far right of the overlook measured 98 against the picture's 115 (now 124).
    air: { haze: 8, mist: 6, cloud: 1.7, cloud_fine: 9, cloud_cover: 1.5, cloud_edge: 4 },
    sky: { heap: 0.55, blue: 2, turn: 225 }, // low cumulus rows and deeper blue sky; turn: which part of the cloud pattern lies north
    // Far blue ranges beyond the north-east ridges, where the valley opens (drawn behind the terrain).
    horizon: [
      // Ranges of different height and bearing, so that their ridges overlap behind the wooded mountain.
      { bearing_deg: 6, width_deg: 34, height_deg: 5, kind: 'range', depth: 0.9 },
      { bearing_deg: 26, width_deg: 36, height_deg: 3.6, kind: 'range', depth: 0.55 },
      { bearing_deg: 46, width_deg: 40, height_deg: 4.6, kind: 'range', depth: 0.7 },
      { bearing_deg: 70, width_deg: 44, height_deg: 2.8, kind: 'range', depth: 0.5 },
    ],
    // At quality step 1, mist fades from 560 m and is gone at 700 m. The three distant hollows alone
    // leave the hills clear. Stack faint wisps closer to the viewer to avoid a single hard edge.
    wisps: [
      { x: -60, y: 760, radius_m: 120, height_m: 8, lift_m: 4, strength: 1 },
      { x: 120, y: 800, radius_m: 140, height_m: 8, lift_m: 3, strength: 1 },
      { x: 300, y: 620, radius_m: 150, height_m: 8, lift_m: 2, strength: 1 },
      ...Array.from({ length: 8 }, (_, i) => ({
        x: 110, y: 520, radius_m: 160, height_m: 1.5, lift_m: (161 + i * 7) / 10, strength: 0.45,
      })),
    ],
    flight: { road: 'kaido', groups: 6, size: [1, 3], speed: 0.9 },
    // Rows closer (0.5 in round 3) and shallower water: the plots read as pale rectangles. W2c-41: deeper again (0.03 ->
    // 0.10). The water meets the bund's slope 8 depths from the last water cell's centre, 0.24 m at 0.03: with a bund of
    // one 2 m cell, each dike showed some 3.5 m of grass and the water sat as small boards inside wide green frames.
    // W2c-46: the water meets its bunds in a hard line (meta.paddy.rim, kamakura-paddy-water.js PADDY_RIM): the far
    // waterlines' faded band read as a blurred, see-through edge from the overlook (two critics of two).
    paddy: { water: true, rows_m: 0.25, depth_m: 0.1, rim: true },
    // The brook holds more of the sky (W2c-33f). No white water: its bed falls 2 in 100 or less, and the one steeper
    // stretch is the drop into the plank bridge's level stretch, which white would only point at.
    water_look: { sky: 0.6 },
    // W2c-35: denser grass and shrub clumps (0.2 before): the foreground and the right read as one smooth lawn.
    fields: {
      density: 0.3, reeds: true, shrubs: true,
      // W2c-42: white-flowering shrubs (utsugi) set by hand, two clumps of three (24.7): on the east verge of the lane
      // below the plank bridge, and on the strip between the highway's east edge and the brook's west stone course.
      // The shrub patches of the wild-flower layer leave the ground from y 26 to y 47 bare, so none grew in the overlook
      // above its bottom edge. Kept within 35 m of the overlook: cells further off are built late (the field layer
      // builds a few cells a frame, nearest first) and were not up 12 s after the map opened.
      shrubs_at: [
        { x: 12.6, y: 28, scale: 1.5 }, { x: 13.6, y: 30.4, scale: 1.4 }, { x: 14.6, y: 32.6, scale: 1.3 },
        { x: 0, y: 28.4, scale: 1.2 }, { x: -0.7, y: 26.3, scale: 1.1 }, { x: 1.5, y: 31.2, scale: 1.1 },
      ],
    },
  },
});

export default MAP;
