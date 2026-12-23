// Experience snapshot shaping extracted from app.js: the base pose snapshot
// always sent to the experience state machine, plus the job-mode coupling
// fields merged in when a job is running. Pure; gathering the live values
// (root pose, freight state, hitch world position) stays in app.js.

export function buildExperienceSnapshot(base,job){
  const snapshot={transform:base.transform,transformTarget:base.transformTarget,x:base.x,z:base.z,
    yaw:base.yaw,velocity:base.velocity,observation:base.observation,eligible:base.eligible};
  if(!job)return snapshot;
  return {...snapshot,obstacle:'',...job.obstacleContact,introduced:job.introduced,attached:job.attached,lowering:job.lowering,
    doorsBusy:job.doorsBusy,pinX:job.pinX,pinZ:job.pinZ,pinYaw:job.pinYaw,
    hitchX:job.hitchX,hitchZ:job.hitchZ,distance:job.distance,yawError:job.yawError,aligned:job.aligned};
}
