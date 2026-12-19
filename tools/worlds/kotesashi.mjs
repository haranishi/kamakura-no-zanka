// Blueprint: Kotesashi-ga-hara, an open grass plain at noon, with mounted columns on the earth roads at both edges.
// Design coordinates: x east, y north (metres), origin under the overlook camera.
//
// The lie of the land: a gently rolling grass plain about 250 m wide runs north for a kilometre between two low wood
// edges. The overlook stands on a rise at its south end, 28 m above the plain. Low knolls dot the plain (the three
// nearest each carry a group of men and a banner); an earth road runs along each wood edge, and a supply base lies at
// the lower right, where the east road passes it. Fields and copses follow, then a band of low wooded hills closes the
// view.
// (The bay beyond those hills is not built: from 28 m up it would only show from several kilometres away.)
const freeze = v => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
};

const PLAIN = 40; // level of the plain
const EYE = PLAIN + 28; // the overlook camera
const BASE = [8, 46, 54, 86]; // the supply base's yard [west, east, south, north]

// The low knolls on the plain [x, y, radius east, radius north, height]: three near ones the overlook looks down on,
// and three far ones that keep the plain rolling. Height over radius stays at 0.25 or less (flanks of 21 degrees at most)
// on the far three. The near three were 5.5, 5 and 5 m: from the overlook only the middle one read as a knoll, and two of
// three critics took the others for part of the rolling ground (W2c-46). At 7.2, 6.5 and 6.5 m their flanks reach 26 to
// 28 degrees on the built ground; it turns to rock only from 38, so their grass and the trees on their skirts stay as they
// were. tests/kotesashi-knolls.test.mjs holds each crest 20 px or more over the plain behind it in the overlook.
const KNOLLS = [
  [-34, 143, 26, 22, 7.2], [-7, 192, 22, 20, 6.5], [18, 252, 24, 21, 6.5],
  [62, 345, 24, 20, 4.5], [-38, 392, 26, 22, 3.5], [30, 520, 30, 24, 5],
];
const [K1, K2, K3] = KNOLLS;
// A point `r` metres from a knoll's centre, `bearing` degrees clockwise from north.
const onKnoll = ([x, y], bearing, r) => [
  Math.round((x + r * Math.sin((bearing * Math.PI) / 180)) * 10) / 10,
  Math.round((y + r * Math.cos((bearing * Math.PI) / 180)) * 10) / 10,
];
// The rock on each near knoll, beside the group that stands on its top.
const KNOLL_ROCKS = [
  onKnoll(K1, 150, 6), onKnoll(K2, 90, 5), onKnoll(K3, 200, 5),
  // (round 1 of W2c-35: the farther three)
  onKnoll(KNOLLS[3], 120, 5), onKnoll(KNOLLS[4], 220, 5), onKnoll(KNOLLS[5], 140, 6),
];

// A line `d` metres to the right of a polyline in its direction of travel (to the left when negative).
// (`d` may be a function of the point's index.)
const beside = (xy, d) =>
  xy.map(([x, y], i) => {
    const [ax, ay] = xy[Math.max(0, i - 1)];
    const [bx, by] = xy[Math.min(xy.length - 1, i + 1)];
    const len = Math.hypot(bx - ax, by - ay), off = typeof d === 'function' ? d(i) : d;
    return [Math.round((x + ((by - ay) / len) * off) * 10) / 10, Math.round((y - ((bx - ax) / len) * off) * 10) / 10];
  });
// Bare trodden earth along a road: the painted road alone is one or two cells wide and fades into the grass. (As the
// class `soil` it grew grass and shrubs: a row of dark bushes down each road.) Its width swells and narrows from bend to
// bend and its edge is soft: at one even width with a hard edge it lay on the plain as a ribbon.
const trodden = (xy, half) => {
  const wide = i => half * (0.78 + 0.5 * Math.abs(Math.sin(i * 1.7 + xy[i][0] * 0.11 + xy[i][1] * 0.07)));
  return { class: 'mud', poly: [...beside(xy, wide), ...beside(xy, i => -wide(i)).reverse()], feather: 2 };
};
// A road's line as the game lays it: the same curve through its points (Hermite, tangents 0.85 of each segment), a
// point about every `step` metres. (Round 1 of W2c-35: the worn earth below follows this curve; laid along the straight
// segments it left the painted road sticking out of a narrow band at the bends.)
const curve = (xy, step = 3) => {
  const tan = xy.map((_, i) => {
    const [ax, ay] = xy[Math.max(0, i - 1)], [bx, by] = xy[Math.min(xy.length - 1, i + 1)], l = Math.hypot(bx - ax, by - ay);
    return [(bx - ax) / l, (by - ay) / l];
  });
  const out = [xy[0]];
  for (let i = 0; i < xy.length - 1; i++) {
    const [x0, y0] = xy[i], [x1, y1] = xy[i + 1], len = Math.hypot(x1 - x0, y1 - y0), m = len * 0.85;
    const n = Math.max(1, Math.round(len / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const a = 2 * t3 - 3 * t2 + 1, b = t3 - 2 * t2 + t, c = -2 * t3 + 3 * t2, d = t3 - t2;
      out.push([
        Math.round((a * x0 + b * tan[i][0] * m + c * x1 + d * tan[i + 1][0] * m) * 10) / 10,
        Math.round((a * y0 + b * tan[i][1] * m + c * y1 + d * tan[i + 1][1] * m) * 10) / 10,
      ]);
    }
  }
  return out;
};
// Worn earth along a road, narrow and ragged: each side swells and narrows on its own, and here and there the grass
// bites in almost to the wheel ruts (`bite` is the share of points where it does). (Round 1 of W2c-35: the reviewer read
// the old west band, 4 to 8 m of pale earth with a smooth edge, as a wide pale road.) `xy` is a curve (see above).
// `base` is a side's mean share of `half`, `floor` the least share it narrows to and `bitten` the share left where
// the grass bites in.
const worn = (xy, half, { bite = 0.2, sway = 0.35, salt = 0, base = 0.8, floor = 0.25, bitten = 0.3 } = {}) => {
  const hash = i => { const v = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453; return v - Math.floor(v); };
  const side = phase => i => {
    let w = base + sway * Math.sin(i * 0.47 + phase) + 0.15 * Math.sin(i * 1.63 + phase * 2.1);
    if (hash(i * 2 + phase) < bite) w *= bitten;
    return half * Math.max(floor, Math.min(1.3, w));
  };
  const right = side(salt + 1), left = side(salt + 4);
  return { class: 'mud', poly: [...beside(xy, right), ...beside(xy, i => -left(i)).reverse()], feather: 1.2 };
};
// The part of a curve between the points nearest `from` and `to`.
const cut = (xy, from, to) => {
  const near = ([px, py]) => xy.reduce((best, [x, y], i) => (Math.hypot(x - px, y - py) < Math.hypot(xy[best][0] - px, xy[best][1] - py) ? i : best), 0);
  return xy.slice(near(from), near(to) + 1);
};

// The west road: up from the south behind the overlook, across the foot of its rise, then north along the west wood
// edge as far as the third knoll. It ends there because the engine places the riding parties of a road by its length
// (it spreads the parties of each direction evenly along it), so that the columns stay on the stretch the overlook sees.
// Round 1 of W2c-35: it winds a little between the picture's points ((-10, 54), (-33, 82), (-61, 141), (-59, 210),
// (-41, 254)): 3 m east of the old straight line at (-40.5, 104), 2 m west of it at (-55, 124), 3.5 m west at (-53.5, 232).
const WEST_ROAD = [
  [52.3, -127], [44, -30], [28, 8], [8, 30], [-6, 46], [-10, 54], [-23, 66], [-33, 82], [-40.5, 104], [-55, 124],
  [-61, 141], [-66, 179], [-59, 210], [-53.5, 232], [-41, 254],
];
// Its continuation north across the far plain.
const NORTH_ROAD = [[-41, 254], [-30, 320], [-22, 420], [-30, 560], [-20, 760], [-10, 1000], [0, 1300]];
// The east road: from the west road behind the overlook, past the supply base, through the east wood and north along
// its edge.
// W2c-41: from the base it comes out of the wood at once, 112 to 170 m from the overlook (it ran in the wood as far as the
// bay, 190 m out, where a rider was ten pixels wide), and winds: north-north-west along the wood's foot (seen a third
// off the line of sight, a column parts into a slanting file), then east across the view at the bay's mouth (riders
// side-on) and north into the bay. Every bend keeps the column off the line of sight, where its riders stack into one.
const EAST_ROAD = [
  [44, -30], [52, 20], [54, 66], [56, 96], [53, 120], [56, 140], [72, 150], [82, 170], [75, 216], [86, 320], [96, 420], [110, 600],
];
const BASE_LANE = [[55.5, 98], [46, 98], [30, 95], [24, 86]];
const WEST_CURVE = curve(WEST_ROAD), NORTH_CURVE = curve(NORTH_ROAD), EAST_CURVE = curve(EAST_ROAD);

// The band of low wooded hills across the far north, and the part of it farther than 1.3 km from the overlook.
const FAR_BAND = [[-2000, 1150], [2000, 1130], [2000, 1440], [-2000, 1460]];
const FAR_FACE = [[-700, 1300], [700, 1300], [700, 1500], [-700, 1500]];
// Two lower hills in front of it, one coming in from each side: seen over one another, the three read as depth. Each one
// behind is higher (a hill lower than the one in front of it hides).
const FAR_WEST = [[-2000, 800], [-330, 790], [-150, 850], [-90, 930], [-150, 1010], [-2000, 1040]];
const FAR_EAST = [[2000, 880], [420, 870], [230, 920], [150, 990], [220, 1070], [2000, 1100]];
// The edges of the two woods beside the plain, from the south (the massifs' sides that face the plain).
const WEST_EDGE = [
  [-64, -400], [-60, 0], [-40, 35], [-34, 55], [-38, 72], [-46, 95], [-60, 120], [-74, 145], [-80, 180], [-75, 215],
  [-58, 255], [-62, 300], [-80, 380], [-130, 460], [-260, 520],
];
const EAST_EDGE = [
  [72, -400], [66, 0], [58, 40], [52, 70], [50, 95], [48, 127], [60, 161], [71, 210], [90, 262], [110, 320], [130, 400],
  [200, 470], [320, 520],
];
// A strip along a wood edge, `out` metres onto the plain and `into` metres under the trees (the plain lies to the right of
// the west edge and to the left of the east edge, going north).
// (`out` and `into` may be functions of the point's index, for a strip that widens and narrows.)
const fringe = (edge, side, out, into) => {
  const xy = edge.slice(1); // from the overlook's rise northwards
  const by = (v, sign) => (typeof v === 'function' ? i => sign * v(i) : sign * v);
  return [...beside(xy, by(out, side)), ...beside(xy, by(into, -side)).reverse()];
};
// A bay cut into a wood edge: a round clearing on the segment from edge[i] to edge[i + 1], at the fraction `t` of it,
// its centre `depth` metres in under the trees (side as for fringe), so that its rim reaches `radius - depth` metres
// out onto the plain.
const bay = (edge, side, i, t, depth, radius) => {
  const [ax, ay] = edge[i], [bx, by] = edge[i + 1], l = Math.hypot(bx - ax, by - ay);
  const x = ax + (bx - ax) * t - side * ((by - ay) / l) * depth, y = ay + (by - ay) * t + side * ((bx - ax) / l) * depth;
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, radius];
};
// An outline of n points round [x, y], for a copse (round from above, not a block).
const ring = (x, y, rx, ry, n = 10, turn = 0) =>
  Array.from({ length: n }, (_, i) => {
    const a = turn + (i * 2 * Math.PI) / n, wobble = 1 + 0.16 * Math.sin(i * 2.4 + x * 0.05);
    return [Math.round((x + Math.cos(a) * rx * wobble) * 10) / 10, Math.round((y + Math.sin(a) * ry * wobble) * 10) / 10];
  });
// A long patch lying across the plain, for a streak of pale pampas grass: half length, half width, turn in degrees
// from east. (The pampas itself is drawn only within 70 m of the viewer; from the overlook the ground colour carries it.)
const streak = (x, y, len, wid, turnDeg) => {
  const c = Math.cos((turnDeg * Math.PI) / 180), s = Math.sin((turnDeg * Math.PI) / 180);
  return Array.from({ length: 12 }, (_, i) => {
    const a = (i * 2 * Math.PI) / 12, wobble = 1 + 0.22 * Math.sin(i * 2.1 + x * 0.07);
    const ex = Math.cos(a) * len * wobble, ey = Math.sin(a) * wid * wobble;
    return [Math.round((x + ex * c - ey * s) * 10) / 10, Math.round((y + ex * s + ey * c) * 10) / 10];
  });
};
// W2c-40: the near five are a fifth to a half wider across (the overlook sees them edge on: 22 m of depth 160 m out is
// about 30 pixels), with a narrower soft edge (see landuse) and a paler colour (see ground).
// W2c-42: all eleven broad and soft again, as in W2c-40. W2c-41 had split the near five into three narrow hard-edged
// strips each (and added a sixth near the knolls); between the cloud shadows they lay on the far plain as rows of thin
// light and dark lines, and all three critics named them as stripes. No critic read either form as pampas: a patch of
// colour on the ground shows no heads. Tried as well and dropped: irregular clumps of gold lobes 55 to 67 brighter than
// the grass round them read as patches of sunlight, and clusters of small silver tufts as smudges of mist. (A pampas
// plume seen from the overlook is a new part, which requirements-web-rework.md leaves out.) Changing the streaks moves
// nearly every tree of the woods: no tree grows on a streak, and the woods draw their trees one after another from one
// random sequence.
const STRAW = [
  [22, 158, 48, 13, 8], [-22, 226, 36, 11, -14], [52, 262, 40, 13, 12], [-8, 302, 56, 16, -6], [44, 392, 44, 13, 18],
  [36, 424, 60, 14, 4], [-22, 484, 46, 12, -10], [70, 498, 34, 10, 10], [10, 566, 56, 14, 6], [-70, 610, 40, 12, -8],
  [90, 640, 44, 12, 10],
];
// Copses on the far plain: [x, y, half width, half depth, height of the swell it stands on].
const COPSES = [
  [-42, 632, 34, 26, 5], [78, 770, 40, 28, 5], [-86, 1068, 50, 30, 4],
  [-250, 690, 36, 26, 4], [176, 706, 34, 24, 4], [306, 836, 38, 26, 3], [-196, 884, 34, 26, 3], [112, 954, 36, 24, 3],
  [-396, 1004, 38, 28, 0], [394, 1064, 36, 26, 0], [-6, 874, 30, 22, 4], [-468, 764, 38, 26, 0], [472, 724, 36, 26, 0],
];

// Bamboo in front of the east wood (round 1 of W2c-35): tall narrow groves [x, y, half width, half depth]. Three (four since W2c-40) stand
// at the back of the bay (see forest.clearings) and two further north between the road and the wood, each at its own
// bearing from the overlook (lined up along the edge, as first set, they read as one pale band). All stand beyond the
// east road as the overlook sees it, so that they hide neither the road nor its riders. (The single broad grove there
// read as one pale mass; the nearer grove south of it stood across the overlook's line to the road at (75, 216).)
// W2c-40: a third grove between the two in the bay, where a pine and a broadleaf of 11 to 12 m stood before the foot of
// the northern one. Seen through the notch in the wood's corner (see forest.clearings), the culms of the bay's groves now
// show under their crowns; the trees between them hid half of that.
const GROVES = [[89, 171, 3.5, 8], [89, 188.5, 3.5, 6], [89, 206, 3.5, 8], [91, 241, 3.5, 8], [97, 284, 4, 10], [124, 400, 3.5, 9]];

// Thickets over the open plain: low bushes standing close enough for their crowns to join, now and then with a small
// tree or pine beside them, set in loose groups with open grass between. (Scattered in ones and fours, of one kind and
// height, they stood on the plain as a pattern of round umbrellas.) The places come from a seeded sequence, so that
// every build sets the same ones; they keep seven metres and more from the roads (a tree on a road stops the build),
// off the knoll tops where the groups stand and out of the bamboo groves.
// Round 1 of W2c-35: the bushes are lower (0.9 to 2.4 m) and the groups keep to the two sides of the plain, with only
// a few single thickets in its middle, so that the plain stays open; lone small trees stand among them.
const PLAIN_BUSHES = (() => {
  let seed = 2607;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const r1 = v => Math.round(v * 10) / 10;
  const keepOff = [
    [-33, 144, 15], [-6, 192, 14], [16, 252, 14], [18, 107, 9], [-12, 119, 8], [30, 100, 10],
    [62, 345, 9], [-38, 392, 9], [30, 520, 9],
    // (W2c-40: a thicket 30 m behind the first knoll stood among the heads of its men on foot.)
    [-30, 174, 5],
  ];
  const offRoad = (x, y) => [WEST_ROAD, NORTH_ROAD, EAST_ROAD, BASE_LANE].every(xy => xy.every(([bx, by], i) => {
    if (i === 0) return true;
    const [ax, ay] = xy[i - 1], ux = bx - ax, uy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy)));
    return Math.hypot(x - ax - ux * t, y - ay - uy * t) >= 7;
  }));
  const inGrove = (x, y) => GROVES.some(([gx, gy, a, b]) => ((x - gx) / (a + 2)) ** 2 + ((y - gy) / (b + 2)) ** 2 < 1);
  const clear = (x, y) => offRoad(x, y) && !inGrove(x, y) && !keepOff.some(([kx, ky, r]) => Math.hypot(x - kx, y - ky) < r)
    && !(x > BASE[0] - 6 && x < BASE[1] + 6 && y > BASE[2] - 6 && y < BASE[3] + 6);
  const out = [];
  const thicket = (x, y) => {
    const count = 4 + Math.floor(rnd() * 5), rx = 1.4 + rnd() * 1.4, ry = 1.1 + rnd() * 1, turn = rnd() * Math.PI;
    for (let k = 0; k < count; k++) {
      const a = rnd() * Math.PI * 2, far = Math.sqrt(rnd());
      const ex = Math.cos(a) * rx * far, ey = Math.sin(a) * ry * far;
      const bx = x + ex * Math.cos(turn) - ey * Math.sin(turn), by = y + ex * Math.sin(turn) + ey * Math.cos(turn);
      const height = 0.9 + rnd() * 1.5, kind = rnd() < 0.6 ? 'deciduous' : 'evergreen';
      const bush = { species: kind, x: r1(bx), y: r1(by), height: r1(height), crown: r1(Math.max(0.7, height * 0.55)) };
      if (clear(bx, by)) out.push(bush);
    }
    const pick = rnd(), a = rnd() * Math.PI * 2, tall = rnd();
    if (pick < 0.15) { // a pine or a small tree standing over it
      const tx = x + Math.cos(a) * (rx + 1.2), ty = y + Math.sin(a) * (ry + 1.2), pine = pick < 0.08;
      const height = pine ? 4.5 + tall * 3 : 3.5 + tall * 2.5;
      const crown = r1(height * (pine ? 0.3 : 0.38));
      if (clear(tx, ty)) out.push({ species: pine ? 'pine' : 'deciduous', x: r1(tx), y: r1(ty), height: r1(height), crown });
    }
  };
  // On the skirts of the knolls.
  for (let i = 0; i < 16; i++) {
    const [kx, ky, a, b] = KNOLLS[i % KNOLLS.length];
    const turn = rnd() * Math.PI * 2, far = 0.7 + rnd() * 0.7;
    thicket(kx + Math.sin(turn) * a * far, ky + Math.cos(turn) * b * far);
  }
  // In loose groups along the two sides of the plain (the east side widens with the wood's edge further north).
  for (let g = 0; g < 12; g++) {
    const gy = 104 + rnd() * 440, west = rnd() < 0.5, n = 2 + Math.floor(rnd() * 3);
    const gx = west ? -50 + rnd() * 30 : 38 + rnd() * 30 + Math.max(0, gy - 200) * 0.08;
    for (let k = 0; k < n; k++) thicket(gx + (rnd() - 0.5) * 26, gy + (rnd() - 0.5) * 34);
  }
  // A few single thickets in the middle.
  for (let k = 0; k < 4; k++) thicket(-14 + rnd() * 40, 130 + rnd() * 380);
  // Lone small trees, most of them towards the sides.
  for (let k = 0; k < 16; k++) {
    const y = 110 + rnd() * 430, side = rnd();
    const x = side < 0.4 ? -55 + rnd() * 30 : side < 0.8 ? 40 + rnd() * 28 + Math.max(0, y - 200) * 0.08 : -10 + rnd() * 30;
    const kind = rnd(), height = 3.5 + rnd() * 3;
    const species = kind < 0.4 ? 'pine' : kind < 0.8 ? 'deciduous' : 'evergreen';
    if (clear(x, y)) out.push({ species, x: r1(x), y: r1(y), height: r1(height), crown: r1(height * (species === 'pine' ? 0.3 : 0.36)) });
  }
  return out;
})();

export const MAP = freeze({
  id: 'kotesashi',
  title: '小手指原',
  seed: 2607,
  grid: {
    west: -700,
    east: 700,
    south: -130,
    north: 1500,
    cell: 2,
    minHeight: 0,
    maxHeight: 120,
    // The whole plain, from the overlook's rise to the far fields (the draft stopped at 640 m, half way up it).
    walk: [-260, 260, -100, 1100],
  },
  terrain: [
    { op: 'plane', height: PLAIN },
    { op: 'noise', amp: 1.6, wave: 170, octaves: 2 },
    // The rise the overlook stands on. (At the draft's 46 m radius its flanks were 38 to 41 degrees: a ring of rock.)
    { op: 'mound', at: [-14, -6], radius: [70, 66], rot: 0, height: 24, shape: 'cos' },
    ...KNOLLS.map(([x, y, rx, ry, h]) => ({ op: 'mound', at: [x, y], radius: [rx, ry], rot: 0, height: h, shape: 'cos' })),
    // Broad swells and two shallow hollows, lying across the plain: bands of lighter and darker grass toward the far end.
    // (At 2 to 3 m high the plain read as flat from the overlook; flanks stay under 10 degrees.)
    ...[
      [20, 160, 60, 30, 3.2], [-10, 300, 70, 34, 3.8], [40, 420, 80, 40, 4.4], [-20, 480, 60, 36, 3.8],
      [56, 268, 46, 26, 2.8], [-30, 232, 40, 22, 2.4],
      [30, 210, 40, 24, -2.2], [10, 360, 50, 30, -2.8],
    ].map(([x, y, rx, ry, h]) => ({ op: 'mound', at: [x, y], radius: [rx, ry], rot: 0, height: h, shape: 'cos' })),
    // Low wooded rises on both sides of the plain; their foot is the wood edge. They end 400 to 550 m out, where the
    // plain opens into fields and copses across the whole width of the overlook (with the woods running on to 1 km,
    // the far country showed only as a slot between two walls of trees). The west edge follows the west road
    // ten to fifteen metres off; the east edge comes in behind the supply base, so the east road runs in the wood from
    // the base to the open ground near (75, 216), where the overlook sees it again.
    { op: 'massif', poly: [[-2000, -400], ...WEST_EDGE, [-2000, 560]], slope: 7, cap: 12, round: 40 },
    { op: 'massif', poly: [[2000, -400], ...EAST_EDGE, [2000, 560]], slope: 7, cap: 12, round: 40 },
    // The hills that close the view: a low one from each side, and the band behind them.
    { op: 'massif', poly: FAR_WEST, slope: 12, cap: 26, round: 40, relief: { amp: 8, wave: 180 } },
    { op: 'massif', poly: FAR_EAST, slope: 12, cap: 22, round: 40, relief: { amp: 7, wave: 160 } },
    { op: 'massif', poly: FAR_BAND, slope: 16, cap: 52, round: 50, relief: { amp: 14, wave: 240 } },
    // A swell under each copse of the far plain: its crowns stand as a dome, not as a slab with a flat top.
    ...COPSES.filter(c => c[4] > 0).map(([x, y, rx, ry, h]) => ({
      op: 'mound', at: [x, y], radius: [rx * 1.5, ry * 1.5], rot: 0, height: h, shape: 'cos',
    })),
    // The supply base's yard.
    { op: 'flat', rect: BASE, height: PLAIN, blend: 6 },
  ],
  roads: [
    { id: 'west_road', name: '西の道', kind: 'kaido', width: 3, xy: WEST_ROAD },
    { id: 'north_road', name: '北への道', kind: 'kaido', width: 3, xy: NORTH_ROAD },
    // W2c-40: the east road in two, so that its riders ride only the northern part (the engine spreads a road's columns
    // over its whole length). 2.8 m wide: from 3 m the engine sets riders two abreast. See horses.riders.
    // W2c-41: parted at (54, 66), in the wood beside the base and out of the frame, where a column shrinks away at the end
    // of its road (from the bay's south end, as before, the columns would miss the stretch that now leaves the wood).
    { id: 'east_road', name: '東の道', kind: 'kaido', width: 2.8, xy: EAST_ROAD.slice(0, 3) },
    // W2c-46: parted again at (86, 320), 330 m out by the far wood, so that the riders ride only the 267 m the overlook sees
    // (on the whole 560 m a column came every 68 m, and at times none rode the near stretch). The two parts make the same
    // roadway: the built trees stand where they stood (eight of them lower by under 1 cm, on the ground at the joint).
    { id: 'east_road_north', name: '東の道', kind: 'kaido', width: 2.8, xy: EAST_ROAD.slice(2, 10) },
    { id: 'east_road_far', name: '東の道', kind: 'kaido', width: 2.8, xy: EAST_ROAD.slice(9) },
    { id: 'base_lane', name: '拠点の入り口', kind: 'trail', width: 2.5, xy: BASE_LANE },
  ],
  landuse: [
    // Streaks of pale pampas grass along the swells (before the road bands, which lie over them).
    // (W2c-40: a soft edge of 3.5 m; at 7 m a streak faded from its middle and read as light on a swell.)
    ...STRAW.map(([x, y, len, wid, turn]) => ({ class: 'sand', poly: streak(x, y, len, wid, turn), feather: 3.5 })),
    // Bare trodden earth round the sheds and the awning; the corners of the yard keep their grass (the whole yard as
    // bare earth was one pale brown slab in the overlook's corner). Grass grows on the class `soil`, not on `mud`.
    { class: 'mud', poly: [[13, 60], [26, 57], [40, 60], [44, 70], [43, 81], [33, 85], [20, 84], [13, 76]], feather: 4 },
    // Round 1 of W2c-35 made the west road narrow and ragged (see worn): the reviewer had read it as a wide pale band.
    // Round 2: at 1.5 to 1.9 m a side it faded into the grass in the overlook, so each side now averages about 2.35 m
    // and narrows to no less than 1.4 m where the grass bites in (a bite takes at most 0.95 m, under half the road's
    // width). The ragged edge and the windings stay.
    worn(cut(WEST_CURVE, [52.3, -127], [-33, 82]), 2.35, { salt: 1, base: 1, sway: 0.18, floor: 0.6, bitten: 0.6 }),
    worn(cut(WEST_CURVE, [-33, 82], [-41, 254]), 2.35, { salt: 2, base: 1, sway: 0.18, floor: 0.6, bitten: 0.6 }),
    worn(cut(NORTH_CURVE, [-41, 254], [-22, 420]), 2.3, { salt: 3, base: 1, sway: 0.18, floor: 0.6, bitten: 0.6 }),
    // The east road: ragged in the wood by the supply base; from where it leaves the wood beside the base (W2c-41; the
    // bay before) to the north an even, wider strip of earth, so that it reads at 230 m and more (the reviewer could
    // hardly see it).
    worn(cut(EAST_CURVE, [44, -30], [54, 66]), 2, { bite: 0.1, salt: 4 }),
    worn(cut(EAST_CURVE, [54, 66], [110, 600]), 2.8, { bite: 0, sway: 0.12, salt: 5 }),
    // The lane into the yard, and the path its men have worn from the yard to the group in the field.
    trodden(BASE_LANE, 1.6),
    trodden([[24, 88], [21, 96], [18, 104]], 1.1),
    // Rock on the near knolls. (W2c-42: none under the foreground boulders any more. That disc lay in the cloud shadow,
    // greyer than the grass and as dark, and a critic read it with the three small stones on it as grey flat blots stuck
    // on the ground; see works.rocks.)
    { class: 'rock', circle: [...KNOLL_ROCKS[0], 3], feather: 1 },
    { class: 'rock', circle: [...KNOLL_ROCKS[1], 2.2], feather: 1 },
    { class: 'rock', circle: [...KNOLL_ROCKS[2], 2.2], feather: 1 },
    { class: 'rock', circle: [...KNOLL_ROCKS[3], 2], feather: 1 },
    { class: 'rock', circle: [...KNOLL_ROCKS[4], 2], feather: 1 },
    { class: 'rock', circle: [...KNOLL_ROCKS[5], 2.2], feather: 1 },
    // Far fields between the plain and the hill band (colour only at this distance).
    ...[
      [-60, 700], [10, 720], [70, 690], [-40, 820], [40, 860], [-80, 940], [0, 980], [80, 1000], [-320, 640], [-220, 760],
      [-360, 880], [180, 620], [260, 760], [360, 900], [200, 1040], [-260, 1060],
    ].map(([x, y]) => ({
      class: 'soil',
      rect: [x, x + 60, y, y + 50],
    })),
    // The far face of the hill band is wooded in colour only (see forest.clearings).
    { class: 'forest', poly: FAR_FACE, feather: 10 },
  ],
  forest: {
    regions: [
      // Round 1 of W2c-35: pines and cedars standing in the edge of both woods, set before the woods themselves so that
      // they find room (see below: set after them, hardly any did). Their spires break the line of round crowns the
      // reviewer read as a wall. The west strip begins at (-38, 72): nearer, tall cones filled the lower left of the
      // frame. The east strip begins north of the bay (see clearings): tall trees south of it stood across the
      // overlook's line to the east road.
      { where: fringe(WEST_EDGE.slice(3), 1, 3, 16), density: 45, mix: { pine: 3, cedar: 2 }, height: [12, 21] },
      { where: fringe(EAST_EDGE.slice(6), -1, 3, 16), density: 45, mix: { pine: 3, cedar: 2 }, height: [12, 21] },
      // (At 12 to 22 m the trunks of the edge trees showed above the low trees before them, a row of bare posts.)
      { where: 'massifs', density: 230, mix: { pine: 3, deciduous: 4, evergreen: 2 }, height: [10, 18] },
      // Taller pines and cedars meant to stand singly above the round crowns, where each wood lay as one even mass.
      // Hardly any find room: the wood's own trees already stand as close as trees may.
      { where: 'massifs', density: 22, mix: { pine: 3, cedar: 2 }, height: [19, 26] },
      // Outliers of the two woods on the plain, a little way off each road: the edge does not run as one line.
      // (Kept low and off the near ground: a clump of 12 m trees at (-38, 116) stood before the first knoll's group.)
      // Round 1 of W2c-35: pines and cedars among them, and three more outliers further north.
      // (W2c-40: the first at (-46, 212), from (-48, 176): there its trees stood just behind the first knoll's riders.)
      ...[
        [-46, 212, 6], [-40, 222, 7], [-22, 282, 7], [-48, 346, 8], [62, 250, 6], [58, 300, 6], [84, 440, 7], [40, 150, 6],
        [-50, 300, 5], [-76, 402, 6], [124, 446, 7],
      ].map(([x, y, r], k) => ({
        where: ring(x, y, r, r * 0.8, 8, k),
        density: 420,
        mix: { deciduous: 2, evergreen: 1, pine: 2, cedar: 1 },
        height: [4, 10],
      })),
      // Stands of tall cedar inside the two woods (see above: few are set).
      ...[
        [150, 150, 30, 40], [128, 322, 26, 34], [190, 250, 28, 30], [-132, 196, 30, 44], [-112, 62, 26, 30], [-150, 330, 30, 36],
      ].map(([x, y, rx, ry], k) => ({ where: ring(x, y, rx, ry, 10, k), density: 50, mix: { cedar: 1 }, height: [17, 24] })),
      // Tall conifers behind the supply base, as in the picture (see above: few are set).
      { where: ring(72, 86, 13, 27, 10, 0.4), density: 230, mix: { cedar: 3, pine: 2 }, height: [13, 20] },
      // (The small woods on the flanks of the farther knolls are authored trees since round 1 of W2c-35, see trees.)
      // Copses on the far plain.
      ...COPSES.map(([x, y, rx, ry], k) => ({
        where: ring(x, y, rx, ry, 10, k),
        density: 200,
        mix: [{ deciduous: 3, evergreen: 2 }, { deciduous: 3, pine: 2 }, { deciduous: 3, pine: 1, evergreen: 2 }][k % 3],
        height: [8, 19],
      })),
      // Low trees along the wood edges and round the copses. Without them the tall trees of a wood stand on the plain as
      // a wall of bare trunks, and a copse as a slab on posts. Round 1 of W2c-35: pines among them, and the strip
      // reaches two to six metres onto the plain instead of an even four.
      {
        where: fringe(WEST_EDGE, 1, i => 2 + 4 * Math.abs(Math.sin(i * 1.3 + 1)), 8),
        density: 320,
        mix: { deciduous: 3, evergreen: 2, pine: 2 },
        height: [4, 12],
      },
      {
        where: fringe(EAST_EDGE, -1, i => 2 + 4 * Math.abs(Math.sin(i * 1.3 + 2)), 8),
        density: 320,
        mix: { deciduous: 3, evergreen: 2, pine: 2 },
        height: [4, 12],
      },
      // Bushes outside those, onto the plain: the wood's edge steps down to the grass. (Round 1 of W2c-35: five to ten
      // metres out, changing along the edge, instead of an even eight.)
      { where: fringe(WEST_EDGE, 1, i => 5 + 5 * Math.abs(Math.sin(i * 0.9 + 1)), -3), density: 600, mix: { deciduous: 3, evergreen: 2 }, height: [2, 5] },
      { where: fringe(EAST_EDGE, -1, i => 5 + 5 * Math.abs(Math.sin(i * 0.9 + 2)), -3), density: 600, mix: { deciduous: 3, evergreen: 2 }, height: [2, 5] },
      ...COPSES.map(([x, y, rx, ry], k) => ({
        where: ring(x, y, rx + 7, ry + 6, 12, k + 0.3),
        density: 110,
        mix: { deciduous: 3, evergreen: 1 },
        height: [3, 7],
      })),
      // Lone trees and bushes on the open plain.
      { where: 'rest', density: 0.3, mix: { deciduous: 2, pine: 2, evergreen: 1 }, height: [4, 9] },
    ],
    clearings: [
      { rect: [4, 50, 50, 90] },
      [-14, -6, 50],
      // Beyond 1.3 km the wood would be drawn as dark dots; the forest ground colour carries it.
      FAR_FACE,
      // Round 1 of W2c-35: bays in both wood edges, so that the edge does not run as one wall of crowns.
      // Each reaches seven to ten metres onto the plain, through the low trees and bushes before the edge (a bay that
      // stopped at the edge lay behind them, unseen); those in the east edge keep clear of the bamboo groves.
      bay(WEST_EDGE, 1, 5, 0.5, 2, 10), bay(WEST_EDGE, 1, 7, 0.55, 3, 13), bay(WEST_EDGE, 1, 9, 0.45, 2, 11),
      bay(WEST_EDGE, 1, 11, 0.35, 3, 14), bay(WEST_EDGE, 1, 12, 0.55, 4, 15),
      bay(EAST_EDGE, -1, 8, 0.66, 3, 8), bay(EAST_EDGE, -1, 9, 0.72, 3, 9), bay(EAST_EDGE, -1, 10, 0.4, 4, 11),
      // The bay that shows the east road where it leaves the wood: from the overlook the line to the road at (75, 216)
      // runs along the wood's edge, so its trees, the low trees and bushes before them and the bamboo that stood there
      // hid the road and its riders. Cleared from the bushes before the edge to the bamboo beyond the road (four to ten
      // metres past it), between y 132 and 245.
      [[44, 134], [62, 132], [87, 136], [89, 152], [85, 162], [86, 182], [85, 197], [85, 216], [86, 233], [66, 245], [59, 224], [52, 192], [46, 162]],
      // W2c-40: a notch through the wood's corner behind the supply base, between the overlook's lines to (78, 128) and to
      // (92, 215). The pines and tall trees of that corner (10 to 18 m, 95 to 150 m out) stood across those lines and hid
      // the bay: the stretch of the east road that runs across the view there (where a column shows its horses side by side
      // rather than one behind the other) and the foot of the bamboo at the back of the bay. Both critics saw one dot on
      // that road.
      // (Its north side overlaps the bay: a sliver left between the two grew a 13 m tree before the road.)
      // W2c-41: six metres further west, to the bushes before the wood's edge: the road now leaves the wood in the notch,
      // and the low trees of the edge (4 to 12 m) stood on the overlook's lines to its foot.
      [[41, 84], [54, 82], [60, 92], [67, 104], [73, 114], [79.5, 124], [87, 138], [62, 136], [44, 134], [41, 116], [40, 98]],
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  // Bamboo at the right of the plain, in front of the east wood beside the east road (set back in the wood, as in the
  // draft, it stood behind the edge trees and did not show). The forest's trees keep out of a grove. Round 1 of W2c-35:
  // tall narrow groves (see GROVES) instead of one broad grove and a nearer one.
  bamboo: GROVES.map(([x, y, a, b], k) => ({ where: ring(x, y, a, b, 10, k * 0.3), density: 900, height: [13, 18], radius: [1, 2] })),
  trees: [
    // A small tree and bushes on each near knoll, by its rocks (trees of 6 to 7 m stood over the groups like parasols).
    // (W2c-40: moved off to the sides of the groups, which stand in a row across each knoll top; see horses.standing.)
    { species: 'deciduous', x: -50, y: 150, height: 4.2, crown: 2.2 }, { species: 'pine', x: -17, y: 147, height: 4.6, crown: 1.6 },
    { species: 'evergreen', x: -51, y: 146.5, height: 2.2, crown: 1.2 },
    { species: 'deciduous', x: -47.5, y: 151.5, height: 1.8, crown: 1 },
    { species: 'deciduous', x: -28, y: 197, height: 4, crown: 2 }, { species: 'evergreen', x: -26, y: 191.5, height: 2, crown: 1.1 },
    { species: 'deciduous', x: -3.2, y: 194.6, height: 1.7, crown: 1 },
    { species: 'deciduous', x: 3, y: 257.5, height: 4.4, crown: 2.2 }, { species: 'pine', x: 30, y: 256, height: 4.2, crown: 1.5 },
    { species: 'evergreen', x: 1, y: 254, height: 2.1, crown: 1.1 },
    { species: 'deciduous', x: 31, y: 250, height: 1.8, crown: 1 },
    // Round 1 of W2c-35: more bushes by the rocks of the near knolls, and on each farther knoll (whose small woods were
    // a forest region of eight or so trees of 5 to 11 m) one or two small trees with bushes by its rocks.
    { species: 'evergreen', x: -19, y: 139, height: 1.6, crown: 1 }, { species: 'deciduous', x: -33.5, y: 136, height: 1.4, crown: 0.9 },
    { species: 'deciduous', x: -0.5, y: 189.6, height: 1.5, crown: 1 }, { species: 'pine', x: -24, y: 203, height: 3.6, crown: 1.3 },
    { species: 'evergreen', x: 19.5, y: 245.2, height: 1.4, crown: 0.9 },
    { species: 'deciduous', x: 56, y: 349, height: 4.5, crown: 2.2 }, { species: 'pine', x: 67.5, y: 349.5, height: 4, crown: 1.4 },
    { species: 'evergreen', x: 68.5, y: 341, height: 1.8, crown: 1.1 }, { species: 'deciduous', x: 64.5, y: 340, height: 1.5, crown: 1 },
    { species: 'pine', x: -44, y: 396, height: 4.5, crown: 1.6 },
    { species: 'evergreen', x: -43.5, y: 387.5, height: 1.7, crown: 1 }, { species: 'deciduous', x: -40, y: 385.5, height: 1.4, crown: 0.9 },
    { species: 'deciduous', x: 24, y: 525, height: 5, crown: 2.4 }, { species: 'pine', x: 37, y: 524.5, height: 4.5, crown: 1.6 },
    { species: 'evergreen', x: 36.5, y: 512.5, height: 1.8, crown: 1.1 }, { species: 'deciduous', x: 31.5, y: 513, height: 1.5, crown: 1 },
    // Round 1 of W2c-35: single pines and cedars just out from the wood edges, outliers of the woods.
    { species: 'pine', x: -50, y: 200, height: 11, crown: 3 }, { species: 'pine', x: -54, y: 300, height: 12, crown: 3.2 },
    { species: 'cedar', x: -64, y: 352, height: 14, crown: 2.6 }, { species: 'cedar', x: -96, y: 436, height: 15, crown: 2.8 },
    { species: 'pine', x: 40, y: 236, height: 11, crown: 3 }, { species: 'cedar', x: 50, y: 300, height: 13, crown: 2.5 },
    { species: 'pine', x: 74, y: 372, height: 12, crown: 3.2 }, { species: 'cedar', x: 84, y: 450, height: 14, crown: 2.6 },
    // Round the supply base: a copse between the plain and the yard, and the tops of trees below the overlook's
    // lower right edge. (Kept low: at 12 to 14 m their crowns hid the yard and the group with the banner above it.)
    // W2c-42: ten of the trees and bushes round the base (here and below) stand an eighth of a metre off round numbers
    // (5.125 and the like). The crown's form is picked from the position, and those ten had drawn the warped forms (five
    // umbrellas, three twins, two leaning): 50 to 80 m below the overlook, a twin's second head and the warped rims read as
    // leaves torn and see-through (all three critics, at about (890, 565)). Where they stand now each has one of the three
    // plain forms (so has the first of the clump below, an oval before, moved for another reason).
    { species: 'deciduous', x: 5.125, y: 74, height: 10, crown: 6.2 }, { species: 'evergreen', x: 2, y: 66.125, height: 9, crown: 5 },
    { species: 'deciduous', x: 2.875, y: 57, height: 8, crown: 4.2 }, { species: 'evergreen', x: 9.125, y: 88, height: 8, crown: 3.8 },
    { species: 'deciduous', x: 28, y: 103, height: 7, crown: 6.5 }, { species: 'evergreen', x: 34, y: 97.875, height: 6.5, crown: 5.6 },
    { species: 'deciduous', x: 48, y: 60, height: 11, crown: 5.5 },
    // (W2c-41: the first 5 m high with a crown of 3.2, from 8 and 4.5. Only its top showed, cut by the frame's lower edge
    // over the yard, and two critics read that rim as torn and see-through; now it stays below the frame.)
    { species: 'deciduous', x: 22, y: 42, height: 5, crown: 3.2 }, { species: 'deciduous', x: 38, y: 44, height: 9, crown: 4.8 },
    // A clump before the base's west corner and one at its south-east corner: from the overlook the yard lies between
    // crowns, as in the picture, and not on open grass. (West of x 8, so that the hut and the awning stay in view; six
    // metres and more from the east road and from the west road, which crosses below the overlook.)
    // (W2c-41: the first at (3.5, 49) with a crown of 5.4, from (5, 50) and 6: its crown lay over the hut's roof, and a
    // critic read the roof through the crown's rim as see-through.)
    // (W2c-42: without the evergreen of 9 m at (7, 44). Its crown came into the frame's lower edge over the hut's roof at
    // 52 m, where the near and the middle drawing of a crown hand over, and a critic read its rim as torn and see-through.
    // With it gone, the rim of the first lay on the hut's west end, holed with the pale thatch: now at (2, 49.5), a metre
    // and a half further west, it ends 20 pixels short of the hut, over the yard's earth.)
    { species: 'deciduous', x: 2, y: 49.5, height: 11, crown: 5.4 }, { species: 'deciduous', x: 1, y: 52.875, height: 10, crown: 5.5 },
    { species: 'pine', x: -1, y: 59, height: 9, crown: 4 },
    { species: 'deciduous', x: 44, y: 49, height: 11, crown: 6 }, { species: 'evergreen', x: 45, y: 55, height: 8, crown: 4.6 },
    // Bushes at the feet of the trees beside the yard (their bare trunks stood on the grass like posts).
    { species: 'evergreen', x: -3.125, y: 64.875, height: 3.5, crown: 3 }, { species: 'deciduous', x: 6.125, y: 69.125, height: 4, crown: 3.4 },
    { species: 'evergreen', x: 4, y: 79.875, height: 3.5, crown: 3 }, { species: 'deciduous', x: 8, y: 53, height: 3.2, crown: 2.8 },
    { species: 'deciduous', x: 29.875, y: 100, height: 3.6, crown: 3.2 }, { species: 'evergreen', x: 26, y: 105, height: 3.2, crown: 2.8 },
    // W2c-40: low trees and bushes in the notch through the wood's corner (see forest.clearings), each one and a half
    // metres or more under the overlook's lines to the bay's road and bamboo: 7 to 8 m by the wood's edge, 5 to 6.5 m
    // in the middle, bushes of 2.2 to 2.4 m by the road where the lines come down. Cleared bare, the corner left a wide
    // open lawn at the lower right where the wood had stood beside the plain.
    // W2c-41: the road leaves the wood here (see EAST_ROAD). West of it, on the lines to its foot, only bushes; east of it
    // the low trees stay, a metre and a half under the lines to the bay.
    { species: 'deciduous', x: 47.5, y: 86, height: 5, crown: 2.6 }, { species: 'evergreen', x: 50, y: 95, height: 2.4, crown: 1.4 },
    { species: 'deciduous', x: 47.5, y: 104, height: 2.6, crown: 1.5 }, { species: 'evergreen', x: 44.5, y: 112, height: 2.6, crown: 1.5 },
    { species: 'deciduous', x: 47, y: 121, height: 2.8, crown: 1.6 }, { species: 'evergreen', x: 43.5, y: 96, height: 3, crown: 1.7 },
    { species: 'deciduous', x: 48.5, y: 129, height: 2.4, crown: 1.4 }, { species: 'deciduous', x: 42.5, y: 124, height: 3, crown: 1.7 },
    { species: 'deciduous', x: 60.5, y: 112, height: 5.5, crown: 2.4 }, { species: 'deciduous', x: 58, y: 121, height: 5, crown: 2.2 },
    { species: 'evergreen', x: 59.5, y: 128, height: 4.5, crown: 2 }, { species: 'evergreen', x: 60, y: 104, height: 4.2, crown: 1.9 },
    { species: 'deciduous', x: 65, y: 116, height: 2.4, crown: 1.3 }, { species: 'evergreen', x: 66, y: 121, height: 2.2, crown: 1.2 },
    { species: 'deciduous', x: 66, y: 126, height: 2.4, crown: 1.3 },
    ...PLAIN_BUSHES,
  ],
  // The small thatched hut at the supply base's south-west corner, its front to the yard. A gable hut as in the picture
  // (W2c-36): the hip cottage (koya) has a ridge of under 3 m on an 8.4 m roof at 52 degrees, and two critics read its
  // grey roof from the overlook as a see-through triangle; with the gable the end wall shows and the hut reads as a hut.
  // (W2c-41: turned to yaw 0, from 90. Side-on, the thatch slope was a thin pale sliver over the yard that two critics read
  // as half see-through; now its broad slope faces the overlook. At 45 its pad met the bamboo fence west of it.)
  houses: {
    forms: true, // W2c-34: deep-eaved house shapes made in code (tools/lib/map-house-forms.mjs)
    roofs: { koya_c: 'thatch' },
    list: [['koya_c', 14, 60, 0]],
  },
  sets: {
    schema: 'kz-sets/0.1',
    items: [
      // The supply base: two long thatched sheds with bales and a white awning with bales (its hut is in houses).
      { type: 'shed', x: 24, y: 73, yaw: 180, size: [10, 4.5], roof: 'thatch' },
      { type: 'bales', x: 24, y: 70.5, count: 32, yaw: 90 },
      { type: 'shed', x: 38, y: 78, yaw: 200, size: [9, 4.5], roof: 'thatch' },
      { type: 'bales', x: 37, y: 75.5, count: 24, yaw: 110 },
      { type: 'tent', style: 'awning', x: 28, y: 62, yaw: 0, size: [5, 4] },
      { type: 'bales', x: 29.5, y: 59.5, count: 18 },
      { type: 'bales', x: 34, y: 67, count: 12, yaw: 20 },
      // Round 1 of W2c-35: two more stacks, by the west fence and in the yard's east corner.
      { type: 'bales', x: 13, y: 79, count: 14, yaw: 0 },
      { type: 'bales', x: 41.5, y: 61, count: 10, yaw: 70 },
      { type: 'banner', x: 17, y: 73.5, height: 5 },
      { type: 'banner', x: 35, y: 90, height: 5 },
      { type: 'banner', x: 41, y: 69, height: 5 },
      // Banners with the groups on the knolls and in the field (at 8 m they stood over the men as thin white posts).
      { type: 'banner', x: -31.5, y: 144, height: 6 },
      { type: 'banner', x: -5.5, y: 193, height: 6 },
      { type: 'banner', x: 18, y: 253, height: 6 },
      { type: 'banner', x: -11, y: 120, height: 6 },
      { type: 'banner', x: 19.5, y: 108, height: 6 },
      // Round 1 of W2c-35: with the groups on two of the farther knolls.
      { type: 'banner', x: 63.5, y: 347, height: 6 },
      { type: 'banner', x: -35.5, y: 393.5, height: 6 },
    ],
    walls: [
      { type: 'bamboo_fence', xy_m: [[9, 56], [9, 84], [20, 88]] },
      { type: 'bamboo_fence', xy_m: [[28, 89], [45, 86], [46, 64]] },
      { type: 'bamboo_fence', xy_m: [[44, 56], [20, 55]] },
    ],
  },
  works: {
    schema: 'kz-works/0.1',
    rocks: [
      // W2c-42: five stones of 1.3 to 2.9 m on a disc of 3.2 m, from three of 1 to 2.2 m on 2.5 m. In the cloud shadow
      // that lies on them when the overlook is taken, three low stones on their grey disc (see landuse) read as grey flat
      // blots stuck on the ground; larger, the stones show their faces and stand up from the grass.
      { id: 'foreground_rocks', shape: 'disc', x: -7, y: 68, radius: 3.2, count: 5, size_m: [1.3, 2.9] },
      { id: 'knoll1_rocks', shape: 'disc', x: KNOLL_ROCKS[0][0], y: KNOLL_ROCKS[0][1], radius: 2.4, count: 4, size_m: [1, 2.4] },
      { id: 'knoll2_rocks', shape: 'disc', x: KNOLL_ROCKS[1][0], y: KNOLL_ROCKS[1][1], radius: 1.8, count: 3, size_m: [0.8, 1.8] },
      { id: 'knoll3_rocks', shape: 'disc', x: KNOLL_ROCKS[2][0], y: KNOLL_ROCKS[2][1], radius: 1.8, count: 3, size_m: [0.8, 1.8] },
      // Round 1 of W2c-35: rocks on the farther knolls too.
      { id: 'knoll4_rocks', shape: 'disc', x: KNOLL_ROCKS[3][0], y: KNOLL_ROCKS[3][1], radius: 2, count: 3, size_m: [0.7, 1.9] },
      { id: 'knoll5_rocks', shape: 'disc', x: KNOLL_ROCKS[4][0], y: KNOLL_ROCKS[4][1], radius: 2, count: 3, size_m: [0.7, 1.7] },
      { id: 'knoll6_rocks', shape: 'disc', x: KNOLL_ROCKS[5][0], y: KNOLL_ROCKS[5][1], radius: 2.2, count: 4, size_m: [0.7, 2] },
    ],
  },
  horses: {
    // Round 1 of W2c-35: columns of seven or eight on the west road and four of five or six on the east road, riding
    // south (the reviewer asked for more and denser riders; five and three before). Round 2: five columns ride north
    // on the west road (four before), so that a whole column is on the lower stretch in view (about 195 to 285 m from
    // the south end, between (-8, 52) and (-55, 126)) for all but half a second of the first minute; at 12 s the third
    // is there, at (-51, 117) to (-42, 105). The engine spreads the parties that go one way evenly along a road: on the
    // west road's 420 m a column every 84 m north and every 140 m south; on the east road's 640 m one every 160 m, so
    // that one is nearly always on the 200 m the overlook sees past the bay. All gallop (dust rises from 3 m/s).
    // (No banners: the engine has no banner for a column.)
    riders: [
      { road: 'west_road', count: 5, size: [7, 8], speed: 6.2 },
      { road: 'west_road', count: 3, size: [7, 8], speed: 6.2, reverse: true },
      // W2c-40: eight columns of three or four (four of five or six on the whole road before) on its northern part, riding
      // single file (see roads), so that in single file its riders part on the picture. (Two abreast, riding at the
      // overlook, a column showed as one dot.) W2c-41: the northern part starts beside the base (see roads), one column
      // of four every 68 m: the 130 m from the base to the bay always carry four riders or more. At 7.5 m/s (6 before)
      // one column rides the 40 m nearest the base, 112 to 125 m out, five to nine seconds after the map opens, when the
      // overlook is taken (at 6 it was still 130 to 150 m out). Horses: 116 of 120.
      // W2c-46: the overlook sees this road 110 to 190 m out, where a rider was 10 to 14 pixels tall and both critics could
      // not tell a man on a horse (requirement WW31). Pale armour (white and scarlet lacing) parts the rider from his dark
      // horse, and the party grows with distance to 1.5 times beyond 110 m (its own size within 60 m of the viewer), its
      // gaps with it. On the shortened road (see roads) a column comes every 33 m: three riders or more are always in the
      // frame within 140 m of the overlook (none at some moments before), each 30 px tall or more.
      { road: 'east_road_north', count: 8, size: [4, 4], speed: 7.5, reverse: true, far_size: 1.5, bright: true },
    ],
    standing: [
      // Mounted warriors on the knolls and in the field.
      // W2c-40: on the three near knolls the riders stand side-on to the overlook in a row west of the banner, three
      // and a half metres apart, and the men on foot in a line east of it. (Facing the overlook a horse showed only its
      // narrow front, and with the men just in front of the horses, the trees just behind them and the bushes among them,
      // both critics saw a cluster of small dots.)
      { x: -45, y: 146, yaw: 255, pose: 'stand', load: 'saddle', rider: true },
      { x: -41.5, y: 145.2, yaw: 262, pose: 'stand', load: 'saddle', rider: true },
      { x: -38, y: 146.2, yaw: 258, pose: 'stand', load: 'saddle', rider: true },
      { x: -34.5, y: 145.4, yaw: 265, pose: 'stand', load: 'saddle', rider: true },
      { x: -17, y: 192, yaw: 265, pose: 'stand', load: 'saddle', rider: true },
      { x: -13.5, y: 191.2, yaw: 270, pose: 'stand', load: 'saddle', rider: true },
      { x: -10, y: 192.2, yaw: 262, pose: 'stand', load: 'saddle', rider: true },
      { x: 6.5, y: 252.5, yaw: 272, pose: 'stand', load: 'saddle', rider: true },
      { x: 10, y: 251.7, yaw: 268, pose: 'stand', load: 'saddle', rider: true },
      { x: 13.5, y: 252.5, yaw: 276, pose: 'stand', load: 'saddle', rider: true },
      { x: -13.5, y: 118.5, yaw: 150, pose: 'stand', load: 'saddle', rider: true },
      { x: -10.5, y: 118, yaw: 160, pose: 'stand', load: 'saddle', rider: true },
      // Round 1 of W2c-35: two riders with the group on each farther knoll.
      { x: 58, y: 346.5, yaw: 190, pose: 'stand', load: 'saddle', rider: true },
      { x: 65.5, y: 346, yaw: 170, pose: 'stand', load: 'saddle', rider: true },
      { x: -41, y: 393.5, yaw: 160, pose: 'stand', load: 'saddle', rider: true },
      { x: -34.5, y: 394, yaw: 185, pose: 'stand', load: 'saddle', rider: true },
      { x: 26, y: 521.5, yaw: 180, pose: 'stand', load: 'saddle', rider: true },
      { x: 33.5, y: 521.5, yaw: 200, pose: 'stand', load: 'saddle', rider: true },
      // Six horses in the supply base: four tethered by the hut, and (round 1 of W2c-35) two pack horses being loaded,
      // by the east shed and by the west fence.
      { x: 17.5, y: 64.5, yaw: 80, pose: 'stand', load: 'none' },
      { x: 19.5, y: 62.5, yaw: 100, pose: 'stand', load: 'none' },
      { x: 16, y: 67.5, yaw: 60, pose: 'stand', load: 'none' },
      { x: 21.5, y: 60.5, yaw: 120, pose: 'stand', load: 'none' },
      { x: 41, y: 72.5, yaw: 250, pose: 'stand', load: 'bales' },
      { x: 12.5, y: 71.5, yaw: 10, pose: 'stand', load: 'bundles' },
    ],
  },
  soldiers: [
    // (W2c-40: in a line beside the riders on each near knoll, see horses.standing.)
    { x: -25.5, y: 144, yaw: 185, kind: 'spear', count: 7, spread: 2.4, form: 'line' },
    { x: 3, y: 191, yaw: 180, kind: 'spear', count: 5, spread: 1.8, form: 'line' },
    { x: 23.5, y: 251.5, yaw: 180, kind: 'archer', count: 5, spread: 1.8, form: 'line' },
    { x: 18, y: 107, yaw: 250, kind: 'spear', count: 8, spread: 2.6, form: 'line' },
    // Round 1 of W2c-35: the men on the farther knolls (with the riders above, five to six to a knoll).
    { x: 61.5, y: 343.5, yaw: 180, kind: 'spear', count: 3, spread: 1.6 },
    { x: -37.5, y: 391, yaw: 180, kind: 'archer', count: 3, spread: 1.6 },
    { x: 30, y: 518.5, yaw: 180, kind: 'spear', count: 4, spread: 1.8, form: 'line' },
    // The men of the supply base (round 1 of W2c-35: sixteen, ten before).
    { x: 26.5, y: 67.5, yaw: 200, kind: 'scout', count: 2, spread: 1.4 },
    { x: 21, y: 65, yaw: 260, kind: 'guard', count: 1 },
    { x: 31, y: 71, yaw: 150, kind: 'spear', count: 3, spread: 1.6 },
    { x: 37, y: 63.5, yaw: 300, kind: 'scout', count: 2, spread: 1.2 },
    { x: 22, y: 80, yaw: 180, kind: 'guard', count: 2, spread: 1.4 },
    { x: 33, y: 82.5, yaw: 200, kind: 'scout', count: 2, spread: 1.2 },
    { x: 17.5, y: 78.5, yaw: 270, kind: 'scout', count: 2, spread: 1.2 },
    { x: 39.5, y: 65.5, yaw: 230, kind: 'spear', count: 2, spread: 1.2, pose: 'kneel' },
  ],
  places: [
    { id: 'plain', name: '原野', x: -10, y: 160, reach: true },
    { id: 'knoll', name: '小丘', x: K1[0], y: K1[1], reach: true },
    { id: 'base', name: '補給の拠点', x: 26, y: 66, reach: true },
    { id: 'west_road', name: '西の道', x: -36, y: 94, reach: true },
    { id: 'east_edge', name: '森の縁', x: 58, y: 175, reach: true },
    { id: 'north', name: '北の野', x: -24, y: 430, reach: true },
  ],
  spawn: { x: 6, y: 16, yaw: 345 },
  // Grass lighter and less yellow than the default olive: the grass is drawn darker than this colour, and with the
  // default the sunlit plain measured 90 of 255 where the picture has 123. (Lighter again once the sun was lowered:
  // at [126, 138, 80] the middle of the plain measured 97 where the picture has 131.)
  // `sand` is the pale grass of the streaks (STRAW); the map has no beach. (W2c-40: paler and yellower, from
  // [184, 180, 104]: the streak 160 m out measured 163 of 255 on the picture beside 131 of the grass round it.)
  // (W2c-41: paler, from [208, 198, 126], toward the gold of the heads: the narrow strips must stand off the grass by
  // themselves. Paler and greyer, at [232, 224, 176], they lay on the plain as grey bands, like paths or haze.)
  // (W2c-42: back to [208, 198, 126] with the broad streaks of W2c-40; see STRAW. At [246, 220, 138] they stood out of the
  // swells as bright bands beside the dark of the cloud shadows.)
  ground: { grass: [144, 156, 86], mud: [186, 164, 122], sand: [208, 198, 126] },
  meta: {
    title: '小手指原',
    time: 'noon',
    // Per-kind roof/wall colours, wider house variation, thick textured thatch (W2c-34). W2c-42: the supply hut's thatch read as
    // blotchy blue-grey patches from the overlook (named in two rounds), so this map alone takes thicker thatch and less straw.
    house_look: { roofs: true, vary: 1.6, thatch: 1.2, straw: 0.3 },
    // The picture's light comes from the left, well down from the noon height: the faces of the east wood, the sheds and
    // the swells are lit and every tree and banner lays a shadow to the right. (With the noon sun behind and above the
    // overlook nothing cast a shadow that showed, and the swells lay unshaded.)
    sun: { turn_deg: 60, lift_deg: -14 },
    // Pitch 11: the horizon a fifth of the way down the frame, as in the picture (at 13 the sky was a thin strip).
    overlook: { east: 0, north: 0, height: EYE, bearing: 0, pitch: 11, fov: 36 },
    veg_policy: { range: 1500, far: 46000 },
    veg_look: { forms: true, spread: 0.7, light: 1 }, // varied tree silhouettes, per-tree width/brightness spread, foliage light and dark (W2c-33h)
    // W2c-36: the same as the other five maps. Without it the game's old defaults applied (full detail to 60 m, swapped by
    // 75 m), and the hut, 68 m from the overlook, stood in the hand-over band: it was drawn as a stipple of the plain and
    // the detailed house (house2debug=1 shows the two colours mixed pixel by pixel).
    house_policy: { full_m: 160, swap_m: 220, cap: 60 },
    // Few wild flowers (at 2 they lay in purple bands along the roads; at 0.25 the slope below the overlook was bare
    // of them); the white-flowered shrubs stay.
    fields: { density: 0.5, shrubs: true },
    // Haze, so that the far plain and the hills pale with distance and their ridges part from one another (at 8 the
    // far country sank into one grey band).
    // Cloud shadows: darker than the default (see below), patches a quarter of the default size (about 130 m: the plain is
    // 250 m wide), their cores over two fifths of the land, soft-edged. cloud_take lets the grass take them (as it is, a
    // shadow shows on roofs and bare earth only, and the plain lay evenly lit under a sky said to be full of heaped
    // cloud).
    // ground_calm: the overlook is only 28 m above the plain, where the ground's walking patches of light and dark
    // would still stand at nearly full strength and read as stains and stripes.
    // W2c-40: three times as dark (the most a map may ask; the core stops at CLOUD_MAP.shadeMax) and edges three times
    // narrower. With two and the default edge the half shade round each core spread over the plain and no critic could
    // tell a cloud's shadow from the shade of the swells; now the cores lie on the flat plain as dark patches with edges.
    // W2c-41: patches 5.5 times smaller than the default (about 95 m), from four times. At four the core of one lay over
    // the whole lower half of the plain at the overlook's time, the near copse with it: the copse lost its sunlit crown
    // tops, and two critics read its crowns as a dull, dotted, see-through mass (in the sun one round earlier they had
    // passed). At 5.5 a core lies on the flat plain before the overlook, west of the copse, and the copse, the base, the
    // east road and the near pampas lie in the sun. (At 6 the core lay on the east road and the nearest pampas.)
    air: { haze: 6, cloud: 3, cloud_fine: 5.5, cloud_cover: 2, cloud_edge: 3, cloud_take: 3, ground_calm: 4 },
    sky: { heap: 0.55, blue: 2, turn: 340 }, // low cumulus rows and deeper blue sky; turn: which part of the cloud pattern lies north
    // A thin band of haze lying on the far end of the plain, at the foot of the woods (noon: the band is faint).
    mist: { band: 0.5 },
    // Far ranges on the horizon, behind the band of hills (whose trees stand up to 2 degrees above the horizon). Wide,
    // low and overlapping, so that they make one chain just over the trees, with two darker ones before it. (Narrow
    // ranges of 4 to 5 degrees stood there as pale lenses with nothing under them: a range fades toward its foot.)
    horizon: [
      { bearing_deg: 326, width_deg: 70, height_deg: 3.6, kind: 'range', depth: 0.9 },
      { bearing_deg: 10, width_deg: 76, height_deg: 3.0, kind: 'range', depth: 0.5 },
      { bearing_deg: 42, width_deg: 60, height_deg: 3.4, kind: 'range', depth: 0.7 },
      { bearing_deg: 348, width_deg: 46, height_deg: 2.6, kind: 'island', depth: 0.25 },
      { bearing_deg: 28, width_deg: 40, height_deg: 2.4, kind: 'island', depth: 0.1 },
    ],
  },
});

export default MAP;
