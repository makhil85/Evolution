import assert from 'node:assert/strict';
const store = () => {
  const data = new Map();
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k,v) => data.set(k,String(v)),
    removeItem: k => data.delete(k),
    key: i => [...data.keys()][i],
    get length() { return data.size; },
  };
};
const normal = store();
const review = store();
Object.defineProperty(globalThis,'localStorage',{value:normal});
Object.defineProperty(globalThis,'sessionStorage',{value:review,configurable:true});
globalThis.location = {search:'?unlock=all'};
const profile = 'rocket_village_profile';
const save = 'level3_rocket_village_v2';
normal.setItem(profile, JSON.stringify({name:'Mira',difficulty:4}));
normal.setItem(save,'original');
const {gameStorage} = await import('../src/gameStorage.js');
function link(href, origin = 'https://game.test') {
  return { origin, getAttribute: () => href, setAttribute: (_, value) => { href = value; } };
}
location.origin = 'https://game.test';
const links = [link('index.html'), link('chapter3.html?play=1#top'),
  link('index.html', 'https://elsewhere.test'), link('#local')];
globalThis.document = { querySelectorAll: () => links, addEventListener() {} };
const {resetEverything, loadProfile, saveProfile, unlockAll, chapterStatus} = await import('../src/launcher/profile.js');
delete globalThis.document;
assert.deepEqual(links.map(a => a.getAttribute()), ['index.html?unlock=all',
  'chapter3.html?play=1&unlock=all#top', 'index.html', '#local']);
assert.equal(loadProfile().name,'Mira');
assert.equal(chapterStatus().every(c => !c.locked),true);
location.search = '';
assert.equal(unlockAll(),true, 'same page keeps the same storage and review mode');
location.search = '?unlock=all';
assert.equal(gameStorage().getItem(save),null);
saveProfile({name:'Review'});
gameStorage().setItem(save,'jump');
const reload = await import('../src/gameStorage.js?reload');
assert.equal(reload.gameStorage().getItem(save),'jump');
assert.equal(loadProfile().name,'Review');
resetEverything();
assert.equal(loadProfile().name,'');
assert.equal(gameStorage().getItem(save),null);
Object.defineProperty(globalThis,'sessionStorage',{get(){throw Error('blocked')}});
assert.equal(gameStorage(),null);
assert.equal(saveProfile({name:'Blocked'}),false);
const {createHunt} = await import('../src/play/hunt.js');
const hunt = createHunt({data:{steps:[]},storageKey:'blocked'});
assert.equal(hunt.isFound(),false);
location.search='';
const play = await import('../src/gameStorage.js?normal');
assert.equal(play.gameStorage().getItem(save),'original');
assert.equal(JSON.parse(play.gameStorage().getItem(profile)).name,'Mira');
console.log('Review progress, reload, reset and blocked storage isolated from normal play');
