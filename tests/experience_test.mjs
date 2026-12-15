import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const moduleURL = new URL('../src/experience.js', import.meta.url);
const { createExperience } = existsSync(moduleURL) ? await import(moduleURL) : {};
const snapshot = (values = {}) => ({
  transform: 0, transformTarget: 0, x: 0, z: 0, yaw: 0,
  velocity: 0, observation: 0, eligible: true,
  introduced: true, attached: false, lowering: false, doorsBusy: false,
  pinX: 0, pinZ: -4, pinYaw: 0, distance: 0, yawError: 0, aligned: true, ...values
});
const truck = { transform: 1, transformTarget: 1 };
const tourTest = (name, run) => test(name, { skip: !createExperience }, run);
const attached = values => snapshot({ ...truck, attached: true, ...values });
const atDelivery = values => attached({ pinZ: 20, ...values });
function pickup(experience) {
  const before = snapshot(truck), after = attached();
  experience.startJob(before);
  assert.equal(typeof experience.recordCoupling, 'function', '缺少真实摘挂接受边沿');
  experience.recordCoupling(before, after);
  experience.update(.05, after);
}
function park(experience) {
  for (let i = 0; i < 10; i++) experience.update(.05, atDelivery());
}

test('体验模块提供可单独测试的状态入口', () => {
  assert.equal(typeof createExperience, 'function', '缺少可选引导状态模块 createExperience');
});

tourTest('默认自由模式不自行开始引导', () => {
  const experience = createExperience();
  experience.update(10, snapshot({ observation: 4, ...truck, z: 8 }));
  assert.equal(experience.inspect().mode, 'free');
  assert.equal(experience.needsTick, false);
});

tourTest('观察必须是开始之后的新证据，变形与行进均依据实际状态', () => {
  const experience = createExperience();
  experience.startTour(snapshot({ observation: 7 }));
  experience.update(2, snapshot({ observation: 7, transformTarget: 1 }));
  assert.equal(experience.inspect().phase, 'observe');
  experience.update(.05, snapshot({ observation: 8 }));
  assert.equal(experience.inspect().phase, 'transform');
  experience.update(8, snapshot({ observation: 8, transform: .9, transformTarget: 1 }));
  assert.equal(experience.inspect().phase, 'transform');
  experience.update(.05, snapshot({ observation: 8, ...truck, x: 10, z: 12 }));
  assert.equal(experience.inspect().phase, 'drive');
  experience.update(20, snapshot({ observation: 8, ...truck, x: 10, z: 12 }));
  assert.equal(experience.inspect().phase, 'drive', '原地动作不能完成驾驶');
  experience.update(.05, snapshot({ observation: 8, ...truck, x: 10, z: 14.99 }));
  assert.equal(experience.inspect().phase, 'drive');
  experience.update(.05, snapshot({ observation: 8, ...truck, x: 10, z: 15 }));
  assert.equal(experience.inspect().phase, 'complete');
  assert.equal(experience.needsTick, false);
});

tourTest('暂停、隐藏、失焦和手动 step 的观测不推进', () => {
  const experience = createExperience();
  experience.startTour(snapshot());
  experience.update(5, snapshot({ observation: 1, ...truck, z: 10, eligible: false }));
  assert.equal(experience.inspect().phase, 'observe');
  experience.update(.05, snapshot({ observation: 1, ...truck, z: 10 }));
  assert.equal(experience.inspect().phase, 'drive');
  experience.update(5, snapshot({ observation: 1, ...truck, z: 13, eligible: false }));
  assert.equal(experience.inspect().phase, 'drive');
});

tourTest('恢复后不补计暂停、失焦或手动 step 期间的位移', () => {
  const experience = createExperience();
  experience.startTour(snapshot());
  experience.update(.05, snapshot({ observation: 1, ...truck }));
  experience.update(.05, snapshot({ observation: 1, ...truck, z: 2 }));
  experience.update(5, snapshot({ observation: 1, ...truck, z: 12, eligible: false }));
  experience.update(.05, snapshot({ observation: 1, ...truck, z: 12 }));
  assert.equal(experience.inspect().phase, 'drive', '恢复后补计了不合格位移');
  experience.update(.05, snapshot({ observation: 1, ...truck, z: 12.99 }));
  assert.equal(experience.inspect().phase, 'drive');
  experience.update(.05, snapshot({ observation: 1, ...truck, z: 13 }));
  assert.equal(experience.inspect().phase, 'complete', '暂停前的有效驾驶应保留');
});

tourTest('变回机器人后的行走不在重新变成卡车时补计', () => {
  const experience = createExperience();
  experience.startTour(snapshot(truck));
  experience.update(.05, snapshot({ observation: 1, ...truck }));
  experience.update(.05, snapshot({ observation: 1, z: 8 }));
  experience.update(.05, snapshot({ observation: 1, ...truck, z: 8 }));
  assert.equal(experience.inspect().phase, 'drive');
  experience.update(.05, snapshot({ observation: 1, ...truck, z: 11 }));
  assert.equal(experience.inspect().phase, 'complete');
});

tourTest('已有卡车可以继续驾驶，变回机器人不能完成驾驶', () => {
  const experience = createExperience();
  experience.startTour(snapshot(truck));
  experience.update(.05, snapshot({ ...truck, observation: 1, z: 2 }));
  assert.equal(experience.inspect().phase, 'drive');
  experience.update(.05, snapshot({ observation: 1, z: 8 }));
  assert.equal(experience.inspect().phase, 'drive');
});

tourTest('跳过、重开与全局重置不保留旧阶段', () => {
  const experience = createExperience();
  experience.startTour(snapshot());
  experience.update(.05, snapshot({ observation: 1 }));
  experience.skipTour();
  assert.equal(experience.inspect().mode, 'free');
  experience.startTour(snapshot({ observation: 1, ...truck }));
  assert.equal(experience.inspect().phase, 'observe');
  experience.update(.05, snapshot({ observation: 1, ...truck, z: 9 }));
  assert.equal(experience.inspect().phase, 'observe');
  experience.reset();
  assert.equal(experience.inspect().mode, 'free');
  assert.equal(experience.needsTick, false);
});

tourTest('inspect 返回副本，调用者不能改写体验进度', () => {
  const experience = createExperience();
  experience.startTour(snapshot());
  experience.inspect().phase = 'complete';
  assert.equal(experience.inspect().phase, 'observe');
});

test('作业只能显式开始，完全变形后等待真实挂接', () => {
  const experience = createExperience();
  assert.equal(typeof experience.startJob, 'function', '缺少单条货运 startJob');
  experience.startJob(snapshot());
  assert.deepEqual([experience.inspect().mode, experience.inspect().phase], ['job', 'transform']);
  experience.update(6, snapshot({ transform: .99, transformTarget: 1 }));
  assert.equal(experience.inspect().phase, 'transform');
  experience.update(.05, snapshot(truck));
  assert.equal(experience.inspect().phase, 'pickup');
  experience.update(20, snapshot({ ...truck, attached: true, pinZ: 20 }));
  assert.equal(experience.inspect().phase, 'pickup', 'attached 本身不是挂接前对准的证据');
  assert.equal(experience.needsTick, false);
  experience.reset();
  assert.equal(experience.inspect().mode, 'free');
});

test('只有真实接受边沿且挂接前合法的对准可进入运输', () => {
  for (const invalid of [
    { introduced: false }, { transform: .9 }, { velocity: .016 }, { doorsBusy: true },
    { lowering: true }, { distance: .16 }, { yawError: .31 }, { aligned: false }, { eligible: false }
  ]) {
    const experience = createExperience();
    experience.startJob(snapshot(truck));
    assert.equal(typeof experience.recordCoupling, 'function', '缺少真实摘挂接受边沿');
    experience.recordCoupling(snapshot({ ...truck, ...invalid }), attached());
    experience.update(.05, attached());
    assert.notEqual(experience.inspect().phase, 'transport', JSON.stringify(invalid));
  }
  const experience = createExperience();
  pickup(experience);
  assert.equal(experience.inspect().phase, 'transport');
  assert.equal(experience.needsTick, false);
});

test('交付连续驻车窗口有限，任何条件中断都重新计时', () => {
  for (const invalid of [
    { pinX: 1.201 }, { pinYaw: Math.PI/12 + .001 }, { velocity: .016 },
    { doorsBusy: true }, { eligible: false }, { pinZ: 22 }
  ]) {
    const experience = createExperience(); pickup(experience);
    for (let i = 0; i < 8; i++) experience.update(.05, atDelivery());
    assert.equal(experience.inspect().phase, 'park');
    assert.equal(experience.needsTick, true);
    experience.update(.05, atDelivery(invalid));
    assert.equal(experience.needsTick, false, JSON.stringify(invalid));
    experience.update(.05, atDelivery());
    assert.equal(experience.inspect().phase, 'park', JSON.stringify(invalid));
    for (let i = 0; i < 9; i++) experience.update(.05, atDelivery());
    assert.equal(experience.inspect().phase, 'unload');
    assert.equal(experience.needsTick, false, '已获卸厢资格不能永久唤醒');
  }
});

test('驶过、点击摘厢或支腿未落地都不算完成', () => {
  const experience = createExperience(); pickup(experience);
  experience.update(.05, atDelivery({ velocity: 2 }));
  experience.update(.05, atDelivery({ pinZ: 23 }));
  assert.equal(experience.inspect().phase, 'transport');
  park(experience);
  assert.equal(experience.inspect().phase, 'unload');
  experience.recordCoupling(atDelivery(), atDelivery({ lowering: true }));
  assert.equal(experience.inspect().phase, 'unload', '事件不能替生产帧直接推进');
  experience.update(.05, atDelivery({ lowering: true }));
  assert.equal(experience.inspect().phase, 'lowering');
  experience.update(.05, atDelivery({ lowering: true }));
  assert.equal(experience.inspect().phase, 'lowering');
  experience.update(.05, atDelivery({ attached: false, lowering: false }));
  assert.equal(experience.inspect().phase, 'complete');
  assert.equal(experience.needsTick, false);
});

test('区外提前摘厢可以真实重挂恢复，但不能凭停放货厢通关', () => {
  const experience = createExperience(); pickup(experience);
  experience.recordCoupling(attached(), attached({ lowering: true }));
  experience.update(.05, attached({ lowering: true }));
  experience.update(.05, snapshot({ ...truck, attached: false }));
  assert.equal(experience.inspect().phase, 'recover');
  experience.update(3, atDelivery({ attached: false }));
  assert.equal(experience.inspect().phase, 'recover');
  experience.recordCoupling(snapshot(truck), attached());
  experience.update(.05, attached());
  assert.equal(experience.inspect().phase, 'transport');
  park(experience);
  assert.equal(experience.inspect().phase, 'unload');
});

test('过期驻车资格与卸厢凭据不能在移动、开门或离焦后复用', () => {
  for (const invalid of [{ velocity: .02 }, { pinZ: 22 }, { doorsBusy: true }, { eligible: false }]) {
    const experience = createExperience(); pickup(experience); park(experience);
    experience.recordCoupling(atDelivery(), atDelivery({ lowering: true }));
    experience.update(.05, atDelivery({ lowering: true }));
    experience.update(.05, atDelivery({ lowering: true, ...invalid }));
    experience.update(.05, atDelivery({ attached: false }));
    assert.equal(experience.inspect().phase, 'recover', JSON.stringify(invalid));
  }
  const experience = createExperience(); pickup(experience); park(experience);
  experience.recordCoupling(atDelivery({ velocity: .02 }), atDelivery({ lowering: true }));
  experience.update(.05, atDelivery({ attached: false }));
  assert.equal(experience.inspect().phase, 'recover');
});

test('恢复后零生产帧立即摘厢不能复用失效的连续驻车资格', () => {
  const experience = createExperience(); pickup(experience); park(experience);
  experience.update(0, atDelivery({ eligible: false }));
  experience.recordCoupling(atDelivery(), atDelivery({ lowering: true }));
  experience.update(.05, atDelivery({ lowering: true }));
  experience.update(.05, atDelivery({ attached: false }));
  assert.equal(experience.inspect().phase, 'recover', '暂停或失焦前的卸厢资格被恢复后立即复用');
  assert.equal(experience.needsTick, false);
});

test('暂停期间的挂接和旧任务事件不能在恢复或重试后补记', () => {
  const experience = createExperience();
  experience.startJob(snapshot(truck));
  assert.equal(typeof experience.recordCoupling, 'function', '缺少真实摘挂接受边沿');
  experience.recordCoupling(snapshot({ ...truck, eligible: false }), attached({ eligible: false }));
  experience.update(.05, attached());
  assert.notEqual(experience.inspect().phase, 'transport');
  experience.recordCoupling(snapshot(truck), attached());
  experience.startJob(snapshot(truck));
  experience.update(.05, attached());
  assert.notEqual(experience.inspect().phase, 'transport');
  pickup(experience);park(experience);
  experience.recordCoupling(atDelivery(), atDelivery({ lowering: true }));
  experience.reset();
  experience.update(1, atDelivery({ attached: false }));
  assert.equal(experience.inspect().mode, 'free');
  assert.equal(experience.needsTick, false);
});

test('交付记录只在合格摘厢落地后生成，冻结终点数据并随重试清空', () => {
  const e = createExperience();
  pickup(e);
  park(e);
  e.recordCoupling(atDelivery(), atDelivery({ lowering: true }));
  e.update(.05, atDelivery({ lowering: true }));
  assert.equal(e.deliveryRecord, null);
  e.update(.05, atDelivery({ attached: false, pinX: .1, pinZ: 20.05, pinYaw: Math.PI / 36 }));
  const record = e.deliveryRecord;
  assert.ok(Object.isFrozen(record));
  assert.ok(Math.abs(record.offsetMeters - Math.hypot(.1,.05)) < 1e-8);
  assert.ok(Math.abs(record.headingDegrees - 5) < 1e-8);
  e.update(1, atDelivery({ pinZ: 0 }));
  assert.equal(e.deliveryRecord, record);
  e.startJob(snapshot(truck));
  assert.equal(e.deliveryRecord, null);
  e.update(.05, atDelivery({ attached: false }));
  assert.equal(e.deliveryRecord, null);
});

import {cargoGeometryBounds, cargoEnvelopeClearance, cargoEnvelope} from '../src/vehicle-specs.js';
import {getScenario, docking, touchedPost, trailer} from '../src/scenarios.js';
import {createAttempts} from '../src/attempts.js';

test('货厢验收包络来自模型外包络与显式余量，保持现有尺寸', () => {
  assert.deepEqual(cargoGeometryBounds, {halfWidth:.7035, rear:-5.304, front:.2505});
  assert.deepEqual(cargoEnvelopeClearance, {side:.0015, rear:.001, front:.0005});
  assert.deepEqual(cargoEnvelope, {halfWidth:.705, rear:-5.305, front:.251});
  assert.deepEqual(trailer, cargoEnvelope);
});


test('车位在自身坐标系内检查四角，平行越线不能卸厢，轻微斜停允许交付', () => {
  for (const id of ['straight','turn']) {
    const route=getScenario(id), {x,z,yaw}=route.delivery;
    const pose=(lateral,angle)=>atDelivery({pinX:x+lateral*Math.cos(yaw),pinZ:z-lateral*Math.sin(yaw),pinYaw:yaw+angle});
    const e=createExperience(route);pickup(e);
    const over=pose(1,0);
    assert.ok(docking(route,over).excess>.60);
    e.update(.5,over);assert.equal(e.inspect().phase,'transport');
    const tail=pose(0,.12);
    const off=docking(route,tail);
    assert.ok(!off.inside && off.corner.startsWith('厢尾'));
    e.update(.5,tail);assert.equal(e.inspect().phase,'transport');
    const within=pose(0,.025);
    e.update(.5,within);assert.equal(e.inspect().phase,'unload');
    e.recordCoupling(within,{...within,lowering:true});
    e.update(.05,{...within,attached:false});
    assert.equal(e.inspect().phase,'complete');assert.equal(e.deliveryRecord.inside,true);
  }
});

test('转弯时厢尾触柱中止本次试跑，重试清除碰撞状态', () => {
  const route=getScenario('turn'),post=route.obstacles[0];
  const pose={x:post.x+5,z:post.z,yaw:Math.PI/2};
  const hit=touchedPost(route,pose,trailer);
  assert.equal(hit,post.name);
  assert.equal(touchedPost(route,{...pose,z:post.z+2},trailer),'');
  const e=createExperience(route);pickup(e);e.update(.02,attached({obstacle:hit,contactPart:'trailer'}));
  e.update(.5,attached({pinX:20,pinZ:14,pinYaw:Math.PI/2}));
  assert.equal(e.inspect().phase,'obstructed');assert.equal(e.deliveryRecord,null);
  assert.deepEqual(e.collision,{obstacle:post.name,part:'trailer',phase:'transport'});
  pickup(e);assert.equal(e.inspect().phase,'transport');assert.equal(e.collision,null);
});

test('本地复盘保留重试、前台阶段时间、碰柱、完成和中断，可无存储使用', () => {
  const store=new Map(),storage={getItem:key=>store.get(key),setItem:(key,data)=>store.set(key,data)};
  let clock=0;const a=createAttempts(storage,()=>clock),r=getScenario('turn');
  a.start(r,'pickup',false);clock=1000;a.update('transport',true);
  clock=3000;a.update('transport',false);clock=12000;a.update('transport',true);
  clock=13000;a.start(r,'pickup',true);
  clock=13500;a.update('obstructed',true);a.start(r,'pickup',true);
  clock=14500;a.update('complete',true);a.start(r,'pickup',false);
  const list=JSON.parse(createAttempts(storage).export()).attempts;
  assert.deepEqual(list.map(row=>row.outcome),['重试','碰柱','交付完成','中断']);
  assert.deepEqual(list[0].stages,{pickup:1,transport:3});
  assert.deepEqual(list.map(row=>row.retry),[0,1,2,0]);
  assert.equal(list[0].version,r.version);
  const empty=createAttempts(null);empty.start(r,'pickup',false);empty.finish('退出');
  assert.equal(JSON.parse(empty.export()).attempts[0].outcome,'退出');
});
