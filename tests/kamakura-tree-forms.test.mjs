import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TREES } from '../dist/valley/config.js';
import { impostorFamilies, impostorLayout, frameFit } from '../dist/valley/tree-impostor.js';
import {
  VEG_FORMS, validateVegLook, vegLookOf, formVariants, formOf, pickShape, vegSpread, warpPoint, warpArray,
} from '../dist/valley/kamakura-tree-forms.js';
import { mapVeg, prepareVeg } from '../dist/valley/kamakura-veg.js';
import { prepareStands, generateStandChunk } from '../dist/valley/kamakura-stands.js';
import { load, THREE } from './helpers/tree-modules.mjs';
import { wind, stubRenderer } from './helpers/tree-field.mjs';

const { treeGeometry } = await load('tree-geometry.js');
const { kamakuraTreeGeometry, warpNormals } = await load('kamakura-tree-forms-view.js');
const { buildKamakuraVeg, vegHeight } = await load('kamakura-veg-view.js');
const { buildKamakuraStands } = await load('kamakura-stand-view.js');
const { treeImpostors, familyExtent } = await load('tree-bake.js');
const { treeMaterials } = await load('tree-materials.js');

const sunDir = new THREE.Vector3(0.4, 0.7, 0.5).normalize();

test('validateVegLook and vegLookOf handle missing, valid, URL overrides and out-of-range inputs', () => {
  assert.equal(validateVegLook(undefined), undefined);
  assert.deepEqual(validateVegLook({}), {});
  assert.deepEqual(validateVegLook({ forms: true, spread: 0.7 }), { forms: true, spread: 0.7 });
  assert.deepEqual(validateVegLook({ forms: false, spread: 0 }), { forms: false, spread: 0 });
  assert.deepEqual(validateVegLook({ spread: 1 }), { spread: 1 });
  for (const bad of [null, [], 'yes', 1, { unknown: 1 }, { forms: 1 }, { spread: -0.01 }, { spread: 1.01 }, { spread: NaN }, { spread: '0.5' }]) {
    assert.throws(() => validateVegLook(bad), RangeError);
  }

  assert.equal(vegLookOf(null), null);
  assert.equal(vegLookOf({}), null);
  assert.equal(vegLookOf({}, '?vegforms=0&vegspread=0.5'), null);
  assert.deepEqual(vegLookOf({ veg_look: {} }), { forms: true, spread: 0 });
  assert.equal(vegLookOf({ veg_look: { forms: false } }), null);
  assert.equal(vegLookOf({ veg_look: { forms: false, spread: 0 } }), null);
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7 } }), { forms: true, spread: 0.7 });
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7 } }, '?vegforms=0'), { forms: false, spread: 0.7 });
  assert.equal(vegLookOf({ veg_look: { forms: true, spread: 0.7 } }, '?vegforms=0&vegspread=0'), null);
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7 } }, '?vegspread=0.25'), { forms: true, spread: 0.25 });
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7 } }, '?vegspread=1.5'), { forms: true, spread: 0.7 });
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7 } }, '?vegspread=-0.2'), { forms: true, spread: 0.7 });
  assert.deepEqual(vegLookOf({ veg_look: { forms: true, spread: 0.7 } }, '?vegspread='), { forms: true, spread: 0.7 });
});

test('formVariants expands adult counts and impostor atlas rows without changing shared TREES.variants', () => {
  const expanded = formVariants(TREES.variants);
  assert.deepEqual(expanded, { cedar: 5, zelkova: 7, pine: 4, maple: 6 });
  assert.equal(impostorFamilies(expanded).length, 22);
  assert.equal(impostorLayout(22).height, 2816);
  assert.equal(impostorFamilies(TREES.variants).length, 13);
});

test('formOf keeps base shapes untouched and maps added shapes in table order', () => {
  const base = TREES.variants;
  for (let s = 0; s < 5; s++) assert.deepEqual(formOf(0, s, base), { base: s, form: null });
  for (let s = 0; s < 3; s++) assert.deepEqual(formOf(1, s, base), { base: s, form: null });
  assert.deepEqual(formOf(1, 3, base), { base: 0, form: 'umbrella' });
  assert.deepEqual(formOf(1, 4, base), { base: 1, form: 'oval' });
  assert.deepEqual(formOf(1, 5, base), { base: 2, form: 'lean' });
  assert.deepEqual(formOf(1, 6, base), { base: 0, form: 'twin' });
  for (let s = 0; s < 2; s++) assert.deepEqual(formOf(2, s, base), { base: s, form: null });
  assert.deepEqual(formOf(2, 2, base), { base: 0, form: 'lean' });
  assert.deepEqual(formOf(2, 3, base), { base: 1, form: 'flat' });
  for (let s = 0; s < 3; s++) assert.deepEqual(formOf(3, s, base), { base: s, form: null });
  assert.deepEqual(formOf(3, 3, base), { base: 0, form: 'umbrella' });
  assert.deepEqual(formOf(3, 4, base), { base: 1, form: 'lean' });
  assert.deepEqual(formOf(3, 5, base), { base: 2, form: 'twin' });
  assert.deepEqual(formOf(4, 0, base), { base: 0, form: null });
  assert.deepEqual(formOf(5, 0, base), { base: 0, form: null });
  assert.throws(() => formOf(0, 5, base), RangeError);
  assert.throws(() => formOf(1, 7, base), RangeError);
  assert.throws(() => formOf(2, 4, base), RangeError);
  assert.throws(() => formOf(3, 6, base), RangeError);
});

test('pickShape is deterministic by position, hits every shape on a 4,000-point grid and preserves proportions', () => {
  const base = TREES.variants, expanded = formVariants(base);
  const names = ['cedar', 'zelkova', 'pine', 'maple'];
  for (let species = 0; species < 4; species++) {
    const counts = new Array(expanded[names[species]]).fill(0);
    for (let ix = 0; ix < 80; ix++) for (let iz = 0; iz < 50; iz++) {
      const x = ix * 7.25 - 290, z = iz * 9.5 - 240;
      const shape = pickShape(species, x, z, base);
      assert.equal(shape, pickShape(species, x + 0.01, z - 0.01, base));
      counts[shape]++;
    }
    assert(counts.every(c => c > 0), `missing shape for species ${species}: ${counts}`);
    if (species === 0) {
      assert(counts[3] > 600 && counts[4] > 800, `cedar 3/4 counts: ${counts}`);
    }
    if (species === 1) {
      const baseShare = (counts[0] + counts[1] + counts[2]) / 4000;
      assert(baseShare >= 0.30 && baseShare <= 0.42, `zelkova base share=${baseShare}`);
    }
  }
});

test('warpPoint pins the base, stays monotonic along trunk axis without lumps, and bounds lump displacement', () => {
  const cases = [
    [1, 'umbrella'], [1, 'oval'], [1, 'lean'], [1, 'twin'],
    [2, 'lean'], [2, 'flat'],
    [3, 'umbrella'], [3, 'lean'], [3, 'twin'],
  ];
  for (const [species, form] of cases) {
    const { H, r } = VEG_FORMS.species[species];
    for (const y of [0, 0.2]) for (const [x, z] of [[0, 0], [0.5, -0.3], [-0.4, 0.6]]) {
      const p = warpPoint(form, species, [x, y, z], [0, 0, 0], true);
      assert.equal(p[0], x, `${form}/${species} y=${y} moved x`);
      assert.equal(p[2], z, `${form}/${species} y=${y} moved z`);
    }
    let prevY = -Infinity;
    for (let i = 0; i <= 200; i++) {
      const y = (i / 200) * H;
      const p = warpPoint(form, species, [0, y, 0], [0, 0, 0], false);
      assert(p[1] > prevY, `${form}/${species} non-monotonic at y=${y}: ${prevY} -> ${p[1]}`);
      prevY = p[1];
    }
    const base = treeGeometry(species, 0, 0);
    const pos = base.leaf.attributes.position;
    let maxShift = 0;
    for (let i = 0; i < pos.count; i++) {
      const src = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const a = warpPoint(form, species, src, [0, 0, 0], true);
      const b = warpPoint(form, species, src, [0, 0, 0], false);
      const shift = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (shift > maxShift) maxShift = shift;
      assert(shift <= 0.2 * r + 1e-9, `${form}/${species} lump shift ${shift} > ${0.2 * r}`);
    }
    assert(maxShift > 0.01 * r, `${form}/${species} lumps had no effect`);
  }
});

test('warped zelkova crowns differ visibly from the base crown in aspect, skirt height or lateral bias', () => {
  function metrics(leaf) {
    const p = leaf.attributes.position, ys = [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity, maxY = -Infinity, sumX = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      sumX += x; ys.push(y);
    }
    ys.sort((a, b) => a - b);
    const spanX = maxX - minX, spanZ = maxZ - minZ;
    return {
      spanX, spanZ, maxY, thickness: maxY - minY,
      aspectX: spanX / maxY,
      aspectZ: spanZ / maxY,
      aspectMax: Math.max(spanX, spanZ) / maxY,
      skirt: ys[Math.floor(ys.length * 0.02)],
      meanX: sumX / p.count,
    };
  }
  const base = metrics(treeGeometry(1, 0, 0).leaf);
  for (const [shape, form] of [[3, 'umbrella'], [4, 'oval'], [5, 'lean'], [6, 'twin']]) {
    const m = metrics(kamakuraTreeGeometry(1, 0, shape).leaf);
    const aspectXDiff = Math.abs(m.aspectX - base.aspectX) / base.aspectX;
    const aspectZDiff = Math.abs(m.aspectZ - base.aspectZ) / base.aspectZ;
    const aspectDiff = Math.max(aspectXDiff, aspectZDiff);
    const skirtDiff = Math.abs(m.skirt - base.skirt) / base.skirt;
    const biasDiff = Math.abs(m.meanX - base.meanX);
    assert(aspectDiff >= 0.10 || skirtDiff >= 0.10 || biasDiff >= 0.3,
      `zelkova ${form} too close to base: aspectX=${(aspectXDiff * 100).toFixed(1)}% aspectZ=${(aspectZDiff * 100).toFixed(1)}% skirt=${(skirtDiff * 100).toFixed(1)}% bias=${biasDiff.toFixed(2)}m`);
  }
});

test('vegSpread returns identity at 0 and stays within [0.78, 1.28] width at 1', () => {
  assert.deepEqual(vegSpread(12.3, -45.6, 0), { width: 1, gain: 1 });
  let minW = Infinity, maxW = -Infinity, minG = Infinity, maxG = -Infinity;
  for (let i = 0; i < 2000; i++) {
    const s = vegSpread(i * 3.13 - 500, (i % 79) * 5.7 - 200, 1);
    assert(s.width >= 0.78 && s.width <= 1.28, `width out of range: ${s.width}`);
    assert(s.gain >= 0.82 && s.gain <= 1.18, `gain out of range: ${s.gain}`);
    minW = Math.min(minW, s.width); maxW = Math.max(maxW, s.width);
    minG = Math.min(minG, s.gain); maxG = Math.max(maxG, s.gain);
  }
  assert(maxW - minW > 0.45 && maxG - minG > 0.30);
});

test('mapVeg preserves legacy output without look and applies forms/spread with look on adults only', () => {
  const adult = { id: 1, x: 42.5, z: -18.25, yaw: 0.4, height: 14, crown: 5, sourceSpecies: 3, tier: 0, variant: 1, tint: 0.1, phase: 0.3, lean: 0.02, rank: 0.5 };
  const shrub = { ...adult, id: 2, sourceSpecies: 4 };
  const plain = mapVeg(adult);
  assert.equal(plain.shape, 1);
  assert.equal(plain.kzWidth, undefined);
  assert.equal(plain.kzGain, undefined);

  const styled = mapVeg(adult, { forms: true, spread: 0.7 });
  assert.equal(styled.shape, pickShape(1, adult.x, adult.z, TREES.variants));
  const expectedSpread = vegSpread(adult.x, adult.z, 0.7);
  assert.equal(styled.kzWidth, expectedSpread.width);
  assert.equal(styled.kzGain, expectedSpread.gain);

  const styledShrub = mapVeg(shrub, { forms: true, spread: 0.7 });
  assert.equal(styledShrub.shape, 0);
  assert.equal(styledShrub.kzWidth, undefined);
  assert.equal(styledShrub.kzGain, undefined);
});

test('kamakuraTreeGeometry caches warped meshes, updates aPivot/parts and leaves shared templates untouched', () => {
  const basePine = treeGeometry(2, 0, 1);
  const beforePos = basePine.leaf.attributes.position.array.slice();
  const beforeNormals = basePine.leaf.attributes.normal.array.slice();
  const beforeCenter = basePine.leaf.userData.parts[0].center.slice();

  assert.equal(kamakuraTreeGeometry(2, 0, 1), basePine);
  const flatPine = kamakuraTreeGeometry(2, 0, 3);
  assert.equal(kamakuraTreeGeometry(2, 0, 3), flatPine);
  assert.notEqual(flatPine, basePine);
  assert.deepEqual(basePine.leaf.attributes.position.array, beforePos);
  assert.deepEqual(basePine.leaf.attributes.normal.array, beforeNormals);
  assert.deepEqual(basePine.leaf.userData.parts[0].center, beforeCenter);
  // The warped copy carries its own unit normals, turned with the warp.
  for (const mesh of ['leaf', 'wood']) {
    const moved = flatPine[mesh].attributes.normal.array, source = basePine[mesh].attributes.normal.array;
    let turned = 0;
    for (let i = 0; i < moved.length; i += 3) {
      assert(Math.abs(Math.hypot(moved[i], moved[i + 1], moved[i + 2]) - 1) < 1e-5, `${mesh} normal ${i / 3} is not unit length`);
      if (Math.abs(moved[i] - source[i]) + Math.abs(moved[i + 1] - source[i + 1]) + Math.abs(moved[i + 2] - source[i + 2]) > 1e-3) turned++;
    }
    assert(turned > moved.length / 3 / 2, `${mesh}: only ${turned} normals turned`);
  }
  assert.notDeepEqual(flatPine.leaf.userData.parts[0].center, beforeCenter);

  // aPivot: only w = 1 entries are warped; w = 0 entries remain zero.
  const srcPivot = basePine.wood.attributes.aPivot.array;
  const dstPivot = flatPine.wood.attributes.aPivot.array;
  let checkedZero = 0, checkedOne = 0;
  for (let i = 0; i < srcPivot.length; i += 4) {
    if (srcPivot[i + 3] < 0.5) {
      assert.deepEqual(Array.from(dstPivot.slice(i, i + 4)), Array.from(srcPivot.slice(i, i + 4)));
      checkedZero++;
    } else {
      const expected = warpPoint('flat', 2, [srcPivot[i], srcPivot[i + 1], srcPivot[i + 2]], [0, 0, 0]);
      for (let q = 0; q < 3; q++) assert(Math.abs(dstPivot[i + q] - expected[q]) < 1e-5);
      checkedOne++;
    }
  }
  assert(checkedZero > 0 && checkedOne > 0);
  // Every part centre moves by the same warp as the vertices.
  basePine.leaf.userData.parts.forEach((part, k) => {
    const expected = warpPoint('flat', 2, part.center, [0, 0, 0]);
    for (let q = 0; q < 3; q++) assert(Math.abs(flatPine.leaf.userData.parts[k].center[q] - expected[q]) < 1e-9);
  });
  // Bounds are recomputed for the warped vertices (umbrella widens the zelkova crown).
  const umbrella = kamakuraTreeGeometry(1, 0, 3).leaf, plain = treeGeometry(1, 0, 0).leaf;
  const box = umbrella.boundingBox, sphere = umbrella.boundingSphere, v = new THREE.Vector3(), pos = umbrella.attributes.position;
  assert(box && sphere);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    assert(box.containsPoint(v));
    assert(v.distanceTo(sphere.center) <= sphere.radius + 1e-4);
  }
  const plainBox = new THREE.Box3().setFromBufferAttribute(plain.attributes.position);
  assert(box.max.x - box.min.x > plainBox.max.x - plainBox.min.x);
  assert.equal(vegHeight(1, 6), treeGeometry(1, 0, 0).height);
});

test('view and stands wire forms, spread scaling/brightness and 22-family impostors when look is active', () => {
  const terrain = { bounds: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 }, heightAt: () => 10, waterAt: () => 0, insideA: () => true };
  const raw = Array.from({ length: 40 }, (_, k) => ({
    id: k, x: 10 + (k % 8) * 12, z: (Math.floor(k / 8) - 2) * 12, yaw: 0, height: 14, crown: 5,
    sourceSpecies: [0, 1, 2, 6][k % 4], tier: 0, variant: 0, tint: 0, phase: 0.2, lean: 0, rank: 0.1,
  }));
  const look = { forms: true, spread: 0.7 };
  const prepared = prepareVeg(raw, terrain, { look });
  assert(prepared.active.some(i => i.species === 1 && i.shape >= 3));
  const view = buildKamakuraVeg(prepared, { wind, sunDir, renderer: stubRenderer(), look });
  try {
    view.update({ position: { x: 0, y: 12, z: 0 } });
    const item = prepared.active.find(i => i.species === 1 && i.shape >= 3 && Math.hypot(i.x, i.z) < 40);
    assert(item, 'expected a near warped zelkova');
    const set = view.sets.get(`${item.species}/${item.shape}/0`);
    assert(set && set.leaf.count > 0);
    const m = new THREE.Matrix4(), s = new THREE.Vector3();
    set.leaf.getMatrixAt(0, m); s.setFromMatrixScale(m);
    assert(Math.abs(s.x / s.y - item.kzWidth) < 1e-5);
    assert(Math.abs(s.z / s.y - item.kzWidth) < 1e-5);
    const c = new THREE.Color(); set.leaf.getColorAt(0, c);
    for (let k = 0; k < 3; k++) assert(Math.abs(c.toArray()[k] - item.color[k] * item.kzGain) < 1e-5);
  } finally { view.dispose(); }

  const stands = prepareStands([{ id: 1, x: 40, z: 40, height: 18, crown: 12, tier: 1, sourceSpecies: 0, tint: 0, rank: 0.1 }], terrain, { look });
  const chunk = generateStandChunk(stands, '0,0');
  assert(chunk.active.every(i => Number.isFinite(i.kzWidth) && Number.isFinite(i.kzGain)));
  const standView = buildKamakuraStands(stands, { wind, sunDir, renderer: stubRenderer(), look });
  try {
    assert(standView.children.sets.has('1/6/0'), 'stand child pool should include added zelkova forms');
    assert(standView.children.sets.has('2/3/0'), 'stand child pool should include added pine forms');
  } finally { standView.dispose(); }
});

test('every tree set owns its materials: no form shares one, each compiles its additions once, and no two forms share a program', () => {
  // Found in real Chrome: forms that shared their base shape's material had its compile step wrapped once per form, which
  // declared the phase attribute twice (a compile error no stub reports) and fitted the look to the wrong mesh.
  const families = [];
  for (const [species, name] of [[0, 'cedar'], [1, 'zelkova'], [2, 'pine'], [3, 'maple']]) for (let shape = 0; shape < formVariants(TREES.variants)[name]; shape++) families.push(`${species}/${shape}`);
  assert.equal(families.length, 22);
  const count = (text, part) => text.split(part).length - 1;
  for (const look of [{ forms: true, spread: 0.7 }, null]) {
    const view = buildKamakuraVeg({ active: [], grid: new Map() }, { wind, sunDir, renderer: stubRenderer(), families: look ? families : families.filter(f => formOf(...f.split('/').map(Number), TREES.variants).form === null), ...(look ? { look } : {}) });
    try {
      const materials = new Set(), depths = new Set(), keys = new Map(), levels = new Set();
      for (const [key, set] of view.sets) for (const mesh of [set.leaf, set.wood]) if (mesh) {
        const which = `${key}/${mesh === set.leaf ? 'leaf' : 'wood'}`;
        assert(!materials.has(mesh.material), `material shared: ${which}`); materials.add(mesh.material);
        const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
        mesh.material.onBeforeCompile(shader);
        assert.equal(count(shader.vertexShader, 'attribute float aKzPhase;'), 1, which);
        assert.equal(count(shader.vertexShader, 'varying vec3 vKzCrown;'), 1, which);
        if (mesh.customDepthMaterial) {
          assert(!depths.has(mesh.customDepthMaterial), `depth material shared: ${which}`); depths.add(mesh.customDepthMaterial);
          const depth = { uniforms: {}, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader };
          mesh.customDepthMaterial.onBeforeCompile(depth);
          assert.equal(count(depth.vertexShader, 'attribute float aKzPhase;'), 1, which);
        }
        // The look writes the mesh's own bounds into the shader text, so the text and the program key go together: for the
        // near and middle meshes one key never stands for two texts. The far boards (level 2) are left out: there the key
        // names the species but not the shape, so the boards of one species share the program compiled first (as they did
        // before the forms; the difference is the crown shading's centre and a 6% height gradient on boards far away).
        const level = +key.split('/').at(-1);
        assert([0, 1, 2].includes(level), key); levels.add(level);
        const programKey = mesh.material.customProgramCacheKey(), text = shader.vertexShader + shader.fragmentShader;
        if (level === 2) continue;
        if (keys.has(programKey)) assert.equal(keys.get(programKey), text, `one program key, two shaders: ${which}`); else keys.set(programKey, text);
      }
      assert(materials.size > 0); assert.deepEqual([...levels].sort(), [0, 1, 2]);
    } finally { view.dispose(); }
  }
});

test('the warp carries the shading normals: on a fine shell round each crown they face the way the warped triangles face', () => {
  // A sphere of radius 0.8 r round the crown centre, with exact normals. After the warp each triangle's face normal is
  // compared with the mean of its three carried normals. The normals the warp leaves behind are off by about 25 to 35
  // degrees on average, so the last assertion shows the comparison would catch a warp that forgot them.
  const rows = 64, cols = 128;
  for (const [species, shape] of [[1, 3], [1, 4], [1, 5], [1, 6], [2, 2], [2, 3], [3, 3], [3, 4], [3, 5]]) {
    const { form } = formOf(species, shape, TREES.variants), { cy, r } = VEG_FORMS.species[species], radius = 0.8 * r;
    assert(form, `${species}/${shape}`);
    const positions = [], normals = [], triangles = [];
    for (let i = 0; i <= rows; i++) {
      const theta = 0.15 + (Math.PI - 0.3) * i / rows;
      for (let j = 0; j <= cols; j++) {
        const phi = 2 * Math.PI * j / cols + 0.013, n = [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
        positions.push(radius * n[0], cy + radius * n[1], radius * n[2]); normals.push(...n);
      }
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
      triangles.push([a, b, c], [b, d, c]);
    }
    const carried = normals.slice();
    warpNormals(form, species, positions, carried);
    const warped = warpArray(form, species, positions.slice(), 3);
    const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
    const mean = (list, [a, b, c]) => unit([0, 1, 2].map(k => list[3 * a + k] + list[3 * b + k] + list[3 * c + k]));
    let sum = 0, least = 1, left = 0, count = 0;
    for (const t of triangles) {
      const [a, b, c] = t.map(v => [warped[3 * v], warped[3 * v + 1], warped[3 * v + 2]]);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      if (!(Math.hypot(...face) > 1e-12)) continue;
      const f = unit(face), m = mean(carried, t), o = mean(normals, t);
      const dot = f[0] * m[0] + f[1] * m[1] + f[2] * m[2];
      sum += dot; least = Math.min(least, dot); left += f[0] * o[0] + f[1] * o[1] + f[2] * o[2]; count++;
    }
    assert(count > rows * cols, `${form}/${species}: ${count} triangles`);
    assert(sum / count > 0.998, `${form}/${species}: mean ${sum / count}`);
    assert(least > 0.95, `${form}/${species}: least ${least}`);
    assert(left / count < 0.95, `${form}/${species}: the normals left behind already match (${left / count})`);
  }
});

test('a map without veg_look keeps the 13-row board atlas: every board samples the row main baked for it', () => {
  for (const look of [null, { forms: true, spread: 0.7 }]) {
    const expected = impostorFamilies(look ? formVariants(TREES.variants) : TREES.variants), height = expected.length * 128;
    assert.equal(expected.length, look ? 22 : 13);
    const families = expected.map(f => `${f.species}/${f.shape}`);
    const view = buildKamakuraVeg({ active: [], grid: new Map() }, { wind, sunDir, renderer: stubRenderer(), families, ...(look ? { look } : {}) });
    try {
      let boards = 0;
      for (const [key, set] of view.sets) {
        if (!set.impostor) continue;
        const [species, shape] = key.split('/').map(Number), family = expected.find(f => f.species === species && f.shape === shape);
        assert(family, key);
        const frame = set.leaf.material.userData.impostor.uImpFrame.value;
        assert(Math.abs(frame.y - (family.row * 128 + 4) / height) < 1e-9, `${key}: row ${family.row} of ${expected.length}`);
        boards++;
      }
      assert.equal(boards, expected.length);
    } finally { view.dispose(); }
  }
});

test('the 22-row impostor atlas bakes each warped form into its own row; the default stays 13 rows', () => {
  const materials = treeMaterials({ wind, sunDir, quality: 'standard' });
  const legacy = treeImpostors({ wind, sunDir, materials });
  const calls = [];
  const spy = (species, level, shape) => { calls.push(`${species}/${level}/${shape}`); return kamakuraTreeGeometry(species, level, shape); };
  const forms = treeImpostors({ wind, sunDir, materials, variants: formVariants(TREES.variants), geometry: spy });
  try {
    assert.equal(legacy.families.length, 13);
    assert.equal(legacy.layout.height, 13 * 128);
    assert.equal(forms.families.length, 22);
    assert.equal(forms.layout.height, 2816);
    assert.equal(forms.targets.albedo.height, 2816);
    const expected = impostorFamilies(formVariants(TREES.variants));
    for (const f of expected) {
      const fam = forms.family(f.species, f.shape);
      assert.equal(fam.row, f.row);
      assert.deepEqual(fam.fit, frameFit(familyExtent(f.species, f.shape, 0, kamakuraTreeGeometry)));
      // The board material samples the row the family was baked into.
      const frame = forms.material(f.species, f.shape).userData.impostor.uImpFrame.value;
      assert(Math.abs(frame.y - (f.row * 128 + 4) / 2816) < 1e-9, `row ${f.row} frame ${frame.y}`);
    }
    // Added forms get their own extent (a wider umbrella crown is not squeezed into its base form's frame).
    assert(forms.family(1, 3).fit.half > forms.family(1, 0).fit.half);
    // Cedars are not multiplied: their five rows keep the shared extents.
    for (let s = 0; s < 5; s++) assert.deepEqual(forms.family(0, s).fit, legacy.family(0, s).fit);
    calls.length = 0;
    forms.bake(stubRenderer());
    assert.deepEqual(calls, expected.map(f => `${f.species}/0/${f.shape}`));
  } finally { forms.dispose(); legacy.dispose(); materials.dispose(); }
});

test('per-tree width and brightness are the same at the near, middle and far-board tiers', () => {
  const terrain = { bounds: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 }, heightAt: () => 10, waterAt: () => 0, insideA: () => true };
  const raw = Array.from({ length: 24 }, (_, k) => ({
    id: k, x: 10 + (k % 6) * 14, z: (Math.floor(k / 6) - 2) * 14, yaw: 0.3 * k, height: 14, crown: 5,
    sourceSpecies: [0, 1, 2, 6][k % 4], tier: 0, variant: 0, tint: 0.2, phase: 0.2, lean: 0, rank: 0.1,
  }));
  const look = { forms: true, spread: 1 };
  const prepared = prepareVeg(raw, terrain, { look });
  const byPlace = new Map(prepared.active.map(i => [`${i.x},${i.z}`, i]));
  const view = buildKamakuraVeg(prepared, { wind, sunDir, renderer: stubRenderer(), look });
  const seen = new Set();
  try {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color();
    for (const x of [40, -60, -340]) {
      view.update({ position: { x, y: 12, z: 0 } }, true);
      for (const [key, set] of view.sets) {
        const level = Number(key.split('/')[2]);
        for (let k = 0; k < set.leaf.count; k++) {
          set.leaf.getMatrixAt(k, m); m.decompose(p, q, s);
          const item = byPlace.get(`${p.x},${p.z}`);
          assert(item, `no item at ${p.x},${p.z}`);
          const size = item.height / vegHeight(item.species, item.shape);
          assert(Math.abs(s.y - size) < 1e-4 && Math.abs(s.x - size * item.kzWidth) < 1e-4 && Math.abs(s.z - size * item.kzWidth) < 1e-4, `level ${level} scale`);
          set.leaf.getColorAt(k, c);
          for (let j = 0; j < 3; j++) assert(Math.abs(c.toArray()[j] - item.color[j] * item.kzGain) < 1e-5, `level ${level} colour`);
          seen.add(level);
        }
      }
    }
  } finally { view.dispose(); }
  assert.deepEqual([...seen].sort(), [0, 1, 2]);
});

test('kamakura-tree-forms.js stays pure (no Three.js, DOM, host RNG or clocks)', () => {
  const code = fs.readFileSync(new URL('../dist/valley/kamakura-tree-forms.js', import.meta.url), 'utf8')
    .replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const bad of [/from\s+'three/, /\bMath\.random\b/, /\bDate\.now\b/, /\bperformance\.now\b/, /\bdocument\./, /\bwindow\./, /\blocalStorage\b/]) {
    assert(!bad.test(code), `pure module uses ${bad}`);
  }
  assert.deepEqual(warpArray(null, 1, [1, 2, 3]), [1, 2, 3]);
});
