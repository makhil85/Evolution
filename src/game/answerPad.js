// Keep the question visible while entering a whole number on a touch device.
export function answerPad(row, input, question) {
  row.parentElement?.querySelector('.number-pad')?.remove();
  const numeric = globalThis.navigator?.maxTouchPoints && question.answers?.some(a => /^\d+$/.test(String(a)));
  input.inputMode = numeric ? 'none' : 'text';
  input.readOnly = !!numeric;
  if (!numeric) return;
  const pad = document.createElement('div');
  pad.className = 'number-pad';
  pad.style.cssText = 'display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;margin-top:8px';
  for (const key of ['1','2','3','4','5','⌫','6','7','8','9','0','Clear']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = key;
    if (key === '⌫') button.setAttribute('aria-label', 'Delete last digit');
    button.style.cssText = 'min-height:44px;padding:0;border-radius:10px;border:1px solid #58738d;background:#203450;color:white;font:700 ' + (key === 'Clear' ? '13px' : '18px') + ' system-ui;touch-action:manipulation;pointer-events:auto';
    button.addEventListener('click', () => {
      if (input.disabled) return;
      if (key === 'Clear') input.value = '';
      else if (key === '⌫') input.value = input.value.slice(0, -1);
      else input.value = (input.value + key).slice(0, 16);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    pad.appendChild(button);
  }
  row.after(pad);
}
