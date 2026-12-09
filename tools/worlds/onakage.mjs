// Blueprint: Onakage moor (女影原), a round grassy hill above the highway, on an early summer morning.
// Design coordinates: x east, y north (metres), origin under the overlook camera.
//
// The lie of the land: a broad upland tilts down to the north-east. On it stands a round knoll, the subject of the
// picture, with its top 93 m north of the overlook. The highway comes up from the south on the knoll's east side and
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
const TOP_H = 60; // its height; the overlook camera stands 11 m above it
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
// then on north into the open moor.
const KAIDO = [
  [-10, -150], [-4, -80], [2, -20], [8, 35], [23, 55], [47, 97], GATE, [80, 180], [90, 260], [95, 360],
];
const KAIDO_BEARING = 27; // the highway's direction through the gate
// The footpath along the wood's edge to the camp, branching off the highway below the knoll.
const EDGE_PATH = [[10, 45], [-5, 50], [-15, 70], [-22, 95], [-30, 120], [-38, 138]];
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
    // West woods and three ridges in the north. Each ridge is higher than the one before it, so that the overlook (71 m)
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
    { op: 'flat', rect: [-50, -34, 137, 151], height: CAMP_H, blend: 8 },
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
    { class: 'soil', rect: [-56, -34, 66, 92] },
    {
      // Four plots, each longer toward the overlook than across (rows that run toward the viewer show as rows).
      class: 'paddy', level: 'auto', poly: [[-54, 68], [-36, 68], [-36, 90], [-54, 90]],
      dikes: [[[-45, 68], [-45, 90]], [[-54, 80], [-45, 80]], [[-45, 77], [-36, 77]]],
    },
    // The dry field beside them, and the trodden yard in front of the farmhouses.
    { class: 'soil', rect: [-34, -28.5, 70, 88] },
    { class: 'mud', poly: [[-44, 100], [-35, 97], [-32, 105], [-40, 110], [-50, 106]], feather: 2 },
    { class: 'mud', rect: [-50, -34, 137, 151], feather: 2 },
    { class: 'mud', circle: [...GATE, 7], feather: 2 },
    trodden(KAIDO.slice(1), 2.6), // from just inside the grid's south edge
    trodden(EDGE_PATH, 1.2),
    // Rock outcrops on the knoll, and the bare top of the archer's rock.
    { class: 'rock', circle: [...ROCK, 4.5], feather: 1.5 },
    ...[[16.5, 95.5, 4], [30, 98, 4], [2, 60, 4], [22, 64, 4], [3, 44, 3.5], [13.5, 49, 3]].map(([x, y, r]) => ({
      class: 'rock',
      circle: [x, y, r],
      feather: 1.5,
    })),
  ],
  forest: {
    regions: [
      { where: 'massifs', density: 280, mix: { deciduous: 4, evergreen: 3, cedar: 2, pine: 1 }, height: [14, 24] },
      {
        where: [
          [-500, -150], [-30, -150], [-26, 20], [-24, 50], [-30, 62], [-62, 62], [-70, 100], [-62, 124], [-36, 128],
          [-32, 150], [-28, 175], [-10, 215], [10, 300], [-500, 300],
        ],
        density: 240, mix: { deciduous: 5, evergreen: 2, pine: 1, cedar: 1 }, height: [12, 22],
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
      [[-54, 132], [-34, 118], [-25, 128], [-27, 150], [-33, 156], [-54, 154]],
      { circle: [...GATE, 12] },
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  // The bamboo grove behind the camp: a pale band between the tent and the dark wood.
  bamboo: [{ where: [[-66, 154], [-38, 154], [-34, 174], [-44, 192], [-66, 190]], density: 600, height: [8, 14] }],
  trees: [
    // On the knoll: low, broad trees of several kinds, and two short pines (the kit's tall pine is a bare pole with a
    // tuft). The summit tree stands just below the top on the near side, so that the scouts under it show against the
    // sunlit grass (on the very top they stood against the dark wood beyond).
    { species: 'deciduous', x: 5.5, y: 88, height: 9, crown: 12 },
    { species: 'maple', x: 27, y: 103, height: 6, crown: 7 },
    { species: 'deciduous', x: 31, y: 80, height: 4.5, crown: 7 },
    { species: 'deciduous', x: 12, y: 66, height: 6.5, crown: 8 },
    { species: 'evergreen', x: -5, y: 74, height: 7, crown: 6 },
    { species: 'pine', x: -8, y: 90, height: 7, crown: 4.5 },
    { species: 'maple', x: -1, y: 105, height: 7.5, crown: 7 },
    { species: 'pine', x: 39, y: 70, height: 6, crown: 4 },
    // The knoll's west flank above the footpath: a loose wood of low trees of several kinds and sizes.
    { species: 'deciduous', x: -12, y: 82, height: 5.5, crown: 7 },
    { species: 'evergreen', x: -13, y: 97, height: 7, crown: 6 },
    { species: 'maple', x: -9, y: 110, height: 6.5, crown: 7 },
    { species: 'deciduous', x: -16, y: 108, height: 4.5, crown: 6 },
    { species: 'deciduous', x: -14, y: 118, height: 7, crown: 8 },
    { species: 'evergreen', x: -4, y: 116, height: 6, crown: 5.5 },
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
    { species: 'deciduous', x: 26, y: 70, height: 2, crown: 2.5 },
    { species: 'deciduous', x: 26, y: 47, height: 3.5, crown: 3.5 },
    { species: 'deciduous', x: 27.5, y: 48.5, height: 2.5, crown: 3 },
    { species: 'deciduous', x: 5, y: 55, height: 3, crown: 3 },
    { species: 'deciduous', x: 6.5, y: 56.5, height: 2, crown: 2.5 },
    { species: 'deciduous', x: 18, y: 77, height: 3, crown: 3.5 },
    { species: 'deciduous', x: -17, y: 60, height: 4, crown: 4 },
    { species: 'deciduous', x: -15.5, y: 61.5, height: 2.5, crown: 3 },
    { species: 'deciduous', x: 49, y: 85, height: 3.5, crown: 4 },
    // Low bushes against the outcrops.
    ...[
      [14, 93], [19.5, 98], [27.5, 96], [33, 100], [-0.5, 58], [4.5, 62], [1, 63.5], [19.5, 61.5], [24.5, 66.5],
      [0.5, 41], [6, 42.5], [10.5, 50.5], [15, 52.5],
    ].map(([x, y], i) => ({ species: 'deciduous', x, y, height: 1.6 + (i % 3) * 0.3, crown: 2.2 + (i % 4) * 0.3 })),
    // Frame trees: a low broadleaf under the lower left corner (the paddies show above its crown), and two at the right
    // edge beside the highway.
    { species: 'deciduous', x: -12, y: 20, height: 6, crown: 6 },
    { species: 'deciduous', x: 22, y: 38, height: 7, crown: 7 },
    { species: 'deciduous', x: 15, y: 30, height: 6.5, crown: 7 },
  ],
  houses: {
    forms: true, // W2c-34: deep-eaved house shapes made in code (tools/lib/map-house-forms.mjs)
    // The farmhouse is the long house, thatched, turned so that the overlook sees a gable end and one slope (side on,
    // it showed one long slope: a flat slab. The taller long house of the kit carries a lookout turret).
    roofs: { machiya: 'thatch', koya_b: 'thatch' },
    list: [['machiya', -50, 99, 125], ['koya_b', -58, 114, 120]],
  },
  works: {
    schema: 'kz-works/0.1',
    rocks: [
      // The outcrops of the art target, one per disc. The summit's stands north-east of the scouts (the game does not
      // keep men off these stones). The two in front stand west of the highway: at the target's (12, 40) the stones lay
      // on the road, and (32, 30) is outside the overlook's frame.
      { id: 'summit_rocks', shape: 'disc', x: 16.5, y: 95.5, radius: 3.5, count: 9, size_m: [0.8, 2.4] },
      { id: 'shoulder_rocks', shape: 'disc', x: 30, y: 98, radius: 4, count: 9, size_m: [0.8, 2.4] },
      { id: 'slope_rocks_w', shape: 'disc', x: 2, y: 60, radius: 4, count: 9, size_m: [0.7, 2.2] },
      { id: 'slope_rocks_e', shape: 'disc', x: 22, y: 64, radius: 4, count: 9, size_m: [0.7, 2.2] },
      { id: 'front_rocks_w', shape: 'disc', x: 3, y: 44, radius: 3.5, count: 8, size_m: [0.7, 2.2] },
      { id: 'front_rocks_e', shape: 'disc', x: 13.5, y: 49, radius: 3, count: 7, size_m: [0.7, 2] },
      // Boulders round the south and west foot of the archer's rock (its top stays free for the two men).
      {
        id: 'archer_rock', shape: 'line', xy_m: [[-16, 36], [-15.5, 31.5], [-12.5, 29.5], [-8, 29.5]],
        width: 2.5, count: 7, size_m: [1, 2.4],
      },
    ],
  },
  sets: {
    schema: 'kz-sets/0.1',
    items: [
      // The checkpoint: a gate across the highway (the road runs through it, so it is walked through), palisade wings
      // to both sides and two white banners. 4.5 m wide: the road is 3.5 m.
      { type: 'gate', x: GATE[0], y: GATE[1], yaw: KAIDO_BEARING + 180, width: 4.5 },
      { type: 'banner', x: 68.2, y: 129.6, height: 7 },
      { type: 'banner', x: 61.2, y: 133.2, height: 7 },
      // The camp: an awning, a small tent, bales, a loaded cart, a fire and two banners.
      { type: 'tent', style: 'awning', x: -43, y: 146, yaw: 160, size: [12, 6] },
      { type: 'bales', x: -37, y: 141, count: 30 },
      { type: 'cart', x: -46, y: 140, yaw: 40, load: 'bales' },
      { type: 'banner', x: -35, y: 146, height: 8 },
      { type: 'banner', x: -50, y: 143, height: 8 },
      { type: 'tent', style: 'ridge', x: -37.5, y: 148.5, yaw: 160, size: [6, 4] },
      { type: 'campfire', x: -42.5, y: 138.2 },
      // The farm's board shed (the two thatched houses are in houses.list). There is no drying-rack piece.
      { type: 'shed', x: -40, y: 107, yaw: 200, size: [6, 3.5], roof: 'board', wall: 'back' },
    ],
    walls: [
      { type: 'palisade', xy_m: [along(GATE, KAIDO_BEARING + 90, 2.6), along(GATE, KAIDO_BEARING + 90, 14)] },
      { type: 'palisade', xy_m: [along(GATE, KAIDO_BEARING - 90, 2.6), along(GATE, KAIDO_BEARING - 90, 14)] },
      { type: 'bamboo_fence', xy_m: [[-60, 102], [-60, 90.5], [-52, 90.5]] },
    ],
  },
  // Three scouts under the summit tree; the archer in a straw cape and a seated man on the rock in the left foreground;
  // two guards at the gate and five men in the camp.
  soldiers: [
    { x: 12.5, y: 82, yaw: 20, kind: 'scout', count: 3, spread: 2, form: 'cluster' },
    { x: -11, y: 34, yaw: 20, kind: 'archer', count: 1, cape: 1 },
    { x: -9.5, y: 33, yaw: 40, kind: 'scout', count: 1, pose: 'sit' },
    { x: 62, y: 128, yaw: 207, kind: 'guard', count: 1 },
    { x: 67.5, y: 127, yaw: 207, kind: 'guard', count: 1 },
    { x: -40, y: 139, yaw: 150, kind: 'spear', count: 2, spread: 1.5 },
    { x: -44, y: 141.5, yaw: 200, kind: 'scout', count: 2, spread: 1.6 },
    { x: -36.5, y: 143.5, yaw: 250, kind: 'guard', count: 1 },
    // Life on the road and at the farm: two travellers going up to the gate, a man in the yard and one on the dike.
    { x: 16.5, y: 46.5, yaw: 37, kind: 'scout', count: 2, spread: 1.4 },
    { x: -38.5, y: 103.5, yaw: 150, kind: 'scout', count: 1 },
    { x: -45, y: 79, yaw: 180, kind: 'scout', count: 1 },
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
  ground: { grass: [184, 202, 122], forest: [104, 114, 66], paddy: [88, 112, 60] },
  meta: {
    title: '女影原',
    time: 'morning',
    overlook: { east: 0, north: 0, height: TOP_H + 11, bearing: 0, pitch: 12.8, fov: 36 },
    veg_policy: { range: 1500, far: 46000 },
    veg_look: { forms: true, spread: 0.7 }, // varied tree silhouettes and per-tree width/brightness spread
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
    // Mist over the crests of the first and second ridges. The overlook stands lower than their crowns and sees no valley
    // floor behind them, so the sheets float at crown height: each veils the foot of the ridge behind it.
    wisps: [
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
    fields: { density: 0.2 },
  },
});

export default MAP;
