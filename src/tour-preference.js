// Tour preference storage extracted from app.js so the god module only
// wires scene, input and scheduling. Storage key and payload are unchanged;
// any storage failure reports through onUnavailable, as before.

const tourKey='three-home:tour:v1';

export function createTourPreference(win,onUnavailable){
  let preference='';
  try{
    const saved=JSON.parse(win.localStorage.getItem(tourKey));
    if(saved?.version===1 && ['skipped','complete'].includes(saved.status))preference=saved.status;
  }catch{onUnavailable();}
  return {
    get value(){return preference;},
    save(status){
      preference=status;
      try{win.localStorage.setItem(tourKey,JSON.stringify({version:1,status}));}
      catch{onUnavailable();}
    }
  };
}
