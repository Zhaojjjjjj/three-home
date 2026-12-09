import {getScenario, docking} from './scenarios.js';

const defaultRoute = getScenario();
export const jobRoute = Object.freeze({
  pickup: defaultRoute.pickup, delivery: defaultRoute.delivery, yaw: defaultRoute.delivery.yaw
});
export const deliveryLimits = defaultRoute.limits;

const onRoad = snapshot => snapshot.transform === 1 && snapshot.transformTarget === 1;
const stopped = snapshot => Math.abs(snapshot.velocity) <= .015;

export function createExperience(route = getScenario()) {
  function atDelivery(s) {
    if (!s.introduced || !onRoad(s) || !stopped(s) || s.doorsBusy) return false;
    const geometry = docking(route, s);
    return geometry.inside && geometry.offsetMeters <= route.limits.meters && geometry.headingDegrees <= route.limits.degrees;
  }
  let mode = 'free', phase = '', observation = 0, originX = 0, originZ = 0, lastX = 0, lastZ = 0;

  let acquired = false, parked = 0, unloading = false, waiting = false, coupling = null;

  let deliveryRecord = null, collision = null;

  function reset() {
    deliveryRecord = null; collision = null;
    mode = 'free'; phase = ''; acquired = false; parked = 0; unloading = false; waiting = false; coupling = null;
  }
  function startTour(snapshot) {
    reset(); mode = 'tour'; phase = 'observe'; observation = snapshot.observation;
  }
  function startJob(snapshot) {
    reset(); mode = 'job'; phase = onRoad(snapshot) ? 'pickup' : 'transform';
  }
  function recordCoupling(before, after) {
    if (mode !== 'job' || phase === 'complete' || !before.eligible || !after.eligible) return;
    if (!before.attached && after.attached && !after.lowering) {
      const aligned = before.introduced && onRoad(before) && stopped(before) && !before.doorsBusy &&
        !before.lowering && before.aligned && before.distance < .16 && Math.abs(before.yawError) < .31;
      coupling = { attach: true, qualified: aligned };
    } else if (before.attached && !before.lowering && after.lowering) {
      coupling = { attach: false, qualified: phase === 'unload' && parked >= .5 - 1e-9 && atDelivery(before) };
    }
  }
  function updateJob(dt, snapshot) {
    waiting = false;
    if (!snapshot.eligible) { parked = 0; unloading = false; coupling = null; return; }
    if (phase === 'complete' || phase === 'obstructed') return;
    if (snapshot.obstacle) {
      collision = Object.freeze({obstacle:snapshot.obstacle, part:snapshot.contactPart, phase});
      phase = 'obstructed';
      return;
    }
    if (coupling) {
      if (coupling.attach) {
        acquired = coupling.qualified && snapshot.attached && !snapshot.lowering;
        parked = 0; unloading = false;
      } else unloading = coupling.qualified;
      coupling = null;
    }
    if (!acquired) { phase = onRoad(snapshot) ? 'pickup' : 'transform'; return; }
    if (!snapshot.attached || snapshot.lowering) {
      parked = 0;
      if (!unloading || !atDelivery(snapshot)) { unloading = false; phase = 'recover'; }
      else if (snapshot.lowering) phase = 'lowering';
      else {
        phase = 'complete';
        deliveryRecord = Object.freeze(docking(route, snapshot));
      }
      return;
    }
    unloading = false;
    if (!atDelivery(snapshot)) { parked = 0; phase = 'transport'; return; }
    parked = Math.min(.5, parked + Math.max(0, dt));
    waiting = parked < .5 - 1e-9;
    phase = waiting ? 'park' : 'unload';
  }
  function update(dt, snapshot) {
    if (mode === 'job') { updateJob(dt, snapshot); return; }
    if (mode !== 'tour') return;
    if (phase === 'drive') {
      if (!snapshot.eligible || !onRoad(snapshot)) {
        originX += snapshot.x - lastX; originZ += snapshot.z - lastZ;
      }
      lastX = snapshot.x; lastZ = snapshot.z;
    }
    if (!snapshot.eligible) return;
    if (phase === 'observe' && snapshot.observation > observation) phase = 'transform';
    if (phase === 'transform' && onRoad(snapshot)) {
      phase = 'drive'; originX = lastX = snapshot.x; originZ = lastZ = snapshot.z;
    }
    if (phase === 'drive' && onRoad(snapshot) && Math.hypot(snapshot.x - originX, snapshot.z - originZ) >= 3)
      phase = 'complete';
  }
  return {
    startTour, skipTour: reset, startJob, recordCoupling, reset, update,
    inspect: () => ({mode, phase}),
    get collision() { return collision; },
    get deliveryRecord() { return deliveryRecord; },
    get needsTick() { return waiting; }
  };
}
