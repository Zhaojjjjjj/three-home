"""Trusted touch input, viewport layout and cancellation on the production page."""
from playwright.sync_api import sync_playwright
from motion_contract import URL, launch_options


def center(pad, direction):
    r = pad.locator(f'[data-move="{direction}"]').bounding_box()
    return {'x':r['x']+r['width']/2, 'y':r['y']+r['height']/2}


def exercise(page, cdp):
    pad = page.locator('.pad')

    def touch(event, points):
        cdp.send('Input.dispatchTouchEvent', {
            'type':event,'touchPoints':[dict(id=i,**pos) for i,pos in points]})

    def held(*directions):
        page.wait_for_function(
            """wanted => JSON.stringify([...document.querySelectorAll('[data-move].on')]
              .map(b=>b.dataset.move).sort())===JSON.stringify(wanted)""",
            arg=sorted(directions), timeout=1200)

    for form in ('robot','truck'):
        page.evaluate("form=>{viewer.reset({transform:form==='truck'?1:0});viewer.resume()}", form)
        forward, left, right = [center(pad, d) for d in ('forward','left','right')]
        upper_left = {'x':left['x'],'y':forward['y']}
        upper_right = {'x':right['x'],'y':forward['y']}
        outside = {'x':right['x']+35,'y':forward['y']}
        if form == 'truck':
            gear = page.locator('#roadPanel').bounding_box()
            stage = page.locator('#stage').bounding_box()
            assert gear['y'] >= stage['y']+stage['height']-1 or gear['x'] >= stage['x']+stage['width']-1, 'equipment obscures the chassis'
            brake = center(page, 'brake')
            assert page.evaluate("p=>document.elementFromPoint(p.x,p.y)?.dataset.move==='brake'", brake), 'brake outside viewport'
        touch('touchStart', [(1,forward)])
        held('forward')
        touch('touchMove', [(1,upper_left)])
        held('forward','left')
        page.wait_for_function('viewer.root.rotation.y>.035 && viewer.root.position.z>.03')
        touch('touchMove', [(1,upper_right)])
        held('forward','right')
        touch('touchMove', [(1,outside)])
        held()
        touch('touchMove', [(1,right)])
        held('right')
        touch('touchEnd', [])
        held()

    touch('touchStart', [(1,forward)])
    touch('touchStart', [(1,forward),(2,left)])
    held('forward','left')
    touch('touchMove', [(1,upper_left),(2,left)])
    held('forward','left')
    touch('touchEnd', [(2,left)])
    held('forward','left')
    touch('touchCancel', [])
    held()
    touch('touchStart', [(1,forward)])
    page.evaluate('viewer.pause();viewer.resume()')
    touch('touchMove', [(1,upper_right)])
    held()
    touch('touchEnd', [])
    assert page.evaluate('window.scrollY') == 0


def main():
    with sync_playwright() as p:
        browser=p.chromium.launch(**launch_options())
        for width,height in ((390,844),(320,740),(844,390),(568,320)):
            page=browser.new_page(viewport={'width':width,'height':height}, is_mobile=True,
                                  has_touch=True,device_scale_factor=3)
            page.goto(URL)
            page.wait_for_function('window.viewer?.ready')
            stage=page.locator('#stage').bounding_box()
            pad=page.locator('.pad').bounding_box()
            assert stage['y']+stage['height']<=height+1 and pad['y']+pad['height']<=height+1, (width,height,stage,pad)
            assert min(page.locator('.pad .up').bounding_box()[k] for k in ('height','width'))>=44
            page.locator('#transformBtn').tap()
            page.wait_for_function('viewer.state.transform>.05')
            assert page.locator('#stage').bounding_box()==stage, 'viewport resized during fold'
            exercise(page,page.context.new_cdp_session(page))
            print(f'PASS {width}x{height} stable stage, reachable controls, one- and two-finger steering and cancellation')
            page.close()
        browser.close()


if __name__=='__main__':
    main()
