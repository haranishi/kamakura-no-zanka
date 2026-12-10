import { FAR_SHADOW, FAR_SHADOW_GLSL } from './kamakura-far-shadow.js';
import { MIST_GLSL } from './kamakura-mist.js';
import { MIRROR, MIRROR_GLSL } from './kamakura-lake-mirror.js';
// R10: pure light policy and matching CPU/GLSL cloud field. No world data is retained.
export const LIGHT_TIMES = Object.freeze({
  noon: Object.freeze({ shafts: .15, cloud: .30 }),
  morning: Object.freeze({ shafts: .5, cloud: .25 }),
  golden: Object.freeze({ shafts: .6, cloud: .25 }),
  evening: Object.freeze({ shafts: .7, cloud: .12 }),
  // Real Chrome, the opening scene: over the darkened dusk sea the shafts read as rays hanging in the air instead of the sun's
  // path on the water. At dusk the sun is on the horizon and the shafts stay faint.
  dusk: Object.freeze({ shafts: .2, cloud: .12 }),
});
// gain 1: a cloud core takes the time-of-day strength off sunlit ground (noon .30). At .18 no cloud could be seen (real Chrome).
// low/high are wide apart so an edge takes a few hundred metres to fade; the third octave is weak or the edge turns into specks.
export const CLOUD = Object.freeze({ height: 700, scale: 520, speed: 10, low: .46, high: .80, gain: 1, octaves: Object.freeze([.62, .28, .10]) });
// How strongly the shafts are added (linear light, before the tone map), their cap, and how wide they reach around the sun.
export const SHAFT = Object.freeze({ gain: 1.05, cap: .6, reach: .45, sky: .4, source: .35 });
// W2c-40 (&shaftdepth=0 turns it off): on a surface the shaft light is the air's glow in front of it, so it grows with the
// surface's distance, 1 - exp(-d / SHAFT_DEPTH_M). In full, a crown on a ridge 400 m away against the sky near the sun
// was washed pale down to the skyline and seemed to float, apart from its trunk.
export const SHAFT_DEPTH_M = 1100;
export const shaftDepthEnabled = (search = '') => new URLSearchParams(search).get('shaftdepth') !== '0';
// High-altitude multiplier: metres above local terrain, smooth transition.
export const CLOUD_HIGH = Object.freeze({ low:250, high:750, scale:3, strength:.45 });
export function cloudHigh(height, enabled, out) {
  const t=enabled ? smooth(CLOUD_HIGH.low,CLOUD_HIGH.high,height) : 0;
  out.height=height; out.scale=1+(CLOUD_HIGH.scale-1)*t; out.strength=(1-t)+CLOUD_HIGH.strength*t;
  return out;
}
// A map's own cloud shadows ({ shade, fine, cover, edge } from cloudOf in kamakura-atmosphere.js).
// shade: that many times darker, but never beyond shadeMax (a core that takes more leaves black patches on the grass).
// fine: patches that many times smaller. The renderer divides the field's time by it as well: at the full 10 m/s a patch
//   60 m wide would cross a hill in a few seconds.
// cover: 1 keeps CLOUD.low/high (cores over a fifth of the land, with edges as wide as the cores: scattered cloud). A larger
//   value lowers the middle of the band by coverStep each (the field's median is .50, so 2.5 puts half the land under a core
//   and 3 three fifths) and narrows the band by the same factor: broken cloud, whose shadows have edges one can see.
// edge: narrows the band round the same middle that many times more, so the cores keep their share of the land and the
//   half shade round them gives way to sunlit ground: at cover 1 and edge 3 two thirds of the land lie in the full sun
//   (two fifths without). Shadows of heaped cloud on a clear day; without it a small hill under them looked stained.
// own: the map asked for any of the four. Its shadows then also fade into the haze with distance (see cloudGlsl): small dark
//   patches drawn at full strength over a hazy far valley read as stains on the air (real Chrome), wide soft ones did not.
export const CLOUD_MAP = Object.freeze({ shadeMax: .7, coverStep: .0855 });
export function cloudOfMap(strength, map, out) {
  const shade = map?.shade ?? 1, fine = map?.fine ?? 1, cover = map?.cover ?? 1, edge = map?.edge ?? 1;
  out.own = shade !== 1 || fine !== 1 || cover !== 1 || edge !== 1;
  out.strength = shade === 1 ? strength : Math.min(CLOUD_MAP.shadeMax, strength * shade); out.scale = 1 / fine;
  const middle = (CLOUD.low + CLOUD.high) / 2 - CLOUD_MAP.coverStep * (cover - 1), half = (CLOUD.high - CLOUD.low) / 2 / (cover * edge);
  const plain = cover === 1 && edge === 1;
  out.low = plain ? CLOUD.low : middle - half; out.high = plain ? CLOUD.high : middle + half;
  return out;
}
export const SHAFT_TAPS = 24;
const clamp = x => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp((x-a)/(b-a)); return t*t*(3-2*t); };
// Which ground takes a cloud's shadow, by its brightness in the picture (linear luminance): none of it below `low`, all of it
// from `high` up. Dark woods and ground already in shade would turn black under a shadow laid on at full strength. Sunlit
// grass is about .2 and takes a ninth: on a map of open grassland the shadows show on roofs and bare earth only. Such a map
// may divide both numbers by meta.air.cloud_take (cloudTakeOf in kamakura-atmosphere.js): at 3 grass takes nearly all of the
// shadow and a wood at .05 a twenty-fifth. A map that does not ask keeps the program text it had (cloudGlsl).
export const CLOUD_TAKE = Object.freeze({ low: .08, high: .65 });
const CLOUD_TAKE_GLSL = 'smoothstep(.08,.65,lum)';
export const cloudTake = (lum, take = 1) => smooth(CLOUD_TAKE.low / take, CLOUD_TAKE.high / take, lum);
export function lightSettings(time) { return Object.hasOwn(LIGHT_TIMES,time) ? LIGHT_TIMES[time] : LIGHT_TIMES.noon; }
export function shaftVisibility(x, y, strength) {
  // The sun may sit a little outside the frame (rays still enter from the edge); strength already fades beyond the edge.
  return strength * smooth(-.25, -.05, Math.min(x, y, 1-x, 1-y));
}
export function cloudShadeWeight(luminance) { return smooth(.08, .65, luminance); }
export function cloudAttenuation(density, strength, luminance) {
  return density * strength * CLOUD.gain * cloudShadeWeight(luminance);
}
export function advanceCloudTime(time, elapsedMs) { return time + Math.max(0, Math.min(.1, elapsedMs/1000)); }
const fract = x => x-Math.floor(x);
function hash(x,y) { return fract(Math.sin(x*127.1+y*311.7)*43758.5453); }
function noise(x,y) {
  const ix=Math.floor(x), iy=Math.floor(y), fx=x-ix, fy=y-iy;
  const u=fx*fx*(3-2*fx), v=fy*fy*(3-2*fy);
  const a=hash(ix,iy), b=hash(ix+1,iy), c=hash(ix,iy+1), d=hash(ix+1,iy+1);
  return (a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v;
}
// The field translates by +direction * 10m/s; sample at x+10*dt to follow a cloud.
export function cloudDensity(x, z, time, dirX = 1, dirZ = 0, low = CLOUD.low, high = CLOUD.high) {
  let px=(x-dirX*CLOUD.speed*time)/CLOUD.scale, pz=(z-dirZ*CLOUD.speed*time)/CLOUD.scale;
  const a=noise(px,pz);
  const qx=1.6*px-1.2*pz+17.1, qz=1.2*px+1.6*pz+9.2;
  px=1.6*qx-1.2*qz+17.1; pz=1.2*qx+1.6*qz+9.2;
  return smooth(low,high,a*CLOUD.octaves[0]+noise(qx,qz)*CLOUD.octaves[1]+noise(px,pz)*CLOUD.octaves[2]);
}
export const DEPTH_GLSL = `
uniform sampler2D depthTex;
uniform mat4 inverseProjection, cameraWorld;
uniform float viewFar;
bool kzSky(float depthValue) { return depthValue >= .9999999; }
vec3 kzViewPosition(vec2 uv, float depthValue) {
  vec4 pointView=inverseProjection*vec4(uv*2.-1.,depthValue*2.-1.,1.);
  return pointView.xyz/pointView.w;
}
vec3 kzWorldPosition(vec3 pointView) { return (cameraWorld*vec4(pointView,1.)).xyz; }
`;
export const CLOUD_GLSL = `
uniform vec3 lightDirection;
uniform vec2 cloudDirection;
uniform float cloudTime, cloudStrength;
float kzCloudHash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float kzCloudNoise(vec2 p) {
  vec2 cell=floor(p), f=fract(p), u=f*f*(3.-2.*f);
  return mix(mix(kzCloudHash(cell),kzCloudHash(cell+vec2(1.,0.)),u.x),
    mix(kzCloudHash(cell+vec2(0.,1.)),kzCloudHash(cell+vec2(1.,1.)),u.x),u.y);
}
float kzCloudDensity(vec2 xz) {
  vec2 p=(xz-cloudDirection*${CLOUD.speed.toFixed(1)}*cloudTime)/${CLOUD.scale.toFixed(1)};
  float density=kzCloudNoise(p)*${CLOUD.octaves[0].toFixed(2)};
  p=mat2(1.6,1.2,-1.2,1.6)*p+vec2(17.1,9.2); density+=kzCloudNoise(p)*${CLOUD.octaves[1].toFixed(2)};
  p=mat2(1.6,1.2,-1.2,1.6)*p+vec2(17.1,9.2); density+=kzCloudNoise(p)*${CLOUD.octaves[2].toFixed(2)};
  return smoothstep(${CLOUD.low.toFixed(2)},${CLOUD.high.toFixed(2)},density);
}
float kzCloudAmount(vec3 pointWorld, vec3 colorValue) {
  vec2 cloudXZ=pointWorld.xz+lightDirection.xz*((${CLOUD.height.toFixed(1)}-pointWorld.y)/max(.08,lightDirection.y));
  float lum=dot(colorValue,vec3(.2126,.7152,.0722));
  return kzCloudDensity(cloudXZ)*cloudStrength*${CLOUD.gain.toFixed(2)}*${CLOUD_TAKE_GLSL};
}
`;
export const SHAFT_SHADERS = {
  mask: `varying vec2 vUv; uniform sampler2D depthTex; uniform vec2 sunUV, depthPixel; uniform float aspect;
    float skyAt(vec2 uv){ return step(.9999999,texture2D(depthTex,uv).x); }
    void main(){
      vec2 d=(vUv-sunUV)*vec2(aspect,1.);
      float openSky=(skyAt(vUv+depthPixel*vec2(-.5,-.5))+skyAt(vUv+depthPixel*vec2(.5,-.5))+
        skyAt(vUv+depthPixel*vec2(-.5,.5))+skyAt(vUv+depthPixel*vec2(.5,.5)))*.25;
      gl_FragColor=vec4(vec3(openSky*exp(-dot(d,d)/${SHAFT.source.toFixed(2)})),1.);
    }`,
  radial: `varying vec2 vUv; uniform sampler2D maskTex; uniform vec2 sunUV;
    void main(){
      // Spatially fixed sub-step jitter avoids 24 coherent bands, with no temporal shimmer.
      float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
      vec2 stride=(sunUV-vUv)/${SHAFT_TAPS.toFixed(1)};
      vec2 uv=vUv+stride*jitter;
      float ray=0., weight=1., totalWeight=0.;
      for(int i=0;i<${SHAFT_TAPS};i++){
        ray+=texture2D(maskTex,uv).r*weight; totalWeight+=weight; weight*=.96; uv+=stride;
      }
      gl_FragColor=vec4(vec3(ray/totalWeight),1.);
    }`,
};
// Keep the disabled final program byte-for-byte identical to the shipped R9 program.
// The cloud field as one program needs it. Seen from high up, or for a map's own shadows, it takes the scale uniform. A map's
// own shadows (options.cloudmap = [low, high] from cloudOfMap) also get their band written into the text and the haze uniform:
// cloudHaze is the scene fog's density, and the shadow fades as the ground behind that fog does. With neither, the R10 text.
function cloudGlsl(options) {
  let glsl = CLOUD_GLSL;
  if (options.cloudhigh || options.cloudmap) glsl = glsl.replace('cloudTime, cloudStrength;', 'cloudTime, cloudStrength, cloudScale;').replace('/'+CLOUD.scale.toFixed(1)+';', '/('+CLOUD.scale.toFixed(1)+'*cloudScale);');
  if (options.cloudmap) {
    const band = `smoothstep(${CLOUD.low.toFixed(2)},${CLOUD.high.toFixed(2)},density)`;
    if (!glsl.includes(band) || !glsl.includes('uniform vec2 cloudDirection;')) throw Error('Cloud field boundary missing');
    glsl = glsl.replace(band, `smoothstep(${options.cloudmap[0].toFixed(4)},${options.cloudmap[1].toFixed(4)},density)`).replace('uniform vec2 cloudDirection;', 'uniform vec2 cloudDirection;\nuniform float cloudHaze;');
  }
  if (options.cloudtake > 1) { // the map lets darker ground take the shadow: its two brightnesses are written into the text
    if (!glsl.includes(CLOUD_TAKE_GLSL)) throw Error('Cloud field boundary missing');
    glsl = glsl.replace(CLOUD_TAKE_GLSL, `smoothstep(${(CLOUD_TAKE.low / options.cloudtake).toFixed(4)},${(CLOUD_TAKE.high / options.cloudtake).toFixed(4)},lum)`);
  }
  return glsl;
}
export function lightFinalShader(legacy, options) {
  if (!options.shafts && !options.cloud && !options.mist && !options.farshadow && !options.mirror && !options.postdebug) return legacy;
  if (!legacy.includes('void main(){') || !legacy.includes('if(bloomStrength>0.)')) throw Error('Post composite shader boundary missing');
  const depth=options.shafts || options.cloud || options.mist || options.farshadow || options.mirror;
  const mode=options.postdebug;
  const declarations=(depth ? DEPTH_GLSL : '')+(options.cloud ? cloudGlsl(options) : '')+(options.mist ? MIST_GLSL : '')+
    (options.farshadow ? FAR_SHADOW_GLSL : '')+
    (options.shafts ? '\nuniform sampler2D shaftTex; uniform float shaftStrength;\n' : '')+(options.mirror ? MIRROR_GLSL : '');
  let start='';
  if(depth) start+=`float depthValue=texture2D(depthTex,vUv).x; bool skyPixel=kzSky(depthValue);
    vec3 pointView=kzViewPosition(vUv,depthValue);`;
  if(mode==='depth') start+=depth ? 'gl_FragColor=vec4(vec3(skyPixel?1.:clamp(length(pointView)/viewFar,0.,1.)),1.); return;' : 'gl_FragColor=vec4(0.,0.,0.,1.); return;';
  if(mode==='shafts') start+=options.shafts ? 'gl_FragColor=vec4(vec3(shaftStrength>0.?texture2D(shaftTex,vUv).r*shaftStrength:0.),1.); return;' : 'gl_FragColor=vec4(0.,0.,0.,1.); return;';
  if(mode==='valley') start+=options.mist ? 'gl_FragColor=vec4(vec3(skyPixel?0.:kzValley(kzWorldPosition(pointView).xz).r),1.); return;' : 'gl_FragColor=vec4(0.,0.,0.,1.); return;';
  if(mode==='farshadowmap') start+=options.farshadow ? `
    vec2 mapUV=(vUv-vec2(${FAR_SHADOW.mapInset}))/${FAR_SHADOW.mapPreview};
    if(all(greaterThanEqual(mapUV,vec2(0.0)))&&all(lessThanEqual(mapUV,vec2(1.0)))){
      gl_FragColor=vec4(vec3(farReady>.5?texture2D(farTown,mapUV).r:1.0),1.0);return;
    }` : '';
  const shadow=options.farshadow ? `
    vec3 farPoint=kzWorldPosition(pointView);
    vec3 farNormal=normalize(cross(dFdx(farPoint),dFdy(farPoint)));
    if(dot(farNormal,cameraWorld[3].xyz-farPoint)<0.0)farNormal=-farNormal;
    float farAmount=skyPixel?0.0:kzFarShadow(farPoint,farNormal);` : '';
  // The still lake's image goes in first, so shade, cloud shadow and mist then fall on the water as on any other surface.
  // The far shore itself only gets its mist in this pass, so its image takes mist here too: as much as, with the water's own
  // mist that follows, adds up to what the shore itself shows. Counting both in full would whiten the image twice.
  const mirror=options.mirror ? `
    vec4 mirrorHit=skyPixel?vec4(0.):kzMirror(kzWorldPosition(pointView),cameraWorld[3].xyz);
    if(mirrorHit.z>0.){
      vec3 mirrorColor=max(texture2D(sceneTex,mirrorHit.xy).rgb,vec3(0.));`+(options.mist ? `
      if(mirrorHit.w<.5){
        vec3 mirrorPoint=kzWorldPosition(kzViewPosition(mirrorHit.xy,texture2D(depthTex,mirrorHit.xy).x));
        float mirrorOwn=kzMistAmount(kzWorldPosition(pointView));
        float mirrorMist=max(0.,(kzMistAmount(mirrorPoint)-mirrorOwn)/max(1.-mirrorOwn,.0001));
        if(mirrorMist>0.) mirrorColor=mix(mirrorColor,kzMistColor(mirrorPoint),mirrorMist);
      }` : '')+`
      c=mix(c,mirrorColor*vec3(${MIRROR.tint.map(v=>v.toFixed(2)).join(',')}),mirrorHit.z);
    }`+(mode==='mirror' ? 'gl_FragColor=vec4(vec3(mirrorHit.z),1.); return;' : '') : (mode==='mirror' ? 'gl_FragColor=vec4(0.,0.,0.,1.); return;' : '');
  const shadowEffect=mirror+shadow+(mode==='farshadow' ? `gl_FragColor=vec4(vec3(${options.farshadow?'farAmount':'0.0'}),1.0);return;` : '')+
    (options.farshadow?'c=kzFarApply(c,farAmount);':'');
  const cloud=options.cloud ? 'float cloudAmount=skyPixel?0.:kzCloudAmount(kzWorldPosition(pointView),c)'+(options.cloudmap ? '*exp(-dot(pointView,pointView)*cloudHaze*cloudHaze)' : '')+';' : '';
  const mist=options.mist ? 'float mistAmount=skyPixel?0.:kzMistAmount(kzWorldPosition(pointView));' : '';
  const effect=shadowEffect+cloud+(mode==='cloud' ? `gl_FragColor=vec4(vec3(${options.cloud ? '1.-cloudAmount' : '1.'}),1.); return;` : '')+
    (options.cloud ? 'c*=vec3(1.-cloudAmount*1.03,1.-cloudAmount,1.-cloudAmount*.82);' : '')+
    mist+(mode==='mist' ? `gl_FragColor=vec4(vec3(${options.mist ? 'mistAmount' : '0.'}),1.); return;` : '')+
    (options.mist ? 'if(mistAmount>0.) c=mix(c,kzMistColor(kzWorldPosition(pointView)),mistAmount);' : '')+
    (options.shafts ? `vec2 rayDelta=(vUv-sunUV)*vec2(aspect,1.);
      if(shaftStrength>0.) c+=sunColor*min(${SHAFT.cap.toFixed(2)},texture2D(shaftTex,vUv).r*shaftStrength*${SHAFT.gain.toFixed(2)})*exp(-dot(rayDelta,rayDelta)/${SHAFT.reach.toFixed(2)})*(skyPixel?${SHAFT.sky.toFixed(2)}:${options.shaftdepth ? `1.-exp(-length(pointView)/${SHAFT_DEPTH_M.toFixed(1)})` : '1.'});` : '');
  return declarations+legacy.replace('void main(){','void main(){'+start)
    .replace('if(bloomStrength>0.)',effect+'\n      if(bloomStrength>0.)');
}
