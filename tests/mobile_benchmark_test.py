"""Unit coverage for slow-renderer benchmark sampling without weakening sample counts."""
import unittest

from mobile_frame_benchmark import measure


class BenchmarkPage:
    def __init__(self, intervals=24):
        self.delay = None
        self.intervals = intervals
        self.evaluations = 0

    def evaluate(self, expression, scene):
        self.evaluations += 1
        if self.evaluations == 2:
            return {'interval': [600] * self.intervals, 'work': [20] * self.intervals,
                    'rootPasses': self.intervals}

    def wait_for_timeout(self, milliseconds):
        self.delay = milliseconds


class MobileSamplingTest(unittest.TestCase):
    def test_longer_sampling_retains_minimum_frame_count(self):
        page = BenchmarkPage()
        result = measure(page, 'walk', seconds=15)
        self.assertEqual(page.delay, 15_000)
        self.assertEqual(result['frames'], 24)
        self.assertEqual(result['durationMs'], 14_400)

    def test_insufficient_samples_still_fail(self):
        with self.assertRaisesRegex(AssertionError, 'only 11 intervals'):
            measure(BenchmarkPage(intervals=11), 'walk', seconds=15)


if __name__ == '__main__':
    unittest.main()
