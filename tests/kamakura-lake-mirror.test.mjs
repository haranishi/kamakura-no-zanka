// The still lake's mirror: the pure rules, the CPU copy of the search against a scene worked out by hand,
// the shader text with the mirror on and off, and what the post pass hands to the renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { THREE, load } from './helpers/tree-modules.mjs';
import { balanced } from './helpers/kamakura-glsl-lint.mjs';
import { MIRROR, MIRROR_SHIFTS, MIRROR_GLSL, mirrorEnabled, mirrorStrength, mirrorWeight, mirrorPlaneTolerance, mirrorDepthStep, mirrorOver, mirrorTrace, mirrorGlsl, mirrorFixEnabled, mirrorSkyKeep, mirrorEdgeEnabled, mirrorEdgeKeep } from '../dist/valley/kamakura-lake-mirror.js';
import { postOptions } from '../dist/valley/kamakura-post.js';
import { lightFinalShader } from '../dist/valley/kamakura-sky-fx.js';
const { createKamakuraPost, POST_SHADERS } = await load('kamakura-post-view.js');

test('lake mirror: on by default, &mirror=0 switches it off, strength follows the calm', () => {
  for (const search of ['', '?world=kamakura', '?mirror=1', '?mirrored=0', undefined, null]) assert.equal(mirrorEnabled(search), true, String(search));
  assert.equal(mirrorEnabled('?mirror=0'), false);
  assert.equal(mirrorEnabled('?fly=1&mirror=0&debug=1'), false);
  assert.equal(mirrorStrength(1), MIRROR.gain);
  assert.equal(mirrorStrength(0.5), MIRROR.gain / 2);
  assert.equal(mirrorStrength(7), MIRROR.gain);
  for (const calm of [0, -1, NaN, undefined, null, '1']) assert.equal(mirrorStrength(calm), 0, String(calm));
});

test('lake mirror: weak looking straight down, strong at a grazing view, nothing when looking level or up', () => {
  const strength = mirrorStrength(1);
  for (const downY of [0, 0.3, 1, -MIRROR.minDown, NaN]) assert.equal(mirrorWeight(downY, strength), 0, String(downY));
  assert(Math.abs(mirrorWeight(-1, strength) - strength * MIRROR.facing) < 1e-12);
  assert(Math.abs(mirrorWeight(-0.5, strength) - strength * (MIRROR.facing + (1 - MIRROR.facing) * 0.5 ** MIRROR.grazePower)) < 1e-12);
  let last = 0;
  for (const downY of [-1, -0.7, -0.4, -0.2, -0.1, -0.03, -0.005]) {
    const w = mirrorWeight(downY, strength);
    assert(w > last && w <= strength, `${downY}: ${w}`);
    last = w;
  }
  assert(last > strength * 0.95, 'a grazing view is nearly a full mirror');
  assert.equal(mirrorWeight(-0.1, 0), 0);
});

const rad = degrees => degrees * Math.PI / 180;
const PIXEL = 2 * Math.tan(rad(29)) / 900; // the angle of one pixel: a 58 degree view drawn 900 rows high
const DEPTH = mirrorDepthStep(-2 * 10000 * 0.15 / (10000 - 0.15)); // the game camera: near 0.15 m, far 10 km

test('lake mirror: the depth step follows the camera that drew the frame', () => {
  for (const [near, far] of [[0.15, 10000], [0.15, 7000], [1.9, 60000]]) {
    const c = new THREE.PerspectiveCamera(58, 16 / 9, near, far);
    c.updateProjectionMatrix();
    // A float depth near 1 moves in steps of 2^-24; at one metre of range that is this many metres along the view.
    const oneStep = 2 ** -24 * (far - near) / (far * near);
    assert(Math.abs(mirrorDepthStep(c.projectionMatrix.elements[14]) / (MIRROR.depthSteps * oneStep) - 1) < 1e-12, `${near} ${far}`);
  }
  // Flying high the game moves the near plane out, the depth resolves more, and the allowance shrinks with it.
  assert(mirrorDepthStep(-2 * 1.9) < mirrorDepthStep(-2 * 0.15) / 12);
  for (const bad of [0, NaN, Infinity, -Infinity, undefined]) assert.equal(mirrorDepthStep(bad), 0, String(bad));
});

test('lake mirror: the water test allows for where in the pixel the depth was taken and how it was rounded; an image past the top of the frame fades out', () => {
  assert.equal(mirrorPlaneTolerance(0), MIRROR.planeM);
  assert.equal(mirrorPlaneTolerance(-50, -3, PIXEL, DEPTH), MIRROR.planeM);
  assert.equal(mirrorPlaneTolerance(800, 6), MIRROR.planeM, 'no allowance is invented when the frame gives none');
  assert(Math.abs(mirrorPlaneTolerance(500, 4, PIXEL) - (MIRROR.planeM + MIRROR.subPixel * PIXEL * 504)) < 1e-12);
  assert(Math.abs(mirrorPlaneTolerance(500, 4, 0, DEPTH) - (MIRROR.planeM + DEPTH * 500 * 4)) < 1e-12);
  assert(Math.abs(mirrorPlaneTolerance(500, 4, PIXEL, DEPTH) - (MIRROR.planeM + MIRROR.subPixel * PIXEL * 504 + DEPTH * 500 * 4)) < 1e-12);
  // Measured in real Chrome with 4x anti-aliasing: the depth kept for a pixel is one sample, 0.375 of a pixel off its centre.
  // Flat water read back along the centre's ray then sits this far from sea level; `pitch` is the camera's, `down` the ray's.
  const off = (eye, pitch, down, share) => { const across = rad(down - pitch); return share * PIXEL * Math.cos(across) ** 2 * eye * (Math.tan(across) + 1 / Math.tan(rad(down))); };
  for (const eye of [1.6, 3.5, 6, 30, 120, 400, 2000]) for (const pitch of [0, 3, 10, 25, 40, 60, 89]) for (const across of [-28, -10, 0, 10, 28]) {
    const down = pitch + across;
    if (down < 0.05) continue;
    const range = eye / Math.sin(rad(down));
    for (const share of [0.375, 0.5]) assert(Math.abs(off(eye, pitch, down, share)) < mirrorPlaneTolerance(range, eye, PIXEL), `eye ${eye} pitch ${pitch} down ${down} share ${share}`);
    // ...and with the depth rounded on top, by as many steps as the allowance names.
    assert(Math.abs(off(eye, pitch, down, 0.5)) + DEPTH * range * eye < mirrorPlaneTolerance(range, eye, PIXEL, DEPTH) + 1e-12);
  }
  // The shore stays out. From eye height, a bank half a metre above the water 100 m away is not water,
  // and of a pier post 20 m away only the lowest few centimetres pass.
  assert(mirrorPlaneTolerance(100, 4, PIXEL, DEPTH) < 0.2);
  assert(mirrorPlaneTolerance(20, 2, PIXEL, DEPTH) < 0.07);
  // The allowance is a share of what one pixel covers there: it never grows past the height of a pixel at that range.
  for (const range of [10, 100, 1000, 5000]) assert(mirrorPlaneTolerance(range, 4, PIXEL, DEPTH) - MIRROR.planeM < PIXEL * range);
  for (const v of [0, 0.5, 1]) assert.equal(mirrorOver(v), 1);
  let last = 1;
  for (let v = 1.02; v < 1 + MIRROR.over; v += 0.03) { const fade = mirrorOver(v); assert(fade < last && fade > 0, String(v)); last = fade; }
  assert.equal(mirrorOver(1 + MIRROR.over), 0);
  assert.equal(mirrorOver(3), 0);
  // Anything but open sky is trusted over a far shorter stretch above the frame.
  assert(MIRROR.overLand > 0 && MIRROR.overLand < MIRROR.over / 3);
  assert.equal(mirrorOver(1, MIRROR.overLand), 1);
  assert(Math.abs(mirrorOver(1 + MIRROR.overLand / 2, MIRROR.overLand) - 0.5) < 1e-9);
  assert.equal(mirrorOver(1 + MIRROR.overLand, MIRROR.overLand), 0);
  assert(mirrorOver(1 + MIRROR.overLand, MIRROR.over) > 0.8);
});

// A scene small enough to solve by hand. The camera stands 30 m above the lake at the origin and looks north (+z)
// with a 36 degree vertical view at 16:9. The far shore is a wall 150 m high, 800 m away. Water lies in front of it.
const EYE_M = 30, SHORE_M = 800, SHORE_HIGH_M = 150, TAN_Y = Math.tan(18 * Math.PI / 180), TAN_X = TAN_Y * 16 / 9;
const project = p => ({ u: 0.5 + p[0] / p[2] / (2 * TAN_X), v: 0.5 + (p[1] - EYE_M) / p[2] / (2 * TAN_Y), w: p[2] });
// `crown` is a tree crown close to the camera: it hides part of the far shore but not the water below it.
const sceneWith = crown => (u, v) => {
  const dx = (2 * u - 1) * TAN_X, dy = (2 * v - 1) * TAN_Y;
  if (crown) {
    const x = dx * crown.z, y = EYE_M + dy * crown.z;
    if (Math.abs(x) <= crown.half && y >= crown.low && y <= crown.high) return [x, y, crown.z];
  }
  if (dy < 0 && EYE_M / -dy < SHORE_M) return [dx * EYE_M / -dy, 0, EYE_M / -dy];
  const y = EYE_M + dy * SHORE_M;
  return y >= 0 && y <= SHORE_HIGH_M ? [dx * SHORE_M, y, SHORE_M] : null;
};
// The ray that leaves a water point after bouncing the camera's line of sight off level water.
const bounce = s => { const n = Math.hypot(s[0], EYE_M, s[2]); return [s[0] / n, EYE_M / n, s[2] / n]; };

test('lake mirror: water shows the far shore at the height where the bounced ray meets it', () => {
  const seen = sceneWith(null);
  for (const [x, z] of [[0, 200], [40, 200], [0, 300], [-60, 300], [0, 500], [40, 700], [0, 790]]) {
    const surface = [x, 0, z], ray = bounce(surface), along = (SHORE_M - z) / ray[2];
    const hit = mirrorTrace(surface, ray, project, seen);
    assert(hit && !hit.sky, `(${x}, ${z})`);
    assert.equal(hit.shift, 0);
    assert.equal(hit.fade, 1);
    const shown = seen(hit.u, hit.v);
    assert.equal(shown[2], SHORE_M);
    assert(Math.abs(shown[0] - (x + ray[0] * along)) < 0.05, `(${x}, ${z}) east ${shown[0]}`);
    assert(Math.abs(shown[1] - ray[1] * along) < 0.05, `(${x}, ${z}) height ${shown[1]}`);
  }
});

test('lake mirror: a ray that clears the shore shows sky; past the top of the frame it fades, then stops', () => {
  const seen = sceneWith(null);
  // 100 m out the bounced ray passes the shore 210 m up, above the 150 m wall and still inside the frame.
  const inFrame = mirrorTrace([0, 0, 100], bounce([0, 0, 100]), project, seen);
  assert(inFrame.sky && inFrame.fade === 1 && inFrame.v < 1 - MIRROR.inset);
  // 60 m out the image lies above the frame: the top row stands in for it, faded.
  const above = mirrorTrace([0, 0, 60], bounce([0, 0, 60]), project, seen);
  assert(above.sky && above.v === 1 - MIRROR.inset && above.fade > 0 && above.fade < 0.3, JSON.stringify(above));
  // 30 m out it lies more than MIRROR.over above the frame: no image at all.
  assert.equal(mirrorTrace([0, 0, 30], bounce([0, 0, 30]), project, seen), null);
  // Nothing in front of the camera to read.
  assert.equal(mirrorTrace([0, 0, 300], bounce([0, 0, 300]), () => ({ u: 0.5, v: 0.5, w: -1 }), seen), null);
});

// Where the bounced ray of a water point points: the first read of the search.
const farEnd = surface => { const ray = bounce(surface); return project(surface.map((c, i) => c + ray[i] * MIRROR.startM)); };
// Where the ray is at the second read: placed at the distance of what the first read showed. The first read says where
// the ray points; this one is the first to say where along it something stands.
const secondRead = (surface, seen) => {
  const ray = bounce(surface), far = farEnd(surface), kept = x => Math.max(MIRROR.inset, Math.min(1 - MIRROR.inset, x));
  const shown = seen(kept(far.u), kept(far.v)), along = shown.reduce((sum, c, i) => sum + (c - surface[i]) * ray[i], 0);
  return project(surface.map((c, i) => c + ray[i] * along));
};
// The same lake with a cliff on the far shore that stands higher than the frame shows: between `west` and `east`
// (metres east of the middle) it fills the top row. Beside it the 150 m shore and the open sky, as before.
const cliffBetween = (west, east) => (u, v) => {
  const dx = (2 * u - 1) * TAN_X, dy = (2 * v - 1) * TAN_Y;
  if (dy < 0 && EYE_M / -dy < SHORE_M) return [dx * EYE_M / -dy, 0, EYE_M / -dy];
  const x = dx * SHORE_M, y = EYE_M + dy * SHORE_M;
  return (x >= west && x <= east) || (y >= 0 && y <= SHORE_HIGH_M) ? [x, y, SHORE_M] : null;
};

test('lake mirror: above the frame the sky is taken to go on, a shore only a little way', () => {
  const cliff = cliffBetween(-300, Infinity);
  // 90 m out the bounced ray meets the cliff 237 m up, inside the frame: a plain image, though the ray points just past the top.
  const inside = mirrorTrace([0, 0, 90], bounce([0, 0, 90]), project, cliff);
  assert(farEnd([0, 0, 90]).v > 1);
  assert(!inside.sky && inside.fade === 1 && inside.v < 1 - MIRROR.inset, JSON.stringify(inside));
  assert(Math.abs(cliff(inside.u, inside.v)[1] - 710 / 3) < 0.5);
  // 70.44 m out it would meet the cliff 311 m up, 0.04 of the frame's height above its top: the top row stands in, half faded.
  const justAbove = mirrorTrace([0, 0, 70.44], bounce([0, 0, 70.44]), project, cliff);
  assert(!justAbove.sky && justAbove.v === 1 - MIRROR.inset, JSON.stringify(justAbove));
  assert(justAbove.fade > 0.35 && justAbove.fade < 0.65, String(justAbove.fade));
  // 60 m out it would be 0.15 above the top: further than a shore is trusted to go on. No image, not a cliff drawn down the water.
  assert.equal(mirrorTrace([0, 0, 60], bounce([0, 0, 60]), project, cliff), null);
  // Open sky is different. Beside the cliff the same ray, pointing 0.27 above the top, keeps the sky of the top row, faded by that.
  const beside = [-30, 0, 60], open = mirrorTrace(beside, bounce(beside), project, cliff);
  assert(open.sky && open.v === 1 - MIRROR.inset && open.shift === 0, JSON.stringify(open));
  assert.equal(open.fade, mirrorOver(farEnd(beside).v));
  assert(open.fade > 0.05 && open.fade < 0.3);
});

test('lake mirror: a shore that leaves the top of the frame is taken to fall away above it, towards the open sky beside it', () => {
  // The cliff starts 50 m east of the middle: on the top row it fills everything right of `edge`.
  const cliff = cliffBetween(50, Infinity), edge = 0.5 + 50 / SHORE_M / (2 * TAN_X), top = 1 - MIRROR.inset;
  // 60 m out and 6 m east the ray points 0.27 of the frame above the cliff's top row, a little inside its edge.
  // Placed at the cliff's distance it is still 0.15 above the top: that height says how far to the side the sky is looked for.
  const surface = [6, 0, 60], far = farEnd(surface), second = secondRead(surface, cliff), reach = (second.v - 1) * MIRROR.taper;
  assert(second.v > 1.1 && second.v < far.v - 0.1, `${second.v} ${far.v}`);
  assert(second.u > edge && second.u - reach < edge && cliff(second.u, top) !== null);
  const cleared = mirrorTrace(surface, bounce(surface), project, cliff);
  assert(cleared.sky && cleared.shift === 0, JSON.stringify(cleared));
  assert.equal(cleared.u, second.u - reach, 'read from the sky beside the cliff');
  assert.equal(cliff(cleared.u, cleared.v), null);
  assert.equal(cleared.fade, mirrorOver(far.v), 'the sky fades by where the ray points, not by where the shore stood');
  // The sky is looked for on the top row itself, where the shore leaves the frame: open sky lower down beside it says nothing.
  // Here a ledge fills the whole top of the frame above the same cliff.
  const ledge = (u, v) => v > 0.95 ? cliffBetween(-Infinity, Infinity)(u, v) : cliff(u, v);
  assert(ledge(second.u - reach, top) !== null && ledge(second.u - reach, top - 0.1) === null);
  assert.equal(mirrorTrace(surface, bounce(surface), project, ledge), null);
  // The same from the other side.
  const west = cliffBetween(-Infinity, -50), mirrored = [-6, 0, 60], secondWest = secondRead(mirrored, west);
  const clearedWest = mirrorTrace(mirrored, bounce(mirrored), project, west);
  assert(clearedWest.sky, JSON.stringify(clearedWest));
  assert.equal(clearedWest.u, secondWest.u + (secondWest.v - 1) * MIRROR.taper);
  assert.equal(west(clearedWest.u, clearedWest.v), null);
  // Where the ray points is not where it meets the shore. 90 m out and 5.8 m east it points just past the top, a little inside
  // the cliff's edge, with open sky on the top row within the taper of that height. But it meets the cliff 237 m up, inside the
  // frame, and that is the image. (Asked at the first read, the sky beside a cliff took the cliff's image all along its edge.)
  const meets = [5.8, 0, 90], farMeets = farEnd(meets);
  assert(farMeets.v > 1 && cliff(farMeets.u, top) !== null && cliff(farMeets.u - (farMeets.v - 1) * MIRROR.taper, top) === null);
  assert(secondRead(meets, cliff).v < top);
  const met = mirrorTrace(meets, bounce(meets), project, cliff);
  assert(met && !met.sky && met.fade === 1 && met.shift === 0 && met.v < top, JSON.stringify(met));
  assert(Math.abs(cliff(met.u, met.v)[1] - 710 / 3) < 0.5, 'the cliff at the height where the ray meets it');
  // Further inside than the height read past allows, the cliff is still a cliff: and that far above the frame it gives no image.
  assert.equal(mirrorTrace([30, 0, 60], bounce([30, 0, 60]), project, cliff), null);
  // The sky is looked for only inside the frame. Here the cliff ends east of the read and the frame ends before the look-up does.
  const narrow = cliffBetween(50, 375), off = [27.7, 0, 60], secondOff = secondRead(off, narrow), reachOff = (secondOff.v - 1) * MIRROR.taper;
  assert(narrow(secondOff.u, top) !== null && narrow(top, top) === null);
  assert(secondOff.u + reachOff > 1 && narrow(secondOff.u - reachOff, top) !== null);
  assert.equal(mirrorTrace(off, bounce(off), project, narrow), null);
  // And the same on the other side of the frame.
  const narrowWest = cliffBetween(-375, -50), offWest = [-27.7, 0, 60], secondOffWest = secondRead(offWest, narrowWest), reachOffWest = (secondOffWest.v - 1) * MIRROR.taper;
  assert(narrowWest(secondOffWest.u, top) !== null && narrowWest(MIRROR.inset, top) === null);
  assert(secondOffWest.u - reachOffWest < 0 && narrowWest(secondOffWest.u + reachOffWest, top) !== null);
  assert.equal(mirrorTrace(offWest, bounce(offWest), project, narrowWest), null);
  // A ray whose column lies past the side of the frame (a sideways try near the edge, a ripple) reads the edge column in its place.
  // The look-up still starts from where the ray points: here that keeps it outside the frame, so the cliff at the edge stays a cliff
  // though the sky begins just inside it. (Started from the edge column, every ray past the side would turn to sky on the same row.)
  const edgeCliff = cliffBetween(452.8, Infinity), beyond = [43.54, 0, 72.47], secondBeyond = secondRead(beyond, edgeCliff), reachBeyond = (secondBeyond.v - 1) * MIRROR.taper;
  assert(secondBeyond.v > 1 && secondBeyond.v < 1 + MIRROR.overLand / 2 && secondBeyond.u - reachBeyond > 1);
  assert(edgeCliff(top, top) !== null && edgeCliff(top - reachBeyond, top) === null);
  const stays = mirrorTrace(beyond, bounce(beyond), project, edgeCliff);
  assert(stays && !stays.sky && stays.u === top && stays.shift === 0 && stays.fade > 0.5, JSON.stringify(stays));
});

test('lake mirror: open sky met by a later read is still kept by where the ray points', () => {
  // 60 m out the ray points 0.27 of the frame above its top. The top row shows something 100 m along the ray;
  // at that distance the ray itself is in the open, inside the frame.
  const surface = [0, 0, 60], ray = bounce(surface), far = farEnd(surface);
  const seen = (u, v) => v > 0.99 ? [0, ray[1] * 100, 60 + ray[2] * 100] : null;
  const hit = mirrorTrace(surface, ray, project, seen);
  assert(hit.sky && hit.v > 0.6 && hit.v < 0.7, JSON.stringify(hit));
  assert.equal(hit.fade, mirrorOver(far.v));
  assert(hit.fade < 0.3);
});

test('lake mirror: a ray that points far above the frame still finds what it meets on screen', () => {
  // A wall 100 m from the camera, as high as the frame shows. 50 m out the ray points 0.42 of the frame above its top,
  // yet it meets the wall 30 m up, in the middle of the frame.
  const wall = (u, v) => {
    const dx = (2 * u - 1) * TAN_X, dy = (2 * v - 1) * TAN_Y;
    return dy < 0 && EYE_M / -dy < 100 ? [dx * EYE_M / -dy, 0, EYE_M / -dy] : [dx * 100, EYE_M + dy * 100, 100];
  };
  const surface = [0, 0, 50];
  assert(farEnd(surface).v - 1 > MIRROR.over);
  const hit = mirrorTrace(surface, bounce(surface), project, wall);
  assert(hit && !hit.sky && hit.fade === 1 && hit.shift === 0, JSON.stringify(hit));
  assert(Math.abs(wall(hit.u, hit.v)[1] - 30) < 1, 'the wall at the height where the ray meets it');
  // The same when the wall ends beside the ray and open sky fills the rest of the top row: here the wall starts 15 m east
  // of the middle. The sky beside it is within the taper of the height the ray points to, and says nothing about a wall
  // the ray meets in the middle of the frame. Along the whole of the wall's image, no water point loses it.
  const halfWall = (u, v) => { const p = wall(u, v); return p[2] < 100 || p[0] >= 15 ? p : null; };
  const beside = [12, 0, 50], farBeside = farEnd(beside), top = 1 - MIRROR.inset;
  assert(farBeside.v - 1 > MIRROR.over && halfWall(farBeside.u, top) !== null && halfWall(farBeside.u - (farBeside.v - 1) * MIRROR.taper, top) === null);
  const found = mirrorTrace(beside, bounce(beside), project, halfWall);
  assert(found && !found.sky && found.fade === 1 && found.shift === 0, JSON.stringify(found));
  assert(Math.abs(halfWall(found.u, found.v)[1] - 30) < 1);
  let images = 0;
  for (let x = 7.6; x <= 28.8; x += 0.2) { // the bounced ray of a point 50 m out meets the wall at twice its own distance east: from 15 m to the frame's edge
    const point = [x, 0, 50], image = mirrorTrace(point, bounce(point), project, halfWall);
    assert(image && !image.sky && image.fade === 1, `${x.toFixed(1)}: ${JSON.stringify(image)}`);
    images++;
  }
  assert(images > 100);
});

test('lake mirror: when something near hides the far shore, the image is read just beside it, nearest try first', () => {
  const surface = [0, 0, 300], ray = bounce(surface);
  const crown = half => ({ z: 40, half, low: 28, high: 45 });
  assert.deepEqual(MIRROR_SHIFTS, [0, MIRROR.shiftNear, -MIRROR.shiftNear, MIRROR.shiftFar, -MIRROR.shiftFar]);
  // The read for this water point passes 31 m up at the crown: a 0.6 m wide crown is cleared by the first sideways try.
  const narrow = mirrorTrace(surface, ray, project, sceneWith(crown(0.3)));
  assert.equal(narrow.shift, MIRROR.shiftNear);
  assert.equal(sceneWith(crown(0.3))(narrow.u, narrow.v)[2], SHORE_M);
  // A 2 m wide crown needs the wider try.
  const wide = mirrorTrace(surface, ray, project, sceneWith(crown(1)));
  assert.equal(wide.shift, MIRROR.shiftFar);
  assert(Math.abs(sceneWith(crown(1))(wide.u, wide.v)[1] - 50) < 0.05, 'still the shore at the mirrored height');
  // A 6 m wide crown covers every try: no image, rather than the crown painted on the water.
  assert.equal(mirrorTrace(surface, ray, project, sceneWith(crown(3))), null);
  // A read that lands within MIRROR.minHitM of the water point along the ray is the foreground itself, never an image.
  const near = along => () => [surface[0] + ray[0] * along, surface[1] + ray[1] * along, surface[2] + ray[2] * along];
  assert.equal(mirrorTrace(surface, ray, project, near(MIRROR.minHitM - 0.5)), null);
  assert.equal(mirrorTrace(surface, ray, project, near(-4)), null);
  assert.equal(mirrorTrace(surface, ray, project, near(MIRROR.minHitM + 0.5)).sky, false);
});

test('lake mirror: a search that has not settled gives no image', () => {
  // A stand-in for a broken-up view (reeds, branches): whatever distance is tried, the read answers with a share of it.
  const surface = [0, 0, 300], ray = bounce(surface);
  const answering = share => {
    let asked = 0;
    return [p => { asked = (p[2] - surface[2]) / ray[2]; return { u: 0.5, v: 0.5, w: 1 }; },
      () => { const along = Math.min(asked * share, 20000); return [surface[0] + ray[0] * along, surface[1] + ray[1] * along, surface[2] + ray[2] * along]; }];
  };
  assert.equal(mirrorTrace(surface, ray, ...answering(0.5)), null, 'each try halves the distance: the last two differ by half');
  assert.equal(mirrorTrace(surface, ray, ...answering(0.9)).sky, false, 'within a quarter of the distance counts as settled');
  assert.equal(mirrorTrace(surface, ray, ...answering(1)).sky, false);
  // The sideways tries look for the far image beside something near. Every one is spent on a view that never settles...
  // Counted: the points asked for, and the reads of the frame (in the shader each is a read of the depth, the cost of the search).
  const counted = height => {
    const [ask, read] = answering(0.5); let asks = 0, reads = 0;
    return [p => { asks++; return { ...ask(p), v: height }; }, (u, v) => { reads++; return read(u, v); }, () => [asks, reads]];
  };
  const inFrame = counted(0.5);
  assert.equal(mirrorTrace(surface, ray, inFrame[0], inFrame[1]), null);
  assert.deepEqual(inFrame[2](), [MIRROR_SHIFTS.length * (MIRROR.steps + 1), MIRROR_SHIFTS.length * (MIRROR.steps + 1)], 'one read a step inside the frame');
  // ...but none when the ray points too far above the frame for a far image to be there. Above the frame every read
  // after the first also looks along the top row, to either side: three reads.
  const above = counted(1 + MIRROR.over);
  assert.equal(mirrorTrace(surface, ray, above[0], above[1]), null);
  assert.deepEqual(above[2](), [MIRROR.steps + 1, 1 + 3 * MIRROR.steps]);
  // The most one water pixel can cost: a view that never settles, read a little above the frame, where every sideways try is still made.
  const worst = counted(1 + MIRROR.over / 2);
  assert.equal(mirrorTrace(surface, ray, worst[0], worst[1]), null);
  assert.deepEqual(worst[2](), [MIRROR_SHIFTS.length * (MIRROR.steps + 1), MIRROR_SHIFTS.length * (1 + 3 * MIRROR.steps)]);
  assert.equal(worst[2]()[1], 50);
});

test('lake mirror: the shader carries the same numbers as the CPU copy', () => {
  balanced(MIRROR_GLSL);
  const f = (n, digits = 4) => n.toFixed(digits);
  const numbers = {
    minDown: `dir.y >= -${f(MIRROR.minDown)}`, plane: `abs(seen.y) > ${f(MIRROR.planeM)} + ${f(MIRROR.subPixel)} * mirrorPixel * (range + eye.y) + mirrorDepth * range * eye.y)`,
    uniforms: 'uniform float mirrorStrength, mirrorTime, mirrorPixel, mirrorDepth;',
    minUp: `max(ray.y, ${f(MIRROR.minUp)})`, weight: `mirrorStrength * (${f(MIRROR.facing)} + ${f(1 - MIRROR.facing)} * pow(max(1.0 + dir.y, 0.0), ${f(MIRROR.grazePower, 2)}))`,
    start: `float along = ${f(MIRROR.startM, 1)};`, steps: `for (int i = 0; i <= ${MIRROR.steps}; i++)`, lastStep: `if (i == ${MIRROR.steps}) { found =`,
    tries: `attempt < ${MIRROR_SHIFTS.length}`, near: `attempt == 1 ? ${f(MIRROR.shiftNear)}`, far: `attempt == 3 ? ${f(MIRROR.shiftFar)}`,
    landFade: `fade = 1.0 - smoothstep(0.0, ${f(MIRROR.overLand)}, past);`, farFade: `if (i == 0) farFade = 1.0 - smoothstep(0.0, ${f(MIRROR.over)}, past);`,
    skyKeepsFar: 'if (open) { found = true; sawSky = true; fade = farFade; break; }', inset: `vec2(${f(MIRROR.inset)}), vec2(${f(1 - MIRROR.inset)})`,
    taper: `float spread = past * ${f(MIRROR.taper)}, side = across - spread;`, otherSide: 'side = across + spread;', onlyAboveAfterTheFirstRead: 'if (!open && past > 0.0 && i > 0) {',
    across: 'float past = max(hit.y - 1.0, 0.0), across = hit.x;',
    minHit: `next < ${f(MIRROR.minHitM)}`, agree: `along * ${f(MIRROR.agree)} + ${f(MIRROR.agreeM, 1)}`,
    ripple: `${f(MIRROR.ripple * 2)} * (1.0 - smoothstep(${f(MIRROR.rippleKillM)}, ${f(MIRROR.rippleGoneM)}, footprint))`,
  };
  for (const [name, text] of Object.entries(numbers)) assert(MIRROR_GLSL.includes(text), `${name}: ${text}`);
  // The sky beside a shore is looked for inside the frame only, on either side; a far end above the frame ends nothing.
  assert.equal(MIRROR_GLSL.split(`side > ${f(MIRROR.inset)} && side < ${f(1 - MIRROR.inset)} && kzSky(texture2D(depthTex, vec2(side, hit.y)).x)`).length - 1, 2);
  assert(!MIRROR_GLSL.includes('past >='));
  // ...and it starts from the column the ray points at, taken before that is kept inside the frame: past the side of the
  // frame every ray shares the edge column, and a look-up from there would turn a whole row of the water at once.
  assert(MIRROR_GLSL.indexOf('across = hit.x;') < MIRROR_GLSL.indexOf('hit = clamp(hit,') && MIRROR_GLSL.split('hit = clamp(hit,').length === 2);
  // W2c-40's return (&mirrorfix=0&mirroredge=0); W2c-41's and W2c-42's are checked in their own tests below.
  assert.match(mirrorGlsl(false, false), /if \(found\) return vec4\(hit, weight \* fade, sawSky \? 1\.0 : 0\.0\);\n    if \(farFade <= 0\.0\) break;/);
  // The weight's power never sees a negative base: looking straight down, rounding can leave dir.y a hair below -1.
  assert(!MIRROR_GLSL.includes('pow(1.0 + dir.y'));
  // A built-in is only ever called. A local of the same name hides it (a loop counter called `step` did): legal, yet a
  // stricter compiler may refuse it, and nobody can compile this shader in CI.
  assert.doesNotMatch(MIRROR_GLSL.replace(/\/\/.*$/gm, ''), /\b(?:step|mix|clamp|fract|floor|dot|length|reflect|normalize|pow|abs|max|min|smoothstep|sign|mod|cross|distance|sin|cos|exp|sqrt|texture2D)\b(?!\s*\()/);
  // Only the sea plane mirrors, and only seen from above it.
  assert.match(MIRROR_GLSL, /if \(eye\.y <= 0\.0 \|\| range <= 0\.0\) return vec4\(0\.0\);/);
});

test('W2c-41 (&mirroredge=0): open sky read high in the frame fades out of the image; &mirrorfix=0 gives the W2c-40 text', () => {
  assert.equal(mirrorFixEnabled(''), true);
  assert.equal(mirrorFixEnabled('?mirrorfix=0'), false);
  assert.equal(mirrorFixEnabled('?a=1&mirrorfix=0'), false);
  assert.equal(mirrorFixEnabled('?mirrorfix=1'), true);
  assert.equal(mirrorFixEnabled('?mirror=0'), true);
  // Without a page address (Node) the chunk is the fixed one.
  assert.equal(MIRROR_GLSL, mirrorGlsl(true));
  const f = (n, digits = 4) => n.toFixed(digits), fixed = mirrorGlsl(true, false), old = mirrorGlsl(false, false);
  const line = `if (found) return vec4(hit, weight * fade * (sawSky ? 1.0 - smoothstep(${f(MIRROR.skyTop[0])}, ${f(MIRROR.skyTop[1])}, hit.y) : 1.0), sawSky ? 1.0 : 0.0);`;
  assert.equal(fixed.split(line).length, 2);
  balanced(fixed); balanced(old);
  // The two texts differ in that one line only.
  const a = fixed.split('\n'), b = old.split('\n');
  assert.equal(a.length, b.length);
  assert.deepEqual(a.filter(l => !b.includes(l)).map(l => l.trim()), [line]);
  assert.deepEqual(b.filter(l => !a.includes(l)).map(l => l.trim()), ['if (found) return vec4(hit, weight * fade, sawSky ? 1.0 : 0.0);']);
  // CPU copy: all of the sky is kept up to skyTop[0] of the frame's height, none from skyTop[1] (and past the top, where
  // the read is held on the top row); a shore's share is never multiplied by it.
  assert.equal(mirrorSkyKeep(0.5), 1);
  assert.equal(mirrorSkyKeep(MIRROR.skyTop[0]), 1);
  assert.equal(mirrorSkyKeep(MIRROR.skyTop[1]), 0);
  assert.equal(mirrorSkyKeep(1 - MIRROR.inset), 0);
  for (let v = 0; v < 1; v += 0.01) assert(mirrorSkyKeep(v + 0.01) <= mirrorSkyKeep(v));
  assert(MIRROR.skyTop[0] < MIRROR.skyTop[1] && MIRROR.skyTop[1] < 1);
  assert(!/sawSky \? 1\.0 - smoothstep[^:]*: 1\.0\)/.test(old));
});

test('W2c-42: a shore\'s image runs out over the rows before its far end clears the skyline; &mirroredge=0 gives the W2c-41 text', () => {
  assert.equal(mirrorEdgeEnabled(''), true);
  assert.equal(mirrorEdgeEnabled('?mirroredge=0'), false);
  assert.equal(mirrorEdgeEnabled('?a=1&mirroredge=0'), false);
  assert.equal(mirrorEdgeEnabled('?mirroredge=1'), true);
  assert.equal(mirrorEdgeEnabled('?mirror=0&mirrorfix=0'), true);
  // Without a page address (Node) the chunk is the new one, and the flag defaults to it.
  assert.equal(MIRROR_GLSL, mirrorGlsl(true, true));
  assert.equal(mirrorGlsl(true), mirrorGlsl(true, true));
  const f = (n, digits = 4) => n.toFixed(digits), edge = mirrorGlsl(true, true), w41 = mirrorGlsl(true, false);
  for (const text of [edge, w41, mirrorGlsl(false, true), mirrorGlsl(false, false)]) balanced(text);
  const sky = `1.0 - smoothstep(${f(MIRROR.skyTop[0])}, ${f(MIRROR.skyTop[1])}, hit.y)`, n = MIRROR.edgePx;
  // The new text is W2c-41's with the helper, the far end kept from the first read, and the shore's share multiplied by it.
  const a = edge.split('\n'), b = w41.split('\n');
  assert.deepEqual(a.filter(l => !b.includes(l)).map(l => l.trim()), [
    'float kzMirrorEdge(vec2 first) {',
    'float row = mirrorPixel / (2.0 * inverseProjection[1][1]);',
    `for (int k = 1; k <= ${n}; k++) {`,
    `if (kzSky(texture2D(depthTex, vec2(first.x, min(first.y + float(k) * row, ${f(1 - MIRROR.inset)}))).x)) return smoothstep(0.0, ${f(n, 1)}, float(k) - 0.5);`,
    'return 1.0;',
    'vec2 first = vec2(0.0);',
    'if (i == 0) first = hit;',
    `if (found) return vec4(hit, weight * fade * (sawSky ? ${sky} : kzMirrorEdge(first)), sawSky ? 1.0 : 0.0);`,
  ]);
  assert.deepEqual(b.filter(l => !a.includes(l)).map(l => l.trim()), [`if (found) return vec4(hit, weight * fade * (sawSky ? ${sky} : 1.0), sawSky ? 1.0 : 0.0);`]);
  // The far end is the read of the first step, taken once it is kept inside the frame and before the depth there is read.
  const at = s => { const i = edge.indexOf(s); assert(i >= 0, s); return i; };
  assert(at('hit = clamp(hit,') < at('if (i == 0) first = hit;') && at('if (i == 0) first = hit;') < at('float depthThere = texture2D(depthTex, hit).x;'));
  assert(at('float kzMirrorEdge(vec2 first)') < at('vec4 kzMirror(vec3 seen, vec3 eye)'));
  // With &mirrorfix=0 the sky is kept whole and the shore still runs out.
  assert(mirrorGlsl(false, true).includes('if (found) return vec4(hit, weight * fade * (sawSky ? 1.0 : kzMirrorEdge(first)), sawSky ? 1.0 : 0.0);'));
  // One row of the frame in screen units, from the uniforms the pass already has: 1 / the height of the target.
  const c = new THREE.PerspectiveCamera(44, 16 / 9, 1, 10000), h = 765;
  const pixel = 2 / (Math.abs(c.projectionMatrix.elements[5]) * h);
  assert(Math.abs(pixel / (2 * c.projectionMatrixInverse.elements[5]) - 1 / h) < 1e-12);
  // CPU copy: nothing of the shore is kept with open sky one row above the far end, nearly all of it edgePx rows below,
  // all of it farther; it never falls as the sky gets farther, and it is the shader's curve.
  const sm = (lo, hi, x) => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
  assert(mirrorEdgeKeep(1) < 0.05 && mirrorEdgeKeep(n) > 0.95);
  assert.equal(mirrorEdgeKeep(n + 1), 1);
  assert.equal(mirrorEdgeKeep(Infinity), 1);
  for (let k = 1; k <= n; k++) {
    assert(mirrorEdgeKeep(k + 1) >= mirrorEdgeKeep(k));
    assert(Math.abs(mirrorEdgeKeep(k) - sm(0, n, k - 0.5)) < 1e-12);
  }
});

const cloudAndMist = () => postOptions('?shafts=0');
const nothing = () => postOptions('?shafts=0&cloud=0&mist=0&cloudhigh=0');

test('lake mirror: without the option the final shader is the same text; with it the image goes in before shade, cloud and mist', () => {
  for (const options of [cloudAndMist, nothing, () => postOptions('')]) {
    const off = lightFinalShader(POST_SHADERS.final, options());
    assert.equal(lightFinalShader(POST_SHADERS.final, { ...options(), mirror: false }), off);
    assert.doesNotMatch(off, /mirror/i);
  }
  assert.equal(lightFinalShader(POST_SHADERS.final, nothing()), POST_SHADERS.final);

  const on = lightFinalShader(POST_SHADERS.final, { ...cloudAndMist(), mirror: true });
  balanced(on);
  assert.equal(on.split(MIRROR_GLSL).length, 2, 'the chunk is declared once');
  const image = on.indexOf('kzMirror(kzWorldPosition(pointView),cameraWorld[3].xyz)');
  assert(image > 0);
  for (const later of ['float cloudAmount=', 'float mistAmount=', 'if(bloomStrength>0.)']) assert(on.indexOf(later) > image, later);
  // The image of the far shore takes the mist the shore itself shows, less what the water in front already gets.
  assert.match(on, /mirrorMist=max\(0\.,\(kzMistAmount\(mirrorPoint\)-mirrorOwn\)\/max\(1\.-mirrorOwn,\.0001\)\)/);
  assert(on.includes(`mirrorColor*vec3(${MIRROR.tint.map(v => v.toFixed(2)).join(',')})`));

  // Alone, the mirror still brings the depth helpers it needs and no mist code.
  const alone = lightFinalShader(POST_SHADERS.final, { ...nothing(), mirror: true });
  balanced(alone);
  assert(alone.includes('bool kzSky(float depthValue)') && alone.includes(MIRROR_GLSL));
  assert.doesNotMatch(alone, /kzMistAmount|mirrorMist/);

  // &postdebug=mirror paints the share of each pixel that became the image; black where there is no mirror.
  assert(lightFinalShader(POST_SHADERS.final, { ...cloudAndMist(), mirror: true, postdebug: 'mirror' }).includes('gl_FragColor=vec4(vec3(mirrorHit.z),1.); return;'));
  assert(lightFinalShader(POST_SHADERS.final, { ...cloudAndMist(), postdebug: 'mirror' }).includes('gl_FragColor=vec4(0.,0.,0.,1.); return;'));
});

// The same renderer stand-in as the mist tests: it records the material of every draw and the targets in use.
function stub() {
  let target = null, w = 1280, h = 720;
  const draws = [];
  return { toneMapping: THREE.NoToneMapping, toneMappingExposure: 1, autoClear: false, draws, getRenderTarget: () => target,
    getDrawingBufferSize: v => v.set(w, h), setRenderTarget(t) { target = t; }, render(scene) { draws.push({ material: scene.children[0]?.material }); } };
}
const land = { bounds: { minX: -512, maxX: 512, minZ: -512, maxZ: 512 }, heightAt: () => 5 };
const lake = calm => ({ ...land, meta: { sea: { calm } } });
const camera = () => { const c = new THREE.PerspectiveCamera(36, 16 / 9, 1, 10000); c.position.set(20, 30, 400); c.lookAt(0, 0, 0); c.updateMatrixWorld(); return c; };
const quiet = '?debug=1&shafts=0&cloud=0&mist=0&cloudhigh=0';
const finalOf = renderer => renderer.draws.at(-1).material;

test('lake mirror: a calm lake hands the view, strength, pixel size, depth step and time to the final pass, with no added draw', () => {
  let stamp = 0;
  const r = stub(), p = createKamakuraPost({ renderer: r, terrain: lake(1), search: quiet, now: () => stamp });
  const c = camera(), world = new THREE.Scene();
  p.render(world, c);
  const draws = r.draws.length, u = finalOf(r).uniforms;
  assert(finalOf(r).fragmentShader.includes(MIRROR_GLSL));
  assert(p.targets[0].depthTexture, 'the mirror alone asks for depth');
  assert.equal(u.mirrorStrength.value, MIRROR.gain);
  const expected = new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
  assert.deepEqual(u.mirrorViewProjection.value.elements, expected.elements);
  assert.equal(u.mirrorPixel.value, 2 / (Math.abs(c.projectionMatrix.elements[5]) * 720));
  assert.equal(u.mirrorDepth.value, mirrorDepthStep(c.projectionMatrix.elements[14]));
  assert(u.mirrorDepth.value > 0);
  assert.equal(u.mirrorTime.value, 0);
  assert.deepEqual(globalThis.__kzLight().mirror, { active: true, strength: MIRROR.gain });

  // Later frames: the clock moves the ripple, the view follows the camera, and nothing is allocated again.
  const kept = [u.mirrorViewProjection, u.mirrorViewProjection.value, u.mirrorStrength, u.mirrorTime, u.mirrorPixel, u.mirrorDepth];
  c.position.set(-80, 12, 300); c.lookAt(0, 0, -200); c.updateMatrixWorld();
  for (let i = 0; i < 60; i++) { stamp += 16; r.draws.length = 0; p.render(world, c); assert.equal(r.draws.length, draws); }
  const now = finalOf(r).uniforms;
  assert.deepEqual([now.mirrorViewProjection, now.mirrorViewProjection.value, now.mirrorStrength, now.mirrorTime, now.mirrorPixel, now.mirrorDepth], kept);
  assert(now.mirrorTime.value > 0 && now.mirrorTime.value === globalThis.__kzLight().cloud.time);
  assert.deepEqual(now.mirrorViewProjection.value.elements, new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements);
  // A camera that moves its near plane (the flying view does, with height) is followed on the next frame.
  const before = now.mirrorDepth.value;
  c.near = 4; c.updateProjectionMatrix(); r.draws.length = 0; p.render(world, c);
  assert.equal(now.mirrorDepth.value, mirrorDepthStep(c.projectionMatrix.elements[14]));
  assert(now.mirrorDepth.value < before / 3);

  // The same frame without the mirror takes the same number of draws: it is not a pass of its own.
  const r0 = stub(), p0 = createKamakuraPost({ renderer: r0, terrain: lake(1), search: quiet + '&mirror=0', now: () => 0 });
  p0.render(world, c);
  assert.equal(r0.draws.length, draws);
  p0.dispose(); p.dispose();
  assert.equal(globalThis.__kzLight, undefined);
});

test('lake mirror: half the calm is half the mirror; &seacalm= overrides the map; &postdebug=mirror shows the share', () => {
  const run = (terrain, search) => { const r = stub(), p = createKamakuraPost({ renderer: r, terrain, search, now: () => 0 }); p.render(new THREE.Scene(), camera()); const m = finalOf(r); p.dispose(); return m; };
  assert.equal(run(lake(0.5), quiet).uniforms.mirrorStrength.value, MIRROR.gain / 2);
  assert.equal(run(land, quiet + '&seacalm=1').uniforms.mirrorStrength.value, MIRROR.gain);
  assert(run(lake(1), quiet + '&postdebug=mirror').fragmentShader.includes('gl_FragColor=vec4(vec3(mirrorHit.z),1.); return;'));
});

test('lake mirror: maps without still water, &mirror=0 and &seacalm=0 keep the shader and uniforms they had', () => {
  const run = (terrain, search) => {
    const r = stub(), p = createKamakuraPost({ renderer: r, terrain, search, now: () => 0 });
    p.render(new THREE.Scene(), camera());
    const out = { material: finalOf(r), depth: !!p.targets?.[0].depthTexture, light: globalThis.__kzLight() };
    p.dispose();
    return out;
  };
  for (const search of [quiet, '?debug=1&shafts=0', '?debug=1']) {
    const plain = run(land, search);
    assert.doesNotMatch(plain.material.fragmentShader, /mirror/i, search);
    for (const [name, other] of [['mirror=0', run(lake(1), search + '&mirror=0')], ['seacalm=0', run(lake(1), search + '&seacalm=0')],
      ['calm 0', run(lake(0), search)], ['no sea', run({ ...land, meta: {} }, search)], ['postdebug', run(land, search + '&postdebug=mirror')]]) {
      assert.equal(other.material.fragmentShader, plain.material.fragmentShader, `${search} ${name}`);
      assert.deepEqual(Object.keys(other.material.uniforms), Object.keys(plain.material.uniforms), `${search} ${name}`);
      assert.equal(other.depth, plain.depth, `${search} ${name}`);
      assert(!Object.hasOwn(other.light, 'mirror'), `${search} ${name}`);
    }
  }
  assert.equal(run(land, quiet).depth, false, 'with every depth effect off, a map without a mirror still has no depth texture');
});

test('lake mirror: the light quality and a stepped-down frame budget drop the mirror with the rest of the post pass', () => {
  const light = stub(), pl = createKamakuraPost({ renderer: light, terrain: lake(1), search: quiet, quality: 'light', now: () => 0 });
  for (let i = 0; i < 3; i++) pl.render(new THREE.Scene(), camera());
  assert(light.draws.every(d => !d.material?.uniforms?.mirrorStrength));
  assert.deepEqual(globalThis.__kzLight().mirror, { active: false, strength: 0 });
  pl.dispose();

  const r = stub(), p = createKamakuraPost({ renderer: r, terrain: lake(1), search: quiet, now: () => 0 });
  p.render(new THREE.Scene(), camera());
  assert.equal(globalThis.__kzLight().mirror.active, true);
  p.setAdapt(2); r.draws.length = 0;
  p.render(new THREE.Scene(), camera());
  assert(r.draws.every(d => !d.material?.uniforms?.mirrorStrength));
  assert.deepEqual(globalThis.__kzLight().mirror, { active: false, strength: 0 });
  p.dispose();
});
