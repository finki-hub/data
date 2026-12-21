import type { Filter } from '@directus/types';

import { z } from 'zod';

// The students behind the Moodle users, from the student link rebuild's
// student_moodle_links (private, like students): Search finds a user by
// their index number, keeps the students of one group, and shows each
// result's index number and group.

export type StudentOf = {
  readonly group: string;
  readonly index: string;
};

type Id = number | string;

type Reader = (query: Record<string, unknown>) => Promise<readonly unknown[]>;

// An index number, or its start: digits, or the external numbers' "ext"
// and digits. Two digits at least, so a name query never reads as one.
const indexPattern = /^(?:ext)?\d{2,}$/iu;

export const isIndexQuery = (query: null | string | undefined): boolean =>
  indexPattern.test((query ?? '').trim());

const linkedUsers = z.array(
  z.object({ moodle_user: z.union([z.string(), z.number()]) }),
);

// The Moodle users linked to the students whose index number starts with
// the query.
export const indexMatchIds = async (
  read: Reader,
  query: string,
): Promise<Id[]> => {
  const rows = linkedUsers.parse(
    await read({
      fields: ['moodle_user'],
      filter: {
        _and: [
          { moodle_user: { _nnull: true } },
          { student: { index_number: { _istarts_with: query.trim() } } },
        ],
      },
      limit: -1,
    }),
  );
  return [...new Set(rows.map(({ moodle_user }) => moodle_user))];
};

// The Moodle users linked to a student of the group: an enrollment year
// such as 2022, or Стари or Екстерни.
export const groupCondition = (group: string): Filter => ({
  student_links: { _some: { student: { source_group: { _eq: group } } } },
});

const studentRows = z.array(
  z.object({
    moodle_user: z.union([z.string(), z.number()]),
    student: z.object({ index_number: z.string(), source_group: z.string() }),
  }),
);

// How many users one read of their students names.
const chunkSize = 500;

// The students linked to each of the users, keyed by the user's id as
// text.
export const studentsOf = async (
  read: Reader,
  ids: readonly Id[],
): Promise<Map<string, StudentOf[]>> => {
  const students = new Map<string, StudentOf[]>();
  for (let start = 0; start < ids.length; start += chunkSize) {
    const rows = studentRows.parse(
      await read({
        fields: ['moodle_user', 'student.index_number', 'student.source_group'],
        filter: { moodle_user: { _in: ids.slice(start, start + chunkSize) } },
        limit: -1,
        sort: ['student.index_number'],
      }),
    );
    for (const { moodle_user, student } of rows)
      students
        .getOrInsertComputed(String(moodle_user), () => [])
        .push({
          group: student.source_group,
          index: student.index_number,
        });
  }
  return students;
};

// Each row with `students`, the students linked to it.
export const withStudents = <T extends { readonly id?: unknown }>(
  rows: readonly T[],
  students: ReadonlyMap<string, readonly StudentOf[]>,
): Array<T & { readonly students: readonly StudentOf[] }> =>
  rows.map((row) => ({
    ...row,
    students: students.get(String(row.id)) ?? [],
  }));

const groupRows = z.array(z.object({ source_group: z.string() }));

const yearPattern = /^\d+$/u;

// A group's enrollment year, or -1 for a group without one.
const groupYear = (group: string): number =>
  yearPattern.test(group) ? Number(group) : -1;

const collator = new Intl.Collator('mk');

// The groups of the students, the enrollment years newest first and then
// the others (Екстерни, Стари) by name.
export const groupNames = async (read: Reader): Promise<string[]> => {
  const groups = groupRows
    .parse(
      await read({
        aggregate: { count: ['id'] },
        // ItemsService's name for REST's groupBy.
        group: ['source_group'],
        limit: -1,
      }),
    )
    .map(({ source_group }) => source_group);
  return groups.toSorted(
    (a, b) => groupYear(b) - groupYear(a) || collator.compare(a, b),
  );
};
