// Plant tables and shared procedural field geometries; raw buffers keep shape tests renderer-free.
export const FIELD_HEIGHTS = Object.freeze([1.7, .65, .95, 1.25, .1, 2.2, 1.4]);
// One card stands for a clump (a tussock with its plumes, a few flower stems, a mat on the sand, a reed stand, one rounded shrub).
export const FIELD_CARD_WIDTHS = Object.freeze([1.25, .55, .6, .55, .8, 1.05, 1.45]);
const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
export const FIELD_LEAF = Object.freeze([.39,.48,.23].map(linear));
export const FIELD_BLOOMS = Object.freeze([
  [.86,.83,.74], [.40,.29,.71], [.88,.73,.17], [.91,.87,.72], [.82,.51,.62],
  [.37,.31,.28], [.95,.94,.89],
].map(c=>Object.freeze(c.map(linear))));

export const FIELD_REED_COLORS = Object.freeze({
  greenBase: Object.freeze([.27,.36,.17].map(linear)),
  greenTip: Object.freeze([.41,.50,.25].map(linear)),
  strawBase: Object.freeze([.50,.44,.28].map(linear)),
  strawTip: Object.freeze([.64,.58,.39].map(linear)),
  plume: FIELD_BLOOMS[5],
  plumeTip: Object.freeze([.52,.45,.39].map(linear)),
});

export const FIELD_SHRUB_COLORS = Object.freeze({
  twig: Object.freeze([.32,.26,.19].map(linear)),
  leafDark: Object.freeze([.22,.36,.15].map(linear)),
  leafMid: Object.freeze([.33,.50,.21].map(linear)),
  leafSun: Object.freeze([.45,.62,.27].map(linear)),
  blossom: FIELD_BLOOMS[6],
  heart: Object.freeze([.88,.80,.46].map(linear)),
});

// Keep the original Float32 packing/normalization order so the card vertices remain bit-identical.
export function fieldPlantKit() {
  const positions=[],uvs=[];
  const width=.65,height=FIELD_HEIGHTS[0];
  for(let k=0;k<2;k++) {
    const dx=Math.cos(k*Math.PI/2)*width*.5,dz=Math.sin(k*Math.PI/2)*width*.5;
    const a=[-dx,0,-dz],b=[dx,0,dz],c=[dx,height,dz],d=[-dx,height,-dz];
    positions.push(...a,...b,...c,...a,...c,...d);
    uvs.push(0,0,1,0,1,1,0,0,1,1,0,1);
  }
  const packed=new Float32Array(positions),normals=new Float32Array(positions.length);
  for(let i=0;i<packed.length;i+=3) {
    packed[i]/=width;packed[i+1]/=height;packed[i+2]/=width;
    normals[i+1]=1;
  }
  return {positions:packed,normals,uvs:new Float32Array(uvs),triangles:packed.length/9};
}

// Three crossed vertical reed cards at 0/60/120 deg (6 triangles), slightly offset so stands read full from any angle.
export function fieldReedKit() {
  const positions=[],normals=[],uvs=[];
  for(let k=0;k<3;k++) {
    const a=k*Math.PI/3,ca=Math.cos(a),sa=Math.sin(a);
    const ox=-sa*(k-1)*.055,oz=ca*(k-1)*.055;
    const dx=ca*.5,dz=sa*.5;
    const p0=[ox-dx,0,oz-dz],p1=[ox+dx,0,oz+dz],p2=[ox+dx,1,oz+dz],p3=[ox-dx,1,oz-dz];
    positions.push(...p0,...p1,...p2,...p0,...p2,...p3);
    uvs.push(0,0,1,0,1,1,0,0,1,1,0,1);
    for(let v=0;v<6;v++) normals.push(0,1,0);
  }
  return {positions:new Float32Array(positions),normals:new Float32Array(normals),uvs:new Float32Array(uvs),triangles:positions.length/9};
}

// Rounded 3D deutzia (utsugi) shrub: 4 inner arching woody twigs + 6 outer arching spray planes +
// 4 upper-canopy domed blossom-crown cards + 2 crossed interior foliage cards = 32 triangles.
// Normalized: radius ~0.5, height 0..1. parts: 0 = woody twig, 1 = side arching spray, 2 = upper blossom crown.
export function fieldShrubKit() {
  const positions=[],normals=[],uvs=[],parts=[];
  const pushQuad=(a,b,c,d,n,part)=>{
    const nl=Math.hypot(n[0],n[1],n[2])||1,nx=n[0]/nl,ny=n[1]/nl,nz=n[2]/nl;
    positions.push(...a,...b,...c,...a,...c,...d);
    uvs.push(0,0,1,0,1,1,0,0,1,1,0,1);
    for(let i=0;i<6;i++){normals.push(nx,ny,nz);parts.push(part);}
  };
  // 4 inner arching woody twig strips radiating outward from root (visible in the lower gaps of the bush).
  for(let k=0;k<4;k++) {
    const a=k*Math.PI*.5+.38,ca=Math.cos(a),sa=Math.sin(a),tx=-sa*.028,tz=ca*.028;
    const r0=.04,r1=.33,y1=.56;
    pushQuad(
      [ca*r0-tx,0,sa*r0-tz],[ca*r0+tx,0,sa*r0+tz],
      [ca*r1+tx*.6,y1,sa*r1+tz*.6],[ca*r1-tx*.6,y1,sa*r1-tz*.6],
      [ca*.3,.95,sa*.3],0
    );
  }
  // 6 outer arching radial foliage-and-blossom spray planes forming a rounded arching fountain silhouette.
  for(let k=0;k<6;k++) {
    const a=k*Math.PI/3+.22,ca=Math.cos(a),sa=Math.sin(a),tx=-sa,tz=ca;
    const wBot=.32,wTop=.46,rBot=.14,rTop=.34,yBot=.06,yTop=.94;
    pushQuad(
      [ca*rBot-tx*wBot,yBot,sa*rBot-tz*wBot],[ca*rBot+tx*wBot,yBot,sa*rBot+tz*wBot],
      [ca*rTop+tx*wTop,yTop,sa*rTop+tz*wTop],[ca*rTop-tx*wTop,yTop,sa*rTop-tz*wTop],
      [ca*.55,.83,sa*.55],1
    );
  }
  // 4 upper-canopy domed blossom-crown cards tilted across the upper shoulder (reads as bush from above too, not a flat X).
  for(let k=0;k<4;k++) {
    const a=k*Math.PI*.5+.65,ca=Math.cos(a),sa=Math.sin(a),tx=-sa,tz=ca;
    const rIn=.05,rOut=.52,yIn=.99,yOut=.56,wIn=.30,wOut=.44;
    pushQuad(
      [ca*rOut-tx*wOut,yOut,sa*rOut-tz*wOut],[ca*rOut+tx*wOut,yOut,sa*rOut+tz*wOut],
      [ca*rIn+tx*wIn,yIn,sa*rIn+tz*wIn],[ca*rIn-tx*wIn,yIn,sa*rIn-tz*wIn],
      [ca*.35,.94,sa*.35],2
    );
  }
  // 2 crossed interior mid-foliage cards filling the leafy core so no hollow gap shows through.
  for(let k=0;k<2;k++) {
    const a=k*Math.PI*.5+.15,ca=Math.cos(a),sa=Math.sin(a),hw=.42;
    pushQuad(
      [-ca*hw,.05,-sa*hw],[ca*hw,.05,sa*hw],
      [ca*hw*.95,.92,sa*hw*.95],[-ca*hw*.95,.92,-sa*hw*.95],
      [0,1,0],1
    );
  }
  return {
    positions:new Float32Array(positions),normals:new Float32Array(normals),
    uvs:new Float32Array(uvs),parts:new Float32Array(parts),triangles:positions.length/9,
  };
}

const fract=v=>v-Math.floor(v);
const clamp01=v=>Math.max(0,Math.min(1,v));
const rand=n=>fract(Math.sin(n*91.3458)*47453.5453);

// CPU twin of kzReedCard: 0 empty, 1 fresh green stem/leaf, 2 brownish-purple plume, 3 dry straw stem/leaf.
export function reedCardPattern(ux,v,seed,coarse=0,fine=0) {
  const u=ux*2-1;
  if(coarse>.5) {
    const stripe=fract((u*.5+.5)*6+seed*5)-.5;
    if(v>.76)return Math.abs(stripe)<.18&&rand(Math.floor((u*.5+.5)*6+seed*5)+seed*11)>.46?2:0;
    return Math.abs(stripe)<.20?((rand(Math.floor((u*.5+.5)*6+seed*5)+seed*19)<.24)?3:1):0;
  }
  const count=7.0;
  const cells=ux*count,cell=Math.floor(cells),c=fract(cells)-.5;
  const h1=rand(cell+seed*23.0),h2=rand(cell*2.3+5.0+seed*37.0),h3=rand(cell*3.7+11.0+seed*41.0);
  const dry=h3<.24;
  const hasPlume=!dry&&h2>.44;
  const top=dry?(.58+.26*h1):(.74+.25*h1);
  // Gently bowing slender vertical stem.
  const bend=(h2-.5)*.22*v*v;
  const x=c-bend;
  if(v>top)return 0;
  // Loose feathery brownish-purple plume on ~half the stems at top 18..22% of stem height.
  if(hasPlume&&v>top-.21) {
    const along=(v-(top-.21))/.21;
    const droop=x-Math.sign(h1-.5)*.28*along*along;
    const width=.05+.22*Math.sin(Math.PI*Math.pow(clamp01(along),.72));
    const barb=fine>.5?(fract(along*14.0-Math.abs(droop)*11.0)<.66?1:0):(fract(along*8.0+h1*5.0)<.82?1:0);
    if(Math.abs(droop)<.035||(Math.abs(droop)<width&&barb>.5))return 2;
    return 0;
  }
  // Thin upright reed cane.
  if(Math.abs(x)<.072*(1-.24*v))return dry?3:1;
  // Long narrow pointed alternate reed leaves jutting upward and arching outward along the stem.
  const leafBand=v*(dry?5.0:6.2)+h1*3.0;
  const rung=Math.floor(leafBand),rf=fract(leafBand);
  const side=(rung&1)===0?1:-1;
  const lx=x*side;
  if(v>.10&&v<top-(hasPlume?.19:.05)&&lx>0&&lx<.54) {
    // Leaf blade rises then arcs gently outward/downward as a narrow ribbon.
    const arcY=.14+lx*1.05-lx*lx*1.30;
    const halfThick=.115*(1-lx/.54);
    if(Math.abs(rf-arcY)<halfThick)return dry?3:1;
  }
  return 0;
}

// CPU twin of kzShrubCard: 0 empty, 1 woody twig, 2 mid-green leaf, 3 white blossom, 4 warm stamen heart.
export function shrubCardPattern(ux,v,seed,partId=1,coarse=0) {
  if(partId<.5)return 1; // Solid woody twig geometry.
  const u=ux*2-1;
  const upperCard=partId>1.5;
  // Rounded arching shrub silhouette (irregular edge so it reads as foliage, never a square or solid ball).
  const rad=upperCard?Math.hypot(u*.92,(v-.48)*1.06):Math.hypot(u*.95,(v-.46)*1.08);
  const edgeWave=.08*Math.sin(Math.atan2(v-.48,u)*7.0+seed*19.0)+.05*Math.cos(ux*15.0+v*11.0+seed*9.0);
  if(rad>.54+edgeWave)return 0;
  if(coarse>.5) {
    const bloomBand=upperCard?.30:.52;
    if(v>bloomBand&&rand(Math.floor(ux*5)+Math.floor(v*5)*7+seed*13)>.52)return 3;
    return 2;
  }
  // Visible dark twig stems branching through the lower third of side sprays.
  if(!upperCard&&v<.50) {
    const twigX=Math.abs(u-Math.sin(v*6.0+seed*11.0)*.14);
    if(twigX<.022*(1-v))return 1;
  }
  // Cellular clusters: white blossom panicles concentrated on the upper side over a dense bed of mid-green leaves.
  const gx=ux*6.5+seed*7.0,gy=v*6.5+seed*5.0;
  const ix=Math.floor(gx),iy=Math.floor(gy);
  const qx=fract(gx)-.5,qy=fract(gy)-.5;
  const h1=rand(ix*7.3+iy*13.7+seed*19.0);
  const h2=rand(ix*3.1+iy*11.3+seed*31.0+4.0);
  const ox=qx+(h1-.5)*.28,oy=qy+(h2-.5)*.28;
  const r=Math.hypot(ox,oy);
  // Blossom probability: zero near bottom, abundant panicle clusters across the upper half and crown,
  // leaving ~65% mid-green leaves visible between clusters so it reads as a flowering bush, never a white snowball.
  const upperBias=upperCard?(.56+.28*v):clamp01((v-.42)/.36)*.72;
  if(h2<upperBias&&rad<.50+edgeWave*.65) {
    // Cluster of small 5-petal white deutzia flowers inside this panicle cell.
    const a=Math.atan2(oy,ox);
    const petal=.39*(.80+.20*Math.cos(a*5.0+h1*6.283));
    if(r<petal)return r<.085?4:3;
  }
  // Mid-green leaves fill the shrub body with ragged airy gaps near the outer rim.
  const leafLim=rad>.40?.36:.46;
  if(r<leafLim&&h1>.14)return 2;
  // Second slightly offset leaf layer keeps the interior lush without making the rim a hard circle.
  const gx2=ux*5.0+seed*13.0+2.3,gy2=v*5.0+seed*11.0+1.7;
  const ix2=Math.floor(gx2),iy2=Math.floor(gy2);
  const h3=rand(ix2*9.1+iy2*5.7+seed*23.0);
  if(Math.hypot(fract(gx2)-.5,fract(gy2)-.5)<.42&&h3>.24&&rad<.46+edgeWave)return 2;
  return 0;
}
