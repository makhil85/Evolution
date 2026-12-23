import { gameStorage } from '../../gameStorage.js';
// Chapter 4 HUD — the whole UI layer, built from the pieces in this folder.
//
// The integrator (main.js / controls.js, Phase 2) talks to exactly this file:
//
//   import { createHud } from './hud/hud.js';
//   const hud = createHud({ mount, bus });
//   hud.update(state)              // every frame, cheap
//   hud.setMission({...})          // J toggles it, this module owns that key
//   hud.toast(text, {kind, ms})    // stays up readMs(text); long text waits for a quiet moment, pauses while read
//   hud.askQuestion(q) -> Promise<{correct, attempts}>
//   hud.showFact(...) / hud.showDialogue(...) -> Promise
//   hud.openUpgrades(...) -> Promise<id|null>
//   hud.map.open()/close()/toggle()/update(...)   // M key, this module owns that too
//   hud.setMarkers([...])
//   hud.showControls()             // H key
//   hud.showEnd(...)
//   hud.closeCards()               // the step engine's jump: close every card up
//   hud.setVisible(bool)
//
// THE POINTER-EVENTS RULE (see hud.css) means this overlay never eats the
// camera drag: the root is inert, and only real controls opt back in.
//
// Every blocking surface (question / fact / dialogue / upgrades / controls /
// end / pause) shares ONE modalHost, so `bus.emit('ui-modal', ...)` fires
// from exactly one place and can never be forgotten or double-fired.

import './hud.css';
import { el, svg, heroName } from './domUtil.js';
import { iconInner } from './icons.js';
import { createInstruments } from './instruments.js';
import { createMarkers } from './markers.js';
import { createMap } from './map.js';
import { createMinimap } from './minimap.js';
import { createTransferPanel } from './transferPanel.js';
import { createModalHost } from './modalHost.js';
import { createQuestionModal } from './questionModal.js';
import { createOverlays } from './overlays.js';
import { inModalTurn } from './modalQueue.js';
import { createTally, flyIcons } from './tally.js';
import { readMs, needsClick, READ_MAX_MS, READ_MIN_MS } from '../../play/readTime.js';
import { IDLE_MS, isIdle, idleMs, isShort } from '../../play/readGate.js';
import { LEVEL } from '../level.js';

const MISSION_OPEN_KEY = 'space_ch4_mission_open';
const MISSION_FLASH_MS = 6000;
/** New messages are spaced out instead of arriving in a burst. */
const TOAST_GAP_MS = 1500;
const MAX_VISIBLE_TOASTS = 1;
/** A queued pure status line (a short one) older than this is dropped (its moment has passed). */
const TOAST_STALE_MS = 12000;
/** A waiting message, banner or the mission card looks again for a quiet moment this often. */
const QUIET_POLL_MS = 250;
/** Lead 2026-10-09 (critic): a line that has waited this long shows at the first short natural stop. */
const WAIT_CAP_MS = 15000;
const NATURAL_STOP_MS = 1000;
/** No words (and no pause) start until this long after the last read pause ended: no back-to-back freezes. */
const PAUSE_GAP_MS = 3000;
/** The mission card folds on any input at once; it unfolds after this long without input, and stays open this long. */
const CARD_UNFOLD_IDLE_MS = 3000;
const CARD_FOLD_HOLD_MS = 1500;
const CARD_POLL_MS = 100;

/**
 * How long a message stays up by itself: a child needs readMs() to read it
 * (lead 2026-10-09: "the writing comes and goes away too fast"). A caller's
 * longer `ms` is kept up to READ_MAX_MS; a shorter one is ignored.
 * @param {string|string[]} text
 * @param {number} [ms]
 */
function readLife(text, ms) {
  return Math.min(READ_MAX_MS, Math.max(readMs(text), Number.isFinite(ms) ? ms : 0));
}

/** A key event that should be ignored: typing into a field, or a held-down repeat. */
function isTypingTarget(e) {
  const t = e.target;
  return !!(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable));
}

export class Hud {
  /**
   * @param {object} options
   * @param {HTMLElement} [options.mount]
   * @param {{on:Function, off:Function, emit:Function}} [options.bus]
   */
  constructor(options = {}) {
    const mount = options.mount || document.body;
    this.bus = options.bus || { on() {}, off() {}, emit() {} };

    this.root = el('div', 'sp-hud');
    this.root.setAttribute('data-sp-hud', '1');

    this._toasts = [];
    this._toastQueue = [];
    this._toastNextAt = 0;
    this._toastSeen = new Map();
    this._readPending = 0; // cards waiting for a click (see _readCard)
    this._readPauses = 0; // texts being read that pause the game (see _readPause)
    this._pausedBy = new Set(); // what has the game paused: 'card', 'map', 'read' (see _setPauseSource)
    this._lastPauseEnd = -Infinity; // when the last read pause ended (_quietFor)
    this._goalNext = null; // the next goal banner, waiting for a quiet moment (announce)
    this._goalWait = 0;
    this._missionOpen = this._restoreMissionOpen();
    this._missionHold = false; // she opened the card: it stays open while she plays (see _watchPlay)
    this._missionFolded = false; // the card is folded to its title line while she plays
    this._unfoldedAt = -Infinity; // when the card last unfolded (it stays open CARD_FOLD_HOLD_MS)
    this._missionNow = undefined;
    // Every 'ui-modal' flag on the bus (cards and the map, but also the play-mode cards and
    // the retry card, which emit on the bus directly) joins the source-tagged pause below.
    this._wrapPauseBus();

    this._buildMission();
    this._buildRadiationSlot(); // instruments.js appends its own radiation banner; nothing to build here, kept for clarity
    // Clicking a warp pip asks for that warp, exactly like keys 1-4.
    // With the autopilot on, its Slow / Fast buttons set how fast it may go.
    this.instruments = createInstruments(this.root, {
      onWarp: (i) => this.bus.emit('warp-request', i),
      onAutoWarp: (i) => this.bus.emit('autopilot-warp-limit', i),
    });
    // The belt's mined tally sits under the mission card (acts/mining.js feeds it).
    this.tally = createTally(this._sidebar, { onOpenBay: () => this.bus.emit('upgrade-bay-request') });
    this.instruments.setOrbitInto(this._sidebar);
    this.markers = createMarkers(this.root, { leftPanel: this.instruments.leftColumn, rightPanel: this._sidebar });
    this._buildToasts();

    this._modalHost = createModalHost(this.root, { bus: this._pauseBus('card') });
    this._question = createQuestionModal(this._modalHost, ok => this.bus.emit('graded', ok));
    this._overlays = createOverlays(this._modalHost);
    this.map = createMap(this.root, { bus: this._pauseBus('map') });
    // Always-on top-down inset (bottom-right); click it for the full map.
    this.transfer = createTransferPanel(this.root);
    this.minimap = createMinimap(this.root, { onOpenMap: () => { if (!this._modalHost.isOpen()) this.map.open(); } });

    this._bindKeys();

    mount.appendChild(this.root);

    // Sensible non-empty defaults so nothing looks broken before the caller's
    // first update() lands.
    this.setMission({ act: '', title: 'Mission', objective: 'Getting the engines warm…', steps: [] });
    this._watchPlay();
  }

  // --- construction --------------------------------------------------------

  _buildMission() {
    const sidebar = el('div', 'sp-sidebar');
    this._sidebar = sidebar;

    const mission = el('div', 'sp-panel sp-mission');
    this._missionCard = mission;

    const toggle = el('button', 'sp-mission__toggle');
    toggle.type = 'button';
    const titleRow = el('span', 'sp-panel__title');
    titleRow.appendChild(svg(iconInner('rocket')));
    titleRow.appendChild(document.createTextNode('Mission'));
    toggle.appendChild(titleRow);
    this._missionPeek = el('span', 'sp-mission__peek', '');
    toggle.appendChild(this._missionPeek);
    const chev = svg(iconInner('chevronDown'));
    chev.classList.add('sp-mission__chev');
    toggle.appendChild(chev);
    toggle.addEventListener('click', () => this._missionClick());
    mission.appendChild(toggle);
    this._missionToggle = toggle;

    const body = el('div', 'sp-mission__body');
    this._missionAct = el('div', 'sp-mission__act', '');
    this._missionObjective = el('div', 'sp-mission__objective', '');
    this._missionSteps = el('ul', 'sp-mission__steps');
    body.append(this._missionAct, this._missionObjective, this._missionSteps);
    mission.appendChild(body);
    this._missionBody = body;

    sidebar.appendChild(mission);
    this.root.appendChild(sidebar);

    this._setMissionOpen(this._missionOpen, { remember: false });
  }

  // Placeholder hook kept separate from _buildMission for readability — the
  // radiation banner itself lives in instruments.js since it reacts to the
  // same per-frame state instruments.update() already reads.
  _buildRadiationSlot() {}

  _buildToasts() {
    this._toastLayer = el('div', 'sp-toasts');
    this._toastLayer.setAttribute('role', 'log');
    this._toastLayer.setAttribute('aria-live', 'polite');
    this.root.appendChild(this._toastLayer);
  }

  _restoreMissionOpen() {
    try { return gameStorage().getItem(MISSION_OPEN_KEY) === '1'; } catch { return false; }
  }

  _setMissionOpen(open, { remember = true } = {}) {
    this._missionOpen = !!open;
    // Opened by her (J, a click, the flash): it stays open while she plays, until she is idle.
    this._missionHold = !!open;
    this._setFolded(false);
    if (remember) {
      try { gameStorage().setItem(MISSION_OPEN_KEY, open ? '1' : '0'); } catch { /* private mode */ }
    }
  }

  /**
   * Lead F4 (2026-10-09): while she flies or walks the mission card folds to its
   * title line, so the objective does not cover the view. The remembered choice
   * (open or shut, MISSION_OPEN_KEY) is not touched by the folding. Hysteresis
   * (critic 2026-10-09): any input folds it at once; it unfolds only after
   * CARD_UNFOLD_IDLE_MS without input, and once unfolded it stays open for
   * CARD_FOLD_HOLD_MS before it may fold again (taps every 2 s no longer flicker).
   */
  _setFolded(on) {
    if (this._missionFolded !== !!on) {
      this._missionFolded = !!on;
      if (!on) this._unfoldedAt = performance.now();
    }
    this._applyMissionOpen();
  }

  _applyMissionOpen() {
    const showing = this._missionOpen && !this._missionFolded;
    this._missionCard.classList.toggle('is-collapsed', !showing);
    this._missionToggle.setAttribute('aria-expanded', String(showing));
  }

  /** A click on the card: a folded card opens in full; otherwise it opens or shuts as before. */
  _missionClick() {
    this._setMissionOpen(this._missionOpen && this._missionFolded ? true : !this._missionOpen);
  }

  /** Fold and unfold the card as she plays and stops (a poll: walks have no hud.update). */
  _watchPlay() {
    const idle = idleMs();
    if (this._missionHold && idle >= CARD_UNFOLD_IDLE_MS) this._missionHold = false;
    if (this._missionOpen && !this._missionHold) {
      if (this._missionFolded) {
        if (idle >= CARD_UNFOLD_IDLE_MS) this._setFolded(false);
      } else if (idle < CARD_POLL_MS && performance.now() - this._unfoldedAt >= CARD_FOLD_HOLD_MS) {
        this._setFolded(true);
      }
    }
    this._foldTimer = setTimeout(() => this._watchPlay(), CARD_POLL_MS);
  }

  _flashMission() {
    clearTimeout(this._missionFlashTimer);
    this._missionCard.classList.add('is-new');
    // Highlight the new title without changing the player's disclosure choice.
    this._missionFlashTimer = setTimeout(() => {
      this._missionCard.classList.remove('is-new');
    }, MISSION_FLASH_MS);
  }

  /**
   * J (mission), H (controls help), M (map), Esc (pause — only when nothing
   * else is already open; a question/fact/dialogue/upgrades modal and the map
   * both stop the Escape keydown from bubbling this far up when THEY should
   * handle it instead, so no double-handling guard is needed beyond the
   * isOpen() checks below for the rare case focus sits outside them.
   */
  _bindKeys() {
    this._onKey = (e) => {
      if (e.repeat || isTypingTarget(e) || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'KeyJ') {
        if (this._modalHost.isOpen() || this.map.isOpen()) return;
        this._setMissionOpen(!this._missionOpen);
        return;
      }
      if (e.code === 'KeyH') {
        if (this._modalHost.isOpen() || this.map.isOpen()) return;
        this.showControls();
        return;
      }
      if (e.code === 'KeyU') {
        // The upgrade bay (act3.js decides whether it can open right now).
        if (this._modalHost.isOpen() || this.map.isOpen()) return;
        this.bus.emit('upgrade-bay-request');
        return;
      }
      if (e.code === 'KeyN') {
        this.minimap.toggle();
        return;
      }
      if (e.code === 'KeyM') {
        if (this._modalHost.isOpen()) return; // never fight a question modal for the keyboard
        this.map.toggle();
        return;
      }
      if (e.key === 'Escape') {
        if (this._modalHost.isOpen() || this.map.isOpen()) return;
        this._overlays.pauseMenu({
          // main.js owns the modes; the HUD only asks it to run the picker.
          onMode: () => new Promise((done) => this.bus.emit('flight-mode-menu', done)),
          onRetry: () => this.bus.emit('retry-request'),
        });
      }
    };
    addEventListener('keydown', this._onKey);
  }

  // --- contract: mission card -----------------------------------------------

  /** @param {{act?:string, title?:string, objective?:string, steps?:{text:string, done?:boolean}[]}} mission */
  setMission(mission) {
    const m = mission && typeof mission === 'object' ? mission : {};
    const act = typeof m.act === 'string' ? m.act : '';
    const rawObjective = typeof m.objective === 'string' ? m.objective : '';
    const objective = this.root.classList.contains('is-touch') ? this.root.classList.contains('swipe-flight')
      ? rawObjective.replaceAll('Space', 'Burn').replace('turn around with the arrows', 'hold either side to turn. Lift to stop')
      : rawObjective.replaceAll('Space', '▲') : rawObjective;
    const steps = Array.isArray(m.steps) ? m.steps : [];

    this._missionAct.textContent = act;
    this._missionAct.hidden = !act;
    this._missionObjective.textContent = objective || 'Keep flying — the next step will appear here.';

    this._missionSteps.textContent = '';
    for (const step of steps) {
      if (!step || typeof step.text !== 'string') continue;
      const li = el('li', `sp-mission__step${step.done ? ' is-done' : ''}`, step.text);
      this._missionSteps.appendChild(li);
    }

    // The folded card shows the step's title only (the objective is for when she is idle).
    const title = typeof m.title === 'string' ? m.title : '';
    this._missionPeek.textContent = title || objective || act || 'Mission';

    if (this._missionNow !== undefined && this._missionNow !== objective) this._flashMission();
    this._missionNow = objective;
  }

  /**
   * The next goal, big across the top for a few seconds, then gone (lead
   * 2026-10-07: "explain the next goal and then remove it from screen").
   * @param {string} title  e.g. "Next goal: Mars"
   * @param {string} [text] what to do
   */
  announce(title, text = '', ms = 6500) {
    // Lead F3 (2026-10-09): the banner waits until she has stopped playing; the newest
    // goal replaces one still waiting.
    if (this.root.classList.contains('is-touch')) text = text.replaceAll('Space', this.root.classList.contains('swipe-flight') ? 'Burn' : '▲');
    this._goalNext = { title, text, ms, at: performance.now() };
    this._showGoalWhenQuiet();
  }

  _showGoalWhenQuiet() {
    clearTimeout(this._goalWait);
    this._goalWait = 0;
    const next = this._goalNext;
    if (!next) return;
    if (!this._quietFor(performance.now() - next.at)) { this._goalWait = setTimeout(() => this._showGoalWhenQuiet(), QUIET_POLL_MS); return; }
    this._goalNext = null;
    this._showGoal(next.title, next.text, next.ms);
  }

  _showGoal(title, text, ms) {
    // Stays up for readMs like a toast; a long one waits for a click instead.
    if (needsClick([title, text])) { this._readCard(text, title); return; }
    if (!this._goal) {
      this._goal = el('div', 'sp-goal');
      this._goal.setAttribute('role', 'status');
      this._goal.setAttribute('aria-live', 'polite');
      this._goalTitle = el('div', 'sp-goal__title');
      this._goalText = el('div', 'sp-goal__text');
      this._goal.append(this._goalTitle, this._goalText);
      this.root.appendChild(this._goal);
    }
    this._goalTitle.textContent = title;
    this._goalText.textContent = text;
    this._goalText.hidden = !text;
    this._goal.classList.remove('is-gone');
    this._goal.classList.add('is-on');
    clearTimeout(this._goalTimer);
    this._goalTimer = setTimeout(() => { this._goal.classList.remove('is-on'); this._goal.classList.add('is-gone'); }, readLife([title, text], ms));
    // A touch begun during a reading pause would be lost until the next press.
    // The mission panel keeps the objective available after this banner fades.
    if (!this.root.classList.contains('is-touch')) this._readPause([title, text]);
  }

  // --- contract: per-frame instruments --------------------------------------

  /** @param {object} state see CHAPTER4_PLAN.md / the module header for the shape */
  update(state) {
    this.instruments.update(state);
    this.tally.update(state?.tally || null);
  }

  /** Arc emoji icons from a screen point into an element (tally.js flyIcons). */
  flyIcons(opts) {
    flyIcons(opts);
  }

  // --- contract: markers -----------------------------------------------------

  setMarkers(markers) {
    this.markers.set(markers);
  }

  // --- contract: toasts --------------------------------------------------

  /**
   * A message for the child. It stays up for readMs(text) (5-10 s, see
   * src/play/readTime.js) even when a caller asks for less; a text too long
   * for that waits for a click instead (_readCard). A longer text waits until
   * she has had no input for IDLE_MS (at the first short natural stop after
   * WAIT_CAP_MS), then pauses the flight while it is read, with PAUSE_GAP_MS
   * between two pauses (lead 2026-10-09; a short status shows at once and never
   * pauses). Messages
   * queue behind the one on screen rather than pushing it out early.
   * @param {string} text
   * @param {{kind?: 'info'|'good'|'warn', ms?: number, navigationHint?: boolean}} [opts]  ms is a floor: a longer reading time is kept, a shorter one ignored
   */
  toast(text, opts = {}) {
    const message = typeof text === 'string' ? text.trim() : '';
    if (!message) return;
    // The same message again within 10 s is a duplicate (play-test: "Next
    // stop: the asteroid belt" twice, two capture toasts, two warp refusals).
    const now = performance.now();
    const seenAt = this._toastSeen.get(message);
    const shownNow = this._toasts.some((e) => e.message === message);
    if (shownNow || (seenAt !== undefined && now - seenAt < 10000)) return;
    this._toastSeen.set(message, now);
    const newestShown = this._toasts[this._toasts.length - 1];
    const sameAsNewest = !!newestShown && newestShown.message === message;
    // While she has to act (focus mode) only warnings get through; the rest
    // wait (they used to cover the landing gauge and the aim panel). Nothing
    // gets past a card she is reading, and a third message waits for a slot.
    const held = (this._focus && opts.kind !== 'warn') || this._readPending > 0;
    const full = this._toasts.length >= MAX_VISIBLE_TOASTS;
    // Lead 2026-10-02: messages came too fast and went too quickly. A new one
    // waits until TOAST_GAP_MS after the last one appeared, and anything
    // already waiting goes first (the same text still merges straight away).
    // Lead F1/F2 (2026-10-09): words only when she is not playing. A short status may
    // show while she plays; anything longer waits for a no-input moment (_canShow).
    const waits = held || full || this._toastQueue.length > 0 || now < this._toastNextAt || !this._canShow(message);
    if (!sameAsNewest && waits) {
      this._toastQueue = this._toastQueue.filter((q) => q.text !== message);
      this._toastQueue.push({ text: message, opts, at: now });
      if (!this._toastQueueTimer) this._drainToasts();
      return;
    }
    this._show(message, opts);
  }

  /** Put one message on screen now (toast() has checked that it may go). */
  _show(message, opts = {}) {
    const now = performance.now();
    const newest = this._toasts[this._toasts.length - 1];
    if (!newest || newest.message !== message) this._toastNextAt = now + TOAST_GAP_MS;
    // Too long to read by itself: a card with an OK button, not a toast.
    if (needsClick(message)) { this._readCard(message); return; }

    if (newest && newest.message === message) {
      newest.repeat += 1;
      newest.countEl.textContent = `×${newest.repeat}`;
      newest.countEl.hidden = false;
      clearTimeout(newest.timer);
      newest.timer = setTimeout(() => this._dismissToast(newest), readLife(message, opts.ms));
      return;
    }
    // A longer text pauses the flight while she reads it; a short status never does.
    // Deck directions repeat the navigation arrow. Keep touch movement live.
    if (!opts.navigationHint && !isShort(message, LEVEL)) this._readPause(message);

    const kind = ['good', 'warn'].includes(opts.kind) ? opts.kind : 'info';
    const node = el('div', `sp-toast is-${kind}`);
    node.appendChild(el('span', null, message));
    const countEl = el('span', 'sp-toast__count', '');
    countEl.hidden = true;
    node.appendChild(countEl);

    const entry = { node, countEl, message, repeat: 1, timer: 0 };
    entry.timer = setTimeout(() => this._dismissToast(entry), readLife(message, opts.ms));
    this._toasts.push(entry);
    this._toastLayer.appendChild(node);
  }

  /**
   * A card with an OK button for text too long to read by itself (needsClick).
   * The game pauses under it (ui-modal, from the shared host) until she clicks
   * OK, or presses Enter, Space or Escape. It takes its turn in modalQueue.js
   * like every other card, and holds the toasts behind it (_readPending).
   * @param {string} text
   * @param {string} [title]
   */
  _readCard(text, title = '') {
    this._readPending += 1;
    inModalTurn(() => this._waitForHost().then(() => new Promise((resolve) => {
      const host = this._modalHost;
      let closed = false;
      let armed = false; // OK answers only after READ_MIN_MS, so a held Space cannot close it
      let armTimer = 0;
      const finish = () => {
        if (closed) return;
        closed = true;
        clearTimeout(armTimer);
        host.backdrop.removeEventListener('keydown', onKey);
        host.close(); // the pause sources (_setPauseSource) keep the game paused under the big map or another card
        this._readPending -= 1;
        this._holdEnded();
        resolve();
      };
      // Keys never reach the flight from this card; a repeat (a held Space) never answers it.
      const onKey = (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if (e.repeat || !armed) return;
        finish();
      };
      host.open((root) => {
        if (title) root.appendChild(el('h3', 'sp-modal__title', title));
        root.appendChild(el('p', 'sp-modal__body', text));
        const actions = el('div', 'sp-modal__actions');
        const ok = el('button', 'sp-btn sp-btn--wait', 'OK');
        ok.type = 'button';
        // Dimmed with a fill for the first READ_MIN_MS: time to read before it answers.
        const fill = el('span', 'sp-btn__fill');
        fill.style.animationDuration = `${READ_MIN_MS}ms`;
        ok.appendChild(fill);
        ok.addEventListener('click', () => { if (armed) finish(); });
        actions.appendChild(ok);
        root.appendChild(actions);
        host.backdrop.addEventListener('keydown', onKey);
        armTimer = setTimeout(() => { armed = true; ok.classList.remove('sp-btn--wait'); fill.remove(); }, READ_MIN_MS);
        setTimeout(() => { try { ok.focus(); } catch { /* detached */ } }, 0);
      }, { onEscape: () => { if (armed) finish(); } });
    })));
  }

  /** Some card or the big map is still up, so the game stays paused under it. */
  _stillPaused() {
    return this.map.isOpen() || !!document.querySelector('.sp-modal:not([hidden]), .sp-retry-card, .pl-back');
  }

  /**
   * May this text go up now? A short status always may (it never pauses); a longer
   * one only once she has had no input for IDLE_MS (src/play/readGate.js).
   */
  _canShow(text, waited = 0) {
    return isShort(text, LEVEL) || this._quietFor(waited);
  }

  /**
   * A quiet moment for words that pause the game: no read pause running or just ended
   * (PAUSE_GAP_MS, so four lines do not freeze the game for 16 s), and she has had no
   * input for IDLE_MS. A line that has waited WAIT_CAP_MS shows at the first short
   * natural stop instead (NATURAL_STOP_MS), so guidance is never lost to a long burn.
   */
  _quietFor(waited = 0) {
    if (this._readPauses > 0 || performance.now() - this._lastPauseEnd < PAUSE_GAP_MS) return false;
    return isIdle(IDLE_MS) || (waited >= WAIT_CAP_MS && isIdle(NATURAL_STOP_MS));
  }

  /**
   * Text she has to read is up: the game pauses for its reading time (readMs), then
   * goes on by itself (lead 2026-10-09: "give the child time to read by pausing the game").
   */
  _readPause(text) {
    this._readPauses += 1;
    this._setPauseSource('read', true);
    setTimeout(() => {
      this._readPauses -= 1;
      if (this._readPauses === 0) { this._lastPauseEnd = performance.now(); this._setPauseSource('read', false); }
    }, readMs(text));
  }

  /**
   * Route every 'ui-modal' emitted on the shared bus through the source-tagged pause, so
   * a card that closes (a station, a quest, the retry card: they emit on the bus directly)
   * never unpauses the game under a text still being read (critic 2026-10-09). The bus keeps
   * its own emit (__rawEmit) for the one flag the HUD sends on.
   */
  _wrapPauseBus() {
    const bus = this.bus;
    if (typeof bus.emit !== 'function') return;
    if (!bus.__rawEmit) {
      const raw = bus.emit;
      bus.__rawEmit = (name, payload) => raw.call(bus, name, payload);
      bus.emit = (name, payload) => {
        if (name === 'ui-modal') bus.__pauseHud?._setPauseSource('play', payload);
        else bus.__rawEmit(name, payload);
      };
    }
    bus.__pauseHud = this;
  }

  /** The cards and the map emit 'ui-modal' through this: their flag joins the others (_setPauseSource). */
  _pauseBus(source) {
    return {
      emit: (name, on) => { if (name === 'ui-modal') this._setPauseSource(source, on); else this.bus.emit(name, on); },
    };
  }

  /** Emit on the bus without going back through the pause wrap (see _wrapPauseBus). */
  _emitRaw(name, payload) {
    if (this.bus.__rawEmit) this.bus.__rawEmit(name, payload);
    else this.bus.emit(name, payload);
  }

  /**
   * The game is paused while any source says so: a card, the big map, or text she is
   * reading. One 'ui-modal' flag goes on the bus for all of them, so a text ending
   * never unpauses under a card, and a card closing never unpauses under a text.
   */
  _setPauseSource(source, on) {
    if (on) this._pausedBy.add(source); else this._pausedBy.delete(source);
    const paused = this._pausedBy.size > 0 || this._stillPaused();
    this._emitRaw('ui-modal', paused);
  }

  /** Resolves once the shared card host is free (the pause menu can hold it). */
  _waitForHost() {
    return new Promise((resolve) => {
      const tick = () => { if (this._modalHost.isOpen()) setTimeout(tick, 250); else resolve(); };
      tick();
    });
  }

  /** Toasts held back by a card she was reading go on once it is shut. */
  _releaseToasts() {
    if (this._readPending === 0 && this._toastQueue.length && !this._toastQueueTimer) this._drainToasts();
  }

  /**
   * A hold on the queue ended (a card shut, focus off): the queued messages
   * start their age again, so time spent held never counts against them.
   */
  _holdEnded() {
    const now = performance.now();
    for (const q of this._toastQueue) q.at = now;
    this._releaseToasts();
  }

  /** Show queued messages one at a time, TOAST_GAP_MS apart, as slots free up. */
  _drainToasts(delay = null) {
    const wait = delay ?? Math.max(0, this._toastNextAt - performance.now());
    this._toastQueueTimer = setTimeout(() => {
      this._toastQueueTimer = 0;
      // A card or a dismissed toast calls this again when it can go on.
      if (this._readPending || this._toasts.length >= MAX_VISIBLE_TOASTS) return;
      // Drop what is out of date: a pure status line (a few words) this old belongs to a
      // moment that has passed. Guidance never goes for age (critic 2026-10-09: it waits
      // for a quiet moment, see WAIT_CAP_MS); good and warning messages are never dropped.
      const now = performance.now();
      if (!this._focus) {
        this._toastQueue = this._toastQueue.filter((q) => q.opts?.kind === 'good' || q.opts?.kind === 'warn' || !isShort(q.text, LEVEL) || now - q.at < TOAST_STALE_MS);
      }
      // While she has to act only warnings get through (setFocus(false) drains again).
      // A longer message also waits for a quiet moment (_canShow): look again soon.
      const allowed = (q) => !this._focus || q.opts?.kind === 'warn';
      const i = this._toastQueue.findIndex((q) => allowed(q) && this._canShow(q.text, now - q.at));
      if (i < 0) {
        // Only a quiet moment is missing (focus ending drains at once, see setFocus).
        if (this._toastQueue.some(allowed)) this._drainToasts(QUIET_POLL_MS);
        return;
      }
      const [next] = this._toastQueue.splice(i, 1);
      this._show(next.text, next.opts);
      if (this._toastQueue.length) this._drainToasts();
    }, wait);
  }

  /** Focus mode (hud.css .is-focus): only what she needs while she has to act. */
  setFocus(on) {
    if (this._focus === !!on) return;
    this._focus = !!on;
    this.root.classList.toggle('is-focus', this._focus);
    if (!this._focus) this._holdEnded();
  }

  // A route can change while a long instruction is waiting for an input break.
  dismissToast(message) {
    if (!message) return;
    this._toastQueue = this._toastQueue.filter((q) => q.text !== message);
    this._toastSeen.delete(message);
    for (const entry of this._toasts.slice()) {
      if (entry.message === message) this._dismissToast(entry);
    }
  }

  _dismissToast(entry) {
    const i = this._toasts.indexOf(entry);
    if (i < 0) return;
    this._toasts.splice(i, 1);
    clearTimeout(entry.timer);
    entry.node.classList.add('is-out');
    setTimeout(() => entry.node.remove(), 220);
    // A slot is free: the next waiting message may go.
    this._releaseToasts();
  }

  // --- contract: blocking overlays --------------------------------------

  /** @returns {Promise<{correct:boolean, attempts:number}>} */
  // Every blocking card below takes its turn in modalQueue.js (one FIFO): the
  // host has one slot, and a card opened over another would leave the first
  // one's promise pending for ever (lead review, 2026-10-08).
  askQuestion(question) {
    // Two wrong tries (lead rule): main.js's onOutOfTries sends her back to
    // the start of the act. The promise then never resolves - the page reloads.
    return inModalTurn(() => this._question.askQuestion(question).then((res) => {
      if (res?.failed && this.onOutOfTries) { this.onOutOfTries(); return new Promise(() => {}); }
      return res;
    }));
  }

  /** @returns {Promise<void>} */
  showFact(fact) {
    return inModalTurn(() => this._overlays.showFact(fact));
  }

  /** @returns {Promise<void>} */
  showDialogue(lines) {
    return inModalTurn(() => this._overlays.showDialogue(lines));
  }

  /** @returns {Promise<string|null>} */
  openUpgrades(opts) {
    return inModalTurn(() => this._overlays.openUpgrades(opts));
  }

  /** Easy / Medium / Hard picker. Resolves the chosen mode id, or null. */
  chooseFlightMode(opts) {
    return inModalTurn(() => this._overlays.chooseFlightMode(opts));
  }

  /** A picker of a few options. Resolves the chosen id, or null. */
  choose(opts) {
    return inModalTurn(() => this._overlays.choose(opts));
  }

  showControls() {
    return this._overlays.showControls();
  }

  /** @returns {Promise<'again'>} */
  showEnd(data) {
    return inModalTurn(() => this._overlays.showEnd(data));
  }

  isModalOpen() {
    return this._modalHost.isOpen() || this.map.isOpen();
  }

  /**
   * Close whatever the HUD has up (the card host: a question, a dialogue, a
   * fact, the pause menu; and the big map). Used by the step engine's jump, so
   * the new step's card is not put up under an old one.
   */
  closeCards() {
    this._modalHost.close();
    if (this.map.isOpen()) this.map.close();
  }

  // --- misc ------------------------------------------------------------

  setVisible(visible) {
    this.root.classList.toggle('is-hidden', !visible);
  }

  destroy() {
    removeEventListener('keydown', this._onKey);
    for (const entry of this._toasts.slice()) this._dismissToast(entry);
    clearTimeout(this._missionFlashTimer);
    clearTimeout(this._foldTimer);
    clearTimeout(this._goalWait);
    this.root.remove();
  }
}

/**
 * @param {{mount?: HTMLElement, bus?: {on:Function, off:Function, emit:Function}}} [options]
 * @returns {Hud}
 */
export function createHud(options) {
  return new Hud(options);
}

export default createHud;

// Re-exported so lab pages / tests can build a minimal name without pulling
// in the whole profile module directly.
export { heroName };
