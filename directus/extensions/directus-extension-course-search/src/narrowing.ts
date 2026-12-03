import type { Filter } from '@directus/types';

import { z } from 'zod';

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
    entry: { counted_for: { academic_year: { label: { _eq: year } } } },
  },
});

const yearRows = z.array(z.object({ label: z.string().nullish() }));

type Reader = (query: Record<string, unknown>) => Promise<readonly unknown[]>;

// The academic years Search offers, latest first.
export const yearNames = async (read: Reader): Promise<string[]> =>
  yearRows
    .parse(await read({ fields: ['label'], limit: -1, sort: ['-label'] }))
    .flatMap(({ label }) => (label ? [label] : []));
