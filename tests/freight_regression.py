"""Regression checks for lazy, identity-stable freight model construction."""
import asyncio

from playwright.async_api import async_playwright
from motion_contract import launch_options, ready


async def run():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(**launch_options())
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
            print('PASS: lazy freight build, stable group/array identities, reset reuse, and isolated robot partMap')
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(run())
