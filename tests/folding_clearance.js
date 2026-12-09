(staticPose = false) => {
  const T=viewer.THREE, cache=new Map(), tmpBox=new T.Box3(), point=new T.Vector3(), ray=new T.Ray();
  const segment=new T.Vector3(), tri=new T.Triangle(), relative=new T.Matrix4(), inverse=new T.Matrix4();
  const epsilon=1e-6;
  // Keep one local-space tree per high-detail geometry, shared by every instance.
  function tree(faces){
    const box=new T.Box3();
    for(const f of faces)box.union(f.box);
    if(faces.length<=12)return {box,faces};
    const size=box.getSize(new T.Vector3()),axis=size.x>size.y && size.x>size.z?'x':size.y>size.z?'y':'z';
    faces.sort((a,b)=>a.center[axis]-b.center[axis]);
    const mid=faces.length>>1;
    return {box,left:tree(faces.slice(0,mid)),right:tree(faces.slice(mid))};
  }
  function shape(g){
    if(cache.has(g))return cache.get(g);
    const pos=g.attributes.position,idx=g.index,faces=[];
    const range=g.userData.detail?.high??g.drawRange,
      end=Math.min(idx?idx.count:pos.count,range.start+range.count);
    for(let i=range.start;i+2<end;i+=3){
      const verts=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(pos,idx?idx.getX(i+j):i+j));
      const face=new T.Triangle(...verts);
      if(face.getArea()<1e-12)continue;
      faces.push({tri:face,box:new T.Box3().setFromPoints(verts),center:face.getMidpoint(new T.Vector3())});
    }
    const data={faces,root:tree(faces)};cache.set(g,data);return data;
  }
  // Contacts confined to an edge endpoint do not count as a crossing.
  function crosses(a,b){
    for(const [start,end] of [[a.a,a.b],[a.b,a.c],[a.c,a.a]]){
      segment.subVectors(end,start);const length=segment.length();if(length<=epsilon)continue;
      ray.set(start,segment.divideScalar(length));
      if(ray.intersectTriangle(b.a,b.b,b.c,false,point)){
        const dist=point.distanceTo(start);
        if(dist>epsilon && dist<length-epsilon)return true;
      }
    }
    return false;
  }
  function hit(node){
    if(!node.box.intersectsBox(tmpBox))return false;
    if(!node.faces)return hit(node.left)||hit(node.right);
    for(const f of node.faces)if(f.box.intersectsBox(tmpBox)&&(crosses(tri,f.tri)||crosses(f.tri,tri)))return true;
    return false;
  }
  function parts(group){
    const result=[];
    group.traverse(o=>{
      if(!o.isMesh)return;
      const data=shape(o.geometry);
      for(let i=0;i<(o.isInstancedMesh?o.count:1);i++){
        const mat=o.matrixWorld.clone();
        if(o.isInstancedMesh){const inst=new T.Matrix4();o.getMatrixAt(i,inst);mat.multiply(inst);}
        result.push({mat,data,box:data.root.box.clone().applyMatrix4(mat),name:o.name});
      }
    });
    return result;
  }
  function surfaces(A,B){
    for(const a of A)for(const b of B){
      if(!a.box.intersectsBox(b.box))continue;
      const [small,large]=a.data.faces.length<=b.data.faces.length?[a,b]:[b,a];
      relative.multiplyMatrices(inverse.copy(large.mat).invert(),small.mat);
      for(const {tri:f} of small.data.faces){
        tri.copy(f);tri.a.applyMatrix4(relative);tri.b.applyMatrix4(relative);tri.c.applyMatrix4(relative);
        tmpBox.makeEmpty().expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c);
        if(hit(large.data.root))return [a.name.split('/').pop(),b.name.split('/').pop()];
      }
    }
    return null;
  }

  const v=viewer, m=v.rig.mechanisms, j=v.rig.joints;
  const pairs=[];
  for(const [index,side] of ['L','R'].entries()){
    const sign=index?1:-1;
    const leaf=name=>m.leaves.find(({node})=>node.name===name+'.'+sign).node;
    const door=m.doors[index].carrier, stack=m.stacks[index].g, roof=m.roofs[index].g;
    const glass=m.chests[index].g, bonnet=leaf('bonnet-wing'), fender=leaf('swept-front-fender');
    const hand=j['arm'+side].wrist, boot=j['leg'+side].foot, axle=m.frontCarriers[index];
    const avoid=(a,others)=>others.forEach(b=>pairs.push([a,b]));
    avoid(m.roofs[index].lift,[door,j.head,bonnet,stack,hand,fender]);
    avoid(roof,[stack,door,j.head,m.backWall,bonnet,hand,fender]);
    avoid(door,[stack,glass,j.head,axle,hand,bonnet,fender]);
    avoid(bonnet,[glass,m.backWall,j.head,stack,hand,fender,axle]);
    avoid(hand,[j.head,stack,m.steering[index],m.backWall]);
    avoid(stack,[glass,m.backWall,j.head,fender]);
    avoid(fender,[glass,m.steering[index]]);
    avoid(boot,m.rearCarriers.filter(bogie=>bogie.s===sign).map(bogie=>bogie.g));
    if(!index) avoid(bonnet,[m.leaves.find(({node})=>node.name==='bonnet-wing.1').node]);
  }
  pairs.push([m.roofs[0].g,m.roofs[1].g],[m.doors[0].carrier,m.doors[1].carrier],[j.legL.foot,j.legR.foot]);
  // Every independently mounted coachwork panel joins discovery, including
  // new leaves without an entry in the targeted limb/axle regression above.
  const panelSet=new Set(m.leaves.map(leaf=>leaf.node));
  v.rig.group.traverse(object=>{if(object.userData.clearancePanel)panelSet.add(object);});
  const panels=[...panelSet];
  // Meshes within a rigid assembly (including its pins, sleeve and brackets)
  // are tested as a unit; parent/child attachments share geometry.
  const nested=(a,b)=>{for(let p=b.parent;p;p=p.parent)if(p===a)return true;return false;};
  const lastBounds=new Map();
  function diagnostic(a,b,direction,hit){
    const side=(a.position.x||b.position.x)<0?-1:1;
    return {at:v.state.transform,percent:+(v.state.transform*100).toFixed(2),
      direction,hit,view:'side',cameraDirection:[side,.15,.12]};
  }
  const groups=new Set([...pairs.flat(),...panels]);
  const candidates=new Set(),discovered=new Map();
  const crossings=new Map(),samples={forward:0,reverse:0};
  let pinError=0,overlap=Infinity;
  function sample(direction){
    v.root.updateMatrixWorld(true);
    const shapes=new Map([...groups].map(group=>[group,parts(group)]));
    const bounds=new Map(panels.map(panel=>{
      const box=new T.Box3();
      for(const part of shapes.get(panel))box.union(part.box);
      return [panel,box];
    }));
    const swept=new Map(panels.map(panel=>[panel,bounds.get(panel).clone().union(lastBounds.get(panel)??bounds.get(panel))]));
    for(let i=0;i<panels.length;i++)for(let k=i+1;k<panels.length;k++){
      const a=panels[i],b=panels[k],key=[a.name,b.name].sort().join(' / ');
      if(nested(a,b)||nested(b,a)||!swept.get(a).intersectsBox(swept.get(b)))continue;
      candidates.add(key);
      if(!bounds.get(a).intersectsBox(bounds.get(b)))continue;
      if(discovered.has(key))continue;
      const hit=surfaces(shapes.get(a),shapes.get(b));
      if(hit)discovered.set(key,diagnostic(a,b,direction,hit));
    }
    for(const panel of panels)lastBounds.set(panel,bounds.get(panel));
    for(const [a,b] of pairs){
      const key=a.name+' / '+b.name;
      const hit=surfaces(shapes.get(a),shapes.get(b));
      if(hit&&!crossings.has(key))crossings.set(key,diagnostic(a,b,direction,hit));
    }
    for(const {g,s,lift,sleeve,piston,length} of m.roofs){
      const tip=piston.localToWorld(new T.Vector3(0,length/2,0));
      const pin=g.localToWorld(new T.Vector3(s*.205,-.016,-.01));
      pinError=Math.max(pinError,pin.distanceTo(tip));
      overlap=Math.min(overlap,1.5*length-sleeve.position.y,length+sleeve.position.y-piston.position.y);
    }
    samples[direction]++;
  }
  v.motion.reset();
  sample('forward');
  for(const [direction,target] of (staticPose ? [] : [['forward',1],['reverse',0]])){
    v.motion.setTransformTarget(target);
    for(let frame=0;frame<480;frame++){
      v.motion.update(1/60,{});
      sample(direction);
      if(v.state.transform===target)break;
    }
    if(v.state.transform!==target)throw new Error(direction+' transform did not finish');
  }
  return {pairs:pairs.length,panels:panels.length,discovered:Object.fromEntries(discovered),candidates:[...candidates],samples,crossings:Object.fromEntries(crossings),pinError,overlap};
}
