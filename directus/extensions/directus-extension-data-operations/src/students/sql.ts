// The statements of the student link rebuild. Every one runs inside the
// transaction that opened the guard of the student link writer.

// The lock of the rebuild, held to the end of its transaction: two
// rebuilds never write the links at once.
export const studentLinkLockSql =
  "SELECT pg_advisory_xact_lock(hashtext('finki_hub.student_link_writer'))";

export const studentsSql = `SELECT "id", "index_number" AS "index", "name"
FROM "students" ORDER BY "id"`;

// Every Moodle user with its account number (courses.finki.ukim.mk, or
// oldcourses when only that is known), the courses of its counted course
// history, the first academic year of that history, and whether that year
// holds a course of the first or second semester of a curriculum.
export const moodleUsersSql = `WITH lines AS (
  SELECT DISTINCT h."moodle_user", left(y."label", 4)::integer AS "year", c."course"
  FROM "moodle_history_memberships" h
  JOIN "moodle_counted_lines" c ON c."entry" = h."entry"
  JOIN "academic_years" y ON y."id" = c."academic_year"
  WHERE y."label" ~ '^[0-9]{4}'
),
first_years AS (
  SELECT "moodle_user", min("year") AS "year", array_agg(DISTINCT "course") AS "courses"
  FROM lines GROUP BY "moodle_user"
),
first_courses AS (
  SELECT l."moodle_user", bool_or(e."semester" IN (1, 2)) AS "first_courses"
  FROM lines l
  JOIN first_years f ON f."moodle_user" = l."moodle_user" AND f."year" = l."year"
  JOIN "course_curricula" cc ON cc."course" = l."course"
  JOIN "curriculum_entries" e ON e."id" = cc."entry"
  GROUP BY l."moodle_user"
)
SELECT u."id", coalesce(u."ID_new", u."ID_old") AS "moodle_id", u."Name" AS "name", u."Mail" AS "mail",
  f."year" AS "first_year", c."first_courses", coalesce(f."courses", '{}') AS "courses"
FROM "moodle_users" u
LEFT JOIN first_years f ON f."moodle_user" = u."id"
LEFT JOIN first_courses c ON c."moodle_user" = u."id"
ORDER BY u."id"`;

export const manualLinksSql = `SELECT "student", "moodle_id" FROM "student_moodle_overrides"
WHERE "student" IS NOT NULL ORDER BY "id"`;

// Binding: every student's row as JSON ({student, moodle_user, match,
// score, candidates}). Only a changed row is written, so matched_at tells
// when a student's link last changed.
export const upsertStudentLinksSql = `INSERT INTO "student_moodle_links" ("student", "moodle_user", "match", "score", "candidates", "matched_at")
SELECT r."student", r."moodle_user", r."match", r."score", r."candidates", now()
FROM json_to_recordset(?::json) AS r("student" integer, "moodle_user" integer, "match" text, "score" integer, "candidates" text)
ON CONFLICT ("student") DO UPDATE SET "moodle_user" = EXCLUDED."moodle_user", "match" = EXCLUDED."match",
  "score" = EXCLUDED."score", "candidates" = EXCLUDED."candidates", "matched_at" = EXCLUDED."matched_at"
WHERE ("student_moodle_links"."moodle_user", "student_moodle_links"."match", "student_moodle_links"."score", "student_moodle_links"."candidates")
  IS DISTINCT FROM (EXCLUDED."moodle_user", EXCLUDED."match", EXCLUDED."score", EXCLUDED."candidates")`;

// Binding: the students of the rebuild as JSON; the rows of any other go.
export const clearOtherStudentLinksSql = `DELETE FROM "student_moodle_links"
WHERE "student"::text NOT IN (SELECT json_array_elements_text(?::json))`;
