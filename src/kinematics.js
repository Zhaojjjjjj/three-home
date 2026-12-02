import * as THREE from 'three';

export const clamp=THREE.MathUtils.clamp;
export const mix=THREE.MathUtils.lerp;
export function ease(t){t=clamp(t,0,1);return t*t*t*(t*(t*6-15)+10);}
export function span(a,b,t){return ease((t-a)/(b-a));}
export const v3=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
export const quat=(x=0,y=0,z=0,order='XYZ')=>new THREE.Quaternion().setFromEuler(new THREE.Euler(x,y,z,order));

// Analytic two-link IK with a knee pole. Both link lengths are immutable.
// The knee flexes about local +X; the hip basis orients that hinge plane.
export function solveLeg(hips,leg,target,pole,footOrientation){
  hips.updateWorldMatrix(true,false);
  const hipWorld=hips.localToWorld(leg.hip.position.clone());
  const delta=target.clone().sub(hipWorld),actualDistance=delta.length();
  const distance=clamp(actualDistance,Math.abs(leg.L1-leg.L2)+1e-5,leg.L1+leg.L2-1e-6);
  const axis=delta.normalize();
  const bend=pole.clone().sub(hipWorld);bend.addScaledVector(axis,-bend.dot(axis));
  if(bend.lengthSq()<1e-9)bend.set(0,0,1).addScaledVector(axis,-axis.z);
  bend.normalize();
  const along=(leg.L1*leg.L1-leg.L2*leg.L2+distance*distance)/(2*distance);
  const height=Math.sqrt(Math.max(0,leg.L1*leg.L1-along*along));
  const first=axis.clone().multiplyScalar(along).addScaledVector(bend,height).normalize();
  const x=bend.clone().cross(axis).normalize(),y=first.clone().negate(),z=x.clone().cross(y).normalize();
  const worldHipQ=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
  const parentQ=hips.getWorldQuaternion(new THREE.Quaternion());
  leg.hip.quaternion.copy(parentQ.invert().multiply(worldHipQ));
  const knee=Math.acos(clamp((distance*distance-leg.L1*leg.L1-leg.L2*leg.L2)/(2*leg.L1*leg.L2),-1,1));
  leg.knee.rotation.set(knee,0,0);
  leg.knee.updateWorldMatrix(true,false);
  leg.foot.quaternion.copy(leg.knee.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(footOrientation));
  leg.foot.updateWorldMatrix(true,true);
  return {reachError:leg.foot.getWorldPosition(v3()).distanceTo(target),knee,requestedDistance:actualDistance};
}

// A sole spans z=-.20 .. +.40, with bottom y=-.08. Roll around the
// heel/forefoot while retaining the planted sole reference in world space.
export function footFrame(reference,yaw,pitch=0,clearance=0){
  const yawQ=quat(0,yaw,0),q=yawQ.clone().multiply(quat(pitch,0,0));
  const pivot=pitch>=0?.40:-.20;
  const contact=v3(0,0,pivot).applyQuaternion(yawQ).add(reference);
  const position=contact.sub(v3(0,-.08,pivot).applyQuaternion(q));
  position.y+=clearance;
  return {position,quaternion:q};
}
