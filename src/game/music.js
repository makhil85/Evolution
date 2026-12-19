// Quiet, synthesised background music.
//
// This module is deliberately opt-in: callers decide when music may play after
// the browser's user-gesture audio unlock. It uses Audio.tone so the master
// mute/volume gate remains in one place and never creates a second AudioContext.

const VILLAGE = Object.freeze({
  bpm: 78,
  melody: [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 783.99, 698.46],
  chords: [[261.63, 329.63, 392], [220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66]],
});

const SPACE = Object.freeze({
  bpm: 66,
  melody: [329.63, 392, 493.88, 392, 293.66, 369.99, 440, 369.99],
  chords: [[164.81, 246.94, 329.63], [146.83, 220, 293.66], [130.81, 196, 261.63], [98, 146.83, 196]],
});

/**
 * @param {import('./audio.js').Audio} audio
 * @param {boolean} [space=false] use the slower, airier space pattern
 * @returns {{setPlaying(boolean): void, dispose(): void}}
 */
export function createMusic(audio, space = false) {
  const pattern = space ? SPACE : VILLAGE;
  const beatMs = 60000 / pattern.bpm;
  let playing = false;
  let timer = null;
  let step = 0;
  let generation = 0;

  const gain = () => 0.048;
  const hidden = () => typeof document !== 'undefined' && document.hidden;

  function schedule(myGeneration) {
    if (!playing || myGeneration !== generation) return;
    if (timer !== null) { clearTimeout(timer); timer = null; }
    timer = setTimeout(() => {
      timer = null;
      if (!playing || myGeneration !== generation) return;
      if (!hidden() && audio.ready) {
        const note = pattern.melody[step % pattern.melody.length];
        audio.tone(note, { dur: beatMs / 1000 * 0.82, type: 'triangle', gain: gain(), music: true, attack: 0.06 });
        if (step % 4 === 0) {
          for (const freq of pattern.chords[(step / 4) % pattern.chords.length]) {
            audio.tone(freq, { dur: beatMs / 1000 * 3.6, type: 'sine', gain: gain() * 0.32, music: true, attack: 0.21 });
          }
        }
        step++;
      }
      schedule(myGeneration);
    }, hidden() ? Math.max(beatMs, 1000) : beatMs);
  }

  return {
    setPlaying(on) {
      const next = !!on;
      if (next === playing) return;
      playing = next;
      audio.musicLevel(next ? 1 : 0);
      generation++;
      if (!playing) {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        return;
      }
      schedule(generation);
    },
    dispose() {
      playing = false;
      generation++;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
