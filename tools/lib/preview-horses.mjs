// Orthographic SVG previews for horses, loads, mounted warriors, gait sheets, foot soldiers and far LODs.
import fs from 'node:fs/promises';
import path from 'node:path';
import * as THREE from '../../dist/vendor/three.module.min.js';
import { HORSES, HORSE_LOADS, horsePose, applyHorsePosePoint } from '../../dist/valley/kamakura-horses.js';
import { SOLDIERS, SOLDIER_KINDS, soldierPose, applySoldierPosePoint, soldierShows } from '../../dist/valley/kamakura-soldiers.js';
import { horseGeometry, horseLoadGeometry, horseRiderGeometry, horseFarExtraGeometry } from '../../dist/valley/kamakura-horses-kit.js';
import { soldierGeometry, FIGURE_ART } from '../../dist/valley/kamakura-figure-kit.js';

const srgb = v => { const c = Math.max(0, Math.min(1, v)); return c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055; };
const rgbStr = c => `rgb(${Math.round(srgb(c[0]) * 255)},${Math.round(srgb(c[1]) * 255)},${Math.round(srgb(c[2]) * 255)})`;
const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const VIEWS = {
  side: [1, 0, 0],        // looks from +x toward origin: horse facing -z faces RIGHT!
  front: [0, 0, -1],      // looks from -z toward origin: straight at horse/soldier face!
  top: [0, 1, 0],         // looks from +y down!
  oblique: [.82, .42, -.68], // front-right three-quarter view!
};

function triCount(g) { return (g.index ? g.index.count : g.attributes.position.count) / 3; }

// Extract triangles from a posed BufferGeometry into { pos: Float32Array, col: Float32Array } (non-indexed).
function poseHorseTriangles(g, pose, coatHex, led = false) {
  const p = g.attributes.position, c = g.attributes.color, part = g.attributes.aHorsePart;
  const ix = g.index?.array;
  const n = ix ? ix.length : p.count;
  const coat = new THREE.Color(coatHex);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const out = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    const vi = ix ? ix[i] : i;
    const pid = Math.round(part.getX(vi)), mask = part.getY(vi);
    applyHorsePosePoint(p.getX(vi), p.getY(vi), p.getZ(vi), pid, pose, out, led ? 1 : 0);
    pos[i * 3] = out.x; pos[i * 3 + 1] = out.y; pos[i * 3 + 2] = out.z;
    const cr = c.getX(vi), cg = c.getY(vi), cb = c.getZ(vi);
    col[i * 3] = cr * (1 - mask) + cr * coat.r * mask;
    col[i * 3 + 1] = cg * (1 - mask) + cg * coat.g * mask;
    col[i * 3 + 2] = cb * (1 - mask) + cb * coat.b * mask;
  }
  return { pos, col };
}

// CPU mirrors of the horses view shader (kamakura-horses-view.js): pack tags shown for a load, rider parts, lean about the hip.
const loadShown = (tag, load) => tag === 0 ? load >= 1 && load <= 3 : tag === 1 ? load === 1 || load === 2 : tag === 2 ? load === 2 : load === 3;
function poseLoadTriangles(g, pose, load = null) {
  const p = g.attributes.position, c = g.attributes.color, t = g.attributes.aLoadTag;
  const ix = g.index?.array;
  const n = ix ? ix.length : p.count;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const out = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    const vi = ix ? ix[i] : i;
    if (load !== null && !loadShown(Math.round(t.getX(vi)), load)) continue;
    applyHorsePosePoint(p.getX(vi), p.getY(vi), p.getZ(vi), 0, pose, out, 0);
    pos[i * 3] = out.x; pos[i * 3 + 1] = out.y; pos[i * 3 + 2] = out.z;
    col[i * 3] = c.getX(vi); col[i * 3 + 1] = c.getY(vi); col[i * 3 + 2] = c.getZ(vi);
  }
  return { pos, col };
}

function poseRiderTriangles(g, pose, laceHex, { rider = true, crest = true, detail = true, attr = 'aFigurePart', load = HORSE_LOADS.saddle } = {}) {
  const p = g.attributes.position, c = g.attributes.color, fp = g.attributes[attr];
  const ix = g.index?.array;
  const n = ix ? ix.length : p.count;
  const lace = new THREE.Color(laceHex);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const piv = FIGURE_ART.riderHipPivot;
  const out = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    const vi = ix ? ix[i] : i;
    let pid = fp.getX(vi), mask = fp.getY(vi), det = fp.getZ(vi);
    if (attr === 'aExtraTag') {
      if (pid < 9.5) { if (!loadShown(Math.round(pid), load)) continue; pid = -1; mask = 0; }
      else pid -= 10;
    }
    pid = Math.round(pid);
    if (pid === 6 && load !== HORSE_LOADS.saddle) continue;
    if (pid >= 0 && pid <= 5 && !rider) continue;
    if (pid === 3 && !crest) continue;
    if (pid >= 0 && pid <= 5 && det > .5 && !detail) continue;
    let x = p.getX(vi), y = p.getY(vi), z = p.getZ(vi);
    if (pid >= 1 && pid <= 5) {
      const dy = y - piv[1], dz = z - piv[2], ca = Math.cos(-pose.riderLean), sa = Math.sin(-pose.riderLean);
      y = piv[1] + dy * ca - dz * sa;
      z = piv[2] + dy * sa + dz * ca;
    }
    applyHorsePosePoint(x, y, z, 0, pose, out, 0);
    pos[i * 3] = out.x; pos[i * 3 + 1] = out.y; pos[i * 3 + 2] = out.z;
    const m = Math.abs(mask - 1) < .5 ? 1 : 0;
    const cr = c.getX(vi), cg = c.getY(vi), cb = c.getZ(vi);
    col[i * 3] = cr * (1 - m + lace.r * m);
    col[i * 3 + 1] = cg * (1 - m + lace.g * m);
    col[i * 3 + 2] = cb * (1 - m + lace.b * m);
  }
  return { pos, col };
}

// CPU mirror of the soldiers view shader: equipment per kind, scout hat, lacing tint, pose.
function poseSoldierTriangles(g, kind, poseName, tintHex, cape = false) {
  const p = g.attributes.position, c = g.attributes.color, sp = g.attributes.aSoldierPart;
  const ix = g.index?.array;
  const n = ix ? ix.length : p.count;
  const tint = new THREE.Color(tintHex), strawHat = new THREE.Color(SOLDIERS.scoutHat);
  const pose = soldierPose(kind, poseName, 0, 0);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const out = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    const vi = ix ? ix[i] : i;
    const pid = Math.round(sp.getX(vi)), tag = Math.round(sp.getY(vi)), mask = sp.getZ(vi);
    if (!soldierShows(kind, tag, cape)) continue;
    const brim = kind === 'scout' && tag === 1;
    let x = p.getX(vi), y = p.getY(vi), z = p.getZ(vi);
    if (brim) { x *= SOLDIERS.scoutHatScale; z *= SOLDIERS.scoutHatScale; y -= SOLDIERS.scoutHatDrop; }
    applySoldierPosePoint(x, y, z, pid, pose, out);
    pos[i * 3] = out.x; pos[i * 3 + 1] = out.y; pos[i * 3 + 2] = out.z;
    let cr = c.getX(vi), cg = c.getY(vi), cb = c.getZ(vi);
    if (Math.abs(mask - 1) < .5) { cr *= tint.r; cg *= tint.g; cb *= tint.b; }
    if (brim) { cr = strawHat.r; cg = strawHat.g; cb = strawHat.b; }
    col[i * 3] = cr; col[i * 3 + 1] = cg; col[i * 3 + 2] = cb;
  }
  return { pos, col };
}

function mergeTris(...chunks) {
  let len = 0;
  for (const c of chunks) len += c.pos.length;
  const pos = new Float32Array(len), col = new Float32Array(len);
  let off = 0;
  for (const c of chunks) { pos.set(c.pos, off); col.set(c.col, off); off += c.pos.length; }
  return { pos, col };
}

// Orthographic SVG renderer with clean ground reference line and scale ruler.
function renderOrtho(mesh, { view = 'side', width = 560, height = 460, label = '', fixedBounds = null, rulerY = null } = {}) {
  const pos = mesh.pos, col = mesh.col;
  const fwd = norm3(VIEWS[view]);
  const right = view === 'top' ? [1, 0, 0] : norm3(cross3([0, 1, 0], fwd));
  const up = cross3(fwd, right);
  const light = norm3([.55, .75, -.38]);
  const fillLight = norm3([-.45, .35, .65]);

  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  if (fixedBounds) {
    [minU, maxU, minV, maxV] = fixedBounds;
  } else {
    for (let i = 0; i < pos.length; i += 3) {
      const pt = [pos[i], pos[i + 1], pos[i + 2]];
      if (pt[0] === 0 && pt[1] === 0 && pt[2] === 0) continue;
      const u = dot3(pt, right), v = dot3(pt, up);
      if (u < minU) minU = u; if (u > maxU) maxU = u;
      if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    if (view !== 'top') minV = Math.min(minV, -.05);
    const pad = Math.max(maxU - minU, maxV - minV) * .12;
    minU -= pad; maxU += pad; minV -= pad; maxV += pad;
  }
  const spanU = Math.max(.2, maxU - minU), spanV = Math.max(.2, maxV - minV);
  const scale = Math.min((width - 40) / spanU, (height - 60) / spanV);
  const cx = (minU + maxU) / 2, cy = (minV + maxV) / 2;
  const proj = pt => [
    width / 2 + (dot3(pt, right) - cx) * scale,
    height / 2 + 12 - (dot3(pt, up) - cy) * scale,
    dot3(pt, fwd),
  ];

  const faces = [];
  for (let i = 0; i < pos.length; i += 9) {
    const a = [pos[i], pos[i + 1], pos[i + 2]];
    const b = [pos[i + 3], pos[i + 4], pos[i + 5]];
    const c = [pos[i + 6], pos[i + 7], pos[i + 8]];
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = cross3(ab, ac);
    const area = Math.hypot(cr[0], cr[1], cr[2]);
    if (area < 1e-10) continue;
    const n = [cr[0] / area, cr[1] / area, cr[2] / area];
    if (dot3(n, fwd) <= -.05) continue;
    const qa = proj(a), qb = proj(b), qc = proj(c);
    const r = (col[i] + col[i + 3] + col[i + 6]) / 3;
    const g = (col[i + 1] + col[i + 4] + col[i + 7]) / 3;
    const bl = (col[i + 2] + col[i + 5] + col[i + 8]) / 3;
    const ndl = Math.max(0, dot3(n, light));
    const ndf = Math.max(0, dot3(n, fillLight));
    const lit = .26 + .62 * ndl + .18 * ndf;
    const fill = rgbStr([r * lit, g * lit, bl * lit]);
    faces.push({
      z: (qa[2] + qb[2] + qc[2]) / 3,
      svg: `<polygon points="${qa[0].toFixed(1)},${qa[1].toFixed(1)} ${qb[0].toFixed(1)},${qb[1].toFixed(1)} ${qc[0].toFixed(1)},${qc[1].toFixed(1)}" fill="${fill}" stroke="${fill}" stroke-width="0.4"/>`,
    });
  }
  faces.sort((a, b) => a.z - b.z);

  let guides = '';
  if (view !== 'top') {
    const gy = proj([0, 0, 0])[1];
    guides += `<line x1="16" y1="${gy.toFixed(1)}" x2="${width - 16}" y2="${gy.toFixed(1)}" stroke="#8d8374" stroke-width="1.5" stroke-dasharray="6,4"/>`;
    if (rulerY) {
      const ry = proj([0, rulerY, 0])[1];
      guides += `<line x1="22" y1="${gy.toFixed(1)}" x2="22" y2="${ry.toFixed(1)}" stroke="#9c4230" stroke-width="2"/>`;
      guides += `<line x1="16" y1="${ry.toFixed(1)}" x2="${width - 16}" y2="${ry.toFixed(1)}" stroke="#9c4230" stroke-width="0.8" stroke-dasharray="4,5" opacity="0.5"/>`;
      guides += `<text x="28" y="${(ry + 12).toFixed(1)}" font-family="sans-serif" font-size="12" fill="#9c4230">${rulerY.toFixed(2)} m</text>`;
    }
  }
  return `<rect width="${width}" height="${height}" fill="#e6e1d7" stroke="#c2bab0" stroke-width="1"/>${guides}${faces.map(f => f.svg).join('')}<text x="14" y="24" font-family="sans-serif" font-size="15" font-weight="600" fill="#2a2622">${label}</text>`;
}

function sheet(cols, w, h, panels) {
  const rows = Math.ceil(panels.length / cols);
  const body = panels.map((p, i) => `<g transform="translate(${(i % cols) * w},${Math.floor(i / cols) * h})">${p}</g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * w}" height="${rows * h}" viewBox="0 0 ${cols * w} ${rows * h}">${body}</svg>`;
}

// Writes the shape sheets used to judge the horses and soldiers before the game runs (side views large, on a fixed ground line).
// Every sheet is posed on the CPU with the same rules and mirrors the per-instance choices the shaders make.
export async function writeHorsesPreviews(directory) {
  await fs.mkdir(directory, { recursive: true });
  const files = [];
  const save = async (name, svg) => {
    const out = path.join(directory, name);
    await fs.writeFile(out, svg);
    files.push(out);
  };

  const gHorse = horseGeometry(false, { includeLead: true });
  const gHorseFar = horseGeometry(true, { includeLead: false });
  const gPack = horseLoadGeometry('pack', false);
  const gRider = horseRiderGeometry(false);
  const gExtraFar = horseFarExtraGeometry();
  const gSol = soldierGeometry(false, null, true);
  const gSolFar = soldierGeometry(true, null, true);

  const standPose = horsePose('stand', 0, { seed: 0 });
  const grazePose = horsePose('graze', 0, { seed: 0 });
  const bay = HORSES.coats[0], chestnut = HORSES.coats[6], dun = HORSES.coats[8], grey = HORSES.coats[9], darkBay = HORSES.coats[4];
  const indigo = HORSES.lacing[0], red = HORSES.lacing[5], white = HORSES.lacing[7];
  const L = HORSE_LOADS;
  const sideBounds = [-1.7, 1.7, -.15, 2.4];

  // 1. Bare horse: side, front, top, oblique, graze side, led horse with its lead rope.
  const bareStand = poseHorseTriangles(gHorse, standPose, bay, false);
  await save('horse-bare.svg', sheet(2, 760, 560, [
    renderOrtho(bareStand, { view: 'side', width: 760, height: 560, label: `bare horse, side (${triCount(gHorse)} tris near)`, rulerY: 1.3, fixedBounds: sideBounds }),
    renderOrtho(bareStand, { view: 'oblique', width: 760, height: 560, label: 'bare horse, oblique' }),
    renderOrtho(bareStand, { view: 'front', width: 760, height: 560, label: 'bare horse, front', rulerY: 1.3 }),
    renderOrtho(bareStand, { view: 'top', width: 760, height: 560, label: 'bare horse, top' }),
    renderOrtho(poseHorseTriangles(gHorse, grazePose, chestnut, false), { view: 'side', width: 760, height: 560, label: 'grazing (chestnut), side', rulerY: 1.3, fixedBounds: sideBounds }),
    renderOrtho(poseHorseTriangles(gHorse, standPose, grey, true), { view: 'side', width: 760, height: 560, label: 'led horse with lead rope (grey), side', rulerY: 1.3 }),
  ]));

  // 2. Pack horse with each load, from the merged pack batch exactly as the shader selects it.
  const loadPanels = [];
  for (const [name, code, coat] of [['two bales', L.bales, bay], ['three bales', L.bales3, darkBay], ['bundles', L.bundles, dun]]) {
    const merged = mergeTris(poseHorseTriangles(gHorse, standPose, coat, false), poseLoadTriangles(gPack, standPose, code));
    loadPanels.push(renderOrtho(merged, { view: 'side', width: 760, height: 560, label: `load: ${name}, side (pack batch ${triCount(gPack)} tris)`, rulerY: 1.3, fixedBounds: sideBounds }));
    loadPanels.push(renderOrtho(merged, { view: 'oblique', width: 760, height: 560, label: `load: ${name}, oblique` }));
  }
  const saddled = mergeTris(poseHorseTriangles(gHorse, standPose, grey, false), poseRiderTriangles(gRider, standPose, indigo, { rider: false }));
  loadPanels.push(renderOrtho(saddled, { view: 'side', width: 760, height: 560, label: 'riding saddle without rider, side', rulerY: 1.3, fixedBounds: sideBounds }));
  loadPanels.push(renderOrtho(saddled, { view: 'oblique', width: 760, height: 560, label: 'riding saddle without rider, oblique' }));
  await save('horse-loads.svg', sheet(2, 760, 560, loadPanels));

  // 3. Mounted warrior: crest and plain, front, oblique, gallop lean.
  const mounted = (pose, coat, lace, crest) => mergeTris(poseHorseTriangles(gHorse, pose, coat, false), poseRiderTriangles(gRider, pose, lace, { crest }));
  const galPose = horsePose('gallop', .3, { seed: 0 });
  const riderBounds = [-1.7, 1.7, -.15, 3.1];
  await save('horse-rider.svg', sheet(2, 760, 640, [
    renderOrtho(mounted(standPose, darkBay, indigo, true), { view: 'side', width: 760, height: 640, label: `mounted warrior with crest, side (rider + saddle ${triCount(gRider)} tris)`, rulerY: 1.3, fixedBounds: riderBounds }),
    renderOrtho(mounted(standPose, darkBay, indigo, true), { view: 'oblique', width: 760, height: 640, label: 'mounted warrior with crest, oblique' }),
    renderOrtho(mounted(standPose, darkBay, indigo, true), { view: 'front', width: 760, height: 640, label: 'mounted warrior, front', rulerY: 1.3 }),
    renderOrtho(mounted(standPose, bay, red, false), { view: 'side', width: 760, height: 640, label: 'mounted warrior, no crest, red lacing, side', rulerY: 1.3, fixedBounds: riderBounds }),
    renderOrtho(mounted(galPose, chestnut, white, true), { view: 'side', width: 760, height: 640, label: 'gallop phase 0.30: rider leans forward, side', rulerY: 1.3, fixedBounds: riderBounds }),
    renderOrtho(mounted(galPose, chestnut, white, true), { view: 'oblique', width: 760, height: 640, label: 'gallop, oblique' }),
  ]));

  // 4 & 5. Two gait sheets: eight evenly spaced phases of walk and of gallop, side view, posed with horsePose.
  for (const gait of ['walk', 'gallop']) {
    const panels = [];
    for (let i = 0; i < 8; i++) {
      const phase = i / 8;
      const mesh = poseHorseTriangles(gHorse, horsePose(gait, phase, { seed: 0 }), bay, false);
      panels.push(renderOrtho(mesh, { view: 'side', width: 600, height: 460, label: `${gait} ${i}/8 (phase ${phase.toFixed(3)})`, fixedBounds: [-1.55, 1.55, -.15, 1.95], rulerY: 1.3 }));
    }
    await save(`horse-gait-${gait}.svg`, sheet(4, 600, 460, panels));
  }

  // 6. Foot soldiers: every kind in every pose (front and side) and with the straw cape, from the shared figure.
  const soldierBounds = [-1.1, 1.1, -.12, 2.75];
  for (const kind of SOLDIERS.kinds) {
    const tint = kind === 'scout' ? SOLDIERS.scoutCloth[0] : SOLDIERS.lacing[SOLDIER_KINDS[kind] * 2 % SOLDIERS.lacing.length];
    const panels = [];
    for (const poseName of SOLDIERS.poses) {
      const mesh = poseSoldierTriangles(gSol, kind, poseName, tint);
      panels.push(renderOrtho(mesh, { view: 'front', width: 440, height: 560, label: `${kind} / ${poseName}, front`, fixedBounds: soldierBounds, rulerY: 1.66 }));
      panels.push(renderOrtho(mesh, { view: 'side', width: 440, height: 560, label: `${kind} / ${poseName}, side`, fixedBounds: soldierBounds, rulerY: 1.66 }));
    }
    const caped = poseSoldierTriangles(gSol, kind, 'stand', tint, true);
    panels.push(renderOrtho(caped, { view: 'front', width: 440, height: 560, label: `${kind} with straw cape, front`, fixedBounds: soldierBounds, rulerY: 1.66 }));
    panels.push(renderOrtho(caped, { view: 'side', width: 440, height: 560, label: `${kind} with straw cape, side`, fixedBounds: soldierBounds, rulerY: 1.66 }));
    await save(`soldiers-${kind}.svg`, sheet(4, 440, 560, panels));
  }

  // 7. Far levels: horse, pack loads and rider from the far batches, and the far soldiers.
  const farPanels = [
    renderOrtho(poseHorseTriangles(gHorseFar, standPose, bay, false), { view: 'side', width: 560, height: 460, label: `far horse (${triCount(gHorseFar)} tris)`, rulerY: 1.3, fixedBounds: sideBounds }),
    renderOrtho(mergeTris(poseHorseTriangles(gHorseFar, standPose, chestnut, false), poseRiderTriangles(gExtraFar, standPose, indigo, { rider: false, attr: 'aExtraTag', load: L.bales3 })),
      { view: 'oblique', width: 560, height: 460, label: `far three bales (far loads + rider batch ${triCount(gExtraFar)} tris)` }),
    renderOrtho(mergeTris(poseHorseTriangles(gHorseFar, standPose, dun, false), poseRiderTriangles(gExtraFar, standPose, indigo, { rider: false, attr: 'aExtraTag', load: L.bundles })),
      { view: 'oblique', width: 560, height: 460, label: 'far bundles' }),
    renderOrtho(mergeTris(poseHorseTriangles(gHorseFar, standPose, grey, false), poseRiderTriangles(gExtraFar, standPose, indigo, { attr: 'aExtraTag', load: L.saddle, crest: false })),
      { view: 'side', width: 560, height: 460, label: 'far mounted warrior', rulerY: 1.3, fixedBounds: riderBounds }),
  ];
  for (const kind of SOLDIERS.kinds) {
    const tint = kind === 'scout' ? SOLDIERS.scoutCloth[0] : SOLDIERS.lacing[0];
    farPanels.push(renderOrtho(poseSoldierTriangles(gSolFar, kind, 'stand', tint), { view: 'front', width: 560, height: 460, label: `far ${kind} (shared far figure ${triCount(gSolFar)} tris)`, fixedBounds: soldierBounds, rulerY: 1.66 }));
  }
  await save('far-levels.svg', sheet(4, 560, 460, farPanels));

  const summary = {
    files,
    triangles: {
      horseNear: triCount(gHorse), horseFar: triCount(gHorseFar), packNear: triCount(gPack), riderNear: triCount(gRider),
      extraFar: triCount(gExtraFar), soldierNear: triCount(gSol), soldierFar: triCount(gSolFar),
    },
  };
  for (const g of [gHorse, gHorseFar, gPack, gRider, gExtraFar, gSol, gSolFar]) g.dispose();
  return summary;
}
