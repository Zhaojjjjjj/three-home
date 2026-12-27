// Transform target decisions extracted from app.js: toggling the target,
// whether the current progress sits at an endpoint, and whether starting a
// transform from an endpoint leaves the head view. Pure; motion and camera
// calls stay in app.js.

export function nextTransformTarget(current){
  return current===1 ? 0 : 1;
}

export function isTransformEndpoint(transform){
  return transform===0 || transform===1;
}

export function resetHeadViewOnTransform({transform,view}){
  return isTransformEndpoint(transform) && view==='head';
}
