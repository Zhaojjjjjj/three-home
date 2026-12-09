import * as THREE from 'three';

// Geometry is shared: one close visible use keeps every use at high detail.
// Only the prebuilt index interval changes; meshes and instance counts stay put.
export function createDetail(scene) {
  const uses = new Map();
  const frustum = new THREE.Frustum(), projection = new THREE.Matrix4();
  const instance = new THREE.Matrix4(), world = new THREE.Matrix4();
  const sphere = new THREE.Sphere(), viewCenter = new THREE.Vector3();

  function refresh() {
    uses.clear();
    scene.traverse(object => {
      if (!object.isMesh || !object.geometry?.userData.detail) return;
      const geometry = object.geometry;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      if (!uses.has(geometry)) uses.set(geometry, []);
      uses.get(geometry).push(object);
    });
  }

  function visible(object, camera) {
    if (!object.layers.test(camera.layers)) return false;
    for (let ancestor = object; ancestor; ancestor = ancestor.parent)
      if (!ancestor.visible) return false;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    return materials.some(material => material.visible);
  }

  // viewportHeight is the canvas height in CSS pixels, independent of DPR.
  function update(camera, viewportHeight, worldMatricesCurrent = false) {
    if (!(Number.isFinite(viewportHeight) && viewportHeight > 0))
      throw new Error(`Detail viewportHeight must be positive, received ${viewportHeight}`);
    if (!worldMatricesCurrent) scene.updateWorldMatrix(true, true);
    camera.updateWorldMatrix(true, false);
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
    const pixelsPerUnit = Math.abs(camera.projectionMatrix.elements[5]) * viewportHeight;
    let changed = false;

    function projectedSize(geometry, matrix) {
      sphere.copy(geometry.boundingSphere).applyMatrix4(matrix);
      // Test each use/instance, not an aggregate sphere spanning offscreen uses.
      if (!frustum.intersectsSphere(sphere)) return 0;
      if (camera.isOrthographicCamera) return sphere.radius * pixelsPerUnit;
      viewCenter.copy(sphere.center).applyMatrix4(camera.matrixWorldInverse);
      // The nearest depth gives a conservative diameter, including close-ups
      // intersecting the near plane, rather than underestimating edge-on uses.
      const depth = Math.max(camera.near, -viewCenter.z - sphere.radius);
      return sphere.radius * pixelsPerUnit / depth;
    }

    for (const [geometry, objects] of uses) {
      const detail = geometry.userData.detail;
      let largest = 0;
      for (const object of objects) {
        if (!visible(object, camera)) continue;
        if (object.isInstancedMesh) {
          for (let i = 0; i < object.count; i++) {
            object.getMatrixAt(i, instance);
            world.multiplyMatrices(object.matrixWorld, instance);
            largest = Math.max(largest, projectedSize(geometry, world));
          }
        } else largest = Math.max(largest, projectedSize(geometry, object.matrixWorld));
      }
      const wasLow = geometry.drawRange.start === detail.low.start && geometry.drawRange.count === detail.low.count;
      const low = wasLow ? largest < detail.highPixels : largest <= detail.lowPixels;
      const range = low ? detail.low : detail.high;
      if (geometry.drawRange.start !== range.start || geometry.drawRange.count !== range.count) {
        geometry.setDrawRange(range.start, range.count);
        changed = true;
      }
    }
    return changed;
  }

  refresh();
  return { refresh, update };
}
