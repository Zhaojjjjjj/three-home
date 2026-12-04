"""Pure-data checks for the real capture-frame geometry predicate; no browser."""
import copy
import unittest

from motion_regression import capture_support


class CaptureSupportTest(unittest.TestCase):
    def setUp(self):
        self.entry = {
            'supportCount': 0,
            'neutralPlants': [[-.34, 0, 0], [.34, 0, 0]],
            'contacts': [{'point': [-.34, 0, 0]}, {'point': [.34, 0, 0]}],
            'actualFeet': [{'soleMinY': 0}, {'soleMinY': 0}],
        }

    def test_actual_grounded_geometry_does_not_need_robot_support_flags(self):
        self.assertTrue(capture_support(self.entry)[0])

    def test_contact_error_is_checked_for_either_foot(self):
        for foot in (0, 1):
            for offset in (.004, .004001, float('nan'), float('inf')):
                with self.subTest(foot=foot, offset=offset):
                    entry = copy.deepcopy(self.entry)
                    entry['contacts'][foot]['point'][2] = offset
                    self.assertEqual(capture_support(entry)[0], offset == .004)

    def test_sole_bounds_are_inclusive_and_reject_nonfinite_heights(self):
        for foot in (0, 1):
            for height, valid in ((-.02, True), (.02, True), (-.020001, False),
                                  (.020001, False), (float('nan'), False),
                                  (float('inf'), False)):
                with self.subTest(foot=foot, height=height):
                    entry = copy.deepcopy(self.entry)
                    entry['actualFeet'][foot]['soleMinY'] = height
                    self.assertEqual(capture_support(entry)[0], valid)

    def test_both_measured_contacts_and_soles_are_required(self):
        for field in ('contacts', 'actualFeet', 'neutralPlants'):
            with self.subTest(field=field):
                entry = copy.deepcopy(self.entry)
                entry[field].pop()
                self.assertFalse(capture_support(entry)[0])


if __name__ == '__main__':
    unittest.main()
