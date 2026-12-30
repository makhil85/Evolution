// Flight input: keyboard (or the on-screen touch buttons, which press the
// same keys through press()) for the ship, mouse or finger drag for the camera.
//
// Only FLIGHT keys live here. The HUD owns its own keys (M map, J mission card,
// H controls, Esc pause) so nobody binds one key twice. Everything is read as
// state, not events, because physics runs at a fixed step that does not line up
// with keydown: the loop samples `input` once per physics step.
//
// While a modal is open (the HUD emits 'ui-modal' true/false on the bus), every
// flight key reads as released. A child typing "180" into a question box must
// not also be firing the engine.

import { createHeldKeys } from '../game/heldKeys.js';

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/**
 * @param {{ bus: {on: Function, emit: Function}, element: HTMLElement }} opts
 */
export function createControls({ bus, element }) {
  const down = createHeldKeys(); // a lost keyup must not leave the engine on
  let modal = false;
  let pointer = null;

  /** Sampled by the physics loop. Same object every time - read, don't keep. */
  const input = { thrust: 0, turn: 0, strafe: 0, precision: false, steady: false };

  const mouse = { dragging: false, dx: 0, dy: 0, wheel: 0, lastX: 0, lastY: 0 };

  function isTyping(e) {
    const t = e.target;
    return t && (TYPING.has(t.tagName) || t.isContentEditable);
  }

  /** The one-shot action a key fires when it goes down (not while held). */
  let tapped = false;
  // A quick on-screen tap can begin and end between two rendered frames.
  let useTap = false, jumpTap = false;
  function oneShot(k) {
    if (k === 'Space' || k === 'ArrowUp' || k === 'KeyW') tapped = true;
    if (k === 'Digit1' || k === 'Digit2' || k === 'Digit3' || k === 'Digit4') {
      bus.emit('warp-request', Number(k.slice(5)) - 1);
    } else if (k === 'KeyE') {
      bus.emit('interact');
    } else if (k === 'KeyR') {
      bus.emit('rewind');
    } else if (k === 'KeyC') {
      bus.emit('camera-cycle');
    }
  }

  function onKeyDown(e) {
    if (!enabled || modal || isTyping(e)) return;
    const k = e.code;
    down.add(k, e.repeat);
    if (k === 'Space' || k.startsWith('Arrow')) e.preventDefault(); // no page scroll
    // Repeats from a held key are ignored so a held 3 doesn't spam warp requests.
    if (!e.repeat) oneShot(k);
  }

  function onKeyUp(e) {
    down.delete(e.code);
  }

  function onBlur() {
    // Alt-tab with W held would otherwise leave the engine on forever.
    tapped = useTap = jumpTap = false;
    down.clear();
    if (pointer !== null) endDrag(pointer);
    mouse.touch = false; mouse.tap = false;
    mouse.dx = mouse.dy = mouse.wheel = 0;
  }

  function onPointerDown(e) {
    if (!enabled || modal || pointer !== null || e.button !== 0 && e.button !== 2) return;
    pointer = e.pointerId;
    mouse.side = e.clientX < window.innerWidth / 2 ? -1 : 1;
    mouse.touch = e.pointerType === 'touch';
    mouse.dragging = true;
    mouse.originX = e.clientX;
    mouse.originY = e.clientY;
    mouse.started = e.timeStamp;
    mouse.moved = false;
    mouse.tap = false;
    mouse.lastX = e.clientX;
    mouse.lastY = e.clientY;
    element.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e) {
    if (!mouse.dragging || pointer !== e.pointerId) return;
    if (mouse.touch) {
      const x = e.clientX - mouse.originX, y = e.clientY - mouse.originY;
      const distance = Math.hypot(x, y);
      if (distance >= 8) mouse.moved = true;
      // Follow a long swipe so reversing direction takes only a short movement.
      if (distance > 48) {
        mouse.originX = e.clientX - x * 48 / distance;
        mouse.originY = e.clientY - y * 48 / distance;
      }
    }
    mouse.dx += e.clientX - mouse.lastX;
    mouse.dy += e.clientY - mouse.lastY;
    mouse.lastX = e.clientX;
    mouse.lastY = e.clientY;
  }

  function onPointerUp(e) {
    if (pointer === e.pointerId && mouse.touch) {
      mouse.tap = e.type === 'pointerup' && !mouse.moved && e.timeStamp - mouse.started < 550 &&
        Math.hypot(e.clientX - mouse.originX, e.clientY - mouse.originY) < 8;
      if (mouse.tap) { mouse.tapX = e.clientX; mouse.tapY = e.clientY; }
    }
    endDrag(e.pointerId);
  }

  function endDrag(id) {
    if (pointer !== id) return;
    pointer = null;
    mouse.dragging = false;
    if (element.hasPointerCapture?.(id)) element.releasePointerCapture(id);
  }

  function onWheel(e) {
    if (!enabled || modal) return;
    e.preventDefault();
    // Normalise line/page deltas so every mouse zooms at a similar rate.
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    mouse.wheel += e.deltaY * unit;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  window.addEventListener('pagehide', onBlur);
  window.addEventListener('orientationchange', onBlur);
  window.screen?.orientation?.addEventListener?.('change', onBlur);
  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', onPointerUp);
  element.addEventListener('pointercancel', onPointerUp);
  element.addEventListener('lostpointercapture', onPointerUp);
  element.addEventListener('wheel', onWheel, { passive: false });
  element.addEventListener('contextmenu', (e) => e.preventDefault());

  const offModal = bus.on('ui-modal', (open) => {
    modal = !!open;
    if (modal) onBlur();
  });

  let enabled = true;

  return {
    input,
    clearHeld: onBlur,
    /** Refresh `input` from the held keys. Call once per frame before physics. */
    sample() {
      const on = enabled && !modal;
      const fwd = on && (down.has('KeyW') || down.has('ArrowUp'));
      const back = on && (down.has('KeyS') || down.has('ArrowDown'));
      const left = on && (down.has('KeyA') || down.has('ArrowLeft'));
      const right = on && (down.has('KeyD') || down.has('ArrowRight'));
      input.precision = on && (down.has('ShiftLeft') || down.has('ShiftRight'));
      // Lead 2026-10-07: Space fires the engine (easier for a child than W;
      // W still works). It still steadies the spin and, on foot, jumps; Q
      // steadies without firing.
      input.useTap = on && useTap;
      input.jumpTap = on && jumpTap;
      useTap = jumpTap = false;
      input.tapped = on && tapped;
      tapped = false;
      input.fire = on && down.has('Space');
      input.steady = on && (down.has('Space') || down.has('KeyQ'));
      input.thrust = (fwd ? 1 : 0) - (back ? 1 : 0);
      // +1 = turn right. That is physics.js's convention (turn +1 raises the
      // heading angle, which swings the nose to starboard) and ship.js's
      // setTurn(+1), so the one number feeds both unchanged.
      input.turn = (right ? 1 : 0) - (left ? 1 : 0);
      // Side thrusters (lead: reaching asteroids needs a little sideways
      // nudge): Z left, X right. +1 = to her right.
      input.strafe = (on && down.has('KeyX') ? 1 : 0) - (on && down.has('KeyZ') ? 1 : 0);
      return input;
    },
    /** Mouse movement since the last call, then zeroed. */
    takeMouse() {
      const out = { dx: mouse.dx, dy: mouse.dy, wheel: mouse.wheel, dragging: mouse.dragging };
      if (mouse.touch) {
        out.touch = true; out.side = mouse.side;
        out.tap = mouse.tap;
        if (mouse.tap) { out.tapX = mouse.tapX; out.tapY = mouse.tapY; }
        mouse.tap = false;
        out.walkX = mouse.dragging ? mouse.lastX - mouse.originX : 0;
        out.walkY = mouse.dragging ? mouse.lastY - mouse.originY : 0;
      }
      mouse.dx = 0; mouse.dy = 0; mouse.wheel = 0;
      return out;
    },
    /**
     * On-screen buttons (touch.js): press or release a key exactly as the
     * keyboard would, so every system that reads keys works unchanged.
     */
    press(code, on) {
      if (on) {
        if (!enabled || modal || down.has(code)) return;
        down.add(code);
        if (code === 'KeyE') useTap = true;
        if (code === 'KeyQ') jumpTap = true;
        oneShot(code);
      } else {
        down.delete(code);
      }
    },
    /** Surface scenes and cutscenes turn flight input off without a modal. */
    setEnabled(v) { enabled = !!v; if (!enabled) onBlur(); },
    isDown(code) { return !modal && enabled && down.has(code); },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onBlur);
      window.removeEventListener('orientationchange', onBlur);
      window.screen?.orientation?.removeEventListener?.('change', onBlur);
      down.dispose();
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', onPointerUp);
      element.removeEventListener('lostpointercapture', onPointerUp);
      element.removeEventListener('wheel', onWheel);
      offModal?.();
    },
  };
}
