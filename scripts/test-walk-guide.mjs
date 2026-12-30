import assert from 'node:assert/strict';
import {createWalkGuide} from '../src/play/walkGuide.js';

const guide = createWalkGuide();
const goal = {x:12,z:0};
const wall = (x,z) => x>=4 && x<=7 && Math.abs(z)<3;
assert.equal(guide(.25,{x:0,z:0},goal,()=>false),null);
let pos={x:0,z:0};
let detour=false;
for(let i=0;i<1000;i++){
  const wp=guide(.05,pos,goal,wall);
  if(!wp&&!detour)continue;
  const to=wp||goal;
  if(wp)detour=true;
  const d=Math.hypot(to.x-pos.x,to.z-pos.z);
  const f=Math.min(1,.18/d);
  pos={x:pos.x+(to.x-pos.x)*f,z:pos.z+(to.z-pos.z)*f};
  assert(!wall(pos.x,pos.z),'path crosses a solid');
  if(Math.hypot(pos.x-12,pos.z)<3)break;
}
assert(detour && Math.hypot(pos.x-12,pos.z)<3,'unreachable destination');
assert.equal(guide(.05,pos,null,wall),null);
assert.equal(guide(.05,pos,{x:pos.x+1,z:pos.z},wall),null);
import {createServer} from 'vite';
const server = await createServer({configFile:false, logLevel:'silent',server:{middlewareMode:true,hmr:false}});
try {
const {createCharacterController} = await server.ssrLoadModule('/src/game/physics.js');
const target={position:{x:0,y:0,z:0},rotation:{y:0}};
const controller=createCharacterController({target,radius:.24,solids:[
  {type:'box',x:3,z:0,halfX:1,halfZ:2,yMin:0,yMax:3},
  {type:'circle',x:6,z:0,radius:1,yMin:4,yMax:6}
]});
assert(controller.bodyBlocked(1.9,0));
assert(!controller.bodyBlocked(1.5,0));
assert(!controller.bodyBlocked(6,0));
assert.deepEqual(target.position,{x:0,y:0,z:0});
} finally { await server.close(); }
console.log('Touch guide passed direct path, detour, range and reset checks.');
