"""Customer pilot and inspection regressions through the production page."""
import asyncio
import json
from pathlib import Path

from playwright.async_api import async_playwright
from experience_ui_test import activate, controlled_frames, drive_to, phase, tick
from motion_contract import URL, launch_options, ready


async def read_attempts(page):
    if not await page.locator('#pilotReview').evaluate('el=>el.open'):
        await page.locator('#pilotReview summary').click()
    await page.locator('#attemptList li').first.wait_for()
    async with page.expect_download() as event:
        await page.locator('#attemptDownload').click()
    download = await event.value
    return json.loads(Path(await download.path()).read_text())['attempts']


async def paused_coupling(page, attached):
    await activate(page, '#pauseBtn')
    button = page.locator('#freightBtn')
    assert await button.is_disabled(), '暂停时仍可摘挂'
    await button.dispatch_event('click')
    state = await page.evaluate('({attached:viewer.freight.attached, lowering:viewer.freight.lowering})')
    assert state == {'attached': attached, 'lowering': False}, state
    await activate(page, '#pauseBtn')
    await tick(page, 15)
    assert await button.is_enabled()


async def route(page):
    await ready(page, URL + '?demo=yard&route=turn')
    async with controlled_frames(page):
        await drive_to(page, -4)
        await paused_coupling(page, False)
        await activate(page, '#freightBtn')
        await tick(page, 20)
        result = await page.evaluate("""() => {
          const v=viewer, clock=__experienceClock, held=new Set();
          function hold(code,down){
            if(held.has(code)===down)return;
            document.body.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,bubbles:true}));
            if(down)held.add(code);else held.delete(code);
          }
          hold('KeyW',true);
          for(let n=0;n<600;n++){
            const s=v.experience.snapshot();
            const target=(s.z>9.6||s.yaw>.1)?Math.PI/2+Math.min(.20,Math.max(-.20,(s.z-14)*.23)):0;
            const heading=s.yaw+s.velocity*Math.tan(v.motion.road.steer)/2.45/7;
            hold('KeyA',target-heading>.014);hold('KeyD',target-heading<-.014);
            if(20-s.pinX<=s.velocity*s.velocity/11+.02)break;
            clock.tick(1);
          }
          for(const key of [...held])hold(key,false);
          hold('Space',true);clock.tick(32);hold('Space',false);
          return {pose:v.experience.snapshot(), phase:v.experience.inspect().phase};
        }""")
        assert result['phase'] == 'unload', result
        await paused_coupling(page, True)
        assert await phase(page) == 'unload'
        await activate(page, '#freightBtn')
        await tick(page, 50)
        assert await phase(page) == 'complete'
        await activate(page, '#jobRetryBtn')
        rows = await read_attempts(page)
        assert rows[-2]['outcome'] == '交付完成' and 'transport' in rows[-2]['stages']
        assert rows[-1]['route'] == 'turn' and rows[-1]['retry'] == 1
        collision = await page.evaluate('''() => {
          const v=viewer,c=__experienceClock;
          const key=(code,pressed)=>document.body.dispatchEvent(new KeyboardEvent(pressed?'keydown':'keyup',{code,bubbles:true}));
          key('KeyW',true);
          for(let i=0;i<200 && v.experience.inspect().phase!=='obstructed';i++){
            const yaw=Math.atan2(4-v.root.position.x,8-v.root.position.z)-v.root.rotation.y;
            key('KeyA',yaw>.035);key('KeyD',yaw<-.035);c.tick(1);
          }
          const stop=v.root.position.clone();
          c.tick(20);for(const code of ['KeyW','KeyA','KeyD'])key(code,false);
          return {phase:v.experience.inspect().phase, advance:stop.distanceTo(v.root.position)};
        }''')
        assert collision['phase'] == 'obstructed' and collision['advance'] < .001, collision
        last = (await read_attempts(page))[-1]
        assert '车头碰到内侧防撞柱' in await page.locator('#experienceInstruction').inner_text()
        assert last['outcome'] == '碰柱'
        assert last['collision'] == {'part': 'tractor', 'obstacle': '内侧防撞柱', 'phase': 'pickup'}
        assert '车头' in await page.locator('#attemptList li').first.inner_text()
        await activate(page,'#jobRetryBtn')
    await page.locator('#jobExitBtn').click()
    await page.wait_for_function('window.viewer?.ready')
    assert (await read_attempts(page))[-1]['outcome'] == '退出'
    print('PASS 90° delivery with driving inputs, four corners, collision stop, retry and local export after exit')


async def clock_check(page):
    await ready(page)
    readings = []
    for fps in (15,30,60):
        async with controlled_frames(page):
            metrics = await page.evaluate("""fps=>{
              const v=viewer,c=__experienceClock,ms=1000/fps;
              const key=(code,down)=>document.body.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,bubbles:true}));
              v.reset({action:'walk'});c.tick(1,ms);
              const t=v.state.elapsed, phase=v.inspect().phase;c.tick(2*fps,ms);
              const elapsed=v.state.elapsed-t, gait=(v.inspect().phase-phase+1)%1;
              v.reset();v.setTransformTarget(1);
              let frames=0;while(v.state.transform<1&&frames<fps*8){c.tick(1,ms);frames++;}
              key('KeyW',true);c.tick(fps*2,ms);key('KeyW',false);
              const before=v.root.position.z;key('Space',true);c.tick(fps,ms);key('Space',false);
              return {elapsed,gait,seconds:frames/fps,brake:v.root.position.z-before,stopped:v.motion.road.velocity};
            }""", fps)
            readings.append(metrics)
    assert all(abs(r['elapsed']-2) < .001 and r['stopped'] == 0 and r['brake']>0 for r in readings), readings
    for key, limit in [('seconds', .10), ('brake', .055), ('gait', .025)]:
        values = [r[key] for r in readings]
        assert max(values)-min(values) < limit, readings
    print('PASS foreground clock, fold duration, gait phase and braking at 15/30/60 Hz', readings)


async def inspection(page):
    await ready(page)
    await page.locator('#inspection summary').press('Space')
    assert await page.locator('#inspection').evaluate('el=>el.open'), '空格未展开机构观察'
    for label, val in [('头部收纳',22),('车桥承重',55),('车顶锁止',89)]:
        await page.get_by_role('button', name=label).click()
        assert await page.evaluate('Math.round(viewer.state.transform*100)') == val
        await page.wait_for_function('''() => {
          const p=viewer.controls.target.clone().project(viewer.camera);
          return Math.hypot(p.x,p.y)<.005 && Math.abs(p.z)<1;
        }''')
    await page.locator('#foldPosition').fill('72')
    assert await page.evaluate('Math.round(viewer.state.transform*100)') == 72
    await page.locator('#foldPosition').press('Escape')
    await page.wait_for_function('viewer.state.transform===0')
    assert await page.locator('#inspection summary').evaluate('el=>document.activeElement===el')
    await page.locator('#inspection summary').evaluate('el=>el.blur()')
    await page.keyboard.press('Space')
    assert await page.evaluate("viewer.state.action==='punch'")
    await page.evaluate('viewer.reset()')
    await page.locator('#transformBtn').click()
    await page.wait_for_function('viewer.state.transform>0.01')
    print('PASS three mechanical close-ups, scrub and return to normal input')


async def fallback(browser, suffix, asset, url=URL):
    page = await browser.new_page()
    try:
        # Reload in the same tab with the normal renderer after the retry.
        await page.add_init_script("""if(!sessionStorage.getItem('failedOnce')){
          sessionStorage.setItem('failedOnce','1');const get=HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext=function(type,...args){return type.includes('webgl')?null:get.call(this,type,...args);};
        }""")
        await page.goto(url + suffix)
        video = page.locator('#err video')
        await video.wait_for()
        assert (await video.get_attribute('src')).endswith(asset)
        await video.evaluate('v=>{v.muted=true;return v.play()}')
        await page.wait_for_function("document.querySelector('#err video').currentTime>.05")
        await page.get_by_role('button',name='重新加载 3D').click()
        await page.wait_for_function('window.viewer?.ready')
        assert page.url.endswith(suffix) and not await video.is_visible()
        if suffix == '?demo=yard&route=turn':
            await page.evaluate('''() => viewer.renderer.forceContextLoss()''')
            await video.wait_for()
            assert (await video.get_attribute('src')).endswith(asset)
            assert await page.locator('#err button').evaluate('el=>document.activeElement===el')
        print('PASS WebGL fallback playback and retry', asset)
    finally:
        await page.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(**launch_options())
        try:
            page = await browser.new_page(viewport={'width':390,'height':844}, has_touch=True)
            await inspection(page)
            await route(page)
            await clock_check(page)
            await page.close()
            for suffix, asset in [('', 'transform-side.mp4'),('?demo=yard','straight.mp4'),('?demo=yard&route=turn','turn.mp4')]:
                await fallback(browser,suffix,asset)
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
