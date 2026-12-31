import * as THREE from 'three';

// Boot sole contact shadows extracted from app.js so the god module only
// wires scene, input and scheduling. Behaviour is unchanged: each patch
// follows its sole, fades with sole height, and disappears once the
// transform passes the support window.

export function createBootContacts(scene,contact,legs,tight=false){
  const contacts=legs.map(leg=>{
    const patch=contact.clone();
    patch.name='sole-contact-'+leg.side;
    patch.material=contact.material.clone();
    patch.renderOrder=1;
    scene.add(patch);
    return {sole:leg.sole,patch};
  });
  const soleCenter=new THREE.Vector3(),soleTip=new THREE.Vector3();
  return {
    update(progress){
      const support=1-THREE.MathUtils.smoothstep(progress,.25,.58);
      for(const {sole,patch} of contacts){
        patch.visible=support>0;
        if(!patch.visible)continue;
        sole.getWorldPosition(soleCenter);
        sole.localToWorld(soleTip.set(0,0,1)).sub(soleCenter);
        const height=Math.max(0,soleCenter.y-.0325);
        patch.material.opacity=support*(tight?.88:.78)*(1-THREE.MathUtils.smoothstep(height,.015,.47));
        patch.position.set(soleCenter.x,.004,soleCenter.z);
        patch.rotation.z=-Math.atan2(soleTip.x,soleTip.z);
        // tight（glb 精模）：脚底短而紧的接触阴影（建议 07）。
        patch.scale.set((tight?.23:.30)+height*.16,(tight?.42:.55)+height*.18,1);
      }
    }
  };
}
