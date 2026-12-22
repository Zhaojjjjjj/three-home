// Status gate decisions extracted from app.js: whether a transform is in
// flight, whether the inspection panel may show, and the change key that
// decides when mode status text is recomputed. Pure; DOM stays in app.js.

export function statusGate({truck,transform,transformTarget,action,phaseLabel,attached,follow,paused,mode,introduced,velocity,actionVelocity}){
  const transforming=transform>0&&transform<1||transformTarget!==transform;
  const canInspect=mode==='free' && !introduced && !transforming &&
    (truck?Math.abs(velocity)<.015:action==='idle' && Math.abs(actionVelocity||0)<.005);
  const key=[truck,transforming,action,transformTarget,phaseLabel,attached,follow,paused].join('|');
  return {transforming,canInspect,key};
}
