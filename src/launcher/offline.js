const byId = id => document.getElementById(id);
const button = byId('download-game'), status = byId('download-state'), progress = byId('download-progress');
const sw = navigator.serviceWorker;
let reg, ready = false, checking = false;
function say(message, label) {
  status.textContent = message;
  if (label) { button.disabled = false; button.textContent = label; progress.hidden = true; }
}
function failed() {
  checking = false;
  say(ready ? 'Update interrupted. Your installed game is still ready offline.' :
    'Download interrupted. Check the connection and free space, then retry.', 'Retry download');
}
function observe(worker) {
  if (!worker) return;
  const change = () => {
    if (worker.state === 'redundant') failed();
    if (worker.state === 'installed' && reg.active) say('Update downloaded. Finish any open games before switching.', 'Use update');
    if (worker.state === 'activated') worker.postMessage('verify');
  };
  worker.addEventListener('statechange',change);
  change();
}
function watch(r) {
  if (reg === r) return;
  reg = r;
  r.addEventListener('updatefound', () => observe(r.installing));
  observe(r.installing || r.waiting);
  r.active?.postMessage('verify');
}
if (sw && window.isSecureContext && import.meta.env.PROD) {
  sw.addEventListener('message', ({data}) => {
    if (data.type === 'failed') failed();
    if (data.type === 'verified') {
      ready = data.ok;
      if (!reg?.installing && !reg?.waiting && !checking)
        say(ready ? 'Ready offline · All 7 chapters and Mini' : 'Missing files. Connect to repair the download.',
          ready ? 'Check for updates' : 'Repair download');
    }
    if (data.type === 'progress') {
      button.disabled = true;
      progress.hidden = false;
      progress.max = data.total;
      progress.value = data.finished;
      say('Saving the game · ' + Math.floor(data.finished / data.total * 100) + '%');
    }
  });
  sw.addEventListener('controllerchange', () => {
    checking = false;
    sw.controller?.postMessage('verify');
  });
  sw.getRegistration('./').then(r => {
    if (r?.scope === new URL('./',location.href).href) watch(r);
  }).catch(failed);
  button.onclick = async () => {
    if (reg?.waiting) { reg.waiting.postMessage('activate'); return; }
    if (!navigator.onLine) { failed(); return; }
    button.disabled = true;
    checking = true;
    say(ready ? 'Checking for updates…' : 'Preparing download…');
    try {
      if (reg?.active && !ready && !reg.installing) {
        await reg.unregister();
        reg = null;
      }
      if (!reg) watch(await sw.register('./sw.js', {scope:'./',updateViaCache:'none'}));
      else await reg.update();
      checking = false;
      if (reg.waiting) observe(reg.waiting);
      else if (reg.active && !reg.installing) reg.active.postMessage('verify');
    } catch { failed(); }
  };
} else {
  button.hidden = true;
  say('For offline installation, open the GitHub Pages link in Safari or Chrome.');
}


const backupKeys = /^(rocket_village_|level3_rocket_village_|evolution_|rv-|space_ch4_mission_open$)/;
const backupStatus = byId('backup-state');
byId('backup-save').addEventListener('click', () => {
  try {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (backupKeys.test(key)) data[key] = localStorage.getItem(key);
    }
    const blob = new Blob([JSON.stringify({format:'evolution-save',version:1,data}, null, 2)], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'evolution-save.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    backupStatus.textContent = 'Save downloaded. Keep it somewhere safe.';
  } catch { backupStatus.textContent = 'Could not save the backup. Check storage access.'; }
});
byId('backup-load').addEventListener('change', async e => {
  try {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5_000_000) throw Error('large');
    const payload = JSON.parse(await file.text());
    if (payload.format !== 'evolution-save' || payload.version !== 1 || !payload.data ||
        typeof payload.data !== 'object' || Array.isArray(payload.data)) throw Error('invalid');
    const entries = Object.entries(payload.data);
    if (!entries.length || entries.some(([key,value]) => !backupKeys.test(key) || typeof value !== 'string')) throw Error('invalid');
    if (!confirm('Restore this save? Existing Evolution progress on this device will be replaced.')) return;
    const old = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i); if (backupKeys.test(key)) old[key] = localStorage.getItem(key);
    }
    try {
      for (const key of Object.keys(old)) localStorage.removeItem(key);
      for (const [key,value] of entries) localStorage.setItem(key,value);
    } catch (err) {
      for (const key of Object.keys(payload.data)) localStorage.removeItem(key);
      for (const [key,value] of Object.entries(old)) localStorage.setItem(key,value);
      throw err;
    }
    backupStatus.textContent = 'Save restored. Open the game to continue.';
  } catch { backupStatus.textContent = 'That backup could not be restored. Your current progress was kept.'; }
  finally { e.target.value = ''; }
});
