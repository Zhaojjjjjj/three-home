// Frame scheduling math extracted from app.js: fixed-step subdivision for
// advance(), the clamped frame delta, and whether another animation frame
// should be requested. Pure; the loop itself stays in app.js.

export function advancePlan(dt){
  const count=Math.max(1,Math.ceil(dt/(1/30)-1e-6));
  return {count,stepDt:dt/count};
}

export function frameDelta(now,lastTime){
  return Math.max(0,Math.min(.20,(now-lastTime)/1000));
}

export function shouldScheduleNext({hidden,paused,active,settling}){
  return !hidden && (!paused&&active||paused&&settling);
}
