// Obstacle contact decisions extracted from app.js: when obstacle probing
// runs at all, and which contact (tractor first, then trailer) is reported.
// Pure; the touchedPost geometry probes stay in app.js.

export function obstacleProbeAllowed({onRoad,obstacleCount}){
  return Boolean(onRoad && obstacleCount);
}

export function selectObstacleContact({front,rear}){
  if(front)return {obstacle:front,contactPart:'tractor'};
  return rear ? {obstacle:rear,contactPart:'trailer'} : null;
}
