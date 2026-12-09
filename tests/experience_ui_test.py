"""Optional experience checks through production RAF and real keyboard/touch input."""
import asyncio
from contextlib import asynccontextmanager

from playwright.async_api import async_playwright
from motion_contract import URL, Report, capture_url, launch_options, ready
from environment_visual_test import capture_canvas
from qa_output import TestOutput


@asynccontextmanager
async def controlled_frames(page):
    await page.evaluate('''async () => {
      const v=viewer,raf=window.requestAnimationFrame,cancel=window.cancelAnimationFrame,render=v.renderer.render;
      v.pause();v.renderer.render=()=>{};
      await new Promise(resolve=>{let n=0;const settle=()=>++n===6?resolve():raf(settle);raf(settle);});
      const queue=new Map();let serial=0,now=performance.now();
      window.requestAnimationFrame=fn=>{queue.set(++serial,fn);return serial;};
      window.cancelAnimationFrame=id=>queue.delete(id);
      window.__experienceClock={
        tick(count,milliseconds=50){for(let i=0;i<count;i++){now+=milliseconds;const callbacks=[...queue.values()];queue.clear();callbacks.forEach(fn=>fn(now));}},
        rendering(enabled){v.renderer.render=enabled?render:()=>{};},
        get pending(){return queue.size;},
        restore(){v.pause();window.requestAnimationFrame=raf;window.cancelAnimationFrame=cancel;
          const callbacks=[...queue.values()];queue.clear();callbacks.forEach(fn=>fn(now));v.renderer.render=render;}
      };
      v.resume();
    }''')
    try:
        yield
    finally:
        await page.keyboard.up('w')
        await page.keyboard.up('s')
        await page.keyboard.up('Space')
        await page.evaluate('''() => {
          window.dispatchEvent(new Event('blur'));
          window.__experienceClock.restore();delete window.__experienceClock;
          window.dispatchEvent(new Event('focus'));
        }''')


async def tick(page, count=1):
    await page.evaluate('(n)=>window.__experienceClock.tick(n)', count)


async def activate(page, selector, mobile=False):
    target = page.locator(selector)
    if not mobile:
        await target.focus()
        await page.keyboard.press('Enter')
        return
    await target.evaluate('(el)=>el.scrollIntoView({block:"nearest"})')
    box = await target.bounding_box()
    assert box, f'missing touch target: {selector}'
    client = await page.context.new_cdp_session(page)
    try:
        await client.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [
            {'x': box['x'] + box['width']/2, 'y': box['y'] + box['height']/2, 'id': 1}]})
    finally:
        await client.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        await client.detach()


async def focus_stage(page):
    await page.evaluate('''() => {window.scrollTo(0,0);document.body.scrollTo(0,0);}''')
    box = await page.locator('canvas').bounding_box()
    await page.mouse.click(box['x'] + 20, box['y'] + 20)


async def hold(page, selector, frames, mobile=False):
    target = page.locator(selector)
    if not mobile:
        key = {'[data-move="forward"]': 'w', '[data-move="back"]': 's', '[data-move="brake"]': 'Space'}[selector]
        await focus_stage(page)
        await page.keyboard.down(key)
        try:
            await tick(page, frames)
        finally:
            await page.keyboard.up(key)
        return
    await target.evaluate('(el)=>el.scrollIntoView({block:"nearest"})')
    box = await target.bounding_box()
    assert box, selector
    client = await page.context.new_cdp_session(page)
    try:
        await client.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [
            {'x': box['x'] + box['width']/2, 'y': box['y'] + box['height']/2, 'id': 2}]})
        await tick(page, frames)
    finally:
        await client.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        await client.detach()


async def phase(page):
    return await page.evaluate('viewer.experience.inspect().phase')


async def check_layout(page):
    result = await page.evaluate('''() => {
      const stage=document.querySelector('#stage').getBoundingClientRect(),card=document.querySelector('#experience').getBoundingClientRect(),deck=document.querySelector('.console-deck').getBoundingClientRect();
      const disjoint=(a,b)=>a.bottom<=b.top+1 || b.bottom<=a.top+1 || a.right<=b.left+1 || b.right<=a.left+1;
      return {overflow:document.documentElement.scrollWidth>innerWidth,
        stageHeight:stage.height,separate:disjoint(stage,card)&&disjoint(stage,deck)&&disjoint(card,deck),
        targets:[...document.querySelectorAll('#experience button')].filter(b=>!b.hidden&&b.getClientRects().length)
          .map(b=>({id:b.id,width:b.getBoundingClientRect().width,height:b.getBoundingClientRect().height}))};
    }''')
    assert not result['overflow'] and result['stageHeight'] >= 320 and result['separate'], result
    assert all(item['width'] >= 44 and item['height'] >= 44 for item in result['targets']), result


async def capture(page, output, label):
    await page.evaluate('''() => {window.scrollTo(0,0);document.body.scrollTo(0,0);}''')
    await page.wait_for_function('''() => {
      const s=document.querySelector('#stage'),v=viewer;
      return Math.abs(v.camera.aspect-s.clientWidth/s.clientHeight)<.002&&
        v.renderer.domElement.width===s.clientWidth&&v.renderer.domElement.height===s.clientHeight;
    }''', polling=50)
    controlled = await page.evaluate('Boolean(window.__experienceClock)')
    if controlled:
        await page.evaluate('__experienceClock.rendering(true)')
    try:
        await capture_canvas(page, output / f'{label}-canvas.png')
        await page.screenshot(path=str(output / f'{label}-ui.png'))
        if await page.evaluate('document.body.scrollHeight>document.body.clientHeight'):
            await page.evaluate('document.body.scrollTo(0,document.body.scrollHeight)')
            await page.screenshot(path=str(output / f'{label}-controls-ui.png'))
    finally:
        await page.evaluate('document.body.scrollTo(0,0)')
        if controlled:
            await page.evaluate('__experienceClock.rendering(false)')


async def check_tour(page, output, mobile=False):
    assert await page.locator('#tourBtn').count() == 1, '缺少非阻塞快速体验入口'
    assert await page.evaluate('viewer.experience.inspect().mode') == 'free'
    async with controlled_frames(page):
        await activate(page, '#tourBtn', mobile)
        assert await phase(page) == 'observe'
        await page.evaluate("viewer.viewPreset('back',true)")
        await tick(page, 20)
        assert await phase(page) == 'observe', '程序取景不能替用户完成观察'
        await activate(page, '[data-view="back"]', mobile)
        await tick(page, 20)
        assert await phase(page) == 'observe', '重复选择同一实际视角不能推进'
        await activate(page, '[data-view="front"]', mobile)
        await tick(page, 20)
        assert await phase(page) == 'transform'
        await activate(page, '#transformBtn', mobile)
        assert await phase(page) == 'transform', '点击按钮不是变形完成'
        await tick(page, 150)
        assert await phase(page) == 'drive'
        await tick(page, 100)
        assert await phase(page) == 'drive', '停车时间不能替代驾驶'
        await hold(page, '[data-move="forward"]', 40, mobile)
        await tick(page, 40)
        assert await phase(page) == 'complete'
        await check_layout(page)
        await capture(page, output, 'mobile-tour' if mobile else 'desktop-tour')
        await activate(page, '#tourDoneBtn', mobile)
        assert await page.evaluate('viewer.experience.inspect().mode') == 'free'
        assert await page.evaluate('document.activeElement.id') == 'tourBtn'
    print(f'PASS {"touch" if mobile else "keyboard"} tour: actual camera, transform, travel and nonmodal layout', flush=True)


async def check_boundaries(page):
    await page.evaluate('viewer.reset()')
    await page.locator('[data-view="head"]').focus()
    await page.keyboard.press('Tab')
    assert await page.evaluate('document.activeElement.id') == 'tourBtn', 'Tab 未跳过隐藏设备控件进入引导'
    await page.keyboard.press('Space')
    assert await phase(page) == 'observe'
    await page.keyboard.press('Tab')
    assert await page.evaluate('document.activeElement.id') == 'jobStartBtn'
    await page.keyboard.press('Tab')
    assert await page.evaluate('document.activeElement.id') == 'tourSkipBtn'
    await page.keyboard.press('Space')
    assert await page.evaluate('document.activeElement.id') == 'tourBtn', 'Space跳过后焦点未返回稳定入口'
    async with controlled_frames(page):
        await page.evaluate('viewer.reset()')
        await activate(page, '#tourBtn')
        await page.evaluate("viewer.viewPreset('front',true)")
        await tick(page, 20)
        assert await phase(page) == 'observe'
        await activate(page, '[data-action="walk"]')
        await tick(page, 20)
        await activate(page, '#tourSkipBtn')
        assert await page.evaluate('viewer.experience.inspect().mode') == 'free'
        await tick(page, 100)
        stopped = await page.evaluate('viewer.root.position.toArray()')
        await tick(page, 40)
        assert stopped == await page.evaluate('viewer.root.position.toArray()'), '跳过遗留自动前进'
        assert await page.evaluate('document.activeElement.id') == 'tourBtn'
        await activate(page, '#tourBtn')
        await activate(page, '#pauseBtn')
        await activate(page, '[data-view="back"]')
        await tick(page, 30)
        assert await phase(page) == 'observe', '暂停时不能推进体验'
        await activate(page, '#pauseBtn')
        await tick(page, 5)
        assert await phase(page) == 'observe', '暂停期间的观察事件不应在恢复后补计'
        await page.evaluate('viewer.reset()')
        assert await page.evaluate('viewer.experience.inspect().mode') == 'free'
        assert await page.evaluate('document.activeElement.id') != 'tourSkipBtn'
    async with controlled_frames(page):
        await page.evaluate('viewer.reset()')
        await activate(page, '#tourBtn')
        canvas = await page.locator('canvas').bounding_box()
        x, y = canvas['x'] + canvas['width']*.55, canvas['y'] + canvas['height']*.45
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + 65, y + 18, steps=5)
        await page.mouse.up()
        await tick(page, 40)
        assert await phase(page) == 'transform', '真实环绕没有完成观察'
        await page.evaluate('''() => {
          let stable=0;
          for(let i=0;i<240;i++){
            const before=viewer.controls.getAzimuthalAngle();__experienceClock.tick(1);
            stable=Math.abs(viewer.controls.getAzimuthalAngle()-before)<1e-6?stable+1:0;
            if(stable===3)return;
          }
          throw new Error('orbit damping never settled before resize assertion');
        }''')
        before = await page.evaluate('[viewer.controls.getAzimuthalAngle(),viewer.controls.getPolarAngle()]')
        await page.set_viewport_size({'width': 1420, 'height': 900})
        await page.wait_for_function('''() => Math.abs(viewer.camera.aspect-
          document.querySelector('#stage').clientWidth/document.querySelector('#stage').clientHeight)<.002''', polling=50)
        await tick(page, 20)
        after = await page.evaluate('[viewer.controls.getAzimuthalAngle(),viewer.controls.getPolarAngle()]')
        assert max(abs(a-b) for a, b in zip(before, after)) < .002, (before, after)
        await activate(page, '#transformBtn')
        await page.evaluate('''() => {
          viewer.step(.05);window.dispatchEvent(new Event('blur'));
          for(let i=0;i<140;i++)viewer.step(.05);
        }''')
        await tick(page, 20)
        assert await phase(page) == 'transform', '失焦/手动step不能推进体验'
        await page.evaluate("window.dispatchEvent(new Event('focus'))")
        await tick(page, 5)
        assert await phase(page) == 'drive'
        await focus_stage(page)
        await page.keyboard.down('w')
        await tick(page, 10)
        await page.evaluate('''() => {
          Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
          document.dispatchEvent(new Event('visibilitychange'));
        }''')
        await tick(page, 20)
        assert await phase(page) == 'drive'
        await page.keyboard.up('w')
        await page.evaluate('''() => {delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));}''')
        await tick(page, 60)
        settled = await page.evaluate('viewer.root.position.toArray()')
        await tick(page, 20)
        assert settled == await page.evaluate('viewer.root.position.toArray()'), '隐藏页面后遗留按住输入'
        assert await phase(page) == 'drive'
        await page.evaluate('''() => {
          viewer.pause();
          for(let i=0;i<80;i++)viewer.step(.05,{forward:true});
          viewer.resume();
        }''')
        await tick(page, 1)
        assert await phase(page) == 'drive', '恢复后补计手动 step 的驾驶位移'
    await page.set_viewport_size({'width': 1440, 'height': 900})
    print('PASS tour skip, pause, blur, hidden, manual-step, real orbit, resize and focus boundaries', flush=True)


async def check_touch_cancel(page):
    async with controlled_frames(page):
        target = page.locator('[data-move="forward"]')
        await target.evaluate('(el)=>el.scrollIntoView({block:"nearest"})')
        box = await target.bounding_box()
        client = await page.context.new_cdp_session(page)
        active = False
        try:
            point = {'x': box['x'] + box['width']/2 - 6, 'y': box['y'] + box['height']/2, 'id': 3}
            second = {**point, 'x': point['x'] + 12, 'id': 4}
            await client.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [point, second]})
            active = True
            await tick(page, 10)
            assert await target.evaluate('(el)=>el.classList.contains("on")'), 'touchStart未按住前进'
            await client.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': [second]})
            await tick(page, 1)
            assert await target.evaluate('(el)=>el.classList.contains("on")'), '单指释放错误清除了仍按住的第二指'
            await client.send('Input.dispatchTouchEvent', {'type': 'touchCancel', 'touchPoints': []})
            active = False
            await tick(page, 80)
            settled = await page.evaluate('viewer.root.position.toArray()')
            await tick(page, 30)
            assert settled == await page.evaluate('viewer.root.position.toArray()'), 'touchCancel遗留前进'
            assert not await target.evaluate('(el)=>el.classList.contains("on")')
        finally:
            try:
                if active:
                    await client.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            finally:
                await client.detach()
    print('PASS real touch cancellation releases held drive input', flush=True)


async def check_storage(browser, output, write_only=False):
    context = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
    report = Report()
    try:
        page = await context.new_page()
        report.observe(page, 'storage-denied')
        await page.add_init_script('''Object.defineProperty(Storage.prototype,'setItem',{
          configurable:true,value(){throw new DOMException('storage full','QuotaExceededError');}});''' if write_only else '''
          Object.defineProperty(window,'localStorage',{
            configurable:true,get(){throw new DOMException('storage unavailable','SecurityError');}});''')
        await ready(page, capture_url(URL))
        assert await page.locator('#experienceStorageNote').is_visible() != write_only
        async with controlled_frames(page):
            await activate(page, '#tourBtn')
            await activate(page, '#tourSkipBtn')
            assert await page.locator('#experienceStorageNote').is_visible()
            await activate(page, '#tourBtn')
            assert await phase(page) == 'observe'
        await check_layout(page)
        await capture(page, output, 'storage-write-fallback' if write_only else 'storage-fallback')
        assert not report.errors and not report.resources, (report.errors, report.resources)
    finally:
        await context.close()
    print('PASS denied storage stays nonfatal with session fallback', flush=True)


async def check_subject_frame(page):
    await page.wait_for_function('''() => Math.abs(viewer.camera.aspect-
      document.querySelector('#stage').clientWidth/document.querySelector('#stage').clientHeight)<.002''', polling=50)
    framed = await page.evaluate('''() => {
      const v=viewer,T=v.THREE,bounds=new T.Box3().setFromObject(v.root,true).union(v.freight.bounds());
      v.camera.updateMatrixWorld();const points=[];
      for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
        const p=new T.Vector3(x,y,z).project(v.camera);points.push(p.toArray());
      }
      return {points,inside:points.every(([x,y,z])=>Math.abs(x)<=1&&Math.abs(y)<=1&&z>=-1&&z<=1)};
    }''')
    assert framed['inside'], f'作业联合取景裁切主体或货厢：{framed}'


async def check_route_geometry(page):
    result = await page.evaluate('''async () => {
      const v=viewer,T=v.THREE,{createHangar}=await import('/src/hangar.js'),{createWorkshop}=await import('/src/workshop.js');
      const reference=new T.Scene(),hangar=createHangar(reference);createWorkshop(reference);hangar.update(v.camera,null);reference.updateMatrixWorld(true);
      const objects=[],geometries=new Set(),materials=new Set(),textures=new Set(),matrix=new T.Matrix4(),instance=new T.Matrix4();
      const excluded=new Set(['world-floor','workshop-markings','workshop-service-floor','workshop-wayfinding']);
      const raw=[];
      reference.traverse(o=>{if(!o.isMesh)return;objects.push(o);geometries.add(o.geometry);
        for(const m of Array.isArray(o.material)?o.material:[o.material]){materials.add(m);for(const value of Object.values(m))if(value?.isTexture)textures.add(value);}
        if(excluded.has(o.name))return;
        if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
        for(let i=0;i<(o.isInstancedMesh?o.count:1);i++){
          matrix.copy(o.matrixWorld);if(o.isInstancedMesh){o.getMatrixAt(i,instance);matrix.multiply(instance);}
          if(Math.abs(matrix.determinant())<1e-8)throw new Error('Reference contains a display cutaway');
          raw.push({name:o.name,box:o.geometry.boundingBox.clone().applyMatrix4(matrix)});
        }
      });
      try{
        const hitch=v.rig.mechanisms.hitch.getWorldPosition(new T.Vector3()),truck=new T.Box3().setFromObject(v.root,true),van=v.freight.bounds().clone();
        const offset=-4-hitch.z,delivery=20-hitch.z;
        const truckSweep=truck.clone().translate(new T.Vector3(0,0,offset)).union(truck.clone().translate(new T.Vector3(0,0,delivery)));
        const vanSweep=van.clone().union(van.clone().translate(new T.Vector3(0,0,24)));
        const collisions=[];let clearance=Infinity;
        for(const moving of [truckSweep,vanSweep])for(const item of raw){
          if(moving.clone().expandByScalar(.1).intersectsBox(item.box))collisions.push(item.name);
          const gap=['x','y','z'].map(a=>Math.max(0,moving.min[a]-item.box.max[a],item.box.min[a]-moving.max[a]));
          clearance=Math.min(clearance,Math.hypot(...gap));
        }
        return {collisions,clearance,hitch:hitch.toArray(),truck:{min:truck.min.toArray(),max:truck.max.toArray()},van:{min:van.min.toArray(),max:van.max.toArray()},raw:raw.length};
      }finally{
        for(const o of objects)if(o.isInstancedMesh)o.dispose();for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();
      }
    }''')
    assert not result['collisions'] and result['clearance'] >= .65 and result['raw'] > 500, result
    print(f'PASS raw route clearance, hitch {result["hitch"]}, minimum {result["clearance"]:.2f}m', flush=True)


async def drive_to(page, target_z, mobile=False):
    initial = await page.evaluate('viewer.experience.snapshot()')
    direction = 1 if target_z > initial['hitchZ'] else -1
    selector, key = ('[data-move="forward"]', 'w') if direction > 0 else ('[data-move="back"]', 's')
    client = None
    if mobile:
        target = page.locator(selector)
        await target.evaluate('(el)=>el.scrollIntoView({block:"nearest"})')
        box = await target.bounding_box()
        client = await page.context.new_cdp_session(page)
        await client.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [
            {'x': box['x'] + box['width']/2, 'y': box['y'] + box['height']/2, 'id': 7}]})
    else:
        await focus_stage(page)
        await page.keyboard.down(key)
    try:
        for _ in range(500):
            sample = await page.evaluate('viewer.experience.snapshot()')
            velocity = abs(sample['velocity'])
            if direction * (target_z - sample['hitchZ']) <= velocity*velocity/(2*5.5) + .02:
                break
            await tick(page, 1)
        else:
            raise AssertionError(f'真实输入未到达牵引销目标：{sample}')
    finally:
        if mobile:
            try:
                await client.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            finally:
                await client.detach()
        else:
            await page.keyboard.up(key)
    await hold(page, '[data-move="brake"]', 25, mobile)
    stopped = await page.evaluate('viewer.experience.snapshot()')
    assert abs(stopped['velocity']) <= .015 and abs(stopped['hitchZ']-target_z) < .16, stopped


async def check_job(page, output, mobile=False, evidence=True):
    assert await page.locator('#jobStartBtn').count() == 1, '缺少明确重置场景的货运入口'
    assert '重置场景' in await page.locator('#jobStartBtn').inner_text()
    async with controlled_frames(page):
        await activate(page, '#jobStartBtn', mobile)
        assert await page.evaluate('viewer.experience.inspect().mode') == 'job'
        assert await phase(page) == 'transform'
        assert await page.evaluate('viewer.freight.introduced&&!viewer.freight.attached&&!viewer.freight.lowering')
        assert await page.evaluate('viewer.scene.getObjectByName("yard-job-markers")?.visible')
        await check_layout(page)
        if evidence:
            await capture(page, output, 'mobile-pickup' if mobile else 'desktop-pickup')
        await check_subject_frame(page)
        await activate(page, '#transformBtn', mobile)
        await tick(page, 150)
        assert await phase(page) == 'pickup'
        await check_subject_frame(page)
        if evidence and not mobile:
            await check_route_geometry(page)
        await drive_to(page, -4, mobile)
        await check_subject_frame(page)
        assert await page.locator('#freightBtn').is_enabled()
        await activate(page, '#freightBtn', mobile)
        await tick(page, 25)
        assert await phase(page) == 'transport'
        await check_subject_frame(page)
        if evidence:
            await capture(page, output, 'mobile-convoy' if mobile else 'desktop-convoy')
        await drive_to(page, 20, mobile)
        await tick(page, 15)
        assert await phase(page) == 'unload'
        await activate(page, '#freightBtn', mobile)
        assert await page.evaluate('viewer.freight.attached&&viewer.freight.lowering')
        assert await phase(page) == 'unload', '点击按钮不能直接完成'
        await tick(page, 2)
        assert await phase(page) == 'lowering'
        await tick(page, 60)
        assert await phase(page) == 'complete'
        grounded = await page.evaluate('''() => ({attached:viewer.freight.attached,lowering:viewer.freight.lowering,
          feet:viewer.freight.stands.map(s=>new viewer.THREE.Box3().setFromObject(s,true).min.y)})''')
        assert not grounded['attached'] and not grounded['lowering'] and all(-1e-7 <= y < .003 for y in grounded['feet']), grounded
        # Sample before the browser can deliver a layout event and wake a fresh frame.
        pending = await page.evaluate('''() => {
          __experienceClock.tick(100);
          return __experienceClock.pending;
        }''')
        assert pending == 0, '完成的静止作业不能永久保持RAF'
        await check_subject_frame(page)
        await check_layout(page)
        if evidence:
            await capture(page, output, 'mobile-delivery' if mobile else 'desktop-delivery')
        await activate(page, '#pauseBtn', mobile)
        await activate(page, '#jobExitBtn', mobile)
        assert await page.evaluate('viewer.experience.inspect().mode') == 'free'
        assert not await page.evaluate('viewer.freight.introduced')
        assert not await page.evaluate('viewer.scene.getObjectByName("yard-job-markers").visible')
        assert await page.locator('#pauseBtn').get_attribute('aria-pressed') == 'true', '退出不得偷偷恢复暂停'
        assert await page.evaluate('document.activeElement.id') == 'jobStartBtn'
    print(f'PASS {"touch" if mobile else "keyboard"} freight pickup, delivery, grounded completion and reset exit', flush=True)


async def check_job_boundaries(page, mobile=False):
    async with controlled_frames(page):
        await activate(page, '#jobStartBtn', mobile)
        await activate(page, '#transformBtn', mobile)
        await tick(page, 150)
        assert await phase(page) == 'pickup'
        assert await page.locator('#freightBtn').is_disabled(), '未对准不能挂接'
        await hold(page, '[data-move="back"]', 6, mobile)
        assert await page.locator('#freightBtn').is_disabled(), '行驶中不能挂接'
        await hold(page, '[data-move="brake"]', 25, mobile)
        await drive_to(page, -4, mobile)
        await activate(page, '#freightBtn', mobile)
        await tick(page, 25)
        assert await phase(page) == 'transport'
        await hold(page, '[data-move="forward"]', 6, mobile)
        assert await page.locator('#freightBtn').is_disabled(), '行驶中不能摘厢'
        await hold(page, '[data-move="brake"]', 25, mobile)
        await activate(page, '#doorsBtn', mobile)
        await tick(page, 60)
        assert await page.locator('#freightBtn').is_disabled(), '开门期间不能摘挂'
        before = await page.evaluate('viewer.root.position.toArray()')
        await hold(page, '[data-move="forward"]', 20, mobile)
        assert before == await page.evaluate('viewer.root.position.toArray()'), '厢门开启时仍可驾驶'
        assert await page.evaluate('viewer.freight.doorsBusy&&viewer.motion.road.velocity===0')
        await activate(page, '#doorsBtn', mobile)
        await tick(page, 60)
        await activate(page, '#freightBtn', mobile)
        await tick(page, 2)
        assert await phase(page) == 'recover', '区外提前摘厢不能完成'
        await tick(page, 60)
        parked = await page.evaluate('viewer.freight.group.position.z')
        await drive_to(page, parked + 2.5, mobile)
        assert await page.locator('#freightBtn').is_disabled(), '驶离后仍可直接吸附货厢'
        await drive_to(page, parked, mobile)
        await activate(page, '#freightBtn', mobile)
        await tick(page, 25)
        assert await phase(page) == 'transport', '实际倒车重挂后未恢复作业'
        await drive_to(page, 23, mobile)
        assert await phase(page) == 'transport', '驶过交付区不能获得卸厢资格'
        await drive_to(page, 20, mobile)
        await tick(page, 15)
        assert await phase(page) == 'unload'
        await activate(page, '#pauseBtn', mobile)
        await tick(page, 20)
        await activate(page, '#pauseBtn', mobile)
        await tick(page, 1)
        assert await phase(page) == 'park', '暂停后复用了过期驻车资格'
        await tick(page, 9)
        assert await phase(page) == 'unload'
        await page.evaluate("window.dispatchEvent(new Event('blur'))")
        await tick(page, 20)
        await page.evaluate("window.dispatchEvent(new Event('focus'))")
        await tick(page, 1)
        assert await phase(page) == 'park', '失焦后复用了过期驻车资格'
        await tick(page, 9)
        assert await phase(page) == 'unload'
        try:
            await page.evaluate('''() => {
              window.__jobHiddenDescriptor=Object.getOwnPropertyDescriptor(document,'hidden');
              Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
              document.dispatchEvent(new Event('visibilitychange'));
            }''')
            await tick(page, 20)
        finally:
            await page.evaluate('''() => {
              if(window.__jobHiddenDescriptor)Object.defineProperty(document,'hidden',__jobHiddenDescriptor);
              else delete document.hidden;
              delete window.__jobHiddenDescriptor;document.dispatchEvent(new Event('visibilitychange'));
            }''')
        await tick(page, 1)
        assert await phase(page) == 'park', '隐藏后复用了过期驻车资格'
        await tick(page, 9)
        assert await phase(page) == 'unload'
        await activate(page, '#doorsBtn', mobile)
        await tick(page, 1)
        assert await phase(page) == 'transport', '开门后未撤销卸厢资格'
        await activate(page, '#doorsBtn', mobile)
        await tick(page, 60)
        assert await phase(page) == 'unload'
        await activate(page, '#pauseBtn', mobile)
        await activate(page, '#pauseBtn', mobile)
        await activate(page, '#freightBtn', mobile)
        await tick(page, 60)
        assert await phase(page) == 'recover', '恢复后零生产帧立即摘厢复用了失效资格'
        await activate(page, '#pauseBtn', mobile)
        await activate(page, '#jobRetryBtn', mobile)
        assert await phase(page) == 'transform'
        assert await page.locator('#pauseBtn').get_attribute('aria-pressed') == 'false', '重试应明确继续模拟'
        restarted = await page.evaluate('viewer.experience.snapshot()')
        assert restarted['x'] == 0 and restarted['z'] == 0 and restarted['pinZ'] == -4 and not restarted['attached'], restarted
        await page.evaluate('viewer.reset()')
        assert await page.evaluate('viewer.experience.inspect().mode') == 'free'
        assert not await page.evaluate('viewer.scene.getObjectByName("yard-job-markers").visible')
    print(f'PASS {"touch" if mobile else "keyboard"} freight interlocks, early-detach recovery, overshoot, dwell invalidation and retry', flush=True)


async def check_job_cycles(page, output):
    await page.evaluate('''() => {
      window.__jobInventory=()=>{
        const v=viewer,objects=[],geometries=new Set(),materials=new Set(),textures=new Set();
        v.scene.traverse(o=>{objects.push(o);if(o.geometry)geometries.add(o.geometry);
          for(const m of o.material?(Array.isArray(o.material)?o.material:[o.material]):[]){materials.add(m);
            for(const value of Object.values(m))if(value?.isTexture)textures.add(value);}
        });
        const markers=v.scene.getObjectByName('yard-job-markers');
        return {objects,geometries:[...geometries],materials:[...materials],textures:[...textures],
          dom:[...document.querySelectorAll('*')],arrays:[v.rig.partMap,v.freight.wheels,v.freight.stands,v.freight.doors,v.freight.rearLamps],
          markers:markers.children.map(o=>Array.from(o.instanceMatrix.array)),gpu:JSON.stringify(v.renderer.info.memory),programs:v.renderer.info.programs.length};
      };
      window.__jobBefore=__jobInventory();
    }''')
    try:
        for _ in range(10):
            await check_job(page, output, evidence=False)
        result = await page.evaluate('''() => {
          const before=__jobBefore,after=__jobInventory();
          return {identities:['objects','geometries','materials','textures','dom','arrays'].every(k=>
              before[k].length===after[k].length&&before[k].every((v,i)=>v===after[k][i])),
            markers:JSON.stringify(before.markers)===JSON.stringify(after.markers),gpu:before.gpu===after.gpu,
            programs:before.programs===after.programs,counts:Object.fromEntries(['objects','geometries','materials','textures','dom'].map(k=>[k,after[k].length]))};
        }''')
        assert all(result[k] for k in ('identities', 'markers', 'gpu', 'programs')), result
        async with controlled_frames(page):
            await page.evaluate('''() => {
              window.__cardMutations=0;window.__cardObserver=new MutationObserver(records=>__cardMutations+=records.length);
              __cardObserver.observe(document.querySelector('#experience'),{attributes:true,childList:true,subtree:true,characterData:true});
            }''')
            try:
                await tick(page, 80)
                assert await page.evaluate('__cardMutations') == 0, '自由模式逐帧改写体验DOM'
            finally:
                await page.evaluate('''() => {__cardObserver.disconnect();delete window.__cardObserver;delete window.__cardMutations;}''')
        print(f'PASS ten full real-input job cycles: stable scene, arrays, DOM and GPU {result["counts"]}', flush=True)
    finally:
        await page.evaluate('''() => {delete window.__jobBefore;delete window.__jobInventory;}''')


async def run(output):
    async with async_playwright() as playwright:
        options = launch_options()
        options['headless'] = True
        options['args'] += ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        browser = await playwright.chromium.launch(**options)
        try:
            for mobile in (False, True):
                context = await browser.new_context(
                    viewport={'width': 390, 'height': 844} if mobile else {'width': 1440, 'height': 900},
                    device_scale_factor=1, has_touch=mobile, is_mobile=mobile,
                    reduced_motion='reduce' if mobile else 'no-preference')
                report = Report()
                try:
                    page = await context.new_page()
                    report.observe(page, 'touch' if mobile else 'desktop')
                    result = await ready(page, capture_url(URL))
                    assert result['ok'], result
                    await check_tour(page, output, mobile)
                    if mobile:
                        await check_touch_cancel(page)
                    else:
                        await check_boundaries(page)
                    assert (await ready(page, capture_url(URL)))['ok']
                    assert not await page.locator('#experienceInvite').is_visible(), '跳过/完成偏好未保存'
                    assert await page.locator('#tourBtn').is_visible(), '重开入口不应消失'
                    await check_job(page, output, mobile)
                    await check_job_boundaries(page, mobile)
                    if not mobile:
                        await check_job_cycles(page, output)
                    assert not report.errors and not report.resources, (report.errors, report.resources)
                finally:
                    await context.close()
            await check_storage(browser, output)
            await check_storage(browser, output, write_only=True)
        finally:
            await browser.close()


if __name__ == '__main__':
    with TestOutput('EXPERIENCE_OUT', 'experience') as output:
        asyncio.run(run(output.path))
