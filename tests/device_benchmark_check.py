"""Verify on-device sampling and export using a labelled desktop smoke run."""
import asyncio
import json
from pathlib import Path

from playwright.async_api import async_playwright
from motion_contract import URL, launch_options, ready


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(**launch_options())
        try:
            page = await browser.new_page()
            await ready(page)
            assert await page.locator('#benchmark').count() == 0
            await ready(page, URL + '?benchmark=1')
            panel = page.locator('#benchmark')
            await panel.get_by_label('设备型号').fill('桌面 Chrome 流程验证')
            button = panel.get_by_role('button')
            await button.click()
            await page.wait_for_function('viewer.state.transform > 0')
            await page.keyboard.press('Escape')
            await button.wait_for()
            assert await button.is_enabled() and not await panel.get_by_role('link').is_visible()
            assert '采样中断' in await panel.get_by_role('status').inner_text()
            await button.click()
            link = panel.get_by_role('link')
            await link.wait_for(timeout=180000)
            async with page.expect_download() as event:
                await link.click()
            data = json.loads(Path(await (await event.value).path()).read_text())
            assert data['device'] == '桌面 Chrome 流程验证' and data['readyMs'] > 0
            assert [r['scene'] for r in data['samples']] == ['fold', 'walk-turn', 'convoy'] * 3
            assert all(r['intervals'] > 0 and r['p95Ms'] > 0 for r in data['samples'])
            print('PASS production frame sampling, three rounds, desktop-labelled JSON', flush=True)
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
