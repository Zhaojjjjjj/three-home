// Transition easing math extracted from app.js: the lift weight curve used
// while folding between robot and truck, and the camera preset tween
// progress. Pure numbers; THREE objects stay in app.js.

function smoothstep(x,min,max){
  const t=Math.max(0,Math.min(1,(x-min)/(max-min)));
  return t*t*(3-2*t);
}

export function liftWeight(t,peak){
  return smoothstep(t,0,peak)*(1-smoothstep(t,peak,1));
}

export function cameraTweenProgress(time){
  const t=Math.min(1,time/.65);
  return {t,e:1-Math.pow(1-t,4)};
}
