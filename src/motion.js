import * as THREE from 'three';
import { clamp,mix,ease,span,v3,quat,solveLeg,footFrame } from './kinematics.js';
import { createRoadDrive } from './road.js';

const UP=v3(0,1,0),FRONT=v3(0,0,1),REST_HEIGHT=1.985,TRANSFORM_SECONDS=5.6;
const damp=THREE.MathUtils.damp;
const fract=x=>x-Math.floor(x);
const eulerArray=o=>[o.rotation.x,o.rotation.y,o.rotation.z];

export function createMotion(root,rig,state,vehicleSpec){
  const j=rig.joints,m=rig.mechanisms;
  const vehicle=createRoadDrive(root,rig,vehicleSpec);
  const legs=[j.legL,j.legR],arms=[j.armL,j.armR];
  const footData=[];
  let time=0,phase=0,period=1.14,plannedPeriod=1.14,velocity=0,plannedVelocity=0,turnVelocity=0,turnTarget=0,gaitBlend=0,runBlend=0;
  let locomotion=false,stopPlan=null,clipTime=0,pendingTransform=false,transformStart=null,transformCurls=[.75,.75],queuedAction=null;
  let transformRate=null,reverseSteer=0;
  let gestureRecovery=false,bodyResidual=0,gaitDirection=1,hadMoveInput=false;
  let lastAction='idle',lastPose={hipY:REST_HEIGHT,torso:[0,0,0],pelvis:[0,0,0]};
  const measurements={feet:[],hands:{},supportCount:2};
  const nodes=[j.hips,j.torso,j.head,m.neckSlide,m.bumper,m.cod,m.hitch,m.grille,m.lights,m.sternum,m.backWall,...m.skirts,
    ...m.chests.map(x=>x.g),...m.roofs.map(x=>x.g),...m.stacks.map(x=>x.g),...m.frontCarriers,...m.rearCarriers.flatMap(x=>[x.g,x.guide]),...m.leaves.map(x=>x.node),...m.bumperEnds,...m.grilleWings,
    ...m.doors.flatMap(x=>[x.carrier,x.rear,x.lower,x.lowerRear]),...arms.flatMap(a=>[a.shoulder,a.elbow,a.wrist,...a.fingers.flat(),a.thumb,a.thumbTip]),
    ...legs.flatMap(l=>[l.hip,l.knee,l.foot])];
  const home=new Map(nodes.map(n=>[n,{p:n.position.clone(),q:n.quaternion.clone()}]));
  const toWorld=p=>root.localToWorld(p.clone());
  const rootYaw=()=>root.rotation.y;
  function plantAt(side,z=0){return toWorld(v3((side==='R'?1:-1)*.34,0,z));}
  function freshFeet(){
    footData.length=0;root.updateMatrixWorld(true);
    for(const [index,leg]of legs.entries()){
      const side=index?'R':'L',plant=plantAt(side);
      footData.push({leg,side,offset:index*.5,phase:index*.5,previousPhase:index*.5,stance:true,plant,serial:0,
        yaw:rootYaw(),swingStart:plant.clone(),landing:plant.clone(),landingYaw:rootYaw(),startPhase:0,reachError:0,pitch:0,target:v3()});
    }
  }
  function fingers(arm,curl,dt=0,instant=false){
    const current=arm.curl??curl;arm.curl=instant?curl:clamp(damp(current,curl,13,dt),current-1.8*dt,current+1.8*dt);
    for(const [f,chain]of arm.fingers.entries())for(const [k,bone]of chain.entries()){
      bone.rotation.x=-arm.curl*[1.12,1.05,.75][k];
      bone.rotation.z=k===0?(f-1.5)*.045*(1-arm.curl):0;
    }
    const s=arm===j.armR?1:-1;
    arm.thumb.rotation.set(-.26-.32*arm.curl,.35*(1-arm.curl),-s*(.65-.27*arm.curl));
    arm.thumbTip.rotation.x=-.75*arm.curl;
  }
  function rotate(node,xyz,dt,instant=false,order=node.rotation.order,response=8,maxRate=3){
    const q=quat(...xyz,order);if(instant)node.quaternion.copy(q);else node.quaternion.rotateTowards(q,Math.min(node.quaternion.angleTo(q)*(1-Math.exp(-response*dt)),maxRate*dt));
  }
  function neutralMechanisms(){
    for(const node of nodes){const h=home.get(node);node.position.copy(h.p);node.quaternion.copy(h.q);}
    m.updateRoofLifts();
  }
  function captureTransform(){
    transformCurls=arms.map(a=>a.curl??.75);
    transformStart=new Map(nodes.map(n=>[n,{p:n.position.clone(),q:n.quaternion.clone()}]));
  }
  function absorbGesturePose(){
    if(state.action!=='punch'&&state.action!=='wave')return;
    for(const f of footData){
      const forward=FRONT.clone().applyAxisAngle(UP,f.yaw);
      f.plant.addScaledVector(forward,f.stepOffset||0);f.stepOffset=0;
      f.landing.copy(f.plant);f.swingStart.copy(f.plant);
    }
    gestureRecovery=true;
  }
  function recoverFeet(dt){
    // At most one foot moves: the other keeps its actual world-space contact.
    let swinging=footData.find(f=>f.recovery);
    if(!swinging){
      swinging=footData.find(f=>!f.stance)||footData.find(f=>f.plant.distanceTo(plantAt(f.side))>.002);
      if(swinging){
        const f=swinging;
        f.recovery={time:0,duration:.34+Math.min(.16,f.plant.distanceTo(plantAt(f.side))*.25),
          from:f.plant.clone(),to:plantAt(f.side),lift:f.gatherLift||0,pitch:f.pitch,yaw:f.yaw};
        f.stance=false;
      }
    }
    return footData.map(f=>{
      let ref=f.plant.clone(),lift=f.gatherLift||0;
      if(f.recovery){
        const r=f.recovery;r.time=Math.min(r.duration,r.time+dt);
        const u=r.time/r.duration,a=ease(u);
        ref.lerpVectors(r.from,r.to,a);lift=r.lift*(1-a)+.10*Math.sin(Math.PI*u)**2;
        f.pitch=mix(r.pitch,0,a);f.yaw=mix(r.yaw,rootYaw(),a);
        if(u===1){f.plant.copy(r.to);f.landing.copy(r.to);f.stance=true;f.serial++;f.recovery=null;lift=0;}
      }else{
        f.pitch=damp(f.pitch,0,10,dt);lift=damp(lift,0,16,dt);
      }
      f.gatherLift=lift;
      return footFrame(ref,f.yaw,f.pitch,lift);
    });
  }
  function solveFeet(frames){
    // Reach is a pelvis constraint. Intersect the fixed-length intervals for
    // every foot before solving IK, rather than letting IK pull contacts away.
    let floor=-Infinity,ceiling=Infinity;
    for(const [i,f]of footData.entries()){
      const target=root.worldToLocal(frames[i].position.clone());
      const offset=f.leg.hip.position.clone().applyQuaternion(j.hips.quaternion);
      const dx=target.x-j.hips.position.x-offset.x,dz=target.z-j.hips.position.z-offset.z;
      const reach=f.leg.L1+f.leg.L2-.006,vertical=Math.sqrt(Math.max(0,reach*reach-dx*dx-dz*dz));
      floor=Math.max(floor,target.y-offset.y-vertical);ceiling=Math.min(ceiling,target.y-offset.y+vertical);
    }
    if(floor<=ceiling)j.hips.position.y=clamp(j.hips.position.y,floor,ceiling);
    for(const [i,f]of footData.entries()){
      const frame=frames[i];f.target.copy(frame.position);
      const pole=toWorld(v3((f.side==='R'?1:-1)*.34,.8,1));
      f.reachError=solveLeg(j.hips,f.leg,frame.position,pole,frame.quaternion).reachError;
    }
  }
  function move(node,position,angles,a,order='XYZ'){
    const base=transformStart.get(node);
    if(position)node.position.lerpVectors(base.p,v3(...position),a);
    if(angles)node.quaternion.slerpQuaternions(base.q,quat(...angles,order),a);
  }
  function advanceTransform(dt){
    const t=state.transform,target=state.transformTarget;
    const direction=Math.sign(target-t);
    if(!direction || !dt)return t;
    const cruise=1/TRANSFORM_SECONDS;
    const desired=direction*cruise;
    // The endpoint poses already ease individual hinges. During a reversal,
    // brake along the same track, then build up speed in the new direction.
    const rate=transformRate ?? desired;
    let acceleration=cruise/.10;
    if(rate*direction<0){
      const room=rate>0?1-t:t;
      acceleration=Math.max(acceleration,rate*rate/(1.9*room));
    }
    const ramp=Math.min(dt,Math.abs(desired-rate)/acceleration);
    transformRate=rate+Math.sign(desired-rate)*acceleration*ramp;
    const progress=t+(rate+transformRate)*.5*ramp+desired*(dt-ramp);
    if(direction*(target-progress)<=0){transformRate=null;return target;}
    return progress;
  }
  function poseTransform(t){
    if(!transformStart)captureTransform();
    const brace=span(.03,.32,t),sweep=span(.30,.80,t),bogies=span(.18,.76,t);
    const {L1,L2}=j.legL,heel=.08,hipJoint=-j.legL.hip.position.y;
    const restDrop=REST_HEIGHT-hipJoint-heel;
    const restThigh=-Math.acos((restDrop**2+L1**2-L2**2)/(2*restDrop*L1));
    const restShin=Math.asin(-L1*Math.sin(restThigh)/L2);
    const compressedThigh=mix(restThigh,-.93,brace),compressedShin=mix(restShin,.75,brace);
    const thigh=mix(compressedThigh,Math.PI/2,sweep),shin=mix(compressedShin,Math.PI/2,span(.29,.73,t));
    const aftAxle=m.rearCarriers[1],radius=aftAxle.radius;
    const axleSlide=mix(home.get(aftAxle.g).p.z,.51-radius,bogies);
    const ankleAtContact=radius-(L2+aftAxle.g.position.y)*Math.cos(shin)+axleSlide*Math.sin(shin);
    const ankleY=Math.max(heel,ankleAtContact);
    const hipY=hipJoint+ankleY+L1*Math.cos(thigh)+L2*Math.cos(shin);
    const plantedHipZ=L1*Math.sin(compressedThigh)+L2*Math.sin(compressedShin);
    const hipZ=mix(plantedHipZ,-.16,sweep);
    const tilt=.75*span(.06,.36,t)*(1-span(.43,.77,t));
    const armLift=span(.05,.30,t),armFold=span(.12,.36,t),armTuck=span(.26,.48,t);
    move(j.hips,[0,hipY,hipZ],null,span(0,.10,t));
    move(j.hips,null,[0,0,0],span(0,.12,t));
    move(j.torso,[0,-.04,-.10],[0,0,0],span(.035,.48,t));
    j.torso.rotateX(tilt);
    move(j.head,null,[0,0,0],span(.01,.12,t));
    move(m.neckSlide,[0,.35,0],null,span(.04,.23,t));
    for(const [arm,s]of [[j.armL,-1],[j.armR,1]]){
      move(arm.shoulder,null,[Math.PI/2,0,0],armLift,'ZXY');
      // Translating inward waits until the folded hand clears the neck.
      arm.shoulder.position.lerpVectors(transformStart.get(arm.shoulder).p,v3(s*.42,.63,-.10),armTuck);
      move(arm.elbow,null,[Math.PI,0,0],armFold);
      move(arm.wrist,null,[0,0,0],span(.05,.26,t));fingers(arm,mix(transformCurls[arm===j.armR?1:0],1,span(0,.15,t)),0,true);
    }
    for(const {g,s}of m.chests){
      const unlocked=Math.sin(Math.PI*span(0,.42,t))*.055;
      move(g,[s*.288,.997,.455],[-.30,0,0],span(.18,.59,t));
      g.position.x+=s*unlocked;
    }
    for(const {node,position,angles,start,stop}of m.leaves){
      if(node.name.startsWith('bogie-deck-and-rear-lamps.')){
        const railZ=hipZ-L1*Math.sin(thigh)-L2*Math.sin(shin);
        const overBogie=toWorld(v3(position[0],ankleY+.08+.17*(1-sweep),railZ+.32));
        const engage=span(.34,.70,t);
        move(node,position,null,sweep);
        move(node,null,angles,span(.28,.68,t));
        node.position.lerp(node.parent.worldToLocal(overBogie),engage);
        // Clear the folded cab sill before levelling onto the rear bogie.
        node.position.z-=.75*span(.15,.37,t)*(1-span(.52,.78,t));
        const level=node.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(root.getWorldQuaternion(new THREE.Quaternion()));
        node.quaternion.slerp(level,engage);
      }else{
        move(node,position,angles,span(start,stop,t));
        if(node.name.startsWith('diesel-saddle-and-steps.')){
          node.position.y-=.38*span(.20,.39,t)*(1-span(.59,.77,t));
        }
        if(node.name.startsWith('air-cleaner-intake.')){
          node.position.y+=.65*span(.15,.35,t)*(1-span(.56,.79,t));
        }
        if(node.name.startsWith('bonnet-wing.')){
          node.position.x=mix(transformStart.get(node).p.x,position[0],span(.62,.83,t));
          node.position.y-=.53*span(.02,.21,t)*(1-span(.54,.72,t));
          node.position.y+=.29*span(.60,.73,t)*(1-span(.82,.91,t));
          node.position.z+=.24*span(.54,.68,t)*(1-span(.88,.97,t));
        }
        if(node.name.startsWith('swept-front-fender.')){
          node.position.x=mix(transformStart.get(node).p.x,position[0],span(.64,.85,t));
          node.position.x+=Math.sign(position[0])*.12*span(.16,.31,t)*(1-span(.68,.85,t));
          node.position.y-=.40*span(.22,.40,t)*(1-span(.54,.70,t));
        }
      }
    }
    const hoodTravel=span(.35,.83,t);
    move(m.grille,[0,.124,1.81],null,hoodTravel);
    for(const wing of m.grilleWings)move(wing,[0,0,0],[0,0,0],span(.29,.68,t));
    move(m.lights,[0,.052,1.74],null,hoodTravel);
    move(m.sternum,[0,.47,.06],[Math.PI/2,0,0],span(.05,.26,t));
    move(m.bumper,[0,-.30,1.76],null,hoodTravel);
    for(const end of m.bumperEnds)move(end,null,[0,0,0],span(.56,.82,t));
    move(m.cod,[0,-.04,.05],[-Math.PI/2,0,0],span(.26,.49,t));
    move(m.hitch,[0,.135,-1.37],null,span(.41,.86,t));
    move(m.backWall,[0,.766,-.65],null,span(.29,.59,t));
    for(const [i,skirt]of m.skirts.entries())move(skirt,[i?.35:-.35,-.08,-.03],[0,0,i?-.68:.68],span(.16,.34,t));
    for(const {g,s}of m.stacks){
      move(g,[s*.68,.74,-.84],null,span(.38,.72,t));
      g.position.z=mix(transformStart.get(g).p.z,-.84,span(.03,.32,t));
    }
    for(const [index,carrier] of m.frontCarriers.entries()){
      const deploy=span(.10,.52,t),seat=span(.28,.52,t),base=home.get(carrier).p;
      move(carrier,[base.x,.235,1.08],[Math.PI,0,0],deploy);
      carrier.updateWorldMatrix(true,false);
      const center=m.steering[index].getWorldPosition(v3());
      const shift=Math.max(.235-center.y,(.235-center.y)*seat);
      const localUp=v3(0,1,0).applyQuaternion(carrier.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
      carrier.position.addScaledVector(localUp,shift);
    }
    for(const {s,carrier,rear,lower,lowerRear}of m.doors){
      const location=span(.34,.67,t),unfold=span(.61,.93,t);
      move(carrier,[s*.59,1.24,-.65],[0,s*Math.PI/2,0],location);
      // Slight outward travel before folding provides panel-edge clearance.
      carrier.position.x+=s*.33*span(.02,.13,t)*(1-span(.80,.94,t));
      move(rear,[-s*.511,0,0],[0,0,0],unfold);
      move(lower,[0,-.48,0],[0,0,0],unfold);
      move(lowerRear,[0,-.48,0],[0,0,0],unfold);
    }
    // Raise the hinge behind the bulkhead before folding the roof over the cab.
    const roofSwing=span(.37,.92,t);
    for(const {g,s}of m.roofs){
      move(g,[s*.300,1.274,-.65],null,span(.65,.94,t));
      g.position.z-=.54*span(.15,.47,t)*(1-span(.60,.89,t));
      g.position.y+=1.08*span(.19,.48,t)*(1-span(.78,1,t));
      g.quaternion.copy(transformStart.get(g).q).multiply(quat(-Math.PI/2*roofSwing,0,0));
    }
    m.updateRoofLifts();
    for(const [index,leg]of legs.entries()){
      const side=index?1:-1,fold=span(.36,.78,t);
      leg.hip.position.x=side*mix(.34,.29,bogies);
      move(leg.hip,null,[thigh,0,0],span(0,.10,t));
      move(leg.knee,null,[shin-thigh,0,0],span(0,.10,t));
      const boot=quat(-shin,0,0).multiply(quat(0,side*Math.PI*fold,0));
      leg.foot.quaternion.slerpQuaternions(transformStart.get(leg.foot).q,boot,span(0,.10,t));
    }
    for(const {g,s,guide}of m.rearCarriers){
      const bootClearance=.22*span(.31,.45,t)*(1-span(.58,.73,t));
      g.position.x=s*(mix(.27,.34,bogies)+bootClearance);g.position.z=axleSlide;
      guide.rotation.x=mix(-Math.PI/2,0,bogies);
    }
    const unfolding=transformRate<0 || (!transformRate && state.transformTarget<t);
    state.phaseLabel=unfolding
      ? (t>.93?'顶盖解锁':t>.76?'侧门折回 · 引擎盖回收':t>.52?'后桥内收 · 腿部展开':t>.32?'足底承重 · 车桥收拢':t>.16?'躯干抬升 · 双臂展开':'头部复位 · 装甲锁止')
      : t<.16?'卸锁 · 压低重心':t<.32?'收头折臂 · 车桥翻转':t<.52?'重心前移 · 后轮接地':t<.76?'双梁后展 · 车轴就位':t<.93?'引擎盖与车门合拢':'顶盖锁止';
    state.mode=t===0?'robot':t===1?'truck':'transforming';
  }
  function startSwing(f,duty){
    f.stance=false;f.startPhase=f.phase;f.swingStart.copy(f.plant);f.swingPitchStart=f.pitch;
    f.swingDirection=velocity<-.02?-1:1;f.swingTravelBlend=span(.02,1.1,Math.abs(velocity));f.swingVelocity=plannedVelocity;
    let remain=0,futurePhase=f.phase,futurePeriod=period;
    while(futurePhase<1&&remain<3){
      const h=Math.min(1/240,(1-futurePhase)*futurePeriod);futurePeriod=damp(futurePeriod,plannedPeriod,12,h);
      futurePhase+=h/futurePeriod;remain+=h;if(h<1e-7)break;
    }
    f.retargeting=Math.abs(turnVelocity)>.01;
    aimFoot(f,duty,remain,futurePeriod);
  }
  function aimFoot(f,duty,remain,futurePeriod){
    const acceleration=Math.abs(plannedVelocity)>.01?7.5:8;
    const decay=Math.exp(-acceleration*remain),futureVelocity=plannedVelocity+(velocity-plannedVelocity)*decay;
    const travel=plannedVelocity*remain+(velocity-plannedVelocity)*(1-decay)/acceleration;
    const ahead=futureVelocity*futurePeriod*(state.action==='run'?.36:.64)*.50;
    // Aim the boot at the path tangent near mid-stance. A turning outside
    // boot travels a longer arc; its counterpart stays anchored until lift-off.
    const stanceTime=futurePeriod*duty*.5;
    const horizon=remain+stanceTime;
    const yaw=rootYaw(),yawTravel=turnTarget*horizon+(turnVelocity-turnTarget)*(1-Math.exp(-10*horizon))/10;
    const arcScale=Math.abs(yawTravel)<1e-5?1:Math.sin(yawTravel/2)/(yawTravel/2);
    f.landingYaw=yaw+yawTravel;
    const forward=FRONT.clone().applyAxisAngle(UP,yaw+yawTravel/2);
    f.landing.set((f.side==='R'?1:-1)*.34,0,0).applyAxisAngle(UP,f.landingYaw)
      .add(root.position).addScaledVector(forward,(travel+ahead)*arcScale);
  }
  function feetPose(dt,duty,freeze){
    const frames=[];
    for(const f of footData){
      const next=fract(phase+f.offset),wrapped=next<f.previousPhase-.5;
      const stopPoint=stopPlan?plantAt(f.side).addScaledVector(FRONT.clone().applyAxisAngle(UP,rootYaw()),velocity/8):null;
      const gather=stopPoint && !freeze && f.plant.distanceTo(stopPoint)>.13 && footData.every(other=>other===f||other.stance);
      if(stopPlan&&!f.brakingRecovery&&(!f.stance||gather)){
        const from=f.leg.foot.getWorldPosition(v3()),orientation=f.leg.foot.getWorldQuaternion(new THREE.Quaternion());
        f.brakingRecovery={time:0,duration:.28+Math.min(.22,from.distanceTo(stopPoint)*.17),from,orientation,lift:f.stance?.07:0};
        f.stance=false;
      }
      if(f.brakingRecovery){
        const r=f.brakingRecovery;r.time=Math.min(r.duration,r.time+dt);const u=r.time/r.duration,a=ease(u),yaw=rootYaw();
        const landing=footFrame(plantAt(f.side),yaw,0,0);
        const position=r.from.clone().lerp(landing.position,a);
        position.y+=r.lift*Math.sin(Math.PI*u)**2;
        frames.push({position,quaternion:r.orientation.clone().slerp(landing.quaternion,a)});
        f.phase=next;f.previousPhase=next;f.pitch=mix(f.pitch,0,a);
        if(u===1){f.plant.copy(plantAt(f.side));f.landing.copy(f.plant);f.yaw=yaw;f.landingYaw=yaw;f.stance=true;f.serial++;f.brakingRecovery=null;}
        continue;
      }
      if(wrapped&&!f.stance){f.plant.copy(f.landing);f.yaw=f.landingYaw;f.stance=true;f.serial++;}
      f.phase=next;
      if(!stopPlan&&!freeze&&f.stance&&next>=duty)startSwing(f,duty);
      let ref=f.plant.clone(),pitch=0,clearance=0;
      if(f.stance){
        const r=clamp(next/duty,0,1);
        const desired=mix(f.swingDirection??1,1,runBlend)*(-.10*(1-span(0,.19,r))+.16*span(.73,1,r));pitch=damp(f.pitch,desired,18,dt);
      }else{
        const q=clamp((next-f.startPhase)/(1-f.startPhase),0,1),travel=ease(q);
        // Steering or travel direction can change after lift-off. Adjust the boot
        // early in the swing, then commit to contact before the heel lands.
        if(q<.86 && (f.retargeting||Math.abs(turnVelocity)>.01||f.swingVelocity!==plannedVelocity)){
          f.retargeting=true;
          const previous=f.landing.clone(),previousYaw=f.landingYaw;
          aimFoot(f,duty,(1-next)*period,period);
          const hold=Math.exp(-16*dt*(1-span(.52,.86,q)));
          f.landing.lerp(previous,hold);f.landingYaw=mix(f.landingYaw,previousYaw,hold);
          if(Math.abs(plannedVelocity)>.02)f.swingDirection=mix(Math.sign(plannedVelocity),f.swingDirection,hold);
        }
        ref.lerpVectors(f.swingStart,f.landing,travel);
        const arc=Math.sin(Math.PI*q),travelBlend=f.swingTravelBlend;
        const direction=f.swingDirection??(velocity<-.02?-1:1);
        // In reverse the knee cannot fold through the planted leg. Shorten
        // the trailing arc while keeping the same touchdown and cadence.
        const sweepRadius=mix(.24,.53,(direction+1)/2);
        const sweep=-sweepRadius*Math.sin(2*Math.PI*q)*arc*mix(1,.55,travelBlend);
        ref.addScaledVector(FRONT.clone().applyAxisAngle(UP,f.yaw),mix(.14*arc*(1-travelBlend),direction*sweep,runBlend)*gaitBlend);
        clearance=(.18+.38*runBlend)*arc*arc*(1+.23*runBlend*Math.cos(Math.PI*q))*gaitBlend;
        pitch=(f.swingPitchStart??0)*(1-span(0,.25,q))-.10*direction*span(.70,1,q)+direction*.56*runBlend*span(0,.25,q)*(1-span(.30,.76,q));
      }
      if(f.gatherLift){f.gatherLift=damp(f.gatherLift,0,20,dt);clearance+=f.gatherLift;}
      frames.push(footFrame(ref,f.stance?f.yaw:mix(f.yaw,f.landingYaw,ease(clamp((next-f.startPhase)/(1-f.startPhase),0,1))),pitch,clearance));
      f.pitch=pitch;f.previousPhase=next;
    }
    solveFeet(frames);
  }
  function upperPose(dt,instant=false){
    const beat=2*Math.PI*phase,w=gaitBlend,r=runBlend;
    const breathe=state.reducedMotion?0:Math.sin(time*1.2);
    const pump=Math.cos(beat+.30*r)*w;
    gaitDirection=damp(gaitDirection,Math.abs(plannedVelocity)>.02?Math.sign(plannedVelocity):gaitDirection,8,dt);
    const direction=gaitDirection;
    let torso=[mix(.035,.25,r)*w,mix(.055,.13,r)*pump*direction,.028*r*Math.sin(beat)*w],pelvis=[0,-.075*pump*direction,0];
    let head=[-.16*r*w,-torso[1]*.7,0];
    const turn=turnVelocity*w;
    torso[1]+=.085*turn;
    torso[2]-=clamp(velocity*turn*.055,-.11,.11);
    head[1]+=.14*turn;
    let shL=[direction*pump*mix(.32,.77,r),0,-.11],shR=[-direction*pump*mix(.32,.77,r),0,.11];
    let elL=[mix(-.18,-1.07,r*w)+.29*r*pump*direction,0,0],elR=[mix(-.18,-1.07,r*w)-.29*r*pump*direction,0,0];
    let openL=mix(.25,.4,w),openR=openL,waveAmount=0;
    const swingReady=r*span(.85,1,w);
    let response=mix(8,18,swingReady),maxRate=stopPlan?3:mix(3,8,swingReady);
    if(!locomotion&&gaitBlend<.03){
      torso=[.016+breathe*.004,-.030+Math.sin(time*.42)*.012,-.009+breathe*.003];
      shL=[.045+breathe*.008,-.09,-.13];shR=[-.055-breathe*.008,.09,.15];
      elL=[-.32,0,0];elR=[-.41,0,0];head=[-.018,.065,.012];
      if(state.action==='wave'){
        const lift=span(0,.95,clipTime)*(1-span(3.25,4.4,clipTime));
        const open=span(.42,1.05,clipTime)*(1-span(3.25,4.05,clipTime));
        shR=[.03*lift,Math.PI/2*lift,mix(.11,.70,lift)];elR=[mix(-.18,-2.10,lift),0,0];
        waveAmount=lift;openR=mix(.25,.97,open);torso=[0,-.035*lift,.032*lift];pelvis=[0,0,-.012*lift];
        head=[-.025*lift,-.10*lift,0];
      }else if(state.action==='punch'){
        const guard=span(0,.39,clipTime)*(1-span(1.11,1.93,clipTime));
        const wind=span(.09,.42,clipTime)*(1-span(.42,.70,clipTime));
        const drive=span(.40,.70,clipTime)*(1-span(.83,1.21,clipTime));
        const shoulder=span(.46,.81,clipTime)*(1-span(.84,1.18,clipTime));
        const extension=span(.53,.79,clipTime)*(1-span(.83,1.12,clipTime));
        pelvis=[.055*drive,.14*wind-.17*drive,.035*guard-.065*drive];
        torso=[.07*guard+.095*drive,.20*wind-.22*drive,.025*wind-.055*drive];
        shR=[-.055-.23*guard+.20*wind-1.41*shoulder,.09-.13*shoulder,.15+.08*wind];
        elR=[-.41-1.49*guard+1.74*extension,0,0];
        shL=[.045-.49*guard+.34*drive,-.09,-.13-.06*guard];elL=[-.32-1.41*guard,0,0];
        head=[-.035*guard,-.72*(torso[1]+pelvis[1]),-torso[2]*.70];openR=.25*(1-guard);openL=.25-.18*guard;
        response=mix(8,24,span(.19,.48,clipTime));maxRate=mix(3,7,span(.22,.49,clipTime));
      }
    }
    rotate(j.hips,pelvis,dt,instant,undefined,response,maxRate);rotate(j.torso,torso,dt,instant,undefined,response,maxRate);rotate(j.head,head,dt,instant);
    rotate(j.armL.shoulder,shL,dt,instant,'ZXY',response,maxRate);rotate(j.armR.shoulder,shR,dt,instant,'ZXY',response,maxRate);
    rotate(j.armL.elbow,elL,dt,instant,undefined,response,maxRate);rotate(j.armR.elbow,elR,dt,instant,undefined,response,maxRate);
    // Shoulder shells lift just enough to allow abduction without following
    // the entire waving arm into the head or swinging the exhaust pipes.
    for(const {carrier,s}of m.doors){
      const h=home.get(carrier);carrier.position.copy(h.p);carrier.position.x+=s*.06*waveAmount;
      carrier.quaternion.copy(h.q).multiply(quat(0,0,s*.12*waveAmount));
    }
    fingers(j.armL,1-openL,dt,instant);fingers(j.armR,1-openR,dt,instant);
    rotate(j.armL.wrist,[0,0,0],dt,instant);
    j.armR.elbow.updateWorldMatrix(true,false);
    const parentQ=j.armR.elbow.getWorldQuaternion(new THREE.Quaternion());
    let wristQ=parentQ.clone();
    if(waveAmount>.0001){
      const envelope=span(.95,1.25,clipTime)*(1-span(3.0,3.3,clipTime));
      const sway=.24*Math.sin((clipTime-1.15)*7.5)*envelope;
      const faceForward=root.getWorldQuaternion(new THREE.Quaternion()).multiply(quat(0,0,Math.PI+sway));
      wristQ.slerp(faceForward,waveAmount);
    }
    const local=parentQ.invert().multiply(wristQ);
    if(instant)j.armR.wrist.quaternion.copy(local);else j.armR.wrist.quaternion.rotateTowards(local,Math.min(j.armR.wrist.quaternion.angleTo(local)*(1-Math.exp(-10*dt)),3.0*dt));
    bodyResidual=Math.max(j.hips.quaternion.angleTo(quat(...pelvis)),j.torso.quaternion.angleTo(quat(...torso)),
      j.head.quaternion.angleTo(quat(...head)),j.armL.shoulder.quaternion.angleTo(quat(...shL,'ZXY')),
      j.armR.shoulder.quaternion.angleTo(quat(...shR,'ZXY')),j.armL.elbow.quaternion.angleTo(quat(...elL)),j.armR.elbow.quaternion.angleTo(quat(...elR)));
    lastPose={hipY:j.hips.position.y,torso,pelvis};
  }
  function standing(dt,instant=false){
    const punch=state.action==='punch'&&!gestureRecovery,t=punch?clipTime:0;
    const load=span(.02,.46,t)*(1-span(.43,.73,t));
    const step=span(.08,.47,t);
    const drive=span(.40,.71,t)*(1-span(.80,1.41,t));
    const settle=span(.04,.40,t)*(1-span(1.25,1.97,t));
    const follow=instant?1:1-Math.exp(-(gestureRecovery?7:18)*dt);
    const target=v3(.085*load-.13*drive,REST_HEIGHT-.18*settle-.06*load+.032*drive,-.09*load+.23*drive);
    j.hips.position.lerp(target,follow);
    upperPose(dt,instant);
    let frames;
    if(gestureRecovery)frames=recoverFeet(dt);
    else frames=footData.map(f=>{
      const wasStance=f.stance,lead=f.side==='L',offset=lead?.41*step:0;
      f.stepOffset=mix(f.stepOffset??0,offset,follow);
      f.gatherLift=mix(f.gatherLift??0,lead?.11*Math.sin(Math.PI*step)**2:0,follow);
      const ref=f.plant.clone().addScaledVector(FRONT.clone().applyAxisAngle(UP,f.yaw),f.stepOffset);
      f.pitch=mix(f.pitch,lead?0:.18*drive,follow);
      const travelling=lead&&punch&&Math.abs(f.stepOffset-offset)>.001;
      f.stance=!travelling&&f.gatherLift<.004;
      if(f.stance&&!wasStance)f.serial++;
      return footFrame(ref,f.yaw,f.pitch,f.gatherLift);
    });
    solveFeet(frames);
    if(gestureRecovery&&footData.every(f=>f.stance&&!f.recovery&&f.plant.distanceTo(plantAt(f.side))<.002)&&j.hips.position.distanceTo(target)<.002&&bodyResidual<.003)gestureRecovery=false;
  }
  function setAction(name){
    if(!['idle','walk','run','wave','punch'].includes(name))return;
    if(pendingTransform||(state.transform>0&&state.transform<1)){queuedAction=name;return;}
    if(state.transform===1){queuedAction=name;state.transformTarget=0;return;}
    if(name!==state.action)absorbGesturePose();
    state.action=name;clipTime=0;lastAction=name;hadMoveInput=false;
  }
  function setTransformTarget(value){
    state.transformTarget=value?1:0;
    if(state.transform===0&&value){absorbGesturePose();state.action='idle';clipTime=0;pendingTransform=true;}
    if(!value)pendingTransform=false;
  }
  function reset(options={}){
    vehicle.reset();
    transformRate=null;turnTarget=0;reverseSteer=0;
    hadMoveInput=false;
    neutralMechanisms();root.position.set(0,0,0);root.rotation.set(0,0,0);
    time=0;phase=0;period=1.14;plannedPeriod=1.14;velocity=0;plannedVelocity=0;turnVelocity=0;gaitBlend=0;runBlend=0;locomotion=false;stopPlan=null;clipTime=0;transformStart=null;pendingTransform=false;gestureRecovery=false;bodyResidual=0;gaitDirection=1;
    queuedAction=null;
    state.action=options.action||'idle';state.speed=options.speed??1;state.transform=0;state.transformTarget=0;state.mode='robot';state.elapsed=0;
    lastAction=state.action;rig.wheels.forEach(w=>w.rotation.set(0,0,0));
    arms.forEach(a=>fingers(a,.75,0,true));freshFeet();standing(0,true);
    if(options.transform)seekTransform(options.transform);
    else root.updateMatrixWorld(true);
  }
  function seekTransform(progress){
    vehicle.reset();
    transformRate=null;turnTarget=0;reverseSteer=0;
    hadMoveInput=false;
    neutralMechanisms();gaitBlend=0;runBlend=0;velocity=0;turnVelocity=0;locomotion=false;stopPlan=null;clipTime=0;state.action='idle';
    freshFeet();standing(0,true);captureTransform();state.transform=clamp(progress,0,1);state.transformTarget=state.transform;pendingTransform=false;gestureRecovery=false;bodyResidual=0;
    poseTransform(state.transform);root.updateMatrixWorld(true);
  }
  // The render loop publishes world matrices once after all simulation substeps.
  // Standalone motion callers can still read raw world matrices immediately.
  function update(dt,input={},publishWorld=true){
    dt=clamp(dt,0,.05);time+=dt;state.elapsed=time;
    if(state.action!==lastAction){clipTime=0;lastAction=state.action;}
    if(gestureRecovery&&queuedAction&&state.action==='idle'&&!footData.some(f=>f.recovery)&&footData.every(f=>f.stance&&f.plant.distanceTo(plantAt(f.side))<.002)&&j.hips.position.distanceTo(v3(0,REST_HEIGHT,0))<.01&&bodyResidual<.01){const next=queuedAction;queuedAction=null;gestureRecovery=false;setAction(next);}
    if(state.transform===1){
      const folding=state.transformTarget===0;
      if(!folding || vehicle.road.velocity!==0 || Math.abs(vehicle.road.steer)>.002){
        vehicle.drive(dt,folding?{brake:true}:input,state.speed);
        velocity=vehicle.road.velocity;state.velocity=velocity;
        if(folding)state.phaseLabel='驻车制动 · 前轮回正';
        return;
      }
    }
    if(state.transform>0||(state.transformTarget===1&&!pendingTransform)){
      velocity=0;turnVelocity=0;gaitBlend=0;locomotion=false;
      if(!transformStart)captureTransform();
      state.transform=advanceTransform(dt);
      poseTransform(state.transform);
      if(state.transform===1){vehicle.drive(dt,input,state.speed);velocity=vehicle.road.velocity;}
      else vehicle.reset();
      if(state.transform===0){
        transformStart=null;neutralMechanisms();freshFeet();standing(dt,true);
        if(queuedAction){const next=queuedAction;queuedAction=null;setAction(next);}
      }
      if(publishWorld)root.updateMatrixWorld(true);
      state.velocity=velocity;return;
    }
    const handAction=state.action==='wave'||state.action==='punch';
    const drive=!pendingTransform&&!handAction;
    const forward=drive?((input.forward?1:0)-(input.back?1:0)):0;
    const turn=drive?((input.left?1:0)-(input.right?1:0)):0;
    const kind=state.action==='run'?'run':'walk';
    const targetVelocity=forward*(kind==='run'?2.35:1.10)*state.speed*(turn?.78:1);
    if(dt>0){
      const moving=Boolean(forward||turn);
      if(hadMoveInput&&!moving&&(state.action==='walk'||state.action==='run'))state.action='idle';
      hadMoveInput=moving;
      plannedVelocity=targetVelocity;
    }
    velocity=damp(velocity,targetVelocity,forward?7.5:8.0,dt);if(Math.abs(velocity)<.002)velocity=0;
    plannedPeriod=(kind==='run'?.86:1.14)/Math.pow(state.speed,kind==='run'?.8:.85);
    // Limit how far the chassis can turn over one stride at a slow cadence.
    // During reverse travel the steering sense follows the direction of travel.
    // Releasing reverse leaves backward momentum. Blend into a standing
    // pivot only as the feet finish travelling backwards.
    if(forward || turn!==reverseSteer)reverseSteer=forward<0?turn:0;
    const steerSense=forward?clamp(velocity/.18,-1,1):reverseSteer?1-2*THREE.MathUtils.smoothstep(-velocity,0,.18):1;
    turnTarget=turn*Math.min(1.55,1.4/plannedPeriod)*steerSense;
    turnVelocity=damp(turnVelocity,turnTarget,10,dt);
    root.rotation.y+=turnVelocity*dt;
    root.position.addScaledVector(FRONT.clone().applyAxisAngle(UP,rootYaw()),velocity*dt);
    const requested=!pendingTransform&&!gestureRecovery&&(state.action==='walk'||state.action==='run'||Math.abs(targetVelocity)>.01||Math.abs(turnVelocity)>.05);
    if(requested){
      if(!locomotion){
        for(const f of footData){
          f.plant.addScaledVector(FRONT.clone().applyAxisAngle(UP,f.yaw),f.stepOffset||0);f.stepOffset=0;f.stance=true;f.landing.copy(f.plant);
        }
        locomotion=true;stopPlan=null;runBlend=kind==='run'?1:0;period=plannedPeriod;
      }
      if(stopPlan)stopPlan=null;
    }else if(locomotion&&!stopPlan)stopPlan={frozen:false};
    const runTarget=state.action==='run'&&requested?1:0;
    runBlend=damp(runBlend,runTarget,8,dt);
    const targetPeriod=stopPlan?Math.min(.63,period):plannedPeriod;
    period=damp(period,targetPeriod,12,dt);
    if(stopPlan&&!stopPlan.frozen&&Math.abs(velocity)<.14&&footData.every(f=>f.stance&&f.plant.distanceTo(plantAt(f.side))<.15))stopPlan.frozen=true;
    const active=locomotion&&!stopPlan?.frozen;
    gaitBlend=damp(gaitBlend,active?1:0,active?6:10,dt);
    if(active)phase+=dt/period;
    if(stopPlan?.frozen&&gaitBlend<.10){
      gaitBlend=0;locomotion=false;stopPlan=null;
      if(footData.some(f=>!f.stance||f.plant.distanceTo(plantAt(f.side))>.002))gestureRecovery=true;
    }
    if(gaitBlend>.0001||locomotion){
      const cycle=2*Math.PI*phase;
      const walkY=1.855+.025*Math.cos(2*cycle),runY=1.79+.105*Math.cos(2*cycle-4*Math.PI*.43);
      j.hips.position.lerp(v3(-mix(.025,.059,runBlend)*Math.cos(cycle-1.05)*gaitBlend,mix(REST_HEIGHT,mix(walkY,runY,runBlend),gaitBlend),.038*runBlend*gaitBlend),1-Math.exp(-30*dt));
      upperPose(dt);
      feetPose(dt,mix(.64,.36,runBlend),!!stopPlan?.frozen);
    }else{
      standing(dt);
      if(handAction){clipTime+=dt;if((state.action==='wave'&&clipTime>4.65)||(state.action==='punch'&&clipTime>2.15))setAction('idle');}
    }
    if(pendingTransform&&!gestureRecovery&&!locomotion&&gaitBlend===0&&Math.abs(velocity)<.005&&footData.every(f=>f.stance&&!f.recovery&&f.plant.distanceTo(plantAt(f.side))<.004)&&j.hips.position.distanceTo(v3(0,REST_HEIGHT,0))<.01&&bodyResidual<.01){
      pendingTransform=false;captureTransform();state.transform=Number.EPSILON;
    }
    state.mode='robot';state.inTransition=pendingTransform;state.velocity=velocity;state.phaseLabel='';
    if(publishWorld)root.updateMatrixWorld(true);
  }
  function inspect(){
    root.updateMatrixWorld(true);
    const box=new THREE.Box3();
    const feet=footData.map(f=>({side:f.side,phase:f.phase,stance:state.transform===0&&f.stance,
      contact:state.transform===0&&f.stance,plant:f.plant.toArray(),ankle:f.leg.foot.getWorldPosition(v3()).toArray(),target:f.target.toArray(),
      soleMinY:box.setFromObject(f.leg.sole,true).min.y,hipAngle:f.leg.hip.rotation.x,kneeAngle:f.leg.knee.rotation.x,reachError:f.reachError,plantSerial:f.serial,pitch:f.pitch}));
    const hands={};
    for(const [name,arm]of [['left',j.armL],['right',j.armR]])hands[name]={openness:1-(arm.curl??1),
      palmNormal:FRONT.clone().applyQuaternion(arm.wrist.getWorldQuaternion(new THREE.Quaternion())).toArray(),
      position:arm.wrist.getWorldPosition(v3()).toArray(),fingerAngles:arm.fingers.flat().map(b=>b.rotation.x)};
    return {time,action:state.action,mode:state.mode,progress:state.transform,speed:state.speed,velocity,phase:fract(phase),period,
      stride:Math.abs(velocity)*period/2,cycleDistance:Math.abs(velocity)*period,supportCount:feet.filter(f=>f.stance&&f.soleMinY<.02).length,
      hipY:j.hips.position.y,feet,hands,torsoAngles:eulerArray(j.torso),pelvisAngles:eulerArray(j.hips),clipTime,gaitBlend,runBlend};
  }
  reset();
  return {update,reset,setAction,setTransformTarget,seekTransform,inspect,road:vehicle.road,duration:TRANSFORM_SECONDS,
    get recovering(){return gestureRecovery;},
    get active(){return state.transformTarget!==state.transform||state.transform>0&&state.transform<1||pendingTransform||gestureRecovery||locomotion||gaitBlend>.001||Math.abs(velocity)>.005||Math.abs(turnVelocity)>.01||bodyResidual>.003||state.transform<1&&(state.action==='walk'||state.action==='run'||state.action==='wave'||state.action==='punch'||state.action==='idle'&&!state.reducedMotion);}};
}
