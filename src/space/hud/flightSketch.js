// Brief demonstrations of the givens. No answer or extra step to dismiss.
const earth = '<circle r="20" fill="#428ee7"/><path fill="#71e2bc" d="M-18 -6Q-9 -22 4 -17L0 -6L-6 -5L-2 3L-8 12L-12 2Z M9 0L19 -4Q20 11 6 17Z"/>';
const moon = '<circle r="9" fill="#e5ecff"/><circle cx="-5" cy="-1" r="2.8" fill="#687493"/><circle cx="2" cy="4" r="2" fill="#acbcdc"/>';
const orbit = '<circle r="31" fill="none" stroke="#86bde8" stroke-dasharray="3 3"/>';
const scenes = {
  moonSample: ['<path d="M-36 27H36" stroke="#7589ad" stroke-width="3"/><g class="float"><rect x="-28" y="-10" width="56" height="32" rx="5" fill="#eca442"/><path d="M-12 -10V-18H12V-10" fill="none" stroke="#dcecff" stroke-width="5"/><text x="0" y="11" text-anchor="middle" font-family="system-ui" font-size="15" font-weight="700" fill="#192a45">12 kg</text></g>',
    'Lift the same sample box', 'Did the amount of rock change?'],
  moonFootprints: ['<circle r="34" fill="#aab9ca"/><g fill="#526981"><circle cx="-20" cy="-15" r="7"/><circle cx="22" cy="13" r="6"/><circle cx="-15" cy="21" r="4"/></g><g class="print" fill="#334868"><rect x="-6" y="-21" width="15" height="26" rx="7"/><rect x="-6" y="8" width="15" height="11" rx="3"/><path stroke="#aab9ca" stroke-width="2" d="M-6 -14H9M-6 -8H9M-6 -2H9M-6 13H9"/></g>',
    'One boot print from 1969', 'What wears away tracks on Earth?'],
  moonOrbit: [orbit + earth + '<g class="turn"><g transform="translate(31 0)">' + moon + '</g></g>',
    'Follow the dark crater', 'Which way does it face?'],
  firstOrbit: [orbit + earth + '<g class="turn"><path fill="#ffd576" d="M25 -7L37 -7L31 8Z"/></g>',
    'One lap takes 90 minutes', 'Count one sunrise per lap.'],
  cabinFloat: ['<rect x="-37" y="-27" width="74" height="54" rx="18" fill="#275373" stroke="#accbdb" stroke-width="3"/><g class="float"><path fill="#ffc857" d="M-20 6L15 -11L19 -3L-16 14Z"/><path fill="#fff2cf" d="M-20 6L-25 14L-16 14Z"/><path stroke="#ff92aa" stroke-width="9" d="M17 -8L22 -10"/></g>',
    'Watch the pencil', 'Gravity still pulls on it.'],
  wingsFolded: ['<path class="wind" stroke="#85deff" stroke-width="2" stroke-linecap="round" d="M-39 -16H-4M-25 -23H12M-28 18H6M-37 12H-22"/><path fill="#cdeaff" d="M-27 4Q-25 -18 34 5L-27 7Z"/>',
    'A wing in the sky', 'What changes in space?'],
  marsScan: ['<circle r="24" fill="#db7253"/><path stroke="#aa4236" stroke-width="5" d="M-19 1L12 7M-9 -11L16 -8"/><g class="turn"><circle cy="-32" r="6" fill="#ffe096"/></g>',
    'Each Mars day adds 40 min', 'How many extra hours in 36 days?'],
};

export function showFlightSketch(root, question) {
  const data = scenes[question.beat];
  if (!data || question.difficulty !== 'Level 4') return;
  const [art, title, detail] = data;
  const frame = document.createElement('div');
  frame.style.cssText = 'margin:6px 0;border-radius:14px;background:#102442';
  // Only the fixed drawings above enter this markup.
  frame.innerHTML = `<svg viewBox="0 0 358 88" role="img" aria-label="${title}. ${detail}" style="display:block;width:100%;height:84px">
    <g transform="translate(47 44)">${art}</g>
    <text x="100" y="38" fill="#ffdb8e" font-family="system-ui" font-weight="700" font-size="16">${title}</text>
    <text x="100" y="61" fill="#e0edff" font-family="system-ui" font-size="14">${detail}</text></svg>`;
  root.appendChild(frame);
  if (question.beat === 'firstOrbit') {
    const trial = document.createElement('div');
    trial.className = 'sp-orbit-trial';
    const lap = document.createElement('button');
    lap.type = 'button';
    lap.className = 'sp-replay';
    lap.textContent = 'Fly one lap';
    const readout = document.createElement('span');
    readout.setAttribute('aria-live', 'polite');
    readout.textContent = 'Try the first 4 laps';
    let count = 0;
    lap.addEventListener('click', () => {
      count = (count + 1) % 5;
      const mins = count * 90;
      readout.textContent = count ? count + (count === 1 ? ' sunrise' : ' sunrises') + ' in ' +
        Math.floor(mins / 60) + ' h ' + mins % 60 + ' min' : 'Try the first 4 laps';
      lap.textContent = count === 4 ? 'Reset laps' : 'Fly one lap';
      const ship = frame.querySelector('.turn');
      if (ship?.animate && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        for (const motion of ship.getAnimations()) motion.cancel();
        if (count) ship.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 950 });
      }
    });
    trial.append(readout, lap);
    root.appendChild(trial);
    return; // Only fly counted laps in this activity.
  }
  if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  if (!frame.animate) return;
  const motions = [];
  const print = frame.querySelector('.print');
  if (print) motions.push(print.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 1200 }));
  for (const [name, transform] of [['turn', 'rotate(360deg)'], ['float', 'translateY(-8px)'], ['wind', 'translateX(18px)']]) {
    const part = frame.querySelector('.' + name);
    if (!part) continue;
    const spin = name === 'turn';
    motions.push(part.animate([{ transform: 'none' }, { transform }], {
      duration: spin ? 4400 : 1100, iterations: spin ? 1 : 4, direction: spin ? 'normal' : 'alternate',
      easing: spin ? 'linear' : 'ease-in-out',
    }));
  }
  addReplay(frame, motions);
}

function addReplay(frame, motions) {
  if (!motions.length) return;
  const replay = document.createElement('button');
  replay.type = 'button';
  replay.className = 'sp-replay';
  replay.textContent = '↻ Replay';
  replay.addEventListener('click', () => {
    for (const motion of motions) {
      motion.currentTime = 0;
      motion.play();
    }
  });
  frame.classList.add('sp-demo');
  frame.appendChild(replay);
}

// Trace the question's own data, leaving every value visible throughout.
export function tracePattern(visual, question) {
  const { beat, difficulty } = question;
  if (!/^Level 4(?:$| )/.test(difficulty) || visual.hidden) return;
  const lights = beat === 'dockingLights';
  const solar = beat === 'panelFixed';
  if (!lights && !solar && beat !== 'satelliteSignal' && beat !== 'marsCraters') return;
  if (!visual.querySelectorAll) return;
  if (lights) visual.classList.add('sp-lights');
  const groups = [];
  if (lights) {
    for (const row of visual.querySelectorAll('.sp-visual__row')) groups.push([...row.querySelectorAll('.sp-tile')]);
  } else {
    const rows = visual.querySelectorAll('.sp-visual__row');
    for (const row of rows) {
      row.querySelectorAll('.sp-tile').forEach((tile, i) => (groups[i] ??= []).push(tile));
    }
  }
  const cue = document.createElement('div');
  cue.className = 'sp-trace';
  cue.textContent = solar ? 'Each block lasts 30 minutes. Watch for the shadow.'
    : lights ? 'Watch the direction and count the lights.'
    : beat === 'marsCraters' ? 'Match each strip to its crater count.'
    : 'Follow the signals. What changes each time?';
  visual.appendChild(cue);
  if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  if (!visual.animate) return;
  const motions = [];
  groups.forEach((group, i) => {
    if (group.some(tile => tile.textContent === '?')) return;
    for (const tile of group) {
      const shade = solar && i === 2;
      motions.push(tile.animate([
        { offset: 0, transform: 'none' },
        { offset: 0.15, backgroundColor: shade ? '#324967' : '#ffcf61', color: shade ? '#fff' : '#251904', transform: 'translateY(-3px)' },
        { offset: 0.85, backgroundColor: shade ? '#324967' : '#ffcf61', color: shade ? '#fff' : '#251904', transform: 'translateY(-3px)' },
        { offset: 1, transform: 'none' },
      ], { duration: 720, delay: i * 740 }));
    }
  });
  addReplay(cue, motions);
}
