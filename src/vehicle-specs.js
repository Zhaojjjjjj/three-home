// Shared vehicle geometry and conservative envelopes (metres, local +Z is forward).
// cargoGeometryBounds is the measured closed-model AABB; clearances are deliberate
// scenario tolerances, not additional visible cargo geometry.
export const tractorSpec = Object.freeze({model:'6×4 牵引车',wheelbase:2.45});

export const cargoConstruction = Object.freeze({
  front:.235,
  rear:-5.21,
  floor:.802,
  roof:2.15,
  axle:-4.13,
  wheelRadius:.213
});

export const cargoGeometryBounds = Object.freeze({halfWidth:.7035,rear:-5.304,front:.2505});
export const cargoEnvelopeClearance = Object.freeze({side:.0015,rear:.001,front:.0005});
export const cargoEnvelope = Object.freeze({
  halfWidth:Number((cargoGeometryBounds.halfWidth+cargoEnvelopeClearance.side).toFixed(4)),
  rear:Number((cargoGeometryBounds.rear-cargoEnvelopeClearance.rear).toFixed(4)),
  front:Number((cargoGeometryBounds.front+cargoEnvelopeClearance.front).toFixed(4))
});
