// Trailer-door decisions extracted from app.js: doors toggle only on the
// road, attached, and effectively stopped; the yard note and the follow-up
// camera view follow the new door state. Pure; toggling freight state and
// switching views stays in app.js.

export function doorsToggleAllowed({onRoad,attached,velocity}){
  return Boolean(onRoad && attached && Math.abs(velocity)<=.015);
}

export function doorsNote(open){
  return open ? '厢门开启 · 驻车制动' : '厢门关闭后解除制动';
}

export function doorsView(open){
  return open ? 'cargo' : 'overall';
}
