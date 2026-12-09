import * as THREE from 'three';
import { jobRoute } from './experience.js';

export function createYard(scene) {
  let group;
  function show() {
    if (group) { group.visible = true; return; }
    group = new THREE.Group(); group.name = 'yard-job-markers';
    const marks = [];
    for (const [position, color] of [[jobRoute.pickup, '#d2ac69'], [jobRoute.delivery, '#88bbad']]) {
      const { x, z } = position;
      for (const side of [-1, 1]) marks.push([x + side * 1.08, z - 2.5, .055, 5.8, 0, color]);
      for (const end of [.4, -5.4]) marks.push([x, z + end, 2.2, .055, 0, color]);
      marks.push([x, z, .6, .055, 0, color], [x, z, .055, .6, 0, color]);
      marks.push([x, z + 1.25, .06, 1.1, 0, color]);
      for (const side of [-1, 1]) marks.push([x + side * .18, z + 1.53, .06, .55, side * -.72, color]);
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
