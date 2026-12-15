"""Regression checks for lazy, identity-stable freight model construction."""
import asyncio

from playwright.async_api import async_playwright
from motion_contract import launch_options, ready


async def run():
    async with async_playwright() as playwright:
        options = launch_options()
        options['headless'] = True
        options['args'] += ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        browser = await playwright.chromium.launch(**options)
        try:
            page = await browser.new_page(viewport={'width': 1440, 'height': 900})
            await ready(page)
            await page.evaluate('viewer.pause(); viewer.reset({transform:1})')

            initial = await page.evaluate('''() => {
              const {freight,rig}=viewer;
              window.__freightRegressionInitial={group:freight.group,wheels:freight.wheels,stands:freight.stands,
                doors:freight.doors,rearLamps:freight.rearLamps,partMap:rig.partMap,parts:rig.partMap.slice()};
              const box=freight.bounds();freight.canCouple();freight.couplingStatus();freight.center();freight.update(1/60);
              return {empty:freight.group.children.length===0 && freight.wheels.length===0 && freight.stands.length===0 &&
                freight.doors.length===0 && Object.keys(freight.rearLamps).length===0,boundsEmpty:box.isEmpty(),
                idle:!freight.active&&!freight.doorsBusy&&!freight.driveLocked};
            }''')
            assert initial['empty'] and initial['boundsEmpty'] and initial['idle'], initial
            assert await page.evaluate('typeof viewer.freight.placeParked==="function"'), '缺少地面牵引销初始化 placeParked'
            invalid = await page.evaluate('''() => {
              const f=viewer.freight,positions=[null,{}, {x:NaN,y:0,z:0}, {x:0,y:Infinity,z:0},
                {x:0,y:1,z:0}, {x:0,y:0,z:Infinity}];
              const rejects=(position,yaw)=>{try{f.placeParked(position,yaw);return false;}
                catch(error){return error instanceof TypeError&&error.message.includes('placeParked');}};
              return {rejected:positions.every(p=>rejects(p,0))&&rejects({x:0,y:0,z:0},NaN),
                lazy:f.group.children.length===0&&!f.introduced&&!f.group.visible};
            }''')
            assert invalid['rejected'] and invalid['lazy'], invalid

            moving = await page.evaluate('''() => {
              for(let i=0;i<30;i++)viewer.step(1/60,{forward:true});
              const {freight,motion}=viewer,toggled=freight.toggle();
              return {velocity:motion.road.velocity,toggled,attached:freight.attached,
                empty:freight.group.children.length===0};
            }''')
            assert moving['velocity'] > .015 and not moving['toggled'] and not moving['attached'] and moving['empty'], moving
            await page.evaluate('viewer.reset({transform:1})')

            result = await page.evaluate('''() => {
              const {freight,rig}=viewer, initial=window.__freightRegressionInitial;
              const refs=[initial.group,initial.wheels,initial.stands,initial.doors,initial.rearLamps];
              const beforeParts=initial.parts;
              const toggled=freight.toggle(),coupling=freight.couplingStatus(),worldBox=freight.bounds();
              const built={toggled,attached:freight.attached,children:freight.group.children.length,
                wheels:freight.wheels.length,stands:freight.stands.length,doors:freight.doors.length,
                lamps:Object.keys(freight.rearLamps).length,active:freight.active,doorsBusy:freight.doorsBusy,
                driveLocked:freight.driveLocked,coupling,boundsNonempty:!worldBox.isEmpty(),boundsStable:worldBox===freight.bounds(),
                refsStable:refs[0]===freight.group && refs[1]===freight.wheels && refs[2]===freight.stands &&
                  refs[3]===freight.doors && refs[4]===freight.rearLamps,
                partMapStable:rig.partMap.length===beforeParts.length && rig.partMap.every((part,i)=>part===beforeParts[i])};
              const builtChildren=freight.group.children.length;
              freight.reset();
              built.reset={hidden:!freight.group.visible && !freight.introduced && !freight.attached,
                children:freight.group.children.length,refsStable:refs[0]===freight.group && refs[1]===freight.wheels &&
                  refs[2]===freight.stands && refs[3]===freight.doors && refs[4]===freight.rearLamps,
                arraysStable:freight.wheels.length>0 && freight.stands.length>0 && freight.doors.length>0,
                active:freight.active,builtChildren};
              built.retoggle=freight.toggle()&&freight.attached&&freight.group.children.length===builtChildren&&
                refs[0]===freight.group&&refs[1]===freight.wheels&&refs[2]===freight.stands&&
                refs[3]===freight.doors&&refs[4]===freight.rearLamps;
              return built;
            }''')
            assert result['toggled'] and result['attached'], result
            assert result['children'] > 0 and result['wheels'] > 0 and result['stands'] > 0 and result['doors'] == 2 and result['lamps'] == 4, result
            assert result['refsStable'] and result['partMapStable'], result
            assert result['boundsNonempty'] and result['boundsStable'] and result['coupling']['aligned'], result
            assert result['coupling']['distance'] < .16 and abs(result['coupling']['yawError']) < .31, result
            assert result['active'] and not result['doorsBusy'] and not result['driveLocked'], result
            assert result['reset']['hidden'] and result['reset']['children'] == result['reset']['builtChildren'], result
            assert result['reset']['refsStable'] and result['reset']['arraysStable'] and not result['reset']['active'], result
            assert result['retoggle'], result
            print('PASS: lazy freight build, stable group/array identities, reset reuse, and isolated robot partMap', flush=True)
            parked = await page.evaluate('''() => {
              const {freight:f,THREE:T,rig,root}=viewer,initial=window.__freightRegressionInitial;
              f.reset();
              const refs={group:f.group,wheels:f.wheels,stands:f.stands,doors:f.doors,rearLamps:f.rearLamps};
              const objects=[];f.group.traverse(o=>objects.push({o,geometry:o.geometry,material:o.material}));
              const argument=new T.Vector3(0,0,-4),placed=f.placeParked(argument,0);argument.z=99;
              const status=f.couplingStatus(),box=f.bounds(),modelBounds={
                halfWidth:(box.max.x-box.min.x)/2,rear:box.min.z-f.group.position.z,front:box.max.z-f.group.position.z};
              const placement={placed,introduced:f.introduced,visible:f.group.visible,attached:f.attached,
                lowering:f.lowering,open:f.open,doorAngle:f.doorAngle,active:f.active,
                feetDown:f.stands.every(s=>s.position.y===0),pin:f.group.position.toArray(),
                yaw:f.group.rotation.y,aligned:status.aligned,distance:status.distance,
                bounds:!box.isEmpty()&&box.min.z<-9&&box.max.z>-4,modelBounds};
              const before=JSON.stringify([f.group.position.toArray(),f.group.rotation.y,f.introduced,f.attached,f.lowering]);
              let rejected=false;try{f.placeParked({x:0,y:0,z:NaN},0);}catch(e){rejected=e instanceof TypeError;}
              const invalidSafe=rejected&&before===JSON.stringify([f.group.position.toArray(),f.group.rotation.y,f.introduced,f.attached,f.lowering]);
              let reused=true;
              for(let i=0;i<10;i++){
                f.reset();reused=f.placeParked({x:i*.1,y:0,z:-4},i*.01)&&reused;
              }
              const after=[];f.group.traverse(o=>after.push(o));
              reused=reused&&after.length===objects.length&&objects.every((r,i)=>r.o===after[i]&&
                r.geometry===after[i].geometry&&r.material===after[i].material)&&
                Object.keys(refs).every(k=>refs[k]===f[k])&&rig.partMap===initial.partMap&&
                rig.partMap.every((part,i)=>part===initial.parts[i]);
              root.updateMatrixWorld(true);
              const hitch=rig.mechanisms.hitch.getWorldPosition(new T.Vector3());hitch.y=0;
              f.placeParked(hitch,root.rotation.y);const coupled=f.toggle();f.update(1);
              const attachedPin=f.group.position.toArray(),attachedYaw=f.group.rotation.y;
              const attachedRefused=f.placeParked({x:0,y:0,z:-4},0)===false&&f.attached&&
                f.group.position.toArray().every((n,i)=>n===attachedPin[i])&&f.group.rotation.y===attachedYaw;
              const detached=f.toggle(),loweringRefused=f.placeParked({x:0,y:0,z:-4},0)===false&&f.attached&&f.lowering;
              for(let i=0;i<80;i++)f.update(.05);
              const grounded=!f.attached&&!f.lowering&&f.stands.every(s=>s.position.y===0);
              const replaced=f.placeParked({x:1,y:0,z:-6},Math.PI/2)&&f.group.position.x===1&&
                f.group.position.z===-6&&f.group.rotation.y===Math.PI/2&&!f.active;
              return {placement,invalidSafe,reused,coupled,attachedRefused,detached,loweringRefused,grounded,replaced};
            }''')
            placement = parked['placement']
            assert placement['placed'] and placement['introduced'] and placement['visible'], parked
            assert not any(placement[k] for k in ('attached', 'lowering', 'open', 'active')), parked
            assert placement['doorAngle'] == 0 and placement['feetDown'] and placement['pin'] == [0, 0, -4], parked
            assert placement['yaw'] == 0 and not placement['aligned'] and placement['distance'] > .16 and placement['bounds'], parked
            specs = await page.evaluate("async () => { const {cargoGeometryBounds,cargoEnvelopeClearance,cargoEnvelope}=await import('./src/vehicle-specs.js'); return {cargoGeometryBounds,cargoEnvelopeClearance,cargoEnvelope}; }")
            assert all(abs(placement['modelBounds'][key] - specs['cargoGeometryBounds'][key]) < .0001 for key in ('halfWidth','rear','front')), (placement, specs)
            assert specs['cargoEnvelope'] == {'halfWidth':.705,'rear':-5.305,'front':.251}, specs
            assert all(parked[k] for k in ('invalidSafe', 'reused', 'coupled', 'attachedRefused', 'detached', 'loweringRefused', 'grounded', 'replaced')), parked
            print('PASS: parked kingpin placement, fail-before-mutation guards and ten-cycle identity reuse', flush=True)
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(run())
