// Keydown guard extracted from app.js: whether a keydown should be ignored
// before routing (already handled, inspection open, modifier held, typing in
// a form control, or Space activating a focused button/link). Pure; reading
// the event target stays in app.js.

export function shouldIgnoreKeydown({defaultPrevented,inspectionActive,metaKey,ctrlKey,altKey,
    isContentEditable,inFormControl,code,spaceOnControl}){
  if(defaultPrevented || inspectionActive || metaKey || ctrlKey || altKey)return true;
  if(isContentEditable || inFormControl)return true;
  return code==='Space' && spaceOnControl;
}
