// Keep the question visible while entering a number or compass direction on a touch device.
export function answerPad(row, input, question) {
  row.parentElement?.querySelector('.number-pad')?.remove();
  const decimal = question.answers?.some(a => /^\d+\.\d+$/.test(String(a)));
  const numeric = globalThis.navigator?.maxTouchPoints && (decimal || question.answers?.some(a => /^\d+$/.test(String(a))));
  const directions = ['North', 'East', 'South', 'West'];
  const compass = globalThis.navigator?.maxTouchPoints && question.answers?.some(a => directions.some(d => d.toLowerCase() === String(a).toLowerCase()));
  input.readOnly = !!(numeric || compass);
  input.inputMode = input.readOnly ? 'none' : 'text';
  if (!input.readOnly) return;
  const pad = document.createElement('div');
  pad.className = 'number-pad';
  pad.style.cssText = 'display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;margin-top:8px';
  if (compass) pad.style.gridTemplateColumns = 'repeat(4,minmax(0,1fr))';
  for (const key of compass ? directions : ['1','2','3','4','5','⌫','6','7','8','9','0',decimal ? '.' : 'Clear']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = key;
    if (key === '⌫') button.setAttribute('aria-label', 'Delete last digit');
    if (key === '.') button.setAttribute('aria-label', 'Decimal point');
    button.style.cssText = 'min-height:44px;padding:0;border-radius:10px;border:1px solid #58738d;background:#203450;color:white;font:700 ' + (compass || key === 'Clear' ? '13px' : '18px') + ' system-ui;touch-action:manipulation;pointer-events:auto';
    button.addEventListener('click', () => {
      if (input.disabled) return;
      if (compass) input.value = key;
      else if (key === 'Clear') input.value = '';
      else if (key === '⌫') input.value = input.value.slice(0, -1);
      else if (key === '.' && input.value.includes('.')) return;
      else if (key === '.' && !input.value) input.value = '0.';
      else input.value = (input.value + key).slice(0, 16);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    pad.appendChild(button);
  }
  row.after(pad);
}
