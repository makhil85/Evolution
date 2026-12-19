import assert from 'node:assert/strict';
import { Audio } from '../src/game/audio.js';
import { createServer } from 'vite';
const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { createCharacterController } = await vite.ssrLoadModule('/src/game/physics.js').finally(() => vite.close());
const target = { position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 } };
const player = createCharacterController({ target, solids: [
  { type: 'circle', x: 0, z: -2, radius: 1, yMin: 0, yMax: 4 },
] });
for (const hz of [30, 60, 120]) {
  const sound = new Audio();
  sound.ctx = { currentTime: 0 };
  let bumps = 0;
  sound.noise = () => {};
  sound.tone = () => bumps++;
  function walk(forward, scripted = false) {
    for (let i = 0; i < 2 * hz; i++) {
      sound.ctx.currentTime += 1 / hz;
      sound.contact(player.step(1 / hz, { forward, speedScale: Math.abs(forward) }).bumped, 1 / hz, scripted);
    }
  }
  walk(1);
  assert.equal(bumps, 1);
  walk(-0.3);
  walk(1);
  assert.equal(bumps, 2);
  walk(-0.3);
  walk(1, true);
  assert.equal(bumps, 2);
  sound.setEnabled(false);
  walk(-0.3);
  walk(1);
  assert.equal(bumps, 2);
  walk(-0.3);
}
console.log('Solid contact audio passed at 30, 60 and 120 Hz');
