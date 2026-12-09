(() => {
  const yard=new URLSearchParams(location.search).get('demo')==='yard';
  const panel=document.querySelector('#err'), video=panel.querySelector('video');
  const retry=panel.querySelector('button');
  function show() {
    if(!panel.hidden)return;
    if(window.viewer?.ready)window.viewer.pause();
    const turn=yard && new URLSearchParams(location.search).get('route')==='turn';
    const title=yard?(turn?'转弯交付实录':'直线交付实录'):'机甲变形实录';
    panel.querySelector('h2').textContent=title;
    const file=yard?'./assets/demos/'+(turn?'turn':'straight')+'.mp4':'./docs/yard-evidence/transform-side.mp4';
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
})();
