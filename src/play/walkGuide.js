// Touch guidance keeps the destination beacon on the object, but points
// the floor arrow at open ground round obstacles. Only Easy uses the arrow.
// Work in small batches. A long search must not stall an active drag.
export function createWalkGuide() {
  let key, plan, path = [], waypoint, retry = 0, nextCheck = 0;
  const gap = (a,b) => Math.hypot(a.x-b.x, a.z-b.z);
  const freeLine = (a,b,blocked,stop = 0) => {
    const d = gap(a,b);
    const end = d - stop;
    if (end <= 0) return true;
    const count = Math.ceil(end / 0.18);
    for (let i = 1; i <= count; i++) {
      const f = i * end / (count * d);
      if (blocked(a.x + (b.x-a.x)*f, a.z + (b.z-a.z)*f)) return false;
    }
    return true;
  };
  function* search(start, goal, blocked) {
    const step = 0.75;
    const queue = [{...start, i:0, j:0, cost:0, rank:0}];
    const seen = new Set([0]);
    for (let k = 0; queue.length && k < 4200; k++) {
      let low = 0;
      for (let l=1; l<queue.length; l++) if (queue[l].rank < queue[low].rank) low=l;
      const cur = queue[low];
      queue[low] = queue[queue.length-1];
      queue.pop();
      if (gap(cur,goal) < 2.7) {
        const route = [];
        for (let at=cur; at.prev; at=at.prev) route.push(at);
        return route.reverse();
      }
      for (let x=-1;x<=1;x++) for (let z=-1;z<=1;z++) {
        const i=cur.i+x, j=cur.j+z, id=i*1024+j;
        if (seen.has(id)) continue;
        const p={x:start.x+i*step,z:start.z+j*step};
        if (blocked(p.x,p.z)) { seen.add(id); continue; }
        if (blocked((cur.x+p.x)/2,(cur.z+p.z)/2)) continue;
        seen.add(id);
        const cost=cur.cost+step*Math.hypot(x,z);
        queue.push({...p,i,j,cost,rank:cost+1.15*gap(p,goal),prev:cur});
      }
      yield;
    }
    return [];
  }
  return function guide(dt, pos, goal, blocked) {
    const target = goal ? goal.x + ',' + goal.z : '';
    if (target !== key) {
      key=target; plan=null; path=[]; waypoint=null; retry=nextCheck=0;
    }
    if (!goal || gap(pos, goal) < 3.4) {
      plan=null; path=[]; waypoint=null; nextCheck=0;
      return null;
    }
    retry -= dt;
    nextCheck -= dt;
    if (plan) {
      const deadline = performance.now()+1;
      do {
        const work=plan.next();
        if (work.done) {
          plan=null; path=work.value; nextCheck=0;
          if (!path.length) retry=1;
          break;
        }
      } while (performance.now()<deadline);
    }
    if (nextCheck>0 && (!waypoint || gap(pos,waypoint)>0.8)) return waypoint;
    nextCheck=0.24;
    if (freeLine(pos,goal,blocked,2.65)) {
      plan=null; path=[]; waypoint=null;
      return null;
    }
    // Look ahead a few metres so a child can follow a bend in one drag.
    while (path.length && gap(pos,path[0])<0.2) path.shift();
    for (let i=Math.min(path.length,11)-1; i>=0; i--) {
      if (freeLine(pos,path[i],blocked)) {
        path.splice(0,i);
        waypoint={x:path[0].x,z:path[0].z};
        return waypoint;
      }
    }
    if (!plan && retry<=0) plan=search({x:pos.x,z:pos.z},goal,blocked);
    waypoint=null;
    return null;
  };
}
