// Yard-demo copy extracted from app.js: every label the yard delivery demo
// swaps in over the hangar page, built from the route name, tractor model
// and delivery limits. Pure; DOM application stays in app.js.

export function buildYardDemoCopy({routeName,model,limits}){
  return {
    title:'场内牵引交付演示 · 机库',
    wordmark:'YARD DEMO',
    stageLabel:'可旋转和缩放的牵引车交付演示',
    heading:routeName,
    eyebrow:'交付演示',
    modelName:model,
    modelDescription:'倒车挂接货厢，驶入交付区。完成驻车和摘厢后，可下载本次停靠记录。',
    headerNote:'场内牵引 / 交付演示',
    experienceLabel:routeName+' · 停靠要求',
    jobStartNote:`四角在线内 · 销位偏差 ≤ ${limits.meters} m · 朝向偏差 ≤ ${limits.degrees}°。试跑复盘仅保存在当前标签页。`,
    jobExitLabel:'返回机库',
  };
}
