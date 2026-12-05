"""Lifecycle tests for run-scoped QA output directories."""
import asyncio
import contextlib
import importlib
import io
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from qa_output import TestOutput


class TestOutputTest(unittest.TestCase):
    def test_construction_and_import_do_not_create_output(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            with patch.dict(os.environ, {'QA_TEST_OUT': str(parent), 'KEEP_TEST_MEDIA': '0'}):
                subprocess.run([sys.executable, '-B', '-c', 'import qa_output'],
                               check=True, env={**os.environ, 'PYTHONPATH': os.pathsep.join(filter(None, (str(Path(__file__).parent), os.environ.get('PYTHONPATH'))))})
                output = TestOutput('QA_TEST_OUT', 'unit')
                self.assertEqual(list(parent.iterdir()), [])
                self.assertIsNone(output.path)

    def test_success_and_exception_clean_only_their_run_directories(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            existing = parent / 'existing.png'
            existing.write_bytes(b'keep')
            with patch.dict(os.environ, {'QA_TEST_OUT': str(parent), 'KEEP_TEST_MEDIA': '0'}):
                with TestOutput('QA_TEST_OUT', 'unit') as output:
                    success_path = output.path
                    (success_path / 'frame.png').write_bytes(b'frame')
                self.assertFalse(success_path.exists())
                self.assertEqual(existing.read_bytes(), b'keep')

                with self.assertRaisesRegex(RuntimeError, 'expected test failure'):
                    with TestOutput('QA_TEST_OUT', 'unit') as output:
                        error_path = output.path
                        (error_path / 'frame.mp4').write_bytes(b'video')
                        raise RuntimeError('expected test failure')
                self.assertFalse(error_path.exists())
                self.assertEqual(existing.read_bytes(), b'keep')

                with self.assertRaises(asyncio.CancelledError):
                    with TestOutput('QA_TEST_OUT', 'unit') as output:
                        cancelled_path = output.path
                        (cancelled_path / 'frame.png').write_bytes(b'partial')
                        raise asyncio.CancelledError()
                self.assertFalse(cancelled_path.exists())
                self.assertEqual(existing.read_bytes(), b'keep')

    def test_runs_get_unique_directories_and_cleanup_does_not_follow_symlinks(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            external = parent / 'external'
            external.mkdir()
            marker = external / 'keep.txt'
            marker.write_text('untouched')
            with patch.dict(os.environ, {'QA_TEST_OUT': str(parent), 'KEEP_TEST_MEDIA': '0'}):
                with TestOutput('QA_TEST_OUT', 'unit') as first:
                    first_path = first.path
                    link = first_path / 'external-link'
                    link.symlink_to(external, target_is_directory=True)
                with TestOutput('QA_TEST_OUT', 'unit') as second:
                    second_path = second.path
                self.assertNotEqual(first_path, second_path)
                self.assertFalse(first_path.exists())
                self.assertFalse(second_path.exists())
                self.assertEqual(marker.read_text(), 'untouched')

    def test_explicit_keep_preserves_and_reports_only_the_current_run(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            with patch.dict(os.environ, {'QA_TEST_OUT': str(parent), 'KEEP_TEST_MEDIA': '1'}):
                capture = io.StringIO()
                with contextlib.redirect_stdout(capture):
                    with TestOutput('QA_TEST_OUT', 'unit') as output:
                        kept_path = output.path
                        (kept_path / 'frame.png').write_bytes(b'frame')
                self.assertTrue((kept_path / 'frame.png').is_file())
                self.assertIn(str(kept_path), capture.getvalue())
                self.assertEqual(list(kept_path.parent.iterdir()), [kept_path])

    def test_cleanup_refuses_to_delete_a_replaced_run_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            with patch.dict(os.environ, {'QA_TEST_OUT': str(parent), 'KEEP_TEST_MEDIA': '0'}):
                output = TestOutput('QA_TEST_OUT', 'unit')
                with self.assertRaisesRegex(RuntimeError, 'identity changed') as raised:
                    with output as run:
                        run_path = run.path
                        original_path = parent / 'moved-original'
                        (run_path / 'owned.txt').write_text('owned by this run')
                        run_path.rename(original_path)
                        run_path.mkdir()
                        marker = run_path / 'unknown.txt'
                        marker.write_text('must survive')
                self.assertIn(str(run_path), str(raised.exception))
                self.assertEqual(marker.read_text(), 'must survive')
                self.assertEqual((original_path / 'owned.txt').read_text(), 'owned by this run')

    def test_acquisition_refuses_a_nonempty_replacement_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            existing = parent / 'existing'
            existing.mkdir()
            (existing / 'unknown.txt').write_text('must survive')
            original_mkdtemp = tempfile.mkdtemp
            created = []

            def replace_after_creation(*args, **kwargs):
                path = Path(original_mkdtemp(*args, **kwargs))
                created.append(path)
                path.rename(parent / 'moved-original')
                existing.rename(path)
                return str(path)

            with patch.dict(os.environ, {'QA_TEST_OUT': str(parent), 'KEEP_TEST_MEDIA': '0'}):
                output = TestOutput('QA_TEST_OUT', 'unit')
                with patch('qa_output.tempfile.mkdtemp', replace_after_creation):
                    with self.assertRaisesRegex(RuntimeError, 'not empty'):
                        with output:
                            pass
                output.cleanup()
                self.assertEqual((created[0] / 'unknown.txt').read_text(), 'must survive')

    def test_cleanup_refuses_replacement_after_initial_identity_check(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            with patch.dict(os.environ, {'QA_TEST_OUT': str(parent), 'KEEP_TEST_MEDIA': '0'}):
                output = TestOutput('QA_TEST_OUT', 'unit').__enter__()
                run_path = output.path
                moved = parent / 'moved-original'
                (run_path / 'owned.txt').write_text('owned')
                original_lstat = Path.lstat
                replaced = False

                def replace_after_stat(path):
                    nonlocal replaced
                    result = original_lstat(path)
                    if path == run_path and not replaced:
                        replaced = True
                        run_path.rename(moved)
                        run_path.mkdir()
                        (run_path / 'unknown.txt').write_text('must survive')
                    return result

                with patch.object(Path, 'lstat', replace_after_stat):
                    with self.assertRaisesRegex(RuntimeError, 'identity changed'):
                        output.cleanup()
                self.assertTrue(replaced)
                self.assertEqual((run_path / 'unknown.txt').read_text(), 'must survive')
                self.assertEqual((moved / 'owned.txt').read_text(), 'owned')

    def test_cleanup_stays_bound_to_opened_directory_when_root_path_changes(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            with patch.dict(os.environ, {'QA_TEST_OUT': str(parent), 'KEEP_TEST_MEDIA': '0'}):
                output = TestOutput('QA_TEST_OUT', 'unit').__enter__()
                run_path = output.path
                moved = parent / 'moved-original'
                nested = run_path / 'nested'
                nested.mkdir()
                (nested / 'owned.txt').write_text('owned')
                original_open = os.open
                replaced = False

                def replace_after_open(path, flags, *args, **kwargs):
                    nonlocal replaced
                    fd = original_open(path, flags, *args, **kwargs)
                    if Path(path) == run_path and not replaced:
                        replaced = True
                        run_path.rename(moved)
                        run_path.mkdir()
                        (run_path / 'unknown.txt').write_text('must survive')
                    return fd

                with patch('qa_output.os.open', replace_after_open):
                    with self.assertRaisesRegex(RuntimeError, 'identity changed'):
                        output.cleanup()
                self.assertTrue(replaced)
                self.assertEqual((run_path / 'unknown.txt').read_text(), 'must survive')
                self.assertEqual(list(moved.iterdir()), [])

    def test_importing_all_qa_modules_does_not_create_output_directories(self):
        modules = (
            'motion_contract', 'motion_regression', 'record_motion',
            'optimization_test', 'detail_test', 'road_test', 'freight_test',
            'freight_regression', 'browser_check',
        )
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            env = {
                **os.environ,
                'PYTHONPATH': os.pathsep.join(filter(None, (str(Path(__file__).parent), os.environ.get('PYTHONPATH')))),
                'MOTION_OUT': str(parent / 'motion'),
                'DETAIL_OUT': str(parent / 'detail'),
                'FILM_OUT': str(parent / 'film'),
                'FREIGHT_OUT': str(parent / 'freight'),
                'KEEP_TEST_MEDIA': '0',
            }
            code = 'import importlib; [importlib.import_module(name) for name in ' + repr(modules) + ']'
            subprocess.run([sys.executable, '-B', '-c', code], check=True, env=env)
            self.assertEqual(list(parent.iterdir()), [])


class OutputWrapperLifecycleTest(unittest.IsolatedAsyncioTestCase):
    async def test_real_wrappers_clean_success_failure_and_cancellation_runs(self):
        specifications = (
            ('motion_contract', 'MOTION_OUT', 'main', '_run', (['api'],)),
            ('motion_regression', 'MOTION_OUT', 'main', '_run', (True, {'release'})),
            ('record_motion', 'MOTION_OUT', 'main', '_run',
             (SimpleNamespace(clips='walk-front', views='front', no_contact_sheets=True),)),
            ('optimization_test', 'MOTION_OUT', 'main', '_run', (['layout'],)),
            ('detail_test', 'DETAIL_OUT', 'check', '_check', ()),
            ('road_test', 'FILM_OUT', 'check', '_check', ()),
            ('freight_test', 'FREIGHT_OUT', 'run', '_run', ()),
        )
        for module_name, env_name, wrapper_name, runner_name, wrapper_args in specifications:
            with self.subTest(wrapper=module_name):
                module = importlib.import_module(module_name)
                with tempfile.TemporaryDirectory() as directory:
                    parent = Path(directory) / 'configured-parent'
                    parent.mkdir()
                    existing = parent / 'preexisting.txt'
                    existing.write_text('preserve')
                    created = []

                    for outcome in ('success', 'failure', 'cancellation'):
                        async def fake_runner(*args, _module=module, _outcome=outcome):
                            path = Path(args[-1]) if _module.__name__ == 'motion_regression' else Path(_module.OUT)
                            self.assertTrue(path.is_dir())
                            created.append(path)
                            (path / 'runner-output.txt').write_text(_outcome)
                            if _outcome == 'failure':
                                raise RuntimeError('expected inner runner failure')
                            if _outcome == 'cancellation':
                                raise asyncio.CancelledError()
                            return _outcome

                        with patch.dict(os.environ, {env_name: str(parent), 'KEEP_TEST_MEDIA': '0'}):
                            with patch.object(module, runner_name, fake_runner):
                                if outcome == 'failure':
                                    with self.assertRaisesRegex(RuntimeError, 'expected inner runner failure'):
                                        await getattr(module, wrapper_name)(*wrapper_args)
                                elif outcome == 'cancellation':
                                    with self.assertRaises(asyncio.CancelledError):
                                        await getattr(module, wrapper_name)(*wrapper_args)
                                else:
                                    await getattr(module, wrapper_name)(*wrapper_args)
                        current = created[-1]
                        self.assertEqual(current.parent, parent.resolve())
                        self.assertFalse(current.exists())
                        self.assertEqual(existing.read_text(), 'preserve')

                    self.assertEqual(len(created), 3)
                    self.assertEqual(len(set(created)), 3)


if __name__ == '__main__':
    unittest.main()
