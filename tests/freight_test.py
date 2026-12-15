"""End-to-end test of optional freight configuration and fifth-wheel articulation."""
import asyncio
import os

from playwright.async_api import async_playwright
from motion_contract import framed, launch_options, ready
from qa_output import TestOutput

OUT = None


async def run():
    global OUT
    with TestOutput('FREIGHT_OUT', 'freight') as output:
        OUT = output.path
        await _run()


async def _run():
    async with async_playwright() as playwright:
        options = launch_options()
        options['headless'] = True
        options['args'] += ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        browser = await playwright.chromium.launch(**options)
        try:
            page = await browser.new_page(viewport={'width': 1440, 'height': 900})
            await ready(page)
            await page.evaluate('viewer.pause(); viewer.reset({transform:1})')
            button = page.get_by_role('button', name='挂接货厢', exact=True)
            assert await button.count() == 1, '缺少货厢挂接操作'
            await button.click()
            tick = '([frames,input])=>{for(let i=0;i<frames;i++)viewer.step(1/30,input)}'
            await page.evaluate(tick, [45, {}])
            info = '''()=>{const {freight,rig,root,THREE}=viewer;
              const pin=rig.mechanisms.hitch.getWorldPosition(new THREE.Vector3()),support=new THREE.Box3().setFromObject(freight.stands[0],true);
              return {attached:freight.attached,gap:Math.hypot(pin.x-freight.group.position.x,pin.z-freight.group.position.z),
                yaw:freight.group.rotation.y,tractorYaw:root.rotation.y,roll:freight.wheels[0].rotation.x,foot:support.min.y,pos:freight.group.position.toArray(),
                inActor:!!root.getObjectById(freight.group.id)};}'''
            hitched = await page.evaluate(info)
            assert hitched['attached'] and not hitched['inActor'] and hitched['gap'] < .002 and hitched['foot'] > .07, hitched
            doors = page.get_by_role('button', name='开厢门', exact=True)
            assert await doors.count() == 1, '缺少驻车厢门操作'
            await doors.click()
            await page.evaluate(tick, [64, {'forward':True}])
            assert await page.evaluate('viewer.freight.doors.every(door=>Math.abs(door.rotation.y)>2.0) && viewer.motion.road.velocity===0')
            if os.environ.get('FREIGHT_OUT'):
                output=OUT
                await page.evaluate("viewer.viewPreset('cargo',true)")
                await page.screenshot(path=str(output / 'interior.jpg'),type='jpeg', quality=90)
            await page.get_by_role('button', name='关厢门', exact=True).click(); await page.evaluate(tick, [65, {}])
            assert await page.evaluate('viewer.freight.doors.every(door=>Math.abs(door.rotation.y)<.012)')
            assert await page.locator('#transformBtn').is_disabled(), '挂载时应提前禁用变形'
            await page.evaluate('viewer.setTransformTarget(0)')
            assert await page.evaluate('viewer.state.transformTarget') == 1, '挂载时不应让车架折进厢体'
            for width, height, view, filename in [(1440,900,'overall','convoy'),(1440,900,'back','doors'),(390,844,'overall','mobile-convoy')]:
                await page.set_viewport_size({'width':width,'height':height})
                await page.evaluate('(view)=>viewer.viewPreset(view,true)', view)
                projected = await page.evaluate('''()=>{const {THREE,rig,freight,camera}=viewer;
                  return [rig.group,freight.group].map(object=>{const bounds=new THREE.Box3().setFromObject(object,true),corners=[];
                    for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z])corners.push(new THREE.Vector3(x,y,z).project(camera).toArray());
                    return corners;});}''')
                assert all(framed({'corners': corners}) for corners in projected), (width, view, projected)
                if os.environ.get('FREIGHT_OUT'):
                    out = OUT
                    await page.screenshot(path=str(out / (filename+'.jpg')),type='jpeg', quality=90)
            await page.evaluate(tick, [48, {'forward':True,'left':True}])
            turn = await page.evaluate(info)
            assert turn['attached'] and turn['gap'] < .002 and abs(turn['yaw']-turn['tractorYaw'])>.06 and abs(turn['roll'])>1, turn
            assert await page.get_by_role('button', name='摘下货厢', exact=True).is_disabled()
            await page.evaluate(tick, [45, {'brake':True}])
            await page.get_by_role('button', name='摘下货厢', exact=True).click()
            await page.evaluate(tick, [45, {}])
            parked = await page.evaluate(info)
            assert not parked['attached'] and abs(parked['foot']) < .012, parked
            await page.evaluate(tick, [60, {'forward':True}])
            alone = await page.evaluate(info)
            assert alone['pos'] == parked['pos'] and alone['gap']>1 and await button.is_disabled(), alone
            await page.evaluate(tick, [30, {'brake':True}])
            guidance = await page.locator('#yardNote').inner_text()
            assert '距离' in guidance and '角差' in guidance, guidance
            await page.locator('#transformBtn').click(); await page.evaluate(tick, [225, {}])
            assert await page.evaluate('viewer.state.mode') == 'robot'
            assert (await page.evaluate(info))['pos'] == parked['pos']
            await page.evaluate('viewer.reset({transform:1})')
            await button.click();await page.evaluate(tick,[45,{}])
            await page.get_by_role('button',name='摘下货厢',exact=True).click();await page.evaluate(tick,[45,{}]);await page.evaluate(tick,[28,{'forward':True}]);await page.evaluate(tick,[20,{'brake':True}])
            await page.evaluate('''()=>{const pin=new viewer.THREE.Vector3();for(let i=0;i<160;i++){
              viewer.step(1/60,{back:true});viewer.rig.mechanisms.hitch.getWorldPosition(pin);
              if(pin.z-viewer.freight.group.position.z<.14)break;}
              for(let i=0;i<35;i++)viewer.step(1/60,{brake:true});}''')
            assert await button.is_enabled(), '实际倒车回到牵引销后应可重挂'
            await button.click();assert (await page.evaluate(info))['attached']
            print('PASS: trailer re-coupling, pins, landing gear, door interlocks, articulation, wheel roll, parking and desktop/mobile framing')
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(run())
