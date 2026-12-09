import * as THREE from 'three';
import { makeParts, batchStatic } from './parts.js';
import { makeCoachwork, fitCabDoor, fitWindscreen, fitSleeperRoof, fitRearBulkhead } from './coachwork.js';
import { buildHead, buildChestCore, buildArm, buildLeg, buildBoot } from './robot-body.js';

// One persistent hierarchy. There is no alternate truck mesh, fade or scale
// animation: the named hinges below are both the robot and the tractor.
export function createOptimus(M) {
  const p=makeParts(M);
  const {group,box,armor,loft,cyl,rod,hydraulic,hose,axle,bolt,wheel,mesh}=p;
  const body=new THREE.Group();body.name='continuous-optimus';
  const hips=group(body,'pelvis',[0,1.985,0]);
  const torso=group(hips,'thorax',[0,.16,0]);
  const neckSlide=group(torso,'neck-retraction-rail',[0,1.29,0]);
  const head=group(neckSlide,'head');
  const wheels=[],frontCarriers=[],rearCarriers=[],doors=[],roofs=[],chests=[],stacks=[],wipers=[],steering=[],bumperEnds=[];
  const mirror=(poly,s)=>poly.map(([x,y])=>[s*x,y]);

  loft(hips,[[-.16,.43,.28],[0,.60,.39],[.12,.55,.35]],'gunmetal');
  const bumper=group(hips,'belt-to-front-bumper',[0,.04,.22]);
  box(bumper,[.60,.155,.085],'chrome',undefined,undefined,.015);
  box(bumper,[.19,.068,.012],'dark',[0,-.003,.05],undefined,.003);
  mesh(bumper,new THREE.PlaneGeometry(.18,.063),'plate',[0,-.003,.058]);
  for(const s of [-1,1]){
    const end=group(bumper,`bumper-return.${s}`,[s*.295,0,0],[0,s*1.43,0]);
    box(end,[.426,.155,.085],'chrome',[s*.211,0,0],undefined,.015);
    box(end,[.112,.024,.008],'gunmetal',[s*.24,.01,.044],undefined,.005);
    bolt(end,[s*.10,.02,.05],'z',.009);bumperEnds.push(end);
  }
  const cod=group(hips,'pelvic-locking-plate',[0,-.05,.19]);
  armor(cod,[[-.14,.06],[.14,.06],[.10,-.20],[0,-.25],[-.10,-.20]],.08,'blueShade');
  armor(cod,[[-.05,.04],[.05,.04],[.07,-.01],[0,-.07],[-.07,-.01]],.02,'gold',[0,0,.055]);
  const skirts=[];
  for(const s of [-1,1]){
    const skirt=group(hips,`hip-guard.${s}`,[s*.32,-.09,.01],[0,0,-s*.13]);
    armor(skirt,[[-.10,.10],[.11,.10],[.14,-.15],[.035,-.23],[-.1,-.17]],.24,'blue');
    armor(skirt,[[-.075,.055],[.075,.055],[.085,-.085],[-.065,-.13]],.02,'redShade',[0,0,.14]);
    skirts.push(skirt);
  }
  const hitch=group(hips,'back-shield-to-fifth-wheel',[0,.015,-.23]);
  armor(hitch,[[-.305,.09],[-.22,.22],[-.09,.262],[.09,.262],[.22,.22],[.305,.09],[.287,-.14],[.16,-.25],[.035,-.074],[.023,-.012],[-.023,-.012],[-.035,-.074],[-.16,-.25],[-.287,-.14]],.056,'gunmetal',[0,0,0],[-Math.PI/2,0,0],.01);
  for(const s of [-1,1])box(hitch,[.09,.061,.30],'steel',[s*.172,-.047,0],undefined,.007);

  buildChestCore(p,torso,hips);
  const grille=group(torso,'abdomen-to-radiator',[0,.29,.034]);
  const grilleWings=[];
  for(const s of [-1,1]){
    const wing=group(grille,`radiator-fold.${s}`,[s*.255,0,.112],[.13,s*1.13,-s*.19]);
    const outline=[[0,.31],[.362,.31],[.400,.266],[.386,-.283],[.345,-.322],[0,-.322]];
    armor(wing,mirror(outline,s),.079,'chrome',undefined,undefined,.004);
    box(wing,[.356,.552,.030],'radiator',[s*.178,-.004,.055],undefined,.006);
    for(let i=0;i<12;i++)box(wing,[.007,.523,.016],'brushed',[s*(.008+i*.0303),-.005,.074],undefined,.002);
    for(let i=-3;i<=3;i++)box(wing,[.35,.006,.009],'steel',[s*.176,i*.072,.073],undefined,.001);
    if(s>0)armor(wing,[[-.035,.015],[.034,.015],[.032,-.006],[0,-.025],[-.032,-.006]],.008,'red',[0,.291,.058],undefined,.001);
    grilleWings.push(wing);
  }
  const lights=group(torso,'headlamp-cross-slide',[0,.56,.255]);
  for(const s of [-1,1]){
    box(lights,[.262,.143,.126],'chrome',[s*.554,0,0],undefined,.023);
    box(lights,[.235,.107,.012],'dark',[s*.554,0,.066],undefined,.01);
    for(const x of [-.058,.058]){
      box(lights,[.095,.078,.015],'brushed',[s*.554+x,0,.076],undefined,.012);
      box(lights,[.083,.066,.012],'lamp',[s*.554+x,0,.086],undefined,.009);
      for(let i=-2;i<=2;i++)box(lights,[.003,.056,.002],'chrome',[s*.554+x+i*.013,0,.093],undefined,.001);
    }
    box(lights,[.078,.024,.042],s>0?'signalL':'signalR',[s*.604,.082,.014],undefined,.008);
  }
  const sternum=group(torso,'sternum-lock',[0,.68,.30]);
  armor(sternum,[[-.13,.12],[0,.20],[.13,.12],[.095,-.05],[0,-.11],[-.095,-.05]],.075,'steel');
  armor(sternum,[[-.07,.09],[0,.13],[.07,.09],[.05,-.02],[0,-.06],[-.05,-.02]],.015,'gunmetal',[0,0,.05]);
  armor(sternum,[[0,.07],[.035,.035],[0,-.03],[-.035,.035]],.012,'gold',[0,.02,.065]);
  for(const s of [-1,1]){
    const chest=group(torso,`pectoral-to-windscreen.${s}`,[s*.30,.87,.21],[-.32,s*.33,s*.16]);
    fitWindscreen(p,chest,s);
    const wiper=group(chest,`wiper-pivot.${s}`,[-.206,-.183,.083]);wiper.userData.sweepSign=1;wipers.push(wiper);
    rod(wiper,[0,0,0],[.19,.054,.004],.004,'brushed');rod(wiper,[.085,.021,.010],[.367,.067,.012],.006,'rubber');
    box(chest,[.562,.025,.125],'redShade',[0,.249,.090],[-.16,0,0],.008);
    box(chest,[.55,.011,.014],'chrome',[0,.248,.152],undefined,.003);
    for(const marker of s>0?[-.262,0,.213]:[0,.213]){
      box(chest,[.043,.017,.07],'chrome',[s*marker,.267,.079],undefined,.006);
      box(chest,[.029,.017,.05],'amber',[s*marker,.278,.088],undefined,.006);
    }
    chests.push({g:chest,s});
  }

  // Paired rear shields rotate about their top edge to close the cab roof.
  for(const s of [-1,1]){
    const roof=group(torso,`dorsal-to-roof-hinge.${s}`,[s*.300,1.15,-.70]);
    fitSleeperRoof(p,roof,s);
    const lift=group(torso,`roof-lift.${s}`);
    const length=.82;
    cyl(lift,.032,length,'gunmetal',[0,length/2,0]);
    const sleeve=cyl(lift,.024,length,'brushed');
    const piston=cyl(lift,.016,length,'chrome');
    roofs.push({g:roof,s,lift,sleeve,piston,length});
  }
  const backWall=group(torso,'spine-to-rear-cab-wall',[0,.65,-.27]);
  fitRearBulkhead(p,backWall);
  const pin=new THREE.Vector3();
  function updateRoofLifts(){
    for(const {g,s,lift,sleeve,piston,length} of roofs){
      lift.position.set(s*.505,backWall.position.y-.40,backWall.position.z-.09);
      g.updateMatrix();
      pin.set(s*.205,-.016,-.01).applyMatrix4(g.matrix).sub(lift.position);
      lift.rotation.x=Math.atan2(pin.z,pin.y);
      const extension=pin.length();
      sleeve.position.y=extension/2;
      piston.position.y=extension-length/2;
    }
  }
  updateRoofLifts();
  buildHead(p,head,neckSlide);

  function cabDoor(s){
    const dir=-s;
    const carrier=group(torso,`shoulder-to-cab-side.${s}`,[s*1.12,1.18,.04],[0,0,-s*.12]);
    const rear=group(carrier,'rear-leaf-hinge',[dir*.50,0,-.05],[0,s*Math.PI,0]);
    const lower=group(carrier,'lower-leaf-hinge',[0,-.44,-.10],[Math.PI,0,0]);
    const lowerRear=group(rear,'rear-lower-leaf-hinge',[0,-.44,.10],[Math.PI,0,0]);
    const mechanism={s,carrier,rear,lower,lowerRear};fitCabDoor(p,mechanism);doors.push(mechanism);return carrier;
  }
  function hand(elbow,s){
    const wrist=group(elbow,`wrist.${s}`,[0,-.69,0]);
    cyl(wrist,.066,.065,'steel',[0,.025,0]);
    box(wrist,[.20,.17,.13],'gunmetal',[0,-.055,0]);
    armor(wrist,[[-.098,.02],[.098,.02],[.095,-.11],[-.095,-.11]],.014,'brushed',[0,0,-.077]);
    box(wrist,[.15,.10,.012],'rubber',[0,-.065,.075]);
    const fingers=[];
    for(let f=0;f<4;f++){
      const x=-.075+f*.05,chain=[];let parent=wrist;
      const lengths=[.075,.063,.046];
      for(let k=0;k<3;k++){
        const pivot=group(parent,`finger-${f}-joint-${k}`,[k?0:x,k?-lengths[k-1]:-.14,0]);
        cyl(pivot,.016,.042,'steel',[0,0,0],[0,0,Math.PI/2],undefined,10);
        box(pivot,[.037,lengths[k]-.012,.041],k===0?'brushed':'gunmetal',[0,-lengths[k]/2,0],undefined,.005);
        if(k===2)box(pivot,[.032,.018,.043],'steel',[0,-lengths[k]+.011,0],undefined,.004);
        chain.push(pivot);parent=pivot;
      }
      fingers.push(chain);
    }
    const thumb=group(wrist,'thumb-opposition',[-s*.116,-.025,.015],[0,0,-s*.4]);
    const thumbTip=group(thumb,'thumb-tip',[0,-.075,0]);
    box(thumb,[.048,.075,.045],'brushed',[0,-.037,0],undefined,.005);
    box(thumbTip,[.041,.061,.043],'steel',[0,-.030,0],undefined,.005);
    return {wrist,fingers,thumb,thumbTip};
  }
  function arm(s){
    const side=s===1?'R':'L';
    const shoulder=group(torso,`shoulder.${side}`,[s*.79,1.015,0]);shoulder.rotation.order='ZXY';
    axle(shoulder,[0,0,0],.12,.27);
    const elbow=group(shoulder,`elbow.${side}`,[0,-.59,0]);axle(elbow,[0,0,0],.10,.25);
    const forearm=group(elbow,`forearm.${side}`,[0,-.31,0]);
    buildArm(p,shoulder,forearm,s);
    const h=hand(elbow,s),pauldron=cabDoor(s);
    cyl(elbow,.046,.13,'steel',[0,-.62,0]);
    return {shoulder,elbow,hand:h.wrist,pauldron,...h};
  }
  function leg(s){
    const side=s===1?'R':'L';
    const hip=group(hips,`hip.${side}`,[s*.34,-.11,0]);hip.rotation.order='ZXY';axle(hip,[0,0,0],.11,.26);
    const knee=group(hip,`knee.${side}`,[0,-.85,0]);axle(knee,[0,0,0],.105,.28);
    const shin=group(knee,`shin-to-chassis.${side}`,[0,-.47,0]);
    buildLeg(p,hip,knee,shin,s);
    const legWheels=[];
    for(const [i,y]of [-.33,-.76].entries()){
      const carrier=group(knee,`drive-axle-slide.${side}.${i}`,[s*.27,y,-.10]);
      rod(carrier,[-s*.07,0,-.12],[0,0,0],.028,'gunmetal');
      const w=wheel(carrier,[0,0,0],.215,.145,`drive-wheel.${side}.${i}`);w.userData.radius=.215;
      wheels.push(w);legWheels.push(w);
      const guide=group(knee,`bogie-guide-hinge.${side}.${i}`,[s*.23,y,-.10],[-Math.PI/2,0,0]);
      rod(guide,[0,0,0],[0,0,.40],.014,'steel');
      rearCarriers.push({g:carrier,s,radius:.215,guide});
    }
    const foot=group(knee,`ankle.${side}`,[0,-.96,0]);
    const sole=box(foot,[.35,.065,.60],'rubber',[0,-.0475,.10],undefined,.009,`sole.${side}`);
    buildBoot(p,foot,s);
    box(foot,[.11,.025,.018],'tail',[0,.03,.381]);
    return {hip,knee,foot,sole,wheels:legWheels,side,L1:.85,L2:.96};
  }
  const armL=arm(-1),armR=arm(1),legL=leg(-1),legR=leg(1);
  for(const s of [-1,1]){
    const carrier=group(torso,`front-axle-swing.${s}`,[s*.60,.035,-.10]);
    axle(carrier,[-s*.04,0,0],.045,.09);
    rod(carrier,[-s*.04,0,0],[-s*.095,.58,-.19],.032,'gunmetal');
    rod(carrier,[-s*.095,.58,-.19],[0,.58,-.19],.041,'steel');
    const knuckle=group(carrier,`steering-knuckle.${s}`,[0,.58,-.19]);knuckle.userData.side=s;knuckle.userData.steeringSign=-1;steering.push(knuckle);
    const w=wheel(knuckle,[0,0,0],.235,.17,`front-wheel.${s}`);w.userData.radius=.235;wheels.push(w);
    frontCarriers.push(carrier);
    const stack=group(torso,`exhaust-slide.${s}`,[s*.93,1.05,-.18]);
    cyl(stack,.041,.67,'brushed',[0,.32,0]);cyl(stack,.048,.07,'chrome',[0,.675,0]);
    cyl(stack,.032,.005,'dark',[0,.713,0]);
    for(let i=0;i<5;i++)cyl(stack,.044,.009,'gunmetal',[0,.10+i*.07,0]);
    stacks.push({g:stack,s});
  }
  const joints={hips,torso,head,armL,armR,legL,legR};
  const leaves=makeCoachwork(p,torso);
  const mechanisms={neckSlide,chests,doors,roofs,updateRoofLifts,stacks,frontCarriers,rearCarriers,bumper,bumperEnds,cod,skirts,hitch,grille,grilleWings,lights,sternum,backWall,leaves,steering,wipers};
  let components=0;body.traverse(o=>{if(o.isMesh)components+=o.isInstancedMesh?o.count:1;});
  batchStatic(body);
  const partMap=[];
  body.traverse(o=>{
    if(!o.isMesh)return;
    const ancestry=[];let parent=o.parent;
    while(parent&&parent!==body){if(parent.name)ancestry.unshift(parent.name);parent=parent.parent;}
    o.name=`${ancestry.join('/')}/${o.name||o.material.name||'part'}-${String(partMap.length).padStart(3,'0')}`;
    partMap.push(o);
  });
  return {group:body,joints,mechanisms,wheels,partMap,components,legLength:1.81};
}
