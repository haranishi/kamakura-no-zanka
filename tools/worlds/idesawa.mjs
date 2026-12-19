// Blueprint: the ford of Idesawa, a wide shallow river crossed by a war party on a misty early-summer morning.
// Design coordinates: x east, y north (metres), origin under the overlook camera.
//
// The lie of the land: a broad river comes out of the far hills, runs south down a valley of paddies and turns to the
// east in front of the overlook, where it is shallow enough to wade. The overlook hangs above a rocky knoll on the
// near (south) side; the lookout stands on its slope. Upstream a plank bridge on piles crosses where the river is
// narrow. The left (west) bank holds paddies, three farmhouses and the road the carts come by; on the right (east)
// bank a war camp stands on a terrace six metres above the water, at the foot of a wooded hill.
const freeze = v => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
};

const CAMERA = 40; // the overlook's eye: about 28 m above the water at the ford
const PLAIN = 13.2; // valley floor beside the ford; the water lies 0.75 m below the ground under the river's axis
const CAMP_LEVEL = 18.5; // the camp terrace, six metres above the water
const LOOKOUT = [-12, 32]; // the lookout on the knoll, about 14.5 m below the overlook (at (-14, 30) he stood at the frame edge)
const FORD_WEST = [-9, 82]; // the two landings of the ford
const FORD_EAST = [23, 118];
const BRIDGE_WEST = [-58, 205]; // the two ends of the plank bridge
const BRIDGE_EAST = [-15, 212];
const CAMP = [52, 162];
// (W2c-46) A cooking place: one fire and five round it, 1.15 m off (the stone rings, 1 m across, just clear).
const fireRing = (x, y) => [[0, 0], ...[0, 1, 2, 3, 4].map(k => [Math.cos(k * 1.2566), Math.sin(k * 1.2566)].map(v => v * 1.15))]
  .map(([dx, dy]) => ({ type: 'campfire', x: Math.round((x + dx) * 100) / 100, y: Math.round((y + dy) * 100) / 100 }));

// A line `d` metres to the right of a polyline in its direction of travel (to the left when negative).
const beside = (xy, d) =>
  xy.map(([x, y], i) => {
    const [ax, ay] = xy[Math.max(0, i - 1)];
    const [bx, by] = xy[Math.min(xy.length - 1, i + 1)];
    const len = Math.hypot(bx - ax, by - ay);
    return [Math.round((x + ((by - ay) / len) * d) * 10) / 10, Math.round((y - ((bx - ax) / len) * d) * 10) / 10];
  });
// A band `half` metres to each side of a polyline.
const band = (xy, half) => [...beside(xy, half), ...beside(xy, -half).reverse()];
// A band `right` metres to the right and `left` metres to the left of a polyline.
const bandLR = (xy, right, left) => [...beside(xy, right), ...beside(xy, -left).reverse()];
// A line beside a polyline at a distance that changes from point to point (one distance per point; right when positive).
const offset = (xy, ds) =>
  xy.map(([x, y], i) => {
    const [ax, ay] = xy[Math.max(0, i - 1)];
    const [bx, by] = xy[Math.min(xy.length - 1, i + 1)];
    const len = Math.hypot(bx - ax, by - ay);
    return [Math.round((x + ((by - ay) / len) * ds[i]) * 10) / 10, Math.round((y - ((bx - ax) / len) * ds[i]) * 10) / 10];
  });
// Trodden earth along a road: the painted road alone is one or two cells wide and fades into the grass. Bare mud, not
// soil: grass grows on soil and hides it from a walker.
const trodden = (xy, half) => ({ class: 'mud', poly: band(xy, half), feather: 1 });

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

// The river's axis, from its spring at the foot of the far range to the south edge of the grid, and its width at each
// point: 24 m under the bridge (the longest span the game builds is 30 m). (It rises inside the grid: run out to the
// north edge, its valley would cut a notch in the far range, and the pale band the game draws beyond the grid would
// show through it.)
// Upstream of the bridge it swings west and back east (the painting's S-bend: as a straight line it read as one grey
// band from the top of the overlook down to the ford).
// Below the bridge the river splits in two threads round a long gravel island (the generator cuts every channel to its
// bed, so a bar inside one channel is impossible; two channels with ground between them are not). The main thread keeps
// to the right (east) bank, the west thread runs past the west landing; both leave the grid at the south edge. At the
// ford the two threads and the bar between them span 29 to 37 m from bank to bank.
// Round 4: the island read as one straight brown band. Both threads now follow MID, the line through the bars, at a
// distance that changes from point to point: they part round a small bar below the split, touch (the bar pinches out),
// part round a lens-shaped bar at the ford, touch again, part round a small bar in the foreground and run together out
// of the frame. The main thread's right bank swings in and out (EDGE_M) and the water widens towards the overlook.
const MID = [
  [-26, 160], [-22, 146], [-17, 132], [-10, 120], [-2, 110], [7, 100], [16, 91], [25, 82], [29, 72], [29, 62], [26, 52],
  [28, 38], [35, 22], [55, -40], [75, -150],
];
// Distance of each thread's axis from MID (west thread to the right, main thread to the left) and its width.
const OFF_W = [0, 10, 9, 3, 10, 13, 10, 4, 4, 10, 4, 4, 4, 6, 6];
const WEST_WIDTH = [6, 8, 8, 9, 9, 8, 9, 9, 9, 8, 8, 8, 8, 8, 8];
const OFF_M = [3, 8, 7, 10, 13, 13, 7, 10, 10, 12, 12, 11, 8, 8, 8];
const MAIN_WIDTH = [24, 20, 18, 18, 16, 14, 14, 18, 20, 20, 24, 26, 24, 18, 18];
const EDGE_M = OFF_M.map((d, i) => d + MAIN_WIDTH[i] / 2); // the main thread's right bank, from MID
const EDGE_W = OFF_W.map((d, i) => d + WEST_WIDTH[i] / 2); // the west thread's left bank, from MID
const WEST_THREAD = offset(MID, OFF_W);
const RIVER = [
  [-205, 1040], [-190, 900], [-150, 700], [-125, 600], [-95, 520], [-75, 470], [-95, 420], [-100, 375], [-80, 335],
  [-56, 293], [-42, 222], [-37, 208], [-33, 192],
  ...offset(MID, OFF_M.map(d => -d)),
];
// 24 m under the bridge (the longest span), wide above it.
const WIDTH = [22, 26, 32, 30, 36, 30, 32, 36, 30, 30, 25, 24, 25, ...MAIN_WIDTH];
// A gravel bar between the threads from MID point i0 to i1 (pointed at both ends, 1 m into each channel).
const bar = (i0, i1) => {
  const xy = MID.slice(i0, i1 + 1);
  const r = xy.map((_, k) => (k === 0 || k === xy.length - 1 ? 0 : Math.max(0.5, OFF_W[i0 + k] - WEST_WIDTH[i0 + k] / 2 + 1)));
  const l = xy.map((_, k) => (k === 0 || k === xy.length - 1 ? 0 : Math.max(0.5, OFF_M[i0 + k] - MAIN_WIDTH[i0 + k] / 2 + 1)));
  return [...offset(xy, r), ...offset(xy, l.map(d => -d)).reverse()];
};
// A point `d` metres beside MID point i (right when positive).
const besideMid = (i, d) => offset(MID, MID.map(() => d))[i];
// The island and both banks are laid level in reaches along MID, each a little lower than the one above (a level bed
// lies grey and still; the water turns white where the bed falls).
const BELOW_FORD = MID.slice(5, 8);
const RAPID_1 = MID.slice(7, 10);
const RAPID_2 = MID.slice(9, 12);
const TAIL = MID.slice(11);
// The crossing of the ford, from the end of the west road to the east landing: kept clear of reeds (they walled off
// both landings) by trodden earth 6 m to each side.
const CROSSING = [[-16, 80], [25, 121]];
// Round 1 of W2c-35 (the reviewer could not find the ford): the crossing as a track of the roads' own trodden earth,
// from the end of the west road over the bar to the start of the east road and into the water at both ends, so that
// the two roads read as one way through the river. (The soil band alone, a browner earth, cut both road ends off a few
// metres before the water.)
const FORD_TRACK = [[-19, 77], [28, 124]];
// A gravel shore along a bank from MID point i0 to i1, `near` to `far` metres out from the water's edge: the west
// thread's outer bank when `edge` is EDGE_W, the main thread's right bank when it is EDGE_M (then on the other side).
const shore = (i0, i1, edge, near, far) => {
  const xy = MID.slice(i0, i1 + 1), sign = edge === EDGE_W ? 1 : -1, at = d => edge.slice(i0, i1 + 1).map(e => sign * (e + d));
  return [...offset(xy, at(near)), ...offset(xy, at(far)).reverse()];
};

// Roads. The ford has no road across it: a road over a 40 m river would need a bridge longer than the game builds.
// The roads come down to both landings and the walker wades.
const WEST_ROAD = [[-240, 112], [-180, 110], [-130, 106], [-90, 102], [-62, 99], [-45, 95], [-30, 86], [-14, 82.5]];
// From the west landing up the left bank, over the plank bridge and down the right bank to the east landing.
const BRIDGE_ROAD = [
  [-30, 86], [-41, 104], [-46, 130], [-53, 160], [-61, 185], [-64, 198], BRIDGE_WEST, [-37, 208.5], BRIDGE_EAST,
  [-6, 196], [2, 172], [12, 145], [20, 126], [24, 119],
];
// From the east landing past the camp's lane and round the rapids to the south.
const EAST_ROAD = [[24, 119], [40, 110], [58, 100], [72, 72], [72, 40], [76, 0], [88, -60], [105, -149]];
const CAMP_LANE = [[40, 110], [42, 128], [44, 149], [48, 155]];
const LOOKOUT_PATH = [[-16, 80], [-16, 66], [-15, 52], [-13.5, 41], LOOKOUT];
const NORTH_TRAIL = [
  BRIDGE_WEST, [-66, 230], [-78, 260], [-92, 290], [-118, 335], [-130, 380], [-130, 430], [-150, 470], [-190, 560],
  [-232, 700],
];

// A small round patch (an octagon) for a clump of bushes.
const clump = ([x, y], r) =>
  Array.from({ length: 8 }, (_, k) => {
    const turn = (k * Math.PI) / 4;
    return [Math.round((x + r * Math.cos(turn)) * 10) / 10, Math.round((y + r * Math.sin(turn)) * 10) / 10];
  });
// Dark low bushes in clumps along both water edges, where the painting has reeds (reeds are drawn only near the viewer).
// (Round 1 of W2c-35: three more, so that both banks between the bridge and the ford are lined with undergrowth.)
const BANK_CLUMPS = [
  besideMid(1, EDGE_W[1] + 4), besideMid(4, EDGE_W[4] + 4.5), besideMid(8, EDGE_W[8] + 4), besideMid(10, EDGE_W[10] + 4),
  besideMid(1, -(EDGE_M[1] + 4.5)), besideMid(3, -(EDGE_M[3] + 4)), besideMid(7, -(EDGE_M[7] + 4.5)),
  besideMid(2, EDGE_W[2] + 4), besideMid(9, EDGE_W[9] + 4), besideMid(2, -(EDGE_M[2] + 4.5)),
];

// The far range closes the valley; at 1.1 km and more its wood would be drawn as dots, so it is wooded in colour only.
const FAR_FACE = [[-760, 1060], [760, 1060], [760, 1250], [-760, 1250]];

export const MAP = freeze({
  id: 'idesawa',
  title: '井出沢',
  seed: 2609,
  // Wide enough that the far edge fills the frame (30 degrees to each side of the view at 1.25 km).
  grid: {
    west: -760,
    east: 760,
    south: -150,
    north: 1250,
    cell: 2,
    minHeight: 0,
    maxHeight: 120,
    walk: [-230, 200, -130, 460],
  },
  terrain: [
    // The valley floor falls gently to the south, the way the river runs.
    { op: 'plane', height: PLAIN, at: [0, 100], tilt: [-0.002, 0.003] },
    { op: 'noise', amp: 0.6, wave: 140, octaves: 2 },
    // The knoll the overlook hangs over. The lookout stands on its north slope (under 30 degrees, so grass and moss
    // grow on it and a walker can climb it).
    { op: 'mound', at: [-30, -5], radius: [75, 80], height: 28, shape: 'cos' },
    // Round 1 of W2c-35: a low swell west of the lookout, so that his rock slope leans down to the east, towards the
    // river (on the knoll's even north slope the rock lay as a level shelf).
    { op: 'mound', at: [-23, 33], radius: [10, 8], rot: 20, height: 1.5, shape: 'cos' },
    // Wooded hills on both sides of the valley. The west hills leave a gap for the road the carts come by.
    {
      op: 'massif',
      poly: [[-2000, -400], [-120, -400], [-110, -60], [-95, 40], [-105, 80], [-200, 84], [-2000, 80]],
      slope: 16,
      cap: 50,
      round: 40,
      relief: { amp: 3, wave: 160 },
    },
    {
      op: 'massif',
      poly: [[-2000, 140], [-180, 140], [-190, 340], [-215, 500], [-265, 700], [-2000, 800]],
      slope: 16,
      cap: 50,
      round: 40,
      relief: { amp: 3, wave: 160 },
    },
    // The hill behind the camp. Its foot keeps clear of the road that rounds the rapids.
    {
      op: 'massif',
      poly: [
        [2000, -400], [140, -400], [122, -100], [104, 0], [100, 80], [84, 130], [92, 190], [120, 260], [110, 360],
        [60, 520], [40, 700], [2000, 760],
      ],
      slope: 17,
      cap: 62,
      round: 40,
      relief: { amp: 3, wave: 170 },
    },
    // Low hills across the far valley, one on each side of the river, and the range behind them, with summits of
    // different heights so that its line against the sky is not one straight band.
    {
      op: 'massif',
      poly: [[-2000, 840], [-420, 830], [-330, 790], [-250, 820], [-232, 900], [-245, 1000], [-2000, 1040]],
      slope: 14,
      cap: 38,
      round: 40,
      relief: { amp: 6, wave: 150 },
    },
    {
      op: 'massif',
      poly: [[-150, 820], [-60, 790], [60, 760], [200, 800], [330, 770], [2000, 760], [2000, 1040], [-170, 1020]],
      slope: 14,
      cap: 42,
      round: 40,
      relief: { amp: 6, wave: 150 },
    },
    {
      op: 'massif',
      poly: [
        [-2000, 1100], [-500, 1090], [-300, 1070], [-100, 1095], [100, 1075], [350, 1095], [600, 1070], [2000, 1090],
        [2000, 2000], [-2000, 2000],
      ],
      slope: 24,
      cap: 130,
      round: 50,
      relief: { amp: 8, wave: 220 },
    },
    { op: 'mound', at: [-420, 1230], radius: [200, 120], rot: 0, height: 12, shape: 'cos' },
    { op: 'mound', at: [-150, 1215], radius: [160, 110], rot: 0, height: 8, shape: 'cos' },
    { op: 'mound', at: [150, 1240], radius: [220, 130], rot: 0, height: 14, shape: 'cos' },
    { op: 'mound', at: [480, 1205], radius: [200, 120], rot: 0, height: 10, shape: 'cos' },
    // The camp terrace.
    // (Round 4: blend 14 -> 7, so that the camp is seen to stand on a step above the river; the steep face takes the
    // rock colour.)
    { op: 'flat', rect: [34, 72, 144, 182], height: CAMP_LEVEL, blend: 7 },
    // The bed below the ford, in four level reaches (see BELOW_FORD): the first step is the ford's line of ripples,
    // the next two are the rapids along the right bank.
    { op: 'flat', poly: band(BELOW_FORD, 21), height: PLAIN - 0.65, blend: 4 },
    // (Narrow on the west below the rapids: wider, they would cut a pit into the knoll's foot.)
    { op: 'flat', poly: bandLR(RAPID_1, 16, 24), height: PLAIN - 1.15, blend: 4 },
    { op: 'flat', poly: bandLR(RAPID_2, 12, 26), height: PLAIN - 1.65, blend: 4 },
    { op: 'flat', poly: bandLR(TAIL, 6, 24), height: PLAIN - 2, blend: 4 },
  ],
  rivers: [
    {
      id: 'idesawa',
      name: '井出沢',
      xy: RIVER,
      width: WIDTH,
      // One depth for the whole river (the generator takes no depth per point). The game lets a walker wade any river
      // channel (it counts every channel as 0.4 m deep), so the whole river can be crossed on foot, the ford included.
      depth: 0.25,
      bank: 3,
      into: 'edge',
    },
    { id: 'idesawa_west', name: '井出沢（西の瀬）', xy: WEST_THREAD, width: WEST_WIDTH, depth: 0.25, bank: 3, into: 'edge' },
  ],
  roads: [
    { id: 'west_road', name: '西の道', kind: 'kaido', width: 3, xy: WEST_ROAD },
    // Round 1 of W2c-35: 4.5 m, the widest deck the game builds (at 3 m the bridge read as a thin plank).
    { id: 'bridge_road', name: '板橋の道', kind: 'kaido', width: 4.5, xy: BRIDGE_ROAD },
    { id: 'east_road', name: '右岸の道', kind: 'kaido', width: 3, xy: EAST_ROAD },
    { id: 'camp_lane', name: '宿営への道', kind: 'trail', width: 2.5, xy: CAMP_LANE },
    { id: 'lookout_path', name: '見張りの道', kind: 'trail', width: 1.6, grade: 28, xy: LOOKOUT_PATH },
    { id: 'north_trail', name: '北の道', kind: 'trail', width: 2.5, xy: NORTH_TRAIL },
  ],
  landuse: [
    // Round 4: the roads read as thin lines along the banks. Bare earth 6-7 m wide where they come down to the landings
    // (the road from the west landing curving back past the carts, the right bank's road up to the camp), narrower
    // further off.
    trodden(WEST_ROAD.slice(3), 3.2),
    trodden(WEST_ROAD.slice(0, 4), 1.6),
    trodden(BRIDGE_ROAD.slice(0, 3), 2.4),
    trodden(BRIDGE_ROAD.slice(2, 7), 1.6), // (not across the bridge; wider bands read as one broad brown wedge)
    trodden(BRIDGE_ROAD.slice(8), 3),
    trodden(EAST_ROAD, 3.4),
    trodden(CAMP_LANE, 3),
    // Round 1 of W2c-35: pale gravel shores along the water on both sides of each landing (the funnel and the ford's
    // track cut through them), so that the two landings read as beaches running into the river.
    { class: 'gravel', poly: shore(3, 7, EDGE_W, 0.3, 4.5), feather: 1.5 },
    { class: 'gravel', poly: shore(3, 6, EDGE_M, 0.3, 4), feather: 1.5 },
    // Each landing widens like a funnel down to the water.
    { class: 'mud', poly: [[-30, 80], [-20, 76], [-10, 76], [-3, 83], [-6, 91], [-14, 90], [-26, 90]], feather: 2 },
    { class: 'mud', poly: [[14, 117], [20, 110], [28, 108], [38, 108], [36, 116], [28, 124], [18, 124]], feather: 2 },
    // The camp yard: trodden bare where the men work.
    { class: 'mud', rect: [36, 70, 146, 180], feather: 3 },
    { class: 'mud', poly: [[42, 152], [64, 150], [66, 168], [46, 172]], feather: 2 },
    // The bars between the two threads (the channels themselves are drawn as bed): a small one below the split, the
    // lens at the ford, a small one in the foreground. (Round 3 had one straight band 40 m wide.)
    { class: 'gravel', poly: bar(0, 3), feather: 1.5 },
    { class: 'gravel', poly: bar(3, 7), feather: 1.5 },
    { class: 'gravel', poly: bar(8, 10), feather: 1.5 },
    // Point bars on the inside of the bends, a little above the water: where the main thread's right bank swings in,
    // and where the west thread's left bank does.
    { class: 'gravel', circle: [...besideMid(2, -(EDGE_M[2] + 2.5)), 5], feather: 2 },
    { class: 'gravel', circle: [...besideMid(6, -(EDGE_M[6] + 2.5)), 5], feather: 2 },
    { class: 'gravel', circle: [...besideMid(3, EDGE_W[3] + 2.5), 4.5], feather: 2 },
    { class: 'gravel', circle: [...besideMid(7, EDGE_W[7] + 3), 6], feather: 2 },
    // The crossing (see CROSSING), and the ford's track along its middle (see FORD_TRACK).
    { class: 'soil', poly: band(CROSSING, 6), feather: 1.5 },
    { class: 'mud', poly: band(FORD_TRACK, 2.6), feather: 1 },
    // The lookout's rock, just in front of his feet: tall grass here hid his legs. (A rock band all the way up to the
    // overlook read as a dark brown scar across the foreground.)
    { class: 'rock', poly: [[-34, 20], [-7, 22], [-6, 35], [-17, 38], [-30, 36]], feather: 2.5 },
    // Mossy rock breaking through the grass of the near slope, below and right of the lookout (the lower-left corner).
    { class: 'rock', poly: [[-10, 21], [-3, 20], [-1, 26], [-3, 31], [-7, 33], [-10, 28]], feather: 1.5 },
    // Round 4: the corner below the lookout as broken rock, with a pocket of soil where the bushes stand.
    { class: 'rock', poly: [[-11, 17], [-8, 15.5], [-4, 18], [-2, 22], [1, 25], [0, 30], [-4, 27], [-9, 24]], feather: 1.5 },
    { class: 'rock', poly: [[-7, 36], [-1, 35], [1, 40], [-2, 44], [-6, 42]], feather: 1.5 },
    { class: 'rock', poly: [[2, 26], [7, 25], [8, 30], [3, 31]], feather: 1.5 },
    // Mossy rock in the lower-left of the overlook, between the lookout and the bushes.
    { class: 'rock', poly: [[-16, 34], [-6, 32], [-3, 39], [-9, 44], [-16, 41]], feather: 2 },
    // Rock where the main thread cuts into the right bank at the rapids (the outside of the bend), down to the water.
    {
      class: 'rock',
      poly: [...offset(MID, EDGE_M.map(d => 1.5 - d)).slice(7, 11), ...offset(MID, EDGE_M.map(d => -d - 5)).slice(7, 11).reverse()],
      feather: 2,
    },
    // Bare earth at both ends of the bridge.
    { class: 'soil', circle: [-62, 202, 7], feather: 2 },
    { class: 'soil', circle: [-10, 206, 7], feather: 2 },
    // Patches of dry yellow meadow (sand class, recoloured: there is no beach on this map) breaking the grass.
    { class: 'sand', circle: [-44, 150, 6], feather: 4 },
    { class: 'sand', circle: [-26, 128, 9], feather: 4 },
    { class: 'sand', circle: [-70, 175, 10], feather: 4 },
    { class: 'sand', circle: [8, 160, 9], feather: 4 },
    { class: 'sand', circle: [-110, 228, 12], feather: 5 },
    { class: 'sand', circle: [16, 136, 7], feather: 3 },
    // Round 1 of W2c-35: strips of dry field between the paddies of the left bank, with grass ridges between them:
    // four across the gap between the two big paddy blocks, and three down the gap east of the larger one (broken
    // round the farmhouse at (-90, 190)).
    ...[216.5, 222, 227.5, 233].map(y => ({ class: 'soil', rect: [-146, -101, y, y + 3], feather: 0.5 })),
    ...[-96, -91.5, -87].flatMap(x => [
      { class: 'soil', rect: [x, x + 2.5, 156, 182], feather: 0.5 },
      { class: 'soil', rect: [x, x + 2.5, 198, 212], feather: 0.5 },
    ]),
    // The far range is wooded in colour only (see forest.clearings).
    { class: 'forest', poly: FAR_FACE, feather: 10 },
    // The left bank's paddies: a block by the bridge road, and two up the valley beyond the farmhouses.
    {
      class: 'paddy',
      level: 'auto',
      poly: [[-80, 124], [-53, 124], [-56, 150], [-80, 152]],
      // Plots of different sizes, so that the bunds show.
      dikes: [[[-71, 124], [-71, 151.5]], [[-71, 133], [-54, 133]], [[-80, 143], [-71, 143]]],
    },
    {
      class: 'paddy',
      level: 'auto',
      rect: [-140, -98, 146, 214],
      dikes: [
        [[-126, 146], [-126, 214]], [[-112, 146], [-112, 180]], [[-140, 160], [-126, 160]], [[-140, 180], [-98, 180]],
        [[-126, 198], [-98, 198]],
      ],
    },
    paddyBlock(-150, -110, 240, 310, 20, 17.5), // (its north-east corner clear of the north trail)
    // Paddies up the valley on both sides of the river, and terraces stepping up the far hill above the village.
    paddyBlock(-45, 45, 370, 490, 30, 30),
    paddyBlock(-60, 30, 560, 680, 30, 30),
    paddyBlock(120, 200, 796, 814, 40, 18),
    paddyBlock(124, 204, 818, 836, 40, 18),
    paddyBlock(128, 208, 840, 858, 40, 18),
    paddyBlock(132, 212, 862, 880, 40, 18),
  ],
  forest: {
    regions: [
      { where: 'massifs', density: 250, mix: { deciduous: 4, evergreen: 3, cedar: 2, pine: 1 }, height: [14, 24] },
      // (Round 4: the low wood between the west road and the paddy is authored, see trees: as a region it laid its dark
      // forest floor across the left bank, read as a broad stain.)
      // The wood west of the paddies, at the left edge of the overlook.
      {
        where: [[-170, 92], [-82, 100], [-82, 122], [-100, 140], [-170, 140]],
        density: 220,
        mix: { deciduous: 4, evergreen: 2, pine: 1 },
        height: [10, 18],
      },
      // The near bank below the overlook, which closes the bottom of the frame: bushes and small trees of mixed kinds
      // and heights (one kind of round tree read as a repeated lump). Its north fringe stays low (taller there hid the
      // west landing).
      {
        where: [[-4, 34], [30, 24], [42, 34], [30, 46], [8, 46], [-4, 44]],
        density: 170,
        mix: { deciduous: 3, evergreen: 2, maple: 2, pine: 1, cedar: 1 },
        height: [2.5, 6.5], // (round 4: at 3-9 m, with the river now running past it, it hid the lower river)
      },
      // Low bushes on the knoll's slope in the lower left (taller there would hide the carts).
      {
        where: [[-20, 41], [-10, 45], [-4, 44], [-6, 50], [-16, 49]],
        density: 200,
        mix: { deciduous: 2, maple: 2, evergreen: 1 },
        height: [1.5, 3.5],
      },
      {
        where: [[-4, 44], [8, 46], [30, 46], [26, 54], [8, 54], [-6, 58]],
        density: 140,
        mix: { deciduous: 3, maple: 2, evergreen: 1 },
        height: [3, 5.5],
      },
      // The wood on the right bank below the camp's hill.
      {
        where: [[60, 110], [84, 120], [104, 20], [100, -100], [66, -100], [60, 20], [64, 60]],
        density: 200,
        mix: { deciduous: 4, evergreen: 2, cedar: 1 },
        height: [10, 18],
      },
      // Bushes on the slope below the camp terrace (open grass here read as a bright yellow-green lawn).
      {
        where: [[50, 114], [78, 112], [80, 140], [52, 141]],
        density: 150,
        mix: { deciduous: 3, evergreen: 2, maple: 1 },
        height: [4, 7],
      },
      // The wood on the right bank above the bridge, under the camp's hill: the painting's dark wood in the middle right.
      // (Round 4: its edge moved back 8 m for a fringe of low trees, so that it does not stand as a wall of trunks.)
      {
        where: [[-30, 240], [0, 232], [70, 234], [100, 300], [100, 360], [20, 366], [-40, 322], [-44, 298]],
        density: 220,
        mix: { deciduous: 4, evergreen: 2, cedar: 1, pine: 1 },
        height: [12, 20],
      },
      {
        where: [[-30, 232], [0, 224], [70, 226], [70, 234], [0, 232], [-30, 240], [-44, 298], [-44, 290]],
        density: 200,
        mix: { deciduous: 3, maple: 2, evergreen: 2, pine: 1 },
        height: [4, 10],
      },
      // The wood that closes the right of the camp, up to the bamboo.
      {
        where: [[84, 128], [94, 126], [104, 200], [112, 250], [88, 250], [83, 190]],
        density: 220,
        mix: { deciduous: 3, evergreen: 2, cedar: 2 },
        height: [12, 20],
      },
      // Its fringe towards the camp: low trees of mixed kinds.
      {
        where: [[76, 128], [84, 128], [83, 190], [88, 250], [80, 250], [76, 190]],
        density: 200,
        mix: { deciduous: 3, maple: 2, evergreen: 2 },
        height: [4, 9],
      },
      // Round 4: bushes and low trees on the open slope between the right bank's road and the camp lane (it read as an
      // empty bright lawn).
      {
        where: [[23, 128], [35, 125], [37, 141], [27, 146], [20, 140]],
        density: 160,
        mix: { deciduous: 2, maple: 2, evergreen: 2 },
        height: [2, 6],
      },
      // Dark low bushes along both water edges (see BANK_CLUMPS).
      ...BANK_CLUMPS.map(c => ({
        where: clump(c, 3.2),
        density: 500,
        mix: { evergreen: 3, deciduous: 1, maple: 1 },
        height: [1.2, 2.8],
      })),
      // Bushes on the open slope west of the camp, between the bridge road and the palisade.
      {
        where: [[18, 150], [31, 146], [31, 200], [8, 205], [10, 180]],
        density: 120,
        mix: { deciduous: 3, evergreen: 2, maple: 1 },
        height: [3, 6],
      },
      // Round 1 of W2c-35: a strip of wood with undergrowth on the left bank above the bridge, between the water and
      // the north trail (the painting has wood close to both banks; this bank lay open). Low at the water, taller
      // behind; it begins north of the bridge, so that nothing stands between the overlook and the deck.
      // (Both lie between the river's and the trail's tree margins: the undergrowth two to six metres from the water,
      // the trees behind it from y 258, where the strip is wide enough.)
      {
        where: [[-57.5, 228], [-63, 248], [-65, 258], [-72.5, 290], [-94, 330], [-98, 331], [-77, 290], [-69, 258], [-66.5, 248], [-61, 228]],
        density: 600,
        mix: { deciduous: 2, maple: 2, evergreen: 2 },
        height: [1.5, 4],
      },
      {
        where: [[-69, 258], [-77, 290], [-98, 331], [-112, 333], [-88, 290], [-73, 258]],
        density: 300,
        mix: { deciduous: 3, evergreen: 2, maple: 1, pine: 1 },
        height: [7, 14],
      },
      // Sparse elsewhere: at 10 the open valley read as an orchard of single round trees.
      { where: 'rest', density: 5, mix: { deciduous: 3, pine: 1 }, height: [6, 12] }, // (8-16 m strays hid the camp gate)
    ],
    clearings: [
      // Round the overlook and the lookout, and the knoll's open north slope below them: a tree here stands between the
      // overlook and the ford.
      [0, 0, 16],
      [...LOOKOUT, 9],
      { rect: [-70, 60, -30, 30] },
      // The grass between the low wood and the west landing (a tall pine here cut the view of the ford in two).
      // (Taken to x 0 at the knoll's foot: a low tree there stood over the west landing.)
      // (Round 3: cut back to y 50 on the knoll, so that the low bushes below the lookout can grow; the lookout's own
      // clearing keeps tall trees away from him.)
      [[-44, 50], [-6, 50], [-6, 58], [-4, 78], [-26, 76], [-44, 66]],
      [[-40, 30], [-22, 30], [-22, 40], [-40, 42]],
      [[-3, 30], [0, 30], [1, 40], [-3, 44]],
      // Round 4: the near wood's corner by the river (it hid the foreground bar and the west bank below the ford).
      [[8, 40], [24, 36], [34, 46], [30, 62], [12, 60]],
      // The camp.
      { rect: [32, 74, 142, 184] },
      // A stray pine stood in front of the farmhouse by the paddies.
      [-86, 184, 9],
      // The open left bank in front of the carts and the west landing (a stray pine stood in front of the carts).
      { rect: [-70, -10, 56, 96] },
      // The bridge and its approaches: nothing between the overlook and the deck.
      { rect: [-80, 0, 178, 222] },
      // The banks and bars on both sides of the ford and the rapids: a stray pine on the gravel stood in front of the
      // ford in the overlook.
      // (Round 4: only the bars and the water's edge, so that the bank clumps can grow.)
      band([[-37, 208], [-33, 192], [-26, 160]], 18),
      [...offset(MID, EDGE_W.map(d => d + 1.5)).slice(0, 12), ...offset(MID, EDGE_M.map(d => -d - 1.5)).slice(0, 12).reverse()],
      // The far range (see the landuse).
      FAR_FACE,
      // Round 1 of W2c-35: bays in the front edge of the right bank's wood above the bridge and in the wood right of the
      // camp, so that the right-hand forest does not stand as one dark mass with a straight edge (see also the outliers
      // in trees).
      [-14, 237, 8], [25, 235, 9], [57, 240, 8], [87, 160, 7], [92, 222, 7],
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  // Bamboo on the slope above the camp, on the right of the overlook.
  // Round 4: and a grove behind the camp on the open slope below the wood, where it shows from the overlook.
  bamboo: [
    { where: [[100, 220], [150, 230], [170, 330], [120, 340]], density: 420, height: [9, 15] },
    { where: [[52, 192], [64, 189], [77, 194], [80, 216], [66, 221], [56, 214]], density: 320, height: [7, 13] },
  ],
  trees: [
    // Single trees on the left bank and by the camp.
    { species: 'deciduous', x: -150, y: 136, height: 16, crown: 7 },
    { species: 'deciduous', x: 78, y: 186, height: 15, crown: 6.5 },
    { species: 'deciduous', x: 88, y: 110, height: 14, crown: 6 },
    // Low trees between the west road and the paddy by the bridge road, kept short enough for the paddy to show above
    // them (at 5-8 m they hid it).
    { species: 'deciduous', x: -52, y: 110, height: 4.5, crown: 2.6 },
    { species: 'maple', x: -57, y: 116, height: 3.5, crown: 2.2 },
    { species: 'evergreen', x: -61, y: 108, height: 4, crown: 2.2 },
    { species: 'deciduous', x: -66, y: 114, height: 5, crown: 2.8 },
    { species: 'pine', x: -71, y: 109, height: 4.5, crown: 2 },
    { species: 'maple', x: -75, y: 117, height: 3.8, crown: 2.3 },
    { species: 'evergreen', x: -55, y: 105, height: 3.5, crown: 2 },
    { species: 'deciduous', x: -79, y: 111, height: 4.2, crown: 2.5 },
    // Round 4: a clump of bushes and small trees of mixed kinds framing the lower-left corner of the overlook, below the
    // lookout (taller ones here rose over him and his banner).
    { species: 'maple', x: -7, y: 14.5, height: 3, crown: 1.8 },
    { species: 'deciduous', x: -1, y: 17, height: 3.5, crown: 2.2 },
    { species: 'evergreen', x: 3, y: 20, height: 4, crown: 2.3 },
    { species: 'pine', x: 5.5, y: 23, height: 5.5, crown: 2.4 },
    // Round 1 of W2c-35: grass-high bushes round the feet of the lookout's boulders and the rocks of the corner, so
    // that the stones sit in the slope instead of on it.
    { species: 'evergreen', x: -26, y: 33, height: 1.1, crown: 0.9 }, { species: 'maple', x: -18.5, y: 38.5, height: 1, crown: 0.8 },
    { species: 'deciduous', x: -23, y: 29.5, height: 0.9, crown: 0.8 }, { species: 'evergreen', x: -16.5, y: 35.5, height: 0.8, crown: 0.7 },
    { species: 'deciduous', x: -32, y: 26, height: 1.2, crown: 0.9 }, { species: 'evergreen', x: -24, y: 21, height: 1, crown: 0.8 },
    { species: 'maple', x: -8.5, y: 27, height: 1, crown: 0.8 }, { species: 'evergreen', x: -1.5, y: 28.5, height: 1.2, crown: 0.9 },
    { species: 'deciduous', x: -2, y: 22, height: 0.9, crown: 0.7 },
    { species: 'evergreen', x: 0, y: 41, height: 1.1, crown: 0.8 }, { species: 'deciduous', x: -5.5, y: 36.5, height: 0.9, crown: 0.7 },
    // Round 1 of W2c-35: outliers of the right bank's wood on the open slope in front of it, in twos and threes.
    { species: 'pine', x: -18, y: 226, height: 10, crown: 2.8 }, { species: 'deciduous', x: -14.5, y: 229, height: 8, crown: 3.2 },
    { species: 'deciduous', x: 12, y: 219, height: 9, crown: 3.6 }, { species: 'maple', x: 15.5, y: 222, height: 6, crown: 2.6 },
    { species: 'evergreen', x: 9, y: 223, height: 5, crown: 2.2 },
    { species: 'pine', x: 40, y: 224, height: 11, crown: 3 }, { species: 'deciduous', x: 43.5, y: 221, height: 7, crown: 3 },
  ],
  houses: {
    forms: true, // W2c-34: deep-eaved house shapes made in code (tools/lib/map-house-forms.mjs)
    roofs: { koya: 'thatch', koya_b: 'thatch', koya_c: 'thatch', koya_d: 'thatch' },
    list: [
      // The three farmhouses of the left bank.
      ['koya', -90, 190, 100],
      ['koya_b', -160, 340, 80],
      ['koya_c', -150, 360, 110],
      // The village up the valley.
      ['koya', -185, 600, 90], ['koya_d', -200, 620, 130], ['koya_b', -175, 640, 70], ['koya_c', -210, 590, 100],
      ['koya_d', 128, 772, 170], ['koya', 150, 768, 190], ['koya_b', 176, 774, 200], ['koya_c', 200, 782, 185],
    ],
  },
  sets: {
    schema: 'kz-sets/0.1',
    items: [
      // The camp on the right-bank terrace: two thatched huts, an awning over the stores, fires and two banners.
      { type: 'gate', x: 44, y: 149, yaw: 215, width: 3.6 },
      // (W2c-46) Roofs laid in five bands, every second one darker (&thatchcourses): from the overlook each was one flat tan
      // plane, and in the final check two critics of two could not tell the hut as thatch, or tell it from the awning beside it.
      { type: 'shed', x: 58, y: 172, yaw: 200, size: [8, 4.5], roof: 'thatch', wall: 'back', courses: 5 },
      { type: 'shed', x: 45, y: 172, yaw: 170, size: [7, 4.5], roof: 'thatch', wall: 'back', courses: 5 },
      // W2c-40: two awnings, 1.3 times the old 5 x 4, turned (yaw 15) so the low edge faces the overlook and the cloth
      // tilts toward it. At yaw 260 the overlook saw one edge-on, as a thin pale slat, and no reviewer read an awning.
      { type: 'tent', style: 'shade', x: 62, y: 157, yaw: 195, size: [6.5, 5.2] },
      { type: 'tent', style: 'shade', x: 49, y: 158, yaw: 195, size: [6.5, 5.2] },
      { type: 'campfire', x: CAMP[0], y: CAMP[1] },
      // More fires than one: a single thin smoke read as a cooking fire, not a camp.
      { type: 'campfire', x: 44, y: 160 },
      { type: 'campfire', x: 65, y: 166 },
      // W2c-40: the east one moved from (59, 152), in front of the awning, to its east end (66, 153): the smoke no
      // longer crosses the cloth and drifts over the dark wood beyond the palisade, not the pale green trees behind the huts.
      // W2c-40: a second fire beside each of the two whose smoke rises over dark wood (the two threads read as one
      // thicker column; one reviewer saw the smoke only as faint white lines).
      // W2c-46: a ring of five round each of those two (the old pairs at (40, 165) / (41.1, 165.6) and (66, 153) /
      // (66.4, 154.1) are now centre and ring). One thread is 3 to 4 pixels wide in the overlook, and two of three
      // critics still saw "a faint thin streak", not smoke; six threads side by side make a plume about 20 pixels across.
      ...fireRing(40.4, 165.3),
      ...fireRing(66.1, 153.6),
      // Round 1 of W2c-35: a sixth, between the main fire and the huts, for a thicker smoke over the camp.
      { type: 'campfire', x: 47.5, y: 166 },
      { type: 'bales', x: 62, y: 158, count: 12 },
      { type: 'banner', x: 41, y: 152, height: 8 },
      { type: 'banner', x: 66, y: 176, height: 8 },
      // Banners at both ends of the bridge and with the men at the two landings. (Round 1 of W2c-35: the bridge's two
      // stand right at the ends of its deck, on the overlook's side, so that they frame it; they stood 6 to 12 m off.
      // The west landing's stands with its men, beside the ford's track.)
      { type: 'banner', x: -53, y: 202.2, height: 8 },
      { type: 'banner', x: -20.4, y: 207.2, height: 8 },
      { type: 'banner', x: -16, y: 87, height: 8 },
      { type: 'banner', x: 29, y: 121, height: 8 },
      // The lookout's tall white banner.
      { type: 'banner', x: LOOKOUT[0] - 3, y: LOOKOUT[1] + 1, height: 6 },
      // A line of five carts on the verge of the west road, 3.8 m off its middle. Round 1 of W2c-35: seven metres apart
      // (five before), so that a puller stands at the shafts of each, in front of it (see soldiers).
      { type: 'cart', x: -27.5, y: 81.6, yaw: 288, load: 'bales' },
      { type: 'cart', x: -35, y: 84.6, yaw: 300, load: 'bales' },
      { type: 'cart', x: -41, y: 88.2, yaw: 301 },
      { type: 'cart', x: -46.4, y: 91.5, yaw: 292, load: 'bales' },
      { type: 'cart', x: -52.6, y: 92.9, yaw: 285 },
    ],
    walls: [
      { type: 'palisade', xy_m: [[42.4, 150.6], [38, 156], [38, 178], [68, 178], [68, 148], [50, 148], [45.8, 147.6]] },
      // Barricades of sharpened stakes along the banks, on both sides of each landing. Round 1 of W2c-35: they run along
      // the water, two or three metres up the bank, with a gap of nine metres for the ford's track (they stood 10 to 15 m
      // back from the water, across the slope, and the reviewer did not read them as guarding the banks). Each landing has
      // one upstream and one downstream of the track, and a second further along on each side. (The right bank's
      // upstream pair keeps 1.5 m from the water: the bridge road comes down the bank just behind it.)
      { type: 'stakes', xy_m: [[-9.8, 90.8], [-13.6, 96.7]] },
      { type: 'stakes', xy_m: [[-14.8, 99], [-17, 106]] },
      // W2c-40: the near landing's pair 1.5 to 3 m further from the water (south; the downstream end most, where the
      // water's edge bends toward the bank). At the overlook their feet sat on the water's edge, among the rocks' white
      // wakes, and a reviewer read them as sunk into the water.
      // W2c-41: the upstream one of them 2.5 m further south again. From the overlook its stakes still stood against the
      // water behind them, and a reviewer read it as standing in the shallows; now the bank shows above its feet.
      { type: 'stakes', xy_m: [[-3.4, 80], [2.3, 76]] },
      // (W2c-41: and the downstream one 2 m south: its stakes rose into the water behind and the rocks' white wakes.)
      { type: 'stakes', xy_m: [[5.4, 74.2], [11.7, 71.4]] },
      { type: 'stakes', xy_m: [[18.4, 120.4], [14.1, 126]] },
      { type: 'stakes', xy_m: [[14.2, 126.6], [10.6, 131.4]] },
      { type: 'stakes', xy_m: [[23.6, 113.4], [25.9, 106.8]] },
      { type: 'stakes', xy_m: [[26.2, 105.8], [29.9, 100.8]] },
    ],
  },
  works: {
    schema: 'kz-works/0.1',
    rocks: [
      // Rocks in the water where the main thread runs along the rock of the right bank (the rapids), and at the heads
      // of the bars: a few big stones among small ones, in tight groups. (A line along the whole bank scattered grey
      // blocks across the middle of the water; one size range read as a row of equal lumps; single stones spread on
      // grass read as props.)
      ...[
        [besideMid(8, -(EDGE_M[8] - 4)), 3, 2],
        [besideMid(9, -(EDGE_M[9] - 3)), 2, 2.5],
        [besideMid(10, -(EDGE_M[10] - 5)), 3, 3],
        [besideMid(9, -OFF_M[9]), 1, 2],
        [[-5.5, 114], 2, 2.5],
        [besideMid(7, -2), 2, 2],
      ].flatMap(([[x, y], big, r], k) => [
        // (Round 1 of W2c-35: wider size ranges, 1.4-4 m and 0.25-1.6 m, so that no two groups read alike.)
        { id: `water_rocks_big_${k}`, shape: 'disc', x, y, radius: r, count: big, size_m: [1.4, 4] },
        { id: `water_rocks_${k}`, shape: 'disc', x, y, radius: r + 1.5, count: 7, size_m: [0.25, 1.6] },
      ]),
      // Round 1 of W2c-35: the ford's riffle, a band of small stones across each thread a few metres below the track,
      // where the water breaks white (the reviewer could not find the ford), and stones along the gravel shores.
      // Round 2: in the game the riffle did not show, so its stones are larger (0.8-2 m), closer (one a metre) and kept
      // to the water of each thread, about 3.5 m below the track; a second, shorter line 3.5 m further down each thread.
      { id: 'ford_riffle_west', shape: 'line', xy_m: [[-4.6, 86.3], [2.6, 93.5]], width: 1.6, count: 11, size_m: [0.8, 2] },
      { id: 'ford_riffle_west_low', shape: 'line', xy_m: [[-1.4, 84.6], [4.6, 90.6]], width: 1.4, count: 7, size_m: [0.8, 1.8] },
      { id: 'ford_riffle_main', shape: 'line', xy_m: [[11.8, 102.7], [22.5, 113.4]], width: 1.8, count: 15, size_m: [0.8, 2] },
      { id: 'ford_riffle_main_low', shape: 'line', xy_m: [[15.5, 101.5], [22, 108]], width: 1.4, count: 8, size_m: [0.8, 1.8] },
      // (Upstream of the west landing and downstream of the east one, clear of the track.)
      { id: 'shore_stones_west', shape: 'line', xy_m: [[-16, 106], [-13, 100.6], [-9, 94]], width: 2.5, count: 9, size_m: [0.25, 1.2] },
      { id: 'shore_stones_east', shape: 'line', xy_m: [[22, 112], [25.9, 100.9], [33, 96.5]], width: 2.5, count: 9, size_m: [0.25, 1.2] },
      // Mossy boulders on the lookout's slope, beside and behind him (not between him and the overlook): few and low,
      // at the edge of the rock patch (pale angular stones on flat grass read as props).
      // (Round 1 of W2c-35: wider size ranges here and below, a few more stones, so that big and small lie together.)
      // W2c-44: the boulder copies only the dry river-stone colour, so a greyer ground never put moss on these faces.
      // `moss` (0–1, default 0) is read by the boulder painter; `&moss=0` leaves the stone bare. Places and counts stay.
      { id: 'lookout_boulders', shape: 'disc', x: LOOKOUT[0] - 9, y: LOOKOUT[1] + 2, radius: 5, count: 7, size_m: [0.5, 2.6], moss: 1 },
      { id: 'knoll_boulders', shape: 'disc', x: -28, y: 24, radius: 5, count: 5, size_m: [0.5, 2.4] },
      { id: 'slope_rocks', shape: 'line', xy_m: [[-15, 40], [-9, 43.5], [-4, 39]], width: 2, count: 4, size_m: [0.6, 1.4], moss: 1 },
      { id: 'knoll_face', shape: 'line', xy_m: [[-38, 44], [-28, 38], [-20, 36]], width: 5, count: 5, size_m: [0.8, 1.8] },
      // Round 4: large mossy rocks in the lower-left quarter of the overlook (the slope there read as flat grass).
      { id: 'corner_rocks', shape: 'disc', x: -5, y: 25, radius: 3.5, count: 4, size_m: [0.9, 3.2], moss: 1 },
      { id: 'corner_stones', shape: 'disc', x: -6, y: 21, radius: 3, count: 6, size_m: [0.3, 1.2], moss: 1 },
      { id: 'slope_rocks_b', shape: 'disc', x: -3, y: 39, radius: 3, count: 4, size_m: [0.6, 2.8], moss: 1 },
      // W2c-46: a spine of mossy outcrops down the open slope right of the lookout, and a knot of them in the corner
      // below him. One critic of three still read this slope as grass with a few stones on it; rocks now break it from
      // the lookout's feet to the bushes. (Groups at the end of the list: the rocks before them keep their places.)
      { id: 'slope_outcrop', shape: 'line', xy_m: [[-10, 24], [-8, 28.5], [-8.5, 33], [-6.5, 36.5]], width: 3, count: 10, size_m: [0.8, 2.4], moss: 1 },
      { id: 'corner_outcrop', shape: 'disc', x: -8, y: 20.5, radius: 2.5, count: 5, size_m: [1, 2.8], moss: 1 },
    ],
  },
  soldiers: [
    // The lookout: a man with hat and spear, and one seated beside him.
    // (W2c-46) Both at the largest size an entry may take (1.3): one critic of three, in two rounds, found the hat and the
    // spear too small to tell.
    { x: LOOKOUT[0], y: LOOKOUT[1], yaw: 20, kind: 'spear', count: 1, size: 1.3 },
    { x: LOOKOUT[0] - 2, y: LOOKOUT[1] - 1.5, yaw: 40, kind: 'spear', count: 1, pose: 'sit', size: 1.3 },
    // At each landing a close group of eight by the water and four more (round 4: the critic read a line of four and
    // three behind as small and scattered). Round 1 of W2c-35: both groups of each bank stand just behind its stakes,
    // three to six metres from the water, one on each side of the ford's track (the reviewer asked for them grouped
    // near the water; the west bank's stood 7 m and more back, one of them on the track). Round 2: five of the spearmen
    // (three from the west bank, two from the east) now cross by the ford, below.
    { x: -13, y: 89, yaw: 42, kind: 'spear', count: 5, spread: 1.7, form: 'cluster' },
    { x: -6, y: 78.5, yaw: 40, kind: 'archer', count: 4, spread: 1.4, form: 'cluster' },
    { x: 29.5, y: 108, yaw: 222, kind: 'spear', count: 6, spread: 1.7, form: 'cluster' },
    { x: 28.5, y: 112.5, yaw: 220, kind: 'archer', count: 4, spread: 1.4, form: 'cluster' },
    // Round 2: a file of five spearmen on the ford's track (FORD_TRACK), crossing from the west bank to the east: the
    // last about to step into the west thread, four strung out over the bar, the lead at the main thread's edge, so
    // that the ford reads as a crossing in use. (A man standing in the water is dropped by the game, so none wades.)
    { x: -7.6, y: 88.2, yaw: 45, kind: 'spear', count: 1 },
    { x: 1.9, y: 97.6, yaw: 44, kind: 'spear', count: 1 },
    { x: 4.3, y: 100.1, yaw: 47, kind: 'spear', count: 1 },
    { x: 6.4, y: 102.6, yaw: 43, kind: 'spear', count: 1 },
    { x: 8.9, y: 104.9, yaw: 46, kind: 'spear', count: 1 },
    // The carters: one at the shafts of each cart, in front of it, and two pushing the first two loaded carts (round 1
    // of W2c-35: they stood beside the carts and the reviewer did not see the carts as pulled).
    { x: -30.5, y: 82.6, yaw: 288, kind: 'scout', count: 1 },
    { x: -37.8, y: 86.2, yaw: 300, kind: 'scout', count: 1 },
    { x: -43.7, y: 89.8, yaw: 301, kind: 'scout', count: 1 },
    { x: -49.4, y: 92.7, yaw: 292, kind: 'scout', count: 1 },
    { x: -55.7, y: 93.7, yaw: 285, kind: 'scout', count: 1 },
    { x: -25.7, y: 81, yaw: 288, kind: 'scout', count: 1 },
    { x: -33.4, y: 83.7, yaw: 300, kind: 'scout', count: 1 },
    { x: -52.3, y: 91.2, yaw: 285, kind: 'scout', count: 1 },
    // Guards at the camp gate and men in the yard.
    { x: 40.5, y: 147, yaw: 215, kind: 'guard', count: 2, spread: 2.5, form: 'line' },
    { x: 54, y: 164, yaw: 0, kind: 'spear', count: 4, spread: 1.8, form: 'ring', pose: 'sit' },
    // A small group at each end of the bridge (on the ground, not on the deck).
    { x: -66, y: 203, yaw: 90, kind: 'guard', count: 4, spread: 2, form: 'cluster' },
    { x: -9, y: 208, yaw: 270, kind: 'guard', count: 3, spread: 2, form: 'cluster' },
    // (Round 4: men on the deck are refused by the build: "not on walkable land (in water)". The groups stay at the ends.)
  ],
  places: [
    { id: 'lookout', name: '見張りの岩', x: LOOKOUT[0], y: LOOKOUT[1], reach: true },
    { id: 'ford_west', name: '左岸の渡し口', x: FORD_WEST[0], y: FORD_WEST[1], reach: true },
    { id: 'ford', name: '浅瀬の中', x: 6, y: 99, reach: true },
    { id: 'ford_east', name: '右岸の渡し口', x: FORD_EAST[0], y: FORD_EAST[1], reach: true },
    { id: 'bridge_west', name: '板橋の西', x: -60, y: 205, reach: true },
    { id: 'bridge', name: '板橋', x: -37, y: 208.5, reach: true },
    { id: 'bridge_east', name: '板橋の東', x: BRIDGE_EAST[0], y: BRIDGE_EAST[1], reach: true },
    { id: 'camp_gate', name: '宿営の門', x: 40, y: 144, reach: true },
    { id: 'camp', name: '宿営', x: 52, y: 158, reach: true },
    { id: 'paddies', name: '左岸の田', x: -95, y: 160, reach: true },
  ],
  // Grass: [108, 124, 74] was tried first (greener and darker than the default olive, because in the morning sun the
  // slope below the camp measured 120 of 255 where the painting has 82); round 3 made it lighter and yellower, as the
  // painting's banks are lighter than that gave. `sand` is the dry meadow of the patches.
  // Rock grey-green with moss: the default brown rock read as bare earth on the near slope, and (round 4) a darker,
  // greyer one read as dark grass in the shade of the corner.
  // Forest floor green-brown: the default dark brown under the low trees by the west road read as a broad mud wedge.
  // Soil is the trodden earth of the crossing and the bridge ends. Gravel is paler than the default, which read as a
  // dark brown strip in the shade of the island.
  ground: {
    grass: [128, 140, 78], sand: [170, 162, 92], rock: [116, 122, 98], forest: [62, 72, 42], soil: [158, 140, 106],
    gravel: [172, 164, 146],
  },
  spawn: { x: LOOKOUT[0] + 1, y: LOOKOUT[1] - 2, yaw: 30 },
  meta: {
    title: '井出沢',
    time: 'morning',
    // 5 m east and 2 degrees left of the knoll's line: the lookout falls in the lower-left corner (x 173 of 1600; 319 from
    // (0, 0)) while the bridge (x 427-718) and the ford's landings (622 / 1054) stay where the painting has them.
    // Pitch 14.2 (round 3; 14.7 before): a little more of the far country, so that the horizon ranges show above the
    // terrain's skyline (1.8-2.9 degrees up); the painting's horizon line (y about 70) asks for 14.7, its bridge (y 300) for 13.
    overlook: { east: 5, north: 0, height: CAMERA, bearing: 358, pitch: 14.2, fov: 36 },
    veg_policy: { range: 1500, far: 46000 },
    veg_look: { forms: true, spread: 0.7, light: 1 }, // varied tree silhouettes, per-tree width/brightness spread, foliage light and dark (W2c-33h)
    house_policy: { full_m: 160, swap_m: 220, cap: 60 },
    house_look: { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8 }, // per-kind roof/wall colours, wider house variation, thick textured thatch (W2c-34)
    // The morning sun from the right and behind the overlook (south-south-east, 47 degrees up). From the left-front, as
    // in the painting, the near slopes facing the overlook fell into shade (the knoll measured 49 against the painting's
    // 60; 73 with the sun behind).
    // Round 3: higher and further round (compared with lift 20 / turn 20, lift 24 / turn -20): the trees and the palisade
    // throw short clear shadows and the faces towards the overlook stay lit; the valley measured lighter.
    // Round 4: lift 28 -> 22 for longer shadows (y1: lift 18 took the grass box from 85 to 80 against the painting's 90;
    // with the round-4 roads in the box it measured 70, so not quite so low).
    sun: { turn_deg: 40, lift_deg: 22 },
    // Round 4: fewer, larger and softer cloud shadows (y1 soft2: no shadow left on the left bank or the lookout's slope).
    air: { haze: 2.5, mist: 8, cloud: 1.2, cloud_fine: 2, cloud_cover: 1.2, cloud_edge: 2 },
    sky: { heap: 0.55, blue: 2, turn: 310 }, // low cumulus rows and deeper blue sky; turn: which part of the cloud pattern lies north
    mist: { gain: 1.3, floor_m: 12, band: 1 },
    // Blue ranges behind the far hills.
    horizon: [
      // Ranges of different height and bearing overlapping behind the far hills and the wooded hill (the terrain's
      // skyline stands 1.8-2.9 degrees up; lower ranges were hidden behind it).
      // W2c-42: the overlook shows them only between the land beyond the map (y 40 of 900) and the top of the frame
      // (3.8 degrees up). The middle range (4.4 degrees) and the right one (5.6) rose past the top, so the top right was
      // one pale blue with no ridge ("faintly at the top edge"). Now a dark range (depth 0) stands across the centre with
      // its ridge 19-36 px down and sky above it, and the paler ranges show above it on both sides.
      { bearing_deg: 334, width_deg: 42, height_deg: 3.6, kind: 'range', depth: 0.5 },
      { bearing_deg: 354, width_deg: 45, height_deg: 3.6, kind: 'range', depth: 0 },
      { bearing_deg: 4, width_deg: 48, height_deg: 3.7, kind: 'range', depth: 0.45 },
      { bearing_deg: 30, width_deg: 40, height_deg: 4.3, kind: 'range', depth: 0.85 },
    ],
    // Mist on the water upstream of the ford and a band over the far valley and its hills.
    // W2c-42: the band's three sheets stood 880-980 m out, but the overlook is drawn at quality step 1, where placed mist
    // fades from 560 m and is gone at 700 m: the far hills had no band (two reviewers). They now lie 515 m out over
    // the valley floor, clear of the west hills and the camp's hill (sheets that cut a slope left stepped lines across
    // its wood), 17 m above it, in one row (the floor is flat at 14.3-14.9 m from x -240 to 90).
    // Thin sheets (height 1.5): with a wisp's two sheets 6 m apart, each sheet drew its own hard upper edge and the
    // band read as stripes.
    // Second pass (a reviewer saw the river's far end "透けたように白っぽい", and the band's top as lines): the overlook is
    // level with the sheets, so each sheet's feathered edge is one pixel from there and draws a hard line: the first three,
    // at 35.5, 33.5 and 32.1 m, stacked six strong ones (strength 1). Three sheets in one row, at one height, drew a single
    // thin straight strip, which read as a line of its own. Now eight faint sheets (strength 0.45) rise 0.7 m apart, from
    // 31.0 to 35.9 m: their edges fall two pixels apart and each adds a little, so the band's edge grows and fades like
    // fog's. (`lift_m` is the sheet's height less the wisp's own 1.5 m and the floor, 14.9 m, under its centre.)
    wisps: [
      { x: -30, y: 172, radius_m: 22, height_m: 3, lift_m: 0.5, strength: 0.4 },
      { x: -40, y: 260, radius_m: 40, height_m: 4, lift_m: 1, strength: 0.6 },
      { x: -100, y: 450, radius_m: 80, height_m: 6, lift_m: 1.5, strength: 0.7 },
      { x: -140, y: 650, radius_m: 120, height_m: 8, lift_m: 2, strength: 0.8 },
      { x: -55, y: 515, radius_m: 160, height_m: 1.5, lift_m: 14.6, strength: 0.45 },
      { x: -55, y: 515, radius_m: 160, height_m: 1.5, lift_m: 15.3, strength: 0.45 },
      { x: -55, y: 515, radius_m: 160, height_m: 1.5, lift_m: 16.0, strength: 0.45 },
      { x: -55, y: 515, radius_m: 160, height_m: 1.5, lift_m: 16.7, strength: 0.45 },
      { x: -55, y: 515, radius_m: 160, height_m: 1.5, lift_m: 17.4, strength: 0.45 },
      { x: -55, y: 515, radius_m: 160, height_m: 1.5, lift_m: 18.1, strength: 0.45 },
      { x: -55, y: 515, radius_m: 160, height_m: 1.5, lift_m: 18.8, strength: 0.45 },
      { x: -55, y: 515, radius_m: 160, height_m: 1.5, lift_m: 19.5, strength: 0.45 },
    ],
    // Travellers on the bridge road: they cross the bridge (the game draws them only near the viewer).
    flight: { road: 'bridge_road', groups: 4, size: [1, 2], speed: 0.9 },
    paddy: { water: true, rows_m: 0.5 },
    // The river holds more of the sky, and the foam behind its rocks turns white (W2c-33f).
    // W2c-40: white 0.7 -> 0.45. At 0.7 the flecks over the long, gently stepped lower threads read as white stripes from
    // the overlook (two reviewers); at 0.45 they stay as pale ripples (0.4 and 0.5 tried by address flag).
    water_look: { sky: 0.6, white: 0.45 },
    fields: { density: 0.5, reeds: true, shrubs: true },
  },
});

export default MAP;
