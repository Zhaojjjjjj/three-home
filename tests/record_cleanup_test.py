"""Recorder subprocess cleanup tests; no browser or external encoder required."""
import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import record_motion


class RecorderPageStub:
    def __init__(self, block_capture=False):
        self.capture_started = asyncio.Event()
        self.block_capture = block_capture

    async def evaluate(self, expression, argument=None):
        if expression.startswith('o=>{const v=window.viewer;v.pause();v.reset(o);}'):
            return None
        if expression.startswith('()=>{const v=window.viewer;return {inspect:v.inspect()'):
            return {
                'inspect': {'time': 0},
                'root': [0, 0, 0],
                'camera': [0, 0, 0],
                'target': [0, 0, 0],
            }
        if expression == record_motion.CAPTURE and self.block_capture:
            self.capture_started.set()
            await asyncio.Future()
        raise AssertionError(f'unexpected page evaluation: {expression[:80]}')


class RecordClipCleanupTest(unittest.IsolatedAsyncioTestCase):
    async def test_encoder_startup_failure_removes_scratch_mp4(self):
        with tempfile.TemporaryDirectory() as scratch, tempfile.TemporaryDirectory() as output:
            missing_encoder = str(Path(scratch) / 'missing-ffmpeg')
            page = RecorderPageStub()
            with patch.dict(os.environ, {'PI_SCRATCH_DIR': scratch}):
                with patch.object(record_motion, 'FFMPEG', missing_encoder), \
                     patch.object(record_motion, 'OUT', Path(output)):
                    with self.assertRaisesRegex(FileNotFoundError, 'missing-ffmpeg'):
                        await record_motion.record_clip(page, 'walk', 'front')
            self.assertEqual(list(Path(scratch).iterdir()), [])

    async def test_cancellation_kills_encoder_and_removes_scratch_mp4(self):
        with tempfile.TemporaryDirectory() as scratch, tempfile.TemporaryDirectory() as output:
            sleeping_encoder = Path(scratch) / 'sleeping-ffmpeg'
            sleeping_encoder.write_text('#!/bin/sh\nexec /bin/sleep 30\n')
            sleeping_encoder.chmod(0o755)
            page = RecorderPageStub(block_capture=True)
            spawned = []
            real_spawn = asyncio.create_subprocess_exec

            async def track_subprocess(*args, **kwargs):
                process = await real_spawn(*args, **kwargs)
                spawned.append(process)
                return process

            with patch.dict(os.environ, {'PI_SCRATCH_DIR': scratch}):
                with patch.object(record_motion, 'FFMPEG', str(sleeping_encoder)), \
                     patch.object(record_motion, 'OUT', Path(output)), \
                     patch.object(asyncio, 'create_subprocess_exec', side_effect=track_subprocess):
                    task = asyncio.create_task(record_motion.record_clip(page, 'walk', 'front'))
                    try:
                        await asyncio.wait_for(page.capture_started.wait(), timeout=5)
                        task.cancel()
                        with self.assertRaises(asyncio.CancelledError):
                            await asyncio.wait_for(task, timeout=5)
                    finally:
                        if not task.done():
                            task.cancel()
                            await asyncio.gather(task, return_exceptions=True)
            self.assertEqual(len(spawned), 1)
            self.assertIsNotNone(spawned[0].returncode)
            self.assertNotEqual(spawned[0].returncode, 0)
            self.assertEqual(list(Path(scratch).iterdir()), [sleeping_encoder])
            self.assertEqual(list(Path(output).iterdir()), [])


if __name__ == '__main__':
    unittest.main()
