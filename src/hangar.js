import * as THREE from 'three';
import {canvasTexture} from './surfaces.js';

const BAY=20,CELLS=13,FLOOR_SIZE=360,CUTAWAY_MARGIN=.025;
const INVALID=-2147483648;
const concreteTexture=()=>canvasTexture(512,512,(context,width,height)=>{
  const pixels=context.createImageData(width,height),coarse=Array.from({length:16*16},()=>0),data=pixels.data;
  let seed=1937;
  const random=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646;};
  for(let i=0;i<coarse.length;i++)coarse[i]=random();
  const smooth=value=>value*value*(3-2*value);
  const sample=(x,y)=>{
    x=((x%16)+16)%16;y=((y%16)+16)%16;
    const x0=Math.floor(x),y0=Math.floor(y),x1=(x0+1)%16,y1=(y0+1)%16;
    const tx=smooth(x-x0),ty=smooth(y-y0);
    const a=coarse[y0*16+x0]*(1-tx)+coarse[y0*16+x1]*tx;
    const b=coarse[y1*16+x0]*(1-tx)+coarse[y1*16+x1]*tx;
    return a*(1-ty)+b*ty;
  };
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const noise=(sample(x/width*16,y/height*16)-.5)*12+(random()-.5)*14;
    const value=Math.round(133+noise),index=(y*width+x)*4;
    data[index]=Math.max(0,Math.min(255,value+3));
    data[index+1]=Math.max(0,Math.min(255,value+2));
    data[index+2]=Math.max(0,Math.min(255,value-3));data[index+3]=255;
  }
  context.putImageData(pixels,0,0);
},true);

function positiveModulo(value,modulo){return(value%modulo+modulo)%modulo;}
function variantIndex(x,z,count){
  let hash=Math.imul(x,73856093)^Math.imul(z,19349663);
  hash=Math.imul(hash^(hash>>>13),1274126177);
  return(hash>>>0)%count;
}

function instancePool(parent,name,geometry,material,count,slotWidth,slotDepth,palette,preserveBase=false){
  const mesh=new THREE.InstancedMesh(geometry,material,count);
  mesh.name=name;mesh.castShadow=false;mesh.receiveShadow=false;
  const colors=palette.map(color=>new THREE.Color(color));
  const cache={x:new Int32Array(count).fill(INVALID),z:new Int32Array(count).fill(INVALID)};
  const baseMatrices=preserveBase?new Float32Array(count*16):null;
  const cutaway=preserveBase?new Uint8Array(count):null;
  parent.add(mesh);
  return {mesh,cache,colors,slotWidth,slotDepth,baseMatrices,cutaway};
}

export function createHangar(scene){
  const worldColor=new THREE.Color('#414240');
  scene.background=worldColor;
  const fog=new THREE.Fog(worldColor,40,72);
  scene.fog=fog;

  const floorMap=concreteTexture();
  floorMap.wrapS=floorMap.wrapT=THREE.RepeatWrapping;
  floorMap.repeat.set(FLOOR_SIZE/5,FLOOR_SIZE/5);
  floorMap.anisotropy=8;floorMap.needsUpdate=true;
  const floorMaterial=new THREE.MeshStandardMaterial({map:floorMap,roughness:.96,metalness:.01});
  floorMaterial.name='warehouse-floor';
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(FLOOR_SIZE,FLOOR_SIZE),floorMaterial);
  floor.name='world-floor';floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;floor.renderOrder=-1;scene.add(floor);

  const structure=new THREE.Group();structure.name='hangar-structure';scene.add(structure);
  const metal=new THREE.MeshStandardMaterial({color:'#667076',metalness:.62,roughness:.58,envMapIntensity:.68});
  const darkMetal=new THREE.MeshStandardMaterial({color:'#454c50',metalness:.48,roughness:.7,envMapIntensity:.55});
  const roofMaterial=new THREE.MeshStandardMaterial({color:'#777973',emissive:'#383a36',emissiveIntensity:.4,metalness:.08,roughness:.92,envMapIntensity:.4});
  const lightMaterial=new THREE.MeshStandardMaterial({color:'#cfba8f',emissive:'#d8bc83',emissiveIntensity:.28,roughness:.72,metalness:.08});
  const pools=[];
  const columns=instancePool(structure,'hangar-columns',new THREE.BoxGeometry(.52,10.3,.52),metal,(CELLS+1)**2,CELLS+1,CELLS+1,['#626d73','#6d777b','#59656b'],true);
  pools.push(columns);
  pools.push(instancePool(structure,'hangar-crossbeams',new THREE.BoxGeometry(BAY,.38,.42),metal,CELLS*(CELLS+1),CELLS,CELLS+1,['#5b656a','#667176','#525e64']));
  pools.push(instancePool(structure,'hangar-longitudinal-beams',new THREE.BoxGeometry(.42,.38,BAY),darkMetal,(CELLS+1)*CELLS,CELLS+1,CELLS,['#444c51','#4e565a','#41494e']));
  // The ceiling is visible indoors but cuts away for overhead inspection orbits.
  pools.push(instancePool(structure,'hangar-roof-panels',new THREE.PlaneGeometry(BAY+.04,BAY+.04).rotateX(Math.PI/2),roofMaterial,CELLS*CELLS,CELLS,CELLS,['#777971','#81817a','#72736e']));
  pools.push(instancePool(structure,'hangar-lights',new THREE.BoxGeometry(2.4,.09,.62),lightMaterial,CELLS*CELLS,CELLS,CELLS,['#d3bd94','#c6b28c','#ddc79d']));

  const dummy=new THREE.Object3D();
  let centerX=INVALID,centerZ=INVALID;
  function write(pool,cellX,cellZ,x,y,z,variantOffset=0){
    const slotX=positiveModulo(cellX,pool.slotWidth),slotZ=positiveModulo(cellZ,pool.slotDepth);
    const slot=slotX*pool.slotDepth+slotZ;
    if(pool.cache.x[slot]===cellX&&pool.cache.z[slot]===cellZ)return false;
    pool.cache.x[slot]=cellX;pool.cache.z[slot]=cellZ;
    dummy.position.set(x+BAY/2,y,z+BAY/2);dummy.rotation.set(0,0,0);dummy.scale.set(1,1,1);dummy.updateMatrix();
    pool.mesh.setMatrixAt(slot,dummy.matrix);
    if(pool.baseMatrices){
      pool.baseMatrices.set(dummy.matrix.elements,slot*16);
      pool.cutaway[slot]=0;
    }
    pool.mesh.setColorAt(slot,pool.colors[(variantIndex(cellX,cellZ,pool.colors.length)+variantOffset)%pool.colors.length]);
    return true;
  }
  const columnBounds=new THREE.Box3();
  const columnMatrix=new THREE.Matrix4(),columnMin=new THREE.Vector3(),columnMax=new THREE.Vector3();
  const subjectCorners=Array.from({length:8},()=>new THREE.Vector3());
  const columnCorners=Array.from({length:8},()=>new THREE.Vector3());
  const projectionPoint=new THREE.Vector3(),projectionDepths=new Float32Array(8);
  const boxEdges=[[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]];
  const subjectProjection={minX:0,maxX:0,minY:0,maxY:0,minDepth:0,maxDepth:0};
  const columnProjection={minX:0,maxX:0,minY:0,maxY:0,minDepth:0,maxDepth:0};
  function includeProjected(point,depth,camera,result){
    projectionPoint.copy(point).applyMatrix4(camera.projectionMatrix);
    if(!Number.isFinite(projectionPoint.x)||!Number.isFinite(projectionPoint.y))return false;
    result.minX=Math.min(result.minX,projectionPoint.x);result.maxX=Math.max(result.maxX,projectionPoint.x);
    result.minY=Math.min(result.minY,projectionPoint.y);result.maxY=Math.max(result.maxY,projectionPoint.y);
    result.minDepth=Math.min(result.minDepth,depth);result.maxDepth=Math.max(result.maxDepth,depth);
    return true;
  }
  // Clip bounds at the near plane so a close foreground column still projects correctly.
  function projectBounds(min,max,camera,points,result){
    result.minX=result.minY=result.minDepth=Infinity;
    result.maxX=result.maxY=result.maxDepth=-Infinity;
    const depths=projectionDepths;
    let projected=0;
    for(let bits=0;bits<8;bits++){
      const point=points[bits].set(bits&1?max.x:min.x,bits&2?max.y:min.y,bits&4?max.z:min.z)
        .applyMatrix4(camera.matrixWorldInverse);
      const depth=-point.z;depths[bits]=depth;
      if(Number.isFinite(depth)&&depth>camera.near&&includeProjected(point,depth,camera,result))projected++;
    }
    for(let edgeIndex=0;edgeIndex<boxEdges.length;edgeIndex++){
      const edge=boxEdges[edgeIndex],a=edge[0],b=edge[1],da=depths[a],db=depths[b];
      if(!Number.isFinite(da)||!Number.isFinite(db)||(da>camera.near)===(db>camera.near))continue;
      const clippedDepth=camera.near+Math.max(1e-6,camera.near*1e-4);
      const t=THREE.MathUtils.clamp((clippedDepth-da)/(db-da),0,1);
      projectionPoint.copy(points[a]).lerp(points[b],t);
      const depth=-projectionPoint.z;
      if(depth>camera.near&&includeProjected(projectionPoint,depth,camera,result))projected++;
    }
    return projected>0;
  }
  function updateColumnCutaway(camera,subjectBounds){
    camera.updateMatrixWorld();
    const targetVisible=subjectBounds&&!subjectBounds.isEmpty()&&
      projectBounds(subjectBounds.min,subjectBounds.max,camera,subjectCorners,subjectProjection);
    let changed=false;
    for(let slot=0;slot<columns.mesh.count;slot++){
      if(columns.cache.x[slot]===INVALID)continue;
      const offset=slot*16,base=columns.baseMatrices;
      columnMin.set(base[offset+12]-.26,0,base[offset+14]-.26);
      columnMax.set(base[offset+12]+.26,10.3,base[offset+14]+.26);
      const canProject=targetVisible&&projectBounds(columnMin,columnMax,camera,columnCorners,columnProjection);
      const margin=columns.cutaway[slot]?CUTAWAY_MARGIN:0;
      const overlaps=canProject&&columnProjection.minDepth<subjectProjection.maxDepth&&
        columnProjection.maxX>subjectProjection.minX-margin&&
        columnProjection.minX<subjectProjection.maxX+margin&&
        columnProjection.maxY>subjectProjection.minY-margin&&
        columnProjection.minY<subjectProjection.maxY+margin;
      columnBounds.set(columnMin,columnMax);
      const nearLens=columnBounds.distanceToPoint(camera.position)<(columns.cutaway[slot] ? .8 : .55);
      const hide=nearLens||!!overlaps;
      if(hide===!!columns.cutaway[slot])continue;
      columns.cutaway[slot]=hide?1:0;
      if(hide){
        columnMatrix.makeScale(0,0,0);
        columnMatrix.setPosition(base[offset+12],base[offset+13],base[offset+14]);
      }else columnMatrix.fromArray(base,offset);
      columns.mesh.setMatrixAt(slot,columnMatrix);changed=true;
    }
    if(changed)columns.mesh.instanceMatrix.needsUpdate=true;
    return changed;
  }
  function update(camera,subjectBounds){
    const nextX=Math.floor(camera.position.x/BAY)-Math.floor(CELLS/2);
    const nextZ=Math.floor(camera.position.z/BAY)-Math.floor(CELLS/2);
    const snappedX=(Math.floor(camera.position.x/BAY)+.5)*BAY;
    const snappedZ=(Math.floor(camera.position.z/BAY)+.5)*BAY;
    if(floor.position.x!==snappedX||floor.position.z!==snappedZ){
      floor.position.set(snappedX,0,snappedZ);
      floorMap.offset.set(0,0);
    }
    const halfAngle=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
    const far=Math.min(72,100/Math.sqrt(1+halfAngle*halfAngle*(1+camera.aspect*camera.aspect)));
    fog.near=Math.min(40,far*.56);
    fog.far=far;
    let changed=false;
    if(nextX!==centerX||nextZ!==centerZ){
      centerX=nextX;centerZ=nextZ;
      for(let x=nextX;x<nextX+CELLS;x++)for(let z=nextZ;z<nextZ+CELLS;z++){
        const mx=(x+.5)*BAY,mz=(z+.5)*BAY;
        changed=write(pools[3],x,z,mx,10.36,mz)||changed;
        changed=write(pools[4],x,z,mx,10.20,mz)||changed;
      }
      for(let x=nextX;x<=nextX+CELLS;x++)for(let z=nextZ;z<=nextZ+CELLS;z++)
        changed=write(pools[0],x,z,x*BAY,5.15,z*BAY)||changed;
      for(let x=nextX;x<nextX+CELLS;x++)for(let z=nextZ;z<=nextZ+CELLS;z++)
        changed=write(pools[1],x,z,(x+.5)*BAY,10.05,z*BAY)||changed;
      for(let x=nextX;x<=nextX+CELLS;x++)for(let z=nextZ;z<nextZ+CELLS;z++)
        changed=write(pools[2],x,z,x*BAY,10.05,(z+.5)*BAY)||changed;
    }
    const cutawayChanged=updateColumnCutaway(camera,subjectBounds);
    if(changed)for(const pool of pools){
      pool.mesh.instanceMatrix.needsUpdate=true;
      if(pool.mesh.instanceColor)pool.mesh.instanceColor.needsUpdate=true;
      pool.mesh.computeBoundingBox();
      pool.mesh.computeBoundingSphere();
    }
    else if(cutawayChanged){columns.mesh.computeBoundingBox();columns.mesh.computeBoundingSphere();}
  }
  return {update};
}
