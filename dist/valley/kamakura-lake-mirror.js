// The far shore and the sky, mirrored in a still lake. It reads the finished frame and its depth, so the world is not drawn twice.
// Injected only when the map asks for still water (meta.sea.calm > 0): a map without it keeps the post shader bytes.
// Known limits, by design: only what is on screen can be mirrored, only the sea plane (height 0) mirrors,
// and from high above the image of a tall shore is cut along the flipped skyline instead of running its full length.
export const MIRROR = Object.freeze({
  gain: 0.9, // share of the calm that turns into a mirror at a grazing view
  facing: 0.06, grazePower: 4.5, // the same view-angle curve as the still-water shade, so the two agree
  ripple: 0.003, // surface slope: the image wobbles a few pixels, never a swell
  rippleKillM: 0.3, rippleGoneM: 2.0, // metres per pixel where the wobble averages out
  planeM: 0.05, planeGrow: 0.000025, // how far from sea level a pixel may sit and still be water: metres, plus metres per metre of range (depth precision)
  minDown: 0.0005, minUp: 0.0003, // unit-vector height: flatter views than this have no usable mirror ray
  startM: 20000, // first guess: the far shore is far away
  steps: 3, // refinements of the distance along the mirrored ray
  minHitM: 1.5, // nearer than this along the ray is the camera's own foreground, not a reflection
  agree: 0.25, agreeM: 8, // the last two distances must agree: share of the distance, plus metres
  over: 0.35, // share of the screen height an image may run past the top of the frame: the top row is stretched over it and fades out
  inset: 0.002, // reads stay this far inside the frame
  shiftNear: 0.012, shiftFar: 0.035, // sideways tries (share of the screen width) when something near hides the far shore
  tint: Object.freeze([0.90, 0.94, 0.95]), // water takes a little light away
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
export function mirrorPlaneTolerance(range) { return M.planeM + M.planeGrow * Math.max(0, range); }
// An image that would be read above the top of the frame keeps the top row and fades with the distance past it.
export function mirrorOver(v) { return 1 - smooth(0, M.over, Math.max(0, v - 1)); }
export const MIRROR_SHIFTS = Object.freeze([0, M.shiftNear, -M.shiftNear, M.shiftFar, -M.shiftFar]);
// CPU copy of the search in kzMirror, for tests. project(point) gives {u, v, w} on the screen (w <= 0 is behind the camera);
// seen(u, v) gives the world point drawn there, or null for open sky. Returns {u, v, sky, shift, fade} or null when nothing usable is on screen.
export function mirrorTrace(surface, ray, project, seen) {
  for (const shift of MIRROR_SHIFTS) {
    let along = M.startM;
    for (let i = 0; i <= M.steps; i++) {
      const p = project([surface[0] + ray[0] * along, surface[1] + ray[1] * along, surface[2] + ray[2] * along]);
      if (!(p.w > 0) || p.v <= 0 || p.v - 1 >= M.over) break;
      const fade = mirrorOver(p.v);
      const u = Math.max(M.inset, Math.min(1 - M.inset, p.u + shift)), v = Math.max(M.inset, Math.min(1 - M.inset, p.v));
      const point = seen(u, v);
      if (!point) return { u, v, sky: true, shift, fade };
      const next = (point[0] - surface[0]) * ray[0] + (point[1] - surface[1]) * ray[1] + (point[2] - surface[2]) * ray[2];
      if (next < M.minHitM) break;
      if (i === M.steps) { if (Math.abs(next - along) < along * M.agree + M.agreeM) return { u, v, sky: false, shift, fade }; break; }
      along = next;
    }
  }
  return null;
}
const f = (n, digits = 4) => n.toFixed(digits);
export const MIRROR_GLSL = `
uniform mat4 mirrorViewProjection;
uniform float mirrorStrength, mirrorTime, mirrorPixel;
float kzMirrorHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kzMirrorNoise(vec2 p) {
  vec2 cell = floor(p), u = fract(p);
  u = u * u * (3.0 - 2.0 * u);
  return mix(mix(kzMirrorHash(cell), kzMirrorHash(cell + vec2(1.0, 0.0)), u.x),
    mix(kzMirrorHash(cell + vec2(0.0, 1.0)), kzMirrorHash(cell + vec2(1.0, 1.0)), u.x), u.y);
}
// xy: where the finished frame is read. z: share of the pixel that becomes the image. w: 1 when the image is open sky.
vec4 kzMirror(vec3 seen, vec3 eye) {
  vec3 toSeen = seen - eye;
  float range = length(toSeen);
  if (eye.y <= 0.0 || range <= 0.0) return vec4(0.0);
  vec3 dir = toSeen / range;
  if (dir.y >= -${f(M.minDown)} || abs(seen.y) > ${f(M.planeM)} + ${f(M.planeGrow, 6)} * range) return vec4(0.0);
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
  float weight = mirrorStrength * (${f(M.facing)} + ${f(1 - M.facing)} * pow(1.0 + dir.y, ${f(M.grazePower, 2)}));
  for (int attempt = 0; attempt < 5; attempt++) {
    float shift = attempt == 0 ? 0.0 : (attempt == 1 ? ${f(M.shiftNear)} : (attempt == 2 ? -${f(M.shiftNear)} : (attempt == 3 ? ${f(M.shiftFar)} : -${f(M.shiftFar)})));
    float along = ${f(M.startM, 1)};
    vec2 hit = vec2(0.0);
    float fade = 0.0;
    bool found = false;
    bool sawSky = false;
    for (int step = 0; step <= ${M.steps}; step++) {
      vec4 clip = mirrorViewProjection * vec4(surface + ray * along, 1.0);
      if (clip.w <= 0.0) break;
      hit = clip.xy / clip.w * 0.5 + 0.5;
      hit.x += shift;
      float past = max(hit.y - 1.0, 0.0);
      if (hit.y <= 0.0 || past >= ${f(M.over)}) break;
      fade = 1.0 - smoothstep(0.0, ${f(M.over)}, past);
      hit = clamp(hit, vec2(${f(M.inset)}), vec2(${f(1 - M.inset)}));
      float depthThere = texture2D(depthTex, hit).x;
      if (kzSky(depthThere)) { found = true; sawSky = true; break; }
      float next = dot(kzWorldPosition(kzViewPosition(hit, depthThere)) - surface, ray);
      if (next < ${f(M.minHitM)}) break;
      if (step == ${M.steps}) { found = abs(next - along) < along * ${f(M.agree)} + ${f(M.agreeM, 1)}; break; }
      along = next;
    }
    if (found) return vec4(hit, weight * fade, sawSky ? 1.0 : 0.0);
  }
  return vec4(0.0);
}
`;
