// Exercise the same mesh generator used by the editor, villages and ship.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
try {
  const { buildGirlRig, OPTIONS, defaultChoices } = await vite.ssrLoadModule('/src/character/girl.js');
  let count = 0;
  for (const hero of ['girl', 'boy']) {
    for (const { id } of OPTIONS.hairStyle.values) {
      const look = { ...defaultChoices(hero), hairStyle: id };
      const rig = buildGirlRig(look, { height: 1.3, outline: true });
      const { geometry, skeleton, clips } = rig;
      geometry.computeBoundingBox();
      assert.ok(Math.abs(geometry.boundingBox.min.y) < 1e-5);
      assert.ok(Math.abs(geometry.boundingBox.max.y - 1.3) < 1e-5);
      for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite), hero + id);
      const targets = geometry.morphAttributes.position;
      assert.deepEqual(targets.map(t => t.name), ['blink', 'joy']);
      for (const t of targets) {
        assert.equal(t.count, geometry.attributes.position.count);
        assert.ok(t.array.every(Number.isFinite));
        assert.ok(t.array.some((v, i) => v !== geometry.attributes.position.array[i]));
      }
      const face = rig.mesh.morphTargetInfluences;
      rig.updateFace(2.79, 'idle');
      assert.ok(face[0] > 0.99 && face[1] === 0);
      rig.updateFace(0.3, 'cheer');
      assert.ok(face[0] === 0 && face[1] > 0.9);
      rig.updateFace(1, 'idle');
      assert.ok(face[1] < 0.001);
      const { skinWeight, skinIndex } = geometry.attributes;
      for (let i = 0; i < skinWeight.array.length; i += 4) {
        let sum = 0;
        for (let j = i; j < i + 4; j++) {
          sum += skinWeight.array[j];
          assert.ok(skinIndex.array[j] < skeleton.bones.length);
        }
        assert.ok(Math.abs(1 - sum) < 1e-5);
      }
      const idle = clips.find(c => c.name === 'idle');
      assert.ok(idle && idle.validate());
      for (const track of idle.tracks) {
        const size = track.getValueSize();
        for (let k = 0; k < size; ++k) assert.ok(Math.abs(track.values[k] - track.values[track.values.length - size + k]) < 1e-5);
      }
      geometry.dispose();
      rig.hull.geometry.dispose();
      rig.hull.material.dispose();
      skeleton.dispose();
      count++;
    }
  }
  console.log(count, 'hero and hair combinations passed height, skinning, expressions, finite geometry and idle loop checks');
} finally {
  await vite.close();
}
