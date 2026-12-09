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
// and three far ones that keep the plain rolling. Height over radius stays at 0.25 or less (flanks of 21 degrees at most).
const KNOLLS = [
  [-34, 143, 26, 22, 5.5], [-7, 192, 22, 20, 5], [18, 252, 24, 21, 5],
  [62, 345, 24, 20, 4.5], [-38, 392, 26, 22, 3.5], [30, 520, 30, 24, 5],
];
const [K1, K2, K3] = KNOLLS;
// A point `r` metres from a knoll's centre, `bearing` degrees clockwise from north.
const onKnoll = ([x, y], bearing, r) => [
  Math.round((x + r * Math.sin((bearing * Math.PI) / 180)) * 10) / 10,
  Math.round((y + r * Math.cos((bearing * Math.PI) / 180)) * 10) / 10,
];
// The rock on each near knoll, beside the group that stands on its top.
const KNOLL_ROCKS = [onKnoll(K1, 150, 6), onKnoll(K2, 90, 5), onKnoll(K3, 200, 5)];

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

// The west road: up from the south behind the overlook, across the foot of its rise, then north along the west wood
// edge as far as the third knoll. It ends there because the engine places the riding parties of a road by its length:
// one party starts at the middle of the road and, ridden the other way, a second one too; on this length that middle
// is at the lower left of the overlook, where the picture has both columns.
const WEST_ROAD = [
  [52.3, -127], [44, -30], [28, 8], [8, 30], [-6, 46], [-10, 54], [-23, 66], [-33, 82], [-61, 141], [-66, 179],
  [-59, 210], [-41, 254],
];
// Its continuation north across the far plain.
const NORTH_ROAD = [[-41, 254], [-30, 320], [-22, 420], [-30, 560], [-20, 760], [-10, 1000], [0, 1300]];
// The east road: from the west road behind the overlook, past the supply base, through the east wood and north along
// its edge.
const EAST_ROAD = [[44, -30], [52, 20], [54, 66], [64, 100], [78, 130], [82, 170], [75, 216], [86, 320], [96, 420], [110, 600]];
const BASE_LANE = [[64, 100], [46, 98], [30, 95], [24, 86]];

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
const fringe = (edge, side, out, into) => {
  const xy = edge.slice(1); // from the overlook's rise northwards
  return [...beside(xy, side * out), ...beside(xy, -side * into).reverse()];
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
const STRAW = [
  [22, 158, 44, 11, 8], [-22, 226, 30, 8, -14], [52, 262, 36, 10, 12], [-8, 302, 52, 13, -6], [44, 392, 40, 11, 18],
  [36, 424, 60, 14, 4], [-22, 484, 46, 12, -10], [70, 498, 34, 10, 10], [10, 566, 56, 14, 6], [-70, 610, 40, 12, -8],
  [90, 640, 44, 12, 10],
];
// Copses on the far plain: [x, y, half width, half depth, height of the swell it stands on].
const COPSES = [
  [-42, 632, 34, 26, 5], [78, 770, 40, 28, 5], [-86, 1068, 50, 30, 4],
  [-250, 690, 36, 26, 4], [176, 706, 34, 24, 4], [306, 836, 38, 26, 3], [-196, 884, 34, 26, 3], [112, 954, 36, 24, 3],
  [-396, 1004, 38, 28, 0], [394, 1064, 36, 26, 0], [-6, 874, 30, 22, 4], [-468, 764, 38, 26, 0], [472, 724, 36, 26, 0],
];

// Thickets over the open plain: low bushes standing close enough for their crowns to join, some with a pine or a small
// tree beside them, set in loose groups with open grass between. (Scattered in ones and fours, of one kind and height,
// they stood on the plain as a pattern of round umbrellas.) The places come from a seeded sequence, so that every build
// sets the same ones; they keep seven metres and more from the roads (a tree on a road stops the build) and off the
// knoll tops where the groups stand.
const PLAIN_BUSHES = (() => {
  let seed = 2607;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const r1 = v => Math.round(v * 10) / 10;
  const keepOff = [[-35, 143, 10], [-6, 192, 9], [17, 252, 9], [18, 107, 9], [-12, 119, 8], [30, 100, 10]];
  const offRoad = (x, y) => [WEST_ROAD, NORTH_ROAD, EAST_ROAD, BASE_LANE].every(xy => xy.every(([bx, by], i) => {
    if (i === 0) return true;
    const [ax, ay] = xy[i - 1], ux = bx - ax, uy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy)));
    return Math.hypot(x - ax - ux * t, y - ay - uy * t) >= 7;
  }));
  const clear = (x, y) => offRoad(x, y) && !keepOff.some(([kx, ky, r]) => Math.hypot(x - kx, y - ky) < r)
    && !(x > BASE[0] - 6 && x < BASE[1] + 6 && y > BASE[2] - 6 && y < BASE[3] + 6);
  const out = [];
  const thicket = (x, y) => {
    const count = 7 + Math.floor(rnd() * 6), rx = 1.8 + rnd() * 1.6, ry = 1.4 + rnd() * 1.2, turn = rnd() * Math.PI;
    for (let k = 0; k < count; k++) {
      const a = rnd() * Math.PI * 2, far = Math.sqrt(rnd());
      const ex = Math.cos(a) * rx * far, ey = Math.sin(a) * ry * far;
      const bx = x + ex * Math.cos(turn) - ey * Math.sin(turn), by = y + ex * Math.sin(turn) + ey * Math.cos(turn);
      const height = 1.3 + rnd() * 1.8, kind = rnd() < 0.6 ? 'deciduous' : 'evergreen';
      const bush = { species: kind, x: r1(bx), y: r1(by), height: r1(height), crown: r1(Math.max(0.8, height * 0.5)) };
      if (clear(bx, by)) out.push(bush);
    }
    const pick = rnd(), a = rnd() * Math.PI * 2, tall = rnd();
    if (pick < 0.25) { // a pine or a small tree standing over it
      const tx = x + Math.cos(a) * (rx + 1.2), ty = y + Math.sin(a) * (ry + 1.2), pine = pick < 0.15;
      const height = pine ? 5 + tall * 3.5 : 4 + tall * 3;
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
  // In loose groups on the open ground.
  for (let g = 0; g < 10; g++) {
    const gx = -20 + rnd() * 88, gy = 104 + rnd() * 440, n = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) thicket(gx + (rnd() - 0.5) * 44, gy + (rnd() - 0.5) * 36);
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
    { id: 'east_road', name: '東の道', kind: 'kaido', width: 3, xy: EAST_ROAD },
    { id: 'base_lane', name: '拠点の入り口', kind: 'trail', width: 2.5, xy: BASE_LANE },
  ],
  landuse: [
    // Streaks of pale pampas grass along the swells (before the road bands, which lie over them).
    ...STRAW.map(([x, y, len, wid, turn]) => ({ class: 'sand', poly: streak(x, y, len, wid, turn), feather: 7 })),
    // Bare trodden earth round the sheds and the awning; the corners of the yard keep their grass (the whole yard as
    // bare earth was one pale brown slab in the overlook's corner). Grass grows on the class `soil`, not on `mud`.
    { class: 'mud', poly: [[13, 60], [26, 57], [40, 60], [44, 70], [43, 81], [33, 85], [20, 84], [13, 76]], feather: 4 },
    // From just inside the grid's south edge. Narrower below the overlook, where it is seen from close by (at the far
    // width it lay there as a band of sand twice as wide as the riders' column).
    trodden([[52, -124], ...WEST_ROAD.slice(1, 8)], 2.4),
    trodden(WEST_ROAD.slice(7), 3.2),
    trodden(NORTH_ROAD.slice(0, 3), 2.5),
    trodden(EAST_ROAD, 2.5),
    // The lane into the yard, and the path its men have worn from the yard to the group in the field.
    trodden(BASE_LANE, 1.6),
    trodden([[24, 88], [21, 96], [18, 104]], 1.1),
    // Rock on the near knolls and by the foreground boulders.
    { class: 'rock', circle: [-7, 68, 2.5], feather: 1 },
    { class: 'rock', circle: [...KNOLL_ROCKS[0], 3], feather: 1 },
    { class: 'rock', circle: [...KNOLL_ROCKS[1], 2.2], feather: 1 },
    { class: 'rock', circle: [...KNOLL_ROCKS[2], 2.2], feather: 1 },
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
      // (At 12 to 22 m the trunks of the edge trees showed above the low trees before them, a row of bare posts.)
      { where: 'massifs', density: 230, mix: { pine: 3, deciduous: 4, evergreen: 2 }, height: [10, 18] },
      // Taller pines and cedars meant to stand singly above the round crowns, where each wood lay as one even mass.
      // Hardly any find room: the wood's own trees already stand as close as trees may. Of this region and the two
      // kinds of cedar stand below, 13 cedars are set in all. (They stay as they were when the pictures were taken:
      // taking them out would shift every tree that is scattered after them.)
      { where: 'massifs', density: 22, mix: { pine: 3, cedar: 2 }, height: [19, 26] },
      // Outliers of the two woods on the plain, a little way off each road: the edge does not run as one line.
      // (Kept low and off the near ground: a clump of 12 m trees at (-38, 116) stood before the first knoll's group.)
      ...[
        [-48, 176, 6], [-40, 222, 7], [-22, 282, 7], [-48, 346, 8], [62, 250, 6], [58, 300, 6], [84, 440, 7], [40, 150, 6],
      ].map(([x, y, r], k) => ({
        where: ring(x, y, r, r * 0.8, 8, k),
        density: 420,
        mix: { deciduous: 3, evergreen: 2, pine: 1 },
        height: [4, 9],
      })),
      // Stands of tall cedar inside the two woods (see above: few are set).
      ...[
        [150, 150, 30, 40], [128, 322, 26, 34], [190, 250, 28, 30], [-132, 196, 30, 44], [-112, 62, 26, 30], [-150, 330, 30, 36],
      ].map(([x, y, rx, ry], k) => ({ where: ring(x, y, rx, ry, 10, k), density: 50, mix: { cedar: 1 }, height: [17, 24] })),
      // Tall conifers behind the supply base, as in the picture (see above: few are set).
      { where: ring(72, 86, 13, 27, 10, 0.4), density: 230, mix: { cedar: 3, pine: 2 }, height: [13, 20] },
      // A few trees on the flank of each farther knoll.
      ...[[70, 350, 11, 9], [-46, 396, 12, 9], [38, 526, 13, 10]].map(([x, y, rx, ry], k) => ({
        where: ring(x, y, rx, ry, 8, k),
        density: 260,
        mix: { pine: 2, deciduous: 2, evergreen: 1 },
        height: [5, 11],
      })),
      // Copses on the far plain.
      ...COPSES.map(([x, y, rx, ry], k) => ({
        where: ring(x, y, rx, ry, 10, k),
        density: 200,
        mix: [{ deciduous: 3, evergreen: 2 }, { deciduous: 3, pine: 2 }, { deciduous: 3, pine: 1, evergreen: 2 }][k % 3],
        height: [8, 19],
      })),
      // Low trees along the wood edges and round the copses. Without them the tall trees of a wood stand on the plain as
      // a wall of bare trunks, and a copse as a slab on posts.
      { where: fringe(WEST_EDGE, 1, 4, 8), density: 320, mix: { deciduous: 3, evergreen: 2 }, height: [5, 11] },
      { where: fringe(EAST_EDGE, -1, 4, 8), density: 320, mix: { deciduous: 3, evergreen: 2 }, height: [5, 11] },
      // Bushes outside those, three to eight metres onto the plain: the wood's edge steps down to the grass.
      { where: fringe(WEST_EDGE, 1, 8, -3), density: 600, mix: { deciduous: 3, evergreen: 2 }, height: [2.5, 5] },
      { where: fringe(EAST_EDGE, -1, 8, -3), density: 600, mix: { deciduous: 3, evergreen: 2 }, height: [2.5, 5] },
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
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  // Bamboo at the right of the plain, at the front of the east wood beside the east road (set back in the wood, as in the
  // draft, it stood behind the edge trees and did not show). The forest's trees keep out of a grove.
  // A second, nearer grove stands between the wood's edge and the road where the wood faces the overlook.
  bamboo: [
    {
      where: [[82, 228], [86, 262], [91, 300], [96, 318], [126, 310], [120, 272], [112, 236], [104, 222]],
      density: 600,
      height: [9, 15],
    },
    { where: [[51, 130], [62, 160], [70, 196], [73, 196], [76, 160], [72, 130]], density: 600, height: [8, 13] },
  ],
  trees: [
    // A small tree and bushes on each near knoll, by its rocks (trees of 6 to 7 m stood over the groups like parasols).
    { species: 'deciduous', x: -40, y: 148, height: 4.2, crown: 2.2 }, { species: 'pine', x: -28, y: 145.5, height: 4.6, crown: 1.6 },
    { species: 'evergreen', x: -41.5, y: 146.5, height: 2.2, crown: 1.2 },
    { species: 'deciduous', x: -39, y: 149.5, height: 1.8, crown: 1 },
    { species: 'deciduous', x: -9, y: 195, height: 4, crown: 2 }, { species: 'evergreen', x: -10.5, y: 196.2, height: 2, crown: 1.1 },
    { species: 'deciduous', x: -3.2, y: 194.6, height: 1.7, crown: 1 },
    { species: 'deciduous', x: 14, y: 254.5, height: 4.4, crown: 2.2 }, { species: 'pine', x: 23, y: 253.5, height: 4.2, crown: 1.5 },
    { species: 'evergreen', x: 12.6, y: 255.6, height: 2.1, crown: 1.1 },
    { species: 'deciduous', x: 21.6, y: 255, height: 1.8, crown: 1 },
    // Round the supply base: a copse between the plain and the yard, and the tops of trees below the overlook's
    // lower right edge. (Kept low: at 12 to 14 m their crowns hid the yard and the group with the banner above it.)
    { species: 'deciduous', x: 5, y: 74, height: 10, crown: 6.2 }, { species: 'evergreen', x: 2, y: 66, height: 9, crown: 5 },
    { species: 'deciduous', x: 3, y: 57, height: 8, crown: 4.2 }, { species: 'evergreen', x: 9, y: 88, height: 8, crown: 3.8 },
    { species: 'deciduous', x: 28, y: 103, height: 7, crown: 6.5 }, { species: 'evergreen', x: 34, y: 98, height: 6.5, crown: 5.6 },
    { species: 'deciduous', x: 48, y: 60, height: 11, crown: 5.5 },
    { species: 'deciduous', x: 22, y: 42, height: 8, crown: 4.5 }, { species: 'deciduous', x: 38, y: 44, height: 9, crown: 4.8 },
    // A clump before the base's west corner and one at its south-east corner: from the overlook the yard lies between
    // crowns, as in the picture, and not on open grass. (West of x 8, so that the hut and the awning stay in view; six
    // metres and more from the east road and from the west road, which crosses below the overlook.)
    { species: 'deciduous', x: 5, y: 50, height: 11, crown: 6 }, { species: 'deciduous', x: 1, y: 53, height: 10, crown: 5.5 },
    { species: 'evergreen', x: 7, y: 44, height: 9, crown: 4.8 }, { species: 'pine', x: -1, y: 59, height: 9, crown: 4 },
    { species: 'deciduous', x: 44, y: 49, height: 11, crown: 6 }, { species: 'evergreen', x: 45, y: 55, height: 8, crown: 4.6 },
    // Bushes at the feet of the trees beside the yard (their bare trunks stood on the grass like posts).
    { species: 'evergreen', x: -3, y: 65, height: 3.5, crown: 3 }, { species: 'deciduous', x: 6, y: 69, height: 4, crown: 3.4 },
    { species: 'evergreen', x: 4, y: 80, height: 3.5, crown: 3 }, { species: 'deciduous', x: 8, y: 53, height: 3.2, crown: 2.8 },
    { species: 'deciduous', x: 30, y: 100, height: 3.6, crown: 3.2 }, { species: 'evergreen', x: 26, y: 105, height: 3.2, crown: 2.8 },
    ...PLAIN_BUSHES,
  ],
  // The small thatched hut at the supply base's south-west corner, its front to the yard.
  houses: {
    forms: true, // W2c-34: deep-eaved house shapes made in code (tools/lib/map-house-forms.mjs)
    roofs: { koya: 'thatch' },
    list: [['koya', 14, 60, 90]],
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
      { type: 'banner', x: 17, y: 73.5, height: 5 },
      { type: 'banner', x: 35, y: 90, height: 5 },
      { type: 'banner', x: 41, y: 69, height: 5 },
      // Banners with the groups on the knolls and in the field (at 8 m they stood over the men as thin white posts).
      { type: 'banner', x: -31.5, y: 144, height: 6 },
      { type: 'banner', x: -5.5, y: 193, height: 6 },
      { type: 'banner', x: 18, y: 253, height: 6 },
      { type: 'banner', x: -11, y: 120, height: 6 },
      { type: 'banner', x: 19.5, y: 108, height: 6 },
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
      { id: 'foreground_rocks', shape: 'disc', x: -7, y: 68, radius: 2.5, count: 3, size_m: [1, 2.2] },
      { id: 'knoll1_rocks', shape: 'disc', x: KNOLL_ROCKS[0][0], y: KNOLL_ROCKS[0][1], radius: 2.4, count: 4, size_m: [1, 2.4] },
      { id: 'knoll2_rocks', shape: 'disc', x: KNOLL_ROCKS[1][0], y: KNOLL_ROCKS[1][1], radius: 1.8, count: 3, size_m: [0.8, 1.8] },
      { id: 'knoll3_rocks', shape: 'disc', x: KNOLL_ROCKS[2][0], y: KNOLL_ROCKS[2][1], radius: 1.8, count: 3, size_m: [0.8, 1.8] },
    ],
  },
  horses: {
    // Five columns of eight on the west road, three riding north and two south: the engine spreads the parties that go
    // one way evenly along a road, so of the road's 420 m (230 of them in the overlook's view) two or three columns are
    // in view at any time, and now and then two pass each other at the lower left, where the picture has its two.
    // Three columns of six ride south on the east road. All gallop (dust rises from 3 m/s).
    riders: [
      { road: 'west_road', count: 3, size: [8, 8], speed: 6.2 },
      { road: 'west_road', count: 2, size: [8, 8], speed: 6.2, reverse: true },
      { road: 'east_road', count: 3, size: [6, 6], speed: 6, reverse: true },
    ],
    standing: [
      // Mounted warriors on the knolls and in the field.
      { x: -38, y: 144.5, yaw: 170, pose: 'stand', load: 'saddle', rider: true },
      { x: -35.5, y: 145, yaw: 180, pose: 'stand', load: 'saddle', rider: true },
      { x: -33, y: 145.5, yaw: 190, pose: 'stand', load: 'saddle', rider: true },
      { x: -8, y: 190.5, yaw: 200, pose: 'stand', load: 'saddle', rider: true },
      { x: -11, y: 189.5, yaw: 190, pose: 'stand', load: 'saddle', rider: true },
      { x: 15.5, y: 250.5, yaw: 170, pose: 'stand', load: 'saddle', rider: true },
      { x: 12.5, y: 251.5, yaw: 175, pose: 'stand', load: 'saddle', rider: true },
      { x: -13.5, y: 118.5, yaw: 150, pose: 'stand', load: 'saddle', rider: true },
      { x: -10.5, y: 118, yaw: 160, pose: 'stand', load: 'saddle', rider: true },
      // Four horses tethered in the supply base.
      { x: 17.5, y: 64.5, yaw: 80, pose: 'stand', load: 'none' },
      { x: 19.5, y: 62.5, yaw: 100, pose: 'stand', load: 'none' },
      { x: 16, y: 67.5, yaw: 60, pose: 'stand', load: 'none' },
      { x: 21.5, y: 60.5, yaw: 120, pose: 'stand', load: 'none' },
    ],
  },
  soldiers: [
    { x: -35, y: 141.5, yaw: 180, kind: 'spear', count: 7, spread: 2.4, form: 'line' },
    { x: -4.5, y: 190.5, yaw: 180, kind: 'spear', count: 4, spread: 1.8 },
    { x: 19, y: 249.5, yaw: 180, kind: 'archer', count: 5, spread: 1.8 },
    { x: 18, y: 107, yaw: 250, kind: 'spear', count: 8, spread: 2.6, form: 'line' },
    // The men of the supply base.
    { x: 26.5, y: 67.5, yaw: 200, kind: 'scout', count: 2, spread: 1.4 },
    { x: 21, y: 65, yaw: 260, kind: 'guard', count: 1 },
    { x: 31, y: 71, yaw: 150, kind: 'spear', count: 3, spread: 1.6 },
    { x: 37, y: 63.5, yaw: 300, kind: 'scout', count: 2, spread: 1.2 },
    { x: 22, y: 80, yaw: 180, kind: 'guard', count: 2, spread: 1.4 },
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
  // `sand` is the pale grass of the streaks (STRAW); the map has no beach.
  ground: { grass: [144, 156, 86], mud: [186, 164, 122], sand: [184, 180, 104] },
  meta: {
    title: '小手指原',
    time: 'noon',
    house_look: { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8 }, // per-kind roof/wall colours, wider house variation, thick textured thatch (W2c-34)
    // The picture's light comes from the left, well down from the noon height: the faces of the east wood, the sheds and
    // the swells are lit and every tree and banner lays a shadow to the right. (With the noon sun behind and above the
    // overlook nothing cast a shadow that showed, and the swells lay unshaded.)
    sun: { turn_deg: 60, lift_deg: -14 },
    // Pitch 11: the horizon a fifth of the way down the frame, as in the picture (at 13 the sky was a thin strip).
    overlook: { east: 0, north: 0, height: EYE, bearing: 0, pitch: 11, fov: 36 },
    veg_policy: { range: 1500, far: 46000 },
    veg_look: { forms: true, spread: 0.7 }, // varied tree silhouettes and per-tree width/brightness spread
    // Few wild flowers (at 2 they lay in purple bands along the roads; at 0.25 the slope below the overlook was bare
    // of them); the white-flowered shrubs stay.
    fields: { density: 0.5, shrubs: true },
    // Haze, so that the far plain and the hills pale with distance and their ridges part from one another (at 8 the
    // far country sank into one grey band).
    // Cloud shadows: twice as dark as the default, patches a quarter of the default size (about 130 m: the plain is
    // 250 m wide), their cores over two fifths of the land, soft-edged. cloud_take lets the grass take them (as it is, a
    // shadow shows on roofs and bare earth only, and the plain lay evenly lit under a sky said to be full of heaped
    // cloud).
    // ground_calm: the overlook is only 28 m above the plain, where the ground's walking patches of light and dark
    // would still stand at nearly full strength and read as stains and stripes.
    air: { haze: 6, cloud: 2, cloud_fine: 4, cloud_cover: 2, cloud_take: 3, ground_calm: 4 },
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
