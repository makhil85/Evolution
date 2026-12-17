import assert from 'node:assert/strict';
import { createRetry } from '../src/space/retry.js';

// Exercise the real keyboard and click handlers without starting a WebGL renderer.
const host = new EventTarget();
globalThis.addEventListener = host.addEventListener.bind(host);
const mounted = new Set();
class Element extends EventTarget {
  children = new Map();
  attributes = new Map();
  setAttribute(name,value) { this.attributes.set(name,value); }
  appendChild(node) { mounted.add(node); }
  remove() { mounted.delete(this); }
  querySelector(selector) {
    if (!this.children.has(selector)) this.children.set(selector,new Element());
    return this.children.get(selector);
  }
  focus() { document.activeElement = this; }
  blur() { document.activeElement = null; }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
}
const find = name => [...mounted].find(el => el.className === name);
globalThis.document = {
  body: new Element(), head: new Element(), createElement: () => new Element(),
  querySelector: () => find('sp-retry-card') ?? null,
};
function key(code,shiftKey=false) {
  const event = Object.assign(new Event('keydown',{cancelable:true}),{key:code,code,shiftKey});
  host.dispatchEvent(event);
  return event.defaultPrevented;
}
const events = [];
let retries = 0;
let mapOpen = false;
const retry = createRetry({
  hud:{map:{isOpen:()=>mapOpen}},
  missions:{retryFromCheckpoint(){ retries++; }},
  bus:{emit:(name,value)=>events.push([name,value])},
});
const trigger = find('sp-retry');
function activation(target, key, repeat) {
  let stopped = false;
  const e = Object.assign(new Event('keydown',{cancelable:true}),{
    key, repeat, stopPropagation(){ stopped = true; },
  });
  target.dispatchEvent(e);
  assert.ok(stopped,'a focused Retry control owns the activation key');
  assert.equal(e.defaultPrevented,repeat,'only a new press can activate the button');
}
trigger.focus();
activation(trigger,'Enter',false);
activation(trigger,' ',true);
trigger.click();
const dialog = find('sp-retry-card');
const no = dialog.querySelector('.sp-retry-card__no');
const yes = dialog.querySelector('.sp-retry-card__yes');
assert.equal(document.activeElement,no);
assert.equal(key('Tab',true),true,'Shift+Tab must stay inside Retry');
assert.equal(document.activeElement,yes);
activation(dialog,'Enter',true);
assert.equal(key('Tab'),true,'Tab must wrap to the safe choice');
assert.equal(document.activeElement,no);
assert.equal(dialog.attributes.get('aria-modal'),'true');
assert.ok(dialog.attributes.has('aria-labelledby'));
assert.ok(key('Escape'));
assert.equal(find('sp-retry-card'),undefined);
assert.equal(document.activeElement,trigger);
assert.equal(retries,0);
retry.close();
assert.deepEqual(events,[['ui-modal',true],['ui-modal',false]]);
retry.open();
const underneath = new Element();
mapOpen = true;
underneath.focus();
retry.close();
assert.equal(document.activeElement,underneath);
assert.deepEqual(events.at(-1),['ui-modal',true]);
mapOpen = false;
retry.open();
const confirm = find('sp-retry-card').querySelector('.sp-retry-card__yes');
confirm.click();
confirm.click();
assert.equal(retries,1,'only one checkpoint reload per confirmation');
console.log('Retry keyboard, cancellation and single confirmation checks passed');
