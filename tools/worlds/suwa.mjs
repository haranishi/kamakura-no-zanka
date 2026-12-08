// Blueprint: Suwa lakeside hamlet and war camp at dawn in early summer.
// Design coordinates: x east, y north (metres), origin under the overlook camera.
const freeze = v => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
};

export const MAP = freeze({
  id: 'suwa',
  title: '諏訪',
  seed: 27,
  grid: {
    west: -600,
    east: 360,
    south: -150,
    north: 1010,
    cell: 2,
    minHeight: -12,
    maxHeight: 240,
    walk: [-140, 120, -80, 270],
  },
  terrain: [
    // Low lakeside plain (+1.5 to +3 around the lake).
    { op: 'plane', height: 2.2 },
    { op: 'noise', amp: 0.45, wave: 65, octaves: 2 },
    // Gentle hamlet/camp bench (+5.5 to +7 around (10, 85)) easing down to the shore.
    { op: 'mound', at: [10, 85], radius: [88, 76], rot: 0, height: 3.6, shape: 'dome' },
    // Gentle SE valley floor so the brook descends monotonically without dipping before the bench.
    { op: 'mound', at: [34, 6], radius: [78, 105], rot: 22, height: 5.0, shape: 'cos' },
    { op: 'mound', at: [70, -75], radius: [70, 85], rot: 25, height: 7.5, shape: 'cos' },
    // Rounded spur behind the camera, peaking near (-5, -35) at about +21.
    { op: 'mound', at: [-5, -35], radius: [58, 44], rot: 0, height: 17.2, shape: 'cos' },
    // Surrounding wooded massifs closed far outside the grid so borders never roll back down.
    // East massif.
    {
      op: 'massif',
      poly: [
        [70, -150], [60, 30], [62, 110], [55, 170], [30, 235],
        [26, 330], [45, 500], [90, 700], [150, 850],
        [160, 2500], [2000, 2500], [2000, -1600], [70, -1600],
      ],
      slope: 32,
      cap: 150,
      round: 40,
      relief: { amp: 18, wave: 85 },
    },
    // North rim (~25 m behind the far shore).
    {
      op: 'massif',
      poly: [
        [150, 855], [-50, 875], [-300, 870], [-495, 825],
        [-2000, 825], [-2000, 2500], [2000, 2500], [2000, 855],
      ],
      slope: 22,
      cap: 110,
      round: 35,
      relief: { amp: 12, wave: 105 },
    },
    // West rim (~30 m behind the west shore, curving smoothly into the south hills).
    {
      op: 'massif',
      poly: [
        [-500, 825], [-530, 500], [-500, 240], [-425, 130],
        [-330, 85], [-305, 15], [-265, -45], [-210, -120],
        [-200, -1600], [-2000, -1600], [-2000, 2500],
      ],
      slope: 25,
      cap: 120,
      round: 35,
      relief: { amp: 14, wave: 95 },
    },
    // South rising wooded ground behind the spur.
    {
      op: 'massif',
      poly: [
        [-2000, -65], [-220, -70], [-50, -65], [35, -72],
        [85, -110], [130, -165], [2000, -240], [2000, -1600], [-2000, -1600],
      ],
      slope: 14,
      cap: 60,
      round: 30,
      relief: { amp: 7, wave: 80 },
    },
    // Shrine hill dome and flat summit.
    { op: 'mound', at: [36, 142], radius: [26, 24], rot: 0, height: 11.5, shape: 'dome' },
    { op: 'flat', circle: [36, 142, 9], height: 16.5, blend: 6 },
    // Camp yard terrace.
    { op: 'flat', rect: [8, 52, 77, 125], height: 6.5, blend: 5 },
    // Enclosed lake basin at water level 0.
    {
      op: 'basin',
      poly: [
        [-300, 120], [-220, 140], [-160, 170], [-105, 180], [-46, 173],
        [-27, 189], [-10, 205], [5, 230], [14, 320], [30, 500],
        [70, 700], [120, 830], [-50, 850], [-300, 845], [-470, 800],
        [-500, 500], [-470, 250], [-400, 150],
      ],
      depth: 6,
      shore: 25,
      bank: 10,
    },
  ],
  rivers: [
    {
      id: 'brook',
      name: '小川',
      // Upstream segment south of (9, 47) routed west of kaido so kaido crosses only once at (-9, 86)
      // and mountain_path does not create an unintended 3rd crossing within the 40 m bridge separation limit.
      xy: [
        [105, -135], [76, -80], [46, -30], [28, 8], [17, 32], [9, 47], [4, 56],
        [-1.5, 68], [-6, 80], [-12, 92], [-19, 106], [-30, 130], [-42, 160], [-47, 178],
      ],
      width: 4,
      depth: 0.5,
      bank: 3,
      into: 'basin',
    },
  ],
  roads: [
    {
      id: 'kaido',
      name: '湖畔街道',
      kind: 'kaido',
      width: 4,
      xy: [
        [150, -150], [95, -90], [60, -40], [40, 10], [27, 40], [19, 58], [14, 70],
        [2, 80], [-12, 88], [-28, 96], [-40, 108], [-47, 130], [-54, 152], [-60, 171],
      ],
    },
    {
      id: 'camp_gate',
      name: '陣門道',
      kind: 'kaido',
      width: 3.5,
      xy: [[14, 70], [22, 74], [28, 79]],
    },
    // Moved upstream so the crossing at (10, 46.5) stays > 40 m from the kaido crossing near (-8.5, 86)
    // (kamakura-bridges.js enforces a 40 m minimum separation between bridges).
    {
      id: 'bridge_lane',
      name: '小橋の小径',
      kind: 'trail',
      width: 2.2,
      xy: [[23.5, 48], [16, 50], [10, 46.5], [5, 40], [-4, 39], [-14, 42], [-20, 47]],
    },
    {
      id: 'shrine_steps',
      name: '社の参道',
      kind: 'trail',
      width: 2,
      grade: 32,
      xy: [[8, 127], [14, 131], [27, 138], [34, 141]],
    },
    {
      id: 'mountain_path',
      name: '山道',
      kind: 'trail',
      width: 1.8,
      grade: 22,
      xy: [[40, 10], [58, 20], [75, 45], [68, 70], [86, 90], [79, 115], [100, 130], [93, 160], [116, 175]],
    },
    // Routed west of the brook to meet bridge_lane at (5, 40) so only the two intended bridges exist.
    {
      id: 'hill_path',
      name: '丘の道',
      kind: 'trail',
      width: 1.6,
      grade: 24,
      xy: [[-5, -32], [6, -12], [10, 12], [5, 40]],
    },
  ],
  landuse: [
    { class: 'soil', rect: [8, 52, 77, 125] },
    // Five paddy plots (each 8 x 10 m with 1.5 m between them) between x -42..-14, y 50..76.
    { class: 'paddy', rect: [-41.5, -33.5, 51, 61], level: 'auto', bund: 0.8 },
    { class: 'paddy', rect: [-32, -24, 51, 61], level: 'auto', bund: 0.8 },
    { class: 'paddy', rect: [-22.5, -14.5, 51, 61], level: 'auto', bund: 0.8 },
    { class: 'paddy', rect: [-41.5, -33.5, 62.5, 72.5], level: 'auto', bund: 0.8 },
    { class: 'paddy', rect: [-32, -24, 62.5, 72.5], level: 'auto', bund: 0.8 },
    // Two vegetable plots (~5 x 7 m) kept cleanly west of the brook bank.
    { class: 'soil', rect: [-5.5, -0.5, 50, 57] },
    { class: 'soil', rect: [-1.5, 3.5, 43.5, 49.5] },
  ],
  forest: {
    regions: [
      {
        where: 'massifs',
        density: 330,
        mix: { cedar: 0.28, evergreen: 0.22, deciduous: 0.42, pine: 0.08 },
        height: [13, 24],
      },
      // Wooded spur flanks south of the hamlet (organic outline around the spur).
      {
        where: [
          [-78, -55], [-62, -20], [-40, 2], [-5, 10],
          [32, 4], [54, -18], [62, -55], [45, -80], [-60, -80],
        ],
        density: 330,
        mix: { cedar: 0.28, evergreen: 0.22, deciduous: 0.42, pine: 0.08 },
        height: [13, 24],
      },
      // Shrine hill woods (top cleared by radius 9 clearing).
      {
        where: [
          [36, 168], [55, 160], [62, 142], [55, 124],
          [36, 116], [17, 124], [10, 142], [17, 160],
        ],
        density: 240,
        mix: { deciduous: 0.55, cedar: 0.35, evergreen: 0.10 },
        height: [13, 22],
      },
      // Scattered trees on remaining grass outside the hamlet.
      {
        where: 'rest',
        density: 25,
        mix: { deciduous: 0.60, pine: 0.20, cedar: 0.10, evergreen: 0.10 },
        height: [10, 18],
      },
    ],
    clearings: [
      [-5, -33, 10],
      [36, 142, 9],
      // Keep the hamlet and camp open so scattered trees stay on the outer meadows.
      [[-72, 52], [-55, 38], [52, 42], [58, 128], [22, 178], [-64, 174], [-74, 120]],
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  trees: [
    { species: 'deciduous', x: -30, y: 150, height: 18, crown: 7 },
    { species: 'deciduous', x: 2, y: 110, height: 17, crown: 6.5 },
    { species: 'deciduous', x: -62, y: 150, height: 19, crown: 7.5 },
    { species: 'deciduous', x: -20, y: 68, height: 16, crown: 6.5 },
    { species: 'deciduous', x: 22, y: 100, height: 17, crown: 7 },
    // Sacred tree beside the shrine (wrapped by shimenawa).
    { species: 'cedar', x: 30, y: 147, height: 26, crown: 10 },
  ],
  houses: {
    roofs: {
      koya: 'thatch',
      koya_b: 'thatch',
      koya_c: 'thatch',
      koya_d: 'thatch',
      machiya: 'thatch',
    },
    // [kind, x, y, yaw_deg_clockwise_from_north] (front facing nearest road).
    list: [
      ['machiya', -9, 53, 180],
      ['machiya_b', -22.5, 79, 35],
      ['koya', -44, 98, 45],
      ['koya_b', -29, 107.5, 225],
      ['kura', -6, 98.5, 195],
      ['banya', 2, 92, 180],
      ['koya_c', 8, 60, 70],
      ['koya_d', -38, 86, 25],
      // Lakeside row.
      ['koya', -28, 168, 250],
      ['koya_b', -14, 160, 260],
      ['banya_b', -3, 172, 260],
      ['koya_c', 8, 157, 250],
      // Moved from (-40, 150) off the brook channel onto dry ground between kaido and brook.
      ['koya_d', -45.5, 149, 285],
      // Storehouses east of kaido.
      ['kura_b', 30, 62, 290],
      ['banya', 36, 52, 290],
      ['machiya_c', 46, 66, 270],
      // Hamlet fill.
      ['koya', -56, 116, 70],
      ['koya_b', -62, 134, 72],
      ['koya_c', -19.5, 123, 250],
      ['koya_d', -8, 118, 250],
      ['banya_b', -50, 82, 45],
    ],
  },
  works: {
    schema: 'kz-works/0.1',
    piers: [
      { id: 'suwa_pier', xy_m: [[-60, 172], [-62, 196]], width_m: 2.4, deck_m: 0.6 },
    ],
    moorings: [
      { x: -58, y: 190, yaw_deg: 20, kind: 'boat' },
      { x: -66, y: 186, yaw_deg: 200, kind: 'boat' },
    ],
    fences: [
      { id: 'kaido_rail', kind: 'rail', height_m: 1.0, xy_m: [[20, 50], [12, 66]] },
    ],
  },
  sets: {
    schema: 'kz-sets/0.1',
    walls: [
      { type: 'palisade', xy_m: [[8, 81], [8, 125], [52, 125], [52, 77], [34, 77]] },
      { type: 'palisade', xy_m: [[22, 77], [8, 77], [8, 81]] },
      { type: 'bamboo_fence', xy_m: [[-5.7, 49.8], [-0.3, 49.8], [-0.3, 57.2], [-5.7, 57.2], [-5.7, 49.8]] },
      { type: 'bamboo_fence', xy_m: [[-1.7, 43.3], [3.7, 43.3], [3.7, 49.7], [-1.7, 49.7], [-1.7, 43.3]] },
    ],
    items: [
      { type: 'gate', x: 28, y: 77, yaw: 180, width: 5 },
      { type: 'tower', x: 47, y: 100, yaw: 270 },
      { type: 'tent', style: 'ridge', x: 20, y: 112, yaw: 180 },
      { type: 'tent', style: 'ridge', x: 34, y: 114, yaw: 180 },
      { type: 'tent', style: 'ridge', x: 44, y: 110, yaw: 200 },
      { type: 'tent', style: 'ridge', x: 40, y: 92, yaw: 250 },
      { type: 'banner', x: 24, y: 76 },
      { type: 'banner', x: 32, y: 76 },
      { type: 'banner', x: 12, y: 100 },
      { type: 'banner', x: 30, y: 104 },
      { type: 'banner', x: 48, y: 118 },
      { type: 'banner', x: 16, y: 122 },
      { type: 'bales', x: 14, y: 90, count: 18 },
      { type: 'bales', x: 18, y: 86, count: 10 },
      { type: 'lumber', x: 46, y: 84, yaw: 90 },
      { type: 'shed', x: -6, y: 91, yaw: 200, size: [10, 4], roof: 'board' },
      { type: 'bales', x: -6, y: 91, count: 14 },
      { type: 'shed', x: 33, y: 66, yaw: 250, size: [8, 4], roof: 'thatch' },
      { type: 'torii', x: 15, y: 131, yaw: 240 },
      { type: 'shrine', x: 38, y: 144, yaw: 230 },
      { type: 'shimenawa', x: 30, y: 147, radius: 0.9 },
      { type: 'steps', xy_m: [[10, 128], [27, 138]], width: 2 },
      { type: 'campfire', x: 30, y: 98 },
      { type: 'cart', x: 22, y: 64, yaw: 20, load: 'bales' },
    ],
  },
  places: [
    { id: 'spur', name: '南の丘', x: -5, y: -33 },
    { id: 'hamlet', name: '湖畔の里', x: -20, y: 95, reach: true },
    { id: 'camp', name: '結集の陣', x: 30, y: 100, reach: true },
    { id: 'shrine', name: '丘の社', kind: 'shrine', x: 36, y: 142, reach: true },
    { id: 'pier', name: '桟橋', x: -60, y: 170, reach: true },
    // Moved with bridge_lane to the actual bridge site (> 40 m from kaido bridge).
    { id: 'bridge', name: '小川の橋', x: 10, y: 46.5, reach: true },
  ],
  spawn: { x: -5, y: -32, yaw: 10 },
  meta: {
    title: '諏訪',
    time: 'morning',
    overlook: { east: 0, north: 0, height: 30.5, bearing: 0, pitch: 10, fov: 36 },
    veg_policy: { range: 1200, far: 20000 },
    house_policy: { full_m: 160, swap_m: 220, cap: 60 },
    sea: { surf_scale: 0.08 },
    air: { haze: 3, mist: 6 },
    mist: { gain: 1.2, floor_m: 0 },
    flight: { road: 'kaido', groups: 3, size: [2, 4], speed: 0.9 },
    paddy: { water: true },
    fields: { density: 1 },
  },
});

export default MAP;
