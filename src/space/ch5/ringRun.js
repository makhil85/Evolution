// The ring run (Chapter 5): she flies inside Saturn's rings, blasting blue
// ice (water) and orange rock (metal and stone) to reach the level's goal. A
// mini-scene on main.js's runScene contract; the rules are in ringRunLogic.js.
//
// Arrows or WASD steer (left/right, up/down), Space fires. Big rocks crack
// and glow with each hit until they break (2 / 3 / 5 hits by level).
import * as THREE from 'three';
import { prefersReducedMotion } from '../../play/ui.js';
import { createRings } from '../rings.js';
import { t as lvl } from '../level.js';
import { skipButton } from '../../play/grownUp.js';
import { readMs } from '../../play/readTime.js';
import { createRun, stepRun, result, botInput, goalMet, skipRun, BOX } from './ringRunLogic.js';

const R = 2400; // Saturn's radius in the scene (only the look matters)
const STEP = 1 / 60;

// A missed chunk must clear the camera before reaching its near plane.
// Keep incoming targets full size, including their entire collision window.
export const ringPassScale = zBehind => 1 - THREE.MathUtils.smoothstep(zBehind, 0, 6);

export function iceGeometry(seed, r, big) {
  const geo = new THREE.IcosahedronGeometry(1, big ? 2 : 1);
  const p = geo.attributes.position;
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const v = new THREE.Vector3();
  const bumps = new Map();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!bumps.has(key)) bumps.set(key, 0.72 + rnd() * 0.5);
    v.multiplyScalar(r * bumps.get(key));
    v.y *= big ? 0.85 : 0.75;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Shots and burst parts, pooled: two InstancedMeshes (one draw call each) and
// one shared material each, made once per run. A shot or a hit creates no
// material or geometry. That matters for the look: a new material compiles its
// shader on the GPU the first time it draws, and a program is freed when its
// last material is disposed, so every burst that died used to make the next hit
// compile the shader again (the flicker on a shot). The looks stay under the
// bloom threshold (RENDER.bloom.threshold, linear), so a shot can't bloom across
// the screen.
export const BOLT_GAIN = 1.4; // the bolt's cyan, lit for the eye and not for bloom (3 blooms the whole screen)
export const PART_COLOURS = Object.freeze({ ice: 0x4befff, rock: 0xff8a3d, crack: 0xffb060, bump: 0xb0a8a0, goal: 0xbff5a0 });
const BOLT_MAX = 8; // a shot lives 1.3 s and the gun fires every 0.22 s: six at most
const PART_MAX = 256; // burst parts alive at once (16 per big blast, 10 per small one)
const PART_LIFE = 0.9;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _c = new THREE.Color();

/**
 * @returns {{burst(x,y,z,n,hex), step(dt,speed), setBolts(list), alive(), dispose()}}
 */
export function createFx(scene, reduced = false) {
  const boltGeo = new THREE.CylinderGeometry(0.12, 0.12, 2.6, 6).rotateX(Math.PI / 2);
  const boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7ff3ff).multiplyScalar(BOLT_GAIN) });
  const bolts = new THREE.InstancedMesh(boltGeo, boltMat, BOLT_MAX);
  const partGeo = new THREE.IcosahedronGeometry(0.25, 0);
  const partMat = new THREE.MeshBasicMaterial({ color: 0xffffff }); // each part's colour is its instance colour
  const parts = new THREE.InstancedMesh(partGeo, partMat, PART_MAX);
  // Colour and matrix for every instance now, so the program has both from the start.
  for (let i = 0; i < PART_MAX; i++) parts.setColorAt(i, _c.setHex(0xffffff));
  for (const mesh of [bolts, parts]) { mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
  const root = new THREE.Group(); // its own group, so warm() compiles these two and nothing else
  root.add(bolts, parts);
  scene.add(root);
  const pts = Array.from({ length: PART_MAX }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));
  const hide = (mesh, i) => { _p.set(0, 0, 0); _s.setScalar(0); _m.compose(_p, _q, _s); mesh.setMatrixAt(i, _m); };
  for (let i = 0; i < BOLT_MAX; i++) hide(bolts, i);
  for (let i = 0; i < PART_MAX; i++) hide(parts, i);

  return {
    burst(x, y, z, n, hex) {
      if (reduced) return;
      _c.setHex(hex);
      let made = 0;
      for (let i = 0; i < PART_MAX && made < n; i++) {
        const p = pts[i];
        if (p.life > 0) continue;
        _v.randomDirection().multiplyScalar(6 + Math.random() * 10);
        Object.assign(p, { life: PART_LIFE, x, y, z, vx: _v.x, vy: _v.y, vz: _v.z });
        parts.setColorAt(i, _c);
        made++;
      }
      if (made) parts.instanceColor.needsUpdate = true;
    },
    step(dt, speed) {
      for (let i = 0; i < PART_MAX; i++) {
        const p = pts[i];
        if (p.life > 0) {
          p.life -= dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt + speed * dt;
          // Shrinks to nothing over its life (no alpha: an opaque material per look, so no transparent sort or new material).
          _p.set(p.x, p.y, p.z); _s.setScalar(Math.max(0, p.life / PART_LIFE) * ringPassScale(p.z - 1.2));
          _m.compose(_p, _q, _s); parts.setMatrixAt(i, _m);
        } else hide(parts, i);
      }
      parts.instanceMatrix.needsUpdate = true;
    },
    /** The live shots; a slot past the list is hidden. */
    setBolts(list) {
      for (let i = 0; i < BOLT_MAX; i++) {
        const b = list[i];
        if (!b) { hide(bolts, i); continue; }
        _p.set(b.x, b.y, b.z); _s.setScalar(1);
        _m.compose(_p, _q, _s); bolts.setMatrixAt(i, _m);
      }
      bolts.instanceMatrix.needsUpdate = true;
    },
    /** Compile the shots' and parts' shaders now (lights from the run's scene), not on the first shot. */
    warm(renderer, camera) { renderer?.compile(root, camera, scene); },
    /** Parts still flying (for tests). */
    alive: () => pts.reduce((n, p) => n + (p.life > 0 ? 1 : 0), 0),
    dispose() {
      scene.remove(root);
      bolts.dispose(); parts.dispose();
      [boltGeo, boltMat, partGeo, partMat].forEach((x) => x.dispose());
    },
  };
}

/**
 * A small HUD for the run: ice and rock against the goal, time, bumps, the
 * count-in and the tip. It uses the Chapter 4/5 HUD look (.sp-hud, .sp-panel,
 * .sp-btn from hud.css), so it reads like the flight instruments.
 * onSkip: the grown-up skip button (unlock mode only).
 */
function buildPanel(goal, onSkip) {
  const div = document.createElement('div');
  div.className = 'sp-hud rr-panel';
  div.style.zIndex = '30'; // under the HUD's own dialogue and toasts (z 40)
  div.innerHTML = `
    <div class="sp-panel rr-bar">
      <span class="rr-blue">◆ Ice <b class="tabular rr-ice">0</b> / ${goal.ice}</span>
      <span class="rr-orange">⬟ Rock <b class="tabular rr-rock">0</b> / ${goal.rock}</span>
      <span><b class="tabular rr-time">0</b>s</span>
      <span>Bumps <b class="tabular rr-bumps">0</b></span>
    </div>
    <div class="rr-jam" hidden role="status">${lvl('Cannon cooling', 'Wait a moment')}</div>
    <div class="rr-big" style="position:absolute;top:36%;left:0;right:0;text-align:center;font-size:calc(40px * var(--hud-scale));font-weight:900;color:var(--sp-text);text-shadow:0 3px 14px rgba(0,0,0,.7);opacity:0;transition:opacity .25s"></div>
    <div class="sp-panel rr-tip" style="position:absolute;bottom:14px;left:50%;transform:translateX(-50%);max-width:min(640px,92vw);text-align:center;font-size:calc(12.3px * var(--hud-scale));line-height:1.35"></div>`;
  document.body.classList.add('in-ring-run');
  const aim = document.createElement('div');
  aim.style.cssText = 'position:absolute;left:0;top:0;width:24px;height:24px;border:2px solid #85faff;border-radius:50%;box-shadow:0 0 0 2px #091427,inset 0 0 0 1px #091427;pointer-events:none;display:grid;place-items:center';
  aim.innerHTML = '<i style="width:4px;height:4px;background:#fff;border-radius:50%;box-shadow:0 0 0 1px #071124"></i>';
  div.appendChild(aim);
  document.body.appendChild(div);
  const q = (c) => div.querySelector(c);
  const ice = q('.rr-ice'), rock = q('.rr-rock'), time = q('.rr-time'), bumps = q('.rr-bumps');
  const jam = q('.rr-jam');
  const count = (node, value) => {
    if (node.textContent !== String(value)) node.textContent = value;
  };
  const skip = skipButton(onSkip, 'sp-btn sp-btn--ghost');
  if (skip) {
    skip.style.cssText = 'position:absolute;left:14px;top:6px;padding:8px 14px;font-size:calc(11px * var(--hud-scale))';
    div.appendChild(skip);
  }
  return {
    aim(x, y, jam) {
      aim.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)';
      aim.style.borderColor = jam ? '#ffb559' : '#85faff';
    },
    set(run) {
      count(ice, run.got.ice);
      count(rock, run.got.rock);
      count(time, Math.max(0, Math.ceil(run.level.time - run.t)));
      count(bumps, run.bumps);
      ice.parentElement.classList.toggle('rr-met', run.got.ice >= goal.ice);
      rock.parentElement.classList.toggle('rr-met', run.got.rock >= goal.rock);
      jam.hidden = run.ship.stun <= 0;
    },
    big(text, color = '') { const b = q('.rr-big'); b.textContent = text || ''; b.style.color = color || 'var(--sp-text)'; b.style.opacity = text ? 1 : 0; },
    tip(text) { const e = q('.rr-tip'); e.textContent = text || ''; e.style.display = text ? '' : 'none'; },
    /** "+12 💧" floating up from a point on screen. */
    pop(x, y, text, color = 'var(--sp-cool-glass)') {
      const s = document.createElement('div');
      s.textContent = text;
      s.style.cssText = `position:absolute;white-space:nowrap;left:clamp(80px, ${x}px, 100% - 80px);top:max(104px, ${y - 24}px);background:#071124dc;padding:3px 8px;border-radius:9px;transform:translate(-50%,-50%);color:${color};font-size:calc(14px * var(--hud-scale));font-weight:900;text-shadow:0 2px 8px rgba(0,0,0,.7);transition:transform 1s ease-out,opacity 1s ease-out`;
      div.appendChild(s);
      requestAnimationFrame(() => { s.style.transform = 'translate(-50%,-160%)'; s.style.opacity = 0; });
      setTimeout(() => { s.remove(); }, 1100);
    },
    hideSkip() { if (skip) skip.hidden = true; },
    remove() { document.body.classList.remove('in-ring-run'); div.remove(); },
  };
}

// Prepare the backdrop while the player reads the choices. Flight retains
// ownership of both maps and the ship stays in flight until a level is picked.
export function prepareRings(game) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070e24);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2e5);

  const sunDir = new THREE.Vector3(0.72, 0.55, 0.55).normalize();
  scene.add(new THREE.AmbientLight(0x8090b0, 0.55));
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.4);
  sun.position.copy(sunDir);
  scene.add(sun);

  // Saturn off to the left, its rings a bright floor running to the horizon.
  const { planet, rings: strip } = game.bodies.saturnMaps;
  // The close-up shader reads raw strip values. Share the decoded image but
  // keep flight's sRGB settings untouched.
  const ringTex = strip.clone();
  ringTex.colorSpace = THREE.NoColorSpace;
  const satMat = new THREE.MeshStandardMaterial({ map: planet, roughness: 1 });
  const saturn = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 40), satMat);
  saturn.scale.y = 0.9;
  const center = new THREE.Vector3(-1.18 * R, -0.16 * R, -1.86 * R);
  saturn.position.copy(center);
  scene.add(saturn);
  // Capped under the bloom threshold (1.25): see rings.js uPeak.
  const rings = createRings({ map: ringTex, planetRadius: R, peak: 1.1 });
  rings.mesh.rotation.x = -Math.PI / 2;
  rings.mesh.scale.setScalar(R);
  rings.mesh.position.copy(center);
  rings.material.uniforms.uCenter.value.copy(center);
  rings.material.uniforms.uSunDir.value.copy(sunDir);
  rings.material.uniforms.uNormal.value.set(0, 1, 0);
  rings.material.uniforms.uGain.value = 0.55; // seen up close: dimmer, so the ice stands out
  scene.add(rings.mesh);

  // Stars.
  let stars;
  {
    const n = 3400; const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(9e4);
      pos.set([v.x, Math.abs(v.y) * 0.9 + 2000, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.5, sizeAttenuation: false }));
    scene.add(stars);
  }

  const iceMatSmall = new THREE.MeshStandardMaterial({ color: 0x39eaff, roughness: 0.55, metalness: 0, flatShading: true, emissive: 0x0087ce, emissiveIntensity: 0.7 });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xff7533, emissive: 0x6d2305, roughness: 0.95, flatShading: true });
  // Big rocks: one material per crack count, glowing hotter with each hit.
  const bigMats = Array.from({ length: 6 }, (_, k) => new THREE.MeshStandardMaterial({ color: 0xed5d1f, roughness: 0.95, flatShading: true, emissive: 0xff7a2a, emissiveIntensity: 0.08 + k * 0.28 }));
  const edge = new THREE.MeshBasicMaterial({ color: 0x071124, side: THREE.BackSide });
  // The first wave uses flat shading and an outline. Submit these variants
  // too, without generating any rocks or advancing the countdown.
  const sample = new THREE.Mesh(new THREE.BufferGeometry(), [iceMatSmall, edge]);
  game.renderer.compile(sample, camera, scene);
  sample.geometry.dispose();
  game.renderer.compile(scene, camera);
  game.renderer.compile(game.shipView.group, camera, scene);
  return { scene, camera, saturn, rings, stars, ringTex, iceMatSmall, edge, rockMat, bigMats };
}

export function buildRingRun(game, { level = 'easy', seed = 7 } = {}, stage = prepareRings(game)) {
  const { shipView } = game;
  const { scene, camera, saturn, rings, stars, ringTex, iceMatSmall, edge, rockMat, bigMats } = stage;
  // No ring dust (lead, 2026-10-06): thousands of tiny points streaming past
  // hid the ice she has to shoot. Only the ice and rock move.

  // Her ship joins this scene for the run (put back when it ends).
  const shipParent = shipView.group.parent;
  const shipWas = { pos: shipView.group.position.clone(), quat: shipView.group.quaternion.clone(), scale: shipView.group.scale.clone() };
  const shipNode = new THREE.Group();
  scene.add(shipNode);
  shipNode.add(shipView.group);
  shipView.group.position.set(0, 0, 0);
  shipView.group.quaternion.identity();
  shipView.group.scale.setScalar(0.32); // the logic's hit radius fits a ship this size

  const meshes = new Map();
  const reduced = prefersReducedMotion();
  const fx = createFx(scene, reduced);

  const run = createRun(level, seed);
  const panel = buildPanel(run.level.goal, () => skipRun(run));
  // Touch players drag the ship itself. Easy and Medium fire continuously.
  const assisted = level !== 'hard';
  const touchStyle = document.createElement('style');
  touchStyle.textContent = 'body.in-ring-run:has(.sp-hud.is-touch) .sp-touch__dpad{display:none!important}' +
    (assisted ? 'body.in-ring-run:has(.sp-hud.is-touch) .sp-touch__actions{display:none!important}' : '');
  document.head.appendChild(touchStyle);
  let touchTarget = null;
  const debug = { run, auto: false, events: [] };

  let phase = 'count'; // count -> play -> done
  let clock = 0;
  let acc = 0;
  let finish;
  const done = new Promise((r) => { finish = r; });
  const tmp = new THREE.Vector3();

  function screenOf(x, y, z) {
    tmp.set(x, y, z).project(camera);
    return [(tmp.x * 0.5 + 0.5) * innerWidth, (-tmp.y * 0.5 + 0.5) * innerHeight];
  }

  function onEvents(ev) {
    for (const e of ev) {
      debug.events.push(e.type);
      game.bus?.emit('ring-sound', e);
      if (e.type === 'blast') {
        const rock = e.kind === 'rock';
        fx.burst(e.x, e.y, e.z, e.big ? 16 : 10, rock ? PART_COLOURS.rock : PART_COLOURS.ice);
        const [sx, sy] = screenOf(e.x, e.y, e.z);
        panel.pop(sx, sy, rock ? `+${e.rock} 🪨` : '+1 🧊', rock ? '#ffbb78' : '#9fe8ff');
      } else if (e.type === 'crack') {
        fx.burst(e.x, e.y, e.z, 5, PART_COLOURS.crack);
        const [sx, sy] = screenOf(e.x, e.y, e.z);
        panel.pop(sx, sy, lvl(`Crack! ${e.left} more`, `${e.left} more!`), '#ffd27a');
      } else if (e.type === 'bump') {
        fx.burst(e.x, e.y, e.z, 8, e.big ? PART_COLOURS.bump : PART_COLOURS.ice);
        // The gun jams for a moment after a bump (level.stun): say why she can't fire.
        const [sx, sy] = screenOf(e.x, e.y, e.z);
        panel.pop(sx, sy, lvl('Bump!', 'Bump!'), 'var(--sp-bad)');
      }
    }
  }

  let bank = 0, pitch = 0;
  function sync(dt) {
    const s = run.ship;
    // Hold the horizon level and recoil on the ship alone. Smooth the
    // bank so hitting a travel limit never snaps the wings upright.
    const blend = 1 - Math.exp(-12 * dt);
    bank += (-s.vx * 0.019 - bank) * blend;
    pitch += (s.vy * 0.01 - pitch) * blend;
    shipNode.position.set(s.x, s.y, s.z);
    if (!reduced) shipNode.rotation.set(pitch, 0, bank);
    shipView.setThrottle(0.7);
    shipView.setTurn(s.vx / 22);
    shipView.update(dt);
    // Ice.
    const live = new Set();
    for (const c of run.ice) {
      live.add(c.id);
      let m = meshes.get(c.id);
      if (!m) {
        m = new THREE.Mesh(iceGeometry(c.shape + 1, c.r, c.big), c.big ? bigMats[0] : c.rock ? rockMat : iceMatSmall);
        const outline = new THREE.Mesh(m.geometry, edge);
        outline.scale.setScalar(1.13);
        m.add(outline);
        scene.add(m);
        meshes.set(c.id, m);
      }
      if (c.big) m.material = bigMats[Math.min(bigMats.length - 1, c.cracked || 0)];
      m.position.set(c.x, c.y, c.z);
      const scale = ringPassScale(c.z - s.z);
      m.visible = scale > 0;
      m.scale.setScalar(scale);
      if (!reduced) m.rotation.set(c.spin, c.spin * 0.7, 0);
    }
    for (const [id, m] of meshes) if (!live.has(id)) { scene.remove(m); m.geometry.dispose(); meshes.delete(id); }
    // Shots and burst parts (pooled, see createFx).
    fx.setBolts(run.bolts);
    fx.step(dt, run.level.speed);
    // Parallel tracking keeps Saturn in view while steering in either axis.
    const tracking = camera.aspect < 1 ? 1 - 0.25 * camera.aspect : 0.75;
    camera.position.set(s.x * tracking, s.y * 0.75 + 3.6, 14);
    camera.lookAt(camera.position.x, camera.position.y - 3.1, -30);
    camera.updateMatrixWorld();
    const [ax, ay] = screenOf(s.x, s.y, -65);
    panel.aim(ax, ay, s.stun > 0);
    // (No full-screen red flash on a hit: flashing the whole background read
    // as the screen flickering. The bump counter on the panel says it.)
    panel.set(run);
  }

  function tick(dt, input, mouse, modalOpen) {
    if (modalOpen) return;
    dt = Math.min(dt, 0.1);
    clock += dt;
    if (phase === 'count') {
      const n = 3 - Math.floor(clock);
      panel.big(n > 0 ? String(n) : lvl('Go!', 'Go!'));
      if (clock > 3.4) { phase = 'play'; panel.big(''); }
      sync(dt);
      return;
    }
    if (phase === 'play') {
      const isTouch = !!game.hud.root?.classList.contains('is-touch');
      if (isTouch && mouse?.touch && mouse.dragging) {
        if (!touchTarget) touchTarget = { x: run.ship.x, y: run.ship.y };
        const height = game.renderer.domElement.clientHeight || window.innerHeight || 700;
        // The same screen movement travels the same visible distance in both orientations.
        const scale = 2 * BOX.h / Math.max(height * 0.6, 120);
        touchTarget.x = THREE.MathUtils.clamp(touchTarget.x + mouse.dx * scale, -BOX.w, BOX.w);
        touchTarget.y = THREE.MathUtils.clamp(touchTarget.y - mouse.dy * scale, -BOX.h, BOX.h);
      } else {
        touchTarget = null;
      }
      acc += dt;
      while (acc >= STEP && !run.over) {
        acc -= STEP;
        const inp = debug.auto ? botInput(run) : {
          turn: touchTarget ? THREE.MathUtils.clamp((touchTarget.x - run.ship.x) * 1.3, -1, 1) : input.turn,
          thrust: touchTarget ? THREE.MathUtils.clamp((touchTarget.y - run.ship.y) * 1.3, -1, 1) : input.thrust,
          fire: input.steady || (isTouch && assisted),
        };
        onEvents(stepRun(run, STEP, inp));
      }
      if (run.over) {
        phase = 'done'; clock = 0;
        panel.hideSkip(); // the run is over: no more skipping
        // Goal met ends the run early: a clear moment with a burst of sparkles.
        if (goalMet(run)) { panel.big(lvl('Goal reached!', 'You did it!'), 'var(--sp-good)'); fx.burst(run.ship.x, run.ship.y, run.ship.z - 6, 24, PART_COLOURS.goal); }
        else panel.big(lvl('Time up!', 'Time up!'), 'var(--sp-amber)');
      }
    } else if (phase === 'done' && clock > (goalMet(run) ? 2.4 : 1.6)) {
      phase = 'gone';
      finish(result(run));
    }
    sync(dt);
  }

  let tipTimer = null;
  return {
    ringRun: true,
    scene,
    camera,
    debug,
    start() {
      const L = run.level;
      const tip = lvl(`Arrows or WASD to steer · hold Space to fire · big rocks take ${L.bigHits} hits`,
        `Arrows or WASD steer · hold Space to shoot. Get ${L.goal.ice} ice and ${L.goal.rock} rock!`);
      // Stays up for its reading time (lead 2026-10-09), not a fixed 4 s.
      const visibleTip = document.querySelector('.sp-hud.is-touch')
        ? assisted ? lvl('Drag the ship to steer · the cannon fires automatically', 'Drag to steer. Your cannon fires!')
          : lvl('Drag the ship to steer · hold FIRE to shoot', 'Drag to steer. Hold FIRE!')
        : tip;
      panel.tip(visibleTip);
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => panel.tip(''), readMs(visibleTip));
      // Compile the shot and burst shaders now, so the first shot or hit doesn't
      // stall a frame on the GPU's shader compile.
      fx.warm(game.renderer, camera);
      return done;
    },
    tick,
    dispose() {
      clearTimeout(tipTimer);
      panel.remove();
      touchStyle.remove();
      shipParent?.add(shipView.group);
      shipView.group.position.copy(shipWas.pos);
      shipView.group.quaternion.copy(shipWas.quat);
      shipView.group.scale.copy(shipWas.scale);
      shipView.setThrottle(0);
      shipView.setTurn(0);
      for (const m of meshes.values()) m.geometry.dispose();
      fx.dispose();
      saturn.geometry.dispose();
      saturn.material.dispose();
      ringTex.dispose();
      stars.geometry.dispose();
      stars.material.dispose();
      [edge, iceMatSmall, rockMat, ...bigMats].forEach((x) => x.dispose());
      rings.dispose?.();
    },
  };
}

