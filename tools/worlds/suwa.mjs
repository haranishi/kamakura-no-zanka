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
    // East massif, the forested mountain on the right of the overlook. Gentler than 30 degrees, and with lower relief,
    // so the near face stays under 42 degrees and keeps its trees instead of breaking into bare rock bands. The cap is
    // unchanged. The far-shore summits are the mounds below, not this face.
    {
      op: 'massif',
      poly: [
        [70, -150], [60, 30], [62, 110], [55, 170], [30, 235],
        [26, 330], [45, 500], [90, 700], [175, 900], [215, 1000],
        [215, 2500], [2000, 2500], [2000, -1600], [70, -1600],
      ],
      slope: 26,
      cap: 215,
      round: 40,
      relief: { amp: 12, wave: 200 },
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
    // Low bumps on the knoll's flanks, off the flat summit and off the stone steps, so the hill is not a smooth dome.
    { op: 'mound', at: [16, 166], radius: [8, 6], rot: 20, height: 2.2, shape: 'cos' },
    { op: 'mound', at: [58, 148], radius: [10, 8], rot: -15, height: 2.6, shape: 'cos' },
    { op: 'mound', at: [34, 180], radius: [11, 7], rot: 0, height: 1.8, shape: 'cos' },
    { op: 'mound', at: [52, 170], radius: [7, 6], rot: 30, height: 1.5, shape: 'cos' },
    // Two tongues of land in the lake (the basin's outline goes round them): a wooded headland from the west shore, which
    // enters the overlook at its left edge, and a cape from the far shore. Without them the far waterline was one line.
    // Each mound ends inside its tongue: where the outline cut a mound that still stood eight metres high, the ten
    // metres of bank down to the water were a cliff of bare rock.
    { op: 'mound', at: [-450, 552], radius: [112, 36], rot: 0, height: 13, shape: 'cos' },
    { op: 'mound', at: [-140, 915], radius: [55, 95], rot: 0, height: 20, shape: 'cos' },
    // Camp yard terrace.
    { op: 'flat', rect: [8, 52, 77, 125], height: 6.5, blend: 5 },
    // W2c-46: a dip under the brook's near reach, 30 m above the bridge. The bed may only fall, so the water drops 0.45 m
    // here and keeps the lower level to the bridge: a second step (slope about 0.06) where the overlook sees the brook
    // largest, and white water runs there (whiteSlope). Before it, this reach fell 0.2 m in 25 m and showed no white.
    // Placed after the massifs: the noise and massif salts go by the op's index.
    { op: 'mound', at: [12.5, 40.4], radius: [3.5, 3.5], rot: 0, height: -0.55, shape: 'cos' },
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
      // 5.5 m, not the painting's 4 m: at 4 m the road across the lower right of the overlook read as grass (W2c-35).
      width: 5.5,
      // It comes from the south-east corner of the map, past the storehouses, and crosses the brook once, at (-2.5, 69),
      // to the right of the large house as in the painting. North of the bridge it swings west of the brook (W2c-35),
      // leaving a band of yards between the road and the water. It stops on the shore: (-62, 185) is the pier head, over
      // the lake. Pack trains start at a sixth, a half and five sixths of the road (dist/valley/kamakura-horses.js): the
      // last one walks through the hamlet when the map opens; the standing train below the bridge shows the rest.
      xy: [
        [150, -150], [95, -90], [60, -40], [40, 10], [27, 40], [21, 54], [13, 63], [5, 67.5], [-2.5, 69],
        [-10, 72], [-16, 78], [-22, 86], [-32, 92], [-50, 112], [-62, 140], [-64, 165], [-58, 168],
      ],
    },
    {
      id: 'camp_gate',
      name: '陣門道',
      kind: 'kaido',
      width: 3.5,
      // Leaves the highway at (13, 63) and reaches the gate from the south, the road side of the camp.
      xy: [[13, 63], [20, 70], [28, 77]],
    },
    // East of the brook the whole way, from the highway east of the bridge to the foot of the shrine steps; 2 m further
    // east than before W2c-35, clear of the houses between it and the brook.
    {
      id: 'camp_lane',
      name: '柵沿いの小径',
      kind: 'trail',
      width: 2,
      xy: [[7, 66.4], [6.5, 75], [6.5, 100], [6.5, 126], [8, 127]],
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
      // Low trees on the shrine knoll's low front and west of the steps: under the line from the overlook to the hall
      // (trees there may stand 8-13 m tall before they hide it), and tall trees west of the steps hid the steps. Placed
      // before the east face's tall conifers, which would otherwise fill the knoll's east half.
      {
        where: [[0, 122], [60, 118], [62, 136], [24, 134], [22, 152], [4, 152], [0, 140]],
        density: 650,
        mix: { deciduous: 0.6, evergreen: 0.4 },
        height: [4, 7],
      },
      // Placed first among the tall woods, and only on the near east face. A later region cannot pack trees into ground an earlier scatter
      // has already filled, so this has to come before the massif woods. Conifers, with a few broadleaf clumps.
      // The far-shore ranges stay on the massif region below.
      {
        where: [
          [52, -30], [150, -20], [168, 80], [155, 200], [120, 250], [58, 230], [48, 150], [50, 40],
        ],
        density: 800,
        mix: { cedar: 0.46, pine: 0.22, evergreen: 0.18, deciduous: 0.14 },
        height: [16, 28],
      },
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
      // Shrine hill: dense layered woods over the mound. A narrow band of the front is cleared (polygon below); still
      // larger trees are placed by hand around the hall.
      {
        where: [
          [38, 196], [66, 186], [80, 160], [72, 132],
          [44, 118], [14, 128], [0, 150], [10, 178],
        ],
        density: 650,
        mix: { cedar: 0.55, deciduous: 0.25, evergreen: 0.12, pine: 0.08 },
        height: [12, 26],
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
      // The shrine's front (W2c-35): with the whole knoll wooded the hall and the torii were hidden, and with the whole
      // front cleared (before W2c-35) the knoll read as a bare lawn. Now only two bands stay open: the steps with the
      // torii, and the line from the overlook to the hall, which grazes the knoll's brow (above y 138 a tree taller than
      // 1-5 m on it hides the hall's base), widened east to x 60 so the east face's tall conifers stay right of the hall.
      // The low front below the brow is planted with low trees (the first forest region).
      // W2c-36: the steps' band reaches south to the hamlet's clearing, from 2.5 m west of the line from the overlook to
      // the torii to 2.5 m east of the line to the top step. Its edge used to run 1-2 m off those lines: a 14 m tree of
      // the shrine hill's wood stood in a gap the low trees left, and it and their crowns hid the torii and the steps (a
      // tree south of them may stand 2-4 m before it does). At x 25 instead of 32, a gap at the edge grew an 18 m tree.
      [[9, 127], [32, 126], [37, 147], [39, 153], [35, 156], [12, 138]],
      [[24, 134], [46, 132], [60, 140], [60, 156], [52, 166], [38, 168], [22, 152]],
      // Hamlet and camp stay open so the yards read as grass with the large trees placed by hand. The polygon stops at
      // the foot of the shrine knoll (it used to cover the mound's west and south faces, which then read as bare lawn).
      [[-100, 78], [-74, 52], [-55, 34], [60, 36], [60, 126], [12, 128], [-4, 168], [-70, 172], [-100, 168]],
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  // Bamboo: a small pale grove high on the east slope (a wide grove there was a hole in the conifers), and a small
  // grove behind the hamlet by the shore.
  bamboo: [
    { where: [[96, 150], [118, 146], [126, 180], [108, 190], [92, 176]], density: 520, height: [9, 15] },
    { where: [[-96, 176], [-74, 172], [-70, 196], [-92, 204]], density: 420, height: [7, 12] },
  ],
  trees: [
    // Broadleaf trees in the hamlet yards, taller than the thatch ridges, so the roofs sit half under the crowns.
    { species: 'deciduous', x: -52, y: 100, height: 18, crown: 7.5 },
    { species: 'deciduous', x: -40, y: 122, height: 19, crown: 8 },
    { species: 'deciduous', x: -58, y: 140, height: 17, crown: 7 },
    { species: 'deciduous', x: -44, y: 154, height: 18, crown: 7.5 },
    { species: 'deciduous', x: 2, y: 108, height: 17, crown: 6.5 },
    { species: 'deciduous', x: -12, y: 122, height: 20, crown: 8 },
    { species: 'deciduous', x: -24, y: 146, height: 18, crown: 7 },
    { species: 'deciduous', x: -2, y: 140, height: 16, crown: 6.5 },
    // Frames the lower left corner of the overlook.
    { species: 'deciduous', x: -13, y: 19, height: 15, crown: 5.5 },
    // Pines on the lake shore.
    { species: 'pine', x: -6, y: 191, height: 14, crown: 5 },
    { species: 'pine', x: 13, y: 187, height: 15, crown: 5.5 },
    { species: 'pine', x: -104, y: 168, height: 13, crown: 5 },
    // A broadleaf tree among the westernmost houses.
    { species: 'deciduous', x: -82, y: 138, height: 18, crown: 7.5 },
    // A few very large trees around the shrine: cedars, and one broadleaf. The sacred cedar keeps the shimenawa.
    { species: 'cedar', x: 44, y: 166, height: 28, crown: 7 },
    { species: 'cedar', x: 30, y: 164, height: 24, crown: 6 },
    { species: 'cedar', x: 50, y: 154, height: 26, crown: 6.5 },
    { species: 'deciduous', x: 48, y: 162, height: 22, crown: 9 },
    { species: 'cedar', x: 34.5, y: 160.5, height: 26, crown: 10 },
  ],
  // W2c-46 (WW31.2): the mountain path climbs on up the east face in switchbacks, from its bend at (93, 160) to the mist.
  // The overlook sees this face 15-19 degrees down past a wall of 16-28 m crowns, so a road across the slope showed
  // nothing even with every tree within 5.5 m felled. The climbs run 19-26 degrees off the line of sight and the
  // traverses across it; they are 5 m and 11 m wide so both show about 15-20 px thick from the overlook. After the trees
  // are placed (no other tree moves), the crowns across the sight lines are lowered or felled, the opened floor is
  // shaded, and low trees are planted back under the sight lines so the face still reads as forest (map-tracks.mjs).
  tracks: [
    {
      id: 'switchback',
      xy: [[93, 160], [98.1, 210.2], [119.9, 193.8], [122.7, 250], [143.6, 227.9], [156.5, 295.7]],
      width: [5, 11, 5, 11, 5],
      clear: 1,
      tone: 0.75, // W2c-46: in the full road colour the band stood as a lit ribbon over the shaded slope, and one critic read it as floating
      view: { margin: 0.5, floor: 2 },
      shade: { radius: 6, dim: 0.6 },
      fill: { spacing: 3, radius: 6, height: [3, 8], gap: 2 },
    },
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
    // [kind, x, y, yaw_deg_clockwise_from_north]. Loose clusters along the road and the brook, centre-left of the
    // overlook, with yards between them. Neighbours are turned so their ridges are not parallel (yaw mod 180).
    // Thatched: machiya and the koya family. Plank: kura, kura_b, machiya_b, machiya_c (the sheds and storehouses).
    list: [
      // The large house of the foreground, with its fenced vegetable plots between it and the brook.
      ['machiya', -9.5, 53, 180], // W2c-34: 0.5 m west of (-9, 53), clear of the garden fence. Do not move it.
      // West of the road, just north of the paddies.
      ['koya_d', -48, 92, 35],
      ['koya', -58, 108, 70], // turned 10 degrees from 80: the 5.5 m highway passes its south-east corner
      ['koya_c', -70, 122, 20],
      // The westernmost houses, at the overlook's left edge (without them the left fifth of the picture was empty grass).
      ['koya_b', -88, 126, 65],
      ['koya', -94, 146, 100],
      ['koya_d', -72, 102, 135],
      // Between the road and the brook.
      ['koya_b', -36, 114, 160],
      ['koya', -46, 130, 45],
      ['koya_d', -52, 148, 110],
      ['koya_c', -54, 160, 70],
      // East of the brook and west of the camp lane.
      ['koya_c', 8, 140, 150],
      ['koya_d', -1, 94, 90],
      ['koya', -8, 108, 55],
      ['koya_b', -4, 126, 15],
      ['koya_d', -16, 138, 100],
      ['koya', -8, 152, 175],
      ['koya', -24, 168, 50],
      // Plank roofs east of the road: two storehouses and two sheds.
      ['kura', 34, 64, 285],
      ['kura_b', 48, 46, 20],
      ['machiya_c', 52, 64, 250],
      ['machiya_b', 46, 34, 330],
    ],
  },
  works: {
    schema: 'kz-works/0.1',
    // W2c-44: on the bright side of the yard, behind the south palisade but clear of its tips in the overlook.
    fences: [
      { id: 'hitch_rail', kind: 'rail', height_m: 1.1, xy_m: [[9.6, 85], [19.5, 88.6]] },
    ],
    // Rocks on the shrine knoll's flanks, off the steps and off the flat summit.
    rocks: [
      { id: 'knoll_west', shape: 'disc', x: 18, y: 160, radius: 3, count: 6, size_m: [0.7, 2.0] },
      { id: 'knoll_east', shape: 'disc', x: 56, y: 150, radius: 3.5, count: 7, size_m: [0.8, 2.4] },
      { id: 'knoll_north', shape: 'line', xy_m: [[32, 176], [48, 172]], width: 3, count: 8, size_m: [0.6, 1.8] },
      // On the cleared front, east of the steps.
      { id: 'knoll_front', shape: 'disc', x: 42, y: 134, radius: 4, count: 6, size_m: [0.6, 1.8] },
      // W2c-46: boulders in the brook over the dip above, so the white runs between rocks (④9). They sit on the bed;
      // twelve, appended last so the rocks above keep their places.
      { id: 'brook_riffle', shape: 'line', xy_m: [[16, 34], [12.5, 40.6], [9.6, 45.9], [6.8, 51.2], [5, 54.5]], width: 3.4, count: 12, size_m: [0.9, 1.7] },
    ],
    // The highway's pier at (-60, 172) stands behind the hamlet's trees and roofs from the overlook (W2c-40). The landing
    // east of the brook's mouth is in the one window the overlook has onto the near shore, between the crowns at
    // (-44, 154) and (-24, 146) and over the roofs; it runs out at an angle so its length shows.
    piers: [
      { id: 'suwa_pier', xy_m: [[-60, 172], [-62, 196]], width_m: 2.4, deck_m: 0.6 },
      { id: 'suwa_landing', xy_m: [[-36, 174], [-41, 188], [-52, 202]], width_m: 2.4, deck_m: 0.6 },
    ],
    moorings: [
      { x: -58, y: 190, yaw_deg: 20, kind: 'boat' },
      { x: -66, y: 186, yaw_deg: 200, kind: 'boat' },
      { x: -100, y: 193, yaw_deg: 110, kind: 'boat' },
      { x: -84, y: 214, yaw_deg: 40, kind: 'boat' },
      // By the landing, in the window (W2c-41). The overlook sees this water 200-235 m off and 8-9 degrees down: a hull
      // lying broadside drew as a 40 x 4 pixel bar, the colour of the pier's planks, and read as more planks. Turned to
      // about 30 degrees off the line of sight, each shows its pointed ends and its pale rim, and the three nearer ones
      // are 22-25 pixels long (at 22 degrees 18-20; at 45 degrees they read as slanted planks again). Staggered in three
      // rows so that no two touch in the picture, and clear of the pier and of the crowns that frame the window.
      // (W2c-46) Drawn half as large again (size 1.5, 11 by 2.7 m, a ferry's hull): in the final check both critics read the
      // 22-25 pixel hulls as "a flat shadow, not a boat". They stay clear of one another and of the landing at this size.
      { x: -55, y: 220, yaw_deg: 318, kind: 'boat', size: 1.5 },
      { x: -46, y: 220, yaw_deg: 318, kind: 'boat', size: 1.5 },
      { x: -52, y: 236, yaw_deg: 318, kind: 'boat', size: 1.5 },
      { x: -40, y: 201, yaw_deg: 318, kind: 'boat', size: 1.5 },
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
      // Drying racks. There is no hasa piece; a short run of stakes stands in for the poles.
      { type: 'stakes', xy_m: [[-44, 96], [-44, 101]] },
      { type: 'stakes', xy_m: [[-10, 94], [-10, 99]] },
    ],
    items: [
      { type: 'gate', x: 28, y: 77, yaw: 180, width: 5 },
      { type: 'tower', x: 47, y: 100, yaw: 270, height: 9 },
      { type: 'tent', style: 'awning', x: 20, y: 113, yaw: 180, size: [11, 6.5] },
      { type: 'tent', style: 'awning', x: 34, y: 114.5, yaw: 180, size: [11, 6.5] },
      { type: 'tent', style: 'ridge', x: 44, y: 110, yaw: 200, size: [9, 5.5] },
      { type: 'tent', style: 'ridge', x: 40, y: 92, yaw: 250, size: [9, 5.5] },
      // Six banners: a pair at the gate and one in each quarter of the yard.
      // (W2c-46) 6 m, not 7.5, and with the two dark bars of the crest (&bannercrest): the pole is a hairline from the overlook,
      // and in the final check both critics read the 7.5 m plain cloths as "thin flat boards standing in the air".
      { type: 'banner', x: 24, y: 76, height: 6, crest: 'hikiryo' },
      { type: 'banner', x: 32, y: 76, height: 6, crest: 'hikiryo' },
      { type: 'banner', x: 12, y: 100, height: 6, crest: 'hikiryo' },
      { type: 'banner', x: 48, y: 118, height: 6, crest: 'hikiryo' },
      { type: 'banner', x: 11, y: 122, height: 6, crest: 'hikiryo' }, // 5 m west of (16, 122), where its pole stood on the torii's west post
      { type: 'banner', x: 44, y: 84, height: 6, crest: 'hikiryo' },
      // Clear the horses' backs and the line of the rail. Keep the stores between the groups of soldiers.
      { type: 'bales', x: 24.5, y: 104.5, count: 18 },
      { type: 'bales', x: 26, y: 93.5, count: 10 },
      { type: 'lumber', x: 46, y: 84, yaw: 90 },
      // Long open bale shed in the hamlet (no walls). The old short shed sat at (-4, 109), inside a new house.
      { type: 'shed', x: -38, y: 80, yaw: 80, size: [12, 4], roof: 'thatch', wall: 'none' },
      { type: 'bales', x: -38, y: 80, count: 14 },
      // Firewood piles in the yards.
      { type: 'lumber', x: -54, y: 98, yaw: 30 },
      { type: 'lumber', x: -46, y: 84, yaw: 80 },
      { type: 'shed', x: 30.5, y: 44.5, yaw: 290, size: [8, 4], roof: 'thatch' },
      { type: 'bales', x: 30.5, y: 44.5, count: 12 },
      { type: 'shed', x: 41, y: 54, yaw: 270, size: [6, 4], roof: 'board' },
      { type: 'lumber', x: 41, y: 54, yaw: 0 },
      // Vermilion (W2c-40): the plain weathered torii was the colour of the knoll's grass from the overlook.
      { type: 'torii', x: 19.5, y: 137.2, yaw: 227, width: 5, color: 'vermilion' },
      { type: 'shrine', x: 42, y: 158, yaw: 229, size: [7, 6.5] },
      { type: 'shimenawa', x: 34.5, y: 160.5, radius: 0.9 },
      { type: 'steps', xy_m: [[14, 132], [31, 148]], width: 2 },
      { type: 'campfire', x: 30, y: 98 },
      { type: 'campfire', x: 37.5, y: 104 },
      // Three cooking fires of the hamlet, the smoke columns between the houses.
      { type: 'campfire', x: -34, y: 102 },
      { type: 'campfire', x: -14, y: 116 },
      { type: 'campfire', x: -18, y: 150 },
      { type: 'cart', x: 34, y: 72, yaw: 40, load: 'bales' },
    ],
  },
  // Pack trains and riders follow the highway (the last train starts in the hamlet). A pack train of five waits on the
  // road's east verge below the bridge, with two men, as in the painting's lower right. The rest stand in the camp.
  // W2c-41: nose to tail, 3.4 m apart along the verge. With three horses 6 m apart they stood 120 pixels apart in the
  // overlook and read as loose horses, not a train; the moving trains are outside the frame when the overlook is taken.
  horses: {
    trains: [{ road: 'kaido', count: 3, size: [3, 4], speed: 0.9, load: 'bales', handler: true }],
    riders: [{ road: 'kaido', count: 1, size: [2, 3], speed: 6.5, reverse: true }],
    standing: [
      { x: 27.8, y: 46.2, yaw: 337, pose: 'stand', load: 'bales' },
      { x: 26.5, y: 49.4, yaw: 337, pose: 'stand', load: 'bales' },
      { x: 25.1, y: 52.5, yaw: 337, pose: 'stand', load: 'bales' },
      { x: 23.9, y: 55.3, yaw: 330, pose: 'stand', load: 'bales' },
      { x: 21.4, y: 58.4, yaw: 318, pose: 'stand', load: 'bales' },
      // W2c-44: the two eastern horses projected onto the same spot by a banner. Stand all four side by
      // side facing the rail at a slant, so the overlook sees their profiles and the timber below their muzzles.
      { x: 10.85, y: 86.85, yaw: 132, pose: 'stand', load: 'saddle' },
      { x: 13.27, y: 87.73, yaw: 132, pose: 'stand', load: 'bales' },
      { x: 15.69, y: 88.61, yaw: 132, pose: 'stand', load: 'saddle' },
      { x: 18.11, y: 89.49, yaw: 132, pose: 'stand', load: 'bales' },
    ],
  },
  // About forty men in several clusters across the camp yard, the two gate guards on the road side, and the two men
  // with the waiting pack train.
  soldiers: [
    { x: 29.6, y: 49.4, yaw: 250, kind: 'guard', count: 1 },
    { x: 23.6, y: 60.4, yaw: 230, kind: 'guard', count: 1 },
    { x: 24.6, y: 75.4, yaw: 180, kind: 'guard', count: 1 },
    { x: 31.4, y: 75.4, yaw: 180, kind: 'guard', count: 1 },
    { x: 22, y: 88, yaw: 200, kind: 'spear', count: 8, spread: 4.5, form: 'cluster' },
    { x: 32, y: 100, yaw: 10, kind: 'spear', count: 8, spread: 5, form: 'cluster' },
    { x: 18, y: 100, yaw: 90, kind: 'archer', count: 6, spread: 3.5, form: 'ring' },
    { x: 36, y: 86, yaw: 270, kind: 'spear', count: 6, spread: 3.5, form: 'line' },
    { x: 42, y: 104, yaw: 270, kind: 'guard', count: 4, spread: 2.5, form: 'line' },
    { x: 14, y: 94, yaw: 120, kind: 'spear', count: 6, spread: 3.5, form: 'cluster' },
  ],
  places: [
    { id: 'spur', name: '南の丘', x: -5, y: -33 },
    { id: 'hamlet', name: '湖畔の里', x: -30, y: 108, reach: true },
    { id: 'camp', name: '結集の陣', x: 30, y: 100, reach: true },
    { id: 'shrine', name: '丘の社', kind: 'shrine', x: 39, y: 154, reach: true },
    { id: 'pier', name: '桟橋', x: -60, y: 170, reach: true },
    { id: 'bridge', name: '小川の橋', x: -2.5, y: 69, reach: true },
  ],
  spawn: { x: -5, y: -32, yaw: 10 },
  // W2c-41: the forest floor is a darker green than the default brown, so that where the overlook sees it between the
  // tall pines at the east slope's foot it reads as undergrowth, not as bare earth. The roads are paler than the default,
  // so that the highway under the waiting pack train reads as a road from the overlook. Neither moves a tree.
  ground: { forest: [54, 66, 38], road: [212, 190, 150] },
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
    // Morning mist lying on the lake in bands, and across the east slope (W2c-41). The first three come first because the
    // lower quality steps draw only the first 12, 8 or 4.
    //  - A sheet seen within a few metres of the overlook's eye (30.5 m) is edge-on and draws as a hard line (one 21 m
    //    over the slope's foot drew as floating panes), so the slope's band floats 13 m above the eye and covers the
    //    right mountain's middle, 85-135 pixels from the top, with dark forest above and below it. At lift 22-24 (51 and
    //    81 m) it lay at the frame's top edge over the sky and the far ranges and read as haze there.
    //  - The band's first disc has to lie this near, 145-365 m off: discs placed farther or to the west drew only one or
    //    two thin lines across the mountain. Where the tall pines at the right edge stand in front of it, their crowns
    //    show dark against it, as in morning fog.
    //  - On the lake the water is drawn after the mist and covers it wherever the water lies behind the sheet, so the
    //    lake's band is lifted to 18 m, where the overlook sees it against the far shore. Its disc stays off the line
    //    from the overlook to the west headland (at the frame's left edge, 620 m off): where a disc lay across that
    //    line, the sheets cut the headland's trees into stripes.
    wisps: [
      { x: 110, y: 230, radius_m: 110, height_m: 10, lift_m: 13.5, strength: 1 },
      { x: 90, y: 380, radius_m: 130, height_m: 10, lift_m: 17.5, strength: 1 },
      { x: -110, y: 480, radius_m: 110, height_m: 14, lift_m: 10, strength: 1 },
      { x: -170, y: 330, radius_m: 150, height_m: 6, lift_m: 1.5, strength: 0.55 },
      { x: -380, y: 420, radius_m: 160, height_m: 7, lift_m: 2, strength: 0.6 },
      { x: -60, y: 520, radius_m: 150, height_m: 6, lift_m: 1.5, strength: 0.5 },
      { x: -280, y: 640, radius_m: 160, height_m: 8, lift_m: 2, strength: 0.6 },
      { x: -80, y: 760, radius_m: 160, height_m: 8, lift_m: 2, strength: 0.6 },
      { x: -440, y: 760, radius_m: 160, height_m: 8, lift_m: 3, strength: 0.6 },
    ],
    flight: { road: 'kaido', groups: 6, size: [2, 5], speed: 0.9 },
    // Rows half a metre apart: from the overlook half to two thirds of the water shows between the young rice and holds
    // the sky (at the default 0.3 m, a third to a half).
    paddy: { water: true, rows_m: 0.5 },
    // The brook holds more of the sky, and its steep upper reach runs white (W2c-33f). W2c-46: white 0.6 -> 1 and froth
    // (WATER_LOOK.frothBright): two reviewers read the flecks of 0.6 as a pale grey-blue (about 185 on water near 145).
    water_look: { sky: 0.6, white: 1, froth: 1 },
    // Reeds on the lake shore and the brook's banks, white-flowered shrubs at the wood's edge and by the paths.
    fields: { density: 1, reeds: true, shrubs: true },
  },
});

export default MAP;
