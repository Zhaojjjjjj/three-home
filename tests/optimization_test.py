"""Cross-device controls, render scheduling and capture of the production viewer."""
import argparse
import asyncio
import base64
import io
import json
import sys
sys.dont_write_bytecode = True
from motion_contract import URL, ready, launch_options, capture_url
from qa_output import TestOutput

OUT = None


async def layout(page, check):
    for width, height in [(320, 740), (390, 844), (720, 900), (750, 900), (1150, 900), (1440, 900), (844, 390), (320, 1000)]:
        await page.set_viewport_size({'width': width, 'height': height})
        await page.wait_for_timeout(80)
        await page.evaluate('''() => {viewer.pause();viewer.reset();viewer.seekTransform(1);document.querySelector('#freightBtn').click();viewer.step(0);}''')
        await page.screenshot(path=str(OUT / f'layout-{width}x{height}.png'), full_page=True, timeout=30000)
        if width == 320 and height == 1000:
            framed = await page.evaluate('''() => {
              const v=viewer,T=v.THREE,b=new T.Box3().setFromObject(v.rig.group,true).union(new T.Box3().setFromObject(v.freight.group,true));
              v.viewPreset('overall',true);v.step(0);const values=[];
              for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z])values.push(new T.Vector3(x,y,z).project(v.camera).toArray());
              return values.every(p=>p.every(Number.isFinite)&&Math.abs(p[0])<=1&&Math.abs(p[1])<=1&&p[2]>-1&&p[2]<1);
            }''')
            check('tall narrow convoy framing', framed)

        for mode, button in [('free', None), ('tour', '#tourBtn'), ('job', '#jobStartBtn'), ('review', '#pilotReview summary')]:
            if button:
                await page.locator(button).evaluate("button => { button.click(); viewer.pause(); }")
                expanded_panel = '#attemptDownload' if mode == 'review' else f'#experience[data-mode="{mode}"] #experienceBody'
                expanded = await page.locator(expanded_panel).is_visible()
                check(f'{mode} expanded at {width}x{height}', expanded)
            problems = await page.evaluate('''() => {
              const issues=[],visible=e=>e.getClientRects().length&&!e.hidden;
              const buttons=[...document.querySelectorAll('button,#experience summary,.route-links a')].filter(visible);
              if(document.documentElement.scrollWidth>innerWidth)issues.push('page overflow');
              for(const b of buttons){
                const r=b.getBoundingClientRect(),container=b.closest('#stage,#experience,footer,aside');
                if(!container){issues.push((b.id||b.textContent)+' missing layout container');continue;}
                const p=container.getBoundingClientRect();
                if(r.left<-.5||r.right>innerWidth+.5||r.left<p.left-.5||r.right>p.right+.5||r.top<p.top-.5||r.bottom>p.bottom+.5)issues.push((b.id||b.textContent)+' clipped');
                if(innerWidth<=750&&(r.width<43.5||r.height<43.5))issues.push((b.id||b.textContent)+' target '+r.width+'x'+r.height);
              }
              for(let i=0;i<buttons.length;i++)for(let j=i+1;j<buttons.length;j++){
                const a=buttons[i].getBoundingClientRect(),b=buttons[j].getBoundingClientRect();
                if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5)issues.push('overlap '+buttons[i].textContent+'/'+buttons[j].textContent);
              }
              return issues;
            }''')
            check(f'{mode} layout {width}x{height}', not problems, problems)
            if mode == 'review':
                await page.locator('#pilotReview').evaluate('el=>{el.open=false;}')


async def startup(page, check):
    # Hold the optional light map until the first interactive frame.
    waiting, release = asyncio.Event(), asyncio.Event()
    requests = 0

    async def delay_light(route):
        nonlocal requests
        requests += 1
        waiting.set()
        await release.wait()
        await route.continue_()

    pattern = '**/warehouse-radiance.bin'
    await page.route(pattern, delay_light)
    try:
        await page.goto(URL, wait_until='domcontentloaded')
        await asyncio.wait_for(waiting.wait(), timeout=10)
        await page.wait_for_function('window.viewer?.ready')
        await page.locator('#pauseBtn').evaluate("button => button.click()")
        check('viewer is interactive while environment is pending',
              await page.evaluate("viewer.scene.environment === null && document.querySelector('#pauseBtn').getAttribute('aria-pressed') === 'true'"))
    finally:
        release.set()
    await page.wait_for_function('window.viewer?.scene.environment?.isTexture', timeout=30000)
    check('preload supplies one light-map request', requests == 1, requests)
    await page.unroute(pattern, delay_light)

    async def invalid_light(route):
        await route.fulfill(body=b'incomplete', content_type='application/octet-stream')

    await page.route(pattern, invalid_light)
    try:
        await ready(page)
        await page.wait_for_function('viewer.scene.children.some(light => light.isHemisphereLight)')
        check('invalid light map falls back to usable scene', await page.evaluate(
            "viewer.seekTransform(1); viewer.state.transform === 1 && document.querySelector('#err').hidden"))
    finally:
        await page.unroute(pattern, invalid_light)


async def controls(page, check):
    await page.set_viewport_size({'width': 390, 'height': 844})
    await page.evaluate('''() => {viewer.reset();viewer.seekTransform(1);viewer.resume();}''')
    brake = page.locator('[data-move="brake"]')
    check('independent brake exists', await brake.count() == 1)
    forward = page.locator('[data-move="forward"]')
    await forward.focus()
    await page.keyboard.down('Enter')
    try:
        await page.wait_for_function('Math.abs(viewer.motion.road.velocity)>.15', timeout=4000)
        moving = True
    except Exception:
        moving = False
    check('Enter holds a direction button', moving)
    await forward.dispatch_event('pointerdown', {'pointerId': 7, 'button': 0})
    await forward.dispatch_event('pointerup', {'pointerId': 7, 'button': 0})
    velocity = await page.evaluate('viewer.motion.road.velocity')
    await page.wait_for_timeout(180)
    check('pointer release does not cancel simultaneous keyboard hold', await page.evaluate('viewer.motion.road.velocity') > velocity)
    await page.keyboard.up('Enter')
    await forward.dispatch_event('pointerdown', {'pointerId': 8, 'button': 0})
    await forward.dispatch_event('pointercancel', {'pointerId': 8, 'button': 0})
    velocity = await page.evaluate('viewer.motion.road.velocity')
    await page.wait_for_timeout(180)
    check('pointer cancellation releases the pedal', await page.evaluate('viewer.motion.road.velocity') < velocity)
    await forward.dispatch_event('pointerdown', {'pointerId': 9, 'button': 0})
    await forward.dispatch_event('pointerleave', {'pointerId': 9, 'button': 0})
    check('uncaptured pointer leaving releases the pedal', not await forward.evaluate("b=>b.classList.contains('on')"))
    if await brake.count():
        await page.keyboard.down('KeyW')
        await page.wait_for_function('viewer.motion.road.velocity>.3', timeout=6000)
        await brake.focus()
        await page.keyboard.down('Space')
        await page.wait_for_timeout(500)
        check('button brake overrides forward pedal', await page.evaluate('Math.abs(viewer.motion.road.velocity)<.03'))
        await page.keyboard.up('Space')
        await page.keyboard.up('KeyW')
        await page.evaluate("dispatchEvent(new Event('blur'))")
        await page.wait_for_function('Math.abs(viewer.motion.road.velocity)<.001', timeout=6000)
        check('input clears on blur', True)
    pause = page.locator('#pauseBtn')
    check('visible pause control', await pause.count() == 1)
    if await pause.count():
        await pause.click()
        first = await page.evaluate('viewer.inspect().time')
        await page.wait_for_timeout(150)
        check('UI pause freezes simulation', await page.evaluate('viewer.inspect().time') == first)
        await pause.click()
        await page.wait_for_function('(t)=>viewer.inspect().time>t', arg=first)
        check('UI resume advances simulation', True)
    await page.evaluate('viewer.pause()')


async def rendering(page, check):
    from PIL import Image, ImageStat
    await page.set_viewport_size({'width': 1440, 'height': 900})
    await page.evaluate('''() => {viewer.pause();viewer.reset();viewer.seekTransform(1);viewer.step(0);}''')
    check('normal mode does not preserve buffer', not await page.evaluate('viewer.renderer.getContext().getContextAttributes().preserveDrawingBuffer'))
    data = await page.evaluate('''() => {viewer.step(0);return viewer.renderer.domElement.toDataURL('image/png').split(',')[1];}''')
    image = Image.open(io.BytesIO(base64.b64decode(data))).convert('RGB')
    check('synchronous production canvas capture is nonblank', max(ImageStat.Stat(image.resize((64, 64))).stddev) > 5)
    image.save(OUT / 'truck.png')
    await page.evaluate('''() => {const r=viewer.renderer,render=r.render.bind(r);window.__renders=0;r.render=(...args)=>{window.__renders++;return render(...args);};viewer.resume();}''')
    await page.wait_for_timeout(600)
    count = await page.evaluate('__renders')
    await page.wait_for_timeout(300)
    check('settled truck stops redundant renders', await page.evaluate('__renders') == count, {'start': count, 'end': await page.evaluate('__renders')})
    await page.locator('[data-road="hazards"]').click()
    await page.wait_for_timeout(180)
    check('hazards wake sleeping renderer', await page.evaluate('__renders') > count)
    await page.locator('[data-road="hazards"]').click()
    await page.evaluate('viewer.pause()')
    await page.wait_for_timeout(200)
    count = await page.evaluate('__renders')
    await page.wait_for_timeout(150)
    check('paused viewer stops redundant renders', await page.evaluate('__renders') == count)
    await page.evaluate('viewer.step(1/60)')
    check('explicit paused step still renders', await page.evaluate('__renders') == count + 1)
    time = await page.evaluate('viewer.inspect().time')
    await page.locator('[data-view="back"]').click()
    await page.wait_for_timeout(850)
    check('paused camera animation still completes', await page.evaluate('__renders') > count + 2 and await page.evaluate('viewer.inspect().time') == time)
    await page.evaluate('''() => {viewer.state.reducedMotion=true;viewer.reset({transform:1});viewer.step(0);}''')
    count = await page.evaluate('__renders')
    await page.evaluate('viewer.seekTransform(1)')
    check('seek renders synchronously even at same endpoint', await page.evaluate('__renders') == count + 1)
    await page.evaluate('''() => {viewer.reset({transform:1});viewer.step(0);window.__shadowBefore=viewer.renderStats.shadowUpdates;viewer.viewPreset('front',true);viewer.step(0);}''')
    check('camera-only preset reuses static shadow', await page.evaluate('viewer.renderStats.shadowUpdates===__shadowBefore'))
    await page.evaluate('''() => {viewer.resume();document.querySelector('[data-road="wipers"]').click();}''')
    await page.wait_for_timeout(240)
    await page.locator('[data-road="wipers"]').click()
    await page.wait_for_function('viewer.rig.mechanisms.wipers.every(w=>Math.abs(w.rotation.z)<1e-8)', timeout=5000)
    check('disabled wipers return to their parked pose', True)
    await page.wait_for_timeout(300)
    count = await page.evaluate('__renders')
    await page.wait_for_timeout(200)
    check('wiper return completes before renderer sleeps', await page.evaluate('__renders') == count)
    await page.evaluate('viewer.pause()')
    counts = await page.evaluate("""() => {
      const v=viewer;
      document.querySelector('#jobStartBtn').click();
      v.pause();v.seekTransform(1);v.step(0);
      const observer=new MutationObserver(()=>{});
      observer.observe(document.querySelector('#roadPanel'),{attributes:true,childList:true,subtree:true});
      const couplingStatus=v.freight.couplingStatus,update=v.scene.updateMatrixWorld;
      let samples=0,updates=0;
      v.freight.couplingStatus=function(){samples++;return couplingStatus();};
      v.scene.updateMatrixWorld=function(...args){updates++;return update.apply(this,args);};
      try {
        v.step(0);
        return {samples,updates,writes:observer.takeRecords().length};
      } finally {
        v.freight.couplingStatus=couplingStatus;
        v.scene.updateMatrixWorld=update;
        observer.disconnect();
      }
    }""")
    check('one matrix update and one coupling sample per stable job frame',
          counts['updates'] == counts['samples'] == 1, counts)
    check('stable driving controls avoid DOM writes', counts['writes'] == 0, counts)
    await ready(page, capture_url(URL))
    check('capture mode preserves buffer', await page.evaluate('viewer.renderer.getContext().getContextAttributes().preserveDrawingBuffer'))
    await page.evaluate('viewer.pause()')


async def main(sections):
    global OUT
    with TestOutput('MOTION_OUT', 'optimization') as output:
        OUT = output.path
        return await _run(sections)


async def _run(sections):
    from playwright.async_api import async_playwright
    results = []
    def check(name, passed, evidence=None):
        results.append({'name': name, 'passed': bool(passed), 'evidence': evidence})
        print(('PASS ' if passed else 'FAIL ') + name + (': ' + json.dumps(evidence, ensure_ascii=False) if evidence else ''), flush=True)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(**launch_options())
        try:
            page = await browser.new_page(viewport={'width': 1440, 'height': 900})
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            await ready(page)
            for name, run in [('layout', layout), ('controls', controls), ('render', rendering), ('startup', startup)]:
                if name in sections:
                    await run(page, check)
            check('no page errors', not errors, errors)
        finally:
            await browser.close()
    (OUT / 'optimization-report.json').write_text(json.dumps(results, ensure_ascii=False, indent=2) + '\n')
    return int(any(not row['passed'] for row in results))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--sections', default='layout,controls,render,startup')
    args = parser.parse_args()
    raise SystemExit(asyncio.run(main(args.sections.split(','))))
