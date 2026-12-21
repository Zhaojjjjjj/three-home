// Mode status wording extracted from app.js so the god module only wires
// scene, input and scheduling. All strings are unchanged; the caller
// supplies the live state as plain values and applies the result to DOM.

const modes={idle:'待机中',walk:'行走中',run:'奔跑中',wave:'挥手',punch:'出拳'};

export function formatModeStatus({truck,transforming,action,phaseLabel,attached,follow,paused,transformTarget}){
  return {
    status:transforming?'机械变形中':truck?'牵引车形态':modes[action],
    badge:transforming?'变形中':truck?'卡车':'机器人',
    subtitle:transforming?(phaseLabel||'准备承重交接'):truck?(attached?'SEMI  /  DRY VAN':'6 × 4  /  TRACTOR'):'INTERACTIVE 3D',
    transformLabel:transformTarget===1?'变回机器人':'变形 · 卡车',
    followLabel:follow?'跟随：开':'跟随：关',
    detailLabel:truck?'驾驶室':'头部',
    spaceHint:truck?'制动':'出拳',
    modeHint:truck?'L 车灯 · H 双闪 · V 雨刷':'行走/奔跑持续前进 · 方向键接管',
    actionNote:attached?'货厢已挂接：请停车摘厢后再操作机器人或变形':'',
    pauseLabel:paused?'继续':'暂停',
    lockTitle:attached?'货厢已锁定，请停车摘厢后变形':'',
    actionsDisabled:attached||truck||transforming,
  };
}
