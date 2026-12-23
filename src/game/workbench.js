// A scratchpad local to one question. It never reads the answer key or writes the answer field.
function item(tag, label, parent) {
  const node = document.createElement(tag);
  node.textContent = label;
  parent.appendChild(node);
  return node;
}

function control(parent, label, run) {
  const button = item('button', label, parent);
  button.type = 'button';
  button.addEventListener('click', run);
  return button;
}

/** An independent scratch visual for the two Chapter 2 bridge questions. */
export function createBridgeVisual(q) {
  if (q.type !== 'text' || q.id !== 'bridge') return null;
  const short = q.prompt?.startsWith('Six posts. A plank goes');
  const measured = q.prompt?.startsWith('Bridge posts are placed');
  if (!short && !measured) return null;
  const visual = document.createElement('div');
  visual.className = 'rv-bridge';
  item('div', 'Tap each gap to add or remove a plank.', visual).className = 'rv-bridge__cue';
  const river = item('div', '', visual);
  river.className = 'rv-bridge__river';
  for (let i = 0; i < 6; i++) {
    const post = item('span', measured ? `${i * 3} m` : '', river);
    post.className = 'rv-bridge__post';
    post.setAttribute('role', 'img');
    post.setAttribute('aria-label', measured ? `Post ${i + 1}, ${i * 3} metres` : `Post ${i + 1}`);
    if (i === 5) continue;
    const gap = control(river, '+', () => {
      const placed = gap.getAttribute('aria-pressed') !== 'true';
      gap.setAttribute('aria-pressed', String(placed));
      gap.setAttribute('aria-label', `${placed ? 'Remove' : 'Add'} plank between posts ${i + 1} and ${i + 2}`);
      gap.textContent = placed ? '' : '+';
    });
    gap.className = 'rv-bridge__gap';
    gap.setAttribute('aria-pressed', 'false');
    gap.setAttribute('aria-label', `Add plank between posts ${i + 1} and ${i + 2}`);
  }
  return visual;
}
/** Interactive marks for the two countdown/rope questions; no answer is filled. */
export function createLaunchVisual(q) {
  if (q.id !== 'rocket_launch' || q.type !== 'text') return null;
  const { label, tiles: values } = q.visual?.rows?.[0] || {};
  const rope = label === 'Knots';
  if ((!rope && label !== 'Countdown') || !values?.length) return null;
  const visual = document.createElement('div');
  visual.className = `rv-launch-marks${rope ? ' is-rope' : ''}`;
  item('div', rope ? 'Tap each knot to mark it.' : 'Tap each countdown check to mark it.', visual).className = 'rv-launch-marks__cue';
  const row = item('div', '', visual);
  row.className = 'rv-launch-marks__row';
  for (const value of values) {
    const button = control(row, String(value), () => {
      const checked = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(checked));
    });
    button.className = 'rv-launch-marks__mark';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', rope ? `Knot at ${value}` : `Check at ${value} seconds`);
  }
  return visual;
}
export function createWorkbench(q) {
  if (q.type !== 'text') return null;
  const carts = q.id === 'm1' && q.prompt.startsWith('Four carts carry logs.');
  const towers = q.id === 'water' && q.prompt.startsWith('Four water towers');
  const filter = q.id === 'm3' && q.prompt.startsWith('A scientist keeps numbers from 1 to 9.');
  const tank = q.id === 'rocket_flow' && q.prompt.includes('24 litres');
  if (!carts && !towers && !filter && !tank) return null;
  const panel = document.createElement('details');
  panel.className = carts ? 'rv-workbench rv-workbench--carts' : 'rv-workbench';
  item('summary', filter ? 'Try crossing out numbers' : tank ? 'Try the tank valve'
    : carts ? 'Try it! Load the four carts together' : 'Try filling the towers', panel);
  const status = item('div', '', panel);
  status.setAttribute('aria-live', 'polite');
  const row = item('div', '', panel);
  if (carts) row.className = 'rv-workbench__carts';
  if (filter) {
    status.textContent = 'Tap a number to cross it out. Tap again to restore it.';
    for (let n = 1; n <= 9; n++) {
      const button = control(row, String(n), () => {
        button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
      });
      button.setAttribute('aria-pressed', 'false');
    }
    return panel;
  }
  if (tank) {
    const gauge = item('meter', '', row);
    gauge.max = 24;
    gauge.setAttribute('aria-label', 'Litres left');
    const drain = control(row, 'Drain 4 L', () => draw(gauge.value - 4));
    control(row, 'Refill', () => draw(24));
    function draw(amount) {
      gauge.value = amount;
      status.textContent = amount + ' L left. Each press opens the valve for one minute.';
      drain.disabled = amount === 0;
    }
    draw(24);
    return panel;
  }
  let first = 1;
  const step = carts ? 2 : 3;
  const bars = Array.from({ length: 4 }, () => item('span', '', row));
  const controls = item('div', '', panel);
  const down = control(controls, '−1 each', () => draw(first - 1));
  const up = control(controls, '+1 each', () => draw(first + 1));
  function draw(value) {
    first = value;
    down.disabled = value === 1;
    up.disabled = value === 30;
    let sum = 0;
    bars.forEach((bar, i) => {
      const n = value + step * i;
      bar.textContent = n;
      if (carts) {
        bar.dataset.cart = String(i + 1);
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', 'Cart ' + (i + 1) + ' with ' + n + ' logs');
      }
      bar.style.setProperty('--fill', (100 * n / (30 + step * 3)) + '%');
      sum += n;
    });
    status.textContent = carts
      ? sum + ' of 44 logs. ' + (sum === 44 ? 'Goal reached! Read the last cart.' : sum > 44 ? 'Too many. Try −1 each.' : 'Tap +1 each to add logs.')
      : sum + ' litres in all. Aim for 74.';
  }
  draw(first);
  return panel;
}
