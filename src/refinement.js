// Deliberate secondary forms and machined joints. Every part is attached to
// the joint it belongs to; this pass never overlays a second body silhouette.
export function refineOptimus(p,j){
  const {group,armor,box,cyl,rod,hydraulic,hose,bolt,loft}=p;
  const {head,torso,hips}=j;
  const mirrored=(poly,s)=>poly.map(([x,y])=>[s*x,y]);
  // The lower mask has shallow machined ventilation seams, not a blank prism.
  for(const s of [-1,1]){
    for(let i=0;i<5;i++){
      const y=.052+i*.024;
      rod(head,[s*.020,y,.237],[s*(.082+i*.003),y+.005,.204],.0018,'gunmetal',.0016,5);
    }
    armor(head,mirrored([[.075,.18],[.114,.191],[.126,.114],[.098,.023],[.085,.075]],s),.008,'brushed',[0,0,.195],undefined,.001);
    rod(head,[s*.101,.035,.193],[s*.123,.13,.197],.003,'chrome',.002,6);
    // Temple shield, fasteners and rear cooling slots expose the layered shell.
    const temple=group(head,`temple.${s}`,[s*.175,.24,-.005],[0,s*Math.PI/2,0]);
    armor(temple,[[-.095,.09],[.025,.105],[.09,.028],[.04,-.095],[-.075,-.08]],.014,'blueShade');
    for(let i=0;i<4;i++)box(temple,[.065,.009,.012],'brushed',[-.012,-.033+i*.025,.017],undefined,.002);
    for(const x of [-.055,.04])bolt(temple,[x,.055,.02],'z',.006);
    armor(head,mirrored([[.052,.327],[.10,.36],[.145,.307],[.125,.295],[.073,.317]],s),.025,'blueShade',[0,0,.117],undefined,.003);
    rod(head,[s*.05,.335,.142],[s*.09,.35,.135],.003,'wear',.0015,5);
    armor(head,mirrored([[.025,.38],[.055,.395],[.11,.35],[.095,.325],[.041,.34]],s),.12,'blue',[0,0,-.03],undefined,.004);
    for(let k=0;k<3;k++)box(head,[.015,.135,.012],'gunmetal',[s*(.05+k*.027),.22,-.164],[.06,0,0],.002);
    // Canted clavicle plates follow the shoulders into the neck bridge.
    armor(torso,mirrored([[.16,1.13],[.29,1.19],[.63,1.08],[.60,1.02],[.35,1.105],[.20,1.08]],s),.15,'redShade',[0,0,-.045],[0,0,0],.006);
    armor(torso,mirrored([[.24,1.145],[.31,1.17],[.58,1.075],[.57,1.05],[.32,1.137]],s),.012,'steel',[0,0,.041],undefined,.002);
    // Opposing shaped blades under the pectorals leave shadow channels.
    for(let k=0;k<3;k++){
      const blade=group(torso,`pectoral-rib.${s}.${k}`,[s*(.26+k*.095),.54+k*.044,.224],[-.08,s*.23,-s*.25]);
      armor(blade,[[-.12,.03],[.075,.058],[.11,.01],[.065,-.04],[-.105,-.02]],.05,k===2?'redShade':'brushed',undefined,undefined,.003);
      box(blade,[.105,.006,.009],'dark',[-.006,-.001,.031],undefined,.001);
    }
    // Dorsal spine radiators and fuel lines are visible from three quarters.
    hydraulic(torso,[s*.12,.45,-.21],[s*.19,1.06,-.24],.027);
    for(let k=0;k<5;k++)box(torso,[.12,.016,.05],'brushed',[s*.12,.63+k*.07,-.30],[0,0,s*.16],.003);
    hose(torso,[[s*.33,.50,-.28],[s*.40,.43,-.30],[s*.28,.22,-.19]],.013,'rubber');
    hydraulic(hips,[s*.11,.105,.10],[s*.26,-.09,.15],.02);
  }
  // Break up the neck collar into a bearing race with three separate rods.
  for(let i=0;i<8;i++){
    const a=i/8*Math.PI*2;
    cyl(torso,.013,.10,'brushed',[Math.sin(a)*.13,1.205,Math.cos(a)*.13],undefined,undefined,8);
  }
  for(const [arm,s]of [[j.armL,-1],[j.armR,1]]){
    const shoulder=arm.shoulder,pauldron=arm.pauldron,elbow=arm.elbow;
    const outer=group(pauldron,`pauldron-outer.${s}`,[s*.18,.018,-.002],[0,s*Math.PI/2,0]);
    armor(outer,[[-.16,.13],[.1,.18],[.22,.055],[.15,-.14],[-.15,-.12]],.045,'redShade',[0,0,.022],undefined,.005);
    armor(outer,[[-.13,.10],[.075,.14],[.16,.048],[.11,-.095],[-.11,-.08]],.019,'red',[0,0,.055],undefined,.004);
    for(let k=0;k<3;k++){
      box(outer,[.16,.014,.012],'gunmetal',[.01,-.025+k*.039,.07],[0,0,.08],.002);
      box(outer,[.11,.003,.014],'steel',[.009,-.022+k*.039,.076],[0,0,.08],.001);
    }
    // A floating shoulder guard overlaps the joint with an intentional gap.
    const lip=group(pauldron,`shoulder-blade.${s}`,[0,-.11,.05],[.03,0,s*.13]);
    armor(lip,[[-.21,.02],[.19,.05],[.15,-.08],[-.15,-.11]],.30,'redShade',undefined,undefined,.008);
    armor(lip,[[-.17,-.005],[.145,.015],[.115,-.05],[-.13,-.07]],.014,'steel',[0,0,.163],undefined,.002);
    for(const side of [-1,1]){
      hydraulic(shoulder,[side*.10,-.11,.13],[side*.085,-.48,.12],.025);
      rod(shoulder,[side*.11,-.18,-.12],[side*.08,-.48,-.12],.025,'steel',.018);
    }
    // Layered forearm armor wraps the core, with exposed struts behind it.
    const wrist=group(elbow,`wrist-guard.${s}`,[0,-.54,.06]);
    armor(wrist,[[-.14,.035],[.14,.035],[.115,-.065],[0,-.092],[-.115,-.065]],.23,'blueShade',undefined,undefined,.006);
    armor(wrist,[[-.105,.013],[.105,.013],[.08,-.035],[-.08,-.035]],.012,'steel',[0,0,.134],undefined,.002);
    const flank=group(elbow,`forearm-flank.${s}`,[s*.155,-.31,.005],[0,s*Math.PI/2,0]);
    armor(flank,[[-.09,.14],[.075,.18],[.11,-.15],[-.055,-.20],[-.10,-.05]],.025,'blueShade',undefined,undefined,.005);
    for(let k=0;k<4;k++)box(flank,[.10,.017,.02],'brushed',[0,.075-k*.061,.022],[0,0,-.13],.003);
    for(const side of [-1,1])bolt(wrist,[side*.09,-.02,.146],'z',.007);
  }
  for(const [leg,s]of [[j.legL,-1],[j.legR,1]]){
    // Split thigh guards are shaped and canted to expose the quadriceps rod.
    armor(leg.hip,mirrored([[.05,-.14],[.14,-.18],[.12,-.49],[.06,-.66],[.025,-.56]],s),.065,'steel',[0,0,.205],[0,s*.15,0],.004);
    for(let k=0;k<3;k++){
      armor(leg.hip,[[-.085,.012],[.07,.025],[.09,-.015],[-.07,-.026]],.018,'brushed',[0,-.24-k*.126,.226],[0,0,s*.15],.002);
    }
    const shin=leg.knee.getObjectByName(`shin.${s===1?'R':'L'}`);
    // A staggered blue shin shell follows the silhouette instead of hiding it.
    for(const side of [-1,1]){
      const blade=group(shin,`shin-blade.${s}.${side}`,[side*.14,-.02,.13],[0,side*.28,side*.065]);
      armor(blade,[[-.05,.20],[.055,.28],[.085,.10],[.056,-.26],[-.035,-.30]],.065,'blue',undefined,undefined,.005);
      armor(blade,[[-.02,.17],[.018,.19],[.033,-.18],[.008,-.24],[-.016,-.16]],.010,'brushed',[0,0,.045],undefined,.002);
      box(blade,[.025,.045,.014],'redShade',[.008,.095,.055],undefined,.003);
    }
    const ankle=group(leg.foot,`ankle-flank.${s}`,[s*.15,.11,-.03],[0,s*Math.PI/2,0]);
    armor(ankle,[[-.17,.04],[.05,.10],[.13,.03],[.09,-.05],[-.13,-.055]],.018,'blueShade',undefined,undefined,.004);
    cyl(leg.foot,.042,.36,'gunmetal',[0,.08,-.04],[0,0,Math.PI/2],undefined,16);
  }
}
