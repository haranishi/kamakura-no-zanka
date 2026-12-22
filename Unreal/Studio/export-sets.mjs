import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { buildMeshes } from './sets-mesh.mjs';

export function landscape(info, raw) {
  const {size,origin_m:o,spacing_m,spacing_north_m:dn=spacing_m,spacing_east_m:de=spacing_m} = info;
  if (raw.length!==size*size*2 || !dn || !de) throw Error('地形の寸法が違います');
  const clamp = v => Math.min(size-1,Math.max(0,v));
  const sample = i => (raw.readUInt16LE(i*2)-32768)/128+o.up;
  return {heightAt(x,z) {
    const r=clamp((x-o.east)/de), c=clamp((-z-o.north)/dn);
    const i=Math.min(size-2,Math.floor(r)), j=Math.min(size-2,Math.floor(c));
    const p=i*size+j, a=r-i, b=c-j;
    return (1-a)*((1-b)*sample(p)+b*sample(p+1))+a*((1-b)*sample(p+size)+b*sample(p+size+1));
  }};
}

export function exportSets(id) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw Error('地図名が不正です');
  if (['kamakura-escape','kamakura-return'].includes(id)) return;
  const dir=join(fileURLToPath(new URL('../Generated/',import.meta.url)),id);
  const input=readFileSync(join(dir,'scene.json'));
  const scene=JSON.parse(input);
  if (scene.world.id!==id) throw Error('地図が違います');
  const raw=readFileSync(join(dir,'height_r16.raw'));
  const data=buildMeshes(scene,landscape(scene.world.landscape,raw));
  data.scene=createHash('sha256').update(input).digest('hex');
  writeFileSync(join(dir,'sets_mesh.json'),JSON.stringify(data,(_,v)=>{
    if (typeof v==='number' && !Number.isFinite(v)) throw Error('有限でない値');
    return v;
  }));
  console.log(id,data.items.length,data.walls.length,data.paddy.reduce((n,g)=>n+g.points.length,0));
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const ids=process.argv.slice(2).filter(v=>v!=='--map');
  if (!ids.length) throw Error('地図を指定してください');
  for (const id of ids) exportSets(id);
}
