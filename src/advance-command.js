// Advance-loop command selection extracted from app.js: an obstructed
// experience phase overrides driver input with a blocked command, a locked
// freight drive overrides it with braking, otherwise the live commands pass
// through. Pure; stepping motion/equipment stays in app.js.

export function advanceCommand({blocked,driveLocked,commands}){
  if(blocked)return {blocked:true};
  if(driveLocked)return {brake:true};
  return commands;
}

// Between substeps of one advance, the job experience still observes each
// intermediate pose so coupling edges are not skipped at low frame rates.
export function updateExperienceMidAdvance({index,count,mode}){
  return index+1<count && mode==='job';
}
