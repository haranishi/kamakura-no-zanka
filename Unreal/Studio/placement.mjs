// Web coordinates are east/up/south. Keep ground and the actual mesh pivot separate.
export const bearing = yaw => ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
export const heading = (dx, dz) => Math.atan2(-dx, -dz);

export function placement(terrain) {
  const { minX, maxX, minZ, maxZ } = terrain.bounds, half = terrain.cell / 2;
  const inside = ({ x, z }) => x >= minX - half && x <= maxX + half && z >= minZ - half && z <= maxZ + half;
  function at({ x, z, yaw = 0, y }, rotation = yaw) {
    const up = terrain.heightAt(x, z);
    return { east: x, north: -z, up, bearing: bearing(rotation),
      ...(y !== undefined && y !== up && { pivot_up_m: y }) };
  }
  const xyz = ({ x, z, y }) => [x, -z, y ?? terrain.heightAt(x, z)];
  function* cells(size) {
    for (let iz = Math.floor((minZ - half) / size); iz < (maxZ + half) / size; iz++) {
      for (let ix = Math.floor((minX - half) / size); ix < (maxX + half) / size; ix++) yield [ix, iz];
    }
  }
  return { at, inside, xyz, cells };
}

export function cluster(items) {
  const x = items.reduce((n, p) => n + p.x, 0) / items.length;
  const z = items.reduce((n, p) => n + p.z, 0) / items.length;
  const radius_m = items.reduce((r, p) => Math.max(r, Math.hypot(p.x - x, p.z - z)), 0);
  return { x, z, radius_m, count: items.length };
}
