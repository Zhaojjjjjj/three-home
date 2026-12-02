import * as THREE from 'three';
import { makeParts, batchStatic } from './parts.js';

export function createTruck(M) {
  const group = new THREE.Group();
  group.name = 'truck';
  group.visible = false;
  const wheels = [];
  const P = makeParts(M);
  const X_AXIS = [0, 0, Math.PI / 2];
  const Z_AXIS = [Math.PI / 2, 0, 0];
  const wheelGeometry = new Map();

  // All rolling pivots use local X, with their centers exactly one radius up.
  // The tread's outer corners lie on radius + .003, including while spinning.
  function rollingWheel(parent, x, z, radius, width, name) {
    const wheel = P.group(parent, name, [x, radius, z]);
    wheel.userData.radius = radius;
    const key = `${radius}:${width}`;
    if (!wheelGeometry.has(key)) {
      const profile = [
        [.61, -.50], [.80, -.50], [.92, -.45], [.98, -.34],
        [1, -.23], [1, .23], [.98, .34], [.92, .45],
        [.80, .50], [.61, .50],
      ].map(([r, w]) => new THREE.Vector2(r * radius, w * width));
      const tire = new THREE.LatheGeometry(profile, 56);
      tire.rotateZ(Math.PI / 2);
      wheelGeometry.set(key, {
        tire,
        lip: new THREE.TorusGeometry(radius * .65, .008, 8, 48),
        bead: new THREE.TorusGeometry(radius * .84, .0025, 5, 48),
        tread: new THREE.BoxGeometry(width * .245, .006, .026),
      });
    }
    const geometry = wheelGeometry.get(key);
    P.mesh(wheel, geometry.tire, 'rubber');
    P.cyl(wheel, radius * .65, width * .87, 'gunmetal', [0, 0, 0], X_AXIS, undefined, 40);
    for (const side of [-1, 1]) {
      const face = side * (width * .48);
      P.cyl(wheel, radius * .63, .012, 'chrome', [face, 0, 0], X_AXIS, undefined, 40);
      P.cyl(wheel, radius * .56, .014, 'brushed', [face + side * .006, 0, 0], X_AXIS, undefined, 40);
      P.mesh(wheel, geometry.lip, 'chrome', [face + side * .005, 0, 0], [0, Math.PI / 2, 0]);
      P.mesh(wheel, geometry.bead, 'darkRubber', [side * width * .457, 0, 0], [0, Math.PI / 2, 0]);
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 5;
        P.cyl(wheel, radius * .067, .003, 'dark',
          [face + side * .015, Math.cos(a) * radius * .438, Math.sin(a) * radius * .438], X_AXIS, undefined, 12);
        P.cyl(wheel, .009, .009, 'steel',
          [face + side * .019, Math.cos(a) * radius * .285, Math.sin(a) * radius * .285], X_AXIS, undefined, 6);
      }
      P.cyl(wheel, radius * .225, .026, 'chrome', [face + side * .017, 0, 0], X_AXIS, undefined, 20);
      P.cyl(wheel, radius * .133, .030, 'brushed', [face + side * .022, 0, 0], X_AXIS, undefined, 16);
    }
    const tread = new THREE.InstancedMesh(geometry.tread, M.darkRubber, 144);
    const dummy = new THREE.Object3D();
    const treadCenter = Math.sqrt((radius + .003) ** 2 - .013 ** 2) - .003;
    for (let lane = 0; lane < 3; lane++) {
      for (let i = 0; i < 48; i++) {
        const a = (i + (lane % 2) * .5) * Math.PI / 24;
        dummy.position.set((lane - 1) * width * .255, Math.cos(a) * treadCenter, Math.sin(a) * treadCenter);
        dummy.rotation.set(a, 0, 0);
        dummy.updateMatrix();
        tread.setMatrixAt(lane * 48 + i, dummy.matrix);
      }
    }
    tread.castShadow = true;
    tread.receiveShadow = true;
    tread.instanceMatrix.needsUpdate = true;
    wheel.add(tread);
    wheels.push(wheel);
    return wheel;
  }

  // Extruded wheel arches keep an actual open wheel well in side silhouette.
  function arch(parent, x, z, y, outer, inner, width, material) {
    const outline = [];
    for (let i = 0; i <= 20; i++) {
      const a = i * Math.PI / 20;
      outline.push([Math.cos(a) * outer, Math.sin(a) * outer]);
    }
    for (let i = 20; i >= 0; i--) {
      const a = i * Math.PI / 20;
      outline.push([Math.cos(a) * inner, Math.sin(a) * inner]);
    }
    return P.armor(parent, outline, width, material, [x, y, z], [0, -Math.PI / 2, 0], .002);
  }

  // In this plane the polygon's horizontal coordinate runs toward +Z.
  function sidePlate(parent, side, x, outline, material, depth = .012, z = 0, taper = 0) {
    return P.armor(parent, outline, depth, material, [side * x, 0, z],
      [0, -Math.PI / 2 - side * taper, 0], .002);
  }

  const chassis = P.group(group, 'tractor chassis');
  for (const side of [-1, 1]) {
    P.box(chassis, [.075, .145, 3.22], 'gunmetal', [side * .325, .442, -.12], undefined, .008);
  }
  for (const z of [1.35, .72, .12, -.48, -.99, -1.63]) {
    P.box(chassis, [.69, .085, .065], 'steel', [0, .438, z], undefined, .006);
  }
  P.box(chassis, [.49, .27, .68], 'gunmetal', [0, .68, .86], undefined, .025);
  P.box(chassis, [.38, .12, .49], 'dark', [0, .51, .86], undefined, .014);
  P.rod(chassis, [0, .292, .62], [0, .292, -1.43], .035, 'steel');
  P.cyl(chassis, .295, .036, 'dark', [0, .645, -1.13], undefined, undefined, 40);
  P.box(chassis, [.065, .028, .27], 'gunmetal', [0, .669, -1.29], undefined, .006);

  const tractorAxles = [
    { z: 1.20, name: 'steering', dual: false },
    { z: -.89, name: 'forward drive', dual: true },
    { z: -1.43, name: 'rear drive', dual: true },
  ];
  for (const { z, name, dual } of tractorAxles) {
    const axle = P.group(chassis, `${name} axle`);
    P.rod(axle, [-.60, .265, z], [.60, .265, z], .035, 'gunmetal');
    P.cyl(axle, dual ? .10 : .061, .19, 'steel', [0, .265, z], X_AXIS, undefined, 16);
    for (const side of [-1, 1]) {
      const label = side < 0 ? 'left' : 'right';
      rollingWheel(axle, side * (dual ? .602 : .568), z, .265, dual ? .145 : .184, `${label} ${name} wheel`);
      if (dual) rollingWheel(axle, side * .435, z, .265, .145, `${label} ${name} inner wheel`);
      P.box(axle, [.061, .025, dual ? .47 : .53], 'steel', [side * .325, .327, z], undefined, .004);
      P.box(axle, [.057, .021, .35], 'gunmetal', [side * .325, .305, z], undefined, .003);
      P.rod(axle, [side * .36, .29, z - .10], [side * .36, .51, z + .10], .018, 'chrome');
    }
  }
  P.rod(chassis, [-.49, .28, 1.29], [.49, .28, 1.29], .018, 'steel');

  const hood = P.group(group, 'long nose hood');
  // Rotating the loft puts its section axis along the truck's length.
  P.loft(hood, [
    [.52, .94, .49, 0, -1.015],
    [.84, .95, .43, 0, -.993],
    [1.49, .87, .37, 0, -.922],
    [1.75, .81, .36, 0, -.885],
  ], 'blue', [0, 0, 0], Z_AXIS);
  P.armor(hood, [
    [-.20, 0], [.20, 0], [.15, .64], [.06, .92], [.085, 1.23],
    [-.085, 1.23], [-.06, .92], [-.15, .64],
  ], .009, 'red', [0, 1.268, .52], [Math.PI / 2 + .166, 0, 0], .003);
  P.rod(hood, [0, 1.279, .56], [0, 1.077, 1.73], .004, 'redEdge');
  for (const side of [-1, 1]) {
    sidePlate(hood, side, .477, [
      [0, .80], [1.20, .708], [1.20, .99], [1.02, 1.066], [.20, 1.205], [0, 1.215],
    ], 'blue', .018, .52, .055);
    sidePlate(hood, side, .489, [
      [0, .965], [.18, 1.015], [.36, .98], [.29, 1.074], [.62, 1.027],
      [.53, 1.112], [1.035, 1.065], [.80, 1.113], [.26, 1.196], [0, 1.207],
    ], 'red', .006, .52, .055);
    sidePlate(hood, side, .494, [
      [0, 1.155], [.24, 1.176], [.69, 1.112], [.28, 1.189], [0, 1.200],
    ], 'redEdge', .004, .52, .055);
    for (const z of [.65, 1.46]) {
      P.box(hood, [.018, .077, .037], 'chrome', [side * (.487 - (z - .52) * .055), .898, z], undefined, .004);
    }
    arch(hood, side * .552, 1.20, .265, .377, .294, .294, 'blue');
    arch(hood, side * .704, 1.20, .265, .380, .367, .011, 'chrome');
    arch(hood, side * .699, 1.20, .265, .366, .350, .009, 'red');
    sidePlate(hood, side, .552, [
      [.72, .40], [.82, .40], [.94, .62], [1.08, .705], [.72, .785],
    ], 'blueShade', .27);
    P.rod(hood, [side * .43, .71, .96], [side * .58, .615, 1.05], .026, 'blue');
    P.box(hood, [.022, .034, .078], 'amber', [side * .701, .532, 1.45], undefined, .008);
  }

  const nose = P.group(group, 'chrome nose and lamps');
  P.armor(nose, [[-.40, .528], [.40, .528], [.381, 1.065], [-.381, 1.065]],
    .052, 'chrome', [0, 0, 1.778], undefined, .010);
  P.armor(nose, [[-.352, .566], [.352, .566], [.338, 1.025], [-.338, 1.025]],
    .016, 'dark', [0, 0, 1.814], undefined, .003);
  for (let i = 0; i < 19; i++) {
    P.box(nose, [.012, .446, .016], 'chrome', [(i - 9) * .0357, .795, 1.832], undefined, .003);
  }
  for (const y of [.592, .787, 1.003]) P.box(nose, [.676, .012, .018], 'steel', [0, y, 1.836], undefined, .002);
  P.armor(nose, [[-.035, -.025], [.035, -.025], [.040, .020], [0, .046], [-.040, .020]],
    .013, 'red', [0, 1.082, 1.763], undefined, .002);
  P.box(nose, [1.40, .155, .12], 'chrome', [0, .345, 1.827], undefined, .019);
  P.box(nose, [.78, .020, .008], 'gunmetal', [0, .404, 1.891], undefined, .003);
  P.box(nose, [.21, .060, .008], 'dark', [0, .324, 1.892], undefined, .004);
  P.box(nose, [.155, .008, .003], 'steel', [0, .336, 1.898], undefined, .001);
  for (const side of [-1, 1]) {
    P.box(nose, [.258, .153, .108], 'chrome', [side * .544, .663, 1.764], undefined, .018);
    P.box(nose, [.225, .119, .014], 'dark', [side * .544, .663, 1.824], undefined, .011);
    for (const offset of [-.054, .054]) {
      P.cyl(nose, .046, .019, 'chrome', [side * .544 + offset, .671, 1.837], Z_AXIS, undefined, 24);
      P.cyl(nose, .036, .010, 'glassBlack', [side * .544 + offset, .671, 1.850], Z_AXIS, undefined, 24);
      P.cyl(nose, .027, .011, 'lamp', [side * .544 + offset, .671, 1.857], Z_AXIS, undefined, 24);
    }
    P.box(nose, [.187, .012, .010], 'eye', [side * .544, .614, 1.838], undefined, .003);
    P.box(nose, [.105, .032, .012], 'lamp', [side * .545, .340, 1.893], undefined, .006);
    P.box(nose, [.018, .044, .068], 'amber', [side * .684, .666, 1.763], undefined, .005);
    P.mesh(nose, new THREE.TorusGeometry(.025, .008, 7, 18), 'steel', [side * .355, .281, 1.877]);
  }

  const cab = P.group(group, 'cab and sleeper');
  P.loft(cab, [
    [.695, 1.025, .83, 0, .145], [1.19, 1.10, .83, 0, .145], [1.28, 1.08, .80, 0, .14],
  ], 'blue');
  P.loft(cab, [
    [1.18, 1.10, .83, 0, .145], [1.34, 1.08, .80, 0, .14],
    [1.75, 1.04, .68, 0, .035], [1.825, 1.035, .69, 0, .005],
  ], 'red');
  P.loft(cab, [
    [.71, 1.06, .65, 0, -.415], [1.16, 1.10, .65, 0, -.415],
  ], 'blueShade');
  P.loft(cab, [
    [1.12, 1.10, .65, 0, -.415], [1.74, 1.09, .66, 0, -.415],
    [1.855, 1.01, .62, 0, -.415],
  ], 'red');
  P.box(cab, [1.015, .025, .89], 'redEdge', [0, 1.849, -.12], undefined, .010);

  const windscreen = P.group(cab, 'split windscreen', [0, 1.335, .572], [-.414, 0, 0]);
  for (const side of [-1, 1]) {
    const mirror = points => side > 0 ? points : points.map(([x, y]) => [-x, y]).reverse();
    P.armor(windscreen, mirror([[.023, .015], [.468, .015], [.435, .413], [.035, .413]]),
      .013, 'chrome', [0, 0, 0], undefined, .003);
    P.armor(windscreen, mirror([[.044, .038], [.444, .038], [.413, .388], [.055, .388]]),
      .004, 'glassBlack', [0, 0, .010], undefined, .001);
    P.armor(windscreen, mirror([[.044, .038], [.444, .038], [.413, .388], [.055, .388]]),
      .004, 'glass', [0, 0, .017], undefined, .001);
    P.rod(windscreen, [side * .09, .050, .023], [side * .35, .104, .023], .006, 'dark');
    P.rod(windscreen, [side * .17, .042, .024], [side * .26, .086, .024], .004, 'steel');
  }
  P.box(cab, [1.06, .035, .18], 'chrome', [0, 1.783, .420], [-.11, 0, 0], .008);
  P.box(cab, [1.00, .013, .14], 'dark', [0, 1.758, .416], [-.11, 0, 0], .004);
  for (let i = 0; i < 5; i++) {
    P.box(cab, [.051, .026, .070], 'chrome', [(i - 2) * .18, 1.873, .18], undefined, .009);
    P.box(cab, [.036, .023, .036], 'amber', [(i - 2) * .18, 1.880, .209], undefined, .007);
  }
  for (const side of [-1, 1]) {
    sidePlate(cab, side, .549, [[-.235, .866], [.448, .866], [.483, 1.326], [-.235, 1.326]], 'gunmetal', .008);
    sidePlate(cab, side, .556, [[-.218, .887], [.431, .887], [.462, 1.306], [-.218, 1.306]], 'red', .010);
    sidePlate(cab, side, .564, [
      [-.217, .885], [.432, .885], [.440, .979], [.20, 1.040], [.26, 1.113],
      [.05, 1.046], [-.018, 1.177], [-.081, 1.025], [-.217, 1.083],
    ], 'blue', .005);
    sidePlate(cab, side, .546, [[-.217, 1.346], [.467, 1.346], [.316, 1.724], [-.217, 1.724]], 'chrome', .011);
    sidePlate(cab, side, .555, [[-.192, 1.371], [.429, 1.371], [.294, 1.700], [-.192, 1.700]], 'glassBlack', .004);
    sidePlate(cab, side, .561, [[-.192, 1.371], [.429, 1.371], [.294, 1.700], [-.192, 1.700]], 'glass', .004);
    P.box(cab, [.015, .311, .013], 'gunmetal', [side * .565, 1.535, -.065], undefined, .002);
    P.box(cab, [.023, .031, .124], 'chrome', [side * .576, 1.264, -.078], undefined, .005);
    P.box(cab, [.026, .015, .038], 'dark', [side * .579, 1.224, -.097], undefined, .003);
    sidePlate(cab, side, .557, [[-.634, 1.49], [-.338, 1.49], [-.338, 1.655], [-.634, 1.655]], 'redShade', .008);
    for (let i = 0; i < 4; i++) P.box(cab, [.012, .012, .234], 'gunmetal', [side * .566, 1.515 + i * .036, -.485], undefined, .003);
    P.box(cab, [.024, .028, .48], 'chrome', [side * .555, .815, -.405], undefined, .003);
    P.rod(cab, [side * .534, 1.38, .43], [side * .683, 1.44, .635], .009, 'chrome');
    P.rod(cab, [side * .526, 1.66, .33], [side * .683, 1.60, .635], .009, 'chrome');
    P.box(cab, [.064, .199, .050], 'chrome', [side * .690, 1.523, .635], undefined, .010);
    P.box(cab, [.046, .176, .007], 'glass', [side * .690, 1.523, .606], undefined, .005);
  }

  const equipment = P.group(group, 'tanks steps and exhaust');
  for (const side of [-1, 1]) {
    const x = side * .55;
    P.cyl(equipment, .154, .56, 'chrome', [x, .54, -.40], Z_AXIS, undefined, 40);
    for (const z of [-.686, -.114]) {
      P.cyl(equipment, .137, .016, 'brushed', [x, .54, z], Z_AXIS, undefined, 36);
      P.mesh(equipment, new THREE.TorusGeometry(.136, .008, 7, 36), 'chrome', [x, .54, z]);
    }
    for (const z of [-.55, -.25]) P.cyl(equipment, .158, .027, 'gunmetal', [x, .54, z], Z_AXIS, undefined, 36);
    P.cyl(equipment, .029, .028, 'chrome', [x, .707, -.29], undefined, undefined, 16);
    for (const [y, z, length] of [[.285, .16, .36], [.475, .15, .34], [.670, .115, .27]]) {
      P.box(equipment, [.171, .043, length], 'brushed', [side * .61, y, z], undefined, .006);
      for (let i = 0; i < 7; i++) {
        P.box(equipment, [.132, .006, .010], 'dark', [side * .61, y + .024, z + (i - 3) * length / 8], undefined, .001);
      }
    }
    P.rod(equipment, [side * .624, .32, .015], [side * .624, .71, -.015], .014, 'chrome');
    P.cyl(equipment, .039, 1.22, 'chrome', [side * .58, 1.25, -.679], undefined, undefined, 28);
    P.cyl(equipment, .061, .53, 'brushed', [side * .58, 1.10, -.679], undefined, undefined, 28);
    for (const y of [.847, 1.347]) P.cyl(equipment, .064, .025, 'chrome', [side * .58, y, -.679], undefined, undefined, 28);
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 3; col++) {
        const a = (col - 1) * .40;
        P.cyl(equipment, .0055, .002, 'dark',
          [side * (.58 + Math.cos(a) * .061), .884 + row * .043, -.679 + Math.sin(a) * .061], X_AXIS, undefined, 8);
      }
    }
    P.cyl(equipment, .043, .033, 'chrome', [side * .58, 1.875, -.679], undefined, undefined, 28);
    P.cyl(equipment, .032, .003, 'dark', [side * .58, 1.893, -.679], undefined, undefined, 28);
    P.mesh(equipment, new THREE.TorusGeometry(.038, .006, 7, 28), 'chrome', [side * .58, 1.894, -.679], [Math.PI / 2, 0, 0]);
    P.hose(equipment, [[side * .49, .52, -.20], [side * .58, .56, -.43], [side * .58, .64, -.679]], .027, 'chrome');
    for (const z of [-.89, -1.43]) {
      arch(equipment, side * .536, z, .265, .330, .292, .340, 'blue');
      arch(equipment, side * .713, z, .265, .333, .321, .009, 'chrome');
    }
    P.box(equipment, [.338, .037, 1.035], 'blue', [side * .536, .601, -1.16], undefined, .011);
    P.box(equipment, [.32, .375, .022], 'rubber', [side * .536, .307, -1.774], undefined, .003);
    P.box(equipment, [.322, .028, .030], 'steel', [side * .536, .502, -1.772], undefined, .003);
  }
  P.box(chassis, [.84, .09, .073], 'steel', [0, .451, -1.733], undefined, .006);
  for (const side of [-1, 1]) P.box(chassis, [.12, .047, .012], 'tail', [side * .30, .455, -1.775], undefined, .005);

  const trailer = P.group(group, 'short silver trailer');
  P.box(trailer, [1.35, .075, 2.52], 'steel', [0, .7025, -2.22], undefined, .009);
  P.box(trailer, [1.35, 1.075, 2.50], 'brushed', [0, 1.2775, -2.22], undefined, .015);
  P.box(trailer, [1.39, .035, 2.53], 'chrome', [0, 1.8295, -2.22], undefined, .009);
  P.cyl(trailer, .034, .11, 'steel', [0, .657, -1.13], undefined, undefined, 20);
  for (const side of [-1, 1]) {
    P.box(trailer, [.07, .105, 2.43], 'gunmetal', [side * .405, .621, -2.205], undefined, .006);
    P.box(trailer, [.027, .067, 2.50], 'chrome', [side * .681, .768, -2.22], undefined, .004);
    P.box(trailer, [.022, .026, 2.49], 'steel', [side * .686, 1.789, -2.22], undefined, .003);
    for (const z of [-.995, -3.445]) P.box(trailer, [.041, 1.067, .045], 'chrome', [side * .666, 1.285, z], undefined, .005);
    for (let i = 0; i < 25; i++) {
      const z = -1.044 - i * .098;
      P.box(trailer, [.014, .963, .015], 'steel', [side * .680, 1.287, z], undefined, .003);
      for (const y of [.820, 1.755]) P.bolt(trailer, [side * .692, y, z], 'x', .005);
    }
    for (let i = 0; i < 20; i++) {
      P.box(trailer, [.010, .021, .081], i % 2 ? 'tail' : 'lamp',
        [side * .701, .764, -1.045 - i * .122], undefined, .001);
    }
    for (const z of [-1.025, -1.61, -2.20, -2.78, -3.40]) {
      P.box(trailer, [.016, .036, .052], 'amber', [side * .701, .807, z], undefined, .005);
    }
    for (const z of [-1.84, -2.23]) P.rod(trailer, [side * .54, .642, z], [side * .63, .38, z], .016, 'steel');
    P.box(trailer, [.038, .070, .64], 'brushed', [side * .637, .357, -2.035], undefined, .005);
    // Landing gear is retracted while the trailer is coupled.
    P.box(trailer, [.075, .28, .087], 'steel', [side * .44, .519, -1.90], undefined, .006);
    P.box(trailer, [.048, .145, .055], 'chrome', [side * .44, .363, -1.90], undefined, .003);
    P.box(trailer, [.17, .027, .19], 'gunmetal', [side * .44, .283, -1.90], undefined, .004);
  }
  for (const z of [-1.31, -1.83, -2.30, -2.78, -3.34]) P.box(trailer, [.88, .058, .053], 'steel', [0, .606, z], undefined, .004);
  P.rod(trailer, [-.44, .54, -1.90], [.44, .54, -1.90], .016, 'steel');
  for (let i = 0; i < 14; i++) P.box(trailer, [1.30, .006, .013], 'steel', [0, 1.851, -1.045 - i * .181], undefined, .002);
  for (let i = 0; i < 7; i++) P.box(trailer, [.014, .94, .012], 'steel', [(i - 3) * .172, 1.29, -.959], undefined, .003);
  for (const side of [-1, 1]) {
    P.hose(trailer, [
      [side * .17, .91, -.752], [side * .20, .76, -.82],
      [side * .15, .71, -.92], [side * .12, .91, -.945],
    ], .011, side < 0 ? 'red' : 'blue');
    P.cyl(trailer, .023, .024, 'steel', [side * .12, .91, -.948], Z_AXIS, undefined, 12);
  }

  const bogie = P.group(trailer, 'trailer tandem');
  for (const [index, z] of [-2.63, -3.16].entries()) {
    P.rod(bogie, [-.60, .235, z], [.60, .235, z], .031, 'gunmetal');
    for (const side of [-1, 1]) {
      const label = side < 0 ? 'left' : 'right';
      rollingWheel(bogie, side * .60, z, .235, .14, `${label} trailer ${index + 1} wheel`);
      rollingWheel(bogie, side * .439, z, .235, .14, `${label} trailer ${index + 1} inner wheel`);
      P.box(bogie, [.065, .034, .41], 'steel', [side * .405, .322, z], undefined, .004);
      P.cyl(bogie, .062, .122, 'rubber', [side * .405, .433, z], undefined, undefined, 16);
      P.rod(bogie, [side * .46, .28, z - .11], [side * .46, .58, z + .08], .017, 'chrome');
      arch(bogie, side * .535, z, .235, .306, .266, .338, 'brushed');
      arch(bogie, side * .711, z, .235, .309, .298, .009, 'chrome');
    }
  }
  for (const side of [-1, 1]) {
    P.box(bogie, [.33, .029, 1.10], 'brushed', [side * .535, .552, -2.895], undefined, .008);
    P.box(bogie, [.318, .36, .020], 'rubber', [side * .535, .255, -3.424], undefined, .003);
    P.box(bogie, [.323, .025, .030], 'steel', [side * .535, .448, -3.424], undefined, .003);
  }

  const rear = P.group(trailer, 'trailer rear doors');
  P.box(rear, [1.276, 1.025, .012], 'dark', [0, 1.278, -3.476], undefined, .004);
  for (const side of [-1, 1]) {
    P.box(rear, [.618, .985, .013], 'brushed', [side * .319, 1.278, -3.484], undefined, .004);
    for (const x of [.17, .49]) {
      P.rod(rear, [side * x, .832, -3.491], [side * x, 1.723, -3.491], .006, 'chrome');
      for (const y of [.87, 1.24, 1.69]) P.box(rear, [.027, .040, .012], 'steel', [side * x, y, -3.491], undefined, .002);
      P.box(rear, [.095, .016, .011], 'chrome', [side * (x - .03), 1.113, -3.492], undefined, .002);
    }
    for (const y of [.904, 1.267, 1.657]) P.box(rear, [.075, .040, .017], 'chrome', [side * .624, y, -3.486], undefined, .003);
    P.box(rear, [.070, .027, .010], 'tail', [side * .592, 1.796, -3.488], undefined, .005);
    P.box(rear, [.055, .33, .055], 'gunmetal', [side * .455, .423, -3.441], undefined, .005);
  }
  P.box(rear, [1.34, .13, .065], 'chrome', [0, .414, -3.465], undefined, .008);
  P.box(rear, [1.20, .062, .057], 'steel', [0, .232, -3.46], undefined, .005);
  for (const side of [-1, 1]) {
    for (const [i, material] of ['tail', 'tail', 'amber'].entries()) {
      P.cyl(rear, .023, .012, material, [side * (.54 - i * .073), .419, -3.493], Z_AXIS, undefined, 20);
    }
  }
  P.box(rear, [.20, .055, .007], 'dark', [0, .414, -3.498], undefined, .002);

  batchStatic(group);
  return { group, wheels, panels: [] };
}
