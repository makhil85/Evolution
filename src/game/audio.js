// Sound, synthesised.
//
// Every sound here is generated with oscillators and noise at runtime - there
// are no audio files to download, nothing to licence, and the whole thing adds
// about 6 KB to the bundle instead of several megabytes. For a game whose
// vocabulary is chimes, thuds, hammering and a rocket, that is a fair trade.
//
// Browsers refuse to start audio without a user gesture, so nothing is created
// until the first key press or click; before that every call is a no-op rather
// than an error.

/** Master volume. Children's game, likely no headphones: keep it modest. */
import { createMusic } from './music.js';
import { gameStorage } from '../gameStorage.js';
const MASTER_GAIN = 0.32;
const SOUND_KEY = 'evolution_sound';

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    try { this.enabled = gameStorage()?.getItem(SOUND_KEY) !== 'off'; } catch { /* session only */ }
    this.lastFootstep = 0;

    this.lastAction = new Map();
    if (typeof window === 'undefined') return;
    // Touch activation can arrive on touchend, after pointerdown. Safari can
    // also interrupt a running context on lock, calls or a tab switch.
    const unlock = () => {
      if (this.enabled && this.ctx?.state !== 'running') this.ensure();
    };
    for (const event of ['pointerdown', 'touchend', 'click', 'keydown']) {
      window.addEventListener(event, unlock, { capture: true, passive: true });
    }
    const restore = () => { if (this.ctx && !document.hidden) unlock(); };
    window.addEventListener('pageshow', restore);
    window.addEventListener('visibilitychange', restore);
  }

  resume() {
    if (!this.enabled || !this.ctx || this.ctx.state === 'running') return;
    try { this.ctx.resume()?.catch?.(() => {}); } catch { /* retry on the next gesture */ }
  }

  ensure() {
    if (this.ctx && this.ctx.state !== 'closed') {
      this.resume();
      return this.ctx;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try { this.ctx = new Ctor(); } catch { return null; }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? MASTER_GAIN : 0;
    this.master.connect(this.ctx.destination);
    this.musicBus = this.ctx.createGain();
    this.musicBus.connect(this.master);
    this.resume();
    return this.ctx;
  }

  get ready() { return !!this.ctx && this.enabled; }
  get audible() { return this.ready && this.ctx.state === 'running' && !globalThis.document?.hidden; }
  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? MASTER_GAIN : 0;
  }

  musicLevel(level) {
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(level, this.ctx.currentTime, 0.04);
  }

  // Keep contact across render frames that have no physics step.
  contact(hit, dt, scripted = false) {
    if (hit && !scripted && !this.contactTime) this.action('bump');
    this.contactTime = hit ? 0.12 : Math.max(0, (this.contactTime || 0) - dt);
  }

  action(kind) {
    if (!this.ready || globalThis.document?.hidden) return;
    const now = this.ctx.currentTime;
    const gap = kind === 'bump' ? 0.45 : kind === 'click' ? 0.06 : 0.14;
    if (now - (this.lastAction.get(kind) ?? -Infinity) < gap) return;
    this.lastAction.set(kind, now);
    if (kind === 'deck-step') {
      this.noise(0.06, { gain: 0.075, freq: 490, q: 1.3, sweepTo: 230 });
    } else if (kind === 'scan-ready') {
      this.tone(660, { dur: 0.09, gain: 0.095, sweepTo: 880 });
      this.tone(990, { dur: 0.13, gain: 0.085, at: 0.09 });
    } else if (kind === 'lens-hit' || kind === 'lens-complete') {
      this.tone(523, { dur: 0.14, gain: 0.12 });
      this.tone(784, { dur: 0.20, gain: 0.10, at: 0.07 });
      if (kind === 'lens-complete') this.tone(1046, { dur: 0.32, gain: 0.09, at: 0.16 });
    } else if (kind === 'lens-miss') {
      this.tone(392, { dur: 0.15, gain: 0.095, sweepTo: 294 });
    } else if (kind === 'click') {
      this.tone(820, { dur: 0.045, gain: 0.085, sweepTo: 490 });
    } else if (kind === 'mark-on' || kind === 'mark-off') {
      const on = kind === 'mark-on';
      this.tone(on ? 640 : 440, { dur: 0.065, gain: 0.055, type: 'sine', sweepTo: on ? 780 : 350 });
    } else if (kind === 'pickaxe') {
      this.noise(0.075, { freq: 1850, gain: 0.12, q: 1.6, sweepTo: 650 });
      this.tone(1170, { dur: 0.16, gain: 0.075, type: 'triangle' });
      this.tone(235, { dur: 0.09, gain: 0.10, type: 'triangle', sweepTo: 140 });
    } else if (kind === 'bump') {
      this.tone(170, { dur: 0.17, gain: 0.24, type: 'triangle', sweepTo: 62 });
      this.noise(0.08, { freq: 310, gain: 0.12 });
    } else if (kind === 'axe') {
      this.noise(0.09, { freq: 910, gain: 0.22, sweepTo: 330 });
      this.tone(285, { dur: 0.105, gain: 0.18, type: 'triangle', sweepTo: 145 });
    } else if (kind === 'collect') {
      this.tone(590, { dur: 0.13, gain: 0.12, sweepTo: 960 });
    } else {
      const metal = kind === 'hammer' || kind === 'wrench';
      this.noise(0.095, { freq: metal ? 2200 : 1250, gain: 0.21, sweepTo: 470 });
      this.tone(metal ? 990 : 390, { dur: metal ? 0.22 : 0.10, gain: 0.14, type: 'triangle' });
      this.tone(metal ? 1430 : 185, { dur: 0.09, at: 0.025, gain: 0.09 });
    }
  }

  ring({ type, kind }) {
    if (!this.ready) return;
    if (type === 'shot') this.tone(720, { dur: 0.10, gain: 0.12, sweepTo: 250 });
    if (type === 'blast' && kind === 'ice') {
      this.tone(988, { dur: 0.19, gain: 0.14 });
      this.tone(1480, { dur: 0.15, gain: 0.09, at: 0.045 });
    } else if (type === 'blast' || type === 'crack') {
      this.tone(205, { type: 'triangle', dur: 0.16, gain: 0.21, sweepTo: 72 });
    } else if (type === 'bump') this.wrong();
  }

  /** One shaped oscillator note. The building block for most of these. */
  tone(freq, { dur = 0.18, type = 'sine', gain = 0.5, at = 0, sweepTo = null, attack = 0.008, music = false } = {}) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (sweepTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, sweepTo), t + dur);

    // Exponential decay, because linear fades sound synthetic.
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(g).connect(music ? this.musicBus : this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** Filtered noise burst: footsteps, thuds, hammering, rocket exhaust. */
  noise(dur = 0.2, { gain = 0.3, at = 0, freq = 900, q = 1, type = 'bandpass', sweepTo = null, fade = 0 } = {}) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + at;
    const frames = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, frames, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), t + dur);
    filter.Q.value = q;

    const g = this.ctx.createGain();
    if (fade) {
      // Independent noise sources need equal-power crossfades to avoid a pulsing roar.
      const rise = Float32Array.from({ length: 17 }, (_, i) => gain * Math.sin(i * Math.PI / 32));
      g.gain.setValueCurveAtTime(rise, t, fade);
      g.gain.setValueCurveAtTime(rise.slice().reverse(), t + dur - fade, fade);
    } else {
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }

    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // -------------------------------------------------------------------------
  // The game's vocabulary
  // -------------------------------------------------------------------------

  /** Soft scuff. Rate-limited, because it is driven from the movement loop. */
  footstep(running = false) {
    const now = performance.now();
    const gap = running ? 260 : 380;
    if (now - this.lastFootstep < gap) return;
    this.lastFootstep = now;
    this.noise(0.07, { gain: running ? 0.13 : 0.09, freq: 420 + Math.random() * 160, q: 1.4 });
  }

  /** Picking up a supply: a small bright two-note lift. */
  pickup(soft = false) {
    if (soft && !this.audible) return;
    const volume = soft ? 0.45 : 1;
    // Let the final tool strike sound before the supply chime.
    const at = soft ? 0.075 : 0;
    this.tone(880, { dur: 0.09, type: 'triangle', gain: 0.32 * volume, at });
    this.tone(1320, { dur: 0.13, type: 'triangle', gain: 0.26 * volume, at: at + 0.06 });
  }
  /** Right answer: a rising major arpeggio. Unmistakably "yes". */
  correct() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      this.tone(f, { dur: 0.3, type: 'triangle', gain: 0.3, at: i * 0.085 }));
  }

  /**
   * Wrong answer: gentle, low, short. Deliberately NOT a buzzer - a child who
   * is already unsure does not need to be told off by the sound design.
   */
  wrong() {
    this.tone(300, { dur: 0.16, type: 'sine', gain: 0.22, sweepTo: 232 });
  }

  /** A piece of a building dropping into place. */
  buildPiece(index = 0) {
    this.noise(0.11, { gain: 0.2, freq: 260 + index * 40, q: 2.2 });
    this.tone(150 + index * 22, { dur: 0.13, type: 'square', gain: 0.12 });
  }

  /** A structure finished. */
  buildComplete() {
    [392, 523.25, 659.25].forEach((f, i) =>
      this.tone(f, { dur: 0.38, type: 'triangle', gain: 0.26, at: i * 0.1 }));
  }

  /** A plank landing on the bridge: wood, not metal. */
  plank() {
    this.noise(0.14, { gain: 0.26, freq: 320, q: 1.6, sweepTo: 180 });
  }

  /** Station chime when a signpost becomes the active one. */
  stationReady() {
    this.tone(1174.66, { dur: 0.22, type: 'sine', gain: 0.2 });
    this.tone(1567.98, { dur: 0.26, type: 'sine', gain: 0.15, at: 0.09 });
  }

  /**
   * A single soft tick the instant "Press E" becomes available at whatever
   * the child is standing next to. This is distinct from `stationReady()`
   * (which marks a signpost becoming the world's ONE active target, once,
   * from a distance): this one fires every time the child arrives in reach
   * of something they can actually act on, so it has to be small enough to
   * hear a hundred times without noticing it as an effect.
   */
  promptReady() {
    this.tone(740, { dur: 0.07, type: 'sine', gain: 0.13 });
  }

  /** Rank up. Bigger than a correct answer, because it is. */
  rankUp() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) =>
      this.tone(f, { dur: 0.45, type: 'triangle', gain: 0.28, at: i * 0.09 }));
  }

  /**
   * Ignition and climb. A low rumble that builds, plus broadband exhaust that
   * sweeps down as she leaves - the sound equivalent of the camera pulling back.
   */
  ignition() {
    if (!this.audible) return;
    this.tone(58, { dur: 2.6, type: 'sawtooth', gain: 0.3, attack: 0.5 });
    this.tone(41, { dur: 3.0, type: 'square', gain: 0.16, attack: 0.7 });
    this.noise(0.25, { gain: 0.12, freq: 700, q: 0.6, sweepTo: 240 });
  }

  /** Rolling exhaust while the engine burns. Call at intervals, not per frame. */
  exhaust() {
    this.noise(0.42, { gain: 0.11, freq: 520, q: 0.5, sweepTo: 160 });
  }

  /** Short, rate-limited pulses only while real flight fuel is consumed. */
  flightBurn(starting) {
    if (!this.audible) return;
    const now = this.ctx.currentTime;
    if (now - (this.lastFlightBurn ?? -Infinity) < 0.18) return;
    this.lastFlightBurn = now;
    if (starting) this.exhaust();
    this.noise(0.34, { gain: 0.095, freq: 310, type: 'lowpass', q: 1, fade: 0.14 });
  }
  /** Reaching orbit. */
  orbit() {
    [659.25, 783.99, 987.77, 1318.5].forEach((f, i) =>
      this.tone(f, { dur: 0.7, type: 'sine', gain: 0.26, at: i * 0.13 }));
  }

  /** Fell short. Descending, resigned, but not punishing. */
  shortfall() {
    [587.33, 493.88, 392].forEach((f, i) =>
      this.tone(f, { dur: 0.4, type: 'sine', gain: 0.22, at: i * 0.14 }));
  }
}

export const audio = new Audio();

// The same switch follows the player through all seven chapters.
if (globalThis.document?.getElementById?.('rvBackToChapters')) {
  const music = createMusic(audio, /chapter[4-7]\.html/i.test(location.pathname));
  let wanted = false;
  try { wanted = gameStorage()?.getItem('evolution_music') === 'on'; } catch { /* session only */ }
  const bar = document.createElement('div');
  bar.id = 'rvAudio';
  const style = document.createElement('style');
  style.textContent = `
    #rvAudio { display:flex; gap:5px; position:fixed; top:8px; right:116px; z-index:99999 }
    #rvAudio button { color:#effaff; background:#15161c; border:1px solid #51647d; border-radius:18px;
      min-height:30px; padding:4px 9px; font:700 13px system-ui; cursor:pointer }
    #rvAudio button[aria-pressed=true] { border-color:#69c8b5; color:#acf2dd }
    #rvAudio button:focus-visible { outline:2px solid #ffb347 }
    body:has(#rvAudio) .pl-chip { right:330px }
    @media(max-width:980px){
      body:has(#rvAudio) .pl-chip { right:194px }
      #rvAudio .rv-audio-label {display:none}
      #rvAudio button {padding:3px 6px; min-width:30px}
    }
    @media(max-width:600px){ #rvAudio {gap:2px; right:110px} #rvAudio button {padding:3px 6px; font-size:12px}
      #rvAudio .rv-audio-label {display:none} }
  `;
  document.head.appendChild(style);
  function control(id, name, icon, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = id;
    button.setAttribute('aria-label', name);
    button.innerHTML = icon + ' <span class="rv-audio-label">' + name + '</span>';
    button.addEventListener('keydown', e => {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.stopPropagation();
        if (e.repeat) e.preventDefault();
      }
    });
    button.addEventListener('click', e => {
      action();
      if (audio.enabled) audio.ensure();
      try {
        gameStorage()?.setItem(SOUND_KEY, audio.enabled ? 'on' : 'off');
        gameStorage()?.setItem('evolution_music', wanted ? 'on' : 'off');
      } catch { /* session only */ }
      refresh();
      if (e.detail) button.blur();
    });
    bar.appendChild(button);
    return button;
  }
  const soundBtn = control('rvSound', 'Sound', '◖))', () => {
    audio.setEnabled(!audio.enabled);
    if (audio.enabled && audio.ensure()) audio.tone(660, { gain: 0.13 });
  });
  const musicBtn = control('rvMusic', 'Music', '♫', () => {
    wanted = !(wanted && audio.enabled);
    if (wanted) audio.setEnabled(true);
  });
  function refresh() {
    const play = wanted && audio.enabled;
    for (const [button, label, on] of [[soundBtn, 'Sound', audio.enabled], [musicBtn, 'Music', play]]) {
      button.setAttribute('aria-pressed', String(on));
      button.title = label + (on ? ' on' : ' off');
      button.querySelector('span').textContent = button.title;
      button.style.textDecoration = on ? '' : 'line-through';
    }
    music.setPlaying(play && audio.ready && !document.hidden);
  }
  document.body.appendChild(bar);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pagehide', () => music.setPlaying(false));
  window.addEventListener('pageshow', refresh);
  window.addEventListener('pointerdown', refresh, { once: true, capture: true });
  window.addEventListener('touchend', refresh, { once: true, capture: true, passive: true });
  window.addEventListener('keydown', refresh, { once: true, capture: true });
  document.addEventListener('click', e => {
    const button = e.target.closest?.('button:enabled, [role="button"]');
    if (!button || bar.contains(button)) return;
    if (button.matches('.rv-bridge__gap, .rv-launch-marks__mark')) {
      // Capture runs before the control toggles aria-pressed.
      audio.action(button.getAttribute('aria-pressed') === 'true' ? 'mark-off' : 'mark-on');
    } else audio.action('click');
  }, true);
  refresh();
}
