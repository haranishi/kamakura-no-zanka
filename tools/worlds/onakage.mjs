// Blueprint: Onakage moor (女影原), a round grassy hill above the highway, on an early summer morning.
// Design coordinates: x east, y north (metres), origin under the first overlook camera (moved 5 m east and 15 m south
// of it in W2c-35 round 2; see meta.overlook).
//
// The lie of the land: a broad upland tilts down to the north-east. On it stands a round knoll, the subject of the
// picture, with its top 93 m north of the origin. The highway comes up from the south on the knoll's east side and
// goes down to a checkpoint gate north-east of it. West of the knoll the upland breaks into a wooded hollow with a farm
// and its paddies; a footpath along the wood's edge leads north-west to a small camp on a shoulder. Three wooded ridges
// cross the north, each higher than the one before it, with mist lying in the valley before the last.
const freeze = v => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
};

const TOP = [13, 93]; // the summit of the round knoll
const TOP_H = 60; // its height; the overlook camera stood 11 m above it, and 25 m since W2c-35 round 2
const GATE = [65, 132]; // the checkpoint gate on the highway
const GATE_H = 43.3;
const CAMP = [-42, 144]; // the small camp on the shoulder at the wood's edge
const CAMP_H = 53;
const FIELDS_H = 37.5; // floor of the farm's paddies and field, 23 m below the summit
const ROCK = [-11, 34]; // the rock in the left foreground the archer stands on

// A point `d` metres from (x, y) along `bearing` (degrees clockwise from north).
const along = ([x, y], bearing, d) => [
  Math.round((x + d * Math.sin((bearing * Math.PI) / 180)) * 10) / 10,
  Math.round((y + d * Math.cos((bearing * Math.PI) / 180)) * 10) / 10,
];

// The highway: from the south edge past the foot of the overlook's ridge, up the knoll's east side and down to the gate,
// then on north into the open moor. Below the gate it climbs in an S with visible bends: east at the knoll's foot, north
// up its flank, east again, back west round a hollow of the flank and north-east to the gate (W2c-35: three straight
// legs read as a thick brown band; round 2 swung the upper legs from side to side so that the camera sees them bend;
// round 3 moved the first bend from (15, 38) to (14.5, 40), so that a roadside shrub of the wild-flower layer falls on
// the road, where none grows, and not on its verge).
// (W2c-42) The first point 1.3 m up its own line from (-10, -150), out of the frame. The game's villagers who walk the
// roads (dist/valley/kamakura-people.js) take their stretches from a hash of the road's whole length, and at the old
// length two of them walked the highway's foot within 50 m of the overlook: from 85 m up a pale grey figure on the bare
// earth, which both critics saw as a see-through ghost. At this length no stretch of the highway is given a walker
// (1.2 to 1.4 m all give none; 1.45, 2.6 and 3.2 m bring one back). Any change to the highway's length re-deals them.
const KAIDO = [
  [-9.89, -148.7], [-4, -80], [2, -20], [5, 12], [8, 30], [14.5, 40], [23, 44], [26, 55], [30, 66], [40, 73], [47, 84],
  [44, 97], [50, 110], [60, 121], GATE, [80, 180], [90, 260], [95, 360],
];
const KAIDO_BEARING = 27; // the highway's direction through the gate
// The footpath along the wood's edge to the camp, branching off the highway below the knoll (at its first bend since
// W2c-35, when the highway left (10, 45)).
const EDGE_PATH = [[17, 39.5], [9, 47], [-5, 51], [-15, 70], [-22, 95], [-30, 120], [-38, 138]];
// Down from the footpath into the hollow, to the front of the farm.
const FARM_PATH = [[-22, 95], [-33, 99], [-37, 101]];
// From the camp round the west end of the bank to the farmyard, along the wood's edge. (Straight down, the drop of 16 m
// made a 39 degree chute; in short bends the cut of one leg steepened the next.)
const CAMP_FARM = [[-44, 137], [-58, 136], [-68, 128], [-70, 116], [-66, 109], [-62, 106]];

// A line `d` metres to the right of a polyline in its direction of travel (to the left when negative).
const beside = (xy, d) =>
  xy.map(([x, y], i) => {
    const [ax, ay] = xy[Math.max(0, i - 1)];
    const [bx, by] = xy[Math.min(xy.length - 1, i + 1)];
    const len = Math.hypot(bx - ax, by - ay);
    return [Math.round((x + ((by - ay) / len) * d) * 10) / 10, Math.round((y - ((bx - ax) / len) * d) * 10) / 10];
  });
// Bare trodden earth along a road: the painted road alone is one or two cells wide and fades into the grass (from the
// overlook the highway did not read as a road at all).
const trodden = (xy, half) => ({ class: 'mud', poly: [...beside(xy, half), ...beside(xy, -half).reverse()], feather: 1 });
// The same as one strip of even width (W2c-35 round 3): a band for each leg and a disc at each bend. Offset outlines
// pinch at the bends, and a feather of 1 m on a band of 2 m to each side let the grass bite through it in places, so
// that from the moved overlook the highway showed as a faint broken trace.
const band = (xy, half, feather) => [
  ...xy.slice(1).map((b, i) => ({ class: 'mud', poly: [...beside([xy[i], b], half), ...beside([xy[i], b], -half).reverse()], feather })),
  ...xy.slice(1, -1).map(([x, y]) => ({ class: 'mud', circle: [x, y, half], feather })),
];

// (W2c-46) The highway's band from the knoll's foot to the gate: 4 m to each side, edges ragged by 0.2 m, in brown earth (the
// map's `sand`, which nothing else here uses). In the mud of the trodden paths it came out as bright as the sunlit grass
// beside it, a soft brown smear that two critics could not read as a road. The first leg keeps the old band: it runs
// through the open wood out of the frame, and cells it takes from the wood re-deal the wood's shuffle (760 trees moved).
// The entries stay one for one with the old band, so that the farm's apron edges, seeded by the landuse count, stay put.
const WIDE_BAND = band(KAIDO.slice(2, KAIDO.indexOf(GATE) + 1), 4, 0.2).map(b => ({ ...b, class: 'sand' }));

export const MAP = freeze({
  id: 'onakage',
  title: '女影原',
  seed: 2606,
  grid: {
    west: -760,
    east: 760,
    south: -150,
    north: 1250,
    cell: 2,
    minHeight: 0,
    maxHeight: 160,
    walk: [-200, 260, -130, 430],
  },
  terrain: [
    { op: 'plane', height: 39, at: [0, 0], tilt: [-0.02, -0.02] },
    { op: 'noise', amp: 1.2, wave: 140, octaves: 2 },
    // The upland, the round knoll, and the low ridge under the overlook.
    { op: 'mound', at: [32, 60], radius: [115, 220], rot: 0, height: 14, shape: 'cos' },
    { op: 'mound', at: [16, 94], radius: [38, 46], rot: 0, height: 10.5, shape: 'cos' },
    { op: 'mound', at: [-5, 14], radius: [36, 52], rot: 0, height: 7, shape: 'cos' },
    // Two low swells on the knoll's near side: without them it is a dome as even as a bowl turned over.
    { op: 'mound', at: [28, 60], radius: [20, 24], rot: 0, height: 3, shape: 'cos' },
    { op: 'mound', at: [-3, 68], radius: [14, 18], rot: 0, height: 2.2, shape: 'cos' },
    { op: 'mound', at: [31, 86], radius: [13, 10], rot: 0, height: 2.4, shape: 'cos' },
    { op: 'mound', at: [12, 52], radius: [12, 9], rot: 0, height: 1.8, shape: 'cos' },
    // A head on the top and a shallow dip below it on the near face.
    { op: 'mound', at: [15, 96], radius: [14, 12], rot: 0, height: 2, shape: 'cos' },
    { op: 'mound', at: [9, 71], radius: [11, 9], rot: 0, height: -1.4, shape: 'cos' },
    // Ridges, hollows and small steps on the knoll's faces (W2c-35: it read as one smooth mound): two spurs running down
    // from the top to the south-west and south-east with a hollow between them, a hollow on the east flank, a spur to
    // the west, and three low ledges across the near face. All stay 10 m and more from the summit.
    { op: 'mound', at: [1, 76], radius: [4, 14], rot: 35, height: 1.6, shape: 'cos' },
    { op: 'mound', at: [27, 77], radius: [4, 13], rot: -35, height: 1.5, shape: 'cos' },
    { op: 'mound', at: [16, 75], radius: [3.5, 8], rot: 0, height: -1.2, shape: 'cos' },
    { op: 'mound', at: [38, 89], radius: [4, 10], rot: -50, height: -1.3, shape: 'cos' },
    { op: 'mound', at: [-3, 99], radius: [4, 10], rot: 60, height: 1.2, shape: 'cos' },
    { op: 'mound', at: [20, 58], radius: [10, 2.5], rot: 80, height: 0.7, shape: 'dome' },
    { op: 'mound', at: [-3, 83], radius: [8, 2.2], rot: 70, height: 0.6, shape: 'dome' },
    { op: 'mound', at: [32, 70], radius: [7, 2], rot: 110, height: 0.6, shape: 'dome' },
    // Round 2: small knobs, hollows and a ledge on the faces the moved overlook looks straight at (the near face of the
    // knoll and the ground on both sides of the highway's first bends), where the grass still read as smooth.
    { op: 'mound', at: [-10, 46], radius: [4, 3], rot: 20, height: 0.8, shape: 'cos' },
    { op: 'mound', at: [-6, 40], radius: [3, 3], rot: 0, height: -0.6, shape: 'cos' },
    { op: 'mound', at: [0, 70], radius: [3, 5], rot: 30, height: -0.7, shape: 'cos' },
    { op: 'mound', at: [3, 66], radius: [5, 2], rot: 75, height: 0.6, shape: 'dome' },
    { op: 'mound', at: [11, 79], radius: [4, 3], rot: -30, height: 0.9, shape: 'cos' },
    { op: 'mound', at: [27, 82], radius: [3.5, 5], rot: -20, height: -0.8, shape: 'cos' },
    { op: 'mound', at: [33, 40], radius: [4, 3], rot: 50, height: 1, shape: 'cos' },
    // The north-west shoulder the camp stands on, and the hollow of the farm.
    { op: 'mound', at: [-45, 158], radius: [60, 70], rot: 0, height: 18, shape: 'cos' },
    { op: 'mound', at: [-52, 95], radius: [40, 45], rot: 0, height: -8, shape: 'cos' },
    // The floor of the hollow at the south end, two metres below the farmhouses: the paddies and the dry field.
    { op: 'mound', at: [-45, 80], radius: [24, 18], rot: 0, height: -4, shape: 'cos' },
    // (The bank between this floor and the footpath above it falls 8 to 13 m. With a blend narrower than 22 m it showed
    // as a band of rock colour; wider, the blend reached up the knoll's flank and steepened it instead.)
    { op: 'flat', rect: [-64, -33, 66, 91], height: FIELDS_H, blend: 22 },
    // The archer's rock: a low dome, steep enough to show as rock, with a flat enough top to stand on.
    { op: 'mound', at: ROCK, radius: [6, 5], rot: 0, height: 2.4, shape: 'dome' },
    // (W2c-41) Its top levelled 1.5 m north of the crown. The dome's north half fell away from the overlook as steeply as its
    // line of sight (31 degrees), so the archer stood against the shaded grass beyond; level, his whole height and the bow
    // above it stand against the pale stone of the top.
    { op: 'flat', circle: [-11, 35, 3.5], height: 54.6, blend: 2 },
    // West woods and three ridges in the north. Each ridge is higher than the one before it, so that the overlook (71 m; 85 m since W2c-35 round 2)
    // sees the face of each above the crest of the nearer one: the crowns of the third stand 1.5 to 2 degrees above the
    // horizon (the frame ends at 3.7) and hide the land beyond the map, which the game draws as a smooth pale band.
    // (All three lower than the overlook, they lay as one flat carpet of crowns under that band.)
    {
      op: 'massif',
      poly: [[-2000, -400], [-120, -400], [-110, -100], [-100, 60], [-110, 200], [-90, 320], [-2000, 320]],
      slope: 16, cap: 45, round: 40, relief: { amp: 6, wave: 150 },
    },
    // The first ridge has a gap where the highway goes through to the moor beyond.
    {
      op: 'massif',
      poly: [[-2000, 380], [-200, 395], [-60, 400], [60, 430], [70, 470], [-80, 520], [-300, 540], [-2000, 520]],
      slope: 14, cap: 34, round: 30, relief: { amp: 7, wave: 120 },
    },
    {
      op: 'massif',
      poly: [[150, 420], [400, 400], [2000, 380], [2000, 540], [420, 560], [160, 500]],
      slope: 14, cap: 36, round: 30, relief: { amp: 7, wave: 120 },
    },
    {
      op: 'massif',
      poly: [
        [-2000, 640], [-300, 680], [0, 650], [300, 690], [2000, 660], [2000, 820], [200, 840], [-200, 790], [-2000, 800],
      ],
      slope: 15, cap: 52, round: 40, relief: { amp: 10, wave: 180 },
    },
    {
      op: 'massif',
      poly: [[-2000, 900], [-250, 930], [100, 900], [400, 950], [2000, 900], [2000, 2000], [-2000, 2000]],
      slope: 22, cap: 62, round: 50, relief: { amp: 14, wave: 260 },
    },
    // Summits on the third ridge: a skyline with heads and saddles instead of a level crest.
    { op: 'mound', at: [-420, 1150], radius: [300, 170], rot: 0, height: 10, shape: 'cos' },
    { op: 'mound', at: [240, 1170], radius: [280, 160], rot: 0, height: 6, shape: 'cos' },
    { op: 'mound', at: [640, 1150], radius: [240, 160], rot: 0, height: 9, shape: 'cos' },
    { op: 'mound', at: [-60, 1200], radius: [200, 140], rot: 0, height: 3, shape: 'cos' },
    // The camp's floor, enlarged in W2c-35 (it was 16 by 14 m and too small to read) to the east and north only:
    // further west or south the paths down to the farm and up from the knoll grew steeper by 4 degrees.
    { op: 'flat', rect: [-50, -28, 137, 155], height: CAMP_H, blend: 8 },
    { op: 'flat', circle: [...GATE, 6], height: GATE_H, blend: 5 },
  ],
  roads: [
    { id: 'kaido', name: '街道', kind: 'kaido', width: 3.5, xy: KAIDO },
    { id: 'edge_path', name: '森の縁の道', kind: 'trail', width: 1.5, xy: EDGE_PATH },
    { id: 'farm_path', name: '農家への道', kind: 'trail', width: 1.2, xy: FARM_PATH },
    { id: 'camp_farm', name: '営から農家へ', kind: 'trail', width: 1.2, xy: CAMP_FARM },
  ],
  landuse: [
    // A bare earth bund round the paddies: without it the flooded plots ran into the light grass about them.
    { class: 'soil', rect: [-68, -34, 66, 92] },
    {
      // Four plots, each longer toward the overlook than across (rows that run toward the viewer show as rows).
      class: 'paddy', level: 'auto', poly: [[-54, 68], [-36, 68], [-36, 90], [-54, 90]],
      dikes: [[[-45, 68], [-45, 90]], [[-54, 80], [-45, 80]], [[-45, 77], [-36, 77]]],
    },
    // A second paddy west of them (W2c-35), two plots. (Outside the overlook's frame: it is for the walk to the farm.)
    { class: 'paddy', level: 'auto', poly: [[-66.5, 68], [-57, 68], [-57, 90], [-66.5, 90]], dikes: [[[-66.5, 79], [-57, 79]]] },
    // A dry field west of the farmhouses (W2c-35).
    { class: 'soil', rect: [-74, -64, 93, 104], feather: 1 },
    // A small dry field on the slope above the farmyard, between the houses and the shed. (W2c-35 made it a terraced
    // paddy at the slope's mean level: the cut on its north side stood 5 m high and steeper than 40 degrees, and the
    // ground drew it as bare rock, beside the cottage's deeper cut; together they read from the overlook as a grey
    // see-through slab behind the farm (W2c-39). The checklist's divided fields are the paddies in front of the farm.)
    { class: 'soil', rect: [-52.5, -43.5, 108.5, 118.5], feather: 1 },
    // The dry field beside them, and the trodden yard in front of the farmhouses.
    { class: 'soil', rect: [-34, -28.5, 70, 88] },
    { class: 'mud', poly: [[-44, 100], [-35, 97], [-32, 105], [-40, 110], [-50, 106]], feather: 2 },
    { class: 'mud', rect: [-50, -28, 137, 155], feather: 2 },
    { class: 'mud', circle: [...GATE, 7], feather: 2 },
    // (2 m to each side: at 2.6 m the band was half again as wide as the 3.5 m road, W2c-35.)
    trodden(KAIDO.slice(1), 2), // from just inside the grid's south edge
    trodden(EDGE_PATH, 1.2),
    // Rock outcrops on the knoll, and the bare top of the archer's rock. (W2c-40: the top in the pale stone of ground.gravel,
    // which no other ground here uses. In the rock colour of the outcrops it lay in the shade of its own dome as dark earth,
    // and both critics saw the archer standing on a bank of soil.)
    { class: 'gravel', circle: [...ROCK, 5.5], feather: 1.5 },
    // (The east slope's outcrop moved from (19, 66) to (18, 67) in W2c-35 round 3, to keep 2 m clear of the highway's band.)
    ...[[16.75, 95.5, 3.8], [30, 98, 3], [2.2, 60.3, 4.5], [18, 67, 4.5], [2, 42, 3.8], [13.5, 49, 2.5]].map(([x, y, r]) => ({
      class: 'rock',
      circle: [x, y, r],
      feather: 1.5,
    })),
    // Round 3: the highway from below the overlook's frame up to the gate as one strip of bare earth, 3 m to each side,
    // its edges ragged by half a metre (last, so that nothing paints over it).
    ...band(KAIDO.slice(2, KAIDO.indexOf(GATE) + 1), 3, 0.5).map((b, i) => (i === 0 ? b : WIDE_BAND[i])),
  ],
  forest: {
    regions: [
      { where: 'massifs', density: 280, mix: { deciduous: 4, evergreen: 3, cedar: 2, pine: 1 }, height: [14, 24] },
      // The wood on the left. Denser since W2c-35 (285 trees/ha, 240 before), and its edge broken into bays: west of the
      // second paddy and north of the camp the edge steps back 10 to 15 m.
      {
        where: [
          [-500, -150], [-30, -150], [-26, 20], [-24, 50], [-30, 62], [-62, 62], [-73, 64], [-79, 84], [-70, 100],
          [-62, 124], [-36, 128], [-32, 150], [-28, 175], [-42, 186], [-31, 198], [-10, 215], [10, 300], [-500, 300],
        ],
        density: 285, mix: { deciduous: 5, evergreen: 2, pine: 1, cedar: 1 }, height: [10, 23],
      },
      // The wooded bank between the footpath and the farm. Low trees: the overlook sees the camp over their crowns, and
      // the morning sun reaches the farmyard over them. (At 10 to 18 m they hid the camp and laid the farm in shade.)
      {
        where: [[-25, 66], [-20, 80], [-21, 100], [-27, 110], [-34, 112], [-35, 100], [-31, 90], [-30, 72]],
        density: 200, mix: { deciduous: 5, evergreen: 1 }, height: [6, 9],
      },
      // The slope between the farm and the camp, under low trees as well (the overlook's line to the camp passes 5 to
      // 11 m over this ground).
      {
        where: [[-52, 117], [-36, 113], [-27, 112], [-25, 121], [-33, 124], [-52, 126]],
        density: 220, mix: { deciduous: 5, evergreen: 1 }, height: [5, 8],
      },
      // The bank between the farm's hollow and the knoll, under a low wood as the picture has it (bare, the steep
      // bank showed as a dark streak with flat faces).
      {
        where: [[-27, 68], [-18, 66], [-17, 80], [-17, 98], [-24, 100], [-30, 96], [-28, 80]],
        density: 260, mix: { deciduous: 4, maple: 1, evergreen: 1 }, height: [4, 7],
      },
      // The moor beyond and to the right of the gate, as far as the ridges, wooded since W2c-35 round 3: under the
      // 10 trees a hectare of the rest it showed from the moved overlook as an open savanna of lone trees on bright grass,
      // where the picture has wooded hills. Its edge is broken into bays and spurs; the highway keeps an open lane
      // through it (see the clearings).
      {
        where: [
          [-22, 205], [-12, 182], [6, 163], [22, 171], [38, 158], [54, 166], [70, 156], [84, 146], [86, 128], [80, 113],
          [92, 99], [108, 94], [122, 84], [150, 92], [190, 100], [240, 118], [340, 140], [340, 430], [190, 425],
          [150, 445], [100, 450], [60, 430], [0, 400], [-45, 392], [-62, 345], [-46, 304], [-34, 262], [-30, 228],
        ],
        density: 210, mix: { deciduous: 4, evergreen: 3, pine: 2, cedar: 1, maple: 1 }, height: [6, 20],
      },
      { where: 'rest', density: 10, mix: { deciduous: 2, pine: 1 }, height: [8, 14] },
    ],
    clearings: [
      // The knoll's open grass, from the wood's edge along the footpath to beyond the highway, and the ground the
      // overlook looks down on as far as the knoll (trees come from a seeded shuffle: any change elsewhere moves them).
      [
        [-17, 40], [-13, 60], [-17, 80], [-16, 100], [-22, 114], [-28, 130], [0, 152], [40, 152], [78, 120], [78, 60],
        [45, 25], [10, 18],
      ],
      [[-8, -6], [8, -6], [40, 30], [-20, 30]],
      { circle: [...ROCK, 7] },
      // The bank south of the paddies: the overlook sees the plots over it, past the trees of the lower left corner.
      [[-24, 22], [-12, 30], [-12, 64], [-64, 68], [-52, 22]],
      // The camp and the ground before it, open toward the overlook: its line of sight passes less than 5 m over the
      // ground here.
      [[-60, 130], [-34, 118], [-25, 128], [-27, 150], [-33, 157], [-60, 156]],
      { circle: [...GATE, 12] },
      // Round 3: the open ground before and round the gate (20 m), a lane 20 m wide along the highway through the new
      // wood beyond it, and glades in that wood: round the north field and two smaller ones.
      { circle: [...GATE, 20] },
      [...beside(KAIDO.slice(KAIDO.indexOf(GATE) - 1), 10), ...beside(KAIDO.slice(KAIDO.indexOf(GATE) - 1), -10).reverse()],
      { circle: [92, 300, 28] },
      [[150, 215], [172, 206], [188, 222], [176, 246], [154, 240]],
      [[14, 236], [30, 230], [36, 248], [22, 258], [10, 250]],
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  // The bamboo grove behind the camp: a pale band between the tent and the dark wood.
  // (Its front moved up to the enlarged camp in W2c-35.)
  // W2c-40: at 600 clumps a hectare and 8 to 14 m it stood no higher than the broadleaves round it, and both critics read it
  // as the dark wood. Now dense, taller than the wood's edge and in thicker clumps. (Its outline stays: a grove that grows
  // or moves takes ground from the wood, and every tree of the map moves with the wood's shuffle.)
  // W2c-41: 10 to 15 m (13 to 18 before). At 13 to 18 the pale leaf tops stood above the wood behind the camp against the
  // hazy ridges, an even pale block that a critic read as a board floating on the ridge; now they stay under its crowns.
  bamboo: [{ where: [[-70, 156.5], [-36, 157.5], [-32, 174], [-44, 194], [-70, 192]], density: 900, height: [10, 15], radius: [1.2, 2.4] }],
  trees: [
    // (W2c-35 round 3 moved the trees and bushes that stood within 2 m of the highway's band out from it: the tree at
    // (31, 80), the pine at (43, 69), and bushes at (52, 83.5), (30.5, 47.5), (32, 49), (26, 70), (19.5, 61.5) and
    // (24.5, 66.5).)
    // On the knoll: low, broad trees of several kinds, and two short pines (the kit's tall pine is a bare pole with a
    // tuft). The summit tree stands just below the top on the near side, so that the scouts under it show against the
    // sunlit grass (on the very top they stood against the dark wood beyond).
    { species: 'deciduous', x: 5.5, y: 88, height: 9, crown: 12 },
    { species: 'maple', x: 27, y: 103, height: 6, crown: 7 },
    { species: 'deciduous', x: 28, y: 86, height: 4.5, crown: 7 },
    { species: 'deciduous', x: 12, y: 66, height: 6.5, crown: 8 },
    { species: 'evergreen', x: -5, y: 74, height: 7, crown: 6 },
    { species: 'pine', x: -8, y: 90, height: 7, crown: 4.5 },
    { species: 'maple', x: -1, y: 105, height: 7.5, crown: 7 },
    // (A pine until W2c-41: alone on the bright slope, its leaning bare pole with a tuft read as a stick floating over the grass.)
    { species: 'deciduous', x: 47.5, y: 65, height: 6, crown: 5 },
    // The knoll's west flank above the footpath: a loose wood of low trees of several kinds and sizes.
    { species: 'deciduous', x: -12, y: 82, height: 5.5, crown: 7 },
    { species: 'evergreen', x: -13, y: 97, height: 7, crown: 6 },
    { species: 'maple', x: -9, y: 110, height: 6.5, crown: 7 },
    { species: 'deciduous', x: -16, y: 108, height: 4.5, crown: 6 },
    { species: 'deciduous', x: -14, y: 118, height: 7, crown: 8 },
    { species: 'evergreen', x: -4, y: 116, height: 6, crown: 5.5 },
    // (W2c-42) Low trees on the steep faces west of the knoll, where the ground drew long streaks of light and dark
    // down the slope (one critic: "stripes on the hill's left slope"): the bank face above the footpath, and the slope
    // from the farmyard up to the path below the camp. 2.5 m and more off the footpath, and low enough that the
    // overlook still sees the camp over them. Trees of this list do not move the wood's shuffle (veg_f32 compared).
    { species: 'deciduous', x: -15, y: 73, height: 4, crown: 5 },
    { species: 'deciduous', x: -16.5, y: 78, height: 3.5, crown: 4.5 },
    { species: 'evergreen', x: -16, y: 84, height: 4, crown: 4 },
    { species: 'deciduous', x: -14.5, y: 88, height: 4.5, crown: 5 },
    { species: 'deciduous', x: -11, y: 70, height: 3.5, crown: 4.5 },
    { species: 'evergreen', x: -8.5, y: 64.5, height: 3, crown: 3.5 },
    { species: 'deciduous', x: -28.5, y: 104, height: 3.5, crown: 4.5 },
    { species: 'deciduous', x: -29, y: 112, height: 4, crown: 4.5 },
    { species: 'deciduous', x: -25, y: 114, height: 3.5, crown: 4 },
    { species: 'evergreen', x: -24.5, y: 121.5, height: 3, crown: 3.5 },
    { species: 'deciduous', x: -32.5, y: 116, height: 3.5, crown: 4 },
    // Bushes on the slopes, most of them in twos.
    { species: 'deciduous', x: 20, y: 90, height: 2.5, crown: 3 },
    { species: 'deciduous', x: 21.5, y: 91.5, height: 2, crown: 2.5 },
    { species: 'deciduous', x: 34, y: 94, height: 3, crown: 3.5 },
    { species: 'deciduous', x: 35.5, y: 92.5, height: 2, crown: 2.5 },
    { species: 'deciduous', x: 16, y: 58, height: 2.5, crown: 3 },
    { species: 'deciduous', x: 17.5, y: 59.5, height: 2, crown: 2.5 },
    { species: 'deciduous', x: 40, y: 58, height: 3, crown: 3 },
    { species: 'deciduous', x: 8, y: 72, height: 2.5, crown: 3 },
    { species: 'deciduous', x: 9.5, y: 70.5, height: 2, crown: 2.5 },
    { species: 'deciduous', x: 23, y: 72, height: 2, crown: 2.5 },
    { species: 'deciduous', x: 34, y: 46, height: 3.5, crown: 3.5 },
    { species: 'deciduous', x: 35.5, y: 48, height: 2.5, crown: 3 },
    { species: 'deciduous', x: 5, y: 55, height: 3, crown: 3 },
    { species: 'deciduous', x: 6.5, y: 56.5, height: 2, crown: 2.5 },
    { species: 'deciduous', x: 18, y: 77, height: 3, crown: 3.5 },
    { species: 'deciduous', x: -17, y: 60, height: 4, crown: 4 },
    { species: 'deciduous', x: -15.5, y: 61.5, height: 2.5, crown: 3 },
    { species: 'deciduous', x: 57, y: 81, height: 3.5, crown: 4 },
    // Low bushes against the outcrops.
    ...[
      [14, 93], [19.5, 98], [27.5, 96], [33, 100], [-0.5, 58], [4.5, 62], [1, 63.5], [18.5, 61.5], [22.5, 67.5],
      [0.5, 41], [6, 42.5], [10.5, 50.5], [15, 52.5],
    ].map(([x, y], i) => ({ species: 'deciduous', x, y, height: 1.6 + (i % 3) * 0.3, crown: 2.2 + (i % 4) * 0.3 })),
    // (W2c-42) Three more at the feet of the front outcrop, which one critic saw sunk into the ground: its blocks met the
    // grass in a hard line. (A pale gravel disc under it did not show, and moved some 750 trees of the wood.)
    ...[[0.3, 38.1, 1.3, 1.8], [2.9, 37.9, 1.1, 1.6], [3.6, 42.1, 1.4, 1.8]].map(([x, y, height, crown]) => ({ species: 'deciduous', x, y, height, crown })),
    // Wind-bent pines and oaks of several sizes round the summit (W2c-35), with the summit tree and the maple: seven.
    { species: 'pine', x: 19, y: 101, height: 5, crown: 3.5 },
    { species: 'pine', x: 4, y: 99, height: 6.5, crown: 4 },
    { species: 'deciduous', x: 21.5, y: 86.5, height: 3.8, crown: 4.5 },
    { species: 'pine', x: 9, y: 106, height: 4.2, crown: 3 },
    { species: 'deciduous', x: -2, y: 92.5, height: 5.5, crown: 5 },
    // Thickets on the verges of the highway (W2c-35): three bushes at a time at every bend from the knoll's foot to the
    // gate, on alternate sides. 8.5 and 10 m off its centre since round 3 (5.6 m before), and the third bush of each set
    // stepped outward instead of toward the road, so that they stand 2 m and more clear of the band of bare earth.
    ...KAIDO.slice(3, 13).flatMap((_, i) => {
      const side = i % 2 ? -10 : 8.5; // the left-hand ones lie on the inner sides of the bends
      const [x, y] = beside(KAIDO, side)[i + 3];
      return [[0, 0], [1.3, 0.9], [0.6, -1.4]].map(([dx, dy], k) => ({
        species: (i + k) % 4 === 1 ? 'evergreen' : 'deciduous',
        x: Math.round((x + Math.sign(side) * dx) * 10) / 10,
        y: Math.round((y + dy) * 10) / 10,
        height: 1.4 + ((i + k) % 4) * 0.45,
        crown: 1.6 + ((i * 2 + k) % 3) * 0.5,
      }));
    }),
    // Round 2: ten clumps of three bushes scattered over the faces the moved overlook looks at.
    ...[[-12, 43], [-7, 40], [-13, 50], [-4, 67], [2, 71], [4, 77], [-3, 82], [13, 77], [25, 81], [32, 40]].flatMap(([x, y], i) =>
      [[0, 0], [1.2, -0.8], [-0.7, 1.1]].map(([dx, dy], k) => ({
        species: (i + k) % 3 === 2 ? 'evergreen' : 'deciduous',
        x: x + dx, y: y + dy, height: 1.2 + ((i + 2 * k) % 4) * 0.4, crown: 1.4 + ((i + k) % 3) * 0.4,
      }))),
    // Frame trees: a low broadleaf under the lower left corner (the paddies show above its crown), and two east of the
    // highway for the walk. (Round 2 moved these two from (25, 35.5) and (15, 30): seen from the moved overlook they
    // stood in front of the highway's first bends. W2c-39 moved them 8 m east, out of the frame: at (38, 30) and
    // (36, 24) the frame's right edge cut their crowns into one dark ragged mass in the lower right corner.)
    { species: 'deciduous', x: -12, y: 20, height: 6, crown: 6 },
    { species: 'deciduous', x: 46, y: 30, height: 7, crown: 7 },
    { species: 'deciduous', x: 44, y: 24, height: 6.5, crown: 7 },
  ],
  houses: {
    forms: true, // W2c-34: deep-eaved house shapes made in code (tools/lib/map-house-forms.mjs)
    // The farmhouse is the long house, thatched, turned so that the overlook sees a gable end and one slope (side on,
    // it showed one long slope: a flat slab. The taller long house of the kit carries a lookout turret).
    roofs: { machiya: 'thatch', koya_d: 'thatch' },
    // The second thatched house is the small hut on the flat ground east of the farmhouse, at the head of the paddies
    // (W2c-39). It stood on the slope behind the farmhouse (koya_b at (-58, 114.5)): its level pad took the height of the
    // trail beside it and cut 2 to 7 m into the slope, the ground drew the cut as rock, and from the overlook it read as
    // a grey see-through slab behind the farm. On that slope any house cuts 3 m or more; on the farm's flat ground in the
    // frame only this smallest hut fits between the farmhouse, the paddies and the path. Turned to 15 degrees, the overlook
    // sees one gable end and the south slope of its roof.
    list: [['machiya', -50, 99, 125], ['koya_d', -39, 95, 15]],
  },
  works: {
    schema: 'kz-works/0.1',
    rocks: [
      // The outcrops of the art target, one per disc. The summit's stands north-east of the scouts (the game does not
      // keep men off these stones). The two in front stand west of the highway: at the target's (12, 40) the stones lay
      // on the road, and (32, 30) is outside the overlook's frame.
      // (W2c-35: each of a different size and lie, where all six had been the same round heap: a reef running north-east
      // over the summit, a few big blocks on the shoulder, a low reef across the west slope, a broad scatter on the east
      // slope moved 3 m west, away from the new road, a short north-south reef and a single great block in front.)
      { id: 'summit_rocks', shape: 'line', xy_m: [[14.5, 93.5], [19, 97.5]], width: 2.5, count: 11, size_m: [0.9, 3.2] },
      { id: 'shoulder_rocks', shape: 'disc', x: 30, y: 98, radius: 2.2, count: 4, size_m: [1.4, 2.8] },
      { id: 'slope_rocks_w', shape: 'line', xy_m: [[-1.5, 59], [6, 61.5]], width: 2, count: 9, size_m: [0.5, 1.6] },
      { id: 'slope_rocks_e', shape: 'disc', x: 18, y: 67, radius: 4, count: 12, size_m: [0.6, 3] }, // (19, 66) r 4.5 before round 3
      { id: 'front_rocks_w', shape: 'line', xy_m: [[1.5, 39], [2.5, 45]], width: 2, count: 7, size_m: [0.7, 2.4] },
      { id: 'front_rocks_e', shape: 'disc', x: 12.8, y: 49.6, radius: 1.8, count: 3, size_m: [1.6, 3.4] }, // (13.5, 49) before round 3
      // Round 2: two low groups of small stones on the faces the moved overlook looks at.
      { id: 'face_stones_w', shape: 'disc', x: -8, y: 45.5, radius: 2.5, count: 5, size_m: [0.5, 1.2] },
      { id: 'face_stones_e', shape: 'disc', x: 29, y: 75.5, radius: 2.2, count: 4, size_m: [0.6, 1.2] },
      // Boulders round the archer's rock (its top stays free for the two men). On its north and east rim since W2c-40, where
      // the overlook sees them behind and beside the archer: round the south and west foot they lay at the frame's lower
      // edge, under the overlay text.
      {
        id: 'archer_rock', shape: 'line', xy_m: [[-16.5, 36.5], [-14, 38.6], [-9.5, 38.8], [-6, 36.5], [-5.5, 32.5]],
        width: 2, count: 9, size_m: [1, 2.4],
      },
    ],
  },
  sets: {
    schema: 'kz-sets/0.1',
    items: [
      // The checkpoint: a gate across the highway (the road runs through it, so it is walked through), palisade wings
      // to both sides and two white banners. 4.5 m wide: the road is 3.5 m.
      { type: 'gate', x: GATE[0], y: GATE[1], yaw: KAIDO_BEARING + 180, width: 4.5 },
      // (W2c-46) With the two dark bars of the crest (&bannercrest): a plain 7 m cloth, its pole a hairline from the overlook,
      // read in the final check as a board standing in the air.
      { type: 'banner', x: 68.2, y: 129.6, height: 7, crest: 'hikiryo' },
      { type: 'banner', x: 61.2, y: 133.2, height: 7, crest: 'hikiryo' },
      // The camp: an awning, a small tent, bales, two loaded carts, a fire and two banners.
      // (W2c-41: the carts broadside to the overlook, which sees both wheels' discs and the length of the bed, at the two
      // front corners of the floor clear of the awning; the main stack of bales half as large again. The one cart at 40
      // degrees stood three-quarter on under the awning's edge and two critics could not tell it, or the bales, apart.)
      // (W2c-41, the integration: the carts and the main stack are 1.3 times their size, the largest a piece may be (the camp
      // is 164 m off, a metre is 7.5 pixels), and the main stack is a wall of bales with square sides, which the overlook reads
      // as bales where a pyramid read as a cone of straw. The two stacks behind stay pyramids: as walls their footprints are
      // different, which moves some 420 trees of the wood.)
      // (W2c-46) The awning is now a raked sun shade of plain linen (the same footprint), its low front edge toward the
      // overlook: the flat awning, seen from 11 degrees above, was a striped strip 8 pixels high that two critics of three
      // could not tell as cloth. Now its top shows 77 by 22 pixels, sewn widths of linen over poles. The two carts have the
      // stout dark wheels of a cart built larger (&cartwheel): the slim rim drew a hairline, and the carts read as bales.
      { type: 'tent', style: 'shade', x: -43, y: 146, yaw: 160, size: [12, 6] },
      { type: 'bales', x: -37, y: 141, count: 45, stack: 'wall', width: 6, size: 1.3 },
      { type: 'cart', x: -47.5, y: 140, yaw: 72, load: 'bales', size: 1.3 },
      { type: 'cart', x: -31, y: 138.5, yaw: 252, load: 'bales', size: 1.3 },
      // (W2c-46) 6.5 m, not 8, with the crest, like the gate's: the same plain boards on both ends of the awning.
      { type: 'banner', x: -35, y: 146, height: 6.5, crest: 'hikiryo' },
      { type: 'banner', x: -50, y: 143, height: 6.5, crest: 'hikiryo' },
      { type: 'tent', style: 'ridge', x: -37.5, y: 148.5, yaw: 160, size: [6, 4] },
      { type: 'campfire', x: -42.5, y: 138.2 },
      // (W2c-35) Two more stacks of bales on the enlarged floor.
      { type: 'bales', x: -47.5, y: 152.5, count: 20, yaw: 30 },
      { type: 'bales', x: -31.5, y: 151.5, count: 14, yaw: 70 },
      // The farm's board shed (the two thatched houses are in houses.list). There is no drying-rack piece.
      // (W2c-42: turned from 200 to 350 degrees, so that its back wall faces the overlook from outside. At 200 the overlook
      // looked under the roof at the inside of that wall in shade, between the open posts, and both critics saw a grey-green
      // see-through face; at 20 it was the same wall in shade, near black. At 350 it shows its brown planks.)
      { type: 'shed', x: -40, y: 107, yaw: 350, size: [6, 3.5], roof: 'board', wall: 'back' },
    ],
    walls: [
      { type: 'palisade', xy_m: [along(GATE, KAIDO_BEARING + 90, 2.6), along(GATE, KAIDO_BEARING + 90, 14)] },
      { type: 'palisade', xy_m: [along(GATE, KAIDO_BEARING - 90, 2.6), along(GATE, KAIDO_BEARING - 90, 14)] },
      { type: 'bamboo_fence', xy_m: [[-60, 102], [-60, 90.5], [-52, 90.5]] },
      // (W2c-35) Fences on the west side of the second paddy and round the dry field.
      { type: 'bamboo_fence', xy_m: [[-67.5, 67], [-67.5, 91.5]] },
      { type: 'bamboo_fence', xy_m: [[-74.5, 92.5], [-74.5, 104.5], [-63.5, 104.5]] },
      // (W2c-35) Along the foot of the terraced paddy, above the farmyard.
      { type: 'bamboo_fence', xy_m: [[-53, 107.5], [-44, 107.5]] },
    ],
  },
  // Three scouts under the summit tree; the archer in a straw cape and a seated man on the rock in the left foreground;
  // two guards at the gate and five men in the camp.
  soldiers: [
    // (Under the summit tree's crown since W2c-35, 10 m in front of the top; at (12.5, 82) they stood 7 m from it.)
    { x: 7, y: 85.5, yaw: 20, kind: 'scout', count: 3, spread: 1.5, form: 'cluster' },
    // (W2c-40: turned from 20 to 250 degrees, to look out west over the farm, side on to the overlook. With his back to it
    // the body hid the bow and the cape showed as a small patch; side on, the bow in his near hand and the cape show in outline.)
    // (W2c-41: side on, the bow still lay over his body and all three critics saw a small figure without cape or bow. Now
    // facing the overlook, watching the highway come up from the south, 1.5 m nearer the rock's front edge so that he
    // stands against its pale top, and the largest a figure may be drawn: the bow beside him, its lacquered stave dark on
    // the stone, rises half a metre over his hat.)
    // (W2c-44: facing the overlook left the bow's YZ curve edge-on and <1 px wide, while the bright rounded cape matched
    // the pale stone in brightness. Now turned east (yaw 95) to watch the highway, 0.5 m nearer the rock's front so the
    // whole bow sits inside the pale top, with `watch: true` (`&archerwatch=0` reverts): a curved yumi held clear in front
    // of the body and a wide, dark-straw two-tier triangular mino with a fringed hem.)
    // (W2c-45: the figure is built at the ordinary archer's own size and drawn at x1.3 by `size`, like every sized figure:
    // body, hat and bow grow with it, while the mino and the stave keep the drawn size of W2c-44. Straw hat, pale
    // shoulders and a dark hem tier over plain cloth, so that the straw reads as a mino from the overlook.)
    // (W2c-46, WW31.5) All critics added that they could not tell the cape as a mino. Tried first within the cap: mid-grey
    // stone under him instead of the pale stone (the straw then stands 40 brighter than the rock, where it had matched it),
    // and the mino pale straw to the hem in two tiers (`&minobright=0`); the cape was still 12 pixels across. So this archer
    // alone grows with distance to x1.7 of the ordinary archer (`far_size`, `&archerfar=0`): x1.3 within 25 m, as before,
    // and x1.7 from 45 m on (the overlook is 58 m off), where the mino is 16 pixels across and 18 high.
    { x: -11, y: 32, yaw: 95, kind: 'archer', count: 1, cape: 1, size: 1.3, watch: true, far_size: 1.7 },
    { x: -8.5, y: 33.5, yaw: 40, kind: 'scout', count: 1, pose: 'sit' },
    { x: 62, y: 128, yaw: 207, kind: 'guard', count: 1 },
    { x: 67.5, y: 127, yaw: 207, kind: 'guard', count: 1 },
    { x: -40, y: 139, yaw: 150, kind: 'spear', count: 2, spread: 1.5 },
    { x: -44, y: 141.5, yaw: 200, kind: 'scout', count: 2, spread: 1.6 },
    { x: -36.5, y: 143.5, yaw: 250, kind: 'guard', count: 1 },
    // Life on the road and at the farm: two travellers going up to the gate, a man in the yard and one on the dike.
    { x: 19.5, y: 41.5, yaw: 53, kind: 'scout', count: 2, spread: 1.4 },
    { x: -38.5, y: 103.5, yaw: 150, kind: 'scout', count: 1 },
    { x: -45, y: 79, yaw: 180, kind: 'scout', count: 1 },
    // (W2c-35) One bent over the dry field and one on the bund between the two paddies.
    { x: -69, y: 98.5, yaw: 90, kind: 'scout', count: 1, pose: 'kneel' },
    { x: -55.5, y: 84, yaw: 200, kind: 'scout', count: 1 },
  ],
  places: [
    { id: 'summit', name: '丘の頂', x: TOP[0], y: TOP[1], reach: true },
    { id: 'rock', name: '弓手の岩', x: -9, y: 31, reach: true },
    { id: 'gate', name: '関所', x: 64, y: 129, reach: true },
    { id: 'camp', name: '営', x: -41, y: 141, reach: true },
    { id: 'farm', name: '農家', x: -38, y: 103, reach: true },
    { id: 'north_field', name: '北の野', x: 92, y: 300, reach: true },
  ],
  spawn: { x: 3, y: -12, yaw: 10 },
  // Grass far lighter than the default olive: the grass is drawn at under half the brightness of this colour, and with
  // the default the sunlit knoll came out at 56 of 255 where the picture has 79 (now 75). The forest floor is lighter
  // too, so that it does not show as a dark band where the low wood on the knoll's flank lets the ground through. The
  // paddies are darker than the default, to stand out from that grass.
  // The gravel colour is the stone of the archer's rock (W2c-40; the only gravel here). Mid-grey since W2c-46: as pale as
  // W2c-40 made it, it matched his straw cape in brightness. The sand is the highway's brown earth (W2c-46), and the road
  // cells take the same colour.
  ground: { grass: [184, 202, 122], forest: [104, 114, 66], paddy: [88, 112, 60], gravel: [146, 144, 140], sand: [146, 108, 72], road: [146, 108, 72] },
  meta: {
    title: '女影原',
    time: 'morning',
    // (W2c-35 round 2: moved 5 m east and 15 m south of the origin, raised from 71 to 85 m and tilted down from 12.8 to
    // 18 degrees with a 40 degree field, from 36. From the origin at 71 m the highway's legs above the knoll's foot ran
    // straight away from the camera and its bends lay in a 30-pixel strip at the right edge; from here the road climbs
    // from the lower centre to the gate at the upper right, and the knoll stands to its left with the farm at the left
    // edge. The top of the frame lies 2 degrees above the horizon.)
    overlook: { east: 5, north: -15, height: TOP_H + 25, bearing: 2, pitch: 18, fov: 40 },
    veg_policy: { range: 1500, far: 46000 },
    veg_look: { forms: true, spread: 0.7, light: 1 }, // varied tree silhouettes, per-tree width/brightness spread, foliage light and dark (W2c-33h)
    house_policy: { full_m: 160, swap_m: 220, cap: 60 },
    house_look: { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8 }, // per-kind roof/wall colours, wider house variation, thick textured thatch (W2c-34)
    // The picture's sun stands high at the right and far; from there the knoll's near face was in its own shade and
    // showed dark (the engine does not make back-lit grass glow). The sun is kept on the right, but on the near side:
    // the morning's own bearing, raised to mid-morning height. Shadows fall to the left, as they do in the picture.
    sun: { lift_deg: 20 },
    // Haze that pales each ridge behind the last. Light through gaps in the cloud: shadows 1.7 times as dark, in
    // patches a ninth of the size (about 60 m, two thirds of the knoll's width), their cores over three tenths of the
    // land and their edges a quarter as wide, so that six tenths of the land lie in the sun.
    air: { haze: 8, mist: 6, cloud: 1.7, cloud_fine: 9, cloud_cover: 1.5, cloud_edge: 4 },
    sky: { heap: 0.55, blue: 2, turn: 90 }, // low cumulus rows and deeper blue sky; turn: which part of the cloud pattern lies north
    mist: { gain: 1.3, floor_m: 20, band: 1 },
    // Far blue hills behind the third ridge, lowest in the middle where the picture shows the far valley.
    horizon: [
      { bearing_deg: 340, width_deg: 40, height_deg: 3.6, kind: 'range', depth: 0.7 },
      { bearing_deg: 8, width_deg: 36, height_deg: 2.8, kind: 'range', depth: 0.6 },
      { bearing_deg: 32, width_deg: 40, height_deg: 3.8, kind: 'range', depth: 0.3 },
    ],
    // W2c-40: mist in the low ground between the wooded moor and the first ridge, and in the ridge's gap where the highway goes
    // through. The sheets below this list lie 590 to 990 m from the overlook: the game draws a sheet whole only to 560 m (700 m
    // at the first lowered quality step, where the overlook is taken, and 900 m above it), so the critics saw no mist at all.
    // These lie 470 to 540 m out, and float over the crowns of the wood below them.
    wisps: [
      { x: -170, y: 350, radius_m: 110, height_m: 12, lift_m: 12, strength: 1 },
      { x: 30, y: 510, radius_m: 120, height_m: 12, lift_m: 14, strength: 1 },
      { x: 230, y: 370, radius_m: 110, height_m: 12, lift_m: 20, strength: 1 },
      // Mist over the crests of the first and second ridges. The overlook stands lower than their crowns and sees no valley
      // floor behind them, so the sheets float at crown height: each veils the foot of the ridge behind it.
      { x: -380, y: 735, radius_m: 150, height_m: 10, lift_m: 12, strength: 1 },
      { x: -60, y: 725, radius_m: 150, height_m: 10, lift_m: 12, strength: 1 },
      { x: 260, y: 745, radius_m: 150, height_m: 10, lift_m: 12, strength: 1 },
      { x: -330, y: 465, radius_m: 120, height_m: 8, lift_m: 14, strength: 0.8 },
      { x: 420, y: 480, radius_m: 140, height_m: 8, lift_m: 14, strength: 0.8 },
      // And before the third.
      { x: -470, y: 950, radius_m: 160, height_m: 12, lift_m: 14, strength: 1 },
      { x: 0, y: 925, radius_m: 160, height_m: 12, lift_m: 14, strength: 1 },
      { x: 480, y: 955, radius_m: 160, height_m: 12, lift_m: 14, strength: 1 },
    ],
    paddy: { water: true, rows_m: 0.22 },
    // Few wild flowers: the picture's grass is plain, with plumes of pampas grass (at 0.4 they showed from the overlook
    // as a regular scatter of yellow dots).
    // Shrubs on the forest edges and the road verges (W2c-35).
    fields: { density: 0.2, shrubs: true },
  },
});

export default MAP;
