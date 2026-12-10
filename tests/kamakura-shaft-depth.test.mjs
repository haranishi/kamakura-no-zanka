// W2c-40: the sun shafts' light on a surface grows with its distance; &shaftdepth=0 gives main's final program.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { load } from './helpers/tree-modules.mjs';
import { postOptions } from '../dist/valley/kamakura-post.js';
import { SHAFT, SHAFT_DEPTH_M, lightFinalShader, shaftDepthEnabled } from '../dist/valley/kamakura-sky-fx.js';
const { POST_SHADERS } = await load('kamakura-post-view.js');
const digest = s => createHash('sha256').update(s).digest('hex');
// The options the post owner hands the final program (kamakura-post-view.js).
const opts = q => ({ ...postOptions(q), shaftdepth: shaftDepthEnabled(q) });

// Digests of main's final program (before W2c-40), with every effect on and with the mist off.
const MAIN = {
  '': '8e478182ba944a7af59d4e5db8bcc22699c75be779385d9e59df6f4ddd1a2001',
  '?mist=0': '4a9ad0b76f0c17c4266d61d97e52a2fa2d08d7862e11bbbbb44699673da8e319',
};

test('the flag is on unless shaftdepth=0', () => {
  assert.equal(shaftDepthEnabled(''), true);
  assert.equal(shaftDepthEnabled('?a=1&shaftdepth=0'), false);
});

test('shaftdepth=0 gives main\'s final program', () => {
  for (const [q, hash] of Object.entries(MAIN)) {
    const off = q ? `${q}&shaftdepth=0` : '?shaftdepth=0';
    assert.equal(digest(lightFinalShader(POST_SHADERS.final, opts(off))), hash, off);
  }
});

test('with the flag on, only the surface weight of the shafts changes', () => {
  const sky = SHAFT.sky.toFixed(2), depth = `1.-exp(-length(pointView)/${SHAFT_DEPTH_M.toFixed(1)})`;
  for (const q of Object.keys(MAIN)) {
    const on = lightFinalShader(POST_SHADERS.final, opts(q));
    const off = lightFinalShader(POST_SHADERS.final, opts(q ? `${q}&shaftdepth=0` : '?shaftdepth=0'));
    assert(on.includes(`(skyPixel?${sky}:${depth})`));
    assert.equal(on.replace(`(skyPixel?${sky}:${depth})`, `(skyPixel?${sky}:1.)`), off);
  }
  // Without shafts there is nothing to weigh.
  assert.equal(lightFinalShader(POST_SHADERS.final, opts('?shafts=0')), lightFinalShader(POST_SHADERS.final, opts('?shafts=0&shaftdepth=0')));
});

test('the weight: little on near ground, most of it on the far valley', () => {
  const w = d => 1 - Math.exp(-d / SHAFT_DEPTH_M);
  assert(w(60) < .06);
  assert(w(400) > .25 && w(400) < .35);
  assert(w(1500) > .7);
});
