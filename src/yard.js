import * as THREE from 'three';
import { getScenario } from './scenarios.js';

export function createYard(scene, route = getScenario()) {
  let group;
  function show() {
    if (group) { group.visible = true; return; }
    group = new THREE.Group(); group.name = 'yard-job-markers';
    const marks = [];
    for (const [position, color] of [[route.pickup, '#d2ac69'], [route.delivery, '#88bbad']]) {
      const {x, z, yaw} = position;
      const {halfWidth, front, rear} = route.bay;
      function mark(localX, localZ, width, length, angle = 0) {
        marks.push([x + localX*Math.cos(yaw) + localZ*Math.sin(yaw),
          z - localX*Math.sin(yaw) + localZ*Math.cos(yaw), width, length, yaw + angle, color]);
      }
      for (const side of [-1, 1]) {
        mark(side*halfWidth, (rear+front)/2, .055, front-rear);
        mark(side*.18, 1.53, .06, .55, side*-.72);
      }
      for (const end of [front,rear]) mark(0,end,2*halfWidth+.055,.055);
      mark(0,0,.6,.055); mark(0,0,.055,.6); mark(0,1.25,.06,1.1);
    }
    for (const post of route.obstacles) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(post.radius,post.radius,1.3,16),
        new THREE.MeshStandardMaterial({color:'#e5ae36',roughness:.65}));
      mesh.position.set(post.x,.65,post.z); mesh.name=post.name; group.add(mesh);
    }
    const geometry = new THREE.PlaneGeometry().rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    const mesh = new THREE.InstancedMesh(geometry, material, marks.length), dummy = new THREE.Object3D();
    mesh.name = 'yard-docking-outlines';
    for (let i = 0; i < marks.length; i++) {
      const [x, z, width, depth, yaw, color] = marks[i];
      dummy.position.set(x, .006, z); dummy.rotation.y = yaw; dummy.scale.set(width, 1, depth); dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix); mesh.setColorAt(i, new THREE.Color(color));
    }
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingBox(); mesh.computeBoundingSphere(); group.add(mesh); scene.add(group);
  }
  return { show, hide() { if (group) group.visible = false; } };
}
