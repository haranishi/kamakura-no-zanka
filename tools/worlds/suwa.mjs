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
      slope: 20,
      cap: 48,
      round: 40,
      relief: { amp: 10, wave: 260 },
    },
    // The far side of the lake, seen from the overlook 1.0 to 1.4 km away where the top of the frame stands 8 degrees
    // above the horizon, is built in layers so that it does not read as one wall:
    //   wooded spurs on the shore (their tree tops stand 1.4 degrees above the horizon from the overlook, below every
    //   summit), a valley behind them where the morning mist gathers, and three summits behind the
    //   valley, highest right of the middle and falling to the left, with saddles between them and sky above.
    // Slopes stay under 42 degrees (steeper ground gets no trees and shows as a bare band from across the lake).
    { op: 'mound', at: [140, 1095], radius: [175, 135], rot: 20, height: 34, shape: 'cos' },
    { op: 'mound', at: [-100, 1115], radius: [165, 125], rot: -12, height: 31, shape: 'cos' },
    { op: 'mound', at: [-330, 1100], radius: [170, 130], rot: 15, height: 33, shape: 'cos' },
    { op: 'mound', at: [-60, 1190], radius: [620, 80], rot: 0, height: -16, shape: 'cos' },
    { op: 'mound', at: [100, 1410], radius: [230, 235], rot: 0, height: 112, shape: 'cos' },
    { op: 'mound', at: [-200, 1410], radius: [200, 220], rot: 0, height: 88, shape: 'cos' },
    { op: 'mound', at: [-500, 1380], radius: [230, 210], rot: 0, height: 62, shape: 'cos' },
    { op: 'mound', at: [330, 1330], radius: [220, 230], rot: 0, height: 70, shape: 'cos' },
    // The west summit stands back from the lake: its foot ends at the shore and its slope, added to the rim's 28 degrees,
    // stays under 38. Nearer and higher, its flank stood 39 m above the water's edge and the bank below was a rock wall.
    { op: 'mound', at: [-850, 760], radius: [300, 340], rot: 0, height: 44, shape: 'cos' },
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
    // Shrine knoll and its flat summit, ten metres above the camp. The knoll is wide for its height and stands clear of
    // the camp's terrace: when the terrace cut its foot and the summit's flat stood above a smaller mound, the banks
    // were 45 degrees steep and showed as bare rock as soon as the trees in front of the shrine were cleared.
    { op: 'mound', at: [40, 156], radius: [38, 42], rot: 0, height: 16, shape: 'cos' },
    { op: 'flat', circle: [40, 156, 8], height: 16.5, blend: 6 },
    // Two tongues of land in the lake (the basin's outline goes round them): a wooded headland from the west shore, which
    // enters the overlook at its left edge, and a cape from the far shore. Without them the far waterline was one line.
    // Each mound ends inside its tongue: where the outline cut a mound that still stood eight metres high, the ten
    // metres of bank down to the water were a cliff of bare rock.
    { op: 'mound', at: [-450, 552], radius: [112, 36], rot: 0, height: 13, shape: 'cos' },
    { op: 'mound', at: [-140, 915], radius: [55, 95], rot: 0, height: 20, shape: 'cos' },
    // Camp yard terrace.
    { op: 'flat', rect: [8, 52, 77, 125], height: 6.5, blend: 5 },
    // Enclosed lake basin at water level 0.
    {
      op: 'basin',
      poly: [
        [-300, 120], [-220, 140], [-160, 170], [-105, 180], [-46, 173],
        [-27, 189], [-10, 205], [5, 230], [14, 320], [30, 500],
        [70, 700], [150, 895], [60, 985], [-40, 1000], [-70, 930], [-108, 826], [-152, 822], [-200, 900],
        [-215, 1000], [-330, 985], [-520, 900],
        [-590, 640], [-585, 606], [-430, 600], [-338, 578], [-318, 548], [-345, 514], [-420, 496], [-575, 482],
        [-560, 380], [-470, 230], [-400, 150],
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
      // No brim (W2c-33f): with 0.3 the floating-water check stops the build. The brook runs across slopes where the
      // lower bank stands as little as 0.06 m over the water, and under it for the first 30 m from the south edge.
      into: 'basin',
    },
  ],
  roads: [
    {
      id: 'kaido',
      name: '湖畔街道',
      kind: 'kaido',
      width: 5.5,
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
      xy: [[8, 127], [14, 132], [31, 148], [36, 152.5]],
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
    // One block of flooded paddies west of the large house. Three dikes run toward the overlook and cut it into four
    // strips, and a cross dike halves each strip at its own place: eight plots, every one longer toward the overlook than
    // across. Rice is planted along a plot's long side, so the rows run toward the viewer and show as rows from up there
    // (rows across the look close up into one flat green). As three separate rows of plots, each with its own ring of
    // bunds, the paddies stood four to eight metres apart and read as ponds in a lawn.
    {
      class: 'paddy', level: 'auto',
      poly: [[-61, 41], [-45, 35], [-27, 35], [-18, 43], [-19, 60], [-22, 70], [-40, 72], [-58, 71], [-64, 57]],
      dikes: [
        [[-51, 37], [-52, 56], [-50, 71.5]], [[-41, 35], [-42, 55], [-40, 72]], [[-30, 35], [-31, 56], [-30, 71]],
        [[-64, 54], [-52, 54]], [[-52, 59], [-42, 59]], [[-42, 52], [-31, 52]], [[-31, 58], [-19, 58]],
      ],
    },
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
      // Shrine hill woods (top cleared by radius 9 clearing, front by the polygon below).
      {
        where: [
          [38, 196], [66, 186], [80, 160], [72, 132],
          [44, 118], [14, 128], [0, 150], [10, 178],
        ],
        density: 240,
        mix: { deciduous: 0.55, cedar: 0.35, evergreen: 0.10 },
        height: [13, 22],
      },
      // The headland and the cape in the lake.
      {
        where: [[-585, 604], [-430, 598], [-340, 576], [-321, 548], [-346, 516], [-420, 498], [-575, 484]],
        density: 300,
        mix: { pine: 0.35, deciduous: 0.35, evergreen: 0.2, cedar: 0.1 },
        height: [12, 20],
      },
      {
        where: [[-42, 1000], [-72, 930], [-109, 828], [-151, 824], [-198, 900], [-213, 1000]],
        density: 300,
        mix: { pine: 0.3, deciduous: 0.4, evergreen: 0.2, cedar: 0.1 },
        height: [12, 20],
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
      // The overlook camera hangs over the spur's north slope at the height of the tree tops: nothing may stand around
      // it or in the wedge it looks down, as far as the hamlet's own clearing (trees are drawn from a seeded shuffle,
      // so any change elsewhere moves them). The one tree that frames the picture is placed by hand below.
      [[-10, -9], [10, -9], [36, 42], [-36, 42]],
      [40, 156, 9],
      // The shrine's front: the south and west faces of its hill, with the torii and the steps, and the north end of the
      // camp below it. The low sun stands in the west-north-west, so trees on that side would lay their shadows across
      // the whole hill; the woods stay north and east of the hall, and the shrine shows from the overlook against them.
      [[6, 122], [58, 120], [64, 140], [52, 152], [49, 166], [36, 170], [20, 180], [2, 166], [0, 138]],
      // Keep the hamlet and camp open so scattered trees stay on the outer meadows.
      [[-74, 52], [-55, 34], [52, 42], [56, 112], [16, 118], [6, 150], [14, 178], [-64, 174], [-100, 172], [-100, 110], [-80, 78]],
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  // Bamboo: a pale band between the camp and the dark cedars of the east slope (seen from the overlook to the right of the
  // shrine knoll), and a small grove behind the hamlet by the shore.
  bamboo: [
    { where: [[80, 112], [112, 104], [124, 150], [112, 196], [86, 200], [80, 160]], density: 520, height: [9, 15] },
    { where: [[-96, 176], [-74, 172], [-70, 196], [-92, 204]], density: 420, height: [7, 12] },
  ],
  trees: [
    { species: 'deciduous', x: -30, y: 150, height: 18, crown: 7 },
    { species: 'deciduous', x: 1.5, y: 123, height: 17, crown: 6.5 },
    { species: 'deciduous', x: -62, y: 150, height: 19, crown: 7.5 },
    { species: 'deciduous', x: -20, y: 68, height: 16, crown: 6.5 },
    // Outside the camp's west palisade (inside the yard it hid the tents and the shrine from the overlook).
    { species: 'deciduous', x: -1, y: 88.5, height: 17, crown: 7 },
    // Frames the lower left corner of the overlook.
    { species: 'deciduous', x: -13, y: 19, height: 15, crown: 5.5 },
    // Among the western houses and on the shore: pines by the water, broadleaf trees between the roofs.
    { species: 'deciduous', x: -86, y: 108, height: 16, crown: 7 },
    { species: 'deciduous', x: -71, y: 150, height: 15, crown: 6.5 },
    { species: 'cedar', x: -97, y: 147, height: 20, crown: 5 },
    { species: 'deciduous', x: -52, y: 104, height: 14, crown: 6 },
    { species: 'pine', x: -6, y: 191, height: 14, crown: 5 },
    { species: 'pine', x: 13, y: 187, height: 15, crown: 5.5 },
    { species: 'pine', x: -104, y: 168, height: 13, crown: 5 },
    // The knoll is wooded on both flanks, left of the steps and right of the line from the overlook to the hall; its
    // front between them stays grass, so the steps, the torii and the hall show from the overlook under the trees' shade.
    { species: 'deciduous', x: 4, y: 144, height: 15, crown: 6.5 },
    { species: 'deciduous', x: 12, y: 152, height: 17, crown: 7.5 },
    { species: 'cedar', x: 21, y: 165, height: 21, crown: 5 },
    { species: 'deciduous', x: 52, y: 134, height: 16, crown: 7 },
    { species: 'deciduous', x: 60, y: 146, height: 18, crown: 8 },
    { species: 'evergreen', x: 63, y: 133, height: 15, crown: 6.5 },
    // The shrine stands under old trees: two behind the hall and one beside it, all north and east of the cleared front.
    { species: 'deciduous', x: 49, y: 163, height: 19, crown: 8.5 },
    { species: 'deciduous', x: 38, y: 168, height: 18, crown: 8 },
    { species: 'cedar', x: 51, y: 151, height: 23, crown: 5.5 },
    // Sacred tree beside the shrine (wrapped by shimenawa).
    { species: 'cedar', x: 34.5, y: 160.5, height: 26, crown: 10 },
  ],
  houses: {
    forms: true, // W2c-34: deep-eaved house shapes made in code (tools/lib/map-house-forms.mjs)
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
      ['machiya', -9.5, 53, 180], // W2c-34: from (-9, 53), the thatch gable's wider verge reached the garden fence
      // West of the highway.
      ['machiya_b', -37, 82, 65],
      ['koya_b', -45, 98, 50],
      ['koya', -29.88, 109.17, 228], // W2c-34: from (-31.5, 108.5), the code-made form reached the kaido
      ['banya_b', -50, 82, 45],
      ['koya', -56, 116, 70],
      ['koya_b', -62, 134, 72],
      ['koya_d', -64, 158, 75],
      // Further west, toward the shore: the hamlet fills the left of the overlook as far as the frame's edge.
      ['koya_c', -72, 100, 80],
      ['koya', -79, 121, 95],
      ['koya_b', -84, 143, 70],
      ['koya_d', -91, 161, 60],
      ['banya_b', -68, 84, 55],
      ['koya_d', -58, 98, 60],
      ['koya_c', -74, 136, 85],
      ['koya_b', -96, 126, 85],
      ['koya', -94, 110, 70],
      ['koya_b', -104, 140, 80],
      // Between the highway and the brook.
      ['koya_c', -36.86, 121.08, 255], // W2c-34: from (-36, 119), uneven ground under the larger form
      // East of the brook, beside the camp lane.
      ['kura', -5, 98.5, 195], // W2c-34: from (-5.5, 98.5), uneven ground under the larger form
      ['koya_c', -16.5, 125, 265],
      ['koya_d', -8, 118, 250],
      ['koya', -15, 142, 255],
      // Lakeside row.
      ['koya', -28, 168, 250],
      ['koya_b', -14, 160, 260],
      ['banya_b', -3, 172, 260],
      ['koya_c', 8, 157, 250],
      ['koya', -2.69, 149.71, 255], // W2c-34: from (-2, 150), uneven ground under the larger form
      // Storehouses east of the highway.
      ['kura_b', 30, 62, 290],
      ['banya', 34.15, 52.77, 290], // W2c-34: from (36, 52), the larger form reached the shed set piece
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
      { x: -35, y: 197, yaw_deg: 70, kind: 'boat' },
      { x: -100, y: 193, yaw_deg: 110, kind: 'boat' },
      { x: -84, y: 214, yaw_deg: 40, kind: 'boat' },
    ],
  },
  sets: {
    schema: 'kz-sets/0.1',
    walls: [
      { type: 'palisade', xy_m: [[8, 81], [8, 125], [52, 125], [52, 77], [34, 77]] },
      { type: 'palisade', xy_m: [[22, 77], [8, 77], [8, 81]] },
      { type: 'bamboo_fence', xy_m: [[-4.7, 49.8], [-0.3, 49.8], [-0.3, 57.2], [-4.7, 57.2], [-4.7, 49.8]] },
      { type: 'bamboo_fence', xy_m: [[-1.7, 43.3], [3.7, 43.3], [3.7, 49.7], [-1.7, 49.7], [-1.7, 43.3]] },
      // Cloth screen behind the back row of tents.
      { type: 'curtain', xy_m: [[14, 120.5], [46, 120.5]] },
    ],
    items: [
      { type: 'gate', x: 28, y: 77, yaw: 180, width: 5 },
      { type: 'tower', x: 47, y: 100, yaw: 270, height: 9 },
      { type: 'tent', style: 'awning', x: 20, y: 113, yaw: 180, size: [11, 6.5] },
      { type: 'tent', style: 'awning', x: 34, y: 114.5, yaw: 180, size: [11, 6.5] },
      { type: 'tent', style: 'ridge', x: 44, y: 110, yaw: 200, size: [9, 5.5] },
      { type: 'tent', style: 'ridge', x: 40, y: 92, yaw: 250, size: [9, 5.5] },
      { type: 'tent', style: 'ridge', x: 15, y: 82.5, yaw: 90 },
      { type: 'banner', x: 24, y: 76, height: 7.5 },
      { type: 'banner', x: 32, y: 76, height: 7.5 },
      { type: 'banner', x: 12, y: 100, height: 7.5 },
      { type: 'banner', x: 30, y: 104, height: 7.5 },
      { type: 'banner', x: 48, y: 118, height: 7.5 },
      { type: 'banner', x: 16, y: 122, height: 7.5 },
      { type: 'banner', x: 40, y: 92, height: 7.5 },
      { type: 'banner', x: 20, y: 110, height: 7.5 },
      { type: 'banner', x: 44, y: 106, height: 7.5 },
      { type: 'banner', x: 34, y: 122, height: 7.5 },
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
      { type: 'torii', x: 19.5, y: 137.2, yaw: 227, width: 4.6 },
      { type: 'shrine', x: 42, y: 158, yaw: 229, size: [7, 6.5] },
      { type: 'shimenawa', x: 34.5, y: 160.5, radius: 0.9 },
      { type: 'steps', xy_m: [[14, 132], [31, 148]], width: 2 },
      { type: 'campfire', x: 30, y: 98 },
      { type: 'campfire', x: 27, y: 107 },
      { type: 'campfire', x: 37.5, y: 104 },
      // Cooking fires of the hamlet, which feeds the gathering men.
      { type: 'campfire', x: -41, y: 89.5 },
      { type: 'campfire', x: -21, y: 164 },
      { type: 'campfire', x: -66, y: 124 },
      { type: 'campfire', x: -86, y: 131 },
      { type: 'campfire', x: -20, y: 134 },
      { type: 'cart', x: 25, y: 69, yaw: 40, load: 'bales' },
    ],
  },
  // Pack trains and riders follow the highway; the rest stand in and around the camp.
  horses: {
    trains: [{ road: 'kaido', count: 3, size: [3, 4], speed: 0.9, load: 'bales', handler: true }],
    riders: [{ road: 'kaido', count: 1, size: [2, 3], speed: 6.5, reverse: true }],
    standing: [
      { x: 15, y: 104, yaw: 100, pose: 'stand', load: 'none' },
      { x: 17.5, y: 108, yaw: 60, pose: 'graze' },
      { x: 41, y: 104, yaw: 250, pose: 'stand', load: 'saddle' },
      { x: 43, y: 100, yaw: 290, pose: 'stand', load: 'saddle', rider: true },
      { x: 27.5, y: 71, yaw: 220, pose: 'stand', load: 'bales' },
      { x: -27, y: 103, yaw: 200, pose: 'graze' },
      // A pack train waits on the east verge of the highway below the bridge (the walking trains pass beside it).
      { x: 27.8, y: 46.2, yaw: 337, pose: 'stand', load: 'bales' },
      { x: 25.4, y: 51.7, yaw: 337, pose: 'stand', load: 'bales' },
      { x: 21.2, y: 58.3, yaw: 318, pose: 'stand', load: 'bales' },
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
    { x: 27, y: 107, yaw: 0, kind: 'archer', count: 4, spread: 2.2, form: 'ring', pose: 'sit' },
    { x: 29.6, y: 49.4, yaw: 250, kind: 'guard', count: 1 },
    { x: 23.6, y: 60.4, yaw: 230, kind: 'guard', count: 1 },
  ],
  places: [
    { id: 'spur', name: '南の丘', x: -5, y: -33 },
    { id: 'hamlet', name: '湖畔の里', x: -20, y: 95, reach: true },
    { id: 'camp', name: '結集の陣', x: 30, y: 100, reach: true },
    { id: 'shrine', name: '丘の社', kind: 'shrine', x: 39, y: 154, reach: true },
    { id: 'pier', name: '桟橋', x: -60, y: 170, reach: true },
    { id: 'bridge', name: '小川の橋', x: -2.5, y: 69, reach: true },
  ],
  spawn: { x: -5, y: -32, yaw: 10 },
  meta: {
    title: '諏訪',
    time: 'morning',
    // Wide and looking well down, as the painting does: the far shore a quarter of the way down the frame, the
    // paddies, the large house, the brook and the storehouses in the lower half.
    overlook: { east: 0, north: 0, height: 30.5, bearing: 0, pitch: 14, fov: 44 },
    veg_policy: { range: 1600, far: 46000 }, // every single tree of the far range is drawn; fewer would leave a bare band
    veg_look: { forms: true, spread: 0.7, light: 1 }, // varied tree silhouettes, per-tree width/brightness spread, foliage light and dark (W2c-33h)
    house_policy: { full_m: 160, swap_m: 220, cap: 60 },
    house_look: { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8 }, // per-kind roof/wall colours, wider house variation, thick textured thatch (W2c-34)
    sea: { surf_scale: 0.08, calm: 1 },
    // The morning sun stands left of the view and a little behind the scene, as in the painting the map is laid out after.
    // Thirty degrees nearer the viewer it lights the walls that face the overlook, but the long shadows and the bright
    // edges of roofs and trees are lost and the picture goes flat.
    sun: { turn_deg: 170, lift_deg: 10 },
    // Haze strong enough that the far shore steps back in layers: the headland dark, the ranges behind it pale and blue.
    air: { haze: 5, mist: 4 },
    sky: { heap: 0.55, blue: 2, turn: 240 }, // low cumulus rows and deeper blue sky; turn: which part of the cloud pattern lies north
    mist: { gain: 1.2, floor_m: 0, band: 0.8 },
    // Far blue ranges behind the lake rim (angular silhouettes drawn behind the terrain).
    horizon: [
      { bearing_deg: 318, width_deg: 46, height_deg: 5.6, kind: 'range', depth: 0.55 },
      { bearing_deg: 355, width_deg: 40, height_deg: 4.4, kind: 'range', depth: 0.7 },
      { bearing_deg: 28, width_deg: 44, height_deg: 5.2, kind: 'range', depth: 0.75 },
      { bearing_deg: 272, width_deg: 50, height_deg: 4.8, kind: 'range', depth: 0.5 },
      { bearing_deg: 80, width_deg: 60, height_deg: 5.5, kind: 'range', depth: 0.85 },
      { bearing_deg: 150, width_deg: 70, height_deg: 4.0, kind: 'range', depth: 0.45 },
      { bearing_deg: 215, width_deg: 60, height_deg: 4.6, kind: 'range', depth: 0.65 },
    ],
    // Morning mist lying on the lake in bands, and caught in the tree tops of the east slope.
    wisps: [
      { x: -170, y: 330, radius_m: 150, height_m: 6, lift_m: 1.5, strength: 0.55 },
      { x: -380, y: 420, radius_m: 160, height_m: 7, lift_m: 2, strength: 0.6 },
      { x: -60, y: 520, radius_m: 150, height_m: 6, lift_m: 1.5, strength: 0.5 },
      { x: -280, y: 640, radius_m: 160, height_m: 8, lift_m: 2, strength: 0.6 },
      { x: -80, y: 760, radius_m: 160, height_m: 8, lift_m: 2, strength: 0.6 },
      { x: -440, y: 760, radius_m: 160, height_m: 8, lift_m: 3, strength: 0.6 },
      { x: 110, y: 230, radius_m: 110, height_m: 10, lift_m: 22, strength: 0.5 },
      { x: 140, y: 480, radius_m: 150, height_m: 12, lift_m: 24, strength: 0.5 },
    ],
    flight: { road: 'kaido', groups: 6, size: [2, 5], speed: 0.9 },
    // Rows half a metre apart: from the overlook half to two thirds of the water shows between the young rice and holds
    // the sky (at the default 0.3 m, a third to a half).
    paddy: { water: true, rows_m: 0.5 },
    // The brook holds more of the sky, and its steep upper reach runs white (W2c-33f).
    water_look: { sky: 0.6, white: 0.6 },
    // Reeds on the lake shore and the brook's banks, white-flowered shrubs at the wood's edge and by the paths.
    fields: { density: 1, reeds: true, shrubs: true },
  },
});

export default MAP;
