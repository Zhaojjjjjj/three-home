"""Exercise the documented static deployment in an isolated directory."""
import argparse
import asyncio
import functools
import hashlib
import json
import shutil
import subprocess
import tempfile
import threading
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.async_api import async_playwright
from motion_contract import launch_options, ready
from pilot_test import fallback
from yard_demo_test import run as delivery

ROOT = Path(__file__).resolve().parents[1]
FILES = ('index.html', 'styles.css', 'favicon.svg', '.nojekyll')
FOLDERS = ('assets', 'vendor', 'src')
CONTROL_CLICK_TIMEOUT_MS = 30_000


async def click_release_control(page, selector):
    await page.locator(selector).click(timeout=CONTROL_CLICK_TIMEOUT_MS)


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def stage(target):
    for name in FILES:
        shutil.copy2(ROOT / name, target / name)
    for name in FOLDERS:
        shutil.copytree(ROOT / name, target / name)
    digest = hashlib.sha256()
    for path in sorted(target.rglob('*')):
        if path.is_file():
            digest.update(str(path.relative_to(target)).encode() + b'\0')
            digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


async def check(url, passed):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(**launch_options())
        try:
            page = await browser.new_page(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
            await ready(page, url)
            assert await page.evaluate('viewer.renderStats.renders > 0')
            for endpoint in (1, 0):
                await click_release_control(page, '#transformBtn')
                await page.wait_for_function('t => viewer.state.transform === t', arg=endpoint, timeout=60000)
            passed.append('首页首帧和双向变形')
            await page.close()
            for suffix, asset in [('', 'transform-side'), ('?demo=yard', 'straight'), ('?demo=yard&route=turn', 'turn')]:
                await fallback(browser, suffix, f'assets/demos/{asset}.mp4', url)
                passed.append(f'{asset} 备用影片播放与重载')
        finally:
            await browser.close()
    await delivery(url)
    passed.append('键盘和触屏直线交付、CSV、重试和退出')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path, help='保存本次验收的 JSON')
    args = parser.parse_args()
    def git(*command):
        return subprocess.check_output(['git', *command], cwd=ROOT, text=True).strip()
    report = dict(commit=git('rev-parse', 'HEAD'), dirty=bool(git('status', '--porcelain')),
                  startedAt=datetime.now(timezone.utc).isoformat(), passed=[], success=False)
    try:
        with tempfile.TemporaryDirectory() as folder:
            report['deploymentSha256'] = stage(Path(folder))
            handler = functools.partial(QuietHandler, directory=folder)
            with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    asyncio.run(check(f'http://127.0.0.1:{server.server_port}/', report['passed']))
                    report['success'] = True
                finally:
                    server.shutdown()
                    thread.join()
    except Exception as error:
        report['error'] = f'{type(error).__name__}: {error}'
        raise
    finally:
        result = json.dumps(report, ensure_ascii=False, indent=2)
        print(result, flush=True)
        if args.report:
            args.report.write_text(result + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
