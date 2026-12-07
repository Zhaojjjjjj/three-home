"""Visual and geometric regressions for the workshop around the show bay."""
import asyncio

from playwright.async_api import async_playwright

from environment_visual_test import capture_canvas, changed_fraction_in_rect
from motion_contract import URL, Report, capture_url, framed, launch_options, ready
from qa_output import TestOutput


async def check_workshop(page, output):
    await page.evaluate("viewer.pause();viewer.reset({view:'overall'});viewer.step(0)")
    robot = output / 'robot.png'
    await capture_canvas(page, robot)
    state = await page.evaluate('''() => {
      const v=viewer,T=v.THREE,workshop=v.scene.getObjectByName('hangar-workshop');
      if(!workshop)return null;
      const ranges={};
      const matrix=new T.Matrix4(),bounds=new T.Box3();
      const parts=workshop.children.filter(object=>object.isInstancedMesh);
      workshop.updateWorldMatrix(true,true);
      for(const mesh of parts){
        const sizes=[];
        for(let i=0;i<mesh.count;i++){
          mesh.getMatrixAt(i,matrix);
          matrix.premultiply(mesh.matrixWorld);
          bounds.copy(mesh.geometry.boundingBox).applyMatrix4(matrix);
          sizes.push({min:bounds.min.toArray(),max:bounds.max.toArray()});
        }
        ranges[mesh.name]=sizes;
      }
      const floor=v.scene.getObjectByName('world-floor');
      const equipment=parts.find(mesh=>mesh.name==='workshop-equipment');
      return {ranges,noExtraShadows:parts.every(mesh=>!mesh.castShadow),floorMissing:!floor,
        floorY:floor?.getWorldPosition(new T.Vector3()).y,
        equipmentMatrices:Array.from(equipment.instanceMatrix.array),
        calls:v.renderer.info.render.calls,canvas:[v.renderer.domElement.width,v.renderer.domElement.height]};
    }''')
    assert state is not None, 'missing world-anchored workshop layer'
    assert not state['floorMissing'], 'missing world-floor anchor'
    markings = state['ranges']['workshop-markings']
    stations = state['ranges']['workshop-equipment']
    assert markings and stations and state['noExtraShadows'], state
    floor_y = state['floorY']
    assert all(floor_y <= box['min'][1] <= box['max'][1] < floor_y + .01 for box in markings), markings
    clearance = min(max(box['min'][0], -box['max'][0]) for box in stations)
    assert clearance >= 5.5 and all(box['max'][1] <= 2 for box in stations), stations

    occlusion = await page.evaluate('''() => {
      const v=viewer,T=v.THREE,subject=v.root;
      const target=subject.localToWorld(new T.Vector3(0,1.985,-.157));
      const cameraPosition=target.clone().add(new T.Vector3(23,.375,5.977));
      v.controls.target.copy(target);
      v.camera.position.copy(cameraPosition);
      v.camera.lookAt(target);
      v.controls.update();v.step(0);
      const equipment=v.scene.getObjectByName('workshop-equipment');
      const raycaster=new T.Raycaster();
      const samples=[
        ['left-foot',new T.Vector3(-.4,.35,0)],
        ['right-foot',new T.Vector3(.4,.35,0)],
        ['left-leg',new T.Vector3(-.35,1,0)],
        ['right-leg',new T.Vector3(.35,1,0)],
        ['torso',new T.Vector3(0,2.5,0)]
      ];
      const blocked=[];
      for(const [name,local] of samples){
        const point=subject.localToWorld(local),direction=point.clone().sub(cameraPosition);
        raycaster.set(cameraPosition,direction.clone().normalize());
        const hit=raycaster.intersectObject(equipment,false).find(item=>item.distance<direction.length());
        if(hit)blocked.push({name,instance:hit.instanceId,distance:hit.distance});
      }
      const matrix=new T.Matrix4(),hidden=[];
      for(let i=0;i<equipment.count;i++){
        equipment.getMatrixAt(i,matrix);
        if(Math.abs(matrix.determinant())<1e-8)hidden.push(i);
      }
      return {blocked,hidden};
    }''')
    assert not occlusion['blocked'] and occlusion['hidden'], occlusion
    await capture_canvas(page, output / 'low-orbit.png')
    await page.evaluate("viewer.viewPreset('overall',true);viewer.step(0)")
    restored = await page.evaluate('''base => {
      const equipment=viewer.scene.getObjectByName('workshop-equipment');
      return Array.from(equipment.instanceMatrix.array).every((value,index)=>value===base[index]);
    }''', state['equipmentMatrices'])
    assert restored, 'workshop equipment did not restore its original matrices after low orbit'

    without = output / 'robot-without-workshop.png'
    await page.evaluate("viewer.scene.getObjectByName('hangar-workshop').visible=false")
    try:
        await capture_canvas(page, without)
        calls_without = await page.evaluate('viewer.renderer.info.render.calls')
    finally:
        await page.evaluate("viewer.scene.getObjectByName('hangar-workshop').visible=true")
    extra_calls = state['calls'] - calls_without
    difference = changed_fraction_in_rect(robot, without, [0, 0, *state['canvas']], threshold=8)
    assert 0 < extra_calls <= 2, extra_calls
    assert .002 < difference < .15, difference
    print(f'PASS visible workshop contribution {difference:.4f}, {extra_calls} extra draws, {clearance:.2f}m side clearance')

    await page.evaluate("viewer.reset({transform:1});viewer.step(0)")
    await capture_canvas(page, output / 'tractor.png')
    await page.evaluate('''() => {
      const v=viewer;
      if(!v.freight.toggle())throw new Error('failed to attach freight');
      for(let i=0;i<45;i++)v.freight.update(1/30);
      v.viewPreset('overall',true);v.step(0);
    }''')
    for width, height, name in ((1440, 900, 'convoy'), (390, 844, 'mobile-convoy')):
        await page.set_viewport_size({'width':width,'height':height})
        await page.wait_for_function('''() => {
          const stage=document.querySelector('#stage');
          return Math.abs(viewer.camera.aspect-stage.clientWidth/stage.clientHeight)<.002;
        }''')
        await page.evaluate("viewer.viewPreset('overall',true);viewer.step(0)")
        parts = await page.evaluate('''() => {
          const v=viewer,T=v.THREE;
          return [v.root,v.freight.group].map(object=>{
            const b=new T.Box3().setFromObject(object,true),corners=[];
            for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z])
              corners.push(new T.Vector3(x,y,z).project(v.camera).toArray());
            return {corners};
          });
        }''')
        assert all(framed(part) for part in parts), (name, parts)
        await capture_canvas(page, output / f'{name}.png')

    travel = await page.evaluate('''() => {
      const v=viewer,workshop=v.scene.getObjectByName('hangar-workshop');
      const floor=v.scene.getObjectByName('world-floor');
      const before=workshop.children.map(mesh=>({mesh,count:mesh.count,
        geometry:mesh.geometry,material:mesh.material,
        matrices:mesh.instanceMatrix.array.slice(),world:mesh.matrixWorld.toArray()}));
      const floorAtStart=floor.position.z;
      const render=v.renderer.render;
      // Advance the production simulation, then submit the final frame once.
      v.renderer.render=()=>{};
      try{
        for(let i=0;i<640;i++)v.step(.05,{forward:true});
        for(let i=0;i<60;i++)v.step(.05,{brake:true});
      }finally{v.renderer.render=render;}
      v.renderer.shadowMap.needsUpdate=true;
      v.renderer.render(v.scene,v.camera);
      const shadowRefreshCompleted=!v.renderer.shadowMap.needsUpdate;
      const hidden=elements=>[0,1,2,4,5,6,8,9,10].every(index=>Math.abs(elements[index])<1e-8);
      const instanceStatesStable=before.every(item=>{
        const matrix=new v.THREE.Matrix4();
        for(let i=0;i<item.mesh.count;i++){
          item.mesh.getMatrixAt(i,matrix);
          const current=matrix.elements,offset=i*16,previous=item.matrices.subarray(offset,offset+16);
          const same=current.every((value,j)=>value===previous[j]);
          const samePosition=[12,13,14].every(j=>current[j]===previous[j]);
          if(!same&&(!samePosition||!hidden(current)&&!hidden(previous)))return false;
        }
        return true;
      });
      return {travel:v.root.position.z,floorTravel:floor.position.z-floorAtStart,
        attached:v.freight.attached,shadowRefreshCompleted,
        instanceStatesStable,
        resourcesStable:before.length===workshop.children.length&&before.every((item,i)=>{
          const mesh=workshop.children[i];
          return mesh===item.mesh&&mesh.count===item.count&&mesh.geometry===item.geometry&&
            mesh.material===item.material&&mesh.matrixWorld.elements.every((value,j)=>value===item.world[j]);
        })};
    }''')
    assert travel['travel'] > 60 and travel['floorTravel'] >= 60 and travel['attached'], travel
    assert travel['shadowRefreshCompleted'] and travel['resourcesStable'] and travel['instanceStatesStable'], travel
    await capture_canvas(page, output / 'convoy-away.png')
    print(f"PASS desktop and mobile convoy framing, world anchors and fixed resources after {travel['travel']:.1f}m")


async def run():
    with TestOutput('WORKSHOP_OUT', 'workshop') as output:
        async with async_playwright() as playwright:
            options = launch_options()
            options['headless'] = True
            options['args'].extend(['--use-gl=angle', '--use-angle=swiftshader',
                                    '--enable-unsafe-swiftshader'])
            browser = await playwright.chromium.launch(**options)
            try:
                page = await browser.new_page(viewport={'width':1440,'height':900}, device_scale_factor=1)
                report = Report()
                report.observe(page, 'hangar-workshop')
                await ready(page, capture_url(URL))
                await check_workshop(page, output.path)
                assert not report.errors and not report.resources, (report.errors, report.resources)
            finally:
                await browser.close()


if __name__ == '__main__':
    asyncio.run(run())
