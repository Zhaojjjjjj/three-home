"""Measure the production animation loop in touch Chrome. Results depend on hardware.

VIEWER_URL and CHROME follow motion_contract.py. Optional --cpu models a slower
main thread. It does not emulate a phone GPU or thermal throttling.
"""
import argparse
import json
import math

from playwright.sync_api import sync_playwright
from motion_contract import URL, launch_options


def measure(page, scene, seconds=4.5):
    page.evaluate("""scene=>{
      const v=viewer;
      v.pause(); v.reset({view:'side',transform:scene==='drive'?1:0});
      window.samples={interval:[],work:[],rootPasses:0};
      v.resume();
      if(scene==='fold')v.setTransformTarget(1);
      else for(const code of ['KeyW','KeyA'])document.body.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true}));
    }""", scene)
    if scene == 'fold':
        page.wait_for_function('viewer.state.transform===1', timeout=30000)
    else:
        page.wait_for_timeout(seconds * 1000)
    result = page.evaluate("""scene=>{
      const result=samples;
      window.samples=null;
      if(scene!=='fold' && Math.abs(viewer.root.rotation.y)<.2)throw Error('actor did not turn');
      viewer.pause();
      return result;
    }""", scene)
    frames = result['interval']
    if len(frames) < 20:
        raise AssertionError(f'{scene} produced only {len(frames)} intervals')

    def p95(values):
        return round(sorted(values)[math.ceil(len(values)*.95)-1], 1)

    return dict(frames=len(frames), durationMs=round(sum(frames), 1), intervalP95=p95(frames), workP95=p95(result['work']),
                over33=sum(t > 33.5 for t in frames), over50=sum(t > 50.5 for t in frames),
                rootPassesPerFrame=round(result['rootPasses']/len(result['work']), 1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cpu', type=int, default=1)
    parser.add_argument('--rounds', type=int, default=2)
    parser.add_argument('--seconds', type=float, default=4.5, help='walk/drive sample duration; increase for slow software renderers')
    args = parser.parse_args()
    if not math.isfinite(args.seconds) or args.seconds <= 0:
        parser.error('--seconds must be finite and positive')
    with sync_playwright() as p:
        browser = p.chromium.launch(**launch_options())
        page = browser.new_page(viewport={'width':390,'height':844}, is_mobile=True,
                                has_touch=True, device_scale_factor=3)
        page.add_init_script("""{
          const raf=window.requestAnimationFrame.bind(window);
          window.requestAnimationFrame=fn=>raf(now=>{
            const sample=window.samples;
            if(!sample || fn.name!=='frame')return fn(now);
            if(sample.last!==undefined)sample.interval.push(now-sample.last);
            sample.last=now;
            const start=performance.now();fn(now);sample.work.push(performance.now()-start);
          });
        }""")
        page.goto(URL)
        page.wait_for_function('window.viewer?.ready && (viewer.scene.environment || viewer.scene.children.some(o=>o.isHemisphereLight))')
        page.evaluate("""()=>{
          const root=viewer.root, update=root.updateMatrixWorld;
          root.updateMatrixWorld=function(...args){if(window.samples)samples.rootPasses++;return update.apply(this,args);};
        }""")
        page.context.new_cdp_session(page).send('Emulation.setCPUThrottlingRate', {'rate':args.cpu})
        for i in range(args.rounds):
            for scene in ('fold','walk','drive'):
                print(json.dumps(dict(round=i+1,scene=scene,cpu=args.cpu,sampleSeconds=args.seconds,
                                      **measure(page,scene,seconds=args.seconds))),flush=True)
        browser.close()


if __name__ == '__main__':
    main()
