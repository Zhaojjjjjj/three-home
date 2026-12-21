// Yard note wording extracted from app.js so the god module only wires
// scene, input and scheduling. Returns the next note text, or null when
// the current note should stay as-is. All strings are unchanged.

export function formatYardNote({snapping,attached,current,jobMode,paused,reason,couplingHint,aligned}){
  if(snapping)return '货厢吸附对接中…';
  if(current==='货厢吸附对接中…' && attached)return '牵引销锁定 · 支腿收起';
  if(jobMode && paused && reason)return reason;
  if(couplingHint)return couplingHint;
  if(paused && reason)return reason;
  if(current==='继续作业后可摘挂')return '';
  if(aligned && current.startsWith('倒车'))return '';
  return null;
}
