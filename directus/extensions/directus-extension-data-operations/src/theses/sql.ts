import { key, literals, staffResolvedSql } from '../teaching/sql.js';
import { graduatePositions } from '../teaching/vocabulary.js';
import { thesisStudentHints } from './student-vocabulary.js';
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

const titleLetters = (text: string): string =>
  `regexp_replace(lower(${text}), '[^[:alnum:]]', '', 'g')`;

// The faculty's list of master's theses also holds a few doctoral
// dissertations. Drops each: the candidate of a dissertation, with its title
// or its defence date.
export const dropDissertationsSql = `DELETE FROM "master_theses" m
USING "doctoral_dissertations" d
WHERE lower(m."student_name") = lower(d."student_name")
  AND (m."presented" = d."presented" OR ${titleLetters('m."title"')} = ${titleLetters('d."title"')})`;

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
export const linkMasterAuthorsSql = `WITH ${staffResolvedSql(masterAuthorsSql)}
UPDATE "master_theses" t SET "staff" = a."staff"
FROM "master_theses" m
LEFT JOIN teacher_staff a ON a."teacher" = m."student_name"
WHERE m."id" = t."id" AND t."staff" IS DISTINCT FROM a."staff"`;

const bachelorAuthorsSql = `SELECT DISTINCT "student_name" AS "teacher", ${key('"student_name"')} AS "key" FROM "bachelor_theses" WHERE "student_name" IS NOT NULL`;

// The index numbers of a bachelor's student: the third digit of a
// master's or doctoral one is 9 or 0. The five-digit numbers before 2011
// are bachelor's.
const bachelorIndexSql = (index: string): string =>
  `${index} !~ '^[0-9]{2}[09][0-9]{3}$'`;

// Links each bachelor's thesis to the staff member who wrote it. Many
// staff names on them are namesakes', so the name alone is not enough:
// - the staff member holds a position a recent graduate does, or wrote a
//   linked master's thesis no earlier than this one;
// - they were on no committee more than a year before it;
// - no other bachelor's student has the name, or the thesis has the mentor
//   of their master's thesis.
// A staff member with two such theses gets neither. Runs after the
// committees and the master's authors, which it reads.
export const linkBachelorAuthorsSql = `WITH ${staffResolvedSql(bachelorAuthorsSql)},
name_indexes AS (
  SELECT ${key('"name"')} AS "key", "index_number" AS "index" FROM "students"
  UNION
  SELECT ${key('"student_name"')}, "student_index" FROM "bachelor_theses"
),
shared_names AS (
  SELECT "key" FROM name_indexes WHERE ${bachelorIndexSql('"index"')}
  GROUP BY "key" HAVING count(DISTINCT "index") > 1
),
candidates AS (
  SELECT b."id", s."id" AS "staff", count(*) OVER (PARTITION BY s."id") AS "theses"
  FROM "bachelor_theses" b
  JOIN teacher_staff a ON a."teacher" = b."student_name"
  JOIN "staff" s ON s."id" = a."staff"
  WHERE (s."position" IN (${literals(graduatePositions)})
      OR EXISTS (SELECT 1 FROM "master_theses" m WHERE m."staff" = s."id" AND m."year" >= b."year"))
    AND NOT EXISTS (
      SELECT 1 FROM (
        SELECT "staff", "year" FROM "bachelor_thesis_staff"
        UNION ALL
        SELECT "staff", "year" FROM "master_thesis_staff"
      ) c WHERE c."staff" = s."id" AND c."year" < b."year" - 1)
    AND (${key('b."student_name"')} NOT IN (SELECT "key" FROM shared_names WHERE "key" IS NOT NULL)
      OR EXISTS (SELECT 1 FROM "master_theses" m WHERE m."staff" = s."id" AND ${key('m."mentor"')} = ${key('b."mentor"')}))
)
UPDATE "bachelor_theses" t SET "staff" = c."staff"
FROM "bachelor_theses" b
LEFT JOIN candidates c ON c."id" = b."id" AND c."theses" = 1
WHERE b."id" = t."id" AND t."staff" IS DISTINCT FROM c."staff"`;

// Publishes the index number of each master's thesis's student where the
// thesis gives none: a master's number (the third digit is 9; a manual
// student may be the same person's doctoral record, with 0) of a student
// matched by more than a hint. Runs after the students are matched.
export const matchedIndexesSql = `UPDATE "master_theses" t SET "matched_index" = f."index"
FROM (
  SELECT m."id", CASE
    WHEN m."student_index" IS NULL
      AND l."match" NOT IN (${literals(thesisStudentHints)})
      AND s."index_number" ~ '^[0-9]{2}9[0-9]{3}$'
    THEN s."index_number" END AS "index"
  FROM "master_theses" m
  LEFT JOIN "master_thesis_students" l ON l."thesis" = m."id"
  LEFT JOIN "students" s ON s."id" = l."student"
) f
WHERE f."id" = t."id" AND t."matched_index" IS DISTINCT FROM f."index"`;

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
