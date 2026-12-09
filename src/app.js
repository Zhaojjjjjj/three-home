import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSurfaces,disableFog } from './surfaces.js';
import { createStudio } from './studio.js';
import { createRoadEquipment } from './road.js';
import { createFreight } from './freight.js';
import { createOptimus } from './optimus.js';
import { createMotion } from './motion.js';
import { createDetail } from './detail.js';
import { createExperience,jobRoute } from './experience.js';
import { createYard } from './yard.js';

const stage=document.querySelector('#stage');
const captureMode=new URLSearchParams(location.search).get('capture')==='1';
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:captureMode});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
renderer.domElement.setAttribute('aria-label','可交互三维模型');stage.prepend(renderer.domElement);
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(36,1,.04,100);
const controls=new OrbitControls(camera,renderer.domElement);
controls.enableDamping=true;controls.dampingFactor=.075;controls.minDistance=.7;controls.maxDistance=24;
controls.maxPolarAngle=Math.PI*.495;controls.enablePan=true;
controls.touches.ONE=THREE.TOUCH.ROTATE;controls.touches.TWO=THREE.TOUCH.DOLLY_PAN;
const {key,contact,hangar,workshop}=await createStudio(scene,renderer);
const M=createSurfaces(),rig=createOptimus(M);
const root=new THREE.Group();root.name='actor';root.add(rig.group);scene.add(root);
const state={action:'idle',mode:'robot',transform:0,transformTarget:0,speed:1,follow:true,view:'overall',elapsed:0,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches};
const motion=createMotion(root,rig,state),unitY=new THREE.Vector3(0,1,0);
disableFog(rig.group);
const equipment=createRoadEquipment(rig,M);
const freight=createFreight(scene,M,root,rig.mechanisms.hitch,()=>Math.abs(motion.road.velocity)<=.015);
const detail=createDetail(scene);let detailedFreight=false;
const vanContact=contact.clone();vanContact.name='freight-contact-shadow';vanContact.scale.set(.72,3.45,1);vanContact.visible=false;scene.add(vanContact);
const keyOffset=key.position.clone();
const robotBounds=new THREE.Box3().setFromObject(rig.group,true);
motion.seekTransform(1);
const truckBounds=new THREE.Box3().setFromObject(rig.group,true);
motion.reset();
const robotCenter=robotBounds.getCenter(new THREE.Vector3()),truckCenter=truckBounds.getCenter(new THREE.Vector3());
const transitionBounds=robotBounds.clone().union(truckBounds),subjectBounds=new THREE.Box3();
let cameraTween=null,paused=false,ready=false,lastTime=performance.now();
let frameHandle=null,inFrame=false,dirty=false,interacting=false,shadowDirty=true;
const renderStats={renders:0,shadowUpdates:0};
const shadowTransforms=new Map();
function wake(){
  dirty=true;
  if(!inFrame && frameHandle===null && !document.hidden){lastTime=performance.now();frameHandle=requestAnimationFrame(frame);}
}
function shadowsChanged(){
  let changed=shadowDirty;shadowDirty=false;
  scene.updateMatrixWorld(true);
  const objects=[key,key.target];
  scene.traverse(o=>{if(o.isMesh && o.castShadow)objects.push(o);});
  for(const object of objects){
    const values=[...object.matrixWorld.elements,object.visible?1:0];
    const before=shadowTransforms.get(object);
    if(!before || values.some((value,i)=>Math.abs(value-before[i])>1e-8)){changed=true;shadowTransforms.set(object,values);}
  }
  return changed;
}
function focus(){
  const center=robotCenter.clone().lerp(truckCenter,state.transform).applyAxisAngle(unitY,root.rotation.y).add(root.position);
  if(freight.attached && state.view!=='head')center.lerp(freight.center(),.56);
  return center;
}
const lastFocus=focus();let lastTransform=0;
const actionButtons=[...document.querySelectorAll('[data-action]')];
const modes={idle:'待机中',walk:'行走中',run:'奔跑中',wave:'挥手',punch:'出拳'};
const statusText=document.querySelector('#statusText'),modeBadge=document.querySelector('#modeBadge'),transformButton=document.querySelector('#transformBtn');
const followButton=document.querySelector('#followBtn'),speed=document.querySelector('#speed');
const roadPanel=document.querySelector('#roadPanel'),roadButtons=[...document.querySelectorAll('[data-road]')];
const gear=document.querySelector('#gearReadout'),shiftTrack=document.querySelector('#shiftTrack'),spaceHint=document.querySelector('#spaceHint'),pauseButton=document.querySelector('#pauseBtn');
const actionNote=document.querySelector('#actionNote');
const detailLabel=document.querySelector('[data-view="head"] span'),modeHint=document.querySelector('#modeHint'),subtitle=document.querySelector('.stage-subtitle');
const transformLabel=transformButton.querySelector('span');
const freightButton=document.querySelector('#freightBtn'),doorsButton=document.querySelector('#doorsBtn'),yardNote=document.querySelector('#yardNote');
const onRoad=()=>state.transform===1 && state.transformTarget===1;
const setText=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
let distanceChange=0,azimuthChange=0,tiltChange=0,autoFrame=true;
const experience=createExperience(),experiencePanel=document.querySelector('#experience'),experienceBody=document.querySelector('#experienceBody');
const tourButton=document.querySelector('#tourBtn'),tourSkipButton=document.querySelector('#tourSkipBtn'),tourDoneButton=document.querySelector('#tourDoneBtn');
const jobButton=document.querySelector('#jobStartBtn'),jobActions=document.querySelector('#jobActions'),tourActions=document.querySelector('#tourActions');
const experienceStep=document.querySelector('#experienceStep'),experienceInstruction=document.querySelector('#experienceInstruction'),experienceInvite=document.querySelector('#experienceInvite'),jobReadout=document.querySelector('#jobReadout');
const pickupButton=document.querySelector('#pickupViewBtn'),yard=createYard(scene),hitchPosition=new THREE.Vector3();
const tourCopy={
  observe:['01 / 03 · 换个角度','选择正面、背部或头部视角，也可以在模型上拖拽旋转。原有控件始终可用。'],
  transform:['02 / 03 · 看同一组零件变形','点击“变形 · 卡车”，等待机体完全变成牵引车。'],
  drive:['03 / 03 · 驾驶三米','按住 W / ↑ 或下方前进按钮行驶至少 3 米；松开减速，空格或制动按钮刹车。'],
  complete:['快速体验完成','你已完成观察、变形和驾驶。返回自由展示，或随时从操作帮助重新体验。']
};
const jobCopy={
  transform:['01 / 05 · 准备牵引车','点击“变形 · 卡车”。黄色轮廓内是待取货厢；可随时查看取货位。'],
  pickup:['02 / 05 · 倒车挂接','按住 S / ↓ 倒车，让牵引座靠近黄色十字。对准并制动停车后，点击“挂接货厢”。'],
  transport:['03 / 05 · 牵引到交付区','沿中央通道向前，驶向绿色停靠轮廓。看距离读数提前减速，用空格或制动按钮停车。'],
  park:['04 / 05 · 确认驻车','保持门关闭、朝向对齐并完全停稳，连续驻车 0.5 秒。移动、离焦或暂停都会重新确认。'],
  unload:['04 / 05 · 可以摘厢','停靠已确认。保持原位、厢门关闭，点击“摘下货厢”；等待支腿真正落地。'],
  lowering:['05 / 05 · 等待支腿落地','摘厢已经接受，支腿正在落下。不要移动或开门，落地后确认交付。'],
  recover:['重新挂接即可继续','这次摘厢未完成交付。等支腿落地，倒车重新对准并挂接，再驶入绿色停靠区；也可以重试。'],
  complete:['货运交付完成','货厢已在交付区独立停稳，支腿落地。可重试同一条作业，或退出并重置返回自由展示。']
};
const tourKey='three-home:tour:v1';
let observation=0,userView=null,orbitStart=null,experienceFocused=true,tourPreference='',tourSaved=false,experienceView='';
try{
  const saved=JSON.parse(localStorage.getItem(tourKey));
  if(saved?.version===1 && ['skipped','complete'].includes(saved.status))tourPreference=saved.status;
}catch{document.querySelector('#experienceStorageNote').hidden=false;}
function saveTourPreference(status){
  tourPreference=status;
  try{localStorage.setItem(tourKey,JSON.stringify({version:1,status}));}
  catch{document.querySelector('#experienceStorageNote').hidden=false;}
}
function experienceSnapshot(eligible=false){
  const snapshot={transform:state.transform,transformTarget:state.transformTarget,x:root.position.x,z:root.position.z,
    yaw:root.rotation.y,velocity:motion.road.velocity,observation,eligible};
  if(experience.inspect().mode!=='job')return snapshot;
  const coupling=freight.couplingStatus();rig.mechanisms.hitch.getWorldPosition(hitchPosition);
  return {...snapshot,introduced:freight.introduced,attached:freight.attached,lowering:freight.lowering,
    doorsBusy:freight.doorsBusy,pinX:freight.group.position.x,pinZ:freight.group.position.z,pinYaw:freight.group.rotation.y,
    hitchX:hitchPosition.x,hitchZ:hitchPosition.z,distance:coupling.distance,yawError:coupling.yawError,aligned:coupling.aligned};
}
function cameraPose(){return [...camera.position.toArray(),...controls.target.toArray()];}
function cameraChanged(before,after=cameraPose()){return before.some((value,index)=>Math.abs(value-after[index])>1e-4);}
function canObserve(){return !paused&&!document.hidden&&experienceFocused;}
function userViewPreset(view){
  const before=cameraPose();viewPreset(view);
  if(canObserve()){
    if(cameraTween)userView=before;
    else if(cameraChanged(before))observation++;
  }
}
function orbitPose(){
  return [controls.getAzimuthalAngle(),controls.getPolarAngle(),camera.position.distanceTo(controls.target),
    controls.target.x-root.position.x,controls.target.y,controls.target.z-root.position.z];
}
function syncExperience(){
  const {mode,phase}=experience.inspect(),tour=mode==='tour',job=mode==='job',complete=phase==='complete';
  if(tour&&complete&&!tourSaved){saveTourPreference('complete');tourSaved=true;}
  const key=`${mode}:${phase}:${tourPreference}`;
  if(key===experienceView)return;
  const focus=document.activeElement;
  if(!job&&jobActions.contains(focus))jobButton.focus({preventScroll:true});
  else if(!tour&&tourActions.contains(focus)||tour&&complete&&focus===tourSkipButton)tourButton.focus({preventScroll:true});
  experienceView=key;experiencePanel.dataset.mode=mode;experiencePanel.dataset.phase=phase;
  experienceBody.hidden=mode==='free';tourButton.setAttribute('aria-expanded',String(tour));jobButton.setAttribute('aria-expanded',String(job));
  tourButton.disabled=job;tourButton.title=job?'退出并重置后可重新开始引导':'';
  tourActions.hidden=!tour;jobActions.hidden=!job;tourSkipButton.hidden=complete;tourDoneButton.hidden=!complete;
  pickupButton.hidden=job&&!['transform','pickup','recover'].includes(phase);jobReadout.hidden=!job;
  experienceInvite.hidden=Boolean(tourPreference)||job;
  const copy=(job?jobCopy:tourCopy)[phase];
  if(copy){setText(experienceStep,copy[0]);setText(experienceInstruction,copy[1]);}
}
function syncJobReadout(snapshot){
  if(experience.inspect().mode!=='job')return;
  const pickup=!snapshot.attached,range=pickup?snapshot.distance:Math.hypot(snapshot.pinX-jobRoute.delivery.x,snapshot.pinZ-jobRoute.delivery.z);
  const angle=Math.abs((pickup?snapshot.yawError:Math.atan2(Math.sin(snapshot.pinYaw-jobRoute.yaw),Math.cos(snapshot.pinYaw-jobRoute.yaw)))*180/Math.PI);
  const hint=snapshot.lowering?'支腿正在落地':snapshot.doorsBusy?'请先关闭厢门':Math.abs(snapshot.velocity)>.015?'先减速并制动停车':pickup?'对准后挂接':'保持驻车与朝向';
  setText(jobReadout,`${pickup?'取货对准':'距交付点'} ${range.toFixed(1)}m · 角差 ${angle.toFixed(0)}° · ${hint}`);
}
function suspendExperience(){experience.update(0,experienceSnapshot(false));}
function startTour(){if(experience.inspect().mode==='job')return;userView=null;orbitStart=null;tourSaved=false;experience.startTour(experienceSnapshot());syncExperience();wake();}
function closeTour(skipped){
  if(skipped)saveTourPreference('skipped');
  resetInput();userView=null;orbitStart=null;experience.skipTour();syncExperience();wake();
}
tourButton.addEventListener('click',startTour);
tourSkipButton.addEventListener('click',()=>closeTour(true));
tourDoneButton.addEventListener('click',()=>closeTour(false));
function startJob(){
  reset();setPaused(false);
  if(!freight.placeParked(jobRoute.pickup,jobRoute.yaw))throw new Error('作业初始化失败：货厢仍处于挂接或支腿过渡状态');
  experience.startJob(experienceSnapshot());yard.show();viewPickup();syncExperience();syncJobReadout(experienceSnapshot());
  dirty=true;shadowDirty=true;wake();
}
jobButton.addEventListener('click',startJob);
document.querySelector('#jobRetryBtn').addEventListener('click',startJob);
document.querySelector('#jobExitBtn').addEventListener('click',()=>reset());
pickupButton.addEventListener('click',()=>viewPickup());

function fitDistance(bounds,direction){
  if(!camera.aspect || !Number.isFinite(camera.aspect))return 0;
  const half=bounds.getSize(new THREE.Vector3()).multiplyScalar(.5),slope=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
  const right=unitY.clone().cross(direction).normalize(),up=direction.clone().cross(right);
  let distance=0;
  for(const width of [-half.x,half.x])for(const height of [-half.y,half.y])for(const depth of [-half.z,half.z]){
    const corner=new THREE.Vector3(width,height,depth);
    distance=Math.max(distance,corner.dot(direction)+Math.max(Math.abs(corner.dot(up)),Math.abs(corner.dot(right))/camera.aspect)*1.15/slope);
  }
  return distance;
}

function viewPreset(view='overall',immediate=false,worldAligned=false){
  userView=null;orbitStart=null;
  state.view=view;autoFrame=true;dirty=true;
  const direction=new THREE.Vector3(...(view==='front'?[0,.08,1]:view==='side'?[1,.105,.008]:view==='back'?[-.69,.18,-1]:view==='head'?[.32,.06,1]:[.52,.11,1])).normalize();
  const truckDirection=view==='overall'?new THREE.Vector3(1.22,.43,1).normalize():direction.clone();
  const robotFit=fitDistance(robotBounds,direction),truckFit=fitDistance(truckBounds,truckDirection);
  distanceChange=truckFit-robotFit;
  azimuthChange=Math.atan2(truckDirection.x,truckDirection.z)-Math.atan2(direction.x,direction.z);
  tiltChange=Math.asin(truckDirection.y)-Math.asin(direction.y);
  let target=focus(),distance=robotFit+distanceChange*state.transform;
  direction.lerp(truckDirection,state.transform).normalize();
  if(view==='head' && state.transform===0){target=rig.joints.head.localToWorld(new THREE.Vector3(0,.19,.03));distance=Math.max(1.45,1.09/camera.aspect);}
  if(view==='head' && state.transform===1){target=rig.mechanisms.chests[0].g.getWorldPosition(new THREE.Vector3()).lerp(rig.mechanisms.chests[1].g.getWorldPosition(new THREE.Vector3()),.5);distance=Math.max(2.85,2.48/camera.aspect);direction.set(.88,.24,1).normalize();}
  if(!worldAligned)direction.applyAxisAngle(unitY,root.rotation.y);
  if(freight.attached && view==='cargo'){
    target=freight.group.localToWorld(new THREE.Vector3(0,1.25,-5.16));
    direction.set(-.48,.22,-1).normalize().applyAxisAngle(unitY,freight.group.rotation.y);
    distance=Math.max(4.35,3.80/camera.aspect);
  }else if((freight.attached || freight.introduced && onRoad() && experience.inspect().mode==='job') && view!=='head'){
    root.updateMatrixWorld(true);
    const convoy=freight.bounds().clone().union(truckBounds.clone().applyMatrix4(root.matrixWorld));
    target=convoy.getCenter(new THREE.Vector3());distance=fitDistance(convoy,direction);
  }
  controls.maxDistance=Math.max(24,distance*1.25);
  const savedPosition=camera.position.clone(),savedTarget=controls.target.clone(),damping=controls.enableDamping;
  controls.enableDamping=false;controls.update();camera.position.copy(savedPosition);controls.target.copy(savedTarget);controls.enableDamping=damping;controls.update();
  const position=target.clone().addScaledVector(direction,distance);
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
  if(immediate||state.reducedMotion){controls.target.copy(target);camera.position.copy(position);camera.lookAt(target);controls.update();cameraTween=null;}
  else cameraTween={fromPosition:camera.position.clone(),toPosition:position,fromTarget:controls.target.clone(),toTarget:target,time:0};
  lastFocus.copy(focus());lastTransform=state.transform;wake();
}
function viewPickup(){
  if(!freight.introduced)return;
  viewPreset('overall',true);root.updateMatrixWorld(true);
  const bounds=transitionBounds.clone().applyMatrix4(root.matrixWorld).union(freight.bounds());
  const direction=new THREE.Vector3(1.22,.62,1).normalize(),target=bounds.getCenter(new THREE.Vector3()),distance=fitDistance(bounds,direction);
  autoFrame=false;cameraTween=null;controls.maxDistance=Math.max(24,distance*1.25);
  controls.target.copy(target);camera.position.copy(target).addScaledVector(direction,distance);camera.lookAt(target);controls.update();
  lastFocus.copy(focus());lastTransform=state.transform;wake();
}
const resize=new ResizeObserver(()=>{
  const width=stage.clientWidth,height=stage.clientHeight;if(!width||!height)return;
  renderer.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();
  if(autoFrame)viewPreset(state.view,true);else wake();
});resize.observe(stage);
controls.addEventListener('start',()=>{userView=null;cameraTween=null;autoFrame=false;interacting=true;orbitStart=canObserve()?orbitPose():null;wake();});
controls.addEventListener('end',()=>{if(orbitStart&&canObserve()&&cameraChanged(orbitStart,orbitPose()))observation++;orbitStart=null;interacting=false;wake();});
controls.addEventListener('change',wake);
const input={forward:false,back:false,left:false,right:false,brake:false},keys=new Set(),held=new Set(),releaseHolds=[];
let actionForward=false;
function updateInput(){
  input.back=keys.has('KeyS')||keys.has('ArrowDown')||held.has('back');
  input.forward=keys.has('KeyW')||keys.has('ArrowUp')||held.has('forward')||actionForward&&!input.back&&!motion.recovering;
  input.left=keys.has('KeyA')||keys.has('ArrowLeft')||held.has('left');input.right=keys.has('KeyD')||keys.has('ArrowRight')||held.has('right');
  input.brake=(keys.has('Space')||held.has('brake')) && onRoad();
}
function resetInput(){actionForward=false;keys.clear();releaseHolds.forEach(release=>release());held.clear();updateInput();wake();}
function syncStatus(){
  const transforming=state.transform>0&&state.transform<1||state.transformTarget!==state.transform;
  const truck=onRoad();
  setText(statusText,transforming?'机械变形中':truck?'牵引车形态':modes[state.action]);
  setText(modeBadge,transforming?'变形中':truck?'卡车':'机器人');
  setText(subtitle,transforming?(state.phaseLabel||'准备承重交接'):truck?(freight.attached?'SEMI  /  DRY VAN':'6 × 4  /  TRACTOR'):'INTERACTIVE 3D');
  if(shiftTrack.hidden===transforming)shiftTrack.hidden=!transforming;
  if(transforming)shiftTrack.firstElementChild.style.transform=`scaleX(${state.transform})`;
  actionButtons.forEach(button=>setPressed(button,!truck&&!transforming && button.dataset.action===state.action));
  setPressed(transformButton,state.transformTarget===1);
  setText(transformLabel,state.transformTarget===1?'变回机器人':'变形 · 卡车');
  setText(followButton,state.follow?'跟随：开':'跟随：关');setPressed(followButton,state.follow);
  setText(detailLabel,truck?'驾驶室':'头部');
  setText(spaceHint,truck?'制动':'出拳');setText(modeHint,truck?'L 车灯 · H 双闪 · V 雨刷':'行走/奔跑持续前进 · 方向键接管');
  if(roadPanel.hidden===truck){if(!truck&&roadPanel.contains(document.activeElement))transformButton.focus();roadPanel.hidden=!truck;}
  actionButtons.forEach(button=>{
    const locked=freight.attached;
    button.disabled=locked||truck||transforming;
    button.title=locked?'货厢已锁定，请停车摘厢后变形':'';
  });
  transformButton.disabled=freight.attached;
  transformButton.title=freight.attached?'货厢已锁定，请停车摘厢后变形':'';
  setText(actionNote,freight.attached?'货厢已挂接：请停车摘厢后再操作机器人或变形':'');
  setText(pauseButton,paused?'继续':'暂停');setPressed(pauseButton,paused);
  if(truck){
    const drive=motion.road;
    setText(gear,drive.braking?'制动':drive.velocity>.015?'前进':drive.velocity<-.015?'倒车':'驻车');
    roadButtons.forEach(button=>setPressed(button,equipment.switches[button.dataset.road]));
    setText(freightButton,freight.attached?'摘下货厢':'挂接货厢');
    setPressed(freightButton,freight.attached);
    const moving=Math.abs(drive.velocity)>.015;
    const coupling=freight.couplingStatus?.();
    const doorsBusy=freight.doorsBusy??(freight.open || freight.doorAngle>.014);
    freightButton.disabled=moving || doorsBusy || freight.lowering || (!freight.attached && !coupling?.aligned && !freight.canCouple());
    const correction=coupling?.distance>=.16?(coupling.longitudinal>.08?'向后接近':coupling.longitudinal<-.08?'向前微调':`牵引座偏${coupling.lateral>0?'右':'左'}`):'调整车头角度';
    const couplingHint=coupling?.introduced&&!freight.attached?(coupling.aligned?'牵引销已对准 · 停车后可挂接':`倒车对准 · 距离 ${coupling.distance.toFixed(2)}m · 角差 ${Math.abs(coupling.yawError*180/Math.PI).toFixed(0)}° · ${correction}`):'';
    freightButton.title=moving?'停车后可挂接或摘下':doorsBusy?'关闭厢门后可摘挂':freightButton.disabled?(couplingHint||'倒车，将牵引座对准停放的货厢'):'在牵引座挂接或摘下独立货厢';
    freightButton.setAttribute('aria-describedby','yardNote');
    doorsButton.hidden=!freight.attached;doorsButton.disabled=moving||freight.lowering;setText(doorsButton,freight.open?'关厢门':'开厢门');setPressed(doorsButton,freight.open);
    if(couplingHint)setText(yardNote,couplingHint);
    else if(freight.canCouple() && yardNote.textContent.startsWith('倒车'))setText(yardNote,'');
  }
}
function setPressed(button,value){if(button.getAttribute('aria-pressed')!==String(value))button.setAttribute('aria-pressed',String(value));}
function toggleRoad(name){if(onRoad()){equipment.switches[name]=!equipment.switches[name];equipment.update(0,true,motion.road);syncStatus();dirty=true;shadowDirty=true;wake();}}
roadButtons.forEach(button=>button.addEventListener('click',()=>toggleRoad(button.dataset.road)));
function freeTractor(){
  if(!freight.attached)return true;
  setText(yardNote,'货厢已锁定，请停车摘厢后变形');return false;
}
function toggleFreight(){
  if(!onRoad()||Math.abs(motion.road.velocity)>.015)return;
  const before=experienceSnapshot(canObserve());
  if(!freight.toggle())return;
  experience.recordCoupling(before,experienceSnapshot(canObserve()));
  setText(yardNote,freight.lowering?'正在放下货厢支腿':'牵引销锁定 · 支腿收起');
  if(!freight.lowering)viewPreset('overall');syncStatus();dirty=true;shadowDirty=true;wake();
}
freightButton.addEventListener('click',toggleFreight);
doorsButton.addEventListener('click',()=>{
  if(!onRoad() || !freight.attached || Math.abs(motion.road.velocity)>.015)return;
  freight.open=!freight.open;setText(yardNote,freight.open?'厢门开启 · 驻车制动':'厢门关闭后解除制动');
  viewPreset(freight.open?'cargo':'overall');syncStatus();dirty=true;shadowDirty=true;wake();
});
function chooseAction(name,drive){
  if(!freeTractor())return;
  motion.setAction(name);
  actionForward=drive&&!paused&&!keys.size&&!held.size&&(name==='walk'||name==='run');
  updateInput();
  if(state.view==='head'&&state.transform>0)viewPreset('overall');syncStatus();wake();
}
function action(name){chooseAction(name,true);}
function programmaticAction(name){chooseAction(name,false);}
function handoffActionDrive(){if(actionForward){actionForward=false;updateInput();}}
function setTransformTarget(target){
  if(!target&&!freeTractor())return;
  const endpoint=state.transform===0||state.transform===1;motion.setTransformTarget(target);
  setText(yardNote,'');
  if(endpoint && state.view==='head')viewPreset('overall',true);resetInput();syncStatus();wake();
}
actionButtons.forEach(b=>b.addEventListener('click',()=>action(b.dataset.action)));
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>userViewPreset(b.dataset.view)));
transformButton.addEventListener('click',()=>setTransformTarget(state.transformTarget===1?0:1));
document.querySelector('#camBtn').addEventListener('click',()=>viewPreset('overall',true,true));
function setPaused(value){if(value){resetInput();userView=null;orbitStart=null;suspendExperience();}paused=value;lastTime=performance.now();syncStatus();wake();}
pauseButton.addEventListener('click',()=>setPaused(!paused));
followButton.addEventListener('click',()=>{
  state.follow=!state.follow;
  if(state.follow){const delta=focus().sub(controls.target);camera.position.add(delta);controls.target.add(delta);lastFocus.copy(focus());cameraTween=null;}
  syncStatus();wake();
});
speed.addEventListener('input',()=>{state.speed=Number(speed.value);document.querySelector('#speedVal').textContent=state.speed.toFixed(1)+'×';wake();});
addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.altKey||e.target.matches('input,textarea,select,[contenteditable=true]'))return;
  const accessory=({KeyL:'headlamps',KeyH:'hazards',KeyV:'wipers'})[e.code];
  if(onRoad()&&accessory){if(!e.repeat)toggleRoad(accessory);return;}
  if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();if(onRoad()){handoffActionDrive();keys.add(e.code);updateInput();wake();}else if(!e.repeat && state.transform===0)action('punch');return;}
  if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)){e.preventDefault();handoffActionDrive();keys.add(e.code);updateInput();wake();}
});
addEventListener('keyup',e=>{keys.delete(e.code);updateInput();wake();});
addEventListener('blur',()=>{experienceFocused=false;userView=null;orbitStart=null;resetInput();suspendExperience();});
addEventListener('focus',()=>{experienceFocused=true;wake();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){userView=null;orbitStart=null;resetInput();suspendExperience();}else{lastTime=performance.now();wake();}});
document.querySelectorAll('[data-move]').forEach(b=>{
  const pointers=new Set(),heldKeys=new Set();
  const sync=()=>{const active=pointers.size>0||heldKeys.size>0;if(active)handoffActionDrive();held[active?'add':'delete'](b.dataset.move);b.classList.toggle('on',active);updateInput();wake();};
  const release=()=>{pointers.clear();heldKeys.clear();sync();};releaseHolds.push(release);
  b.addEventListener('pointerdown',e=>{e.preventDefault();if(e.button!==0||b.disabled)return;if(e.isTrusted)b.setPointerCapture(e.pointerId);pointers.add(e.pointerId);sync();});
  ['pointerup','pointercancel','lostpointercapture','pointerleave'].forEach(event=>b.addEventListener(event,e=>{pointers.delete(e.pointerId);sync();}));
  b.addEventListener('keydown',e=>{if(!['Enter',' '].includes(e.key))return;e.preventDefault();if(!e.repeat){heldKeys.add(e.key);sync();}});
  b.addEventListener('keyup',e=>{if(heldKeys.delete(e.key)){e.preventDefault();sync();}});
  b.addEventListener('blur',release);
});
function renderScene(){
  if(freight.introduced&&!detailedFreight){detail.refresh();detailedFreight=true;}
  if(detail.update(camera,renderer.domElement.clientHeight))shadowDirty=true;
  const updateShadows=shadowsChanged();
  renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=updateShadows;
  if(updateShadows)renderStats.shadowUpdates++;
  renderer.render(scene,camera);renderStats.renders++;dirty=false;
}
function draw(dt=0,force=false,cameraDt=dt,productionFrame=false){
  equipment.update(dt,onRoad(),motion.road);
  const wasLowering=freight.lowering;
  freight.update(dt);
  if(wasLowering && !freight.attached){setText(yardNote,'支腿落地 · 货厢留在原位');viewPreset('overall');}
  const currentFocus=focus();
  let changed=false;
  if(cameraTween){
    changed=true;
    cameraTween.time+=cameraDt;const t=Math.min(1,cameraTween.time/.65),e=1-Math.pow(1-t,4);
    camera.position.lerpVectors(cameraTween.fromPosition,cameraTween.toPosition,e);controls.target.lerpVectors(cameraTween.fromTarget,cameraTween.toTarget,e);
    if(t===1)cameraTween=null;
  }else{
    const progress=state.transform-lastTransform;
    if(Math.abs(progress)>1e-8||currentFocus.distanceTo(lastFocus)>1e-7)changed=true;
    const delta=state.follow?currentFocus.clone().sub(lastFocus):truckCenter.clone().sub(robotCenter).applyAxisAngle(unitY,root.rotation.y).multiplyScalar(progress);
    camera.position.add(delta);controls.target.add(delta);
    if(progress!==0 && autoFrame && state.view!=='head'){
      const offset=camera.position.clone().sub(controls.target),nextDistance=Math.max(controls.minDistance,offset.length()+distanceChange*progress);
      if(state.view==='overall'){
        offset.applyAxisAngle(unitY,azimuthChange*progress);
        const pitchAxis=unitY.clone().cross(offset).normalize();offset.applyAxisAngle(pitchAxis,-tiltChange*progress);
      }
      camera.position.copy(controls.target).add(offset.setLength(nextDistance));
    }
  }
  lastFocus.copy(currentFocus);lastTransform=state.transform;
  const vanCenter=freight.introduced?freight.center():null;
  key.target.position.copy(root.position);
  if(freight.attached){key.target.position.lerp(vanCenter,.55);key.target.position.y=0;}
  key.position.copy(key.target.position).add(keyOffset);
  const tractorFloor=truckCenter.clone().applyAxisAngle(unitY,root.rotation.y).add(root.position);
  contact.position.x=onRoad()?tractorFloor.x:currentFocus.x;contact.position.z=onRoad()?tractorFloor.z:currentFocus.z;
  contact.rotation.set(-Math.PI/2,0,-root.rotation.y);contact.scale.set(1,1+state.transform*1.2,1);
  vanContact.visible=freight.introduced;if(vanCenter){vanContact.position.set(vanCenter.x,.002,vanCenter.z);vanContact.rotation.set(-Math.PI/2,0,-freight.group.rotation.y);}
  syncStatus();
  const damping=controls.update();
  if(!cameraTween&&userView){if(canObserve()&&cameraChanged(userView))observation++;userView=null;}
  const snapshot=experienceSnapshot(productionFrame&&canObserve());
  experience.update(dt,snapshot);syncExperience();syncJobReadout(snapshot);
  root.updateMatrixWorld(true);
  const transforming=state.transformTarget!==state.transform;
  subjectBounds.copy(transforming?transitionBounds:state.transform===1?truckBounds:robotBounds)
    .applyMatrix4(root.matrixWorld);
  if(freight.introduced)subjectBounds.union(freight.bounds());
  hangar.update(camera,subjectBounds);
  workshop.update(camera,subjectBounds);
  const motionActive=motion.active ?? (state.transformTarget!==state.transform || state.action!=='idle' || state.mode==='robot'&&!state.reducedMotion);
  const nowActive=experience.needsTick || freight.active===true || cameraTween!==null || interacting || Object.values(input).some(Boolean) || Math.abs(motion.road.velocity)>.001 || Math.abs(motion.road.steer)>.002 || onRoad()&&equipment.active || motionActive;
  const active=nowActive||damping||changed;
  if(force||changed||dirty||active)renderScene();
  return paused?cameraTween!==null||interacting||damping:active;
}
function advance(dt,commands,force=false,productionFrame=false){
  if(freight.driveLocked)handoffActionDrive();
  motion.update(dt,freight.driveLocked?{brake:true}:commands);
  return draw(dt,force,dt,productionFrame);
}
function step(dt,override={}){advance(dt,override,true);return motion.inspect();}
function reset(options={}){
  experience.reset();yard.hide();userView=null;orbitStart=null;syncExperience();
  freight.reset();setText(yardNote,'');motion.reset(options);equipment.reset();state.follow=options.follow??true;state.view=options.view||'overall';cameraTween=null;resetInput();dirty=true;shadowDirty=true;
  speed.value=String(state.speed);document.querySelector('#speedVal').textContent=state.speed.toFixed(1)+'×';
  lastFocus.copy(focus());viewPreset(state.view,true);draw(0);return motion.inspect();
}
function seekTransform(progress){resetInput();if(progress===1||freeTractor())motion.seekTransform(progress);draw(0,true);return motion.inspect();}
function frame(now){
  frameHandle=null;inFrame=true;
  const dt=Math.min((now-lastTime)/1000,.05);lastTime=now;
  let active=false,settling=false;
  if(!document.hidden && !paused){updateInput();active=advance(dt,input,false,true);}
  else if(!document.hidden && paused)settling=draw(0,false,dt);
  if(!ready){ready=true;document.querySelector('#loading').hidden=true;window.viewer.ready=true;}
  inFrame=false;
  if(!document.hidden && (!paused&&active||paused&&settling))frameHandle=requestAnimationFrame(frame);
}
window.viewer={THREE,scene,root,rig,robot:rig,truck:{group:rig.group,wheels:rig.wheels},freight,motion,state,camera,controls,renderer,materials:M,viewPreset,
  get renderStats(){return {...renderStats};},
  experience:Object.freeze({inspect:experience.inspect,snapshot:()=>experienceSnapshot()}),
  pause(){setPaused(true);},resume(){setPaused(false);},step,reset,seekTransform,setAction:programmaticAction,setTransformTarget,inspect:motion.inspect,ready:false};
reset();wake();
