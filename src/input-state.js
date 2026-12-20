// Input resolution extracted from app.js so the god module only wires
// scene, input and scheduling. Keyboard codes, held pad buttons and the
// action-forward latch combine exactly as before.

export function resolveInput(keys,held,{actionForward,recovering,onRoad}){
  const back=keys.has('KeyS')||keys.has('ArrowDown')||held.has('back');
  return {
    back,
    forward:keys.has('KeyW')||keys.has('ArrowUp')||held.has('forward')||actionForward&&!back&&!recovering,
    left:keys.has('KeyA')||keys.has('ArrowLeft')||held.has('left'),
    right:keys.has('KeyD')||keys.has('ArrowRight')||held.has('right'),
    brake:(keys.has('Space')||held.has('brake')) && onRoad,
  };
}
