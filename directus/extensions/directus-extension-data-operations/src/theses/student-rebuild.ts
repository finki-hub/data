import { z } from 'zod';

import type { SqlClient } from '../coordination/sql-port.js';

import { json, openGuard, run } from '../coordination/sql-run.js';
import { thesisLockSql } from './sql.js';
import { thesisStudentMethods } from './student-vocabulary.js';
import { matchThesisStudents } from './students.js';

// The rebuild of master_thesis_students: every master's thesis with its
// student, rewritten whole, since the thesis import replaces the theses
// and their ids with them. It runs inside the thesis import and after an
// edit of a student or a manual thesis student (thesis-student-rebuild.ts).

export const thesisStudentThesesSql = `SELECT "id", "student_index" AS "index", "student_name" AS "name", "year"
FROM "master_theses"`;

export const thesisStudentRecordsSql = `SELECT "id", "index_number" AS "index", "name", "source_group" AS "group"
FROM "students"`;

export const thesisStudentOverridesSql = `SELECT "student_name" AS "name", "student"
FROM "master_thesis_student_overrides"`;

export const clearThesisStudentsSql = 'DELETE FROM "master_thesis_students"';

export const insertThesisStudentsSql = `INSERT INTO "master_thesis_students" ("thesis", "student", "match", "candidates")
SELECT r."thesis", r."student", r."match", r."candidates"
FROM json_to_recordset(?::json) AS r("thesis" integer, "student" integer, "match" text, "candidates" text)`;

const thesisRows = z.array(
  z.object({
    id: z.number().int(),
    index: z.string().nullable(),
    name: z.string().nullable(),
    year: z.number().int().nullable(),
  }),
);

const studentRows = z.array(
  z.object({
    group: z.string(),
    id: z.number().int(),
    index: z.string(),
    name: z.string(),
  }),
);

const overrideRows = z.array(
  z.object({ name: z.string(), student: z.number().int().nullable() }),
);

export type ThesisStudentSummary = {
  readonly linked: number;
  readonly theses: number;
};

const linked = new Set<string>(thesisStudentMethods);

export const rebuildThesisStudents = async (
  client: SqlClient,
): Promise<ThesisStudentSummary> => {
  await run(client, thesisLockSql);
  await openGuard(client, 'master_thesis_students');
  const theses = await run(client, thesisStudentThesesSql);
  const students = await run(client, thesisStudentRecordsSql);
  const overrides = await run(client, thesisStudentOverridesSql);
  const links = matchThesisStudents(
    thesisRows.parse(theses.rows),
    studentRows.parse(students.rows),
    overrideRows.parse(overrides.rows),
  );
  await run(client, clearThesisStudentsSql);
  if (links.length > 0)
    await run(client, insertThesisStudentsSql, [json(links)]);
  return {
    linked: links.filter(({ match }) => linked.has(match)).length,
    theses: links.length,
  };
};
