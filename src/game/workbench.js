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

export function createWorkbench(q) {
  if (q.type !== 'text') return null;
  const carts = q.id === 'm1' && q.prompt.startsWith('Four carts carry logs.');
  const towers = q.id === 'water' && q.prompt.startsWith('Four water towers');
  const filter = q.id === 'm3' && q.prompt.startsWith('A scientist keeps numbers from 1 to 9.');
  const tank = q.id === 'rocket_flow' && q.prompt.includes('24 litres');
  if (!carts && !towers && !filter && !tank) return null;
  const panel = document.createElement('details');
  panel.className = 'rv-workbench';
  item('summary', filter ? 'Try crossing out numbers' : tank ? 'Try the tank valve'
    : carts ? 'Try loading the carts' : 'Try filling the towers', panel);
  const status = item('div', '', panel);
  status.setAttribute('aria-live', 'polite');
  const row = item('div', '', panel);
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
      bar.style.setProperty('--fill', (100 * n / (30 + step * 3)) + '%');
      sum += n;
    });
    status.textContent = carts ? sum + ' logs in all. Aim for 44.' : sum + ' litres in all. Aim for 74.';
  }
  draw(first);
  return panel;
}
