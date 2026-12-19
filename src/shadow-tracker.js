// Shadow-caster change tracking extracted from app.js so the god module
// only wires scene, input and scheduling. Behaviour is unchanged: the
// shadow map re-renders only when a tracked caster moved or toggled
// visibility, or when markDirty() was called since the last check.

export function createShadowTracker(){
  const tracked=[];
  let dirty=true;
  function track(object){
    tracked.push({object,elements:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],visible:object.visible});
  }
  return {
    track,
    trackCasters(group){
      group.traverse(object=>{if(object.isMesh && object.castShadow)track(object);});
    },
    markDirty(){dirty=true;},
    changed(){
      let changed=dirty;dirty=false;
      for(const previous of tracked){
        const {object}=previous;
        const elements=object.matrixWorld.elements,stored=previous.elements;
        let moved=object.visible!==previous.visible;
        for(let i=0;!moved && i<16;i++)moved=Math.abs(elements[i]-stored[i])>1e-8;
        if(moved){
          for(let i=0;i<16;i++)stored[i]=elements[i];
          previous.visible=object.visible;
          changed=true;
        }
      }
      return changed;
    }
  };
}
