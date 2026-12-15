"""Unit tests for deterministic browser settings in CI."""
import os
import unittest
from unittest.mock import patch

from playwright.async_api import TimeoutError as PlaywrightTimeoutError

from motion_contract import launch_options, press, ready
import release_check


class FakeKeyboard:
    def __init__(self, events):
        self.events = events

    async def down(self, key):
        self.events.append(('down', key))

    async def up(self, key):
        self.events.append(('up', key))


class FakePressPage:
    def __init__(self, wait_error=None):
        self.events = []
        self.keyboard = FakeKeyboard(self.events)
        self.wait_error = wait_error

    async def wait_for_function(self, predicate, **options):
        self.events.append(('condition', predicate, options))
        if self.wait_error:
            raise self.wait_error

    async def wait_for_timeout(self, milliseconds):
        self.events.append(('delay', milliseconds))


class PressConditionTest(unittest.IsolatedAsyncioTestCase):
    async def test_press_waits_for_state_change_before_releasing_key(self):
        page = FakePressPage()
        predicate = 'movement reached expected distance'
        await press(page, 'w', milliseconds=2000, until=predicate, arg={'origin': 0})

        self.assertEqual(page.events[0], ('down', 'w'))
        self.assertEqual(page.events[1], ('condition', predicate, {'arg': {'origin': 0}, 'timeout': 2000}))
        self.assertEqual(page.events[2], ('up', 'w'))

    async def test_press_releases_key_when_condition_times_out(self):
        page = FakePressPage(PlaywrightTimeoutError('not reached'))
        await press(page, 'w', milliseconds=2000, until='movement reached')

        self.assertIn(('up', 'w'), page.events)


    async def test_press_propagates_unexpected_errors_after_releasing_key(self):
        page = FakePressPage(RuntimeError('browser disconnected'))
        with self.assertRaisesRegex(RuntimeError, 'browser disconnected'):
            await press(page, 'w', milliseconds=2000, until='movement reached')
        self.assertIn(('up', 'w'), page.events)

    async def test_press_keeps_legacy_timed_input(self):
        page = FakePressPage()
        await press(page, 's', milliseconds=450)
        self.assertEqual(page.events, [('down', 's'), ('delay', 450), ('up', 's'), ('delay', 120)])


class CIEnvironmentTest(unittest.TestCase):
    def test_ci_launch_options_enable_swiftshader_and_use_playwright_chromium(self):
        with patch.dict(os.environ, {'CI': 'true'}, clear=True):
            options = launch_options()

        self.assertIn('--no-sandbox', options['args'])
        self.assertIn('--use-gl=angle', options['args'])
        self.assertIn('--use-angle=swiftshader', options['args'])
        self.assertIn('--enable-unsafe-swiftshader', options['args'])
        self.assertNotIn('executable_path', options)

    def test_local_launch_options_keep_existing_chrome_default(self):
        with patch.dict(os.environ, {}, clear=True):
            options = launch_options()

        self.assertEqual(options['args'], ['--no-sandbox'])
        self.assertEqual(options['executable_path'], '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')


class FakeLocator:
    def __init__(self):
        self.click_options = None

    async def click(self, **options):
        self.click_options = options


class FakePage:
    def __init__(self):
        self.requested_selector = None
        self.target = FakeLocator()

    def locator(self, selector):
        self.requested_selector = selector
        return self.target


class FakeReadyPage:
    def __init__(self):
        self.default_timeout = None

    def set_default_timeout(self, timeout):
        self.default_timeout = timeout

    async def goto(self, url, **options):
        pass

    async def wait_for_function(self, expression, **options):
        pass

    async def evaluate(self, expression):
        return {'ok': True}


class ReadyTimeoutTest(unittest.IsolatedAsyncioTestCase):
    async def test_ci_ready_uses_a_software_rendering_safe_action_timeout(self):
        with patch.dict(os.environ, {'CI': 'true'}, clear=True):
            page = FakeReadyPage()
            await ready(page, 'http://127.0.0.1/')

        self.assertEqual(page.default_timeout, 30_000)

    async def test_local_ready_keeps_the_existing_action_timeout(self):
        with patch.dict(os.environ, {}, clear=True):
            page = FakeReadyPage()
            await ready(page, 'http://127.0.0.1/')

        self.assertEqual(page.default_timeout, 6000)


class ReleaseClickTimeoutTest(unittest.IsolatedAsyncioTestCase):
    async def test_release_click_waits_for_slow_software_rendering(self):
        click_control = getattr(release_check, 'click_release_control', None)
        self.assertIsNotNone(click_control, 'release_check needs a bounded stability-aware click helper')

        page = FakePage()
        await click_control(page, '#transformBtn')

        self.assertEqual(page.requested_selector, '#transformBtn')
        self.assertGreaterEqual(page.target.click_options.get('timeout', 0), 10000)


if __name__ == '__main__':
    unittest.main()
