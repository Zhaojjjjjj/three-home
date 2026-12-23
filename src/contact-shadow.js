// Tractor contact-shadow math extracted from app.js: opacity ramp and
// length stretch across the transform. Pure; positioning the shadow plane
// stays in app.js. smoothstep matches THREE.MathUtils.smoothstep.

function smoothstep(x,min,max){
  if(x<=min)return 0;
  if(x>=max)return 1;
  const t=(x-min)/(max-min);
  return t*t*(3-2*t);
}

export function contactShadowState(transform){
  return {opacity:.48+.52*smoothstep(transform,0,.68),scaleY:1+transform*1.2};
}
