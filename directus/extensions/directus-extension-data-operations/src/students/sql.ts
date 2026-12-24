// The statements of the student link rebuild. Every one runs inside the
// transaction that opened the guard of the student link writer.

// The lock of the rebuild, held to the end of its transaction: two
// rebuilds never write the links at once.
export const studentLinkLockSql =
  "SELECT pg_advisory_xact_lock(hashtext('finki_hub.student_link_writer'))";

// Every student with the year of the first bachelor's thesis that carries
// their index number, which a thesis can pad with zeros, and the names on
// those theses; and the Moodle user of the one staff member their master's
// thesis or dissertation belongs to. Not by a thesis whose student the
// courses of their account told apart: that would prove the link by itself.
export const studentsSql = `SELECT s."id", s."index_number" AS "index", s."name", t."year" AS "thesis_year", coalesce(t."names", '{}') AS "thesis_names", a."moodle_user" AS "staff_user"
FROM "students" s
LEFT JOIN (
  SELECT ltrim("student_index", '0') AS "index", min("year") AS "year",
    array_agg(DISTINCT "student_name") FILTER (WHERE "student_name" IS NOT NULL) AS "names"
  FROM "bachelor_theses" WHERE "student_index" IS NOT NULL GROUP BY 1
) t ON t."index" = s."index_number"
LEFT JOIN (
  SELECT "student", min("staff") AS "staff" FROM (
    SELECT z."student", m."staff" FROM "master_thesis_students" z
    JOIN "master_theses" m ON m."id" = z."thesis"
    WHERE z."match" <> 'name_and_courses'
    UNION ALL
    SELECT z."student", d."staff" FROM "doctoral_dissertation_students" z
    JOIN "doctoral_dissertations" d ON d."id" = z."thesis"
  ) own
  GROUP BY "student" HAVING count(DISTINCT "staff") = 1
) o ON o."student" = s."id"
LEFT JOIN "staff_moodle_links" a ON a."staff" = o."staff"
ORDER BY s."id"`;

// Every Moodle user with its account number (courses.finki.ukim.mk, or
// oldcourses when only that is known), the courses of its counted course
// history, the first and last academic years of that history, the years
// with a second-cycle course, and whether the first year holds a course of
// the first or second semester of a curriculum.
export const moodleUsersSql = `WITH lines AS (
  SELECT DISTINCT h."moodle_user", left(y."label", 4)::integer AS "year", c."course"
  FROM "moodle_history_memberships" h
  JOIN "moodle_counted_lines" c ON c."entry" = h."entry"
  JOIN "academic_years" y ON y."id" = c."academic_year"
  WHERE y."label" ~ '^[0-9]{4}'
),
first_years AS (
  SELECT "moodle_user", min("year") AS "year", max("year") AS "last_year", array_agg(DISTINCT "course") AS "courses"
  FROM lines GROUP BY "moodle_user"
),
first_courses AS (
  SELECT l."moodle_user", bool_or(e."semester" IN (1, 2)) AS "first_courses"
  FROM lines l
  JOIN first_years f ON f."moodle_user" = l."moodle_user" AND f."year" = l."year"
  JOIN "course_curricula" cc ON cc."course" = l."course"
  JOIN "curriculum_entries" e ON e."id" = cc."entry"
  GROUP BY l."moodle_user"
),
master_years AS (
  SELECT l."moodle_user", array_agg(DISTINCT l."year") AS "years"
  FROM lines l
  JOIN "courses" co ON co."id" = l."course"
  WHERE co."degree_cycle" = 'second'
  GROUP BY l."moodle_user"
)
SELECT u."id", coalesce(u."ID_new", u."ID_old") AS "moodle_id", u."Name" AS "name", u."Mail" AS "mail",
  f."year" AS "first_year", f."last_year", coalesce(m."years", '{}') AS "master_years", c."first_courses", coalesce(f."courses", '{}') AS "courses"
FROM "moodle_users" u
LEFT JOIN first_years f ON f."moodle_user" = u."id"
LEFT JOIN first_courses c ON c."moodle_user" = u."id"
LEFT JOIN master_years m ON m."moodle_user" = u."id"
ORDER BY u."id"`;

export const manualLinksSql = `SELECT "student", "moodle_id", coalesce("shared", false) AS "shared" FROM "student_moodle_overrides"
WHERE "student" IS NOT NULL ORDER BY "id"`;

// The profile number of the account each student has, or had last: a new
// snapshot empties the account of every row and keeps the number.
export const previousLinksSql = `SELECT l."student", coalesce(u."ID_new", u."ID_old", l."last_profile") AS "last_profile"
FROM "student_moodle_links" l
LEFT JOIN "moodle_users" u ON u."id" = l."moodle_user"
WHERE coalesce(u."ID_new", u."ID_old", l."last_profile") IS NOT NULL`;

// Binding: every student's row as JSON ({student, moodle_user, match,
// score, candidates, last_profile}). Only a changed row is written, so matched_at tells
// when a student's link last changed.
export const upsertStudentLinksSql = `INSERT INTO "student_moodle_links" ("student", "moodle_user", "match", "score", "candidates", "last_profile", "matched_at")
SELECT r."student", r."moodle_user", r."match", r."score", r."candidates", r."last_profile", now()
FROM json_to_recordset(?::json) AS r("student" integer, "moodle_user" integer, "match" text, "score" integer, "candidates" text, "last_profile" integer)
ON CONFLICT ("student") DO UPDATE SET "moodle_user" = EXCLUDED."moodle_user", "match" = EXCLUDED."match",
  "score" = EXCLUDED."score", "candidates" = EXCLUDED."candidates", "last_profile" = EXCLUDED."last_profile", "matched_at" = EXCLUDED."matched_at"
WHERE ("student_moodle_links"."moodle_user", "student_moodle_links"."match", "student_moodle_links"."score", "student_moodle_links"."candidates", "student_moodle_links"."last_profile")
  IS DISTINCT FROM (EXCLUDED."moodle_user", EXCLUDED."match", EXCLUDED."score", EXCLUDED."candidates", EXCLUDED."last_profile")`;

// Binding: the students of the rebuild as JSON; the rows of any other go.
export const clearOtherStudentLinksSql = `DELETE FROM "student_moodle_links"
WHERE "student"::text NOT IN (SELECT json_array_elements_text(?::json))`;

// Every staff member with what tells their Moodle account.
export const staffSql = `SELECT "id", "name", "email", "courses" AS "profile" FROM "staff" ORDER BY "id"`;

// The Moodle users a staff member can be, with their number on
// courses.finki.ukim.mk: the one a profile link names, the one with their
// email, or a staff account. The pattern holds no question mark, which
// would be read as a binding.
// Binding: the pattern of a staff account's mail.
export const staffAccountsSql = `SELECT u."id", u."ID_new" AS "moodle_id", u."Name" AS "name", u."Mail" AS "mail"
FROM "moodle_users" u
WHERE lower(btrim(u."Mail")) LIKE ?
  OR lower(btrim(u."Mail")) IN (SELECT lower(btrim("email")) FROM "staff" WHERE "email" IS NOT NULL)
  OR u."ID_new"::text IN (SELECT substring("courses" from '[^a-z]id=([0-9]+)') FROM "staff" WHERE "courses" IS NOT NULL)
ORDER BY u."id"`;

// Binding: the links as JSON ({staff, moodle_user, match}). A staff member
// whose link changed or went loses the row first, so an account can move
// from one to another.
export const clearOtherStaffLinksSql = `DELETE FROM "staff_moodle_links" l
WHERE NOT EXISTS (SELECT 1 FROM json_to_recordset(?::json) AS r("staff" integer, "moodle_user" integer, "match" text)
  WHERE r."staff" = l."staff" AND r."moodle_user" = l."moodle_user" AND r."match" = l."match")`;

export const insertStaffLinksSql = `INSERT INTO "staff_moodle_links" ("staff", "moodle_user", "match")
SELECT r."staff", r."moodle_user", r."match"
FROM json_to_recordset(?::json) AS r("staff" integer, "moodle_user" integer, "match" text)
ON CONFLICT ("staff") DO NOTHING`;
