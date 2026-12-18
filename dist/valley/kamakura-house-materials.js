// W2c-9g: flat kit colors -> shared procedural house surfaces (geometry/lighting unchanged).
import * as THREE from 'three';
import { PHOTO_GLSL, PHOTO_TEX_DATA, photoUrl, photoSampler, photoBlendUniform } from './kamakura-photo-tex.js';
import { HOUSE_SURFACE as S, HOUSE_PALETTE, houseTextureRows, facilityPreservesPigment, facilityInterior, HOUSE_RELIEF as R, HOUSE_OPENING_GLSL, HOUSE_BROAD_GLSL, HOUSE_WOOD_MEAN, HOUSE_AMBIENT, houseAmbientEnabled, HOUSE_FACILITY6_GLSL, HOUSE_FACILITY7_GLSL } from './kamakura-house-texture.js';
import { HOUSE_LOOK as L, houseLookColors, houseStrawGLSL } from './kamakura-house-look.js';
// W2c-9p: houses/facilities reuse immutable CPU pixels; each owner retains its own
// DataTexture and disposal. Generation still yields after at most one 8ms slice.
const atlasPixels = new Map();
async function generateAtlas(size) {
  const rows=houseTextureRows(size);let result,start=performance.now();
  do {
    result=rows.next();
    if(!result.done && performance.now()-start>=8){await new Promise(resolve=>setTimeout(resolve,0));start=performance.now();}
  } while(!result.done);
  return result.value;
}
async function atlas(size) {
  if(!atlasPixels.has(size))atlasPixels.set(size,generateAtlas(size).catch(error=>{atlasPixels.delete(size);throw error;}));
  const texture = new THREE.DataTexture(await atlasPixels.get(size), size, size, THREE.RGBAFormat);
  texture.internalFormat = 'RGBA8'; // W2c-9r2 facility: explicit mip-capable storage.
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter; texture.anisotropy = 4; texture.needsUpdate = true;
  return texture;
}
// W2c-9r1 house: allocate final sizes before upload; adaptation only swaps the sampler.
export async function createHouseTextures({quality='standard',parts=false} = {}) {
  const texture=await atlas(parts && quality==='light'?128:512);
  if(parts && quality!=='light') {
    const small=await atlas(128);texture.userData.houseSmall=small;
    texture.addEventListener('dispose',()=>small.dispose());
  }
  return texture;
}
const paletteGLSL = Object.entries(HOUSE_PALETTE).map(([name,c]) => `const vec3 house_${name} = vec3(${c.map(v=>v.toFixed(4)).join(",")});`).join("\n");
const photoKeys = ['wallWoodA','wallWoodB','wallPlaster','roofThatch','roofThatchOld','roofTile','stoneRubble'];
const photoMeters = key => PHOTO_TEX_DATA[key].meters.toFixed(3);
const vertexPars = `
#ifdef HOUSE_HALL7
attribute vec4 houseHallWall;
varying vec4 vHouseHallWall;
#endif
#ifdef HOUSE_FACILITY7
varying float vHouseWeatherSeed;
#endif
#if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
attribute vec2 houseWallSpan;
attribute vec2 houseWallHeight;
attribute vec2 houseRoofHeight;
#endif
varying vec3 vHouseObj; varying vec3 vHouseN; varying vec3 vHouseRandom; varying float vHouseNorth;
#ifdef HOUSE_FACILITY
attribute float houseLocalY;
attribute float houseTimber;
varying float vHouseTimber;
#endif
varying vec3 vHouseRoofP; varying vec3 vHouseRoofN; varying vec3 vHouseScale;
#if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
varying vec2 vHouseWallSpan;
varying vec2 vHouseWallHeight;
varying vec2 vHouseRoofHeight;
#endif
float houseHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }`;
const vertexBody = `
#ifdef HOUSE_HALL7
vHouseHallWall=houseHallWall;
#endif
vHouseObj = transformed;
#if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
vHouseWallSpan=houseWallSpan;
vHouseWallHeight=houseWallHeight;
vHouseRoofHeight=houseRoofHeight;
#endif
#ifdef HOUSE_FACILITY
vHouseObj.y = houseLocalY;
vHouseTimber = houseTimber;
#endif
vHouseN = normalize(objectNormal);
vHouseRoofP = vHouseObj; vHouseRoofN = vHouseN; vHouseScale=vec3(1.0);
#ifdef USE_INSTANCING
 // R3: local orientation with metre density even when an instance is enlarged.
 vec3 houseScale=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 vHouseScale=houseScale; vHouseRoofP *= houseScale; vHouseRoofN=normalize(objectNormal/houseScale);
#endif
vec2 houseOrigin = modelMatrix[3].xz;
vec3 houseWorldN = mat3(modelMatrix) * objectNormal;
#ifdef USE_INSTANCING
 houseOrigin = (modelMatrix * instanceMatrix[3]).xz;
 houseWorldN = mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal;
#endif
#ifdef HOUSE_FACILITY7
// World origin + face orientation, independent of instanceColor / placement order.
vHouseWeatherSeed=houseHash(houseOrigin+normalize(houseWorldN).xz*37.0);
#endif
vHouseNorth = max(0.0, -normalize(houseWorldN).z);
vHouseRandom = vec3(houseHash(houseOrigin), houseHash(houseOrigin+vec2(19.0,7.0)), houseHash(houseOrigin+vec2(-11.0,31.0)));
#if defined(HOUSE_PARTS) && defined(USE_INSTANCING_COLOR)
 vHouseRandom = instanceColor;
#endif`;
const fragmentPars = `
#ifdef HOUSE_HALL7
varying vec4 vHouseHallWall;
#endif
varying vec3 vHouseObj; varying vec3 vHouseN; varying vec3 vHouseRandom; varying float vHouseNorth;
varying vec3 vHouseRoofP; varying vec3 vHouseRoofN; varying vec3 vHouseScale;
#if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
varying vec2 vHouseWallSpan;
varying vec2 vHouseWallHeight;
varying vec2 vHouseRoofHeight;
#endif
#ifdef HOUSE_FACILITY
varying float vHouseTimber;
#endif
uniform float houseRelief, houseInterior;
uniform float housePhoto, housePhotoAdapt, houseDebug, houseGain;
uniform float houseOpenings, houseKind, houseFoundation;
uniform float uPhotoBlend;
${photoKeys.map(key=>`uniform sampler2D hPhoto_${key};`).join('\n')}
${PHOTO_GLSL}
// W2c-10 facility: Grad variants keep every screen derivative outside material branches.
vec3 housePhotoRead(sampler2D photoMap, vec2 uv, vec2 gx, vec2 gy, float roofWeight) {
 #ifndef HOUSE_LIGHT
 if(roofWeight>0.0)return kzPhotoHexGrad(photoMap,uv,1.2,0.0,gx,gy);
 #endif
 return kzPhotoGrad(photoMap,uv,gx,gy);
}
// W2c-10b F7: isolated white flecks -> compressed highlights, mean corrected.
float houseWoodRatio(float r,float meanRatio){return (min(r,1.0)+.45*max(r-1.0,0.0))/meanRatio;}
uniform sampler2D houseAtlas;
uniform float houseStrength, houseBump, houseDirt;
uniform vec2 houseRoofBand;
uniform float houseRole, houseDetail, houseKeepPigment;
uniform vec3 houseFrame;
${paletteGLSL}
float houseHash(vec2 p) { return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }

#ifdef HOUSE_FACILITY7
varying float vHouseWeatherSeed;
uniform float houseWeatherQuality;
uniform vec4 houseInteriorFrame;
${HOUSE_FACILITY7_GLSL}
#endif
${HOUSE_OPENING_GLSL}
${HOUSE_BROAD_GLSL}
#ifdef HOUSE_FACILITY6
${HOUSE_FACILITY6_GLSL}
uniform float houseRimQuality;
#endif
vec4 houseTri(vec3 p, vec3 w, float flip) {
 return texture2D(houseAtlas,p.zy)*w.x + texture2D(houseAtlas,mix(p.xz,p.zx,flip))*w.y + texture2D(houseAtlas,p.xy)*w.z;
}`;
const fragmentBody = `
// W2c-9g2: role colors and metre-scale patches persist; only fine detail fades.
float houseFade = houseStrength;
float houseFine = houseDetail * houseStrength * (1.0-smoothstep(${S.near.toFixed(1)},${S.far.toFixed(1)},length(vViewPosition)));
float houseHeight = 0.0;
vec3 houseInteriorFill = vec3(0.0);
#ifdef HOUSE_FACILITY6
float houseRoofEdge=0.0, houseSunVisibility=0.0;
#endif
 vec3 hn = normalize(vHouseN), hw = pow(abs(hn),vec3(4.0)); hw /= max(dot(hw,vec3(1.0)),.0001);
 vec3 hp = vHouseObj + vec3(vHouseRandom.y*17.0,0.0,vHouseRandom.z*17.0);
 float stone = step(vHouseObj.y,${S.base.toFixed(1)});
 float roof = (1.0-stone)*step(${S.roof.toFixed(2)},hn.y);
 float board = 1.0-step(${S.wood.toFixed(2)},vHouseRandom.z);
 #ifdef HOUSE_PARTS
 // W2c-9r2 facility: abrupt yellow/wood join -> weathered transition at the eave.
 roof=(1.0-stone)*max(smoothstep(.28,.58,hn.y),smoothstep(houseRoofBand.x-.55,houseRoofBand.x+.55,vHouseObj.y));
 #else
 roof=max(roof,(1.0-stone)*step(houseRoofBand.x-.12,vHouseObj.y));
 #endif
 float tile = 0.0, post = 0.0;
 #ifdef HOUSE_FACILITY
 stone = float(houseRole == 3.0);
 roof = (1.0-stone)*max(float(houseRole == 4.0),step(${S.roof.toFixed(2)},hn.y));
 tile = roof; board = float(houseRole == 1.0); post = float(houseRole == 5.0);
 #ifdef HOUSE_PARTS
 // W2c-9r3 facility: actual slender connected members, never a painted wall grid.
 post=max(post,float(houseRole==2.0)*vHouseTimber*houseRelief);
 #endif
 roof *= 1.0-post;
 #ifdef HOUSE_PARTS
 // Frame band uses each node's actual height, never the default 3m eave.
 float floorY=houseFrame.x;
 // W2c-9r2 facility: painted-on grid/dashes -> uninterrupted plaster.
 stone=max(stone,float(houseRole==2.0)*step(vHouseObj.y,floorY+.4));
 roof=(1.0-stone)*(1.0-post)*roof;
 if(houseRole==6.0 || houseRole==7.0 || houseRole==8.0){stone=0.0;roof=0.0;tile=0.0;post=0.0;}
 #endif
 #endif

// W2c-10 facility: local unscaled texture -> metre wall / downhill roof frame.
vec3 hpn=normalize(vHouseRoofN), hpp=vHouseRoofP;
vec3 hDown=hpn*hpn.y-vec3(0.0,1.0,0.0);
hDown=length(hDown)>.05?normalize(hDown):vec3(0.0,0.0,1.0);
vec3 hAcross=normalize(cross(hDown,hpn));
float hWallX=abs(hpn.z)>abs(hpn.x)?hpp.x*sign(hpn.z):-hpp.z*sign(hpn.x);
vec2 hWallUV=vec2(hWallX,hpp.y), hRoofUV=vec2(dot(hpp,hAcross),dot(hpp,hDown));
vec2 hPhotoUV=mix(hWallUV,hRoofUV,step(.5,roof));
hPhotoUV+=vHouseRandom.yz*17.0;
vec2 hPhotoDx=dFdx(hPhotoUV),hPhotoDy=dFdy(hPhotoUV);
float hWet=(1.0-smoothstep(0.0,.5,hpp.y-houseFrame.x)) * stone;
float hBlend=housePhoto*housePhotoAdapt*uPhotoBlend*houseFade;
#ifdef HOUSE_FACILITY
// Painted walls/interiors retain their treatment; dark roof tiles still get surface relief.
if(houseKeepPigment>0.0 && roof<.5)hBlend=0.0;
if(houseRole==6.0 || houseRole==7.0)hBlend=0.0;
#endif
vec3 hPhoto=vec3(0.0,0.0,1.0);
float hRough=.92, hPhotoAmount=1.0;
// Only one selected surface is read (three reads for a standard roof, one in light).
// W2c-10b F6: the stone band and door share the kit's actual foundation top.
#if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
 if(hBlend>0.0)stone=step(0.0,vHouseObj.y)*step(vHouseObj.y,houseFoundation);
#endif
if(hBlend>0.0){
 if(stone>.5){
  hPhoto=housePhotoRead(hPhoto_stoneRubble,hPhotoUV/${photoMeters('stoneRubble')},hPhotoDx/${photoMeters('stoneRubble')},hPhotoDy/${photoMeters('stoneRubble')},0.0);
  hRough=mix(.85,.60,hWet);
 }else if(roof>.5){
  #ifdef HOUSE_FACILITY
  hPhoto=housePhotoRead(hPhoto_roofTile,hPhotoUV/${photoMeters('roofTile')},hPhotoDx/${photoMeters('roofTile')},hPhotoDy/${photoMeters('roofTile')},1.0);
  hRough=.55+.10*vHouseRandom.x;
  #else
  if(vHouseRandom.x>.80 && vHouseNorth>.5){
   hPhoto=housePhotoRead(hPhoto_roofThatchOld,hPhotoUV/${photoMeters('roofThatchOld')},hPhotoDx/${photoMeters('roofThatchOld')},hPhotoDy/${photoMeters('roofThatchOld')},1.0);
  }else{
   hPhoto=housePhotoRead(hPhoto_roofThatch,hPhotoUV/${photoMeters('roofThatch')},hPhotoDx/${photoMeters('roofThatch')},hPhotoDy/${photoMeters('roofThatch')},1.0);
  }
  hRough=1.0;
  #endif
 }else if(board>.5 || post>.5){
  // W2c-11 facility6 FH2: horizontal boards 35% -> 12%; correction uses the same choice.
  #if defined(HOUSE_FACILITY6) && !defined(HOUSE_FACILITY)
  bool hHorizontal=vHouseRandom.y>.88 && post<.5;
  #else
  bool hHorizontal=vHouseRandom.y>.65 && post<.5;
  #endif
  if(hHorizontal){
   hPhoto=housePhotoRead(hPhoto_wallWoodB,hPhotoUV/${photoMeters('wallWoodB')},hPhotoDx/${photoMeters('wallWoodB')},hPhotoDy/${photoMeters('wallWoodB')},0.0);
  }else{
   hPhoto=housePhotoRead(hPhoto_wallWoodA,hPhotoUV/${photoMeters('wallWoodA')},hPhotoDx/${photoMeters('wallWoodA')},hPhotoDy/${photoMeters('wallWoodA')},0.0);
  }
  hPhoto.z=houseWoodRatio(hPhoto.z,hHorizontal?${HOUSE_WOOD_MEAN.wallWoodB}:${HOUSE_WOOD_MEAN.wallWoodA});
  // Mip/distance fade returns to the palette mean, including the correction term.
  hPhoto.z=mix(hPhoto.z,1.0,smoothstep(40.0,120.0,length(vViewPosition)));
  hRough=.80;
 }else{
  #ifdef HOUSE_FACILITY
  if(houseRole==8.0){
   hPhoto=housePhotoRead(hPhoto_stoneRubble,hPhotoUV/${photoMeters('stoneRubble')},hPhotoDx/${photoMeters('stoneRubble')},hPhotoDy/${photoMeters('stoneRubble')},0.0);
   hRough=.85;
  }else{
   // W2c-10b FIX1 FX2: hex-blended worn plaster -> one weak soil-plaster read.
   // hPhotoUV already has a stable per-hall origin offset; derivatives are above branches.
   hPhoto=kzPhotoGrad(hPhoto_wallPlaster,hPhotoUV/2.000,hPhotoDx/2.000,hPhotoDy/2.000);
   hPhoto.xy*=.4; hPhoto.z=mix(1.0,hPhoto.z,.4);
   hPhotoAmount=1.0;
  }
  #else
  hPhoto=housePhotoRead(hPhoto_wallPlaster,hPhotoUV/${photoMeters('wallPlaster')},hPhotoDx/${photoMeters('wallPlaster')},hPhotoDy/${photoMeters('wallPlaster')},0.0);
  #endif
 }
}
// W2c-10 F4: derivatives and opening coverage are outside all divergent branches.
float hWallY=hpp.y-houseFrame.x;
#ifndef HOUSE_FACILITY
hWallY-=.5*vHouseScale.y;
#endif
vec2 hWallDx=dFdx(hWallUV), hWallDy=dFdy(hWallUV);
#if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
 float hOpX=abs(hpn.z)>abs(hpn.x)?hpp.x:hpp.z;
 float hFace=abs(hpn.z)>abs(hpn.x)?(hpn.z>0.0?0.0:1.0):(hpn.x>0.0?2.0:3.0);
 vec2 hBounds=abs(hpn.z)>abs(hpn.x)?vHouseWallSpan*vHouseScale.x:vHouseWallSpan*vHouseScale.z;
 float hPitch=3.0+2.0*houseHash(vec2(houseKind,9.0));
 vec4 hOp=houseOpeningCell(floor(hOpX/hPitch),houseKind,vHouseRandom.z,hFace,hBounds);
 // W2c-10b FIX2 FX3: fixed tall candidates -> fit to each scaled wall above its floor.
 float hOpFloor=houseFoundation*vHouseScale.y;
 float hOpAvail=min(houseRoofBand.x,vHouseWallHeight.y)*vHouseScale.y-.10-hOpFloor;
 float hOpDoor=1.0-step(.1,hOp.w);
 hOp.z=mix(.5,min(1.75,.90*hOpAvail),hOpDoor);
 hOp.w=hOpFloor+mix(clamp(.55*hOpAvail,.65,max(.65,hOp.w)),0.0,hOpDoor);
 // W2c-10b FIX3: every face may carry openings (hFace only keys the hash), as before facility5; the one-face gate hid most doors.
 float hOpValid=step(max(houseFoundation,vHouseWallHeight.x)*vHouseScale.y,hOp.w)
  *step(hOp.w+hOp.z,min(houseRoofBand.x,vHouseWallHeight.y)*vHouseScale.y-.10)
  *mix(1.0,step(1.0,hOp.z),hOpDoor);
 vec2 hOpUV=vec2(hOpX-hOp.x,hpp.y-hOp.w);
 // Analytic pixel coverage keeps the recess edge and fine bars stable under minification.
 vec2 hOpAA=max(fwidth(vec2(hOpX,hpp.y)),vec2(.003));
 float hOpInside=(1.0-smoothstep(hOp.y*.5-hOpAA.x,hOp.y*.5+hOpAA.x,abs(hOpUV.x)))
  *(1.0-smoothstep(hOp.z*.5-hOpAA.y,hOp.z*.5+hOpAA.y,abs(hOpUV.y-hOp.z*.5)))*step(.1,hOp.y);
 float hFrame=(1.0-smoothstep(hOp.y*.5-.045-hOpAA.x,hOp.y*.5-.045+hOpAA.x,abs(hOpUV.x)))
  *(1.0-smoothstep(hOp.z*.5-.045-hOpAA.y,hOp.z*.5-.045+hOpAA.y,abs(hOpUV.y-hOp.z*.5)));
 // 7cm bars integrate to their .018/.07 duty cycle, then their contrast dies near 25m.
 float hBarWidth=.018/.07, hBarU=hOpUV.x/.07, hBarPixel=max(hOpAA.x/.07,.0001);
 float hBarCoverage=(houseBarIntegral(hBarU+hBarPixel*.5,hBarWidth)-houseBarIntegral(hBarU-hBarPixel*.5,hBarWidth))/hBarPixel;
 float hBarResolve=1.0-smoothstep(18.0,28.0,length(vViewPosition));
 float hBars=mix(hBarWidth,hBarCoverage,hBarResolve);
 float hOpMask=hOpValid*step(hOp.w,hpp.y)*hOpInside*(1.0-stone)*(1.0-roof)*(1.0-post)*(1.0-abs(hpn.y));
 float hDoorRatio=1.0;
 // Doors in plaster use wood as well. The explicit gradients were taken before any branch.
 if(hBlend*houseOpenings*hOpMask>0.0 && hOp.w-houseFoundation*vHouseScale.y<.1){
  vec3 hDoorPhoto=kzPhotoGrad(hPhoto_wallWoodA,hWallUV/${photoMeters('wallWoodA')},hWallDx/${photoMeters('wallWoodA')},hWallDy/${photoMeters('wallWoodA')});
  hDoorRatio=houseWoodRatio(hDoorPhoto.z,${HOUSE_WOOD_MEAN.wallWoodA});
 }
#endif
#ifdef HOUSE_FACILITY7
// All pixel footprints are evaluated before divergent material/interior branches.
vec3 hWeatherPixel=max(fwidth(hpp),vec3(.001));
float hWeatherPixelX=max(fwidth(hWallX),.001);
float hInteriorAcross=dot(vHouseObj.xz,vec2(-houseInteriorFrame.y,houseInteriorFrame.x));
float hInteriorDepth=houseInteriorFrame.z-dot(vHouseObj.xz,houseInteriorFrame.xy);
float hInteriorAcrossPixel=max(fwidth(hInteriorAcross),.001);
float hInteriorDepthPixel=max(fwidth(hInteriorDepth),.001);
#endif
if (houseFade > 0.0) {
 // W2c-9g3: metre dimensions, long smooth warp; avoid rotated board/straw grids.
 vec3 roofP = hp;
 roofP.x += .045*sin(hp.z*.19+sin(hp.x*.13));
 roofP.z += .045*sin(hp.x*.17+sin(hp.z*.11));
 roofP /= 8.0;
 float flip = step(abs(hn.z),abs(hn.x))*roof;
 vec4 texel = vec4(.5);
 if (houseFine > 0.0) {
  texel = houseTri(roofP,hw,flip);
  #ifndef HOUSE_LIGHT
   vec3 rotated = vec3(hp.z,hp.y,-hp.x)*.371;
   vec4 low = houseTri(rotated/8.0,hw,flip);
   texel.b = texel.b*.6+low.b*.4;
  #endif
 }
 // W2c-9r2 facility: all thatch uses coarse straw rather than board seams.
 float roofSurface=texel.r;
 #ifdef HOUSE_PARTS
 roofSurface=texel.r; // R2 thatch never borrows the fine board seams.
 #ifndef HOUSE_FACILITY
 // W2c-9r3 facility: stretched horizontal atlas bands -> slope-aligned dry straw.
 vec3 rn=normalize(vHouseRoofN);
 vec3 down=vec3(0.0,1.0,0.0)-rn*rn.y;
 down=length(down)>.05?normalize(down):vec3(0.0,0.0,1.0);
 vec3 across=normalize(cross(down,rn));
 vec2 strawUV=vec2(dot(vHouseRoofP,across),dot(vHouseRoofP,down));
 strawUV.x+=vHouseRandom.y*17.0;
 float su=strawUV.x+.012*sin(strawUV.y*1.7+sin(strawUV.x*.71));
 // W2c-9r3 fix: a strictly periodic sine read as corrugated iron (R3 review). The phase and the strength wander, so the spacing varies.
 float sw=3.4*sin(su*7.3+sin(strawUV.y*.9))+2.2*sin(su*3.1+strawUV.y*.8);
 float sf=su*${(2*Math.PI/R.straw).toFixed(8)}+sw+.5*sin(strawUV.x*2.3);
 float sa=.85+.35*sin(strawUV.x*.83+strawUV.y*.37)*sin(strawUV.x*.29-strawUV.y*.51);
 float sc=su*${(2*Math.PI/R.bundle).toFixed(8)}+sin(strawUV.y*.63)+1.4*sin(su*2.1);
 // Analytic footprint integration tends to the mean without a distance-only seam.
 float strawDetail=${R.fine}*sa*sin(sf)*exp(-.5*pow(fwidth(sf),2.0))+${R.coarse}*sin(sc)*exp(-.5*pow(fwidth(sc),2.0));
 roofSurface=mix(roofSurface,.5+strawDetail,houseRelief);
 #endif
 #endif
 float surface = mix(mix(texel.b,texel.g,board),roofSurface,roof);
 surface = mix(surface,texel.a,stone);
 // Integrate fine lines over pixel footprint as well as the existing distance band.
 float pixelFade = 1.0-smoothstep(.015,.12,max(length(dFdx(hp)),length(dFdy(hp))));
 #if defined(HOUSE_PARTS) && defined(HOUSE_FACILITY)
 // Plaster is smooth; irregular stone channel has weak relief, no black joints.
 surface=mix(surface,.5,float(houseRole==2.0)*(1.0-roof)*(1.0-stone));
 if(houseRole==3.0)surface=mix(.5,texel.a,.28);
 // R3: irregular atlas joints remain weak, but readable on light lime walls.
 if(houseRole==8.0)surface=mix(.5,texel.a,mix(.20,1.15,houseRelief));
 #endif
 // Straw has its own footprint integration; the old .12m cutoff erased readable bundles.
 #if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
 pixelFade=mix(pixelFade,1.0,roof*houseRelief);
 #endif
 float detail = (1.0-hBlend)*(surface-.5)*${S.detail.toFixed(2)}*houseFine*pixelFade;
 #if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
 // W2c-10b F8: photograph grain alone -> slope-aligned integrated fibre bundles.
 detail+=hBlend*roof*strawDetail*.45*houseFine*houseRelief;
 #endif
 float overlap = (1.0-hBlend)*(1.0-smoothstep(.03,.13,abs(sin(hp.y*22.0))))*tile*houseFine*pixelFade;
 float eave = (1.0-smoothstep(0.0,.38,abs(vHouseObj.y-houseRoofBand.x)))*roof;
 // W2c-10b F8: flat lower edge -> 0.15--0.30m irregular thickness shadow.
 #if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
 float hEaveHeight=.15+.15*houseHash(vec2(floor(hWallX/.19),vHouseRandom.y*23.0));
 float hAboveEave=(vHouseObj.y-vHouseRoofHeight.x)*vHouseScale.y;
 float hThatchEdge=(1.0-smoothstep(hEaveHeight-.04,hEaveHeight+.04,hAboveEave))*step(0.0,hAboveEave)*roof*step(.01,vHouseRoofHeight.y-vHouseRoofHeight.x);
 eave=mix(eave,hThatchEdge,hBlend);
 #ifdef HOUSE_FACILITY6
 // FH3: only the bottom 6cm of an actual sloped roof, including low annexes.
 houseRoofEdge=hThatchEdge*(1.0-smoothstep(.015,.06,hAboveEave));
 #endif
 #endif
 float ridge = smoothstep(houseRoofBand.y-.26,houseRoofBand.y,vHouseObj.y)*roof;
 #if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
 ridge=mix(ridge,smoothstep(-.20,0.0,(vHouseObj.y-vHouseRoofHeight.y)*vHouseScale.y)*roof*step(.01,vHouseRoofHeight.y-vHouseRoofHeight.x),hBlend);
 #endif
 // W2c-10b FIX2 FX4: all parts (houses/halls/facilities), even photo=0, use noise.
 #if defined(HOUSE_PARTS) && !defined(HOUSE_BROAD_LEGACY)
 float broad=houseBroad(hPhotoUV.x,hPhotoUV.y);
 #else
 float broad = ${S.broad.toFixed(2)}*(.65*sin(hp.x*2.1+sin(hp.z*1.7)+hp.y*.9)+.35*sin(hp.y*3.1+hp.z*2.3));
 #endif
 float mud = (1.0-smoothstep(0.0,1.0,vHouseObj.y))*(1.0-roof);
 float underEave=(1.0-roof)*(1.0-smoothstep(0.0,.65,abs(vHouseObj.y-houseRoofBand.x)));
 float rain=pow(.5+.5*sin(hp.x*7.3+sin(hp.z*2.7)),8.0)*(1.0-roof)*smoothstep(0.0,1.0,vHouseObj.y);
 #ifdef HOUSE_PARTS
 float relativeY=vHouseObj.y-houseFrame.x;
 mud=(1.0-smoothstep(0.0,1.8,relativeY))*(1.0-roof)*(1.0-abs(hn.y)*.6);
 underEave=(1.0-roof)*(1.0-smoothstep(0.0,.9,abs(vHouseObj.y-houseRoofBand.x)))*(1.0-abs(hn.y)*.6);
 #endif
 float stain = houseDirt*(.17*mud+.23*eave+.15*underEave+.09*rain);
 #ifdef HOUSE_PARTS
 stain += houseDirt*(.18+.22*vHouseRandom.z)*(1.0-smoothstep(0.0,.45,vHouseObj.y-houseFrame.x))*(1.0-roof);
 stain *= .7+.6*vHouseRandom.z;
 #ifdef HOUSE_FACILITY
 // Only soil contact and eaves collect visible wall dirt; no full-height rain dashes.
 stain=houseDirt*(.08*mud+.10*underEave+.12*eave);
 #endif
 #endif
 float moss = houseDirt*roof*vHouseNorth*max(0.0,broad)*.35;
 // W2c-10 facility: uniform/full-height dirt -> soil splash and irregular eave runoff.
 float hRainCell=floor(hWallX/.85), hRain=0.0;
 #if defined(HOUSE_FACILITY7) && !defined(HOUSE_FACILITY)
 // No legacy runoff hashes on a fully replaced vertical wall; never branch derivatives.
 if(hBlend<1.0 || roof>0.0 || stone>0.0 || abs(hpn.y)>.001){
 #endif
 for(int hj=-1;hj<=1;hj++){
  float hi=hRainCell+float(hj);
  float hCentre=(hi+.1+.8*houseHash(vec2(hi,vHouseRandom.z*31.0)))*.85;
  float hWidth=.018+.055*houseHash(vec2(hi,19.0));
  hRain=max(hRain,1.0-smoothstep(hWidth,hWidth+.025,abs(hWallX-hCentre)));
 }
 #if defined(HOUSE_FACILITY7) && !defined(HOUSE_FACILITY)
 }
 #endif
 float hY=hpp.y-houseFrame.x;
 #ifndef HOUSE_FACILITY
 hY-=mix(.5,houseFoundation,hBlend)*vHouseScale.y; // wall foot is above the foundation, in instance metres
 #endif
 float hSplashTop=.30+.20*houseHash(vec2(floor(hWallX/.16),vHouseRandom.z*23.0));
 float hMud=(1.0-smoothstep(0.0,hSplashTop,hY))*(1.0-roof);
 float hEaveDist=abs(vHouseObj.y-houseRoofBand.x);
 float hRunoff=hRain*(1.0-smoothstep(.12,1.4,hEaveDist))*(1.0-roof)*(1.0-stone);
 float hStain=houseDirt*(.25*hMud+.14*hRunoff+.15*underEave+.23*eave)*(.7+.6*vHouseRandom.z);
 stain=mix(stain,hStain,hBlend);
 float hMossZone=max(roof,(1.0-roof)*(1.0-smoothstep(.1,.7,hY)));
 moss=mix(moss,houseDirt*vHouseNorth*hMossZone*max(0.0,hPhoto.z-1.0)*.10,hBlend);
 #if defined(HOUSE_FACILITY7) && !defined(HOUSE_FACILITY)
 // FH4: replace legacy dirt/moss on walls only; roofs and foundation are unchanged.
 float hWeatherFoot=max(houseFoundation,vHouseWallHeight.x)*vHouseScale.y;
 float hWeatherHeight=max(.01,min(houseRoofBand.x,vHouseWallHeight.y)*vHouseScale.y-hWeatherFoot);
 float hWeatherY=hpp.y-hWeatherFoot;
 float hWeatherSpan=max(.01,hBounds.y-hBounds.x);
 float hWeatherMask=(1.0-stone)*(1.0-roof)*(1.0-post)*(1.0-abs(hpn.y));
 float hWeatherWeight=hBlend*hWeatherMask;
 float hWeatherMud=0.0,hWeatherStain=0.0;
 if(hWeatherWeight>0.0){
 hWeatherMud=houseWeatherMud(hWallX,hWeatherY,vHouseWeatherSeed);
 float hWeatherEave=houseWeatherEave(hWeatherY,hWeatherHeight,vHouseWeatherSeed);
 float hWeatherLine=houseWeatherLine(hWallX,houseWeatherTrack(hWallX,vHouseWeatherSeed),houseWeatherWidth(hWallX,vHouseWeatherSeed),hWeatherPixelX);
 float hWeatherLength=houseWeatherLength(hWallX,vHouseWeatherSeed);
 float hWeatherRun=houseWeatherRun(hWeatherHeight-hWeatherY,hWeatherLength);
 // Window positions only gate runoff; they never move the hashed tracks.
 float hSill=step(.1,hOp.w-houseFoundation*vHouseScale.y)*hOpValid*step(abs(hOpX-hOp.x),hOp.y*.5)*houseOpenings;
 hWeatherRun=max(hWeatherRun,hSill*houseWeatherRun(hOp.w-hpp.y,hWeatherLength));
 float hWeatherSeam=houseWeatherLine(fract(hWallX/.24)*.24,.12,.012,hWeatherPixelX)*(1.0-smoothstep(.35,.55,hWeatherY/hWeatherHeight))*board;
 float hWeatherContact=1.0-smoothstep(0.0,.04,max(0.0,hWeatherY));
 hWeatherStain=houseWeatherDirt(hWeatherMud,hWeatherEave,hWeatherContact,hWeatherLine*hWeatherRun,hWeatherSeam,hWeatherHeight,hWeatherSpan);
 }
 stain=mix(stain,0.0,hWeatherWeight);
 moss=mix(moss,0.0,hWeatherWeight);
#endif
 vec3 target = mix(mix(house_earth,house_oldEarth,vHouseRandom.x),mix(house_wood,house_oldWood,vHouseRandom.y),board);
 #ifdef HOUSE_FACILITY
 target = mix(house_plaster,house_wood,board);
 #endif
 // W2c-10b F9: hall plaster only; house palette and other facility roles stay unchanged.
 #if defined(HOUSE_PARTS) && defined(HOUSE_FACILITY)
 if(houseRole==2.0)target*=mix(1.0,.65,hBlend*(1.0-board));
 #endif
 target = mix(target,mix(house_roof,house_oldRoof,vHouseRandom.x),roof);
 target = mix(target,mix(house_stone,house_oldStone,vHouseRandom.y),stone); target = mix(target,house_tile,tile);
 target = mix(target,house_post,post);
 #ifdef HOUSE_PARTS
 #ifndef HOUSE_FACILITY
 target=mix(target,mix(house_thatch,house_oldThatch,vHouseRandom.x),roof);
 #else
 if(houseRole==2.0)target=mix(target,mix(house_lime,house_oldLime,vHouseRandom.x*.3)*mix(1.0,.65,hBlend),(1.0-roof)*(1.0-stone)*(1.0-post));
 if(houseRole==8.0)target=mix(house_lime,house_oldLime,vHouseRandom.x*.3);
 #endif
 #endif
 vec3 hc = mix(diffuseColor.rgb,target,.65);
 #ifdef HOUSE_PARTS
 hc=mix(diffuseColor.rgb,target,.92);
 #endif
 hc*=houseGain; // W2c-10 harmony: albedo gain that keeps houses readable once their ambient matches the Lambert world (&hgain=)
 float brightness = 1.0+(vHouseRandom.x*2.0-1.0)*${S.brightness.toFixed(2)};
 vec3 tone = vec3(brightness*(1.0+broad-stain+.10*ridge)) + moss*vec3(-.4,.12,-.3);
 float angle=(vHouseRandom.y*2.0-1.0)*${S.hue.toFixed(6)};
 vec3 axis=normalize(vec3(1.0)); hc=hc*cos(angle)+cross(axis,hc)*sin(angle)+axis*dot(axis,hc)*(1.0-cos(angle));
 // Ratio is centred on 1; convex strength mixing cannot change its mean.
 // Multiply the role colour before the original bounded/pigment-aware output.
 hc*=mix(1.0,hPhoto.z,hBlend*hPhotoAmount);
 float hDesaturate=hBlend*houseDirt*hMud*.18;
 #if defined(HOUSE_FACILITY7) && !defined(HOUSE_FACILITY)
 hDesaturate*=1.0-hWeatherWeight;

#endif
 hc=mix(hc,vec3(dot(hc,vec3(.2126,.7152,.0722))),hDesaturate);
 float high=max(max(diffuseColor.r,diffuseColor.g),diffuseColor.b), low=min(min(diffuseColor.r,diffuseColor.g),diffuseColor.b);
 bool painted=high-low>high*.35 || high<.025;
 #ifdef HOUSE_FACILITY
 painted=painted || houseRole==0.0;
 #endif
 vec3 aged=min(vec3(.45),max(vec3(0.0),hc*(tone+detail-.15*overlap)));
 #ifdef HOUSE_PARTS
 // Earth/wood are not painted accents. Unknown architectural parts get a role above.
 painted=false;
 #ifdef HOUSE_FACILITY
 painted=houseKeepPigment>0.0;
 if(houseRole==6.0){
   float patina=clamp(.5+broad*1.8+.15*hn.y+.13*sin(vHouseObj.y*.7)+detail,0.0,1.0);
   aged=mix(vec3(.065,.047,.027),vec3(.075,.12,.068),patina);
   aged*=1.0-stain*.6;
 }
 #endif
 #endif
 if(painted) aged=diffuseColor.rgb*clamp(1.0+broad*.35-stain+detail*.25,.65,1.0);
 #if defined(HOUSE_PARTS) && defined(HOUSE_FACILITY)
 // W2c-9r2 facility: source vermilion / dark interior -> scalar aging only.
 if(houseKeepPigment>0.0)aged=diffuseColor.rgb*clamp(1.0+broad*.18-stain+detail*.10,.78,1.0);
 // W2c-9r3 facility: flat dark source -> bounded vertical recess, beam shadow, back boards.
 if(houseInterior>0.0 && houseRelief>0.0){
   float iy=clamp((vHouseObj.y-houseFrame.x)/max(.1,houseRoofBand.y-houseFrame.x),0.0,1.0);
   float ix=abs(hn.z)>abs(hn.x)?vHouseObj.x:vHouseObj.z;
   float ib=exp(-pow((iy-.78)/.045,2.0));
   float ip=houseHash(vec2(floor(ix/.32),17.0))-.5;
   float it=clamp(.041-.027*iy-.008*ib+.006*ip,${R.interiorMin},${R.interiorMax});
   vec3 recess=it*vec3(1.06,.99,.89);
   aged=mix(aged,recess,houseRelief);
   // Neutral tone mapping compresses low radiance quadratically. A local fill floor
   // keeps the darkest recess above black even without direct illumination.
   houseInteriorFill=(recess*.65+vec3(.031))*houseRelief*houseFade;
   #ifdef HOUSE_FACILITY7
   // FH5: leave the original albedo + uncapped radiance floor intact, lift between members.
   float hNearOpening=houseInteriorDepth(hInteriorDepth,houseInteriorFrame.w);
   float hCeilingMember=houseInteriorMember(hInteriorDepth,hInteriorDepthPixel);
   float hWallMember=max(houseInteriorMember(vHouseObj.y-houseFrame.x,hWeatherPixel.y),houseInteriorMember(hInteriorAcross,hInteriorAcrossPixel));
   float hMembers=mix(hWallMember,hCeilingMember,step(.5,abs(hn.y)));
   float hUpper=smoothstep(.45,.75,iy);
   float hLift=houseInteriorLift(hNearOpening,hMembers,hUpper)*hUpper*houseWeatherQuality*housePhoto*housePhotoAdapt*uPhotoBlend*step(.1,houseInteriorFrame.w);
   aged+=hLift*vec3(1.06,.99,.89)*houseRelief;
   houseInteriorFill+=hLift*vec3(1.06,.99,.89)*.65*houseRelief*houseFade;
   #endif
 }

 #endif
 #if defined(HOUSE_FACILITY7) && !defined(HOUSE_FACILITY)
 // FH4: bounded multiplicative loss, independent of the broad colour/light variation.
 aged*=1.0-hWeatherStain*houseWeatherQuality*hWeatherWeight;
 aged*=mix(vec3(1.0),vec3(.96,1.0,.90),hWeatherWeight*houseWeatherQuality*hWeatherMud*houseWeatherBudget(hWeatherHeight,hWeatherSpan));
 #endif
 #ifdef HOUSE_HALL7
 // W2c-13 HL1: retain all R6 fine/broad detail; add dirt only on eligible exterior walls.
 float hHallWeight=hBlend*houseWeatherQuality*vHouseHallWall.w*(1.0-stone)*(1.0-roof)*(1.0-post)*(1.0-abs(hpn.y));
 if(hHallWeight>0.0 && hpp.y>=vHouseHallWall.x){
   float hHallY=hpp.y-vHouseHallWall.x;
   float hHallHeight=max(.01,vHouseHallWall.y),hHallSpan=max(.01,vHouseHallWall.z);
   float hHallMud=houseWeatherMud(hWallX,hHallY,vHouseWeatherSeed);
   float hHallEave=houseWeatherEave(hHallY,hHallHeight,vHouseWeatherSeed);
   float hHallLine=houseWeatherLine(hWallX,houseWeatherTrack(hWallX,vHouseWeatherSeed),houseWeatherWidth(hWallX,vHouseWeatherSeed),hWeatherPixelX);
   float hHallRun=hHallLine*houseWeatherRun(hHallHeight-hHallY,houseWeatherLength(hWallX,vHouseWeatherSeed));
   float hHallSeam=houseWeatherLine(fract(hWallX/.24)*.24,.12,.012,hWeatherPixelX)*(1.0-smoothstep(.35,.55,hHallY/hHallHeight))*board;
   float hHallContact=1.0-smoothstep(0.0,.04,max(0.0,hHallY));
   float hHallDirt=houseWeatherDirt(hHallMud,hHallEave,hHallContact,hHallRun,hHallSeam,hHallHeight,hHallSpan);
   aged*=1.0-hHallDirt*hHallWeight;
   aged*=mix(vec3(1.0),vec3(.92,.90,.84),hHallWeight*hHallMud*houseWeatherBudget(hHallHeight,hHallSpan));
 }
 #endif
 // W2c-10 facility F4: wall box -> human-scale recessed door / renji window.
 // Facilities already carry modelled openings; no extra opening is ever drawn there.
 #if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
 // W2c-10b F6: black holes -> dark timber, inset lattice and a slim frame highlight.
 float hWoodRatio=mix(1.0,hDoorRatio,.35);
 vec3 hDoor=vec3(.032,.028,.023)*hWoodRatio;
 float hInset=clamp(hOpUV.y/max(hOp.z,.01),0.0,1.0);
 vec3 hWindow=mix(vec3(.020,.018,.015),vec3(.038,.033,.026),hBars)*(1.0-.20*hInset);
 vec3 hRecess=mix(hDoor,hWindow,step(.1,hOp.w-houseFoundation*vHouseScale.y));
 hRecess=mix(vec3(.055,.047,.036),hRecess,hFrame);
 #ifdef HOUSE_FACILITY6
 // FH1: fixed RGB -> wall-relative timber/lattice/frame; floor yields to the wall cap.
 hDoor=houseOpeningAlbedo(aged,clamp(.60*hWoodRatio,.56,.62));
 hWindow=houseOpeningAlbedo(aged,mix(.38,.60,hBars)*(1.0-.20*hInset));
 hRecess=mix(hDoor,hWindow,step(.1,hOp.w-houseFoundation*vHouseScale.y));
 hRecess=mix(houseOpeningAlbedo(aged,.30),hRecess,hFrame); // parent: a darker ring (recess shadow) instead of a .62 frame that matched the door and vanished in daylight
 #endif
 float hOpeningFade=(1.0-smoothstep(35.0,70.0,length(vViewPosition)));
 float hOpeningWeight=hOpMask*hBlend*houseOpenings*hOpeningFade;
 aged=mix(aged,hRecess,hOpeningWeight);
 // Local bounded fill keeps timber/frame contrast through evening tone mapping.
 houseInteriorFill+=hRecess*.85*hOpeningWeight;

 #endif
 vec3 mixed=mix(diffuseColor.rgb,aged,houseFade);
 diffuseColor.rgb=painted?mixed:min(vec3(.45),mixed);
 houseHeight = detail;
}
// UV diagnostic: red increases along u, green along v (metre checker); blue marks roof.
if(houseDebug>0.0 && hBlend>0.0)diffuseColor.rgb=vec3(fract(hPhotoUV.x),fract(hPhotoUV.y),roof>.5?.7:.1);`;
// Clone once per source material/kind, share across every chunk, part and LOD.
// Applies every replacement of a house look, or none of them. When one target text is missing the houses keep their old colours
// and the console says so: a missed replacement would otherwise leave a half-changed shader that still compiles.
export function applyLookSwaps(shader, which, swaps) {
  const missing = swaps.find(([stage, from]) => !shader[stage].includes(from));
  if (missing) { console.error(`House look (${which}): shader anchor missing, the old colours stay: ${missing[1].slice(0, 60)}`); return false; }
  for (const [stage, from, to] of swaps) shader[stage] = shader[stage].replace(from, to);
  return true;
}
export function createHouseMaterial(base, { texture, quality = 'standard', eave = 3, top = 4, facilityRole = null, parts = false, floor = 0, relief = true, search = '', kind = 0, foundation = .5, environment = null, interiorFrame = [0,1,0,0], look = null, lookKind = null, farLook = null } = {}) {
  const material = base.clone(), previous = base.onBeforeCompile.bind(base);
  // W2c-10 harmony: own envMap so envMapIntensity works (with only scene.environment, Three r180 ignores it and uses 0.7).
  const ambient = !!environment && houseAmbientEnabled(search);
  if (ambient && material.isMeshStandardMaterial) { material.envMap = environment; material.envMapIntensity = HOUSE_AMBIENT.envIntensity; }
  // W2c-9r2 facility: plastic roof response -> dry diffuse thatch.
  if(parts && facilityRole===null){material.roughness=1;material.metalness=0;}
  const keepPigment=facilityRole!==null && facilityPreservesPigment([base.color.r,base.color.g,base.color.b],facilityRole);
  const options=new URLSearchParams(search);
  const facility6=parts && options.get('facility6')!=='0';
  const facility7=parts && options.get('facility7')!=='0';
  const hall7=facility7 && options.get('hall7')!=='0' && [1,2].includes(facilityRole) && !keepPigment && !facilityInterior([base.color.r,base.color.g,base.color.b],facilityRole);
  const lookOn = !!look && facilityRole === null;
  const useFarLook = lookOn && !!farLook;
  const distantThatch = lookOn && look.distant_thatch && (useFarLook || lookKind?.roof?.key === 'thatch');
  // W2c-34: the straw pattern exists in the shader only when the world sets meta.house_look.straw.
  const strawOn = lookOn && look.straw !== undefined;
  const uniforms = { houseWeatherQuality:{value:quality==='light'?.45:1}, houseInteriorFrame:{value:new THREE.Vector4(...interiorFrame)}, houseRimQuality:{value:quality==='light'?.45:1}, houseOpenings:{value:options.get('hopen')==='0'?0:1}, houseGain:{value:ambient?(options.get('hgain')!==null&&Number.isFinite(+options.get('hgain'))?+options.get('hgain'):(facilityRole===null?HOUSE_AMBIENT.gain:HOUSE_AMBIENT.facilityGain)):1}, houseFoundation:{value:foundation}, houseKind:{value:kind}, housePhoto:{value:options.get('hphoto')==='0' || options.get('photo')==='0'?0:1}, housePhotoAdapt:{value:1}, houseDebug:{value:options.get('hdebug')==='1'?1:0},
    uPhotoBlend:photoBlendUniform, ...Object.fromEntries(photoKeys.map(key=>['hPhoto_'+key,photoSampler(key)])), houseRelief: {value:parts&&relief?(quality==='light'?.7:1):0}, houseInterior: {value:facilityRole!==null && facilityInterior([base.color.r,base.color.g,base.color.b],facilityRole)?1:0}, houseKeepPigment: {value:keepPigment?1:0}, houseAtlas: { value: texture }, houseStrength: { value: quality === 'light' ? .7 : 1 },
    houseDetail: { value: 1 }, houseFrame: { value: new THREE.Vector3(floor,0,0) }, houseBump: { value: 1 }, houseDirt: { value: quality === 'light' ? 0 : 1 }, houseRole: { value: facilityRole ?? -1 }, houseRoofBand: { value: new THREE.Vector2(eave,top) } };
  if (lookOn) {
    uniforms.houseLookVary = { value: look.vary ?? L.defaultVary };
    if (strawOn) uniforms.houseLookStraw = { value: look.straw };
    if (useFarLook) {
      uniforms.houseLookRoofNew = { value: farLook.roofNew };
      uniforms.houseLookRoofOld = { value: farLook.roofOld };
      uniforms.houseLookWallNew = { value: farLook.wallNew };
      uniforms.houseLookWallOld = { value: farLook.wallOld };
    } else {
      const colors = look.roofs ? houseLookColors(lookKind) : { roof: null, wall: null };
      const roofC = colors.roof, wallC = colors.wall;
      uniforms.houseLookRoofNew = { value: new THREE.Vector3(...(roofC ? roofC[0] : (parts ? HOUSE_PALETTE.thatch : HOUSE_PALETTE.roof))) };
      uniforms.houseLookRoofOld = { value: new THREE.Vector3(...(roofC ? roofC[1] : (parts ? HOUSE_PALETTE.oldThatch : HOUSE_PALETTE.oldRoof))) };
      uniforms.houseLookRoofOn = { value: roofC ? 1 : 0 };
      uniforms.houseLookWallNew = { value: new THREE.Vector3(...(wallC ? wallC[0] : [0, 0, 0])) };
      uniforms.houseLookWallOld = { value: new THREE.Vector3(...(wallC ? wallC[1] : [0, 0, 0])) };
      uniforms.houseLookWallOn = { value: wallC ? 1 : 0 };
      uniforms.houseLookPlank = { value: lookKind?.roof?.key === 'planks' ? 1 : 0 };
    }
  }
  material.userData.houseUniforms = uniforms;
  if(facility7)material.defines={...material.defines,HOUSE_FACILITY7:1};
  if(hall7)material.defines={...material.defines,HOUSE_HALL7:1};
  if(facility6)material.defines={...material.defines,HOUSE_FACILITY6:1};
  if(parts)material.defines={...material.defines,HOUSE_PARTS:1};
  // W2c-10b FIX2 FX4: explicit A/B for the procedural waves, independent of photo switches.
  if(options.get('hbroad')==='0')material.defines={...material.defines,HOUSE_BROAD_LEGACY:1};
  if (facilityRole !== null) material.defines = { ...material.defines, HOUSE_FACILITY: 1 };
  if (quality === 'light') material.defines = { ...material.defines, HOUSE_LIGHT: 1 };
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer); Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n'+vertexPars)
      .replace('#include <color_vertex>', parts ? THREE.ShaderChunk.color_vertex.replace('vColor.xyz *= instanceColor.xyz;', '// Instance RGB carries the placement seed, not a color multiplier.') : '#include <color_vertex>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n'+vertexBody);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n'+fragmentPars)
      .replace('#include <color_fragment>', '#include <color_fragment>\n'+fragmentBody)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifndef HOUSE_FACILITY6
      totalEmissiveRadiance += houseInteriorFill;
      #endif`)
      .replace('#include <lights_fragment_begin>', facility6 ? '#ifndef HOUSE_FACILITY6\n#include <lights_fragment_begin>\n#else\n'+THREE.ShaderChunk.lights_fragment_begin.replace(
        'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n\t}\n\t#pragma unroll_loop_end\n#endif\n#if ( NUM_RECT_AREA_LIGHTS',
        `// W2c-11 facility6: reuse the first directional light's existing shadow lookup.
        #if UNROLLED_LOOP_INDEX == 0
        houseSunVisibility=dot(directLight.color,vec3(.2126,.7152,.0722))/max(dot(directionalLight.color,vec3(.2126,.7152,.0722)),.000001);
        #endif
        RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
        }
        #pragma unroll_loop_end
        #endif
        #if ( NUM_RECT_AREA_LIGHTS`)+ '\n#endif' : '#include <lights_fragment_begin>')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #ifdef HOUSE_FACILITY6
      // FH1: the actual pixel's direct + indirect diffuse is known only here.
      // Light quality mixes more of the original wall back in: reduce fill, never relax its cap.
      float hFillY=dot(houseInteriorFill,vec3(.2126,.7152,.0722));
      float hDiffuseY=dot(reflectedLight.directDiffuse+reflectedLight.indirectDiffuse,vec3(.2126,.7152,.0722));
      // W2c-11 parent: the cap is for house openings only. A hall's interior fill keeps the dark recess above black (capping it made 11's interior a black hole).
      #ifdef HOUSE_FACILITY
      totalEmissiveRadiance+=houseInteriorFill;
      #else
      totalEmissiveRadiance+=houseInteriorFill*mix(1.0,houseOpeningFillScale(hFillY,hDiffuseY*houseFade*houseFade*houseFade),housePhoto*housePhotoAdapt*uPhotoBlend);
      #endif
      #if NUM_DIR_LIGHTS > 0
      vec3 hSun=directionalLights[0].direction;
      float hSunUp=inverseTransformDirection(hSun,viewMatrix).y;
      float hRim=houseRoofRim(houseRoofEdge,dot(-geometryViewDir,hSun),dot(geometryNormal,hSun),houseSunVisibility,length(vViewPosition),hSunUp);
      totalEmissiveRadiance+=vec3(1.0,.74,.48)*hRim*hBlend*houseRimQuality;
      #endif
      #endif`)

      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      // Screen-space height gradient: two derivatives, no extra texture fetches.
      if (houseBump > 0.0 && houseFine > 0.0) {
        vec3 hx = dFdx(-vViewPosition), hy = dFdy(-vViewPosition);
        vec3 hr1 = cross(hy,normal), hr2 = cross(normal,hx);
        float hd = dot(hx,hr1);
        vec3 hg = sign(hd)*(dFdx(houseHeight)*hr1+dFdy(houseHeight)*hr2);
        normal = normalize(max(abs(hd),.0000001)*normal-hg*.11);
      }
      // Unconditional derivatives inside perturb; strength 0 is exactly the old normal.
      vec3 hPhotoNormal=kzPerturbNormal(normal,-vViewPosition,hPhotoUV,hPhoto.xy,.9*hPhotoAmount*hBlend*(1.0-smoothstep(40.0,120.0,length(vViewPosition))));
      normal=mix(normal,hPhotoNormal,float(hBlend>0.0));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,hRough,hBlend);
      `)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor=mix(metalnessFactor,0.0,hBlend);`);
    if (lookOn) {
      const lookUniformsGLSL = useFarLook
        ? `uniform vec4 houseLookRoofNew[${farLook.count}];\nuniform vec3 houseLookRoofOld[${farLook.count}];\nuniform vec4 houseLookWallNew[${farLook.count}];\nuniform vec3 houseLookWallOld[${farLook.count}];\nuniform float houseLookVary;`
        : `uniform vec3 houseLookRoofNew, houseLookRoofOld, houseLookWallNew, houseLookWallOld;\nuniform float houseLookRoofOn, houseLookWallOn, houseLookPlank, houseLookVary;`;
      // The house's own seed sets both how new its roof is and how bright the house is (the brightness line below), so one
      // village runs from pale new straw to dark old thatch. The far batch reads its colours from the kind's row.
      const lookSelectGLSL = useFarLook
        ? `int hLookIdx = int(clamp(floor(houseKind + 0.5), 0.0, ${(farLook.count - 1).toFixed(1)}));
 vec4 hLookRN = houseLookRoofNew[hLookIdx];
 vec4 hLookWN = houseLookWallNew[hLookIdx];
 float hLookRoofOn = step(0.5, hLookRN.a);
 float hLookPlank = float(hLookRN.a > 1.5 || hLookRN.a < -0.5);
 float hLookWallOn = hLookWN.a;
 vec3 hLookRoof = mix(houseLookRoofOld[hLookIdx], hLookRN.rgb, vHouseRandom.x);
 if (hLookWallOn > 0.5) {
  vec3 hLookWall = mix(hLookWN.rgb, houseLookWallOld[hLookIdx], vHouseRandom.y);
  target = mix(hLookWall, hLookWall * ${L.boardScale.toFixed(4)}, board);
 }`
        : `float hLookRoofOn = houseLookRoofOn;
 float hLookPlank = houseLookPlank;
 float hLookWallOn = houseLookWallOn;
 vec3 hLookRoof = mix(houseLookRoofOld, houseLookRoofNew, vHouseRandom.x);
 if (hLookWallOn > 0.5) {
  vec3 hLookWall = mix(houseLookWallNew, houseLookWallOld, vHouseRandom.y);
  target = mix(hLookWall, hLookWall * ${L.boardScale.toFixed(4)}, board);
 }`;
      const lookShadeGLSL = `vec2 hLookBand = houseRoofBand;
 #if defined(HOUSE_PARTS) && !defined(HOUSE_FACILITY)
 if (vHouseRoofHeight.y - vHouseRoofHeight.x > 0.01) hLookBand = vHouseRoofHeight;
 #endif
 float hLookFrac = clamp((vHouseObj.y - hLookBand.x) / max(0.01, hLookBand.y - hLookBand.x), 0.0, 1.0);
 float hLookEave = 1.0 - smoothstep(${(L.thatchEaveFrac * 0.75).toFixed(4)}, ${L.thatchEaveFrac.toFixed(4)}, hLookFrac);
 float hLookRidge = smoothstep(${(1 - L.thatchRidgeFrac).toFixed(4)}, ${(1 - L.thatchRidgeFrac * 0.4).toFixed(4)}, hLookFrac);
 float hLookRoofMul = mix(1.0, mix(${L.thatchEaveMul.toFixed(4)}, ${L.plankEaveMul.toFixed(4)}, hLookPlank), hLookEave);
 hLookRoofMul *= mix(1.0, mix(${L.thatchRidgeMul.toFixed(4)}, ${L.plankRidgeMul.toFixed(4)}, hLookPlank), hLookRidge);
 float hLookSeam = clamp((houseBarIntegral(hLookPlankU + hLookPlankAA * 0.5, ${L.plankWidthFrac.toFixed(4)}) - houseBarIntegral(hLookPlankU - hLookPlankAA * 0.5, ${L.plankWidthFrac.toFixed(4)})) / hLookPlankAA, 0.0, 1.0);
 float hLookPlankFade = 1.0 - smoothstep(${L.plankFadeNearM.toFixed(1)}, ${L.plankFadeFarM.toFixed(1)}, length(vViewPosition));
 hLookRoofMul *= mix(1.0, ${L.plankSeamMul.toFixed(4)}, hLookSeam * hLookPlank * hLookPlankFade);
 float hLookWallDrop = (houseRoofBand.x - vHouseObj.y) * vHouseScale.y;
 float hLookWallMul = mix(${L.wallEaveMul.toFixed(4)}, 1.0, max(smoothstep(0.0, ${L.wallEaveDropM.toFixed(4)}, hLookWallDrop), smoothstep(0.0, ${L.wallAboveFadeM.toFixed(4)}, -hLookWallDrop)));
 aged *= mix(mix(1.0, hLookWallMul, 1.0 - stone), hLookRoofMul, roof);`;
      const F = 'fragmentShader';
      // W2c-34 straw: screen widths next to the other derivatives (outside material branches), the pattern after the roof shade.
      const strawPars = strawOn ? `\nuniform float houseLookStraw;\n${houseStrawGLSL()}` : '';
      const strawUV = strawOn ? `\nvec2 hStrawUV = hRoofUV + vHouseRandom.yz * 17.0;\nvec2 hStrawAA = vec2(fwidth(hStrawUV.x / ${L.strawStreakM.toFixed(4)}), fwidth(hStrawUV.y / ${L.strawCourseM.toFixed(4)}));` : '';
      const strawShade = strawOn ? `\n aged = houseStraw(aged, hStrawUV, hStrawAA, length(vViewPosition), vHouseNorth, houseLookStraw * roof * smoothstep(0.2, 0.4, hn.y) * hLookRoofOn * (1.0 - hLookPlank), 0.45);` : '';
      // The look's roof colour takes the place of both old roof colours (the plain roof and the thatch over it), so the edge
      // of a roof blends the wall with one roof colour, as it did before.
      applyLookSwaps(shader, useFarLook ? 'far' : 'near', [
        // At the valley crossing keep the steep thatch faces distinct from the wooded slope.
        // The far batch mixes materials. A reed roof can have exactly the same pitch as thatch.
        // Only the optical distance changes. The separate valley mist still follows the true world position.
        ...(distantThatch && useFarLook ? [['vertexShader', '#include <common>', '#include <common>\nattribute float houseFarThatch;']] : []),
        ...(distantThatch ? [['vertexShader', '#include <fog_vertex>', `#include <fog_vertex>
#if defined(USE_FOG) && defined(FOG_EXP2)
  float hThatchSlope = ${useFarLook ? 'houseFarThatch * ' : ''}smoothstep(0.4, 0.55, vHouseN.y) * (1.0 - smoothstep(0.72, 0.84, vHouseN.y));
  float hThatchRange = smoothstep(350.0, 850.0, vFogDepth) * (1.0 - smoothstep(1100.0, 1650.0, vFogDepth));
  vFogDepth *= 1.0 - 0.5 * hThatchSlope * hThatchRange;
#endif`]] : []),
        [F, 'uniform vec3 houseFrame;', 'uniform vec3 houseFrame;\n' + lookUniformsGLSL + strawPars],
        [F, 'vec2 hPhotoDx=dFdx(hPhotoUV),hPhotoDy=dFdy(hPhotoUV);',
          `vec2 hPhotoDx=dFdx(hPhotoUV),hPhotoDy=dFdy(hPhotoUV);\nfloat hLookPlankU = hRoofUV.x / ${L.plankPitchM.toFixed(4)};\nfloat hLookPlankAA = max(fwidth(hLookPlankU), 0.001);${strawUV}`],
        [F, 'vec3 target = mix(mix(house_earth,house_oldEarth,vHouseRandom.x),mix(house_wood,house_oldWood,vHouseRandom.y),board);',
          `vec3 target = mix(mix(house_earth,house_oldEarth,vHouseRandom.x),mix(house_wood,house_oldWood,vHouseRandom.y),board);\n ${lookSelectGLSL}`],
        [F, 'target = mix(target,mix(house_roof,house_oldRoof,vHouseRandom.x),roof);',
          'target = mix(target,hLookRoofOn > 0.5 ? hLookRoof : mix(house_roof,house_oldRoof,vHouseRandom.x),roof);'],
        [F, 'target=mix(target,mix(house_thatch,house_oldThatch,vHouseRandom.x),roof);',
          'target=mix(target,hLookRoofOn > 0.5 ? hLookRoof : mix(house_thatch,house_oldThatch,vHouseRandom.x),roof);'],
        // A roof with a look colour keeps the plain spread: its range is in its own old-to-new colours, and a wider spread
        // would push the newest thatch past the colour cap (red and green would both stick there: every roof one yellow).
        [F, `float brightness = 1.0+(vHouseRandom.x*2.0-1.0)*${S.brightness.toFixed(2)};`,
          `float brightness = 1.0+(vHouseRandom.x*2.0-1.0)*${S.brightness.toFixed(2)}*mix(houseLookVary,1.0,roof*hLookRoofOn);`],
        [F, `float angle=(vHouseRandom.y*2.0-1.0)*${S.hue.toFixed(6)};`,
          `float angle=(vHouseRandom.y*2.0-1.0)*${S.hue.toFixed(6)}*houseLookVary;`],
        [F, '// W2c-10 facility F4: wall box -> human-scale recessed door / renji window.',
          `${lookShadeGLSL}${strawShade}\n // W2c-10 facility F4: wall box -> human-scale recessed door / renji window.`],
      ]);
    }
  };
  material.customProgramCacheKey = () => `house-r7-hall7-${hall7}-facility7-${facility7}-facility6-${facility6}-${options.get('hbroad')!=='0'}-${parts}-${facilityRole}-${quality}-${ambient}-${base.customProgramCacheKey()}` + (lookOn ? (useFarLook ? `-look-far-${farLook.count}` : '-look-1') + (strawOn ? '-straw' : '') + (distantThatch ? '-distant-thatch' : '') : '');
  material.userData.setHouseAdapt = step => {
    uniforms.houseWeatherQuality.value=step>=3?0:(quality==='light'?.45:1)*(step>=2?.4:1);
    uniforms.houseRimQuality.value=step>=3?0:(quality==='light'?.45:1)*(step>=2?.4:1);
    uniforms.housePhotoAdapt.value = step >= 3 ? 0 : 1;
    uniforms.houseStrength.value = step >= 3 ? 0 : quality === 'light' ? .7 : 1;
    uniforms.houseBump.value = step >= 2 ? 0 : 1;
    uniforms.houseRelief.value = parts && relief ? (step >= 3 ? 0 : step >= 2 ? .55 : quality==='light' ? .7 : 1) : 0;
    uniforms.houseDetail.value = step >= 3 ? 0 : step >= 2 ? .55 : 1;
    uniforms.houseAtlas.value = parts && step >= 2 ? texture?.userData.houseSmall ?? texture : texture;
  };
  return material;
}

// HOUSE2: one material/draw uses the existing palette, atlas and shared photo owners.
export function createHouse2Material(base,{texture,search='',environment=null,constants,frame,sourceMeans=[base.color.toArray(),base.color.toArray()],toneMeans=[1,1],debug=false,look=null}={}) {
  const C=constants,options=new URLSearchParams(search),ambient=!!environment&&houseAmbientEnabled(search);
  const material=debug?new THREE.MeshBasicMaterial({vertexColors:true,fog:false,toneMapped:false}):base.clone();
  if(!debug){material.roughness=1;material.metalness=0;material.emissive.setRGB(0,0,0);material.emissiveIntensity=0;
    if(ambient){material.envMap=environment;material.envMapIntensity=HOUSE_AMBIENT.envIntensity;}}
  const gain=ambient?(options.get('hgain')!==null&&Number.isFinite(+options.get('hgain'))?+options.get('hgain'):HOUSE_AMBIENT.gain):1;
  const photoOn=!!texture&&options.get('photo')!=='0'&&options.get('hphoto')!=='0';
  const lookOn=!!look&&!debug,strawOn=lookOn&&look.straw!==undefined;
  const keys=['wallWoodA','wallPlaster','roofThatch','stoneRubble','groundSoil'];
  const uniforms={house2Atlas:{value:texture},house2Source:{value:base.color},house2Gain:{value:gain},
    house2RoofSource:{value:new THREE.Vector3(...sourceMeans[0])},house2WallSource:{value:new THREE.Vector3(...sourceMeans[1])},house2Tones:{value:new THREE.Vector2(...toneMeans)},
    house2Floor:{value:frame.floor},house2WallHeight:{value:frame.wallHeight},house2Photo:{value:photoOn?1:0},
    uPhotoBlend:photoBlendUniform,...Object.fromEntries(keys.map(key=>['hPhoto_'+key,photoSampler(key)]))};
  if (lookOn) {
    const colors = look.roofs ? houseLookColors({ roof: { key: frame.roofKey }, wall: { key: frame.wallKey } }) : { roof: null, wall: null };
    const roofC = colors.roof, wallC = colors.wall;
    const eaveY = frame.eave ?? (frame.floor + frame.wallHeight);
    const topY = frame.top ?? (eaveY + 1);
    uniforms.house2LookRoofNew = { value: new THREE.Vector3(...(roofC ? roofC[0] : HOUSE_PALETTE.thatch)) };
    uniforms.house2LookRoofOld = { value: new THREE.Vector3(...(roofC ? roofC[1] : HOUSE_PALETTE.oldThatch)) };
    uniforms.house2LookRoofOn = { value: roofC ? 1 : 0 };
    uniforms.house2LookWallNew = { value: new THREE.Vector3(...(wallC ? wallC[0] : [0, 0, 0])) };
    uniforms.house2LookWallOld = { value: new THREE.Vector3(...(wallC ? wallC[1] : [0, 0, 0])) };
    uniforms.house2LookWallOn = { value: wallC ? 1 : 0 };
    uniforms.house2LookPlank = { value: frame.roofKey === 'planks' ? 1 : 0 };
    uniforms.house2LookVary = { value: look.vary ?? L.defaultVary };
    uniforms.house2RoofBand = { value: new THREE.Vector2(eaveY, topY) };
    if (strawOn) uniforms.house2LookStraw = { value: look.straw };
  }
  material.userData.house2Uniforms=uniforms;
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
      attribute vec3 house2SurfaceData;
      varying float vHouse2Surface,vHouse2Tone,vHouse2Up,vHouse2Role;
      varying vec2 vHouse2UV;
      varying vec3 vHouse2Local,vHouse2Seed,vHouse2Normal;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vHouse2Surface=house2SurfaceData.x;vHouse2Tone=house2SurfaceData.y;vHouse2Role=house2SurfaceData.z;vHouse2Local=position;
        vHouse2Normal=normal;vHouse2Up=normal.y;vHouse2UV=uv;
        #ifdef USE_INSTANCING
        // Only scale the metre frame. Yaw must never choose a different texture plane.
        vec3 h2scale=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vec3 h2p=position*h2scale,h2n=normalize(normal/h2scale);
        vHouse2Normal=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*(normal/(h2scale*h2scale)));
        if(house2SurfaceData.x==1.0&&abs(h2n.y)>0.000001&&abs(h2n.y)<0.999999){
          vec3 h2down=normalize(h2n*h2n.y-vec3(0.0,1.0,0.0)),h2across=cross(h2down,h2n);
          vHouse2UV=vec2(dot(h2p,h2across),dot(h2p,h2down));
        }else if(abs(h2n.y)>0.5)vHouse2UV=h2p.xz;
        else vHouse2UV=abs(h2n.z)>abs(h2n.x)?h2p.xy:h2p.zy;
        #endif
        vHouse2Seed=vec3(0.5);
        #ifdef USE_INSTANCING_COLOR
        vHouse2Seed=instanceColor;
        #endif`);
    shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',THREE.ShaderChunk.color_vertex.replace('vColor.xyz *= instanceColor.xyz;','// seed is not a tint'));
    if(!debug){
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
        uniform sampler2D house2Atlas;
        uniform vec3 house2Source,house2RoofSource,house2WallSource;
        uniform vec2 house2Tones;
        uniform float house2Gain,house2Floor,house2WallHeight,house2Photo;
        uniform float uPhotoBlend;
        ${keys.map(key=>`uniform sampler2D hPhoto_${key};`).join('\n')}
        varying float vHouse2Surface,vHouse2Tone,vHouse2Up,vHouse2Role;
        varying vec2 vHouse2UV;
        varying vec3 vHouse2Local,vHouse2Seed,vHouse2Normal;
        ${paletteGLSL}
        ${PHOTO_GLSL}`)
        .replace('#include <color_fragment>',`#include <color_fragment>
          float h2role=floor(vHouse2Surface+0.5);
          bool h2plaster=h2role==5.0;
          vec3 h2wood=mix(house_wood,house_oldWood,vHouse2Seed.y),h2target=h2wood;
          if(h2role==1.0)h2target=mix(house_thatch,house_oldThatch,vHouse2Seed.x);
          if(h2role==3.0)h2target=house_post;
          if(h2role==4.0)h2target=mix(house_stone,house_oldStone,vHouse2Seed.y);
          if(h2plaster)h2target=mix(house_lime,house_oldLime,vHouse2Seed.x*${C.plasterAge.toFixed(4)});
          if(h2role==6.0)h2target=mix(house_earth,house_oldEarth,vHouse2Seed.x);
          vec2 h2uv=vHouse2UV+vHouse2Seed.yz*17.0;
          vec2 h2dx=dFdx(h2uv),h2dy=dFdy(h2uv);
          vec4 h2tex=${texture?`texture2D(house2Atlas,h2uv/${C.textureMeters.toFixed(4)})`:'vec4(0.5)'};
          float h2grain=h2role==4.0?h2tex.a:h2role==6.0||h2plaster?h2tex.b:h2role==1.0&&${frame.roofThatch?'true':'false'}?h2tex.r:h2tex.g;
          float h2fine=1.0-smoothstep(${C.photoNear.toFixed(1)},${C.photoFar.toFixed(1)},length(vViewPosition));
          float h2brightness=1.0+(vHouse2Seed.x*2.0-1.0)*${C.brightness.toFixed(4)};
          float h2height=vHouse2Local.y-house2Floor;
          float h2dirtHeight=h2plaster?house2WallHeight*${C.plasterDirtFraction.toFixed(6)}:${C.footDirtHeight.toFixed(4)};
          float h2soil=(1.0-smoothstep(0.0,h2dirtHeight,h2height))*float(h2role==6.0||h2plaster);
          float h2blend=house2Photo*uPhotoBlend;
          vec3 h2photo=vec3(0.0,0.0,1.0);float h2rough=1.0;
          // Reuse packed normal + mean-one luminance and the original physical texture sizes.
          if(h2blend>0.0){
            if(h2role==4.0){h2photo=kzPhotoGrad(hPhoto_stoneRubble,h2uv/${photoMeters('stoneRubble')},h2dx/${photoMeters('stoneRubble')},h2dy/${photoMeters('stoneRubble')});h2rough=${PHOTO_TEX_DATA.stoneRubble.roughness};}
            else if(h2plaster){h2photo=kzPhotoGrad(hPhoto_wallPlaster,h2uv/${photoMeters('wallPlaster')},h2dx/${photoMeters('wallPlaster')},h2dy/${photoMeters('wallPlaster')});h2rough=${PHOTO_TEX_DATA.wallPlaster.roughness};}
            else if(h2role==6.0){h2photo=kzPhotoGrad(hPhoto_groundSoil,h2uv/${photoMeters('groundSoil')},h2dx/${photoMeters('groundSoil')},h2dy/${photoMeters('groundSoil')});h2photo.xy*=${C.soilDetail.toFixed(4)};h2photo.z=mix(1.0,h2photo.z,${C.soilDetail.toFixed(4)});h2rough=${PHOTO_TEX_DATA.groundSoil.roughness};}
            else if(h2role==1.0&&${frame.roofThatch?'true':'false'}){h2photo=kzPhotoGrad(hPhoto_roofThatch,h2uv/${photoMeters('roofThatch')},h2dx/${photoMeters('roofThatch')},h2dy/${photoMeters('roofThatch')});h2rough=${PHOTO_TEX_DATA.roofThatch.roughness};}
            else if(h2role!=3.0){h2photo=kzPhotoGrad(hPhoto_wallWoodA,h2uv/vec2(${(PHOTO_TEX_DATA.wallWoodA.meters*C.woodPhotoAcross).toFixed(4)},${photoMeters('wallWoodA')}),h2dx/vec2(${(PHOTO_TEX_DATA.wallWoodA.meters*C.woodPhotoAcross).toFixed(4)},${photoMeters('wallWoodA')}),h2dy/vec2(${(PHOTO_TEX_DATA.wallWoodA.meters*C.woodPhotoAcross).toFixed(4)},${photoMeters('wallWoodA')}));h2photo.z=min(h2photo.z,1.0)+.45*max(h2photo.z-1.0,0.0);h2photo.z/=${HOUSE_WOOD_MEAN.wallWoodA};h2rough=${PHOTO_TEX_DATA.wallWoodA.roughness};}
          }
          vec3 h2color=mix(house2Source,h2target,${C.paletteBlend.toFixed(4)})*house2Gain*h2brightness;
          if(h2plaster){
            // Keep the palette's warm hue: per-channel clipping had turned lime into neutral white.
            h2color=h2target/dot(h2target,vec3(.2126,.7152,.0722))*clamp(${C.plasterReflectance.toFixed(4)}*h2brightness,${C.plasterMin.toFixed(4)},${C.plasterMax.toFixed(4)});
          }
          h2color*=vHouse2Tone;
          float h2under=float(h2role==1.0&&vHouse2Up<=0.0);
          h2color*=mix(1.0,${C.undersideTone.toFixed(4)},h2under);
          h2color*=1.0+(h2grain-0.5)*${C.grain.toFixed(4)}*h2fine*(1.0-h2blend)-h2soil*(h2plaster?${C.plasterDirt.toFixed(4)}:${C.footDirt.toFixed(4)});
          h2color*=mix(1.0,h2photo.z,h2blend);
          h2color=mix(h2color,h2color*house_oldThatch/max(house_thatch,vec3(0.001)),float(h2role==1.0)*max(0.0,-vHouse2Normal.z)*${C.roofMoss.toFixed(4)}*h2tex.b);
          float h2cap=h2plaster?1.0:${C.colorCap.toFixed(4)};
          h2color*=min(1.0,h2cap/max(max(h2color.r,h2color.g),max(h2color.b,0.000001)));
          // Match the original mean in linear RGB; keep multiplicative grain and tonal variation.
          // The original house chooses earth/wood by seed.z; detailed plaster is a near-view treatment.
          float h2match=${C.farMeanMatch.toFixed(4)}*smoothstep(${C.full.toFixed(1)},${C.swap.toFixed(1)},length(vViewPosition));
          bool h2roof=h2role==1.0&&vHouse2Up>0.0,h2wall=vHouse2Role==0.0;
          if(h2match>0.0&&(h2roof||h2wall)){
            vec3 h2legacyTarget=h2roof?mix(house_thatch,house_oldThatch,vHouse2Seed.x):
              mix(mix(house_earth,house_oldEarth,vHouse2Seed.x),h2wood,1.0-step(${S.wood.toFixed(2)},vHouse2Seed.z));
            vec3 h2legacy=mix(h2roof?house2RoofSource:house2WallSource,h2legacyTarget,${C.paletteBlend.toFixed(4)})*house2Gain;
            float h2angle=(vHouse2Seed.y*2.0-1.0)*${S.hue.toFixed(6)};
            vec3 h2axis=normalize(vec3(1.0));
            h2legacy=h2legacy*cos(h2angle)+cross(h2axis,h2legacy)*sin(h2angle)+h2axis*dot(h2axis,h2legacy)*(1.0-cos(h2angle));
            h2legacy*=1.0+(vHouse2Seed.x*2.0-1.0)*${S.brightness.toFixed(4)};
            h2legacy=min(vec3(${C.colorCap.toFixed(4)}),max(vec3(0.0),h2legacy));
            vec3 h2mean=mix(house2Source,h2target,${C.paletteBlend.toFixed(4)})*house2Gain*h2brightness;
            if(h2plaster)h2mean=h2target/dot(h2target,vec3(.2126,.7152,.0722))*clamp(${C.plasterReflectance.toFixed(4)}*h2brightness,${C.plasterMin.toFixed(4)},${C.plasterMax.toFixed(4)});
            h2mean*=h2roof?house2Tones.x:house2Tones.y;
            h2mean*=min(1.0,h2cap/max(max(h2mean.r,h2mean.g),max(h2mean.b,0.000001)));
            h2color*=mix(vec3(1.0),h2legacy/max(h2mean,vec3(0.000001)),h2match);
          }
          diffuseColor.rgb=max(vec3(0.0),h2color);`)
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
          vec3 h2photoNormal=kzPerturbNormal(normal,-vViewPosition,h2uv,h2photo.xy,${C.photoNormal.toFixed(4)}*h2blend*h2fine);
          normal=h2photoNormal;`)
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
          roughnessFactor=mix(roughnessFactor,h2rough,h2blend);`);
      if (lookOn) {
        const V = 'vertexShader', F = 'fragmentShader';
        applyLookSwaps(shader, 'house2', [
          [V, 'varying vec3 vHouse2Local,vHouse2Seed,vHouse2Normal;',
            'varying vec3 vHouse2Local,vHouse2Seed,vHouse2Normal;\n      varying float vHouse2ScaleY;'],
          [V, 'vHouse2Normal=normal;vHouse2Up=normal.y;vHouse2UV=uv;',
            'vHouse2Normal=normal;vHouse2Up=normal.y;vHouse2UV=uv;vHouse2ScaleY=1.0;'],
          [V, 'vec3 h2p=position*h2scale,h2n=normalize(normal/h2scale);',
            'vec3 h2p=position*h2scale,h2n=normalize(normal/h2scale);vHouse2ScaleY=h2scale.y;'],
          [F, 'varying vec3 vHouse2Local,vHouse2Seed,vHouse2Normal;',
            `varying vec3 vHouse2Local,vHouse2Seed,vHouse2Normal;
        varying float vHouse2ScaleY;
        uniform vec3 house2LookRoofNew,house2LookRoofOld,house2LookWallNew,house2LookWallOld;
        uniform float house2LookRoofOn,house2LookWallOn,house2LookPlank,house2LookVary;
        uniform vec2 house2RoofBand;
        float h2barIntegral(float x,float width){return floor(x)*width+min(fract(x),width);}${strawOn?`
        uniform float house2LookStraw;
        ${houseStrawGLSL()}`:''}`],
          [F, `vec3 h2wood=mix(house_wood,house_oldWood,vHouse2Seed.y),h2target=h2wood;
          if(h2role==1.0)h2target=mix(house_thatch,house_oldThatch,vHouse2Seed.x);
          if(h2role==3.0)h2target=house_post;
          if(h2role==4.0)h2target=mix(house_stone,house_oldStone,vHouse2Seed.y);
          if(h2plaster)h2target=mix(house_lime,house_oldLime,vHouse2Seed.x*${C.plasterAge.toFixed(4)});
          if(h2role==6.0)h2target=mix(house_earth,house_oldEarth,vHouse2Seed.x);`,
            `vec3 h2woodOrig=mix(house_wood,house_oldWood,vHouse2Seed.y);
          vec3 h2lookWall=mix(house2LookWallNew,house2LookWallOld,vHouse2Seed.y);
          vec3 h2wood=mix(h2woodOrig,h2lookWall,house2LookWallOn),h2target=h2wood;
          if(h2role==1.0)h2target=house2LookRoofOn>0.5?mix(house2LookRoofOld,house2LookRoofNew,vHouse2Seed.x):mix(house_thatch,house_oldThatch,vHouse2Seed.x);
          if(h2role==3.0)h2target=house_post;
          if(h2role==4.0)h2target=mix(house_stone,house_oldStone,vHouse2Seed.y);
          if(h2plaster)h2target=mix(house_lime,house_oldLime,vHouse2Seed.x*${C.plasterAge.toFixed(4)});
          if(h2role==6.0)h2target=house2LookWallOn>0.5?h2lookWall:mix(house_earth,house_oldEarth,vHouse2Seed.x);`],
          [F, 'vec2 h2dx=dFdx(h2uv),h2dy=dFdy(h2uv);',
            `vec2 h2dx=dFdx(h2uv),h2dy=dFdy(h2uv);
          float h2lookPlankU=vHouse2UV.x/${L.plankPitchM.toFixed(4)};
          float h2lookPlankAA=max(fwidth(h2lookPlankU),0.001);${strawOn?`
          vec2 h2strawAA=vec2(fwidth(h2uv.x/${L.strawStreakM.toFixed(4)}),fwidth(h2uv.y/${L.strawCourseM.toFixed(4)}));`:''}`],
          [F, `float h2brightness=1.0+(vHouse2Seed.x*2.0-1.0)*${C.brightness.toFixed(4)};`,
            `float h2brightness=1.0+(vHouse2Seed.x*2.0-1.0)*${C.brightness.toFixed(4)}*house2LookVary;`],
          [F, 'h2color*=vHouse2Tone;',
            `float h2hueAngle=(vHouse2Seed.y*2.0-1.0)*${S.hue.toFixed(6)}*house2LookVary;
          vec3 h2hueAxis=normalize(vec3(1.0));
          if(!h2plaster)h2color=h2color*cos(h2hueAngle)+cross(h2hueAxis,h2color)*sin(h2hueAngle)+h2hueAxis*dot(h2hueAxis,h2color)*(1.0-cos(h2hueAngle));
          h2color*=vHouse2Tone;`],
          [F, `vec3 h2legacyTarget=h2roof?mix(house_thatch,house_oldThatch,vHouse2Seed.x):
              mix(mix(house_earth,house_oldEarth,vHouse2Seed.x),h2wood,1.0-step(${S.wood.toFixed(2)},vHouse2Seed.z));`,
            `vec3 h2legacyRoof=house2LookRoofOn>0.5?mix(house2LookRoofOld,house2LookRoofNew,vHouse2Seed.x):mix(house_thatch,house_oldThatch,vHouse2Seed.x);
            vec3 h2legacyWall=house2LookWallOn>0.5?mix(h2lookWall,h2lookWall*${L.boardScale.toFixed(4)},1.0-step(${S.wood.toFixed(2)},vHouse2Seed.z)):mix(mix(house_earth,house_oldEarth,vHouse2Seed.x),h2woodOrig,1.0-step(${S.wood.toFixed(2)},vHouse2Seed.z));
            vec3 h2legacyTarget=h2roof?h2legacyRoof:h2legacyWall;`],
          [F, `float h2angle=(vHouse2Seed.y*2.0-1.0)*${S.hue.toFixed(6)};`,
            `float h2angle=(vHouse2Seed.y*2.0-1.0)*${S.hue.toFixed(6)}*house2LookVary;`],
          [F, `h2legacy*=1.0+(vHouse2Seed.x*2.0-1.0)*${S.brightness.toFixed(4)};`,
            `h2legacy*=1.0+(vHouse2Seed.x*2.0-1.0)*${S.brightness.toFixed(4)}*house2LookVary;`],
          [F, 'h2mean*=h2roof?house2Tones.x:house2Tones.y;',
            `if(!h2plaster)h2mean=h2mean*cos(h2hueAngle)+cross(h2hueAxis,h2mean)*sin(h2hueAngle)+h2hueAxis*dot(h2hueAxis,h2mean)*(1.0-cos(h2hueAngle));
            h2mean*=h2roof?house2Tones.x:house2Tones.y;`],
          [F, 'diffuseColor.rgb=max(vec3(0.0),h2color);',
            `float h2lookFrac=clamp((vHouse2Local.y-house2RoofBand.x)/max(0.01,house2RoofBand.y-house2RoofBand.x),0.0,1.0);
          float h2lookEave=1.0-smoothstep(${(L.thatchEaveFrac * 0.75).toFixed(4)},${L.thatchEaveFrac.toFixed(4)},h2lookFrac);
          float h2lookRidge=smoothstep(${(1 - L.thatchRidgeFrac).toFixed(4)},${(1 - L.thatchRidgeFrac * 0.4).toFixed(4)},h2lookFrac);
          float h2lookRoofMul=mix(1.0,mix(${L.thatchEaveMul.toFixed(4)},${L.plankEaveMul.toFixed(4)},house2LookPlank),h2lookEave);
          h2lookRoofMul*=mix(1.0,mix(${L.thatchRidgeMul.toFixed(4)},${L.plankRidgeMul.toFixed(4)},house2LookPlank),h2lookRidge);
          float h2lookSeam=clamp((h2barIntegral(h2lookPlankU+h2lookPlankAA*0.5,${L.plankWidthFrac.toFixed(4)})-h2barIntegral(h2lookPlankU-h2lookPlankAA*0.5,${L.plankWidthFrac.toFixed(4)}))/h2lookPlankAA,0.0,1.0);
          float h2lookPlankFade=1.0-smoothstep(${L.plankFadeNearM.toFixed(1)},${L.plankFadeFarM.toFixed(1)},length(vViewPosition));
          h2lookRoofMul*=mix(1.0,${L.plankSeamMul.toFixed(4)},h2lookSeam*house2LookPlank*h2lookPlankFade);
          float h2lookWallDrop=(house2RoofBand.x-vHouse2Local.y)*vHouse2ScaleY;
          float h2lookWallMul=mix(${L.wallEaveMul.toFixed(4)},1.0,max(smoothstep(0.0,${L.wallEaveDropM.toFixed(4)},h2lookWallDrop),smoothstep(0.0,${L.wallAboveFadeM.toFixed(4)},-h2lookWallDrop)));
          if(h2roof)h2color*=h2lookRoofMul;
          else if(h2wall&&h2role!=4.0&&h2role!=3.0)h2color*=h2lookWallMul;${strawOn?`
          h2color=houseStraw(h2color,h2uv,h2strawAA,length(vViewPosition),max(0.0,-vHouse2Normal.z),house2LookStraw*float(h2roof)*house2LookRoofOn*(1.0-house2LookPlank),${C.colorCap.toFixed(4)});`:''}
          diffuseColor.rgb=max(vec3(0.0),h2color);`],
        ]);
      }
    }
  };
  material.customProgramCacheKey=()=>`house2-photo-${debug}-${!!texture}-${ambient}-${!!frame.roofThatch}`+(lookOn?'-look':'')+(strawOn?'-straw':'');
  return material;
}
// The same screen-space sample and instance fade are used by legacy/detail and both shadow passes.
export function house2DitherMaterial(material,detail=false,fine=null) {
  const previous=material.onBeforeCompile.bind(material),key=material.customProgramCacheKey();
  material.onBeforeCompile=(shader,renderer)=>{
    previous(shader,renderer);
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
      ${detail?(shader.vertexShader.includes('attribute vec3 house2SurfaceData;')?'':'attribute vec3 house2SurfaceData;')+' attribute vec4 house2State;':'attribute float house2Fade;'}
      varying float vHouse2Fade;`).replace('#include <begin_vertex>',`#include <begin_vertex>
      vHouse2Fade=${detail?'house2State.x':'house2Fade'};
      ${detail?'if(house2SurfaceData.z>5.5)transformed*=house2State.y;':''}`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      varying float vHouse2Fade;`).replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
      float h2screen=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(0.06711056,0.00583715))));
      if(${detail?'h2screen>=vHouse2Fade':'h2screen<vHouse2Fade'})discard;`);
    if(fine){
      shader.uniforms.house2Pixels=fine.pixels;
      shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
        attribute vec2 house2Part;
        uniform float house2Pixels;`).replace('vHouse2Fade=house2State.x;',`vHouse2Fade=house2State.x;
        float h2end=min(house2Part.y,house2Part.x*house2State.w*house2Pixels/${fine.constants.pixels.toFixed(4)});
        vHouse2Fade=min(vHouse2Fade,clamp((h2end-house2State.z)/min(h2end,${fine.constants.fade.toFixed(4)}),0.0,1.0));`);
    }
  };
  material.customProgramCacheKey=()=>key+`-h2-dither-${detail}`+(fine?'-fine':'');
  return material;
}

// Use the shipped resource resolver: this also works when a caller loads the view from a data URL.
export const loadHouse2Module = () => import(photoUrl('../../../valley/kamakura-house-build.js'));
