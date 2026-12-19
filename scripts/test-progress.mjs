import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const level = Number(process.argv[2]);
assert.ok([1,4].includes(level));
const data = new Map();
const store = {
  getItem: key => data.get(key) ?? null,
  setItem: (key,value) => data.set(key,String(value)),
  removeItem: key => data.delete(key),
  key: i => [...data.keys()][i],
  get length() { return data.size; }
};
Object.defineProperty(globalThis, 'localStorage', {value:store});
const profile = 'rocket_village_profile';
store.setItem(profile,JSON.stringify({difficulty:level}));
if (process.argv[3]) {
  const chapter = Number(process.argv[3]);
  globalThis.document = {documentElement:{dataset:{chapter}}};
  const { markSaveComplete } = await import('../src/space/completion.js');
  delete globalThis.document;
  const { CHAPTERS, chapterStatus } = await import('../src/launcher/profile.js');
  const key = CHAPTERS[chapter-1].store[level];
  store.setItem(key, JSON.stringify({index:35, stats:{played:3, water:7, keepMe:'yes'}}));
  store.setItem(profile,JSON.stringify({difficulty:level===1?4:1}));
  markSaveComplete({ship:{t:120}, stats:{played:4, water:9}});
  const save = JSON.parse(store.getItem(key));
  assert.ok(save.complete);
  assert.equal(save.index,35);
  assert.equal(save.stats.timeMinutes,2);
  assert.equal(save.stats.played,4);
  assert.equal(save.stats.water,9);
  assert.equal(save.stats.keepMe,'yes');
  markSaveComplete({ship:{t:180}, stats:{played:5}});
  const repeated = JSON.parse(store.getItem(key));
  assert.equal(repeated.stats.played,5);
  assert.equal(repeated.stats.water,9);
  assert.equal(repeated.stats.keepMe,'yes');
  store.removeItem(key);
  assert.ok(chapterStatus().every(c=>!c.done));
  store.setItem(profile,JSON.stringify({difficulty:level}));
  assert.deepEqual(chapterStatus().filter(c=>c.done).map(c=>c.n),[chapter]);
  process.exit(0);
}
for (const chapter of [5,6,7]) {
  execFileSync(process.execPath,[process.argv[1],String(level),String(chapter)],{stdio:'inherit'});
}
const {QUESTIONS} = await import('../src/game/questions.js');
const {loadSave, saveGame, restartRocket, createQuestEngine, LEGACY_STORE_KEY, STORE_KEY} = await import('../src/game/quests.js');
const {resetEverything, chapterStatus, CHAPTERS} = await import('../src/launcher/profile.js');
const {createScienceRules} = await import('../src/science/rules.js');
const {createCityRules} = await import('../src/city/rules.js');
const {markSaveComplete} = await import('../src/space/completion.js');
store.setItem(LEGACY_STORE_KEY,JSON.stringify({xp:765,launched:true}));
assert.equal(loadSave().xp,level === 4 ? 765 : 0);
store.setItem(STORE_KEY+'_hunt','old');
assert.ok(restartRocket());
assert.equal(loadSave().xp,0);
assert.equal(store.getItem(STORE_KEY+'_hunt'),null);
assert.ok(store.getItem(LEGACY_STORE_KEY));
resetEverything();
assert.equal(loadSave().xp,0);
assert.equal(store.getItem(LEGACY_STORE_KEY),null);
store.setItem(profile,JSON.stringify({difficulty:level}));
assert.equal(STORE_KEY,CHAPTERS[2].store[level]);
const science = createScienceRules({level,storage:store});
const city = createCityRules({level,storage:store});
science.state.built = true; science.save();
city.state.builtFinal = true; city.save();
let engine = createQuestEngine(loadSave());
let builds = 0;
for (let i = 0; i < 100; i++) {
  const step = engine.current();
  assert.ok(step);
  if (step.kind === 'launch') break;
  if (step.questionId) {
    const q = QUESTIONS[step.questionId];
    const answer = q.type === 'choice' ? q.choices.find(c=>c.correct).text : q.answers[0];
    assert.ok(engine.answer(q.id,answer),step.id);
    continue;
  }
  for (const [key,cost] of Object.entries(step.cost || {})) {
    engine.state.inventory[key] = Math.max(cost,engine.state.inventory[key] || 0);
  }
  // Save at the instant the first world effect starts, before animation ends.
  let saved = false;
  engine.onEffect(()=>{ if (!saved) saved = saveGame(engine.state); });
  assert.equal(engine.build(step.id).ok,true);
  assert.ok(saved,step.id);
  const resumed = createQuestEngine(loadSave());
  assert.ok(resumed.isComplete(step.id));
  assert.equal(resumed.build(step.id).ok,false);
  assert.deepEqual(resumed.state.inventory,engine.state.inventory);
  assert.equal(resumed.state.xp,engine.state.xp);
  assert.deepEqual(resumed.state.builtStages,engine.state.builtStages);
  engine = resumed;
  builds++;
}
assert.ok(builds > 0);
assert.equal(engine.current().kind,'launch');
assert.equal(store.getItem('rocket_village_done_ch3_L'+level),null);
// Another tab changes the profile before this tab finishes.
const other = level === 1 ? 4 : 1;
store.setItem(profile,JSON.stringify({difficulty:other}));
assert.ok(engine.launch().ok);
assert.ok(saveGame(engine.state));
markSaveComplete({});
assert.equal(JSON.parse(store.getItem(CHAPTERS[3].store[level])).complete,true);
for (const c of CHAPTERS.slice(0,4)) store.removeItem(c.store[level]);
assert.ok(chapterStatus().every(c=>!c.done));
store.setItem(profile,JSON.stringify({difficulty:level}));
assert.ok(chapterStatus().slice(0,4).every(c=>c.done));
assert.equal(chapterStatus()[4].locked,false);
resetEverything();
store.setItem(profile,JSON.stringify({difficulty:level}));
assert.ok(chapterStatus().every(c=>!c.done));
console.log('Level',level,builds,'build interruptions passed, unlocks retained on replay and cleared on reset');
