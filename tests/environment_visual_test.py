"""Rendered regressions for world-space hangar parallax and floor scale."""
import asyncio
import base64
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw
from playwright.async_api import async_playwright

from motion_contract import URL, Report, capture_url, launch_options, ready
from qa_output import TestOutput

OUT = None


async def capture_canvas(page, path):
    data = await page.evaluate('''() => {
      viewer.step(0,{});
      if(!viewer.renderer.getContextAttributes().preserveDrawingBuffer)
        throw new Error('visual capture requires the production capture=1 buffer');
      viewer.renderer.getContext().finish();
      return document.querySelector('canvas').toDataURL('image/png');
    }''')
    path.write_bytes(base64.b64decode(data.split(',', 1)[1]))


def load_image_pair(before_path, after_path):
    before = Image.open(before_path).convert('RGB')
    after = Image.open(after_path).convert('RGB')
    if before.size != after.size:
        raise AssertionError(f'canvas capture sizes changed: {before.size} -> {after.size}')
    return before, after


def background_change(before_path, after_path, excluded_rects=()):
    before, after = load_image_pair(before_path, after_path)
    width, height = before.size
    difference = ImageChops.difference(before, after).convert('L')
    mask = Image.new('1', before.size)
    pixels = mask.load()
    for x in range(width):
        if .38 * width <= x <= .62 * width:
            continue
        for y in range(int(height * .08), int(height * .54)):
            pixels[x, y] = 1
    draw = ImageDraw.Draw(mask)
    for left, top, right, bottom in excluded_rects:
        draw.rectangle((left*width-2, top*height-2, right*width+2, bottom*height+2), fill=0)
    changed = sum(1 for value, keep in zip(difference.getdata(), mask.getdata())
                  if keep and value > 20)
    included = sum(mask.getdata())
    return changed / included


def long_floor_seams(path):
    image = Image.open(path).convert('L')
    width, height = image.size
    rows = image.load()
    columns = [x for x in range(width) if x < width * .38 or x > width * .62]
    row_means = [sum(rows[x, y] for x in columns) / len(columns)
                 for y in range(height)]
    seams = []
    for y in range(max(3, int(height * .40)), int(height * .96) - 3):
        adjacent = (row_means[y - 3] + row_means[y - 2] + row_means[y - 1] +
                    row_means[y + 1] + row_means[y + 2] + row_means[y + 3]) / 6
        if adjacent - row_means[y] >= 8:
            seams.append((y, adjacent - row_means[y]))
    return seams


def changed_fraction_in_rect(before_path, after_path, rect, threshold=20):
    before, after = load_image_pair(before_path, after_path)
    width, height = before.size
    left, top, right, bottom = rect
    left = max(0, min(width - 1, left))
    top = max(0, min(height - 1, top))
    right = max(left + 1, min(width, right))
    bottom = max(top + 1, min(height, bottom))
    difference = ImageChops.difference(before.crop((left, top, right, bottom)),
                                      after.crop((left, top, right, bottom))).convert('L')
    return sum(value > threshold for value in difference.getdata()) / (difference.width * difference.height)


async def check_canvas_layout(page):
    await page.evaluate("viewer.pause();viewer.reset({action:'idle',view:'side'});viewer.step(0)")
    await page.wait_for_function('!document.querySelector("#inspection").hidden')
    size = await page.locator('canvas').bounding_box()
    await page.evaluate("viewer.step(.2,{forward:true})")
    await page.wait_for_function('document.querySelector("#inspection").hidden')
    moving = await page.locator('canvas').bounding_box()
    await page.evaluate("for(let i=0;i<90;i++)viewer.step(1/60,{})")
    await page.wait_for_function('!document.querySelector("#inspection").hidden')
    stopped = await page.locator('canvas').bounding_box()
    assert size == moving == stopped, f'inspection availability must not resize the canvas: {size} -> {moving} -> {stopped}'
    print('PASS inspection availability preserves the canvas layout', flush=True)


async def check_environment_parallax(page):
    await page.evaluate("viewer.pause();viewer.reset({action:'idle',view:'side'});viewer.step(0)")
    initial = await page.evaluate('''() => ({
      action:viewer.inspect().action,
      root:viewer.root.position.toArray(),
      camera:viewer.camera.position.toArray()
    })''')
    if initial['action'] != 'idle' or max(map(abs, initial['root'])) > .002:
        raise AssertionError(f'visual baseline must start from a stationary idle reset: {initial}')
    before = OUT / 'hangar-before.png'
    after = OUT / 'hangar-after-walk.png'
    landmark = [-30, 5.15, 10]
    project = '''(point) => {
      const v=viewer,p=new v.THREE.Vector3(...point);
      v.scene.updateMatrixWorld(true);v.camera.updateMatrixWorld(true);
      const projected=p.project(v.camera);
      return {screen:projected.toArray(),visible:projected.z>-1&&projected.z<1&&Math.abs(projected.x)<1&&Math.abs(projected.y)<1};
    }'''
    before_projection = await page.evaluate(project, landmark)
    if not before_projection['visible']:
        raise AssertionError(f'parallax landmark must be visible before travel: {before_projection}')
    await capture_canvas(page, before)
    await page.evaluate('''() => {
      viewer.setAction('walk');
      for(let i=0;i<120;i++)viewer.step(.05,{forward:true});
      viewer.pause();
    }''')
    moved = await page.evaluate('''() => ({
      root:viewer.root.position.toArray(),
      camera:viewer.camera.position.toArray(),
      action:viewer.inspect().action
    })''')
    await capture_canvas(page, after)
    after_projection = await page.evaluate(project, landmark)
    fraction = background_change(before, after)
    landmark_shift = math.dist(before_projection['screen'][:2], after_projection['screen'][:2])
    if moved['action'] != 'walk' or moved['root'][2] <= initial['root'][2] + 2.5:
        raise AssertionError(f'walk capture did not include real forward travel: {initial} -> {moved}')
    if fraction < .025 or landmark_shift < .02:
        raise AssertionError(
            'world-fixed landmarks should move consistently in the rendered background '
            f'during camera-follow travel; changed fraction={fraction:.4f}, '
            f'landmark shift={landmark_shift:.4f}, projection={before_projection}->{after_projection}, '
            f'root={initial["root"]}->{moved["root"]}, camera={initial["camera"]}->{moved["camera"]}')
    print(f'PASS rendered hangar parallax: changed fraction {fraction:.4f}, landmark shift {landmark_shift:.4f} NDC')


async def check_turn_and_reverse(page):
    await page.evaluate("viewer.reset({action:'idle',view:'side',follow:true});viewer.step(0)")
    straight = OUT / 'hangar-turn-straight.png'
    turned = OUT / 'hangar-turn-turned.png'
    reversed_path = OUT / 'hangar-turn-reverse.png'
    await capture_canvas(page, straight)
    await page.evaluate('''() => {
      viewer.setAction('walk');
      for(let i=0;i<60;i++)viewer.step(.05,{forward:true});
    }''')
    await page.evaluate('''() => {
      for(let i=0;i<30;i++)viewer.step(.05,{forward:true,right:true});
    }''')
    turn_state = await page.evaluate('''() => ({
      root:viewer.root.position.toArray(),yaw:viewer.root.rotation.y,
      camera:viewer.camera.position.toArray()
    })''')
    await capture_canvas(page, turned)
    await page.evaluate('''() => {
      for(let i=0;i<90;i++)viewer.step(.05,{back:true});
      viewer.pause();
    }''')
    reverse_state = await page.evaluate('''() => ({
      root:viewer.root.position.toArray(),yaw:viewer.root.rotation.y,
      camera:viewer.camera.position.toArray()
    })''')
    await capture_canvas(page, reversed_path)
    turn_change = background_change(straight, turned)
    reverse_change = background_change(turned, reversed_path)
    if turn_state['yaw'] > -.25 or turn_state['root'][0] > -.3:
        raise AssertionError(f'right turn should rotate and move the root in the turn direction: {turn_state}')
    if reverse_state['root'][0] <= turn_state['root'][0] + .2:
        raise AssertionError(f'reverse after a turn should travel opposite the facing direction: {turn_state}->{reverse_state}')
    if turn_change < .025 or reverse_change < .025:
        raise AssertionError(f'world landmarks must update through turning and reverse travel: turn={turn_change:.4f}, reverse={reverse_change:.4f}')
    print(f'PASS world-space environment through turn/reverse: {turn_change:.4f}, {reverse_change:.4f}')


async def check_follow_off(page):
    await page.evaluate("viewer.reset({action:'idle',view:'side',follow:false});viewer.step(0)")
    # A walking actor can enter the edge of the frame on a wide canvas.
    # Compare the fixed backdrop outside the actual subject at both endpoints.
    sample = '''() => {
      const v=viewer,T=v.THREE,b=new T.Box3().setFromObject(v.root,true),points=[];
      for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z])
        points.push(new T.Vector3(x,y,z).project(v.camera));
      const xs=points.map(p=>(1+p.x)/2),ys=points.map(p=>(1-p.y)/2);
      return {root:v.root.position.toArray(),camera:v.camera.position.toArray(),
        rect:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
    }'''
    before_state = await page.evaluate(sample)
    before = OUT / 'hangar-follow-off-before.png'
    after = OUT / 'hangar-follow-off-after.png'
    await capture_canvas(page, before)
    await page.evaluate('''() => {
      viewer.setAction('walk');
      for(let i=0;i<120;i++)viewer.step(.05,{forward:true});
      viewer.pause();
    }''')
    after_state = await page.evaluate(sample)
    await capture_canvas(page, after)
    changed = background_change(before, after, (before_state['rect'], after_state['rect']))
    camera_delta = math.dist(before_state['camera'], after_state['camera'])
    travel = math.dist(before_state['root'], after_state['root'])
    if travel < 2.5 or camera_delta > .002:
        raise AssertionError(f'follow-off must move only the actor, not the camera: {before_state}->{after_state}')
    if changed > .005:
        raise AssertionError(f'fixed-camera hangar backdrop should remain pixel-stable away from actor: changed fraction={changed:.4f}')
    print(f'PASS follow-off keeps distant environment stable: changed fraction {changed:.4f}')


async def check_long_range_coverage(page):
    await page.evaluate("viewer.reset({action:'idle',view:'side',follow:true});viewer.step(0)")
    initial = OUT / 'hangar-range-origin.png'
    far = OUT / 'hangar-range-160m.png'
    returned = OUT / 'hangar-range-return.png'
    await capture_canvas(page, initial)
    result = await page.evaluate('''() => {
      const v=viewer,structure=v.scene.getObjectByName('hangar-structure');
      const sceneObjects=[];v.scene.traverse(o=>sceneObjects.push(o));
      const pools=structure.children.map(o=>({object:o,count:o.count,geometry:o.geometry,material:o.material}));
      const samples=[];
      v.setAction('run');
      for(let chunk=0;chunk<72;chunk++){
        for(let frame=0;frame<20;frame++)v.motion.update(.05,{forward:true});
        v.step(0,{});
        if(chunk%12===11){
          samples.push({root:v.root.position.toArray(),camera:v.camera.position.toArray(),fogFar:v.scene.fog.far,
            bounds:pools.map(({object})=>({box:object.boundingBox?.min.toArray(),sphere:object.boundingSphere?.radius}))});
        }
      }
      v.pause();
      const objectsAfter=[];v.scene.traverse(o=>objectsAfter.push(o));
      return {travel:v.root.position.length(),samples,
        sameObjects:sceneObjects.length===objectsAfter.length&&sceneObjects.every((o,i)=>o===objectsAfter[i]),
        stablePools:pools.length===5&&pools.every(({object,count,geometry,material},i)=>
          structure.children[i]===object&&object.count===count&&object.geometry===geometry&&object.material===material),
        counts:pools.map(({object})=>object.count),
        boundsFinite:samples.flatMap(sample=>sample.bounds).every(b=>b.box?.every(Number.isFinite)&&Number.isFinite(b.sphere))};
    }''')
    await capture_canvas(page, far)
    await page.evaluate("viewer.reset({action:'idle',view:'side',follow:true});for(let i=0;i<4;i++)viewer.step(0,{})")
    await capture_canvas(page, returned)
    away_change = background_change(initial, far)
    return_change = background_change(initial, returned)
    if result['travel'] < 150:
        raise AssertionError(f'continuous forward coverage must exceed the old 150m floor extent: {result}')
    if not result['sameObjects'] or not result['stablePools'] or not result['boundsFinite']:
        raise AssertionError(f'long-range pool reuse must preserve scene identity and valid bounds: {result}')
    if away_change < .025 or return_change > .01:
        raise AssertionError(f'far travel should show real parallax and return to the same world view: far={away_change:.4f}, return={return_change:.4f}')
    print(f'PASS 150m+ coverage and return continuity: travel {result["travel"]:.1f}m, far {away_change:.4f}, return {return_change:.4f}')


async def check_floor_scale(page):
    # Inspect bare concrete at walking-camera scale. The horizontal edges of
    # equipment and roller doors in a side view are not floor seams.
    await page.evaluate("""() => {
      const v=viewer;v.reset({view:'side',follow:false});
      v.controls.target.set(40,0,80);v.camera.position.set(40,9,80.1);
      v.controls.update();v.step(0);
    }""")
    path = OUT / 'hangar-floor.png'
    await capture_canvas(page, path)
    seams = long_floor_seams(path)
    if len(seams) > 1:
        raise AssertionError(
            'the concrete floor should not render as a repeating screen-wide square grid; '
            f'found {len(seams)} long dark floor seams: {seams[:8]}')
    print(f'PASS concrete floor has no repeated full-width tile borders: {seams}')


async def check_cell_boundary(page):
    await page.evaluate('''() => {
      const v=viewer;
      v.reset({action:'idle',view:'side',follow:false});
      v.controls.enableDamping=false;
      const delta=19.99-v.camera.position.x;
      v.camera.position.x+=delta;v.controls.target.x+=delta;
      v.controls.update();v.step(0,{});
    }''')
    before = OUT / 'hangar-cell-before.png'
    after = OUT / 'hangar-cell-after.png'
    await capture_canvas(page, before)
    result = await page.evaluate('''() => {
      const v=viewer,floor=v.scene.getObjectByName('world-floor');
      const phase=()=>{
        const local=floor.worldToLocal(new v.THREE.Vector3(7,0,9));
        const uv=new v.THREE.Vector2(local.x/360+.5,local.y/360+.5);
        floor.material.map.transformUv(uv);
        return uv.toArray();
      };
      v.scene.updateMatrixWorld(true);
      const phaseBefore=phase(),referenceCamera=v.camera.clone();
      v.camera.position.x+=.02;v.controls.target.x+=.02;v.controls.update();v.step(0,{});
      v.scene.updateMatrixWorld(true);
      const phaseAfter=phase();
      const oldAspect=v.camera.aspect;
      v.camera.aspect=6;v.camera.updateProjectionMatrix();v.step(0,{});
      const slope=Math.tan(v.camera.fov*Math.PI/360);
      const furthestUnfogged=v.scene.fog.far*Math.sqrt(1+slope*slope*(1+v.camera.aspect*v.camera.aspect));
      v.camera.aspect=oldAspect;v.camera.updateProjectionMatrix();v.step(0,{});
      v.controls.enableDamping=true;
      // The cells have moved but the reference lens has not. A 2 cm camera
      // move itself causes measurable parallax in foreground workshop rails.
      v.renderer.render(v.scene,referenceCamera);
      const pixels=v.renderer.domElement.toDataURL().split(',')[1];
      return {phaseBefore,phaseAfter,furthestUnfogged,pixels};
    }''')
    after.write_bytes(base64.b64decode(result.pop('pixels')))
    changed = background_change(before, after)
    if changed > .01 or math.dist(result['phaseBefore'], result['phaseAfter']) > 1e-6:
        raise AssertionError(f'cell reassignment must not move ground sampling or visible structures: changed={changed:.4f}, {result}')
    if result['furthestUnfogged'] > 100.01:
        raise AssertionError(f'wide-frustum corners must fully fog before reusable cells: {result}')
    print(f'PASS cell-edge image/ground phase continuity and wide-frustum coverage: changed {changed:.4f}')


async def check_pillar_clearance(page):
    await page.set_viewport_size({'width': 1440, 'height': 900})
    await page.wait_for_function('viewer.camera.aspect > 1.5', timeout=10000)
    await page.evaluate('''() => {
      const v=viewer;
      window.__pillarRestore={damping:v.controls.enableDamping,index:-1,elements:null};
    }''')
    try:
        state = await page.evaluate('''() => {
          const v=viewer,T=v.THREE,target=new T.Vector3(0,1.985,-.157);
          v.pause();v.reset({action:'idle',view:'overall',follow:false});
          v.controls.enableDamping=false;v.controls.target.copy(target);
          v.camera.position.set(11,5,11);v.camera.lookAt(target);
          v.controls.update();v.step(0,{});v.scene.updateMatrixWorld(true);
          const columns=v.scene.getObjectByName('hangar-columns'),matrix=new T.Matrix4();
          const position=new T.Vector3(),rotation=new T.Quaternion(),scale=new T.Vector3();
          let index=-1,original=null;
          for(let slot=0;slot<columns.count;slot++){
            columns.getMatrixAt(slot,matrix);matrix.decompose(position,rotation,scale);
            if(position.distanceTo(new T.Vector3(10,5.15,10))<.01){index=slot;original=matrix.clone();break;}
          }
          if(index<0)throw new Error('expected world-anchored foreground column at (10,5.15,10)');
          window.__pillarRestore.index=index;
          window.__pillarRestore.elements=original.toArray();
          const bounds=new T.Box3().setFromObject(v.rig.group,true),points=[];
          for(let bits=0;bits<8;bits++)points.push(new T.Vector3(
            bits&1?bounds.max.x:bounds.min.x,
            bits&2?bounds.max.y:bounds.min.y,
            bits&4?bounds.max.z:bounds.min.z
          ).project(v.camera));
          const width=v.renderer.domElement.width,height=v.renderer.domElement.height;
          const minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x));
          const minY=Math.min(...points.map(p=>p.y)),maxY=Math.max(...points.map(p=>p.y));
          return {index,original:original.toArray(),rect:[
            Math.floor((minX*.5+.5)*width),Math.floor((1-(maxY*.5+.5))*height),
            Math.ceil((maxX*.5+.5)*width),Math.ceil((1-(minY*.5+.5))*height)
          ],camera:v.camera.position.toArray(),target:target.toArray()};
        }''')
        before = OUT / 'hangar-pillar-view.png'
        without = OUT / 'hangar-pillar-removed.png'
        await capture_canvas(page, before)
        await page.evaluate('''index => {
          const v=viewer,T=v.THREE,columns=v.scene.getObjectByName('hangar-columns');
          const matrix=new T.Matrix4().makeScale(0,0,0);matrix.setPosition(10,5.15,10);
          columns.setMatrixAt(index,matrix);columns.instanceMatrix.needsUpdate=true;
          columns.computeBoundingBox();columns.computeBoundingSphere();
          v.renderer.render(v.scene,v.camera);
        }''', state['index'])
        await capture_canvas(page, without)
        changed = changed_fraction_in_rect(before, without, state['rect'])
        if changed > .01:
            raise AssertionError(
                'the foreground column should not change more than 1% of the projected subject region; '
                f'removing it changed {changed:.4f} of that region: {state}')
        print(f'PASS near-column cutaway preserves subject visibility: changed {changed:.4f}')
    finally:
        await page.evaluate('''() => {
          const v=viewer,saved=window.__pillarRestore;
          if(!saved)return;
          if(saved.index>=0&&saved.elements){
            const columns=v.scene.getObjectByName('hangar-columns');
            columns.setMatrixAt(saved.index,new v.THREE.Matrix4().fromArray(saved.elements));
            columns.instanceMatrix.needsUpdate=true;
            columns.computeBoundingBox();columns.computeBoundingSphere();
          }
          v.controls.enableDamping=saved.damping;delete window.__pillarRestore;v.step(0,{});
        }''')


async def check_subject_fog(page):
    tall = None
    for width, height, name in ((360, 1800, 'tall'), (320, 1000, 'narrow'),
                                (390, 844, 'mobile'), (1440, 900, 'desktop'),
                                (900, 390, 'landscape')):
        await page.set_viewport_size({'width': width, 'height': height})
        await page.wait_for_function('''() => {
          const stage=document.querySelector('#stage');
          return Math.abs(viewer.camera.aspect-stage.clientWidth/stage.clientHeight)<.002;
        }''', timeout=10000)
        state = await page.evaluate('''() => {
          const v=viewer,T=v.THREE;
          v.pause();v.reset({action:'idle',view:'overall',follow:false});v.seekTransform(1);
          if(!v.freight.toggle())throw new Error('could not attach freight for convoy visibility case');
          for(let i=0;i<60;i++)v.freight.update(.05);
          v.viewPreset('overall',true);v.step(0,{});v.scene.updateMatrixWorld(true);v.camera.updateMatrixWorld(true);
          const subjects=new Set([v.root,v.freight.group]);
          const withinSubject=object=>{
            for(let node=object;node;node=node.parent)if(subjects.has(node))return true;
            return object.name==='actor-contact-shadow'||object.name==='freight-contact-shadow';
          };
          const meshes=[];
          v.scene.traverse(object=>{
            if(!object.isMesh||!withinSubject(object))return;
            const materials=Array.isArray(object.material)?object.material:[object.material];
            for(const material of materials)meshes.push(material.fog===false);
          });
          const bounds=new T.Box3().setFromObject(v.root,true).union(v.freight.bounds()),points=[];
          for(let bits=0;bits<8;bits++){
            const point=new T.Vector3(bits&1?bounds.max.x:bounds.min.x,bits&2?bounds.max.y:bounds.min.y,bits&4?bounds.max.z:bounds.min.z);
            const view=point.clone().applyMatrix4(v.camera.matrixWorldInverse);points.push({clip:point.project(v.camera),depth:-view.z});
          }
          const width=v.renderer.domElement.width,height=v.renderer.domElement.height;
          const minX=Math.min(...points.map(p=>p.clip.x)),maxX=Math.max(...points.map(p=>p.clip.x));
          const minY=Math.min(...points.map(p=>p.clip.y)),maxY=Math.max(...points.map(p=>p.clip.y));
          const depths=points.map(p=>p.depth),far=v.scene.fog.far,near=v.scene.fog.near;
          const minZ=Math.min(...points.map(p=>p.clip.z)),maxZ=Math.max(...points.map(p=>p.clip.z));
          const rect=[Math.floor((minX*.5+.5)*width),Math.floor((1-(maxY*.5+.5))*height),
            Math.ceil((maxX*.5+.5)*width),Math.ceil((1-(minY*.5+.5))*height)];
          const floor=v.scene.getObjectByName('world-floor'),columns=v.scene.getObjectByName('hangar-columns');
          const environmentFogEnabled=floor.material.fog!==false&&columns.material.fog!==false;
          return {aspect:v.camera.aspect,near,far,depth:[Math.min(...depths),Math.max(...depths)],rect,
            subjectMaterialsFogOff:meshes.length>0&&meshes.every(Boolean),environmentFogEnabled,
            intersectsFog:Math.max(...depths)>near&&Math.min(...depths)<far,
            clipBounds:[minX,maxX,minY,maxY,minZ,maxZ]};
        }''')
        if name == 'tall':
            tall = state
        await capture_canvas(page, OUT / f'hangar-fog-{name}.png')
        if not state['subjectMaterialsFogOff'] or not state['environmentFogEnabled']:
            raise AssertionError(f'subject must be exempt while the environment remains fogged at {name}: {state}')
        if name=='tall' and not state['intersectsFog']:
            raise AssertionError(f'{name} setup failed to place the subject within the tested fog range: {state}')
        if min(state['clipBounds']) < -1.02 or max(state['clipBounds']) > 1.02:
            raise AssertionError(f'{name} convoy framing should keep the full subject in view: {state}')
    before_black = OUT / 'hangar-subject-fog-black.png'
    before_white = OUT / 'hangar-subject-fog-white.png'
    # Keep the convoy and its contact shadows visible; environment fog must not alter them.
    await page.set_viewport_size({'width': 360, 'height': 1800})
    await page.wait_for_function('''() => {
      const stage=document.querySelector('#stage');
      return Math.abs(viewer.camera.aspect-stage.clientWidth/stage.clientHeight)<.002;
    }''', timeout=10000)
    await page.evaluate('''() => {
      const v=viewer;
      window.__fogRestore={background:v.scene.background,color:v.scene.fog.color.clone(),
        damping:v.controls.enableDamping,meshes:[]};
    }''')
    try:
        await page.evaluate('''() => {
          const v=viewer,T=v.THREE;v.pause();v.reset({action:'idle',view:'overall',follow:false});v.seekTransform(1);
          if(!v.freight.toggle())throw new Error('could not attach freight for tall fog comparison');
          for(let i=0;i<60;i++)v.freight.update(.05);
          v.viewPreset('overall',true);v.step(0,{});v.scene.updateMatrixWorld(true);
          const subjects=new Set([v.root,v.freight.group]);
          const withinSubject=object=>{
            for(let node=object;node;node=node.parent)if(subjects.has(node))return true;
            return object.name==='actor-contact-shadow'||object.name==='freight-contact-shadow';
          };
          v.scene.traverse(object=>{
            if(!object.isMesh)return;
            window.__fogRestore.meshes.push([object,object.visible]);
            if(!withinSubject(object))object.visible=false;
          });
          v.scene.background=v.scene.background.clone();
          v.scene.fog.color.set('#000000');
        }''')
        await capture_canvas(page, before_black)
        await page.evaluate("viewer.scene.fog.color.set('#ffffff')")
        await capture_canvas(page, before_white)
        pixel_change = changed_fraction_in_rect(before_black,before_white,tall['rect'],threshold=8)
    finally:
        await page.evaluate('''() => {
          const v=viewer,saved=window.__fogRestore;
          if(!saved)return;
          v.scene.fog.color.copy(saved.color);v.scene.background=saved.background;
          for(const [object,visible] of saved.meshes)object.visible=visible;
          v.controls.enableDamping=saved.damping;delete window.__fogRestore;v.step(0,{});
        }''')
    if pixel_change > .002:
        raise AssertionError(f'changing scene fog colour must not alter the actor/convoy pixels: {pixel_change:.4f}')
    print(f'PASS subject remains unfogged across tall/mobile/desktop views: pixel delta {pixel_change:.4f}')


async def check_roof_clearance(page):
    await page.set_viewport_size({'width': 1440, 'height': 900})
    await page.wait_for_function('''() => {
      const stage=document.querySelector('#stage');
      return Math.abs(viewer.camera.aspect-stage.clientWidth/stage.clientHeight)<.002;
    }''', timeout=10000)
    await page.evaluate('''() => {
      const v=viewer;
      v.reset({action:'idle',view:'side',follow:false});
      v.controls.enableDamping=false;
      v.controls.dispatchEvent({type:'start'});
      v.controls.update();
      v.camera.position.copy(v.controls.target).add(new v.THREE.Vector3(0,19.2,14.4));
      v.controls.update();v.controls.dispatchEvent({type:'end'});v.step(0,{});
    }''')
    await capture_canvas(page, OUT / 'hangar-overhead.png')
    result = await page.evaluate('''() => {
      const v=viewer,T=v.THREE,roof=v.scene.getObjectByName('hangar-roof-panels');
      v.scene.updateMatrixWorld(true);
      const direction=v.controls.target.clone().sub(v.camera.position),distance=direction.length();
      const outside=new T.Raycaster(v.camera.position,direction.normalize(),0,distance);
      const inside=new T.Raycaster(new T.Vector3(0,5,0),new T.Vector3(0,1,0),0,10);
      v.controls.enableDamping=true;
      return {cameraY:v.camera.position.y,exteriorHits:outside.intersectObject(roof).length,
        interiorHits:inside.intersectObject(roof).length};
    }''')
    if result['cameraY'] <= 10.5 or result['exteriorHits'] or not result['interiorHits']:
        raise AssertionError(f'ceiling must remain visible indoors without hiding the actor during supported overhead orbits: {result}')
    print('PASS interior ceiling and unobstructed overhead camera orbit')


async def check_mobile_low_view(page):
    await page.set_viewport_size({'width': 390, 'height': 844})
    await page.wait_for_function('viewer.camera.aspect < 1.2', timeout=10000)
    await page.evaluate("viewer.reset({action:'idle',view:'front',follow:true});viewer.step(0)")
    mobile = OUT / 'hangar-mobile.png'
    await capture_canvas(page, mobile)
    await page.evaluate('''() => {
      const v=viewer;
      v.controls.enableDamping=false;
      v.controls.target.set(0,2,0);
      v.camera.position.set(0,2.85,9);
      v.camera.lookAt(v.controls.target);
      v.controls.update();
      v.step(0,{});
      v.controls.enableDamping=true;
    }''')
    low = OUT / 'hangar-mobile-low-view.png'
    await capture_canvas(page, low)
    state = await page.evaluate('''() => ({
      aspect:viewer.camera.aspect,fogFar:viewer.scene.fog.far,
      floor:viewer.scene.getObjectByName('world-floor')?.visible,
      structure:viewer.scene.getObjectByName('hangar-structure')?.children.length,
      camera:viewer.camera.position.toArray(),target:viewer.controls.target.toArray()
    })''')
    if state['aspect'] >= 1.2 or not state['floor'] or state['structure'] != 5:
        raise AssertionError(f'mobile view should retain the world floor and hangar coverage: {state}')
    if state['fogFar'] <= 40 or not all(math.isfinite(x) for x in state['camera'] + state['target']):
        raise AssertionError(f'mobile low-angle fog and camera should remain valid: {state}')
    print(f'PASS portrait mobile and low-angle hangar view: aspect {state["aspect"]:.3f}, fog {state["fogFar"]:.1f}')


async def _run():
    async with async_playwright() as playwright:
        options = launch_options()
        options['headless'] = True
        options['args'].extend(['--use-gl=angle', '--use-angle=swiftshader',
                                '--enable-unsafe-swiftshader'])
        browser = await playwright.chromium.launch(**options)
        try:
            context = await browser.new_context(viewport={'width': 1440, 'height': 900},
                                                device_scale_factor=1)
            try:
                page = await context.new_page()
                report = Report()
                report.observe(page, 'environment-visual')
                await ready(page, capture_url(URL))
                failures = []
                for check in (check_canvas_layout, check_environment_parallax, check_turn_and_reverse,
                              check_follow_off, check_long_range_coverage,
                              check_floor_scale, check_cell_boundary,
                              check_pillar_clearance, check_subject_fog,
                              check_roof_clearance):
                    try:
                        await check(page)
                    except Exception as error:
                        failures.append(f'{check.__name__}: {type(error).__name__}: {error}')
                mobile = await browser.new_context(viewport={'width': 390, 'height': 844},
                                                   device_scale_factor=1, has_touch=True, is_mobile=True)
                try:
                    mobile_page = await mobile.new_page()
                    report.observe(mobile_page, 'environment-mobile')
                    await ready(mobile_page, capture_url(URL))
                    await check_mobile_low_view(mobile_page)
                except Exception as error:
                    failures.append(f'check_mobile_low_view: {type(error).__name__}: {error}')
                finally:
                    await mobile.close()
                if report.errors:
                    failures.append(f'browser errors: {report.errors}')
                if report.resources:
                    failures.append(f'resource failures: {report.resources}')
                if failures:
                    raise AssertionError('\n'.join(failures))
            finally:
                await context.close()
        finally:
            await browser.close()


async def main():
    global OUT
    with TestOutput('ENV_VISUAL_OUT', 'environment-visual') as output:
        OUT = output.path
        await _run()


if __name__ == '__main__':
    asyncio.run(main())
