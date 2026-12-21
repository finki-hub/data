import { describe, expect, test } from 'vitest';

import { criteriaSchema } from '../directus/extensions/directus-extension-course-search/src/criteria.js';
import { buildSearchQuery } from '../directus/extensions/directus-extension-course-search/src/endpoint.js';
import {
  groupNames,
  indexMatchIds,
  isIndexQuery,
  studentsOf,
  withStudents,
} from '../directus/extensions/directus-extension-course-search/src/students.js';

type Query = Record<string, unknown>;

const readGroups = async () =>
  ['Стари', '2011', '2026', 'Екстерни', '2022'].map((source_group) => ({
    count: { id: 1 },
    source_group,
  }));

describe('Search by student', () => {
  test('reads digits, or ext and digits, as an index number', () => {
    expect(isIndexQuery(' 221001 ')).toBeTruthy();
    expect(isIndexQuery('22')).toBeTruthy();
    expect(isIndexQuery('EXT19092')).toBeTruthy();
    expect(isIndexQuery('2')).toBe(false);
    expect(isIndexQuery('Ана 22')).toBe(false);
    expect(isIndexQuery('ext')).toBe(false);
    expect(isIndexQuery(null)).toBe(false);
  });

  test('finds the linked accounts of the index numbers a query starts', async () => {
    const queries: Query[] = [];
    const read = async (query: Query) => {
      queries.push(query);
      return [{ moodle_user: 7 }, { moodle_user: 9 }, { moodle_user: 7 }];
    };

    await expect(indexMatchIds(read, ' 2210 ')).resolves.toEqual([7, 9]);
    expect(queries).toEqual([
      {
        fields: ['moodle_user'],
        filter: {
          _and: [
            { moodle_user: { _nnull: true } },
            { student: { index_number: { _istarts_with: '2210' } } },
          ],
        },
        limit: -1,
      },
    ]);
  });

  test('keeps the accounts of a group', () => {
    const criteria = criteriaSchema.parse({
      exclude: [],
      group: '2022',
      include: [],
      page: 1,
    });

    expect(buildSearchQuery(criteria).filter).toEqual({
      _and: [
        {
          student_links: {
            _some: { student: { source_group: { _eq: '2022' } } },
          },
        },
      ],
    });
    expect(
      criteriaSchema.safeParse({ exclude: [], group: '', include: [], page: 1 })
        .success,
    ).toBe(false);
  });

  test('gives each account its students, reading 500 accounts at a time', async () => {
    const queries: Query[] = [];
    const read = async (query: Query) => {
      queries.push(query);
      const asked = (query['filter'] as { moodle_user: { _in: number[] } })
        .moodle_user._in;
      return asked.includes(3)
        ? [
            {
              moodle_user: 3,
              student: { index_number: '221001', source_group: '2022' },
            },
          ]
        : [];
    };
    const ids = Array.from({ length: 501 }, (_, index) => index + 1);

    const students = await studentsOf(read, ids);

    expect(queries.map((query) => query['filter'])).toEqual([
      { moodle_user: { _in: ids.slice(0, 500) } },
      { moodle_user: { _in: [501] } },
    ]);
    expect(withStudents([{ id: 3 }, { id: 4 }], students)).toEqual([
      { id: 3, students: [{ group: '2022', index: '221001' }] },
      { id: 4, students: [] },
    ]);
  });

  test('offers the groups newest year first, then the others', async () => {
    const queries: Query[] = [];
    const read = async (query: Query) => {
      queries.push(query);
      return readGroups();
    };

    await expect(groupNames(read)).resolves.toEqual([
      '2026',
      '2022',
      '2011',
      'Екстерни',
      'Стари',
    ]);
    expect(queries).toEqual([
      { aggregate: { count: ['id'] }, group: ['source_group'], limit: -1 },
    ]);
  });
});
