import { z } from 'zod';

import type { SqlClient, SqlDatabase } from '../coordination/sql-port.js';
import type { ExamIssueKind } from './vocabulary.js';

import { affected, json, openGuard, run } from '../coordination/sql-run.js';
import { scheduleChanges } from './changes.js';
import { type ExamRow, parseSchedule } from './parse.js';
import {
  clearExamChangeCoursesSql,
  clearExamCoursesSql,
  clearExamIssuesSql,
  clearExamRoomsSql,
  clearExamsSql,
  examLockSql,
  insertExamChangeCoursesSql,
  insertExamChangesSql,
  insertExamCoursesSql,
  insertExamIssuesSql,
  insertExamRoomsSql,
  insertExamsSql,
  matchExamsSql,
  sessionFilesSql,
  storedExamsSql,
  unmatchedExamsSql,
} from './sql.js';
import { readXlsx } from './xlsx.js';

// The exam schedule import: reads the Excel file of every exam session,
// replaces the stored exams with the ones the files schedule and matches
// them to courses, all in one transaction. A session with a PDF keeps the
// exams loaded for that PDF; one whose Excel file cannot be read keeps its
// last exams and is reported.

// The bytes of a Directus file.
export type ExamFileSource = (file: string) => Promise<Uint8Array>;

export type ExamImportSummary = {
  readonly exams: number;
  // Sessions whose Excel file could not be read, with why.
  readonly failed: readonly string[];
  // Sessions with an Excel file that gave exams.
  readonly sessions: number;
  readonly unmatched: number;
};

const excelType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const sessionRows = z.array(
  z.object({
    file: z.string(),
    filename_download: z.string().nullable(),
    // Whether its exams are newer than its file.
    loaded: z.boolean(),
    name: z.string(),
    session: z.coerce.number().int(),
    type: z.string().nullable(),
  }),
);

const unmatchedRow = z.object({ subjects: z.coerce.number().int() });

// An Excel workbook by its type, or by its name when the type is missing.
export const isExcel = (
  type: null | string,
  filename: null | string,
): boolean =>
  type === excelType ||
  (type === null && (filename ?? '').toLowerCase().endsWith('.xlsx'));

const storedExams = z.array(
  z.object({
    by_arrangement: z.boolean(),
    date: z.string().nullable(),
    ends: z.string().nullable(),
    rooms: z.string().nullable(),
    session: z.coerce.number().int(),
    starts: z.string().nullable(),
    subject: z.string(),
    title: z.string(),
  }),
);

// Rebuilds exam_courses, exam_rooms, exam_change_courses and the exams'
// course columns from the stored exams and changes, the courses, course_aliases, rooms and room_aliases,
// and answers how many subjects
// match nothing. The caller's transaction must not have opened another
// writer's guard.
export const rebuildExamCourses = async (
  client: SqlClient,
): Promise<number> => {
  await run(client, examLockSql);
  await openGuard(client, 'exams');
  await run(client, clearExamCoursesSql);
  await run(client, clearExamRoomsSql);
  await run(client, clearExamChangeCoursesSql);
  await run(client, insertExamCoursesSql);
  await run(client, insertExamRoomsSql);
  await run(client, insertExamChangeCoursesSql);
  await run(client, matchExamsSql);
  const { rows } = await run(client, unmatchedExamsSql);
  return unmatchedRow.parse(rows[0]).subjects;
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

type SessionExams = {
  readonly failed: readonly string[];
  // The sessions whose stored exams stay.
  readonly kept: readonly number[];
  // The sessions read from a file newer than their stored exams.
  readonly replaced: readonly number[];
  readonly rows: ReadonlyArray<ExamRow & { readonly session: number }>;
  readonly sessions: number;
};

const readSessions = async (
  sessions: z.infer<typeof sessionRows>,
  source: ExamFileSource,
): Promise<SessionExams> => {
  const failed: string[] = [];
  const kept: number[] = [];
  const replaced: number[] = [];
  const rows: Array<ExamRow & { readonly session: number }> = [];
  let read = 0;
  for (const session of sessions) {
    if (!isExcel(session.type, session.filename_download)) {
      if (session.loaded) {
        kept.push(session.session);
      }
      continue;
    }
    try {
      const { exams } = parseSchedule(
        readXlsx(await source(session.file)),
        session.name,
      );
      if (exams.length === 0) {
        throw new Error('no exams found');
      }
      rows.push(
        ...exams.map((exam) => ({ ...exam, session: session.session })),
      );
      if (!session.loaded) {
        replaced.push(session.session);
      }
      read += 1;
    } catch (error) {
      failed.push(`${session.name}: ${messageOf(error)}`);
      kept.push(session.session);
    }
  }
  return { failed, kept, replaced, rows, sessions: read };
};

// What the replaced files changed. Only a new file counts: the same file
// read differently, after a fix of the parser, changed nothing. A session
// without stored exams has its first schedule.
const changesOf = async (client: SqlClient, read: SessionExams) => {
  if (read.replaced.length === 0) {
    return [];
  }
  const { rows } = await run(client, storedExamsSql, [
    json(read.replaced.map(String)),
  ]);
  const stored = Map.groupBy(storedExams.parse(rows), ({ session }) => session);
  return [...stored].flatMap(([session, before]) =>
    scheduleChanges(
      before,
      read.rows.filter((exam) => exam.session === session),
    ).map((change) => ({ ...change, session })),
  );
};

// Imports every session's file, records what a new file changed in
// exam_changes and what it could not read in
// exam_import_issues: the sessions whose file failed, and, when the
// discovery ran before it, the schedules it could not take.
export const runExamImport = async (
  database: SqlDatabase,
  source: ExamFileSource,
  discovered?: readonly string[],
): Promise<ExamImportSummary> => {
  const stored = await run(database, sessionFilesSql);
  const sessions = sessionRows.parse(stored.rows);
  const read = await readSessions(sessions, source);
  return database.transaction(async (client) => {
    await run(client, examLockSql);
    await openGuard(client, 'exams');
    const changes = await changesOf(client, read);
    await run(client, clearExamCoursesSql);
    await run(client, clearExamRoomsSql);
    await run(client, clearExamsSql, [json(read.kept.map(String))]);
    const exams = await affected(client, insertExamsSql, [json(read.rows)]);
    if (changes.length > 0) {
      await run(client, insertExamChangesSql, [json(changes)]);
    }
    const unmatched = await rebuildExamCourses(client);
    const issues = [
      ...(discovered ?? []).map((detail) => ({ detail, kind: 'schedule' })),
      ...read.failed.map((detail) => ({ detail, kind: 'session_file' })),
    ];
    const kinds: ExamIssueKind[] =
      discovered === undefined
        ? ['session_file']
        : ['schedule', 'session_file'];
    await run(client, clearExamIssuesSql, [json(kinds)]);
    await run(client, insertExamIssuesSql, [json(issues)]);
    return {
      exams,
      failed: read.failed,
      sessions: read.sessions,
      unmatched,
    };
  });
};
