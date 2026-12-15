// Coordinates are metres, with local +Z pointing out of the front of the trailer.
import {tractorSpec, cargoEnvelope} from './vehicle-specs.js';
export const tractor = tractorSpec;
export const trailer = cargoEnvelope;
const bay = { halfWidth: 1.08, rear: -5.4, front: .4 };
const base = {
  id: 'straight', version: 2, name: '直线交付', recordName: '场内牵引交付',
  tractor, skin: { brand: 'Prime', company: 'M O T O R   F R E I G H T', stripe: '#263d53' },
  pickup: { x: 0, y: 0, z: -4, yaw: 0 }, delivery: { x: 0, y: 0, z: 20, yaw: 0 },
  bay, limits: { meters: 1.2, degrees: 15 }, obstacles: [],
  directions: '沿中央通道前进，提前减速，将整节货厢停入绿色轮廓。'
};
const corner = {
  ...base, id: 'turn', version: 1, name: '90° 转弯交付', recordName: '转弯场地交付',
  skin: { brand: 'Yard', company: 'D E M O   /   9 0', stripe: '#376357',
    logo: './assets/demos/yard-mark.png' },
  delivery: { x: 20, y: 0, z: 14, yaw: Math.PI / 2 },
  obstacles: [{ x: 4, z: 8, radius: .48, name: '内侧防撞柱' }],
  directions: '沿通道前进，绕过黄柱向左转入横向车位。沿箭头摆正车厢，四角入线后停车。'
};
export const scenarios = [base, corner];
export function getScenario(id) { return scenarios.find(route => route.id === id) ?? base; }

export function docking(route, s) {
  const target = route.delivery, dx = s.pinX - target.x, dz = s.pinZ - target.z;
  const localX = dx * Math.cos(target.yaw) - dz * Math.sin(target.yaw);
  const localZ = dx * Math.sin(target.yaw) + dz * Math.cos(target.yaw);
  const yaw = s.pinYaw - target.yaw, sin = Math.sin(yaw), cos = Math.cos(yaw);
  let excess = 0, corner = '';
  for (const x of [-trailer.halfWidth, trailer.halfWidth]) {
    for (const z of [trailer.rear, trailer.front]) {
      const bx = localX + x*cos + z*sin, bz = localZ - x*sin + z*cos;
      const over = Math.max(Math.abs(bx)-route.bay.halfWidth, bz-route.bay.front, route.bay.rear-bz);
      if (over > excess) { excess = over; corner = (z < 0 ? '厢尾' : '厢头') + (x < 0 ? '右角' : '左角'); }
    }
  }
  return { offsetMeters: Math.hypot(dx,dz), headingDegrees: Math.abs(Math.atan2(sin,cos))*180/Math.PI,
    inside: excess <= 1e-8, excess, corner };
}

export function touchedPost(route, pose, bounds) {
  const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
  for (const post of route.obstacles) {
    const dx = post.x-pose.x, dz = post.z-pose.z;
    const x = dx*cos-dz*sin, z = dx*sin+dz*cos;
    const distance = Math.hypot(Math.max(0,Math.abs(x)-bounds.halfWidth), Math.max(0,bounds.rear-z,z-bounds.front));
    if (distance <= post.radius) return post.name;
  }
  return '';
}
