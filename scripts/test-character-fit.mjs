// Exercise the same mesh generator used by the editor, villages and ship.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
try {
  const { buildGirlRig, OPTIONS, defaultChoices } = await vite.ssrLoadModule('/src/character/girl.js');
  let count = 0;
  for (const hero of ['girl', 'boy']) {
    for (const { id: faceShape } of OPTIONS.faceShape.values) for (const { id } of OPTIONS.hairStyle.values) {
      const look = { ...defaultChoices(hero), faceShape, hairStyle: id };
      const rig = buildGirlRig(look, { height: 1.3, outline: true });
      const { geometry, skeleton, clips } = rig;
      geometry.computeBoundingBox();
      assert.ok(Math.abs(geometry.boundingBox.min.y) < 1e-5);
      assert.ok(Math.abs(geometry.boundingBox.max.y - 1.3) < 1e-5);
      for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite), hero + id);
      const targets = geometry.morphAttributes.position;
      assert.deepEqual(targets.map(t => t.name), ['blink', 'joy', 'inspect']);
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
      rig.updateFace(1, 'inspect');
      assert.ok(face[2] > 0.99 && face[1] < 0.001);
      rig.updateFace(1, 'idle');
      assert.ok(face[1] < 0.001 && face[2] < 0.001);
      const base = geometry.attributes.position;
      const curious = targets[2];
      const ranges = geometry.userData.faceRanges;
      const changed = (part, predicate = () => true) => ranges.filter(r => r[0] === part).some(([, a, b]) => {
        for (let i = a; i < b; i++) if (predicate(base.getX(i)) && Math.abs(curious.getY(i) - base.getY(i)) > 1e-6) return true;
        return false;
      });
      assert.ok(changed('eye') && changed('mouth') && changed('brow', x => x > 0));
      assert.ok(!changed('brow', x => x < 0));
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
      for (const name of ['walk', 'run', 'wave']) {
        const clip = clips.find(c => c.name === name);
        assert.ok(clip && clip.validate(), name);
        for (const track of clip.tracks) {
          assert.ok(track.values.every(Number.isFinite), name);
          const size = track.getValueSize();
          for (let k = 0; k < size; k++) {
            assert.ok(Math.abs(track.values[k] - track.values[track.values.length - size + k]) < 1e-5, name);
          }
        }
        const sampled = rig.sampled.find(c => c.id === name);
        const wrists = sampled.tracks.filter(t => t.path === 'rotation' && (t.bone === 'handL' || t.bone === 'handR'));
        assert.equal(wrists.length, name === 'wave' ? 1 : 2);
        assert.ok(wrists.every(t => t.values.some((v, i) => Math.abs(v - t.values[i % 4]) > 1e-4)), name);
      }
      geometry.dispose();
      rig.hull.geometry.dispose();
      rig.hull.material.dispose();
      skeleton.dispose();
      count++;
    }
  }
  const originalMatchMedia = globalThis.matchMedia;
  try {
    globalThis.matchMedia = () => ({ matches: true });
    const still = buildGirlRig(defaultChoices('girl'), { height: 1.3, outline: true });
    still.updateFace(1, 'inspect');
    assert.deepEqual(still.mesh.morphTargetInfluences, [0, 0, 0]);
    still.geometry.dispose();
    still.hull.geometry.dispose();
    still.hull.material.dispose();
    still.skeleton.dispose();
  } finally {
    if (originalMatchMedia === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = originalMatchMedia;
  }
  console.log(count, 'hero and hair combinations passed height, skinning, expressions, finite geometry and idle loop checks');
} finally {
  await vite.close();
}
