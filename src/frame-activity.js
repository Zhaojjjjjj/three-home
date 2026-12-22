// Frame activity decision extracted from app.js draw(): whether anything
// is still moving, whether this frame must render, and whether the frame
// loop should keep going. Thresholds unchanged; scheduling stays in app.js.

export function frameActivity({motionActive,transformTarget,transform,action,mode,reducedMotion,needsTick,freightActive,tweening,interacting,inputActive,velocity,steer,onRoad,equipmentActive,damping,changed,force,dirty,paused}){
  const motion=motionActive ?? (transformTarget!==transform || action!=='idle' || mode==='robot'&&!reducedMotion);
  const nowActive=needsTick || freightActive===true || tweening || interacting || inputActive || Math.abs(velocity)>.001 || Math.abs(steer)>.002 || onRoad&&equipmentActive || motion;
  const active=nowActive||damping||changed;
  return {
    active,
    shouldRender:Boolean(force||changed||dirty||active),
    keepGoing:paused?tweening||interacting||damping:active,
  };
}
