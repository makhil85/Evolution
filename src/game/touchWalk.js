// One finger owns a floating stick. Sliding past the rim moves the centre
// with it, so reversing direction never requires dragging across the screen.
export function bindTouchWalk(canvas, blocked) {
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
    const scale = Math.min(1, radius / distance);
    x = e.clientX - dx * scale;
    y = e.clientY - dy * scale;
    direction = { forward: -dy / distance, strafe: dx / distance, run: false, speedScale: distance >= 46 ? 0.78 : 0.58 };
    pad.hidden = false;
    pad.style.transform = `translate(${x - radius}px,${y - radius}px)`;
    knob.style.transform = `translate(${dx * scale}px,${dy * scale}px)`;
  });
  const end = e => { if (e.pointerId === owner) stop(); };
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
