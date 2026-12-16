import * as THREE from 'three';

// Pure camera framing helpers extracted from app.js so the god module
// only wires scene, input and scheduling. Behaviour is unchanged.

export function poseChanged(before,after){
  return before.some((value,index)=>Math.abs(value-after[index])>1e-4);
}

// Distance at which `bounds` fits the camera frustum along `direction`,
// with the same 1.15 headroom factor the inline version used.
export function fitBoundsDistance(camera,bounds,direction,unitY){
  if(!camera.aspect || !Number.isFinite(camera.aspect))return 0;
  const half=bounds.getSize(new THREE.Vector3()).multiplyScalar(.5),slope=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
  const right=unitY.clone().cross(direction).normalize(),up=direction.clone().cross(right);
  let distance=0;
  for(const width of [-half.x,half.x])for(const height of [-half.y,half.y])for(const depth of [-half.z,half.z]){
    const corner=new THREE.Vector3(width,height,depth);
    distance=Math.max(distance,corner.dot(direction)+Math.max(Math.abs(corner.dot(up)),Math.abs(corner.dot(right))/camera.aspect)*1.15/slope);
  }
  return distance;
}
