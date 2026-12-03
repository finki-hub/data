import type { Filter } from '@directus/types';

import { z } from 'zod';

type Reader = (query: Record<string, unknown>) => Promise<readonly unknown[]>;

// The two narrowings of Search beside the courses: students only, and
// active in an academic year.

// The mail domain of student accounts.
export const studentMailDomain = '@students.finki.ukim.mk';

// Students only: a student address, or none shown. Most accounts without a
// visible address are students who hide it; staff and outside addresses
// are left out.
export const studentsOnlyCondition: Filter = {
  _or: [
    { Mail: { _null: true } },
    { Mail: { _empty: true } },
    { Mail: { _iends_with: studentMailDomain } },
  ],
};

// Active in a year: a history line the last count counted for that
// academic year, for any course. A line no rule counts places no one in a
// year.
export const activeInYearCondition = (year: string): Filter => ({
  history_memberships: {
    _some: {
      entry: { counted_for: { academic_year: { label: { _eq: year } } } },
    },
  },
});

const countedRows = z.array(
  z.object({
    course: z.object({ name: z.string() }),
    entry: z.union([z.string(), z.number()]),
  }),
);

type Criteria = {
  readonly include: readonly string[];
  readonly inYear?: boolean;
  readonly match?: string;
  readonly year?: null | string | undefined;
};

// The year the required courses must be taken in, when the criteria ask
// for it: by course, with a year and at least one required course.
export const courseYear = (criteria: Criteria): string | undefined =>
  criteria.match === 'course' &&
  criteria.inYear === true &&
  criteria.year &&
  criteria.include.length > 0
    ? criteria.year
    : undefined;

// The history lines the last count counted for each of these courses in
// this academic year.
export const linesInYear = async (
  read: Reader,
  courses: readonly string[],
  year: string,
): Promise<Map<string, Array<number | string>>> => {
  const rows = countedRows.parse(
    await read({
      fields: ['entry', 'course.name'],
      filter: {
        _and: [
          { course: { name: { _in: [...courses] } } },
          { academic_year: { label: { _eq: year } } },
        ],
      },
      limit: -1,
    }),
  );
  const lines = new Map<string, Array<number | string>>();
  for (const { course, entry } of rows) {
    lines.set(course.name, [...(lines.get(course.name) ?? []), entry]);
  }
  return lines;
};

const yearRows = z.array(z.object({ label: z.string().nullish() }));

// The academic years Search offers, latest first.
export const yearNames = async (read: Reader): Promise<string[]> =>
  yearRows
    .parse(await read({ fields: ['label'], limit: -1, sort: ['-label'] }))
    .flatMap(({ label }) => (label ? [label] : []));
