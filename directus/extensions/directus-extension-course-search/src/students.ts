import type { Filter } from '@directus/types';

import { z } from 'zod';

// The students behind the Moodle users, from the student link rebuild's
// student_moodle_links (private, like students): Search finds a user by
// their index number, keeps the students of one group, and shows each
// result's index number, group and theses (from the thesis import's
// bachelor_thesis_students, master_thesis_students and
// doctoral_dissertation_students, private too).

export type StudentOf = {
  readonly group: string;
  readonly index: string;
  readonly theses?: readonly ThesisOf[];
};

export type ThesisKind = 'bachelor' | 'doctoral' | 'master';

export type ThesisOf = {
  readonly kind: ThesisKind;
  readonly title: string;
  readonly year: null | number;
};

// A reader of each kind's thesis students, where they can be read.
export type ThesisReaders = Partial<Record<ThesisKind, Reader>>;

type Id = number | string;

type Reader = (query: Record<string, unknown>) => Promise<readonly unknown[]>;

// An index number, or its start: digits, or the external numbers' "ext"
// and digits. Two digits at least, so a name query never reads as one.
const indexPattern = /^(?:ext)?\d{2,}$/iu;

export const isIndexQuery = (query: null | string | undefined): boolean =>
  indexPattern.test((query ?? '').trim());

// A student as Search answers it, with their theses; the page and the
// export both read it.
export const studentOfSchema = z.object({
  group: z.string(),
  index: z.string(),
  theses: z
    .array(
      z.object({
        kind: z.enum(['bachelor', 'doctoral', 'master']),
        title: z.string(),
        year: z.number().nullable(),
      }),
    )
    .default([]),
});

// Directus's error for a read the user's permissions do not allow.
export const isForbidden = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 'FORBIDDEN';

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
    student: z.object({
      id: z.number().int(),
      index_number: z.string(),
      source_group: z.string(),
    }),
  }),
);

const thesisRows = z.array(
  z.object({
    student: z.number().int(),
    thesis: z.object({
      title: z.string().nullable(),
      year: z.number().int().nullable(),
    }),
  }),
);

const kinds: readonly ThesisKind[] = ['bachelor', 'master', 'doctoral'];

// The theses of each of the students, keyed by student id, bachelor's
// first, then master's and doctoral, each kind by year.
export const thesesOf = async (
  readers: ThesisReaders,
  studentIds: readonly number[],
): Promise<Map<number, ThesisOf[]>> => {
  const theses = new Map<number, ThesisOf[]>();
  if (studentIds.length === 0) return theses;
  for (const kind of kinds) {
    const read = readers[kind];
    if (read === undefined) continue;
    const rows = thesisRows.parse(
      await read({
        fields: ['student', 'thesis.title', 'thesis.year'],
        filter: { student: { _in: studentIds } },
        limit: -1,
        sort: ['thesis.year'],
      }),
    );
    for (const { student, thesis } of rows)
      theses
        .getOrInsertComputed(student, () => [])
        .push({
          kind,
          title: thesis.title ?? '',
          year: thesis.year,
        });
  }
  return theses;
};

// How many users one read of their students names.
const chunkSize = 500;

// The students linked to each of the users, keyed by the user's id as
// text.
export const studentsOf = async (
  read: Reader,
  ids: readonly Id[],
  thesisReaders: ThesisReaders = {},
): Promise<Map<string, StudentOf[]>> => {
  const students = new Map<string, StudentOf[]>();
  for (let start = 0; start < ids.length; start += chunkSize) {
    const rows = studentRows.parse(
      await read({
        fields: [
          'moodle_user',
          'student.id',
          'student.index_number',
          'student.source_group',
        ],
        filter: { moodle_user: { _in: ids.slice(start, start + chunkSize) } },
        limit: -1,
        sort: ['student.index_number'],
      }),
    );
    const theses = await thesesOf(
      thesisReaders,
      rows.map(({ student }) => student.id),
    );
    for (const { moodle_user, student } of rows)
      students
        .getOrInsertComputed(String(moodle_user), () => [])
        .push({
          group: student.source_group,
          index: student.index_number,
          theses: theses.get(student.id) ?? [],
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
