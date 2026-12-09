import * as THREE from 'three';

const halfTurn=Math.PI/2;
const along=[halfTurn,0,0];
const transverse=[0,0,halfTurn];

function strip(parts,parent,stations,material,side){
  const points=[],uv=[],index=[];
  const columns=stations[0].length;
  for(const [row,station] of stations.entries())for(const [column,point] of station.entries()){
    points.push(...point);uv.push(column/(columns-1),row/(stations.length-1));
    if(row&&column){const end=row*columns+column,start=end-columns-1;
      const triangles=[start,start+1,end,start,end,end-1];
      if(side<0)triangles.reverse();index.push(...triangles);
    }
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(index);geo.computeVertexNormals();
  return parts.mesh(parent,geo,material);
}

function flame(parts,parent,side,points,x,z0){
  const path=new THREE.Shape();path.moveTo(...points[0]);
  for(const segment of points.slice(1))path.bezierCurveTo(...segment);
  path.closePath();const outline=path.getPoints(12);
  const face=new THREE.ShapeGeometry(path,14);
  const pos=face.getAttribute('position');
  for(let i=0;i<pos.count;i++){const z=pos.getX(i);pos.setXYZ(i,side*x(z),pos.getY(i),z-z0);}
  if(side>0){const indices=Array.from(face.index.array).reverse();face.setIndex(indices);}
  face.computeVertexNormals();parts.mesh(parent,face,'red');
  const curve=new THREE.CurvePath();
  for(let i=1;i<outline.length;i++){
    const a=outline[i-1],b=outline[i];if(a.distanceTo(b)<1e-5)continue;
    curve.add(new THREE.LineCurve3(new THREE.Vector3(side*(x(a.x)+.0012),a.y,a.x-z0),new THREE.Vector3(side*(x(b.x)+.0012),b.y,b.x-z0)));
  }
  parts.mesh(parent,new THREE.TubeGeometry(curve,100,.0014,4,false),'gold');
}

export function makeCoachwork(parts,torso){
  const {group,box,armor,cyl,rod,loft,bolt}=parts;
  const leaves=[];
  const hinge=(name,home,rotation,end,start,stop)=>{
    const node=group(torso,name,home,rotation);
    leaves.push({node,position:[end[0],end[1]-.58,end[2]+.26],angles:[0,0,0],start,stop});return node;
  };
  for(const side of [-1,1]){
    const signal=side>0?'signalL':'signalR';
    const hood=hinge(`bonnet-wing.${side}`,[side*.64,.69,-.99],[halfTurn,0,-side*.09],[0,.84,.91],.27,.72);
    const crown=z=>.315-(z-.27)*.11;
    const width=z=>.464-(z-.27)*.052;
    const stations=[.248,.272,.42,.88,1.40,1.54,1.555].map(z=>{
      const w=width(z),h=crown(z),d=z-.91;
      return [[side*(w-.035),-.213,d],[side*w,-.200,d],[side*w,h-.109,d],
        [side*(w-.003),h-.070,d],[side*(w-.014),h-.038,d],[side*(w-.036),h-.014,d],
        [side*(w-.068),h-.004,d],[side*.032,h+.006,d],[side*.002,h+.010,d]];
    });
    strip(parts,hood,stations,'blue',side);
    const x=z=>width(z)+.002;
    flame(parts,hood,side,[[1.548,.104],[1.35,.073,1.22,.156,.98,.112],[.84,.084,.76,.104,.64,.17],
      [.72,.036,.91,.029,1.015,.071],[.93,-.011,.71,.061,.51,-.025],[.43,-.059,.352,-.03,.283,.018],
      [.39,-.125,.58,-.101,.696,-.07],[.87,-.012,.95,-.101,.887,-.138],[1.12,-.146,1.22,-.024,1.36,-.095],
      [1.43,-.142,1.503,-.169,1.548,-.156],[1.548,-.08,1.548,.035,1.548,.104]],x,.91);
    rod(hood,[side*.009,crown(.258)+.013,-.652],[side*.009,crown(1.54)+.013,.63],.004,'chrome',.004,8);
    for(const z of [.35,1.43]){box(hood,[.015,.068,.026],'chrome',[side*x(z),-.184,z-.91],undefined,.004);}
    for(let i=0;i<7;i++){const z=.32+i*.032;box(hood,[.008,.068,.01],'gunmetal',[side*(x(z)+.003),.052,z-.91],[-.3,0,0],.002);}

    const fender=hinge(`swept-front-fender.${side}`,[side*1.24,.46,-.66],[halfTurn,0,0],[side*.55,.285,1.01],.31,.74);
    const arc=[],quarter=.34;
    for(let i=0;i<=50;i++){
      const z=-.76+1.354*i/50;
      const arch=Math.sqrt(Math.max(0,1-(z/quarter)**2));
      const lip=-.053+.291*arch;
      const top=.225+.091*Math.exp(-((z/.46)**2))-.029*(z+.30);
      const edge=.173-.065*Math.max(0,(-z-.36)/.40)-.025*Math.max(0,(z-.36)/.24);
      // The inboard flange follows the taper of the bonnet side.
      const inner=width(1.01+z)+.008-.55;
      arc.push([[side*inner,top+.018,z],[side*(edge-.11),top+.016,z],[side*(edge-.048),top+.013,z],
        [side*(edge-.016),top+.003,z],[side*edge,top-.017,z],[side*(edge+.006),top-.043,z],
        [side*(edge+.005),lip+.017,z],[side*(edge-.002),lip,z],[side*(edge-.021),lip-.003,z],[side*inner,lip,z]]);
    }
    strip(parts,fender,arc,'blue',-side);
    for(const [end,sign]of [[arc[0],-1],[arc.at(-1),1]]){
      const cap=new THREE.ShapeGeometry(new THREE.Shape(end.map(([x,y])=>new THREE.Vector2(x,y))));
      if(sign<0)cap.setIndex(Array.from(cap.index.array).reverse());cap.translate(0,0,end[0][2]);cap.computeVertexNormals();parts.mesh(fender,cap,'blue');
    }
    const rim=arc.map(station=>station[7]);parts.mesh(fender,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim.map(p=>new THREE.Vector3(...p))),56,.004,6,false),'chrome');
    box(fender,[.017,.028,.076],signal,[side*.173,.218,.34],undefined,.004);
    box(fender,[.18,.068,.18],'blueShade',[side*.057,.222,.46],undefined,.012);

    const lower=hinge(`cowl-and-cab-sill.${side}`,[side*.308,.60,-.40],[halfTurn,0,0],[side*.297,.67,-.33],.35,.76);
    loft(lower,[[-.18,.58,1.10],[.11,.59,1.10],[.32,.57,1.10],[.48,.57,1.08]],'blue');
    loft(lower,[[.401,.577,.244,0,.427],[.508,.583,.235,0,.430],[.630,.581,.209,0,.373],[.672,.57,.195,0,.356]],'red');
    box(lower,[.389,.035,.012],'redShade',[0,.578,.504],[-.48,0,0],.005);
    for(let vent=0;vent<14;vent++)box(lower,[.012,.023,.008],'dark',[-.168+.026*vent,.580,.511],[-.48,0,0],.002);
    box(lower,[.028,.018,1.08],'chrome',[side*.293,-.12,0],undefined,.005);
    const tank=hinge(`diesel-saddle-and-steps.${side}`,[side*.47,-.18,.52],[halfTurn,0,side*.19],[side*.505,.292,-.399],.39,.80);
    cyl(tank,.149,.733,'brushed',[0,0,0],along,undefined,40);
    for(const z of [-.34,-.218,.208,.34])cyl(tank,.153,.021,'chrome',[0,0,z],along,undefined,40);
    cyl(tank,.034,.030,'steel',[side*.055,.146,.253],undefined,undefined,16);
    for(const y of [-.105,.045]){
      box(tank,[.132,.022,.442],'brushed',[side*.169,y,.20],undefined,.006);
      for(let i=0;i<13;i++)box(tank,[.105,.004,.008],'gunmetal',[side*.169,y+.012,-.001+.032*i],undefined,.001);
      for(const z of [.013,.38])rod(tank,[side*.085,y+.014,z],[side*.175,y-.008,z],.011,'steel');
    }
    const can=hinge(`air-cleaner-intake.${side}`,[side*.77,.78,-.26],[.13,0,side*.22],[side*.732,.937,.212],.41,.78);
    cyl(can,.083,.338,'brushed',undefined,undefined,undefined,40);cyl(can,.088,.023,'chrome',[0,.17,0],undefined,undefined,36);
    cyl(can,.086,.029,'chrome',[0,-.157,0],undefined,undefined,36);
    for(const y of [.085,-.083])cyl(can,.085,.011,'gunmetal',[0,y,0],undefined,undefined,32);
    for(let i=0;i<32;i++){const angle=i*Math.PI/16;rod(can,[Math.cos(angle)*.082,.087,Math.sin(angle)*.082],[Math.cos(angle)*.082,.153,Math.sin(angle)*.082],.0025,'chrome',.0025,5);}
    rod(can,[-side*.075,0,0],[-side*.132,0,0],.038,'dark');

    const deck=hinge(`bogie-deck-and-rear-lamps.${side}`,[side*.33,.58,-.97],[halfTurn,0,0],[side*.35,.59,-1.65],.55,.96);
    box(deck,[.62,.099,1.41],'gunmetal',[0,.015,-.017],undefined,.017);
    const rearSkin=[];
    for(let i=0;i<=52;i++){
      const z=-.52+1.18*i/52;
      const nearest=Math.abs(z-.31)<Math.abs(z+.12)?z-.31:z+.12;
      const opening=-.36+.254*Math.sqrt(Math.max(0,1-(nearest/.255)**2));
      const archRoof=-.027-.16*Math.max(0,(-z-.34)/.18)-.09*Math.max(0,(z-.49)/.17);
      rearSkin.push([[side*.123,archRoof+.012,z],[side*.304,archRoof+.015,z],[side*.342,archRoof+.007,z],
        [side*.36,archRoof-.009,z],[side*.368,archRoof-.032,z],[side*.369,opening+.008,z],[side*.359,opening,z],[side*.305,opening,z]]);
    }
    strip(parts,deck,rearSkin,'blueShade',-side);
    const edgePath=rearSkin.map(row=>new THREE.Vector3(...row[6]));
    parts.mesh(deck,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edgePath),60,.003,5,false),'steel');
    box(deck,[.114,.092,1.40],'dark',[-side*.09,-.043,-.015],undefined,.007);
    box(deck,[.22,.017,.94],'brushed',[side*.235,.074,.10],undefined,.005);
    for(let i=0;i<13;i++)box(deck,[.165,.008,.015],'steel',[side*.235,.084,-.33+i*.07],undefined,.002);
    box(deck,[.58,.117,.060],'gunmetal',[0,-.071,-.708],undefined,.012);
    for(const [i,mat]of ['tail','tail',signal].entries()){
      const x=side*(.215-i*.099);
      cyl(deck,.042,.023,'chrome',[x,-.07,-.742],along,undefined,24);
      cyl(deck,.033,.013,mat,[x,-.07,-.757],along,undefined,24);
    }
    box(deck,[.282,.29,.024],'rubber',[side*.19,-.204,-.39],undefined,.004);
    box(deck,[.29,.026,.034],'brushed',[side*.19,-.058,-.39],undefined,.004);
  }
  return leaves;
}

export function fitSleeperRoof(parts,roof,side){
  const crossSections=[[-.008,.211,.554],[.004,.244,.576],[.028,.266,.591],
    [.074,.278,.597],[.19,.281,.599],[.31,.273,.599],[.405,.252,.599],
    [.49,.213,.599],[.59,.151,.597],[.70,.084,.596],[.81,.045,.595],
    [.92,.032,.594],[1.057,.027,.593],[1.075,.014,.587]];
  const stations=crossSections.map(([station,rise,width])=>{
    const section=[[.001,rise],[width*.53,rise-.004],[width*.76,rise*.96],
      [width*.86,rise*.87],[width*.93,rise*.68],[width*.975,rise*.42],
      [width*.995,rise*.18],[width,.003],[width-.004,-.012],[width-.025,-.017],[.001,-.017],[.001,rise]];
    return section.map(([lateral,height])=>[side*(lateral-.299),-station,height]);
  });
  strip(parts,roof,stations,'red',-side);
  for(const [end,front] of [[stations[0],false],[stations.at(-1),true]]){
    const cap=new THREE.ShapeGeometry(new THREE.Shape(end.slice(0,-1).map(([lateral,,height])=>new THREE.Vector2(lateral,height))));
    cap.rotateX(halfTurn);cap.translate(0,end[0][1],0);
    if(!front)cap.setIndex(Array.from(cap.index.array).reverse());cap.computeVertexNormals();parts.mesh(roof,cap,'redShade');
  }
  parts.hose(roof,stations.map(section=>section[7]),.0075,'redShade');
  parts.hose(roof,stations.slice(2,-2).map(section=>[section[7][0]+side*.004,section[7][1],.007]),.003,'brushed');
  for(const lateral of [.135,.405]){
    parts.armor(roof,[[-.022,-.05],[.023,-.05],[.014,-.86],[-.014,-.93]],.010,'redShade',[side*(lateral-.299),0,-.020],undefined,.004);
  }
  parts.rod(roof,[-.238,0,-.015],[.238,0,-.015],.016,'steel');
}

export function fitRearBulkhead(parts,wall){
  const {armor,box,cyl,hose,rod}=parts;
  armor(wall,[[-.533,.465],[.533,.465],[.581,.426],[.581,-.349],[.548,-.428],[-.548,-.428],[-.581,-.349],[-.581,.426]],.048,'redShade');
  for(const side of [-1,1]){
    const emboss=[[-.154,.357],[-.126,.406],[.127,.406],[.154,.356],[.154,-.172],[.120,-.225],[-.113,-.225],[-.154,-.159]];
    armor(wall,emboss,.048,'red',[side*.307,.005,-.077],undefined,.017);
    for(const lateral of [-.081,0,.081]){
      armor(wall,[[-.014,.291],[.014,.291],[.016,-.127],[0,-.159],[-.016,-.127]],.008,'redShade',[side*.307+lateral,.018,-.110],undefined,.004);
    }
    box(wall,[.076,.475,.033],'red',[side*.506,.101,-.036],undefined,.010);
    box(wall,[.228,.108,.047],'gunmetal',[side*.342,-.312,-.056],undefined,.008);
    rod(wall,[side*.434,-.323,-.079],[side*.260,-.323,-.079],.014,'steel');
    box(wall,[.041,.041,.045],'rubber',[side*.096,.172,-.053],undefined,.004);
    cyl(wall,.018,.021,'brushed',[side*.096,.172,-.084],along);
    hose(wall,[[side*.096,.172,-.094],[side*.117,.144,-.097],[side*.126,.032,-.098],
      [side*.087,-.107,-.099],[side*.047,-.136,-.098],[side*.032,-.079,-.098],[side*.044,.040,-.089]],.008,side>0?'rubber':'redShade');
  }
  box(wall,[.295,.117,.036],'gunmetal',[0,.177,-.034],undefined,.01);
  box(wall,[.256,.018,.021],'steel',[0,.243,-.061],undefined,.004);
}

function roundedLoop(points,rounding,dir){
  const path=new THREE.Shape(),corners=points.map(([horizontal,vertical])=>new THREE.Vector2(dir*horizontal,vertical));
  corners.forEach((corner,index)=>{
    const towards=other=>corner.clone().lerp(other,Math.min(.29,rounding/corner.distanceTo(other)));
    const from=towards(corners[(index+corners.length-1)%corners.length]),to=towards(corners[(index+1)%corners.length]);
    if(!index)path.moveTo(from.x,from.y);else path.lineTo(from.x,from.y);
    path.quadraticCurveTo(corner.x,corner.y,to.x,to.y);
  });
  path.closePath();return path;
}

function sideWindow(parts,node,dir,outer,windowLoop,radius){
  const panel=roundedLoop(outer,.012,dir),gasket=roundedLoop(windowLoop,radius,dir);
  panel.holes.push(new THREE.Path(gasket.getPoints(6)));
  parts.mesh(node,new THREE.ExtrudeGeometry(panel,{depth:.024,bevelEnabled:true,bevelThickness:.003,bevelSize:.003,bevelSegments:2,curveSegments:6}),'red',[0,0,-.013]);
  const windowPoints=gasket.getPoints(6),center=new THREE.Box2().setFromPoints(windowPoints).getCenter(new THREE.Vector2());
  const clear=windowPoints.map(point=>center.clone().lerp(point,.930));
  const seal=new THREE.Shape(windowPoints);seal.holes.push(new THREE.Path(clear));
  parts.mesh(node,new THREE.ExtrudeGeometry(seal,{depth:.010,bevelEnabled:false}),'rubber',[0,0,.007]);
  const glass=parts.mesh(node,new THREE.ShapeGeometry(new THREE.Shape(clear)),'glazing',[0,0,.009]);glass.castShadow=false;
}

export function fitCabDoor(parts,mechanism){
  const {armor,box,rod,cyl,bolt}=parts,{s,carrier,rear,lower,lowerRear}=mechanism,dir=-s;
  const shape=(node,points,material,depth=.021,z=0)=>armor(node,points.map(([x,y])=>[dir*x,y]),depth,material,[0,0,z],undefined,.004);
  sideWindow(parts,carrier,dir,[[0,-.008],[.509,-.008],[.509,-.478],[0,-.478]],[[.074,-.130],[.402,-.130],[.418,-.299],[.074,-.299]],.042);
  box(carrier,[.35,.181,.013],'dark',[dir*.244,-.213,-.051],undefined,.009);
  for(let pleat=0;pleat<7;pleat++){
    box(carrier,[.026,.164,.013],'upholstery',[dir*(.107+pleat*.025),-.211,-.031],[0,dir*.26,0],.004);
  }
  box(carrier,[.011,.145,.010],'brushed',[dir*.265,-.214,.012],undefined,.002);
  sideWindow(parts,rear,dir,[[0,-.008],[.483,-.008],[.625,-.473],[0,-.478]],[[.028,-.036],[.467,-.036],[.587,-.414],[.033,-.438]],.020);
  shape(rear,[[.020,-.024],[.470,-.024],[.588,-.425],[.020,-.449]],'dark',.008,-.033);
  box(rear,[.070,.19,.043],'upholstery',[dir*.124,-.321,-.054],[0,0,dir*.17],.010);
  box(rear,[.059,.064,.039],'upholstery',[dir*.144,-.202,-.054],[0,0,dir*.17],.008);
  rod(rear,[dir*.389,-.042,.012],[dir*.420,-.418,.012],.007,'rubber');
  rod(rear,[dir*.392,-.047,.016],[dir*.423,-.414,.016],.003,'brushed');
  const coachline=distance=>-.165-.102*Math.sin(distance*3.5-.32)-.040*Math.sin(distance*6.8);
  for(const [node,len,offset]of [[lower,.51,0],[lowerRear,.625,.511]]){
    shape(node,[[0,0],[len,0],[len,-.44],[0,-.44]],'red');
    const edge=Array.from({length:17},(_,index)=>{const station=len*index/16;return [station,coachline(offset+station)];});
    shape(node,[...edge,[len,-.44],[0,-.44]],'blue',.006,.019);
    const trim=edge.map(([station,height])=>new THREE.Vector3(dir*station,height+.004,.025));
    parts.mesh(node,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trim),20,.0022,5,false),'gold');
    rod(node,[dir*.012,-.42,.026],[dir*(len-.012),-.42,.026],.007,'chrome');
  }
  box(lowerRear,[.10,.031,.014],'gunmetal',[dir*.081,-.061,.031],undefined,.005);
  parts.mesh(lowerRear,new THREE.PlaneGeometry(.19,.070),'fleet',[dir*.29,-.203,.031]);
  box(lowerRear,[.072,.012,.024],'chrome',[dir*.081,-.055,.039],undefined,.004);
  for(const y of [-.11,-.31])box(lowerRear,[.018,.062,.016],'steel',[dir*.603,y,.025],undefined,.004);
  const hatch=roundedLoop([[.041,-.028],[.472,-.028],[.472,-.393],[.041,-.393]],.032,dir).getPoints(6);
  parts.hose(lower,hatch.map(point=>[point.x,point.y,.026]),.0038,'gunmetal');
  for(const station of [.106,.378])box(lower,[.046,.010,.013],'brushed',[dir*station,-.393,.028],undefined,.003);
  box(lower,[.061,.034,.014],'rubber',[dir*.396,-.099,.024],undefined,.005);
  box(lower,[.037,.013,.013],'chrome',[dir*.396,-.094,.033],undefined,.003);
  for(const y of [-.058,-.426]){
    box(rear,[.040,.028,.016],'brushed',[dir*(y>-.1?.465:.566),y,.021],undefined,.003);
    rod(rear,[dir*(y>-.1?.465:.566),y,.029],[dir*.486,y>-.1?-.113:-.337,.177],.008,'chrome');
  }
  rod(rear,[dir*.486,-.111,.177],[dir*.486,-.349,.177],.008,'brushed');
  const mirror=parts.group(rear,'door-mirror',[dir*.484,-.202,.177],[0,dir*.17,0]);
  parts.loft(mirror,[[-.082,.036,.074],[-.074,.046,.088],[.070,.046,.088],[.082,.031,.072]],'chrome');
  box(mirror,[.007,.143,.072],'glassBlack',[-dir*.024,0,0],undefined,.004);
  cyl(mirror,.035,.015,'chrome',[0,-.136,0],transverse,undefined,24);
  cyl(mirror,.030,.004,'glassBlack',[-dir*.009,-.136,0],transverse,undefined,24);
  rod(carrier,[0,-.04,0],[0,-.45,0],.014,'redShade');
  for(let i=0;i<7;i++)bolt(carrier,[dir*.021,-.052-i*.06,.018],'z',.004);
}

export function fitWindscreen(parts,chest,side){
  const {box,mesh,rod,loft,armor}=parts;
  const contour=points=>points.map(([x,y])=>new THREE.Vector2(side*x,y));
  const outer=contour([[-.288,.242],[.253,.242],[.289,.203],[.297,-.268],[-.286,-.268]]);
  const inner=contour([[-.258,.207],[.240,.207],[.256,.182],[.261,-.168],[-.256,-.169]]);
  const paintFrame=new THREE.Shape(outer);paintFrame.holes.push(new THREE.Path(inner));
  const frame=new THREE.ExtrudeGeometry(paintFrame,{depth:.056,bevelEnabled:true,bevelSize:.004,bevelThickness:.004,bevelSegments:2});
  mesh(chest,frame,'red',[0,0,-.009]);
  const gasket=new THREE.Shape(inner.map(point=>point.clone().multiplyScalar(1.035)));
  gasket.holes.push(new THREE.Path(inner));
  mesh(chest,new THREE.ExtrudeGeometry(gasket,{depth:.012,bevelEnabled:false}),'rubber',[0,0,.045]);
  const glass=mesh(chest,new THREE.ShapeGeometry(new THREE.Shape(inner)),'glazing',[0,0,.057]);glass.castShadow=false;
  box(chest,[.513,.376,.025],'dark',[0,.017,-.145]);
  box(chest,[.505,.059,.100],'upholstery',[0,-.144,-.019],[-.14,0,0]);
  box(chest,[.185,.212,.040],'upholstery',[side*.028,-.051,-.103],[-.12,0,0],.014);
  box(chest,[.142,.065,.034],'upholstery',[side*.026,.076,-.108],undefined,.011);
  rod(chest,[side*.028,.024,-.099],[side*.028,.074,-.103],.019,'dark');
  if(side>0){
    const steering=parts.group(chest,'steering-column',[.006,-.107,-.034],[-.37,0,0]);
    mesh(steering,new THREE.TorusGeometry(.076,.008,9,36),'rubber');
    for(const angle of [0,2.32,4.04])rod(steering,[0,0,0],[Math.cos(angle)*.072,Math.sin(angle)*.072,0],.006,'gunmetal');
    loft(steering,[[-.016,.052,.024],[.017,.057,.025]],'rubber');
  }
  armor(chest,contour([[-.275,-.196],[-.20,-.190],[-.152,-.258],[-.242,-.257]]).map(point=>point.toArray()),.008,'redShade',[0,0,.051]);
}
