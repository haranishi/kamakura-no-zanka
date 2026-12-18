// Blueprint: a supply camp on a mountain pass between Shinano and Musashi, on an early-summer morning with mist in the
// valley.
// Design coordinates: x east, y north (metres), origin under the overlook camera.
//
// The lie of the land: a mountain fills the west and the north. The camp stands on a shelf of it, 120 m above a valley
// that lies east and north-east. A brook comes down from the hill behind the camp, runs through a rock gorge on the
// camp's east side, passes under the bridge and leaves the shelf down the mountain's east face. Beyond the bridge the
// road runs between the gorge and the top of that face, then goes down to the valley and its village.
const freeze = v => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
};

const CAMP = 140; // level of the camp yard and of the shelf the road runs on
const ROCK = [-50, 130]; // centre of the knoll the lookout stands on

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

// A line `d` metres to the right of a polyline in its direction of travel (to the left when negative).
const beside = (xy, d) =>
  xy.map(([x, y], i) => {
    const [ax, ay] = xy[Math.max(0, i - 1)];
    const [bx, by] = xy[Math.min(xy.length - 1, i + 1)];
    const len = Math.hypot(bx - ax, by - ay);
    return [Math.round((x + ((by - ay) / len) * d) * 10) / 10, Math.round((y - ((bx - ax) / len) * d) * 10) / 10];
  });

// Trodden earth along a road: the painted road alone is one or two cells wide and fades into the grass.
const trodden = (xy, half) => ({ class: 'soil', poly: [...beside(xy, half), ...beside(xy, -half).reverse()], feather: 1 });

// A point on the lookout knoll: `bearing` degrees clockwise from north, `r` metres from its centre.
const onRock = (bearing, r) => [
  Math.round((ROCK[0] + r * Math.sin((bearing * Math.PI) / 180)) * 10) / 10,
  Math.round((ROCK[1] + r * Math.cos((bearing * Math.PI) / 180)) * 10) / 10,
];

// (W2c-40) The lookout stands on a ledge of the knoll's face above the camp, 7.5 m below the top. On the top it fell
// under the overlook's buttons (the top lies 2 m below the eye, so all of it drew at the buttons' height).
const LOOKOUT = onRock(122, 12.5);

// The pass road in two parts: up to the bridge, and from the bridge along the cliff. In front of the overlook it climbs
// from the lower left corner to the bridge in one long diagonal, bending gently right at its top, as in the painting.
// (W2c-42: it wound in an S, a bend to the left at y 38 to 45 and then a sweep to the right along the camp's south
// fence. The sweep lay across the frame, so a train on it showed its horses side by side in one level row, read as
// horses standing in the grass; on the diagonal they walk one behind the other, away up the road. W2c-35 had found a
// road laid straight across the frame read as a band laid on the grass; the diagonal runs up the frame instead.)
// South of the overlook's frame it climbs in short zigzags (W2c-35 round 2): their extra length sets the pack trains'
// spacing, which the engine derives from the road's length. When the overlook is taken (7 to 8 s after load) one train
// walks up the middle of the diagonal and the next comes up behind it from the frame's foot.
const ROAD_SOUTH = [
  [-60, -200], [-42, -184], [-56, -164], [-38, -146], [-54, -126], [-38, -106], [-44, -84], [-31, -30], [-27, 5],
];
const ROAD_BENDS = [
  [-23, 20], [-19, 30], [-16, 37], [-12.5, 43.5], [-9, 49], [-5.5, 54.5], [-2.5, 58.5], [0, 61], [1.5, 62], [4, 62],
];
const ROAD_TO_BRIDGE = [...ROAD_SOUTH, ...ROAD_BENDS];
const CLIFF_ROAD = [[13, 57], [17, 59], [22, 65], [25, 72], [32, 87], [38, 96], [42, 110], [45, 123], [49, 136]];
// The descent to the valley: four traverses of the east face at nine degrees (laid along the slope so that the road
// needs little cutting), then the valley floor past the village lane to the fields.
const DESCENT = [
  [[49, 136], [62, 151], [73, 168], [79, 187], [83, 206], [83, 226], [80, 246]],
  [[80, 246], [93, 231], [104, 214], [112, 196], [118, 177], [122, 158], [123, 138], [124, 118], [124, 98], [124, 78]],
  [[124, 78], [135, 94], [146, 111], [156, 128], [165, 146], [174, 164], [180, 183], [185, 202], [190, 222], [191, 242]],
  [[191, 242], [202, 225], [209, 206], [215, 187], [222, 168], [227, 149], [230, 129], [234, 110], [237, 90], [238, 70]],
  [[238, 70], [253, 83], [269, 94], [287, 101], [320, 130], [370, 200], [420, 300], [450, 440], [445, 620], [450, 900], [460, 1100]],
];
// The path to the lookout: from the yard's north-west corner once round the knoll, climbing along its slope (the
// radius shrinks as the knoll's surface rises, so the path keeps to a walkable grade and needs little cutting).
const LOOKOUT_PATH = [
  [-38, 111], onRock(185, 20.5), onRock(215, 19), onRock(245, 17.5), onRock(275, 16), onRock(305, 14.5),
  onRock(335, 13), onRock(5, 11.5), onRock(35, 10), onRock(65, 8.5), onRock(95, 7), onRock(125, 5.2), onRock(150, 3),
];
// A ring sector of the knoll, between two bearings (clockwise) and two radii.
const rockSector = (from, to, inner, outer, step = 35) => {
  const bearings = [];
  for (let b = from; b < to; b += step) bearings.push(b);
  bearings.push(to);
  return [...bearings.map(b => onRock(b, outer)), ...bearings.reverse().map(b => onRock(b, inner))];
};

// The face of the range that closes the valley and the north end of the east hills, as far as the grid reaches.
const NORTH_FACE = [[-300, 1250], [150, 1250], [230, 1380], [330, 1480], [480, 1560], [640, 1600], [640, 1100], [900, 1100], [900, 2100], [-300, 2100]];

// Low trees on the brow below the cliff road ([species, x, y, height, crown]). Each stays under the line from the
// overlook to the valley floor; the wood that would grow here is cleared for the same reason (see forest.clearings).
const BROW_TREES = [
  ['deciduous', 92.5, 158.2, 7.7, 3.3], ['evergreen', 104.1, 181.1, 7, 3.8], ['deciduous', 70.2, 145.4, 10.3, 4.8],
  ['deciduous', 53.9, 105.3, 7.5, 3.5], ['deciduous', 79, 271.3, 10.7, 5.1], ['deciduous', 99.5, 237.8, 6.3, 3.4],
  ['deciduous', 53.5, 126.4, 8.1, 3.5], ['evergreen', 93.2, 209.6, 8.2, 3.5], ['deciduous', 87.6, 170.3, 8.2, 3.6],
  ['deciduous', 111.8, 214.5, 5, 2.2], ['deciduous', 99.4, 282.1, 9.3, 4.4], ['deciduous', 95.7, 263.6, 9, 3.9],
  ['deciduous', 108, 246.1, 4.6, 2.4], ['deciduous', 73.8, 133.3, 6.5, 2.8], ['pine', 94.7, 187.9, 7.7, 4],
  ['deciduous', 116.8, 226.3, 9.3, 4.1], ['pine', 76.8, 157.3, 5.3, 2.6], ['evergreen', 62.1, 137.3, 5.6, 2.5],
  ['pine', 75.8, 256.5, 6.5, 3], ['evergreen', 84.2, 282.9, 9.9, 5.3], ['pine', 46.9, 89.1, 6.1, 2.8],
  ['evergreen', 84.6, 179.6, 8.4, 4.1], ['deciduous', 39.1, 123.9, 6, 3], ['deciduous', 117.4, 238.4, 9.9, 5.2],
  ['deciduous', 82.2, 141.9, 8.3, 4], ['deciduous', 117.8, 263.5, 5.8, 2.8], ['deciduous', 97, 173.1, 6.7, 3.1],
  ['pine', 104.5, 227.7, 4.8, 2.6], ['deciduous', 102.5, 257.4, 8.2, 3.9], ['deciduous', 95.2, 247.8, 7, 2.9],
  ['deciduous', 90.6, 218.7, 4.9, 2.5], ['deciduous', 101.6, 196.7, 6.9, 3.2], ['deciduous', 109.3, 273.9, 8.7, 4.3],
  ['pine', 89.9, 149.5, 5.8, 3], ['pine', 116.6, 199.2, 4.9, 2.1], ['deciduous', 90.4, 197.1, 10.3, 4.9],
  ['deciduous', 68.6, 123.5, 10.9, 5.5], ['pine', 86.7, 260.5, 5.1, 2.6], ['deciduous', 30.9, 95.6, 9.2, 4.9],
  ['deciduous', 60.9, 112, 6, 3.2], ['pine', 113.2, 254.8, 5.2, 2.3], ['deciduous', 35.5, 109.1, 7.1, 3.6],
  ['evergreen', 77.1, 225.5, 4.5, 2.2], ['pine', 92.2, 276.3, 5.4, 2.5], ['deciduous', 85.6, 251, 6.2, 3],
  ['deciduous', 54.3, 95.5, 8.7, 4.7], ['deciduous', 74.1, 247.4, 5.9, 3], ['evergreen', 75.4, 237.9, 4.8, 2.5],
  ['pine', 50.2, 117.9, 6.9, 3.1],
];
// Single trees that frame the overlook ([species, x, y, height, crown]).
const FRAME_TREES = [
  // Broadleaf trees of every size along the camp's north edge, in front of the cedars, and three in the yard itself.
  ['deciduous', -28, 121.5, 13, 6], ['maple', -20, 119.5, 9, 4.5], ['evergreen', -15.5, 116, 6, 3.2],
  ['deciduous', -11, 121, 16, 7], ['evergreen', -2, 118.5, 8, 4], ['maple', 1.5, 113.5, 6.5, 3.4],
  ['deciduous', 6, 109, 17, 8], ['deciduous', 8, 117, 12, 5.5], ['maple', 12.5, 98, 7, 3.6],
  ['deciduous', 20, 113, 13, 6], ['deciduous', 31.5, 114, 12, 5.5], ['evergreen', 19.5, 122, 14, 5],
  ['deciduous', -36.5, 72, 10, 5.2], ['deciduous', -38, 96, 11, 5.5], ['deciduous', 4.5, 84, 9, 4.8],
  ['deciduous', -34, 60.5, 5, 3],
  // Left of the road.
  ['deciduous', -31, 51, 12, 5.5], ['deciduous', -47, 70, 14, 6], ['deciduous', -47.5, 85, 13, 6], ['maple', -35, 36, 9, 4.5],
  // Cedars on the slope below the cliff road, at the right edge.
  ['cedar', 36, 50, 16, 3.4], ['cedar', 40, 60, 18, 3.8], ['cedar', 44.5, 72, 17, 3.6], ['cedar', 31, 40, 15, 3.2],
  ['cedar', 49, 84, 16, 3.4],
  // The wood below the south end of the rib, at the lower right corner.
  ['deciduous', 21, 45, 10, 4.6], ['deciduous', 25.5, 48.5, 13, 5.6], ['evergreen', 28, 44, 12, 4.6],
  ['deciduous', 23.5, 40.5, 9, 4.2], ['pine', 29.5, 52, 13, 4.5],
  // Young trees by the foreground boulders and south of the camp's fence.
  ['deciduous', -2.5, 35, 4.5, 2.6],
  ['deciduous', -21.5, 50, 4.5, 2.8], ['evergreen', -27.5, 55, 5, 3], ['deciduous', -25, 44, 3.6, 2.2],
  // Tall cedars mixed into the slopes (W2c-35): two on the valley side below the cliff road, at the overlook's right
  // edge (the only part of the brow where they hide no more than the frame's last strip of the valley floor), and
  // three at the foot of the west mountain beside the camp, at its left edge.
  ['cedar', 47, 78, 23, 4], ['cedar', 50, 90, 21, 3.8],
  ['cedar', -49, 88, 26, 4.4], ['cedar', -46, 97, 24, 4.2], ['cedar', -51, 104, 21, 3.8],
  // Bushes of several sizes on the verges of the road, at the camp's fence and round the boulders. (W2c-42: two of
  // them stood on the verges of the old bends; moved clear of the diagonal's band.)
  ['deciduous', -8.5, 37.5, 2.2, 1.9], ['evergreen', -21.5, 47, 2, 1.7],
  ['maple', -16.5, 55, 2.4, 1.8], ['deciduous', -1.2, 50.5, 1.6, 1.5], ['evergreen', -11.5, 58.6, 1.3, 1.2],
  ['deciduous', -30.5, 57, 1.6, 1.5], ['deciduous', -40, 57, 2.2, 1.8], ['evergreen', -44.5, 66, 1.8, 1.6],
  ['deciduous', 1, 38.5, 1.5, 1.4], ['deciduous', -9.5, 36, 1.9, 1.6],
  // Over the cascade.
  ['evergreen', 17, 98.5, 10, 4.6], ['deciduous', 19, 72.5, 8, 4],
  // (W2c-41) Over the upper end of the cascade, where its steep sheet of water lies flat against the slope.
  ['deciduous', 22, 104, 9, 4.5],
  // (W2c-41) Undergrowth on the hill north-east of the camp, where a tall broadleaf stood on the overlook's skyline:
  // seen against the sky, a gap in its crown showed as a white spot floating in the leaves.
  ['evergreen', 46.6, 166, 3, 2],
];

export const MAP = freeze({
  id: 'toge',
  title: '峠の宿営地',
  seed: 28,
  grid: {
    west: -300,
    east: 900,
    south: -200,
    north: 2100,
    cell: 2,
    minHeight: 0,
    maxHeight: 420,
    walk: [-150, 230, -180, 430],
  },
  terrain: [
    // Valley floor.
    { op: 'plane', height: 20 },
    { op: 'noise', amp: 1.2, wave: 220, octaves: 2 },
    // The mountain: a shelf at the camp's level, 120 m above the valley floor. The polygon is the foot of its slopes:
    // the east face below the cliff road, the nose north-east of the camp, then the west wall of the valley.
    {
      op: 'massif',
      poly: [
        [190, -1600], [200, -200], [215, -120], [225, -38], [248, 8], [275, 80], [290, 160], [285, 240], [260, 320],
        [215, 390], [150, 440], [80, 470], [0, 490], [60, 600], [100, 750], [120, 900], [150, 1100], [150, 1250],
        [-2000, 1250], [-2000, -1600],
      ],
      slope: 30,
      cap: 120,
      round: 30,
      relief: { amp: 5, wave: 140 },
    },
    // The range that closes the valley in the north, its face turned to the overlook.
    {
      op: 'massif',
      poly: [
        [-2000, 1250], [150, 1250], [230, 1380], [330, 1480], [480, 1560], [680, 1620], [900, 1660],
        [2000, 1700], [2000, 2600], [-2000, 2600],
      ],
      slope: 28,
      cap: 200,
      round: 50,
      relief: { amp: 20, wave: 260 },
    },
    // Low hills on the valley's east side.
    {
      op: 'massif',
      poly: [[700, -1600], [700, 200], [760, 600], [800, 1000], [780, 1300], [720, 1500], [700, 1640], [2000, 1700], [2000, -1600]],
      slope: 26,
      cap: 160,
      round: 40,
      relief: { amp: 14, wave: 220 },
    },
    // A wooded knoll with rock faces at the foot of the nose: it stands at the right edge of the overlook.
    {
      op: 'massif',
      poly: [[150, 300], [330, 280], [400, 420], [380, 580], [250, 620], [150, 520]],
      slope: 38,
      cap: 95,
      round: 10,
      relief: { amp: 8, wave: 90 },
    },
    // The forest floor is uneven (this op also keeps the mountains below from merging with the shelf they stand on).
    { op: 'noise', amp: 0.8, wave: 60, octaves: 2 },
    // The mountain west of the camp and the road, rising from the shelf.
    {
      op: 'massif',
      poly: [
        [-2000, -400], [-75, -400], [-68, -200], [-60, -80], [-52, 0], [-56, 50], [-66, 90], [-70, 130],
        [-55, 170], [-40, 260], [-60, 420], [-140, 640], [-2000, 800],
      ],
      slope: 30,
      cap: 160,
      round: 30,
      relief: { amp: 14, wave: 160 },
    },
    // The cedar hill behind the camp, where the brook rises.
    { op: 'mound', at: [-2, 196], radius: [75, 95], rot: 0, height: 18, shape: 'cos' },
    // The lookout knoll and the flat of its top, 18 m above the camp. Its flanks stay under the slope a walker can
    // climb (46 degrees), so the path can wind round it.
    { op: 'mound', at: ROCK, radius: [32, 32], rot: 0, height: 19, shape: 'cos' },
    { op: 'flat', circle: [...ROCK, 4.5], height: CAMP + 18, blend: 2.5 },
    // (W2c-40) A ledge on the knoll's face above the camp, for the lookout (see LOOKOUT).
    { op: 'flat', circle: [...LOOKOUT, 3.6], height: CAMP + 10.5, blend: 2 },
    // The camp yard, in three terraces with short steps between them (W2c-35: one flat plaza read as a parade ground):
    // the store shed and the large tent stand 1.2 m above the yard with the fire, and the yard's south-west corner with
    // the long log pile lies 0.9 m below it. (The upper terrace stood 2.4 m higher before, over a 5 m ramp.)
    { op: 'flat', poly: [[-39, 57], [-16, 57], [-7, 65], [2, 67], [2, 96], [-39, 96]], height: CAMP, blend: 5 },
    { op: 'flat', rect: [-39, 2, 98, 113], height: CAMP + 1.2, blend: 2.5 },
    { op: 'flat', poly: [[-39, 57], [-16, 57], [-12, 61], [-12, 67], [-39, 67]], height: CAMP - 0.9, blend: 2 },
    // Low swells on the terraces, clear of the tents, stacks and the fire.
    { op: 'mound', at: [-24, 82], radius: [3, 4], rot: 30, height: 0.5, shape: 'cos' },
    { op: 'mound', at: [-3.5, 79], radius: [3, 5], rot: -10, height: 0.5, shape: 'cos' },
    { op: 'mound', at: [-36.5, 70.5], radius: [2.5, 3.5], rot: 20, height: 0.45, shape: 'cos' },
    { op: 'mound', at: [-35, 60.5], radius: [3, 2.2], rot: 70, height: 0.4, shape: 'cos' },
    // The foreground before the camp is broken ground (W2c-35: it read as a smooth lawn): low knobs and hollows on both
    // sides of the road, and the foot of the west mountain in lumps.
    { op: 'mound', at: [-29, 46], radius: [5, 3], rot: 35, height: 0.9, shape: 'cos' },
    { op: 'mound', at: [-27.5, 37.5], radius: [4, 6], rot: -20, height: -0.7, shape: 'cos' },
    { op: 'mound', at: [-35, 51.5], radius: [4, 3], rot: 0, height: 0.7, shape: 'cos' },
    { op: 'mound', at: [-8.5, 44], radius: [3, 4], rot: 20, height: 0.8, shape: 'cos' },
    { op: 'mound', at: [-22, 27], radius: [6, 3.5], rot: 50, height: 1, shape: 'cos' },
    { op: 'mound', at: [-10, 30], radius: [5, 3], rot: -35, height: -0.6, shape: 'cos' },
    { op: 'mound', at: [-47, 74], radius: [5, 8], rot: 10, height: 1.5, shape: 'cos' },
    { op: 'mound', at: [-48.5, 92], radius: [4, 6], rot: -15, height: 1.2, shape: 'cos' },
    { op: 'mound', at: [-44, 45], radius: [6, 4], rot: 40, height: 1.3, shape: 'cos' },
    // The rib east of the gorge that carries the road from the bridge: level with the camp as far as the top of the
    // east face, where it ends in a cliff. North of it the road starts down along the face.
    {
      op: 'flat',
      poly: [
        [13.5, 50], [19, 49], [25.5, 57], [29, 66], [35.5, 83], [39, 88], [33.5, 93], [30, 93], [23, 80], [16, 72.5],
        [13, 64], [13, 56],
      ],
      height: CAMP,
      blend: 2.5,
    },
    // North of the rib the road goes down along the top of the face on three shelves, each lower than the last.
    { op: 'flat', poly: [[31.5, 91], [39.5, 88.5], [44.5, 102], [36, 104.5]], height: CAMP - 1.7, blend: 3 },
    { op: 'flat', poly: [[36, 104.5], [44.5, 102], [48, 116], [39.5, 118.5]], height: CAMP - 4, blend: 3 },
    { op: 'flat', poly: [[39.5, 118.5], [48, 116], [53, 132], [44, 135]], height: CAMP - 6.2, blend: 3 },
    // The east bank of the gorge below the bridge, raised to near the shelf (W2c-35 round 2): the ground there fell away
    // to the level of the water, and the brook spread over it as a broad pale sheet in the corner of the overlook.
    { op: 'flat', poly: [[12.2, 44], [12.5, 51], [19, 49], [22.5, 42], [19, 35], [13.5, 36]], height: CAMP - 2.5, blend: 3 },
    // The gorge of the brook: two pools, then four low steps under and below the bridge (on a level bed the water
    // lies grey and still; it turns white where the bed drops). Under and below the bridge the bed is a 3.4 to 3.6 m
    // slot sunk 9 to 10 m below the rims, its walls falling within 1.5 m of them (W2c-35: with 4 m blends the gorge
    // opened into a broad white trough; round 2 narrowed the slot from 5 m and sank it 0.6 to 1 m further).
    { op: 'flat', poly: [[23.5, 108], [28.5, 108], [29, 93], [26, 87], [21, 91], [23.5, 96]], height: CAMP - 5, blend: 4 },
    { op: 'flat', poly: [[21, 91], [26, 87], [21.5, 80], [16.5, 75], [12, 78.5], [17, 84]], height: CAMP - 6.2, blend: 3 },
    { op: 'flat', poly: [[12, 78.5], [16.5, 75], [14, 73], [9.8, 66], [6.2, 66], [9.5, 76]], height: CAMP - 7.4, blend: 2.5 },
    { op: 'flat', poly: [[6.2, 66], [9.8, 66], [9.7, 59], [6.3, 59]], height: CAMP - 8.6, blend: 1.5 },
    { op: 'flat', poly: [[6.3, 59], [9.7, 59], [10.6, 52], [7.2, 52]], height: CAMP - 9.4, blend: 1.5 },
    { op: 'flat', poly: [[7.2, 52], [10.6, 52], [12.6, 44], [9.2, 44]], height: CAMP - 10.2, blend: 1.5 },
    // W2c-44: two dry banks between the flooded fields. The lower bank carries the lane. The cottages on the
    // upper bank stand just above the low mist, with their ridges against the water beyond.
    { op: 'flat', poly: [[307, 922], [318, 904], [361, 902], [391, 922], [372, 934], [332, 936]], height: 24.5, blend: 9 },
    {
      op: 'flat',
      poly: [[306, 935], [322, 933], [349, 929], [367, 934], [391, 926], [405, 935], [381, 941], [352, 941], [327, 938], [311, 940]],
      height: 28, blend: 10,
    },
  ],
  rivers: [
    {
      id: 'brook',
      name: '沢',
      // A thread of water among the cedars of the hill behind the camp, then the gorge, the bridge near (7.5, 60), and
      // the fall down the east face to the valley floor.
      xy: [
        [-8, 212], [2, 188], [12, 165], [19, 143], [23, 125], [25.5, 110], [26, 100], [26, 94], [19, 82], [11.5, 74],
        [7.5, 64], [8, 56], [10.5, 46], [13, 37], [18, 28], [27, 19], [40, 10], [60, -2], [90, -22], [130, -52],
        [170, -95], [200, -145], [222, -200],
      ],
      // 4 m through the gorge, 3.2 to 3.5 m under and below the bridge where the overlook sees it (W2c-35: 5 m; round
      // 1: 4 m), on 2 m banks (3 m before) so that the walls stay steep.
      width: [1.2, 1.3, 1.4, 1.4, 1.5, 1.6, 2.4, 4, 4, 4, 3.5, 3.2, 3.2, 3.5, 4, 4, 4, 4, 4, 4.5, 4.5, 5, 5],
      depth: 0.4,
      bank: 2,
      into: 'edge',
    },
  ],
  roads: [
    { id: 'pass_road', name: '峠の道', kind: 'kaido', width: 3, xy: [...ROAD_TO_BRIDGE, ...CLIFF_ROAD] },
    { id: 'valley_road', name: '谷へ下る道', kind: 'kaido', width: 3, xy: DESCENT.flatMap((leg, i) => (i ? leg.slice(1) : leg)) },
    { id: 'camp_lane', name: '宿営地の入り口', kind: 'trail', width: 2.5, xy: [[1.5, 62], [1, 70], [1, 84], [-3, 94], [-8, 98]] },
    { id: 'lookout_path', name: '見張り台への道', kind: 'trail', width: 1.6, grade: 28, xy: LOOKOUT_PATH },
    { id: 'village_lane', name: '谷の村の道', kind: 'trail', width: 2, xy: [[450, 900], [425, 906], [398, 918], [369, 919], [338, 918], [318, 918]] },
  ],
  landuse: [
    // The yard: earth with thin tufts of grass, and trodden bare where the men work (grass comes up on `soil`).
    { class: 'soil', rect: [-37, 0, 60, 111], feather: 4 },
    { class: 'mud', poly: [[-35, 70], [-27, 63], [-13, 62.5], [-2, 69], [-1, 90], [-36, 90]], feather: 2 },
    { class: 'mud', poly: [[-36, 100], [-3, 100], [-4, 107], [-18, 110], [-35, 109]], feather: 2 },
    // Grass left standing inside the yard: in the corners, along the east edge and on the step to the upper terrace.
    { class: 'grass', poly: [[-38, 58], [-29, 57.5], [-27, 61], [-31, 65.5], [-38, 65.5]], feather: 2 },
    { class: 'grass', poly: [[-2, 74], [1.5, 72], [1.5, 88], [-2.5, 86]], feather: 1.5 },
    { class: 'grass', poly: [[-38, 93], [-30, 92.5], [-28, 96.5], [-38, 97.5]], feather: 2 },
    { class: 'grass', poly: [[-14, 93.5], [-4, 93], [-3, 97], [-13, 97.5]], feather: 1.5 },
    // (Three metres to each side: a narrower band covers one or two cells and reads as a faint track in the grass.
    // In front of the overlook 2.8 m: at 2.2 m (W2c-35 round 1) the bends did not read from the overlook. That band is
    // laid at the end of the patches below since round 3.)
    trodden([[-59.5, -197], ...ROAD_SOUTH.slice(1)], 3), // from just inside the grid's south edge
    trodden(CLIFF_ROAD, 3),
    ...DESCENT.map((leg, i) => trodden(leg, i < 2 ? 3 : 2.4)),
    trodden(LOOKOUT_PATH, 1.1),
    // Patches on the open ground the overlook looks down on: bare earth round the boulders, rock along both rims of
    // the gorge, and leaf litter under the young trees south of the camp.
    { class: 'soil', poly: [[-10, 33], [1, 33], [3, 42], [-2, 46], [-9, 43]], feather: 3 },
    { class: 'forest', poly: [[-33, 41], [-24, 40], [-22, 47], [-24, 55.5], [-34, 56.5]], feather: 4 },
    // Grass to both sides of the road below the camp, beyond the edges of its band (W2c-35 round 3): the band ran over
    // the bare earth of the yard and round the boulders, of the same colour, and the road did not read.
    // It cuts the yard's south-east corner back, and stops a metre short of the bridge's foot. The rims of the gorge are laid after it,
    // so that the rock by the bridge stays rock.
    { ...trodden([ROAD_SOUTH.at(-1), ...ROAD_BENDS.slice(0, -1), [3, 62]], 6.3), class: 'grass' },
    { class: 'rock', poly: [[0.5, 44], [5.5, 44], [3.5, 56], [-0.5, 56]], feather: 2 },
    { class: 'rock', poly: [[13, 45], [18, 45], [18, 56], [14, 56]], feather: 2 },
    // (W2c-40) Bare ground, not `soil`: grass comes up on soil, and the bends read as grass with the pack trains walking
    // on it. (W2c-42) Its own class and colour (`gravel`: no grass grows on it, and no other ground of this map uses
    // it), 7 m wide and of one tone across. As 5.6 m of `mud` with a 1 m feather it was bright in its middle cell only,
    // a soft ridge in the grass, and the road did not read.
    { ...trodden([ROAD_SOUTH.at(-1), ...ROAD_BENDS], 3.5), class: 'gravel', feather: 0 },
    // The far range is wooded in colour only (see forest.clearings).
    { class: 'forest', poly: NORTH_FACE, feather: 10 },
    // A further row of three plots keeps dikes visible above the ridges, leaving dry land by the granary.
    paddyBlock(300, 440, 950, 1090, 35, 35),
    paddyBlock(300, 405, 1090, 1125, 35, 35),
    paddyBlock(470, 610, 960, 1065, 35, 35),
    paddyBlock(330, 400, 1190, 1330, 35, 35),
    paddyBlock(500, 640, 1200, 1340, 35, 35),
    paddyBlock(250, 390, 790, 895, 35, 35),
  ],
  forest: {
    regions: [
      // Tall cedars behind the camp.
      {
        where: [[-28, 122], [20, 120], [46, 190], [40, 280], [-30, 285], [-40, 200], [-30, 160]],
        density: 210,
        mix: { cedar: 1 },
        height: [18, 34],
      },
      // Undergrowth at the wood's edges round the camp (W2c-35: the wood met the yard as a clean wall of trunks): low
      // bushes and saplings under the cedars on the north side and along the foot of the west mountain.
      {
        where: [[-30, 117], [22, 114.5], [24, 125], [-30, 127]],
        density: 520,
        mix: { deciduous: 3, evergreen: 2, maple: 1 },
        height: [2.5, 6],
      },
      {
        where: [[-56, 50], [-44, 52], [-44, 118], [-56, 116]],
        density: 480,
        mix: { deciduous: 3, evergreen: 2, maple: 1 },
        height: [2.5, 7],
      },
      // The back and the sides of the lookout knoll (its face to the camp is bare rock).
      { where: rockSector(250, 420, 7, 31), density: 220, mix: { deciduous: 3, evergreen: 2, pine: 1 }, height: [6, 17] },
      // (Wider height ranges than before W2c-35, so that young trees stand among the old ones.)
      { where: 'massifs', density: 235, mix: { cedar: 5, deciduous: 3, evergreen: 2, maple: 1, pine: 0.5 }, height: [9, 28] },
      { where: 'rest', density: 18, mix: { deciduous: 3, cedar: 1.5, evergreen: 1 }, height: [6, 20] },
    ],
    clearings: [
      // The camp.
      { rect: [-44, 6, 52, 118] },
      // The top of the lookout knoll, and its face to the camp and the valley (the lookout sees over the camp from it).
      [...ROCK, 6.5],
      rockSector(60, 250, 0.5, 30),
      // What the overlook looks down on: the foreground road, the bridge, the gorge and the rib with the cliff road.
      // (Above the upper pool the wood closes over the brook: seen from the overlook its steep bed is a bare chute.)
      [[-50, -12], [34, -12], [36, 40], [62, 110], [58, 132], [40, 124], [31, 105], [18, 108], [-50, 52]],
      // The brow of the mountain below the cliff road. From the overlook the valley floor shows over it, 5 to 8 degrees
      // below the horizon: a wood here would stand 15 to 30 m above that line of sight and hide the whole valley.
      [[28, 96], [83, 288], [103, 282], [118, 265], [118, 220], [117, 187], [62, 110], [53, 85]],
      // The far range, 1.3 km and more from the overlook. Its wood would be drawn as canopy clumps, and on a face seen
      // from so far each clump is cut down to a few dark pixels: the whole range became a field of dots (single trees
      // drawn that far are dots as well). The forest ground colour and the haze carry it instead.
      NORTH_FACE,
      // Keep tall trees off the dikes in front of and behind the village. At this distance a single cedar
      // on a bund spans both rows of roofs. The wooded slopes framing the valley keep their cover.
      [[252, 805], [346, 805], [410, 949], [446, 1110], [338, 1110], [286, 940]],
    ],
    margin: { road: 2.5, river: 2, house: 3, set: 3, water: 1.5 },
  },
  trees: [...BROW_TREES, ...FRAME_TREES].map(([species, x, y, height, crown]) => ({ species, x, y, height, crown })),
  houses: {
    forms: true, // W2c-34: deep-eaved house shapes made in code (tools/lib/map-house-forms.mjs)
    roofs: { koya: 'thatch', koya_b: 'thatch', koya_c: 'thatch', koya_d: 'thatch' },
    // W2c-44: beyond the paddies two ridges fell at the same x (1322 px), others behind trees. Turn the long
    // eaves across the view and stagger six cottages above the lane and three below. The granary stays beyond the fields.
    list: [
      ['koya', 312, 936, 185], ['koya_b', 328, 929, 214], ['koya_c', 322, 905, 163], ['koya', 362, 928, 195],
      ['koya_d', 395, 932, 219], ['koya_b', 349, 940, 205], ['koya_c', 335, 908, 220], ['koya', 382, 938, 192],
      ['kura', 436, 1174, 180], ['koya_d', 351, 905, 176],
    ],
  },
  sets: {
    schema: 'kz-sets/0.1',
    items: [
      // (W2c-41) Its ridge runs along the line of sight, so that the overlook sees the east slope of the roof, which the
      // low sun lights. Ridge across the line (yaw 150), the slope it saw faced away from the sun and read as a dark
      // flat board, not as thatch.
      { type: 'shed', x: -31, y: 105, yaw: 100, size: [10, 5], roof: 'thatch', wall: 'back' },
      { type: 'tent', style: 'ridge', x: -8, y: 101, yaw: 200, size: [9, 5] },
      // Three more white tents of the same kind beside it: four in all. (Awnings over the stores stood here before
      // W2c-35: from the overlook their flat cloth read as grey table tops, not as tents.) The bales that were under
      // them stand beside them now.
      { type: 'tent', style: 'ridge', x: -21.5, y: 108.5, yaw: 180, size: [5, 3.5] },
      { type: 'tent', style: 'ridge', x: -34, y: 81.5, yaw: 115, size: [5.5, 4] },
      { type: 'tent', style: 'ridge', x: -28.5, y: 74.5, yaw: 115, size: [5.5, 4] },
      // (W2c-40) Every stack turns its ends to the overlook (yaw = the bearing from the item to the overlook), and
      // every log pile lies 40 degrees off that line, so that it shows its cut ends and its length: seen from the side,
      // a stack of bales read as a cone of straw and a log pile as a grey slab; the round ends make them bales and
      // logs. (Turned straight at the overlook, a log pile stood up in the picture as a brown wall.)
      // (W2c-41) Stacked as walls, rows of five or six straight up: a pyramid of round ends still read as a cone of
      // straw, even with a flat top. Turned side-on, the stacks showed their shaded straw sides and read as green
      // blocks. The large stack on the upper terrace stands east of the turned shed (it stood at -30, 101).
      { type: 'bales', x: -27.5, y: 89.5, count: 66, yaw: 163, stack: 'wall', width: 6 },
      { type: 'bales', x: -23, y: 90, count: 36, yaw: 166, stack: 'wall', width: 5 },
      { type: 'bales', x: -24.5, y: 102.5, count: 66, yaw: 166, stack: 'wall', width: 6 },
      { type: 'bales', x: -36, y: 87, count: 26, yaw: 158, stack: 'wall', width: 5 },
      { type: 'bales', x: -15.5, y: 105.5, count: 26, yaw: 172, stack: 'wall', width: 5 },
      { type: 'bales', x: -29, y: 80.5, count: 36, yaw: 160, stack: 'wall', width: 5 },
      { type: 'bales', x: -23.5, y: 72.5, count: 26, yaw: 162, stack: 'wall', width: 5 },
      { type: 'bales', x: -19.5, y: 76.5, count: 26, yaw: 166, stack: 'wall', width: 5 },
      // (W2c-35) Two more stacks: on the upper terrace by the large tent, and on the lower terrace by the long logs.
      { type: 'bales', x: -1.5, y: 107, count: 36, yaw: 179, stack: 'wall', width: 5 },
      { type: 'bales', x: -32, y: 62.5, count: 36, yaw: 153, stack: 'wall', width: 5 },
      { type: 'lumber', x: -9.5, y: 68, yaw: 132, length: 5, count: 9 },
      // (W2c-35) Two more log piles: short logs at the yard's west fence and more behind the large tent.
      { type: 'lumber', x: -38, y: 76, yaw: 193, length: 4, count: 12 },
      { type: 'lumber', x: -14, y: 111, yaw: 133, length: 5, count: 15 },
      { type: 'cart', x: -19, y: 72, yaw: 60, load: 'bales' },
      { type: 'cart', x: -5.5, y: 72, yaw: 290 },
      // (W2c-35) A loaded cart waiting on the upper terrace, and one being mended (empty) on the lower terrace.
      { type: 'cart', x: -19, y: 101, yaw: 250, load: 'bales' },
      { type: 'cart', x: -26, y: 64, yaw: 100 },
      { type: 'campfire', x: -16, y: 83 },
      { type: 'lumber', x: -21, y: 62, yaw: 121, length: 7, count: 20 },
      // On its ledge, a watchtower at the lowest height the kind allows, its ladder turned to the overlook. (W2c-40: an
      // open platform 2.4 m high stood on the north of the knoll's top. On the ledge, the overlook sees such a
      // platform level with the eye, edge-on: two posts and a bar, read as a gate. The roof makes it a lookout.)
      { type: 'tower', x: LOOKOUT[0], y: LOOKOUT[1], yaw: 162, height: 4 },
    ],
  },
  works: {
    schema: 'kz-works/0.1',
    fences: [
      // The valley side of the cliff road and of the first traverse below it.
      { id: 'cliff_rail', kind: 'rail', height_m: 1.1, xy_m: beside(CLIFF_ROAD.slice(2), 2.4) },
      { id: 'descent_rail', kind: 'rail', height_m: 1.1, xy_m: beside(DESCENT[0].slice(0, 6), 2.4).slice(1) },
      // The rim of the gorge on the camp's side.
      { id: 'gorge_rail', kind: 'rail', height_m: 1.1, xy_m: [[3.5, 67.5], [5, 77], [10, 85], [17, 93], [20, 104]] },
      // The outer side of the path up the lookout knoll, where it climbs across the face the overlook sees.
      { id: 'lookout_rail', kind: 'rail', height_m: 0.9, xy_m: beside(LOOKOUT_PATH.slice(1, 5), -1.4) },
      // (W2c-40) A hitching rail in the yard: the horses standing there were not seen to be tied.
      { id: 'hitch_rail', kind: 'rail', height_m: 1.1, xy_m: [[-14, 91], [-7, 97]] },
      // The camp's south and west sides.
      { id: 'camp_south_rail', kind: 'rail', height_m: 1, xy_m: [[-42, 60], [-30, 57.5], [-18.5, 56.5]] },
      { id: 'camp_west_rail', kind: 'rail', height_m: 1, xy_m: [[-42, 60], [-43, 75], [-43, 93]] },
    ],
    rocks: [
      // Boulders in the bed of the brook, from the upper pool to the fall below the bridge.
      {
        id: 'brook_boulders',
        shape: 'line',
        xy_m: [[26, 100], [26, 94], [19, 82], [11.5, 74], [7.5, 64], [8, 56], [10.5, 46], [13, 37], [18, 28], [27, 19], [40, 10]],
        width: 7,
        count: 70,
        size_m: [0.5, 2.2],
      },
      // Boulders in the cascade above the upper pool (the overlook looks straight up this reach).
      { id: 'cascade_boulders', shape: 'line', xy_m: [[19, 143], [23, 125], [25.5, 110], [26, 100]], width: 5, count: 34, size_m: [0.7, 2.2] },
      // Mossy boulders between the road and the gorge, at the foot of the overlook's frame.
      { id: 'foreground_boulders', shape: 'disc', x: -4.5, y: 38.5, radius: 5, count: 7, size_m: [1.5, 4] },
      // Boulders on the grass bank where the gorge opens to the south.
      { id: 'bank_boulders', shape: 'disc', x: 3.5, y: 50, radius: 4.5, count: 8, size_m: [1, 3] },
      // (W2c-41) Boulders where layered rock stood on the east rim and the rib's edge south of the bridge: its thin beds
      // drew pale lines across the rock, and a trunk's shadow ran across them as a dark stripe.
      { id: 'gorge_rim_e', shape: 'disc', x: 18, y: 43, radius: 3.2, count: 6, size_m: [1.2, 2.8] },
      { id: 'rib_edge_s', shape: 'disc', x: 20.5, y: 48.5, radius: 2.5, count: 7, size_m: [1.4, 3] },
      // Boulders heaped along the walls of the gorge, clear of the bridge's two ends. (Layered crags stood here first:
      // from the overlook they read as squared grey blocks.)
      // (W2c-35: more of them, and larger on the west side, now that the walls are cliffs.)
      { id: 'gorge_east_south', shape: 'line', xy_m: [[12.8, 46.5], [13.2, 53.5]], width: 3.5, count: 20, size_m: [1.2, 3] },
      { id: 'gorge_east_north', shape: 'line', xy_m: [[13.5, 66], [15.5, 70], [18, 74]], width: 3.5, count: 22, size_m: [1.2, 3] },
      { id: 'gorge_west_south', shape: 'line', xy_m: [[6.8, 46.5], [4.6, 53.5]], width: 3, count: 14, size_m: [0.9, 2.4] },
      { id: 'gorge_west_north', shape: 'line', xy_m: [[4.6, 68], [6.5, 72.5], [10, 77]], width: 3, count: 16, size_m: [0.9, 2.4] },
      // Stones at the yard's edges.
      { id: 'yard_stones', shape: 'disc', x: -40.5, y: 66, radius: 3, count: 5, size_m: [0.7, 1.8] },
      // Fallen blocks at the foot of the lookout knoll, behind the store shed.
      { id: 'lookout_talus', shape: 'disc', x: -31.5, y: 119.5, radius: 3, count: 5, size_m: [0.8, 2.4] },
      // An outcrop at the foot of the west mountain beside the camp (W2c-35).
      { id: 'west_foot_rocks', shape: 'disc', x: -48, y: 64, radius: 3.5, count: 7, size_m: [0.8, 3.2] },
      // (Round 2) Three heaps of stones in the bed where the overlook sees the brook, so that its white water shows only
      // between them. (They take the places of three groups of round 1 that fell outside the frame: the knoll's west
      // foot, the left foreground and the east rim.)
      { id: 'bed_stones_s', shape: 'disc', x: 8.1, y: 56.8, radius: 1.3, count: 5, size_m: [0.6, 1.8] },
      { id: 'bed_stones_m', shape: 'disc', x: 7.7, y: 63.6, radius: 1.3, count: 5, size_m: [0.6, 1.8] },
      { id: 'bed_stones_n', shape: 'disc', x: 8.9, y: 67.5, radius: 1.3, count: 4, size_m: [0.6, 1.8] },
    ],
    // Layered rock on the face of the lookout knoll above the camp (the height grid alone draws such a wall as saw
    // teeth). Small blocks in thin beds: at the default size the face read as stacked slabs from the overlook.
    crags: [
      // (W2c-40: from 142 degrees, clear of the lookout's ledge; it began at 115.)
      { id: 'lookout_face', xy_m: [onRock(142, 9), onRock(142, 16), onRock(168, 17), onRock(195, 16), onRock(195, 9)], rise_m: 1.5, cell_m: 1.5, step_m: 0.8 },
      // (W2c-35) Its east shoulder, above the end of the yard: outside the path's last turns (radius 8.5 m and less there).
      // (W2c-40: to 101 degrees, clear of the lookout's ledge; it reached 108.)
      { id: 'lookout_face_e', xy_m: [onRock(75, 11.5), onRock(75, 17), onRock(101, 17.5), onRock(101, 11.5)], rise_m: 1.2, cell_m: 1.5, step_m: 0.8 },
      // (W2c-41: the layered rock on the east rim of the gorge south of the bridge is boulders now, see rocks.)
    ],
  },
  // Pack trains climb the road from the south, cross the bridge and go on along the cliff; four more horses stand
  // tethered in the yard.
  horses: {
    // (Four entries on one road, seven trains in all: the engine spreads each entry's trains along the road. Some of
    // them come up the foreground road one behind the other and one goes along the cliff road; the rest are on the
    // road south of the overlook. Three horses to a train (W2c-40: with two, as in the painting, a train on the bends
    // read as two horses grazing apart, not as a file coming up the road; W2c-35 had three, and the trains in view read
    // as one long caravan of nine).)
    trains: [
      // On the sunlit bends, ecru and ochre blended into the road. Dress those two handlers in indigo and brown.
      { road: 'pass_road', count: 3, size: [3, 3], speed: 0.8, load: 'bales', handler: true, handler_cloth: [0, 1, 0] },
      { road: 'pass_road', count: 2, size: [3, 3], speed: 0.8, load: 'bales', handler: true, handler_cloth: [3, 1] },
      { road: 'pass_road', count: 1, size: [3, 3], speed: 0.8, load: 'bales', handler: true },
      { road: 'pass_road', count: 1, size: [3, 3], speed: 0.8, load: 'bales', handler: true },
    ],
    // (W2c-40) Side by side at the hitching rail, heads to it.
    standing: [
      { x: -12, y: 90.8, yaw: 319, pose: 'stand', load: 'bales' },
      { x: -10.2, y: 92.3, yaw: 319, pose: 'stand', load: 'bales' },
      { x: -8.5, y: 93.8, yaw: 319, pose: 'stand' },
      { x: -6.7, y: 95.3, yaw: 319, pose: 'stand', load: 'bales' },
    ],
  },
  // The men of the camp.
  soldiers: [
    { x: -16, y: 83, yaw: 0, kind: 'spear', count: 3, spread: 1.9, form: 'ring', pose: 'sit' },
    { x: -7.6, y: 71, yaw: 80, kind: 'scout', count: 2, spread: 1.4, pose: 'kneel' },
    { x: -27, y: 100.5, yaw: 200, kind: 'guard', count: 2, spread: 2 },
    { x: -19, y: 64.5, yaw: 150, kind: 'scout', count: 2, spread: 1.6 },
    { x: -32.5, y: 88.5, yaw: 60, kind: 'scout', count: 2, spread: 1.5 },
    { x: -13.5, y: 87, yaw: 40, kind: 'scout', count: 1 },
    { x: ROCK[0] + 3.6, y: ROCK[1] - 0.5, yaw: 110, kind: 'guard', count: 1 },
    // (Beside the road, short of the bridge: a soldier stands on the ground, not on a deck. W2c-42: on the gorge side,
    // clear of the road's band.)
    { x: 2.8, y: 57.2, yaw: 215, kind: 'guard', count: 1 },
    // (W2c-35) Travellers in straw capes and hats, standing one by one and facing up the road (the game has no walking
    // soldiers: the people who walk are the trains' handlers). In round 1 four of them stood in one group inside the
    // middle bend, where they hid its curve. (W2c-42: the first stands on the east verge of the diagonal; the other two
    // stood on the verges of the old bends and are left in the grass west of it, clear of the trains.)
    { x: -5, y: 46.4, yaw: 33, kind: 'scout', count: 1, cape: 1 },
    { x: -23.2, y: 44, yaw: 20, kind: 'scout', count: 1, cape: 1 },
    { x: -16.5, y: 53.5, yaw: 70, kind: 'scout', count: 1, cape: 1 },
    // (W2c-35) More hands at work in the yard: two kneeling at the bales between the terraces and two at the log pile
    // on the lower terrace.
    { x: -21.5, y: 95, yaw: 200, kind: 'scout', count: 2, spread: 1.2, pose: 'kneel' },
    { x: -26, y: 60, yaw: 30, kind: 'spear', count: 2, spread: 1.4 },
  ],
  places: [
    { id: 'camp', name: '宿営地', x: -14, y: 80, reach: true },
    { id: 'bridge', name: '谷の橋', x: 17, y: 59, reach: true },
    { id: 'lookout', name: '見張り台', x: onRock(150, 3)[0], y: onRock(150, 3)[1], reach: true },
    { id: 'cliff_road', name: '崖の道', x: 42, y: 110, reach: true },
    { id: 'village', name: '谷の村', x: 338, y: 918 },
  ],
  spawn: { x: -25.3, y: 16, yaw: 12 },
  // Darker earth than the default: in the low sun the yard and the roads read as pale sand. (W2c-41) The painted roads
  // and the bare earth paler again: with the earth as dark as the grass in the low sun, the road the pack trains climb
  // dissolved into the grass. (W2c-42) Greener, darker grass, and the band of that road (`gravel`) paler still: the low
  // sun turned the default grass the same tan as the earth, so the road differed from it in brightness only, by about
  // 30 of 255. A paler band alone gains little: the picture's highlights are compressed, the band stops near 155.
  ground: { grass: [98, 122, 58], soil: [150, 126, 92], mud: [176, 150, 108], road: [216, 188, 140], gravel: [242, 208, 156] },
  meta: {
    title: '峠の宿営地',
    time: 'morning',
    // (W2c-35: tilted up from 12.5 degrees and widened from 33, so that the frame shows sky, the far valley floor and
    // the ranges above the camp and the bridge; the frame's foot still falls about 36 m ahead.)
    overlook: { east: 0, north: 0, height: CAMP + 20, bearing: 1, pitch: 11, fov: 35 },
    // Single trees as far as the village and the paddies.
    veg_policy: { range: 1500, far: 46000 },
    veg_look: { forms: true, spread: 0.7, light: 1 }, // varied tree silhouettes, per-tree width/brightness spread, foliage light and dark (W2c-33h)
    house_policy: { full_m: 160, swap_m: 220, cap: 60 },
    house_look: { roofs: true, vary: 1.6, thatch: 0.85, straw: 0.8, distant_thatch: true },
    // The sun stands low behind the scene, right of the view, as in the painting the map is laid out after.
    sun: { turn_deg: -89, lift_deg: -10, disc_deg: 1.4 },
    air: { haze: 6, mist: 6 },
    // Deeper blue sky. (W2c-41: no cumulus rows; at heap 0.55 their flat undersides drew a row of pale arcs over the
    // valley, read as a see-through line in the sky.)
    sky: { heap: 0, blue: 2, turn: 160 },
    mist: { gain: 1.4, floor_m: 15, band: 0.6 },
    // Far ranges behind the valley, one behind the other.
    horizon: [
      { bearing_deg: 350, width_deg: 44, height_deg: 3.4, kind: 'range', depth: 0.8 },
      { bearing_deg: 12, width_deg: 40, height_deg: 2.6, kind: 'range', depth: 0.55 },
      { bearing_deg: 32, width_deg: 44, height_deg: 2.2, kind: 'range', depth: 0.6 },
      { bearing_deg: 62, width_deg: 50, height_deg: 3, kind: 'range', depth: 0.7 },
    ],
    // Mist in the gorge, on the face below the cliff road and on the valley floor. (None among the cedars behind the
    // camp: the overlook sees a sheet of mist there edge-on, as a grey line across the trunks.)
    wisps: [
      // (Its top lies less than 3 m under the eyes of a walker on the bridge: the engine then hides the sheet near
      // the walker. Lower, it filled the gorge like a floor beside the bridge.)
      { x: 9, y: 58, radius_m: 15, height_m: 3.5, lift_m: 3.5, strength: 0.55 },
      // (W2c-41: none over the cascade above the upper pool. That sheet laid a pale film on the slope beside the water,
      // and the cascade read as a see-through sheet melting into the slope.)
      { x: 18, y: 30, radius_m: 28, height_m: 5, lift_m: 1, strength: 0.7 },
      { x: 60, y: 60, radius_m: 40, height_m: 7, lift_m: 2, strength: 0.8 },
      { x: 9, y: 45, radius_m: 15, height_m: 3.5, lift_m: 4, strength: 0.5 },
      // (W2c-39: two sheets on the valley side of the cliff road are gone, at (58, 150) and (150, 200). From the overlook
      // the first lay half see-through over the slope beyond the bridge, and the trees standing in it seemed to float on
      // it; the second hung 14 m above the ground. The valley floor keeps its mist from the sheets below.)
      { x: 200, y: 420, radius_m: 120, height_m: 10, lift_m: 4, strength: 0.8 },
      { x: 300, y: 620, radius_m: 160, height_m: 9, lift_m: 3, strength: 0.9 },
      { x: 420, y: 880, radius_m: 160, height_m: 8, lift_m: 2, strength: 0.9 },
      { x: 520, y: 1150, radius_m: 160, height_m: 8, lift_m: 2, strength: 0.9 },
    ],
    flight: { road: 'valley_road', groups: 6, size: [2, 4], speed: 0.9 },
    paddy: { water: true, rows_m: 0.5 },
    // The gorge's brook falls steeply all the way: more sky on its pools, white water on its steps (W2c-33f). No brim:
    // the brook crosses the slope. White halved in W2c-35 (0.8): the fall under the bridge read as a white block.
    water_look: { sky: 0.6, white: 0.4 },
    fields: { density: 2, shrubs: true },
  },
});

export default MAP;
