// W2c-46 (`bamboo2`): the middle and far levels of the bamboo drawn so that a grove reads as bamboo from the overlook.
// `&bamboo2=0` must give back the cards of main (W2c-26h) exactly; with the flag on, the culms keep a visible width,
// the inside of the grove is dim between them and the leaves keep to the tops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from '../dist/vendor/three.module.min.js';
import { bamboo2Enabled } from '../dist/valley/kamakura-bamboo.js';
import {
  BAMBOO_ART2 as A2, bambooMidGeometry, bambooMidGeometry2, bambooMidCulmPattern, bambooMidCulmPattern2,
  bambooMidCrownPattern2, bambooMidCulmFoot2, bambooKitBudgets,
} from '../dist/valley/kamakura-bamboo-kit.js';
import {
  BAMBOO_MID2_FRAG_PARS, BAMBOO_MID2_FRAG_ALPHA, BAMBOO_MID2_FRAG_COLOR, BAMBOO_FAR2_FRAG_COLOR,
  installBambooShader, createKamakuraBamboo,
} from '../dist/valley/kamakura-bamboo-view.js';
import { buildColliders } from '../dist/valley/collision.js';

const sha = s => createHash('sha256').update(s).digest('hex').slice(0, 16);
const tris = g => g.index.count / 3;
const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function compile(kind, key, opts) {
  const base = THREE.ShaderLib[key];
  const mat = key === 'depth' ? new THREE.MeshDepthMaterial() : key === 'basic' ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial();
  installBambooShader(mat, {}, kind, opts);
  const shader = { uniforms: {}, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
  mat.onBeforeCompile(shader);
  const out = { vs: sha(shader.vertexShader), fs: sha(shader.fragmentShader), key: mat.customProgramCacheKey(), text: shader.fragmentShader };
  mat.dispose();
  return out;
}

const MODES = [['lambert', { depth: false, debug: false }], ['basic', { depth: false, debug: true }], ['depth', { depth: true, debug: false }]];

function layerFor(search) {
  const terrain = {
    bounds: { minX: -3000, maxX: 3000, minZ: -3000, maxZ: 3000 },
    heightAt: () => 12, waterAt: () => 0, slopeAt: () => 5, insideA: () => true,
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 14, 0);
  const row = (id, x) => ({ id, x, z: 0, yaw: 0.4, height: 11, crown: 1.5, sourceSpecies: 5, tier: 0, variant: 1, tint: 0.1, phase: 0.3, lean: 0.04, rank: 0.5 });
  const ctx = {
    data: { veg: [row(0, 10), row(1, 120), row(2, 700)] }, search, quality: 'standard', terrain,
    scene: new THREE.Scene(), camera, colliders: buildColliders({ bounds: terrain.bounds }),
  };
  const layer = createKamakuraBamboo(ctx);
  layer.update({ camera });
  return layer;
}

test('bamboo2 is on by default and off only with bamboo2=0', () => {
  assert.equal(bamboo2Enabled(''), true);
  assert.equal(bamboo2Enabled('?debug=1'), true);
  assert.equal(bamboo2Enabled('?bamboo2=1'), true);
  assert.equal(bamboo2Enabled('?bamboo2=0'), false);
  assert.equal(bamboo2Enabled('?world=kamakura&bamboo2=0&debug=1'), false);
});

test('bamboo2=0 compiles the middle and far levels of main byte for byte (5abe07f), and the near level never changes', () => {
  // Hashes of the vertex and fragment shaders that main's code compiles (lambert, basic for &bamboodebug=1, depth).
  const MAIN = {
    'mid/lambert': ['d36aa27d2d7e3177', '5709153f66d7e570', 'kz-bamboo-mid-0-0-v1'],
    'mid/basic': ['4ec7fcd89a14b08d', '11408f192dfd45bc', 'kz-bamboo-mid-0-1-v1'],
    'mid/depth': ['63907096b5aff950', 'f758a9b5ee31817d', 'kz-bamboo-mid-1-0-v1'],
    'far/lambert': ['b2ba0521341dbf8d', '80d8e88af844cb68', 'kz-bamboo-far-0-0-v1'],
    'far/basic': ['3419480dcf732308', 'cc7948687f1ce6a7', 'kz-bamboo-far-0-1-v1'],
    'far/depth': ['c3b8b904d3445692', '22c2843d9e7dd365', 'kz-bamboo-far-1-0-v1'],
    'culm/lambert': ['c71cae63790b91d2', 'bd425ddcd5395eca', 'kz-bamboo-culm-0-0-v1'],
    'culm/depth': ['a657f23d596fc798', '35e46b67cfcbdc4c', 'kz-bamboo-culm-1-0-v1'],
    'spray/lambert': ['d1bff24d4ddff737', 'c9b33142f8f608c8', 'kz-bamboo-spray-0-0-v1'],
    'spray/depth': ['0681614985716e31', 'ffd4a73a574137d1', 'kz-bamboo-spray-1-0-v1'],
  };
  for (const [name, [vs, fs, key]] of Object.entries(MAIN)) {
    const [kind, mode] = name.split('/');
    const opts = MODES.find(([k]) => k === mode)[1];
    const off = compile(kind, mode, { ...opts, v2: false });
    assert.deepEqual([off.vs, off.fs, off.key], [vs, fs, key], `${name} with bamboo2=0`);
    const on = compile(kind, mode, { ...opts, v2: true });
    assert.equal(on.vs, vs, `${name}: the vertex shader is the same with the flag on`);
    if (kind === 'culm' || kind === 'spray' || name === 'far/depth') {
      assert.deepEqual([on.fs, on.key], [fs, key], `${name} does not change with bamboo2`);
    } else {
      assert.notEqual(on.fs, fs, `${name} changes with bamboo2`);
      assert.equal(on.key, key.replace(/-v1$/, '-v2'), `${name} takes its own program`);
    }
  }
  // main's middle-level geometry (positions, normals, uvs, parts, index).
  const g = bambooMidGeometry();
  const h = Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, sha(Buffer.from(a.array.buffer))]));
  assert.deepEqual(h, { position: 'd8aa63a94605761e', normal: 'e0b958b67b49bbe9', uv: 'd54dc8da4c547bbc', aBambooPart: '938353988ab52afe' });
  assert.equal(sha(Buffer.from(g.index.array.buffer)), '6d0bf67d3c079d29');
  g.dispose();
});

test('the layer picks the bamboo2 cards by default and main cards with bamboo2=0', () => {
  const ref1 = bambooMidGeometry(), ref2 = bambooMidGeometry2();
  for (const [search, ref, v] of [['?debug=1', ref2, 'v2'], ['?debug=1&bamboo2=0', ref1, 'v1']]) {
    const layer = layerFor(search);
    const mid = layer.group.getObjectByName('bamboo-mid');
    assert.deepEqual([...mid.geometry.attributes.position.array], [...ref.attributes.position.array], `${search}: mid cards`);
    assert.equal(mid.material.customProgramCacheKey(), `kz-bamboo-mid-0-0-${v}`);
    assert.equal(mid.customDepthMaterial.customProgramCacheKey(), `kz-bamboo-mid-1-0-${v}`);
    assert.equal(layer.group.getObjectByName('bamboo-far').material.customProgramCacheKey(), `kz-bamboo-far-0-0-${v}`);
    assert.equal(layer.group.getObjectByName('bamboo-near-culms').material.customProgramCacheKey(), 'kz-bamboo-culm-0-0-v1');
    assert.equal(layer.group.getObjectByName('bamboo-near-sprays').material.customProgramCacheKey(), 'kz-bamboo-spray-0-0-v1');
    layer.dispose();
  }
  ref1.dispose();
  ref2.dispose();
});

test('bamboo2 cards: the same 14 triangles, culm cards up to the tips, crowns kept to the top two fifths and narrower', () => {
  const g = bambooMidGeometry2(), g1 = bambooMidGeometry();
  assert.equal(tris(g), 14);
  assert.equal(tris(g), tris(g1), 'same triangle budget per clump as main');
  assert.equal(bambooKitBudgets().midPerClump, 14);
  const p = g.attributes.position, part = g.attributes.aBambooPart, n = g.attributes.normal;
  let culmTop = 0, crownBottom = Infinity, crownFootHalf = 0;
  for (let i = 0; i < p.count; i++) {
    assert(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-5, 'unit normals');
    const y = p.getY(i), r = Math.hypot(p.getX(i), p.getZ(i));
    if (part.getX(i) < 0.5) culmTop = Math.max(culmTop, y);
    else if (y < 0.8) { crownBottom = Math.min(crownBottom, y); crownFootHalf = Math.max(crownFootHalf, r); }
  }
  assert(culmTop >= 0.95, `culm cards reach the culm tips (${culmTop})`);
  assert(crownBottom >= 0.58, `crowns start in the top two fifths (${crownBottom})`);
  assert(crownFootHalf <= 1.05, `crowns are narrow at their foot, so the culms show beside them (${crownFootHalf})`);
  g.dispose();
  g1.dispose();
});

test('bamboo2 culms keep at least 1.6 px from the overlook, where main drew most of them under a pixel', () => {
  const W = 24; // a culm card 24 px wide on screen (a clump of 1.8 m radius about 200 m off)
  const px = 1 / W;
  let cells2 = 0, hit2 = 0, cells1 = 0, hit1 = 0;
  for (const seed of [0.13, 0.44, 0.75, 0.21, 0.58, 0.93]) {
    for (const v of [0.35, 0.45, 0.55, 0.70, 0.85]) {
      const hits2 = new Set(), hits1 = new Set();
      for (let i = 0; i < W; i++) {
        const u = (i + 0.5) / W;
        if (bambooMidCulmPattern2(u, v, seed, px) >= 2) hits2.add(Math.floor(u * A2.culmsPerCard));
        if (bambooMidCulmPattern(u, v, seed) >= 2) hits1.add(Math.floor(u * 5));
      }
      cells2 += A2.culmsPerCard; hit2 += hits2.size;
      cells1 += 5; hit1 += hits1.size;
    }
  }
  assert.equal(hit2, cells2, `every bamboo2 culm shows on screen above the foot of the grove (${hit2}/${cells2})`);
  // At the foot the culms keep their own thickness, as before: the floor of a grove stays dark and open.
  for (const seed of [0.13, 0.44, 0.75]) {
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W;
      assert.equal(bambooMidCulmPattern2(u, 0.04, seed, px) >= 2, bambooMidCulmPattern2(u, 0.04, seed, 0) >= 2, 'no pixel floor at the foot');
    }
  }
  assert(hit1 < cells1 * 0.5, `main lost most culms at this size (${hit1}/${cells1})`);
  // Near by (no pixel floor) the culms keep their own thickness; at a grazing angle the floor is capped.
  for (const v of [0.1, 0.5]) {
    let on = 0, all = 0;
    for (let i = 0; i < 4000; i++) {
      const u = (i + 0.5) / 4000;
      if (bambooMidCulmPattern2(u, v, 0.37, 0) >= 2) on++;
      all++;
    }
    assert(on / all < 0.15, `culms stay slender up close (${(on / all).toFixed(3)})`);
    on = 0;
    for (let i = 0; i < 4000; i++) if (bambooMidCulmPattern2((i + 0.5) / 4000, v, 0.37, 1) >= 2) on++;
    assert(on / 4000 <= 2 * A2.culmMaxHalf + 0.01, `grazing cap (${on / 4000})`);
  }
});

test('bamboo2 culm cards: dim inside between the culms low in the core, ragged towards the edges, none high up or at the very foot', () => {
  let core = 0, coreShade = 0, outer = 0, outerShade = 0, high = 0, rim = 0, foot = 0;
  for (const seed of [0.13, 0.44, 0.75]) {
    for (let iy = 0; iy < 60; iy++) for (let ix = 0; ix < 60; ix++) {
      const u = (ix + 0.5) / 60, v = (iy + 0.5) / 60;
      const id = bambooMidCulmPattern2(u, v, seed, 1 / 30);
      if (id >= 2) continue;
      const edge = Math.abs(u * 2 - 1);
      if (v > 0.12 && v < 0.40 && edge < 0.4) { core++; if (id === 1) coreShade++; }
      if (v > 0.12 && v < 0.40 && edge > 0.55) { outer++; if (id === 1) outerShade++; }
      if (v > 0.70 && id === 1) high++;
      if (edge > 0.9 && id === 1) rim++;
      if (v < A2.culmFootFrom && id === 1) foot++;
    }
  }
  const coreShare = coreShade / core, outerShare = outerShade / outer;
  assert(coreShare > 0.6, `the core of a clump is dim between its culms (${coreShare.toFixed(2)})`);
  assert(outerShare < 0.5 * coreShare, `the shade thins out towards the card edges (${outerShare.toFixed(2)})`);
  assert.equal(high, 0, 'no shade above the culm wall');
  assert.equal(rim, 0, 'no shade at the very edge of a card, so a lone clump is no dark post');
  assert.equal(foot, 0, 'no shade at the very foot');
});

test('bamboo2 crowns: three feathery plumes, with holes and sunlit tips', () => {
  const counts = [0, 0, 0, 0];
  for (let iy = 0; iy < 64; iy++) for (let ix = 0; ix < 64; ix++) counts[bambooMidCrownPattern2((ix + 0.5) / 64, (iy + 0.5) / 64, 0.37)]++;
  assert(counts[0] > 1500 && counts[2] > 400 && counts[3] > 80 && counts[1] === 0, `crown parts: ${counts}`);
  // Feathery, not solid: inside each plume's outline about a third of the samples are open.
  let inside = 0, open = 0;
  for (let iy = 0; iy < 64; iy++) for (let ix = 0; ix < 64; ix++) {
    const u = (ix + 0.5) / 64, v = 0.35 + 0.3 * (iy + 0.5) / 64;
    const x = u * 2 - 1, fi = Math.floor(u * 3), ax = (fi + 0.5) / 3 * 2 - 1;
    if (Math.abs(x - (ax + ax * 0.25 * v * v)) > 0.12) continue;
    inside++;
    if (bambooMidCrownPattern2(u, v, 0.37) === 0) open++;
  }
  assert(open / inside > 0.2 && open / inside < 0.6, `open share inside the plumes ${(open / inside).toFixed(2)}`);
});

test('bamboo2 colours: light yellow-green culms on a dark inside, tips lighter than the leaves', () => {
  const srgb = c => c.map(v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  assert(lum(A2.culmLight) > 6 * lum(A2.culmShade), 'culms stand out from the inside of the grove');
  assert(lum(A2.culmOld) > 6 * lum(A2.culmShade));
  const [r, g, b] = srgb(A2.culmLight);
  assert(g > r && r > b * 1.6 && r / g > 0.8, `culms are yellow-green (${[r, g, b].map(v => v.toFixed(2))})`);
  assert(lum(A2.leafTip) > lum(A2.leafMid) && lum(A2.leafMid) > lum(A2.leafBase));
});

test('bamboo2 culms stay dark at the foot of the grove and light up from about a third of their height', () => {
  // Riders on the road and the banners of a camp are read against the foot of a grove: it stays dark and calm there.
  assert(bambooMidCulmFoot2(0) <= 0.4, `light kept at the ground ${bambooMidCulmFoot2(0)}`);
  assert(bambooMidCulmFoot2(0.15) < 0.75);
  assert.equal(bambooMidCulmFoot2(0.35), 1);
  for (let v = 0; v < 1; v += 0.05) assert(bambooMidCulmFoot2(v + 0.05) >= bambooMidCulmFoot2(v), 'rises with height');
  // The shader uses the same constants.
  assert(BAMBOO_MID2_FRAG_COLOR.includes(`mix(${A2.culmFoot.toFixed(3)}, 1.0, smoothstep(${A2.culmFootFrom.toFixed(3)}, ${A2.culmFootTo.toFixed(3)}, vBambooUv.y))`));
});

test('bamboo2 GLSL: balanced, no reserved words, pixel size taken before any discard', () => {
  const balanced = s => {
    const stack = [];
    for (const ch of s) {
      if ('({['.includes(ch)) stack.push(ch);
      if (')}]'.includes(ch)) assert.equal(stack.pop(), '({['[')}]'.indexOf(ch)]);
    }
    assert.equal(stack.length, 0);
  };
  const all = [BAMBOO_MID2_FRAG_PARS, BAMBOO_MID2_FRAG_ALPHA, BAMBOO_MID2_FRAG_COLOR, BAMBOO_FAR2_FRAG_COLOR].join('\n');
  balanced(all);
  assert.doesNotMatch(all, /--\d|\d(?:\.\d+)?[A-Za-z_]\w*|\b(?:input|output|sample|filter|half|fixed)\b/);
  for (const chunk of [BAMBOO_MID2_FRAG_ALPHA, BAMBOO_MID2_FRAG_COLOR, BAMBOO_FAR2_FRAG_COLOR]) {
    const d = chunk.indexOf('fwidth('), first = chunk.indexOf('discard;');
    assert(d >= 0 && d < first, 'fwidth before the first discard');
  }
  const expand = s => s.replace(/#include <(\w+)>/g, (_, name) => expand(THREE.ShaderChunk[name]));
  for (const kind of ['mid', 'far']) {
    for (const [key, opts] of MODES) {
      const base = THREE.ShaderLib[key];
      const mat = key === 'depth' ? new THREE.MeshDepthMaterial() : key === 'basic' ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial();
      installBambooShader(mat, {}, kind, { ...opts, v2: true });
      const shader = { uniforms: {}, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
      mat.onBeforeCompile(shader);
      balanced(expand(shader.vertexShader));
      balanced(expand(shader.fragmentShader));
      mat.dispose();
    }
  }
});
