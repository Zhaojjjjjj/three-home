// Draw follow/framing decisions extracted from app.js: whether the pose
// moved enough to count as changed, when the side view rotates with the
// heading, when transform progress re-frames the camera distance, and that
// distance. Pure; moving eye/aim vectors stays in app.js.

export function drawPoseChanged({progress,focusDistance}){
  return Math.abs(progress)>1e-8 || focusDistance>1e-7;
}

export function sideHeadingFollow({autoFrame,follow,view,headingChanged}){
  return Boolean(autoFrame && follow && view==='side' && headingChanged);
}

export function transformFramingActive({progress,autoFrame,view}){
  return progress!==0 && autoFrame && view!=='head';
}

export function framingDistance({minDistance,length,distanceChange,progress,
    foldingDistance,liftDelta}){
  return Math.max(minDistance,
    length+distanceChange*progress+foldingDistance*liftDelta);
}
