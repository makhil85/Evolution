// Run with node scripts/test-saturn-view.mjs. This checks projection, not GPU timing.
// Medium seed 7, 19.1 seconds in, a missed chunk crossed the chase camera.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRun, stepRun } from '../src/space/ch5/ringRunLogic.js';
import { iceGeometry, ringPassScale } from '../src/space/ch5/ringRun.js';

const run = createRun('medium', 7);
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 2e5);
const ray = new THREE.Raycaster();
const sample = new THREE.Vector2();
const cols = 32, rows = 18;

// Sample pixel centres. Only front faces inside the camera's depth range count.
function coverage(mesh, scale) {
  if (scale === 0) return 0;
  mesh.scale.setScalar(scale);
  mesh.updateMatrixWorld();
  let hits = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      sample.set((x + 0.5) * 2 / cols - 1, (y + 0.5) * 2 / rows - 1);
      ray.setFromCamera(sample, camera);
      if (ray.intersectObject(mesh).some(hit => Math.abs(hit.point.project(camera).z) <= 1)) hits++;
    }
  }
  return hits / (cols * rows);
}

let mesh;
const before = [], after = [];
for (let frame = 1; frame <= 1155; frame++) {
  stepRun(run, 1 / 60, { turn: Math.sin(2 * run.t), thrust: 0, fire: true });
  if (frame < 1133) continue;
  const chunk = run.ice.find(c => c.id === 28);
  assert.ok(chunk, 'reproduction requires the original near miss');
  mesh ??= new THREE.Mesh(iceGeometry(chunk.shape + 1, chunk.r, chunk.big));
  mesh.position.set(chunk.x, chunk.y, chunk.z);
  mesh.rotation.set(chunk.spin, chunk.spin * 0.7, 0);

  // Hold the original camera path constant to isolate the visual scale change.
  const s = run.ship;
  camera.position.set(s.x * 0.7, s.y * 0.7 + 3.6, 12.5 + s.z * 0.8);
  camera.up.set(-s.vx * 0.004, 1, 0).normalize();
  camera.lookAt(s.x * 0.85, s.y * 0.8 + 0.6, -30);
  camera.updateMatrixWorld();

  const behind = chunk.z - s.z;
  const scale = ringPassScale(behind);
  if (behind <= 0) assert.equal(scale, 1, 'incoming objects must stay full size');
  else if (behind >= 6) assert.equal(scale, 0, 'clear the view before the lens');
  else assert.ok(scale > 0 && scale < 1, 'gradually recede after passing');
  before.push(coverage(mesh, 1));
  after.push(coverage(mesh, scale));
}

const maxChange = values => Math.max(...values.slice(1).map((v, i) => Math.abs(v - values[i])));
assert.ok(Math.max(...before) > 0.75 && maxChange(before) > 0.55, 'control must reproduce the old flash');
assert.ok(Math.max(...after) < 0.1, 'missed rock obscured the view');
assert.ok(maxChange(after) < 0.04, 'missed rock popped between frames');
mesh.geometry.dispose();
mesh.material.dispose();
for (const [name, values] of Object.entries({ before, after })) {
  console.log(name, 'peak coverage', Math.round(100 * Math.max(...values)) + '%',
    'largest change', Math.round(100 * maxChange(values)) + ' percentage points');
}
