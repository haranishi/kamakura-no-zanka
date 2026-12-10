// The far shore and the sky, mirrored in a still lake. It reads the finished frame and its depth, so the world is not drawn twice.
// Injected only when the map asks for still water (meta.sea.calm > 0): a map without it keeps the post shader bytes.
// Known limits, by design: only what is on screen can be mirrored, and only the sea plane (height 0) mirrors.
// Above the top of the frame the sky is taken to go on and a shore is not: its image fades out a little below
// the point where the shore leaves the frame, along a guessed skyline. Something near that stands against the sky is not mirrored.
export const MIRROR = Object.freeze({
  gain: 0.9, // share of the calm that turns into a mirror at a grazing view
  facing: 0.06, grazePower: 4.5, // the same view-angle curve as the still-water shade, so the two agree
  ripple: 0.003, // surface slope: the image wobbles a few pixels, never a swell
  rippleKillM: 0.3, rippleGoneM: 2.0, // metres per pixel where the wobble averages out
  planeM: 0.05, // metres from sea level the point read back for a pixel may sit and still be water, before the two allowances below
  subPixel: 0.5, // the depth of an anti-aliased frame is one sample of the pixel, up to this share of a pixel off its centre
  depthSteps: 6, // and that depth is rounded: this many steps of the depth buffer
  minDown: 0.0005, minUp: 0.0003, // unit-vector height: flatter views than this have no usable mirror ray
  startM: 20000, // first guess: the far shore is far away
  steps: 3, // refinements of the distance along the mirrored ray
  minHitM: 1.5, // nearer than this along the ray is the camera's own foreground, not a reflection
  agree: 0.25, agreeM: 8, // the last two distances must agree: share of the distance, plus metres
  over: 0.35, // share of the screen height open sky may be read past the top of the frame: the top row stands in for it and fades out
  overLand: 0.08, // anything else only this far: a shore does not go on rising above the frame the way the sky does
  taper: 0.7, // and it falls away to the sides: open sky this far along the top row (share of the width, per share of the height past it) wins
  inset: 0.002, // reads stay this far inside the frame
  shiftNear: 0.012, shiftFar: 0.035, // sideways tries (share of the screen width) when something near hides the far shore
  tint: Object.freeze([0.90, 0.94, 0.95]), // water takes a little light away
  // W2c-41 (`&mirrorfix=0`: W2c-40): open sky read this high in the frame (share of its height from the bottom) fades out
  // of the image. The top of the overlook of suwa is cloud: mirrored, the clouds' scalloped lower edges lay as a row of
  // white arcs across the lake, under a band of the top row drawn out past the frame, and two reviewers read it as the
  // image torn into stripes. The sky near the far shore stays, and a shore is never faded by it.
  skyTop: Object.freeze([0.78, 0.93]),
  // W2c-42 (`&mirroredge=0`: W2c-41): a shore's image fades out over the last edgePx rows of the frame before the far end
  // of its ray (the first read) clears the skyline. The image of the far hills ends where that far end comes out into open
  // sky: from there on the read is open sky high in the frame (kept little, above), and at the next pixel the water's own
  // pale grey (about 210 of 255 in the overlook of suwa) takes the place of the hills' slope (about 160). The cut is one
  // depth read per pixel with nothing to smooth it, and it lay across the lake as a hard line of pixel steps: two reviewers
  // read it as saw-toothed stripes. The far end climbs about a row of the frame for each row of water, so the image now
  // runs out over that many rows of water instead.
  edgePx: 8,
});
const M = MIRROR;
const clamp01 = x => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// `&mirror=0` switches it off. The address is parsed only when it names the flag.
export function mirrorEnabled(search = '') {
  return typeof search !== 'string' || !search.includes('mirror') || new URLSearchParams(search).get('mirror') !== '0';
}
export function mirrorStrength(calm) { return Number.isFinite(calm) ? clamp01(calm) * M.gain : 0; }
// downY is the height of the unit view direction (negative when looking down at the water).
export function mirrorWeight(downY, strength) {
  if (!(downY < -M.minDown)) return 0;
  return strength * (M.facing + (1 - M.facing) * Math.pow(1 + Math.max(-1, downY), M.grazePower));
}
// How far from sea level the point read back for a pixel may sit and still be water. pixel: the angle of one pixel (mirrorPixel).
// depth: what mirrorDepthStep gives. Both allowances move the point along the view ray, and a ray that lies flat on the water
// turns a small move into height: by the range, plus the eye's height for rays away from the middle of the screen.
// Measured in real Chrome (4x anti-aliasing): flat water read back 0.375 of a pixel's footprint too high, at every range and height.
export function mirrorPlaneTolerance(range, eyeHeight = 0, pixel = 0, depth = 0) {
  const r = Math.max(0, range), h = Math.max(0, eyeHeight);
  return M.planeM + M.subPixel * pixel * (r + h) + depth * r * h;
}
// A depth stored as a float near 1 moves in steps of 2^-24. projection14 is element 14 of the camera's projection matrix
// (-2 * far * near / (far - near)): one step is 2^-24 * 2 / |projection14| metres of view distance per square metre of range.
export function mirrorDepthStep(projection14) {
  const scale = Math.abs(projection14);
  return scale > 0 && Number.isFinite(scale) ? M.depthSteps * 2 ** -24 * 2 / scale : 0;
}
// An image that would be read above the top of the frame keeps the top row and fades with the distance past it:
// over `reach` of the screen height, MIRROR.over for open sky and MIRROR.overLand for anything else.
export function mirrorOver(v, reach = M.over) { return 1 - smooth(0, reach, Math.max(0, v - 1)); }
export const MIRROR_SHIFTS = Object.freeze([0, M.shiftNear, -M.shiftNear, M.shiftFar, -M.shiftFar]);
// W2c-41: `&mirrorfix=0` keeps the W2c-40 image (open sky mirrored up to the top of the frame and past it).
export function mirrorFixEnabled(search = '') {
  return typeof search !== 'string' || new URLSearchParams(search).get('mirrorfix') !== '0';
}
// The share of an open-sky image kept where it is read at height v of the frame (MIRROR.skyTop). The shader multiplies
// the share mirrorTrace finds (its fade) by this for open sky; a shore keeps its share.
export function mirrorSkyKeep(v) { return 1 - smooth(M.skyTop[0], M.skyTop[1], v); }
// W2c-42: `&mirroredge=0` keeps the W2c-41 image (a shore's image kept whole up to its skyline).
export function mirrorEdgeEnabled(search = '') {
  return typeof search !== 'string' || new URLSearchParams(search).get('mirroredge') !== '0';
}
// The share of a shore's image kept when the first open sky above the far end of its ray (where the first read was) is
// `rows` rows up the frame (1, 2, ...; Infinity when there is none within MIRROR.edgePx). The shader multiplies the share
// mirrorTrace finds by this for a shore.
export function mirrorEdgeKeep(rows) { return rows > M.edgePx ? 1 : smooth(0, M.edgePx, rows - 0.5); }
// CPU copy of the search in kzMirror, for tests. project(point) gives {u, v, w} on the screen (w <= 0 is behind the camera);
// seen(u, v) gives the world point drawn there, or null for open sky. Returns {u, v, sky, shift, fade} or null when nothing usable is on screen.
// The first read is where the mirrored ray points (its far end); each later read is where the ray is at the distance of what was just read.
// A read above the frame takes the top row in its place, and there the two kinds of image part ways:
// - open sky is still open sky higher up, so it is kept for as far as the ray points past the top (MIRROR.over), whichever read met it;
// - a shore is not: it is kept only just above the frame (MIRROR.overLand), and gives way to open sky that lies to either side
//   of it on the top row within MIRROR.taper of the height read past, as a hillside that leaves the frame falls away above it.
//   That is asked only from the second read on, once the ray has been placed at the distance of what the top row shows:
//   the first read says where the ray points, not where it meets something, and what it meets nearer may be inside the frame.
// A far end high above the frame does not end the search, for the same reason.
// It does end the sideways tries, which look for the far image beside something near: that high there is no far image to find.
export function mirrorTrace(surface, ray, project, seen) {
  const inFrame = x => x > M.inset && x < 1 - M.inset, kept = x => Math.max(M.inset, Math.min(1 - M.inset, x));
  for (const shift of MIRROR_SHIFTS) {
    let along = M.startM, farFade = 0;
    for (let i = 0; i <= M.steps; i++) {
      const p = project([surface[0] + ray[0] * along, surface[1] + ray[1] * along, surface[2] + ray[2] * along]);
      if (!(p.w > 0) || p.v <= 0) break;
      const past = Math.max(0, p.v - 1), across = p.u + shift, fade = mirrorOver(p.v, M.overLand), v = kept(p.v);
      if (i === 0) farFade = mirrorOver(p.v);
      let u = kept(across), point = seen(u, v);
      if (point && past > 0 && i > 0) {
        const reach = past * M.taper;
        if (inFrame(across - reach) && !seen(across - reach, v)) { u = across - reach; point = null; }
        else if (inFrame(across + reach) && !seen(across + reach, v)) { u = across + reach; point = null; }
      }
      if (!point) return farFade > 0 ? { u, v, sky: true, shift, fade: farFade } : null;
      const next = (point[0] - surface[0]) * ray[0] + (point[1] - surface[1]) * ray[1] + (point[2] - surface[2]) * ray[2];
      if (next < M.minHitM) break;
      if (i === M.steps) {
        if (Math.abs(next - along) < along * M.agree + M.agreeM) return fade > 0 ? { u, v, sky: false, shift, fade } : null;
        break;
      }
      along = next;
    }
    if (!(farFade > 0)) return null;
  }
  return null;
}
const f = (n, digits = 4) => n.toFixed(digits);
// The shader chunk; fix = false gives the W2c-40 text, edge = false (with fix) the W2c-41 text. The page's own address
// picks it (MIRROR_GLSL below), so the final pass that includes it needs no option of its own.
export function mirrorGlsl(fix = true, edge = true) {
  const sky = fix ? `1.0 - smoothstep(${f(M.skyTop[0])}, ${f(M.skyTop[1])}, hit.y)` : '1.0', land = edge ? 'kzMirrorEdge(first)' : '1.0';
  const share = fix || edge ? `weight * fade * (sawSky ? ${sky} : ${land})` : 'weight * fade';
  // One row of the frame, in screen units: mirrorPixel is the angle of a pixel, inverseProjection[1][1] the tangent of half
  // the view angle. `first`: where the first read of the try was (the far end of the ray, kept inside the frame).
  const edgeFn = edge ? `
float kzMirrorEdge(vec2 first) {
  float row = mirrorPixel / (2.0 * inverseProjection[1][1]);
  for (int k = 1; k <= ${M.edgePx}; k++) {
    if (kzSky(texture2D(depthTex, vec2(first.x, min(first.y + float(k) * row, ${f(1 - M.inset)}))).x)) return smoothstep(0.0, ${f(M.edgePx, 1)}, float(k) - 0.5);
  }
  return 1.0;
}` : '';
  const firstDeclared = edge ? '\n    vec2 first = vec2(0.0);' : '', firstKept = edge ? '\n      if (i == 0) first = hit;' : '';
  return `
uniform mat4 mirrorViewProjection;
uniform float mirrorStrength, mirrorTime, mirrorPixel, mirrorDepth;
float kzMirrorHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kzMirrorNoise(vec2 p) {
  vec2 cell = floor(p), u = fract(p);
  u = u * u * (3.0 - 2.0 * u);
  return mix(mix(kzMirrorHash(cell), kzMirrorHash(cell + vec2(1.0, 0.0)), u.x),
    mix(kzMirrorHash(cell + vec2(0.0, 1.0)), kzMirrorHash(cell + vec2(1.0, 1.0)), u.x), u.y);
}${edgeFn}
// xy: where the finished frame is read. z: share of the pixel that becomes the image. w: 1 when the image is open sky.
vec4 kzMirror(vec3 seen, vec3 eye) {
  vec3 toSeen = seen - eye;
  float range = length(toSeen);
  if (eye.y <= 0.0 || range <= 0.0) return vec4(0.0);
  vec3 dir = toSeen / range;
  if (dir.y >= -${f(M.minDown)} || abs(seen.y) > ${f(M.planeM)} + ${f(M.subPixel)} * mirrorPixel * (range + eye.y) + mirrorDepth * range * eye.y) return vec4(0.0);
  float reach = eye.y / -dir.y;
  vec3 surface = eye + dir * reach;
  float footprint = reach * mirrorPixel / -dir.y;
  float wobble = ${f(M.ripple * 2)} * (1.0 - smoothstep(${f(M.rippleKillM)}, ${f(M.rippleGoneM)}, footprint));
  vec2 spot = surface.xz * 0.35;
  vec2 tilt = (vec2(kzMirrorNoise(spot + vec2(mirrorTime * 0.04, -mirrorTime * 0.03)),
    kzMirrorNoise(spot + vec2(8.4 - mirrorTime * 0.03, 2.2 + mirrorTime * 0.035))) - 0.5) * wobble;
  vec3 ray = reflect(dir, normalize(vec3(tilt.x, 1.0, tilt.y)));
  ray.y = max(ray.y, ${f(M.minUp)});
  ray = normalize(ray);
  float weight = mirrorStrength * (${f(M.facing)} + ${f(1 - M.facing)} * pow(max(1.0 + dir.y, 0.0), ${f(M.grazePower, 2)}));
  for (int attempt = 0; attempt < 5; attempt++) {
    float shift = attempt == 0 ? 0.0 : (attempt == 1 ? ${f(M.shiftNear)} : (attempt == 2 ? -${f(M.shiftNear)} : (attempt == 3 ? ${f(M.shiftFar)} : -${f(M.shiftFar)})));
    float along = ${f(M.startM, 1)};
    vec2 hit = vec2(0.0);${firstDeclared}
    float fade = 0.0, farFade = 0.0;
    bool found = false;
    bool sawSky = false;
    for (int i = 0; i <= ${M.steps}; i++) {
      vec4 clip = mirrorViewProjection * vec4(surface + ray * along, 1.0);
      if (clip.w <= 0.0) break;
      hit = clip.xy / clip.w * 0.5 + 0.5;
      hit.x += shift;
      if (hit.y <= 0.0) break;
      float past = max(hit.y - 1.0, 0.0), across = hit.x;
      fade = 1.0 - smoothstep(0.0, ${f(M.overLand)}, past);
      if (i == 0) farFade = 1.0 - smoothstep(0.0, ${f(M.over)}, past);
      hit = clamp(hit, vec2(${f(M.inset)}), vec2(${f(1 - M.inset)}));${firstKept}
      float depthThere = texture2D(depthTex, hit).x;
      bool open = kzSky(depthThere);
      if (!open && past > 0.0 && i > 0) {
        float spread = past * ${f(M.taper)}, side = across - spread;
        if (side > ${f(M.inset)} && side < ${f(1 - M.inset)} && kzSky(texture2D(depthTex, vec2(side, hit.y)).x)) { hit.x = side; open = true; }
        else {
          side = across + spread;
          if (side > ${f(M.inset)} && side < ${f(1 - M.inset)} && kzSky(texture2D(depthTex, vec2(side, hit.y)).x)) { hit.x = side; open = true; }
        }
      }
      if (open) { found = true; sawSky = true; fade = farFade; break; }
      float next = dot(kzWorldPosition(kzViewPosition(hit, depthThere)) - surface, ray);
      if (next < ${f(M.minHitM)}) break;
      if (i == ${M.steps}) { found = abs(next - along) < along * ${f(M.agree)} + ${f(M.agreeM, 1)}; break; }
      along = next;
    }
    if (found) return vec4(hit, ${share}, sawSky ? 1.0 : 0.0);
    if (farFade <= 0.0) break;
  }
  return vec4(0.0);
}
`;
}
export const MIRROR_GLSL = mirrorGlsl(mirrorFixEnabled(globalThis.location?.search ?? ''), mirrorEdgeEnabled(globalThis.location?.search ?? ''));
