// On-screen controls for touch screens (tablets first).
//
// Every button presses or releases the same key the keyboard would, through
// controls.press(), so flying, the surface walks, the claw, docking and the
// drill all work without knowing a finger was involved:
//
//   left thumb   ▲ ▼ ◀ ▶   W S A D: thrust / reverse / turn (walk on the surface)
//   right thumb  AIM       Space: hold to aim (Easy) or steady the spin; JUMP on foot
//                E         claw, dock, pick up, climb aboard; hold to drill
//
// Warp, the camera view and the pause are not here (lead 2026-10-09): warp and
// the camera are in the left instrument column (instruments.js), and Frozen is
// the pause (freeze.js). A finger reaches those like a mouse does.
//
// Held buttons track their own pointers, so two thumbs at once (turn + thrust)
// work, and a finger that slides off still releases the key.
//
// Hybrid devices start in desktop mode and follow the active input.
// ?touch=1 and ?touch=0 explicitly lock the choice.

import { el } from './domUtil.js';
import { t } from '../level.js';

function wantTouch() {
  const q = new URLSearchParams(location.search).get('touch');
  if (q === '1') return true;
  if (q === '0') return false;
  // A mouse or a trackpad: a desktop or laptop, pad or no pad.
  if (window.matchMedia?.('(any-pointer: fine)').matches) return false;
  return !!(window.matchMedia?.('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0);
}

/**
 * @param {HTMLElement} root  the HUD root
 * @param {{ controls: object, bus: object }} opts
 */
export function createTouchPad(root, { controls, bus, swipe = false }) {
  let enabled = wantTouch();
  root.classList.toggle('swipe-flight', swipe);
  const hybrid = !enabled && new URLSearchParams(location.search).get('touch') !== '0'
    && !!(navigator.maxTouchPoints || window.matchMedia?.('(any-pointer: coarse)').matches);
  const pad = el('div', 'sp-touch');
  if (!enabled && !hybrid) {
    return { enabled, el: pad, update() {} };
  }
  if (enabled) root.classList.add('is-touch');
  pad.hidden = !enabled;
  // First in the HUD, so questions, the map and menus stack above it.
  root.insertBefore(pad, root.firstChild);

  function button(cls, label, aria) {
    const b = el('button', `sp-touch__btn ${cls}`);
    b.type = 'button';
    b.setAttribute('aria-label', aria);
    const main = el('span', 'sp-touch__label', label);
    b.appendChild(main);
    b.labelEl = main;
    return b;
  }

  // controls.js clears key state on interruptions. Drop the corresponding
  // touch IDs too, or a missed pointerup can keep the next press held.
  // Keep capture on the original button while a thumb slides to another arrow.
  const held = new Map();
  const directions = new Map();
  const releaseAll = () => {
    for (const [id, { origin, key }] of held) {
      held.delete(id);
      key.lift(id);
      if (origin.hasPointerCapture?.(id)) origin.releasePointerCapture(id);
    }
  };
  let modal = false;
  if (hybrid) {
    function switchInput(on) {
      if (enabled === on || held.size) return;
      enabled = on;
      pad.hidden = !on;
      root.classList.toggle('is-touch', on);
    }
    window.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') switchInput(true);
      else if (e.pointerType === 'mouse' && !pad.contains(e.target)) switchInput(false);
    }, true);
    window.addEventListener('keydown', e => {
      if (/^(Arrow|Key[WASDEQ]|Space)/.test(e.code)) switchInput(false);
    }, true);
  }
  window.addEventListener('blur', releaseAll);
  window.addEventListener('orientationchange', releaseAll);
  window.screen?.orientation?.addEventListener?.('change', releaseAll);
  window.addEventListener('pagehide', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  bus?.on?.('ui-modal', open => {
    modal = !!open;
    if (modal) releaseAll();
  });

  /** A button that holds `code` down while any finger is on it. */
  let closeFollow = false;
  let slideArrows = false;
  function hold(btn, code, turnCode = code, arrow = false) {
    const fingers = new Set();
    const key = {
      press(id) {
        fingers.add(id);
        controls.press(closeFollow ? turnCode : code, true);
        btn.classList.add('is-down');
      },
      lift(id) {
        if (!fingers.delete(id) || fingers.size) return;
        controls.press(closeFollow ? turnCode : code, false);
        btn.classList.remove('is-down');
      },
    };
    if (arrow) directions.set(btn, key);
    btn.addEventListener('pointerdown', (e) => {
      if (modal || document.hidden) return;
      e.preventDefault();
      try { btn.setPointerCapture?.(e.pointerId); } catch { /* not a live pointer */ }
      held.set(e.pointerId, { origin: btn, key });
      key.press(e.pointerId);
    });
    if (arrow) btn.addEventListener('pointermove', (e) => {
      const finger = held.get(e.pointerId);
      if (!slideArrows || finger?.origin !== btn) return;
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const next = directions.get(target?.closest('button'));
      if (!next || next === finger.key) return;
      finger.key.lift(e.pointerId);
      finger.key = next;
      next.press(e.pointerId);
    });
    const lift = (e) => {
      const finger = held.get(e.pointerId);
      if (finger?.origin !== btn) return;
      held.delete(e.pointerId);
      finger.key.lift(e.pointerId);
    };
    btn.addEventListener('pointerup', lift);
    btn.addEventListener('pointercancel', lift);
    btn.addEventListener('lostpointercapture', lift);
    return btn;
  }

  // --- left thumb: direction pad ------------------------------------------
  const dpad = el('div', 'sp-touch__dpad');
  const up = hold(button('is-up', '▲', t('Thrust forward', 'Go')), 'KeyW', 'KeyW', true);
  const left = hold(button('is-left', '◀', 'Turn left'), 'KeyA', 'ArrowLeft', true);
  const right = hold(button('is-right', '▶', 'Turn right'), 'KeyD', 'ArrowRight', true);
  const down = hold(button('is-down-arrow', '▼', t('Thrust backward', 'Back')), 'KeyS', 'KeyS', true);
  dpad.append(up, left, right, down);

  // --- right thumb: actions ------------------------------------------------
  const actions = el('div', 'sp-touch__actions');
  // Space fires now (lead 2026-10-07), so the AIM / JUMP button holds Q: in
  // flight it steadies and aims; on foot it jumps and in Ring Run it fires (input.steady).
  const aim = hold(button('is-aim', 'AIM', 'Aim'), 'KeyQ');
  const use = hold(button('is-use', 'E', t('Use: claw, dock, pick up', 'Grab')), 'KeyE');
  actions.append(use, aim);

  pad.append(dpad, actions);

  const tablet = window.matchMedia?.('(min-width: 600px) and (min-height: 540px)');
  let last = '';
  return {
    get enabled() { return enabled; },
    hybrid,
    el: pad,
    /**
     * Relabel for the moment (JUMP on foot, STEADY when the ship won't aim
     * itself) and hide during cut-scenes. Cheap: only touches the DOM on change.
     * @param {{ onFoot: boolean, cinematic: boolean, autoAim: boolean, ringRun?: boolean, closeFollow?: boolean }} st
     */
    update(st) {
      const aimLabel = st.ringRun ? 'FIRE' : st.onFoot ? 'JUMP' : st.autoAim ? 'AIM' : 'STEADY';
      const wide = !!tablet?.matches;
      const key = `${!!st.landing}|${!!st.use}|${!!st.manual}|${wide}|${aimLabel}|${st.cinematic}|${st.onFoot}|${!!st.closeFollow}`;
      if (key === last) return;
      if (last) releaseAll();
      closeFollow = !!st.closeFollow;
      slideArrows = !!(st.ringRun || st.onFoot);
      last = key;
      const orbit = swipe && !st.onFoot;
      down.labelEl.textContent = orbit ? 'Reverse' : '▼';
      pad.classList.toggle('guided-orbit', orbit && !st.manual);
      pad.classList.toggle('can-use', !!st.use);
      up.labelEl.textContent = st.landing ? 'Hold to brake' : orbit ? 'Burn' : wide && !st.onFoot ? '▲ Burn' : '▲';
      use.labelEl.textContent = orbit ? 'Interact' : wide || st.onFoot ? 'Use' : 'E';
      up.setAttribute('aria-label', st.landing ? 'Hold to brake' : st.ringRun ? 'Steer up' : st.onFoot ? 'Move forward' : 'Burn forward');
      aim.labelEl.textContent = aimLabel;
      aim.setAttribute('aria-label', aimLabel[0] + aimLabel.slice(1).toLowerCase());
      pad.classList.toggle('is-hidden', !!st.cinematic);
      pad.classList.toggle('is-on-foot', !!st.onFoot);
    },
  };
}
