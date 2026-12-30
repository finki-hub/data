import {
  courseResolvedSql,
  key,
  laboratory,
  roomResolvedSql,
} from '../teaching/sql.js';

// The statements of the exam schedule import and of the course match
// rebuild. Every one runs inside a transaction that opened the guard of
// the exam writer (exams, exam_courses and exam_rooms share it).

// The lock of the import and the rebuild, held to the end of the
// transaction: two runs never clear and refill the exams at once.
export const examLockSql =
  "SELECT pg_advisory_xact_lock(hashtext('finki_hub.exam_writer'))";

// Every exam session with its schedule file, and whether its exams were
// stored after the file was uploaded (a replaced file is uploaded again).
export const sessionFilesSql = `SELECT e."id" AS "session", e."name", f."id" AS "file", f."type", f."filename_download",
  EXISTS (SELECT 1 FROM "exams" x WHERE x."session" = e."id" AND x."imported_at" > f."uploaded_on") AS "loaded"
FROM "exam_sessions" e
JOIN "directus_files" f ON f."id" = e."file"
ORDER BY e."id"`;

// Binding: the keys of updated files, as JSON. A row when an exam session
// links one of them.
export const examFileUsedSql = `SELECT 1 FROM "exam_sessions"
WHERE "file"::text IN (SELECT json_array_elements_text(?::json))
LIMIT 1`;

export const clearExamCoursesSql = 'DELETE FROM "exam_courses"';

export const clearExamRoomsSql = 'DELETE FROM "exam_rooms"';

// Binding: the sessions whose exams stay, as JSON: the ones whose file
// could not be read and the PDFs whose exams were loaded.
export const clearExamsSql = `DELETE FROM "exams"
WHERE "session"::text NOT IN (SELECT json_array_elements_text(?::json))`;

// Binding: the exams as JSON (ExamRow with its session). The match
// columns are set by the rebuild that follows in the same transaction.
export const insertExamsSql = `INSERT INTO "exams" ("session", "title", "subject", "date", "starts", "ends", "rooms", "by_arrangement", "course_match", "imported_at")
SELECT r."session", r."title", r."subject", r."date", r."starts", r."ends", r."rooms", r."by_arrangement", 'unmatched', now()
FROM json_to_recordset(?::json) AS r("session" integer, "title" text, "subject" text, "date" text, "starts" text, "ends" text, "rooms" text, "by_arrangement" boolean)`;

// Binding: the sessions whose file was replaced, as JSON. Their stored
// exams, which the new file's are compared to.
export const storedExamsSql = `SELECT "session", "title", "subject", "date", "starts", "ends", "rooms", "by_arrangement"
FROM "exams" WHERE "session"::text IN (SELECT json_array_elements_text(?::json))
ORDER BY "id"`;

// Binding: the changes as JSON (ExamChange with its session). A change is
// never deleted; the rebuild that follows links its courses.
export const insertExamChangesSql = `INSERT INTO "exam_changes" ("session", "kind", "title", "subject", "date_before", "starts_before", "ends_before", "rooms_before", "date", "starts", "ends", "rooms", "changed_at")
SELECT r."session", r."kind", r."title", r."subject", r."date_before", r."starts_before", r."ends_before", r."rooms_before", r."date", r."starts", r."ends", r."rooms", now()
FROM json_to_recordset(?::json) AS r("session" integer, "kind" text, "title" text, "subject" text, "date_before" text, "starts_before" text, "ends_before" text, "rooms_before" text, "date" text, "starts" text, "ends" text, "rooms" text)`;

export const clearExamChangeCoursesSql = 'DELETE FROM "exam_change_courses"';

// Every course a changed exam is for, matched as the exams' courses are.
export const insertExamChangeCoursesSql = `WITH ${courseResolvedSql('exam_changes')}
INSERT INTO "exam_change_courses" ("change", "course")
SELECT DISTINCT x."id", c."course"
FROM "exam_changes" x
JOIN subject_courses c ON c."subject" = x."subject" AND c."course" IS NOT NULL`;

// Every course an exam is for: the course its subject stands for, or
// each part's of a joint exam "A / B" whose parts all match, matched like
// the timetables' subjects.
export const insertExamCoursesSql = `WITH ${courseResolvedSql('exams')}
INSERT INTO "exam_courses" ("exam", "course")
SELECT DISTINCT x."id", c."course"
FROM "exams" x
JOIN subject_courses c ON c."subject" = x."subject" AND c."course" IS NOT NULL`;

// Every room name of an exam (joined with ", ", as the import writes
// them), with its exam and place in the list.
const examRoomNamesSql = `SELECT x."id" AS "exam", btrim(n."name") AS "name", n."position"
FROM "exams" x CROSS JOIN LATERAL unnest(string_to_array(x."rooms", ',')) WITH ORDINALITY AS n("name", "position")
WHERE btrim(n."name") <> ''`;

// Every room an exam is held in: each of its room names that stands for a
// room, matched as the timetables' classrooms are. "сите лаб" is every
// laboratory the session's other exams name as one ("лаб. 138", "200ц"); one
// written as a bare number ("117") is used as a classroom there. Two names for
// one room keep the first.
export const insertExamRoomsSql = `WITH exam_room_names AS (
  ${examRoomNamesSql}
),
${roomResolvedSql(`SELECT DISTINCT "name" AS "classroom", ${key('"name"')} AS "key" FROM exam_room_names`)},
named_rooms AS (
  SELECT n."exam", r."room", n."name", n."position"
  FROM exam_room_names n
  JOIN classroom_rooms r ON r."classroom" = n."name" AND r."room" IS NOT NULL
),
session_laboratories AS (
  SELECT DISTINCT x."session", n."room"
  FROM named_rooms n
  JOIN "exams" x ON x."id" = n."exam"
  JOIN "rooms" m ON m."id" = n."room"
  WHERE m."type" = '${laboratory}' AND ${key('n."name"')} <> ${key('m."name"')}
),
all_rooms AS (
  SELECT * FROM named_rooms
  UNION ALL
  SELECT n."exam", l."room", n."name", n."position"
  FROM exam_room_names n
  JOIN "exams" x ON x."id" = n."exam"
  JOIN session_laboratories l ON l."session" = x."session"
  WHERE ${key('n."name"')} = 'сите лаб'
)
INSERT INTO "exam_rooms" ("exam", "room", "name")
SELECT DISTINCT ON ("exam", "room") "exam", "room", "name"
FROM all_rooms
ORDER BY "exam", "room", "position"`;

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

// Binding: the kinds of issue the run read again, as JSON: their old rows
// go (an import without the discovery keeps the schedule issues).
export const clearExamIssuesSql = `DELETE FROM "exam_import_issues"
WHERE "kind" IN (SELECT json_array_elements_text(?::json))`;

// Binding: the issues as JSON ({kind, detail}).
export const insertExamIssuesSql = `INSERT INTO "exam_import_issues" ("kind", "detail", "imported_at")
SELECT r."kind", r."detail", now()
FROM json_to_recordset(?::json) AS r("kind" text, "detail" text)`;
