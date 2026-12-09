"""Real-rig regressions for reverse release and gesture support handoffs.

Uses the production page and the existing contract observer; no animation doubles.
MOTION_OUT selects an optional parent directory; output is temporary unless
KEEP_TEST_MEDIA=1. --core selects
only the three original 60 Hz reproductions; default adds dt/cancellation sweeps.
"""
import argparse
import asyncio
import json
import math
import sys

from motion_contract import INSTALL_OBSERVER, Report, launch_options, ready
from qa_output import TestOutput


RUN = r"""({hz,speed,lead,kind,exact}) => {
  const v=window.viewer,q=window.__motionQA,T=v.THREE,dt=1/hz;
  const releasing=kind==='release'||kind==='release-recover';
  v.pause();v.reset({action:releasing?'run':'punch',speed,view:'side'});
  const step=input=>exact?v.step(dt,input):v.motion.update(dt,input);
  for(let i=0;i<Math.round(lead*hz);i++)step(releasing?{back:true}:{});
  const sample=()=>{
    const s=q.sample();
    s.contacts=s.feet.map(f=>{
      const leg=v.rig.joints['leg'+f.side],pivot=f.pitch>=0?.40:-.20;
      const point=leg.foot.localToWorld(new T.Vector3(0,-.08,pivot));
      // Remove the heel/toe roll pivot to compare the stable planted reference,
      // rather than counting the intended roll from heel to forefoot as slip.
      point.sub(new T.Vector3(0,0,pivot).applyAxisAngle(new T.Vector3(0,1,0),v.root.rotation.y));
      return {side:f.side,point:point.toArray(),stance:f.stance,serial:f.plantSerial};
    });
    return s;
  };
  const initial=sample(),pose=q.pose();
  if(['transform','pending-cancel','reverse'].includes(kind))v.setTransformTarget(1);
  if(kind==='cancel')v.setAction('idle');
  if(kind==='walk'||kind==='run')v.setAction(kind);
  const setter=q.delta(pose,q.pose());
  const frames=[sample()];
  let previousPose=q.pose(),maxWorld=0,maxLocal=0,maxAngle=0,reversed=false,transformEntry=null;
  const seconds=kind==='release'?.6:kind==='release-recover'?2.4:['transform','reverse'].includes(kind)?11:3.3;
  for(let i=0;i<Math.ceil(seconds*hz);i++){
    if(kind==='pending-cancel'&&i===Math.round(.1*hz))v.setTransformTarget(0);
    if(kind==='reverse'&&!reversed&&v.inspect().progress>=.45){v.setTransformTarget(0);reversed=true;}
    step({});const s=sample();frames.push(s);
    if(!transformEntry&&s.progress>0){
      s.neutralPlants=s.feet.map(f=>v.root.localToWorld(new T.Vector3(f.side==='L'?-.34:.34,0,0)).toArray());
      transformEntry=s;
    }
    const p=q.pose(),d=q.delta(previousPose,p);s.delta=d;
    maxWorld=Math.max(maxWorld,d.worldPosition);maxLocal=Math.max(maxLocal,d.localPosition);maxAngle=Math.max(maxAngle,d.angle);
    previousPose=p;
  }
  v.step(0,{});
  const invariants=q.invariants();
  const finalFeet=frames[frames.length-1].feet.map(f=>{
    const p=v.root.worldToLocal(new T.Vector3().fromArray(f.plant));
    return Math.hypot(p.x-(f.side==='R'?.34:-.34),p.y,p.z);
  });
  return {hz,speed,lead,kind,initial,setter,frames,maxWorld,maxLocal,maxAngle,invariants,finalFeet,transformEntry,reversed};
}"""


def capture_support(entry):
    # Positive transform progress masks the robot-only contact flags, including
    # the capture frame at Number.EPSILON. Measure the actual soles instead.
    distances = [math.dist(contact['point'], neutral)
                 for contact, neutral in zip(entry['contacts'], entry['neutralPlants'])]
    soles = [foot['soleMinY'] for foot in entry['actualFeet']]
    grounded = sum(math.isfinite(height) and -.02 <= height <= .02 for height in soles)
    valid = (len(distances) == 2 and all(math.isfinite(distance) and distance <= .004 for distance in distances)
             and len(soles) == 2 and grounded == 2)
    return valid, {'centerDistances': distances, 'soleHeights': soles,
                   'groundedFeet': grounded, 'reportedSupportCount': entry['supportCount']}


def summarize(data):
    import math
    frames = data['frames']
    hip_jump = max(math.dist(a['actualHip'], b['actualHip']) for a, b in zip(frames, frames[1:]))
    ankle_jump = max(math.dist(x['ankle'], y['ankle']) for a, b in zip(frames, frames[1:])
                     for x, y in zip(a['actualFeet'], b['actualFeet']))
    slip = 0
    groups = {}
    for s in frames:
        if s['progress'] > 0:
            continue
        for f, contact in zip(s['feet'], s['contacts']):
            if f['stance']:
                key = (f['side'], f['plantSerial'])
                point = contact['point']
                start = groups.setdefault(key, point)
                slip = max(slip, math.hypot(point[0]-start[0], point[2]-start[2]))
    robot = [s for s in frames if s['progress'] == 0]
    return {'hz': data['hz'], 'speed': data['speed'], 'lead': data['lead'],
            'hipJump': hip_jump, 'ankleJump': ankle_jump, 'supportSlip': slip,
            'minimumSole': min(f['soleMinY'] for s in robot for f in s['actualFeet']),
            'reachError': max(f['reachError'] for s in robot for f in s['feet']),
            'unsupportedRobotFrames': sum(s['supportCount'] == 0 for s in robot) if data['kind'] != 'release' else 0,
            'finalProgress': frames[-1]['progress'], 'maxWorld': data['maxWorld'],
            'maxLocal': data['maxLocal'], 'maxAngle': data['maxAngle'],
            'finalFootDistance': max(data['finalFeet']), 'finalSupport': frames[-1]['supportCount'],
            'finalHipOffset': math.dist(frames[-1]['actualHip'], [frames[-1]['root'][0], 1.985, frames[-1]['root'][2]])}


# Physical rates fixed BEFORE implementation: the existing 60 Hz ceilings are
# 10.2/7.8 units/s and 24 rad/s, with hips limited to 4.5 units/s. At 30 Hz a
# smooth physical motion travels twice as far per sample; at 120 Hz half as far.
# Contact slip, IK reach, ground clearance and identity never scale with dt.
RATES = {'ankleJump': .17*60, 'hipJump': .075*60,
         'maxWorld': .17*60, 'maxLocal': .13*60, 'maxAngle': .40*60}


async def ui_recovery_case(page, report):
    await page.evaluate('window.viewer.resume()')
    actions = ('idle', 'walk', 'run', 'wave', 'punch')
    for action in actions:
        button = page.locator(f'[data-action="{action}"]')
        await button.click()
        await page.wait_for_function(
            "action => window.viewer.state.action === action && "
            "document.querySelector(`[data-action=\\\"${action}\\\"]`).getAttribute('aria-pressed') === 'true'",
            arg=action)
        await page.wait_for_timeout(120)
    idle = page.locator('[data-action="idle"]')
    await idle.click()
    await page.wait_for_function(
        "window.viewer.state.action === 'idle' && "
        "document.querySelector('[data-action=\\\"idle\\\"]').getAttribute('aria-pressed') === 'true'")
    await page.wait_for_timeout(120)
    before = await page.evaluate("""() => ({
      root: window.viewer.root.position.toArray(),
      action: window.viewer.state.action,
      velocity: window.viewer.motion.inspect().velocity
    })""")
    await page.locator('canvas').click()
    await page.keyboard.down('w')
    track = await page.evaluate("""() => new Promise(resolve => {
      const v=window.viewer,T=v.THREE,until=performance.now()+450,samples=[];
      function sample(){
        v.scene.updateMatrixWorld(true);
        const s=v.motion.inspect();
        const feet=s.feet.map(f=>{
          const leg=v.rig.joints['leg'+f.side],pivot=f.pitch>=0?.40:-.20;
          const point=leg.foot.localToWorld(new T.Vector3(0,-.08,pivot));
          point.sub(new T.Vector3(0,0,pivot).applyAxisAngle(new T.Vector3(0,1,0),v.root.rotation.y));
          return {side:f.side,point:point.toArray(),stance:f.stance,serial:f.plantSerial,
            soleMinY:f.soleMinY,reachError:f.reachError};
        });
        samples.push({supportCount:s.supportCount,velocity:s.velocity,root:v.root.position.toArray(),
          gaitBlend:s.gaitBlend,phase:s.phase,feet});
        if(performance.now()<until)requestAnimationFrame(sample);else resolve(samples);
      }
      requestAnimationFrame(sample);
    })""")
    await page.keyboard.up('w')
    await page.wait_for_timeout(120)
    after = await page.evaluate("""() => ({
      root: window.viewer.root.position.toArray(),
      action: window.viewer.state.action,
      velocity: window.viewer.motion.inspect().velocity,
      invariants: window.__motionQA.invariants()
    })""")
    held_distance = math.dist(before['root'], track[-1]['root']) if track else 0
    distance = math.dist(before['root'], after['root'])
    report.check('UI action recovery moves while W is held 450ms',
                 before['action'] == 'idle' and after['action'] == 'idle' and held_distance > .04,
                 {'before': before, 'heldDistance': held_distance, 'after': after, 'distance': distance})
    anchors, slip = {}, 0
    for sample in track:
        for foot in sample['feet']:
            if foot['stance']:
                key = (foot['side'], foot['serial'])
                start = anchors.setdefault(key, foot['point'])
                slip = max(slip, math.dist(start, foot['point']))
    support = min((s['supportCount'] for s in track), default=0)
    min_y = min((f['soleMinY'] for s in track for f in s['feet']), default=-1)
    reach = max((f['reachError'] for s in track for f in s['feet']), default=float('inf'))
    first_support = track[0]['supportCount'] if track else 0
    support_trace = [s['supportCount'] for s in track]
    report.check('UI recovery enters movement from grounded support and stays reachable',
                 first_support > 0 and slip <= .002 and min_y >= -.02 and reach <= .035,
                 {'samples': len(track), 'initialSupport': first_support,
                  'minimumSupportDuringGait': support, 'supportTrace': support_trace,
                  'supportSlip': slip, 'minimumSole': min_y, 'reachError': reach})
    serials = {side: [next(f['serial'] for f in s['feet'] if f['side'] == side) for s in track]
               for side in ('L', 'R')}
    serial_steps = {side: [b-a for a,b in zip(values, values[1:])] for side,values in serials.items()}
    monotonic = all(all(step in (0, 1) for step in steps) for steps in serial_steps.values())
    report.check('UI recovery plant serials advance monotonically by contact', monotonic,
                 {'firstLast': {side: (values[0], values[-1]) for side,values in serials.items()},
                  'increments': {side: sorted(set(steps)) for side,steps in serial_steps.items()}})
    report.check('UI recovery preserves rig identity', not after['invariants']['failures'] and
                 after['invariants']['maxScaleError'] <= 1e-6,
                 after['invariants'])


async def main(core, kinds=None):
    with TestOutput('MOTION_OUT', 'motion-regression') as output:
        return await _run(core, kinds, output.path)


async def turning_contacts(page, report):
    for turn in ('left', 'right'):
        metrics = await page.evaluate('''turn => {
          const v=viewer,direction=new v.THREE.Vector3(),loads=[],swings=[];
          let yawError=0,cameraError=0,samples=0;
          v.reset({action:'walk',view:'side'});
          const relativeHeading=()=>v.controls.getAzimuthalAngle()-v.root.rotation.y;
          const initialHeading=relativeHeading();
          for(let i=0;i<240;i++){
            const frame=v.step(1/60,{forward:true,[turn]:true});
            if(i<100)continue;
            const cameraDelta=relativeHeading()-initialHeading;
            cameraError=Math.max(cameraError,Math.abs(Math.atan2(Math.sin(cameraDelta),Math.cos(cameraDelta))));
            for(const foot of frame.feet){
              const leg=v.rig.joints['leg'+foot.side],patch=v.scene.getObjectByName('sole-contact-'+leg.side);
              if(foot.stance&&Math.abs(foot.phase-.32)<.04){
                leg.foot.getWorldDirection(direction);
                const delta=Math.atan2(direction.x,direction.z)-v.root.rotation.y;
                yawError=Math.max(yawError,Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta))));
                loads.push(patch.material.opacity);samples++;
              }
              if(!foot.stance&&foot.soleMinY>.1)swings.push(patch.material.opacity);
            }
          }
          v.seekTransform(1);
          const hidden=['L','R'].every(s=>!v.scene.getObjectByName('sole-contact-'+v.rig.joints['leg'+s].side).visible);
          return {samples,swings:swings.length,yawError,cameraError,planted:Math.min(...loads),raised:Math.min(...swings),hidden};
        }''', turn)
        report.check(f'{turn} turn follows mid-stance heading', metrics['samples'] > 4 and metrics['yawError'] < .15, metrics)
        report.check(f'{turn} side preset keeps the turning actor in profile', metrics['cameraError'] < .002, metrics)
        report.check(f'{turn} boot shadows follow support', metrics['swings'] > 4 and
                     metrics['planted'] > metrics['raised'] + .1 and metrics['hidden'], metrics)


async def steering_reversals(page, report):
    results = await page.evaluate("""() => {
      const v=viewer,T=v.THREE,rows=[];
      for(const travel of ['forward','back','pivot'])for(const speed of [.6,1,1.8]){
        v.motion.reset({action:'walk',speed});
        const plants=new Map();
        let samples=0,angleSum=0,centerCrossing=0,slip=0;
        for(let i=0;i<420;i++){
          const left=Math.floor(i/78)%2===0;
          v.motion.update(1/60,{forward:travel==='forward',back:travel==='back',left,right:!left});
          if(i<80)continue;
          for(const f of v.inspect().feet){
            if(!f.stance)continue;
            const foot=v.rig.joints['leg'+f.side].foot;
            const normal=foot.getWorldDirection(new T.Vector3());
            const yaw=Math.atan2(normal.x,normal.z);
            if(Math.abs(f.phase-.32)<.05){
              const angle=yaw-v.root.rotation.y;
              angleSum+=Math.abs(Math.atan2(Math.sin(angle),Math.cos(angle)));
              samples++;
            }
            const plant=v.root.worldToLocal(new T.Vector3().fromArray(f.plant));
            centerCrossing=Math.max(centerCrossing,(f.side==='R'?-1:1)*plant.x);
            // Recover the ground anchor from the rolling heel or toe of the actual mesh.
            const lever=f.pitch>=0?.40:-.20;
            const contact=foot.localToWorld(new T.Vector3(0,-.08,lever));
            contact.x-=Math.sin(yaw)*lever;contact.z-=Math.cos(yaw)*lever;
            const key=f.side+':'+f.plantSerial;
            if(plants.has(key))slip=Math.max(slip,contact.distanceTo(plants.get(key)));
            else plants.set(key,contact);
          }
        }
        rows.push({travel,speed,samples,meanAngle:angleSum/samples,centerCrossing,slip});
      }
      return rows;
    }""")
    for row in results:
        report.check(f"{row['travel']} at {row['speed']}x replants into alternating turns",
                     row['samples'] > 10 and row['meanAngle'] < .4 and
                     row['centerCrossing'] < .025 and row['slip'] < .002, row)


async def moving_preset(page, report):
    rows = await page.evaluate("""() => {
      const v=viewer,rows=[];
      for(const follow of [true,false]){
        function record(immediate){
          v.reset({action:'run',view:'front',follow});
          v.viewPreset('side',immediate);
          for(let i=0;i<22;i++)v.step(1/30,{forward:true,left:true});
          return {eye:v.camera.position.clone(),aim:v.controls.target.clone()};
        }
        const snap=record(true),tween=record(false);
        rows.push({follow,eye:tween.eye.distanceTo(snap.eye),aim:tween.aim.distanceTo(snap.aim)});
      }
      return rows;
    }""")
    for row in rows:
        report.check(f"moving side preset converges with follow={row['follow']}",
                     row['eye'] < .002 and row['aim'] < .002, row)


async def coasting_turns(page, report):
    rows = await page.evaluate("""() => {
      const v=viewer,rows=[];
      for(const hz of [30,60,120])for(const turn of ['left','right']){
        v.motion.reset();
        const dt=1/hz,sign=turn==='left'?1:-1;
        for(let i=0;i<hz;i++)v.motion.update(dt,{back:true,[turn]:true});
        let backwards=0,wrongWay=0,pivot=0;
        for(let i=0;i<hz;i++){
          const before=v.root.rotation.y;
          v.motion.update(dt,{[turn]:true});
          const yaw=(v.root.rotation.y-before)*sign;
          if(v.state.velocity<-.20){backwards++;if(yaw>0)wrongWay++;}
          if(i>=hz*.6)pivot+=yaw;
        }
        rows.push({hz,turn,backwards,wrongWay,pivot});
      }
      return rows;
    }""")
    for row in rows:
        report.check(f"reverse {row['turn']} release at {row['hz']}Hz coasts into a standing turn",
                     row['backwards'] > 2 and row['wrongWay'] == 0 and row['pivot'] > .2, row)


async def travel_reversals(page, report):
    rows = await page.evaluate("""() => {
      const v=viewer,rows=[];
      for(const hz of [30,60,120])for(const action of ['walk','run'])for(const start of ['forward','back']){
        const dt=1/hz,duty=action==='walk'?.64:.36,next=start==='forward'?'back':'forward';
        v.motion.reset({action});
        let side=null;
        for(let i=0;i<hz*4&&!side;i++){
          v.motion.update(dt,{[start]:true});
          if(i>hz*1.3)side=v.inspect().feet.find(f=>!f.stance&&f.phase>=duty+.04&&f.phase<duty+.11)?.side;
        }
        let lead=null,ankleLead=null,lastPitch=0;
        for(let i=0;side&&i<hz;i++){
          v.motion.update(dt,{[next]:true});
          const f=v.inspect().feet.find(f=>f.side===side);
          if(f.stance){
            const sign=next==='back'?-1:1;
            lead=sign*(f.plant[2]-v.root.position.z);
            ankleLead=sign*(f.ankle[2]-v.root.position.z);
            break;
          }
          lastPitch=f.pitch;
        }
        rows.push({hz,action,start,lead,ankleLead,lastPitch});
      }
      return rows;
    }""")
    for row in rows:
        report.check(f"{row['action']} {row['start']} reversal at {row['hz']}Hz lands into new stride",
                     row['lead'] is not None and .1 < row['lead'] < .6 and .1 < row['ankleLead'] < .65
                     and row['lastPitch'] * (1 if row['start'] == 'forward' else -1) > .04, row)


async def transform_reversals(page, report):
    rows = await page.evaluate("""() => {
      const v=viewer,rows=[];
      for(const hz of [30,60,120])for(const dir of [1,-1]){
        const dt=1/hz,target=dir===1?1:0;
        v.motion.reset();
        v.motion.seekTransform(.5);
        v.motion.setTransformTarget(target);
        const step=()=>{v.motion.update(dt);return v.state.transform};
        const a=step(),b=step(),cruise=(b-a)*hz;
        v.motion.setTransformTarget(1-target);
        let prev=b,speed=cruise,maxChange=0,turnaround=0;
        for(let i=0;i<hz/2;i++){
          const t=step(),rate=(t-prev)*hz;
          maxChange=Math.max(maxChange,Math.abs(rate-speed));
          turnaround=Math.max(turnaround,dir*(t-b));
          prev=t;speed=rate;
        }
        // Also exercise a reversal one frame before the original endpoint.
        v.motion.seekTransform(target-dir*dt*1.05/v.motion.duration);
        v.motion.setTransformTarget(target);
        step();
        v.motion.setTransformTarget(1-target);
        let hitOldEnd=false;
        for(let i=0;i<7*hz && v.state.transform!==1-target;i++){if(step()===target)hitOldEnd=true;}
        rows.push({hz,dir,cruise,speed,maxChange,turnaround,hitOldEnd,final:v.state.transform});
      }
      return rows;
    }""")
    for row in rows:
        report.check(f"transform {row['dir']} reversal at {row['hz']}Hz brakes before changing direction",
                     row['speed'] * row['dir'] < -.17 and 0 < row['turnaround'] < .011 and
                     row['maxChange'] * row['hz'] < 1.81 and not row['hitOldEnd'] and
                     row['final'] == (0 if row['dir'] == 1 else 1), row)


async def _run(core, kinds, out):
    from playwright.async_api import async_playwright
    report = Report()
    rows = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(**launch_options())
        try:
            page = await browser.new_page(viewport={'width': 1000, 'height': 800}, device_scale_factor=1)
            report.observe(page, 'motion-regression')
            probe = await ready(page)
            report.check('production motion API', probe['ok'], probe['missing'])
            await page.evaluate('window.viewer.pause()')
            installed = await page.evaluate(INSTALL_OBSERVER)
            report.check('actual mesh inventory covered', installed['bodyCovered'])
            await moving_preset(page, report)
            await turning_contacts(page, report)
            await steering_reversals(page, report)
            await coasting_turns(page, report)
            await travel_reversals(page, report)
            await transform_reversals(page, report)
            cases = [(60, 1, 109/60, 'release'), (60, 1, 32/60, 'transform'), (60, 1, 48/60, 'cancel')]
            if not core:
                cases += [(hz, speed, 109/60, 'release') for hz in (30, 60, 120) for speed in (.6, 1, 1.8) if (hz, speed) != (60, 1)]
                cases += [(hz, 1, lead, kind) for hz in (30, 60, 120)
                          for lead in (.12, .32, 32/60, .8, 1.2, 1.55, 1.9)
                          for kind in ('cancel', 'transform')
                          if (hz, lead, kind) not in ((60, 32/60, 'transform'), (60, .8, 'cancel'))]
                cases += [(hz, 1, 109/60, 'release-recover') for hz in (30, 60, 120)]
                cases += [(hz, 1, lead, kind) for hz in (30, 60, 120)
                          for lead in (.12, .8, 1.55)
                          for kind in ('walk', 'run', 'pending-cancel', 'reverse')]
                cases += [(hz, 1, 0, 'natural') for hz in (30, 60, 120)]
            if kinds:
                cases = [c for c in cases if c[3] in kinds]
            for index, (hz, speed, lead, kind) in enumerate(cases):
                data = await page.evaluate(RUN, {'hz': hz, 'speed': speed, 'lead': lead, 'kind': kind, 'exact': index < 3})
                metric = summarize(data)
                label = f'{kind} {hz}Hz {speed:g}x at {lead:.4f}s'
                report.check(label + ' setter does not teleport', data['setter']['worldPosition'] < 1e-5 and data['setter']['angle'] < 1e-5, data['setter'])
                dt = 1/hz
                report.check(label + ' no ankle reversal jump', metric['ankleJump'] <= RATES['ankleJump']*dt, metric)
                report.check(label + ' continuous hip handoff', metric['hipJump'] <= RATES['hipJump']*dt, metric)
                report.check(label + ' planted sole remains anchored', metric['supportSlip'] <= .002, metric)
                report.check(label + ' full per-part continuity', all(metric[k] <= RATES[k]*dt for k in ('maxWorld', 'maxLocal', 'maxAngle')), metric)
                grounded = kind not in ('release', 'walk', 'run')
                report.check(label + ' real support and reachable IK', (not grounded or metric['unsupportedRobotFrames'] == 0) and metric['minimumSole'] >= -.02 and metric['reachError'] <= .035, metric)
                if kind == 'transform':
                    report.check(label + ' eventually reaches truck', metric['finalProgress'] == 1, metric['finalProgress'])
                if kind in ('cancel', 'natural', 'pending-cancel', 'reverse', 'release-recover'):
                    report.check(label + ' returns both feet and hip to neutral', metric['finalFootDistance'] <= .004 and metric['finalHipOffset'] <= .004 and metric['finalSupport'] == 2 and metric['finalProgress'] == 0, metric)
                if kind in ('walk', 'run'):
                    last = data['frames'][-1]
                    report.check(label + ' queued gait actually starts', last['action'] == kind and last['gaitBlend'] > .9, {'action': last['action'], 'gaitBlend': last['gaitBlend']})
                if data['transformEntry']:
                    centered_and_grounded, capture = capture_support(data['transformEntry'])
                    report.check(label + ' waits for centered feet before transform capture', centered_and_grounded, capture)
                if kind == 'reverse':
                    report.check(label + ' exercises actual mid-transform reversal', data['reversed'], data['reversed'])
                inv = data['invariants']
                report.check(label + ' fixed identity/geometry/materials/scale', not inv['failures'] and inv['maxScaleError'] <= 1e-6 and inv['minY'] >= -.02, inv)
                rows.append({'case': label, 'summary': metric, 'samples': data})
            if (kinds is None and not core) or 'ui-recovery' in (kinds or set()):
                await ui_recovery_case(page, report)
            report.check('no browser errors', not report.errors, report.errors)
            report.check('no resource errors', not report.resources, report.resources)
        finally:
            await browser.close()
    (out / ('regression-core-frames.json' if core else 'regression-frames.json')).write_text(json.dumps(rows, separators=(',', ':')) + '\n')
    failures = sum(not c['passed'] for c in report.checks)
    (out / ('regression-core-report.json' if core else 'regression-report.json')).write_text(json.dumps({'failed': failures, 'passed': len(report.checks)-failures, 'checks': report.checks}, indent=2) + '\n')
    return int(bool(failures))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--core', action='store_true')
    parser.add_argument('--kinds', help='comma-separated regression kinds for focused diagnosis')
    args = parser.parse_args()
    sys.exit(asyncio.run(main(args.core, set(args.kinds.split(',')) if args.kinds else None)))
