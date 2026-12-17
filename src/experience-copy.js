// Experience copy extracted from app.js so the god module only wires
// scene, input and scheduling. Wording is unchanged.

export const tourCopy={
  observe:['01 / 03 · 换个角度','选择侧面看步伐和车桥翻转，或在模型上拖拽，观察你感兴趣的部件。'],
  transform:['02 / 03 · 看同一组零件变形','点击“变形 · 卡车”，等待机体完全变成牵引车。'],
  drive:['03 / 03 · 驾驶三米','按住 W / ↑ 或下方前进按钮行驶至少 3 米；松开减速，空格或制动按钮刹车。'],
  complete:['快速体验完成','你已完成观察、变形和驾驶。返回自由展示，或随时从操作帮助重新体验。']
};

export function buildJobCopy(directions){
  return {
  obstructed:['货运试跑中止','请重试。'],
  transform:['01 / 05 · 准备牵引车','点击“变形 · 卡车”。黄色轮廓内是待取货厢；可随时查看取货位。'],
  pickup:['02 / 05 · 倒车挂接','按住 S / ↓ 倒车，让牵引座靠近黄色十字。对准并制动停车后，点击“挂接货厢”。'],
  transport:['03 / 05 · 牵引到交付区',directions],
  park:['04 / 05 · 确认驻车','保持门关闭、朝向对齐并完全停稳，连续驻车 0.5 秒。移动、离焦或暂停都会重新确认。'],
  unload:['04 / 05 · 可以摘厢','停靠已确认。保持原位、厢门关闭，点击“摘下货厢”；等待支腿真正落地。'],
  lowering:['05 / 05 · 等待支腿落地','摘厢已经接受，支腿正在落下。不要移动或开门，落地后确认交付。'],
  recover:['重新挂接即可继续','这次摘厢未完成交付。等支腿落地，倒车重新对准并挂接，再驶入绿色停靠区；也可以重试。'],
  complete:['货运交付完成','货厢已在交付区独立停稳，支腿落地。可重试同一条作业，或退出并重置返回自由展示。']
};
}

export const phaseNames={transform:'变形',pickup:'取货挂接',transport:'运输',park:'驻车确认',unload:'摘厢',lowering:'支腿落地',recover:'重新挂接'};

export function collisionSummary(collision){
  const part=collision.part==='trailer'?'货厢':'车头';
  return `${phaseNames[collision.phase] || collision.phase}时，${part}碰到${collision.obstacle}`;
}
