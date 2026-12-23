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
  emit(type) { assert.equal(type, 'interact'); },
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
pad.update({ ...ring, ringRun: false, onFoot: true, closeFollow: true });
pointer(right,'pointerdown',31);
assert.equal(controls.isDown('ArrowRight'), true, 'close camera touch turns');
assert.equal(controls.isDown('KeyD'), false, 'no keyboard strafe');
pad.update({ ...ring, ringRun: false, onFoot: true });
assert.equal(controls.sample().turn, 0, 'camera switch releases the old held key');
pointer(right,'pointerdown',32);
assert.equal(controls.isDown('KeyD'), true, 'ordinary walks retain sidestepping');
pointer(right,'pointerup',32);
// The original arrow owns capture even after a slide. FIRE is independent.
const up = find('is-up');
let underThumb = up;
document.elementFromPoint = () => ({ closest: () => underThumb });
pad.update(ring);
pointer(right,'pointerdown',41);
pointer(action,'pointerdown',42);
pointer(right,'pointermove',41);
assert.equal(controls.sample().turn,0);
assert.equal(controls.sample().thrust,1);
assert.equal(controls.sample().steady,true);
underThumb = action;
pointer(right,'pointermove',41);
assert.equal(controls.sample().thrust,1, 'sliding across FIRE cannot steal steering');
pointer(right,'pointercancel',41);
assert.equal(controls.sample().thrust,0);
assert.equal(controls.sample().steady,true);
pointer(action,'pointerup',42);
pad.update({onFoot:true,closeFollow:true});
underThumb = up;
pointer(right,'pointerdown',43);
pointer(right,'pointermove',43);
assert.equal(controls.isDown('ArrowRight'),false);
assert.equal(controls.isDown('KeyW'),true);
bus.modal(true);
assert.equal(controls.isDown('KeyW'),false);
assert.equal(right.hasPointerCapture(43),false);
bus.modal(false);
pad.update({onFoot:false});
pointer(right,'pointerdown',44);
pointer(right,'pointermove',44);
assert.equal(controls.sample().turn,1,'ordinary flight never slides a turn into a burn');
assert.equal(controls.sample().thrust,0);
pointer(right,'pointerup',44);
const use = find('is-use');
pad.update({ onFoot:true });
for (const [button,field] of [[use,'useTap'],[action,'jumpTap']]) {
  pointer(button,'pointerdown',50);
  pointer(button,'pointerup',50);
  assert.equal(controls.sample()[field],true,field+' lasts until sampled');
  assert.equal(controls.sample()[field],false,field+' only fires once');
  pointer(button,'pointerdown',51);
  bus.modal(true);
  bus.modal(false);
  assert.equal(controls.sample()[field],false,field+' cleared on interruption');
}
controls.dispose();
console.log('Ring Run touch label, direction and cancellation checks passed');
