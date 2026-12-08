"""Visual and geometric regressions for the workshop around the show bay."""
import asyncio

from playwright.async_api import async_playwright

from environment_visual_test import capture_canvas, changed_fraction_in_rect
from motion_contract import URL, Report, capture_url, framed, launch_options, ready
from qa_output import TestOutput


async def check_surfaces(page):
    state = await page.evaluate('''async () => {
      const v=viewer,T=v.THREE,workshop=v.scene.getObjectByName('hangar-workshop');
      const {createWorkshop}=await import('/src/workshop.js');
      const reference=new T.Scene(),textures=new Set(),geometries=new Set(),materials=new Set();
      createWorkshop(reference);
      const signature=texture=>{
        const image=texture.image,pixels=image.getContext('2d').getImageData(0,0,image.width,image.height).data;
        let hash=2166136261;const minimum=[255,255,255],maximum=[0,0,0];
        for(let i=0;i<pixels.length;i++){
          hash=Math.imul(hash^pixels[i],16777619)>>>0;
          if(i%4<3){minimum[i%4]=Math.min(minimum[i%4],pixels[i]);maximum[i%4]=Math.max(maximum[i%4],pixels[i]);}
        }
        return {hash,width:image.width,height:image.height,minimum,maximum,colorSpace:texture.colorSpace};
      };
      const meshes=[];workshop.traverse(mesh=>{if(mesh.isMesh)meshes.push(mesh);});
      const invalidUV=[],textureRecords=[];
      let deterministic=true;
      try{
        for(const mesh of meshes){
          const match=reference.getObjectByName(mesh.name),uv=mesh.geometry.getAttribute('uv');
          if(!uv||uv.count!==mesh.geometry.getAttribute('position').count||!uv.array.every(Number.isFinite))
            invalidUV.push(mesh.name);
          for(const key of ['map','roughnessMap','metalnessMap']){
            const texture=mesh.material[key];if(!texture||textures.has(texture))continue;
            textures.add(texture);
            if(!texture.isCanvasTexture){textureRecords.push({name:texture.name,canvas:false});continue;}
            const record=signature(texture);textureRecords.push({...record,name:texture.name,canvas:true});
            const other=match?.material[key];
            if(!other?.isCanvasTexture||JSON.stringify(record)!==JSON.stringify(signature(other)))deterministic=false;
          }
        }
        const framework=workshop.getObjectByName('workshop-framework');
        const overhead=workshop.getObjectByName('workshop-overhead');
        const equipment=workshop.getObjectByName('workshop-equipment');
        const floor=workshop.getObjectByName('workshop-service-floor');
        const sign=workshop.getObjectByName('workshop-wayfinding');
        const floorUV=floor.geometry.getAttribute('uv'),floorPosition=floor.geometry.getAttribute('position');
        const projectedFloorUV=!!floorUV&&Array.from({length:floorPosition.count},(_,i)=>
          Math.abs(floorUV.getX(i)-(floorPosition.getX(i)/2.65+.5))<1e-6&&
          Math.abs(floorUV.getY(i)-(.5-floorPosition.getZ(i)/9.25))<1e-6).every(Boolean);
        const primaryContrast=[equipment,floor].every(mesh=>mesh.instanceColor&&
          Array.from({length:mesh.count-1},(_,index)=>index+1).every(index=>
            [0,1,2].every(axis=>mesh.instanceColor.array[axis]>mesh.instanceColor.array[index*3+axis])));
        return {invalidUV,textures:textureRecords,deterministic,projectedFloorUV,primaryContrast,
          batches:meshes.length,singleMaterials:meshes.every(mesh=>!Array.isArray(mesh.material)),
          sharedSteel:framework.geometry===overhead.geometry&&framework.material===overhead.material,
          steelSurface:!!framework.material.roughnessMap&&
            framework.material.roughnessMap===framework.material.metalnessMap&&
            equipment.material.roughnessMap===framework.material.roughnessMap,
          floorSurface:!!floor.material.map&&!!floor.material.roughnessMap,
          colorSpaces:floor.material.map?.colorSpace===T.SRGBColorSpace&&
            floor.material.roughnessMap?.colorSpace===T.NoColorSpace&&
            framework.material.roughnessMap?.colorSpace===T.NoColorSpace,
          sign:sign?{count:sign.count,alphaTest:sign.material.alphaTest,
            srgb:sign.material.map?.colorSpace===T.SRGBColorSpace,
            instance:Array.from(sign.instanceMatrix.array)}:null};
      }finally{
        reference.traverse(mesh=>{if(!mesh.isMesh)return;
          geometries.add(mesh.geometry);materials.add(mesh.material);
          for(const value of Object.values(mesh.material))if(value?.isTexture)textures.add(value);
          if(mesh.isInstancedMesh)mesh.dispose();
        });
        for(const geometry of geometries)geometry.dispose();
        for(const material of materials)material.dispose();
        // Only the unrendered reference owns disposable textures here.
        const referenceTextures=new Set();
        for(const material of materials)for(const value of Object.values(material))
          if(value?.isTexture)referenceTextures.add(value);
        for(const texture of referenceTextures)texture.dispose();
      }
    }''')
    assert not state['invalidUV'], f"missing complete workshop UVs: {state['invalidUV']}"
    assert state['projectedFloorUV'], 'floor wear must use continuous local XZ coordinates'
    assert state['singleMaterials'] and state['sharedSteel'] and state['batches'] <= 6, state
    assert state['steelSurface'] and state['floorSurface'], 'missing shared PBR workshop surfaces'
    assert state['colorSpaces'], 'albedo must be sRGB and PBR channel maps must be non-color data'
    assert state['deterministic'], 'workshop surface pixels change across identical builds'
    assert state['primaryContrast'], 'primary service station must be distinct from auxiliary stations'
    records = state['textures']
    assert 0 < len(records) <= 4 and all(record['canvas'] for record in records), records
    estimated_bytes = 0
    for record in records:
        assert 0 < record['width'] <= 1024 and 0 < record['height'] <= 1024, record
        assert any(high > low for low, high in zip(record['minimum'], record['maximum'])), record
        estimated_bytes += record['width'] * record['height'] * 4 * 4 / 3
    assert estimated_bytes <= 8 * 1024 * 1024, estimated_bytes
    sign = state['sign']
    assert sign and sign['count'] == 1 and sign['alphaTest'] > 0 and sign['srgb'], sign
    assert -7.8 < sign['instance'][12] < -5.2 and -12.6 < sign['instance'][14] < -3.3, sign
    print(f'PASS deterministic workshop surfaces, {len(records)} textures, '
          f'{estimated_bytes / 1024 ** 2:.2f}MiB estimated RGBA8 with mipmaps, unique primary bay', flush=True)


async def check_occlusion(page, offset):
    occlusion = await page.evaluate('''offset => {
      const v=viewer,T=v.THREE,subject=v.root;
      const target=subject.localToWorld(new T.Vector3(0,1.985,-.157));
      const cameraPosition=target.clone().add(new T.Vector3(...offset));
      v.controls.target.copy(target);
      v.camera.position.copy(cameraPosition);
      v.camera.lookAt(target);
      v.controls.update();v.step(0);
      const parts=[];
      v.scene.getObjectByName('hangar-workshop').traverse(object=>{
        if(object.isInstancedMesh)parts.push(object);
      });
      const raycaster=new T.Raycaster();
      const samples=[
        ['left-foot',new T.Vector3(-.4,.35,0)],
        ['right-foot',new T.Vector3(.4,.35,0)],
        ['left-leg',new T.Vector3(-.35,1,0)],
        ['right-leg',new T.Vector3(.35,1,0)],
        ['torso',new T.Vector3(0,2.5,0)],
        ['head',new T.Vector3(0,3.55,0)]
      ];
      const blocked=[];
      for(const [name,local] of samples){
        const point=subject.localToWorld(local),direction=point.clone().sub(v.camera.position);
        raycaster.far=direction.length();
        raycaster.set(v.camera.position,direction.normalize());
        const [hit]=raycaster.intersectObjects(parts,false);
        if(hit)blocked.push({name,mesh:hit.object.name,instance:hit.instanceId,distance:hit.distance});
      }
      const matrix=new T.Matrix4(),hidden={};
      for(const mesh of parts){
        hidden[mesh.name]=[];
        for(let i=0;i<mesh.count;i++){
          mesh.getMatrixAt(i,matrix);
          if(Math.abs(matrix.determinant())<1e-8)hidden[mesh.name].push(i);
        }
      }
      return {blocked,hidden};
    }''', offset)
    assert not occlusion['blocked'], (offset, occlusion['blocked'])
    return occlusion['hidden']


async def capture_without(page, name, path):
    await page.evaluate("name => { viewer.scene.getObjectByName(name).visible=false; }", name)
    try:
        await capture_canvas(page, path)
        return await page.evaluate('viewer.renderer.info.render.calls')
    finally:
        await page.evaluate("name => { viewer.scene.getObjectByName(name).visible=true; }", name)


async def check_workshop(page, output):
    await page.evaluate("viewer.pause();viewer.reset({view:'overall'});viewer.step(0)")
    state = await page.evaluate('''async () => {
      const v=viewer,T=v.THREE,workshop=v.scene.getObjectByName('hangar-workshop');
      if(!workshop)return null;
      const {createWorkshop}=await import('/src/workshop.js');
      const reference=new T.Scene();
      createWorkshop(reference);
      const ranges={},matrices={},geometries=new Set(),materials=new Set(),textures=new Set();
      const matrix=new T.Matrix4(),bounds=new T.Box3(),parts=[];
      // Measure untouched placements, not the zero-scale display cutaways.
      reference.updateMatrixWorld(true);
      reference.traverse(mesh=>{if(mesh.isMesh){
        parts.push(mesh);geometries.add(mesh.geometry);materials.add(mesh.material);
        for(const value of Object.values(mesh.material))if(value?.isTexture)textures.add(value);
      }});
      try{
        for(const mesh of parts){
          if(!mesh.isInstancedMesh)continue;
          const sizes=[];
          for(let i=0;i<mesh.count;i++){
            mesh.getMatrixAt(i,matrix);
            matrix.premultiply(mesh.matrixWorld);
            bounds.copy(mesh.geometry.boundingBox).applyMatrix4(matrix);
            sizes.push({min:bounds.min.toArray(),max:bounds.max.toArray()});
          }
          ranges[mesh.name]=sizes;
        }
        workshop.traverse(mesh=>{if(mesh.isInstancedMesh)
          matrices[mesh.name]=Array.from(mesh.instanceMatrix.array);
        });
        const floor=v.scene.getObjectByName('world-floor');
        return {ranges,matrices,serviceArea:!!workshop.getObjectByName('workshop-service-area'),
          batched:parts.every(mesh=>mesh.isInstancedMesh),
          noExtraShadows:parts.every(mesh=>!mesh.castShadow),floorMissing:!floor,
          floorY:floor?.getWorldPosition(new T.Vector3()).y,
          subjectTop:bounds.setFromObject(v.root,true).max.y,
          canvas:[v.renderer.domElement.width,v.renderer.domElement.height]};
      }finally{
        for(const mesh of parts)if(mesh.isInstancedMesh)mesh.dispose();
        for(const geometry of geometries)geometry.dispose();
        for(const material of materials)material.dispose();
        for(const texture of textures)texture.dispose();
      }
    }''')
    assert state is not None, 'missing world-anchored workshop layer'
    assert state['serviceArea'], 'missing heavy service area with open-sided frames'
    assert state['batched'] and state['noExtraShadows'] and not state['floorMissing']
    ranges = state['ranges']
    markings = ranges['workshop-markings']
    stations = ranges['workshop-equipment']
    structure = ranges.get('workshop-framework', [])
    decks = ranges.get('workshop-service-floor', [])
    rails = ranges.get('workshop-overhead', [])
    assert markings and stations and structure and decks and rails, list(ranges)
    floor_y = state['floorY']
    assert all(floor_y <= box['min'][1] <= box['max'][1] < floor_y + .01 for box in markings), markings
    assert all(floor_y <= box['min'][1] <= box['max'][1] < floor_y + .07 for box in decks), decks
    station_clearance = min(max(box['min'][0], -box['max'][0]) for box in stations)
    assert station_clearance >= 5.5 and all(box['max'][1] <= 2 for box in stations), stations
    assert 5.2 <= max(box['max'][1] for box in structure) <= 8.2, 'missing mid-height workshop framing'
    span = [box for box in structure if box['min'][0] < -3.15 and box['max'][0] > 3.15]
    assert span, 'expected an open overhead span across the service lane'
    headroom = min(box['min'][1] - floor_y for box in structure + rails
                   if box['min'][0] < 5.5 and box['max'][0] > -5.5)
    assert headroom >= max(5.2, state['subjectTop'] - floor_y + .65), (headroom, state['subjectTop'])

    robot = output / 'robot.png'
    await capture_canvas(page, robot)
    calls = await page.evaluate('viewer.renderer.info.render.calls')
    base = state['matrices']
    for offset, name in (((23,.375,5.977), 'low-orbit'),
                         ((23,.375,-13), 'frame-occlusion'),
                         ((-23,.65,0), 'side-orbit')):
        hidden = await check_occlusion(page, offset)
        if name == 'low-orbit':
            assert hidden['workshop-equipment'], hidden
        if name == 'frame-occlusion':
            assert hidden['workshop-framework'], hidden
        await capture_canvas(page, output / f'{name}.png')
        await page.evaluate("viewer.viewPreset('overall',true);viewer.step(0)")
        restored = await page.evaluate('''base => Object.entries(base).every(([name,matrices])=>{
          const mesh=viewer.scene.getObjectByName(name);
          return mesh.instanceMatrix.array.every((value,index)=>value===matrices[index]);
        })''', base)
        assert restored, f'workshop instances did not restore after {name}'

    without_service = output / 'robot-without-service-area.png'
    without_workshop = output / 'robot-without-workshop.png'
    calls_without_sign = await capture_without(page, 'workshop-wayfinding', output / 'robot-without-wayfinding.png')
    calls_without_service = await capture_without(page, 'workshop-service-area', without_service)
    calls_without_workshop = await capture_without(page, 'hangar-workshop', without_workshop)
    rect = [0, 0, *state['canvas']]
    service_difference = changed_fraction_in_rect(robot, without_service, rect, threshold=8)
    previous_difference = changed_fraction_in_rect(without_service, without_workshop, rect, threshold=8)
    added_calls = calls_without_sign - calls_without_service
    assert 0 < added_calls <= 3, added_calls
    assert 0 < calls - calls_without_sign <= 1, (calls, calls_without_sign)
    assert 0 < calls_without_service - calls_without_workshop <= 2
    assert service_difference > .015, service_difference
    assert .002 < previous_difference < .15, previous_difference
    print(f'PASS heavy service area changes {service_difference:.1%} of default canvas, '
          f'{added_calls} structural draws + {calls - calls_without_sign} wayfinding draw, '
          f'{headroom:.2f}m original overhead clearance', flush=True)

    await page.evaluate("viewer.reset({transform:1});viewer.step(0)")
    truck_top = await page.evaluate('new viewer.THREE.Box3().setFromObject(viewer.root,true).max.y')
    assert headroom >= truck_top - floor_y + .65, (headroom, truck_top)
    await capture_canvas(page, output / 'tractor.png')
    await page.evaluate('''() => {
      const v=viewer;
      if(!v.freight.toggle())throw new Error('failed to attach freight');
      for(let i=0;i<45;i++)v.freight.update(1/30);
      v.viewPreset('overall',true);v.step(0);
    }''')
    freight_top = await page.evaluate('new viewer.THREE.Box3().setFromObject(viewer.freight.group,true).max.y')
    assert headroom >= freight_top - floor_y + .65, (headroom, freight_top)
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
      const before=[],textures=new Map();
      workshop.traverse(mesh=>{
        if(!mesh.isInstancedMesh)return;
        before.push({mesh,count:mesh.count,geometry:mesh.geometry,material:mesh.material,
          matrices:mesh.instanceMatrix.array.slice(),world:mesh.matrixWorld.toArray(),
          maps:Object.entries(mesh.material).filter(([,value])=>value?.isTexture)});
        for(const texture of Object.values(mesh.material))if(texture?.isTexture)
          textures.set(texture,{version:texture.version,sourceVersion:texture.source.version,
            width:texture.image.width,height:texture.image.height});
      });
      const gpuTextures=v.renderer.info.memory.textures;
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
        instanceStatesStable,gpuTextures:[gpuTextures,v.renderer.info.memory.textures],
        texturesStable:[...textures].every(([texture,base])=>texture.version===base.version&&
          texture.source.version===base.sourceVersion&&texture.image.width===base.width&&texture.image.height===base.height),
        resourcesStable:before.every(item=>item.mesh.count===item.count&&item.mesh.geometry===item.geometry&&
          item.mesh.material===item.material&&item.maps.every(([key,texture])=>item.mesh.material[key]===texture)&&
          item.mesh.matrixWorld.elements.every((value,j)=>value===item.world[j]))&&
          before.length===(()=>{let count=0;workshop.traverse(mesh=>{if(mesh.isInstancedMesh)count++;});return count;})()};
    }''')
    assert travel['travel'] > 60 and travel['floorTravel'] >= 60 and travel['attached'], travel
    assert travel['shadowRefreshCompleted'] and travel['resourcesStable'] and travel['instanceStatesStable'], travel
    assert travel['texturesStable'] and travel['gpuTextures'][0] == travel['gpuTextures'][1], travel
    await capture_canvas(page, output / 'convoy-away.png')
    print(f"PASS desktop and mobile convoy framing, world anchors and fixed resources after {travel['travel']:.1f}m")


async def check_render_reuse(page):
    await page.set_viewport_size({'width':1440,'height':900})
    await page.evaluate('viewer.pause();viewer.reset({transform:1});viewer.step(0)')
    # Reset changes the road controls and can resize the stage; exclude that redraw.
    await page.wait_for_function('''() => {
      const stage=document.querySelector('#stage'),v=viewer;
      return Math.abs(v.camera.aspect-stage.clientWidth/stage.clientHeight)<.002&&
        v.renderer.domElement.width===stage.clientWidth&&v.renderer.domElement.height===stage.clientHeight;
    }''')
    await page.evaluate('''() => {
      const v=viewer;
      window.__workshopRender=v.renderer.render;
      window.__workshopRenders=0;
      v.renderer.render=function(...args){
        window.__workshopRenders++;
        return window.__workshopRender.apply(this,args);
      };
      v.resume();
    }''')
    try:
        await page.wait_for_timeout(600)
        count = await page.evaluate('__workshopRenders')
        await page.wait_for_timeout(300)
        assert await page.evaluate('__workshopRenders') == count, 'workshop keeps an idle renderer awake'
        reuse = await page.evaluate('''() => {
          const v=viewer;v.pause();v.step(0);
          const before=v.renderStats.shadowUpdates;
          v.viewPreset('front',true);v.step(0);
          return v.renderStats.shadowUpdates===before;
        }''')
        assert reuse, 'camera-only workshop cutaway invalidates static shadows'
        print('PASS workshop preserves idle render sleep and camera-only static shadow reuse', flush=True)
    finally:
        await page.evaluate('''() => {
          viewer.pause();viewer.renderer.render=window.__workshopRender;
          delete window.__workshopRender;delete window.__workshopRenders;
        }''')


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
                await check_surfaces(page)
                await check_workshop(page, output.path)
                await check_render_reuse(page)
                assert not report.errors and not report.resources, (report.errors, report.resources)
            finally:
                await browser.close()


if __name__ == '__main__':
    asyncio.run(run())
