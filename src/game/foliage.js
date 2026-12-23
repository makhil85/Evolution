// Stable, per-leaf variation without changing placement RNG or trunk matrices.
import * as THREE from 'three';

// Linear multipliers over the existing green base colours.
const palette = [
  new THREE.Color(0.56, 0.84, 1.23),
  new THREE.Color(0.90, 1.18, 0.80),
  new THREE.Color(1.85, 1.35, 0.60),
  new THREE.Color(1.23, 1.08, 0.80),
  new THREE.Color(1, 1, 1),
];
const hash = (x, z, salt) => {
  const n = Math.sin(x * 127.1 + z * 311.7 + salt * 41.7) * 43758.5453;
  return n - Math.floor(n);
};

export function varyFoliage(meshes, placements) {
  const matrix = new THREE.Matrix4(), pos = new THREE.Vector3(), scale = new THREE.Vector3(), quat = new THREE.Quaternion();
  for (const mesh of meshes) {
    if (!/leaf|grass/i.test(mesh.material?.name || '')) continue;
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      mesh.setColorAt(i, palette[Math.floor(hash(p.x, p.z, 1) * palette.length)]);
      mesh.getMatrixAt(i, matrix);
      matrix.decompose(pos, quat, scale);
      scale.x *= 0.95 + hash(p.x, p.z, 2) * 0.10;
      scale.y *= 0.89 + hash(p.x, p.z, 3) * 0.22;
      scale.z *= 0.95 + hash(p.x, p.z, 4) * 0.10;
      matrix.compose(pos, quat, scale);
      mesh.setMatrixAt(i, matrix);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
  }
}

// Reuse existing instanced batches; place a few companions on the same free
// tile without consuming the seeded generator or touching occupied tiles.
export function clusterPlants(buckets, isFree, mapW, mapH, tile) {
  let added = 0;
  for (const key of ['flower', 'bush', 'flowerBush']) {
    const list = buckets[key]?.list;
    if (!list) continue;
    const count = list.length;
    for (let i = 0; i < count && added < 18; i++) {
      const p = list[i];
      const tx = Math.floor(p.x / tile + mapW / 2), ty = Math.floor(p.z / tile + mapH / 2);
      if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) continue;
      if (!isFree(tx, ty) || hash(p.x, p.z, 5) > 0.12) continue;
      const cx = (tx + 0.5 - mapW / 2) * tile, cz = (ty + 0.5 - mapH / 2) * tile;
      const x = Math.max(cx - tile * 0.42, Math.min(cx + tile * 0.42, p.x + 0.25));
      const z = Math.max(cz - tile * 0.42, Math.min(cz + tile * 0.42, p.z - 0.22));
      list.push({ x, z, rotY: p.rotY + 1.1, scale: p.scale * 0.75 });
      added++;
    }
  }
}
