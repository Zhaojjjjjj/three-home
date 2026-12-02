import * as THREE from 'three';
import { clamp,mix,ease,span,v3,quat,solveLeg,footFrame } from './kinematics.js';
import { createRoadDrive } from './road.js';

const UP=v3(0,1,0),FRONT=v3(0,0,1),REST_HEIGHT=1.985,TRANSFORM_SECONDS=5.6;
const damp=THREE.MathUtils.damp;
const fract=x=>x-Math.floor(x);
const eulerArray=o=>[o.rotation.x,o.rotation.y,o.rotation.z];

export function createMotion(root,rig,state){
  const j=rig.joints,m=rig.mechanisms;
  const vehicle=createRoadDrive(root,rig);
  const legs=[j.legL,j.legR],arms=[j.armL,j.armR];
  const footData=[];
  let time=0,phase=0,period=1.14,plannedPeriod=1.14,velocity=0,plannedVelocity=0,turnVelocity=0,gaitBlend=0,runBlend=0;
  let locomotion=false,stopPlan=null,clipTime=0,pendingTransform=false,transformStart=null,transformCurls=[.75,.75],queuedAction=null;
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
  function rotate(node,xyz,dt,instant=false,order=node.rotation.order){
    const q=quat(...xyz,order);if(instant)node.quaternion.copy(q);else node.quaternion.rotateTowards(q,Math.min(node.quaternion.angleTo(q)*(1-Math.exp(-8*dt)),3.0*dt));
  }
  function neutralMechanisms(){
    for(const node of nodes){const h=home.get(node);node.position.copy(h.p);node.quaternion.copy(h.q);}
  }
  function captureTransform(){
    transformCurls=arms.map(a=>a.curl??.75);
    transformStart=new Map(nodes.map(n=>[n,{p:n.position.clone(),q:n.quaternion.clone()}]));
  }
  function move(node,position,angles,a,order='XYZ'){
    const base=transformStart.get(node);
    if(position)node.position.lerpVectors(base.p,v3(...position),a);
    if(angles)node.quaternion.slerpQuaternions(base.q,quat(...angles,order),a);
  }
  function poseTransform(t){
    if(!transformStart)captureTransform();
    const squat=span(.04,.34,t),armLift=span(.09,.25,t),armFold=span(.18,.45,t),armTuck=span(.40,.56,t);
    move(j.hips,[0,mix(REST_HEIGHT,.62,squat),-.16*squat],null,1);
    move(j.hips,null,[0,0,0],span(0,.12,t));
    move(j.torso,[0,-.04,-.10],[0,0,0],squat);
    move(j.head,null,[0,0,0],span(.01,.12,t));
    move(m.neckSlide,[0,.35,0],null,span(.04,.23,t));
    for(const [arm,s]of [[j.armL,-1],[j.armR,1]]){
      move(arm.shoulder,[s*.29,.65,-.08],[Math.PI/2,0,0],armLift,'ZXY');
      // Translating inward waits until the folded hand clears the neck.
      arm.shoulder.position.lerpVectors(transformStart.get(arm.shoulder).p,v3(s*.29,.65,-.08),armTuck);
      move(arm.elbow,null,[Math.PI,0,0],armFold);
      move(arm.wrist,null,[0,0,0],span(.05,.26,t));fingers(arm,mix(transformCurls[arm===j.armR?1:0],1,span(0,.15,t)),0,true);
    }
    for(const {g,s}of m.chests){
      const unlocked=Math.sin(Math.PI*span(0,.40,t))*.055;
      move(g,[s*(.288+unlocked),.997,.417],[-.30,0,0],span(.34,.64,t));
      if(t<.34)g.position.x=transformStart.get(g).p.x+s*unlocked;
    }
    for(const {node,position,angles,start,stop}of m.leaves)move(node,position,angles,span(start,stop,t));
    move(m.grille,[0,.124,1.81],null,span(.27,.74,t));
    for(const wing of m.grilleWings)move(wing,[0,0,0],[0,0,0],span(.35,.74,t));
    move(m.lights,[0,.052,1.74],null,span(.31,.76,t));
    move(m.sternum,[0,.47,.06],[Math.PI/2,0,0],span(.05,.26,t));
    move(m.bumper,[0,-.30,1.76],null,span(.30,.76,t));
    for(const end of m.bumperEnds)move(end,null,[0,0,0],span(.56,.82,t));
    move(m.cod,[0,-.04,.05],[-Math.PI/2,0,0],span(.26,.49,t));
    move(m.hitch,[0,.135,-1.37],null,span(.69,.96,t));
    move(m.backWall,[0,.766,-.65],null,span(.29,.59,t));
    for(const [i,skirt]of m.skirts.entries())move(skirt,[i?.35:-.35,-.08,-.03],[0,0,i?-.68:.68],span(.16,.34,t));
    for(const {g,s}of m.stacks)move(g,[s*.64,.74,-.16],null,span(.38,.72,t));
    for(const carrier of m.frontCarriers){
      const base=home.get(carrier).p;
      move(carrier,[base.x,.235,1.08],[Math.PI,0,0],squat);
    }
    for(const {s,carrier,rear,lower,lowerRear}of m.doors){
      const location=span(.46,.76,t),unfold=span(.73,.96,t);
      move(carrier,[s*.59,1.24,-.65],[0,s*Math.PI/2,0],location);
      // Slight outward travel before folding provides panel-edge clearance.
      carrier.position.x+=s*.07*Math.sin(Math.PI*span(.43,.9,t));
      move(rear,[-s*.511,0,0],[0,0,0],unfold);
      move(lower,[0,-.48,0],[0,0,0],unfold);
      move(lowerRear,[0,-.48,0],[0,0,0],unfold);
    }
    for(const {g,s}of m.roofs)move(g,[s*.299,1.24,-.65],[-Math.PI/2,0,0],span(.73,.99,t));
    // Front wheels and the opposite planted foot carry the chassis while one
    // leg at a time swings out and unfolds behind it. No midair body drop.
    for(const [index,leg]of legs.entries()){
      const side=index?1:-1,start=index?.64:.34;
      const extend=span(start+.015,start+.30,t);
      const u=clamp((t-start)/.30,0,1),arc=Math.sin(Math.PI*extend);
      const hipX=mix(side*.34,side*.29,span(start+.04,start+.15,t));
      leg.hip.position.x=hipX;
      const targetLocal=v3(
        mix(side*.34,side*.29,extend)+side*.60*arc,
        mix(.08,.51,extend)+.05*arc,
        mix(0,j.hips.position.z-1.809999,extend)
      );
      const target=toWorld(targetLocal);
      j.hips.updateWorldMatrix(true,false);
      const hipWorld=j.hips.localToWorld(leg.hip.position.clone());
      const axis=target.clone().sub(hipWorld).normalize();
      const rootQ=root.getWorldQuaternion(new THREE.Quaternion());
      // Project a continuous hinge frame, keeping the knee pole off the leg axis.
      const hinge=v3(1,0,0).applyQuaternion(rootQ);
      hinge.addScaledVector(axis,-hinge.dot(axis)).normalize();
      const bend=axis.clone().cross(hinge).normalize();
      bend.applyAxisAngle(axis,-side*2*Math.sin(Math.PI*u)**2);
      const pole=hipWorld.clone().add(bend);
      const orientation=rootQ.clone().multiply(quat(0,side*Math.PI*extend,0));
      solveLeg(j.hips,leg,target,pole,orientation);
    }
    for(const {g,s,radius,guide}of m.rearCarriers){
      const deploy=s>0?span(.92,1,t):span(.64,.72,t);
      const tuck=span(.10,.25,t)*(1-span(s>0?.85:.51,s>0?.94:.60,t));
      g.position.x=mix(s*.27,s*.34,deploy);g.position.z=mix(-.10,.51-radius,deploy);
      g.position.y=home.get(g).p.y+.10*tuck;guide.rotation.x=mix(-Math.PI/2,0,deploy);
    }
    state.phaseLabel=t<.12?'解锁与下蹲':t<.30?'收头 · 折臂 · 前轴部署':t<.60?'左腿转为车架':t<.72?'后轴承重交接':t<.94?'右腿转位 · 车门展开':'车顶闭合与锁定';
    state.mode=t===0?'robot':t===1?'truck':'transforming';
    root.updateMatrixWorld(true);
  }
  function startSwing(f,duty,dt){
    f.stance=false;f.startPhase=f.phase;f.swingStart.copy(f.plant);f.swingPitchStart=f.pitch;
    let remain=0,futurePhase=f.phase,futurePeriod=period;
    while(futurePhase<1&&remain<3){
      const h=Math.min(1/240,(1-futurePhase)*futurePeriod);futurePeriod=damp(futurePeriod,plannedPeriod,12,h);
      futurePhase+=h/futurePeriod;remain+=h;if(h<1e-7)break;
    }
    const acceleration=Math.abs(plannedVelocity)>.01?7.5:8;
    const decay=Math.exp(-acceleration*remain),futureVelocity=plannedVelocity+(velocity-plannedVelocity)*decay;
    const travel=plannedVelocity*remain+(velocity-plannedVelocity)*(1-decay)/acceleration;
    const ahead=futureVelocity*futurePeriod*(state.action==='run'?.36:.64)*.50;
    const forward=FRONT.clone().applyAxisAngle(UP,rootYaw());
    f.landing.copy(plantAt(f.side)).addScaledVector(forward,travel+ahead);
    f.landingYaw=rootYaw();
  }
  function feetPose(dt,duty,moving,freeze){
    const frequency=Math.PI*2*phase;
    for(const f of footData){
      const next=fract(phase+f.offset),wrapped=next<f.previousPhase-.5;
      if(wrapped){f.plant.copy(f.landing);f.yaw=f.landingYaw;f.stance=true;f.serial++;}
      f.phase=next;
      if(!freeze&&f.stance&&next>=duty)startSwing(f,duty,dt);
      let ref=f.plant.clone(),pitch=0,clearance=0;
      if(f.stance){
        const r=clamp(next/duty,0,1);
        const desired=-.10*(1-span(0,.19,r))+.16*span(.73,1,r);pitch=damp(f.pitch,desired,18,dt);
      }else{
        const q=clamp((next-f.startPhase)/(1-f.startPhase),0,1),travel=ease(q);
        ref.lerpVectors(f.swingStart,f.landing,travel);
        if(!moving){
          const forward=FRONT.clone().applyAxisAngle(UP,f.yaw);
          ref.addScaledVector(forward,Math.sin(Math.PI*q)*(.14-.35*runBlend));
        }
        clearance=(.18+.46*runBlend)*Math.pow(Math.sin(Math.PI*q),2)*gaitBlend;
        pitch=(f.swingPitchStart??0)*(1-span(0,.25,q))-.10*span(.70,1,q);
      }
      const frame=footFrame(ref,f.stance?f.yaw:mix(f.yaw,f.landingYaw,ease(clamp((next-f.startPhase)/(1-f.startPhase),0,1))),pitch,clearance);
      f.pitch=pitch;f.target.copy(frame.position);
      const pole=toWorld(v3((f.side==='R'?1:-1)*.34,.8,1.0));
      const solved=solveLeg(j.hips,f.leg,frame.position,pole,frame.quaternion);f.reachError=solved.reachError;
      f.previousPhase=next;
    }
  }
  function upperPose(dt,instant=false){
    const beat=2*Math.PI*phase,w=gaitBlend,r=runBlend;
    const breathe=state.reducedMotion?0:Math.sin(time*1.2);
    let torso=[mix(.035,.15,r)*w,.055*Math.sin(beat)*w,0],pelvis=[0,-.032*Math.sin(beat)*w,0];
    let head=[0,-torso[1]*.5,0];
    let shL=[Math.cos(beat)*mix(.32,.68,r)*w,0,-.11],shR=[-Math.cos(beat)*mix(.32,.68,r)*w,0,.11];
    let elL=[mix(-.18,-.90,r*w)-.08*Math.sin(beat)*w,0,0],elR=[mix(-.18,-.90,r*w)+.08*Math.sin(beat)*w,0,0];
    let openL=mix(.25,.4,w),openR=openL,waveAmount=0;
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
        const wind=span(0,.48,clipTime)*(1-span(.48,.66,clipTime));
        const thrust=span(.45,.64,clipTime)*(1-span(.80,1.43,clipTime));
        const settle=1-span(1.25,1.95,clipTime);
        pelvis=[.015*thrust,.10*wind-.12*thrust,0];
        torso=[.075*thrust,.18*wind-.30*thrust,-.018*thrust];
        shR=[-.40*wind-1.52*thrust,0,.11];elR=[-.18-1.20*wind-.03*thrust,0,0];
        shL=[.25*thrust,0,-.11];elL=[-.18-.42*settle,0,0];head=[0,-torso[1]*.7,0];openR=0;
      }
    }
    rotate(j.hips,pelvis,dt,instant);rotate(j.torso,torso,dt,instant);rotate(j.head,head,dt,instant);
    rotate(j.armL.shoulder,shL,dt,instant,'ZXY');rotate(j.armR.shoulder,shR,dt,instant,'ZXY');
    rotate(j.armL.elbow,elL,dt,instant);rotate(j.armR.elbow,elR,dt,instant);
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
    lastPose={hipY:j.hips.position.y,torso,pelvis};
  }
  function standing(dt,instant=false){
    j.hips.position.set(0,REST_HEIGHT,0);
    upperPose(dt,instant);root.updateMatrixWorld(true);
    for(const f of footData){
      const frame=footFrame(f.plant,f.yaw,0,0);f.target.copy(frame.position);f.stance=true;f.pitch=0;
      f.reachError=solveLeg(j.hips,f.leg,frame.position,toWorld(v3((f.side==='R'?1:-1)*.34,.8,1)),frame.quaternion).reachError;
    }
  }
  function setAction(name){
    if(!['idle','walk','run','wave','punch'].includes(name))return;
    if(pendingTransform||(state.transform>0&&state.transform<1)){queuedAction=name;return;}
    if(state.transform===1){queuedAction=name;state.transformTarget=0;return;}
    state.action=name;clipTime=0;lastAction=name;queuedAction=null;
  }
  function setTransformTarget(value){
    state.transformTarget=value?1:0;
    if(state.transform===0&&value){state.action='idle';clipTime=0;pendingTransform=true;}
    if(!value)pendingTransform=false;
  }
  function reset(options={}){
    vehicle.reset();
    neutralMechanisms();root.position.set(0,0,0);root.rotation.set(0,0,0);
    time=0;phase=0;period=1.14;plannedPeriod=1.14;velocity=0;plannedVelocity=0;turnVelocity=0;gaitBlend=0;runBlend=0;locomotion=false;stopPlan=null;clipTime=0;transformStart=null;pendingTransform=false;
    queuedAction=null;
    state.action=options.action||'idle';state.speed=options.speed??1;state.transform=0;state.transformTarget=0;state.mode='robot';state.elapsed=0;
    lastAction=state.action;rig.wheels.forEach(w=>w.rotation.set(0,0,0));
    arms.forEach(a=>fingers(a,.75,0,true));freshFeet();standing(0,true);
    if(options.transform)seekTransform(options.transform);
  }
  function seekTransform(progress){
    vehicle.reset();
    neutralMechanisms();gaitBlend=0;runBlend=0;velocity=0;turnVelocity=0;locomotion=false;stopPlan=null;clipTime=0;state.action='idle';
    freshFeet();standing(0,true);captureTransform();state.transform=clamp(progress,0,1);state.transformTarget=state.transform;pendingTransform=false;
    poseTransform(state.transform);
  }
  function update(dt,input={}){
    dt=clamp(dt,0,.05);time+=dt;state.elapsed=time;
    if(state.action!==lastAction){clipTime=0;lastAction=state.action;}
    if(state.transform>0||(state.transformTarget===1&&!pendingTransform)){
      velocity=0;turnVelocity=0;gaitBlend=0;locomotion=false;
      if(!transformStart)captureTransform();
      const target=state.transformTarget,delta=target-state.transform;
      state.transform=clamp(state.transform+Math.sign(delta)*Math.min(Math.abs(delta),dt/TRANSFORM_SECONDS),0,1);
      poseTransform(state.transform);
      if(state.transform===1){vehicle.drive(dt,input,state.speed);velocity=vehicle.road.velocity;}
      else vehicle.reset();
      if(state.transform===0){
        transformStart=null;neutralMechanisms();freshFeet();standing(dt,true);
        if(queuedAction){const next=queuedAction;queuedAction=null;setAction(next);}
      }
      state.velocity=velocity;return;
    }
    const handAction=state.action==='wave'||state.action==='punch';
    const drive=!pendingTransform&&!handAction;
    const forward=drive?((input.forward?1:0)-(input.back?1:0)):0;
    const turn=drive?((input.left?1:0)-(input.right?1:0)):0;
    const kind=state.action==='run'?'run':'walk';
    const targetVelocity=forward*(kind==='run'?2.35:1.10)*state.speed*(turn?.78:1);
    plannedVelocity=targetVelocity;
    velocity=damp(velocity,targetVelocity,forward?7.5:8.0,dt);if(Math.abs(velocity)<.002)velocity=0;
    turnVelocity=damp(turnVelocity,turn*1.65*(forward<0?-1:1),10,dt);
    root.rotation.y+=turnVelocity*dt;
    root.position.addScaledVector(FRONT.clone().applyAxisAngle(UP,rootYaw()),velocity*dt);
    root.updateMatrixWorld(true);
    const requested=!pendingTransform&&(state.action==='walk'||state.action==='run'||Math.abs(targetVelocity)>.01||Math.abs(turnVelocity)>.05);
    plannedPeriod=(kind==='run'?.86:1.14)/Math.pow(state.speed,kind==='run'?.8:.85);
    if(requested){
      if(!locomotion){locomotion=true;stopPlan=null;runBlend=kind==='run'?1:0;period=plannedPeriod;}
      if(stopPlan)stopPlan=null;
    }else if(locomotion&&!stopPlan)stopPlan={serials:footData.map(f=>f.serial),frozen:false};
    const runTarget=state.action==='run'&&requested?1:0;
    runBlend=damp(runBlend,runTarget,8,dt);
    const targetPeriod=plannedPeriod;
    period=damp(period,targetPeriod,12,dt);
    if(stopPlan&&!stopPlan.frozen&&Math.abs(velocity)<.035&&footData.every((f,i)=>f.serial>stopPlan.serials[i]&&f.stance))stopPlan.frozen=true;
    const active=locomotion&&!stopPlan?.frozen;
    gaitBlend=damp(gaitBlend,active?1:0,active?6:10,dt);
    if(active)phase+=dt/period;
    if(stopPlan?.frozen&&gaitBlend<.002){gaitBlend=0;locomotion=false;stopPlan=null;}
    if(gaitBlend>.0001||locomotion){
      const cycle=2*Math.PI*phase;
      const walkY=1.855+.025*Math.cos(2*cycle),runY=1.81+.14*Math.cos(2*cycle-4*Math.PI*.43);
      j.hips.position.set(.025*Math.sin(cycle)*gaitBlend,mix(REST_HEIGHT,mix(walkY,runY,runBlend),gaitBlend),0);
      upperPose(dt);root.updateMatrixWorld(true);
      feetPose(dt,mix(.64,.36,runBlend),Math.abs(velocity)>.02,!!stopPlan?.frozen);
    }else{
      standing(dt);
      if(handAction){clipTime+=dt;if((state.action==='wave'&&clipTime>4.65)||(state.action==='punch'&&clipTime>2.15))setAction('idle');}
    }
    if(pendingTransform&&!locomotion&&gaitBlend===0&&Math.abs(velocity)<.005){
      pendingTransform=false;captureTransform();state.transform=Number.EPSILON;
    }
    state.mode='robot';state.inTransition=pendingTransform;state.velocity=velocity;state.phaseLabel='';
    root.updateMatrixWorld(true);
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
  return {update,reset,setAction,setTransformTarget,seekTransform,inspect,road:vehicle.road,duration:TRANSFORM_SECONDS};
}
