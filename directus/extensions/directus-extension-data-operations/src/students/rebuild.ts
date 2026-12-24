import { z } from 'zod';

import type { SqlClient } from '../coordination/sql-port.js';
import type { StudentMatchState } from './vocabulary.js';

import { json, openGuard, run } from '../coordination/sql-run.js';
import {
  type Candidate,
  type ManualLink,
  matchStudents,
  type MoodleUserRow,
  type StudentRow,
} from './match.js';
import {
  clearOtherStudentLinksSql,
  manualLinksSql,
  moodleUsersSql,
  previousLinksSql,
  studentLinkLockSql,
  studentsSql,
  upsertStudentLinksSql,
} from './sql.js';

const studentRow = z.object({
  id: z.number().int(),
  index: z.string(),
  name: z.string(),
  staff_user: z.number().int().nullable(),
  thesis_names: z.array(z.string()),
  thesis_year: z.number().int().nullable(),
});

const moodleUserRow = z.object({
  courses: z.array(z.number().int()),
  first_courses: z.boolean().nullable(),
  first_year: z.number().int().nullable(),
  id: z.number().int(),
  last_year: z.number().int().nullable(),
  mail: z.string().nullable(),
  master_years: z.array(z.number().int()),
  moodle_id: z.number().int().nullable(),
  name: z.string().nullable(),
});

const manualRow = z.object({
  moodle_id: z.number().int().nullable(),
  shared: z.boolean(),
  student: z.number().int(),
});

const previousRow = z.object({
  last_profile: z.number().int(),
  student: z.number().int(),
});

export type StudentLinkRow = {
  readonly candidates: null | string;
  // The profile number of the account linked now, or else last.
  readonly last_profile: null | number;
  readonly match: StudentMatchState;
  readonly moodle_user: null | number;
  readonly score: null | number;
  readonly student: number;
};

export type StudentLinkSummary = {
  readonly linked: number;
  readonly students: number;
  readonly waiting: number;
};

// One candidate as Needs attention and the row show it: the profile
// number, the name, the year its account was made and the year its
// course history starts, and how well those fit the index number.
export const candidateLine = (
  candidate: Candidate,
  user: Pick<MoodleUserRow, 'moodleId' | 'name'> | undefined,
): string => {
  const years = [
    candidate.accountYear === null
      ? null
      : `account ${String(candidate.accountYear)}`,
    candidate.firstYear === null
      ? 'no counted courses'
      : `courses from ${String(candidate.firstYear)}`,
    `fit ${String(candidate.score)}`,
  ].filter((part) => part !== null);
  const profile =
    user?.moodleId === null || user?.moodleId === undefined
      ? 'no profile number'
      : `profile ${String(user.moodleId)}`;
  return `${profile}: ${user?.name ?? '?'} (${years.join(', ')}${candidate.similar ? ', similar name' : ''})`;
};

type Undated = Omit<StudentLinkRow, 'last_profile'>;

// A row with the profile number it links or last linked. A student left
// without any account who had one is not just another student without an
// account: a person has to look. Marking them by hand as having none
// settles it and forgets the number.
const withLastProfile = (
  row: Undated,
  user: MoodleUserRow | undefined,
  previous: null | number,
): StudentLinkRow => {
  if (row.match === 'manual_none') {
    return { ...row, last_profile: null };
  }
  if (row.match !== 'no_account' || previous === null) {
    return { ...row, last_profile: user?.moodleId ?? previous };
  }
  return {
    ...row,
    candidates: `profile ${String(previous)}: linked before`,
    last_profile: previous,
    match: 'link_lost',
  };
};

// Every student's row: the account the matcher linked, a student marked
// by hand as having none, or why the student waits for a person. `previous`
// holds the profile number each student had before.
export const studentLinkRows = (
  students: readonly StudentRow[],
  users: readonly MoodleUserRow[],
  {
    manual,
    previous,
  }: {
    readonly manual: readonly ManualLink[];
    readonly previous: ReadonlyMap<number, number>;
  },
): StudentLinkRow[] => {
  const { attention, links } = matchStudents(students, users, manual);
  const usersById = new Map(users.map((user) => [user.id, user]));
  const rows = new Map<number, Undated>();
  for (const link of links) {
    rows.set(link.student, {
      candidates: null,
      match: link.method,
      moodle_user: link.moodleUser,
      score: link.score,
      student: link.student,
    });
  }
  for (const entry of attention) {
    rows.set(entry.student, {
      candidates:
        entry.candidates.length === 0
          ? null
          : entry.candidates
              .map((candidate) =>
                candidateLine(candidate, usersById.get(candidate.moodleUser)),
              )
              .join('\n'),
      match: entry.reason,
      moodle_user: null,
      score: null,
      student: entry.student,
    });
  }
  const markedNone = new Set(
    manual
      .filter(({ moodleId }) => moodleId === null)
      .map(({ student }) => student),
  );
  for (const { id } of students) {
    if (!rows.has(id)) {
      rows.set(id, {
        candidates: null,
        match: markedNone.has(id) ? 'manual_none' : 'no_account',
        moodle_user: null,
        score: null,
        student: id,
      });
    }
  }
  return rows
    .values()
    .map((row) =>
      withLastProfile(
        row,
        row.moodle_user === null ? undefined : usersById.get(row.moodle_user),
        previous.get(row.student) ?? null,
      ),
    )
    .toArray()
    .toSorted((a, b) => a.student - b.student);
};

// Links every student to their Moodle account again, inside the caller's
// transaction, and writes only the rows that changed.
export const rebuildStudentLinks = async (
  client: SqlClient,
): Promise<StudentLinkSummary> => {
  await run(client, studentLinkLockSql);
  const studentResult = await run(client, studentsSql);
  const students = z
    .array(studentRow)
    .parse(studentResult.rows)
    .map((row): StudentRow => ({
      id: row.id,
      index: row.index,
      name: row.name,
      staffUser: row.staff_user,
      thesisNames: row.thesis_names,
      thesisYear: row.thesis_year,
    }));
  const userResult = await run(client, moodleUsersSql);
  const users = z
    .array(moodleUserRow)
    .parse(userResult.rows)
    .map((row): MoodleUserRow => ({
      courses: row.courses,
      firstCourses: row.first_courses,
      firstYear: row.first_year,
      id: row.id,
      lastYear: row.last_year,
      mail: row.mail,
      masterYears: row.master_years,
      moodleId: row.moodle_id,
      name: row.name ?? '',
    }));
  const studentIds = new Set(students.map(({ id }) => id));
  const manualResult = await run(client, manualLinksSql);
  const manual = z
    .array(manualRow)
    .parse(manualResult.rows)
    .filter(({ student }) => studentIds.has(student))
    .map((row): ManualLink => ({
      moodleId: row.moodle_id,
      shared: row.shared,
      student: row.student,
    }));
  const previousResult = await run(client, previousLinksSql);
  const previous = new Map(
    z
      .array(previousRow)
      .parse(previousResult.rows)
      .map((row) => [row.student, row.last_profile]),
  );
  const rows = studentLinkRows(students, users, { manual, previous });
  await openGuard(client, 'student_moodle_links');
  await run(client, clearOtherStudentLinksSql, [
    json(students.map(({ id }) => id)),
  ]);
  await run(client, upsertStudentLinksSql, [json(rows)]);
  const linked = rows.filter(({ moodle_user }) => moodle_user !== null).length;
  return {
    linked,
    students: rows.length,
    waiting: rows.length - linked,
  };
};
