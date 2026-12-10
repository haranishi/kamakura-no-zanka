// Seeded, world-keyed colonies. No private terrain values or mutable global state.
import { createSurfaceCodeAt } from './kamakura-surface.js';
import { fbm } from './terrain-height.js';
import { kamakuraPaths } from './kamakura-roads.js';
import { pathRadius } from './kamakura-ground-path.js';
import { bambooEnabled, extractBamboo } from './kamakura-bamboo.js';
import { createShoreField } from './kamakura-shore.js';
export const FIELD_KINDS = Object.freeze(['susuki', 'kikyo', 'ominaeshi', 'yamayuri', 'hamahirugao', 'yoshi', 'utsugi']);
export const FIELD_NAMES = Object.freeze(['ススキ', '桔梗', '女郎花', '山百合', '浜昼顔', 'ヨシ', 'ウツギ']);
// Clumps per square metre. One card draws a clump of several stems, so these are lower than a count of single stems would be.
// yoshi (reeds): dense water-edge stands; utsugi (deutzia): scattered shrubs (~1 per 60..120 m2 where allowed).
export const FIELD_DENSITIES = Object.freeze([.9, 2.5, 2.5, .35, 1.2, 1.1, .014]);
export const FIELDS = Object.freeze({ seed: 1618, cell: 10, radius: 70, lightRadius: 45, budgetMs: 1.5, work: 384, cellsPerFrame: 4, maxInstances: 40000, maxTriangles: 150000, maxDraws: 6 });
export const FIELD_REED_RULES = Object.freeze({
  maxWaterDepthM: 0.15,   // m: dry/mud banks or very shallow edge, never open water deeper than this
  maxSlopeDeg: 20,        // deg: maximum bank slope for reed stands
  riverReachM: 9,         // m: distance from river water edge
  shoreReachM: 14,        // m: distance from lake/sea shoreline
  riverFullM: 1.2,        // m: full strength right along river water
  shoreFullM: 1.8,        // m: full strength right along lake/sea shoreline
  shoreCellM: 4,          // m: grid of the reeds' own shore distance (see createFieldMap)
  shoreMaxNodes: 1e6,     // nodes: a larger map gets a coarser grid, not a bigger table
});
export const FIELD_SHRUB_RULES = Object.freeze({
  forestMin: 0.15,        // weight: lower forest-edge habitat weight
  forestMax: 0.60,        // weight: upper forest-edge habitat weight
  roadMinM: 2,            // m: minimum distance from road/path centreline
  roadMaxM: 7,            // m: maximum distance from road/path centreline
  maxSlopeDeg: 30,        // deg: maximum slope for shrubs
});
export const fieldHash = (x,z,seed=FIELDS.seed) => { let n=Math.imul(x|0,374761393)^Math.imul(z|0,668265263)^(seed|0); n=Math.imul(n^(n>>>13),1274126177); return ((n^(n>>>16))>>>0)/4294967296; };
const clamp=v=>Math.max(0,Math.min(1,v));
export const fieldSmooth = (a,b,v) => {const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
export function fieldOptions(search='') {
  const q=new URLSearchParams(search),s=q.get('fields'),n=Number(s),seed=Number(q.get('fieldseed'));
  return { enabled:!(s?.trim()&&n===0), density:s?.trim()&&Number.isFinite(n)?Math.max(.25,Math.min(3,n)):1,
    seed:q.has('fieldseed')&&Number.isSafeInteger(seed)?seed:FIELDS.seed, debug:q.get('fieldsdebug')==='1' };
}
// A map may thin or thicken its wild flowers (density) and opt into water-edge reeds (reeds) or roadside/edge shrubs (shrubs).
// `&fields=` in the address still wins for density (for tuning and captures).
export const FIELD_MAP_DENSITY = Object.freeze({ min: .1, max: 3 }); // multipliers a map may ask for
const FIELD_MAP_KEYS = new Set(['density', 'reeds', 'shrubs', 'shrubs_at']);
// (W2c-42) `shrubs_at`: white-flowering shrubs set by hand, [{ x, y, scale }] in game east/north metres (the map tool
// moves them from the blueprint's frame), at most 64, scale 0.75 to 1.6. They stand whatever the shrub patches say.
export const FIELD_SHRUBS_AT = Object.freeze({ max: 64, scale: [.75, 1.6] });
export function fieldMapConfig(meta) {
  const f = meta?.fields;
  if (f === undefined) return { density: 1, reeds: false, shrubs: false };
  if (!f || typeof f !== 'object' || Array.isArray(f)) throw new RangeError('Invalid meta.fields');
  const keys = Object.keys(f);
  if (!keys.length || keys.some(k => !FIELD_MAP_KEYS.has(k))) throw new RangeError('Invalid meta.fields');
  let density = 1;
  if ('density' in f) {
    if (!Number.isFinite(f.density) || f.density < FIELD_MAP_DENSITY.min || f.density > FIELD_MAP_DENSITY.max) {
      throw new RangeError('Invalid meta.fields');
    }
    density = f.density;
  }
  let reeds = false;
  if ('reeds' in f) {
    if (typeof f.reeds !== 'boolean') throw new RangeError('Invalid meta.fields');
    reeds = f.reeds;
  }
  let shrubs = false;
  if ('shrubs' in f) {
    if (typeof f.shrubs !== 'boolean') throw new RangeError('Invalid meta.fields');
    shrubs = f.shrubs;
  }
  // Only a map that sets `shrubs_at` gets `shrubsAt`: every other map's config, and so its fields, stay as they were.
  if ('shrubs_at' in f) {
    const v = f.shrubs_at;
    if (!Array.isArray(v) || v.length > FIELD_SHRUBS_AT.max) throw new RangeError('Invalid meta.fields');
    const shrubsAt = v.map(p => {
      if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).some(k => k !== 'x' && k !== 'y' && k !== 'scale')
        || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new RangeError('Invalid meta.fields');
      const scale = p.scale ?? 1;
      if (!Number.isFinite(scale) || scale < FIELD_SHRUBS_AT.scale[0] || scale > FIELD_SHRUBS_AT.scale[1]) throw new RangeError('Invalid meta.fields');
      return { x: p.x, z: -p.y, scale };
    });
    return { density, reeds, shrubs, shrubsAt };
  }
  return { density, reeds, shrubs };
}
export function fieldMapDensity(meta, search='') {
  if (new URLSearchParams(search).get('fields')?.trim()) return 1;
  return fieldMapConfig(meta).density;
}
// Path buckets are independent of the grass environment's growing metre cache.
export function createFieldMap({terrain,habitat,data={},colliders,seed=FIELDS.seed,reeds,shrubs,search=''}) {
  let reedsOn = reeds, shrubsOn = shrubs;
  if (reedsOn === undefined || shrubsOn === undefined) {
    const hasFieldsParam = !!new URLSearchParams(search).get('fields')?.trim();
    let cfg;
    if (hasFieldsParam) {
      try { cfg = fieldMapConfig(data?.meta); }
      catch { cfg = { density: 1, reeds: false, shrubs: false }; }
    } else {
      cfg = fieldMapConfig(data?.meta);
    }
    if (reedsOn === undefined) reedsOn = cfg.reeds;
    if (shrubsOn === undefined) shrubsOn = cfg.shrubs;
  }
  // The terrain's shore distance is a 16 m grid, made for surf and wet sand: it reads a bank up to one cell too far, and that
  // left a 14 m band of reeds as a few clumps on a lake shore. Reeds read a finer grid of their own, made only when the map
  // asks for reeds; a terrain that cannot say where its water lies keeps the terrain's own distance.
  let reedShore = null;
  if (reedsOn && typeof terrain.isSea === 'function' && terrain.bounds) {
    const b = terrain.bounds, area = (b.maxX - b.minX) * (b.maxZ - b.minZ);
    if (Number.isFinite(area) && area > 0)
      reedShore = createShoreField(terrain, { cell: Math.max(FIELD_REED_RULES.shoreCellM, Math.sqrt(area / FIELD_REED_RULES.shoreMaxNodes)) });
  }
  const routes=new Map(),weights={};
  const codeAt=createSurfaceCodeAt(data.meta??{grid:{width:0,height:0,cell_m:1}},data.surface);
  // Pass paths and, where the data has them, the roads: nothing grows within half a metre of the trodden width.
  // When shrubs are enabled, pad the road lookup to 7 m so verge queries never miss a nearby road segment.
  for(const path of Object.values(kamakuraPaths(data)||{}))for(let i=1;i<path.xyz_m.length;i++) {
    const a=path.xyz_m[i-1],b=path.xyz_m[i],clear=pathRadius(path)+.5,line={x:a[0],z:-a[1],dx:b[0]-a[0],dz:a[1]-b[1],clear};
    const reach = shrubsOn ? Math.max(clear, FIELD_SHRUB_RULES.roadMaxM) : clear;
    for(let iz=Math.floor((Math.min(-a[1],-b[1])-reach)/64);iz<=Math.floor((Math.max(-a[1],-b[1])+reach)/64);iz++)
      for(let ix=Math.floor((Math.min(a[0],b[0])-reach)/64);ix<=Math.floor((Math.max(a[0],b[0])+reach)/64);ix++) {
        const key=`${ix},${iz}`;if(!routes.has(key))routes.set(key,[]);routes.get(key).push(line);
      }
  }
  // Exclude flowers/reeds/shrubs inside validated bamboo clump radii only when the bamboo layer is enabled.
  let bambooGrid = null;
  if (bambooEnabled(search) && data?.veg?.length) {
    // Rows the bamboo layer rejects make no clumps here either: that layer reports them, and the flowers stay.
    let clumps = [];
    try { clumps = extractBamboo(data.veg); } catch (error) { if (!(error instanceof RangeError)) throw error; }
    if (clumps.length) {
      bambooGrid = new Map();
      for (const c of clumps) {
        const r = c.radius;
        for (let iz = Math.floor((c.z - r) / 16); iz <= Math.floor((c.z + r) / 16); iz++) {
          for (let ix = Math.floor((c.x - r) / 16); ix <= Math.floor((c.x + r) / 16); ix++) {
            const key = `${ix},${iz}`;
            let list = bambooGrid.get(key);
            if (!list) bambooGrid.set(key, list = []);
            list.push(c);
          }
        }
      }
    }
  }
  function inBamboo(x, z) {
    if (!bambooGrid) return false;
    const list = bambooGrid.get(`${Math.floor(x / 16)},${Math.floor(z / 16)}`);
    if (!list) return false;
    for (const b of list) if (Math.hypot(x - b.x, z - b.z) <= b.radius) return true;
    return false;
  }
  function patchStrength(x,z,padding=0) {
    const gx=Math.floor(x/180),gz=Math.floor(z/180);let best=0;
    const edge=fbm(x/13,z/13,seed+31,2)*4+fbm(x/63,z/63,seed+37,2)*5;
    for(let j=gz-1;j<=gz+1;j++)for(let i=gx-1;i<=gx+1;i++) {
      const px=(i+.2+.6*fieldHash(i,j,seed+11))*180,pz=(j+.2+.6*fieldHash(i,j,seed+19))*180;
      const radius=34+fieldHash(i,j,seed+29)*24;
      best=Math.max(best,1-fieldSmooth(radius-8,radius,Math.hypot(x-px,z-pz)+edge-padding));
    }
    return best;
  }
  // Organic reed colonies along banks (smaller cells than meadow patches so shorelines are not lined uniformly).
  function reedPatchStrength(x,z,padding=0) {
    const cell=64,gx=Math.floor(x/cell),gz=Math.floor(z/cell);let best=0;
    const edge=fbm(x/9,z/9,seed+131,2)*3.5+fbm(x/29,z/29,seed+137,2)*3.5;
    for(let j=gz-1;j<=gz+1;j++)for(let i=gx-1;i<=gx+1;i++) {
      const px=(i+.18+.64*fieldHash(i,j,seed+101))*cell,pz=(j+.18+.64*fieldHash(i,j,seed+109))*cell;
      const radius=18+fieldHash(i,j,seed+113)*12;
      best=Math.max(best,1-fieldSmooth(radius-6,radius,Math.hypot(x-px,z-pz)+edge-padding));
    }
    return best;
  }
  // Broad scattered modulation for shrubs along forest edges and road verges (never marching in uniform rows).
  function shrubPatchStrength(x,z,padding=0) {
    const cell=110,gx=Math.floor(x/cell),gz=Math.floor(z/cell);let best=0;
    const edge=fbm(x/17,z/17,seed+231,2)*5+fbm(x/47,z/47,seed+239,2)*5;
    for(let j=gz-1;j<=gz+1;j++)for(let i=gx-1;i<=gx+1;i++) {
      const px=(i+.15+.7*fieldHash(i,j,seed+211))*cell,pz=(j+.15+.7*fieldHash(i,j,seed+223))*cell;
      const radius=36+fieldHash(i,j,seed+227)*22;
      best=Math.max(best,1-fieldSmooth(radius-10,radius,Math.hypot(x-px,z-pz)+edge-padding));
    }
    return best;
  }
  function inBox(x, z) {
    // Expanded box query includes adjacent buckets, including rotated facilities.
    if(colliders?.grid)for(let j=Math.floor((z-1.5)/8);j<=Math.floor((z+1.5)/8);j++)for(let i=Math.floor((x-1.5)/8);i<=Math.floor((x+1.5)/8);i++)
      for(const o of colliders.grid.get(`${i},${j}`)||[])if(o.type==='box') {
        const dx=x-o.x,dz=z-o.z;
        if(Math.hypot(Math.max(0,Math.abs(dx*o.c-dz*o.s)-o.hx),Math.max(0,Math.abs(dx*o.s+dz*o.c)-o.hz))<=1.5)return true;
      }
    return false;
  }
  // Reused scratch for lazy per-point queries when reeds or shrubs are enabled (zero per-call allocation).
  const query = {
    hasSurface: false, surface: 255,
    hasRoad: false, onRoad: false, roadDist: Infinity,
    hasBox: false, inBox: false,
    hasBamboo: false, inBamboo: false,
    hasWater: false, water: 0,
    hasSlope: false, slope: 0,
    hasRiver: false, river: Infinity,
    hasSea: false, sea: Infinity,
    hasReedShore: false, reedShore: Infinity,
    hasSeaFlag: false, isSea: false,
  };
  function resetQuery() {
    query.hasSurface = false; query.hasRoad = false; query.hasBox = false;
    query.hasBamboo = false; query.hasWater = false; query.hasSlope = false;
    query.hasRiver = false; query.hasSea = false; query.hasSeaFlag = false; query.hasReedShore = false;
  }
  function getSurface(x, z) {
    if (!query.hasSurface) { query.surface = codeAt(x, z); query.hasSurface = true; }
    return query.surface;
  }
  function getRoad(x, z) {
    if (!query.hasRoad) {
      let minDist = Infinity, onRoad = false;
      for (const p of routes.get(`${Math.floor(x / 64)},${Math.floor(z / 64)}`) || []) {
        const t = clamp(((x - p.x) * p.dx + (z - p.z) * p.dz) / (p.dx * p.dx + p.dz * p.dz || 1));
        const d = Math.hypot(x - p.x - t * p.dx, z - p.z - t * p.dz);
        if (d < minDist) minDist = d;
        if (d <= p.clear) { onRoad = true; break; }
      }
      query.onRoad = onRoad; query.roadDist = minDist; query.hasRoad = true;
    }
    return query;
  }
  function getInBox(x, z) {
    if (!query.hasBox) { query.inBox = inBox(x, z); query.hasBox = true; }
    return query.inBox;
  }
  function getInBamboo(x, z) {
    if (!query.hasBamboo) { query.inBamboo = inBamboo(x, z); query.hasBamboo = true; }
    return query.inBamboo;
  }
  function getWater(x, z) {
    if (!query.hasWater) { query.water = terrain.waterAt?.(x, z) ?? 0; query.hasWater = true; }
    return query.water;
  }
  function getSlope(x, z) {
    if (!query.hasSlope) { query.slope = terrain.slopeAt?.(x, z) ?? 0; query.hasSlope = true; }
    return query.slope;
  }
  function getRiver(x, z) {
    if (!query.hasRiver) { query.river = terrain.riverDistanceAt?.(x, z, 30) ?? Infinity; query.hasRiver = true; }
    return query.river;
  }
  function getSea(x, z) {
    if (!query.hasSea) { query.sea = terrain.seaDistanceAt?.(x, z) ?? Infinity; query.hasSea = true; }
    return query.sea;
  }
  function getReedShore(x, z) {
    if (!query.hasReedShore) { query.reedShore = reedShore ? reedShore.seaDistanceAt(x, z) : getSea(x, z); query.hasReedShore = true; }
    return query.reedShore;
  }
  function getIsSea(x, z) {
    if (!query.hasSeaFlag) { query.isSea = !!terrain.isSea?.(x, z); query.hasSeaFlag = true; }
    return query.isSea;
  }
  // Exact origin/main check sequence when neither reeds nor shrubs are switched on: no early codeAt, no road object allocation.
  function allowed(x, z, w) {
    const b = terrain.bounds;
    if (b && (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ)) return false;
    if (w.town > .5 || terrain.waterAt?.(x, z) > 0 || terrain.slopeAt?.(x, z) > 30 || (terrain.riverDistanceAt?.(x, z, 30) ?? Infinity) <= 2) return false;
    const surface = codeAt(x, z);
    if ((w.temple > 0 && w.bare > .4) || surface === 4 || surface === 6 || surface === 7 || surface === 5) return false;
    for (const p of routes.get(`${Math.floor(x / 64)},${Math.floor(z / 64)}`) || []) {
      const t = clamp(((x - p.x) * p.dx + (z - p.z) * p.dz) / (p.dx * p.dx + p.dz * p.dz || 1));
      if (Math.hypot(x - p.x - t * p.dx, z - p.z - t * p.dz) <= p.clear) return false;
    }
    if (inBox(x, z) || inBamboo(x, z)) return false;
    return true;
  }
  function allowedLazy(x, z, w) {
    if (w.town > .5 || getWater(x, z) > 0 || getSlope(x, z) > 30 || getRiver(x, z) <= 2) return false;
    const surface = getSurface(x, z);
    if ((w.temple > 0 && w.bare > .4) || surface === 4 || surface === 6 || surface === 7 || surface === 5) return false;
    if (getRoad(x, z).onRoad || getInBox(x, z) || getInBamboo(x, z)) return false;
    return true;
  }
  function reedAllowed(x, z, w) {
    if (getWater(x, z) > FIELD_REED_RULES.maxWaterDepthM) return false;
    if (getIsSea(x, z) && (terrain.heightAt?.(x, z) ?? 0) < -FIELD_REED_RULES.maxWaterDepthM) return false;
    if (getSlope(x, z) > FIELD_REED_RULES.maxSlopeDeg) return false;
    if (w.town > .5 || (w.temple > 0 && w.bare > .4)) return false;
    // Reeds may stand on sand (0), mud (1), grass (2) and gravel (6); never on forest floor (3), soil (4), rock (5) or paddy (7).
    const surface = getSurface(x, z);
    if (surface !== 255) { if (surface !== 0 && surface !== 1 && surface !== 2 && surface !== 6) return false; }
    else if (w.rock > .5 || w.paddy > .5) return false;
    if (getRoad(x, z).onRoad || getInBox(x, z) || getInBamboo(x, z)) return false;
    return true;
  }
  function shrubAllowed(x, z, w) {
    if (w.town > .5 || (w.temple > 0 && w.bare > .4)) return false;
    if (getWater(x, z) > 0 || getIsSea(x, z) || getRiver(x, z) <= 2) return false;
    if (getSlope(x, z) > FIELD_SHRUB_RULES.maxSlopeDeg) return false;
    const surface = getSurface(x, z);
    if (surface === 4 || surface === 5 || surface === 6 || surface === 7) return false;
    if (surface === 255 && (w.paddy > .5 || w.rock > .5 || w.bare > .5)) return false;
    if (getRoad(x, z).onRoad || getInBox(x, z) || getInBamboo(x, z)) return false;
    return true;
  }
  function fieldAt(x, z, out = {}) {
    out.kind = null; out.strength = 0;
    const baseStrength = patchStrength(x, z);
    if (!reedsOn && !shrubsOn) {
      if (baseStrength <= 0) return out;
      habitat.at(x, z, weights);
      if (!allowed(x, z, weights)) return out;
      const sea = terrain.seaDistanceAt?.(x, z) ?? Infinity, river = terrain.riverDistanceAt?.(x, z, 30) ?? Infinity;
      let kind = null;
      if (weights.sand > .5 && sea >= 12 && sea <= 80) kind = 'hamahirugao';
      else if (weights.meadow > 0 && weights.forest >= .2 && weights.forest <= .7) kind = 'yamayuri';
      else if (weights.meadow >= .5 && weights.sand < .5) {
        const pick = fieldHash(Math.floor(x / 300), Math.floor(z / 300), seed + 47);
        kind = pick < .5 && river >= 25 ? 'susuki' : pick < .75 ? 'kikyo' : 'ominaeshi';
      }
      if (kind) { out.kind = kind; out.strength = baseStrength; }
      return out;
    }
    const reedPatch = reedsOn ? reedPatchStrength(x, z) : 0;
    const shrubPatch = shrubsOn ? shrubPatchStrength(x, z) : 0;
    if (baseStrength <= 0 && reedPatch <= 0 && shrubPatch <= 0) return out;
    const b = terrain.bounds;
    if (b && (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ)) return out;
    resetQuery();
    habitat.at(x, z, weights);

    if (reedsOn && reedPatch > 0) {
      const river = getRiver(x, z), sea = getReedShore(x, z);
      if ((river <= FIELD_REED_RULES.riverReachM || sea <= FIELD_REED_RULES.shoreReachM) && reedAllowed(x, z, weights)) {
        const riverW = river <= FIELD_REED_RULES.riverReachM ? 1 - fieldSmooth(FIELD_REED_RULES.riverFullM, FIELD_REED_RULES.riverReachM, river) : 0;
        const shoreW = sea <= FIELD_REED_RULES.shoreReachM ? 1 - fieldSmooth(FIELD_REED_RULES.shoreFullM, FIELD_REED_RULES.shoreReachM, sea) : 0;
        const strength = reedPatch * Math.max(riverW, shoreW);
        if (strength > 0) { out.kind = 'yoshi'; out.strength = strength; return out; }
      }
    }

    if (baseStrength > 0 && allowedLazy(x, z, weights)) {
      const sea = getSea(x, z), river = getRiver(x, z);
      let kind = null;
      if (weights.sand > .5 && sea >= 12 && sea <= 80) kind = 'hamahirugao';
      else if (weights.meadow > 0 && weights.forest >= .2 && weights.forest <= .7) kind = 'yamayuri';
      else if (weights.meadow >= .5 && weights.sand < .5) {
        const pick = fieldHash(Math.floor(x / 300), Math.floor(z / 300), seed + 47);
        kind = pick < .5 && river >= 25 ? 'susuki' : pick < .75 ? 'kikyo' : 'ominaeshi';
      }
      if (kind) { out.kind = kind; out.strength = baseStrength; return out; }
    }

    if (shrubsOn && shrubPatch > 0 && shrubAllowed(x, z, weights)) {
      const forestEdge = weights.forest >= FIELD_SHRUB_RULES.forestMin && weights.forest <= FIELD_SHRUB_RULES.forestMax;
      const roadVerge = !forestEdge && query.roadDist >= FIELD_SHRUB_RULES.roadMinM && query.roadDist <= FIELD_SHRUB_RULES.roadMaxM;
      if (forestEdge || roadVerge) { out.kind = 'utsugi'; out.strength = shrubPatch; return out; }
    }
    return out;
  }
  function mayIntersect(cx,cz) {
    const mx=cx*10+5,mz=cz*10+5;
    if(patchStrength(mx,mz,12)>0)return true;
    if(reedsOn&&reedPatchStrength(mx,mz,12)>0)return true;
    if(shrubsOn&&shrubPatchStrength(mx,mz,12)>0)return true;
    return false;
  }
  // Hand-set shrubs (meta.fields.shrubs_at), by ten-metre cell.
  const handShrubs=new Map();
  if (shrubsOn) {
    let at=[];try{at=fieldMapConfig(data?.meta).shrubsAt??[];}catch{at=[];}
    for(const p of at){const key=`${Math.floor(p.x/10)},${Math.floor(p.z/10)}`;if(!handShrubs.has(key))handShrubs.set(key,[]);handShrubs.get(key).push(p);}
  }
  const handAt=(cx,cz)=>handShrubs.get(`${cx},${cz}`)??[];
  return {fieldAt, mayIntersect:(cx,cz)=>handAt(cx,cz).length>0||mayIntersect(cx,cz), handAt};
}
// Half-open ten-metre cells; candidate positions remain identical under density changes.
export function createFieldCell(map,cx,cz,{seed=FIELDS.seed,density=1}={}) {
  return {cx,cz,key:`${cx},${cz}`,cursor:0,total:map.mayIntersect(cx,cz)?2400:0,records:[],seed,density,done:false,scratch:{}};
}
export function stepFieldCell(map,job,work=FIELDS.work) {
  const end=Math.min(job.total,job.cursor+work);
  for(;job.cursor<end;job.cursor++) {
    const i=job.cursor,s=job.seed+Math.imul(i+1,1013),x=job.cx*10+10*fieldHash(job.cx,job.cz,s),z=job.cz*10+10*fieldHash(job.cx,job.cz,s+3);
    const f=map.fieldAt(x,z,job.scratch),kind=FIELD_KINDS.indexOf(f.kind);
    if(kind<0||fieldHash(job.cx,job.cz,s+5)>=FIELD_DENSITIES[kind]*job.density*f.strength/24)continue;
    const hScale=fieldHash(job.cx,job.cz,s+7);
    const scale=kind===5?.82+.36*hScale:.75+.5*hScale;
    job.records.push({x,z,kind,scale,yaw:fieldHash(job.cx,job.cz,s+11)*Math.PI*2,
      tint:.88+.24*fieldHash(job.cx,job.cz,s+13),hue:(fieldHash(job.cx,job.cz,s+17)-.5)*.035,variant:fieldHash(job.cx,job.cz,s+19)});
  }
  if(job.cursor===job.total&&!job.hand){job.hand=true;const kind=FIELD_KINDS.indexOf('utsugi');
    for(const [i,p] of (map.handAt?.(job.cx,job.cz)??[]).entries())job.records.push({x:p.x,z:p.z,kind,scale:p.scale,yaw:fieldHash(job.cx,job.cz,job.seed+i*7+23)*Math.PI*2,tint:1,hue:0,variant:fieldHash(job.cx,job.cz,job.seed+i*7+29)});}
  job.done=job.cursor===job.total;return job.done;
}
export function fieldLodScale(distance,radius=FIELDS.radius) {
  return 1-fieldSmooth(radius-10,radius,distance);
}
