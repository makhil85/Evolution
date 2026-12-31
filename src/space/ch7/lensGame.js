import { gameStorage } from '../../gameStorage.js';
// Chapter 7, Part D: the game "Where is it really?" (lead 2026-10-08: "we see an
// object in one place but where it actually is, it's not in the same place").
// Stars round a black hole show where their light ARRIVES. She taps where each
// star REALLY is. The rules are in lensLogic.js; this card draws them.
//
// Easy: a dotted ring (the Einstein ring) and "the real place is closer to the
// hole" are on the card; a big tolerance. Medium: the same, no ring hint.
// Hard: a smaller tolerance, and a faint second image on the other side to read.
// A miss costs a life (4 on Easy, 3 otherwise); lives gone: try again. Finding a
// star shows its light path, bent round the hole, from the real star to the
// image she saw. The grown-up Skip (unlock mode) finds them all.
//
// Opens in the play-mode modal layer like the Chapter 6 cards and pauses the game
// through the bus's 'ui-modal'. Test hook while open: window.__lens = { state(),
// solve(), tap(x, y) (theta_E units, y up), done() }.
import { el, openLayer } from '../../play/ui.js';
import { injectStyles } from '../../lesson/card.js';
import { t } from '../level.js';
import { skipButton } from '../../play/grownUp.js';
import { FLIGHT_MODE_KEY } from '../contracts.js';
import {
  SHADOW_SHARE, newGame, tapGame, truePoint, seenPoint, faintPoint, lightPath, ruleTap, missDirection,
} from './lensLogic.js';

const W = 800; const H = 450; // the same stage as the lessons and the 2-D cards
const CX = 400; const CY = 225;
const UNIT = 95;              // pixels per Einstein radius
const SHADOW_PX = SHADOW_SHARE * UNIT;
const MODES = ['easy', 'medium', 'hard'];

const CSS_ID = 'ch7-lens-css';
// Lead 2026-10-09: every button must be on screen at 1280x720, 1280x600 and 1024x640.
// The picture takes the height the text and the buttons leave (the 340 px, measured in
// the browser), at 16:9 and at most 640 px wide. The card still scrolls if a window is shorter.
const CSS = `
.lens-card .ls-line { min-height: 1.45em; margin: 4px 0 0; font-size: 15px; }
.lens-card .lens-canvas { display: block; width: min(100%, 640px, max(320px, calc((100vh - 340px) * 16 / 9))); height: auto; margin: 8px auto 0; border-radius: 12px; background: #05060c; touch-action: none; cursor: crosshair; }
.lens-card .ls-actions { margin-top: 10px; }
@media (orientation: landscape) and (max-height: 740px) and (min-width: 700px) {
  .ls-card.lens-card {
    display: grid; grid-template-columns: minmax(0, 1fr) minmax(265px, 33%);
    grid-template-rows: auto auto auto 1fr auto; gap: 10px 16px; padding: 12px 14px;
  }
  .lens-card .pl-eyebrow { display: none; }
  .lens-card .pl-title { grid-column: 1 / -1; margin: 0; font-size: 21px; }
  .lens-card .lens-canvas { grid-column: 1; grid-row: 2 / 5; width: min(100%, calc((100dvh - 162px) * 16 / 9)); margin: auto; }
  .lens-card .ls-line { grid-column: 2; line-height: 1.35; margin: 0; }
  .lens-card .ls-actions { grid-column: 1 / -1; margin: 0; }
}
.lens-card .lens-count { font-weight: 700; color: #ffd27a; }
.lens-card [role="status"] { color: #a6eaff; min-height: 3em; }
.lens-card .lens-canvas:focus-visible { outline: 3px solid #ffd27a; outline-offset: 3px; }
`;
function injectCss() {
  if (document.getElementById(CSS_ID)) return;
  const s = document.createElement('style'); s.id = CSS_ID; s.textContent = CSS; document.head.appendChild(s);
}

/** The flying mode she chose (Medium if none), like the Chapter 6 cards. */
function flyingMode() {
  try { const m = gameStorage().getItem(FLIGHT_MODE_KEY); return MODES.includes(m) ? m : 'medium'; } catch { return 'medium'; }
}

const toPx = (p) => ({ x: CX + p.x * UNIT, y: CY - p.y * UNIT });
const fromPx = (x, y) => ({ x: (x - CX) / UNIT, y: (CY - y) / UNIT });
const pathPx = (star) => lightPath(star).map(toPx);

/** Faint distant stars for the backdrop (a fixed pattern, so every card looks the same). */
function backdrop() {
  let s = 11;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const out = [];
  for (let i = 0; i < 90; i++) out.push({ x: rnd() * W, y: rnd() * H, r: 1 + rnd() * 1.4, a: 0.25 + rnd() * 0.6 });
  return out;
}

function drawDot(c, x, y, r, col) {
  const g = c.createRadialGradient(x, y, 0, x, y, r * 3);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, col); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 3, 0, Math.PI * 2); c.fill();
}

function drawPath(c, pts, col, dash) {
  c.save();
  c.strokeStyle = col; c.lineWidth = 3; c.lineCap = 'round';
  c.setLineDash(dash);
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
  c.stroke();
  // An arrowhead at the end: the light arrives there, at the place we see.
  const a = pts[pts.length - 2]; const b = pts[pts.length - 1];
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  c.setLineDash([]);
  c.fillStyle = col; c.beginPath();
  c.moveTo(b.x, b.y);
  c.lineTo(b.x - Math.cos(ang - 0.5) * 14, b.y - Math.sin(ang - 0.5) * 14);
  c.lineTo(b.x - Math.cos(ang + 0.5) * 14, b.y - Math.sin(ang + 0.5) * 14);
  c.closePath(); c.fill();
  c.restore();
}

function drawX(c, x, y, col) {
  c.save(); c.strokeStyle = col; c.lineWidth = 4; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x - 11, y - 11); c.lineTo(x + 11, y + 11); c.moveTo(x + 11, y - 11); c.lineTo(x - 11, y + 11); c.stroke();
  c.restore();
}

/** The whole card picture: backdrop, hole, the stars as they look, and the feedback. */
function paint(c, g, field, mode, fb, now) {
  c.fillStyle = '#05060c'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#ffffff';
  for (const s of field) { c.globalAlpha = s.a; c.fillRect(s.x, s.y, s.r, s.r); }
  c.globalAlpha = 1;

  // Easy's hint: the dotted Einstein ring, where a star behind the hole would make a full circle of light.
  if (mode === 'easy') {
    c.save(); c.strokeStyle = 'rgba(255,230,160,0.55)'; c.lineWidth = 2; c.setLineDash([6, 8]);
    c.beginPath(); c.arc(CX, CY, UNIT, 0, Math.PI * 2); c.stroke(); c.restore(); // radius 1 theta_E
  }

  // The hole: a hot glow round a black shadow.
  const glow = c.createRadialGradient(CX, CY, SHADOW_PX * 0.9, CX, CY, UNIT * 0.75);
  glow.addColorStop(0, 'rgba(255,190,90,0.85)'); glow.addColorStop(0.35, 'rgba(255,120,40,0.35)'); glow.addColorStop(1, 'rgba(255,120,40,0)');
  c.fillStyle = glow; c.beginPath(); c.arc(CX, CY, UNIT * 0.75, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#000000'; c.beginPath(); c.arc(CX, CY, SHADOW_PX, 0, Math.PI * 2); c.fill();

  // Stars she has found: a gold mark where they really are.
  g.stars.forEach((star, i) => {
    if (i < g.next) { const p = toPx(truePoint(star)); c.fillStyle = '#ffd27a'; c.beginPath(); c.arc(p.x, p.y, 5, 0, Math.PI * 2); c.fill(); }
  });
  // The stars as they LOOK (the bright image); on Hard also the faint one on the other side.
  g.stars.forEach((star, i) => {
    if (i < g.next) return;
    const p = toPx(seenPoint(star));
    // Only the next star scores. Keep the other images visible for context.
    if (i === g.next) {
      c.save();
      c.strokeStyle = '#72eaff'; c.lineWidth = 3;
      c.beginPath(); c.arc(p.x, p.y, 18, 0, Math.PI * 2); c.stroke();
      drawDot(c, p.x, p.y, 6, '#9eeaff');
      c.restore();
    } else drawDot(c, p.x, p.y, 4, '#cfeaff');
    if (mode === 'hard') { const f = toPx(faintPoint(star)); c.fillStyle = 'rgba(207,234,255,0.35)'; c.beginPath(); c.arc(f.x, f.y, 3, 0, Math.PI * 2); c.fill(); }
  });

  // Feedback: a hit draws the bent light from the real star to the image she saw; a miss marks the tap.
  if (fb) {
    if (fb.hit) drawPath(c, pathPx(g.stars[fb.star]), 'rgba(255,210,122,0.95)', [10, 6]);
    else drawX(c, toPx(fb.tap).x, toPx(fb.tap).y, '#ff8a8a');
  }

  // The sparkle when the last star is found.
  if (g.status === 'won') {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + now * 0.0005;
      const r = 150 + 20 * Math.sin(now * 0.004 + i);
      c.fillStyle = `rgba(255,230,160,${0.35 + 0.35 * Math.sin(now * 0.006 + i)})`;
      c.beginPath(); c.arc(CX + Math.cos(a) * r, CY - Math.sin(a) * r * 0.6, 3, 0, Math.PI * 2); c.fill();
    }
  }
}

/**
 * Play the card. Resolves { won, mode, lives } when she is done or skips it.
 * @param {{ bus?: object, mode?: string, rnd?: () => number }} opts
 */
export function playLens({ bus = null, mode = flyingMode(), rnd = Math.random } = {}) {
  injectStyles(); injectCss();
  const card = el('div', 'pl-card ls-card lens-card');
  card.dataset.game = 'lens';
  const eyebrow = el('div', 'pl-eyebrow', t('Holodeck · Echo the robot', 'Holodeck · Echo'));
  const title = el('h2', 'pl-title', t('Where is it really?', 'Where is it really?'));
  const tip = el('p', 'ls-line', t(
    'Bent light shifts the image outward. Find the real star between the blue circle and the black hole. Tap the real star.',
    'Blue circle to hole. Tap closer to the hole.',
  ));
  const canvas = el('canvas', 'lens-canvas');
  canvas.width = W; canvas.height = H;
  const status = el('p', 'ls-line lens-count');
  const msg = el('p', 'ls-line');
  msg.setAttribute('role', 'status');
  const actions = el('div', 'ls-actions');
  const againBtn = el('button', 'ls-btn', t('Try again', 'Try again')); againBtn.type = 'button'; againBtn.hidden = true;
  const doneBtn = el('button', 'ls-btn', t('Done ✓', 'Done ✓')); doneBtn.type = 'button'; doneBtn.disabled = true;
  actions.append(againBtn, doneBtn);
  card.append(eyebrow, title, tip, canvas, status, msg, actions);
  const c = canvas.getContext('2d');
  const field = backdrop();

  let g = newGame(mode, rnd);
  let fb = null;
  let closed = false;
  let raf = 0;
  let keyPt = { x: 0, y: 0 };
  let keyboardAim = false;
  let keyboardMoved = false;
  let finishFn;
  const done = new Promise((r) => { finishFn = r; });

  const hardText = () => (mode === 'hard' ? t('Hard: a faint second image is on the far side. Read the bright one.', 'Read the bright star.') : '');
  function refresh() {
    redraw();
    const lives = '♥'.repeat(Math.max(0, g.lives));
    status.textContent = `${t('Stars found', 'Found')}: ${g.next} / ${g.stars.length}   ${lives}`;
    if (g.status === 'won') msg.textContent = t('You found them all! You read the bent light like a scientist.', 'You found them all!');
    else if (g.status === 'lost') msg.textContent = t('Out of tries. Light can be tricky! Have another go.', 'Oops! Have another go.');
    else if (fb && !fb.hit) {
      const direction = missDirection(g.stars[fb.star], fb.tap);
      msg.textContent = direction === 'line'
        ? t('Aim along the line from the blue circle to the center of the hole.', 'Stay on the line from the blue circle to the hole.')
        : direction === 'in'
          ? t('Too far out. Move a little closer to the black hole.', 'Try closer to the hole.')
          : t('Too far in. Move back toward the blue circle.', 'Try closer to the blue circle.');
    }
    else if (fb && fb.hit) msg.textContent = mode === 'easy'
      ? t('Yes! The real star was a little nearer the hole than it looked.', 'Yes! The real star was a little nearer the hole.')
      : t('Yes! The light bent round the hole, so the star looked further out.', 'Yes! That is where it really is.');
    else msg.textContent = hardText();
    againBtn.hidden = g.status !== 'lost';
    doneBtn.disabled = g.status !== 'won';
    doneBtn.classList.toggle('is-ready', g.status === 'won');
    if (g.status === 'lost') againBtn.focus();
    else if (g.status === 'won') doneBtn.focus();
  }

  function act(pt, silent = false) {
    if (closed || g.status !== 'playing') return;
    g = tapGame(g, pt);
    if (!silent) bus?.emit?.('game-sound', g.status === 'won' ? 'lens-complete' : g.last.hit ? 'lens-hit' : 'lens-miss');
    fb = { tap: pt, hit: g.last.hit, star: g.last.star };
    refresh();
  }

  function frame(now) {
    if (closed) return;
    paint(c, g, field, mode, fb, reduced.matches ? 0 : now);
    if (keyboardAim && g.status === 'playing' && document.activeElement === canvas) {
      const p = toPx(keyPt);
      c.save(); c.strokeStyle = '#ffd27a'; c.lineWidth = 3;
      c.strokeRect(p.x - 14, p.y - 14, 28, 28);
      c.beginPath(); c.moveTo(p.x - 20, p.y); c.lineTo(p.x + 20, p.y);
      c.moveTo(p.x, p.y - 20); c.lineTo(p.x, p.y + 20); c.stroke(); c.restore();
    }
    raf = 0;
    if (g.status === 'won' && !reduced.matches) redraw();
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function redraw() {
    if (!closed && !raf) raf = requestAnimationFrame(frame);
  }
  canvas.addEventListener('focus', redraw);
  canvas.addEventListener('blur', redraw);

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || g.status !== 'playing') return;
    e.preventDefault(); canvas.focus();
    const r = canvas.getBoundingClientRect();
    keyboardAim = false;
    keyboardMoved = false;
    act(fromPx((e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)));
  });
  canvas.tabIndex = 0; canvas.setAttribute('role', 'application'); canvas.setAttribute('aria-label', globalThis.navigator?.maxTouchPoints ? 'Tap the real star between the blue circle and the black hole.' : t('Lens aiming canvas. Use arrow keys to move the crosshair, then Enter to try.', 'Lens aiming. Use arrows, then Enter.'));
  againBtn.addEventListener('click', () => { g = newGame(mode, rnd); fb = null; keyPt = { x: 0, y: 0 }; keyboardMoved = false; keyboardAim = false; refresh(); canvas.focus(); });

  const layer = openLayer(card, {
    onKey(e) {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return; }
      if (document.activeElement !== canvas || g.status !== 'playing') return;
      if (e.key.startsWith('Arrow')) {
        e.preventDefault(); redraw(); keyboardAim = true; keyboardMoved = true;
        const d = 0.12; const maxX = (W / 2) / UNIT; const maxY = (H / 2) / UNIT;
        keyPt.x += e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0;
        keyPt.y += e.key === 'ArrowUp' ? d : e.key === 'ArrowDown' ? -d : 0;
        keyPt.x = Math.max(-maxX, Math.min(maxX, keyPt.x)); keyPt.y = Math.max(-maxY, Math.min(maxY, keyPt.y));
      } else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && keyboardMoved) {
        e.preventDefault(); act({ ...keyPt });
      }
    },
    onClose() { try { bus?.emit?.('ui-modal', false); } catch { /* bus gone */ } },
  });
  try { bus?.emit?.('ui-modal', true); } catch { /* bus gone */ }

  function finish() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    layer.close();
    if (window.__lens === api) delete window.__lens;
    finishFn({ won: g.status === 'won', mode, lives: g.lives });
  }
  doneBtn.addEventListener('click', () => { if (g.status === 'won') finish(); });

  const api = {
    get open() { return !closed; },
    state: () => ({ mode, status: g.status, found: g.next, total: g.stars.length, lives: g.lives }),
    /** Finds every star (the grown-up Skip, and the bot test). */
    solve() { while (g.status === 'playing') act(truePoint(g.stars[g.next]), true); return g.status === 'won'; },
    /** One tap, in theta_E units (y up): the bot test and the console use it. */
    tap(x, y) { act({ x, y }); return g.status; },
    /** Test hook only: where the next star really is, and where it looks (theta_E units). */
    aim() { const s = g.stars[g.next]; return s ? { true: truePoint(s), seen: seenPoint(s) } : null; },
    /** The rule a child can learn: tap where the bright image's rule says the star is. */
    rule() { return g.stars[g.next] ? ruleTap(g.stars[g.next], mode) : null; },
    done() { finish(); return closed; },
  };
  window.__lens = api;
  // Unlock mode only: a grown-up can skip the game.
  const skip = skipButton(() => { api.solve(); finish(); }, 'ls-btn ls-btn--ghost');
  if (skip) actions.prepend(skip);

  refresh();
  canvas.focus();
  return done;
}
