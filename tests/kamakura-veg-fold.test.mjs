// W2c-39b: in Kamakura a tree that crosses an LOD band folds in or out instead of dissolving, the coverage alpha of the
// leaf edges is rounded to the four samples, and the crown's rim gaps close when seen from above. On the headless Chrome GPU
// (Apple, ANGLE Metal) alpha-to-coverage turned every part alpha into a 2x2 screen door, so the overlook showed whole trees
// in a band as dotted see-through patches; near crowns seen from above showed the ground through their rim gaps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { THREE, load } from './helpers/tree-modules.mjs';
import { wind, stubRenderer } from './helpers/tree-field.mjs';
import { compile } from './helpers/kamakura-water-fingerprint.mjs';
import { TREES } from '../dist/valley/config.js';
import { uLodFor } from '../dist/valley/tree-lod.js';
import { vegPolicy, vegTrunkLod, vegFoldEnabled, vegFoldKeep, vegCoverageStepsEnabled, VEG_COVERAGE_STEPS, vegGapAboveEnabled } from '../dist/valley/kamakura-veg.js';
import { CROWN_GAP_ABOVE } from '../dist/valley/kamakura-crown-look.js';

const { buildKamakuraVeg } = await load('kamakura-veg-view.js');
const sunDir = new THREE.Vector3(.4, .7, .5).normalize();
const smooth = (a, b, d) => { const t = Math.max(0, Math.min(1, (d - a) / (b - a))); return t * t * (3 - 2 * t); };
const FAMILIES = ['0/0', '1/0', '2/0', '3/0'];
function view(quality, search = '') {
  // Adult families with their far boards (a stub renderer bakes them) and a shrub family (two levels, no board).
  const adults = buildKamakuraVeg({ active: [], grid: new Map() }, { wind, sunDir, quality, search, renderer: stubRenderer(), families: FAMILIES });
  const shrubs = buildKamakuraVeg({ active: [], grid: new Map() }, { wind, sunDir, quality, search, families: ['5/0'] });
  const meshes = [];
  for (const v of [adults, shrubs]) for (const [key, set] of v.sets) for (const [part, mesh] of [['leaf', set.leaf], ['wood', set.wood]]) if (mesh)
    meshes.push({ key, part, mesh, board: !!set.impostor, species: Number(key.split('/')[0]), level: Number(key.split('/')[2]) });
  return { meshes, dispose() { adults.dispose(); shrubs.dispose(); } };
}
const rangeOf = (quality, species) => species === 5 ? (quality === 'light' ? TREES.shrub.lightDistance : TREES.shrub.distance) : vegPolicy(quality).range;

test('the flags: folding and quarter coverage are on unless the address turns them off', () => {
  assert.equal(vegFoldEnabled(''), true); assert.equal(vegFoldEnabled('?vfold=1'), true); assert.equal(vegFoldEnabled('?vfold=0'), false);
  assert.equal(vegCoverageStepsEnabled(''), true); assert.equal(vegCoverageStepsEnabled('?vcov=0'), false);
  assert.equal(VEG_COVERAGE_STEPS, 4);
});

test('the keep factor is the dissolve weight it replaces: the uLod window times the fade past the range', () => {
  for (const quality of ['standard', 'light']) {
    const policy = vegPolicy(quality), windows = [uLodFor(0, policy), uLodFor(1, policy), uLodFor(2, policy), vegTrunkLod(policy),
      [-1, -1, TREES.shrub.split, TREES.shrub.split + .01], [TREES.shrub.split, TREES.shrub.split + .01, -1, -1]];
    for (const w of windows) for (const range of [policy.range, TREES.shrub.distance]) for (let d = 0; d <= range + 10; d += .37) {
      const dissolve = (w[0] < 0 ? 1 : smooth(w[0], w[1], d)) * (w[2] < 0 ? 1 : 1 - smooth(w[2], w[3], d)) * (1 - smooth(range, range + 5, d));
      assert(Math.abs(vegFoldKeep(d, w, range) - dissolve) < 1e-12, `${quality} ${w} at ${d}`);
    }
    // Through the band one level is always whole, as with the dissolve (the incoming level grows first, then the outgoing shrinks).
    const [a, b] = policy.lod, w = policy.blend;
    for (let d = 0; d < policy.range; d += .25) {
      const near = vegFoldKeep(d, uLodFor(0, policy), policy.range), mid = vegFoldKeep(d, uLodFor(1, policy), policy.range), far = vegFoldKeep(d, uLodFor(2, policy), policy.range);
      assert(Math.max(near, mid, far) === 1, `${quality}: no level whole at ${d} m`);
      if (d <= a - 2 * w) assert.equal(mid, 0, `${quality}: the middle tree grew early at ${d} m`);
      if (d > a - 2 * w && d < a) { assert.equal(near, 1); assert(mid > 0 && mid < 1, `${quality}: the middle tree is not growing at ${d} m`); }
      if (d > b && d < b + 2 * w) { assert.equal(far, 1); assert(mid > 0 && mid < 1, `${quality}: the middle tree is not folding at ${d} m`); }
    }
  }
});

test('folding: every tree program folds by the band weight before the wind, and keeps no part alpha in the fragment', () => {
  // W2c-40: by default the near band (the near model leaving, the middle one entering) runs on the straight-line distance;
  // ?vnear3d=0 keeps every band on the ground distance (W2c-39b's text).
  for (const quality of ['standard', 'light']) for (const near3d of [true, false]) {
    const v = view(quality, near3d ? '' : '?vnear3d=0'), steps = quality !== 'light';
    for (const { key, part, mesh, board, species, level } of v.meshes) {
      const range = rangeOf(quality, species), s = compile(mesh.material, 'lambert'), vs = s.vertexShader, fs = s.fragmentShader;
      const fade = `(1.0-smoothstep(${range.toFixed(1)},${(range + 5).toFixed(1)},kzLodDist))`;
      const nearBand = near3d && !board && level < 2, enter = nearBand && level === 1 ? 'kzLodNear' : 'kzLodDist', leave = nearBand && level === 0 ? 'kzLodNear' : 'kzLodDist';
      assert(vs.includes('float kzLodDist = distance(treeOrigin.xz,cameraPosition.xz);'), `${key}/${part}: keep distance`);
      assert.equal(vs.includes('float kzLodNear = distance(treeOrigin,cameraPosition);'), nearBand, `${key}/${part}: near band distance`);
      assert(vs.includes(`float kzLodKeep = (uLod.x < 0.0 ? 1.0 : smoothstep(uLod.x,uLod.y,${enter}))*(uLod.z < 0.0 ? 1.0 : 1.0-smoothstep(uLod.z,uLod.w,${leave}))*${fade};`), `${key}/${part}: keep factor`);
      assert(vs.includes('vTreeWeight = 1.0;') && !/vTreeWeight = enter\*leave/.test(vs), `${key}/${part}: the dissolve weight survived`);
      if (board) {
        const fold = vs.indexOf('transformed = vec3(0.0,uKzBoardMid,0.0) + (transformed - vec3(0.0,uKzBoardMid,0.0))*kzLodKeep;');
        assert(fold > 0 && fold < vs.indexOf('vec4 treeWorld = vec4(transformed,1.0);'), `${key}: the board folds before it is placed`);
        mesh.geometry.computeBoundingBox(); const b = mesh.geometry.boundingBox;
        assert.equal(s.uniforms.uKzBoardMid.value, (b.min.y + b.max.y) / 2, `${key}: the board folds toward its middle`);
      } else {
        const fold = vs.indexOf('transformed = aPivot.w > .5 ? aPivot.xyz + (transformed - aPivot.xyz)*kzLodKeep : transformed*vec3(kzLodKeep,1.0,kzLodKeep);');
        assert(fold > vs.indexOf('treeOrigin = (modelMatrix*vec4(treeOrigin,1.0)).xyz;'), `${key}/${part}: fold before the tree origin`);
        assert(fold < vs.indexOf('float ph = treeOrigin.x*.37+treeOrigin.z*.21+aKzPhase*6.283185;'), `${key}/${part}: the wind moves the folded part`);
        const near = vs.indexOf('float nearKeep');
        if (near >= 0) assert(fold < near, `${key}/${part}: the camera's own fold follows`);
      }
      assert(!fs.includes('diffuseColor.a *= vTreeWeight;'), `${key}/${part}: part alpha survived`);
      const quarter = /#include <alphatest_fragment>\s*diffuseColor\.a = floor\(diffuseColor\.a\*4\.0\+\.5\)\/4\.0;/.test(fs);
      assert.equal(quarter, steps, `${key}/${part}: quarter coverage only where coverage is used`);
      assert.equal(mesh.material.alphaToCoverage, steps, `${key}/${part}: coverage follows the quality`);
      // The look hooks append their own parts after this one (-veg5-…, -veg6-…).
      assert(new RegExp(`-kamakura-${range}-fold${nearBand ? '-near3d' : ''}${steps ? '-steps' : ''}(-veg|$)`).test(mesh.material.customProgramCacheKey()), `${key}/${part}: cache key`);
    }
    v.dispose();
  }
});

test('?vfold=0&vcov=0 gives the dissolve back exactly; each flag alone changes only its own part', () => {
  for (const quality of ['standard', 'light']) {
    const off = view(quality, '?vfold=0&vcov=0'), fold = view(quality, '?vcov=0'), steps = view(quality, '?vfold=0');
    off.meshes.forEach(({ key, part, mesh, species }, k) => {
      const range = rangeOf(quality, species), s = compile(mesh.material, 'lambert');
      assert(s.vertexShader.includes(`vTreeWeight = enter*leave*(1.0-smoothstep(${range.toFixed(1)},${(range + 5).toFixed(1)},vTreeDistance));`), `${key}/${part}: dissolve`);
      assert(!s.vertexShader.includes('kzLodKeep') && !s.uniforms.uKzBoardMid, `${key}/${part}: fold left`);
      assert.equal(s.fragmentShader.includes('diffuseColor.a *= vTreeWeight;'), quality !== 'light', `${key}/${part}: coverage dissolve`);
      assert(!s.fragmentShader.includes('floor(diffuseColor.a'), `${key}/${part}: quarters left`);
      assert(new RegExp(`-kamakura-${range}(-veg|$)`).test(mesh.material.customProgramCacheKey()), `${key}/${part}: main's cache key`);
      const f = compile(fold.meshes[k].mesh.material, 'lambert'), q = compile(steps.meshes[k].mesh.material, 'lambert');
      assert(f.vertexShader.includes('kzLodKeep') && !f.fragmentShader.includes('floor(diffuseColor.a'), `${key}/${part}: fold alone`);
      assert(!q.vertexShader.includes('kzLodKeep'));
      // Without the fold the quarters round the dissolve too (no screen door, but a quarter-step see-through band).
      if (quality !== 'light') assert(q.fragmentShader.includes('diffuseColor.a = floor(diffuseColor.a*vTreeWeight*4.0+.5)/4.0;'), `${key}/${part}: quarters alone`);
    });
    for (const v of [off, fold, steps]) v.dispose();
  }
});

test('the quarter rounding keeps every coverage level and maps an alpha near a level onto it', () => {
  // The same expression the shader holds (the test above reads it out of the compiled program), on the same constant.
  const steps = VEG_COVERAGE_STEPS, q = a => Math.floor(a * steps + .5) / steps;
  const want = Array.from({ length: steps + 1 }, (_, k) => k / steps);
  const levels = new Set(); for (let a = 0; a <= 1; a += 1 / 512) levels.add(q(a));
  assert.deepEqual([...levels].sort((a, b) => a - b), want);
  for (const level of want) for (const e of [-1 / (8 * steps), 0, 1 / (8 * steps)]) if (level + e >= 0 && level + e <= 1) assert.equal(q(level + e), level);
  // Monotone: a thicker leaf never covers fewer samples.
  let last = 0; for (let a = 0; a <= 1; a += 1 / 1024) { assert(q(a) >= last); last = q(a); }
});

test('every near and middle leaf folds to a pivot (plain and Kamakura forms); only trunks and cores fold to the axis', async () => {
  const { treeGeometry } = await load('tree-geometry.js');
  const { kamakuraTreeGeometry } = await load('kamakura-tree-forms-view.js');
  const { formVariants } = await import('../dist/valley/kamakura-tree-forms.js');
  const variants = formVariants(TREES.variants), names = ['cedar', 'zelkova', 'pine', 'maple'];
  for (const species of [0, 1, 2, 3, 5]) for (const level of [0, 1]) {
    const shapes = species === 5 ? [0] : Array.from({ length: variants[names[species]] }, (_, k) => k);
    for (const shape of shapes) for (const g of [species === 5 || shape < TREES.variants[names[species]] ? treeGeometry(species, level, shape) : null, species === 5 ? null : kamakuraTreeGeometry(species, level, shape)]) {
      if (!g) continue;
      const leaf = g.leaf.attributes.aPivot, wood = g.wood.attributes.aPivot;
      // A leaf part without a pivot would fold only toward the axis: a thin sliver of the crown in the band.
      for (let i = 0; i < leaf.count; i++) assert(leaf.getW(i) > .5, `${species}/${level}/${shape}: a leaf vertex without a pivot`);
      let trunk = 0; for (let i = 0; i < wood.count; i++) if (wood.getW(i) <= .5) trunk++;
      assert(trunk > 0, `${species}/${level}/${shape}: the trunk would fold to a pivot`);
    }
  }
});

test('rim gaps seen from above: the flag, the angles, and only the near and middle leaves of standard quality take it', () => {
  assert.equal(vegGapAboveEnabled(''), true); assert.equal(vegGapAboveEnabled('?vgap=0'), false);
  // The gap stays whole for rays level or upward (walking under crowns) and is closed by a ray about 17 degrees down.
  const [lo, hi] = CROWN_GAP_ABOVE, keep = y => smooth(lo, hi, y);
  assert(lo < hi && hi < 0 && lo > -1);
  assert.equal(keep(0), 1); assert.equal(keep(Math.sin(-4 * Math.PI / 180)), 1); assert.equal(keep(Math.sin(-18 * Math.PI / 180)), 0);
  const line = `kzGap *= smoothstep(${lo.toFixed(2)},${hi.toFixed(2)},normalize(vKzCrownWorld-cameraPosition).y);`;
  for (const quality of ['standard', 'light']) for (const search of ['', '?vgap=0', '?vfold=0&vcov=0']) {
    const v = view(quality, search), on = quality === 'standard' && search !== '?vgap=0';
    for (const { key, part, mesh, board } of v.meshes) {
      const fs = compile(mesh.material, 'lambert').fragmentShader, want = on && part === 'leaf' && !board;
      assert.equal(fs.includes(line), want, `${quality}${search} ${key}/${part}`);
      if (want) {
        const gap = fs.indexOf('float kzGap = '), fade = fs.indexOf(line), cut = fs.indexOf('diffuseColor.a *= 1.0-kzGap*');
        assert(gap < fade && fade < cut, `${key}: the fade must act on the gap before it cuts the alpha`);
      }
      assert.equal(mesh.material.customProgramCacheKey().endsWith('-above'), want, `${quality}${search} ${key}/${part}: cache key`);
    }
    v.dispose();
  }
});
