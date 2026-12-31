import { z } from 'zod';

import type { SqlClient } from '../coordination/sql-port.js';

import { json, openGuard, run } from '../coordination/sql-run.js';
import {
  type EarlierRecord,
  matchEarlierRecords,
} from '../students/records.js';
import { matchDissertationStudents } from './dissertation-students.js';
import { dissertationStudentMethods } from './dissertation-vocabulary.js';
import { matchedIndexesSql, thesisLockSql } from './sql.js';
import { thesisStudentMethods } from './student-vocabulary.js';
import {
  bachelorThesisKind,
  masterThesisKind,
  matchThesisStudents,
  type StudentRecord,
  type ThesisKind,
} from './students.js';

// The rebuild of master_thesis_students, bachelor_thesis_students and
// doctoral_dissertation_students, and of the student_earlier_records read
// from them: every thesis with its student,
// rewritten whole, since the thesis import replaces the theses and
// their ids with them. It runs inside the thesis import and after an
// edit of a student, a manual thesis student or a doctoral dissertation
// (thesis-student-rebuild.ts).

type Table = {
  readonly kind: ThesisKind;
  readonly links: string;
  // The manual thesis students of the kind: a student's bachelor's and
  // master's index numbers are two records.
  readonly overrides: string;
  readonly theses: string;
};

export const thesisStudentTables: readonly Table[] = [
  {
    kind: masterThesisKind,
    links: 'master_thesis_students',
    overrides: 'master_thesis_student_overrides',
    theses: 'master_theses',
  },
  {
    kind: bachelorThesisKind,
    links: 'bachelor_thesis_students',
    overrides: 'bachelor_thesis_student_overrides',
    theses: 'bachelor_theses',
  },
];

export const thesisStudentThesesSql = ({ theses }: Table): string =>
  `SELECT "id", "student_index" AS "index", "student_name" AS "name", "year", "mentor"
FROM "${theses}"`;

// The bachelor's theses that carry a student's index number.
export const thesisStudentOwnThesesSql = `SELECT s."id" AS "student", b."id", b."year", b."mentor"
FROM "bachelor_theses" b
JOIN "students" s ON s."index_number" = b."student_index"`;

export const thesisStudentRecordsSql = `SELECT "id", "index_number" AS "index", "name", "source_group" AS "group"
FROM "students"`;

// The academic years (by their first year) each linked student's Moodle
// account took a second-cycle course in, as the counts counted it.
export const thesisStudentMasterYearsSql = `SELECT sl."student", array_agg(DISTINCT left(y."label", 4)::integer) AS "years"
FROM "student_moodle_links" sl
JOIN "moodle_history_memberships" m ON m."moodle_user" = sl."moodle_user"
JOIN "moodle_counted_lines" cl ON cl."entry" = m."entry"
JOIN "courses" co ON co."id" = cl."course"
JOIN "academic_years" y ON y."id" = cl."academic_year"
WHERE co."degree_cycle" = 'second' AND y."label" ~ '^[0-9]{4}'
GROUP BY sl."student"`;

export const dissertationsSql = `SELECT "id", "student_name" AS "name", "year"
FROM "doctoral_dissertations"`;

export const thesisStudentOverridesSql = ({ overrides }: Table): string =>
  `SELECT "student_name" AS "name", "student"
FROM "${overrides}"`;

// The table of the dissertations' students.
export const dissertationStudentTable = {
  links: 'doctoral_dissertation_students',
} as const;

type LinkTable = Pick<Table, 'links'>;

export const clearThesisStudentsSql = ({ links }: LinkTable): string =>
  `DELETE FROM "${links}"`;

export const insertThesisStudentsSql = ({ links }: LinkTable): string =>
  `INSERT INTO "${links}" ("thesis", "student", "match", "candidates")
SELECT r."thesis", r."student", r."match", r."candidates"
FROM json_to_recordset(?::json) AS r("thesis" integer, "student" integer, "match" text, "candidates" text)`;

// Every student with their Moodle account and the year of their thesis, once
// the theses have their students.
export const personRecordsSql = `SELECT s."id", s."index_number" AS "index", s."name", l."moodle_user" AS "account", t."year" AS "thesisYear"
FROM "students" s
LEFT JOIN "student_moodle_links" l ON l."student" = s."id"
LEFT JOIN (
  SELECT x."student", MIN(x."year") AS "year"
  FROM (
    SELECT bs."student", b."year" FROM "bachelor_thesis_students" bs JOIN "bachelor_theses" b ON b."id" = bs."thesis"
    UNION ALL
    SELECT ms."student", m."year" FROM "master_thesis_students" ms JOIN "master_theses" m ON m."id" = ms."thesis"
  ) x
  WHERE x."student" IS NOT NULL
  GROUP BY x."student"
) t ON t."student" = s."id"`;

export const clearEarlierRecordsSql = `DELETE FROM "student_earlier_records"`;

export const insertEarlierRecordsSql = `INSERT INTO "student_earlier_records" ("student", "earlier", "match")
SELECT r."student", r."earlier", r."match"
FROM json_to_recordset(?::json) AS r("student" integer, "earlier" integer, "match" text)`;

const personRows = z.array(
  z.object({
    account: z.number().int().nullable(),
    id: z.number().int(),
    index: z.string(),
    name: z.string(),
    thesisYear: z.number().int().nullable(),
  }),
);

const thesisRows = z.array(
  z.object({
    id: z.number().int(),
    index: z.string().nullable(),
    mentor: z.string().nullable(),
    name: z.string().nullable(),
    year: z.number().int().nullable(),
  }),
);

const dissertationRows = z.array(
  z.object({
    id: z.number().int(),
    name: z.string(),
    year: z.number().int(),
  }),
);

const ownThesisRows = z.array(
  z.object({
    id: z.number().int(),
    mentor: z.string().nullable(),
    student: z.number().int(),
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

const yearRows = z.array(
  z.object({ student: z.number().int(), years: z.array(z.number().int()) }),
);

const overrideRows = z.array(
  z.object({ name: z.string(), student: z.number().int().nullable() }),
);

export type ThesisStudentSummary = {
  readonly linked: number;
  readonly theses: number;
};

const linked = new Set<string>([
  ...dissertationStudentMethods,
  ...thesisStudentMethods,
]);

// The rows a statement reads.
const rowsOf = async (
  client: SqlClient,
  sql: string,
): Promise<readonly unknown[]> => {
  const { rows } = await run(client, sql);
  return rows;
};

const readStudents = async (client: SqlClient): Promise<StudentRecord[]> => {
  const records = studentRows.parse(
    await rowsOf(client, thesisStudentRecordsSql),
  );
  const years = new Map(
    yearRows
      .parse(await rowsOf(client, thesisStudentMasterYearsSql))
      .map(({ student, years: taken }) => [student, taken]),
  );
  const theses = Map.groupBy(
    ownThesisRows.parse(await rowsOf(client, thesisStudentOwnThesesSql)),
    ({ student }) => student,
  );
  return records.map((record) => ({
    ...record,
    masterYears: years.get(record.id) ?? [],
    theses: (theses.get(record.id) ?? []).map(({ id, mentor, year }) => ({
      id,
      mentor,
      year,
    })),
  }));
};

const writeLinks = async (
  client: SqlClient,
  table: LinkTable,
  links: readonly unknown[],
): Promise<void> => {
  await run(client, clearThesisStudentsSql(table));
  if (links.length > 0)
    await run(client, insertThesisStudentsSql(table), [json(links)]);
};

const writeEarlierRecords = async (client: SqlClient): Promise<void> => {
  const records: EarlierRecord[] = matchEarlierRecords(
    personRows.parse(await rowsOf(client, personRecordsSql)),
  );
  await run(client, clearEarlierRecordsSql);
  if (records.length > 0)
    await run(client, insertEarlierRecordsSql, [json(records)]);
};

export const rebuildThesisStudents = async (
  client: SqlClient,
): Promise<ThesisStudentSummary> => {
  await run(client, thesisLockSql);
  await openGuard(client, 'master_thesis_students');
  const students = await readStudents(client);
  let theses = 0;
  let found = 0;
  for (const table of thesisStudentTables) {
    const rows = thesisRows.parse(
      await rowsOf(client, thesisStudentThesesSql(table)),
    );
    const overrides = overrideRows.parse(
      await rowsOf(client, thesisStudentOverridesSql(table)),
    );
    const links = matchThesisStudents(rows, students, {
      kind: table.kind,
      overrides,
    });
    await writeLinks(client, table, links);
    theses += links.length;
    found += links.filter(({ match }) => linked.has(match)).length;
  }
  await run(client, matchedIndexesSql);
  const dissertations = matchDissertationStudents(
    dissertationRows.parse(await rowsOf(client, dissertationsSql)),
    students,
  );
  await writeLinks(client, dissertationStudentTable, dissertations);
  theses += dissertations.length;
  found += dissertations.filter(({ match }) => linked.has(match)).length;
  await writeEarlierRecords(client);
  return { linked: found, theses };
};
