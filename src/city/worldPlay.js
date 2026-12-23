// Play-mode extras shared by Chapters 1 and 2 (see PLAYMODES_PLAN.md):
//  - a soft glow under every uncollected pickup (Easy mode: easy to spot)
//  - the glowing key block shown at the home's door once the hunt is won
import * as THREE from 'three';
import * as huntModule from '../play/hunt.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * A gold ring on the ground plus a thin light pillar over each pickup, drawn
 * as two InstancedMeshes. Hidden until setOn(true).
 * @param {THREE.Object3D} root
 * @param {{id:number, x:number, z:number, locked?:boolean}[]} list
 */
export function buildPickupGlow(root, list) {
  const group = new THREE.Group();
  group.name = 'pickupGlow';
  group.visible = false;
  root.add(group);

  const ringGeo = new THREE.RingGeometry(0.55, 0.85, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffe066, transparent: true, opacity: 0.8, depthWrite: false, fog: false, side: THREE.DoubleSide,
  });
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, Math.max(1, list.length));
  const pillarGeo = new THREE.CylinderGeometry(0.1, 0.1, 2.6, 8, 1, true);
  pillarGeo.translate(0, 1.3, 0);
  const pillarMat = new THREE.MeshBasicMaterial({
    color: 0xfff0a0, transparent: true, opacity: 0.32, depthWrite: false, fog: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, Math.max(1, list.length));
  for (const im of [rings, pillars]) { im.frustumCulled = false; im.renderOrder = 3; group.add(im); }

  const pillarColor = new THREE.Color();
  for (let i = 0; i < list.length; i++) pillars.setColorAt(i, pillarColor);
  const gone = new Set();
  let unlocked = true;
  const m = new THREE.Matrix4();
  function write() {
    list.forEach((p, i) => {
      const hide = gone.has(p.id) || (p.locked && !unlocked);
      if (hide) { rings.setMatrixAt(i, ZERO); pillars.setMatrixAt(i, ZERO); return; }
      m.makeTranslation(p.x, 0.06, p.z);
      rings.setMatrixAt(i, m);
      pillars.setMatrixAt(i, m);
    });
    rings.instanceMatrix.needsUpdate = true;
    pillars.instanceMatrix.needsUpdate = true;
  }
  write();

  return {
    group,
    setOn(on) { group.visible = !!on; },
    isOn: () => group.visible,
    setCollected(id) { gone.add(Number(id)); write(); },
    /** Locked pickups (Chapter 1's rich iron) only glow once unlocked. */
    setUnlocked(v) { unlocked = !!v; write(); },
    update(t, playerPos, camPos) {
      if (!group.visible) return;
      ringMat.opacity = 0.6 + 0.25 * Math.sin(t * 3.2);
      pillarMat.opacity = 0.24 + 0.1 * Math.sin(t * 2.4);
      // Dim only pillars close to the camera-player segment, including its
      // endpoint at the player's feet. Instance colour scales additive light.
      const valid = playerPos && camPos;
      const dx = valid ? playerPos.x - camPos.x : 0;
      const dz = valid ? playerPos.z - camPos.z : 0;
      const length2 = dx * dx + dz * dz;
      let dirty = false;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        let brightness = 1;
        if (valid) {
          const u = length2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - camPos.x) * dx + (p.z - camPos.z) * dz) / length2)) : 1;
          const x = camPos.x + u * dx, z = camPos.z + u * dz;
          const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d2 < 1.21) {
            const edge = THREE.MathUtils.smoothstep(Math.sqrt(d2), 0.3, 1.1);
            brightness = Math.fround(0.08 + 0.92 * edge);
          }
        }
        if (pillars.instanceColor.getX(i) === brightness) continue;
        dirty = true;
        pillarColor.setRGB(brightness, brightness, brightness);
        pillars.setColorAt(i, pillarColor);
      }
      if (dirty) pillars.instanceColor.needsUpdate = true;
    },
  };
}

/** Lift a pickup label clear of the camera-to-head sightline when aligned. */
export function liftPickupLabel(state, playerPos, camPos) {
  const label = state.label;
  if (!label || state.kind !== 'pickup') return;
  const base = state.labelBaseY;
  let lift = 0;
  if (playerPos && camPos) {
    const dx = playerPos.x - camPos.x, dz = playerPos.z - camPos.z;
    const len2 = dx * dx + dz * dz;
    if (len2 > 1e-9) {
      const u = ((label.position.x - camPos.x) * dx + (label.position.z - camPos.z) * dz) / len2;
      if (u > 0 && u < 1.1) {
        const distance = Math.hypot(label.position.x - (camPos.x + u * dx), label.position.z - (camPos.z + u * dz));
        const weight = (1 - THREE.MathUtils.smoothstep(distance, 0.65, 1.35))
          * (1 - THREE.MathUtils.smoothstep(u, 1, 1.1));
        const headY = (playerPos.y ?? 0) + 1.65;
        const sightY = camPos.y + u * (headY - camPos.y);
        // The sprite is anchored at its bottom edge.
        lift = Math.max(0, sightY + 0.30 - base) * weight;
      }
    }
  }
  label.position.y = base + lift;
}
/** The key block on its little plinth, shown at `pos` when the hunt is won. */
export function buildKeyBlock(root) {
  let mesh = null;
  const make = () => {
    const f = Reflect.get(huntModule, 'createKeyBlockMesh');
    if (typeof f === 'function') return f();
    const g = new THREE.Group();   // fallback: a plain glowing box
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshBasicMaterial({ color: 0xffd43b })));
    g.children[0].position.y = 0.5;
    return g;
  };
  return {
    show(pos) {
      if (!mesh) { mesh = make(); root.add(mesh); }
      mesh.position.set(pos.x, pos.y ?? 0, pos.z);
      mesh.scale.setScalar(1.3);
      mesh.visible = true;
    },
    hide() { if (mesh) mesh.visible = false; },
    isShown: () => !!mesh && mesh.visible,
  };
}
