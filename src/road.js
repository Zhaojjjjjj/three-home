import * as THREE from 'three';

import {tractor} from './scenarios.js';
const advance = (value, target, amount) => value + Math.sign(target-value)*Math.min(Math.abs(target-value),amount);

export function createRoadDrive(actor, rig, spec=tractor) {
  const road = {velocity:0, steer:0, braking:false, turn:0};
  function reset() {
    Object.assign(road,{velocity:0,steer:0,braking:false,turn:0});
    for (const knuckle of rig.mechanisms.steering) knuckle.rotation.y=0;
  }
  function drive(dt,input,speed) {
    const pedal = Number(!!input.forward)-Number(!!input.back);
    road.turn = Number(!!input.left)-Number(!!input.right);
    const opposed = pedal*road.velocity < -.015;
    road.braking = opposed || !!input.brake || !!input.blocked;
    const target = road.braking ? 0 : pedal*(pedal<0 ? 1.35 : 2.9)*speed;
    road.velocity = input.blocked ? 0 : advance(road.velocity,target,dt*(road.braking?5.5:pedal?1.9:1.25));
    road.steer = THREE.MathUtils.damp(road.steer,road.turn*.52,7,dt);
    const curvature = Math.tan(road.steer)/spec.wheelbase;
    for (const knuckle of rig.mechanisms.steering) {
      const inside = knuckle.userData.side || 0;
      const ackermann = Math.atan2(Math.tan(road.steer),1-inside*.60*curvature);
      knuckle.rotation.y = (knuckle.userData.steeringSign ?? -1)*ackermann;
    }
    const travel = road.velocity*dt;
    const yawStep = travel*curvature;
    const heading = actor.rotation.y+yawStep*.5;
    actor.position.x += Math.sin(heading)*travel;
    actor.position.z += Math.cos(heading)*travel;
    actor.rotation.y += yawStep;
    for (const wheel of rig.wheels) wheel.rotation.x += travel / wheel.userData.radius;
  }
  return {road,drive,reset};
}

export function createRoadEquipment(rig,materials) {
  const switches = {headlamps:false,hazards:false,wipers:false};
  const headlamps=[-1,1].map(side=>{
    const beam=new THREE.SpotLight('#ffe8c2',0,7,.34,.70,2);
    beam.position.set(side*.55,0,.07);beam.target.position.set(side*.69,-.54,3.8);
    rig.mechanisms.lights.add(beam,beam.target);return beam;
  });
  let sweep=0,flash=0;
  function update(dt,active,road) {
    const signalling=active && (switches.hazards || road.turn!==0);
    flash = signalling ? (flash+dt)%.84 : 0;
    const bright=flash<.40;
    materials.signalL.emissiveIntensity=signalling && bright && (switches.hazards || road.turn>0) ? 5 : .02;
    materials.signalR.emissiveIntensity=signalling && bright && (switches.hazards || road.turn<0) ? 5 : .02;
    materials.tail.emissiveIntensity=active && road.braking ? 4.8 : active && switches.headlamps ? .65 : .045;
    materials.lamp.emissiveIntensity=active && switches.headlamps ? 6 : .02;
    for (const beam of headlamps) beam.intensity=active && switches.headlamps ? 16 : 0;
    materials.amber.emissiveIntensity=active && switches.headlamps ? 1.8 : .08;
    if (active && switches.wipers) sweep=(sweep+dt/.98)%1;
    else if (active && sweep>0) {sweep+=dt/.98;if(sweep>=1)sweep=0;}
    else sweep=0;
    for(const pivot of rig.mechanisms.wipers) pivot.rotation.z=(pivot.userData.sweepSign??1)*1.19*(.5-.5*Math.cos(sweep*Math.PI*2));
  }
  function reset(){sweep=0;flash=0;for(const key of Object.keys(switches))switches[key]=false;}
  return {switches,update,reset,get active(){return switches.hazards||switches.wipers||sweep>0;}};
}
