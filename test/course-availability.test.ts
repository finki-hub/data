import { describe, expect, test } from 'vitest';

import {
  accreditationWindow,
  isOpen,
  skopjeToday,
  studyWindow,
} from '../directus/extensions/directus-extension-data-operations/src/exports/availability.js';

// FINKI's rule, as its FAQ gives it for the 2018 accreditation: the last
// exam session of each study year's winter and summer courses.
describe('the study window of a course', () => {
  test.each([
    [1, '2018-10-01', '2026-09-30'],
    [2, '2018-10-01', '2027-01-31'],
    [3, '2019-10-01', '2027-09-30'],
    [4, '2019-10-01', '2028-01-31'],
    [5, '2020-10-01', '2028-09-30'],
    [6, '2020-10-01', '2029-01-31'],
    [7, '2021-10-01', '2029-09-30'],
    [8, '2021-10-01', '2030-01-31'],
  ])('2018 semester %i runs from %s until %s', (semester, from, until) => {
    expect(studyWindow(2_018, semester)).toEqual({ from, until });
  });

  test('an accreditation runs from its first semester to its last', () => {
    expect(accreditationWindow(2_013)).toEqual({
      from: '2013-10-01',
      until: '2025-01-31',
    });
  });

  test('is open on its first and last day only within them', () => {
    const window = studyWindow(2_018, 2);

    expect(isOpen(window, '2018-09-30')).toBeFalsy();
    expect(isOpen(window, '2018-10-01')).toBeTruthy();
    expect(isOpen(window, '2027-01-31')).toBeTruthy();
    expect(isOpen(window, '2027-02-01')).toBeFalsy();
  });

  test('closes every 2013 course and the 2018 first winter semester by December 2026', () => {
    const today = '2026-12-10';

    expect(
      [1, 2, 3, 4, 5, 6, 7, 8].some((semester) =>
        isOpen(studyWindow(2_013, semester), today),
      ),
    ).toBeFalsy();
    expect(isOpen(studyWindow(2_018, 1), today)).toBeFalsy();
    expect(isOpen(studyWindow(2_018, 2), today)).toBeTruthy();
    expect(isOpen(studyWindow(2_023, 8), today)).toBeTruthy();
    expect(isOpen(studyWindow(2_028, 1), today)).toBeFalsy();
  });

  test('takes the day in Skopje', () => {
    // 23:30 UTC on 30 September 2026 (epoch ms) is already 1 October in
    // Skopje.
    expect(skopjeToday(1_790_811_000_000)).toBe('2026-10-01');
  });
});
