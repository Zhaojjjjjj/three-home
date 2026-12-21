// Camera preset directions extracted from app.js so the god module only
// wires scene, input and scheduling. Values are the raw (unnormalized)
// direction vectors; app.js builds and normalizes THREE.Vector3s from
// them exactly as before.

const robotDirections={
  front:[0,.08,1],
  side:[1,.105,.008],
  back:[-.69,.18,-1],
  head:[.32,.06,1],
};
const overallDirection=[.52,.11,1];
const overallTruckDirection=[1.22,.43,1];

export function viewDirections(view){
  const robot=robotDirections[view]??overallDirection;
  return {robot:[...robot],truck:view==='overall'?[...overallTruckDirection]:[...robot]};
}

export const pickupDirection=[1.22,.62,1];
export const cabDirection=[.88,.24,1];
export const cargoDirection=[-.48,.22,-1];
