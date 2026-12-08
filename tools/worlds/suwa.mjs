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
    west: -820,
    east: 380,
    south: -150,
    north: 1420,
    cell: 2,
    minHeight: -12,
    maxHeight: 330,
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
        [26, 330], [45, 500], [90, 700], [175, 900], [215, 1000],
        [215, 2500], [2000, 2500], [2000, -1600], [70, -1600],
      ],
      slope: 30,
      cap: 215,
      round: 40,
      relief: { amp: 20, wave: 200 },
    },
    // North rim (~25 m behind the far shore).
    {
      op: 'massif',
      poly: [
        [215, 925], [70, 1012], [-120, 1037], [-340, 1012], [-545, 925],
        [-2000, 925], [-2000, 2500], [2000, 2500], [2000, 925],
      ],
      slope: 25,
      cap: 175,
      round: 40,
      relief: { amp: 20, wave: 280 },
    },
    // Separate summits on the far range so the skyline has peaks and saddles instead of one even wall.
    { op: 'mound', at: [-470, 1350], radius: [330, 300], rot: 15, height: 60, shape: 'cos' },
    { op: 'mound', at: [-40, 1400], radius: [380, 330], rot: -10, height: 85, shape: 'cos' },
    { op: 'mound', at: [270, 1250], radius: [300, 320], rot: 30, height: 55, shape: 'cos' },
    { op: 'mound', at: [-720, 760], radius: [300, 340], rot: 0, height: 65, shape: 'cos' },
    // West rim (~30 m behind the west shore, curving smoothly into the south hills).
    {
      op: 'massif',
      poly: [
        [-545, 925], [-617, 640], [-587, 380], [-495, 215], [-425, 130],
        [-330, 85], [-305, 15], [-265, -45], [-210, -120],
        [-200, -1600], [-2000, -1600], [-2000, 2500],
      ],
      slope: 28,
      cap: 190,
      round: 35,
      relief: { amp: 20, wave: 220 },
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
    { op: 'mound', at: [40, 143], radius: [34, 27], rot: 20, height: 11.5, shape: 'cos' },
    { op: 'flat', circle: [36, 142, 8], height: 16.5, blend: 7 },
    // Camp yard terrace.
    { op: 'flat', rect: [8, 52, 77, 125], height: 6.5, blend: 5 },
    // Enclosed lake basin at water level 0.
    {
      op: 'basin',
      poly: [
        [-300, 120], [-220, 140], [-160, 170], [-105, 180], [-46, 173],
        [-27, 189], [-10, 205], [5, 230], [14, 320], [30, 500],
        [70, 700], [150, 895], [60, 985], [-120, 1010], [-330, 985], [-520, 900],
        [-590, 640], [-560, 380], [-470, 230], [-400, 150],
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
      // Runs north between y 63 and 75 so the highway bridge crosses it at a steep angle near (-2.5, 69).
      xy: [
        [105, -135], [76, -80], [46, -30], [28, 8], [17, 32], [9, 47], [4, 56],
        [-1, 63], [-2.5, 69], [-4, 75], [-8, 84], [-13, 94], [-19, 106], [-30, 130], [-42, 160], [-47, 178],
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
      // The only bridge of the map is where this road crosses the brook. It stops on the shore, before the pier.
      xy: [
        [150, -150], [95, -90], [60, -40], [40, 10], [27, 40], [21, 54], [13, 63], [5, 67.5],
        [-2.5, 69], [-10, 71.5], [-17, 77], [-23, 87], [-31, 98], [-40, 108], [-47, 130], [-54, 152], [-59, 168],
      ],
    },
    {
      id: 'camp_gate',
      name: '陣門道',
      kind: 'kaido',
      width: 3.5,
      xy: [[13, 63], [20, 70], [28, 79]],
    },
    // Along the camp's west palisade, from the highway to the foot of the shrine steps.
    {
      id: 'camp_lane',
      name: '柵沿いの小径',
      kind: 'trail',
      width: 2,
      xy: [[7, 66.4], [6, 75], [4.5, 84], [4.5, 100], [5, 116], [8, 127]],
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
    // Down the spur on the brook's west bank to the front of the large house: no second bridge is needed.
    {
      id: 'hill_path',
      name: '丘の道',
      kind: 'trail',
      width: 1.6,
      grade: 24,
      xy: [[-5, -32], [6, -12], [10, 12], [5, 38], [-2, 40], [-9, 41.5]],
    },
    // Between the large house and the paddies, up to the highway west of the bridge.
    {
      id: 'house_lane',
      name: '田の脇の小径',
      kind: 'trail',
      width: 1.8,
      xy: [[-9, 41.5], [-14.5, 43], [-15.9, 48], [-15.9, 62], [-14.5, 68], [-13, 73.8]],
    },
  ],
  landuse: [
    { class: 'soil', rect: [8, 52, 77, 125], feather: 3 },
    // Two rows of flooded paddies, each row on its own level. Bunds close every plot automatically; a dike splits a row in two.
    { class: 'paddy', rect: [-46, -18, 50, 62], level: 'auto', dikes: [[[-33, 50], [-33, 62]]] },
    { class: 'paddy', rect: [-46, -24, 62, 74], level: 'auto', dikes: [[[-35, 62], [-35, 74]]] },
    // Two vegetable plots (~5 x 7 m) kept cleanly west of the brook bank.
    { class: 'soil', rect: [-5.5, -0.5, 50, 57] },
    { class: 'soil', rect: [-1.5, 3.5, 43.5, 49.5] },
  ],
  forest: {
    regions: [
      {
        where: 'massifs',
        density: 290,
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
          [36, 172], [58, 164], [68, 142], [58, 120],
          [36, 114], [16, 122], [8, 142], [16, 162],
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
      [[-72, 52], [-55, 38], [52, 42], [56, 112], [16, 118], [6, 150], [14, 178], [-64, 174], [-74, 120]],
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  trees: [
    { species: 'deciduous', x: -30, y: 150, height: 18, crown: 7 },
    { species: 'deciduous', x: 1.5, y: 123, height: 17, crown: 6.5 },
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
      // The large house of the foreground, with its fenced plots between it and the brook.
      ['machiya', -9, 53, 180],
      // West of the highway.
      ['machiya_b', -37, 82, 65],
      ['koya_b', -45, 98, 50],
      ['koya', -31.5, 108.5, 228],
      ['banya_b', -50, 82, 45],
      ['koya', -56, 116, 70],
      ['koya_b', -62, 134, 72],
      ['koya_d', -64, 158, 75],
      // Between the highway and the brook.
      ['koya_c', -36, 119, 255],
      ['koya_d', -45.75, 148, 0],
      // East of the brook, beside the camp lane.
      ['kura', -5.5, 98.5, 195],
      ['koya_c', -16.5, 125, 265],
      ['koya_d', -8, 118, 250],
      // Lakeside row.
      ['koya', -28, 168, 250],
      ['koya_b', -14, 160, 260],
      ['banya_b', -3, 172, 260],
      ['koya_c', 8, 157, 250],
      // Storehouses east of the highway.
      ['kura_b', 30, 62, 290],
      ['banya', 36, 52, 290],
      ['machiya_c', 46, 66, 270],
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
  },
  sets: {
    schema: 'kz-sets/0.1',
    walls: [
      { type: 'palisade', xy_m: [[8, 81], [8, 125], [52, 125], [52, 77], [34, 77]] },
      { type: 'palisade', xy_m: [[22, 77], [8, 77], [8, 81]] },
      { type: 'bamboo_fence', xy_m: [[-4.7, 49.8], [-0.3, 49.8], [-0.3, 57.2], [-4.7, 57.2], [-4.7, 49.8]] },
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
      { type: 'shed', x: -4, y: 109, yaw: 190, size: [10, 4], roof: 'board' },
      { type: 'bales', x: -4, y: 109, count: 14 },
      { type: 'shed', x: 30.5, y: 44.5, yaw: 290, size: [8, 4], roof: 'thatch' },
      { type: 'bales', x: 30.5, y: 44.5, count: 12 },
      // Fits the gap between two storehouses with about a metre to spare on both sides: at 7 m long and 0.8 m further
      // north its posts stood 0.2 m inside the wall of the house to the north (only its centre used to be checked).
      { type: 'shed', x: 41, y: 57.7, yaw: 270, size: [6, 4], roof: 'board' },
      { type: 'lumber', x: 41, y: 57.7, yaw: 0 },
      { type: 'torii', x: 15, y: 131, yaw: 240 },
      { type: 'shrine', x: 38, y: 144, yaw: 230 },
      { type: 'shimenawa', x: 30, y: 147, radius: 0.9 },
      { type: 'steps', xy_m: [[10, 128], [27, 138]], width: 2 },
      { type: 'campfire', x: 30, y: 98 },
      { type: 'cart', x: 25, y: 69, yaw: 40, load: 'bales' },
    ],
  },
  // Pack trains and riders follow the highway; the rest stand in and around the camp.
  horses: {
    trains: [{ road: 'kaido', count: 2, size: [2, 3], speed: 0.9, load: 'bales', handler: true }],
    riders: [{ road: 'kaido', count: 1, size: [2, 3], speed: 6.5, reverse: true }],
    standing: [
      { x: 15, y: 104, yaw: 100, pose: 'stand', load: 'none' },
      { x: 17.5, y: 108, yaw: 60, pose: 'graze' },
      { x: 41, y: 104, yaw: 250, pose: 'stand', load: 'saddle' },
      { x: 43, y: 100, yaw: 290, pose: 'stand', load: 'saddle', rider: true },
      { x: 27.5, y: 71, yaw: 220, pose: 'stand', load: 'bales' },
      { x: -27, y: 103, yaw: 200, pose: 'graze' },
    ],
  },
  // About forty men, gathered in clumps (the painting shows the camp filling up).
  soldiers: [
    { x: 24.6, y: 75.4, yaw: 180, kind: 'guard', count: 1 },
    { x: 31.4, y: 75.4, yaw: 180, kind: 'guard', count: 1 },
    { x: 26, y: 92, yaw: 200, kind: 'spear', count: 7, spread: 4, form: 'cluster' },
    { x: 31, y: 99.5, yaw: 0, kind: 'spear', count: 5, spread: 2.2, form: 'ring', pose: 'sit' },
    { x: 38, y: 119, yaw: 180, kind: 'archer', count: 4, spread: 3, form: 'line' },
    { x: 14, y: 116, yaw: 90, kind: 'scout', count: 2, spread: 1.5, pose: 'kneel' },
    { x: 46.5, y: 96, yaw: 270, kind: 'guard', count: 2, spread: 1.6, form: 'line' },
    { x: 18, y: 97, yaw: 120, kind: 'spear', count: 8, spread: 3.5, form: 'cluster' },
    { x: 40, y: 84, yaw: 270, kind: 'spear', count: 6, spread: 3, form: 'line' },
    { x: 27, y: 111, yaw: 0, kind: 'archer', count: 4, spread: 2, form: 'ring', pose: 'sit' },
  ],
  places: [
    { id: 'spur', name: '南の丘', x: -5, y: -33 },
    { id: 'hamlet', name: '湖畔の里', x: -20, y: 95, reach: true },
    { id: 'camp', name: '結集の陣', x: 30, y: 100, reach: true },
    { id: 'shrine', name: '丘の社', kind: 'shrine', x: 36, y: 142, reach: true },
    { id: 'pier', name: '桟橋', x: -60, y: 170, reach: true },
    { id: 'bridge', name: '小川の橋', x: -2.5, y: 69, reach: true },
  ],
  spawn: { x: -5, y: -32, yaw: 10 },
  meta: {
    title: '諏訪',
    time: 'morning',
    overlook: { east: 0, north: 0, height: 30.5, bearing: 0, pitch: 10, fov: 36 },
    veg_policy: { range: 1600, far: 46000 }, // every single tree of the far range is drawn; fewer would leave a bare band
    house_policy: { full_m: 160, swap_m: 220, cap: 60 },
    sea: { surf_scale: 0.08, calm: 1 },
    air: { haze: 3, mist: 6 },
    mist: { gain: 1.2, floor_m: 0 },
    // Far blue ranges behind the lake rim (angular silhouettes drawn behind the terrain).
    horizon: [
      { bearing_deg: 318, width_deg: 46, height_deg: 5.6, kind: 'range' },
      { bearing_deg: 355, width_deg: 40, height_deg: 4.4, kind: 'range' },
      { bearing_deg: 28, width_deg: 44, height_deg: 5.2, kind: 'range' },
      { bearing_deg: 272, width_deg: 50, height_deg: 4.8, kind: 'range' },
      { bearing_deg: 80, width_deg: 60, height_deg: 5.5, kind: 'range' },
      { bearing_deg: 150, width_deg: 70, height_deg: 4.0, kind: 'range' },
      { bearing_deg: 215, width_deg: 60, height_deg: 4.6, kind: 'range' },
    ],
    flight: { road: 'kaido', groups: 3, size: [2, 4], speed: 0.9 },
    paddy: { water: true },
    fields: { density: 1 },
  },
});

export default MAP;
