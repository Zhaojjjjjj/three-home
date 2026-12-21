// Keyboard routing extracted from app.js so the god module only wires
// scene, input and scheduling. Classifies a keydown into the action
// app.js should take; event guards (modifiers, editable targets) stay
// in app.js. Routing rules are unchanged.

const accessories={KeyL:'headlamps',KeyH:'hazards',KeyV:'wipers'};
const moveCodes=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];

export function routeKey({code,repeat,onRoad,transform}){
  const accessory=accessories[code];
  if(onRoad&&accessory)return repeat?{type:'ignore'}:{type:'accessory',name:accessory};
  if(code==='Space'){
    if(onRoad)return {type:'brake',preventDefault:true};
    return repeat||transform!==0?{type:'ignore',preventDefault:true}:{type:'punch',preventDefault:true};
  }
  if(moveCodes.includes(code))return {type:'move',preventDefault:true};
  return {type:'ignore'};
}
