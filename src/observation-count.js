// Observation counting decisions extracted from app.js: when user camera
// movement may count as an observation, and whether a view preset defers
// that count until its tween settles or counts immediately. Pure; camera
// poses and the counter itself stay in app.js.

export function observationAllowed({paused,hidden,focused}){
  return Boolean(!paused && !hidden && focused);
}

export function presetObservationAction({allowed,tweening,changed}){
  if(!allowed)return 'none';
  if(tweening)return 'defer';
  return changed ? 'count' : 'none';
}

export function shouldCountObservation({allowed,changed}){
  return Boolean(allowed && changed);
}
