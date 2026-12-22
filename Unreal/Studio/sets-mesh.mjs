import { Color, Euler, Quaternion, Vector3 } from '../../dist/vendor/three.module.min.js';
import { prepareSets } from '../../dist/valley/kamakura-sets.js';
import { SETS_ART, setsMergedGeometry, setsLogGeometry, setsBaleGeometry } from '../../dist/valley/kamakura-sets-kit.js';
import { PADDY } from '../../dist/valley/kamakura-paddy-water.js';

const rad = Math.PI / 180;
const vec = p => new Vector3(...p);
const enu = ([x,y,z]) => [x,-z,y];
const round = v => Math.round(v * 1e6) / 1e6;
const rounded = p => p.map(round);
const xyz = (p, k='') => ['x','y','z'].map(a => p[k+a]);

// 地形の標本を折れ点とみなすと、柵の柱が増えてしまう。
function bends(points) {
  const line = [];
  for (const [x,y] of points) {
    const a = line.at(-2), b = line.at(-1);
    if (a && Math.abs((x-b[0])*(b[1]-a[1])-(y-b[1])*(b[0]-a[0])) < 1e-8 &&
        (x-b[0])*(b[0]-a[0])+(y-b[1])*(b[1]-a[1]) > 0) line.pop();
    line.push([x,y]);
  }
  return line;
}

export function sourceOf({items,walls}) {
  return { schema:'kz-sets/0.1',
    items:items.map(r => r.kind === 'steps'
      ? {type:r.kind, xy_m:[r.xyz_m[0].slice(0,2),r.xyz_m.at(-1).slice(0,2)], ...r.options}
      : {type:r.kind, x:r.east, y:r.north, yaw:r.bearing, ...r.options}),
    walls:walls.map(r => ({type:r.kind, height:r.height_m, xy_m:bends(r.xyz_m)})),
  };
}

function frame([east,north,up], bearing) {
  const c = Math.cos(bearing*rad), s = Math.sin(bearing*rad);
  return ([x,y,z]) => [(x-east)*c+(z+north)*s,y-up,(z+north)*c-(x-east)*s];
}

// Float32 化の前に原点を引き、細い縄や板の継ぎ目を保つ。
function localPart(r, local, bearing) {
  const part = {...r, cx:0, cy:0, cz:0};
  if (r.pts) part.pts = r.pts.map(p => {
    const [x,y,z] = local(xyz(p));
    return {x,y,z,w:p.w};
  });
  else if (r.op === 'pole') {
    [part.ax,part.ay,part.az] = local(xyz(r,'a'));
    [part.bx,part.by,part.bz] = local(xyz(r,'b'));
    part.sides = 12;
  } else {
    [part.x,part.y,part.z] = local(xyz(r));
    part.rotY = (r.rotY ?? 0) + bearing*rad;
  }
  return part;
}

// 木の絵には板の継ぎ目が入っている。細い材にそのまま貼ると継ぎ目が巻き付いて縄に見えるので、いちばん広い板の中だけを使う。
// upright は板が縦に並ぶ絵。mid と half は、絵の幅を 1 とした板の中央と使える半幅。tile は材質の繰り返しの倍率（import_kit.py）。
export const BOARDS = {
  timber: {upright:true, mid:.0615, half:.045, tile:1.2},
  roof_board: {upright:false, mid:.385, half:.075, tile:1.2},
  planks: {upright:false, mid:.1375, half:.058, tile:1},
};
export const WOOD = {wood:'timber', logSide:'timber', vermilion:'timber', woodChar:'timber',
  woodDark:'roof_board', woodWeathered:'roof_board', woodPale:'planks', logEnd:'planks'};
// これより広い面は、もともと何枚かの板を並べた壁や床。
const BOARD_M = .35;

function woodUv(points, normal, {upright,mid,half,tile}, beam) {
  const side = Math.abs(normal.dot(beam.dir)) < .9;
  const along = side ? beam.dir : beam.side;
  const cross = along.clone().cross(normal).normalize();
  const spots = points.map(p => vec(p).sub(beam.at)).map(v => [v.dot(along),v.dot(cross)]);
  const span = spots.map(p => p[1]);
  const width = (side ? beam.chord : beam.cap) ?? Math.max(...span)-Math.min(...span);
  const single = width <= BOARD_M || beam.chord;
  const squeeze = single ? Math.min(1,2*half/tile/width) : 1;
  // 面ごとに木目の位置をずらし、同じ模様の帯が並ぶのを避ける。
  const shift = single ? 3.7*normal.dot(beam.side)+1.9*normal.dot(beam.dir.clone().cross(beam.side)) : 0;
  // UE は V を上から数える。
  const middle = !single ? 0 : upright ? mid/tile : 1-mid/tile;
  return spots.map(([a,b]) => rounded(upright ? [middle+b*squeeze,a+shift] : [a+shift,middle+b*squeeze]));
}

function uvOf(points, role, beam) {
  const [a,b,c] = points.map(vec);
  const normal = b.sub(a).cross(c.sub(a)).normalize();
  if (beam && WOOD[role]) return woodUv(points,normal,BOARDS[WOOD[role]],beam);
  if (beam?.chord && Math.abs(normal.dot(beam.dir)) < .9) {
    const u = beam.dir.clone().cross(normal).normalize();
    return points.map(p => rounded([vec(p).dot(beam.dir),vec(p).dot(u)]));
  }
  const drop = normal.toArray().map(Math.abs);
  const k = drop.indexOf(Math.max(...drop));
  return points.map(p => [p[(k+1)%3],p[(k+2)%3]]);
}

function beamOf(at, dir, radius, sides=12) {
  const side = new Vector3(...(Math.abs(dir.z) < .9 ? [0,0,1] : [1,0,0])).cross(dir).normalize();
  return {at,dir,side,chord:2*radius*Math.sin(Math.PI/sides),cap:2*radius};
}

// 箱の長手。三角形の短い 2 辺が箱の辺になる。
function boxBeam(position) {
  const corners = Array.from({length:position.count},(_,i) => vec(enu(new Vector3().fromBufferAttribute(position,i).toArray())));
  const at = corners.reduce((s,p) => s.add(p),new Vector3()).divideScalar(corners.length);
  const edges = [];
  for (let i=0; i<corners.length; i+=3) {
    const [a,b,c] = corners.slice(i,i+3);
    edges.push(...[b.clone().sub(a),c.clone().sub(b),a.clone().sub(c)].sort((p,q) => p.length()-q.length()).slice(0,2));
  }
  const dir = edges.reduce((a,b) => b.length() > a.length()+1e-6 ? b : a).clone().normalize();
  const side = edges.find(e => Math.abs(e.clone().normalize().dot(dir)) < .1).clone().normalize();
  return {at,dir,side};
}

function faces(g, roles, tint=1, beam=null) {
  const {position,color,aSetsWind,aSetsLift} = g.attributes;
  const result = [];
  const palette = [...new Set(roles.filter(Boolean))].map(role =>
    [role,SETS_ART.palette[role].map(x => Math.min(1,x*tint))]);
  for (let i=0; i<position.count; i+=3) {
    const rgb = color.array.subarray(i*3,i*3+3);
    const match = palette.find(([,p]) => p.every((x,j) => Math.abs(x-rgb[j])<1e-5));
    if (!match) throw Error('未定義の面色 '+roles);
    const p = [i,i+1,i+2].map(j => rounded(enu(new Vector3().fromBufferAttribute(position,j).toArray())));
    const f = {role:match[0],tint:round(tint),p,uv:uvOf(p,match[0],beam)};
    if (aSetsWind) {
      f.w = [i,i+1,i+2].map(j => rounded(Array.from(aSetsWind.array.subarray(j*4,j*4+4))));
      f.lift = round(aSetsLift.getX(i));
    }
    result.push(f);
  }
  g.dispose();
  return result;
}

export function meshPart(part, wind=false) {
  const {role,capRole,hubRole,tint,op} = part;
  let axis, bevel = 0;
  if (op==='pole') {
    axis = vec(enu(xyz(part,'b'))).sub(vec(enu(xyz(part,'a')))).normalize();
    if (Math.min(part.r0,part.r1)>=.05 && (part.capTop || part.capBot)) bevel = .005;
  }
  if (op==='box') {
    const size = Math.min(part.w,part.d,part.h);
    if (size>=.05 && role.startsWith('wood')) bevel = Math.min(.015,size*.1);
  }
  const g = setsMergedGeometry([part],{wind});
  // 注連縄の各端を同じ放射面で合わせ、曲がりの外側に穴を残さない。
  if (part.type==='shimenawa' && op==='pole') {
    const attr=g.attributes.position;
    const normal=new Vector3(axis.y,-axis.x,0).normalize();
    for (let i=0; i<attr.count; i++) {
      const v=vec(enu(new Vector3().fromBufferAttribute(attr,i).toArray()));
      const end=vec(enu(xyz(part,(i%6===0 || i%6===1 || i%6===3) ? 'a':'b')));
      const radial=new Vector3(end.x,end.y,0).normalize();
      const offset=v.clone().sub(end).dot(normal);
      end.addScaledVector(radial,offset/normal.dot(radial));
      attr.setXYZ(i,end.x,v.z,-end.y);
    }
  }
  const beam = axis ? beamOf(vec(enu(xyz(part,'a'))),axis,Math.max(part.r0,part.r1),part.sides)
    : op==='box' && WOOD[role] ? boxBeam(g.attributes.position) : null;
  return {op,bevel,faces:faces(g,[role,capRole,hubRole],tint,beam)};
}

function instance(r, local, bearing, log) {
  let tilt = [r.rotX ?? 0,(r.rotY ?? 0)+bearing*rad,r.rotZ ?? 0];
  if (log) {
    const q = new Quaternion().setFromUnitVectors(new Vector3(0,1,0), vec(xyz(r,'d')));
    tilt = new Euler().setFromQuaternion(q,'YXZ').toArray().slice(0,3);
  }
  return {p:rounded(enu(local(xyz(r)))),yxz:tilt, tint:r.tint,
    scale:log ? [r.diameter,r.diameter,r.len] : Array(3).fill(r.s ?? 1)};
}

function center(points) {
  return [0,1].map(i => {
    let low=Infinity, high=-Infinity;
    for (const p of points) { low=Math.min(low,p[i]); high=Math.max(high,p[i]); }
    return (low+high)/2;
  });
}

function piece(plan, prev, origin, bearing, kind, name) {
  const local = frame(origin,bearing);
  const added = key => plan[key].slice(prev?.[key].length ?? 0);
  const parts = ['solids','wallParts','cloth','embers'].flatMap(key =>
    added(key).map(r => meshPart(localPart(r,local,bearing),key==='cloth')));
  // 妻面の三角形と軒の厚みの間を、既存の頂点で閉じる。
  if (kind==='shed' || kind==='shrine') {
    const edges=parts.filter(t=>t.op==='quad').flatMap(t=>t.faces.flatMap(f=>f.p));
    for (const t of parts.filter(t=>t.op==='tri' && t.faces[0].role==='thatchDark')) {
      const f=t.faces[0];
      const [a,b,top]=f.p;
      const outward=vec(a).add(vec(b));
      for (const v of [a,b]) {
        const corner=edges.find(p=>p[0]===v[0] && p[1]===v[1] && p[2]>v[2]);
        if (corner) t.faces.push({...f,p:[v,corner,top]});
      }
      for (const face of t.faces) {
        const [u,v,w]=face.p.map(vec);
        if (v.sub(u).cross(w.sub(u)).dot(outward)<0) face.p.reverse();
        face.uv=uvOf(face.p,face.role);
      }
    }
  }
  const logs = added('logs').map(r => instance(r,local,bearing,true));
  const bales = added('bales').map(r => instance(r,local,bearing,false));
  const blocks = [];
  if (['gate','torii','tower','lookout','shed','shrine','cart','bales'].includes(kind)) {
    for (const r of [...added('circles'),...added('boxes')]) {
      const [e,,z] = local([r.x,origin[2],r.z]);
      blocks.push({p:[e,-z],size:[r.w ?? 2*r.r,r.d ?? 2*r.r,r.height],
        bearing:r.rotY == null ? 0 : -r.rotY/rad-bearing});
    }
  }
  if (!parts.length && !logs.length && !bales.length) throw Error('空の形 '+name);
  return {name,kind,origin,bearing,parts,logs,bales,blocks};
}

export function campMeshes(source,terrain) {
  const items=[], walls=[];
  // 通し番号で木の傾きや段の形が変わる。同じ中心に重なる物も、追加分で分ける。
  for (const key of ['items','walls']) {
    let prev;
    for (const [i,r] of source[key].entries()) {
      const plan = prepareSets({schema:source.schema,[key]:source[key].slice(0,i+1)},terrain);
      const row = plan.items.at(-1);
      const [e,n] = row ? [row.x,-row.z] : center(r.xy_m);
      const origin = [e,n,terrain.heightAt(e,-n)];
      let bearing = row?.yawDeg ?? 0;
      if (r.type==='steps') {
        const [[x,y],[a,b]] = r.xy_m;
        bearing = (Math.atan2(a-x,b-y)/rad+360)%360;
      }
      const name = (row ? 'SM_Set_' : 'SM_SetWall_')+i+'_'+r.type;
      const data = piece(plan,prev,origin,bearing,r.type,name);
      if (!row) data.line = r.xy_m;
      (row ? items : walls).push(data);
      prev = plan;
    }
  }
  return {items,walls,shared:{
    SM_Set_Log:{op:'pole',faces:faces(setsLogGeometry(12),['woodDark','woodPale'],1,beamOf(new Vector3(),new Vector3(0,0,1),.5))},
    SM_Set_Bale:{op:'bale',faces:faces(setsBaleGeometry(),['straw','strawPale','rope'],1,beamOf(new Vector3(),new Vector3(0,1,0),.5))},
  }};
}

// 連続する行の同じ区間をまとめる。中抜きの田も穴を埋めない。
function water(cells,cell,[e,n]) {
  const rows = new Map(), rects = [], active = new Map();
  for (const [x,y] of cells) {
    if (!rows.has(y)) rows.set(y,[]);
    rows.get(y).push(x);
  }
  for (const y of [...rows.keys()].sort((a,b)=>a-b)) {
    const xs = rows.get(y).sort((a,b)=>a-b);
    for (let i=0; i<xs.length;) {
      const x=xs[i++];
      while (xs[i]===xs[i-1]+cell) i++;
      const right=xs[i-1], key=x+','+right;
      let rect = active.get(key);
      if (!rect || rect[3]+cell!==y) {
        rect = [x,y,right,y];
        active.set(key,rect);
        rects.push(rect);
      }
      rect[3] = y;
    }
  }
  return rects.map(([a,b,c,d])=>{
    const l=a-e-cell/2, r=c-e+cell/2, s=b-n-cell/2, t=d-n+cell/2;
    const uv=[[l,s],[r,s],[r,t],[l,t]];
    return {role:'water',tint:1,p:uv.map(([x,y])=>[x,y,0]),uv};
  });
}

function* lattice(group, origin, cell, spacing, pitch, flooded) {
  const s=Math.sin(group.bearing*rad), c=Math.cos(group.bearing*rad);
  // 乾田は、升の下端だけを含める。両端を外すと列が抜け、両端を含めると株が重なる。
  const offset=flooded ? 0 : .5;
  const edge=cell/2-(flooded ? .3 : 0), reach=edge*(Math.abs(s)+Math.abs(c))+(flooded ? 0 : .001);
  const inside=flooded ? d=>Math.abs(d)<=edge+1e-8 : d=>d>=-edge-1e-8 && d<edge-1e-8;
  for (const [e,n] of group.cells_m) {
    const x=e-origin[0], y=n-origin[1], u=x*c-y*s, v=x*s+y*c;
    for (let i=Math.ceil((u-reach)/spacing-offset)+offset; i*spacing<=u+reach; i++) {
      for (let j=Math.ceil((v-reach)/pitch-offset)+offset; j*pitch<=v+reach; j++) {
        const a=round(i*spacing*c+j*pitch*s), b=round(j*pitch*c-i*spacing*s);
        if (inside(a-x) && inside(b-y)) yield [a,b];
      }
    }
  }
}

export function paddyMeshes(paddy, limit=30000) {
  if (!paddy) return [];
  const fields=plant(paddy,paddy.groups,limit,paddy.ripe ? 'RiceRipe' : '');
  if (paddy.stubble) fields.push(...plant(paddy,paddy.stubble,12000,'Stubble'));
  return fields;
}

function plant({cell_m:cell,rows_m:rows,water:wet=true},groups,limit,crop) {
  const flooded=wet && crop!=='Stubble';
  const fields=groups.map((g,i)=>{
    const origin=[...center(g.cells_m),g.up];
    return {name:(crop==='Stubble' ? 'SM_Cut_' : 'SM_Paddy_')+i,kind:'paddy',origin,bearing:0,
      parts:flooded ? [{op:'water',faces:water(g.cells_m,cell,origin)}] : [],...(crop && {crop})};
  });
  let scale=1;
  for (;;) {
    let count=0;
    for (const [i,f] of fields.entries()) {
      f.rows_m=rows*scale;
      f.pitch_m=PADDY.alongM*scale;
      f.points=[];
      for (const p of lattice(groups[i],f.origin,cell,f.rows_m,f.pitch_m,flooded)) {
        if (++count<=limit) f.points.push(p);
      }
    }
    if (count<=limit) return fields;
    scale*=Math.sqrt(count/limit)*1.025;
  }
}

// 染めた旗。紋（丸に三本線）は布の両側に重ねた面で、布と同じだけ揺れる。形の比率は通し版の絵（props.js）のもの。
function dyed(item, {cloth,mark}, palette) {
  const paint = code => {
    const role = 'cloth'+code.slice(1);
    palette[role] = new Color(code).toArray();
    return role;
  };
  const sheet = item.parts.flatMap(t => t.faces).filter(f => f.role==='cloth');
  const corner = pick => [0,2].map(k => pick(...sheet.flatMap(f => f.p.map(p => p[k]))));
  const [[left,low],[right,top]] = [corner(Math.min),corner(Math.max)], wide = right-left;
  const plain = paint(cloth);
  for (const f of sheet) f.role = plain;
  if (!mark) return;
  const role = paint(mark), {lift} = sheet[0], marks = [];
  // u と v は布の幅を 1 とした、左端と上端からの距離。
  const quad = corners => {
    for (const side of [1,-1]) for (const tri of [[0,1,2],[0,2,3]]) {
      const spots = (side>0 ? tri : tri.toReversed()).map(k => corners[k]);
      const sway = spots.map(([u,v]) => [u,v*wide/(top-low)]);
      marks.push({role,tint:1,lift,
        p:spots.map(([u,v]) => rounded([left+u*wide,.012*side,top-v*wide])),
        uv:spots.map(([u,v]) => rounded([u*wide,v*wide])),
        w:sway.map(([s,t]) => rounded([.3*s*t,.05*s*t,3*(s+t),1]))});
    }
  };
  const ring = (i,r) => [.5+r*Math.cos(i*Math.PI/12),.85+r*Math.sin(i*Math.PI/12)];
  for (let i=0; i<24; i++) quad([ring(i,.23),ring(i,.29),ring(i+1,.29),ring(i+1,.23)]);
  for (const u of [.391,.495,.599]) quad([[u+.026,1.31],[u+.026,2.33],[u-.026,2.33],[u-.026,1.31]]);
  item.parts.push({op:'quad',bevel:0,faces:marks});
}

export function buildMeshes(scene,terrain) {
  const source = sourceOf(scene.sets);
  // UE の木は Web より幹が細い（26 m の神木で半径 34 cm）。Web の寸法のままだと、しめ縄の輪が宙に浮く。
  for (const r of source.items) if (r.type === 'shimenawa') r.radius = .36;
  const camp = campMeshes(source,terrain), palette = {...SETS_ART.palette};
  scene.sets.items.forEach((r,i) => r.dye && dyed(camp.items[i],r.dye,palette));
  return {...camp,paddy:paddyMeshes(scene.paddy),palette};
}
