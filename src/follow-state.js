// Follow state decisions extracted from app.js: toggling follow, whether
// the camera delta follows the subject, and the follow default on reset.
// Pure; camera movement stays in app.js.

export function nextFollow(follow){
  return !follow;
}

export function applyFollowDelta(follow){
  return Boolean(follow);
}

export function initialFollow(options={}){
  return options.follow ?? true;
}
