// Subject bounds selection extracted from app.js: which precomputed bounds
// describe the subject for hangar/workshop occlusion. Pure; applying the
// world matrix and unioning the trailer stay in app.js.

export function isTransforming({transformTarget,transform}){
  return transformTarget!==transform;
}

export function subjectBoundsKind({transforming,transform}){
  if(transforming)return 'transition';
  return transform===1 ? 'truck' : 'robot';
}
