"""Exercise the tractor through the same switches, rig and motion used by the viewer."""
import asyncio
import os

from playwright.async_api import async_playwright
from motion_contract import launch_options, ready
from qa_output import TestOutput

OUT = None


async def check():
    global OUT
    with TestOutput('FILM_OUT', 'road') as output:
        OUT = output.path
        await _check()


async def _check():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(**launch_options())
        try:
            page = await browser.new_page(viewport={'width': 1440, 'height': 900})
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            await ready(page)
            await page.evaluate('viewer.pause(); viewer.reset({transform:1})')
            for name in ('车灯', '双闪', '雨刷'):
                assert await page.get_by_role('button', name=name, exact=True).count() == 1, '缺少车辆操作：' + name
            lamp = page.get_by_role('button', name='车灯', exact=True)
            intensity = await page.evaluate('viewer.materials.lamp.emissiveIntensity')
            await lamp.click()
            await page.evaluate('viewer.step(.04)')
            assert await page.evaluate('viewer.materials.lamp.emissiveIntensity') != intensity
            await page.get_by_role('button', name='双闪', exact=True).click()
            await page.get_by_role('button', name='雨刷', exact=True).click()
            observed = await page.evaluate('''() => {
              const {mechanisms,wheels}=viewer.rig;
              const sample=()=>({blink:viewer.materials.signalL.emissiveIntensity===viewer.materials.signalR.emissiveIntensity?viewer.materials.signalL.emissiveIntensity:null,
                wiper:mechanisms.wipers[0].rotation.z,angle:mechanisms.steering[0].rotation.y,
                roll:wheels[0].rotation.x, yaw:viewer.root.rotation.y, speed:viewer.inspect().velocity, brake:viewer.materials.tail.emissiveIntensity});
              const stationary=sample(), parked=[];
              for(let frame=0;frame<24;frame++){viewer.step(.05,{left:true});parked.push(sample());}
              for(let frame=0;frame<25;frame++)viewer.step(.05,{left:true,forward:true});
              const moving=sample(); viewer.step(.05,{back:true}); const braking=sample();
              for(let frame=0;frame<65;frame++)viewer.step(.05,{back:true,left:true});
              return {stationary,parked,moving,braking,reverse:sample()};
            }''')
            stationary, parked = observed['stationary'], observed['parked']
            assert all(abs(frame['yaw'] - stationary['yaw']) < .001 for frame in parked), '原地转向时车身不应旋转'
            assert len({round(frame['blink'], 1) for frame in parked}) > 1
            assert max(abs(frame['wiper']) for frame in parked) > .65
            assert abs(parked[-1]['angle']) > .2
            moving, braking, reverse = (observed[key] for key in ('moving', 'braking', 'reverse'))
            assert moving['speed'] > .5 and moving['yaw'] > .04 and abs(moving['roll']) > 1
            assert .01 < braking['speed'] < moving['speed'] and braking['brake'] > moving['brake']
            assert reverse['speed'] < -.2 and reverse['yaw'] < moving['yaw']
            await page.get_by_role('button', name='雨刷', exact=True).click()
            assert await page.evaluate('''()=>{for(let i=0;i<40;i++)viewer.step(.05);return viewer.rig.mechanisms.wipers.every(p=>Math.abs(p.rotation.z)<.001)}''')
            await page.get_by_role('button', name='驾驶室', exact=True).click()
            assert await page.evaluate('viewer.state.view') == 'head'
            await page.locator('#transformBtn').click()
            await page.evaluate('''() => {for(let i=0;i<140;i++)viewer.step(.05)}''')
            assert await page.evaluate('viewer.state.mode') == 'robot'
            assert not await lamp.is_visible()
            for pedal in ('forward', 'back'):
                handoff = await page.evaluate('''pedal => {
                  const v=viewer,dt=1/60;
                  v.reset({transform:1});
                  for(let i=0;i<150;i++)v.motion.update(dt,{[pedal]:true,left:true});
                  const position=v.root.position.clone(),initial=Math.abs(v.motion.road.velocity);
                  v.setTransformTarget(0);v.step(dt);
                  const braking={speed:Math.abs(v.motion.road.velocity),progress:v.state.transform,
                    travel:position.distanceTo(v.root.position),tail:v.materials.tail.emissiveIntensity};
                  v.setTransformTarget(1);v.step(dt,{[pedal]:true});
                  const resumed=v.state.transform===1&&!v.motion.road.braking&&Math.abs(v.motion.road.velocity)>braking.speed;
                  v.setTransformTarget(0);
                  let lastSpeed,lastSteer,frames=0;
                  while(v.state.transform===1&&frames++<180){
                    lastSpeed=v.motion.road.velocity;lastSteer=v.motion.road.steer;
                    v.motion.update(dt,{[pedal]:true,left:true});
                  }
                  return {initial,braking,resumed,progress:v.state.transform,lastSpeed,lastSteer,frames};
                }''', pedal)
                braking = handoff['braking']
                assert 0 < braking['speed'] < handoff['initial'] and braking['travel'] > 0, handoff
                assert braking['progress'] == 1 and braking['tail'] > 4 and handoff['resumed'], handoff
                assert 0 < handoff['progress'] < 1 and handoff['lastSpeed'] == 0 and abs(handoff['lastSteer']) <= .002, handoff
            assert not errors, errors
            if os.environ.get('FILM_OUT'):
                output = OUT
                for width,height,mode,view,name in ((1440,900,0,'overall','robot'),(1440,900,0,'back','back'),(1440,900,0,'head','portrait'),(1440,900,1,'overall','tractor'),(1440,900,1,'side','profile'),(1440,900,1,'head','cab'),(390,844,0,'overall','mobile-robot'),(390,844,1,'overall','mobile-tractor')):
                    await page.set_viewport_size({'width':width,'height':height})
                    await page.evaluate('([transform,view])=>viewer.reset({transform,view})', [mode,view])
                    await page.screenshot(path=str(output/(name+'.jpg')), type='jpeg', quality=90)
        finally:
            await browser.close()
    print('PASS — road controls, instruments, steering, wheel roll, braking, reverse gear, parking and mode change')


if __name__ == '__main__':
    asyncio.run(check())
