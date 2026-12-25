// Speed control label extracted from app.js: the readout beside the speed
// slider, shared by the input handler and reset. Pure.

export function formatSpeedLabel(speed){
  return speed.toFixed(1)+'×';
}
