// Action-drive decisions extracted from app.js: choosing walk/run from the
// UI also drives forward only when unpaused and no manual key/pad input is
// held; starting an action away from the robot endpoint leaves the head
// view. Pure; applying input and switching views stays in app.js.

export function actionDriveEnabled({drive,paused,keyCount,heldCount,name}){
  return Boolean(drive && !paused && !keyCount && !heldCount &&
    (name==='walk' || name==='run'));
}

export function actionResetsHeadView({view,transform}){
  return view==='head' && transform>0;
}
