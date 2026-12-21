// Experience panel view state extracted from app.js so the god module
// only wires scene, input and scheduling. Visibility, titles and the
// collision instruction are decided here; DOM application stays in
// app.js. All strings and conditions are unchanged.

import { collisionSummary } from './experience-copy.js';

export function experienceViewState({mode,phase,tourPreferenceValue,yardDemo,collision,copy}){
  const tour=mode==='tour',job=mode==='job',complete=phase==='complete';
  const view={
    tour,job,complete,
    key:`${mode}:${phase}:${tourPreferenceValue}`,
    bodyHidden:mode==='free',
    tourExpanded:tour,jobExpanded:job,
    tourDisabled:job,
    tourTitle:job?'退出并重置后可重新开始引导':'',
    tourActionsHidden:!tour,jobActionsHidden:!job,
    skipHidden:complete,doneHidden:!complete,
    pickupHidden:job&&!['transform','pickup','recover'].includes(phase),
    readoutHidden:!job||complete||phase==='obstructed',
    inviteHidden:Boolean(tourPreferenceValue)||job,
    title:null,instruction:null,
  };
  if(copy){
    view.title=yardDemo&&job?copy[0].replace(/^\d+ \/ \d+ · /,''):copy[0];
    view.instruction=collision ? collisionSummary(collision)+'。'+(collision.part==='trailer'?'重试时给弯内的货厢留出余量。':'重试时让车头绕开防撞柱。') : copy[1];
  }
  return view;
}
