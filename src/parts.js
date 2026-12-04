import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const UP = new THREE.Vector3(0, 1, 0);
const cache = new Map();
function geometry(key, create) {
  if (!cache.has(key)) cache.set(key, create());
  return cache.get(key);
}

const DETAIL_HIGH_PIXELS = 160;
const DETAIL_LOW_PIXELS = 120;

function detailGeometry(key, createHigh, createLow) {
  return geometry(key, () => {
    const high = createHigh(), low = createLow(), merged = new THREE.BufferGeometry();
    const highVertices = high.getAttribute('position').count;
    const lowVertices = low.getAttribute('position').count;
    for (const name of Object.keys(high.attributes)) {
      const a = high.getAttribute(name), b = low.getAttribute(name);
      if (!b || a.itemSize !== b.itemSize) throw new Error(`Detail attributes differ for ${key}: ${name}`);
      const values = new a.array.constructor(a.array.length + b.array.length);
      values.set(a.array); values.set(b.array, a.array.length);
      merged.setAttribute(name, new THREE.BufferAttribute(values, a.itemSize, a.normalized));
    }
    const indices = source => source.index
      ? source.index.array.slice(0, source.index.count)
      : Uint32Array.from({ length: source.getAttribute('position').count }, (_, i) => i);
    const highIndex = indices(high), lowIndex = indices(low);
    const Index = highVertices + lowVertices > 65535 ? Uint32Array : Uint16Array;
    const joinedIndex = new Index(highIndex.length + lowIndex.length);
    joinedIndex.set(highIndex);
    for (let i = 0; i < lowIndex.length; i++) joinedIndex[highIndex.length + i] = lowIndex[i] + highVertices;
    merged.setIndex(new THREE.BufferAttribute(joinedIndex, 1));
    merged.computeBoundingBox(); merged.computeBoundingSphere();
    merged.userData.detail = {
      high: { start: 0, count: highIndex.length },
      low: { start: highIndex.length, count: lowIndex.length },
      highPixels: DETAIL_HIGH_PIXELS, lowPixels: DETAIL_LOW_PIXELS
    };
    merged.setDrawRange(merged.userData.detail.high.start, merged.userData.detail.high.count);
    high.dispose(); low.dispose();
    return merged;
  });
}

export function makeParts(M) {
  function mesh(parent, geo, material, position = [0, 0, 0], rotation = [0, 0, 0], name = '') {
    const m = new THREE.Mesh(geo, typeof material === 'string' ? M[material] : material);
    m.position.set(...position); m.rotation.set(...rotation);
    m.castShadow = true; m.receiveShadow = true; m.name = name;
    parent.add(m); return m;
  }
  function group(parent, name, position = [0, 0, 0], rotation = [0, 0, 0]) {
    const g = new THREE.Group(); g.name = name;
    g.position.set(...position); g.rotation.set(...rotation); parent.add(g); return g;
  }
  function box(parent, size, material, pos, rot, bevel = .012, name = '') {
    const radius = Math.min(bevel, Math.min(...size) * .2);
    const key = `box:${size}:${radius}`;
    return mesh(parent, geometry(key, () => new RoundedBoxGeometry(...size, 1, radius)), material, pos, rot, name);
  }
  // Beveled, individually shaped plates. Coordinates run counterclockwise in XY.
  function armor(parent, outline, depth, material, pos, rot, bevel = .008, name = '') {
    const key = `armor:${outline}:${depth}:${bevel}`;
    const geo = geometry(key, () => {
      const shape = new THREE.Shape(outline.map(p => new THREE.Vector2(...p)));
      const g = new THREE.ExtrudeGeometry(shape, { depth, steps: 1, bevelEnabled: bevel > 0,
        bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8 });
      g.translate(0, 0, -depth / 2);g.computeBoundingBox();
      const bounds=g.boundingBox, span=bounds.getSize(new THREE.Vector3()),position=g.getAttribute('position'),normal=g.getAttribute('normal'),uv=g.getAttribute('uv');
      for(let i=0;i<position.count;i++){
        const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
        if(Math.abs(normal.getZ(i))>.6)uv.setXY(i,(x-bounds.min.x)/span.x,(y-bounds.min.y)/span.y);
        else if(Math.abs(normal.getX(i))>.6)uv.setXY(i,(z-bounds.min.z)/span.z,(y-bounds.min.y)/span.y);
        else uv.setXY(i,(x-bounds.min.x)/span.x,(z-bounds.min.z)/span.z);
      }
      return g;
    });
    return mesh(parent, geo, material, pos, rot, name);
  }
  // Rounded formed sections change width, depth and center along the part.
  function loft(parent, sections, material, pos, rot, name = '') {
    const points=[],indices=[],uv=[],N=16;
    for(const [y,width,depth,cx=0,cz=0]of sections){
      const x=width/2,z=depth/2,b=Math.min(width,depth)*.18,ring=[];
      for(const [ox,oz,start]of [[x-b,-z+b,-Math.PI/2],[x-b,z-b,0],[-x+b,z-b,Math.PI/2],[-x+b,-z+b,Math.PI]]){
        for(let k=0;k<4;k++){const a=start+k*Math.PI/6;ring.push([ox+Math.cos(a)*b,oz+Math.sin(a)*b]);}
      }
      ring.forEach(([px,pz],i)=>{points.push(px+cx,y,pz+cz);uv.push(i/(N-1),(y-sections[0][0])/(sections[sections.length-1][0]-sections[0][0]));});
    }
    for(let j=0;j<sections.length-1;j++)for(let i=0;i<N;i++){
      const a=j*N+i,b=j*N+(i+1)%N,c=b+N,d=a+N;indices.push(a,d,b,b,d,c);
    }
    for(let i=1;i<N-1;i++){indices.push(0,i,i+1);const k=(sections.length-1)*N;indices.push(k,k+i+1,k+i);}
    let g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.setIndex(indices);g.computeVertexNormals();g=g.toNonIndexed();
    return mesh(parent,g,material,pos,rot,name);
  }
  function cyl(parent, radius, length, material, pos, rot, top = radius, segments = 20, name = '') {
    const key=`cyl:${radius}:${length}:${top}:${segments}`;
    return mesh(parent,geometry(key,()=>new THREE.CylinderGeometry(top,radius,length,segments)),material,pos,rot,name);
  }
  function detailCyl(parent, radius, length, material, pos, rot, top = radius, highSegments = 48, lowSegments = 16) {
    const key=`detailCyl:${radius}:${length}:${top}:${highSegments}:${lowSegments}`;
    const geo=detailGeometry(key,
      ()=>new THREE.CylinderGeometry(top,radius,length,highSegments),
      ()=>new THREE.CylinderGeometry(top,radius,length,lowSegments));
    return mesh(parent,geo,material,pos,rot);
  }
  function rod(parent, a, b, radius, material = 'steel', radiusTop = radius, segments = 12) {
    const start=new THREE.Vector3(...a), end=new THREE.Vector3(...b), direction=end.clone().sub(start);
    const m=cyl(parent,radius,direction.length(),material,start.clone().add(end).multiplyScalar(.5).toArray(),undefined,radiusTop,segments);
    m.quaternion.setFromUnitVectors(UP,direction.normalize());return m;
  }
  function hydraulic(parent,a,b,r=.035){
    const av=new THREE.Vector3(...a),bv=new THREE.Vector3(...b);
    rod(parent,a,b,r*.58,'chrome');
    rod(parent,a,av.clone().lerp(bv,.57).toArray(),r,'gunmetal');
    rod(parent,av.clone().lerp(bv,.04).toArray(),av.clone().lerp(bv,.11).toArray(),r*1.2,'steel');
    rod(parent,av.clone().lerp(bv,.51).toArray(),av.clone().lerp(bv,.57).toArray(),r*1.15,'steel');
  }
  function hose(parent, points, radius = .013, material = 'rubber') {
    const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    return mesh(parent,new THREE.TubeGeometry(curve,18,radius,7,false),material);
  }
  function axle(parent, pos, radius=.1, width=.26) {
    cyl(parent,radius,width,'gunmetal',pos,[0,0,Math.PI/2]);
    for(const side of [-1,1]) {
      const p=[pos[0]+side*(width/2+.008),pos[1],pos[2]];
      cyl(parent,radius*.72,.018,'steel',p,[0,0,Math.PI/2]);
      cyl(parent,radius*.31,.023,'dark',p,[0,0,Math.PI/2],undefined,8);
    }
  }
  function bolt(parent, pos, axis = 'z', size = .012) {
    return cyl(parent,size,.012,'steel',pos,axis==='z'?[Math.PI/2,0,0]:axis==='x'?[0,0,Math.PI/2]:[0,0,0],undefined,6);
  }
  function wheel(parent, pos, radius = .23, width = .16, name = '') {
    const g=group(parent,name,pos);
    const tireGeometry=segments=>{
      const curve=[[.60,-.46],[.68,-.50],[.81,-.52],[.91,-.46],[.97,-.36],
        [1,-.29],[1,-.17],[.975,-.16],[.975,-.14],[1,-.13],[1,-.015],[.976,-.008],
        [.976,.008],[1,.015],[1,.13],[.975,.14],[.975,.16],[1,.17],[1,.29],
        [.97,.36],[.91,.46],[.81,.52],[.68,.50],[.60,.46]].map(([r,x])=>new THREE.Vector2(r*radius,x*width));
      const geo=new THREE.LatheGeometry(curve,segments);geo.rotateZ(Math.PI/2);return geo;
    };
    const tire=mesh(g,detailGeometry(`tire:${radius}:${width}`,()=>tireGeometry(60),()=>tireGeometry(20)),'rubber');
    tire.name='tire';
    const shaft=[0,0,Math.PI/2];
    detailCyl(g,radius*.605,width*.48,'dark',[0,0,0],shaft);
    for(const side of [-1,1]){
      const dish=geometry(`rimDish:${radius}:${width}:${side}`,()=>{
        const outline=new THREE.Shape();outline.absarc(0,0,radius*.616,0,2*Math.PI,false);
        for(let hole=0;hole<10;hole++){
          const angle=hole*Math.PI/5,cut=new THREE.Path();
          cut.absarc(Math.sin(angle)*radius*.458,Math.cos(angle)*radius*.458,radius*.073,0,Math.PI*2,true);outline.holes.push(cut);
        }
        const geo=new THREE.ExtrudeGeometry(outline,{depth:.004,bevelEnabled:false,curveSegments:8});
        const vertices=geo.attributes.position;
        for(let i=0;i<vertices.count;i++){
          const r=Math.hypot(vertices.getX(i),vertices.getY(i))/radius;
          vertices.setZ(i,vertices.getZ(i)+width*(.29+.24*Math.max(0,(r-.40)/.22)));
        }
        geo.computeVertexNormals();geo.rotateY(side*Math.PI/2);return geo;
      });
      mesh(g,dish,'chrome');
      const tireMark=mesh(g,geometry(`sidewall-print:${radius}`,()=>new THREE.CircleGeometry(radius,48)),'tireScript',[side*width*.523,0,0],[0,side*Math.PI/2,0]);tireMark.castShadow=false;
      for(const [rad,wire,x,material] of [[.62,.016,.52,'chrome'],[.82,.007,.52,'darkRubber'],[.72,.005,.514,'darkRubber']]){
        const ring=detailGeometry(`rimLine:${radius}:${rad}`,
          ()=>new THREE.TorusGeometry(radius*rad,radius*wire,5,56),
          ()=>new THREE.TorusGeometry(radius*rad,radius*wire,5,20));
        mesh(g,ring,material,[side*width*x,0,0],[0,Math.PI/2,0]);
      }
      for(let lug=0;lug<10;lug++){
        const angle=(lug+.5)*Math.PI/5;
        cyl(g,radius*.039,width*.1,'steel',[side*width*.34,Math.sin(angle)*radius*.288,Math.cos(angle)*radius*.288],shaft,undefined,6);
      }
      detailCyl(g,radius*.205,width*.17,'brushed',[side*width*.38,0,0],shaft,undefined,32,12);
      detailCyl(g,radius*.155,width*.095,'chrome',[side*width*.499,0,0],shaft,undefined,24,12);
    }
    const treadGeo=geometry(`tread:${radius}:${width}`,()=>new THREE.BoxGeometry(width*.15,.003,radius*.064));
    const tread=new THREE.InstancedMesh(treadGeo,M.darkRubber,120),dummy=new THREE.Object3D();
    for(let i=0;i<120;i++){
      const lane=i%2?1:-1,a=(Math.floor(i/2)+(lane>0?.45:0))*Math.PI/30;
      dummy.position.set(lane*width*.29,Math.cos(a)*(radius-.0025),Math.sin(a)*(radius-.0025));
      dummy.rotation.set(a,lane*.25,0,'XYZ');dummy.updateMatrix();tread.setMatrixAt(i,dummy.matrix);
    }
    tread.instanceMatrix.needsUpdate=true;g.add(tread);return g;
  }
  return { mesh, group, box, armor, loft, cyl, rod, hydraulic, hose, axle, bolt, wheel };
}

// Merge static geometry per material and joint; moving pivots, wheels, and named
// inspection objects remain native groups. This keeps the mechanical layering
// without paying a separate draw call for every rib and fastener.
export function batchStatic(group) {
  for (const child of [...group.children]) if(child.isGroup) batchStatic(child);
  const buckets=new Map();
  for(const child of group.children) {
    if(!child.isMesh||child.isInstancedMesh||child.userData.keep||child.name||!child.visible||Array.isArray(child.material)||child.material.transparent)continue;
    const key=`${child.material.uuid}:${child.castShadow}:${child.receiveShadow}`;
    if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(child);
  }
  for(const meshes of buckets.values()){
    if(meshes.length<2)continue;
    const vertices=[],normals=[],uvs=[],highIndices=[],lowIndices=[];
    const hasDetail=meshes.some(mesh=>mesh.geometry.userData.detail);
    let vertexOffset=0,highPixels=0,lowPixels=0;
    for(const mesh of meshes){
      mesh.updateMatrix();
      const source=mesh.geometry,g=!hasDetail&&source.index?source.toNonIndexed():source.clone();g.applyMatrix4(mesh.matrix);
      const count=g.getAttribute('position').count;
      vertices.push(g.getAttribute('position').array);normals.push(g.getAttribute('normal').array);
      uvs.push(g.getAttribute('uv')?.array||new Float32Array(count*2));
      if(hasDetail){
        const detail=source.userData.detail;
        const fixed={start:source.drawRange.start,count:Math.min(source.drawRange.count,(source.index?.count??count)-source.drawRange.start)};
        for(const [target,range]of [[highIndices,detail?.high||fixed],[lowIndices,detail?.low||fixed]])
          for(let i=range.start;i<range.start+range.count;i++)target.push((source.index?source.index.getX(i):i)+vertexOffset);
        if(detail){highPixels=Math.max(highPixels,detail.highPixels);lowPixels=Math.max(lowPixels,detail.lowPixels);}
        vertexOffset+=count;
      }
      g.dispose();
    }
    const join=arrays=>{const a=new Float32Array(arrays.reduce((n,p)=>n+p.length,0));let o=0;for(const p of arrays){a.set(p,o);o+=p.length;}return a;};
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(join(vertices),3));
    geo.setAttribute('normal',new THREE.BufferAttribute(join(normals),3));geo.setAttribute('uv',new THREE.BufferAttribute(join(uvs),2));
    if(hasDetail){
      const Index=vertexOffset>65535?Uint32Array:Uint16Array,indices=new Index(highIndices.length+lowIndices.length);
      indices.set(highIndices);indices.set(lowIndices,highIndices.length);geo.setIndex(new THREE.BufferAttribute(indices,1));
      geo.userData.detail={high:{start:0,count:highIndices.length},low:{start:highIndices.length,count:lowIndices.length},highPixels,lowPixels};
      geo.setDrawRange(0,highIndices.length);geo.computeBoundingBox();geo.computeBoundingSphere();
    }
    const merged=new THREE.Mesh(geo,meshes[0].material);
    merged.castShadow=meshes[0].castShadow;merged.receiveShadow=meshes[0].receiveShadow;group.add(merged);
    meshes.forEach(m=>group.remove(m));
  }
}
