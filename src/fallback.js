(() => {
  const yard=new URLSearchParams(location.search).get('demo')==='yard';
  const panel=document.querySelector('#err'), video=panel.querySelector('video');
  const retry=panel.querySelector('button');
  // Controls do nothing until the module binds its handlers; keep them
  // visibly and functionally inert instead of silently swallowing clicks.
  const bootRegions=document.querySelectorAll('.console-deck,.sidebar,#experience,.road-panel');
  document.body.classList.add('booting');
  bootRegions.forEach(region=>{region.inert=true;});
  let shownByTimeout=false;
  function show(byTimeout=false) {
    if(!panel.hidden)return;
    shownByTimeout=byTimeout;
    if(window.viewer?.ready)window.viewer.pause();
    const turn=yard && new URLSearchParams(location.search).get('route')==='turn';
    const title=yard?(turn?'转弯交付实录':'直线交付实录'):'机甲变形实录';
    panel.querySelector('h2').textContent=title;
    const clip=yard?(turn?'turn':'straight'):'transform-side';
    const file='./assets/demos/'+clip+'.mp4';
    video.src=file;panel.querySelector('a').href=file;
    document.querySelector('#loading').hidden=true;
    document.querySelector('#statusText').textContent='备用影片';
    document.body.classList.add('fallback');panel.hidden=false;
    retry.focus({preventScroll:true});
  }
  retry.onclick=()=>location.reload();
  window.addEventListener('error',e=>{if(!window.viewer?.ready && (e.target===window || e.target?.matches?.('script[type=module]')))show();},true);
  window.addEventListener('unhandledrejection',()=>{if(!window.viewer?.ready)show();});
  document.addEventListener('webglcontextlost',e=>{e.preventDefault();show();},true);
  // A module that neither loads nor errors (stalled network) previously left
  // the loading spinner up forever; fall back to the recorded clip instead.
  setTimeout(()=>{
    if(window.viewer?.ready)return;
    show(true);
    const recover=setInterval(()=>{
      if(!window.viewer?.ready)return;
      clearInterval(recover);
      if(shownByTimeout && !panel.hidden){
        panel.hidden=true;video.pause();video.removeAttribute('src');
        document.body.classList.remove('fallback');window.viewer.resume();
      }
    },500);
  },20000);
})();
