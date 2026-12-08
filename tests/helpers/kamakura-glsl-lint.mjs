// Text checks for hand-written GLSL chunks (no GPU in Node): real hooks, balanced brackets, no reserved words,
// no integer literals (int/float mixing fails in WebGL), and every identifier declared somewhere in the chunks.
import assert from 'node:assert/strict';
import * as THREE from '../../dist/vendor/three.module.min.js';

export function expand(s) { return s.replace(/#include <(\w+)>/g, (_, name) => expand(THREE.ShaderChunk[name] ?? assert.fail('unknown shader hook ' + name))); }
export function balanced(s) {
  const stack = [];
  for (const c of s) { if ('({['.includes(c)) stack.push(c); if (')}]'.includes(c)) assert.equal(stack.pop(), '({['[')}]'.indexOf(c)]); }
  assert.equal(stack.length, 0);
}
export function glslLint(chunks, known) {
  balanced(chunks);
  assert.doesNotMatch(chunks, /\b(?:input|output|sample|filter|half|fixed|common|partition|active|smooth|flat|layout|centroid|patch|subroutine)\b/, 'reserved word');
  const code = chunks.replace(/^#.*$/gm, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /(?<![\w.])\d+(?![\w.])/, 'integer literal (int/float mixing)');
  const declared = new Set([...code.matchAll(/\b(?:float|vec[234]|KzHorsePose|KzSoldierPose|struct)\s+(\w+)/g)].map(m => m[1]));
  for (const m of code.matchAll(/\b(\w+)\s*\(/g)) declared.add(m[1]);
  for (const m of code.matchAll(/\b[A-Za-z_]\w*\b/g)) if (code[m.index - 1] !== '.') assert(known.has(m[0]) || declared.has(m[0]), 'undeclared ' + m[0]);
}
