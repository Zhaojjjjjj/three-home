// Experience panel focus decision extracted from app.js: when the tour/job
// panel state changes under the user's focus, which start button should
// receive focus so keyboard users are not stranded on a hidden control.
// Pure; reading document.activeElement and moving focus stays in app.js.

export function experienceFocusTarget({job,tour,complete,focusInJobActions,focusInRecordPanel,
    focusInTourActions,focusIsSkip}){
  if(!job && (focusInJobActions || focusInRecordPanel))return 'job';
  if(!tour && focusInTourActions || tour && complete && focusIsSkip)return 'tour';
  return null;
}
