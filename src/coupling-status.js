// Coupling status wording extracted from app.js so the god module only
// wires scene, input and scheduling. All strings are unchanged; the
// caller supplies the live freight/experience state as plain values.

export function couplingBlockReason({jobUnobserved,velocity,doorsBusy,lowering,snapping,attached,aligned}){
  if(jobUnobserved)return '继续作业后可摘挂';
  if(Math.abs(velocity)>.015)return '停车后可挂接或摘下';
  if(doorsBusy)return '关闭厢门后可摘挂';
  if(lowering)return '等待支腿落地';
  if(snapping)return '等待货厢吸附锁定';
  if(!attached && !aligned)return '倒车，将牵引座对准停放的货厢';
  return '';
}

export function formatCouplingHint(coupling,attached){
  if(!coupling.introduced||attached)return '';
  if(coupling.aligned)return '牵引销已对准 · 停车后可挂接';
  const correction=coupling.distance>=.16?(coupling.longitudinal>.08?'向后接近':coupling.longitudinal<-.08?'向前微调':`牵引座偏${coupling.lateral>0?'右':'左'}`):'调整车头角度';
  return `倒车对准 · 距离 ${coupling.distance.toFixed(2)}m · 角差 ${Math.abs(coupling.yawError*180/Math.PI).toFixed(0)}° · ${correction}`;
}

export function gearLabel(drive){
  return drive.braking?'制动':drive.velocity>.015?'前进':drive.velocity<-.015?'倒车':'驻车';
}
