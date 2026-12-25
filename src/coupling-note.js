// Coupling note decisions extracted from app.js: the yard note and camera
// follow-up after toggling the trailer coupling, when an accepted pickup
// must commit immediately, and when lowering has finished. Pure; freight
// state and DOM writes stay in app.js.

export function couplingNote(lowering){
  return lowering ? '正在放下货厢支腿' : '牵引销锁定 · 支腿收起';
}

export function viewOverallAfterCoupling(lowering){
  return !lowering;
}

export function commitPickupNow({afterAttached,beforeAttached}){
  return Boolean(afterAttached && !beforeAttached);
}

export function loweringFinished({wasLowering,attached}){
  return Boolean(wasLowering && !attached);
}
