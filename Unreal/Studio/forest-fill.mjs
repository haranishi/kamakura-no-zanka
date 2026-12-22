// 森として塗られているのに木のデータが無い広い斜面へ、同じ地図の林を 20m の升目ごとに写す。
// 通し版は、道から遠い林を地面の色だけで見せるので、木を持っていない。昼の UE 版では、そこが土の山に見える。
import { surfaceClasses } from './heightfield.mjs';

const CELL = 20;    // m
const LEAST = 40;   // 升の数。道や家のまわりの空きは狭いので、これより小さい空きは埋めない
const CHOICE = 64;  // 高さの近い升から選ぶ数。標高で木の種類が変わる地図で、並びを崩さない
const forest = surfaceClasses.find(c => c.name === 'forest').code;

const scatter = k => Math.imul(k + 1, 2654435761) >>> 0;

export function forestFill(trees, { meta: { grid }, surface }, heightAt) {
  const east = grid.width * grid.cell_m / 2, north = grid.height * grid.cell_m / 2;
  const wide = Math.ceil(2 * east / CELL), deep = Math.ceil(2 * north / CELL);
  const wooded = (e, n) => {
    const x = Math.floor((e + east) / grid.cell_m), y = Math.floor((north - n) / grid.cell_m);
    return x >= 0 && y >= 0 && x < grid.width && y < grid.height && surface[y * grid.width + x] === forest;
  };
  const centre = k => [(k % wide + .5) * CELL - east, (Math.floor(k / wide) + .5) * CELL - north];
  const share = k => {
    const [e, n] = centre(k);
    let hits = 0;
    for (const a of [-8, -4, 0, 4, 8]) for (const b of [-8, -4, 0, 4, 8]) hits += wooded(e + a, n + b);
    return hits / 25;
  };
  const cells = Array.from({ length: wide * deep }, () => []);
  for (const t of trees) {
    const x = Math.floor((t.east + east) / CELL), y = Math.floor((t.north + north) / CELL);
    if (x >= 0 && y >= 0 && x < wide && y < deep) cells[y * wide + x].push(t);
  }
  const height = k => { const [e, n] = centre(k); return heightAt(e, -n); };
  const cover = cells.map((_, k) => share(k));
  const bare = cells.map((list, k) => !list.length && cover[k] > .5);
  const woods = cells.flatMap((list, k) => list.length && cover[k] === 1 ? [{ k, list, up: height(k) }] : [])
    .sort((a, b) => a.up - b.up || a.k - b.k);
  if (!woods.length) return [];

  const added = [], seen = new Set();
  for (const start of cells.keys()) {
    if (!bare[start] || seen.has(start)) continue;
    const patch = [start];
    seen.add(start);
    for (const k of patch) {
      const x = k % wide;
      for (const [next, ok] of [[k - 1, x > 0], [k + 1, x < wide - 1], [k - wide, true], [k + wide, true]]) {
        if (ok && bare[next] && !seen.has(next)) { seen.add(next); patch.push(next); }
      }
    }
    if (patch.length < LEAST) continue;
    for (const k of patch) {
      const up = height(k), pick = scatter(k);
      let i = woods.findIndex(w => w.up >= up);
      if (i < 0) i = woods.length;
      const first = Math.max(0, Math.min(woods.length - CHOICE, i - CHOICE / 2));
      const wood = woods[first + pick % Math.min(CHOICE, woods.length)];
      const [from, to] = [centre(wood.k), centre(k)], turns = pick >>> 16 & 3;
      for (const t of wood.list) {
        let [x, y] = [t.east - from[0], t.north - from[1]];
        for (let turn = 0; turn < turns; turn++) [x, y] = [y, -x];
        const e = to[0] + x, n = to[1] + y;
        if (!wooded(e, n)) continue;
        added.push({ ...t, id: trees.length + added.length, east: e, north: n, up: heightAt(e, -n),
          bearing: (t.bearing + 90 * turns) % 360 });
      }
    }
  }
  return added;
}
