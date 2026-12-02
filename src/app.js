import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSurfaces } from './surfaces.js';
import { createStudio } from './studio.js';
import { createRoadEquipment } from './road.js';
import { createOptimus } from './optimus.js';
import { createMotion } from './motion.js';

const stage=document.querySelector('#stage');
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true});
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
const {key,contact,backdrop}=await createStudio(scene,renderer);
const M=createSurfaces(),rig=createOptimus(M);
const root=new THREE.Group();root.name='actor';root.add(rig.group);scene.add(root);
const state={action:'idle',mode:'robot',transform:0,transformTarget:0,speed:1,follow:true,view:'overall',elapsed:0,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches};
const motion=createMotion(root,rig,state),unitY=new THREE.Vector3(0,1,0);
const equipment=createRoadEquipment(rig,M);
const keyOffset=key.position.clone();
const robotBounds=new THREE.Box3().setFromObject(rig.group,true);
motion.seekTransform(1);
const truckBounds=new THREE.Box3().setFromObject(rig.group,true);
motion.reset();
const robotCenter=robotBounds.getCenter(new THREE.Vector3()),truckCenter=truckBounds.getCenter(new THREE.Vector3());
let cameraTween=null,paused=false,ready=false,lastTime=performance.now();
const focus=()=>robotCenter.clone().lerp(truckCenter,state.transform).applyAxisAngle(unitY,root.rotation.y).add(root.position);
const lastFocus=focus();let lastTransform=0;
const actionButtons=[...document.querySelectorAll('[data-action]')];
const modes={idle:'待机中',walk:'行走中',run:'奔跑中',wave:'挥手',punch:'出拳'};
const statusText=document.querySelector('#statusText'),modeBadge=document.querySelector('#modeBadge'),transformButton=document.querySelector('#transformBtn');
const followButton=document.querySelector('#followBtn'),speed=document.querySelector('#speed');
const roadPanel=document.querySelector('#roadPanel'),roadButtons=[...document.querySelectorAll('[data-road]')];
const gear=document.querySelector('#gearReadout'),shiftTrack=document.querySelector('#shiftTrack'),spaceHint=document.querySelector('#spaceHint');
const detailLabel=document.querySelector('[data-view="head"] span'),modeHint=document.querySelector('#modeHint'),subtitle=document.querySelector('.stage-subtitle');
const transformLabel=transformButton.querySelector('span');
const onRoad=()=>state.transform===1 && state.transformTarget===1;
const setText=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
let distanceChange=0,azimuthChange=0,tiltChange=0,autoFrame=true;

function fitDistance(bounds,direction){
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
  state.view=view;autoFrame=true;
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
  const savedPosition=camera.position.clone(),savedTarget=controls.target.clone(),damping=controls.enableDamping;
  controls.enableDamping=false;controls.update();camera.position.copy(savedPosition);controls.target.copy(savedTarget);controls.enableDamping=damping;controls.update();
  const position=target.clone().addScaledVector(direction,distance);
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
  if(immediate||state.reducedMotion){controls.target.copy(target);camera.position.copy(position);camera.lookAt(target);controls.update();cameraTween=null;}
  else cameraTween={fromPosition:camera.position.clone(),toPosition:position,fromTarget:controls.target.clone(),toTarget:target,time:0};
  lastFocus.copy(focus());lastTransform=state.transform;
}
const resize=new ResizeObserver(()=>{
  const width=stage.clientWidth,height=stage.clientHeight;if(!width||!height)return;
  renderer.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();viewPreset(state.view,true);
});resize.observe(stage);
controls.addEventListener('start',()=>{cameraTween=null;autoFrame=false;});
const input={forward:false,back:false,left:false,right:false,brake:false},keys=new Set(),held=new Set();
function updateInput(){
  input.forward=keys.has('KeyW')||keys.has('ArrowUp')||held.has('forward');input.back=keys.has('KeyS')||keys.has('ArrowDown')||held.has('back');
  input.left=keys.has('KeyA')||keys.has('ArrowLeft')||held.has('left');input.right=keys.has('KeyD')||keys.has('ArrowRight')||held.has('right');
  input.brake=keys.has('Space') && onRoad();
}
function resetInput(){keys.clear();held.clear();updateInput();document.querySelectorAll('[data-move]').forEach(b=>b.classList.remove('on'));}
function syncStatus(){
  const transforming=state.transform>0&&state.transform<1||state.transformTarget!==state.transform;
  const truck=onRoad();
  setText(statusText,transforming?'机械变形中':truck?'牵引车形态':modes[state.action]);
  setText(modeBadge,transforming?'变形中':truck?'卡车':'机器人');
  setText(subtitle,transforming?(state.phaseLabel||'准备承重交接'):truck?'6 × 4  /  TRACTOR':'INTERACTIVE 3D');
  if(shiftTrack.hidden===transforming)shiftTrack.hidden=!transforming;
  if(transforming)shiftTrack.firstElementChild.style.transform=`scaleX(${state.transform})`;
  actionButtons.forEach(button=>setPressed(button,!truck&&!transforming && button.dataset.action===state.action));
  setPressed(transformButton,state.transformTarget===1);
  setText(transformLabel,state.transformTarget===1?'变回机器人':'变形 · 卡车');
  setText(followButton,state.follow?'跟随：开':'跟随：关');setPressed(followButton,state.follow);
  setText(detailLabel,truck?'驾驶室':'头部');
  setText(spaceHint,truck?'制动':'出拳');setText(modeHint,truck?'L 车灯 · H 双闪 · V 雨刷':'动作可原地预览，按住方向键即可移动');
  if(roadPanel.hidden===truck){if(!truck&&roadPanel.contains(document.activeElement))transformButton.focus();roadPanel.hidden=!truck;}
  if(truck){
    const drive=motion.road;
    setText(gear,drive.braking?'制动':drive.velocity>.015?'前进':drive.velocity<-.015?'倒车':'驻车');
    roadButtons.forEach(button=>setPressed(button,equipment.switches[button.dataset.road]));
  }
}
function setPressed(button,value){if(button.getAttribute('aria-pressed')!==String(value))button.setAttribute('aria-pressed',String(value));}
function toggleRoad(name){if(onRoad()){equipment.switches[name]=!equipment.switches[name];equipment.update(0,true,motion.road);syncStatus();}}
roadButtons.forEach(button=>button.addEventListener('click',()=>toggleRoad(button.dataset.road)));
function action(name){motion.setAction(name);if(state.view==='head'&&state.transform>0)viewPreset('overall');syncStatus();}
function setTransformTarget(target){
  const endpoint=state.transform===0||state.transform===1;motion.setTransformTarget(target);
  if(endpoint && state.view==='head')viewPreset('overall',true);resetInput();syncStatus();
}
actionButtons.forEach(b=>b.addEventListener('click',()=>action(b.dataset.action)));
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>viewPreset(b.dataset.view)));
transformButton.addEventListener('click',()=>setTransformTarget(state.transformTarget===1?0:1));
document.querySelector('#camBtn').addEventListener('click',()=>viewPreset('overall',true,true));
followButton.addEventListener('click',()=>{
  state.follow=!state.follow;
  if(state.follow){const delta=focus().sub(controls.target);camera.position.add(delta);controls.target.add(delta);lastFocus.copy(focus());cameraTween=null;}
  syncStatus();
});
speed.addEventListener('input',()=>{state.speed=Number(speed.value);document.querySelector('#speedVal').textContent=state.speed.toFixed(1)+'×';});
addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.altKey||e.target.matches('input,textarea,select,[contenteditable=true]'))return;
  const accessory=({KeyL:'headlamps',KeyH:'hazards',KeyV:'wipers'})[e.code];
  if(onRoad()&&accessory){if(!e.repeat)toggleRoad(accessory);return;}
  if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();if(onRoad()){keys.add(e.code);updateInput();}else if(!e.repeat && state.transform===0)action('punch');return;}
  if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)){e.preventDefault();keys.add(e.code);updateInput();}
});
addEventListener('keyup',e=>{keys.delete(e.code);updateInput();});addEventListener('blur',resetInput);
document.addEventListener('visibilitychange',()=>{if(document.hidden)resetInput();lastTime=performance.now();});
document.querySelectorAll('[data-move]').forEach(b=>{
  const end=()=>{held.delete(b.dataset.move);b.classList.remove('on');updateInput();};
  b.addEventListener('pointerdown',e=>{e.preventDefault();if(e.isTrusted)b.setPointerCapture(e.pointerId);held.add(b.dataset.move);b.classList.add('on');updateInput();});
  ['pointerup','pointercancel','lostpointercapture','pointerleave'].forEach(event=>b.addEventListener(event,end));
});
function draw(dt=0){
  equipment.update(dt,onRoad(),motion.road);
  const currentFocus=focus();
  if(cameraTween){
    cameraTween.time+=dt;const t=Math.min(1,cameraTween.time/.65),e=1-Math.pow(1-t,4);
    camera.position.lerpVectors(cameraTween.fromPosition,cameraTween.toPosition,e);controls.target.lerpVectors(cameraTween.fromTarget,cameraTween.toTarget,e);
    if(t===1)cameraTween=null;
  }else{
    const progress=state.transform-lastTransform;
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
  key.position.copy(root.position).add(keyOffset);key.target.position.copy(root.position);
  if(Math.hypot(camera.position.x-backdrop.position.x,camera.position.z-backdrop.position.z)>26){backdrop.position.x=camera.position.x;backdrop.position.z=camera.position.z;}
  contact.position.x=currentFocus.x;contact.position.z=currentFocus.z;
  contact.rotation.set(-Math.PI/2,0,-root.rotation.y);contact.scale.set(1,1+state.transform*1.2,1);
  controls.update();syncStatus();renderer.render(scene,camera);
}
function step(dt,override={}){motion.update(dt,override);draw(dt);return motion.inspect();}
function reset(options={}){
  motion.reset(options);equipment.reset();state.follow=options.follow??true;state.view=options.view||'overall';cameraTween=null;resetInput();
  speed.value=String(state.speed);document.querySelector('#speedVal').textContent=state.speed.toFixed(1)+'×';
  lastFocus.copy(focus());viewPreset(state.view,true);draw(0);return motion.inspect();
}
function seekTransform(progress){motion.seekTransform(progress);draw(0);return motion.inspect();}
function frame(now){
  const dt=Math.min((now-lastTime)/1000,.05);lastTime=now;
  if(!paused){updateInput();motion.update(dt,input);draw(dt);}else{controls.update();renderer.render(scene,camera);}
  if(!ready){ready=true;document.querySelector('#loading').hidden=true;window.viewer.ready=true;}
  requestAnimationFrame(frame);
}
window.viewer={THREE,scene,root,rig,robot:rig,truck:{group:rig.group,wheels:rig.wheels},motion,state,camera,controls,renderer,materials:M,viewPreset,
  pause(){paused=true;},resume(){paused=false;lastTime=performance.now();},step,reset,seekTransform,setAction:action,setTransformTarget,inspect:motion.inspect,ready:false};
reset();requestAnimationFrame(frame);
