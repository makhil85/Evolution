// One finger owns a floating stick. Sliding past the rim moves the centre
// with it, so reversing direction never requires dragging across the screen.
export function bindTouchWalk(canvas, blocked, camera, tap) {
  let dragged = false, started = 0;
  const radius = 52;
  let owner = null, x, y, direction = null;
  let touched = navigator.maxTouchPoints > 0;
  canvas.style.touchAction = 'none';
  const pad = document.createElement('div');
  pad.setAttribute('aria-hidden', 'true');
  pad.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:4;border-radius:50%;background:#13284355;box-shadow:inset 0 0 0 2px #ffffff99';
  pad.style.width = pad.style.height = radius * 2 + 'px';
  const knob = document.createElement('div');
  knob.style.cssText = 'margin:34px;width:36px;height:36px;border-radius:50%;background:#fffC;box-shadow:0 2px 8px #10264466';
  pad.append(knob);
  pad.hidden = true;
  document.body.append(pad);

  function stop() {
    const id = owner;
    owner = direction = null;
    pad.hidden = true;
    if (id !== null && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || owner !== null || blocked()) return;
    touched = true;
    dragged = false;
    started = e.timeStamp;
    owner = e.pointerId;
    x = e.clientX;
    y = e.clientY;
    try { canvas.setPointerCapture(owner); } catch { /* window also receives moves */ }
  });
  window.addEventListener('pointermove', e => {
    if (e.pointerId !== owner) return;
    if (blocked()) return stop();
    const dx = e.clientX - x, dy = e.clientY - y;
    const distance = Math.hypot(dx, dy);
    if (distance < 8) {
      direction = null;
      pad.hidden = true;
      return;
    }
    dragged = true;
    const scale = Math.min(1, radius / distance);
    x = e.clientX - dx * scale;
    y = e.clientY - dy * scale;
    direction = { forward: -dy / distance, strafe: dx / distance, run: false, speedScale: distance >= 46 ? 0.78 : 0.58 };
    pad.hidden = false;
    pad.style.transform = `translate(${x - radius}px,${y - radius}px)`;
    knob.style.transform = `translate(${dx * scale}px,${dy * scale}px)`;
  });
  const end = e => {
    if (e.pointerId !== owner) return;
    const select = e.type === 'pointerup' && !blocked() && !dragged &&
      e.timeStamp - started < 500 && Math.hypot(e.clientX - x, e.clientY - y) < 8;
    stop();
    if (select) tap(tapScore(canvas, camera, e.clientX, e.clientY));
  };
  // The synthetic click after a canvas tap can otherwise hit the puzzle it just opened.
  canvas.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
  for (const event of ['blur', 'pagehide', 'resize']) window.addEventListener(event, stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  return {
    get touched() { return touched; },
    read(camView) {
      if (owner !== null && blocked()) stop();
      // Follow normally turns on left/right. Keep its heading stable while dragging.
      return direction && { ...direction, cameraYaw: camView.yaw, keepFacing: camView.view === 'follow', jump: false };
    },
  };
}

// Score a tap against the screen projection of an in-reach object, from
// its base to its marker or canopy. Off-screen and behind-camera taps miss.
function tapScore(canvas, camera, x, y) {
  const rect = canvas.getBoundingClientRect();
  const pt = camera.position.clone();
  return (target, height = 3) => {
    // Distance to the projected segment, without gaps between samples.
    const base = target.y ?? 0;
    pt.set(target.x, base, target.z);
    const depth = camera.position.distanceTo(pt);
    pt.project(camera);
    if (pt.z < -1 || pt.z > 1) return Infinity;
    const ax = rect.left + (1 + pt.x) * rect.width / 2 - x;
    const ay = rect.top + (1 - pt.y) * rect.height / 2 - y;
    pt.set(target.x, base + height, target.z).project(camera);
    const dx = rect.left + (1 + pt.x) * rect.width / 2 - x - ax;
    const dy = rect.top + (1 - pt.y) * rect.height / 2 - y - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const distance = Math.hypot(ax + t * dx, ay + t * dy);
    const radius = Math.max(36, Math.min(82, rect.height * 0.09));
    // If two silhouettes overlap, prefer the one facing the player.
    return distance <= radius ? distance + 0.5 * depth : Infinity;
  };
}
