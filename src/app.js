import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSurfaces,disableFog } from './surfaces.js';
import { createStudio } from './studio.js';
import { createRoadEquipment } from './road.js';
import { createFreight } from './freight.js';
import { createOptimus } from './optimus.js';
import { createMotion } from './motion.js';
import { bindMovePad } from './move-pad.js';
import { createDetail } from './detail.js';
import { getScenario,docking,trailer,touchedPost } from './scenarios.js';
import { createAttempts } from './attempts.js';
import { installInspection } from './inspection.js';
import { createExperience } from './experience.js';
import { createYard } from './yard.js';
import { fitBoundsDistance,poseChanged } from './camera-math.js';
import { tourCopy,buildJobCopy,phaseNames,collisionSummary } from './experience-copy.js';
import { createBootContacts } from './contact-shadows.js';
import { buildDeliveryRecord } from './delivery-record.js';
import { createTourPreference } from './tour-preference.js';
import { createShadowTracker } from './shadow-tracker.js';
import { formatAttemptReview } from './attempt-summary.js';
import { formatJobReadout } from './job-readout.js';
import { couplingBlockReason,formatCouplingHint,gearLabel } from './coupling-status.js';
import { resolveInput } from './input-state.js';
import { formatModeStatus } from './mode-status.js';
import { formatYardNote } from './yard-note.js';
import { experienceViewState } from './experience-view.js';
import { routeKey } from './key-route.js';
import { viewDirections,pickupDirection,cabDirection,cargoDirection } from './camera-presets.js';
import { statusGate } from './status-gate.js';
import { roadControlsState } from './road-controls.js';
import { liftWeight as transitionLiftWeight,cameraTweenProgress } from './transition-math.js';
import { frameActivity } from './frame-activity.js';
import { advancePlan,frameDelta,shouldScheduleNext } from './frame-schedule.js';
import { buildExperienceSnapshot } from './experience-snapshot.js';
import { headViewDistance,cargoViewDistance,useConvoyFrame } from './view-distance.js';
import { shouldIgnoreKeydown } from './key-guard.js';
import { contactShadowState } from './contact-shadow.js';
import { experienceFocusTarget } from './experience-focus.js';
import { advanceCommand,updateExperienceMidAdvance } from './advance-command.js';
import { actionDriveEnabled,actionResetsHeadView } from './action-drive.js';
import { doorsToggleAllowed,doorsNote,doorsView } from './doors-guard.js';
import { presetFraming } from './preset-framing.js';
import { drawPoseChanged,sideHeadingFollow,transformFramingActive,framingDistance } from './draw-framing.js';
import { obstacleProbeAllowed,selectObstacleContact } from './obstacle-contact.js';
import { observationAllowed,presetObservationAction,shouldCountObservation } from './observation-count.js';
import { isTransforming,subjectBoundsKind } from './subject-bounds.js';
import { formatSpeedLabel } from './speed-label.js';
import { couplingNote,viewOverallAfterCoupling,commitPickupNow,loweringFinished } from './coupling-note.js';
import { nextTransformTarget,resetHeadViewOnTransform } from './transform-target.js';
import { nextFollow,applyFollowDelta,initialFollow } from './follow-state.js';
import { tractorFree,lockedTrailerNote,seekNeedsFreeCheck } from './free-tractor.js';
import { buildYardDemoCopy } from './yard-demo-copy.js';
import { resizeAction } from './resize-reframe.js';

const stage=document.querySelector('#stage');
const yardDemo=new URLSearchParams(location.search).get('demo')==='yard';
const jobRoute=getScenario(yardDemo ? new URLSearchParams(location.search).get('route') : 'straight');
const deliveryLimits=jobRoute.limits;
const captureMode=new URLSearchParams(location.search).get('capture')==='1';
const glbFlag=new URLSearchParams(location.search).get('model')==='glb';
let glbModel=null;
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:captureMode});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
renderer.domElement.setAttribute('role','img');renderer.domElement.setAttribute('aria-label','可交互三维模型');stage.prepend(renderer.domElement);
const scene=new THREE.Scene();
// glb 精模模式窄视角拉远重构图（造型建议 07），旧模型机位不变。
const camera=new THREE.PerspectiveCamera(glbFlag?30:36,1,.04,100);
const controls=new OrbitControls(camera,renderer.domElement);
controls.enableDamping=true;controls.dampingFactor=.075;controls.minDistance=.7;controls.maxDistance=24;
controls.maxPolarAngle=Math.PI*.495;controls.enablePan=true;
controls.touches.ONE=THREE.TOUCH.ROTATE;controls.touches.TWO=THREE.TOUCH.DOLLY_PAN;
const {key,contact,hangar,workshop,environmentReady}=createStudio(scene,renderer,()=>wake());
const M=createSurfaces(),rig=createOptimus(M);
const root=new THREE.Group();root.name='actor';root.add(rig.group);scene.add(root);
const state={action:'idle',mode:'robot',transform:0,transformTarget:0,speed:1,follow:true,view:'overall',elapsed:0,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches};
const motion=createMotion(root,rig,state,jobRoute.tractor),unitY=new THREE.Vector3(0,1,0);
disableFog(rig.group);
const equipment=createRoadEquipment(rig,M);
const freight=createFreight(scene,M,root,rig.mechanisms.hitch,()=>Math.abs(motion.road.velocity)<=.015,jobRoute.skin,wake);
const detail=createDetail(scene);let detailedFreight=false;
const vanContact=contact.clone();vanContact.material=contact.material.clone();vanContact.name='freight-contact-shadow';vanContact.scale.set(.72,3.45,1);vanContact.visible=false;scene.add(vanContact);
const bootContacts=createBootContacts(scene,contact,[rig.joints.legL,rig.joints.legR],glbFlag);
const keyOffset=key.position.clone();
const robotBounds=new THREE.Box3().setFromObject(rig.group,true);
// The raised roof and open wheel arches extend beyond both endpoint silhouettes.
const liftProgress=.55;
motion.seekTransform(liftProgress);
const foldingBounds=new THREE.Box3().setFromObject(rig.group);
motion.seekTransform(1);
const truckBounds=new THREE.Box3().setFromObject(rig.group,true);
motion.reset();
const robotCenter=robotBounds.getCenter(new THREE.Vector3()),truckCenter=truckBounds.getCenter(new THREE.Vector3());
const foldingOffset=foldingBounds.getCenter(new THREE.Vector3()).sub(robotCenter.clone().lerp(truckCenter,liftProgress));
const transitionBounds=robotBounds.clone().union(truckBounds).union(foldingBounds),subjectBounds=new THREE.Box3();
let cameraTween=null,paused=false,ready=false,lastTime=performance.now();
let frameHandle=null,inFrame=false,dirty=false,interacting=false;
const renderStats={renders:0,shadowUpdates:0};
// The trailer is the only shadow-casting subtree constructed after startup.
const shadowTracker=createShadowTracker();
shadowTracker.track(key);
shadowTracker.track(key.target);
shadowTracker.trackCasters(scene);
function wake(){
  dirty=true;
  if(!inFrame && frameHandle===null && !document.hidden){lastTime=performance.now();frameHandle=requestAnimationFrame(frame);}
}
function liftWeight(t){
  return transitionLiftWeight(t,liftProgress);
}
function focus(){
  const center=robotCenter.clone().lerp(truckCenter,state.transform).addScaledVector(foldingOffset,liftWeight(state.transform)).applyAxisAngle(unitY,root.rotation.y).add(root.position);
  if(freight.attached && state.view!=='head')center.lerp(freight.center(),.56);
  return center;
}
const lastFocus=focus();let lastTransform=0,lastHeading=root.rotation.y;
const actionButtons=[...document.querySelectorAll('[data-action]')];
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
let distanceChange=0,foldingDistance=0,azimuthChange=0,tiltChange=0,autoFrame=true;
const experience=createExperience(jobRoute),experiencePanel=document.querySelector('#experience'),experienceBody=document.querySelector('#experienceBody');
const tourButton=document.querySelector('#tourBtn'),tourSkipButton=document.querySelector('#tourSkipBtn'),tourDoneButton=document.querySelector('#tourDoneBtn');
const inspectionPanel=document.querySelector('#inspection');
const jobButton=document.querySelector('#jobStartBtn'),jobActions=document.querySelector('#jobActions'),tourActions=document.querySelector('#tourActions');
const experienceStep=document.querySelector('#experienceStep'),experienceInstruction=document.querySelector('#experienceInstruction'),experienceInvite=document.querySelector('#experienceInvite'),jobReadout=document.querySelector('#jobReadout');
const pickupButton=document.querySelector('#pickupViewBtn'),yard=createYard(scene,jobRoute),hitchPosition=new THREE.Vector3();
const jobCopy=buildJobCopy(jobRoute.directions);
let observation=0,userView=null,orbitStart=null,experienceFocused=true,tourSaved=false,experienceView='';
const tourPreference=createTourPreference(window,()=>{
  document.querySelector('#experienceStorageNote').hidden=false;
});
const saveTourPreference=status=>tourPreference.save(status);
const tractorEnvelope={halfWidth:Math.max(-truckBounds.min.x,truckBounds.max.x),rear:truckBounds.min.z,front:truckBounds.max.z};
function obstacleContact(){
  if(!obstacleProbeAllowed({onRoad:onRoad(),obstacleCount:jobRoute.obstacles.length}))return null;
  const front=touchedPost(jobRoute,{x:root.position.x,z:root.position.z,yaw:root.rotation.y},tractorEnvelope);
  if(front)return selectObstacleContact({front,rear:null});
  const rear=freight.attached && touchedPost(jobRoute,{x:freight.group.position.x,z:freight.group.position.z,yaw:freight.group.rotation.y},trailer);
  return selectObstacleContact({front:null,rear});
}
function experienceSnapshot(eligible=false,coupling){
  const base={transform:state.transform,transformTarget:state.transformTarget,x:root.position.x,z:root.position.z,
    yaw:root.rotation.y,velocity:motion.road.velocity,observation,eligible};
  if(experience.inspect().mode!=='job')return buildExperienceSnapshot(base,null);
  coupling??=freight.couplingStatus();rig.mechanisms.hitch.getWorldPosition(hitchPosition);
  return buildExperienceSnapshot(base,{obstacleContact:obstacleContact(),introduced:freight.introduced,attached:freight.attached,lowering:freight.lowering,
    doorsBusy:freight.doorsBusy,pinX:freight.group.position.x,pinZ:freight.group.position.z,pinYaw:freight.group.rotation.y,
    hitchX:hitchPosition.x,hitchZ:hitchPosition.z,distance:coupling.distance,yawError:coupling.yawError,aligned:coupling.aligned});
}
function cameraPose(){return [...camera.position.toArray(),...controls.target.toArray()];}
const cameraChanged=(before,after=cameraPose())=>poseChanged(before,after);
function canObserve(){return observationAllowed({paused,hidden:document.hidden,focused:experienceFocused});}
function userViewPreset(view){
  const before=cameraPose();viewPreset(view);
  const presetAction=presetObservationAction({allowed:canObserve(),tweening:Boolean(cameraTween),changed:cameraChanged(before)});
  if(presetAction==='defer')userView=before;
  else if(presetAction==='count')observation++;
}
function orbitPose(){
  return [controls.getAzimuthalAngle(),controls.getPolarAngle(),camera.position.distanceTo(controls.target),
    controls.target.x-root.position.x,controls.target.y,controls.target.z-root.position.z];
}
let tabStorage;
try { tabStorage=window.sessionStorage; } catch { /* Private browsing can disable storage. */ }
const attempts=createAttempts(tabStorage);
const attemptDownload=document.querySelector('#attemptDownload');
const pilotReview=document.querySelector('#pilotReview');
pilotReview.hidden=!attempts.available;
function showAttempts(){
  if(!pilotReview.open)return;
  const review=formatAttemptReview(attempts.count,attempts.recent(5),phaseNames,collisionSummary);
  setText(document.querySelector('#attemptSummary'),review.summary);
  const items=review.lines.map(line=>{
    const item=document.createElement('li');
    item.textContent=line;
    return item;
  });
  document.querySelector('#attemptList').replaceChildren(...items);
}
pilotReview.addEventListener('toggle',showAttempts);
attemptDownload.addEventListener('click',()=>{
  const link=document.createElement('a'),url=URL.createObjectURL(new Blob([attempts.export()],{type:'application/json'}));
  link.href=url;link.download='场地试跑复盘.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
addEventListener('pagehide',event=>{
  if(event.persisted)suspendExperience();else attempts.finish('退出');
});
const recordPanel=document.querySelector('#deliveryRecord');
const recordDownload=document.querySelector('#recordDownload');
function syncDeliveryRecord(record){
  recordPanel.hidden=!record;
  if(!record){recordDownload.removeAttribute('href');return;}
  const built=buildDeliveryRecord(record,jobRoute,deliveryLimits);
  setText(document.querySelector('#offsetReading'),built.offset+' m');
  setText(document.querySelector('#headingReading'),built.angle+'°');
  recordDownload.download=built.filename;
  recordDownload.href=built.href;
}
function syncExperience(){
  const {mode,phase}=experience.inspect();
  const view=experienceViewState({mode,phase,tourPreferenceValue:tourPreference.value,yardDemo,
    collision:experience.collision,copy:(mode==='job'?jobCopy:tourCopy)[phase]});
  const {tour,job,complete}=view;
  if(tour&&complete&&!tourSaved){saveTourPreference('complete');tourSaved=true;}
  if(view.key===experienceView)return;
  const focus=document.activeElement;
  const focusTarget=experienceFocusTarget({job,tour,complete,focusInJobActions:jobActions.contains(focus),
    focusInRecordPanel:recordPanel.contains(focus),focusInTourActions:tourActions.contains(focus),focusIsSkip:focus===tourSkipButton});
  if(focusTarget==='job')jobButton.focus({preventScroll:true});
  else if(focusTarget==='tour')tourButton.focus({preventScroll:true});
  syncDeliveryRecord(experience.deliveryRecord);showAttempts();
  experienceView=view.key;experiencePanel.dataset.mode=mode;experiencePanel.dataset.phase=phase;
  experienceBody.hidden=view.bodyHidden;tourButton.setAttribute('aria-expanded',String(view.tourExpanded));jobButton.setAttribute('aria-expanded',String(view.jobExpanded));
  tourButton.disabled=view.tourDisabled;tourButton.title=view.tourTitle;
  tourActions.hidden=view.tourActionsHidden;jobActions.hidden=view.jobActionsHidden;tourSkipButton.hidden=view.skipHidden;tourDoneButton.hidden=view.doneHidden;
  pickupButton.hidden=view.pickupHidden;jobReadout.hidden=view.readoutHidden;
  experienceInvite.hidden=view.inviteHidden;
  if(view.title!==null){setText(experienceStep,view.title);setText(experienceInstruction,view.instruction);}
}
function syncJobReadout(snapshot){
  if(experience.inspect().mode!=='job'||experience.deliveryRecord)return;
  const pose=snapshot.attached?docking(jobRoute,snapshot):null;
  setText(jobReadout,formatJobReadout(snapshot,pose));
}
function suspendExperience(){experience.update(0,experienceSnapshot(false));attempts.update(experience.inspect().phase,false,experience.collision);}
function startTour(){inspection.close();if(experience.inspect().mode==='job')return;userView=null;orbitStart=null;tourSaved=false;experience.startTour(experienceSnapshot());syncExperience();wake();}
function closeTour(skipped){
  if(skipped)saveTourPreference('skipped');
  resetInput();userView=null;orbitStart=null;experience.skipTour();syncExperience();wake();
}
tourButton.addEventListener('click',startTour);
tourSkipButton.addEventListener('click',()=>closeTour(true));
tourDoneButton.addEventListener('click',()=>closeTour(false));
function startJob(){
  const retry=experience.inspect().mode==='job';
  inspection.close();
  reset({transform:yardDemo?1:0},true);setPaused(false);
  if(!freight.placeParked(jobRoute.pickup,jobRoute.pickup.yaw))throw new Error('作业初始化失败：货厢仍处于挂接或支腿过渡状态');
  experience.startJob(experienceSnapshot());attempts.start(jobRoute,experience.inspect().phase,retry);
  pilotReview.hidden=false;yard.show();viewPickup();syncExperience();syncJobReadout(experienceSnapshot());
  dirty=true;shadowTracker.markDirty();wake();
}
jobButton.addEventListener('click',startJob);
document.querySelector('#jobRetryBtn').addEventListener('click',startJob);
document.querySelector('#jobExitBtn').addEventListener('click',()=>{if(yardDemo)location.assign('./');else reset();});
pickupButton.addEventListener('click',()=>viewPickup());

const fitDistance=(bounds,direction)=>fitBoundsDistance(camera,bounds,direction,unitY);

function viewPreset(view='overall',immediate=false,worldAligned=false){
  userView=null;orbitStart=null;
  state.view=view;autoFrame=true;dirty=true;
  const preset=viewDirections(view);
  const direction=new THREE.Vector3(...preset.robot).normalize();
  const truckDirection=new THREE.Vector3(...preset.truck).normalize();
  const robotFit=fitDistance(robotBounds,direction),truckFit=fitDistance(truckBounds,truckDirection);
  const liftDirection=direction.clone().lerp(truckDirection,liftProgress).normalize();
  const framing=presetFraming({robotFit,truckFit,foldingFit:fitDistance(foldingBounds,liftDirection),liftProgress,
    transform:state.transform,liftWeight:liftWeight(state.transform),direction,truckDirection});
  distanceChange=framing.distanceChange;foldingDistance=framing.foldingDistance;
  azimuthChange=framing.azimuthChange;tiltChange=framing.tiltChange;
  let target=focus(),distance=framing.distance;
  direction.lerp(truckDirection,state.transform).normalize();
  // glb 模式默认机位降到腰部附近平视（建议 07），只影响 overall 机器人形态。
  if(glbFlag&&view==='overall'&&state.transform===0){direction.y=.03;direction.normalize();target.y=1.85;}
  if(view==='head' && state.transform===0){target=rig.joints.head.localToWorld(new THREE.Vector3(0,.19,.03));distance=headViewDistance(state.transform,camera.aspect);}
  if(view==='head' && state.transform===1){target=rig.mechanisms.chests[0].g.getWorldPosition(new THREE.Vector3()).lerp(rig.mechanisms.chests[1].g.getWorldPosition(new THREE.Vector3()),.5);distance=headViewDistance(state.transform,camera.aspect);direction.set(...cabDirection).normalize();}
  if(!worldAligned)direction.applyAxisAngle(unitY,root.rotation.y);
  if(freight.attached && view==='cargo'){
    target=freight.group.localToWorld(new THREE.Vector3(0,1.25,-5.16));
    direction.set(...cargoDirection).normalize().applyAxisAngle(unitY,freight.group.rotation.y);
    distance=cargoViewDistance(camera.aspect);
  }else if(useConvoyFrame({attached:freight.attached,introduced:freight.introduced,onRoad:onRoad(),jobMode:experience.inspect().mode==='job',view})){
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
  lastFocus.copy(focus());lastTransform=state.transform;lastHeading=root.rotation.y;wake();
}
function viewPickup(){
  if(!freight.introduced)return;
  viewPreset('overall',true);root.updateMatrixWorld(true);
  const bounds=transitionBounds.clone().applyMatrix4(root.matrixWorld).union(freight.bounds());
  const direction=new THREE.Vector3(...pickupDirection).normalize(),target=bounds.getCenter(new THREE.Vector3()),distance=fitDistance(bounds,direction);
  autoFrame=false;cameraTween=null;controls.maxDistance=Math.max(24,distance*1.25);
  controls.target.copy(target);camera.position.copy(target).addScaledVector(direction,distance);camera.lookAt(target);controls.update();
  lastFocus.copy(focus());lastTransform=state.transform;wake();
}
const resize=new ResizeObserver(()=>{
  const width=stage.clientWidth,height=stage.clientHeight;
  const action=resizeAction({width,height,autoFrame,follow:state.follow});
  if(action==='ignore')return;
  renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();
  if(action==='wake')wake();
  else{
    const target=action==='reframe-preserve-target'?controls.target.clone():null;
    viewPreset(state.view,true);
    if(target){camera.position.add(target.clone().sub(controls.target));controls.target.copy(target);controls.update();}
  }
});resize.observe(stage);
// 底部操作提示静置 4 秒后淡出，交互时恢复（建议 07）。
const stageHint=document.querySelector('.stage-hint');let hintTimer=null;
const armHint=()=>{if(!stageHint)return;stageHint.classList.remove('idle');clearTimeout(hintTimer);hintTimer=setTimeout(()=>stageHint.classList.add('idle'),4000);};
armHint();
controls.addEventListener('start',()=>{armHint();userView=null;cameraTween=null;autoFrame=false;interacting=true;orbitStart=canObserve()?orbitPose():null;wake();});
controls.addEventListener('end',()=>{if(orbitStart&&shouldCountObservation({allowed:canObserve(),changed:cameraChanged(orbitStart,orbitPose())}))observation++;orbitStart=null;interacting=false;wake();});
controls.addEventListener('change',wake);
const input={forward:false,back:false,left:false,right:false,brake:false},keys=new Set(),held=new Set();
let actionForward=false;
function updateInput(){
  Object.assign(input,resolveInput(keys,held,{actionForward,recovering:motion.recovering,onRoad:onRoad()}));
}
function resetInput(){actionForward=false;keys.clear();clearMovePad();}
let lastStatus;
function syncStatus(coupling){
  const truck=onRoad();
  const {transforming,canInspect,key:status}=statusGate({truck,transform:state.transform,transformTarget:state.transformTarget,
    action:state.action,phaseLabel:state.phaseLabel,attached:freight.attached,follow:state.follow,paused,
    mode:experience.inspect().mode,introduced:freight.introduced,velocity:motion.road.velocity,actionVelocity:state.velocity});
  if(transforming)shiftTrack.firstElementChild.style.transform=`scaleX(${state.transform})`;
  if(!inspectionPanel.open && inspectionPanel.hidden===canInspect)inspectionPanel.hidden=!canInspect;
  if(status!==lastStatus){
    lastStatus=status;
    syncModeStatus(truck,transforming);
  }
  if(truck)syncRoadStatus(coupling??freight.couplingStatus());
}
function syncModeStatus(truck,transforming){
  const view=formatModeStatus({truck,transforming,action:state.action,phaseLabel:state.phaseLabel,
    attached:freight.attached,follow:state.follow,paused,transformTarget:state.transformTarget});
  setText(statusText,view.status);
  setText(modeBadge,view.badge);
  renderer.domElement.setAttribute('aria-label','可交互三维模型，当前'+statusText.textContent);
  setText(subtitle,view.subtitle);
  shiftTrack.hidden=!transforming;
  actionButtons.forEach(button=>setPressed(button,!truck&&!transforming && button.dataset.action===state.action));
  setPressed(transformButton,state.transformTarget===1);
  setText(transformLabel,view.transformLabel);
  setText(followButton,view.followLabel);setPressed(followButton,state.follow);
  setText(detailLabel,view.detailLabel);
  setText(spaceHint,view.spaceHint);setText(modeHint,view.modeHint);
  if(roadPanel.hidden===truck){if(!truck&&roadPanel.contains(document.activeElement))transformButton.focus();roadPanel.hidden=!truck;}
  actionButtons.forEach(button=>{
    button.disabled=view.actionsDisabled;
    button.title=view.lockTitle;
  });
  transformButton.disabled=freight.attached;
  transformButton.title=view.lockTitle;
  setText(actionNote,view.actionNote);
  setText(pauseButton,view.pauseLabel);setPressed(pauseButton,paused);
}
function couplingBlocked(coupling){
  return couplingBlockReason({jobUnobserved:experience.inspect().mode==='job' && !canObserve(),velocity:motion.road.velocity,doorsBusy:freight.doorsBusy,lowering:freight.lowering,snapping:freight.snapping,attached:freight.attached,aligned:coupling.aligned});
}
function syncRoadStatus(coupling){
  const drive=motion.road;
  setText(gear,gearLabel(drive));
  roadButtons.forEach(button=>setPressed(button,equipment.switches[button.dataset.road]));
  const reason=couplingBlocked(coupling);
  const controls=roadControlsState({attached:freight.attached,velocity:drive.velocity,lowering:freight.lowering,open:freight.open,reason});
  setText(freightButton,controls.freightLabel);
  setPressed(freightButton,freight.attached);
  if(freightButton.disabled!==controls.freightDisabled)freightButton.disabled=controls.freightDisabled;
  const couplingHint=formatCouplingHint(coupling,freight.attached);
  if(freightButton.title!==controls.freightTitle)freightButton.title=controls.freightTitle;
  if(doorsButton.hidden!==controls.doorsHidden)doorsButton.hidden=controls.doorsHidden;
  if(doorsButton.disabled!==controls.doorsDisabled)doorsButton.disabled=controls.doorsDisabled;
  setText(doorsButton,controls.doorsLabel);setPressed(doorsButton,freight.open);
  const note=formatYardNote({snapping:coupling.snapping,attached:freight.attached,current:yardNote.textContent,
    jobMode:experience.inspect().mode==='job',paused,reason,couplingHint,aligned:coupling.aligned});
  if(note!==null)setText(yardNote,note);
}
function setPressed(button,value){if(button.getAttribute('aria-pressed')!==String(value))button.setAttribute('aria-pressed',String(value));}
function toggleRoad(name){if(onRoad()){equipment.switches[name]=!equipment.switches[name];equipment.update(0,true,motion.road);syncStatus();dirty=true;shadowTracker.markDirty();wake();}}
roadButtons.forEach(button=>button.addEventListener('click',()=>toggleRoad(button.dataset.road)));
function freeTractor(){
  if(tractorFree(freight.attached))return true;
  setText(yardNote,lockedTrailerNote());return false;
}
function toggleFreight(){
  if(!onRoad())return;
  const coupling=freight.couplingStatus();
  if(couplingBlocked(coupling))return;
  const before=experienceSnapshot(canObserve(),coupling);
  if(!freight.toggle())return;
  const after=experienceSnapshot(canObserve());
  experience.recordCoupling(before,after);
  // Commit an accepted pickup before a pause can discard its pending edge.
  if(commitPickupNow({afterAttached:after.attached,beforeAttached:before.attached}))experience.update(0,after);
  setText(yardNote,couplingNote(freight.lowering));
  if(viewOverallAfterCoupling(freight.lowering))viewPreset('overall');syncStatus();dirty=true;shadowTracker.markDirty();wake();
}
freightButton.addEventListener('click',toggleFreight);
doorsButton.addEventListener('click',()=>{
  if(!doorsToggleAllowed({onRoad:onRoad(),attached:freight.attached,velocity:motion.road.velocity}))return;
  freight.open=!freight.open;setText(yardNote,doorsNote(freight.open));
  viewPreset(doorsView(freight.open));syncStatus();dirty=true;shadowTracker.markDirty();wake();
});
function chooseAction(name,drive){
  if(!freeTractor())return;
  motion.setAction(name);
  actionForward=actionDriveEnabled({drive,paused,keyCount:keys.size,heldCount:held.size,name});
  updateInput();
  if(actionResetsHeadView(state))viewPreset('overall');syncStatus();wake();
}
function action(name){chooseAction(name,true);}
function programmaticAction(name){chooseAction(name,false);}
function handoffActionDrive(){if(actionForward){actionForward=false;updateInput();}}
function setTransformTarget(target){
  if(!target&&!freeTractor())return;
  const resetHeadView=resetHeadViewOnTransform(state);motion.setTransformTarget(target);
  setText(yardNote,'');
  if(resetHeadView)viewPreset('overall',true);resetInput();syncStatus();wake();
}
actionButtons.forEach(b=>b.addEventListener('click',()=>action(b.dataset.action)));
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>userViewPreset(b.dataset.view)));
transformButton.addEventListener('click',()=>setTransformTarget(nextTransformTarget(state.transformTarget)));
document.querySelector('#camBtn').addEventListener('click',()=>viewPreset('overall',true,true));
function setPaused(value){if(value){resetInput();userView=null;orbitStart=null;suspendExperience();}paused=value;lastTime=performance.now();syncStatus();wake();}
pauseButton.addEventListener('click',()=>setPaused(!paused));
followButton.addEventListener('click',()=>{
  state.follow=nextFollow(state.follow);
  if(applyFollowDelta(state.follow)){const delta=focus().sub(controls.target);camera.position.add(delta);controls.target.add(delta);lastFocus.copy(focus());cameraTween=null;}
  syncStatus();wake();
});
speed.addEventListener('input',()=>{state.speed=Number(speed.value);document.querySelector('#speedVal').textContent=formatSpeedLabel(state.speed);wake();});
addEventListener('keydown',e=>{
  const target=e.target;
  if(shouldIgnoreKeydown({defaultPrevented:e.defaultPrevented,inspectionActive:inspection.active,metaKey:e.metaKey,ctrlKey:e.ctrlKey,altKey:e.altKey,
    isContentEditable:target.isContentEditable,inFormControl:Boolean(target.closest?.('input,textarea,select,video,summary')),
    code:e.code,spaceOnControl:Boolean(target.closest?.('button,a[href]'))}))return;
  const route=routeKey({code:e.code,repeat:e.repeat,onRoad:onRoad(),transform:state.transform});
  if(route.preventDefault)e.preventDefault();
  if(route.type==='accessory')toggleRoad(route.name);
  else if(route.type==='brake'||route.type==='move'){handoffActionDrive();keys.add(e.code);updateInput();wake();}
  else if(route.type==='punch')action('punch');
});
addEventListener('keyup',e=>{keys.delete(e.code);updateInput();wake();});
addEventListener('blur',()=>{experienceFocused=false;userView=null;orbitStart=null;resetInput();suspendExperience();});
addEventListener('focus',()=>{experienceFocused=true;wake();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){userView=null;orbitStart=null;resetInput();suspendExperience();}else{lastTime=performance.now();wake();}});
const clearMovePad=bindMovePad(document.querySelector('.pad'),roadPanel.querySelector('[data-move="brake"]'),held,()=>{
  if(held.size)handoffActionDrive();
  updateInput();wake();
});
// On phones keep the same live controls and their input handlers beside the pad.
const dockEquipment=matchMedia('(pointer:coarse) and (max-width:760px), (pointer:coarse) and (orientation:landscape) and (max-height:550px) and (max-width:1000px)');
function placeEquipment(){
  const focused=roadPanel.contains(document.activeElement)?document.activeElement:null;
  if(dockEquipment.matches)document.querySelector('.drive-controls').after(roadPanel);
  else stage.append(roadPanel);
  focused?.focus({preventScroll:true});
}
if(dockEquipment.matches)placeEquipment();
dockEquipment.addEventListener('change',()=>{resetInput();placeEquipment();});
function renderScene(){
  if(freight.introduced&&!detailedFreight){detail.refresh();shadowTracker.trackCasters(freight.group);shadowTracker.markDirty();detailedFreight=true;}
  // LOD and shadow comparison read the same pose.
  scene.updateMatrixWorld(true);
  if(detail.update(camera,renderer.domElement.clientHeight,true))shadowTracker.markDirty();
  const updateShadows=shadowTracker.changed();
  renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=updateShadows;
  if(updateShadows)renderStats.shadowUpdates++;
  // Three.js normally repeats the full update at the start of render().
  const autoUpdate=scene.matrixWorldAutoUpdate;
  scene.matrixWorldAutoUpdate=false;
  try {
    renderer.render(scene,camera);
  } finally {
    scene.matrixWorldAutoUpdate=autoUpdate;
  }
  renderStats.renders++;dirty=false;
}
function updateEquipment(dt){
  equipment.update(dt,state.transform===1,motion.road);
  const wasLowering=freight.lowering;
  freight.update(dt);
  if(loweringFinished({wasLowering,attached:freight.attached})){setText(yardNote,'支腿落地 · 货厢留在原位');viewPreset('overall');}
}
function draw(dt=0,force=false,cameraDt=dt,productionFrame=false){
  const currentFocus=focus();
  let changed=false;
  // Apply follow and framing to the moving destination even while the
  // camera is travelling to a preset.
  const eye=cameraTween?.toPosition ?? camera.position;
  const aim=cameraTween?.toTarget ?? controls.target;
  const progress=state.transform-lastTransform;
  const liftDelta=liftWeight(state.transform)-liftWeight(lastTransform);
  if(drawPoseChanged({progress,focusDistance:currentFocus.distanceTo(lastFocus)}))changed=true;
  const delta=applyFollowDelta(state.follow)?currentFocus.clone().sub(lastFocus):truckCenter.clone().sub(robotCenter).multiplyScalar(progress).addScaledVector(foldingOffset,liftDelta).applyAxisAngle(unitY,root.rotation.y);
  eye.add(delta);aim.add(delta);
  if(sideHeadingFollow({autoFrame,follow:state.follow,view:state.view,headingChanged:root.rotation.y!==lastHeading})){
    eye.sub(aim).applyAxisAngle(unitY,root.rotation.y-lastHeading).add(aim);
    changed=true;
  }
  if(transformFramingActive({progress,autoFrame,view:state.view})){
    const offset=eye.clone().sub(aim),nextDistance=framingDistance({minDistance:controls.minDistance,length:offset.length(),distanceChange,progress,foldingDistance,liftDelta});
    if(state.view==='overall'){
      offset.applyAxisAngle(unitY,azimuthChange*progress);
      const pitchAxis=unitY.clone().cross(offset).normalize();offset.applyAxisAngle(pitchAxis,-tiltChange*progress);
    }
    eye.copy(aim).add(offset.setLength(nextDistance));
  }
  if(cameraTween){
    changed=true;
    cameraTween.time+=cameraDt;const {t,e}=cameraTweenProgress(cameraTween.time);
    camera.position.lerpVectors(cameraTween.fromPosition,cameraTween.toPosition,e);controls.target.lerpVectors(cameraTween.fromTarget,cameraTween.toTarget,e);
    if(t===1)cameraTween=null;
  }
  lastFocus.copy(currentFocus);lastTransform=state.transform;lastHeading=root.rotation.y;
  const vanCenter=freight.introduced?freight.center():null;
  key.target.position.copy(root.position);
  if(freight.attached){key.target.position.lerp(vanCenter,.55);key.target.position.y=0;}
  key.position.copy(key.target.position).add(keyOffset);
  const tractorFloor=truckCenter.clone().applyAxisAngle(unitY,root.rotation.y).add(root.position);
  bootContacts.update(state.transform);
  glbModel?.sync(true);
  const contactShadow=contactShadowState(state.transform);
  contact.material.opacity=contactShadow.opacity;
  contact.position.x=THREE.MathUtils.lerp(currentFocus.x,tractorFloor.x,state.transform);
  contact.position.z=THREE.MathUtils.lerp(currentFocus.z,tractorFloor.z,state.transform);
  contact.rotation.set(-Math.PI/2,0,-root.rotation.y);contact.scale.set(1,contactShadow.scaleY,1);
  vanContact.visible=freight.introduced;if(vanCenter){vanContact.position.set(vanCenter.x,.002,vanCenter.z);vanContact.rotation.set(-Math.PI/2,0,-freight.group.rotation.y);}
  const coupling=onRoad()?freight.couplingStatus():undefined;
  syncStatus(coupling);
  const damping=controls.update();
  if(!cameraTween&&userView){if(shouldCountObservation({allowed:canObserve(),changed:cameraChanged(userView)}))observation++;userView=null;}
  const snapshot=experienceSnapshot(productionFrame&&canObserve(),coupling);
  experience.update(dt,snapshot);
  if(productionFrame)attempts.update(experience.inspect().phase,canObserve(),experience.collision);
  syncExperience();syncJobReadout(snapshot);
  root.updateWorldMatrix(true,false);
  const transforming=isTransforming(state);
  const boundsKind=subjectBoundsKind({transforming,transform:state.transform});
  subjectBounds.copy(boundsKind==='transition'?transitionBounds:boundsKind==='truck'?truckBounds:robotBounds)
    .applyMatrix4(root.matrixWorld);
  if(freight.introduced)subjectBounds.union(freight.bounds());
  hangar.update(camera,subjectBounds);
  workshop.update(camera,subjectBounds);
  const {shouldRender,keepGoing}=frameActivity({motionActive:motion.active,transformTarget:state.transformTarget,transform:state.transform,
    action:state.action,mode:state.mode,reducedMotion:state.reducedMotion,needsTick:experience.needsTick,freightActive:freight.active,
    tweening:cameraTween!==null,interacting,inputActive:Object.values(input).some(Boolean),velocity:motion.road.velocity,
    steer:motion.road.steer,onRoad:onRoad(),equipmentActive:equipment.active,damping,changed,force,dirty,paused});
  if(shouldRender)renderScene();
  return keepGoing;
}
function advance(dt,commands,force=false,productionFrame=false){
  const {count,stepDt}=advancePlan(dt);
  for(let n=0;n<count;n++){
    if(freight.driveLocked)handoffActionDrive();
    const blocked=experience.inspect().phase==='obstructed';
    motion.update(stepDt,advanceCommand({blocked,driveLocked:freight.driveLocked,commands}),false);
    updateEquipment(stepDt);
    if(updateExperienceMidAdvance({index:n,count,mode:experience.inspect().mode})){
      experience.update(stepDt,experienceSnapshot(productionFrame&&canObserve()));
    }
  }
  return draw(stepDt,force,dt,productionFrame);
}
function step(dt,override={}){advance(dt,override,true);return motion.inspect();}
function reset(options={},restarting=false){
  inspection.close();if(!restarting)attempts.finish('退出');
  experience.reset();yard.hide();userView=null;orbitStart=null;syncExperience();
  freight.reset();setText(yardNote,'');motion.reset(options);equipment.reset();state.follow=initialFollow(options);state.view=options.view||'overall';cameraTween=null;resetInput();dirty=true;shadowTracker.markDirty();
  speed.value=String(state.speed);document.querySelector('#speedVal').textContent=formatSpeedLabel(state.speed);
  lastFocus.copy(focus());viewPreset(state.view,true);draw(0);return motion.inspect();
}
function seekTransform(progress){resetInput();if(!seekNeedsFreeCheck(progress)||freeTractor())motion.seekTransform(progress);draw(0,true);return motion.inspect();}
const benchmarkMode=!yardDemo && new URLSearchParams(location.search).get('benchmark')==='1';
let benchmarkFrame=null;
function frame(now){
  frameHandle=null;inFrame=true;
  const dt=frameDelta(now,lastTime);lastTime=now;
  let active=false,settling=false;
  if(!document.hidden && !paused){updateInput();active=advance(dt,input,false,true);}
  else if(!document.hidden && paused)settling=draw(0,false,dt);
  if(!ready){
    ready=true;document.querySelector('#loading').hidden=true;window.viewer.ready=true;
    document.body.classList.remove('booting');
    document.querySelectorAll('.console-deck,.sidebar,#experience,.road-panel').forEach(region=>{region.inert=false;});
    if(benchmarkMode){
      const readyMs=performance.now();
      import('./device-benchmark.js').then(({installBenchmark})=>
        installBenchmark(window.viewer, readyMs, callback=>{benchmarkFrame=callback;}));
    }
  }
  benchmarkFrame?.(now);
  inFrame=false;
  if(shouldScheduleNext({hidden:document.hidden,paused,active,settling}))frameHandle=requestAnimationFrame(frame);
}
window.viewer={THREE,scene,root,rig,robot:rig,truck:{group:rig.group,wheels:rig.wheels},freight,motion,state,camera,controls,renderer,materials:M,viewPreset,
  get renderStats(){return {...renderStats};},
  experience:Object.freeze({inspect:experience.inspect,snapshot:()=>experienceSnapshot()}),
  pause(){setPaused(true);},resume(){setPaused(false);},step,reset,seekTransform,setAction:programmaticAction,setTransformTarget,inspect:motion.inspect,ready:false};
const inspection=installInspection({
  panel:inspectionPanel,rig,
  allowed:()=>experience.inspect().mode==='free' && !freight.introduced && !inspectionPanel.hidden,
  enter(){
    const previous={paused,autoFrame,view:state.view,progress:state.transform,camera:camera.position.clone(),target:controls.target.clone()};
    setPaused(true);document.body.classList.add('inspecting');return previous;
  },
  seek(percent){motion.seekTransform(percent);dirty=true;shadowTracker.markDirty();draw(0,true);},
  frame(part,coords,radius){
    const target=part.getWorldPosition(new THREE.Vector3());
    const direction=new THREE.Vector3(...coords).normalize().applyAxisAngle(unitY,root.rotation.y);
    controls.target.copy(target);camera.position.copy(target).addScaledVector(direction,radius/Math.min(1,camera.aspect));
    autoFrame=false;cameraTween=null;controls.update();camera.updateMatrixWorld();dirty=true;wake();
  },
  leave(previous){
    document.body.classList.remove('inspecting');motion.seekTransform(previous.progress);
    viewPreset(previous.view,true);autoFrame=previous.autoFrame;camera.position.copy(previous.camera);controls.target.copy(previous.target);controls.update();
    setPaused(previous.paused);dirty=true;shadowTracker.markDirty();wake();
  }
});
if(yardDemo){
  document.body.classList.add('yard-demo');
  const copy=buildYardDemoCopy({routeName:jobRoute.name,model:jobRoute.tractor.model,limits:deliveryLimits});
  document.title=copy.title;
  setText(document.querySelector('.wordmark-en'),copy.wordmark);
  document.querySelector('#stage').setAttribute('aria-label',copy.stageLabel);
  setText(document.querySelector('h1'),copy.heading);
  setText(document.querySelector('.eyebrow'),copy.eyebrow);
  setText(document.querySelector('.model-name'),copy.modelName);
  setText(document.querySelector('.model-description'),copy.modelDescription);
  setText(document.querySelector('.header-note'),copy.headerNote);
  setText(document.querySelector('.experience-bar .section-label'),copy.experienceLabel);
  setText(document.querySelector('#jobStartNote'),copy.jobStartNote);
  setText(document.querySelector('#jobExitBtn'),copy.jobExitLabel);
  startJob();
}else reset();
if(glbFlag){
  import('./glb-model.js').then(({createGlbModel})=>createGlbModel(root,rig,state)).then(model=>{
    glbModel=model;window.viewer.glbModel=model;model.sync();draw(0,true);wake();
    console.log('GLB_MODEL',JSON.stringify(model.stats));
  }).catch(error=>console.error('GLB model failed',error));
}
wake();
environmentReady.then(wake);
