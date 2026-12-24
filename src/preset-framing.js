// View-preset framing math extracted from app.js: how fit distance,
// azimuth, and tilt change between the robot and truck silhouettes, the
// extra distance the folding pose needs beyond the endpoint blend, and the
// blended distance at the current transform. Pure; fitting bounds and
// moving the camera stays in app.js.

export function presetFraming({robotFit,truckFit,foldingFit,liftProgress,
    transform,liftWeight,direction,truckDirection}){
  const distanceChange=truckFit-robotFit;
  const foldingDistance=Math.max(0,
    foldingFit-(robotFit+distanceChange*liftProgress));
  return {
    distanceChange,
    foldingDistance,
    azimuthChange:Math.atan2(truckDirection.x,truckDirection.z)-
      Math.atan2(direction.x,direction.z),
    tiltChange:Math.asin(truckDirection.y)-Math.asin(direction.y),
    distance:robotFit+distanceChange*transform+foldingDistance*liftWeight,
  };
}
