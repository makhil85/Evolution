// Exercise the real Chapter 7 retry entry points without a browser or real saves.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const key = 'level7_tau_ceti_v1';
const store = new Map();
globalThis.localStorage = {
  getItem: k => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, v),
  removeItem: k => store.delete(k),
};
let reloads = 0;
globalThis.location = { search: '', href: 'http://localhost/', reload() { reloads++; } };
globalThis.window = { location, addEventListener() {}, removeEventListener() {} };
globalThis.document = {
  documentElement: { dataset: { chapter: '7' } },
  createElement: () => ({ style: {}, addEventListener() {}, appendChild() {}, classList: { add() {} } }),
  body: { appendChild() {}, classList: { add() {} }, dataset: {} },
  head: { appendChild() {} }, getElementById: () => null, querySelector: () => null, addEventListener() {},
};

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
try {
  const { createMissions } = await vite.ssrLoadModule('/src/space/missions.js');
  const ship = { x: 10, z: 12, vx: 0, vz: 1, t: 1, angle: 0, fuel: 40, soi: 'sun' };
  const active = JSON.stringify({ stepId: 'c7_engine_check', stepIndex: 4, ship, answered: ['first'] });
  const act = JSON.stringify({ stepId: 'c7_push_gentle', stepIndex: 2, ship });
  const checkpoint = JSON.stringify({ stepId: 'c7_push_lesson', stepIndex: 3, ship });
  const opening = JSON.stringify({ stepId: 'c7_star_map', stepIndex: 1, ship });
  const legacy = JSON.stringify({ stepIndex: 2, ship });
  const cases = [
    ['missing act', 'restartAct', active, null, null, active],
    ['missing both', 'retryFromCheckpoint', active, null, null, active],
    ['corrupt act', 'restartAct', active, '{', checkpoint, active],
    ['bad question, good act', 'retryFromCheckpoint', active, act, 'null', act],
    ['malformed question', 'retryFromCheckpoint', active, act, '{', act],
    ['invalid collection', 'retryFromCheckpoint', active, act, '{"stepIndex":3,"answered":{}}', act],
    ['missing ship', 'retryFromCheckpoint', active, act, '{"stepIndex":3}', act],
    ['unrelated step', 'retryFromCheckpoint', active, act, '{"stepId":"other","stepIndex":3}', act],
    ['stale empty act', 'restartAct', active, '', null, active],
    ['stale empty question', 'retryFromCheckpoint', active, act, '', act],
    ['restore question', 'retryFromCheckpoint', active, act, checkpoint, checkpoint],
    ['restore act', 'restartAct', active, act, checkpoint, act],
    ['legacy index', 'retryFromCheckpoint', active, legacy, null, legacy],
    ['true initial act', 'restartAct', opening, '', null, null],
    ['true initial retry', 'retryFromCheckpoint', opening, '', '', null],
  ];
  const failures = [];
  for (const [name, method, current, start, retry, expected] of cases) {
    store.clear();
    store.set(key, current);
    if (start != null) store.set(key + '_act', start);
    if (retry != null) store.set(key + '_ckpt', retry);
    reloads = 0;
    const missions = createMissions({ hud: {}, ship });
    missions[method]();
    assert.equal(reloads, 1);
    if (localStorage.getItem(key) !== expected) failures.push(name);
  }
  assert.deepEqual(failures, []);
  console.log(cases.length + ' space checkpoint cases passed');
} finally { await vite.close(); }
