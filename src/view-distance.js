// View preset distance decisions extracted from app.js: the fixed head/cargo
// framing distances (aspect-aware floors) and whether a preset should frame
// the whole convoy instead of the tractor alone. Pure; applying the target,
// direction and tween stays in app.js.

export function headViewDistance(transform,aspect){
  if(transform===0)return Math.max(1.45,1.09/aspect);
  if(transform===1)return Math.max(2.85,2.48/aspect);
  return null;
}

export function cargoViewDistance(aspect){
  return Math.max(4.35,3.80/aspect);
}

export function useConvoyFrame({attached,introduced,onRoad,jobMode,view}){
  return (attached || introduced && onRoad && jobMode) && view!=='head';
}
