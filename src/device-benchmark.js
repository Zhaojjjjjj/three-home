// Loaded only on the explicit benchmark URL, after the first interactive frame.
const scenes=[
  {id:'fold', label:'机器人变为卡车'},
  {id:'walk-turn', label:'步行转向'},
  {id:'convoy', label:'挂厢驾驶'}
];

function driveKeys(pressed){
  for(const code of ['KeyW','KeyA']){
    document.body.dispatchEvent(new KeyboardEvent(pressed?'keydown':'keyup',{code,bubbles:true}));
  }
}

function measure(viewer, scene, observe){
  viewer.pause();
  viewer.reset({view:'side',transform:scene==='convoy'?1:0});
  if(scene==='convoy' && !viewer.freight.toggle())throw new Error('未能挂接货厢');
  viewer.resume();
  if(scene==='fold')viewer.setTransformTarget(1);
  else driveKeys(true);

  return new Promise((resolve,reject)=>{
    const intervals=[];
    let start, previous;
    function stop(message){
      clearTimeout(timeout);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('blur',interrupted);
      window.removeEventListener('pointerdown',interrupted,true);
      window.removeEventListener('keydown',userKey,true);
      observe(null);
      driveKeys(false);
      if(message){reject(new Error(message));return;}
      intervals.sort((a,b)=>a-b);
      resolve({scene,intervals:intervals.length,durationMs:Math.round(previous-start),
        p95Ms:Number(intervals[Math.ceil(intervals.length*.95)-1].toFixed(2))});
    }
    function interrupted(){stop('采样中断，请保持前台并重新开始');}
    function visibility(){if(document.hidden)interrupted();}
    function userKey(event){if(event.isTrusted)interrupted();}
    const timeout=setTimeout(()=>stop('场景超时，请重试'),60000);
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('blur',interrupted);
    window.addEventListener('pointerdown',interrupted,true);
    window.addEventListener('keydown',userKey,true);
    observe(now=>{
      if(previous!==undefined)intervals.push(now-previous);
      start??=now;previous=now;
      if(scene==='fold' ? viewer.state.transform!==1 : now-start<4500)return;
      if(!intervals.length || (scene!=='fold' && Math.abs(viewer.root.rotation.y)<.2) ||
          (scene==='convoy' && !viewer.freight.attached)){
        stop('未采到完整动作，请重试');return;
      }
      stop();
    });
  });
}

export function installBenchmark(viewer,readyMs,observe){
  const panel=document.createElement('form');
  panel.id='benchmark';
  panel.innerHTML='<label>设备型号 <input required maxlength="100" placeholder="例如 iPhone 15"></label> <button>开始性能采样</button> <a hidden download="机库性能基线.json">下载基线 JSON</a><p role="status">共三轮。开始后保持页面在前台，避免操作。</p>';
  document.querySelector('#experience').prepend(panel);
  const input=panel.querySelector('input'),button=panel.querySelector('button');
  const link=panel.querySelector('a'),status=panel.querySelector('p');
  let blobUrl;
  panel.onsubmit=async event=>{
    event.preventDefault();
    if(button.disabled || !input.value.trim())return;
    input.blur();button.disabled=true;
    if(blobUrl)URL.revokeObjectURL(blobUrl);
    link.hidden=true;link.removeAttribute('href');
    const report={
      format:1,device:input.value.trim(),userAgent:navigator.userAgent,url:location.href,
      startedAt:new Date().toISOString(),readyMs:Math.round(readyMs),
      viewport:[innerWidth,innerHeight],devicePixelRatio,renderPixelRatio:viewer.renderer.getPixelRatio(),samples:[]
    };
    try{
      document.querySelector('#stage').scrollIntoView({block:'center'});
      for(let round=1;round<=3;round++){
        for(const scene of scenes){
          status.textContent=`第 ${round}/3 轮 · ${scene.label}`;
          report.samples.push({round,...await measure(viewer,scene.id,observe)});
        }
      }
      blobUrl=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
      link.href=blobUrl;link.hidden=false;
      status.textContent=`三轮采样完成 · 首次可操作 ${report.readyMs} ms`;
    }catch(error){status.textContent=error.message;}
    finally{
      viewer.pause();viewer.reset();button.disabled=false;
      panel.scrollIntoView({block:'nearest'});
    }
  };
}
