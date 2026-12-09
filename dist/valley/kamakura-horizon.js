// Pure angular silhouettes. Colours are taken from the active sky by the view.
import { shoreNoise } from './kamakura-shore.js';
export const HORIZON = Object.freeze({
  maxItems:12, segments:Object.freeze([96,64,32,16]), // items / ridge intervals at adapt 0–3.
  lightSegments:Object.freeze([48,32,24,12]), // intervals in light quality.
  lightItems:8, reducedItems:6, // silhouettes retained in light / adapt 3 (input order).
  renderOrder:-9, depth:.999999, bottomDeg:-.08, // after sky (-10), behind ordinary geometry; tiny seam overlap.
  taperRise:7, taperFall:4, seedCoarse:.17, seedFine:.31, // inverse edge fractions / independent noise seed scales.
  ridgeBase:.2, ridgeNoise:.8, coarseScale:5.7, fineScale:17.3, fineShare:.23, // fractional profile / irregular noise scales.
  haze:Object.freeze({range:.66,headland:.3,island:.48}), // share of the horizon haze colour.
  gain:Object.freeze({range:.72,headland:.42,island:.53}), // share of sky mid/fog colour retained.
  skyMix:.65, baseFade:.24, // fog share of the base colour / relative height consumed by sea haze.
  debug:Object.freeze({range:0x4488ff,headland:0xff9933,island:0x33ff99}), // diagnostic blue / orange / green.
  // Layers (meta.horizon[].depth, 0 = the nearest range, 1 = the farthest). At depth 0 and 1: the share of the sky's body colour
  // kept (gain), the share of haze taken (haze), and the base fade as a multiple of baseFade (a near range is solid almost down
  // to its foot, a far one loses more of its height to the haze). tint: a near range is bluer than the sky it is made from; the
  // tint is gone at depth 1.
  layer:Object.freeze({gain:Object.freeze([.55,.9]),haze:Object.freeze([.36,.88]),fade:Object.freeze([.6,1.8]),tint:Object.freeze([.82,.93,1.1])}),
});
export function validateHorizon(value) {
  if(value===undefined)return null;
  if(!Array.isArray(value)||value.length>HORIZON.maxItems)throw new RangeError('Invalid meta.horizon');
  for(const item of value){
    if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(k=>!['bearing_deg','width_deg','height_deg','kind','depth'].includes(k))||
      typeof item.kind!=='string'||!Object.hasOwn(HORIZON.haze,item.kind))throw new RangeError('Invalid horizon silhouette');
    for(const [key,lo,hi] of [['bearing_deg',0,360],['width_deg',.5,80],['height_deg',.1,6]])
      if(!Number.isFinite(item[key])||item[key]<lo||item[key]>hi)throw new RangeError('Invalid horizon '+key);
    if(item.depth!==undefined&&(!Number.isFinite(item.depth)||item.depth<0||item.depth>1))throw new RangeError('Invalid horizon depth');
  }
  return value;
}
// A map that gives any range a depth gets the layered drawing; `&hdepth=0` in the address draws it the old way (for comparison).
export function horizonLayered(items,search='') {
  return !!items?.some(item=>item.depth!==undefined)&&new URLSearchParams(search).get('hdepth')!=='0';
}
// A range without a depth stands where its kind's haze share puts it, so a mixed list keeps one order.
export function horizonDepth(item) {
  const [near,far]=HORIZON.layer.haze;
  return item.depth??Math.max(0,Math.min(1,(HORIZON.haze[item.kind]-near)/(far-near)));
}
// Colour and base fade of one range. base / haze: linear [r,g,b] of the sky's body colour and of its far haze.
// Returns [r,g,b,fade]: the range's colour, and the share of its own height over which it rises out of the horizon haze.
// A range without a depth keeps its kind's colour and fade (the drawing as it was).
export function horizonLayer(item,base,haze) {
  const L=HORIZON.layer;
  if(item.depth===undefined){
    const gain=HORIZON.gain[item.kind],share=HORIZON.haze[item.kind];
    return [0,1,2].map(i=>base[i]*gain*(1-share)+haze[i]*share).concat(HORIZON.baseFade);
  }
  const d=item.depth,mix=(pair)=>pair[0]+(pair[1]-pair[0])*d,gain=mix(L.gain),share=mix(L.haze);
  return [0,1,2].map(i=>base[i]*gain*(L.tint[i]+(1-L.tint[i])*d)*(1-share)+haze[i]*share).concat(HORIZON.baseFade*mix(L.fade));
}
export function horizonRidge(item,t) {
  if(t<=0||t>=1)return 0;
  const seed=item.bearing_deg+item.width_deg;
  const n=shoreNoise(t*HORIZON.coarseScale+seed,seed*HORIZON.seedCoarse)*(1-HORIZON.fineShare)+
    shoreNoise(t*HORIZON.fineScale+seed,seed*HORIZON.seedFine)*HORIZON.fineShare;
  // Both endpoints meet the sea, but distinct edge tapers and independent noise avoid mirrored peaks.
  const taper=Math.min(1,t*HORIZON.taperRise,(1-t)*HORIZON.taperFall);
  return item.height_deg*taper*(HORIZON.ridgeBase+HORIZON.ridgeNoise*n);
}
export function horizonDirection(bearingDeg,heightDeg,out) {
  const b=bearingDeg*Math.PI/180,h=heightDeg*Math.PI/180,c=Math.cos(h);
  out[0]=Math.sin(b)*c;out[1]=Math.sin(h);out[2]=-Math.cos(b)*c;return out;
}
export function horizonBudget(length,quality='standard',step=0) {
  step=Math.max(0,Math.min(3,Math.floor(step)));
  const count=Math.min(length,step===3?HORIZON.reducedItems:quality==='light'?HORIZON.lightItems:HORIZON.maxItems);
  const segments=(quality==='light'?HORIZON.lightSegments:HORIZON.segments)[step];
  return {count,segments,triangles:count*segments*2,draws:count?1:0,work:count*(segments+1)};
}
// layered: the retained ranges are emitted farthest first (drawn in buffer order, so nearer ranges cover farther ones) and each
// vertex also carries the index of its range (`owners`), for the per-range colours the view adds.
export function buildHorizon(items,quality='standard',layered=false) {
  validateHorizon(items);
  const lods=[],positions=[],kinds=[],heights=[],owners=[],scratch=[0,0,0];
  const names=['range','headland','island'];let work=0;
  for(let step=0;step<=3;step++){
    const budget=horizonBudget(items.length,quality,step),start=positions.length/3;
    const order=Array.from({length:budget.count},(_,i)=>i);
    if(layered)order.sort((a,b)=>horizonDepth(items[b])-horizonDepth(items[a])||a-b);
    for(const i of order){
      const item=items[i],kind=names.indexOf(item.kind),ridge=new Float32Array(budget.segments+1);
      for(let j=0;j<=budget.segments;j++)ridge[j]=horizonRidge(item,j/budget.segments);
      for(let j=0;j<budget.segments;j++){
        for(const [edge,top] of [[j,0],[j+1,0],[j,1],[j,1],[j+1,0],[j+1,1]]){
          const t=edge/budget.segments,alt=top?ridge[edge]:HORIZON.bottomDeg;
          horizonDirection(item.bearing_deg+(t-.5)*item.width_deg,alt,scratch);
          positions.push(...scratch);kinds.push(kind);heights.push(top?alt/item.height_deg:0);if(layered)owners.push(i);
        }
      }
    }
    work+=budget.work;lods.push({...budget,start,vertices:positions.length/3-start});
  }
  return {positions:new Float32Array(positions),kinds:new Float32Array(kinds),heights:new Float32Array(heights),lods,work,...(layered?{owners:new Uint8Array(owners)}:{})};
}
