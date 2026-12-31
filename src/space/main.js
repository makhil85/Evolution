import { audio } from '../game/audio.js';
import { gameStorage } from '../gameStorage.js';
// Chapter 4 - Voyage to Europa. The loop that joins the parts.
//
//   physics.js   heliocentric float64 ship + bodies on rails (the truth)
//   planets.js / sky.js / belt.js / dust.js   what she sees
//   ship.js      her ship and her
//   hud/         every instrument, card and modal
//   missions.js  the story: acts, beats, questions, gates
//
// Each frame: sample input -> fixed-step physics (warp = more steps, never
// bigger ones) -> move the FLOATING ORIGIN to the ship -> hand every visual
// module heliocentric positions plus that origin -> camera -> render.
//
// The simulation stops while any modal is open (question, map, pause). A
// 9-year-old reading a question must never come back to a crashed ship.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';

import { BODIES, SHIP, SOLAR, RENDER, WARP_LEVELS, WARP_SAFE_RADII, PHYSICS_DT, EVENTS, FLIGHT_MODE_KEY, flightModesFor } from './contracts.js';
import { allStates, bodyState } from './orbits.js';
import {
  createShipState, stepWorld, createRewind, gravityInfo, orbitElements, solarPower, realAU,
} from './physics.js';
import { predict, coastRel } from './predictor.js';
import { createBodies } from './planets.js';
import { createSky } from './sky.js';
import { createBelt } from './belt.js';
import { createBeltFx } from './beltFx.js';
import { createDust } from './dust.js';
import { createShip } from './ship.js';
import { createHud } from './hud/hud.js';
import { createControls } from './controls.js';
import { createTouchPad } from './hud/touch.js';
import { createFlightCamera } from './camera.js';
import { createTrajectoryView } from './trajectoryView.js';
import { createMissions } from './missions.js';
import { createCatchZone } from './catchZone.js';
import { planTransfer, planTransferSteps, planIsGood } from './transferPlanner.js';
import { guardContext } from '../game/contextGuard.js';
import { createFrameMonitor } from '../game/frameMonitor.js';
import { createAutopilot } from './autopilot.js';
import { createRetry } from './retry.js';
import { createAimToggle } from './aimToggle.js';
import { createFreezeButton } from './freeze.js';
import { createAimDial } from './hud/aimDial.js';
import { playIntro } from './cinematics.js';
import { addJumpPanel } from '../play/grownUp.js';
import { install as installReadGate, noteInput } from '../play/readGate.js';
import { IS_CH5, IS_CH6, IS_CH7, OUTER } from './chapter.js';
import { CH5_START, CH5_UPGRADES } from './ch5/start.js';
import { CH6_START } from './ch6/start.js';
import { CH7_START } from './ch7/start.js';
import { setMoonPulls } from './gravity.js';
import { FLIGHT_LENGTH } from './ch6/starship.js';
import { playCh5Opening } from './ch5/opening.js';
import { t, IS_LEVEL1, LEVEL } from './level.js';

// --- bus -----------------------------------------------------------------------

function createBus() {
  const handlers = new Map();
  return {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(fn);
      return () => handlers.get(name)?.delete(fn);
    },
    off(name, fn) { handlers.get(name)?.delete(fn); },
    emit(name, payload) {
      const set = handlers.get(name);
      if (set) for (const fn of [...set]) fn(payload);
    },
  };
}

// --- renderer ------------------------------------------------------------------

const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({
  antialias: false, // MSAA lives on the composer's target instead
  logarithmicDepthBuffer: RENDER.logarithmicDepthBuffer,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = RENDER.exposure;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(RENDER.fov, 1, RENDER.near, RENDER.far);

const fastGraphics = !IS_CH5 && !IS_CH6 && !IS_CH7 && new URLSearchParams(window.location.search).get('graphics') === 'fast';
const composerTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: fastGraphics ? 0 : 4 });
const composer = new EffectComposer(renderer, composerTarget);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), RENDER.bloom.strength, RENDER.bloom.radius, RENDER.bloom.threshold);
composer.addPass(bloom);
composer.addPass(new OutputPass());
if (fastGraphics) composer.addPass(new FXAAPass());

let heldFlightFrame = false;
function fit() {
  heldFlightFrame = false;
  const w = stage.clientWidth || window.innerWidth;
  const h = stage.clientHeight || window.innerHeight;
  if (w <= 0 || h <= 0) return;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (activeScene?.camera) {
    activeScene.camera.aspect = w / h;
    activeScene.camera.updateProjectionMatrix();
  }
}
/** A mini-scene that has taken over the screen (cabin, Moon walk, Europa). */
let activeScene = null;
new ResizeObserver(fit).observe(stage);
fit();

// --- world --------------------------------------------------------------------

const bus = createBus();
bus.on('graded', ok => ok ? audio.correct() : audio.wrong());
bus.on('game-sound', kind => audio.action(kind));
bus.on('ring-sound', event => audio.ring(event));
const bodies = createBodies({ scene, renderer, camera });
const sky = createSky({ scene, renderer });
const belt = createBelt({ scene, renderer });
// Chapter 5 starts out past Jupiter and never goes back: the asteroid belt
// (a bright band across the sky out there) only got in the way (lead, 2026-10-06).
if (IS_CH5 || IS_CH7) belt.group.visible = false;
// Chapter 5: the Kuiper belt past Neptune (points; it rides the floating origin too).
// No Kuiper-belt ring in flight (lead 2026-10-07): at the edge it sat on the
// horizon the whole time, burning and coasting, and only distracted. The
// edge cutscene (ch5/edge.js) still shows the Kuiper belt and Oort cloud.
// Chapter 6's slingshots: the Sun and one planet only (lead, 2026-10-05).
if (IS_CH6 || IS_CH7) setMoonPulls(false);
const dust = createDust({ scene });
const trajectory = createTrajectoryView({ scene });
// The PLANNED path (Easy/Medium, transfer steps): where the coming burn will
// take her, a fainter gold line from the burn point on. It holds still while
// she waits and while she burns, and her live cyan line swings onto it as
// the burn goes in (lead, 2026-10-04: "when fired, it's difficult to track
// the orbits").
const plannedView = createTrajectoryView({ scene, color: 0xffd27a, size: 4, opacity: 0.6 });
plannedView.setVisible(false);

const shipView = createShip();
shipView.group.scale.setScalar(SHIP.flightScale);
scene.add(shipView.group);

// No extra lights here: planets.js puts a PointLight at the Sun (decay 0) plus
// the SPACE_LIGHT ambient, and that pair lights EVERYTHING - bodies, ship,
// rocks. A second "sun" doubled the light on the ship and blew it out to white.

// A flat orange arrow on the orbital plane at the ship, shown only when the
// camera is pulled far out (top view, whole-planet zoom).
const shipBeacon = (() => {
  const shape = new THREE.Shape();
  shape.moveTo(0, -1); shape.lineTo(0.62, 0.7); shape.lineTo(0, 0.35); shape.lineTo(-0.62, 0.7); shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2); // lie on the plane, tip toward -Z like the ship's nose
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff7847).multiplyScalar(1.6), side: THREE.DoubleSide, depthTest: false, transparent: true });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 20;
  m.visible = false;
  return m;
})();
scene.add(shipBeacon);

const hud = createHud({ mount: document.getElementById('hud-root'), bus });
const controls = createControls({ bus, element: renderer.domElement });
// On-screen buttons on touch screens with no mouse (hud/touch.js): they press the same keys.
const touch = createTouchPad(hud.root, { controls, bus, swipe: true });
// The camera view button in the left column (instruments.js): the same as C (cycleView).
hud.instruments.cameraButton.addEventListener('click', () => {
  hud.instruments.cameraButton.blur();
  cycleView();
});
// No M key on a touch screen: the small map says how to get the big one.
if (touch.enabled || touch.hybrid) {
  const hint = document.createElement('div');
  hint.className = 'sp-minimap__hint';
  hint.textContent = t('Tap for the big map', 'Tap the small map to see it big.');
  hud.minimap.el.appendChild(hint);
}
const flightCam = createFlightCamera({ camera, baseFov: RENDER.fov });

// --- the ship's starting orbit -------------------------------------------------

/** A circular orbit around `bodyId` at `radius`, going the same way as its moons. */
function circularOrbitState(bodyId, radius, phaseAngle, t = 0) {
  const b = BODIES[bodyId];
  const s = bodyState(bodyId, t);
  const v = Math.sqrt(b.gm / radius);
  const c = Math.cos(phaseAngle);
  const sn = Math.sin(phaseAngle);
  return {
    x: s.x + radius * c,
    z: s.z + radius * sn,
    vx: s.vx - v * sn,
    vz: s.vz + v * c,
    // Heading prograde: along the velocity relative to the body.
    angle: Math.atan2(c, -sn),
    t,
  };
}

// She starts on the DAY side, just past the terminator, so the opening shot is
// the lit Earth under her with the night side's city lights rolling up ahead.
// (Earth sits at +X of the Sun at t=0, so the day side faces angle PI.)
// Chapter 5 starts where Chapter 4 ended: in orbit round Jupiter.
const ship = createShipState(IS_CH7
  ? circularOrbitState(CH7_START.body, CH7_START.radius, CH7_START.phase)
  : IS_CH6
  ? circularOrbitState(CH6_START.body, CH6_START.radius, CH6_START.phase)
  : IS_CH5
  ? circularOrbitState(CH5_START.body, CH5_START.radius, CH5_START.phase)
  : circularOrbitState('earth', BODIES.earth.radius * 1.6, Math.PI + 0.9));
const rewind = createRewind(30);

// --- game state shared with missions.js ------------------------------------------

/**
 * The launcher's question Level (1 or 4) also picks the flying-mode table:
 * Level 1's modes are each one notch gentler (contracts FLIGHT_MODES_L1).
 */
const MODES = flightModesFor(LEVEL);

const game = {
  bus, hud, ship, shipView, controls, flightCam, belt, bodies, scene,
  /** Heliocentric {x, z} every few sim-seconds: the ending draws this route. */
  route: [],
  /** A cinematic overriding the camera this frame (cinematics.js), or null.
   *  `calm: true` turns off the speed dust and warp streaks while it plays. */
  cinematic: null,
  /** Aboard the starship (lead 2026-10-09): from Chapter 6's dock on, and all of Chapter 7. Her small
   *  rocket is never drawn then; the starship is her craft (see aboardPivot and frameStarship). */
  aboardStarship: IS_CH7,
  /** Before a walk starts from the flight view (runScene): a chapter may play a film first (ch7/boardFilm.js). */
  beforeWalk: null,
  /** The flying mode (contracts FLIGHT_MODES / FLIGHT_MODES_L1): how much the game helps. */
  mode: MODES.medium,
  /** Which way the current step wants her pointed: 'prograde' | 'retrograde' | 'target' | null. */
  aimHint: null,
  warpIndex: 0,
  fuelCapacity: SHIP.fuelMass,
  solarMultiplier: 1,
  resources: { ice: 0, metal: 0, silicon: 0 },
  samples: [],
  target: 'moon',
  paused: false,
  /** Last predictor result, for missions that care where she is heading. */
  prediction: null,
  states: {},
};
window.__space = game; // debug handle, like Chapter 3's
game.camera = camera; // debug: tests read the flight camera

// Aboard the starship (lead 2026-10-09: "why does she go back to the old rocket ship while
// she is actually in the big newly built ship?"). Once aboard, her small rocket is not drawn
// and the starship is her craft: it sits where she is and points where she points (the
// frame below), its plume follows her burn, and the flight camera is a chase view of the
// starship. Physics and flight logic run underneath, untouched.
// The frame: the starship's own metres scaled to scene units as showStarship scales it
// (370 m long, FLIGHT_LENGTH units). Its origin is the hub; nose -Z, port +X, aft +Z.
const STARSHIP_M = 370; // createStarship's dims.length, in metres
const aboardPivot = new THREE.Group();
aboardPivot.name = 'aboardPivot';
aboardPivot.scale.setScalar(FLIGHT_LENGTH / STARSHIP_M);
scene.add(aboardPivot);
// The flight camera, aboard: the same camera as in her small ship (chase, the C modes, zoom
// and drag all come from flightCam.update), with its offset from her scaled to the starship's
// size and looking at its hub, which is her place. Never closer than ABOARD_MIN scene units,
// so the eye stays clear of the stern (the stern is about 10 units aft of the hub).
const ABOARD_K = FLIGHT_LENGTH / SHIP.flightLength;
const ABOARD_MIN = 12;
function frameStarship(cam) {
  cam.position.multiplyScalar(ABOARD_K);
  const d = cam.position.length();
  if (d < ABOARD_MIN) {
    if (d > 1e-6) cam.position.multiplyScalar(ABOARD_MIN / d);
    else cam.position.set(0, 0, ABOARD_MIN);
  }
  cam.up.set(0, 1, 0);
  cam.lookAt(0, 0, 0);
}
// Her small rocket goes, and the starship takes its place, every frame she is aboard.
let plumeCut = false;
function placeAboard(paused, thrust) {
  shipView.group.visible = false;
  aboardPivot.rotation.y = shipView.group.rotation.y; // the same heading as her nose
  aboardPivot.updateMatrixWorld(true);
  const star = game._starship?.ship;
  if (!star) return;
  star.group.position.set(0, 0, 0);
  star.group.quaternion.copy(aboardPivot.quaternion);
  // The plume follows her burn. A cutscene starts with the plume off (set once, as it starts),
  // then sets it itself.
  if (game.cinematic) {
    if (!plumeCut) star.setDrive(0);
    plumeCut = true;
  } else {
    plumeCut = false;
    star.setDrive(paused ? 0 : thrust);
  }
}
// The board film's hand-over: one frame of the scene as it is now, as a PNG (boardFilm.js).
game.frameSnapshot = () => { composer.render(); return renderer.domElement.toDataURL('image/png'); };
// Rock break-apart, pieces flying in, the upgrade build effect (PLAN item 11).
game.beltFx = createBeltFx(game);

const missions = createMissions(game);
const catchZone = createCatchZone(game, scene);
game.catchZone = catchZone;
// Unlock mode only: the grown-up "Jump" panel (any step of this chapter).
addJumpPanel({ title: 'Jump to a step', parts: missions.parts(), onJump: (id) => missions.jumpTo(id) });
game.missions = missions; // debug: window.__space.missions.jump('a1_raise')
// Two wrong tries on a question: back to the start of the current act.
hud.onOutOfTries = () => missions.restartAct();
// Autopilot (button or P): flies to the next stop; she answers the questions.
game.autopilot = createAutopilot(game, { controls, hud });
game.retry = createRetry(game); // Esc / button: back to just after the last question
const aimToggle = createAimToggle(game);
if (touch.enabled && game.mode.id === 'hard') game.manualAim = true; // T / button: auto-turn on or off
const freeze = createFreezeButton(game); // F / button: freeze everything, then carry on

// --- resume ----------------------------------------------------------------------
// A reload puts her back exactly where she was: the ship (and the sim clock, so
// the planets match), her resources, samples, upgrades and route. Upgrades are
// re-applied through the same helper that built them, so their effects come
// back too (solar wings out, radiation shield, bigger tank).
function restoreFromSave(saved) {
  if (!saved || !saved.ship || !(saved.stepIndex > 0)) return false;
  Object.assign(ship, saved.ship, { angVel: 0, _accum: 0 });
  if (saved.resources) Object.assign(game.resources, saved.resources);
  if (Array.isArray(saved.samples)) game.samples.push(...new Set(saved.samples)); // de-duplicate old saves
  if (Array.isArray(saved.route)) game.route.push(...saved.route);
  if (saved.stats) game.stats = saved.stats;
  applyOwnedUpgrades(saved.upgrades);
  return true;
}
/** Re-apply built upgrades (a save's, or Chapter 5's starting kit) through
 *  the same effects that built them; past the opening, wings are folded. */
function applyOwnedUpgrades(list) {
  game.upgradesOwned = new Set(list || []);
  if (game.upgradesOwned.has('bigSolarWings')) {
    shipView.setSolarWings(1, true);
    game.solarMultiplier = SOLAR.bigWingsMultiplier;
  }
  if (game.upgradesOwned.has('strongerClaw')) game.strongClaw = true;
  if (game.upgradesOwned.has('radiationShield')) game.radiationShield = true;
  // Past the opening, the wings are always folded; landed means legs down.
  shipView.setWingsFolded(true, true);
  if (ship.landedOn) shipView.setLegs(true, true);
}
const resumed = restoreFromSave(missions.saved);
// A fresh Chapter 5: the ship she finished Chapter 4 with.
if (OUTER && !resumed) applyOwnedUpgrades(CH5_UPGRADES);

// --- events ---------------------------------------------------------------------

let modalOpen = false;
bus.on('ui-modal', (open) => { modalOpen = !!open; });
// Words wait for a quiet moment (play/readGate.js): every key, click and drag counts as her playing.
installReadGate();
// One past the top level is the autopilot's cruise warp (AUTOPILOT_WARP,
// physics.js decides where it applies); keys and buttons stop at the top.
// On foot (a walk scene) the number keys are not flight: picking Deck 3 in the
// lift must not leave her at x16 when she gets back aboard (lead review, 2026-10-08).
bus.on('warp-request', (i) => {
  if (game.activeScene) return;
  game.warpIndex = Math.max(0, Math.min(WARP_LEVELS.length - 1, i)); game.warpBoost = i >= WARP_LEVELS.length;
});
// Remember the pilot's chosen time-lapse limit across chapters.
const paceKey = 'evolution_autopilot_pace';
let savedPace = 1;
try { savedPace = Number(gameStorage()?.getItem(paceKey) ?? 1); } catch { /* private session */ }
game.autopilotWarpMax = Number.isInteger(savedPace) && savedPace >= 0 && savedPace <= WARP_LEVELS.length ? savedPace : 1;
bus.on('autopilot-warp-limit', i => {
  if (!Number.isInteger(i) || i < 0 || i > WARP_LEVELS.length) return;
  game.autopilotWarpMax = i;
  if (game.autopilot?.on) {
    game.warpIndex = Math.min(i, game.warpIndex);
    if (i < WARP_LEVELS.length) game.warpBoost = false;
  }
  try { gameStorage()?.setItem(paceKey, String(i)); } catch { /* private session */ }
});
/** The next flight camera view, said in a short status (C, and the view button in flight). */
function cycleFlightView() {
  const m = flightCam.cycle();
  hud.toast(m === 'chase' ? 'Camera: behind the ship' : m === 'orbit' ? 'Camera: free look (drag to spin)' : 'Camera: top view: best for reading your path', { ms: 2200 });
}
/**
 * C and the view button. On foot (a walk scene) it is the walk's own view switch, toggleView()
 * (ship walks), with a short status; in flight, the flight camera's next view.
 */
function cycleView() {
  const scene = game.activeScene;
  if (!scene) { cycleFlightView(); return; }
  if (!scene.toggleView) return;
  const v = scene.toggleView();
  if (scene.viewLabel) return; // The deck camera panel shows the current view immediately.
  hud.toast(v === 'over' || v === 'top' || v === 'above' ? 'Camera: from above' : v ? 'Camera: behind you' : 'Camera: changed', { kind: 'info', ms: 2000 });
}
bus.on('camera-cycle', cycleView);
bus.on('rewind', () => {
  // Nothing to rescue on the ground or on foot: R on the Moon walk used to
  // rewind the parked ship 10 s back into the air, so after the walk she was
  // falling again and the crash warning came back.
  if (ship.landedOn || activeScene) return;
  if (rewind.rewind(ship, 10)) {
    game.warpIndex = 0;
    hud.toast(t('Rewound 10 seconds. Try that bit again!', 'Rewound! Try again.'), { kind: 'info', ms: 2600 });
    predictorClock = 0;
  }
});

/**
 * Towed back (every flying mode): heading for a moon and she has left its
 * planet's pull altogether (Hard playtest: a Moon flyby flung her into orbit
 * round the Sun, where no step can finish and no cue applies). After a
 * moment, Mission Control puts her back in a safe orbit around the planet.
 */
/** Forget every burn plan (Chapter 5's line-up has just moved a planet). */
game.replan = () => { burnPlan = null; transferPlan = null; planJob = null; coastPhase = null; predictorClock = 0; };

let lostSince = null;
function checkLost() {
  const goal = BODIES[game.transferTarget] || BODIES[game.captureTarget];
  const home = goal && goal.parent !== 'sun' ? goal.parent : null;
  if (!home || ship.soi !== 'sun' || ship.landedOn || game.cinematic) { lostSince = null; return; }
  if (lostSince === null) { lostSince = ship.t; return; }
  if (ship.t - lostSince < 15) return;
  lostSince = null;
  const hb = BODIES[home];
  const hs = bodyState(home, ship.t);
  const radius = home === 'jupiter' ? hb.radius * 20 : hb.radius * 1.6;
  const phase = Math.atan2(ship.z - hs.z, ship.x - hs.x);
  Object.assign(ship, circularOrbitState(home, radius, phase, ship.t), { landedOn: null, soi: home, angVel: 0, _accum: 0 });
  game.warpIndex = 0;
  burnPlan = null; transferPlan = null; planJob = null; coastPhase = null;
  hud.toast(t(`You flew out of ${home === 'earth' ? 'Earth' : hb.name}’s pull! Mission Control towed you back. Try again for ${game.transferTarget === 'moon' || game.captureTarget === 'moon' ? 'the Moon' : goal.name}.`, 'Oops, you flew too far! Mission Control pulled you back. Try again!'), { kind: 'warn', ms: 5200 });
}

let lastCrashAt = -Infinity;
function handlePhysicsEvents(events) {
  for (const e of events) {
    if (e.type === EVENTS.CRASH) {
      // Never a game over: rewind, and say what happened in one line.
      const b = BODIES[e.body];
      const again = ship.t - lastCrashAt < 12;
      lastCrashAt = ship.t;
      const ok = rewind.rewind(ship, 8);
      game.warpIndex = 0;
      flightCam.shake(0.6);
      // Playtest: a rewind point can itself be inside the body (or crash
      // straight away), which looped crash -> rewind -> crash forever. Then
      // rescue her into a safe circular orbit instead.
      const s = b && bodyState(e.body, ship.t);
      const inside = s && Math.hypot(ship.x - s.x, ship.z - s.z) < b.radius + SHIP.collisionRadius + 0.3;
      // A body she isn't visiting (Easy playtest: Callisto, on the way to
      // Europa): orbiting IT would strand her, so the safe orbit is round the
      // planet she was flying round instead, clear of its moons.
      const visiting = [game.landTarget, game.captureTarget, game.transferTarget, game.target].includes(e.body);
      const home = !visiting && b && b.parent && b.parent !== 'sun' ? b.parent : null;
      if (b && home && (!ok || again || inside)) {
        const hb = BODIES[home];
        const hs = bodyState(home, ship.t);
        const radius = home === 'jupiter' ? hb.radius * 20 : hb.radius * 1.6;
        const phase = Math.atan2(ship.z - hs.z, ship.x - hs.x);
        Object.assign(ship, circularOrbitState(home, radius, phase, ship.t), { landedOn: null, soi: home, angVel: 0, _accum: 0 });
        burnPlan = null; transferPlan = null; planJob = null; coastPhase = null;
        hud.toast(t(`You flew into ${b.name}! Mission Control towed you back into a safe orbit around ${hb.name}.`, `Bump! You flew into ${b.name}. Mission Control pulled you back.`), { kind: 'warn', ms: 4800 });
      } else if (b && (!ok || again || inside)) {
        const phase = Math.atan2(ship.z - s.z, ship.x - s.x);
        Object.assign(ship, circularOrbitState(e.body, b.radius * 2.5, phase, ship.t), { landedOn: null, soi: e.body, angVel: 0, _accum: 0 });
        hud.toast(t(`Mission Control pulled you back up into a safe orbit around ${b.name}. Try again, and slow down before the surface!`, 'Crash! Mission Control pulled you back up. Try again, and go slower!'), { kind: 'warn', ms: 4800 });
      } else {
        hud.toast(t(`Too fast into ${b?.name || 'that'}! Rewound 8 seconds. Slow down before you touch the surface.`, 'Too fast! Rewound a little. Go slower this time.'), { kind: 'warn', ms: 4200 });
      }
    } else if (e.type === EVENTS.SLINGSHOT) {
      flightCam.kick(10);
      flightCam.shake(0.25);
    }
    bus.emit(e.type, e);
  }
}

// --- helpers ------------------------------------------------------------------------

const _origin = { x: 0, z: 0 };
const _sunDir = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _proj = new THREE.Vector3();

/** three.js yaw that points the ship's -Z nose along physics heading `angle`. */
function yawFor(angle) {
  return Math.atan2(-Math.cos(angle), -Math.sin(angle));
}

function relativeSpeed(states) {
  if (ship.soi === 'sun') return { speed: Math.hypot(ship.vx, ship.vz), vx: ship.vx, vz: ship.vz };
  const s = states[ship.soi];
  const vx = ship.vx - s.vx;
  const vz = ship.vz - s.vz;
  return { speed: Math.hypot(vx, vz), vx, vz };
}

function buildMarkers(states) {
  const out = [];
  const w = renderer.domElement.clientWidth;
  const h = renderer.domElement.clientHeight;
  // A custom target (such as the satellite) owns its marker. The next
  // transfer destination is not a marker for the current orbit.
  const stepId = missions.step?.id || '';
  const hideGoal = stepId === 'a2_liftoff' || stepId.startsWith('a1_satellite') || ['a1_arrive','a1_float','a1_orbit','a1_ride','a1_lesson'].includes(stepId) || game.landTarget === ship.soi;
  const ids = hideGoal ? [] : missions.markerIds ? missions.markerIds() : [game.target];
  // The next goal gets the big pulsing box and "Next:" (lead 2026-10-07).
  const goalId = ids.includes(game.target) ? game.target : ids[0];
  for (const id of ids) {
    if (!id || !states[id]) continue;
    const s = states[id];
    // In camera space (lead, 2026-10-06: "the cross is not always at the
    // right place"). The projected depth was the behind-test, and for far
    // bodies it rounds past 1 (the Chapter 5 edge labels hit the same), so a
    // planet in front was treated as behind and mirrored. Camera space has
    // no such rounding: in front is z < 0. Behind her, the edge arrow points
    // the true way round (left is left), straight down when dead behind.
    _proj.set(s.x - _origin.x, 0, s.z - _origin.z).applyMatrix4(camera.matrixWorldInverse);
    const behind = _proj.z >= -1e-6;
    let sx; let sy; let onScreen = false;
    if (!behind) {
      _proj.applyMatrix4(camera.projectionMatrix);
      onScreen = Math.abs(_proj.x) <= 1 && Math.abs(_proj.y) <= 1;
      sx = (_proj.x * 0.5 + 0.5) * w;
      sy = (-_proj.y * 0.5 + 0.5) * h;
    } else {
      const len = Math.hypot(_proj.x, _proj.y);
      const dx = len > 1e-9 ? _proj.x / len : 0; const dy = len > 1e-9 ? -_proj.y / len : 1;
      sx = w / 2 + dx * w * 4; sy = h / 2 + dy * h * 4;
    }
    // A projected centre behind the foreground planet looks like a label
    // on that planet. Show the turn at the edge instead of a false crosshair.
    const home = states[ship.soi];
    if (onScreen && home && id !== ship.soi && ship.soi !== 'sun') {
      const eye = camera.position;
      const dx = s.x - _origin.x - eye.x, dz = s.z - _origin.z - eye.z;
      const ax = home.x - _origin.x - eye.x, az = home.z - _origin.z - eye.z;
      const k = (dx * ax + dz * az + eye.y ** 2) / (dx * dx + dz * dz + eye.y ** 2);
      if (k > 0 && k < 1 && Math.hypot(ax - k * dx, az - k * dz, (1 - k) * eye.y) < BODIES[ship.soi].radius) continue;
    }
    const dist = Math.hypot(s.x - ship.x, s.z - ship.z) - BODIES[id].radius;
    // markers.js appends "· <distance> u" itself; the label is just the name.
    const goal = id === goalId;
    out.push({ id, label: goal ? `Next: ${BODIES[id].name}` : BODIES[id].name, screenX: sx, screenY: sy, onScreen, distance: Math.max(0, dist), kind: goal ? 'goal' : 'target' });
  }
  // Two sources of non-body markers: whatever the current step set on
  // missions.extraMarkers (Act 1's satellite), and the mining controller's
  // rock markers (Act 3, which follow the flying mode's rockMarkers rule).
  const extra = [
    ...(missions.extraMarkers ? missions.extraMarkers(camera, _origin, w, h) : []),
    ...(game.getMiningMarkers ? game.getMiningMarkers(camera, _origin, w, h) : []),
  ];
  hud.setMarkers(out.concat(extra));
}

/** Heading (physics angle) the current step wants, or null. */
function aimHeading(states) {
  // The autopilot tidying her orbit (autopilot.js orbitFix) points her itself.
  if (game.aimOverride != null) return game.aimOverride;
  const hint = game.aimHint;
  if (hint == null || hint === '') return null;
  const rel = ship.soi === 'sun' || !states[ship.soi] ? { vx: ship.vx, vz: ship.vz } : { vx: ship.vx - states[ship.soi].vx, vz: ship.vz - states[ship.soi].vz };
  if (hint === 'prograde') return Math.atan2(rel.vz, rel.vx);
  if (hint === 'retrograde') return Math.atan2(-rel.vz, -rel.vx);
  if (hint === 'with-body' && ship.soi !== 'sun' && states[ship.soi]
      && Math.hypot(ship.x - states[ship.soi].x, ship.z - states[ship.soi].z) - BODIES[ship.soi].radius < 3) {
    // Too close to the ground to fly sideways: climb straight up first.
    return Math.atan2(ship.z - states[ship.soi].z, ship.x - states[ship.soi].x);
  }
  if (hint === 'with-body' && ship.soi !== 'sun' && states[ship.soi]) {
    // The way the body she's near is travelling (round its own parent). Leaving
    // the Moon this way is the slingshot; leaving Earth this way sends her
    // outward toward Mars. The same hint does both as her SOI changes.
    const b = BODIES[ship.soi];
    const p = b.parent === 'sun' ? { vx: 0, vz: 0 } : states[b.parent];
    const bx = states[ship.soi].vx - p.vx;
    const bz = states[ship.soi].vz - p.vz;
    // Final-check playtest (Level 4 Easy): in a circular orbit round Earth,
    // for half of every lap she moves AGAINST Earth's own direction. Burning
    // "with Earth" there cancels her orbital speed and drops her into it; the
    // crash rescue put her back in the same orbit and it happened again,
    // forever. When the body's direction opposes her motion, point along her
    // path instead: a prograde burn escapes too.
    if (rel.vx * bx + rel.vz * bz < 0) return Math.atan2(rel.vz, rel.vx);
    return Math.atan2(bz, bx);
  }
  if (hint === 'up' && ship.soi !== 'sun' && states[ship.soi]) {
    // Straight away from the ground: for lifting off.
    return Math.atan2(ship.z - states[ship.soi].z, ship.x - states[ship.soi].x);
  }
  if (hint === 'target' && states[game.target]) {
    return Math.atan2(states[game.target].z - ship.z, states[game.target].x - ship.x);
  }
  return typeof hint === 'number' ? hint : null;
}

// The aim arrow: a green chevron on the orbital plane just ahead of the ship
// (green like the aim dials' "point here" mark: it was cyan, and the dial's
// motion arrow was blue - a child pointed against the wrong one),
// pointing where the step wants her to point (Easy and Medium).
const aimArrow = (() => {
  const shape = new THREE.Shape();
  shape.moveTo(0, -1); shape.lineTo(0.7, 0.35); shape.lineTo(0.25, 0.35); shape.lineTo(0.25, 1);
  shape.lineTo(-0.25, 1); shape.lineTo(-0.25, 0.35); shape.lineTo(-0.7, 0.35); shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  // +90 degrees puts the tip (shape y = -1) on -Z, the way yawFor turns a
  // nose: -90 left it on +Z, so the chevron pointed back at the ship.
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x8fe86b).multiplyScalar(1.8), transparent: true, opacity: 0.8, depthTest: false, side: THREE.DoubleSide });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 21;
  m.visible = false;
  return m;
})();
scene.add(aimArrow);

function applyMode(id, { fresh = false } = {}) {
  const mode = MODES[id] || MODES.medium;
  game.mode = mode;
  if (touch.enabled) game.manualAim = mode.id === 'hard';
  // The Bigger Tank upgrade adds 6 t before the mode's scale, so switching
  // modes never takes a built upgrade away.
  const tank = SHIP.fuelMass + (game.upgradesOwned?.has('biggerTank') ? 6 : 0);
  game.fuelCapacity = tank * mode.fuelScale;
  ship.fuel = fresh ? game.fuelCapacity : Math.min(ship.fuel, game.fuelCapacity);
  ship.safeLandingSpeed = SHIP.safeLandingSpeed * mode.landingScale;
  ship.burnScale = mode.burnScale ?? 1;
  try { gameStorage().setItem(FLIGHT_MODE_KEY, mode.id); } catch { /* private mode */ }
  bus.emit('flight-mode', mode);
  predictorClock = 0;
}

function savedModeId() {
  try { return gameStorage().getItem(FLIGHT_MODE_KEY); } catch { return null; }
}

bus.on('flight-mode-menu', async (done) => {
  const id = await hud.chooseFlightMode({ modes: MODES, current: game.mode.id });
  if (id && id !== game.mode.id) {
    applyMode(id);
    hud.toast(`Flying mode: ${game.mode.label} (${game.mode.rank})`, { kind: 'good', ms: 2600 });
  }
  done?.();
});

// --- burn-window cue (Easy and Medium) ---------------------------------------------
//
// A transfer from a circular orbit to a moving target only works if the burn
// starts when the target is the right angle ahead: it must arrive where she
// arrives. That timing is the hard, invisible part of the whole skill, so on
// Easy and Medium a banner counts down to the window ("Burn window in 12 s"),
// says "Hold Space now!" when she's in it, and "Let go of Space!" once her orbit
// reaches the target's. Hohmann-transfer timing, computed from the rails.

const burnCue = document.createElement('div');
burnCue.id = 'burnCue';
Object.assign(burnCue.style, {
  // Bottom centre, not the top (lead: the countdown showed at the top AND in
  // the bottom panel; keep the top of the screen clear). Hidden while a
  // bottom panel (transfer, aim dial, landing gauge) is up: its own line says
  // the same thing.
  position: 'fixed', left: '50%', bottom: '22px', transform: 'translateX(-50%)', zIndex: '12', maxWidth: 'min(640px, 60vw)', textAlign: 'center',
  padding: '9px 18px', borderRadius: '14px', font: '800 17px system-ui, -apple-system, "Segoe UI", sans-serif',
  letterSpacing: '.01em', pointerEvents: 'none', display: 'none', boxShadow: '0 8px 24px rgba(0,0,0,.35)',
  transition: 'background 200ms ease, color 200ms ease',
});
document.body.appendChild(burnCue);
// Medium's slow motion: a small chip under the banner (appended to the banner
// text it wrapped every burn line onto two lines).
const slowChip = document.createElement('div');
slowChip.textContent = '🐢 slow motion';
Object.assign(slowChip.style, {
  position: 'fixed', left: '50%', bottom: '232px', transform: 'translateX(-50%)', zIndex: '12',
  padding: '3px 12px', borderRadius: '999px', font: '700 13px system-ui, -apple-system, "Segoe UI", sans-serif',
  background: 'rgba(26,22,18,.8)', color: '#bfe9ff', pointerEvents: 'none', display: 'none',
});
document.body.appendChild(slowChip);

/** A bottom-centre panel (transfer / aim dial / landing gauge) is showing.
 *  Re-measured at most 4 times a second: reading the layout every frame cost
 *  ~0.7 ms (flight agent's frame profile). */
let _panelUp = false;
let _panelUpAt = -Infinity;
function bottomPanelUp() {
  const now = performance.now();
  if (now - _panelUpAt < 250) return _panelUp;
  _panelUpAt = now;
  _panelUp = measurePanelUp();
  return _panelUp;
}
function measurePanelUp() {
  for (const sel of ['.sp-xfer', '.sp-aim', '.sp-landing']) {
    const e = document.querySelector(sel);
    if (!e || !e.getClientRects().length) continue;
    const cs = getComputedStyle(e);
    if (cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05) return true;
  }
  return false;
}

/**
 * While the autopilot flies, the banner NARRATES instead of giving orders
 * ("Tap Space" to a child whose ship flies itself was confusing). The original
 * order stays in data-raw: the autopilot steers by it.
 */
function narrate(kind, text) {
  if (kind === 'burn') return /lift off/i.test(text) ? 'Autopilot: lifting off! 🚀' : 'Autopilot: firing the engine! 🚀';
  if (kind === 'stop') {
    if (/Let go|Ease off/i.test(text)) return 'Autopilot: engine off. Coasting.';
    if (/Too fast|brake/i.test(text)) return 'Autopilot: landing gently...';
    if (/hits/i.test(text)) return 'Autopilot: steering away from a crash.';
    return 'Autopilot: fixing the path.';
  }
  // Landing and capture lines: one calm sentence each (they used to swap
  // every second and kept the child's orders and live speed numbers).
  if (/Falling gently|Falling slowly|Getting fast|keep the speed|Time to land/i.test(text)) return 'Autopilot: landing gently...';
  if (/lowest point/i.test(text)) return 'Autopilot: coasting to the lowest point, then it will brake.';
  const kept = text.split(/(?<=[.!])\s+/).filter((s) => !/\bW\b|[Kk]eys 1|time warp|time go fast|Get ready to point|Get ready to face|green arrow|green mark|Point |A \/ D/.test(s)).join(' ');
  return `Autopilot: ${kept || text}`;
}

/**
 * Medium: the burn moments run in slow motion (lead: precise W timing is hard
 * for children) - the last 3 s before a burn window, the burn, and "let go".
 * Set here, read by the physics step; it lapses by itself 0.2 s after the
 * banner stops asking for it.
 */
const SLOW_MO = 0.4;
/**
 * How fast "x1" runs: 0.75 sim seconds per real second (lead, 2026-10-05:
 * "1x speed has to become 0.5 or 0.75x - the earlier pace was good, right now
 * everything is going too fast"). Every time-warp level multiplies THIS, so
 * x4 is still four times normal flight; it just gives a child a little longer
 * to read the banner, turn, and let go of Space. Fuel and gravity are per sim
 * second, so nothing about the flying gets easier or harder - only calmer.
 */
const FLIGHT_PACE = 0.75;
function slowMoNow() {
  return game.mode?.id === 'medium' && !game.autopilot?.on && performance.now() < (game.slowUntil || 0);
}

function setCue(kind, text) {
  burnCue.dataset.raw = kind ? text : '';
  // Focus mode (hud.setFocus): while she has to ACT - burn, let go, turn to
  // point, land, lift off - the side panels drop everything but the
  // essentials. Lapses 0.3 s after the banner stops asking.
  if (kind && (kind === 'burn' || kind === 'stop'
    || /window in ([0-9]|1[0-9]) s|Turn to point|Falling gently|Falling slowly|Getting fast|Too fast|Time to land|lift off/i.test(text))) game.focusUntil = performance.now() + 2000;
  if (kind && (kind === 'burn' || kind === 'stop' || kind === 'wait')
    && /BURN NOW|Let go of Space|window in [1-3] s\./.test(text)) game.slowUntil = performance.now() + 200;
  if (game.autopilot?.on && kind) {
    // Keep the raw guidance for steering. Only describe a burn while it is happening.
    if (kind === 'burn' && !game.firing) kind = null;
    else text = narrate(kind, text);
  }
  slowChip.style.display = kind && !game.autopilot?.on && slowMoNow() ? 'block' : 'none';
  if (!kind) { burnCue.style.display = 'none'; return; }
  const look = {
    wait: ['rgba(26,22,18,.86)', '#ffe9c7'],
    burn: ['#56c271', '#0d2412'],
    stop: ['#ff9f43', '#2a1405'],
    good: ['rgba(26,22,18,.86)', '#9fe6a8'],
  }[kind];
  // A DIFFERENT message may replace the shown one at most every 0.7 s (the
  // capture and landing lines flipped every frame or two: "BURN NOW" /
  // "Your path hits", "Too fast" / "Getting fast"). The same message with new
  // numbers (a countdown, a speed) updates at once. data-raw above is never
  // held back: the autopilot steers by it.
  const now = performance.now();
  const cat = `${kind}|${text.replace(/[\d.]+/g, '#')}`;
  const wasHidden = burnCue.style.display === 'none';
  if (!wasHidden && burnCue.dataset.cat !== cat && now - (Number(burnCue.dataset.shownAt) || 0) < 700) return;
  if (burnCue.dataset.cat !== cat) { burnCue.dataset.cat = cat; burnCue.dataset.shownAt = String(now); }
  burnCue.style.display = bottomPanelUp() ? 'none' : 'block';
  burnCue.style.background = look[0];
  burnCue.style.color = look[1];
  if (touch.enabled) text = text.replaceAll('Space', 'Burn');
  if (burnCue.textContent !== text) burnCue.textContent = text;
}

/**
 * Capture cue (Easy and Medium): arriving at a moon, she needs to (1) make sure
 * her path doesn't hit it, (2) coast to her lowest point, (3) brake there.
 * Returns true when it drew something.
 */
let captureBurnSticky = false;
let swingInSticky = false;

/**
 * Seconds until she reaches her lowest point round a body (Kepler's
 * equation, closed or escape-speed orbit); 0 once she's past it.
 */
function timeToPeriapsis(rx, rz, vx, vz, mu) {
  const r = Math.hypot(rx, rz);
  const v2 = vx * vx + vz * vz;
  const rv = rx * vx + rz * vz;
  const ex = ((v2 - mu / r) * rx - rv * vx) / mu;
  const ez = ((v2 - mu / r) * rz - rv * vz) / mu;
  const e = Math.hypot(ex, ez);
  const energy = v2 / 2 - mu / r;
  if (rv >= 0 || e < 1e-6 || Math.abs(energy) < 1e-9) return 0;
  const a = -mu / (2 * energy);
  if (e < 1) {
    const E = -Math.acos(Math.max(-1, Math.min(1, (1 - r / a) / e)));
    return -(E - e * Math.sin(E)) / Math.sqrt(mu / (a * a * a));
  }
  const F = -Math.acosh(Math.max(1, (1 - r / a) / e));
  return -(e * Math.sinh(F) - F) / Math.sqrt(mu / Math.abs(a * a * a));
}
function updateCaptureCue(thrust) {
  const target = game.captureTarget;
  const tb = target && BODIES[target];
  if (!tb || ship.soi !== target || ship.landedOn || game.cinematic) return false;
  const oe = orbitElements(ship);
  const R = tb.radius;
  const s = game.states[target];
  const rx = ship.x - s.x; const rz = ship.z - s.z;
  const vx = ship.vx - s.vx; const vz = ship.vz - s.vz;
  const r = Math.hypot(rx, rz);
  const vr = (rx * vx + rz * vz) / r;
  const help = cuesOn();

  const theName = target === 'moon' ? 'the Moon' : tb.name;
  if (oe.bound && oe.periapsis > R * 1.08 && oe.apoapsis < tb.soi * 0.7) {
    game.aimHint = 'retrograde';
    if (help) setCue(thrust > 0 ? 'stop' : 'good', thrust > 0 ? 'Let go of Space! In orbit.' : `In orbit around ${theName}!`);
    return help;
  }
  // A real crash course only (1.1 R, just above the "in orbit" floor of
  // 1.08 R): at 1.3 R she was told to swing wider from a pass 3 u above
  // Europa, mid-brake, and the two cues fought until she flew off.
  if (oe.periapsis < R * 1.1) {
    // Already slow enough to come down on a body she may land on (lead: she
    // braked hard at the Moon and was told to "swing wider" all the way down):
    // that's a landing, not a crash, so the landing cue talks her down
    // (isCaptured counts a touchdown as the catch).
    const vImpact = Math.sqrt(Math.max(0, 2 * (oe.energy + tb.gm / R)));
    // (Well under orbit speed at the ground: clearly coming down, not a fly-by.)
    if (help && tb.landable && vImpact < Math.min(ship.safeLandingSpeed * 2.5, 0.8 * Math.sqrt(tb.gm / R))) return updateLandingCue(thrust, target);
    // Crash course: burn along the TANGENT (sideways, in her direction of
    // travel) to raise the lowest point. The arrow shows it; Easy's Space aims it.
    const h = rx * vz - rz * vx;
    const sg = h >= 0 ? 1 : -1;
    game.aimHint = Math.atan2((rx / r) * sg, (-rz / r) * sg);
    if (help) setCue('stop', t(`Path hits ${theName}! Follow the arrow, tap Space.`, 'Watch out! Follow arrow, tap Space.'));
    return help;
  }
  game.aimHint = 'retrograde';
  if (!help) return false;
  // Passing too far out to stay: braking at a lowest point beyond ~0.7 of
  // the gravity zone can't make an orbit that counts (Medium playtest: five
  // laps round Jupiter, 5,500 s). Far out, a small backwards burn swings the
  // path in a long way, so do that first, on the way in.
  if (vr < 0 && oe.periapsis > tb.soi * 0.55) swingInSticky = true;
  if (swingInSticky && (vr >= 0 || oe.periapsis < tb.soi * 0.4)) swingInSticky = false;
  if (swingInSticky) {
    setCue('burn', t('Too far! Point against your motion, hold Space.', 'Too far! Face back, hold Space.'));
    aimHelp = { phase: 'burn', line: aimLine(t('Nose on the green mark, opposite your motion, and hold Space: a small push now swings your path in closer.', 'Face the way you came, then hold Space.')) };
    return true;
  }
  // Once past the lowest point on a still-too-big loop, keep braking: any
  // backwards burn shrinks the far side.
  // Sticky: once "BURN NOW" shows it stays until she's clearly past her
  // lowest point (braking shifts the numbers, which made it flicker).
  // Centred on her lowest point: on when the time to get there is half the
  // burn she needs (a burn mostly BEFORE it drags the lowest point into the
  // ground: Easy playtest at Europa, with gentle thrusters the burn is ~3 s),
  // or once she's past it; off only when clearly early. (Not an inward-speed
  // threshold: that flickered on slow Moon arrivals.)
  const mass = SHIP.dryMass + ship.fuel + ship.cargo;
  const accelCap = (SHIP.thrust * (tb.gm <= 500 ? 0.3 : 1)) / mass;
  const vPeri = Math.sqrt(Math.max(0, 2 * (oe.energy + tb.gm / oe.periapsis)));
  const burnT = Math.max(0, vPeri - Math.sqrt(tb.gm / oe.periapsis)) / accelCap;
  const tPeri = timeToPeriapsis(rx, rz, vx, vz, tb.gm);
  if (tPeri <= burnT / 2 + 0.4) captureBurnSticky = true;
  else if (tPeri > burnT / 2 + 3) captureBurnSticky = false;
  // Let go a little BEFORE orbit speed: playtest at Europa, the speeds that
  // count as "in orbit" were under 1 u/s apart, so by the time "in orbit"
  // showed she had already braked past it into a crash course, and the cue
  // flipped between "brake" and "swing wider" until 2.6 t of fuel was gone.
  const orbitSpeed = Math.sqrt(tb.gm / r);
  // (Only where a circle would count: further out than ~0.65 of the zone even
  // a perfect circle is too wide, and "let go" / "burn" alternated per frame.)
  if (captureBurnSticky && thrust > 0 && oe.bound && r < tb.soi * 0.65 && Math.hypot(vx, vz) < orbitSpeed * 1.08) {
    setCue('stop', t('Let go of Space! You’re nearly in orbit.', 'Let go of Space! Almost there!'));
  } else if (captureBurnSticky) {
    setCue('burn', t('BURN NOW! Point against your motion, hold Space.', 'BURN NOW! Face back, hold Space.'));
    aimHelp = { phase: 'burn', line: aimLine(t('Nose on the green mark, opposite your motion, and hold Space. The engine pushes against your speed and slows you down.', 'Face the way you came: nose on the green mark. Hold Space to slow down.')) };
  } else {
    // The coast before the burn: say now what's coming, so she can turn
    // round in good time (lead: "backwards" alone wasn't clear).
    const inS = Math.max(1, Math.round(tPeri - burnT / 2));
    setCue('wait', t('Coast to your lowest point, then brake.', 'Coast to low point. Then brake.'));
    aimHelp = {
      phase: 'ready', inS,
      line: aimLine(inS > 10
        ? t(`Get ready: at your lowest point (in about ${inS} s) turn to face backwards and burn.${inS > 100 ? ' Time warp is fine until then.' : ''}`, `Get ready! Soon face back, then hold Space.${inS > 100 ? ' Time warp makes time go fast.' : ''}`)
        : t(`Turn now: at your lowest point (in ${inS} s) you burn facing backwards, opposite to your motion.`, 'Face the way you came now. Soon you hold Space.')),
    };
  }
  return true;
}

/**
 * The fastest she can safely be falling at this height: the speed from which
 * her engine can still stop her just above the ground (v^2 = 2 a h, with a =
 * engine minus local gravity), at 70% for margin, never below a gentle floor.
 * Braking only above this is efficient; braking earlier is hovering, which
 * burned three times the fuel in playtest.
 */
function landingSpeedLimit(tb, alt) {
  const r = tb.radius + Math.max(0, alt);
  const gLocal = tb.gm / (r * r);
  const accel = SHIP.thrust / (SHIP.dryMass + ship.fuel + ship.cargo);
  const net = Math.max(0.2, accel - gLocal);
  return Math.max(ship.safeLandingSpeed * 0.75, Math.sqrt(2 * net * Math.max(0, alt - 0.5)) * 0.7);
}

/**
 * Landing cue (Easy and Medium). An orbit that misses the ground never lands
 * on its own, and nothing else tells a child how to START coming down, so:
 * brake to drop the lowest point into the ground, then keep the fall in the
 * green (a speed limit that shrinks as the ground gets close).
 */
let tooFastSticky = false;
let headsUpSticky = false;
function updateLandingCue(thrust, target = game.landTarget) {
  const tb = target && BODIES[target];
  if (!tb || !cuesOn() || ship.soi !== target || ship.landedOn || game.cinematic) { tooFastSticky = false; headsUpSticky = false; return false; }
  const oe = orbitElements(ship);
  const s = game.states[target];
  const vx = ship.vx - s.vx; const vz = ship.vz - s.vz;
  const speed = Math.hypot(vx, vz);
  const alt = Math.hypot(ship.x - s.x, ship.z - s.z) - tb.radius;
  // Aim: against her motion, plus a steady lean upward. Moving fast that's
  // simply "backwards"; nearly stopped it becomes "straight up". (Hard
  // playtest: pure backwards swung wildly at low speed, any sideways drift
  // flipped it, so she couldn't line up to brake and touched down too fast.)
  {
    const rr = alt + tb.radius;
    const ux = (ship.x - s.x) / rr; const uz = (ship.z - s.z) / rr;
    const lean = oe.periapsis > tb.radius ? 0 : 1; // not while braking out of orbit
    game.aimHint = Math.atan2(-vz + uz * lean, -vx + ux * lean);
    const retro = Math.atan2(-vz, -vx);
    var aimUp = Math.abs(Math.atan2(Math.sin(game.aimHint - retro), Math.cos(game.aimHint - retro))) > 0.35; // eslint-disable-line no-var
  }
  // Medium/Hard playtest: without auto-aim she has to TURN before she can
  // brake (up to ~2 s for a half turn), and the limit assumed an instant
  // burn: "Too fast!" came 1.7 u up, still facing sideways, and she crashed
  // every time. So on manual modes the limit leaves room for the turn, and
  // while she falls she is told to keep the nose on the arrow.
  const manual = !game.mode.autoAim && !landSteerOn();
  const want = aimHeading(game.states);
  const err = want === null ? 0 : Math.abs(Math.atan2(Math.sin(want - ship.angle), Math.cos(want - ship.angle)));
  // Room to turn only while she isn't lined up yet: once she's pointing the
  // right way the full margin just made her hover down (1.8 t at Europa).
  const room = manual ? (err > 0.35 ? 1.5 : 0.3) : 0;
  const limit = landingSpeedLimit(tb, alt - speed * room);
  // Calmer "Too fast!" (lead: it flipped on and off every frame): bands, not
  // one line. From 85% of the limit she gets an early heads-up ("Getting
  // fast"); past the limit "Too fast!" stays until she's back under 70%, and
  // then the heads-up stays until she's down at 60% - so a brake-and-fall
  // rhythm swaps two banners, not three.
  const falling = oe.periapsis <= tb.radius;
  if (!falling) { tooFastSticky = false; headsUpSticky = false; }
  else {
    if (speed > limit) tooFastSticky = true;
    else if (speed < limit * 0.7) tooFastSticky = false;
    if (speed > limit * 0.85) headsUpSticky = true;
    else if (speed < limit * 0.6) headsUpSticky = false;
  }
  landingHelp = { limit, falling, tooFast: tooFastSticky, headsUp: headsUpSticky };
  // Easy and Medium: the ship keeps itself pointed backwards for the whole
  // landing and she only presses W (lead: re-aiming every second while
  // braking was too much for a child). See landSteer in tick().
  game.landingAt = performance.now();
  const auto = landSteerOn();
  if (!falling) {
    setCue('burn', auto
      ? t(`Brake to descend: hold Space. ${Math.round(alt)} u up`, 'Land! Hold Space.')
      : t(`Point against motion, hold Space. ${Math.round(alt)} u up`, 'Land! Face back, hold Space.'));
    aimHelp = { up: aimUp, phase: 'burn', line: aimLine(t('Nose on the green mark, opposite your motion, and hold Space: slowing down drops your path onto the ground.', 'Face the way you came and hold Space to start coming down.')) };
  } else if (tooFastSticky) {
    setCue('stop', t(`Too fast! Hold Space to brake. Speed ${speed.toFixed(1)}`, 'Too fast! Hold Space to brake.'));
    aimHelp = { up: aimUp, phase: 'brake', line: aimLine(t('Hold Space with the nose on the green mark until the speed is back in the green.', 'Hold Space until the speed is green again.')) };
  } else if (thrust > 0 && speed < ship.safeLandingSpeed * 0.45 && !(game.mode.id === 'easy' || game.mode.id === 'medium')) {
    setCue('stop', t('Ease off Space! Let the ship drift down.', 'Let go of Space! Float down.'));
  } else if (headsUpSticky) {
    setCue('wait', auto
      ? t(`Getting fast: ready to hold Space. Speed ${speed.toFixed(1)}`, 'Getting fast! Ready to hold Space.')
      : t(`Getting fast: nose on green arrow. Speed ${speed.toFixed(1)}`, 'Getting fast! Ready to slow down.'));
    aimHelp = { up: aimUp, phase: 'land', line: aimLine(t('Speeding up. Get the nose on the green mark now, and brake with Space if it says Too fast.', 'Nose on the green mark. Get ready to hold Space.')) };
  } else if (manual && err > 0.35) {
    setCue('good', auto
      ? t(`Falling gently. Watch the speed. ${Math.round(alt)} u up`, 'Falling gently. Watch the speed.')
      : t(`Turn along the green arrow (← / →). ${Math.round(alt)} u up`, 'Turn to the green arrow (← / →).'));
    aimHelp = { up: aimUp, phase: 'land', line: t('Turn now so you’re ready to brake when you need to.', 'Turn now, ready to slow down.') };
  } else {
    setCue('good', t(`Keep speed in the green. ${Math.round(alt)} u up`, 'Good! Keep it in the green.'));
  }
  return true;
}

/**
 * Escape cue (Easy and Medium), for steps with `escape: true`: burn only until
 * her path leaves the body she's near, then coast. Without it, a child (and
 * the playtest driver) burned all the way to the edge of Earth's pull and
 * spent the whole tank.
 */
function updateEscapeCue(thrust) {
  if (!game.escapeStep || !cuesOn() || game.cinematic || ship.soi === 'sun') return false;
  if (ship.landedOn) { setCue('burn', 'Hold Space to lift off!'); return true; }
  const oe = orbitElements(ship);
  const body = BODIES[ship.soi]?.name || 'planet';
  const name = body === 'Moon' ? 'the Moon' : body; // "the Moon", but "Jupiter"
  // Escaping for real: unbound AND the dotted path doesn't crash back into
  // it. (Playtest: straight up off the Moon she was "escaping", but with
  // almost no speed left over she kept pace with it and fell back 60 s later.)
  const pred = game.prediction;
  const here = ship.soi;
  // Only a fall back INTO it counts: a harmless second pass by it doesn't,
  // and waiting for that to vanish too overshot Mars (another 0.5 t).
  const returns = pred?.impact?.body === here;
  if (!oe.bound && !returns) {
    setCue(thrust > 0 ? 'stop' : 'good', thrust > 0 ? `Let go of Space! Escaping ${name}.` : `Escaping ${name}. Coast!`);
  } else {
    setCue('burn', t(`Follow the arrow. Hold Space to escape ${name}.`, 'Follow the arrow. Hold Space.'));
  }
  return true;
}

/**
 * Whether the guidance banner runs: Easy and Medium, or a test forcing it on
 * (game.debugCues) to prove Hard is FINISHABLE without showing a player hints.
 */
function cuesOn() {
  return game.mode.aimArrow || !!game.debugCues;
}

/** The last transfer plan: { at (ms), simT, target, p }. */
let transferPlan = null;

/** Easy and Medium: is the landing guidance up (the ship steers itself)? */
function landSteerOn() {
  return (game.mode?.id === 'easy' || game.mode?.id === 'medium') && !game.manualAim && !ship.landedOn && !game.cinematic
    && performance.now() - (game.landingAt || 0) < 300;
}

/**
 * A full planner search in progress, run a slice per frame: { target, simT,
 * it } (it = planTransferSteps generator). When it finishes it becomes
 * transferPlan, dated from when it STARTED (its tau counts from then).
 */
let planJob = null;
const PLAN_SLICE_MS = 4;
function runPlanJob() {
  const t0 = performance.now();
  let r;
  // Stop BEFORE a piece that wouldn't fit the slice (the last piece's time as
  // the guess): checking only after each piece let a 3-5 ms piece run the
  // slice to 10-12 ms (2026-10-05 lab).
  let t1 = t0; let piece = 0;
  do { r = planJob.it.next(); const t2 = performance.now(); piece = t2 - t1; t1 = t2; } while (!r.done && t1 - t0 + piece < PLAN_SLICE_MS);
  if (!r.done) return;
  transferPlan = { at: performance.now(), simT: planJob.simT, target: planJob.target, p: r.value };
  planLog('full', { started: +planJob.simT.toFixed(1), at: r.value ? +(planJob.simT + r.value.tau).toFixed(1) : null, dv: r.value?.dv, peri: r.value?.peri });
  planJob = null;
}
/** Debug: why the plan changed, last 40 (window.__space.planLog). */
game.planLog = [];
function planLog(what, o = {}) {
  game.planLog.push({ t: +ship.t.toFixed(1), what, ...o });
  if (game.planLog.length > 40) game.planLog.shift();
}
/** A timed burn in progress: { target, dvTarget, along, delivered, startT, maxT }. */
let burnPlan = null;
/** After a main burn: coast to { untilR } from the parent before corrections. */
let coastPhase = null;
let coastCheck = null; // { target, t, p } exact no-burn arrival, refreshed every 2 s
let onCourseTarget = null; // last target the cue called "on course" (hysteresis)
/**
 * What the transfer help is flying her to: the step's transfer target, or -
 * when she missed a moon on a capture step (flew past it and fell back round
 * its planet, on an orbit that no longer reaches it) - that moon. No step
 * asks for a transfer then, so the banner froze on the old "BURN NOW" with
 * nothing to follow; now she's guided back out exactly like a transfer step.
 */
function activeTransferTarget() {
  if (game.transferTarget) return game.transferTarget;
  const cap = game.captureTarget && BODIES[game.captureTarget];
  const missed = cap && cap.parent !== 'sun' && ship.soi === cap.parent &&
    !(game.prediction?.soiChanges || []).some((ch) => ch.to === game.captureTarget);
  return missed ? game.captureTarget : null;
}

/** Her distance from the transfer target's parent body (the Sun: 0,0). */
function burnPlanParentDist() {
  const t = activeTransferTarget();
  const par = t && (BODIES[t] || game.customTargets?.[t])?.parent;
  const ps = par && par !== 'sun' ? game.states[par] : { x: 0, z: 0 };
  return Math.hypot(ship.x - ps.x, ship.z - ps.z);
}

/**
 * Crash warning, on EVERY step (not just the ones with a cue): if her dotted
 * path ends inside the body she's near and she isn't meant to be landing on
 * it, say so and aim her sideways along her travel (which lifts the lowest
 * point). Playtest: a correction burn put her on course through Jupiter's
 * middle during a step that had no cue at all.
 */
let impactAimActive = false;
function updateImpactCue() {
  const imp = game.prediction?.impact;
  // Not during liftoff/escape steps: straight after liftoff the path always
  // curves back into the ground, and swapping her 'up' aim for a sideways one
  // left her skimming the surface burning fuel (playtest). The escape cue
  // handles those steps.
  // Nor when she reaches the moon she's flying to first: a path to the Moon
  // that would fall back to Earth AFTER it is the normal way there (she
  // brakes at the Moon), not a crash course to fix with a sideways burn.
  const goal = game.captureTarget || game.transferTarget || game.target;
  const reachesGoalFirst = !!imp && !!goal && (game.prediction?.soiChanges || []).some((c) => c.to === goal && c.t < imp.t);
  if (!imp || reachesGoalFirst || ship.landedOn || game.cinematic || game.escapeStep || imp.body !== ship.soi || game.landTarget === imp.body) {
    // Hand the arrow back to the step once the danger has passed.
    if (impactAimActive) { game.aimHint = game.missions?.step?.aim || null; impactAimActive = false; }
    return false;
  }
  impactAimActive = true;
  const s = game.states[imp.body];
  const rx = ship.x - s.x; const rz = ship.z - s.z;
  const vx = ship.vx - s.vx; const vz = ship.vz - s.vz;
  const r = Math.hypot(rx, rz);
  const sg = (rx * vz - rz * vx) >= 0 ? 1 : -1;
  game.aimHint = Math.atan2((rx / r) * sg, (-rz / r) * sg);
  const name = imp.body === 'moon' ? 'the Moon' : BODIES[imp.body]?.name || 'the planet';
  setCue('stop', t(`Path hits ${name}! Follow the arrow, tap Space.`, 'Watch out! Follow arrow, tap Space.'));
  return true;
}

/**
 * What the orbit-transfer panel (hud/transferPanel.js) shows this frame, or
 * null. Set by updateBurnCue on transfer steps in EVERY mode: on Hard the
 * banner stays hidden (no hints) but the panel's numbers still show.
 */
let xfer = null;
/**
 * What the "point backwards" aim panel (hud/aimDial.js) shows this frame, or
 * null: set by the capture and landing cues on every slow-down burn (and the
 * coast before one). landingHelp = { limit, tooFast } for the landing gauge.
 */
let aimHelp = null;
let landingHelp = null;
const aimDial = createAimDial(hud.root);
/** The panel's one line: while the autopilot flies, it narrates instead. */
function aimLine(text) {
  return game.autopilot?.on ? t('Autopilot: pointing backwards, against your motion, to slow down.', 'Autopilot: facing the way you came, to slow down.') : text;
}
/** "Point backwards" spelled out (lead: at the Moon, or away from it?). */
const RETRO = () => t('Point against your motion', 'Face back');

/**
 * The planned path (see plannedView): the plan's burn applied at its moment,
 * then coasted on, drawn from the burn point. Worked out again only when the
 * plan itself changes (a new window or a different push), and frozen from
 * the moment the window opens until the burn is over. Easy and Medium only
 * (Hard shows no hints); hidden once the burn is done - her live line is
 * then the path.
 */
let planned = null; // { target, at, dv, frozen }
function updatePlannedPath() {
  const phase = xfer?.phase;
  const target = activeTransferTarget();
  const p = transferPlan && transferPlan.target === target ? transferPlan.p : null;
  const live = cuesOn() && !ship.landedOn && !game.cinematic && ['wait', 'point', 'burn'].includes(phase);
  if (!live) { if (planned) { planned = null; plannedView.setVisible(false); } return; }
  if (phase === 'burn' && planned) { planned.frozen = true; plannedView.setVisible(true); return; }
  if (!p || !planIsGood(p, BODIES[target] ? target : game.customTargets?.[target]) || planned?.frozen) {
    if (planned?.frozen && phase !== 'burn') planned = null;
    if (!planned) plannedView.setVisible(false);
    return;
  }
  const at = transferPlan.simT + p.tau;
  // Only a real change of plan redraws it: the last-moment re-checks in the
  // window move it by a fraction of a second and a sliver of push.
  const same = planned && planned.target === target && Math.abs(planned.at - at) < 1.5 && Math.abs(planned.dv - p.dv) <= 0.03 * Math.abs(planned.dv) + 0.01;
  if (!same) {
    const par = ship.soi;
    const ps = par === 'sun' ? { x: 0, z: 0, vx: 0, vz: 0 } : bodyState(par, ship.t, {});
    const q = coastRel(par, ship.x - ps.x, ship.z - ps.z, ship.vx - ps.vx, ship.vz - ps.vz, ship.t, Math.max(0, at - ship.t));
    const v = Math.hypot(q.vx, q.vz) || 1;
    const k = (v + p.dv) / v;
    const pa = par === 'sun' ? { x: 0, z: 0, vx: 0, vz: 0 } : bodyState(par, Math.max(ship.t, at), {});
    const start = { t: Math.max(ship.t, at), x: q.x + pa.x, z: q.z + pa.z, vx: q.vx * k + pa.vx, vz: q.vz * k + pa.vz, soi: par };
    const horizon = Math.max((p.arrive || 0) * 1.15 + 60, par === 'sun' ? 3200 : 400) * Math.max(1, game.mode.pathScale);
    plannedView.setPrediction(predict(start, { seconds: Math.min(horizon, 6000), maxPoints: 320 }));
    planned = { target, at, dv: p.dv, frozen: false };
  }
  plannedView.setVisible(true);
}

function updateBurnCue(states, thrust) {
  xfer = null;
  aimHelp = null;
  landingHelp = null;
  // Nothing to fly during the ending (game.paused) or a cinematic.
  if (game.paused || game.cinematic) { setCue(null); return; }
  if (updateImpactCue()) return;
  if (updateEscapeCue(thrust)) return;
  if (updateCaptureCue(thrust)) return;
  if (updateLandingCue(thrust)) return;
  const target = activeTransferTarget();
  // A body, or a custom target an act registered (Act 1's satellite).
  const tb = target && (BODIES[target] || game.customTargets?.[target]);
  const planTarget = BODIES[target] ? target : tb;
  const the = target === 'moon' ? 'the Moon' : tb?.name;
  if (!tb || ship.landedOn || game.cinematic || ship.soi !== tb.parent) { setCue(null); return; }
  // The banner only on Easy and Medium; the panel on every mode.
  const cue = (kind, text) => setCue(cuesOn() ? kind : null, text);
  const theName = target === 'moon' ? 'the Moon' : tb.name;
  const accelNow = SHIP.thrust / (SHIP.dryMass + ship.fuel + ship.cargo);
  const help = (phase, extra = {}) => {
    xfer = { phase, targetName: theName, auto: !!game.mode.autoAim, pilot: !!game.autopilot?.on, satellite: target === 'satellite', autoStop: game.mode.id !== 'hard' || !!game.autopilot?.on, accel: accelNow, ...extra };
  };
  // Already on a path that meets it SAFELY (not through the middle): coast.
  const c = game.prediction?.closest;
  // (Not the whole gravity zone: arriving beyond ~0.7 of it, braking at the
  // lowest point can't make an orbit that counts as captured.)
  // Also on course when the exact coast prediction arrives safely: from a
  // wide Jupiter orbit Europa is 700+ s away, past the dotted line's end, and
  // "not on course" sent her into a new correction after every coast
  // (Medium playtest: four burns, 0.8 t).
  // Every 2 s of sim; under time warp at most 4x a real second (at x64 it
  // ran every other frame, ~1 ms each, for an answer a coast never changes).
  if (!coastCheck || coastCheck.target !== target || (Math.abs(ship.t - coastCheck.t) > 2
    && (game.warpIndex === 0 || thrust > 0 || performance.now() - coastCheck.at > 250))) {
    const _tk = performance.now();
    coastCheck = { target, t: ship.t, at: performance.now(), p: planTransfer(ship, planTarget, { coastOnly: true }) };
    prof('plan-coast', _tk);
  }
  // ...but that model only knows the parent's pull: if the full prediction
  // passes through another body's gravity zone first (Medium playtest: the
  // path to Mars dipped back into Earth's), it isn't on course.
  const pred = game.prediction;
  // Only what happens BEFORE she arrives counts: a crash or another zone a
  // lap after the first pass at the target doesn't (she brakes at that pass),
  // and counting it flipped the cue "on course" / correction all the way in
  // (2026-10-05 lab, Jupiter to Europa).
  const chs = pred?.soiChanges || [];
  const tIn = chs.find((ch) => ch.to === target)?.t ?? Infinity;
  const tOut = chs.find((ch) => ch.from === target && ch.t > tIn)?.t ?? Infinity;
  const detour = (!!pred?.impact && pred.impact.t < tOut) || chs.some((ch) => ch.t < tIn && ch.to !== target && ch.to !== tb.parent && ch.to !== ship.soi);
  // Hysteresis: once on course, stay on course unless the arrival drifts
  // clearly out of the band (it flickered "on course" / "burn window in
  // 130 s" near the band's edge).
  const slack = onCourseTarget === target ? 0.15 : 0;
  const coastGood = !detour && planIsGood(coastCheck.p, planTarget, slack);
  // The dotted line's own closest pass counts too, but only a real one (not
  // where the line just ends), never on a detour or crash course, and with
  // the same give once on course. Without those it said "on course" and "not
  // on course" by turns all the way into Europa (2026-10-04 lab: 6 swaps in
  // the last 200 s, a correction burn between them).
  const lineGood = !detour && c && !c.atEnd && c.body === target && c.dist < tb.soi * 0.65 * (1 + slack)
    && c.dist > tb.radius * 1.4 * (1 - slack) && !(target === 'jupiter' && c.retro);
  const onCourse = coastGood || lineGood;
  onCourseTarget = onCourse ? target : null;
  if (onCourse) {
    if (burnPlan) burnPlan.latched = false; // Easy's booster stops here too
    // A burn that just got her on course: show its bar full, not "coast".
    if (thrust > 0 && burnPlan) help(burnPlan.delivered > burnPlan.dvTarget * 1.1 ? 'over' : 'full', { dvNeed: burnPlan.dvTarget, dvDone: burnPlan.delivered, along: burnPlan.along });
    else help('oncourse');
    cue(thrust > 0 ? 'stop' : 'good', thrust > 0 ? t('Let go of Space! You’re on your way.', 'Let go of Space! Coast.') : t(`On course for ${theName}. Coast!`, 'On course. Coast!'));
    return;
  }

  // A burn in progress: deliver the speed change that was frozen when the
  // window opened, then stop. (Re-planning every moment of a burn made the
  // banner flip between "BURN NOW" and "window in 1 s": a low-orbit burn is
  // smeared over seconds, so each re-plan saw a slightly different window.)
  if (burnPlan && burnPlan.target !== target) burnPlan = null;
  if (burnPlan) {
    burnPlan.seenAt = ship.t; // the burn computer only acts while this cue is live
    const left = burnPlan.dvTarget - burnPlan.delivered;
    game.aimHint = burnPlan.along ? 'prograde' : 'retrograde';
    const bar = { dvNeed: burnPlan.dvTarget, dvDone: burnPlan.delivered, along: burnPlan.along };
    if (left <= 0.001) { // the burn computer delivers it exactly (Hard: she lets go)
      if (thrust > 0) {
        help(burnPlan.delivered > burnPlan.dvTarget * 1.1 ? 'over' : 'full', bar);
        cue('stop', t('Let go of Space! Watch the dotted line.', 'Let go of Space! Coast.'));
        return;
      }
      // Coast out to half-way before offering any correction: corrections
      // from a fast low orbit smear and miss too, and chaining them there sent
      // her out of Earth's pull in playtest. Mid-course, a small nudge is accurate.
      const pr = burnPlanParentDist();
      coastPhase = { target, untilR: (pr + tb.orbit) / 2, untilT: ship.t + 60 };
      burnPlan = null;
      transferPlan = null; planJob = null;
      planLog('burn done');
      help('coast');
      cue('good', t(`Coast. Watch the dotted line reach ${the}.`, `Coast. Watch the line reach ${the}.`));
      return;
    }
    if (ship.t - burnPlan.startT <= burnPlan.maxT) {
      help('burn', { ...bar, latched: !!burnPlan.latched });
      cue('burn', game.mode.autoAim && !touch.enabled
        ? t('BURN NOW! Tap Space to start the booster.', 'BURN NOW! Tap Space.')
        : t(`BURN NOW! ${burnPlan.along ? 'Point along your path' : RETRO()}, hold Space`, `BURN NOW! ${burnPlan.along ? 'Point forward' : RETRO()}, hold Space`));
      return;
    }
    burnPlan = null; // window missed: find the next one
    transferPlan = null; planJob = null;
    planLog('window missed');
  }

  if (coastPhase && coastPhase.target !== target) coastPhase = null;
  if (coastPhase) {
    const r = burnPlanParentDist();
    const outward = tb.orbit > coastPhase.untilR;
    const reached = outward ? r >= coastPhase.untilR : r <= coastPhase.untilR;
    // Cap on the wait: a trip between planets takes thousands of seconds, a
    // trip to a moon one or two hundred. With 3000 s for a moon too, a
    // correction after a missed Moon coasted ~3000 s saying "watch your
    // dotted line reach the Moon" while it didn't (autopilot playtest).
    const coastCap = tb.parent === 'sun' ? 3000 : 400;
    if (!reached && ship.t < coastPhase.untilT + coastCap) {
      help('coast');
      cue('good', t(`Coast. Watch the dotted line reach ${the}.`, `Coast. Watch the line reach ${the}.`));
      return;
    }
    coastPhase = null;
  }

  // Plan against the orbit she's actually on (transferPlanner.js). It costs
  // ~40 ms, so it reruns every 2 s, or 4x a second while she's burning or the
  // window is close (the remaining burn shrinks as she burns).
  const now = performance.now();
  const lastTau = transferPlan && transferPlan.p ? transferPlan.p.tau - (ship.t - transferPlan.simT) : Infinity;
  // Replan on the SIM clock while burning or close to the window (the burn
  // is measured in sim seconds, and under warp or a slow frame real time
  // lags behind), otherwise every 2 s of real time.
  const simSince = transferPlan ? ship.t - transferPlan.simT : Infinity;
  const due = !transferPlan || (thrust > 0 || lastTau < 20 ? simSince > 0.2 : now - transferPlan.at > (lastTau > 120 ? 4000 : 2000) || simSince > Math.max(30, lastTau / 4));
  // A search for a coast she is no longer on is no use: she burned, was
  // towed, or the cue was off for a while (a3_depart waits for the shield)
  // and the half-done search picked a window for where she had been.
  if (planJob && (planJob.target !== target || !sameCoast(planJob.snap))) planJob = null;
  const prev = transferPlan && transferPlan.target === target ? transferPlan.p : null;
  // The window stays OPEN from just before it until the burn could have
  // finished, plus a grace period, whether or not the engine is firing yet:
  // on Easy the auto-aim holds the engine while it turns the ship, and the
  // window used to "pass" during that turn (playtest: a 0.4 s Moon burn).
  const inWindow = prev && planIsGood(prev, planTarget) && lastTau < 2
    && lastTau > -(Math.abs(prev.dv) / accelNow) - 3;
  if (inWindow && (due || planJob)) {
    // While burning in the window, a quick re-check of the remaining burn
    // (a few ms, so it runs straight away).
    planJob = null;
    const _tq = performance.now();
    transferPlan = { at: now, simT: ship.t, target, p: planTransfer(ship, planTarget, { quick: true, dvHint: prev.dv, maxTau: lastTau }) };
    if (!planIsGood(transferPlan.p, planTarget)) planLog('quick failed', { lastTau: +lastTau.toFixed(2), dv: prev.dv, got: transferPlan.p && { tau: transferPlan.p.tau, dv: transferPlan.p.dv, peri: transferPlan.p.peri, miss: transferPlan.p.miss, blocked: transferPlan.p.blocked } });
    prof('plan-quick', _tq);
  } else if (planJob) {
    // A full search already under way: another slice of it.
    const _tj = performance.now();
    runPlanJob();
    prof('plan-slice', _tj);
  } else if (!transferPlan || transferPlan.target !== target || due) {
    const p = prev && planIsGood(prev, planTarget) && lastTau > 0
      // Track the good plan we have (quick); only search afresh if it stops working.
      ? (() => { const _ta = performance.now(); const r = planTransfer(ship, planTarget, { around: { tau: lastTau, dv: prev.dv } }); prof('plan-around', _ta); return r; })()
      : null;
    if (p && planIsGood(p, planTarget)) transferPlan = { at: now, simT: ship.t, target, p };
    else {
      planLog('search', {
        target, had: prev ? { at: +(transferPlan.simT + prev.tau).toFixed(1), dv: prev.dv, good: planIsGood(prev, planTarget), lastTau: +lastTau.toFixed(1) } : null,
        tracked: p ? { at: +(ship.t + p.tau).toFixed(1), dv: p.dv, peri: p.peri, miss: p.miss, blocked: p.blocked, retro: p.retro } : null,
      });
      // The full search for the next window, spread over a few frames
      // (item 9: in one go it froze the picture for 50-150 ms every 2-4 s).
      planJob = { target, simT: ship.t, snap: { ...ship }, it: planTransferSteps(ship, planTarget, { clock: () => ship.t }) };
      runPlanJob();
    }
  }
  // Safety net: a flyby or an over-long burn can leave her escaping the Sun
  // altogether. Get her back on a closed orbit first, then plan.
  if (tb.parent === 'sun') {
    const oe = orbitElements(ship);
    // "Barely bound" counts too: an orbit reaching 400,000 u is no use, and
    // the planner's single burn can't fix it. Brake until the far point is
    // within reach of the target's orbit.
    if (!oe.bound || oe.apoapsis > Math.max(tb.orbit * 1.6, oe.periapsis * 1.05)) {
      game.aimHint = 'retrograde';
      help('fix', { along: false });
      cue('stop', !oe.bound
        ? t('Too far! Point against your motion, hold Space.', 'Too far! Face back, hold Space.')
        : t(`Past ${the}! Point against your motion, hold Space.`, 'Too far! Face back, hold Space.'));
      return;
    }
  }
  const p = transferPlan && transferPlan.target === target ? transferPlan.p : null;
  if (!p) { help('search'); cue(null); return; }
  if ((p.miss > tb.soi * 2 || (p.peri ?? p.miss) < tb.radius) && thrust > 0) {
    // Mid-burn and the plan no longer works: stop rather than flash
    // "looking for a path" at a child whose thumb is on W.
    help('full');
    cue('stop', t('Let go of Space! Wait for the window.', 'Let go! Wait for green sign.'));
    return;
  }
  if (!(thrust > 0) && !planIsGood(p, planTarget)) {
    // No single burn in the search window gets there yet. Say so honestly
    // rather than showing the least-bad option as if it were a plan.
    help('search');
    cue('wait', t(`Looking for a path to ${the}. Keep coasting.`, `Looking for ${the}. Coast and wait.`));
    return;
  }
  const tau = p.tau - (ship.t - transferPlan.simT);
  // The best plan needs no burn at all (she meets it a lap or two from now):
  // that's "on course", not a countdown to a burn of nothing. (Hard playtest:
  // "Burn window in 717 s" kept sliding while she coasted past the Moon.)
  if (Math.abs(p.dv) < 0.02) {
    help('oncourse');
    cue(thrust > 0 ? 'stop' : 'good', thrust > 0 ? t('Let go of Space! You’re on your way.', 'Let go of Space! Coast.') : t(`On course for ${theName}. Coast!`, 'On course. Coast!'));
    return;
  }
  const burnTime = Math.abs(p.dv) / accelNow;
  const along = p.dv >= 0;
  game.aimHint = along ? 'prograde' : 'retrograde';

  // In the window: burn until the planned change is used up. The burn isn't
  // instant, so it starts half a burn early.
  if (tau <= burnTime * 0.5 + 0.3) {
    burnPlan = { target, dvTarget: Math.abs(p.dv), along, delivered: 0, startT: ship.t, maxT: burnTime * 2 + 6, seenAt: ship.t };
    help('burn', { dvNeed: burnPlan.dvTarget, dvDone: 0, along });
    cue('burn', game.mode.autoAim && !touch.enabled
      ? t('BURN NOW! Tap Space to start the booster.', 'BURN NOW! Tap Space.')
      : t(`BURN NOW! ${along ? 'Point along your path' : RETRO()}, hold Space`, `BURN NOW! ${along ? 'Point forward' : RETRO()}, hold Space`));
    return;
  }
  // Close to the window: drop out of warp for her, so she can't fly past it.
  // (The autopilot paces the warp itself, slowing it step by step as the
  // window nears: dropping to 1x at 45 s left a real screen idling for most
  // of a minute before every burn.)
  if (tau < 45 && game.warpIndex > 0 && !game.autopilot?.on) {
    game.warpIndex = 0;
    // (No toast: the countdown is already on screen - lead: no repeated messages.)
  }
  const wait = Math.ceil(tau);
  help(tau < 20 ? 'point' : 'wait', { tau, dvNeed: Math.abs(p.dv), dvDone: 0, along });
  cue('wait', tau > 100
    ? t(`Burn window in ${wait} s. Use time warp.`, `Wait ${wait} s. Use time warp.`)
    : t(`Burn in ${wait} s. Point ${along ? 'along your path' : 'backwards'}.`, `Get ready: ${wait} s. ${along ? 'Point forward' : 'Face back'}.`));
}

// --- loop ---------------------------------------------------------------------------

let predictorClock = 0;
let predSnap = null; // the ship when the last prediction was made (see sameCoast)
const _scA = {}; const _scB = {};
/** Is she still on the coast `s` (a ship snapshot) was on: no burn, no jump? */
function sameCoast(s) {
  if (!s || s.soi !== ship.soi || ship.landedOn) return false;
  const b0 = bodyState(s.soi, s.t, _scA); const b1 = bodyState(s.soi, ship.t, _scB);
  const q = coastRel(s.soi, s.x - b0.x, s.z - b0.z, s.vx - b0.vx, s.vz - b0.vz, s.t, ship.t - s.t);
  return Math.hypot(q.x - (ship.x - b1.x), q.z - (ship.z - b1.z)) < 0.5 + 1e-4 * Math.hypot(q.x, q.z);
}
let rewindClock = 0;
let saveClock = 0;
let last = performance.now();
let warpState = { warpAllowed: true, reason: null };
let tutorialAspect = 0;
let practiceScale = 1;
let practiceStep = null;
let practiceBoost = 0;
let practicePlume = 0;
let practicePressed = false;
let practiceShots = 0;
let practiceTurn = false;
let turnHeld = false;
let previousAim = null;
let previousAimTime = 0;
let practiceTouch = false;

let firstBurnHeading = null;
let wasFiring = false;
function swipeHint(step) {
  if (step === 'a1_arrive') return 'Tap Burn. Hold the right side to turn clockwise. Lift to stop.';
  if (step === 'a1_orbit') return 'Hold to face backward. Lift, then tap Burn.';
  return 'Hold left or right to turn. Lift to stop.';
}
const practiceHint = document.createElement('div');
practiceHint.className = 'sp-practice-hint';
practiceHint.hidden = true;
document.body.appendChild(practiceHint);

// Keep physics substeps unchanged. Count foreground time separately so
// slower rendering does not stretch a ten-second tutorial into a long wait.
document.addEventListener('visibilitychange', () => { last = performance.now(); });
function frame(now) {
  const elapsed = Math.max(0, (now - last) / 1000);
  const realDt = Math.min(0.1, elapsed);
  last = now;
  tick(realDt, true, Math.min(elapsed, 1));
  requestAnimationFrame(frame);
}

/** One frame of everything. Split from frame() so tests can drive it by hand. */
/** Debug: worst time per part of the frame since the last reset (window.__space.prof). */
game.prof = {};
function prof(name, t0) {
  const d = performance.now() - t0;
  const e = game.prof[name] || (game.prof[name] = { max: 0, total: 0, n: 0 });
  if (d > e.max) { e.max = d; e.at = `${game.missions?.step?.id} t=${Math.round(ship.t)}`; }
  e.total += d; e.n++;
}

function tick(realDt, render = true, practiceDt = realDt) {
  // F / the button: everything stops where it is until she says carry on.
  freeze.update();
  const detailsPaused = !activeScene && !game.cinematic && hud.root.classList.contains('flight-details-open');
  if (detailsPaused || game.detailsPaused) controls.clearHeld();
  game.detailsPaused = detailsPaused;
  if (detailsPaused) {
    game.firing = false;
    shipView.setThrottle(0);
    return;
  }
  // Real seconds played, for the end card (saved with the stats).
  if (!game.paused && !game.frozen && realDt < 1) { game.stats = game.stats || {}; game.stats.played = (game.stats.played || 0) + realDt; }
  if (activeScene) {
    hud.root.classList.remove('guided-descent');
    // Flight is frozen while a mini-scene runs: no physics, no warp, and the
    // solar system simply waits for her to climb back aboard.
    const input = controls.sample();
    game.kidSteering = false; // on foot or in a mini-scene: not flying
    const mouse = controls.takeMouse();
    const dragWalk = touch.enabled && (activeScene.onFoot || IS_CH6 || IS_CH7);
    if (dragWalk && mouse.touch && !activeScene.looking) {
      mouse.dx = mouse.dy = 0;
      const distance = Math.hypot(mouse.walkX, mouse.walkY);
      if (!modalOpen && distance >= 8) {
        const speed = Math.min(0.8, 0.32 + distance / 100);
        input.turn = mouse.walkX * speed / distance;
        input.thrust = -mouse.walkY * speed / distance;
      }
    }
    // The view button names the walk's own view while she walks (instruments.js).
    hud.instruments.setCameraLabel(activeScene.toggleView ? activeScene.viewLabel || t('Change view', 'Change view') : null, activeScene.view === 'close');
    // Walking (or a drag) is her playing too: the words wait until she stops (readGate).
    if (input.thrust || input.turn || input.strafe || input.steady || (mouse.dragging && (mouse.dx || mouse.dy))) noteInput();
    activeScene.tick(realDt, input, modalOpen ? { dx: 0, dy: 0, wheel: 0, dragging: false } : mouse, modalOpen);
    missions.tickCalm(realDt, modalOpen || game.paused || game.frozen);
    touch.update({ onFoot: true, cinematic: dragWalk || !!activeScene.touchPanels, autoAim: game.mode.autoAim, ringRun: !!activeScene.ringRun, closeFollow: activeScene.view === 'close' });
    // On foot the flight panels and switches go (hud.css, body.sp-on-foot); the mission card and toasts stay.
    document.body.classList.toggle('sp-on-foot', !!activeScene.onFoot);
    // Ring Run needs a stable view for aiming. Render its opaque scene directly
    // to avoid intermittent black frames in the multisample/bloom path.
    if (render) {
      if (activeScene.ringRun) renderer.render(activeScene.scene, activeScene.camera);
      else composer.render();
    }
    return;
  }

  const input = controls.sample();
  const paused = modalOpen || game.paused || game.frozen;
  const mouse = controls.takeMouse();
  const swipe = touch.enabled;
  const assisted = game.mode.id === 'easy' || game.mode.id === 'medium';
  const landing = swipe && assisted && game.landTarget === ship.soi && !ship.landedOn && !game.cinematic && !game.autopilot?.on;
  const rendezvous = swipe && assisted && game.transferTarget === 'satellite' && !game.autopilot?.on;
  if (landing) game.warpIndex = 0;
  const skyHold = swipe && mouse.touch && mouse.dragging && !landing;
  if (swipe && mouse.touch) { mouse.dx = mouse.dy = 0; mouse.dragging = false; }
  if (mouse.dragging && (mouse.dx || mouse.dy)) noteInput();
  const manualTurn = skyHold && !paused && !game.cinematic && !ship.landedOn &&
    !game.autopilot?.on && game.warpIndex === 0 && !input.steady;
  if (manualTurn) {
    // Each half of the sky turns in one direction. Ease in for fine adjustments.
    if (!turnHeld) ship.angVel = 0;
    input.turn = mouse.side;
    ship.angVel = Math.max(-1.35, Math.min(1.35, ship.angVel));
  } else if (turnHeld) {
    ship.angVel = 0;
  }
  turnHeld = !!manualTurn;
  // Is she steering by hand right now? Questions wait until she has let go
  // for a while (missions.js, QUIET_S); the autopilot's own key presses don't count.
  game.kidSteering = !game.autopilot?.on && !ship.landedOn && !game.cinematic
    && !!(input.thrust || input.turn || input.strafe || input.fire);
  if (game.kidSteering) noteInput();

  // Easy's booster during a transfer burn: one tap of Space starts it and it
  // runs until the planned push is done (the burn computer stops it); S
  // stops it early. Lead request: Easy should be start/stop only.
  const liveBurn = burnPlan && ship.t - (burnPlan.seenAt ?? -Infinity) < 0.5 ? burnPlan : null;
  // Space fires the main engine too (lead 2026-10-07), like W.
  const earlyEarthTutorial = !game.autopilot?.on && ['a1_arrive', 'a1_float', 'a1_orbit'].includes(game.missions?.step?.id);
  const tutorialStep = earlyEarthTutorial ? game.missions.step.id : null;
  const practicing = earlyEarthTutorial && !game.cinematic && ship.soi === 'earth';
  const showHint = practicing && !paused;
  if (practiceHint.hidden === showHint) practiceHint.hidden = !showHint;
  if (practicing !== document.body.classList.contains('earth-practice')) document.body.classList.toggle('earth-practice', practicing);
  const pressed = input.fire || input.thrust > 0;
  if (tutorialStep !== practiceStep) {
    const instruction = game.missions.step?.objective || '';
    practiceHint.textContent = swipe ? swipeHint(tutorialStep) : instruction;
    practiceTouch = swipe;
    practiceStep = tutorialStep;
    practiceBoost = practiceShots = 0;
    practicePlume = 0;
    practiceTurn = false;
    firstBurnHeading = null;
    game.practiceDone = false;
  }
  if (practicing && practiceTouch !== swipe) {
    practiceTouch = swipe;
    practiceHint.textContent = swipe ? swipeHint(tutorialStep) : game.missions.step.objective;
  }
  // A retry is available only while the nose points against motion.
  // Recheck on every frame, including the frame the child taps Burn.
  const brakeRetry = practicing && tutorialStep === 'a1_orbit' && !game.practiceDone && practiceShots >= 2;
  const velocity = brakeRetry ? relativeSpeed(game.states) : null;
  const brakeReady = brakeRetry && practiceTurn &&
    velocity.vx * Math.cos(ship.angle) + velocity.vz * Math.sin(ship.angle) < -0.5 * velocity.speed;
  if (!practicing || paused) { practiceBoost = 0; practicePlume = 0; }
  else if ((input.tapped || (pressed && !practicePressed)) && (practiceShots < 2 || brakeReady) && ship.fuel > 0) {
    // Two small impulses per exercise. Holding Space never becomes a continuous burn.
    practiceShots++;
    firstBurnHeading ??= ship.angle;
    practiceBoost = 0.27;
    practicePlume = 0.5;
    const v = relativeSpeed(game.states);
    const along = v.vx * Math.cos(ship.angle) + v.vz * Math.sin(ship.angle);
    if (tutorialStep === 'a1_orbit' && practiceTurn && along < -0.5 * v.speed) game.practiceDone = true;
    practiceHint.textContent = along < -0.5 * v.speed ? 'Braking! Your rocket slows down.'
      : along > 0.5 * v.speed ? (swipe ? 'Boost! Hold right to turn clockwise. Lift to stop.' : 'Boost! Now turn around with the arrows.')
        : 'Sideways push! Watch your path bend.';
    if (swipe && tutorialStep === 'a1_arrive' && !game.practiceDone) practiceHint.textContent = 'Hold right to turn clockwise. Lift to stop.';
    else if (practiceShots === 2) practiceHint.textContent = along < -0.5 * v.speed ? 'Braking! Now watch your speed.' : 'Two boosts done. Watch your path!';
  } else if (input.turn && !practiceTurn) {
    practiceTurn = true;
    if (swipe && tutorialStep === 'a1_arrive' && firstBurnHeading === null) {
      practiceHint.textContent = 'Lift your finger. Tap Burn first, then turn around.';
    } else if (practiceShots < 2) {
      practiceHint.textContent = swipe && tutorialStep === 'a1_arrive' ? 'Lift to stop when you face backward.' : 'Turning changes your aim. Fire backward to brake!';
    }
  }
  if (practicing && !paused) {
    if (tutorialStep === 'a1_arrive' && !game.practiceDone && practiceTurn && firstBurnHeading !== null) {
      // Crossing into the opposite cone is a flip. A brief key tap isn't.
      game.practiceDone = Math.cos(ship.angle - firstBurnHeading) < -0.7;
      if (game.practiceDone) practiceHint.textContent = 'Turn complete! Watch your path.';
    }
    if (tutorialStep === 'a1_float') game.practiceDone = practiceTurn;
    if (brakeRetry) {
      practiceHint.textContent = brakeReady ? (swipe ? 'Tap Burn now to brake!' : 'Press Space now to brake!') : 'Turn against your path to try braking again.';
    }
  }
  if (practicePlume > 0) practicePlume = Math.max(0, practicePlume - realDt);
  practicePressed = pressed;
  const flyThrust = earlyEarthTutorial ? Number(practiceBoost > 0) : ((input.fire || (swipe && input.tapped)) && input.thrust >= 0 ? 1 : input.thrust);
  let wantThrust = flyThrust;
  // A held button can span the window. Block fresh thrust while waiting or coasting.
  if (swipe && assisted && !game.autopilot?.on && !earlyEarthTutorial && !landing && xfer?.phase !== 'fix' &&
      (rendezvous || xfer) && (!liveBurn || xfer?.phase !== 'burn')) wantThrust = 0;
  if (liveBurn && game.mode.autoAim && !paused && !swipe) {
    if (flyThrust > 0) liveBurn.latched = true;
    if (flyThrust < 0 || liveBurn.dvTarget - liveBurn.delivered <= 0.001) {
      if (liveBurn.latched && flyThrust < 0) wantThrust = 0; // S = stop, not reverse
      liveBurn.latched = false;
    }
    if (liveBurn.latched) wantThrust = 1;
  }
  // Fuel gate: an empty tank means no main engine (RCS still turns her).
  let thrust = ship.fuel > 0 ? wantThrust : 0;
  // Just landed, still holding W from the braking: no hop back up. Lead: on
  // the Moon the walk was loading while W lifted her off again, so the
  // banner said her path hit the Moon over the whole walk. Liftoff is for
  // the liftoff step (escape); a step with nothing to fly keeps her parked.
  if (ship.landedOn && thrust > 0 && !game.escapeStep
    && (game.landTarget === ship.landedOn || (!game.transferTarget && !game.captureTarget && !game.landTarget))) thrust = 0;
  const physInput = { thrust, turn: input.turn, strafe: earlyEarthTutorial ? 0 : input.strafe, precision: input.precision, steady: earlyEarthTutorial ? false : input.steady };
  // Gentle thrusters while capturing at a small moon: full thrust there
  // changes her speed by 4 u/s every second, and the whole "in orbit" range
  // is under 1 u/s wide (playtest, Europa). Landing keeps full thrust (she
  // needs it to beat gravity).
  if (game.captureTarget && ship.soi === game.captureTarget && BODIES[game.captureTarget].gm <= 500) physInput.precision = true;
  let aimAngle = aimHeading(game.states);
  let brakeDemand = 0;
  if (landing) {
    const body = game.states[ship.soi] || bodyState(ship.soi, ship.t);
    const dx = ship.x - body.x, dz = ship.z - body.z;
    const r = Math.hypot(dx, dz), ux = dx / r, uz = dz / r;
    const vx = ship.vx - body.vx, vz = ship.vz - body.vz;
    const down = -(vx * ux + vz * uz);
    const altitude = Math.max(0, r - BODIES[ship.soi].radius);
    // Cancel sideways drift first, then trim only the excess sink speed.
    // A total-speed floor could prevent the first burn in a circular orbit.
    const sink = Math.min(2.15, Math.hypot(ship.safeLandingSpeed * 0.48, Math.sqrt(altitude * 0.65)));
    const trim = Math.max(0, down - sink);
    const sideways = -vx * uz + vz * ux;
    brakeDemand = Math.hypot(sideways, trim);
    if (Math.abs(sideways) < 0.35) {
      // Once drift is small stay upright. Turning after tiny sideways errors
      // used to spin the ship just when full braking was needed.
      aimAngle = Math.atan2(uz, ux);
      brakeDemand = trim > 0.015 ? trim : 0;
    } else {
      aimAngle = Math.atan2(uz * trim - ux * sideways, ux * trim + uz * sideways);
    }
    game.aimHint = aimAngle;
    if (!brakeDemand) physInput.thrust = 0;
  }
  // Easy, on a transfer: the ship steers itself (no Space needed) until she
  // touches A or D herself.
  const xferSteer = !!xfer && ['wait', 'point', 'burn', 'fix'].includes(xfer.phase) && input.turn === 0;
  // Not under time warp (lead: "the ship rotates and it's disorienting"):
  // her path turns a full circle in a second or two at x16-x64, and keeping
  // the nose on it spun the ship - and the camera behind it - round and round.
  // She holds her attitude while warping; no burn can happen then anyway.
  const landSteer = landSteerOn() && input.turn === 0;
  aimToggle.update(!!manualTurn);
  let aimHoldFlame = false;
  // Track the moving burn vector, including between burns. Manual input
  // temporarily wins. Keep the hands-on Earth lesson and other chapters intact.
  const guidedFlight = (swipe || !OUTER || IS_CH5) && !game.autopilot?.on;
  const tracking = guidedFlight ? !input.turn && !game.cinematic && !paused :
    (game.mode.autoAim || landSteer) && (input.steady || xferSteer || landSteer);
  if (!earlyEarthTutorial && tracking && (landing || !game.manualAim) && game.warpIndex === 0 &&
      aimAngle !== null && !ship.landedOn) {
    const err = Math.atan2(Math.sin(aimAngle - ship.angle), Math.cos(aimAngle - ship.angle));
    const dt = ship.t - previousAimTime;
    const change = previousAim === null ? 0 : aimAngle - previousAim;
    const rate = dt > 0 && dt < 0.3 ? Math.atan2(Math.sin(change), Math.cos(change)) / dt : 0;
    const targetRate = Math.abs(rate) < 1.2 ? rate : 0;
    previousAim = aimAngle;
    previousAimTime = ship.t;
    const torque = guidedFlight ? err * 5 + (targetRate - ship.angVel) * 2.7 : err * 3 - ship.angVel * 1.4;
    physInput.turn = Math.max(-1, Math.min(1, torque));
    if (landing || (rendezvous && !game.manualAim)) {
      const maxTurn = realDt * 3.2;
      ship.angle += Math.max(-maxTurn, Math.min(maxTurn, err));
      ship.angVel = physInput.turn = 0;
    }
    physInput.steady = false;
    if (Math.abs(err) > (landing ? 0.33 : guidedFlight ? 0.14 : 0.45) && physInput.thrust > 0) {
      physInput.thrust = 0;
      aimHoldFlame = !guidedFlight;
    }
  } else {
    previousAim = null;
  }
  // Easy and Medium landings: the engine only ever BRAKES. Holding W too long
  // used to stop her and then push her back up and forward, away from the
  // ground (lead: "we should not let the spacecraft go in the forward
  // direction"). It cuts out the moment the push would stop opposing her
  // motion (or she's all but stopped); gravity takes over and W works again
  // as soon as there is falling to brake.
  if (!landing && physInput.thrust > 0 && (game.mode.id === 'easy' || game.mode.id === 'medium') && !ship.landedOn
    && performance.now() - (game.landingAt || 0) < 300) {
    const b = game.states?.[ship.soi];
    if (b) {
      const vx = ship.vx - b.vx; const vz = ship.vz - b.vz;
      const along = vx * Math.cos(ship.angle) + vz * Math.sin(ship.angle);
      // ...and only down to a comfortable sink speed (60% of the safe limit):
      // braking all the way to a hover left a W-holding child floating for
      // minutes (play-test: 10 u up after 57 s, a quarter of the tank gone).
      const sinkFloor = landingHelp?.falling && landingHelp.limit ? landingHelp.limit * 0.6 : 0.15;
      if (along >= 0 || Math.hypot(vx, vz) < sinkFloor) physInput.thrust = 0;
    }
  }

  // A cued transfer burn: the engine stops itself when the planned speed
  // change is done (see stepWorld's burn computer).
  // Only while the transfer cue is showing this burn: a finished plan left
  // behind when another cue took over cut the engine during the Moon capture.
  // On Hard (no cues) nothing stops the engine: the budget is endless and
  // only MEASURES the push, for the transfer panel's bar.
  if (burnPlan && physInput.thrust > 0 && ship.t - (burnPlan.seenAt ?? -Infinity) < 0.5) {
    // Easy and Medium stop at the planned impulse. Hard keeps manual control.
    const autoStop = assisted || !!game.autopilot?.on;
    physInput.burnBudget = { remaining: autoStop ? burnPlan.dvTarget - burnPlan.delivered : Infinity, aim: aimAngle };
  }

  if (!paused) {
    // Safe to warp closer in: a bound orbit round the body she's circling,
    // lowest point over 1.4 radii (her starting orbit is 1.6), and no crash
    // on her dotted path.
    let safeBody = null;
    if ((game.warpIndex > 0 || rendezvous) && ship.soi !== 'sun' && !ship.landedOn && !game.prediction?.impact) {
      const oeW = orbitElements(ship);
      if (oeW.bound && oeW.periapsis > BODIES[ship.soi].radius * 1.4) safeBody = ship.soi;
    }
    const pathClear = !ship.landedOn && !!game.prediction && !game.prediction.impact;
    const _ts = performance.now();
    const landingPace = game.mode.id === 'easy' ? 0.38 : 0.56;
    const paceDt = realDt * FLIGHT_PACE * (landing ? landingPace : slowMoNow() ? SLOW_MO : 1);
    if (landing && physInput.thrust > 0) physInput.burnBudget = {remaining: brakeDemand, aim: aimAngle};
    if (practiceBoost > 0) physInput.burnBudget = { remaining: practiceBoost, aim: null };
    const fuelBeforeStep = ship.fuel;
    // Holding through a satellite countdown skips the long wait. Leave
    // the selected time scale unchanged and return to 1x before aiming.
    const skipWait = rendezvous && !game.manualAim && flyThrust > 0 && game.warpIndex === 0 &&
      safeBody === 'earth' && (xfer?.phase === 'wait' || xfer?.phase === 'point') && xfer.tau > 6 && !physInput.thrust;
    const res = stepWorld(ship, physInput, paceDt, skipWait ? 16 : WARP_LEVELS[game.warpIndex], { warpSafeRadii: skipWait ? 1.4 : WARP_SAFE_RADII * game.mode.warpSafeScale, safeBody, pathClear, target: game.target, autopilot: !!game.autopilot?.on, boost: !!game.warpBoost, cruise: OUTER, autopilotWarpMax: game.autopilotWarpMax });
    prof('step', _ts);
    if (practiceBoost > 0) practiceBoost = Math.max(0, practiceBoost - res.dvUsed);
    if (burnPlan && physInput.burnBudget && res.dvUsed) burnPlan.delivered += res.dvUsed;
    game.firing = physInput.thrust > 0 && !ship.landedOn; // debug: lab/xferwatch.js
    const burning = game.firing && !game.cinematic && ship.fuel < fuelBeforeStep;
    if (burning) audio.flightBurn(!wasFiring);
    wasFiring = burning;
    warpState = res;
    if (!res.warpAllowed && game.warpIndex > 0) {
      game.warpIndex = 0;
      // Say why. The HUD's reason line clears on the very next frame (warp 1
      // is always allowed), so a refused key press used to look like a
      // broken key.
      if (ship.t - (game._warpRefusedAt ?? -Infinity) > 4 && !game.autopilot?.on) {
        game._warpRefusedAt = ship.t;
        const why = game.prediction?.impact
          ? t('Time warp is off: your dotted path hits something. Fix your path first.', 'No fast time now: your path crashes. Fix it first.')
          : t(`Time warp is off: ${res.reason}.`, `No fast time now: ${res.reason}.`);
        hud.toast(why, { kind: 'warn', ms: 3000 });
      }
    }
    handlePhysicsEvents(res.events);
    checkLost();
    rewindClock += realDt;
    saveClock += realDt;
    if (saveClock > 10) { saveClock = 0; missions.save(); }
    // Route for the ending: a point per 2 sim-seconds near bodies, sparser in cruise.
    const prevPt = game.route[game.route.length - 1];
    if (!prevPt || Math.hypot(ship.x - prevPt.x, ship.z - prevPt.z) > (ship.soi === 'sun' ? 60 : 4)) game.route.push({ x: ship.x, z: ship.z });
    if (rewindClock > 0.25) {
      // Never keep a snapshot from inside a body: rewinding to it would crash again.
      const sb = ship.soi !== 'sun' && !ship.landedOn ? BODIES[ship.soi] : null;
      const ss = sb && game.states[ship.soi];
      const embedded = ss && Math.hypot(ship.x - ss.x, ship.z - ss.z) < sb.radius + SHIP.collisionRadius;
      if (!embedded) rewind.push(ship);
      rewindClock = 0;
    }
  }

  const states = allStates(ship.t, game.states);
  // Easy / Medium: the blinking catch zone puts her straight on an orbit.
  catchZone.update(states, ship, realDt, paused);
  _origin.x = ship.x;
  _origin.z = ship.z;

  // Ship visuals.
  // Set the whole rotation, not just .y: a film that restores her ship with quaternion.copy (Ch5's
  // ending, replayed in Ch6's engine step) leaves Euler x and z at PI for a heading past 90 degrees,
  // and with those kept the ship is drawn mirrored: it turns against the chase camera (lead 2026-10-10:
  // "Ch6 says Behind the ship but it behaves like a free rotation").
  shipView.group.rotation.set(0, yawFor(ship.angle), 0);
  // Keep even a one-frame practice impulse visible without burning extra fuel.
  const displayThrust = practicing ? Math.max(physInput.thrust, Number(practicePlume > 0))
    : (aimHoldFlame ? 0.25 : physInput.thrust) * (input.precision ? 0.35 : 1);
  shipView.setThrottle(paused ? 0 : displayThrust);
  shipView.setTurn(paused ? 0 : input.turn);
  shipView.setPrecision(input.precision);
  _sunDir.set(-ship.x, 0, -ship.z).normalize();
  shipView.setSunDirection(_sunDir);
  shipView.update(realDt);
  // Aboard: her rocket is never drawn (cutscenes that show it again turn it back on, so this runs every frame).
  if (game.aboardStarship) placeAboard(paused, physInput.thrust);

  // Camera BEFORE the visuals: the lens flare, distance glows and atmosphere
  // rims all read the camera, so they must see this frame's position.
  // The chase camera stays straight behind her (lead, 2026-10-06). It used
  // to swing up to 55% of the way toward a nearby planet, so the view kept
  // turning by itself and left/right turns looked reversed.
  // Leaving a planet's system the camera stays behind her too (lead,
  // 2026-10-08: play is always seen from the girl and her rocket; only a
  // cutscene may cut away). The side map shows the orbit stretching out
  // instead (minimap.js, escape: true).
  // Time warp: the camera holds its direction (her path and the planet
  // beside her both sweep round once per orbit in a second or two). The
  // autopilot's turns are followed gently. Both ease back afterwards.
  const departure = game.departureView === 'earth' && !game.cinematic && flightCam.mode === 'chase';
  const wide = (practicing || game.cinematic?.earthOpening) && flightCam.mode === 'chase';
  if (wide && tutorialAspect !== camera.aspect) {
    flightCam.frameEarthTutorial(camera.aspect);
    tutorialAspect = camera.aspect;
  } else if (!wide && tutorialAspect) {
    if (flightCam.mode === 'chase') flightCam.resetZoom();
    tutorialAspect = 0;
  }
  flightCam.update({
    rocket: !game.aboardStarship,
    earth: wide || departure ? { x: states.earth.x - ship.x, z: states.earth.z - ship.z, departure } : null,
    dt: realDt, yaw: shipView.group.rotation.y,
    hold: game.warpIndex > 0, follow: game.autopilot?.on ? 0.9 : 2.4,
    mouse: modalOpen ? { dx: 0, dy: 0, wheel: 0, dragging: false } : mouse,
  });
  // Only the display model grows in overview. Physics remains in world units.
  if (wide || practiceScale !== 1) {
    const scale = Math.max(1, flightCam.distance * 0.085);
    practiceScale = wide ? scale : !game.cinematic && flightCam.mode === 'chase'
      ? Math.min(practiceScale, scale) : 1;
  }
  // Scale the model and its attached engine only. Keep world distances unchanged.
  const phone = swipe && Math.min(innerWidth, innerHeight) <= 540;
  if (!game.cinematic && !game.aboardStarship) {
    const phoneScale = phone ? (wide ? 0.76 : Math.min(0.52, 0.68 * camera.aspect)) : 1;
    const displayScale = departure
      ? camera.position.length() * (phone ? 0.065 : 0.105)
      : practiceScale * phoneScale;
    shipView.group.scale.setScalar(SHIP.flightScale * displayScale);
  }
  // Aboard, the chase view is of the starship. Before any cinematic takes over, so a
  // cutscene blends from it (not from her rocket's old view).
  if (game.aboardStarship) frameStarship(camera);
  if (landing) {
    // Side view with the surface below the ship, independent of its heading.
    const body = states[ship.soi];
    const dx = ship.x - body.x, dz = ship.z - body.z;
    const altitude = Math.max(0, Math.hypot(dx, dz) - BODIES[ship.soi].radius);
    const distance = Math.max(5, 2.7 * altitude);
    camera.up.set(dx, 0, dz).normalize();
    const offset = -0.15 * distance;
    camera.position.set(camera.up.x * offset, distance, camera.up.z * offset);
    camera.lookAt(camera.position.x, 0, camera.position.z);
    camera.updateMatrixWorld();
    shipView.group.scale.setScalar(SHIP.flightScale * distance * (phone ? 0.06 : 0.075));
  }
  // A cinematic (opening / ending) takes the camera over, blending from the
  // flight camera's pose it was just given.
  if (game.cinematic) game.cinematic.apply(realDt, camera, states);

  // Aim arrow (see aimHeading): placed ahead of the ship, flat on the plane.
  const aimA = !landing && game.mode.aimArrow && !ship.landedOn && !game.cinematic ? aimHeading(states) : null;
  aimArrow.visible = aimA !== null;
  if (aimA !== null) {
    const r0 = Math.max(0.9, flightCam.distance * 0.45);
    let r = r0;
    aimArrow.rotation.y = yawFor(aimA);
    // Close behind her (landings, the default chase) it sat at the screen
    // edge or right under the lens and filled a corner as a huge green wedge
    // (play-test): pull it in toward her until it is well inside the view,
    // and shrink it with its distance to the camera so it keeps one size.
    camera.updateMatrixWorld();
    for (let k = 0; k < 8; k++) {
      aimArrow.position.set(Math.cos(aimA) * r, 0, Math.sin(aimA) * r);
      _proj.copy(aimArrow.position).project(camera);
      if (_proj.z < 1 && Math.abs(_proj.x) < 0.7 && Math.abs(_proj.y) < 0.7) break;
      r *= 0.8;
    }
    const nearCam = Math.min(1, camera.position.distanceTo(aimArrow.position) / Math.max(1e-6, camera.position.length()));
    aimArrow.scale.setScalar(Math.max(0.12, flightCam.distance * 0.06) * nearCam * Math.sqrt(r / r0));
    aimArrow.material.opacity = 0.55 + 0.3 * Math.sin(performance.now() / 260);
  }

  // Zoomed out, the ship is sub-pixel: an orange arrow keeps her findable.
  shipBeacon.visible = !wide && flightCam.distance > 12 && !game.aboardStarship;
  shipBeacon.scale.setScalar(flightCam.distance * 0.035);
  shipBeacon.rotation.y = shipView.group.rotation.y;

  // Predicted path, a few times a second (it is the expensive bit).
  predictorClock -= realDt;
  if (predictorClock <= 0 && !ship.landedOn) {
    // Around Jupiter heading for one of its moons the transfer can take
    // 700-1000 s: show all of it so she can see the line reach the moon.
    const toMoon = ship.soi === 'jupiter' && BODIES[activeTransferTarget()]?.parent === 'jupiter';
    const horizon = (ship.soi === 'sun' ? 3200 : ship.soi === 'jupiter' ? (toMoon ? 1300 : 700) : 260) * game.mode.pathScale;
    // Under time warp on a plain coast the line is the same orbit, only
    // further along: it is worked out again when she has used 1.5% of it,
    // or after a second (she moved 13-50 s of flight between the old 0.2 s
    // refreshes at x64-x256: 1-4 ms each, spikes of 20+), and at once if
    // anything changed her path (sameCoast: a burn, a rewind, a tow).
    const keep = game.warpIndex > 0 && !(physInput.thrust > 0) && predSnap && predSnap.target === game.target
      && predSnap.horizon === horizon && ship.t - predSnap.t < horizon * 0.015 && ship.t >= predSnap.t
      && performance.now() - predSnap.at < 1000 && sameCoast(predSnap);
    if (!keep) {
      const _tp = performance.now();
      game.prediction = predict(ship, { seconds: horizon, maxPoints: 320, target: game.target });
      prof('predict', _tp);
      trajectory.setPrediction(game.prediction);
      predSnap = { t: ship.t, x: ship.x, z: ship.z, vx: ship.vx, vz: ship.vz, soi: ship.soi, target: game.target, horizon, at: performance.now() };
    }
    // Twice as often while the engine fires, so the line swings smoothly
    // onto the planned one instead of in jumps.
    predictorClock = physInput.thrust > 0 ? 0.1 : 0.2;
  }
  // Aboard, her predicted path (the line off the ship) is shown only on a step that
  // flies to a target (a transfer): the starship has no trail of its own to draw.
  trajectory.setVisible(!ship.landedOn && !game.cinematic?.hidePath && !(game.aboardStarship && !game.transferTarget));
  trajectory.update({ time: ship.t, origin: _origin, positions: states });

  const _tc = performance.now();
  updateBurnCue(states, physInput.thrust);
  prof('cue', _tc);
  updatePlannedPath();
  plannedView.update({ time: ship.t, origin: _origin, positions: states });
  if (xfer) {
    const want = aimHeading(states);
    if (guidedFlight) xfer.auto = !game.manualAim && !input.turn;
    xfer.err = want === null ? null : Math.atan2(Math.sin(want - ship.angle), Math.cos(want - ship.angle));
  }
  hud.transfer.update(paused || modalOpen ? null : xfer);
  if (aimHelp) {
    const want = aimHeading(states);
    const sv = ship.soi !== 'sun' && states[ship.soi];
    const mvx = ship.vx - (sv ? sv.vx : 0); const mvz = ship.vz - (sv ? sv.vz : 0);
    aimHelp.err = want === null ? null : Math.atan2(Math.sin(want - ship.angle), Math.cos(want - ship.angle));
    const m = Math.atan2(mvz, mvx);
    aimHelp.motion = want === null || Math.hypot(mvx, mvz) < 0.05 ? null : Math.atan2(Math.sin(want - m), Math.cos(want - m));
    aimHelp.auto = ((guidedFlight || game.mode.autoAim) && !game.manualAim && !input.turn) || !!game.autopilot?.on || landSteerOn();
  }
  aimDial.update(paused || modalOpen || xfer ? null : aimHelp);
  const _tb = performance.now();
  bodies.update({ dt: realDt, time: ship.t, positions: states, origin: _origin, camera });
  sky.update({ camera, sunDirection: _sunDir });
  belt.update({ dt: realDt, time: ship.t, origin: _origin, ship: { x: ship.x, z: ship.z }, camera });
  game.beltFx.update(realDt);
  const rel = relativeSpeed(states);
  // Dust is a SENSE of speed, not a speedometer: at a low-orbit 18 u/s the raw
  // number streaked the whole screen. A gentle curve keeps slow flight calm
  // and still lets real speed (and warp) read as fast.
  // A `calm` cutscene's camera floats free of the ship: no speed dust or warp streaks.
  const calm = !!game.cinematic?.calm;
  if (calm) _vel.set(0, 0, 0); else _vel.set(rel.vx, 0, rel.vz).multiplyScalar(0.3);
  dust.update({ dt: realDt, camera, velocity: _vel, warp: calm ? 1 : WARP_LEVELS[game.warpIndex] });

  prof('scene', _tb);
  const _tm = performance.now();
  missions.update(realDt, states, paused, practiceDt);
  prof('missions', _tm);

  // HUD.
  const _th = performance.now();
  const g = gravityInfo(ship);
  const orbit = orbitElements(ship);
  const power = solarPower(ship.x, ship.z, game.solarMultiplier);
  const domRadius = ship.soi === 'sun' ? BODIES.sun.radius : BODIES[ship.soi].radius;
  hud.setFocus(!game.autopilot?.on && performance.now() < (game.focusUntil || 0));
  hud.update({
    speed: rel.speed,
    speedRelativeTo: ship.soi,
    altitude: Math.max(0, g.distance - domRadius),
    fuel: ship.fuel,
    fuelMax: game.fuelCapacity,
    cargo: ship.cargo,
    cargoMax: SHIP.cargoMax,
    power,
    powerNeeded: SOLAR.powerNeededForClaw,
    gravity: g,
    // "x% of the sunlight at Earth" is about the SUNLIGHT, so it ignores how
    // big her panels are; `power` above is what her panels actually make.
    solar: { power, distanceFromSun: realAU(Math.hypot(ship.x, ship.z)), fractionOfEarth: solarPower(ship.x, ship.z, 1) / SOLAR.panelPowerAtEarth },
    // Chapter 5's cruise runs faster than the top button says: show it.
    warp: warpState.warp ?? WARP_LEVELS[game.warpIndex],
    // The camera view button's name (instruments.js).
    cameraMode: wide ? 'earth' : flightCam.mode,
    autopilotOn: !!game.autopilot?.on,
    autopilotWarpMax: game.autopilotWarpMax,
    warpAllowed: warpState.warpAllowed,
    warpReason: warpState.reason,
    soiBody: ship.soi,
    throttle: physInput.thrust,
    landedOn: ship.landedOn,
    safeLandingSpeed: ship.safeLandingSpeed,
    landingLimit: landingHelp?.limit ?? null,
    landingTooFast: landingHelp?.tooFast ?? null,
    landingHeadsUp: landingHelp?.headsUp ?? null,
    // Only once her path comes down onto the ground: in orbit (a capture,
    // the release cinematic, "brake to start your descent") it read "too
    // fast" at orbit speed. On a capture step only if the landing cue has
    // taken over (she's coming straight down).
    landingGauge: !game.cinematic && !game.escapeStep && orbit.periapsis < domRadius && (!game.captureTarget || !!landingHelp),
    resources: game.resources,
    samples: game.samples,
    // The belt's mined tally (acts/mining.js), null off the belt's steps.
    tally: game.getMiningTally?.() ?? null,
    orbit: { periapsis: orbit.periapsis, apoapsis: orbit.apoapsis, bound: orbit.bound, body: orbit.body, approaching: orbit.approaching },
  });
  hud.map.update({
    time: ship.t,
    bodies: states,
    ship: { x: ship.x, z: ship.z, angle: ship.angle },
    path: game.prediction?.points,
    target: game.target,
    ghost: game.mode.showGhost && game.prediction?.closest && !game.prediction.closest.atEnd ? { x: game.prediction.closest.bodyX, z: game.prediction.closest.bodyZ } : null,
  });
  hud.root.classList.toggle('guided-descent', !!landing);
  hud.root.classList.toggle('low-fuel', ship.fuel < (game.fuelCapacity || SHIP.fuelMass) * 0.15);
  touch.update({ onFoot: false, cinematic: !!game.cinematic, autoAim: game.mode.autoAim,
    landing, manual: !assisted, use: ['a3_mining', 'a1_satellite_fix'].includes(missions.step?.id) });
  hud.minimap.update({
    time: ship.t,
    bodies: states,
    ship: { x: ship.x, z: ship.z, angle: ship.angle },
    soi: ship.soi,
    path: ship.landedOn ? null : game.prediction?.points,
    times: ship.landedOn ? null : game.prediction?.times,
    target: game.transferTarget && BODIES[game.transferTarget] ? game.transferTarget : game.target,
    hidden: !!game.cinematic,
    escape: !!game.escapeStep,
  });
  prof('hud', _th);
  const _tk = performance.now();
  if (wide) hud.setMarkers([]); else buildMarkers(states);
  prof('markers', _tk);

  const _tr = performance.now();
  // A static card can keep the previous flight picture. The HUD, input,
  // and card still tick normally. Redraw after resize or when it closes.
  const hold = modalOpen && game.holdFlightView && !game.cinematic;
  if (render && !(hold && heldFlightFrame)) composer.render();
  heldFlightFrame = render && hold;
  prof('render', _tr);
}

/**
 * Debug/test hook: advance `seconds` of real time in `dt` steps without
 * requestAnimationFrame (which a hidden tab never fires), then render once.
 * `input` holds keys down for the whole run, e.g. { KeyW: true }.
 */
/**
 * Debug/test hook: render one real frame at w x h and save it through the dev
 * server's /__shot sink (docs/progress/<name>.png). toDataURL straight after
 * render reads the frame before the browser clears it, so this works in a
 * hidden tab where requestAnimationFrame never fires.
 */
game.debugShot = async (name, w = 1600, h = 900) => {
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  tick(1 / 60);
  const url = renderer.domElement.toDataURL('image/png');
  fit();
  const res = await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: url });
  return res.ok ? `docs/progress/${name}.png` : `failed ${res.status}`;
};

/**
 * Hand the screen to a mini-scene until it finishes. The scene object is
 *   { scene, camera, start(): Promise<any>, tick(dt, input, mouse, modalOpen), dispose?() }
 * start() resolves when the scene is over (she climbs back aboard, the cabin
 * interlude ends, the finale is done); its value is passed back to the caller.
 * The HUD's flight instruments are hidden meanwhile, but its modals, toasts,
 * dialogue and mission card keep working, so a scene can ask questions.
 */
game.runScene = async (sceneObj) => {
  // A walk from the flight view may first play its film (the flight view is still up
  // here, so the film runs on the flight frame; see ch7/boardFilm.js).
  if (sceneObj.onFoot && game.beforeWalk && !activeScene) {
    try {
      const film = game.beforeWalk();
      if (film) {
        // Match the interior's linear render target. Return control to the
        // flight camera immediately, even if the driver rejects preparation.
        const previous = renderer.getRenderTarget();
        try {
          renderer.setRenderTarget(composer.readBuffer);
          renderer.compile(sceneObj.scene, sceneObj.camera);
        } catch (e) {
          console.warn('Interior shader preparation skipped', e);
        } finally {
          renderer.setRenderTarget(previous);
        }
        await film;
      }
    } catch (e) { console.error('before walk', e); }
  }
  if (touch.enabled) controls.clearHeld();
  activeScene = sceneObj;
  game.activeScene = sceneObj; // tests reach its debug handle through this
  renderPass.scene = sceneObj.scene;
  renderPass.camera = sceneObj.camera;
  fit();
  document.body.classList.add('in-scene');
  // The flight banner and aim panel don't update on foot: clear them, or the
  // last flight order stays up over the walk.
  setCue(null);
  aimDial.update(null);
  try {
    return await sceneObj.start();
  } finally {
    if (touch.enabled) controls.clearHeld();
    activeScene = null;
    game.activeScene = null;
    // Back at the controls at real time after a WALK (the lift, the decks, the
    // Moon's surface): a walk never leaves the ship at a fast warp. Cabin and
    // panel scenes keep the warp she chose.
    if (sceneObj.onFoot) { game.warpIndex = 0; game.warpBoost = false; }
    renderPass.scene = scene;
    renderPass.camera = camera;
    document.body.classList.remove('in-scene');
    document.body.classList.remove('sp-on-foot');
    sceneObj.dispose?.();
    last = performance.now();
    fit();
  }
};
game.renderer = renderer;
// Lost graphics (GPU reset): save and reload instead of a blank screen.
guardContext(renderer, { save: () => missions.save() });
// Real-screen frame check: ?fps or F9 shows it; window.__frames for scripts.
createFrameMonitor({ where: () => `${missions.step?.id || 'start'} x${WARP_LEVELS[game.warpIndex]}${game.cinematic ? ' scene' : ''}` });
/** Test hook: the heading (physics angle) the step's aim hint means right now, or null. */
game.aimAngle = () => aimHeading(game.states);
game.transferGuidance = () => xfer;
/** Debug: the transfer cue's internal state (plan, burn in progress, coast). */
game.debugTransfer = () => ({ transferPlan, burnPlan, coastPhase, coastCheck });

game.debugRun = (seconds, dt = 1 / 60) => {
  const n = Math.max(1, Math.round(seconds / dt));
  // Only the last step renders: tests run thousands of steps.
  for (let i = 0; i < n; i++) tick(dt, i === n - 1);
  return { t: ship.t, soi: ship.soi, fuel: ship.fuel, x: ship.x, z: ship.z };
};

// --- boot -------------------------------------------------------------------------

const boot = document.getElementById('boot');
Promise.all([bodies.ready, sky.ready, belt.ready])
  .then(() => {
    boot.classList.add('done');
    // The opening plays on a fresh start only; a returning child goes
    // straight back to where she was.
    const fresh = !missions.hasProgress?.();
    const saved = savedModeId();
    // First time in Chapter 4: ask how much help she wants, BEFORE the
    // opening, so the whole flight is in her chosen mode. Easy is suggested.
    const pickMode = saved && MODES[saved]
      ? Promise.resolve(saved)
      : hud.chooseFlightMode({ modes: MODES, current: 'easy', first: true }).then((id) => id || 'easy');
    pickMode
      .then((id) => applyMode(id, { fresh: fresh && !resumed }))
      .then(() => (fresh ? (IS_CH6 || IS_CH7 ? null : IS_CH5 ? playCh5Opening(game) : playIntro(game)) : null))
      .then(() => missions.start())
      // Dev only: resume a lab run after a dev-server reload (lab/labrun.js).
      .then(() => { try { const m = import.meta.env.DEV && gameStorage().getItem('lab_autorun'); if (m) import(/* @vite-ignore */ `/src/space/lab/${m}.js`).then((x) => x.autorun?.()); } catch { /* no storage */ } });
    last = performance.now();
    requestAnimationFrame(frame);
  })
  .catch((err) => {
    console.error(err);
    boot.querySelector('p').textContent = `Something went wrong loading space: ${err?.message || err}`;
  });
