import { gameStorage } from '../gameStorage.js';
// The character page: pick, watch her move, save.
//
// Everything about HOW she is built lives in girl.js (shape), rig.js (joints)
// and clips.js (motion) - all three imported by the game too. This file is the
// tool around them: controls, a turntable, a mixer, and the save.
import * as THREE from 'three';
import { OPTIONS, BOY_LOOK, defaultChoices, buildGirlRig } from './girl.js';
import { saveProfile, keepUnlock } from '../launcher/profile.js';
import { CLIPS } from './clips.js';
import { exportGlb, saveBlob } from './glb.js';

const STORE_KEY = 'rocket_village_girl_v1';

// --- state ------------------------------------------------------------------

/** Last-used choices survive a reload; this is a convenience, not game state. */
function loadChoices() {
  try {
    const saved = JSON.parse(gameStorage().getItem(STORE_KEY) || 'null');
    if (saved && typeof saved === 'object') return { ...defaultChoices(), ...saved };
  } catch { /* private mode, or someone edited it by hand */ }
  return defaultChoices();
}

let choices = loadChoices();
let closeUp = false;
let animId = 'idle';
let playbackRate = 1;

// --- scene ------------------------------------------------------------------

const host = document.getElementById('canvas-host');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);

// Three-point-ish lighting. She is previewed close up here, unlike in the
// game, so flat toon shading would hide the shapes the choices actually change.
scene.add(new THREE.HemisphereLight(0xfff8f3, 0xffe1d5, 1.95));
const key = new THREE.DirectionalLight(0xfff6ed, 2.35);
key.position.set(2.5, 4, 3);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
// Thin skirts and coat tails shadow themselves; without a bias that shows as
// stripes (shadow acne) across every fold.
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.012;
key.shadow.camera.near = 0.5;
key.shadow.camera.far = 12;
const d = 1.6;
Object.assign(key.shadow.camera, { left: -d, right: d, top: d, bottom: -d });
key.shadow.camera.updateProjectionMatrix();
scene.add(key);
const rim = new THREE.DirectionalLight(0xbcd8ff, 0.7);
rim.position.set(-3, 2, -2.5);
scene.add(rim);

// The ground she stands on, so she is not floating in a gradient.
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(1.7, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0xbbcaff, roughness: 1 })
);
ground.receiveShadow = true;
scene.add(ground);

const turntable = new THREE.Group();
scene.add(turntable);

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
let rig = null;
let mixer = null;
let actions = null;
let current = null;

/**
 * Rebuild from the current choices.
 *
 * The whole rig is thrown away and remade, because a different hair style is a
 * different geometry and there is nothing to patch. Cheap enough to do on every
 * click; the playhead is carried across so changing her glasses mid-stride does
 * not restart the walk.
 */
function rebuild() {
  const wasAt = current ? current.time : 0;

  if (rig) {
    turntable.remove(rig.group);
    rig.geometry.dispose();
    rig.skeleton.dispose();
    if (rig.hull) rig.hull.material.dispose();
  }

  rig = buildGirlRig(choices, { material, outline: false });
  turntable.add(rig.group);

  mixer = new THREE.AnimationMixer(rig.group);
  actions = {};
  for (const clip of rig.clips) {
    const action = mixer.clipAction(clip);
    action.loop = THREE.LoopRepeat;
    actions[clip.name] = action;
  }
  current = actions[animId] || actions.idle;
  current.reset();
  current.time = wasAt % current.getClip().duration;
  current.play();

  const geometry = rig.geometry;
  const tris = (geometry.getIndex() ? geometry.getIndex().count : geometry.getAttribute('position').count) / 3;
  document.getElementById('tris').textContent =
    `${Math.round(tris)} triangles · ${rig.bones.length} bones · ${rig.clips.length} clips`;

  try { gameStorage().setItem(STORE_KEY, JSON.stringify(choices)); } catch { /* ignore */ }
  saveSpritePalette();
  refreshPortraits();
}

/**
 * The same girl, written out as a flat colour palette for chapters 1 and 2.
 *
 * Those two are self-contained 2D games that cannot import anything from this
 * project - no modules, no three.js, no girl.js. So the bridge is a plain
 * localStorage key holding only what a sprite needs: four colours, a hair
 * shape and whether she wears glasses. They read it with ordinary JSON.parse
 * and nothing else has to change hands.
 *
 * Written HERE, on every rebuild, because this is the one screen that knows
 * both the choices and the hex behind each one.
 */
const SPRITE_KEY = 'rocket_village_sprite';

/** Hair shapes this builder offers, mapped onto the five the sprites have. */
const SPRITE_STYLE = {
  bob: 'bob',
  ponytail: 'pony',
  bunches: 'twin',
  bun: 'bun',
  // The sprites have no curls and no crop, so both fall back to the
  // side-parted shape rather than silently becoming someone else's hair.
  curls: 'side',
  short: 'side',
  long: 'side',
  braids: 'twin',
};

function hexOf(group, id) {
  const values = OPTIONS[group].values;
  const hit = values.find((v) => v.id === id) || values[0];
  return '#' + (hit.color ?? 0xffffff).toString(16).padStart(6, '0');
}

function saveSpritePalette() {
  try {
    gameStorage().setItem(SPRITE_KEY, JSON.stringify({
      skin: hexOf('skin', choices.skin),
      hair: hexOf('hairColor', choices.hairColor),
      outfit: hexOf('outfitColor', choices.outfitColor),
      accent: hexOf('trousers', choices.trousers),
      style: SPRITE_STYLE[choices.hairStyle] || 'pony',
      glasses: choices.glasses !== 'none',
      eye: hexOf('eyeColor', choices.eyeColor),
    }));
  } catch { /* private mode */ }
}

/** Switch clips with a short blend, so she does not snap between poses. */
function playAnimation(id) {
  animId = id;
  const next = actions[id];
  if (!next || next === current) return;
  next.reset();
  next.play();
  next.crossFadeFrom(current, 0.28, true);
  current = next;
}

function fit() {
  const w = host.clientWidth;
  const h = host.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // Framed on the whole figure with a little air, from slightly above her eye
  // line - the angle you judge a character from.
  const distance = closeUp ? Math.max(1.34, 1.08 / camera.aspect) : Math.max(3.28, 1.58 / camera.aspect);
  camera.position.set(0, closeUp ? 1.39 : 1.05, distance);
  camera.lookAt(0, closeUp ? 1.32 : 0.78, 0);
}
new ResizeObserver(fit).observe(host);

// --- controls ---------------------------------------------------------------

const panel = document.getElementById('choices');

const looks = [
  ['Nova', '#a7d9ff', 'comet', 'indigo', 'aqua', 'sky', 'jumpsuit', 'navy', 'boots', 'none'],
  ['Sakura', '#ffb9ce', 'hime', 'pink', 'violet', 'pink', 'uniform', 'white', 'school', 'stars'],
  ['Aurora', '#a0e9df', 'bunches', 'mint', 'amber', 'yellow', 'hoodie', 'teal', 'sneakers', 'clips'],
  ['Luna', '#d6c2ff', 'long', 'pearl', 'blue', 'purple', 'jacket', 'purple', 'boots', 'headband'],
].map(([name, tint, hairStyle, hairColor, eyeColor, accentColor, outfit, outfitColor, shoes, hairAccessory]) =>
  ({ name, tint, values: { hairStyle, hairColor, eyeColor, accentColor, outfit, outfitColor, shoes, hairAccessory,
    faceShape: { Nova: 'square', Sakura: 'round', Aurora: 'oval', Luna: 'sharp' }[name],
    trousers: 'navy', glasses: 'none' } }));

// Render the actual saved rig for each portrait, one per frame, with the same
// lighting as the main preview. Reuse the current WebGL context.
const portraits = document.getElementById('portraits');
let pending = [];
let identity;
function refreshPortraits() {
  const next = [choices.hero, choices.skin, choices.freckles].join('/');
  if (identity !== next) {
    identity = next;
    pending = [];
    portraits.replaceChildren();
    for (const look of looks) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'style-card';
      button.style.setProperty('--tint', look.tint);
      const face = document.createElement('canvas');
      face.width = 200; face.height = 180;
      face.setAttribute('aria-hidden', 'true');
      button.append(face, look.name);
      portraits.append(button);
      pending.push({ face, look });
      button.addEventListener('click', () => {
        Object.assign(choices, look.values);
        turntable.rotation.y = 0;
        buildControls();
        rebuild();
        setStatus('');
      });
    }
  }
  looks.forEach(({ values }, i) => {
    const selected = Object.entries(values).every(([key, v]) => choices[key] === v);
    portraits.children[i].setAttribute('aria-pressed', String(selected));
  });
}
function drawPortrait() {
  if (!pending.length || !host.clientHeight || !host.clientWidth) return;
  const { face, look } = pending.shift();
  const model = buildGirlRig({ ...choices, ...look.values }, { material, outline: false });
  const preview = new THREE.Scene();
  preview.add(model.group);
  for (const light of scene.children) if (light.isLight) {
    const copy = light.clone();
    copy.castShadow = false;
    preview.add(copy);
  }
  const view = new THREE.OrthographicCamera(-0.31, 0.31, 0.279, -0.279, 0.1, 10);
  view.position.set(0, 1.37, 3);
  model.group.rotation.y = -0.17;
  renderer.render(preview, view);
  face.getContext('2d').drawImage(renderer.domElement, 0, 0, face.width, face.height);
  model.geometry.dispose();
  model.skeleton.dispose();
}

let category = 'Looks';
function showCategory(name) {
  category = name;
  for (const btn of document.querySelectorAll('#categories button')) {
    btn.setAttribute('aria-pressed', String(btn.textContent === name));
  }
  for (const group of panel.children) group.hidden = group.dataset.section !== name;
  portraits.hidden = name !== 'Looks';
  document.getElementById('wardrobe').scrollTop = 0;
}
for (const btn of document.querySelectorAll('#categories button')) {
  btn.addEventListener('click', () => {
    showCategory(btn.textContent);
    setClose(category === 'Face' || category === 'Hair');
  });
}
function setClose(value) {
  closeUp = value;
  document.getElementById('zoom').textContent = closeUp ? 'Full body' : 'Face view';
  if (value) {
    turntable.rotation.y = 0;
    playAnimation('idle');
    const idle = document.querySelector('#anim input[value="idle"]');
    if (idle) idle.checked = true;
    const picker = document.querySelector('#anim select');
    if (picker) picker.value = 'idle';
    if (spinning) spinBtn.click();
  }
  fit();
}
document.getElementById('zoom').addEventListener('click', () => setClose(!closeUp));

function buildControls() {
  let section;
  panel.innerHTML = '';
  for (const [key, group] of Object.entries(OPTIONS)) {
    // Group the long list under Face / Hair / Clothes / Extras.
    if (group.section) {
      section = group.section === 'Who' ? 'Looks' : group.section;
    }
    const set = document.createElement('fieldset');
    set.dataset.section = section;
    const legend = document.createElement('legend');
    legend.textContent = group.label;
    set.appendChild(legend);

    const opts = document.createElement('div');
    opts.className = 'opts';
    for (const value of group.values) {
      const label = document.createElement('label');
      label.className = group.swatches ? 'opt swatch' : 'opt';
      label.title = value.label;

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = key;
      input.setAttribute('aria-label', value.label);
      input.value = value.id;
      input.checked = choices[key] === value.id;
      input.addEventListener('change', () => {
        choices[key] = value.id;
        if (key === 'hero') {
          // Girl <-> boy starts from that hero's look (hair, outfit), keeping
          // skin, eyes and the rest; the launcher remembers the choice so the
          // chapters' text says he or she.
          const base = defaultChoices(value.id);
          for (const k of Object.keys(BOY_LOOK)) choices[k] = base[k];
          saveProfile({ hero: value.id });
          buildControls();
        }
        rebuild();
        setStatus('');
      });
      label.appendChild(input);

      if (group.swatches) {
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.style.background = `#${value.color.toString(16).padStart(6, '0')}`;
        label.appendChild(chip);
      }
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = value.label;
      label.appendChild(name);

      opts.appendChild(label);
    }
    set.appendChild(opts);
    panel.appendChild(set);
  }
  showCategory(category);
}

/** The clip picker, built from the clip list so the two cannot drift. */
function buildAnimControls() {
  const bar = document.getElementById('anim');
  bar.innerHTML = '';
  if (document.body.classList.contains('onboarding')) {
    const picker = document.createElement('select');
    picker.setAttribute('aria-label', 'Preview animation');
    for (const clip of CLIPS) picker.add(new Option(clip.label, clip.id));
    picker.value = animId;
    picker.addEventListener('change', () => {
      if (closeUp) setClose(false);
      playAnimation(picker.value);
    });
    bar.append(picker);
    return;
  }
  for (const clip of CLIPS) {
    const label = document.createElement('label');
    label.className = 'opt';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'anim';
    input.value = clip.id;
    input.checked = clip.id === animId;
    input.addEventListener('change', () => playAnimation(clip.id));
    label.appendChild(input);
    const span = document.createElement('span');
    span.className = 'name';
    span.textContent = clip.label;
    label.appendChild(span);
    bar.appendChild(label);
  }
}

const statusEl = document.getElementById('status');
let statusTimer = null;
function setStatus(text) {
  statusEl.textContent = text;
  clearTimeout(statusTimer);
  if (text) statusTimer = setTimeout(() => { statusEl.textContent = ''; }, 8000);
}

document.getElementById('save').addEventListener('click', () => {
  try {
    const blob = exportGlb(rig.geometry, {
      name: 'girl_scientist',
      bones: rig.bones,
      skeleton: rig.skeleton,
      clips: rig.sampled,
    });
    saveBlob(blob, 'girl_scientist.glb');
    setStatus(`Saved ${(blob.size / 1024).toFixed(0)} KB, rigged, with ${rig.clips.length} animations. Put it in assets/models/characters/ in each level.`);
  } catch (err) {
    setStatus(`Could not save: ${err.message}`);
  }
});

document.getElementById('save-json').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(choices, null, 2)], { type: 'application/json' });
  saveBlob(blob, 'girl_scientist.choices.json');
  setStatus('Saved her choices, so you can come back and change one thing.');
});

document.getElementById('load-json').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const loaded = JSON.parse(await file.text());
    choices = { ...defaultChoices(), ...loaded };
    if (choices.hero === 'girl' || choices.hero === 'boy') saveProfile({ hero: choices.hero });
    buildControls();
    rebuild();
    setStatus(`Loaded ${file.name}.`);
  } catch (err) {
    setStatus(`That file did not read as choices: ${err.message}`);
  }
  e.target.value = '';
});

document.getElementById('random').addEventListener('click', () => {
  for (const [key, group] of Object.entries(OPTIONS)) {
    if (key === 'hero') continue; // surprise the look, not who it is
    choices[key] = group.values[Math.floor(Math.random() * group.values.length)].id;
  }
  buildControls();
  rebuild();
});

document.getElementById('reset').addEventListener('click', () => {
  choices = defaultChoices(choices.hero);
  buildControls();
  rebuild();
});

// Arriving FROM the launcher means this is step two of setting her up, so
// there has to be a way onward. Opened directly it is still just a tool, and
// a "go to the chapters" button would be noise.
// Her name, if she has been given one. The builder is still usable on its own,
// so this is a nicety rather than a dependency.
try {
  const saved = JSON.parse(gameStorage().getItem('rocket_village_profile') || 'null');
  if (saved && typeof saved.name === 'string' && saved.name.trim()) {
    document.getElementById('builder-title').textContent = `Build ${saved.name.trim()}`;
  }
} catch { /* private mode */ }

if (new URLSearchParams(location.search).get('from') === 'launcher') {
  document.body.classList.add('onboarding');
  const back = document.getElementById('to-chapters');
  back.hidden = false;
  // Her choices are already written to localStorage on every change by
  // rebuild(), so there is nothing to save on the way out.
  back.addEventListener('click', () => { location.href = keepUnlock('index.html'); });
}

const spinBtn = document.getElementById('spin');
let spinning = false;
spinBtn.textContent = 'Spin';
spinBtn.setAttribute('aria-pressed', 'false');
spinBtn.addEventListener('click', () => {
  spinning = !spinning;
  spinBtn.textContent = spinning ? 'Pause spin' : 'Spin';
  spinBtn.setAttribute('aria-pressed', String(spinning));
});

const rateInput = document.getElementById('rate');
const rateOut = document.getElementById('rate-value');
rateInput.addEventListener('input', () => {
  playbackRate = Number(rateInput.value);
  rateOut.textContent = `${playbackRate.toFixed(2)}×`;
});

// Drag to turn her by hand, which is how you check the back of a haircut.
let dragging = false;
let lastX = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true; lastX = e.clientX; renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointerup', () => { dragging = false; });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  turntable.rotation.y += (e.clientX - lastX) * 0.01;
  lastX = e.clientX;
});

// --- go ---------------------------------------------------------------------

buildControls();
buildAnimControls();
rebuild();
fit();

// The same handle the game exposes as __game: somewhere to reach the camera
// and the rig from the console when checking how a face reads up close.
window.__zara = { scene, camera, renderer, turntable, get rig() { return rig; }, THREE };

let t = 0;
renderer.setAnimationLoop((ms) => {
  const now = ms / 1000;
  const dt = Math.min(now - t, 0.1);
  t = now;
  if (spinning && !dragging) turntable.rotation.y += dt * 0.45;
  if (mixer) mixer.update(dt * playbackRate);
  rig?.updateFace(dt * playbackRate, animId);
  drawPortrait();
  renderer.render(scene, camera);
});
