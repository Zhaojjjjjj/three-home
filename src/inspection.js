// Camera targets live on the same animated hierarchy as the visible parts.
export function installInspection({panel, rig, seek, frame, enter, leave, allowed}) {
  const slider=panel.querySelector('input'), reading=panel.querySelector('output');
  const stages=[
    {at:22,name:'头部收纳',note:'从斜前方看头盔缩入胸腔，车顶先抬起让出空间。',
      part:rig.joints.head, direction:[.72,.32,1], radius:1.9},
    {at:55,name:'车桥承重',note:'看前轴翻到车身下方，轮胎接近地面，双脚向后收起。',
      part:rig.mechanisms.frontCarriers[1],direction:[1,.22,.25],radius:2.35},
    {at:89,name:'车顶锁止',note:'从斜后方看伸缩支撑收回，两片顶板在车门上方落座。',
      part:rig.mechanisms.roofs[1].g,direction:[.80,.62,-1],radius:1.85}
  ];
  let active=false, selected=0, previous;
  function show(percent) {
    slider.value=percent;reading.value=percent+'%';
    seek(percent/100);
    const stage=stages[selected];
    frame(stage.part,stage.direction,stage.radius);
    panel.querySelector('p').textContent=Number(percent)===stage.at ? stage.note : `当前特写为${stage.name}，再次点击可回到 ${stage.at}% 的参照姿态。`;
    panel.querySelectorAll('[data-pose]').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)));
  }
  panel.addEventListener('toggle',()=>{
    if (panel.open && !active) {
      if(!allowed()){panel.open=false;return;}
      previous=enter();active=true;show(stages[selected].at);
    } else if(!panel.open && active) close();
  });
  function close() {
    panel.open=false;
    if(active){active=false;leave(previous);}
  }
  panel.querySelectorAll('[data-pose]').forEach((b,i)=>b.onclick=()=>{selected=i;show(stages[i].at);});
  panel.addEventListener('keydown',event=>{
    if(active && event.key==='Escape'){
      event.preventDefault();close();panel.querySelector('summary').focus({preventScroll:true});
    }
  });
  slider.oninput=()=>show(Number(slider.value));
  return {close, get active(){return active;}};
}
