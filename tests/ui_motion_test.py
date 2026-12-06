"""Browser regressions for action-button movement and stable ground references."""
import asyncio
import math

from playwright.async_api import async_playwright
from motion_contract import launch_options, ready


async def check_button_drive(page):
    await ready(page)
    result = await page.evaluate('''async () => {
      const v=viewer,canvas=document.querySelector('canvas');
      const originalRender=v.renderer.render;
      const originalRaf=window.requestAnimationFrame;
      const originalCancel=window.cancelAnimationFrame;
      const initialHint=document.querySelector('#modeHint').textContent;
      v.pause();v.reset({action:'idle',view:'side'});v.renderer.render=()=>{};
      await new Promise(resolve=>{let frames=0;const settle=()=>{
        if(++frames===6)resolve();else originalRaf(settle);
      };originalRaf(settle);});
      const queued=[];let now=performance.now();
      window.requestAnimationFrame=callback=>{queued.push(callback);return queued.length;};
      window.cancelAnimationFrame=()=>{};
      const tick=count=>{for(let i=0;i<count;i++){
        const callback=queued.shift();if(!callback)throw new Error('viewer did not schedule the next frame');
        now+=50;callback(now);
      }};
      try {
        v.resume();
        const startWalk=v.root.position.toArray();
        document.querySelector('[data-action="walk"]').click();tick(60);
        const walked=v.root.position.toArray(),walkHint=document.querySelector('#modeHint').textContent;
        document.querySelector('[data-action="idle"]').click();tick(60);
        const stopped=v.root.position.toArray(),idleVelocity=v.motion.inspect().velocity;
        document.querySelector('[data-action="run"]').click();tick(60);
        const ran=v.root.position.toArray(),runHint=document.querySelector('#modeHint').textContent;
        canvas.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyS',key:'s',bubbles:true,cancelable:true}));tick(80);
        const backed=v.root.position.toArray();
        canvas.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyS',key:'s',bubbles:true,cancelable:true}));tick(60);
        const released=v.root.position.toArray(),releaseVelocity=v.motion.inspect().velocity;
        tick(30);const settled=v.root.position.toArray();
        return {initialHint,walkHint,runHint,startWalk,walked,stopped,idleVelocity,ran,backed,released,releaseVelocity,settled};
      } finally {
        v.pause();
        window.requestAnimationFrame=originalRaf;
        window.cancelAnimationFrame=originalCancel;
        const callback=queued.shift();
        if(callback)callback(now);
        v.renderer.render=originalRender;
      }
    }''')
    walked_distance = math.dist(result['startWalk'], result['walked'])
    if walked_distance <= .3 or result['walked'][2] <= result['startWalk'][2] + .25:
        raise AssertionError(f'walk button should advance along the forward axis: {result}')
    for label in ('initialHint','walkHint','runHint'):
        if '持续前进' not in result[label] or '方向键接管' not in result[label] or '原地预览' in result[label]:
            raise AssertionError(f'UI copy must distinguish automatic movement from stationary API previews: {label}={result[label]!r}')
    if abs(result['idleVelocity']) >= .01:
        raise AssertionError(f'idle should release automatic movement: {result}')
    if math.dist(result['stopped'], result['ran']) <= .3 or result['ran'][2] <= result['stopped'][2] + .25:
        raise AssertionError(f'run button should advance along the forward axis: {result}')
    if result['backed'][2] >= result['ran'][2] - .08:
        raise AssertionError(f'manual back input should take over from automatic run: {result}')
    if abs(result['releaseVelocity']) >= .01 or math.dist(result['released'], result['settled']) > .002:
        raise AssertionError(f'automatic run must not resume after manual input is released: {result}')


async def check_input_boundaries(page):
    result = await page.evaluate('''async () => {
      const v=viewer,canvas=document.querySelector('canvas');
      const originalRender=v.renderer.render;
      const originalRaf=window.requestAnimationFrame;
      const originalCancel=window.cancelAnimationFrame;
      v.renderer.render=()=>{};
      const queued=[];let now=performance.now();
      window.requestAnimationFrame=callback=>{queued.push(callback);return queued.length;};
      window.cancelAnimationFrame=()=>{};
      const tick=count=>{for(let i=0;i<count;i++){
        const callback=queued.shift();if(!callback)throw new Error('viewer did not schedule the next frame');
        now+=50;callback(now);
      }};
      const settle=count=>{for(let i=0;i<count;i++){
        const callback=queued.shift();if(!callback)break;
        now+=50;callback(now);
      }};
      const distance=(a,b)=>Math.hypot(...a.map((value,index)=>value-b[index]));
      const idle=()=>{
        v.pause();v.reset({action:'idle',view:'side'});tick(1);v.resume();tick(10);
      };
      try {
        idle();
        document.querySelector('[data-action="walk"]').click();tick(30);
        v.pause();const paused=v.root.position.toArray();v.resume();tick(60);
        const pauseSettled=v.root.position.toArray();tick(30);
        const pauseStable=distance(pauseSettled,v.root.position.toArray());

        idle();
        document.querySelector('[data-action="walk"]').click();tick(30);
        window.dispatchEvent(new Event('blur'));tick(60);const blurSettled=v.root.position.toArray();tick(30);
        const blurStable=distance(blurSettled,v.root.position.toArray());

        idle();
        document.querySelector('[data-action="walk"]').click();tick(30);
        v.reset({action:'walk',view:'side'});tick(60);
        const resetPosition=v.root.position.toArray();tick(30);
        const resetStable=distance(resetPosition,v.root.position.toArray());

        idle();
        document.querySelector('[data-action="walk"]').click();tick(20);
        v.setTransformTarget(1);const transformStart=v.root.position.toArray();
        tick(120);const transformEnd=v.root.position.toArray();tick(30);
        const transformStable=distance(transformEnd,v.root.position.toArray());
        const transformProgress=v.inspect().progress;

        idle();
        const followBefore=v.camera.position.toArray();
        document.querySelector('#followBtn').click();
        canvas.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',key:'w',bubbles:true,cancelable:true}));
        tick(60);
        canvas.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW',key:'w',bubbles:true,cancelable:true}));
        tick(60);
        const followAfter=v.camera.position.toArray(),followRoot=v.root.position.toArray();

        idle();
        v.pause();tick(1);
        document.querySelector('[data-action="walk"]').click();tick(1);
        v.resume();tick(60);
        const pausedSelectionTravel=v.root.position.length();

        idle();
        canvas.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyS',key:'s',bubbles:true,cancelable:true}));tick(20);
        document.querySelector('[data-action="run"]').click();tick(20);
        canvas.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyS',key:'s',bubbles:true,cancelable:true}));tick(60);
        const preheldSettled=v.root.position.toArray();tick(30);
        const preheldStable=distance(preheldSettled,v.root.position.toArray());

        idle();
        document.querySelector('[data-action="walk"]').click();tick(20);
        v.seekTransform(1);const seekStart=v.root.position.toArray();settle(40);
        const seekTravel=distance(seekStart,v.root.position.toArray());

        const gestureStable={};
        for(const gesture of ['wave','punch']){
          idle();
          document.querySelector('[data-action="walk"]').click();tick(20);
          document.querySelector(`[data-action="${gesture}"]`).click();tick(80);
          const position=v.root.position.toArray();tick(30);
          gestureStable[gesture]=distance(position,v.root.position.toArray());
        }

        const gestureHandoffs=[];
        for(const gesture of ['wave','punch'])for(const move of ['walk','run']){
          idle();
          document.querySelector(`[data-action="${gesture}"]`).click();tick(16);
          document.querySelector(`[data-action="${move}"]`).click();
          const start=v.root.position.toArray();let travelBeforeGait=0;
          for(let i=0;i<160;i++){
            tick(1);
            if(v.inspect().gaitBlend<.0001)travelBeforeGait=Math.max(travelBeforeGait,distance(start,v.root.position.toArray()));
          }
          gestureHandoffs.push({gesture,move,travelBeforeGait,
            travel:distance(start,v.root.position.toArray()),gaitBlend:v.inspect().gaitBlend});
        }

        idle();
        document.querySelector('[data-action="walk"]').click();tick(20);
        v.setAction('run');tick(60);const programmaticPosition=v.root.position.toArray();tick(30);
        const programmaticStable=distance(programmaticPosition,v.root.position.toArray());

        idle();
        document.querySelector('[data-action="walk"]').click();tick(20);
        const pedal=document.querySelector('[data-move="left"]');
        pedal.dispatchEvent(new PointerEvent('pointerdown',{pointerId:11,button:0}));tick(20);
        pedal.dispatchEvent(new PointerEvent('pointercancel',{pointerId:11,button:0}));tick(60);
        const pointerPosition=v.root.position.toArray();tick(30);
        const pointerStable=distance(pointerPosition,v.root.position.toArray());

        idle();
        document.querySelector('[data-action="walk"]').click();tick(20);
        const hiddenDescriptor=Object.getOwnPropertyDescriptor(document,'hidden');
        try {
          Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
          document.dispatchEvent(new Event('visibilitychange'));settle(1);
        } finally {
          if(hiddenDescriptor)Object.defineProperty(document,'hidden',hiddenDescriptor);
          else delete document.hidden;
          document.dispatchEvent(new Event('visibilitychange'));
        }
        tick(60);const visiblePosition=v.root.position.toArray();tick(30);
        const visibilityStable=distance(visiblePosition,v.root.position.toArray());

        idle();
        const followDriveStart=v.root.position.toArray(),followCameraStart=v.camera.position.toArray();
        document.querySelector('[data-action="walk"]').click();tick(60);
        const followRootDelta=v.root.position.toArray().map((x,i)=>x-followDriveStart[i]);
        const followCameraDelta=v.camera.position.toArray().map((x,i)=>x-followCameraStart[i]);
        const followError=distance(followRootDelta,followCameraDelta);

        idle();
        document.querySelector('[data-action="walk"]').click();tick(20);
        if(!v.freight.toggle())throw new Error('real freight rig did not attach');
        v.freight.open=true;v.freight.update(2);
        if(!v.freight.driveLocked)throw new Error('open attached freight must lock driving');
        tick(60);const lockedRoot=v.root.position.toArray();
        v.freight.open=false;v.freight.update(2);
        if(v.freight.driveLocked)throw new Error('closed attached freight should release the drive lock');
        tick(60);const unlockedRoot=v.root.position.toArray();tick(30);
        const lockStable=distance(unlockedRoot,v.root.position.toArray());
        v.freight.reset();
        v.reset();
        return {paused, pauseStable, blurStable, resetStable, transformStart, transformEnd,
          transformStable, transformProgress, followBefore, followAfter, followRoot, lockStable,
          pausedSelectionTravel,preheldStable,seekTravel,gestureStable,programmaticStable,
          pointerStable,visibilityStable,followError,followRootDelta,gestureHandoffs};
      } finally {
        v.pause();
        window.requestAnimationFrame=originalRaf;
        window.cancelAnimationFrame=originalCancel;
        const callback=queued.shift();
        if(callback)callback(now);
        v.renderer.render=originalRender;
      }
    }''')
    unstable = {key: result[key] for key in ('pauseStable','blurStable','resetStable',
                'transformStable','lockStable','pausedSelectionTravel','preheldStable','seekTravel',
                'programmaticStable','pointerStable','visibilityStable') if result[key] > .002}
    unstable.update({key: value for key, value in result['gestureStable'].items() if value > .002})
    if unstable:
        raise AssertionError(f'cancelled input must not leave automatic drive: {unstable}')
    if math.dist([0,0,0],result['followRootDelta']) <= .3 or result['followError'] > .002:
        raise AssertionError(f'follow-on camera should track actual button-driven root travel: {result}')
    for handoff in result['gestureHandoffs']:
        if handoff['gaitBlend'] < .5 or handoff['travel'] <= .3 or handoff['travelBeforeGait'] > .002:
            raise AssertionError(f'gesture-to-movement buttons must recover before auto-driving and enter a real gait: {handoff}')
    if result['transformProgress'] <= .25:
        raise AssertionError(f'transform cancellation did not start a transform: {result}')
    if math.dist(result['followBefore'],result['followAfter']) > .002:
        raise AssertionError(f'camera follow-off should keep a world-fixed camera during manual drive: {result}')
    if math.dist([0,0,0],result['followRoot']) <= .3:
        raise AssertionError(f'manual drive should still move the root with follow disabled: {result}')


async def check_low_level_preview(page):
    await page.evaluate("viewer.pause();viewer.reset({action:'walk',view:'side'})")
    initial = await page.evaluate('viewer.root.position.toArray()')
    await page.evaluate('''() => {for(let i=0;i<120;i++)viewer.step(1/60,{})}''')
    final = await page.evaluate('viewer.root.position.toArray()')
    if math.dist(initial, final) > .002:
        raise AssertionError(f'low-level walk preview unexpectedly moved the root: {initial} -> {final}')


async def check_world_floor(page):
    result = await page.evaluate('''() => {
      const v=viewer,floor=v.scene.getObjectByName('world-floor');
      if(!floor)return {present:false};
      v.pause();v.reset({view:'side'});v.scene.updateMatrixWorld(true);
      const geometry=floor.geometry,material=floor.material,texture=material.map;
      const textureMatrix=texture.matrix.elements.slice(),offset=texture.offset.toArray();
      const structure=v.scene.getObjectByName('hangar-structure');
      const instances=structure ? structure.children.map(o=>({o,count:o.count,geometry:o.geometry,material:o.material})) : [];
      const inventory=[];v.scene.traverse(o=>inventory.push(o));
      const render=v.renderer.render;v.renderer.render=()=>{};
      try {
        v.setAction('run');
        for(let i=0;i<640;i++)v.step(.05,{forward:true});
      } finally {v.renderer.render=render;}
      v.scene.updateMatrixWorld(true);
      const after=[];v.scene.traverse(o=>after.push(o));
      const floorPosition=floor.getWorldPosition(new v.THREE.Vector3()).toArray();
      const camera=v.camera.getWorldPosition(new v.THREE.Vector3()).toArray();
      const floorCameraDistance=Math.hypot(floorPosition[0]-camera[0],floorPosition[2]-camera[2]);
      return {present:true,visible:floor.visible,receiveShadow:floor.receiveShadow,
        materialVisible:floor.material.visible!==false,transparent:!!floor.material.transparent,
        floorPosition,camera,floorCameraDistance,travel:v.root.position.length(),
        hasBackdrop:!!v.scene.getObjectByName('panorama-backdrop'),
        sameObjects:inventory.length===after.length&&inventory.every((o,i)=>o===after[i]),
        sameResources:floor.geometry===geometry&&floor.material===material&&material.map===texture,
        sameInstances:instances.length===5&&instances.every((item,i)=>{
          const current=structure.children[i];
          return current===item.o&&current.count===item.count&&current.geometry===item.geometry&&current.material===item.material;
        }),
        textureDelta:Math.max(...textureMatrix.map((x,i)=>Math.abs(x-texture.matrix.elements[i])),
          ...offset.map((x,i)=>Math.abs(x-texture.offset.toArray()[i]))),
        instanceMatrices:instances.map(item=>{const matrix=new v.THREE.Matrix4();item.o.getMatrixAt(0,matrix);return matrix.elements.every(Number.isFinite);})};
    }''')
    if not result.get('present'):
        raise AssertionError('scene must expose a named visible world-floor')
    if not result['visible'] or not result['receiveShadow'] or not result['materialVisible'] or result['transparent']:
        raise AssertionError(f'world-floor must visibly receive shadows: {result}')
    if abs(result['floorPosition'][1]) > 1e-6 or result['floorCameraDistance'] > 16:
        raise AssertionError(f'world-floor coverage must remain centered at world y=0: {result}')
    if result['travel'] <= 26 or result['hasBackdrop']:
        raise AssertionError(f'long travel must use world-space hangar geometry, not a centered photo: {result}')
    if not result['sameObjects'] or not result['sameResources'] or not result['sameInstances'] or result['textureDelta'] > 1e-8 or not all(result['instanceMatrices']):
        raise AssertionError(f'long travel must preserve ground resources and hangar instances: {result}')


async def main():
    async with async_playwright() as playwright:
        options = launch_options()
        options['args'].extend(['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        browser = await playwright.chromium.launch(**options)
        try:
            page = await browser.new_page(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            failures = []
            for name, check in (('action buttons', check_button_drive),
                                ('input boundaries', check_input_boundaries),
                                ('low-level preview', check_low_level_preview),
                                ('world floor', check_world_floor)):
                try:
                    await check(page)
                    print(f'PASS: {name}')
                except Exception as error:
                    failures.append(f'{name}: {type(error).__name__}: {error}')
                    print(f'FAIL: {failures[-1]}', flush=True)
            if errors:
                failures.append(f'browser errors: {errors}')
            if failures:
                raise AssertionError('\\n'.join(failures))
            print('PASS: button-driven movement, manual handoff, stationary preview and world-floor contracts')
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
