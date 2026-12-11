import { describe, expect, test } from 'vitest';

import {
  criteriaProblem,
  criteriaSchema,
} from '../directus/extensions/directus-extension-course-search/src/criteria.js';
import {
  buildSearchQuery,
  matchedLinesQuery,
} from '../directus/extensions/directus-extension-course-search/src/endpoint.js';
import {
  countedCourseCondition,
  courseCondition,
  entryCondition,
} from '../directus/extensions/directus-extension-course-search/src/history.js';
import {
  activeInYearCondition,
  courseYear,
  linesInYear,
  studentsOnlyCondition,
  yearNames,
} from '../directus/extensions/directus-extension-course-search/src/narrowing.js';

// Search narrowed to students, or to the users active in an academic year.

const base = { exclude: [], include: [], page: 1 };

const refusal = (body: unknown): string => {
  const { error } = criteriaSchema.safeParse(body);
  if (error === undefined) throw new Error('the criteria were accepted');
  return criteriaProblem(error);
};

describe('Search narrowing', () => {
  test('keeps student addresses and accounts without one, never staff or outside ones', () => {
    expect(studentsOnlyCondition).toEqual({
      _or: [
        { Mail: { _null: true } },
        { Mail: { _empty: true } },
        { Mail: { _iends_with: '@students.finki.ukim.mk' } },
      ],
    });
  });

  test('places a user in a year by the lines counted for it', () => {
    expect(activeInYearCondition('2025/2026')).toEqual({
      history_memberships: {
        _some: {
          entry: {
            counted_for: { academic_year: { label: { _eq: '2025/2026' } } },
          },
        },
      },
    });
  });

  test('asks for the courses in the year only by course, with a year and a required course', () => {
    const criteria = {
      include: ['A'],
      inYear: true,
      match: 'course',
      year: '2025/2026',
    };

    expect(courseYear(criteria)).toBe('2025/2026');
    expect(courseYear({ ...criteria, inYear: false })).toBeUndefined();
    expect(courseYear({ ...criteria, match: 'line' })).toBeUndefined();
    expect(courseYear({ ...criteria, year: null })).toBeUndefined();
    expect(courseYear({ ...criteria, include: [] })).toBeUndefined();
  });

  test("reads each course's lines of the year", async () => {
    const queries: unknown[] = [];
    const lines = await linesInYear(
      (query) => {
        queries.push(query);
        return Promise.resolve([
          { course: { name: 'A' }, entry: 1 },
          { course: { name: 'A' }, entry: 2 },
          { course: { name: 'B' }, entry: 7 },
        ]);
      },
      ['A', 'B'],
      '2025/2026',
    );

    expect(Object.fromEntries(lines)).toEqual({ A: [1, 2], B: [7] });
    expect(queries).toEqual([
      {
        fields: ['entry', 'course.name'],
        filter: {
          _and: [
            { course: { name: { _in: ['A', 'B'] } } },
            { academic_year: { label: { _eq: '2025/2026' } } },
          ],
        },
        limit: -1,
      },
    ]);
  });

  test('matches each required course through its lines of the year, and marks only those', () => {
    const criteria = {
      exclude: ['C'],
      include: ['A', 'B'],
      match: 'course' as const,
    };
    const yearLines = new Map([
      ['A', [1, 2]],
      ['B', [7]],
    ]);

    expect(buildSearchQuery(criteria, { yearLines }).filter).toEqual({
      _and: [
        entryCondition([1, 2]),
        entryCondition([7]),
        countedCourseCondition('C', true),
      ],
    });
    expect(
      matchedLinesQuery(criteria, yearLines).deep?.['history_memberships'],
    ).toEqual({ _filter: { entry: { _in: [1, 2, 7] } }, _limit: -1 });
  });

  test('adds both to the query only when asked', () => {
    const criteria = { exclude: [], include: ['A'] };

    expect(buildSearchQuery(criteria).filter).toEqual({
      _and: [courseCondition('A')],
    });
    expect(
      buildSearchQuery(
        { ...criteria, students: true, year: '2025/2026' },
        { ids: [3] },
      ).filter,
    ).toEqual({
      _and: [
        { id: { _in: [3] } },
        studentsOnlyCondition,
        activeInYearCondition('2025/2026'),
        courseCondition('A'),
      ],
    });
  });

  test('reads every user and any year by default', () => {
    expect(criteriaSchema.parse(base)).toMatchObject({ students: false });
    expect(criteriaSchema.parse(base).year).toBeUndefined();
    expect(
      criteriaSchema.parse({ ...base, students: true, year: '2025/2026' }),
    ).toMatchObject({ students: true, year: '2025/2026' });
  });

  test('refuses a students flag that is not a boolean and a bad year', () => {
    expect(refusal({ ...base, students: 'yes' })).toBe(
      'Invalid criteria: students: expected true or false',
    );
    expect(refusal({ ...base, year: '' })).toBe(
      'Invalid criteria: year: empty',
    );
    expect(refusal({ ...base, year: 'x'.repeat(21) })).toBe(
      'Invalid criteria: year: max 20 characters',
    );
    expect(refusal({ ...base, year: 2_025 })).toBe(
      'Invalid criteria: year: expected an academic year',
    );
  });

  test('offers the academic years latest first', async () => {
    const queries: unknown[] = [];
    const years = await yearNames((query) => {
      queries.push(query);
      return Promise.resolve([
        { label: '2026/2027' },
        { label: null },
        { label: '2025/2026' },
      ]);
    });

    expect(years).toEqual(['2026/2027', '2025/2026']);
    expect(queries).toEqual([
      { fields: ['label'], limit: -1, sort: ['-label'] },
    ]);
  });
});
