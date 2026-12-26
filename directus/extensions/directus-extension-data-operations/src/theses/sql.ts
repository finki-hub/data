import { key, staffResolvedSql } from '../teaching/sql.js';
import { type ThesisTable, thesisTables } from './vocabulary.js';

// The statements of the thesis import and of the committee rebuild, per
// thesis table. Every one runs inside a transaction that opened the guard
// of the thesis writer (the thesis tables and their staff tables share
// it).

// The lock of the import and the rebuild, held to the end of the
// transaction: two rebuilds never clear and refill the staff tables at
// once.
export const thesisLockSql =
  "SELECT pg_advisory_xact_lock(hashtext('finki_hub.thesis_writer'))";

const quoted = (column: string): string => `"${column}"`;

// The theses carry no stable key, so every import replaces them all.
export const clearThesesSql = ({ table }: ThesisTable): string =>
  `DELETE FROM "${table}"`;

export const storedCountSql = ({ table }: ThesisTable): string =>
  `SELECT count(*)::integer AS "count" FROM "${table}"`;

export const clearCommitteeSql = ({ committee }: ThesisTable): string =>
  `DELETE FROM "${committee}"`;

// Binding: the theses as JSON (BachelorRow or MasterRow). The year is
// the day's, for grouping.
export const insertThesesSql = ({
  date,
  fields,
  table,
}: ThesisTable): string => {
  const columns = fields.map(quoted).join(', ');
  const values = fields.map((field) => `r.${quoted(field)}`).join(', ');
  const types = fields.map((field) => `${quoted(field)} text`).join(', ');
  return `INSERT INTO "${table}" (${columns}, "year", "imported_at")
SELECT ${values}, left(r.${quoted(date)}, 4)::integer, now()
FROM json_to_recordset(?::json) AS r(${types})`;
};

// Records the stage of each bachelor's thesis that differs from the last one
// recorded for it. A thesis is known by its student's index number and the
// day it was submitted. The first stage recorded for it has no day: the
// thesis may have reached it long before it was listed.
export const recordStagesSql = `INSERT INTO "bachelor_thesis_stages" ("student_index", "submitted", "status", "since")
SELECT t."student_index", t."submitted", t."status",
  CASE WHEN l."status" IS NOT NULL THEN to_char(now() AT TIME ZONE 'Europe/Skopje', 'YYYY-MM-DD') END
FROM (
  SELECT DISTINCT ON ("student_index", "submitted") "student_index", "submitted", "status"
  FROM "bachelor_theses"
  WHERE "student_index" IS NOT NULL AND "submitted" IS NOT NULL AND "status" IS NOT NULL
  ORDER BY "student_index", "submitted", "status"
) t
LEFT JOIN (
  SELECT DISTINCT ON ("student_index", "submitted") "student_index", "submitted", "status"
  FROM "bachelor_thesis_stages"
  ORDER BY "student_index", "submitted", "id" DESC
) l ON l."student_index" = t."student_index" AND l."submitted" = t."submitted"
WHERE l."status" IS DISTINCT FROM t."status"`;

// Every name a thesis of the table gives a staff member, with its role
// and the table the thesis is in.
const namesOf = ({ names, table }: ThesisTable): string => {
  const pairs = names
    .map(([role, column]) => `('${role}', t.${quoted(column)})`)
    .join(', ');
  return `SELECT t."id" AS "thesis", '${table}' AS "collection", t."year", r."role", r."name"
  FROM "${table}" t
  CROSS JOIN LATERAL (VALUES ${pairs}) AS r("role", "name")
  WHERE r."name" IS NOT NULL`;
};

const thesisTeachersSql = `SELECT DISTINCT "name" AS "teacher", ${key('"name"')} AS "key" FROM thesis_names`;

const resolvedSql = (names: string): string => `thesis_names AS (
  ${names}
),
${staffResolvedSql(thesisTeachersSql)}`;

// Every staff member's role on each thesis of the table, with the name the
// thesis gives them and its year, matched by name and through
// staff_aliases as the timetables' teachers are. A staff member named
// twice in one role keeps the first name.
export const insertCommitteeSql = (thesis: ThesisTable): string =>
  `WITH ${resolvedSql(namesOf(thesis))}
INSERT INTO "${thesis.committee}" ("thesis", "staff", "role", "name", "year")
SELECT DISTINCT ON (n."thesis", s."staff", n."role") n."thesis", s."staff", n."role", n."name", n."year"
FROM thesis_names n
JOIN teacher_staff s ON s."teacher" = n."name" AND s."staff" IS NOT NULL
ORDER BY n."thesis", s."staff", n."role", n."name"`;

const masterAuthorsSql = `SELECT DISTINCT "student_name" AS "teacher", ${key('"student_name"')} AS "key" FROM "master_theses" WHERE "student_name" IS NOT NULL`;

// Links each master's thesis to the staff member who wrote it, matched as
// the committee names are (reversed names and married surnames included).
// The bachelor's theses are left out: some staff names on them are
// namesakes'.
export const linkMasterAuthorsSql = `WITH ${staffResolvedSql(masterAuthorsSql)}
UPDATE "master_theses" t SET "staff" = a."staff"
FROM "master_theses" m
LEFT JOIN teacher_staff a ON a."teacher" = m."student_name"
WHERE m."id" = t."id" AND t."staff" IS DISTINCT FROM a."staff"`;

// The names of either kind of thesis no staff member or alias stands for,
// most frequent first.
export const unmatchedNamesSql = `WITH ${resolvedSql(thesisTables.map(namesOf).join('\n  UNION ALL\n  '))}
SELECT n."name", count(*)::integer AS "theses"
FROM thesis_names n
WHERE NOT EXISTS (SELECT 1 FROM teacher_staff s WHERE s."teacher" = n."name")
GROUP BY n."name"
ORDER BY 2 DESC, 1`;

// The names of the theses of the last few years (the year in their date
// is the current one less the binding, or later) that no staff member or
// alias stands for, most frequent first, each with its latest thesis and
// the table it is in. A staff alias without a staff member ignores its
// name, as for the timetables. Bindings: how many years back, the list
// limit.
export const recentUnmatchedNamesSql = `WITH ${resolvedSql(thesisTables.map(namesOf).join('\n  UNION ALL\n  '))}
SELECT n."name", count(DISTINCT (n."collection", n."thesis"))::integer AS "theses",
  (array_agg(n."collection" ORDER BY n."year" DESC, n."thesis" DESC))[1] AS "collection",
  (array_agg(n."thesis" ORDER BY n."year" DESC, n."thesis" DESC))[1] AS "id",
  COUNT(*) OVER () AS "total"
FROM thesis_names n
WHERE n."year" >= EXTRACT(YEAR FROM now())::integer - ?
  AND btrim(n."name") <> ''
  AND NOT EXISTS (SELECT 1 FROM teacher_staff s WHERE s."teacher" = n."name")
GROUP BY n."name"
ORDER BY 2 DESC, 1
LIMIT ?`;
