import assert from 'node:assert/strict';
import { transferPace } from '../src/space/transferPace.js';

for (const [tau, expected] of [[650,4],[350,3],[100,2],[31,2],[30,1],[6,1],[5,0],[0,0]]) {
  assert.equal(transferPace({phase:tau < 20 ? 'point' : 'wait',tau,err:0}, true, 0), expected);
}
assert.equal(transferPace({phase:'wait',tau:65,err:1}, true, 4),0);
assert.equal(transferPace({phase:'point',tau:15},false,4),0);
assert.equal(transferPace({phase:'coast'},true,4),4);
assert.equal(transferPace(null,true,0),0);
console.log('12 transfer pacing checks passed');
