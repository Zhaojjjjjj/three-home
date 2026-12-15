"""Deterministic acceptance of the production continuous rig, plus real browser UI.

Example (no packages are installed by this script)::
    PYTHONPATH="$PI_SCRATCH_DIR/qa-python" /opt/homebrew/bin/python3 tests/motion_contract.py

VIEWER_URL, CHROME, MOTION_OUT (optional parent), MOTION_TIMEOUT_MS,
MOTION_GAIT_SECONDS (5..7), MOTION_HEADLESS and MOTION_TRANSFORM_TIMEOUT override
local defaults. Outputs are temporary unless KEEP_TEST_MEDIA=1; a passing report
is NOT a visual animation approval.
"""
import argparse
import asyncio
import io
import json
import math
import os
import sys
import traceback
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from playwright.async_api import TimeoutError as PlaywrightTimeoutError

from qa_output import TestOutput

URL = os.environ.get('VIEWER_URL', 'http://127.0.0.1:8000/')
OUT = None
READY_TIMEOUT = int(os.environ.get('MOTION_TIMEOUT_MS', '30000'))
TRANSFORM_TIMEOUT = float(os.environ.get('MOTION_TRANSFORM_TIMEOUT', '14'))
FPS = 60
SLIP_LIMIT = .03 * (.85 + .96)
ACTIONS = {'idle': '待机', 'walk': '行走', 'run': '奔跑', 'wave': '挥手', 'punch': '出拳'}

API_PROBE = r"""() => {
  const v=window.viewer, missing=[];
  if(!v) return {ok:false,missing:['window.viewer']};
  if(!v.ready) missing.push('viewer.ready');
  for(const k of ['THREE','rig','root','state','scene','camera','controls','renderer'])
    if(!v[k]) missing.push('viewer.'+k);
  for(const k of ['pause','step','reset','setAction','setTransformTarget','seekTransform','inspect'])
    if(typeof v[k]!=='function') missing.push('viewer.'+k+'()');
  const r=v.rig;
  if(!Array.isArray(r?.partMap)||!r.partMap.length) missing.push('rig.partMap: nonempty stable mesh array');
  if(!r?.group?.isObject3D) missing.push('rig.group');
  if(!Array.isArray(r?.wheels)||r.wheels.length!==6) missing.push('rig.wheels: six wheels');
  for(const key of ['hips','torso','head']) if(!r?.joints?.[key]?.isObject3D) missing.push('rig.joints.'+key);
  for(const side of ['L','R']) {
    for(const key of ['shoulder','elbow','hand']) if(!r?.joints?.['arm'+side]?.[key]?.isObject3D) missing.push('rig.joints.arm'+side+'.'+key);
    for(const key of ['hip','knee','foot','sole']) if(!r?.joints?.['leg'+side]?.[key]?.isObject3D) missing.push('rig.joints.leg'+side+'.'+key);
  }
  if(Array.isArray(r?.partMap)) {
    const names=r.partMap.map(p=>p?.name);
    if(r.partMap.some(p=>!(p?.isMesh||p?.isInstancedMesh))) missing.push('partMap contains a non-mesh');
    if(names.some(n=>!n)||new Set(names).size!==names.length) missing.push('partMap requires unique nonempty names');
    if(new Set(r.partMap).size!==r.partMap.length) missing.push('partMap repeats an object');
  }
  let inspected=null;
  if(typeof v.inspect==='function') {
    try {
      inspected=v.inspect();
      const finite=x=>typeof x==='number'&&Number.isFinite(x);
      const vec=(x,n)=>Array.isArray(x)&&x.length===n&&x.every(finite);
      for(const k of ['time','progress','speed','velocity','phase','period','stride','cycleDistance','supportCount','hipY']) if(!finite(inspected?.[k])) missing.push('inspect().'+k);
      if(!['robot','truck','transforming'].includes(inspected?.mode)) missing.push('inspect().mode');
      if(!['idle','walk','run','wave','punch'].includes(inspected?.action)) missing.push('inspect().action');
      if(!vec(inspected?.torsoAngles,3)||!vec(inspected?.pelvisAngles,3)) missing.push('inspect() torso/pelvis angles');
      if(!Array.isArray(inspected?.feet)||inspected.feet.length!==2||new Set(inspected.feet.map(f=>f.side)).size!==2||inspected.feet.some(f=>!['L','R'].includes(f.side))) missing.push('inspect().feet: L and R');
      else for(const f of inspected.feet) {
        for(const k of ['phase','soleMinY','hipAngle','kneeAngle','reachError']) if(!finite(f[k])) missing.push('foot.'+k);
        for(const k of ['plant','ankle','target']) if(!vec(f[k],3)) missing.push('foot.'+k);
        if(typeof f.stance!=='boolean'||f.plantSerial===undefined) missing.push('foot stance/plantSerial');
      }
      for(const side of ['right','left']) {
        const h=inspected?.hands?.[side];
        if(!finite(h?.openness)||!vec(h?.palmNormal,3)||!vec(h?.position,3)||!Array.isArray(h?.fingerAngles)||!h.fingerAngles.length||!h.fingerAngles.every(finite)) missing.push('inspect().hands.'+side);
      }
    } catch(e) { missing.push('inspect threw: '+e.message); }
  }
  return {ok:missing.length===0,missing,parts:r?.partMap?.length??0,legacyRobot:!!v.robot,legacyTruck:!!v.truck,inspect:inspected};
}"""

# Instrumentation observes actual Object3D transforms/geometry; it never poses the rig.
INSTALL_OBSERVER = r"""() => {
  const v=window.viewer,T=v.THREE,rig=v.rig,parts=rig.partMap,partSet=new Set(parts);
  const mats=p=>Array.isArray(p.material)?p.material:[p.material];
  const wheels=rig.wheels.slice();
  const initial=parts.map(p=>{p.geometry.computeBoundingBox();return {p,parent:p.parent,geometry:p.geometry,name:p.name,count:p.isInstancedMesh?p.count:null,
    size:p.geometry.boundingBox.getSize(new T.Vector3()).toArray(),
    material:mats(p).map(m=>({m,opacity:m.opacity,transparent:m.transparent,visible:m.visible}))};});
  const meshes=[];rig.group.traverse(o=>{if(o.isMesh||o.isInstancedMesh)meshes.push(o);});
  const bodyCovered=meshes.length===parts.length&&meshes.every(m=>partSet.has(m));
  const actorMeshes=[];v.root.traverse(o=>{if(o.isMesh||o.isInstancedMesh)actorMeshes.push(o);});
  const actorCovered=actorMeshes.length===parts.length&&actorMeshes.every(m=>partSet.has(m));
  const parents=[];rig.group.traverse(o=>parents.push({o,parent:o.parent}));
  const joints=[rig.joints.hips,rig.joints.torso,rig.joints.head];
  for(const s of ['L','R'])for(const k of ['shoulder','elbow','hand'])joints.push(rig.joints['arm'+s][k]);
  for(const s of ['L','R'])for(const k of ['hip','knee','foot'])joints.push(rig.joints['leg'+s][k]);
  const qa={v,rig,parts,initial,bodyCovered,names:parts.map(p=>p.name)};
  const treadPoints=new Map();
  qa.minY=part=>{
    if(!part.isInstancedMesh)return new T.Box3().setFromObject(part,true).min.y;
    let points=treadPoints.get(part);
    if(!points){
      points=[];
      for(let i=0;i<part.count;i++){
        const transform=new T.Matrix4();part.getMatrixAt(i,transform);
        const positions=part.geometry.attributes.position;
        for(let j=0;j<positions.count;j++)points.push(new T.Vector3().fromBufferAttribute(positions,j).applyMatrix4(transform));
      }
      treadPoints.set(part,points);
    }
    const world=part.matrixWorld.elements;
    return points.reduce((height,point)=>Math.min(height,world[1]*point.x+world[5]*point.y+world[9]*point.z+world[13]),Infinity);
  };
  qa.supportY=object=>{let height=Infinity;object.traverse(part=>{if(part.isMesh)height=Math.min(height,qa.minY(part));});return height;};
  qa.pose=()=>{v.scene.updateMatrixWorld(true);return parts.map(p=>({p:p.position.toArray(),q:p.quaternion.toArray(),wp:p.getWorldPosition(new T.Vector3()).toArray(),wq:p.getWorldQuaternion(new T.Quaternion()).toArray()}));};
  qa.angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.reduce((s,x,i)=>s+x*b[i],0))));
  qa.dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
  qa.delta=(a,b)=>{const d={localPosition:0,worldPosition:0,angle:0,localPart:null,worldPart:null,anglePart:null};
    for(let i=0;i<a.length;i++)for(const [key,value,label]of[['localPosition',qa.dist(a[i].p,b[i].p),'localPart'],['worldPosition',qa.dist(a[i].wp,b[i].wp),'worldPart'],['angle',Math.max(qa.angle(a[i].q,b[i].q),qa.angle(a[i].wq,b[i].wq)),'anglePart']])if(value>d[key]){d[key]=value;d[label]=parts[i].name;}return d;};
  qa.invariants=()=>{
    const failures=[];let maxScaleError=0,minY=Infinity,lowestPart=null;
    if(v.rig!==rig||v.rig.partMap!==parts||parts.length!==initial.length)failures.push('rig/partMap identity changed');
    if(!rig.group.visible)failures.push('rig.group hidden');
    if(!bodyCovered)failures.push('partMap does not cover every body mesh exactly once');
    if(!actorCovered)failures.push('actor contains a second/unregistered body mesh');
    if(parents.some(b=>b.o.parent!==b.parent))failures.push('body hierarchy parent changed');
    if(rig.wheels.length!==wheels.length||rig.wheels.some((w,i)=>w!==wheels[i]))failures.push('six-wheel identity changed');
    const geometrySizes=new Map();
    const current=[];rig.group.traverse(o=>{if(o.isMesh||o.isInstancedMesh)current.push(o);});
    if(current.length!==parts.length||current.some(p=>!partSet.has(p)))failures.push('body mesh inventory changed');
    v.scene.updateMatrixWorld(true);
    for(let i=0;i<initial.length;i++){
      const b=initial[i],p=parts[i];if(!p){failures.push('part missing: '+b.name);continue;}
      if(p!==b.p||p.parent!==b.parent||p.name!==b.name||p.geometry!==b.geometry||(p.isInstancedMesh&&p.count!==b.count))failures.push('identity/parent/geometry: '+b.name);
      if(![...p.position.toArray(),...p.quaternion.toArray(),...p.scale.toArray(),...p.matrixWorld.elements].every(Number.isFinite))failures.push('nonfinite transform: '+b.name);
      if(!geometrySizes.has(p.geometry)){p.geometry.computeBoundingBox();geometrySizes.set(p.geometry,p.geometry.boundingBox.getSize(new T.Vector3()).toArray());}
      if(geometrySizes.get(p.geometry).some((x,j)=>Math.abs(x-b.size[j])>1e-7))failures.push('geometry dimensions changed: '+b.name);
      let visible=true;for(let o=p;o;o=o.parent)visible=visible&&o.visible;
      if(!visible)failures.push('hidden: '+b.name);
      for(const scale of [p.scale,p.getWorldScale(new T.Vector3())])for(const x of scale.toArray())maxScaleError=Math.max(maxScaleError,Math.abs(x-1));
      if(p.isInstancedMesh)for(let k=0;k<p.count;k++){const matrix=new T.Matrix4(),position=new T.Vector3(),rotation=new T.Quaternion(),scale=new T.Vector3();p.getMatrixAt(k,matrix);matrix.decompose(position,rotation,scale);for(const x of scale.toArray())maxScaleError=Math.max(maxScaleError,Math.abs(x-1));if(!matrix.elements.every(Number.isFinite))failures.push('nonfinite instance matrix: '+b.name);}
      const m=mats(p);if(m.length!==b.material.length||m.some((x,j)=>!x.visible||x.opacity<=0||x!==b.material[j]?.m||Math.abs(x.opacity-b.material[j].opacity)>1e-8||x.transparent!==b.material[j].transparent||x.visible!==b.material[j].visible))failures.push('material/opacity: '+b.name);
      const height=qa.minY(p);if(height<minY){minY=height;lowestPart=b.name;}
    }
    if(!Number.isFinite(maxScaleError)||!Number.isFinite(minY)){failures.push('nonfinite scale/bounds');maxScaleError=1e9;minY=-1e9;}
    return {failures:failures.slice(0,20),maxScaleError,minY,lowestPart,partCount:current.length};
  };
  qa.sample=(handDetail=false)=>{
    v.scene.updateMatrixWorld(true);const s=JSON.parse(JSON.stringify(v.inspect()));
    s.root=v.root.getWorldPosition(new T.Vector3()).toArray();
    s.actualFeet=s.feet.map(f=>{const leg=rig.joints['leg'+f.side];return {side:f.side,ankle:leg.foot.getWorldPosition(new T.Vector3()).toArray(),soleMinY:new T.Box3().setFromObject(leg.sole,true).min.y};});
    s.actualHip=rig.joints.hips.getWorldPosition(new T.Vector3()).toArray();s.actualHipY=s.actualHip[1];
    s.jointQuaternions=joints.map(j=>j.quaternion.toArray());
    const normal=new T.Vector3(0,0,1).applyQuaternion(v.root.getWorldQuaternion(new T.Quaternion()));
    const towardCamera=v.camera.getWorldPosition(new T.Vector3()).sub(new T.Vector3().fromArray(s.hands.right.position)).normalize();
    s.palmRootDot=new T.Vector3().fromArray(s.hands.right.palmNormal).dot(normal);
    s.palmCameraDot=new T.Vector3().fromArray(s.hands.right.palmNormal).dot(towardCamera);
    s.actualHand=rig.joints.armR.hand.getWorldPosition(new T.Vector3()).toArray();
    s.head=new T.Box3().setFromObject(rig.joints.head,true).getCenter(new T.Vector3()).toArray();
    s.shoulder=rig.joints.armR.shoulder.getWorldPosition(new T.Vector3()).toArray();
    if(handDetail){const inverse=rig.joints.armR.hand.matrixWorld.clone().invert();s.handPartPoses=[];rig.joints.armR.hand.traverse(o=>{if(o.isMesh){const matrix=inverse.clone().multiply(o.matrixWorld),p=new T.Vector3(),q=new T.Quaternion(),scale=new T.Vector3();matrix.decompose(p,q,scale);s.handPartPoses.push({name:o.name,p:p.toArray(),q:q.toArray()});}});}
    return s;
  };
  // Triangle edge/surface intersection plus containment, after per-mesh broad phase.
  // This excludes the shoulder and upper arm, whose group AABB encloses empty space.
  const meshList=o=>{const a=[];o.traverse(m=>{if(m.isMesh)a.push(m);});return a;};
  const triangles=m=>{const g=m.geometry,p=g.getAttribute('position'),idx=g.index,out=[];
    if(!p)return out;const count=idx?idx.count:p.count;
    for(let instance=0;instance<(m.isInstancedMesh?m.count:1);instance++){
      const matrix=m.matrixWorld.clone();if(m.isInstancedMesh){const im=new T.Matrix4();m.getMatrixAt(instance,im);matrix.multiply(im);}
      for(let i=0;i<count;i+=3){const points=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(p,idx?idx.getX(i+j):i+j).applyMatrix4(matrix));out.push(points);}
    }return out;};
  const edgesHit=(a,b)=>{const hit=new T.Vector3();for(const tri of a)for(let k=0;k<3;k++){
    const start=tri[k],end=tri[(k+1)%3],dir=end.clone().sub(start),length=dir.length();if(length<1e-7)continue;
    const ray=new T.Ray(start,dir.divideScalar(length));
    for(const target of b){const p=ray.intersectTriangle(...target,false,hit);if(p){const d=start.distanceTo(p);if(d>1e-4&&d<length-1e-4)return true;}}
  }return false;};
  const inside=(p,tris)=>{const ray=new T.Ray(p,new T.Vector3(.873,.377,.309).normalize()),hit=new T.Vector3(),dist=[];
    for(const t of tris){const h=ray.intersectTriangle(...t,false,hit);if(h){const d=p.distanceTo(h);if(d>1e-5&&!dist.some(x=>Math.abs(x-d)<1e-5))dist.push(d);}}return dist.length%2===1;};
  qa.clearance=()=>{const hits=[];const heads=meshList(rig.joints.head),hands=meshList(rig.joints.armR.hand);
    for(const head of heads)for(const hand of hands){
      const hb=new T.Box3().setFromObject(head,true),ab=new T.Box3().setFromObject(hand,true);
      if(!hb.intersectsBox(ab))continue;const a=triangles(head),b=triangles(hand);if(!a.length||!b.length)continue;
      const ac=hb.getCenter(new T.Vector3()),bc=ab.getCenter(new T.Vector3());
      if(edgesHit(a,b)||edgesHit(b,a)||inside(a[0][0],b)||inside(b[0][0],a)||(inside(ac,a)&&inside(ac,b))||(inside(bc,a)&&inside(bc,b)))hits.push({head:head.name,hand:hand.name});
    }return hits.slice(0,10);};
  window.__motionQA=qa;return {parts:parts.length,names:qa.names,dimensions:initial.map(p=>({name:p.name,size:p.size})),bodyCovered:bodyCovered&&actorCovered};
}"""


def launch_options():
    ci = os.environ.get('CI', '').lower() == 'true'
    chrome = os.environ.get('CHROME')
    if chrome is None and not ci:
        chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    result = {'headless': os.environ.get('MOTION_HEADLESS', '1').lower() not in ('0', 'false'),
              'args': ['--no-sandbox']}
    if ci:
        result['args'].extend(['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    if chrome:
        result['executable_path'] = chrome
    return result


def capture_url(url=URL):
    parts = urlsplit(url)
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    query['capture'] = '1'
    return urlunsplit(parts._replace(query=urlencode(query)))


async def ready(page, url=URL):
    page.set_default_timeout(30_000 if os.environ.get('CI', '').lower() == 'true' else 6000)
    await page.goto(url, wait_until='domcontentloaded', timeout=READY_TIMEOUT)
    await page.wait_for_function('window.viewer && window.viewer.ready', timeout=READY_TIMEOUT)
    return await page.evaluate(API_PROBE)


def json_safe(value):
    """Persist failed measurements such as infinity without losing the report."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {key: json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_safe(item) for item in value]
    return value

class Report:
    def __init__(self):
        self.checks = []
        self.metrics = {'transform': {}, 'gaits': {}, 'gestures': {}, 'transitions': {}, 'ui': {}}
        self.errors = []
        self.resources = []

    def check(self, name, condition, evidence=None):
        row = {'check': name, 'passed': bool(condition)}
        if evidence is not None:
            row['evidence'] = json_safe(evidence)
        self.checks.append(row)
        print(('PASS ' if condition else 'FAIL ') + name + (': ' + json.dumps(row['evidence'], ensure_ascii=False) if evidence is not None else ''), flush=True)
        return bool(condition)

    def observe(self, page, label):
        page.on('pageerror', lambda e: self.errors.append({'page': label, 'kind': 'pageerror', 'message': str(e)}))
        page.on('console', lambda m: self.errors.append({'page': label, 'kind': 'console', 'message': m.text}) if m.type == 'error' else None)
        page.on('response', lambda r: self.resources.append({'page': label, 'status': r.status, 'url': r.url}) if r.status >= 400 else None)
        page.on('requestfailed', lambda r: self.resources.append({'page': label, 'url': r.url, 'failure': r.failure}))

    def save(self, sections):
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / 'frame-metrics.json').write_text(json.dumps(json_safe(self.metrics), ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n')
        failed = sum(not c['passed'] for c in self.checks)
        result = {'generatedAt': datetime.now(timezone.utc).isoformat(), 'url': URL, 'sections': sections,
                  'status': 'failed' if failed else 'passed_automatic_checks',
                  'passed': len(self.checks) - failed, 'failed': failed,
                  'visualReview': 'REQUIRED: actual videos/contact sheets must be reviewed by the parent; automated checks do not approve appearance.',
                  'metrics': 'frame-metrics.json', 'checks': self.checks,
                  'browserErrors': self.errors, 'resourceFailures': self.resources}
        (OUT / 'contract-report.json').write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + '\n')
        return 1 if failed else 0


async def reset(page, **options):
    await page.evaluate('(o)=>{window.viewer.pause();window.viewer.reset(o);}', options)


async def advance(page, seconds, forward=False):
    return await page.evaluate('''({n,dt,forward})=>{const v=window.viewer;for(let i=0;i<n;i++)v.step(dt,{forward,back:false,left:false,right:false});return v.inspect();}''',
                               {'n': round(seconds * FPS), 'dt': 1 / FPS, 'forward': forward})


def span(values):
    return max(values) - min(values) if values else 0


def max_range(points, axes=(0, 2)):
    return max((math.sqrt(sum((a[k] - b[k]) ** 2 for k in axes)) for i, a in enumerate(points) for b in points[i + 1:]), default=0)


def quaternion_angle(a, b):
    return 2 * math.acos(min(1, abs(sum(x * y for x, y in zip(a, b)))))


async def rig_contract(page, report):
    await reset(page, action='idle', view='front', transform=0)
    scan = Path(__file__).with_name('folding_clearance.js').read_text()
    sweep = await page.evaluate(scan)
    report.check('folding panels, limbs and axles clear each other on both sides through both directions',
                 not sweep['crossings'], sweep)
    report.check('moving coachwork panels clear automatically discovered neighbours',
                 sweep['panels'] >= 12 and len(sweep['candidates']) > 0 and not sweep['discovered'], sweep)
    report.check('roof lift pins track the panels with both cylinder stages engaged',
                 sweep['pinError'] < 1e-5 and sweep['overlap'] > .02, sweep)
    # An intersecting pair unknown to the hand-written list must be diagnosed.
    await page.evaluate('''() => {
      const T=viewer.THREE, fixture=new T.Group();
      fixture.name='clearance-control';fixture.position.set(20,10,10);
      const a=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial()),b=a.clone();
      a.name='fixture-a';b.name='fixture-b';a.userData.clearancePanel=b.userData.clearancePanel=true;
      b.position.x=.4;b.rotation.z=.18;fixture.add(a,b);viewer.rig.group.add(fixture);
    }''')
    try:
        control = await page.evaluate(scan, True)
        hit = control['discovered'].get('fixture-a / fixture-b', {})
        report.check('new intersecting panels report pose, parts and camera without a manual pair',
                     hit.get('direction') == 'forward' and hit.get('percent') == 0 and
                     len(hit.get('hit', [])) == 2 and len(hit.get('cameraDirection', [])) == 3, hit)
    finally:
        await page.evaluate('''() => {const fixture=viewer.rig.group.getObjectByName('clearance-control');
          fixture.children[0].geometry.dispose();fixture.children[0].material.dispose();fixture.removeFromParent();}''')
    await reset(page, action='idle', view='front', transform=0)
    result = await page.evaluate(r'''() => {
      const v=window.viewer,q=window.__motionQA,forward=[],frames=[],violations=[];let previous=null,maxMirror=0;
      let maxLocal=0,maxWorld=0,maxAngle=0,maxSecondPosition=0,maxSecondAngle=0;
      let maxAnkleWidth=0,maxRailOffset=0,unsupportedFrames=0;
      for(const direction of [1,-1]){let beforePrevious=null;previous=null;
        for(let k=0;k<=60;k++){
          const index=direction===1?k:60-k,progress=index/60;v.seekTransform(progress);
          const pose=q.pose(),inv=q.invariants(),delta=previous?q.delta(previous,pose):null;
          if(direction===1){
            const legs=[v.rig.joints.legL,v.rig.joints.legR];
            const ankles=legs.map(leg=>v.root.worldToLocal(leg.foot.getWorldPosition(new v.THREE.Vector3())));
            maxAnkleWidth=Math.max(maxAnkleWidth,Math.abs(ankles[0].x-ankles[1].x));
            maxRailOffset=Math.max(maxRailOffset,Math.abs(ankles[0].z-ankles[1].z));
            const supports=[...legs.map(leg=>leg.sole),...v.rig.wheels];
            if(supports.every(part=>q.supportY(part)>.035))unsupportedFrames++;
          }
          let secondPosition=0,secondAngle=0;
          if(beforePrevious)for(let i=0;i<pose.length;i++){
            secondPosition=Math.max(secondPosition,Math.hypot(...pose[i].wp.map((x,j)=>x-2*previous[i].wp[j]+beforePrevious[i].wp[j])));
            const a=pose[i].wq,b=previous[i].wq,c=beforePrevious[i].wq;
            const qb=new v.THREE.Quaternion().fromArray(b),dq1=qb.clone().invert().multiply(new v.THREE.Quaternion().fromArray(a));
            const dq0=new v.THREE.Quaternion().fromArray(c).invert().multiply(qb);secondAngle=Math.max(secondAngle,dq0.angleTo(dq1));
          }
          if(direction===1)forward[index]=pose;else {const d=q.delta(forward[index],pose);maxMirror=Math.max(maxMirror,d.worldPosition,d.localPosition,d.angle);}
          if(delta){maxLocal=Math.max(maxLocal,delta.localPosition);maxWorld=Math.max(maxWorld,delta.worldPosition);maxAngle=Math.max(maxAngle,delta.angle);}
          maxSecondPosition=Math.max(maxSecondPosition,secondPosition);maxSecondAngle=Math.max(maxSecondAngle,secondAngle);
          if(inv.failures.length&&violations.length<12)violations.push({direction,progress,failures:inv.failures});
          frames.push({direction,progress,...inv,delta,secondPosition,secondAngle,partPoses:pose});beforePrevious=previous;previous=pose;
        }
      }
      // A fine stencil catches a position or quaternion jump exactly at reversal.
      v.seekTransform(1);const wheelContacts=v.rig.wheels.map(w=>({name:w.name,minY:q.supportY(w)}));
      const eps=1/600,stencil=[];for(const t of [.45-eps,.45,.45+eps]){v.seekTransform(t);stencil.push(q.pose());}
      let reversalPosition=0,reversalAngle=0;
      for(let i=0;i<q.parts.length;i++){
        reversalPosition=Math.max(reversalPosition,Math.hypot(...stencil[2][i].wp.map((x,k)=>x-2*stencil[1][i].wp[k]+stencil[0][i].wp[k])));
        const a=new v.THREE.Quaternion().fromArray(stencil[0][i].wq),b=new v.THREE.Quaternion().fromArray(stencil[1][i].wq),c=new v.THREE.Quaternion().fromArray(stencil[2][i].wq);
        reversalAngle=Math.max(reversalAngle,a.clone().invert().multiply(b).angleTo(b.clone().invert().multiply(c)));
      }
      return {frames,violations,wheelContacts,maxMirror,maxLocal,maxWorld,maxAngle,maxSecondPosition,maxSecondAngle,reversalPosition,reversalAngle,maxAnkleWidth,maxRailOffset,unsupportedFrames};
    }''')
    original_viewport = page.viewport_size
    try:
        for viewport in [original_viewport, {'width': 390, 'height': 844}]:
            await page.set_viewport_size(viewport)
            framing = await page.evaluate("""() => {
              const v=viewer,T=v.THREE,peaks={},point=new T.Vector3();
              for(const view of ['front','side','overall','back']){
                v.reset({view});
                let peak=0;
                for(let k=0;k<=40;k++){
                  v.seekTransform(k/40);
                  for(const mesh of v.rig.partMap){
                    const source=mesh.isInstancedMesh?mesh:mesh.geometry;
                    if(!source.boundingBox)source.computeBoundingBox();
                    const {min,max}=source.boundingBox;
                    for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z]){
                      point.set(x,y,z).applyMatrix4(mesh.matrixWorld).project(v.camera);
                      peak=Math.max(peak,Math.abs(point.x),Math.abs(point.y));
                    }
                  }
                }
                peaks[view]=peak;
              }
              return peaks;
            }""")
            report.check(f"moving parts remain in all four full-body views at {viewport['width']}px",
                         max(framing.values()) < 1, framing)
    finally:
        await page.set_viewport_size(original_viewport)
    report.metrics['transform'] = result
    report.check('paired chassis rails travel beneath the cab instead of outside the wheel tracks', result['maxAnkleWidth'] < 1.20 and result['maxRailOffset'] < .36, {k: result[k] for k in ('maxAnkleWidth','maxRailOffset')})
    report.check('weight transfers from soles to tires without an unsupported frame', result['unsupportedFrames'] == 0, result['unsupportedFrames'])
    report.check('rig identity, fixed parents, full mesh inventory, visibility and material opacity at 61 samples each direction', not result['violations'], result['violations'])
    scale_error = max(f['maxScaleError'] for f in result['frames'])
    report.check('all part local/world scales remain one', scale_error <= 1e-6, scale_error)
    lowest = min(result['frames'], key=lambda f: f['minY'])
    report.check('no transforming body geometry below ground -0.02', lowest['minY'] >= -.02, {k: lowest[k] for k in ('progress', 'direction', 'minY', 'lowestPart')})
    report.check('all six actual truck wheels meet the ground', len(result['wheelContacts']) == 6 and all(-.02 <= w['minY'] <= .035 for w in result['wheelContacts']), result['wheelContacts'])
    report.check('forward/reverse mechanism follows identical per-part poses', result['maxMirror'] <= 1e-6, result['maxMirror'])
    report.check('small mechanism increments have bounded per-part position/quaternion deltas', result['maxLocal'] <= .30 and result['maxWorld'] <= .45 and result['maxAngle'] <= .75,
                 {k: result[k] for k in ('maxLocal', 'maxWorld', 'maxAngle')})
    report.check('mechanism finite differences and reversal stencil have no pose jump', result['maxSecondPosition'] <= .20 and result['maxSecondAngle'] <= .45 and result['reversalPosition'] <= .015 and result['reversalAngle'] <= .04,
                 {k: result[k] for k in ('maxSecondPosition', 'maxSecondAngle', 'reversalPosition', 'reversalAngle')})
    for view in ('front', 'side'):
        await reset(page, action='idle', view=view, transform=0)
        for percent in range(0, 101, 20):
            await page.evaluate('(t)=>window.viewer.seekTransform(t)', percent / 100)
            await page.locator('canvas').screenshot(path=str(OUT / f'transform-{view}-{percent:03d}.png'))
    report.check('twelve actual canvas transform keyframes saved', True, 'transform-{front,side}-{000,020,040,060,080,100}.png')


async def gait_contract(page, report):
    seconds = float(os.environ.get('MOTION_GAIT_SECONDS', '6'))
    if not 5 <= seconds <= 7:
        raise ValueError('MOTION_GAIT_SECONDS must remain between 5 and 7')
    for preview_action in ('idle', 'walk', 'run'):
        await reset(page, action=preview_action, speed=1, view='front', transform=0)
        preview = await page.evaluate('''()=>{const v=window.viewer,q=window.__motionQA,initial=q.sample(),frames=[];for(let i=0;i<120;i++){v.step(1/60,{forward:false,back:false,left:false,right:false});frames.push(q.sample());}return {initial,frames};}''')
        preview_range = max((quaternion_angle(a, b) for s in preview['frames'] for a, b in zip(preview['initial']['jointQuaternions'], s['jointQuaternions'])), default=0)
        preview_hips = span([s['actualHipY'] for s in preview['frames']])
        preview_distance = math.dist(preview['initial']['root'], preview['frames'][-1]['root'])
        threshold = .0005 if preview_action == 'idle' else .08
        report.check(preview_action + ' stationary preview remains articulated', preview_distance <= .002 and (preview_range > threshold or (preview_action == 'idle' and preview_hips > .002)), {'rootDistance': preview_distance, 'jointAngleRange': preview_range, 'actualHipRange': preview_hips})
        report.metrics['gaits'][preview_action + '-preview'] = preview
        if preview_action == 'run':
            sweep = [s['actualFeet'][0]['ankle'][2] - s['root'][2] for s in preview['frames'][60:]]
            report.check('stationary run recovers behind and reaches ahead of the planted foot', min(sweep) < -.25 and max(sweep) > .22,
                         {'rear':min(sweep),'front':max(sweep)})
    distances = {}
    for action in ('walk', 'run'):
        for speed in (.6, 1, 1.8):
            label = f'{action}-{speed:g}'
            await reset(page, action=action, speed=speed, view='side', transform=0)
            data = await page.evaluate('''({n,dt})=>{const v=window.viewer,q=window.__motionQA,initial=q.sample(),frames=[];for(let i=0;i<n;i++){v.step(dt,{forward:true,back:false,left:false,right:false});frames.push(q.sample());}return {initial,frames};}''', {'n': round(seconds * FPS), 'dt': 1 / FPS})
            frames = data['frames']
            groups, active, serials, repeats = {}, {}, {}, []
            reach, min_sole, observer_error = 0, math.inf, 0
            max_stance_sole = -math.inf
            air_frames, longest_air, current_air = 0, 0, 0
            for index, s in enumerate(frames):
                actual = {f['side']: f for f in s['actualFeet']}
                airborne = s['supportCount'] == 0 and all(f['soleMinY'] > .015 for f in s['actualFeet'])
                current_air = current_air + 1 if airborne else 0
                longest_air = max(longest_air, current_air)
                air_frames += int(airborne)
                for f in s['feet']:
                    a = actual[f['side']]
                    reach = max(reach, abs(f['reachError']), math.dist(a['ankle'], f['target']))
                    min_sole = min(min_sole, a['soleMinY'])
                    observer_error = max(observer_error, math.dist(a['ankle'], f['ankle']), abs(a['soleMinY'] - f['soleMinY']))
                    side = f['side']
                    if f['stance']:
                        max_stance_sole = max(max_stance_sole, a['soleMinY'])
                        serial = str(f['plantSerial'])
                        if side not in active:
                            if serial in serials.setdefault(side, set()):
                                repeats.append({'frame': index, 'side': side, 'plantSerial': serial})
                            serials[side].add(serial)
                            active[side] = f'{side}:{serial}:{index}'
                            groups[active[side]] = {'side': side, 'plantSerial': f['plantSerial'], 'startFrame': index, 'ankles': [], 'references': []}
                        g = groups[active[side]]
                        if str(g['plantSerial']) != serial:
                            repeats.append({'frame': index, 'side': side, 'changedSerialWhilePlanted': True})
                        g['ankles'].append(a['ankle'])
                        g['references'].append(f['plant'])
                    else:
                        active.pop(side, None)
            plants = [{'side': g['side'], 'plantSerial': g['plantSerial'], 'startFrame': g['startFrame'], 'frames': len(g['ankles']),
                       'actualAnkleXZRange': max_range(g['ankles']), 'plantedReferenceXZRange': max_range(g['references'])} for g in groups.values()]
            measured = [g for g in plants if g['frames'] >= 3]
            slip = max((g['actualAnkleXZRange'] for g in plants), default=math.inf)
            drift = max((g['plantedReferenceXZRange'] for g in plants), default=math.inf)
            distance = math.dist(data['initial']['root'], frames[-1]['root'])
            distances[(action, speed)] = distance
            joint_variation = max((quaternion_angle(a, b) for s in frames for a, b in zip(data['initial']['jointQuaternions'], s['jointQuaternions'])), default=0)
            hip_span = span([s['actualHipY'] for s in frames])
            summary = {'seconds': seconds, 'hz': FPS, 'distance': distance, 'maxActualAnkleSlip': slip, 'maxReferenceDrift': drift,
                       'slipLimit': SLIP_LIMIT, 'maxReachError': reach, 'minimumActualSoleY': min_sole, 'maximumStanceSoleY': max_stance_sole, 'inspectGeometryError': observer_error,
                       'hipRange': hip_span, 'jointQuaternionRange': joint_variation, 'airborneFrames': air_frames,
                       'longestAirborneSeconds': longest_air / FPS, 'plants': plants, 'serialProblems': repeats}
            report.metrics['gaits'][label] = {'summary': summary, **data}
            report.check(label + ' actual forward movement and articulated gait', distance > .3 and joint_variation > .12 and hip_span > .008, {'distance': distance, 'jointRange': joint_variation, 'hipRange': hip_span})
            report.check(label + ' actual stance ankle drift within 3% of leg length', len(measured) >= 4 and slip <= SLIP_LIMIT + 1e-6, {'maxSlip': slip, 'limit': SLIP_LIMIT, 'measuredPlants': len(measured)})
            report.check(label + ' planted reference stable; fresh serial each stance', drift <= .002 and not repeats, {'referenceDrift': drift, 'serialProblems': repeats[:6]})
            report.check(label + ' IK reaches target and actual stance soles contact ground', reach <= .035 and min_sole >= -.02 and max_stance_sole <= .04, {'reachError': reach, 'soleMinY': min_sole, 'maxStanceSoleY': max_stance_sole})
            report.check(label + ' inspector agrees with actual ankle/sole geometry', observer_error <= 1e-4, observer_error)
            report.check(label + ' support count agrees with foot stance flags', all(s['supportCount'] == sum(f['stance'] for f in s['feet']) for s in frames))
            period_ok = all(s['period'] > 0 and s['stride'] > 0 and s['cycleDistance'] > 0 for s in frames)
            # Use integrated cycle distance as a consistency screen; startup blending may consume a cycle.
            expected_distance = sum(s['cycleDistance'] / s['period'] / FPS for s in frames if s['period'] > 0)
            ratio = distance / expected_distance if expected_distance > 0 else 0
            velocity_distance = sum(abs(s['velocity']) / FPS for s in frames)
            report.check(label + ' stride, cadence and measured displacement agree', period_ok and .65 <= ratio <= 1.35 and abs(velocity_distance - distance) <= max(.10, .08 * distance),
                         {'distance': distance, 'cycleIntegral': expected_distance, 'velocityIntegral': velocity_distance, 'cycleRatio': ratio})
            if action == 'run':
                report.check(label + ' meaningful double-flight interval with both actual soles clear', air_frames >= 4 and longest_air >= 2, {'airborneFrames': air_frames, 'longestAirborneSeconds': longest_air / FPS})
    for speed in (.6, 1, 1.8):
        report.check(f'run faster than walk at {speed:g}x', distances[('run', speed)] > distances[('walk', speed)] * 1.05,
                     {'run': distances[('run', speed)], 'walk': distances[('walk', speed)]})
    for action in ('walk', 'run'):
        report.check(action + ' speed setting increases actual travel', distances[(action, .6)] < distances[(action, 1)] < distances[(action, 1.8)],
                     {str(s): distances[(action, s)] for s in (.6, 1, 1.8)})


async def gesture_contract(page, report):
    for action, seconds in (('wave', 4.8), ('punch', 3.0)):
        await reset(page, action=action, view='front', speed=1, transform=0)
        data = await page.evaluate('''({n,dt,clearance})=>{const v=window.viewer,q=window.__motionQA,initial=q.sample(true),frames=[],collisions=[];for(let i=0;i<n;i++){v.step(dt,{});const s=q.sample(true);frames.push(s);if(clearance){const hits=q.clearance();if(hits.length&&collisions.length<12)collisions.push({frame:i,time:s.time,hits});}}return {initial,frames,collisions};}''', {'n': round(seconds * FPS), 'dt': 1 / FPS, 'clearance': action == 'wave'})
        frames = data['frames']
        report.metrics['gestures'][action] = data
        report.check(action + ' one-shot completes and returns idle', frames[-1]['action'] == 'idle' and any(s['action'] == action for s in frames), {'lastAction': frames[-1]['action'], 'seconds': seconds})
        arm_range = max((math.dist(data['initial']['actualHand'], s['actualHand']) for s in frames), default=0)
        report.check(action + ' actual hand/arm moves', arm_range > .20, arm_range)
        if action == 'wave':
            raised = [s for s in frames if s['actualHand'][1] > s['shoulder'][1] + .05 and s['hands']['right']['openness'] > .8]
            facing = [s for s in raised if s['palmRootDot'] > .45 and s['palmCameraDot'] > .25]
            finger_range = max((span([s['hands']['right']['fingerAngles'][i] for s in frames]) for i in range(len(frames[0]['hands']['right']['fingerAngles']))), default=0)
            report.check('wave raised open palm faces root +Z and front camera for sustained interval', len(facing) >= 12,
                         {'raisedOpenFrames': len(raised), 'facingFrames': len(facing), 'maximumOpenness': max(s['hands']['right']['openness'] for s in frames)})
            # Joint index 8 is the actual right hand (3 central + L3 + R3).
            wrist_range = max(quaternion_angle(data['initial']['jointQuaternions'][8], s['jointQuaternions'][8]) for s in frames)
            finger_geometry_angle = max((quaternion_angle(a['q'], b['q']) for s in frames for a, b in zip(data['initial']['handPartPoses'], s['handPartPoses'])), default=0)
            finger_geometry_distance = max((math.dist(a['p'], b['p']) for s in frames for a, b in zip(data['initial']['handPartPoses'], s['handPartPoses'])), default=0)
            report.check('wave actual wrist and finger parts articulate', finger_range > .15 and wrist_range > .08 and (finger_geometry_angle > .10 or finger_geometry_distance > .025), {'fingerAngleRange': finger_range, 'rightWristRange': wrist_range, 'handRelativeGeometryAngle': finger_geometry_angle, 'handRelativeGeometryTravel': finger_geometry_distance})
            report.check('wave head/hand actual mesh surfaces do not intersect', not data['collisions'], data['collisions'])
        else:
            torso = max(span([s['torsoAngles'][i] for s in frames]) for i in range(3))
            pelvis = max(span([s['pelvisAngles'][i] for s in frames]) for i in range(3))
            report.check('punch includes torso and pelvis drive', torso > .035 and pelvis > .02, {'torsoRange': torso, 'pelvisRange': pelvis})
            hips = [s['actualHip'] for s in frames]
            report.check('punch loads and transfers body weight instead of rotating on the spot', span([p[2] for p in hips]) > .20 and span([p[1] for p in hips]) > .12,
                         {'horizontal':span([p[2] for p in hips]),'vertical':span([p[1] for p in hips])})
            step = span([s['actualFeet'][0]['ankle'][2] for s in frames]);anchor = span([s['actualFeet'][1]['ankle'][2] for s in frames]);
            report.check('punch establishes a staggered stance with an anchored rear foot', step > .25 and anchor < .045, {'step':step,'anchor':anchor})
            drive = [s['actualHand'][2] for s in frames if .43 <= s['time'] <= .88]
            report.check('punch has a distinct fast terminal extension', max(b-a for a,b in zip(drive,drive[5:])) > .36)


async def transition_contract(page, report):
    transitions = []
    for source in ACTIONS:
        for target in ACTIONS:
            if source == target:
                continue
            await reset(page, action=source, speed=1, view='front', transform=0)
            await advance(page, 1.5 if source == 'wave' else .6)
            data = await page.evaluate('''({target})=>{const v=window.viewer,q=window.__motionQA,before=q.pose();v.setAction(target);const instant=q.delta(before,q.pose()),frames=[];let previous=q.pose();for(let i=0;i<36;i++){v.step(1/60,{});const pose=q.pose();frames.push({time:v.inspect().time,delta:q.delta(previous,pose),invariants:q.invariants()});previous=pose;}return {instant,frames,invariants:q.invariants(),last:v.inspect()};}''', {'target': target})
            d = data['instant']
            plausible = d['worldPosition'] < 1e-5 and d['angle'] < 1e-5 and all(f['delta']['worldPosition'] <= .17 and f['delta']['localPosition'] <= .13 and f['delta']['angle'] <= .40 for f in data['frames'])
            stable = not data['invariants']['failures'] and data['invariants']['maxScaleError'] <= 1e-6 and all(not f['invariants']['failures'] and f['invariants']['maxScaleError'] <= 1e-6 for f in data['frames'])
            report.check(f'continuous articulated transition {source}->{target}', plausible and stable,
                         {'instant': d, 'maxWorldDelta': max(f['delta']['worldPosition'] for f in data['frames']), 'maxAngleDelta': max(f['delta']['angle'] for f in data['frames']), 'invariantFailures': data['invariants']['failures']})
            transitions.append({'source': source, 'target': target, **data})
    await reset(page, action='walk', view='side', transform=0)
    await advance(page, 1.5, forward=True)
    stop = await page.evaluate('''()=>{const v=window.viewer,q=window.__motionQA,before=q.sample(),frames=[];for(let i=0;i<90;i++){v.step(1/60,{forward:false,back:false,left:false,right:false});frames.push(q.sample());}return {before,frames};}''')
    report.check('movement release eases to a stop', abs(stop['frames'][-1]['velocity']) < .05 and math.dist(stop['before']['root'], stop['frames'][5]['root']) > .001,
                 {'initialVelocity': stop['before']['velocity'], 'finalVelocity': stop['frames'][-1]['velocity'], 'releaseTravel': math.dist(stop['before']['root'], stop['frames'][5]['root'])})
    braking = await page.evaluate('''()=>{const v=window.viewer,rows=[];for(const speed of [.6,1,1.8])for(const lead of [75,86,98]){v.reset({action:'run',speed});for(let i=0;i<lead;i++)v.motion.update(1/60,{forward:true});v.setAction('punch');let time=0,reach=0;while(v.inspect().clipTime===0&&time<3){v.motion.update(1/60,{});time+=1/60;reach=Math.max(reach,...v.inspect().feet.map(f=>f.reachError));}rows.push({speed,time,reach});}return rows;}''')
    report.check('running into a punch gathers reachable feet without waiting another cycle', all(row['time'] <= 1.15 and row['reach'] <= .035 for row in braking), braking)
    await reset(page, action='idle', view='front', transform=0)
    reversal = await page.evaluate('''()=>{const v=window.viewer,q=window.__motionQA,frames=[];v.setTransformTarget(1);for(let i=0;i<600&&v.inspect().progress<.45;i++){v.step(1/60,{});frames.push({progress:v.inspect().progress,...q.invariants()});}const before=v.inspect(),pose=q.pose();v.setTransformTarget(0);const instant=q.delta(pose,q.pose());let previous=q.pose();for(let i=0;i<600;i++){v.step(1/60,{});const current=q.pose();frames.push({progress:v.inspect().progress,delta:q.delta(previous,current),...q.invariants()});previous=current;if(v.inspect().mode==='robot'&&v.inspect().progress===0)break;}return {before,instant,frames,last:v.inspect()};}''')
    report.check('live transform reverses at 0.45 without instant pose jump and returns robot', .45 <= reversal['before']['progress'] < .48 and reversal['instant']['worldPosition'] < 1e-6 and reversal['instant']['angle'] < 1e-6 and reversal['last']['mode'] == 'robot' and reversal['last']['progress'] == 0 and all(f.get('delta', {}).get('worldPosition', 0) <= .17 and f.get('delta', {}).get('angle', 0) <= .4 and not f['failures'] for f in reversal['frames']),
                 {'reversedAt': reversal['before']['progress'], 'instant': reversal['instant'], 'lastMode': reversal['last']['mode']})
    await reset(page, action='idle', view='front', transform=0)
    pending = await page.evaluate('''()=>{const v=window.viewer,q=window.__motionQA;v.setTransformTarget(1);for(let i=0;i<600&&v.inspect().progress<.35;i++)v.step(1/60,{});v.setAction('wave');const frames=[];for(let i=0;i<600;i++){v.step(1/60,{});const s=v.inspect();frames.push({progress:s.progress,mode:s.mode,action:s.action,...q.invariants()});if(s.progress===1&&s.mode==='truck')break;}return {frames,last:v.inspect()};}''')
    progressing = all(b['progress'] >= a['progress'] - 1e-8 for a, b in zip(pending['frames'], pending['frames'][1:]))
    report.check('pending action cannot interrupt or reverse active transform', progressing and pending['last']['progress'] == 1 and pending['last']['mode'] == 'truck' and all(not f['failures'] for f in pending['frames']),
                 {'lastMode': pending['last']['mode'], 'lastProgress': pending['last']['progress'], 'monotonicProgress': progressing})
    report.metrics['transitions'] = {'pairs': transitions, 'stopping': stop, 'reversal': reversal, 'pendingAction': pending}


UI_SNAPSHOT = r"""() => {
  const v=window.viewer,T=v.THREE;v.scene.updateMatrixWorld(true);
  const box=new T.Box3().setFromObject(v.rig.group,true),corners=[];
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z])corners.push(new T.Vector3(x,y,z).project(v.camera).toArray());
  return {inspect:v.inspect(),root:v.root.position.toArray(),heading:v.root.rotation.y,camera:v.camera.position.toArray(),target:v.controls.target.toArray(),follow:v.state.follow,
    corners,canvas:[v.renderer.domElement.clientWidth,v.renderer.domElement.clientHeight],draws:v.renderer.info.render.calls,triangles:v.renderer.info.render.triangles,
    overflow:document.documentElement.scrollWidth>innerWidth,bodyVisible:v.rig.group.visible,parts:v.rig.partMap.length};
}"""


async def ui_snapshot(page):
    return await page.evaluate(UI_SNAPSHOT)


async def press(page, key, milliseconds=450, until=None, arg=None):
    await page.keyboard.down(key)
    try:
        if until is None:
            await page.wait_for_timeout(milliseconds)
        else:
            options = {'timeout': milliseconds}
            if arg is not None:
                options['arg'] = arg
            try:
                await page.wait_for_function(until, **options)
            except PlaywrightTimeoutError:
                pass
    finally:
        await page.keyboard.up(key)
    await page.wait_for_timeout(120)


async def wait_for_camera_settled(page):
    await page.wait_for_function('''sample => {
      const v=window.viewer,pose=[...v.camera.position.toArray(),...v.controls.target.toArray()];
      const stable=sample.previous && pose.every((value,index)=>Math.abs(value-sample.previous[index])<1e-4);
      sample.stableFrames=stable?sample.stableFrames+1:0;sample.previous=pose;
      return sample.stableFrames>=4;
    }''', arg={'previous': None, 'stableFrames': 0}, timeout=30_000)


MOVEMENT_REACHED = '''before => {
  const v=window.viewer;
  return before.turn ? Math.abs(v.root.rotation.y-before.heading)>.08
    : v.root.position.distanceTo(new v.THREE.Vector3(...before.root))>.04;
}'''


def framed(s):
    return all(abs(c[0]) <= 1 and abs(c[1]) <= 1 and -1 < c[2] < 1 for c in s['corners'])


async def touch_hold(cdp, box, ms=420):
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': box['x'] + box['width'] / 2, 'y': box['y'] + box['height'] / 2, 'id': 1}]})
    try:
        await asyncio.sleep(ms / 1000)
    finally:
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


async def ui_contract(browser, report):
    for mobile in (False, True):
        label = 'mobile' if mobile else 'desktop'
        width, height = (390, 844) if mobile else (1440, 900)
        context = await browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=1, has_touch=mobile, is_mobile=mobile)
        page = await context.new_page()
        report.observe(page, label)
        try:
            probe = await ready(page)
            if not report.check(label + ' live UI continuous rig API', probe['ok'], probe['missing']):
                continue
            await page.wait_for_timeout(600)
            initial = await ui_snapshot(page)
            report.check(label + ' overall body framed, canvas renders and no horizontal overflow', framed(initial) and initial['draws'] > 0 and initial['triangles'] > 0 and not initial['overflow'], initial)
            required = list(ACTIONS.values()) + ['变形 · 卡车', '前进', '后退', '左转', '右转', '重置视角', '跟随：开']
            for name in required:
                button = page.get_by_role('button', name=name, exact=True)
                box = await button.bounding_box()
                visible = box and box['x'] >= 0 and box['y'] >= 0 and box['x'] + box['width'] <= width + 1 and box['y'] + box['height'] <= height + 1
                report.check(label + ' visible semantic button ' + name, await button.count() == 1 and await button.is_visible() and visible, box)
            for action, name in ACTIONS.items():
                button = page.locator(f'[data-action="{action}"]')
                await (button.tap() if mobile else button.click())
                await page.wait_for_timeout(120)
                s = await ui_snapshot(page)
                report.check(label + ' action button ' + action, s['inspect']['action'] == action and await button.get_attribute('aria-pressed') == 'true', s['inspect']['action'])
            slider = page.get_by_role('slider', name='移动速度', exact=True)
            await slider.focus()
            await slider.press('Home')
            minimum = float(await slider.get_attribute('min'))
            step = float(await slider.get_attribute('step'))
            for _ in range(round((1.8 - minimum) / step)):
                await slider.press('ArrowRight')
            report.check(label + ' real keyboard speed slider', abs((await ui_snapshot(page))['inspect']['speed'] - 1.8) < 1e-6 and '1.8' in await page.locator('#speedVal').inner_text())
            await page.locator('[data-action="idle"]').click()
            await page.locator('canvas').click()
            if not mobile:
                for key in ('w', 's', 'a', 'd'):
                    before = await ui_snapshot(page)
                    await press(page, key, milliseconds=30_000, until=MOVEMENT_REACHED,
                                arg={'root': before['root'], 'heading': before['heading'], 'turn': key in ('a', 'd')})
                    after = await ui_snapshot(page)
                    changed = math.dist(before['root'], after['root']) > .04 if key in ('w', 's') else abs(after['heading'] - before['heading']) > .08
                    report.check('desktop physical keyboard ' + key.upper(), changed, {'before': before['root'] + [before['heading']], 'after': after['root'] + [after['heading']]})
                await page.keyboard.press('Space')
                await page.wait_for_timeout(120)
                report.check('desktop Space punches', (await ui_snapshot(page))['inspect']['action'] == 'punch')
            else:
                cdp = await context.new_cdp_session(page)
                for direction in ('forward', 'back', 'left', 'right'):
                    before = await ui_snapshot(page)
                    await touch_hold(cdp, await page.locator(f'[data-move="{direction}"]').bounding_box())
                    await page.wait_for_timeout(120)
                    after = await ui_snapshot(page)
                    changed = math.dist(before['root'], after['root']) > .04 if direction in ('forward', 'back') else abs(after['heading'] - before['heading']) > .08
                    report.check('mobile actual touch movement ' + direction, changed, {'before': before['root'] + [before['heading']], 'after': after['root'] + [after['heading']]})
            await page.locator('[data-action="idle"]').click()
            await page.get_by_role('button', name='重置视角', exact=True).click()
            await wait_for_camera_settled(page)
            baseline = await ui_snapshot(page)
            box = await page.locator('canvas').bounding_box()
            x, y = box['x'] + box['width'] * .5, box['y'] + box['height'] * .5
            if mobile:
                await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y, 'id': 1}]})
                for i in range(1, 9):
                    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x + i * 8, 'y': y + i * 2, 'id': 1}]})
                    await page.wait_for_timeout(20)
                await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            else:
                await page.mouse.move(x, y)
                await page.mouse.down()
                await page.mouse.move(x + 100, y + 30, steps=12)
                await page.mouse.up()
            await page.wait_for_timeout(550)
            rotated = await ui_snapshot(page)
            report.check(label + ' real canvas orbit drag', math.dist(baseline['camera'], rotated['camera']) > .1)
            before_zoom = math.dist(rotated['camera'], rotated['target'])
            if mobile:
                def points(distance):
                    return [{'x': x - distance, 'y': y, 'id': 1}, {'x': x + distance, 'y': y, 'id': 2}]
                await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': points(22)})
                for distance in (28, 36, 44, 52, 60):
                    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': points(distance)})
                    await page.wait_for_timeout(35)
                await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            else:
                await page.mouse.move(x, y)
                await page.mouse.wheel(0, -240)
            await page.wait_for_timeout(500)
            zoomed = await ui_snapshot(page)
            report.check(label + ' real ' + ('CDP two-finger pinch' if mobile else 'mouse wheel zoom'), abs(before_zoom - math.dist(zoomed['camera'], zoomed['target'])) > .1)
            await page.get_by_role('button', name='重置视角', exact=True).click()
            await wait_for_camera_settled(page)
            restored = await ui_snapshot(page)
            report.check(label + ' camera reset restores overall offset', math.dist([a - b for a, b in zip(baseline['camera'], baseline['target'])], [a - b for a, b in zip(restored['camera'], restored['target'])]) < .12)
            for view, name in (('front', '正面'), ('side', '侧面'), ('back', '背部'), ('head', '头部'), ('overall', '整体')):
                before_view = await ui_snapshot(page)
                button = page.get_by_role('button', name=name, exact=True)
                await (button.tap() if mobile else button.click())
                await wait_for_camera_settled(page)
                after_view = await ui_snapshot(page)
                report.check(label + ' camera preset ' + view, await page.locator(f'[data-view="{view}"]').get_attribute('aria-pressed') == 'true' and math.dist(before_view['camera'], after_view['camera']) > .05)
            for follow in (False, True):
                s = await ui_snapshot(page)
                if s['follow'] != follow:
                    await page.locator('#followBtn').click()
                await wait_for_camera_settled(page)
                before = await ui_snapshot(page)
                if mobile:
                    await touch_hold(cdp, await page.locator('[data-move="forward"]').bounding_box())
                else:
                    await press(page, 'w', milliseconds=30_000, until=MOVEMENT_REACHED,
                                arg={'root': before['root'], 'heading': before['heading'], 'turn': False})
                await page.wait_for_timeout(200)
                after = await ui_snapshot(page)
                drift = math.dist(before['target'], after['target'])
                report.check(label + (' follow enabled' if follow else ' follow disabled'), after['follow'] == follow and (drift > .04 if follow else drift < .03), {'targetDisplacement': drift})
            await page.locator('[data-action="idle"]').click()
            transform = page.get_by_role('button', name='变形 · 卡车', exact=True)
            await (transform.tap() if mobile else transform.click())
            await page.wait_for_function("window.viewer.inspect().mode==='truck' && window.viewer.inspect().progress===1", timeout=TRANSFORM_TIMEOUT * 1000)
            truck = await ui_snapshot(page)
            report.check(label + ' UI reaches visible truck with correct mode badge', truck['bodyVisible'] and truck['parts'] == initial['parts'] and '卡车' in await page.locator('#modeBadge').inner_text(), {'mode': truck['inspect']['mode'], 'parts': truck['parts']})
            report.check(label + ' truck fully framed', framed(truck), truck['corners'])
            await page.screenshot(path=str(OUT / f'ui-{label}-truck.png'))
            back = page.get_by_role('button', name='变回机器人', exact=True)
            await (back.tap() if mobile else back.click())
            await page.wait_for_function("window.viewer.inspect().mode==='robot' && window.viewer.inspect().progress===0", timeout=TRANSFORM_TIMEOUT * 1000)
            final = await ui_snapshot(page)
            report.check(label + ' UI restores full robot', final['bodyVisible'] and final['parts'] == initial['parts'] and framed(final), {'mode': final['inspect']['mode'], 'parts': final['parts']})
            png = await page.locator('canvas').screenshot(path=str(OUT / f'ui-{label}-canvas.png'))
            from PIL import Image, ImageStat
            image = Image.open(io.BytesIO(png)).convert('RGB').resize((96, 72))
            report.check(label + ' canvas image contains rendered detail (not visual acceptance)', max(ImageStat.Stat(image).stddev) > 5 and len(image.getcolors(96 * 72) or []) > 64)
            await page.screenshot(path=str(OUT / f'ui-{label}.png'))
            report.metrics['ui'][label] = {'initial': initial, 'truck': truck, 'final': final}
        except Exception as exc:
            report.check(label + ' UI section completed', False,
                         {'error': f'{type(exc).__name__}: {exc}', 'snapshot': await ui_snapshot(page)})
        finally:
            await context.close()


async def main(sections):
    global OUT
    with TestOutput('MOTION_OUT', 'motion-contract') as output:
        OUT = output.path
        return await _run(sections)


async def _run(sections):
    from playwright.async_api import async_playwright
    report = Report()
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(**launch_options())
            try:
                page = await browser.new_page(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
                report.observe(page, 'deterministic')
                probe = await ready(page)
                report.metrics['api'] = probe
                if not report.check('required single continuous rig and deterministic production API', probe['ok'], {'missing': probe['missing'], 'partCount': probe.get('parts'), 'legacyRobot': probe.get('legacyRobot'), 'legacyTruck': probe.get('legacyTruck')}):
                    return report.save(sections)
                await page.evaluate('window.viewer.pause()')
                installed = await page.evaluate(INSTALL_OBSERVER)
                report.check('partMap covers every actual body mesh', installed['bodyCovered'], {'parts': installed['parts']})
                report.metrics['partNames'] = installed['names']
                report.metrics['partDimensions'] = installed['dimensions']
                for section, callback in (('rig', rig_contract), ('gait', gait_contract), ('gestures', gesture_contract), ('transitions', transition_contract)):
                    if section in sections:
                        try:
                            await callback(page, report)
                        except Exception as exc:
                            report.check(section + ' section completed', False, f'{type(exc).__name__}: {exc}')
                            report.metrics[section + 'Exception'] = traceback.format_exc()
                if 'ui' in sections:
                    await ui_contract(browser, report)
                report.check('no browser console errors or unhandled exceptions', not report.errors, report.errors)
                report.check('no HTTP or resource loading failures', not report.resources, report.resources)
            finally:
                await browser.close()
    except Exception as exc:
        report.check('browser/API startup completed', False, f'{type(exc).__name__}: {exc}')
    return report.save(sections)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sections', default='rig,gait,gestures,transitions,ui', help='comma-separated rig,gait,gestures,transitions,ui; api runs startup only')
    args = parser.parse_args()
    selected = [s.strip() for s in args.sections.split(',') if s.strip()]
    if not selected or set(selected) - {'api', 'rig', 'gait', 'gestures', 'transitions', 'ui'}:
        parser.error('unknown/empty --sections')
    sys.exit(asyncio.run(main(selected)))
