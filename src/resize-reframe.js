// Resize reframe decision extracted from app.js: a zero-size stage is
// ignored, a manually framed camera only wakes, auto-framing reframes to
// the preset, and auto-framing without follow preserves the user's target.
// Pure; renderer and camera calls stay in app.js.

export function resizeAction({width,height,autoFrame,follow}){
  if(!width || !height)return 'ignore';
  if(!autoFrame)return 'wake';
  return follow ? 'reframe' : 'reframe-preserve-target';
}
