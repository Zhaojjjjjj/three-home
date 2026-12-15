import * as THREE from 'three';
import {getScenario} from './scenarios.js';
import {makeParts,batchStatic} from './parts.js';
import {canvasTexture,disableFog} from './surfaces.js';
import {cargoConstruction} from './vehicle-specs.js';
const {front,rear,floor,roof,axle,wheelRadius:radius}=cargoConstruction;
const forward=new THREE.Vector3(0,0,1),up=new THREE.Vector3(0,1,0);
const wrap=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));

function vanSkin(materials,side,skin,logo,onTextureReady){
  const map=canvasTexture(2048,512,(ctx,width,height)=>{
    const wash=ctx.createLinearGradient(0,0,0,height);
    wash.addColorStop(0,'#c4c6c3');wash.addColorStop(.42,'#d8d8d1');wash.addColorStop(1,'#979d9b');
    ctx.fillStyle=wash;ctx.fillRect(0,0,width,height);
    for(let panel=1;panel<15;panel++){
      const station=panel*width/15;
      ctx.fillStyle='rgba(52,65,71,.24)';ctx.fillRect(station,0,2,height);
      ctx.fillStyle='rgba(248,244,229,.46)';ctx.fillRect(station+2,0,2,height);
      for(let rivet=13;rivet<height;rivet+=23){ctx.fillStyle='#777f7d';ctx.fillRect(station+5,rivet,2,3);}
    }
    ctx.save();if(side>0){ctx.translate(width,0);ctx.scale(-1,1);}
    ctx.fillStyle=skin.stripe;ctx.beginPath();ctx.moveTo(0,327);ctx.lineTo(589,327);ctx.lineTo(718,209);ctx.lineTo(width,209);ctx.lineTo(width,250);ctx.lineTo(751,250);ctx.lineTo(616,366);ctx.lineTo(0,366);ctx.fill();
    ctx.strokeStyle='#922f27';ctx.lineWidth=8;ctx.beginPath();ctx.moveTo(0,375);ctx.lineTo(620,375);ctx.lineTo(757,262);ctx.lineTo(width,262);ctx.stroke();ctx.restore();
    const offset=side>0?190:925;
    ctx.fillStyle='#233747';ctx.font='bold italic 68px Georgia';ctx.fillText(skin.brand,offset,159);
    ctx.fillStyle='#364854';ctx.font='bold 21px sans-serif';ctx.fillText(skin.company,offset+195,155);
    ctx.font='18px monospace';ctx.fillText('DRY VAN   /   07',side>0?width-266:64,452);
  },true);
  if(logo)logo.addEventListener('load',()=>{
    const size=72, scale=size/Math.max(logo.naturalWidth,logo.naturalHeight);
    map.image.getContext('2d').drawImage(logo,side>0?103:838,99,logo.naturalWidth*scale,logo.naturalHeight*scale);
    map.needsUpdate=true;
    onTextureReady();
  },{once:true});
  return new THREE.MeshStandardMaterial({map,color:'#d3d3cc',metalness:.50,roughness:.44,roughnessMap:materials.brushed.roughnessMap});
}

function buildVan(materials,model,skin,onTextureReady){
  const logo=skin.logo ? new Image() : null;
  const parts=makeParts(materials),{box,cyl,rod,mesh,group:makeGroup,wheel}=parts;
  const van=model.group;van.name='detachable-dry-van';
  const wheels=model.wheels,stands=model.stands,doors=model.doors,rearLamps=model.rearLamps;
  const middle=(front+rear)/2,length=front-rear,height=roof-floor;
  for(const name of ['tail','signalL','signalR','amber']){rearLamps[name]=materials[name].clone();rearLamps[name].emissiveIntensity=.015;}
  const shell=new THREE.MeshStandardMaterial({color:'#98a1a2',metalness:.66,roughness:.47});
  const liner=new THREE.MeshStandardMaterial({color:'#a5a08b',metalness:.12,roughness:.75});
  box(van,[1.34,.06,length],'gunmetal',[0,floor,middle],undefined,.008);
  const plank=new THREE.MeshStandardMaterial({color:'#78664f',roughness:.83});
  for(let board=0;board<10;board++)box(van,[.130,.014,length-.04],plank,[(board-4.5)*.133,floor+.036,middle],undefined,.002);
  box(van,[1.34,height,.045],shell,[0,floor+height/2,front-.018],undefined,.012);
  for(let rib=0;rib<9;rib++)box(van,[1.30,.019,.028],'brushed',[0,roof-.032,front-.17-rib*.62],undefined,.002);
  box(van,[1.40,.038,length+.015],'brushed',[0,roof,middle],undefined,.013);
  cyl(van,.033,.077,'steel',[0,floor-.045,0]);
  for(const side of [-1,1]){
    box(van,[.025,height-.03,length-.015],liner,[side*.654,floor+height/2,middle],undefined,.003);
    for(const level of [floor+.21,floor+.74])box(van,[.014,.043,length-.07],'brushed',[side*.636,level,middle],undefined,.004);
    const panel=mesh(van,new THREE.PlaneGeometry(length-.03,height-.048),vanSkin(materials,side,skin,logo,onTextureReady),[side*.672,(floor+roof)/2,middle],[0,side*Math.PI/2,0]);panel.castShadow=false;
    for(const level of [floor+.02,roof-.026])box(van,[.041,.043,length],'chrome',[side*.676,level,middle],undefined,.007);
    for(const station of [front-.012,rear+.012])box(van,[.05,height,.055],'brushed',[side*.665,(floor+roof)/2,station],undefined,.01);
    for(let index=0;index<29;index++)box(van,[.009,.024,.127],index%2?'steel':'redEdge',[side*.699,floor+.019,front-.11-index*.185],undefined,.002);
    for(const station of [front-.1,-2.15,rear+.11])box(van,[.014,.032,.051],station<-5?rearLamps.tail:rearLamps.amber,[side*.692,roof-.028,station],undefined,.007);
    box(van,[.068,.115,length-.83],'gunmetal',[side*.386,floor-.096,middle-.33],undefined,.007);
    box(van,[.062,.064,1.76],'brushed',[side*.564,.387,-2.32],undefined,.005);
    for(const station of [-1.56,-2.38,-3.03])rod(van,[side*.386,.708,station+.095],[side*.564,.398,station],.018,'steel');
    box(van,[.103,.29,.117],'gunmetal',[side*.424,.625,-1.14],undefined,.008);
    const leg=makeGroup(van,`landing-jack.${side}`,[side*.424,0,-1.14]);
    box(leg,[.062,.516,.071],'brushed',[0,.278,0],undefined,.004);
    box(leg,[.19,.04,.15],'gunmetal',[0,.020,0],undefined,.005);stands.push(leg);
    box(van,[.325,.25,.026],'rubber',[side*.524,.204,-4.75],undefined,.004);
    box(van,[.325,.023,.032],'steel',[side*.524,.333,-4.75],undefined,.004);
    box(van,[.109,.147,1.43],'gunmetal',[side*.42,.572,axle],undefined,.012);
    for(const station of [axle-.61,axle+.61])box(van,[.108,.169,.114],'steel',[side*.42,.664,station],undefined,.005);
    for(const station of [axle-.24,axle+.24]){
      const rolling=wheel(van,[side*.568,radius,station],radius,.151,`van-wheel.${side}.${station}`);
      wheels.push(rolling);cyl(van,.084,.197,'rubber',[side*.391,.404,station],undefined,undefined,20);
      box(van,[.066,.077,.40],'brushed',[side*.397,.294,station],undefined,.010);
      rod(van,[side*.427,.249,station-.058],[side*.427,.523,station+.138],.024,'gunmetal');
      cyl(van,radius*.97,.124,'rubber',[side*.425,radius,station],[0,0,Math.PI/2],undefined,32);
    }
    const door=makeGroup(van,`rear-door.${side}`,[side*.659,0,rear-.018]);doors.push(door);
    box(door,[.650,height-.065,.041],shell,[-side*.329,(floor+roof)/2,0],undefined,.007);
    box(door,[.014,height-.074,.018],'rubber',[-side*.650,(floor+roof)/2,-.017],undefined,.002);
    for(const offset of [.17,.49]){
      const offsetX=side*(offset-.659);
      rod(door,[offsetX,floor+.094,-.040],[offsetX,roof-.085,-.040],.009,'steel');
      for(const level of [floor+.105,floor+.61,roof-.102])box(door,[.035,.048,.024],'chrome',[offsetX,level,-.041],undefined,.003);
      box(door,[.131,.016,.020],'gunmetal',[offsetX-side*.04,floor+.33,-.066],undefined,.004);
    }
    for(const level of [floor+.15,floor+.65,roof-.16])box(door,[.096,.033,.033],'brushed',[-side*.032,level,-.031],undefined,.004);
    box(van,[.053,.37,.058],'steel',[side*.494,.526,rear+.02],undefined,.004);
    for(const [index,mat] of ['tail','tail',side>0?'signalL':'signalR'].entries()){
      cyl(van,.034,.013,rearLamps[mat],[side*(.568-index*.093),floor-.053,rear-.046],[Math.PI/2,0,0],undefined,20);
    }
  }
  for(const station of [-.31,-1.08,-2.0,-2.93,-3.54,-4.76])box(van,[1.24,.052,.054],'steel',[0,floor-.038,station],undefined,.004);
  for(const station of [axle-.24,axle+.24])rod(van,[-.55,radius,station],[.55,radius,station],.043,'gunmetal');
  box(van,[1.35,.075,.074],'gunmetal',[0,floor-.052,rear+.001],undefined,.006);
  box(van,[1.31,.055,.074],'brushed',[0,.337,rear-.002],undefined,.007);
  box(van,[.171,.062,.01],'plate',[-.012,floor-.049,rear-.044],undefined,.003);
  if(logo)logo.src=skin.logo;
  batchStatic(van);return {group:van,wheels,stands,doors,rearLamps};
}

export function createFreight(scene,materials,actor,hitch,isParked=()=>true,skin=getScenario().skin,onTextureReady=()=>{}){
  const freight={
    group:new THREE.Group(),wheels:[],stands:[],doors:[],rearLamps:{},
    attached:false,introduced:false,open:false,doorAngle:0,lowering:false,articulationClamped:false
  };
  const pin=new THREE.Vector3(),last=new THREE.Vector3(),travel=new THREE.Vector3(),heading=new THREE.Vector3();
  const localBounds=new THREE.Box3(),worldBounds=new THREE.Box3(),inverseGroup=new THREE.Matrix4(),relative=new THREE.Matrix4(),meshBounds=new THREE.Box3();
  let built=false,localBoundsDirty=true,snap=null;
  freight.group.name='detachable-dry-van';freight.group.visible=false;scene.add(freight.group);

  function invalidateBounds(){localBoundsDirty=true;}
  function ensureBuilt(){
    if(built)return;
    buildVan(materials,freight,skin,onTextureReady);
    disableFog(freight.group);
    built=true;freight.group.visible=false;invalidateBounds();
  }
  function align(){hitch.getWorldPosition(pin);pin.y=0;}
  function couplingStatus(){
    if(!freight.introduced)return {introduced:false,distance:0,signedAngle:0,yawError:0,lateral:0,longitudinal:0,aligned:true,articulation:0,articulationClamped:false,snapping:false};
    align();
    const dx=pin.x-freight.group.position.x,dy=pin.y-freight.group.position.y,dz=pin.z-freight.group.position.z;
    const yawError=wrap(actor.rotation.y-freight.group.rotation.y),cos=Math.cos(actor.rotation.y),sin=Math.sin(actor.rotation.y);
    const distance=Math.hypot(dx,dy,dz),lateral=dx*cos-dz*sin,longitudinal=dx*sin+dz*cos;
    return {introduced:true,distance,signedAngle:yawError,yawError,lateral,longitudinal,aligned:distance<.16&&Math.abs(yawError)<.31,
      articulation:wrap(freight.group.rotation.y-actor.rotation.y),articulationClamped:freight.articulationClamped,snapping:Boolean(snap)};
  }
  function canCouple(){return !freight.introduced||couplingStatus().aligned;}
  function toggle(){
    if(!isParked())return false;
    if(freight.lowering||freight.doorsBusy)return false;
    if(freight.attached){snap=null;freight.lowering=true;return true;}
    if(!canCouple())return false;
    ensureBuilt();align();
    if(!freight.introduced){freight.group.rotation.y=actor.rotation.y;freight.group.position.copy(pin);}
    else snap={t:0,from:freight.group.position.clone(),fromYaw:freight.group.rotation.y};
    freight.introduced=true;freight.attached=true;freight.group.visible=true;last.copy(pin);return true;
  }
  function placeParked(position,yaw){
    if(!position||!Number.isFinite(position.x)||position.y!==0||!Number.isFinite(position.z)||!Number.isFinite(yaw))
      throw new TypeError('placeParked requires a finite ground kingpin position {x,y:0,z} and yaw');
    if(freight.attached||freight.lowering)return false;
    ensureBuilt();reset();
    freight.group.position.set(position.x,0,position.z);freight.group.rotation.set(0,yaw,0);
    freight.introduced=true;freight.group.visible=true;last.copy(freight.group.position);return true;
  }
  function update(dt){
    if(!built||!freight.introduced)return;
    let changed=false;
    const doorGoal=freight.open?2.65:0,oldDoorAngle=freight.doorAngle;
    let nextDoorAngle=THREE.MathUtils.damp(oldDoorAngle,doorGoal,4,dt);
    if(Math.abs(nextDoorAngle-doorGoal)<.0015)nextDoorAngle=doorGoal;
    freight.doorAngle=nextDoorAngle;
    freight.doors[0].rotation.y=freight.doorAngle;freight.doors[1].rotation.y=-freight.doorAngle;
    if(oldDoorAngle!==freight.doorAngle)changed=true;
    const standGoal=freight.attached&&!freight.lowering?.263:0;
    for(const jack of freight.stands){
      const oldY=jack.position.y;
      let nextY=THREE.MathUtils.damp(oldY,standGoal,8,dt);
      if(Math.abs(nextY-standGoal)<.0015)nextY=standGoal;
      jack.position.y=nextY;if(oldY!==nextY)changed=true;
    }
    if(freight.lowering&&freight.stands.every(jack=>jack.position.y<.003)){
      freight.lowering=false;freight.attached=false;
    }
    for(const name of Object.keys(freight.rearLamps))freight.rearLamps[name].emissiveIntensity=freight.attached?materials[name].emissiveIntensity:.015;
    if(changed)invalidateBounds();
    if(!freight.attached)return;
    align();
    if(snap){
      // Adsorption: ease the parked trailer onto the kingpin instead of
      // teleporting up to the 0.16 m / 0.31 rad coupling tolerance.
      snap.t+=dt/.38;
      const k=1-Math.pow(1-Math.min(snap.t,1),3);
      travel.copy(freight.group.position);
      freight.group.position.lerpVectors(snap.from,pin,k);
      freight.group.rotation.y=snap.fromYaw+wrap(actor.rotation.y-snap.fromYaw)*k;
      heading.copy(forward).applyAxisAngle(up,freight.group.rotation.y);
      const rolled=freight.group.position.clone().sub(travel).dot(heading);
      for(const wheel of freight.wheels)wheel.rotation.x+=rolled/radius;
      last.copy(pin);invalidateBounds();
      if(snap.t>=1)snap=null;
      return;
    }
    travel.subVectors(pin,last);last.copy(pin);
    const yaw=freight.group.rotation.y;
    const lateral=travel.x*Math.cos(yaw)-travel.z*Math.sin(yaw);
    const yawGoal=yaw+lateral/Math.abs(axle);
    const articulation=wrap(yawGoal-actor.rotation.y);
    freight.articulationClamped=Math.abs(articulation)>.75;
    freight.group.rotation.y=actor.rotation.y+THREE.MathUtils.clamp(articulation,-.75,.75);
    freight.group.position.copy(pin);
    heading.copy(forward).applyAxisAngle(up,(yaw+freight.group.rotation.y)/2);
    const distance=travel.dot(heading);
    for(const wheel of freight.wheels)wheel.rotation.x+=distance/radius;
  }
  function computeLocalBounds(){
    freight.group.updateMatrixWorld(true);localBounds.makeEmpty();inverseGroup.copy(freight.group.matrixWorld).invert();
    freight.group.traverse(object=>{
      if(!object.isMesh)return;
      let bounds;
      if(object.isInstancedMesh){if(!object.boundingBox)object.computeBoundingBox();bounds=object.boundingBox;}
      else {if(!object.geometry.boundingBox)object.geometry.computeBoundingBox();bounds=object.geometry.boundingBox;}
      if(!bounds||bounds.isEmpty())return;
      relative.multiplyMatrices(inverseGroup,object.matrixWorld);
      meshBounds.copy(bounds).applyMatrix4(relative);localBounds.union(meshBounds);
    });
    localBoundsDirty=false;
  }
  function bounds(){
    if(!built){worldBounds.makeEmpty();return worldBounds;}
    if(localBoundsDirty)computeLocalBounds();
    freight.group.updateWorldMatrix(true,false);worldBounds.copy(localBounds).applyMatrix4(freight.group.matrixWorld);return worldBounds;
  }
  function reset(){
    freight.group.visible=false;freight.introduced=false;freight.attached=false;freight.lowering=false;freight.open=false;freight.doorAngle=0;snap=null;freight.articulationClamped=false;
    freight.doors.forEach(door=>door.rotation.y=0);freight.stands.forEach(jack=>jack.position.y=0);freight.wheels.forEach(wheel=>wheel.rotation.x=0);
    if(built){for(const name of Object.keys(freight.rearLamps))freight.rearLamps[name].emissiveIntensity=.015;invalidateBounds();}
  }
  Object.defineProperties(freight,{
    doorsBusy:{enumerable:true,get:()=>freight.open||freight.doorAngle>.014},
    driveLocked:{enumerable:true,get:()=>freight.attached&&(freight.doorsBusy||freight.lowering||Boolean(snap))},
    snapping:{enumerable:true,get:()=>Boolean(snap)},
    active:{enumerable:true,get:()=>built&&freight.introduced&&(Boolean(snap)||
      Math.abs(freight.doorAngle-(freight.open?2.65:0))>.003||freight.lowering||
      freight.stands.some(jack=>Math.abs(jack.position.y-(freight.attached&&!freight.lowering?.263:0))>.003))}
  });
  return Object.assign(freight,{toggle,placeParked,update,reset,canCouple,couplingStatus,bounds,
    center:()=>freight.group.localToWorld(new THREE.Vector3(0,1.09,(front+rear)/2))});
}
