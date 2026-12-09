import * as THREE from 'three';
import { canvasTexture } from './surfaces.js';

const BOX_EDGES = [[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]];

function addInstances(group, name, geometry, material, placements, trackCutaway = false) {
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  const baseMatrices = trackCutaway ? new Float32Array(placements.length * 16) : null;
  const cutaway = trackCutaway ? new Uint8Array(placements.length) : null;
  mesh.name = name;
  mesh.receiveShadow = true;
  const transform = new THREE.Object3D();
  placements.forEach(({x, y = 0, z, width = 1, height = 1, depth = 1, yaw = 0, color}, index) => {
    transform.position.set(x, y, z);
    transform.scale.set(width, height, depth);
    transform.rotation.y = yaw;
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
    if (baseMatrices) baseMatrices.set(transform.matrix.elements, index * 16);
    if (color) mesh.setColorAt(index, color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  group.add(mesh);
  return trackCutaway ? {mesh, baseMatrices, cutaway} : mesh;
}

function addFloorMarkings(group) {
  const ivory = new THREE.Color('#c0bbb0');
  const ochre = new THREE.Color('#b59b5d');
  const markings = [];
  for (const side of [-1, 1]) {
    for (let z = -54; z <= 66; z += 6)
      markings.push({x: side * 3.15, z, width: .12, depth: 2.6, color: ivory});

    // Open corners mark the convoy bay and leave the center of the lane clear.
    for (const z of [-7.6, 2.6, 22.4, 32.6]) {
      const inward = z === -7.6 || z === 22.4 ? 1 : -1;
      markings.push({x: side * 1.55, z, width: .12, depth: 1, color: ochre});
      markings.push({x: side * 1.23, z: z - inward * .44, width: .52, depth: .12, color: ochre});
    }
  }
  const paint = new THREE.MeshStandardMaterial({
    roughness: .94, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
  });
  const geometry = new THREE.PlaneGeometry().rotateX(-Math.PI / 2).translate(0, .003, 0);
  addInstances(group, 'workshop-markings', geometry, paint, markings);
}

function includeProjected(point, depth, camera, result, projected) {
  projected.copy(point).applyMatrix4(camera.projectionMatrix);
  if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y)) return false;
  result.minX = Math.min(result.minX, projected.x);
  result.maxX = Math.max(result.maxX, projected.x);
  result.minY = Math.min(result.minY, projected.y);
  result.maxY = Math.max(result.maxY, projected.y);
  result.minDepth = Math.min(result.minDepth, depth);
  result.maxDepth = Math.max(result.maxDepth, depth);
  return true;
}

function projectedBounds(min, max, camera, points, depths, result, projected) {
  result.minX = result.minY = result.minDepth = Infinity;
  result.maxX = result.maxY = result.maxDepth = -Infinity;
  let count = 0;

  for (let bits = 0; bits < 8; bits++) {
    const point = points[bits].set(bits & 1 ? max.x : min.x, bits & 2 ? max.y : min.y, bits & 4 ? max.z : min.z)
      .applyMatrix4(camera.matrixWorldInverse);
    depths[bits] = -point.z;
    if (Number.isFinite(depths[bits]) && depths[bits] > camera.near &&
        includeProjected(point, depths[bits], camera, result, projected)) count++;
  }
  for (let i = 0; i < BOX_EDGES.length; i++) {
    const a = BOX_EDGES[i][0], b = BOX_EDGES[i][1];
    const depthA = depths[a], depthB = depths[b];
    if (!Number.isFinite(depthA) || !Number.isFinite(depthB) || (depthA > camera.near) === (depthB > camera.near)) continue;
    const clippedDepth = camera.near + Math.max(1e-6, camera.near * 1e-4);
    const t = THREE.MathUtils.clamp((clippedDepth - depthA) / (depthB - depthA), 0, 1);
    projected.copy(points[a]).lerp(points[b], t);
    if (includeProjected(projected, -projected.z, camera, result, projected)) count++;
  }
  return count > 0;
}

function createCutawayUpdater(mesh, baseMatrices, cutaway) {
  const corners = Array.from({length: 8}, () => new THREE.Vector3());
  const depths = new Float32Array(8);
  const subjectProjection = {}, equipmentProjection = {};
  const equipmentBox = new THREE.Box3();
  const baseMatrix = new THREE.Matrix4(), worldMatrix = new THREE.Matrix4(), hiddenMatrix = new THREE.Matrix4();
  const projected = new THREE.Vector3();
  const cameraState = new Float64Array(38).fill(NaN);
  const geometry = mesh.geometry;

  return (camera, subjectBounds) => {
    camera.updateMatrixWorld();
    if (!subjectBounds || subjectBounds.isEmpty()) return false;
    let stateIndex = 0, unchanged = true;
    const view = camera.matrixWorldInverse.elements, projection = camera.projectionMatrix.elements;
    for (let i = 0; i < 16; i++) {
      if (view[i] !== cameraState[stateIndex]) unchanged = false;
      cameraState[stateIndex++] = view[i];
    }
    for (let i = 0; i < 16; i++) {
      if (projection[i] !== cameraState[stateIndex]) unchanged = false;
      cameraState[stateIndex++] = projection[i];
    }
    const min = subjectBounds.min, max = subjectBounds.max;
    const minX = min.x, minY = min.y, minZ = min.z, maxX = max.x, maxY = max.y, maxZ = max.z;
    if (minX !== cameraState[stateIndex]) unchanged = false; cameraState[stateIndex++] = minX;
    if (minY !== cameraState[stateIndex]) unchanged = false; cameraState[stateIndex++] = minY;
    if (minZ !== cameraState[stateIndex]) unchanged = false; cameraState[stateIndex++] = minZ;
    if (maxX !== cameraState[stateIndex]) unchanged = false; cameraState[stateIndex++] = maxX;
    if (maxY !== cameraState[stateIndex]) unchanged = false; cameraState[stateIndex++] = maxY;
    if (maxZ !== cameraState[stateIndex]) unchanged = false; cameraState[stateIndex++] = maxZ;
    if (unchanged) return false;

    const targetVisible = projectedBounds(subjectBounds.min, subjectBounds.max, camera, corners, depths, subjectProjection, projected);
    mesh.updateWorldMatrix(true, false);
    let changed = false;
    for (let index = 0; index < mesh.count; index++) {
      const offset = index * 16;
      baseMatrix.fromArray(baseMatrices, offset);
      worldMatrix.multiplyMatrices(mesh.matrixWorld, baseMatrix);
      equipmentBox.copy(geometry.boundingBox).applyMatrix4(worldMatrix);
      const canProject = targetVisible && projectedBounds(equipmentBox.min, equipmentBox.max, camera, corners, depths, equipmentProjection, projected);
      const margin = cutaway[index] ? .025 : 0;
      const overlaps = canProject && equipmentProjection.minDepth < subjectProjection.maxDepth &&
        equipmentProjection.maxX > subjectProjection.minX-margin && equipmentProjection.minX < subjectProjection.maxX+margin &&
        equipmentProjection.maxY > subjectProjection.minY-margin && equipmentProjection.minY < subjectProjection.maxY+margin;
      // A frame next to the lens can fill the periphery even when the actor
      // is clear. Keep it cut away until the camera leaves its immediate area.
      const nearLens=equipmentBox.distanceToPoint(camera.position)<(cutaway[index] ? .8 : .55);
      const hide = nearLens || !!overlaps;
      if (hide === !!cutaway[index]) continue;
      cutaway[index] = hide ? 1 : 0;
      if (hide) {
        hiddenMatrix.makeScale(0, 0, 0);
        hiddenMatrix.setPosition(baseMatrices[offset + 12], baseMatrices[offset + 13], baseMatrices[offset + 14]);
        mesh.setMatrixAt(index, hiddenMatrix);
      } else mesh.setMatrixAt(index, baseMatrix);
      changed = true;
    }
    if (changed) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
    }
    return changed;
  };
}

function createWorkshopSurfaces() {
  let seed = 7049;
  const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const steel = canvasTexture(256, 256, (g, w, h) => {
    const image = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
      const exposed = edge < 2 || edge < 5 && random() > .86;
      // Standard PBR reads roughness from G and metalness from B.
      image.data.set([255, exposed ? 126 + random() * 22 : 219 + random() * 14,
        exposed ? 195 + random() * 32 : 18 + random() * 8, 255], (y * w + x) * 4);
    }
    g.putImageData(image, 0, 0);
  });
  function floorWear(g, w, h, roughness) {
    const image = g.createImageData(w, h);
    for (let i = 0; i < image.data.length; i += 4) {
      const tone = Math.floor((roughness ? 239 : 233) + random() * 10);
      image.data.set([tone, tone, roughness ? tone : tone - 3, 255], i);
    }
    g.putImageData(image, 0, 0);
    for (const side of [-1, 1]) {
      const x = (.5 + side * .67 / 2.65) * w, radius = w * .055;
      const track = g.createLinearGradient(x - radius, 0, x + radius, 0);
      const ink = roughness ? '179,179,179' : '77,79,72';
      track.addColorStop(0, `rgba(${ink},0)`);
      track.addColorStop(.5, `rgba(${ink},${roughness ? .58 : .17})`);
      track.addColorStop(1, `rgba(${ink},0)`);
      g.fillStyle = track;
      g.fillRect(x - radius, h * .13, radius * 2, h * .74);
    }
    for (const v of [.34, .67]) {
      g.fillStyle = roughness ? '#ededed' : 'rgba(55,62,60,.26)';
      g.fillRect(0, v * h, w, 1.5);
      if (!roughness) {
        g.fillStyle = 'rgba(255,255,246,.28)';
        g.fillRect(0, v * h + 2, w, 1);
      }
    }
    for (let i = 0; i < 85; i++) {
      const x = (i % 2 ? .02 : .94) * w + random() * w * .04;
      g.fillStyle = roughness ? 'rgba(255,255,255,.14)' : 'rgba(255,255,242,.2)';
      g.fillRect(x, random() * h, 1 + random() * 3, 2 + random() * 18);
    }
  }
  const floor = canvasTexture(256, 1024, (g, w, h) => floorWear(g, w, h, false), true);
  const floorRoughness = canvasTexture(256, 1024, (g, w, h) => floorWear(g, w, h, true));
  const wayfinding = canvasTexture(512, 256, g => {
    g.fillStyle = '#d2b975';
    g.font = 'bold 132px sans-serif';
    g.fillText('01', 18, 140);
    g.font = 'bold 34px sans-serif';
    g.fillText('SERVICE', 23, 202);
    // The arrow points toward the cabinet at the outer edge of this bay.
    g.fillRect(292, 109, 174, 27);
    g.beginPath();g.moveTo(292, 72);g.lineTo(240, 122);g.lineTo(292, 173);g.fill();
    for (let i = 0; i < 160; i++)
      g.clearRect(random() * 512, random() * 256, 1 + random() * 6, 1 + random() * 2);
  }, true);
  return {steel, floor, floorRoughness, wayfinding};
}

function assemblyGeometry(parts, floorUV = false) {
  const box = new THREE.BoxGeometry();
  const vertex = box.getAttribute('position'), normal = box.getAttribute('normal'), uv = box.getAttribute('uv');
  const positions = [], normals = [], colors = [], uvs = [], indices = [];
  const color = new THREE.Color();
  for (const [x, y, z, width, height, depth, finish, yaw = 0] of parts) {
    const offset = positions.length / 3;
    const cosine = Math.cos(yaw), sine = Math.sin(yaw);
    color.set(finish);
    for (let i = 0; i < vertex.count; i++) {
      const px = vertex.getX(i) * width, py = vertex.getY(i) * height;
      const pz = vertex.getZ(i) * depth;
      const localX = x + px * cosine + pz * sine, localZ = z - px * sine + pz * cosine;
      positions.push(localX, y + py, localZ);
      normals.push(normal.getX(i) * cosine + normal.getZ(i) * sine,
        normal.getY(i), -normal.getX(i) * sine + normal.getZ(i) * cosine);
      colors.push(color.r, color.g, color.b);
      if (floorUV) uvs.push(localX / 2.65 + .5, .5 - localZ / 9.25);
      else uvs.push(uv.getX(i), uv.getY(i));
    }
    for (let i = 0; i < box.index.count; i++) indices.push(offset + box.index.getX(i));
  }
  box.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function serviceStructurePlacements() {
  const frames = [], rails = [];
  const colors = new Map();
  function part(placements, x, y, z, width, height, depth, finish) {
    const key = `${finish}:${z < 10}`;
    if (!colors.has(key)) colors.set(key, new THREE.Color(finish).multiplyScalar(z < 10 ? 1 : .8));
    placements.push({x, y, z, width, height, depth, color: colors.get(key)});
  }
  for (const z of [-5, 15, 35, 55]) {
    for (const side of [-1, 1]) {
      const x = side * 9.02;
      part(frames, x, 2.82, z, .38, 5.64, .58, '#515a5d');
      part(frames, x, .34, z, .52, .68, .72, '#b0955b');
      part(frames, x, .51, z + .37, .53, .13, .025, '#4c4e46');
      for (const offset of [-3.6, 3.6]) {
        const panelZ = z + offset;
        // Each screen is bolted to the slab independently of the overhead rail.
        for (const foot of [-1.25,1.25]) {
          part(frames,side*8.56,1.98,panelZ+foot,.12,3.96,.12,'#566063');
          part(frames,side*8.56,.045,panelZ+foot,.34,.09,.30,'#414946');
        }
        part(frames, side * 8.48, 2.66, panelZ, .16, 2.68, 3.1, '#607074');
        part(frames, side * 8.37, 3.96, panelZ, .08, .11, 3.2, '#b39a62');
        part(frames, side * 8.37, 1.37, panelZ, .08, .09, 3.2, '#8d7650');
        for (const rib of [-1.4, 0, 1.4])
          part(frames, side * 8.35, 2.66, panelZ + rib, .09, 2.5, .045, '#404e53');
      }
      part(frames, side * 8.85, 5.24, z, .52, .105, .86, '#b39a62');
    }
    part(frames, 0, 5.56, z, 18.15, .44, .68, '#4d5659');
    part(frames, 0, 5.3, z, 16.6, .14, .82, '#717b7b');
  }
  for (const side of [-1, 1]) for (const z of [5, 25, 45]) {
    const x = side * 5.25;
    part(rails, x, 5.74, z, .22, .24, 19.6, '#5a6568');
    for (const offset of [-.15, .15])
      part(rails, x + offset, 5.63, z, .08, .08, 19.6, '#818887');
    part(rails, x, 5.48, z - 3, .48, .18, .8, '#424b4f');
    part(rails, x, 5.34, z - 3, .28, .075, .55, '#ad9258');
  }
  // Fixed receiving bays on the west side offer a depth cue along the lane.
  // The sections share the portal batch, including its per-member cutaway.
  for (const z of [-14, 10, 34]) {
    const x=-17.5;
    part(frames,x,2.75,z,.24,5.5,9.2,'#515a59');
    for (const edge of [-3.35,3.35]) {
      part(frames,x+.22,2.45,z+edge,.29,4.9,.24,'#414a49');
      part(frames,x+.42,.39,z+edge,.26,.78,.30,'#ab8b4c');
    }
    part(frames,x+.22,4.94,z,.32,.30,7.0,'#7a817c');
    for (let slat=0;slat<12;slat++) {
      const y=.22+slat*.39;
      part(frames,x+.16,y,z,.12,.37,6.44,slat===8?'#889794':'#657171');
    }
  }
  return {frames, rails};
}

function serviceFloorGeometry() {
  const parts = [[0, .018, 0, 2.65, .036, 9.25, '#77766d']];
  for (const side of [-1, 1]) {
    parts.push([side * 1.245, .041, 0, .055, .012, 8.75, '#b29a64']);
    parts.push([side * .77, .039, 0, .025, .01, 8.2, '#555c59']);
  }
  for (const z of [-4.18, 4.18]) {
    parts.push([0, .04, z, 2.48, .012, .05, '#b29a64']);
    for (let index = -4; index <= 4; index++)
      parts.push([index * .22, .043, z, .095, .012, .22, '#535957', Math.PI / 5]);
  }
  return assemblyGeometry(parts, true);
}

function serviceStationGeometry() {
  const parts = [];
  const part = (...dimensions) => parts.push(dimensions);

  // The +X face is the working side. Mirroring a station keeps it facing the lane.
  part(0, .08, 0, .93, .16, 1.75, '#2d3436');
  part(0, .66, 0, .78, 1.08, 1.65, '#505e64');
  part(0, 1.23, 0, .86, .09, 1.75, '#6c7778');
  part(-.33, 1.37, 0, .16, .21, 1.6, '#414b4d');
  part(-.24, 1.38, 0, .035, .045, 1.34, '#bdad86');
  for (const z of [-.52, 0, .52]) {
    part(.398, .67, z, .028, .91, .48, '#45555d');
    part(.425, .99, z, .035, .045, .22, '#828d8d');
  }

  // A recessed vent, latch and service gauge break up the flat cabinet face.
  for (let row=0;row<5;row++)
    part(.422,.40+row*.055,.52,.022,.018,.32,'#303a3a');
  part(.428,.76,-.52,.025,.16,.10,'#343e40');
  part(.451,.80,-.52,.03,.026,.075,'#adaba0');
  part(.420,.81,0,.018,.19,.30,'#344344');
  part(.431,.82,0,.012,.10,.19,'#929e91');

  part(-.04, .28, -1.45, .74, .56, .77, '#555b51');
  part(-.04, .57, -1.45, .79, .07, .82, '#71766a');
  part(.117, .14, -1.856, .08, .23, .035, '#333a37');
  part(.26, .14, -1.856, .08, .23, .035, '#333a37');

  for (const z of [-2.04, 1.17]) {
    part(.87, .04, z, .34, .08, .34, '#343837');
    part(.87, .25, z, .17, .43, .17, '#9f8550');
    part(.87, .36, z, .18, .075, .18, '#43433b');
  }
  part(.87, .255, -.435, .14, .09, 3.21, '#8c794f');

  return assemblyGeometry(parts);
}

export function createWorkshop(scene) {
  const group = new THREE.Group();
  group.name = 'hangar-workshop';
  scene.add(group);
  addFloorMarkings(group);

  const surfaces = createWorkshopSurfaces();
  const primary = new THREE.Color('#ffffff'), auxiliary = new THREE.Color('#c6cdcb');
  const stations = [];
  for (let z = -8; z <= 52; z += 20) {
    stations.push({x: -7.9, z, color: z === -8 ? primary : auxiliary});
    stations.push({x: 7.9, z: z + 10, yaw: Math.PI, color: auxiliary});
  }
  const finish = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: .8, roughness: 1, envMapIntensity: .55,
    roughnessMap: surfaces.steel, metalnessMap: surfaces.steel
  });
  const equipment = addInstances(group, 'workshop-equipment', serviceStationGeometry(), finish, stations, true);

  const serviceArea = new THREE.Group();
  serviceArea.name = 'workshop-service-area';
  group.add(serviceArea);
  const structure = serviceStructurePlacements();
  const steel = new THREE.MeshStandardMaterial({
    metalness: 1, roughness: 1, envMapIntensity: .55,
    roughnessMap: surfaces.steel, metalnessMap: surfaces.steel
  });
  const member = new THREE.BoxGeometry();
  // Cut away individual members, not the empty space inside an entire portal.
  const framework = addInstances(serviceArea, 'workshop-framework', member, steel, structure.frames, true);
  const overhead = addInstances(serviceArea, 'workshop-overhead', member, steel, structure.rails, true);
  const serviceFloor = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: .08, roughness: 1,
    map: surfaces.floor, roughnessMap: surfaces.floorRoughness
  });
  const floorStations = [];
  for (let z = -8; z <= 52; z += 20) {
    floorStations.push({x: -6.55, z, color: z === -8 ? primary : auxiliary});
    floorStations.push({x: 6.55, z: z + 10, color: auxiliary});
  }
  addInstances(serviceArea, 'workshop-service-floor', serviceFloorGeometry(), serviceFloor, floorStations);
  const sign = new THREE.MeshStandardMaterial({
    map: surfaces.wayfinding, alphaTest: .4, roughness: .92, metalness: .04,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
  });
  const signGeometry = new THREE.PlaneGeometry().rotateX(-Math.PI / 2).translate(0, .055, 0);
  addInstances(serviceArea, 'workshop-wayfinding', signGeometry, sign,
    [{x: -6.55, z: -4.7, width: 2.12, depth: 1.06}]);

  const cutaways = [equipment, framework, overhead].map(({mesh, baseMatrices, cutaway}) =>
    createCutawayUpdater(mesh, baseMatrices, cutaway));
  return {
    update(camera, subjectBounds) {
      for (const updateCutaway of cutaways) updateCutaway(camera, subjectBounds);
    }
  };
}
