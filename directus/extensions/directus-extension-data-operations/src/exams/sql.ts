import { courseResolvedSql } from '../teaching/sql.js';

// The statements of the exam schedule import and of the course match
// rebuild. Every one runs inside a transaction that opened the guard of
// the exam writer (exams and exam_courses share it).

// The lock of the import and the rebuild, held to the end of the
// transaction: two runs never clear and refill the exams at once.
export const examLockSql =
  "SELECT pg_advisory_xact_lock(hashtext('finki_hub.exam_writer'))";

// Every exam session with its schedule file.
export const sessionFilesSql = `SELECT e."id" AS "session", e."name", f."id" AS "file", f."type", f."filename_download"
FROM "exam_sessions" e
JOIN "directus_files" f ON f."id" = e."file"
ORDER BY e."id"`;

// Binding: the keys of updated files, as JSON. A row when an exam session
// links one of them.
export const examFileUsedSql = `SELECT 1 FROM "exam_sessions"
WHERE "file"::text IN (SELECT json_array_elements_text(?::json))
LIMIT 1`;

export const clearExamCoursesSql = 'DELETE FROM "exam_courses"';

// Binding: the sessions whose file could not be read, as JSON: their
// exams stay as the last good file gave them.
export const clearExamsSql = `DELETE FROM "exams"
WHERE "session"::text NOT IN (SELECT json_array_elements_text(?::json))`;

// Binding: the exams as JSON (ExamRow with its session). The match
// columns are set by the rebuild that follows in the same transaction.
export const insertExamsSql = `INSERT INTO "exams" ("session", "title", "subject", "date", "starts", "ends", "rooms", "by_arrangement", "course_match", "imported_at")
SELECT r."session", r."title", r."subject", r."date", r."starts", r."ends", r."rooms", r."by_arrangement", 'unmatched', now()
FROM json_to_recordset(?::json) AS r("session" integer, "title" text, "subject" text, "date" text, "starts" text, "ends" text, "rooms" text, "by_arrangement" boolean)`;

// Every course an exam is for: the course its subject stands for, or
// each part's of a joint exam "A / B" whose parts all match, matched like
// the timetables' subjects.
export const insertExamCoursesSql = `WITH ${courseResolvedSql('exams')}
INSERT INTO "exam_courses" ("exam", "course")
SELECT DISTINCT x."id", c."course"
FROM "exams" x
JOIN subject_courses c ON c."subject" = x."subject" AND c."course" IS NOT NULL`;

// Every exam's course (when its subject stands for exactly one) and how
// its subject matched; only changed rows are written.
export const matchExamsSql = `WITH ${courseResolvedSql('exams')},
matches AS (
  SELECT x."id",
    (SELECT min(c."course") FROM subject_courses c WHERE c."subject" = x."subject" AND c."course" IS NOT NULL
      HAVING count(DISTINCT c."course") = 1) AS "course",
    CASE
      WHEN EXISTS (SELECT 1 FROM subject_courses c WHERE c."subject" = x."subject" AND c."course" IS NOT NULL) THEN 'matched'
      WHEN EXISTS (SELECT 1 FROM subject_courses c WHERE c."subject" = x."subject") THEN 'ignored'
      ELSE 'unmatched'
    END AS "course_match"
  FROM "exams" x
)
UPDATE "exams" x SET "course" = m."course", "course_match" = m."course_match"
FROM matches m
WHERE m."id" = x."id"
  AND (x."course", x."course_match") IS DISTINCT FROM (m."course", m."course_match")`;

export const unmatchedExamsSql = `SELECT count(DISTINCT "subject")::integer AS "subjects"
FROM "exams" WHERE "course_match" = 'unmatched'`;
