"""A sale-demo visitor can enter, complete a delivery and take the measured record."""
import asyncio
import csv
from pathlib import Path
from urllib.parse import urljoin

from playwright.async_api import async_playwright

from experience_ui_test import activate, controlled_frames, drive_to, phase, tick
from motion_contract import URL, launch_options, ready


async def run(url=URL):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(**launch_options())
        try:
            for mobile in (False, True):
                page = await browser.new_page(
                    viewport={'width': 390, 'height': 844} if mobile else {'width': 1440, 'height': 900},
                    has_touch=mobile, is_mobile=mobile)
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                try:
                    await ready(page, url)
                    await page.locator('.yard-demo-link').click()
                    await page.wait_for_function('window.viewer?.ready')
                    assert await phase(page) == 'pickup'
                    assert not await page.locator('#recordDownload').is_visible()
                    async with controlled_frames(page):
                        if mobile:
                            assert await page.locator('#roadPanel').evaluate('panel => panel.offsetHeight < 70')
                            assert await page.locator('[data-move="brake"]').is_visible()
                        await drive_to(page, -4, mobile)
                        await activate(page, '#freightBtn', mobile)
                        await tick(page, 25)
                        await drive_to(page, 20, mobile)
                        await tick(page, 15)
                        await activate(page, '#freightBtn', mobile)
                        await tick(page, 65)
                        assert await phase(page) == 'complete'
                        reading = await page.locator('#offsetReading').inner_text()
                        angle = await page.locator('#headingReading').inner_text()
                        async with page.expect_download() as event:
                            await page.locator('#recordDownload').click()
                        download = await event.value
                        assert download.suggested_filename.endswith('.csv')
                        with Path(await download.path()).open(encoding='utf-8-sig', newline='') as stream:
                            header, row = csv.reader(stream)
                        assert len(header) == len(row) == 8
                        assert row[6:] == ['2', '线内']
                        assert row[1] == '支腿已落地' and reading == row[2]+' m' and angle == row[4]+'°'
                        assert 0 <= float(row[2]) <= float(row[3]) and 0 <= float(row[4]) <= float(row[5])
                        await activate(page, '#jobRetryBtn', mobile)
                        assert await phase(page) == 'pickup'
                        assert await page.locator('#recordDownload').get_attribute('href') is None
                    await page.locator('#jobExitBtn').click()
                    await page.wait_for_url(urljoin(url, './'))
                    await page.wait_for_function('window.viewer?.ready')
                    assert await page.evaluate('viewer.experience.inspect().mode') == 'free'
                    assert not errors, errors
                    print(f'PASS {"touch" if mobile else "keyboard"} demo, delivery CSV, retry and exit', flush=True)
                finally:
                    await page.close()
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(run())
