// Free-tractor decisions extracted from app.js: whether the tractor is
// free to transform, the locked-trailer note, and whether seeking a
// transform progress must pass the free check first (seeking the truck
// endpoint itself skips it). Pure; DOM writes stay in app.js.

export function tractorFree(attached){
  return !attached;
}

export function lockedTrailerNote(){
  return '货厢已锁定，请停车摘厢后变形';
}

export function seekNeedsFreeCheck(progress){
  return progress!==1;
}
