import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { HOUSE_LOOK, validateHouseLook, houseLookOf, houseLookColors, houseLookResolved } from '../dist/valley/kamakura-house-look.js';
import { HOUSE2 } from '../dist/valley/kamakura-house-build.js';
import { HOUSE_AMBIENT, HOUSE_SURFACE } from '../dist/valley/kamakura-house-texture.js';
import { validateMeta } from '../dist/valley/kamakura-data.js';
import { fixture } from './helpers/kamakura-fixture.mjs';
import { THREE, loadHouseMaterials, loadHouseView } from './helpers/kamakura-house-view.mjs';
import { buildGlb } from '../tools/lib/glb.mjs';

const luminance = rgb => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
const avgResolved = pair => {
  const a = houseLookResolved(pair[0]), b = houseLookResolved(pair[1]);
  return [0, 1, 2].map(i => (a[i] + b[i]) / 2);
};

function compileShader(material, kind = 'standard') {
  const lib = THREE.ShaderLib[kind];
  const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
}

function checkGlslSafety(shader) {
  for (const source of [shader.vertexShader, shader.fragmentShader]) {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const stack = [], pairs = { ')': '(', ']': '[', '}': '{' };
    for (const ch of code) {
      if ('([{'.includes(ch)) stack.push(ch);
      else if (')]}'.includes(ch)) assert.equal(stack.pop(), pairs[ch]);
    }
    assert.equal(stack.length, 0);
    let pp = 0;
    for (const line of code.split('\n')) {
      if (/^\s*#\s*if(?:def|ndef)?\b/.test(line)) pp++;
      if (/^\s*#\s*endif\b/.test(line)) assert(--pp >= 0);
    }
    assert.equal(pp, 0);
    assert(!/--\s*\d|\b\d+(?:\.\d+)?(?:float|vec[234]|int)\b/.test(code));
    assert(!/\b(?:attribute|varying|uniform|float|int|vec[234]|bool)\s+(?:input|output|sample|filter|common|partition|active|namespace|patch|resource)\b/.test(code));
  }
}

// Compiles each material's shaders with glslc (as tests/kamakura-dusk.test.mjs does); null when glslc is absent.
async function glslcCompile(materials) {
  const { spawnSync } = await import('node:child_process');
  if (spawnSync('glslc', ['--version']).error?.code === 'ENOENT') return null;
  const { tmpdir } = await import('node:os');
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'houselook-glsl-'));
  const expand = s => s.replace(/#include <(\w+)>/g, (_, k) => expand(THREE.ShaderChunk[k]));
  const prefix = (stage, instanced) => `#version 310 es
      precision highp float;precision highp int;
      #define varying ${stage === 'vert' ? 'out' : 'in'}
      #define attribute in
      #define texture2D texture
      #define textureCube texture
      #define texture2DGradEXT textureGrad
      #define texture2DLodEXT textureLod
      #define TEXTURE_LOD_EXT
      #define HIGH_PRECISION
      #define USE_COLOR
      ${instanced ? '#define USE_INSTANCING\n#define USE_INSTANCING_COLOR\n' : ''}
      #define OPAQUE
      uniform mat4 modelMatrix,modelViewMatrix,projectionMatrix,viewMatrix;
      uniform mat3 normalMatrix;uniform vec3 cameraPosition;uniform bool isOrthographic;
      ${stage === 'vert' ? `in vec3 position,normal,color${instanced ? ',instanceColor;in mat4 instanceMatrix' : ''};in vec2 uv;` : 'out vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\nvec4 linearToOutputTexel(vec4 v){return v;}'}
    `;
  let stages = 0;
  try {
    for (const m of materials) {
      const sh = compileShader(m);
      const instanced = !m.customProgramCacheKey().includes('-housefar-');
      for (const [prop, stage] of [['vertexShader', 'vert'], ['fragmentShader', 'frag']]) {
        const defs = Object.entries(m.defines ?? {}).map(([k, v]) => `#define ${k} ${v}`).join('\n');
        let code = prefix(stage, instanced) + defs + '\n' + expand(sh[prop]);
        code = code.replace(/\baverage\b/g, 'threeAverage').replace(/\bNUM_\w+\b/g, n => ['NUM_DIR_LIGHTS', 'NUM_DIR_LIGHT_SHADOWS'].includes(n) ? '1' : '0');
        code = code.replace(/#pragma unroll_loop_start\s+for \( int i = (\d+); i < (\d+); i \+\+ \) \{([\s\S]+?)\}\s+#pragma unroll_loop_end/g, (_, a, b, body) => {
          let s = ''; for (let i = +a; i < +b; i++) s += body.replace(/\[\s*i\s*\]/g, '[ ' + i + ' ]').replace(/UNROLLED_LOOP_INDEX/g, String(i)); return s;
        });
        const file = path.join(dir, 'shader.' + stage);
        await fs.writeFile(file, code);
        const res = spawnSync('glslc', ['--target-env=opengl', '-fauto-bind-uniforms', '-fauto-map-locations', '-fshader-stage=' + stage, file, '-o', path.join(dir, 'shader.spv')], { encoding: 'utf8' });
        assert.equal(res.status, 0, `${m.customProgramCacheKey()} ${stage}: ${res.stderr}`);
        stages++;
      }
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  return stages;
}

test('validateHouseLook and houseLookOf handle missing values, defaults, query off and out-of-range errors', () => {
  assert.equal(validateHouseLook(undefined), undefined);
  assert.equal(houseLookOf(undefined), null);
  assert.equal(houseLookOf({}), null);
  assert.equal(houseLookOf({ house_look: { roofs: true, vary: 1.6 } }, '?houselook=0'), null);
  assert.equal(houseLookOf({ house_look: { roofs: true, vary: 1.6 } }, '?a=1&houselook=0&b=2'), null);

  assert.deepEqual(houseLookOf({ house_look: {} }), { roofs: true, vary: 1 });
  assert.deepEqual(houseLookOf({ house_look: { roofs: false } }), { roofs: false, vary: 1 });
  assert.deepEqual(houseLookOf({ house_look: { vary: 1 } }), { roofs: true, vary: 1 });
  assert.deepEqual(houseLookOf({ house_look: { vary: 3 } }), { roofs: true, vary: 3 });
  assert.deepEqual(houseLookOf({ house_look: { roofs: true, vary: 1.6 } }, '?houselook=1'), { roofs: true, vary: 1.6 });

  for (const bad of [
    null, [], 1, 'true',
    { extra: 1 }, { roofs: 'true' }, { roofs: 1 },
    { vary: 0.99 }, { vary: 3.01 }, { vary: NaN }, { vary: Infinity }, { vary: '1.6' },
  ]) {
    assert.throws(() => validateHouseLook(bad), RangeError);
  }

  const meta = fixture({ width: 2, height: 2 }).meta;
  assert.equal(validateMeta(meta), meta);
  assert.equal(validateMeta({ ...meta, house_look: { roofs: true, vary: 1.6 } }).house_look.vary, 1.6);
  assert.throws(() => validateMeta({ ...meta, house_look: { vary: 5 } }), RangeError);
});

test('houseLookColors resolves distinct thatch/planks/reed roofs and walls, and returns null for unknown or plaster', () => {
  const thatch = houseLookColors({ roof: { key: 'thatch' }, wall: { key: 'siding' } });
  const planks = houseLookColors({ roof: { key: 'planks' }, wall: { key: 'brown_planks' } });
  const reed = houseLookColors({ roof: { key: 'reed' }, wall: { key: 'plaster' } });
  const unknown = houseLookColors({ roof: { key: 'slate' }, wall: { key: 'mud' } });
  const empty = houseLookColors({});

  assert(thatch.roof && planks.roof && reed.roof);
  assert.notDeepEqual(thatch.roof, planks.roof);
  assert.notDeepEqual(thatch.roof, reed.roof);
  assert.notDeepEqual(planks.roof, reed.roof);

  assert(thatch.wall && planks.wall);
  assert.notDeepEqual(thatch.wall, planks.wall);
  assert.equal(reed.wall, null);
  assert.deepEqual(unknown, { roof: null, wall: null });
  assert.deepEqual(empty, { roof: null, wall: null });
  assert.deepEqual(houseLookColors(null), { roof: null, wall: null });
});

test('resolved luminance: thatch >= 2x siding, planks <= 0.55x thatch, the newest roof keeps its hue under the colour cap, and one village runs from dark old thatch to bright new', () => {
  const thatchY = luminance(avgResolved(HOUSE_LOOK.roofs.thatch));
  const planksY = luminance(avgResolved(HOUSE_LOOK.roofs.planks));
  const sidingY = luminance(avgResolved(HOUSE_LOOK.walls.siding));

  assert(thatchY >= sidingY * 2, `thatch luminance ${thatchY} should be >= 2x siding ${sidingY}`);
  assert(planksY <= thatchY * 0.55, `planks luminance ${planksY} should be <= 0.55x thatch ${thatchY}`);

  // New thatch beside new siding, the pair a fresh house shows: the roof is twice as bright as the wall.
  const newThatchY = luminance(houseLookResolved(HOUSE_LOOK.roofs.thatch[0])), newSidingY = luminance(houseLookResolved(HOUSE_LOOK.walls.siding[0]));
  assert(newThatchY >= newSidingY * 2, `new thatch ${newThatchY} should be >= 2x new siding ${newSidingY}`);
  // [new, old]: the new colour is the brighter one, and the newest roof is also the brightest house (+12%, the plain spread a
  // look roof keeps). Even there green stays under the 0.45 cap and red is at most 3% over it, so the roofs keep their hue.
  for (const key of ['thatch', 'planks', 'reed']) {
    const [fresh, old] = HOUSE_LOOK.roofs[key].map(c => houseLookResolved(c, 1.5, Infinity));
    assert(luminance(fresh) > luminance(old), key);
    const top = fresh.map(v => v * 1.12);
    assert(top[1] < 0.45 && top[0] <= 0.45 * 1.03, `${key} at its brightest: ${top}`);
  }
  // The roofs of one village: the oldest and darkest thatch against the newest and brightest.
  const [freshT, oldT] = HOUSE_LOOK.roofs.thatch.map(c => luminance(houseLookResolved(c)));
  assert(freshT * 1.12 >= oldT * 0.88 * 1.6, `thatch range ${oldT * 0.88} .. ${freshT * 1.12}`);
});

test('the numbers the colours were chosen against are the finish the houses still have', async () => {
  // houseLookResolved repeats the finish by hand (x1.5, capped at 0.45, 92% of the table colour), and the checks above use
  // +-12% for the brightest and darkest house. If the finish moves, the table colours must be chosen again.
  assert.equal(HOUSE_AMBIENT.gain, 1.5); assert.equal(HOUSE2.colorCap, 0.45); assert.equal(HOUSE_SURFACE.brightness, 0.12);
  assert.deepEqual(houseLookResolved([0.2, 0.2, 0.2]), houseLookResolved([0.2, 0.2, 0.2], HOUSE_AMBIENT.gain, HOUSE2.colorCap));
  const { createHouseMaterial, createHouseTextures } = await loadHouseMaterials();
  const texture = await createHouseTextures({ parts: true }), base = new THREE.MeshStandardMaterial({ color: 0x6b5842 });
  try {
    const m = createHouseMaterial(base, { texture, parts: true, look: { roofs: true, vary: 1.6 }, lookKind: { roof: { key: 'thatch' }, wall: { key: 'siding' } } });
    const fragment = compileShader(m).fragmentShader;
    assert.equal(fragment.split('hc=mix(diffuseColor.rgb,target,.92);').length - 1, 1);
    assert.equal(fragment.split('min(vec3(.45),max(vec3(0.0),hc*').length - 1, 1);
    m.dispose();
  } finally { texture.dispose(); base.dispose(); }
});

test('look=null matches omitted look character-for-character on createHouseMaterial and createHouse2Material', async () => {
  const { createHouseMaterial, createHouse2Material, createHouseTextures } = await loadHouseMaterials();
  const texture = await createHouseTextures({ parts: true });
  const base = new THREE.MeshStandardMaterial({ color: 0x6b5842 });
  const frame = { floor: 0.3, wallHeight: 2.7, eave: 3, top: 5, roofThatch: true, roofKey: 'thatch', wallKey: 'siding' };

  try {
    // Recorded on main before the look was added (W2c-33b). Comparing the two calls below with each other would pass even if
    // both had changed; these fingerprints say the shader of a map without meta.house_look is the one main had.
    // A change meant for every map's houses must record new ones.
    const fingerprint = sh => createHash('sha256').update(sh.vertexShader + '\n@@\n' + sh.fragmentShader).digest('hex').slice(0, 16);
    const LEGACY = { true: 'e1d292f7ac441f73', false: '65547223edeba0d0', house2: '3f87f1fff73b4bbf' };
    for (const parts of [true, false]) {
      for (const facilityRole of [null, 2]) {
        const a = createHouseMaterial(base, { texture, parts, facilityRole });
        const b = createHouseMaterial(base, { texture, parts, facilityRole, look: null });
        const sa = compileShader(a), sb = compileShader(b);
        assert.equal(fingerprint(sa), LEGACY[parts], `house shader without a look changed (parts ${parts}, role ${facilityRole})`);
        assert.equal(Object.keys(a.userData.houseUniforms).length, 29);
        assert.equal(sa.vertexShader, sb.vertexShader);
        assert.equal(sa.fragmentShader, sb.fragmentShader);
        assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
        assert.deepEqual(Object.keys(a.userData.houseUniforms), Object.keys(b.userData.houseUniforms));
        a.dispose(); b.dispose();
      }
    }

    // Facilities remain untouched even when look is passed.
    const fBase = createHouseMaterial(base, { texture, parts: true, facilityRole: 2 });
    const fLook = createHouseMaterial(base, { texture, parts: true, facilityRole: 2, look: { roofs: true, vary: 1.6 }, lookKind: { roof: { key: 'planks' }, wall: { key: 'siding' } } });
    assert.equal(compileShader(fBase).fragmentShader, compileShader(fLook).fragmentShader);
    assert.equal(fBase.customProgramCacheKey(), fLook.customProgramCacheKey());
    assert.deepEqual(Object.keys(fBase.userData.houseUniforms), Object.keys(fLook.userData.houseUniforms));
    fBase.dispose(); fLook.dispose();

    const h2a = createHouse2Material(base, { texture, constants: HOUSE2, frame });
    const h2b = createHouse2Material(base, { texture, constants: HOUSE2, frame, look: null });
    const sh2a = compileShader(h2a), sh2b = compileShader(h2b);
    assert.equal(fingerprint(sh2a), LEGACY.house2, 'house2 shader without a look changed');
    assert.equal(Object.keys(h2a.userData.house2Uniforms).length, 15);
    assert.equal(sh2a.vertexShader, sh2b.vertexShader);
    assert.equal(sh2a.fragmentShader, sh2b.fragmentShader);
    assert.equal(h2a.customProgramCacheKey(), h2b.customProgramCacheKey());
    assert.deepEqual(Object.keys(h2a.userData.house2Uniforms), Object.keys(h2b.userData.house2Uniforms));
    h2a.dispose(); h2b.dispose();
  } finally {
    texture.dispose();
    base.dispose();
  }
});

test('look differentiates roof colours and cache keys across materials, house2 and house-far', async t => {
  const { createHouseMaterial, createHouse2Material, createHouseTextures, house2DitherMaterial } = await loadHouseMaterials();
  const texture = await createHouseTextures({ parts: true });
  const base = new THREE.MeshStandardMaterial({ color: 0x6b5842 });
  const look = { roofs: true, vary: 1.6 };

  try {
    const plain = createHouseMaterial(base, { texture, parts: true });
    const mThatch = createHouseMaterial(base, { texture, parts: true, look, lookKind: { roof: { key: 'thatch' }, wall: { key: 'siding' } } });
    const mPlanks = createHouseMaterial(base, { texture, parts: true, look, lookKind: { roof: { key: 'planks' }, wall: { key: 'brown_planks' } } });
    const mNoParts = createHouseMaterial(base, { texture, parts: false, look, lookKind: { roof: { key: 'reed' }, wall: { key: 'plaster' } } });

    assert.notEqual(mThatch.customProgramCacheKey(), plain.customProgramCacheKey());
    assert.notDeepEqual(
      mThatch.userData.houseUniforms.houseLookRoofNew.value.toArray(),
      mPlanks.userData.houseUniforms.houseLookRoofNew.value.toArray()
    );
    assert.notDeepEqual(
      mThatch.userData.houseUniforms.houseLookWallNew.value.toArray(),
      mPlanks.userData.houseUniforms.houseLookWallNew.value.toArray()
    );
    assert.equal(mThatch.userData.houseUniforms.houseLookPlank.value, 0);
    assert.equal(mPlanks.userData.houseUniforms.houseLookPlank.value, 1);
    assert.equal(mThatch.userData.houseUniforms.houseLookVary.value, 1.6);
    assert.equal(mNoParts.userData.houseUniforms.houseLookWallOn.value, 0);

    for (const m of [mThatch, mPlanks, mNoParts]) {
      const sh = compileShader(m);
      checkGlslSafety(sh);
      // Each look edit must land: a silent no-op replace would leave the old colour with no error.
      for (const [token, count] of [['uniform float houseLookRoofOn', 1], ['float hLookPlankU = hRoofUV.x', 1], ['vec3 hLookWall = mix(', 1],
        // old (seed 0) to new (seed 1): the same seed makes the house brighter, so the newest roof is the brightest
        ['vec3 hLookRoof = mix(houseLookRoofOld, houseLookRoofNew, vHouseRandom.x);', 1],
        // the look colour stands in for both old roof colours, and neither old line is left as it was
        ['target = mix(target,hLookRoofOn > 0.5 ? hLookRoof : mix(house_roof,house_oldRoof,vHouseRandom.x),roof);', 1],
        ['target=mix(target,hLookRoofOn > 0.5 ? hLookRoof : mix(house_thatch,house_oldThatch,vHouseRandom.x),roof);', 1],
        ['target = mix(target,mix(house_roof,house_oldRoof,vHouseRandom.x),roof);', 0], ['target=mix(target,mix(house_thatch,house_oldThatch,vHouseRandom.x),roof);', 0],
        // the map's spread widens the walls and the hue; a roof with a look colour keeps the plain spread
        ['*mix(houseLookVary,1.0,roof*hLookRoofOn);', 1], ['*houseLookVary;', 1], ['aged *= mix(mix(1.0, hLookWallMul', 1]]) {
        assert.equal(sh.fragmentShader.split(token).length - 1, count, token);
      }
    }

    const frameT = { floor: 0.3, wallHeight: 2.7, eave: 3, top: 5, roofThatch: true, roofKey: 'thatch', wallKey: 'siding' };
    const frameP = { floor: 0.3, wallHeight: 2.7, eave: 3, top: 5, roofThatch: false, roofKey: 'planks', wallKey: 'brown_planks' };
    const h2Plain = createHouse2Material(base, { texture, constants: HOUSE2, frame: frameT });
    const h2T = createHouse2Material(base, { texture, constants: HOUSE2, frame: frameT, look });
    const h2P = createHouse2Material(base, { texture, constants: HOUSE2, frame: frameP, look });

    assert.notEqual(h2T.customProgramCacheKey(), h2Plain.customProgramCacheKey());
    assert.notDeepEqual(
      h2T.userData.house2Uniforms.house2LookRoofNew.value.toArray(),
      h2P.userData.house2Uniforms.house2LookRoofNew.value.toArray()
    );
    assert.equal(h2T.userData.house2Uniforms.house2LookPlank.value, 0);
    assert.equal(h2P.userData.house2Uniforms.house2LookPlank.value, 1);
    assert.equal(h2T.userData.house2Uniforms.house2LookVary.value, 1.6);
    for (const m of [h2T, h2P]) {
      const sh = compileShader(m);
      checkGlslSafety(sh);
      assert.equal(sh.vertexShader.split('vHouse2ScaleY=h2scale.y;').length - 1, 1);
      for (const [token, count] of [['uniform vec2 house2RoofBand;', 1], ['vec3 h2lookWall=mix(', 1], ['float h2lookPlankU=', 1], ['*house2LookVary;', 4],
        ['mix(house2LookRoofOld,house2LookRoofNew,vHouse2Seed.x)', 2], ['mix(house2LookRoofNew,house2LookRoofOld,', 0],
        ['vec3 h2legacyRoof=', 1], ['float h2hueAngle=', 1], ['h2mean=h2mean*cos(h2hueAngle)', 1], ['if(h2roof)h2color*=h2lookRoofMul;', 1]]) {
        assert.equal(sh.fragmentShader.split(token).length - 1, count, token);
      }
    }
    const stages = await glslcCompile([mThatch, mPlanks, mNoParts, house2DitherMaterial(h2T, true, null), house2DitherMaterial(h2P, true, null)]);
    t.diagnostic(stages === null ? 'glslc not installed; static checks passed' : JSON.stringify({ compiledMaterialStages: stages }));
    plain.dispose(); mThatch.dispose(); mPlanks.dispose(); mNoParts.dispose();
    h2Plain.dispose(); h2T.dispose(); h2P.dispose();
  } finally {
    texture.dispose();
    base.dispose();
  }
});

test('house-far carries per-kind look colours and &houselook=0 restores exact legacy shaders', async t => {
  const { buildKamakuraHouses } = await loadHouseView();
  const source = new Float32Array([
    -2,-1,-4, 2,-1,-4, 2,-1,4, -2,-1,4,
    -2,3,-4, 2,3,-4, 2,3,4, -2,3,4,
    -3,3,-5, 3,3,-5, 3,3,5, -3,3,5,
    0,6,-5, 0,6,5,
  ]);
  const roofIndices = new Uint16Array([8,11,13, 8,13,12, 12,13,10, 12,10,9]);
  const bin = Buffer.concat([Buffer.from(source.buffer), Buffer.from(roofIndices.buffer)]);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [{ name: 'townhouse', mesh: 0 }, { name: 'cottage', mesh: 0 }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: source.byteLength },
      { buffer: 0, byteOffset: source.byteLength, byteLength: roofIndices.byteLength },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: source.length / 3, type: 'VEC3', min: [-3, -1, -5], max: [3, 6, 5] },
      { bufferView: 1, componentType: 5123, count: roofIndices.length, type: 'SCALAR' },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.21, 0.17, 0.13, 1], roughnessFactor: 0.8 } }],
  };
  const glb = buildGlb({ json, bin });
  const makeHouses = () => ({
    kit: glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength),
    catalog: { count_by_kind: { townhouse: 1, cottage: 1 } },
    kinds: new Map([
      [0, { index: 0, node: 'townhouse', bbox_min: [-3, -5, -1], bbox_max: [3, 5, 6], triangles: 4, roof: { key: 'planks' }, wall: { key: 'siding' } }],
      [1, { index: 1, node: 'cottage', bbox_min: [-3, -5, -1], bbox_max: [3, 5, 6], triangles: 4, roof: { key: 'thatch' }, wall: { key: 'brown_planks' } }],
    ]),
    instances: [
      { id: 0, kind: 0, matrix: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] },
      { id: 1, kind: 1, matrix: [1,0,0,0, 0,1,0,0, 0,0,1,0, 30,0,0,1] },
    ],
  });

  const sceneLook = new THREE.Scene(), sceneOff = new THREE.Scene(), sceneNone = new THREE.Scene();
  const terrainWithMeta = { heightAt: () => 0, meta: { house_look: { roofs: true, vary: 1.6 } } };
  const terrainPlain = { heightAt: () => 0, meta: {} };

  const viewLook = await buildKamakuraHouses(makeHouses(), terrainWithMeta, sceneLook, { search: '' });
  const viewOff = await buildKamakuraHouses(makeHouses(), terrainWithMeta, sceneOff, { search: '?houselook=0' });
  const viewNone = await buildKamakuraHouses(makeHouses(), terrainPlain, sceneNone, { search: '' });

  try {
    const farPos = { x: -1500, y: 200, z: 0 };
    for (const [v, s] of [[viewLook, sceneLook], [viewOff, sceneOff], [viewNone, sceneNone]]) {
      v.update(farPos); s.onAfterRender();
      for (let i = 0; i < 20; i++) v.update(farPos);
    }
    const farLookMesh = sceneLook.getObjectByName('house-far');
    const farOffMesh = sceneOff.getObjectByName('house-far');
    const farNoneMesh = sceneNone.getObjectByName('house-far');
    assert(farLookMesh && farOffMesh && farNoneMesh);

    const sLook = compileShader(farLookMesh.material);
    const sOff = compileShader(farOffMesh.material);
    const sNone = compileShader(farNoneMesh.material);
    checkGlslSafety(sLook);

    assert.equal(sOff.vertexShader, sNone.vertexShader);
    assert.equal(sOff.fragmentShader, sNone.fragmentShader);
    assert.equal(farOffMesh.material.customProgramCacheKey(), farNoneMesh.material.customProgramCacheKey());
    assert.notEqual(farLookMesh.material.customProgramCacheKey(), farNoneMesh.material.customProgramCacheKey());

    const roofArr = farLookMesh.material.userData.houseUniforms.houseLookRoofNew.value;
    assert.equal(roofArr.length, 2);
    assert.equal(roofArr[0].w, 2); // planks
    assert.equal(roofArr[1].w, 1); // thatch
    assert.notDeepEqual(roofArr[0].toArray().slice(0, 3), roofArr[1].toArray().slice(0, 3));

    // Every kind carries the same table in all three ways of drawing (model/simplified, house2, house-far).
    const nearPos = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 60; i++) viewLook.update(nearPos);
    const materials = [];
    sceneLook.traverse(o => {
      if (o.material && !o.material.isMeshBasicMaterial && !materials.includes(o.material)) materials.push(o.material);
    });
    const kinds = makeHouses().kinds;
    const keyOfRoof = new Map([...kinds.values()].map(k => [k.index, k.roof.key]));
    const near = materials.filter(m => m.userData.houseUniforms && !Array.isArray(m.userData.houseUniforms.houseLookRoofNew?.value));
    const house2 = materials.filter(m => m.userData.house2Uniforms);
    assert(near.length >= 2 && house2.length >= 2, `expected near and house2 materials for both kinds (${near.length}, ${house2.length})`);
    for (const m of near) {
      const u = m.userData.houseUniforms, kind = kinds.get(u.houseKind.value), colors = houseLookColors(kind);
      assert.deepEqual(u.houseLookRoofNew.value.toArray(), [...colors.roof[0]]);
      assert.deepEqual(u.houseLookRoofOld.value.toArray(), [...colors.roof[1]]);
      assert.deepEqual(u.houseLookWallNew.value.toArray(), [...colors.wall[0]]);
      assert.deepEqual(u.houseLookWallOld.value.toArray(), [...colors.wall[1]]);
      assert.equal(u.houseLookVary.value, 1.6);
    }
    const nearRoofs = new Set(near.map(m => m.userData.houseUniforms.houseLookRoofNew.value.toArray().join()));
    for (const m of house2) {
      const u = m.userData.house2Uniforms;
      assert.equal(u.house2LookRoofOn.value, 1);
      assert(nearRoofs.has(u.house2LookRoofNew.value.toArray().join()), 'house2 roof colour comes from the same table');
      assert.equal(u.house2LookVary.value, 1.6);
    }
    const far = farLookMesh.material.userData.houseUniforms;
    for (const [index, key] of keyOfRoof) {
      const colors = houseLookColors(kinds.get(index));
      assert.deepEqual(far.houseLookRoofNew.value[index].toArray().slice(0, 3), [...colors.roof[0]], key);
      assert.deepEqual(far.houseLookRoofOld.value[index].toArray(), [...colors.roof[1]], key);
      assert.deepEqual(far.houseLookWallNew.value[index].toArray().slice(0, 3), [...colors.wall[0]], key);
      assert.equal(far.houseLookWallNew.value[index].w, 1);
    }

    // Optional glslc verification of all house-look shader paths (near, house2, house-far).
    const stages = await glslcCompile(materials);
    if (stages === null) t.diagnostic('glslc not installed; static checks passed');
    else {
      assert(materials.length >= 3, 'expected near, house2 and far materials');
      t.diagnostic(JSON.stringify({ compiledHouseLookStages: stages }));
    }
  } finally {
    viewLook.dispose();
    viewOff.dispose();
    viewNone.dispose();
  }
});

test('look replacements are all or nothing: one missing target leaves the shader as it was and says so', async () => {
  const { applyLookSwaps } = await loadHouseMaterials();
  const make = () => ({ vertexShader: 'A; B;', fragmentShader: 'C; D; C2;' });
  const done = make();
  assert.equal(applyLookSwaps(done, 'near', [['vertexShader', 'A;', 'A; a;'], ['fragmentShader', 'D;', 'D; d;'], ['fragmentShader', 'C2;', 'c2;']]), true);
  assert.deepEqual(done, { vertexShader: 'A; a; B;', fragmentShader: 'C; D; d; c2;' });
  const kept = make(), said = [], error = console.error;
  console.error = (...a) => said.push(a.join(' '));
  try {
    // The first two targets exist; the third does not, so not even the first two are applied.
    assert.equal(applyLookSwaps(kept, 'far', [['vertexShader', 'A;', 'A; a;'], ['fragmentShader', 'D;', 'D; d;'], ['fragmentShader', 'missing target;', 'x']]), false);
  } finally { console.error = error; }
  assert.deepEqual(kept, make());
  assert.equal(said.length, 1); assert(said[0].includes('far') && said[0].includes('missing target;'));
});

test('a map with more house kinds than the far batch can carry keeps the old far colours', async () => {
  const { buildKamakuraHouses } = await loadHouseView();
  const source = new Float32Array([-2,-1,-4, 2,-1,-4, 2,-1,4, -2,-1,4, -2,3,-4, 2,3,-4, 2,3,4, -2,3,4, -3,3,-5, 3,3,-5, 3,3,5, -3,3,5, 0,6,-5, 0,6,5]);
  const roofIndices = new Uint16Array([8,11,13, 8,13,12, 12,13,10, 12,10,9]);
  const bin = Buffer.concat([Buffer.from(source.buffer), Buffer.from(roofIndices.buffer)]);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }], nodes: [{ name: 'townhouse', mesh: 0 }, { name: 'cottage', mesh: 0 }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: source.byteLength }, { buffer: 0, byteOffset: source.byteLength, byteLength: roofIndices.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: source.length / 3, type: 'VEC3', min: [-3, -1, -5], max: [3, 6, 5] }, { bufferView: 1, componentType: 5123, count: roofIndices.length, type: 'SCALAR' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.21, 0.17, 0.13, 1], roughnessFactor: 0.8 } }],
  };
  const glb = buildGlb({ json, bin });
  const houses = top => ({
    kit: glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), catalog: { count_by_kind: { townhouse: 1, cottage: 1 } },
    kinds: new Map([
      [0, { index: 0, node: 'townhouse', bbox_min: [-3, -5, -1], bbox_max: [3, 5, 6], triangles: 4, roof: { key: 'planks' }, wall: { key: 'siding' } }],
      [top, { index: top, node: 'cottage', bbox_min: [-3, -5, -1], bbox_max: [3, 5, 6], triangles: 4, roof: { key: 'thatch' }, wall: { key: 'brown_planks' } }],
    ]),
    instances: [{ id: 0, kind: 0, matrix: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] }, { id: 1, kind: top, matrix: [1,0,0,0, 0,1,0,0, 0,0,1,0, 30,0,0,1] }],
  });
  const terrain = { heightAt: () => 0, meta: { house_look: { roofs: true, vary: 1.6 } } }, far = { x: -1500, y: 200, z: 0 };
  const warned = [], warn = console.warn;
  console.warn = (...a) => warned.push(a.join(' '));
  try {
    for (const [top, carried] of [[63, true], [64, false]]) {
      const scene = new THREE.Scene(), view = await buildKamakuraHouses(houses(top), terrain, scene, { search: '' });
      try {
        view.update(far); scene.onAfterRender(); for (let i = 0; i < 20; i++) view.update(far);
        const uniforms = scene.getObjectByName('house-far').material.userData.houseUniforms;
        assert.equal(Array.isArray(uniforms.houseLookRoofNew?.value) && uniforms.houseLookRoofNew.value.length === top + 1, carried, `top kind ${top}`);
        if (!carried) assert(!compileShader(scene.getObjectByName('house-far').material).fragmentShader.includes('houseLookRoofNew['));
      } finally { view.dispose(); }
    }
  } finally { console.warn = warn; }
  assert.equal(warned.filter(w => w.includes('too many house kinds')).length, 1);
});
