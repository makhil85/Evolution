import assert from 'node:assert/strict';
import { createTouchPad } from '../src/space/hud/touch.js';
import { createControls } from '../src/space/controls.js';

class Element extends EventTarget {
  classList = { add() {}, remove() {}, toggle() {} };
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
const controls = createControls({ bus:{on(){},emit(){}},element:new Element() });
const pad = createTouchPad(new Element(),{controls});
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
controls.dispose();
console.log('Ring Run touch label, direction and cancellation checks passed');
