import assert from 'node:assert/strict';
import { createTouchPad } from '../src/space/hud/touch.js';
import { createControls } from '../src/space/controls.js';

class Element extends EventTarget {
  classes = new Set();
  classList = {
    add: name => this.classes.add(name), remove: name => this.classes.delete(name), toggle() {},
  };
  captures = new Set();
  setPointerCapture(id) { this.captures.add(id); }
  hasPointerCapture(id) { return this.captures.has(id); }
  releasePointerCapture(id) { this.captures.delete(id); }
  children = [];
  attrs = {};
  append(...nodes) { this.children.push(...nodes); }
  appendChild(node) { this.append(node); }
  insertBefore(node) { this.children.unshift(node); }
  setAttribute(key, value) { this.attrs[key] = value; }
}
globalThis.location = { search: '?touch=1' };
globalThis.document = Object.assign(new EventTarget(), { createElement: () => new Element() });
globalThis.window = new EventTarget();
globalThis.addEventListener = window.addEventListener.bind(window);
globalThis.removeEventListener = window.removeEventListener.bind(window);
const listeners = [];
const bus = {
  on(type, fn) { if (type === 'ui-modal') listeners.push(fn); },
  modal(open) { for (const fn of listeners) fn(open); },
};
const controls = createControls({bus,element:new Element()});
const pad = createTouchPad(new Element(),{controls,bus});
const buttons = pad.el.children.flatMap(group => group.children);
const find = name => buttons.find(btn => btn.className.split(' ').includes(name));
const action = find('is-aim');
const right = find('is-right');
const pointer = (btn, type, pointerId) => btn.dispatchEvent(Object.assign(new Event(type),{pointerId}));

for (const [state, label] of [
  [{autoAim:true},'AIM'],
  [{onFoot:true},'JUMP'],
  [{onFoot:true,ringRun:true},'FIRE'],
  [{ringRun:true},'FIRE'],
  [{onFoot:true},'JUMP'],
  [{autoAim:false},'STEADY'],
]) {
  pad.update(state);
  assert.equal(action.labelEl.textContent,label);
  assert.equal(action.attrs['aria-label'].toUpperCase(),label);
}
pad.update({onFoot:true,ringRun:true});
pointer(right,'pointerdown',1);
pointer(action,'pointerdown',2);
assert.equal(controls.sample().turn,1);
assert.equal(controls.sample().steady,true);
assert.equal(controls.isDown('KeyQ'),true);
pointer(action,'pointercancel',2);
assert.equal(controls.sample().steady,false);
assert.equal(controls.sample().turn,1);
pointer(right,'lostpointercapture',1);
assert.equal(controls.sample().turn,0);
// A missed lift must never leave a second finger stuck after an interruption.
const ring = {onFoot:true,ringRun:true};
for (const [name,interrupt] of [
  ['blur',()=>window.dispatchEvent(new Event('blur'))],
  ['pagehide',()=>window.dispatchEvent(new Event('pagehide'))],
  ['hidden',()=>{
    document.hidden=true;
    document.dispatchEvent(new Event('visibilitychange'));
    document.hidden=false;
  }],
  ['modal',()=>{
    bus.modal(true);
    pointer(action,'pointerdown',17);
    bus.modal(false);
  }],
  ['scene',()=>pad.update({onFoot:true})],
  ['cinematic',()=>pad.update({cinematic:true})],
]) {
  pad.update(ring);
  pointer(action,'pointerdown',11);
  pointer(right,'pointerdown',12);
  pad.update(ring);
  assert.equal(controls.sample().steady,true,'same scene retains the held action');
  interrupt();
  assert.equal(controls.sample().steady,false,name+' clears fire');
  assert.equal(controls.sample().turn,0,name+' clears turn');
  pad.update(ring);
  pointer(action,'pointerdown',13);
  pointer(action,'pointerup',13);
  assert.equal(controls.sample().steady,false,name+' does not leave a stale finger');
  assert.ok(!right.classes.has('is-down'),name+' clears the pressed appearance');
  assert.ok(!action.hasPointerCapture(11),name+' releases capture');
  pointer(right,'pointerdown',14);
  pointer(right,'pointercancel',12);
  assert.equal(controls.sample().turn,1,'late cancel cannot release the new finger');
  pointer(right,'pointerup',14);
  assert.equal(controls.sample().turn,0);
}
pointer(action,'pointerdown',21);
pointer(action,'pointerdown',22);
pointer(action,'pointerup',21);
assert.equal(controls.sample().steady,true,'second finger still holds FIRE');
pointer(action,'pointerup',22);
assert.equal(controls.sample().steady,false);
controls.dispose();
console.log('Ring Run touch label, direction and cancellation checks passed');
