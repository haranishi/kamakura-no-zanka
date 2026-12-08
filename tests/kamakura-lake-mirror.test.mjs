// The still lake's mirror: the pure rules, the CPU copy of the search against a scene worked out by hand,
// the shader text with the mirror on and off, and what the post pass hands to the renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { THREE, load } from './helpers/tree-modules.mjs';
import { balanced } from './helpers/kamakura-glsl-lint.mjs';
import { MIRROR, MIRROR_SHIFTS, MIRROR_GLSL, mirrorEnabled, mirrorStrength, mirrorWeight, mirrorPlaneTolerance, mirrorOver, mirrorTrace } from '../dist/valley/kamakura-lake-mirror.js';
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

test('lake mirror: the water test widens with range; an image past the top of the frame fades out', () => {
  assert.equal(mirrorPlaneTolerance(0), MIRROR.planeM);
  assert.equal(mirrorPlaneTolerance(-50), MIRROR.planeM);
  assert(Math.abs(mirrorPlaneTolerance(20000) - (MIRROR.planeM + 20000 * MIRROR.planeGrow)) < 1e-12);
  for (const v of [0, 0.5, 1]) assert.equal(mirrorOver(v), 1);
  let last = 1;
  for (let v = 1.02; v < 1 + MIRROR.over; v += 0.03) { const fade = mirrorOver(v); assert(fade < last && fade > 0, String(v)); last = fade; }
  assert.equal(mirrorOver(1 + MIRROR.over), 0);
  assert.equal(mirrorOver(3), 0);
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
});

test('lake mirror: the shader carries the same numbers as the CPU copy', () => {
  balanced(MIRROR_GLSL);
  const f = (n, digits = 4) => n.toFixed(digits);
  const numbers = {
    minDown: `dir.y >= -${f(MIRROR.minDown)}`, plane: `abs(seen.y) > ${f(MIRROR.planeM)} + ${f(MIRROR.planeGrow, 6)} * range`,
    minUp: `max(ray.y, ${f(MIRROR.minUp)})`, weight: `mirrorStrength * (${f(MIRROR.facing)} + ${f(1 - MIRROR.facing)} * pow(1.0 + dir.y, ${f(MIRROR.grazePower, 2)}))`,
    start: `float along = ${f(MIRROR.startM, 1)};`, steps: `step <= ${MIRROR.steps}`, lastStep: `step == ${MIRROR.steps}`,
    tries: `attempt < ${MIRROR_SHIFTS.length}`, near: `attempt == 1 ? ${f(MIRROR.shiftNear)}`, far: `attempt == 3 ? ${f(MIRROR.shiftFar)}`,
    over: `past >= ${f(MIRROR.over)}`, fade: `smoothstep(0.0, ${f(MIRROR.over)}, past)`, inset: `vec2(${f(MIRROR.inset)}), vec2(${f(1 - MIRROR.inset)})`,
    minHit: `next < ${f(MIRROR.minHitM)}`, agree: `along * ${f(MIRROR.agree)} + ${f(MIRROR.agreeM, 1)}`,
    ripple: `${f(MIRROR.ripple * 2)} * (1.0 - smoothstep(${f(MIRROR.rippleKillM)}, ${f(MIRROR.rippleGoneM)}, footprint))`,
  };
  for (const [name, text] of Object.entries(numbers)) assert(MIRROR_GLSL.includes(text), `${name}: ${text}`);
  // Only the sea plane mirrors, and only seen from above it.
  assert.match(MIRROR_GLSL, /if \(eye\.y <= 0\.0 \|\| range <= 0\.0\) return vec4\(0\.0\);/);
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

test('lake mirror: a calm lake hands the view, strength, pixel size and time to the final pass, with no added draw', () => {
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
  assert.equal(u.mirrorTime.value, 0);
  assert.deepEqual(globalThis.__kzLight().mirror, { active: true, strength: MIRROR.gain });

  // Later frames: the clock moves the ripple, the view follows the camera, and nothing is allocated again.
  const kept = [u.mirrorViewProjection, u.mirrorViewProjection.value, u.mirrorStrength, u.mirrorTime, u.mirrorPixel];
  c.position.set(-80, 12, 300); c.lookAt(0, 0, -200); c.updateMatrixWorld();
  for (let i = 0; i < 60; i++) { stamp += 16; r.draws.length = 0; p.render(world, c); assert.equal(r.draws.length, draws); }
  const now = finalOf(r).uniforms;
  assert.deepEqual([now.mirrorViewProjection, now.mirrorViewProjection.value, now.mirrorStrength, now.mirrorTime, now.mirrorPixel], kept);
  assert(now.mirrorTime.value > 0 && now.mirrorTime.value === globalThis.__kzLight().cloud.time);
  assert.deepEqual(now.mirrorViewProjection.value.elements, new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements);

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
