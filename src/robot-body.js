import * as THREE from 'three';

// A pressed shell has a crown and two returned edges. Stations describe the
// left/right XY contour and the depth at both seams and at the stamped ridge.
function casting(parts, joint, side, stations, material, depth=.015, ridge=.52) {
  const points=[], tex=[], faces=[], count=16;
  for (const [row,[height,left,right,zLeft,zTop,zRight,slope=0,peak=0]] of stations.entries()) {
    const fractions=[0,ridge*.16,ridge*.50,ridge,.5+ridge*.5,1-(1-ridge)*.16,1];
    const top=fractions.map(u=>{
      const k=u<ridge?u/ridge:(1-u)/(1-ridge),edge=u<ridge?zLeft:zRight;
      return [left+(right-left)*u,edge+(zTop-edge)*(.66*k+.34*Math.sin(k*Math.PI*.5)),u,height+(u-.5)*slope+peak*k];
    });
    const ring=[...top,[right,zRight-depth*.35,1,top[6][3]],...top.slice().reverse().map(([x,z,u,y])=>[x,z-depth,u,y]),[left,zLeft-depth*.35,0,top[0][3]]];
    for(const [x,z,u,y] of ring){points.push(side*x,y,z);tex.push(u,row/(stations.length-1));}
  }
  function triangle(a,b,c){if(side<0)faces.push(a,c,b);else faces.push(a,b,c);}
  for(let row=0;row<stations.length-1;row++)for(let k=0;k<count;k++){
    const a=count*row+k,b=count*row+(k+1)%count;
    triangle(a,b,a+count);triangle(b,b+count,a+count);
  }
  for(const row of [0,stations.length-1]){
    const offset=row*count, cap=points.length/3;
    const rim=[...Array(7).keys(), ...Array.from({length:7},(_,index)=>14-index)];
    for(const index of rim){const start=(offset+index)*3;points.push(...points.slice(start,start+3));tex.push(tex[(offset+index)*2],Number(row!==0));}
    for(let column=0;column<6;column++){
      const front=cap+column,back=front+7;
      if(row===0){triangle(front,back,front+1);triangle(back,back+1,front+1);}
      else{triangle(front,front+1,back);triangle(back,front+1,back+1);}
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(tex,2));geometry.setIndex(faces);
  geometry.computeVertexNormals();return parts.mesh(joint,geometry,material);
}

export function buildHead(parts,head,neck){
  const {loft,cyl,rod,hose,armor}=parts;
  const sagittal=(joint,side,stations,material,depth,ridge)=>casting(parts,joint,side,stations,material,depth,ridge);
  const earAxis=[0,0,Math.PI/2];
  cyl(neck,.086,.19,'gunmetal',[0,-.09,-.03]);
  for(let i=0;i<5;i++)cyl(neck,.098-Math.abs(2-i)*.003,.014,'brushed',[0,-.172+i*.038,-.03]);
  loft(head,[[-.014,.17,.17,0,.01],[.056,.236,.234],[.185,.314,.287,0,-.005],
    [.295,.333,.29,0,-.017],[.352,.30,.26,0,-.037],[.398,.229,.214,0,-.051],[.432,.095,.12,0,-.052]],'gunmetal');
  for(const side of [-1,1]){
    const form=(rows,mat,depth,ridge)=>sagittal(head,side,rows,mat,depth,ridge);
    const panel=(outline,depth,material,pos,rot,bevel=.002)=>armor(head,outline.map(([x,y])=>[side*x,y]),depth,material,pos,rot,bevel);
    hydraulicNeck(side);
    form([[.278,.028,.155,.145,.166,.09],[.321,.034,.174,.148,.171,.065],
      [.375,.043,.15,.092,.128,.037],[.414,.04,.105,.024,.056,-.003],[.436,.031,.058,-.024,-.007,-.034]],'blue',.053,.60);
    form([[.280,.033,.148,.159,.183,.131],[.292,.029,.171,.167,.20,.126],
      [.313,.050,.157,.17,.196,.104],[.333,.081,.129,.146,.17,.123]],'blue',.012,.63);
    form([[.017,.107,.133,.113,.16,.079],[.089,.116,.168,.147,.183,.086],
      [.194,.13,.182,.153,.187,.084],[.245,.14,.186,.142,.163,.06],[.273,.14,.163,.133,.154,.07]],'blue',.028,.54);
    form([[.02,.086,.103,.16,.177,.148],[.084,.093,.14,.16,.195,.15],
      [.149,.111,.152,.176,.19,.159],[.204,.084,.145,.186,.212,.165],[.217,.11,.136,.183,.20,.174]],'brushed',.011,.48);
    panel([[.024,.273],[.088,.282],[.137,.273],[.131,.246],[.101,.232],[.046,.223],[.019,.239]],.018,'dark',[0,0,.164]);
    panel([[.028,.250],[.084,.263],[.136,.271],[.113,.247],[.059,.234],[.032,.238]],.009,'brushed',[0,0,.177]);
    panel([[.032,.250],[.094,.261],[.131,.265],[.111,.247],[.059,.237],[.035,.239]],.006,'glassBlack',[0,0,.185],undefined,.001);
    panel([[.040,.247],[.086,.257],[.122,.261],[.106,.252],[.063,.242]],.003,'eye',[0,0,.190],undefined,.0007);
    form([[-.022,.052,.077,.171,.203,.153],[.048,.071,.119,.19,.212,.159],
      [.120,.09,.131,.200,.222,.175],[.177,.092,.133,.187,.214,.17]],'steel',.021,.53);
    for(let index=0;index<3;index++){
      hose(head,[[side*(.137+index*.006),.185,-.002],[side*(.165+index*.004),.1,-.012],
        [side*(.145+index*.003),.033,-.057],[side*.10,-.026,-.065]],.006,index===1?'copper':'gunmetal');
    }
    for(const [r,length,x,mat] of [[.074,.046,.157,'dark'],[.067,.039,.175,'brushed'],[.052,.023,.201,'blueShade'],[.035,.015,.213,'steel'],[.020,.017,.218,'gunmetal']])
      cyl(head,r,length,mat,[side*x,.217,-.046],earAxis,undefined,28);
    form([[.15,.154,.174,.030,.040,-.063],[.224,.156,.204,.013,.052,-.069],
      [.312,.163,.209,-.017,.009,-.098],[.416,.172,.206,-.045,-.024,-.117],
      [.535,.197,.207,-.088,-.072,-.115]],'blue',.017,.42);
    form([[.269,.183,.195,.006,.015,-.022],[.338,.180,.199,-.016,-.008,-.061],
      [.464,.197,.201,-.061,-.058,-.075]],'brushed',.004,.43);
    for(let i=0;i<3;i++)rod(head,[side*(.118+i*.008),.218,.181-i*.004],[side*(.136+i*.006),.228,.15-i*.004],.002,'brushed',.002,7);
    for(let i=0;i<4;i++){
      const y=.11+i*.038;
      rod(head,[side*.148,y,-.102],[side*.083,y+.011,-.151],.006,'brushed',.005,8);
    }
  }
  const shield=[[-.015,-.048,.048,.167,.214,.167,0,-.023],[.0,-.075,.075,.168,.231,.168,0,-.018],
    [.063,-.105,.105,.168,.245,.168,0,-.018],[.134,-.119,.119,.179,.26,.179,0,-.010],
    [.182,-.113,.113,.192,.255,.192,0,.022],[.187,-.095,.095,.198,.251,.198,0,.025]];
  sagittal(head,1,shield,'steel',.017,.50);
  for(const side of [-1,1]){
    for(let slot=0;slot<3;slot++){
      const y=.050+slot*.026;
      sagittal(head,side,[[y,.040,.099,.229+slot*.003,.232+slot*.004,.183+slot*.003,.027],
        [y+.006,.038,.102,.233+slot*.003,.235+slot*.004,.186+slot*.003,.027]],'gunmetal',.003,.08);
    }
    casting(parts,neck,side,[[-.17,.04,.106,.065,.11,.039],[-.107,.065,.135,.096,.145,.052],
      [-.061,.074,.141,.093,.135,.047],[-.022,.076,.116,.080,.113,.043]],'gunmetal',.035,.48);
    for(let ring=0;ring<3;ring++){
      const y=-.144+ring*.038;
      sagittal(neck,side,[[y,.009,.090,.10,.125,.116,.027],[y+.016,.012,.092,.104,.129,.122,.027]],'brushed',.011,.65);
    }
    parts.bolt(head,[side*.148,.143,.173],'z',.007);
    sagittal(head,side,[[.018,.063,.080,.186,.198,.176,.027],[.063,.080,.118,.199,.219,.172,.017],
      [.152,.106,.142,.190,.218,.158,-.014],[.180,.094,.131,.199,.213,.166,-.023]],'brushed',.010,.43);
    sagittal(head,side,[[.283,.057,.14,.17,.187,.143,.021],[.293,.057,.148,.174,.194,.139,.017]],'blueShade',.007,.42);
  }
  sagittal(head,1,[[.228,-.011,.011,.192,.21,.192],[.282,-.023,.023,.170,.211,.17],
    [.344,-.037,.037,.154,.188,.154],[.406,-.031,.031,.081,.114,.081],
    [.442,-.018,.018,-.032,.001,-.032]],'blue',.021);
  function hydraulicNeck(side){
    parts.hydraulic(neck,[side*.106,-.17,.036],[side*.078,.027,.068],.025);
    hose(neck,[[side*.094,-.165,-.08],[side*.127,-.084,-.054],[side*.114,-.019,-.023]],.015);
  }
}

export function buildChestCore(parts,torso,hips){
  const {loft,hydraulic,hose,rod,cyl}=parts;
  loft(torso,[[.0,.34,.29],[.35,.43,.34],[.57,.67,.41],[.84,.93,.43],[1.02,1.14,.39],[1.125,.74,.3]],'dark');
  const longitudinal=[Math.PI/2,0,0];
  parts.armor(torso,[[-.124,.46],[-.16,.36],[-.131,.16],[-.052,.075],[.068,.092],[.151,.257],[.12,.431],[.015,.501]],.042,'gunmetal',[0,0,.20]);
  const pulleys=[[-.081,.363,.064],[.056,.428,.048],[.046,.217,.086],[-.09,.159,.039]];
  for(const [index,[offset,height,radius]] of pulleys.entries()){
    cyl(torso,radius,.042,'dark',[offset,height,.231],longitudinal,undefined,28);
    cyl(torso,radius*.78,.009,'brushed',[offset,height,.255],longitudinal,undefined,28);
    cyl(torso,radius*.44,.012,'gunmetal',[offset,height,.260],longitudinal,undefined,18);
    parts.bolt(torso,[offset,height,.272],'z',radius*.23);
    const [nextX,nextY,nextRadius]=pulleys[(index+1)%pulleys.length];
    const tangent=Math.atan2(nextY-height,nextX-offset)+Math.PI/2;
    const normalX=Math.cos(tangent),normalY=Math.sin(tangent);
    rod(torso,[offset+radius*normalX,height+radius*normalY,.239],[nextX+nextRadius*normalX,nextY+nextRadius*normalY,.239],.008,'rubber');
  }
  for(const side of [-1,1]){
    hydraulic(torso,[side*.20,.035,.115],[side*.465,.59,.151],.052);
    hydraulic(torso,[side*.18,.062,-.121],[side*.391,.57,-.119],.039);
    hydraulic(torso,[side*.23,.655,-.06],[side*.708,1.01,-.015],.062);
    const chestRows=[[.34,.184,.24,.13,.204,.10],[.48,.214,.409,.14,.218,.078],
      [.545,.264,.464,.141,.199,.06],[.59,.376,.463,.128,.149,.058]];
    for(let i=0;i<3;i++)casting(parts,torso,side,chestRows.map(([y,l,r,a,b,c])=>[y+i*.10,l+i*.039,r+i*.052,a+.005*i,b+.014*i,c]),i===2?'redShade':'brushed',.027,.50);
    casting(parts,torso,side,[[.985,.125,.283,.149,.197,.08],[1.05,.125,.593,.098,.207,.04],
      [1.137,.127,.533,.033,.146,-.047],[1.187,.143,.315,.013,.124,-.064],[1.208,.142,.211,.019,.068,-.067]],'brushed',.05,.34);
    casting(parts,torso,side,[[1.051,.339,.553,.075,.165,.033],[1.087,.263,.588,.091,.187,.014],
      [1.143,.294,.523,.049,.143,-.039],[1.177,.31,.41,.039,.096,-.012]],'red',.02,.52);
    for(let row=0;row<4;row++){
      const w=.137+row*.028;
      hose(torso,[[side*.059,.182+row*.09,.175],[side*w,.221+row*.096,.223],
        [side*(w+.096),.27+row*.098,.142],[side*(w+.153),.303+row*.10,.036]],.016,row%2?'brushed':'steel');
    }
    hose(torso,[[side*.341,.031,-.011],[side*.406,.234,-.015],[side*.535,.518,.034],[side*.579,.811,-.056]],.024);
    cyl(hips,.109,.045,'brushed',[side*.247,.044,.146],longitudinal,undefined,28);
    cyl(hips,.067,.061,'dark',[side*.247,.044,.159],longitudinal,undefined,20);
    rod(torso,[side*.114,.608,.138],[side*.402,.906,.136],.045,'steel',.03);
  }
}

export function buildArm(parts,shoulder,forearm,side){
  const {rod,hydraulic,loft,hose,cyl}=parts;
  const form=(joint,rows,mat,dep,ridge)=>casting(parts,joint,side,rows,mat,dep,ridge);
  rod(shoulder,[0,-.065,0],[0,-.51,0],.096,'dark');
  loft(shoulder,[[-.484,.17,.181],[-.31,.273,.247],[-.17,.3,.259],[-.084,.232,.221]],'brushed');
  for(const sign of [-1,1])hydraulic(shoulder,[sign*.122,-.068,.055],[sign*.101,-.49,.087],.031);
  form(shoulder,[[-.478,-.047,.036,.10,.15,.115],[-.397,-.081,.104,.13,.184,.123],[-.229,-.117,.18,.105,.199,.075],
    [-.15,-.091,.163,.096,.191,.054],[-.114,.004,.109,.122,.169,.081]],'redShade',.03,.58);
  form(shoulder,[[-.318,.043,.127,.166,.184,.105],[-.256,-.045,.172,.152,.215,.102],
    [-.174,-.091,.174,.136,.222,.083],[-.104,-.04,.132,.113,.178,.049]],'red',.024,.64);
  for(let i=0;i<2;i++)hose(shoulder,[[side*(.10+i*.025),-.083,-.10],[side*(.147+i*.019),-.255,-.12],
    [side*(.132+i*.02),-.393,-.132],[side*.094,-.51,-.066]],.015,i?'gunmetal':'copper');
  loft(forearm,[[-.286,.198,.181],[-.194,.277,.282],[.018,.317,.316],[.146,.274,.268],[.214,.194,.196]],'gunmetal');
  form(forearm,[[-.276,-.116,-.04,.075,.136,.108],[-.214,-.145,.044,.111,.191,.15],
    [-.081,-.165,.121,.122,.235,.14],[.099,-.139,.182,.108,.232,.084],
    [.171,-.091,.135,.091,.185,.066],[.207,-.054,.026,.104,.144,.106]],'blue',.046,.45);
  form(forearm,[[-.211,.059,.124,.146,.166,.073],[-.126,.062,.189,.167,.215,.067],
    [.074,.111,.214,.173,.194,.041],[.148,.148,.186,.101,.117,.049]],'red',.038,.60);
  form(forearm,[[-.23,-.147,-.10,.045,.128,.095],[-.15,-.182,-.079,.048,.16,.151],
    [.015,-.195,-.116,.043,.161,.145],[.092,-.153,-.121,.081,.124,.108]],'steel',.018,.52);
  for(let i=0;i<3;i++){
    const x=side*(i*.039-.047);
    hydraulic(forearm,[x,.177,-.095],[x,-.225,-.11],i===1?.026:.020);
  }
  cyl(forearm,.098,.075,'brushed',[0,-.278,-.002],undefined,.122,20);
  for(const sign of [-1,1]){
    const yoke=parts.group(forearm,'elbow-clevis',[sign*.125,.21,0],[0,sign*Math.PI/2,0]);
    parts.armor(yoke,[[-.089,.008],[-.083,.094],[-.035,.135],[.043,.122],[.076,.078],[.067,-.019],[.024,-.066],[-.035,-.059]],.024,'brushed');
    cyl(yoke,.049,.012,'gunmetal',[0,.086,.020],[Math.PI/2,0,0],undefined,24);
    parts.bolt(yoke,[0,.086,.03],'z',.021);
  }
  form(forearm,[[-.030,-.133,.049,.154,.230,.224,.079],[.034,-.153,.075,.16,.260,.214,.086],
    [.102,-.134,.117,.163,.247,.189,.064],[.151,-.102,.131,.135,.211,.132,.054]],'blue',.019,.52);
  for(let index=0;index<3;index++){
    const height=-.156+index*.043;
    form(forearm,[[height,-.085,.069,.188,.229,.196,.069],[height+.012,-.10,.081,.183,.236,.191,.068]],'brushed',.011,.49);
  }
  form(shoulder,[[-.402,-.030,.098,.162,.189,.135,.061],[-.329,-.073,.117,.171,.21,.137,.073],
    [-.273,-.083,.151,.163,.222,.135,.080]],'red',.017,.53);
}

export function buildLeg(parts,hip,knee,shin,side){
  const {rod,hydraulic,loft,hose}=parts;
  const form=(joint,rows,mat,dep,ridge)=>casting(parts,joint,side,rows,mat,dep,ridge);
  rod(hip,[0,-.035,-.031],[0,-.752,-.031],.091,'gunmetal');
  loft(hip,[[-.71,.201,.198],[-.49,.264,.264],[-.258,.302,.287],[-.128,.251,.221]],'dark');
  for(const offset of [-1,1])hydraulic(hip,[offset*.129,-.097,.043],[offset*.105,-.73,.064],.039);
  form(hip,[[-.718,-.113,-.024,.039,.122,.085],[-.582,-.147,.073,.07,.181,.145],
    [-.351,-.165,.141,.081,.225,.133],[-.188,-.151,.144,.097,.221,.088],[-.117,-.067,.101,.116,.176,.09]],'brushed',.038,.41);
  form(hip,[[-.602,.057,.111,.144,.176,.079],[-.457,.044,.177,.165,.207,.075],
    [-.271,.062,.203,.166,.218,.052],[-.170,.079,.177,.155,.19,.055],[-.116,.092,.137,.122,.16,.071]],'steel',.03,.53);
  form(hip,[[-.433,.139,.154,.132,.134,.087],[-.324,.149,.193,.13,.162,.058],
    [-.207,.103,.207,.172,.192,.051],[-.141,.121,.173,.138,.171,.066]],'blueShade',.022,.49);
  form(hip,[[-.557,-.110,-.029,.137,.164,.160,-.042],[-.466,-.132,.012,.12,.212,.195,-.056],
    [-.299,-.137,.060,.129,.241,.207,-.101],[-.192,-.118,.068,.15,.227,.204,-.067]],'brushed',.020,.49);
  for(let index=0;index<3;index++){
    const height=-.534+index*.070;
    form(hip,[[height,-.018,.120,.188,.215,.169,.067],[height+.021,-.013,.128,.198,.224,.167,.073]],index===2?'brushed':'gunmetal',.013,.37);
  }
  for(let i=0;i<3;i++){
    const x=side*(-.046+i*.036);
    hydraulic(hip,[x+.012,-.15,-.108],[x-.009,-.671,-.13],.023);
    hose(hip,[[side*.095,-.115-i*.021,-.102],[side*(.16+i*.012),-.28,-.147],
      [side*(.13+i*.009),-.473,-.153],[side*.089,-.724,-.082]],.012,i===1?'copper':'rubber');
  }
  form(knee,[[-.157,-.044,.027,.137,.202,.143],[-.072,-.129,.131,.147,.244,.124],
    [.043,-.151,.156,.133,.241,.118],[.108,-.109,.134,.122,.215,.063],[.155,-.016,.078,.124,.17,.085]],'blue',.056,.42);
  form(knee,[[-.078,-.044,.015,.205,.222,.203],[.012,-.086,.092,.182,.253,.177],
    [.064,-.079,.063,.175,.24,.173]],'brushed',.021,.4);
  for(const edge of [-1,1]){
    const journal=parts.group(knee,'knee-bearing-retainer',[edge*.142,0,0],[0,edge*Math.PI/2,0]);
    parts.armor(journal,[[-.108,-.04],[-.071,-.104],[.088,-.072],[.115,-.019],[.071,.114],[-.047,.12],[-.101,.062]],.017,'gunmetal');
    parts.cyl(journal,.077,.015,'brushed',[0,0,.015],[Math.PI/2,0,0],undefined,28);
    parts.cyl(journal,.053,.017,'steel',[0,0,.021],[Math.PI/2,0,0],undefined,8);
    parts.bolt(journal,[0,0,.034],'z',.025);
  }
  loft(shin,[[-.38,.237,.239],[-.229,.325,.317],[.07,.309,.286],[.25,.224,.226],[.309,.18,.183]],'gunmetal');
  form(shin,[[-.419,-.086,-.009,.083,.147,.123],[-.289,-.142,.065,.108,.224,.152],
    [-.021,-.164,.108,.114,.246,.155],[.036,-.151,.099,.12,.232,.144,-.076]],'blue',.044,.52);
  form(shin,[[.049,-.154,.10,.119,.232,.159,-.071],[.168,-.166,.124,.125,.240,.146,-.030],
    [.28,-.117,.083,.087,.192,.103,.019],[.334,-.056,.015,.106,.141,.107,.014]],'blue',.040,.55);
  form(shin,[[-.325,.06,.131,.141,.167,.044],[-.213,.042,.19,.188,.224,.069],
    [.02,.080,.185,.203,.228,.064],[.159,.108,.162,.16,.181,.061],
    [.223,.123,.145,.115,.13,.071]],'blueShade',.038,.43);
  form(shin,[[-.055,.106,.127,.208,.212,.194],[.026,.112,.155,.206,.221,.166],
    [.147,.119,.164,.182,.194,.091],[.187,.126,.147,.149,.161,.106]],'red',.008,.56);
  form(shin,[[-.317,-.068,-.016,.159,.200,.177,.038],[-.219,-.104,.009,.16,.247,.212,.062],
    [-.129,-.103,.04,.177,.258,.208,.069],[-.104,-.097,.052,.174,.253,.191,.065]],'blueShade',.017,.59);
  for(let index=0;index<2;index++){
    const height=.068+index*.046;
    form(shin,[[height,-.101,.056,.173,.242,.190,-.060],[height+.012,-.104,.060,.17,.25,.188,-.06]],'brushed',.012,.51);
  }
  hydraulic(shin,[-side*.145,.224,.089],[-side*.152,-.322,.118],.025);
  for(const offset of [-1,1])hydraulic(shin,[offset*.114,.237,-.109],[offset*.134,-.367,-.11],.035);
  for(let i=0;i<3;i++){
    let x=.013+i*.037;rod(shin,[side*x,.178,-.152],[side*(x+.009),-.21,-.157],.012,'steel');
  }
}

export function buildBoot(parts,foot,side){
  const {loft,hydraulic,axle}=parts;
  loft(foot,[[-.013,.345,.564],[.049,.361,.558],[.099,.316,.438],[.158,.247,.307],[.207,.182,.19]],'gunmetal',[0,0,.081]);
  for(const toe of [-1,1]){
    const shell=parts.group(foot,`articulated-toe.${toe}`,[toe*.088,.004,.285],[0,toe*.07,0]);
    casting(parts,shell,1,[[.0,-.073,.073,.043,.077,.048],[.033,-.075,.078,.063,.091,.067],
      [.068,-.073,.076,.027,.053,.032],[.097,-.044,.049,-.066,-.037,-.056]],'brushed',.038,.52);
  }
  for(const [height,front,rear] of [[.067,.287,.173],[.104,.215,.087]]){
    const instep=parts.group(foot,'instep-lamella',[0,height,front],[Math.PI*.5,0,0]);
    parts.armor(instep,[[-.148,-.013],[-.125,rear-front],[.106,rear-front-.010],[.143,-.026],[.10,.011],[-.086,.024]],.022,'brushed',undefined,undefined,.007);
  }
  casting(parts,foot,side,[[-.016,.105,.167,.071,.107,.038],[.042,.1,.181,.115,.183,.069],
    [.133,.062,.144,.122,.181,.059],[.173,.078,.111,.085,.115,.049]],'blue',.055,.60);
  axle(foot,[0,.13,-.037],.085,.244);
  hydraulic(foot,[side*.106,.148,-.092],[side*.127,.043,.176],.021);
}
