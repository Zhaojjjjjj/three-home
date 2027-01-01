import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { solveLeg } from './kinematics.js';

// Blender 精模（4096 烘焙部件版 GLB）挂铰链跟步态，feature flag ?model=glb。
// 边界：只支持机器人形态。state.transform 或 transformTarget 非 0 时隐藏
// GLB 模型、显示旧程序化模型，变形/货运演示仍走旧模型全功能；flag 关闭时
// 本模块不加载，旧模型行为不变。
//
// 枢轴处理：GLB 部件原点在各自几何中心（Blender 导出），不能直接当关节转。
// 这里按部件命名映射到铰链组，几何顶点烘焙为 (modelPos - jointPivot) * S，
// 铰链组原点即模型关节中心（hip/knee/ankle/shoulder/elbow/wrist/neck），
// 旋转绕真实关节，不绕部件中心。
//
// 驱动：骨盆/躯干/头/肩/肘/腕复制旧关节局部四元数（静止姿态两边均为单位
// 四元数，模型自身站姿即静止姿态）；腿部比例与旧模型不同（大腿/小腿比
// 1.48:1.90 vs 旧 0.85:0.96），复制角度会让脚掌浮空/穿地，故以旧脚掌
// 世界位姿为目标、用模型腿长重解两连杆 IK，落点与旧步态一致（横向按
// 模型站宽缩放）。手指/车轮本期刚性跟随腕/小腿，不单独活动；跨关节活塞
// 刚性挂一侧，极端弯曲时另一端会脱开（已知穿帮点）。

const S = 0.4808; // 模型高 8.26 -> 3.97，与旧机器人同高；髋高 3.90*S=1.875 与旧髋关节一致
const PIVOT = {
  pelvis: [0, 3.90, 0],
  torso: [0, 4.62, 0],
  head: [0, 6.87, 0],
  shoulderL: [-1.38, 6.28, 0], shoulderR: [1.38, 6.28, 0],
  elbowL: [-1.56, 5.00, -0.02], elbowR: [1.56, 5.00, -0.02],
  wristL: [-1.56, 3.68, 0], wristR: [1.56, 3.68, 0],
  hipL: [-0.56, 3.90, 0], hipR: [0.56, 3.90, 0],
  kneeL: [-0.60, 2.42, -0.02], kneeR: [0.60, 2.42, -0.02],
  ankleL: [-0.58, 0.52, -0.05], ankleR: [0.58, 0.52, -0.05],
};
const L1 = (3.90 - 2.42) * S, L2 = (2.42 - 0.52) * S;
// 旧脚掌原点到鞋底 0.08，GLB 踝关节到鞋底 (0.52-0.01)*S=0.245，差 0.165：
// IK 目标沿旧脚掌局部 +Y 抬高此差，鞋底面与旧步态重合。
const ANKLE_LIFT = 0.165;
// 旧站宽脚掌 x=±0.34，模型踝 x=±0.58*S=±0.279，落点横向按此比缩放。
const STANCE_SCALE = (0.58 * S) / 0.34;
// 站姿改造（造型建议 02）：双脚外移约半个脚掌宽、脚尖外转 7°、骨盆微沉
// 让膝盖带一点弯，整块脚底接地。外移量同步作用于步态落点与鞋底接触影，
// 行走时站宽一致，不只静止姿态好看。
const STANCE_WIDEN = 0.09;
const TOE_OUT = 7 * Math.PI / 180;
const PELVIS_DROP = 0.035;

function groupFor(name) {
  let m = name.match(/^L([01])_(.+)$/);
  if (m) {
    const side = m[1] === '0' ? 'L' : 'R', rest = m[2];
    if (/^(foot_|heel|ankle)/.test(rest)) return 'ankle' + side;
    if (/^(shin_|calf|wheel_|knee_)/.test(rest)) return 'knee' + side;
    return 'hip' + side; // thigh_*, hip_*
  }
  m = name.match(/^A([01])_(.+)$/);
  if (m) {
    const side = m[1] === '0' ? 'L' : 'R', rest = m[2];
    if (/^(wrist|fist|finger|thumb)/.test(rest)) return 'wrist' + side;
    if (/^(forearm|elbow)/.test(rest)) return 'elbow' + side;
    return 'shoulder' + side; // sh_joint, pauldron*, stack*, upper*
  }
  if (/^(pelvis_|hip_skirt|hip_shard|abdomen|waist_pist)/.test(name)) return 'pelvis';
  if (/^(chest_|pec_|shield_|grille|headlight|fog_|intake|sidechrome|apron|waist_plate|sternum|collar|pack_|tank_|brow_visor|wiper)/.test(name)) return 'torso';
  return 'head'; // neck, throat, face*, brow*, eye*, mouth*, chin, cheek*, jaw*, helmet*, ear*, antenna*, side_fin*, crest*, nose
}

// 材质四分（造型建议材质表）：按 GLB 材质名覆盖参数，拉开车漆/拉丝铝/
// 深色钢/橡胶的反射层次。烘焙 roughness/metalness 图集是双材质共用一张，
// 因子乘贴图达不到目标区间，故四分材质摘掉这两张贴图用定值，磨损细节
// 仍在 basecolor 里。车漆转 MeshPhysicalMaterial 保留清漆感。
const MATERIAL_TIERS = {
  Paint_Red:    { roughness: 0.29, metallic: 0, env: 1.0,  clearcoat: true },
  Paint_Blue:   { roughness: 0.29, metallic: 0, env: 1.0,  clearcoat: true },
  Paint_Silver: { roughness: 0.32, metallic: 0, env: 1.0,  clearcoat: true },
  Chrome:       { roughness: 0.42, metallic: 1, env: 1.15 }, // 拉丝铝筒
  Steel:        { roughness: 0.50, metallic: 1, env: 0.9 },  // 深色钢
  Gunmetal:     { roughness: 0.52, metallic: 1, env: 0.9 },
  InnerFrame:   { roughness: 0.55, metallic: 1, env: 0.85 },
  BrassDark:    { roughness: 0.50, metallic: 1, env: 0.9 },
  Rubber:       { roughness: 0.76, metallic: 0, env: 0.55 }, // 轮胎橡胶
};
function applyMaterialTiers(scene) {
  const replaced = new Map();
  scene.traverse(o => {
    if (!o.isMesh) return;
    if (replaced.has(o.material)) { o.material = replaced.get(o.material); return; }
    if (o.material.name === 'GlassSmoke') {
      // 风挡环境反射增强（建议 05）：降粗糙度、提环境反射强度，
      // 倒影随视角移动；金属度下调避免反射发灰。
      o.material.roughness = 0.10;
      o.material.metalness = 0.2;
      o.material.envMapIntensity = 1.8;
      return;
    }
    if (o.material.name === 'EyeGlow') {
      // 眼窝蓝色发光面加强（建议 06），镜片中心亮点由小光晕 sprite 补。
      o.material.emissiveIntensity = 2.4;
      return;
    }
    const tier = MATERIAL_TIERS[o.material.name];
    if (!tier) return;
    let mat = o.material;
    if (tier.clearcoat) {
      mat = new THREE.MeshPhysicalMaterial();
      mat.copy(o.material);
      mat.clearcoat = 0.55;
      mat.clearcoatRoughness = 0.28;
    }
    mat.roughness = tier.roughness;
    mat.metalness = tier.metallic;
    mat.roughnessMap = null;
    mat.metalnessMap = null;
    mat.envMapIntensity = tier.env;
    mat.needsUpdate = true;
    replaced.set(o.material, mat);
    o.material = mat;
  });
}

// 眼部小光晕（建议 06）：无 bloom 管线，用加色 sprite 把泛光止于眼窝，
// 中心亮、边缘快速衰减，保留镜片中心亮点感。
function addEyeHalos(headGroup) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(220,240,255,0.95)');
  grad.addColorStop(0.25, 'rgba(120,190,255,0.55)');
  grad.addColorStop(0.6, 'rgba(60,120,255,0.16)');
  grad.addColorStop(1, 'rgba(40,90,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  for (const x of [-0.142, 0.142]) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture, blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true, opacity: 0.85,
    }));
    sprite.name = 'glb-eye-halo';
    sprite.position.set(x * S, (7.422 - PIVOT.head[1]) * S, 0.345 * S);
    sprite.scale.set(0.16, 0.10, 1);
    headGroup.add(sprite);
  }
}

export async function createGlbModel(root, rig, state) {
  const draco = new DRACOLoader();
  draco.setDecoderPath('./vendor/draco/');
  // JS (asm.js) 解码器已入库，免传 draco_decoder.wasm 二进制；zz 只需上传
  // GLB 一个文件。将来 GLB 转默认时可去掉此行切回 wasm（下载更小、解码更快）。
  draco.setDecoderConfig({ type: 'js' });
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  const gltf = await loader.loadAsync('./assets/optimus-4096-parts.glb');
  applyMaterialTiers(gltf.scene);

  const groups = {};
  const mk = (name, parent, pos) => {
    const g = new THREE.Group();
    g.name = 'glb-' + name;
    g.position.set(...pos);
    parent.add(g);
    groups[name] = g;
    return g;
  };
  const scaled = p => p.map(v => v * S);
  const rel = (a, b) => scaled(a.map((v, i) => v - b[i]));

  const group = new THREE.Group();
  group.name = 'glb-optimus';
  const pelvisRest = new THREE.Vector3(0, PIVOT.pelvis[1] * S - 0.005, 0);
  mk('pelvis', group, pelvisRest.toArray());
  mk('torso', groups.pelvis, rel(PIVOT.torso, PIVOT.pelvis));
  mk('head', groups.torso, rel(PIVOT.head, PIVOT.torso));
  for (const side of ['L', 'R']) {
    mk('shoulder' + side, groups.torso, rel(PIVOT['shoulder' + side], PIVOT.torso));
    mk('elbow' + side, groups['shoulder' + side], rel(PIVOT['elbow' + side], PIVOT['shoulder' + side]));
    mk('wrist' + side, groups['elbow' + side], rel(PIVOT['wrist' + side], PIVOT['elbow' + side]));
    mk('hip' + side, groups.pelvis, rel(PIVOT['hip' + side], PIVOT.pelvis));
    // IK 要求膝/踝组位于大腿/小腿轴线正下方 [0,-L,0]；模型膝踝 x/z 与髋有
    // ≤0.04 的小偏移，几何烘焙时按真实枢轴偏移，关节中心视觉偏差 <2cm。
    mk('knee' + side, groups['hip' + side], [0, -L1, 0]);
    mk('ankle' + side, groups['knee' + side], [0, -L2, 0]);
  }

  // 部件 -> 铰链组 x 材质合并，draw call = 合并后 mesh 数。
  const buckets = new Map();
  const partCounts = {};
  let parts = 0;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    parts++;
    const gname = groupFor(o.name);
    partCounts[gname] = (partCounts[gname] || 0) + 1;
    const pivot = PIVOT[gname];
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    geo.translate(-pivot[0], -pivot[1], -pivot[2]);
    geo.scale(S, S, S);
    const key = gname + '|' + o.material.name;
    if (!buckets.has(key)) buckets.set(key, { gname, material: o.material, geos: [] });
    buckets.get(key).geos.push(geo);
  });

  let drawCalls = 0, tris = 0, mergeFallbacks = 0;
  for (const { gname, material, geos } of buckets.values()) {
    let merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) { merged = geos[0]; mergeFallbacks += geos.length - 1; }
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `glb-${gname}-${material.name}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    groups[gname].add(mesh);
    drawCalls++;
    const g = mesh.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  }
  root.add(group);
  addEyeHalos(groups.head);

  const j = rig.joints;
  const hipsRest = new THREE.Vector3(0, 1.985, 0);
  const legs = ['L', 'R'].map(side => ({
    side,
    old: side === 'L' ? j.legL : j.legR,
    rig: { hip: groups['hip' + side], knee: groups['knee' + side], foot: groups['ankle' + side], L1, L2 },
  }));
  const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
  const stats = { parts, partCounts, drawCalls, tris: Math.round(tris), mergeFallbacks, scale: S, L1, L2 };
  let reachError = 0;

  function sync(adjustPatches=false) {
    const active = state.transform === 0 && state.transformTarget === 0;
    group.visible = active;
    rig.group.visible = !active;
    if (!active) return;
    groups.pelvis.position.copy(pelvisRest).add(tmpV.copy(j.hips.position).sub(hipsRest));
    groups.pelvis.position.y -= PELVIS_DROP;
    groups.pelvis.quaternion.copy(j.hips.quaternion);
    groups.torso.quaternion.copy(j.torso.quaternion);
    groups.head.quaternion.copy(j.head.quaternion);
    for (const [side, arm] of [['L', j.armL], ['R', j.armR]]) {
      groups['shoulder' + side].quaternion.copy(arm.shoulder.quaternion);
      groups['elbow' + side].quaternion.copy(arm.elbow.quaternion);
      groups['wrist' + side].quaternion.copy(arm.wrist.quaternion);
    }
    root.updateMatrixWorld(true);
    reachError = 0;
    const rootQ = root.getWorldQuaternion(new THREE.Quaternion());
    for (const { side, old, rig: legRig } of legs) {
      old.foot.getWorldPosition(tmpV);
      old.foot.getWorldQuaternion(tmpQ);
      // 脚尖外转：在 root 局部空间绕 Y 转 TOE_OUT，左右镜像。
      const yaw = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0), (side === 'L' ? -1 : 1) * TOE_OUT);
      tmpQ.premultiply(rootQ.clone().multiply(yaw).multiply(rootQ.clone().invert()));
      const target = tmpV.clone().add(new THREE.Vector3(0, ANKLE_LIFT, 0).applyQuaternion(tmpQ));
      const local = root.worldToLocal(target.clone());
      local.x = local.x * STANCE_SCALE + Math.sign(local.x || (side === 'L' ? -1 : 1)) * STANCE_WIDEN;
      target.copy(root.localToWorld(local));
      const pole = old.knee.getWorldPosition(new THREE.Vector3());
      const res = solveLeg(groups.pelvis, legRig, target, pole, tmpQ.clone());
      reachError = Math.max(reachError, res.reachError);
    }
    // 旧鞋底接触影跟随旧脚掌 x=±0.34，横向收至模型站宽。
    if (adjustPatches) sceneBootPatches(root);
  }
  function sceneBootPatches(rootNode) {
    const scene = rootNode.parent;
    if (!scene) return;
    for (const side of ['L', 'R']) {
      const patch = scene.getObjectByName('sole-contact-' + side);
      if (!patch || !patch.visible) continue;
      const local = rootNode.worldToLocal(patch.position.clone());
      local.x = local.x * STANCE_SCALE + Math.sign(local.x || (side === 'L' ? -1 : 1)) * STANCE_WIDEN;
      patch.position.copy(rootNode.localToWorld(local));
      patch.position.y = 0.004;
    }
  }

  return { group, groups, stats, sync, get reachError() { return reachError; } };
}
