import { describe, expect, test } from 'vitest';

import {
  criteriaProblem,
  criteriaSchema,
} from '../directus/extensions/directus-extension-course-search/src/criteria.js';
import { buildSearchQuery } from '../directus/extensions/directus-extension-course-search/src/endpoint.js';
import { courseCondition } from '../directus/extensions/directus-extension-course-search/src/history.js';
import {
  activeInYearCondition,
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
        entry: {
          counted_for: { academic_year: { label: { _eq: '2025/2026' } } },
        },
      },
    });
  });

  test('adds both to the query only when asked', () => {
    const criteria = { exclude: [], include: ['A'] };

    expect(buildSearchQuery(criteria).filter).toEqual({
      _and: [courseCondition('A')],
    });
    expect(
      buildSearchQuery({ ...criteria, students: true, year: '2025/2026' }, [3])
        .filter,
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
