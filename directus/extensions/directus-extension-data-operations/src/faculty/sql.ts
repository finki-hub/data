import { courseResolvedSql, key, roomResolvedSql } from '../teaching/sql.js';

// The statements of the faculty structure import. Every one runs inside a
// transaction that opened the guard of the faculty writer (the four
// structure tables share it).

// The lock of the import, held to the end of the transaction: two imports
// never clear and refill the structure at once.
export const facultyLockSql =
  "SELECT pg_advisory_xact_lock(hashtext('finki_hub.faculty_writer'))";

// The staff the people are matched to.
export const staffRefsSql =
  'SELECT "id", "name", "email", "profile" FROM "staff"';

// The syllabus pages the published curricula link, each with the entries
// that link it ("Name (2018)"), in URL order. Read before the
// transaction: the pages are fetched first.
export const syllabusLinksSql = `SELECT e."url", string_agg(DISTINCT e."name" || ' (' || g."code" || ')', ', ') AS "entries"
FROM "curriculum_entries" e JOIN "curriculum_generations" g ON g."id" = e."generation"
WHERE g."published" AND e."url" IS NOT NULL
GROUP BY e."url" ORDER BY e."url"`;

// The syllabus links the last run reported missing, read before the
// issues are replaced.
export const flaggedSyllabiSql = `SELECT "detail" FROM "faculty_import_issues" WHERE "kind" = 'missing_syllabus'`;

// Binding: the literature of each syllabus page read that lists books, as
// JSON ({URL, literature}). Every entry linking the page takes it; an
// unchanged entry is not written, nor one whose page lists none.
export const updateLiteratureSql = `UPDATE "curriculum_entries" e SET "literature" = r."literature"
FROM json_to_recordset(?::json) AS r("url" text, "literature" json)
WHERE e."url" = r."url" AND e."literature"::jsonb IS DISTINCT FROM r."literature"::jsonb`;

// The holders of the latest term of the dean's office.
export const currentTermSql = `SELECT d."position", s."id" AS "staff", s."name", d."year"
FROM "deans_office" d JOIN "staff" s ON s."id" = d."staff"
WHERE d."year" = (SELECT max("year") FROM "deans_office")`;

// The structure tables, emptied before they are refilled: the import
// replaces them all, so a body the faculty drops is dropped here.
export const clearStructureSql: readonly string[] = [
  'DELETE FROM "institute_members"',
  'DELETE FROM "institutes"',
  'DELETE FROM "faculty_centers"',
  'DELETE FROM "faculty_import_issues"',
  'DELETE FROM "faculty_body_members"',
];

// The partners, emptied before they are refilled, only when the partners
// page was read.
export const clearPartnersSql = 'DELETE FROM "partners"';

// Binding: the institutes as JSON ({name, page, head}).
export const insertInstitutesSql = `INSERT INTO "institutes" ("name", "page", "head", "imported_at")
SELECT r."name", r."page", r."head", now()
FROM json_to_recordset(?::json) AS r("name" text, "page" text, "head" integer)`;

// Binding: the members as JSON ({institute: the institute's name, staff}).
export const insertMembersSql = `INSERT INTO "institute_members" ("institute", "staff")
SELECT i."id", r."staff"
FROM json_to_recordset(?::json) AS r("institute" text, "staff" integer)
JOIN "institutes" i ON i."name" = r."institute"`;

// Binding: the centers as JSON ({name, page, head}).
export const insertCentersSql = `INSERT INTO "faculty_centers" ("name", "page", "head", "imported_at")
SELECT r."name", r."page", r."head", now()
FROM json_to_recordset(?::json) AS r("name" text, "page" text, "head" integer)`;

// Binding: the issues as JSON ({kind, body, name, email, profile, detail}).
export const insertIssuesSql = `INSERT INTO "faculty_import_issues" ("kind", "body", "name", "email", "profile", "detail", "imported_at")
SELECT r."kind", r."body", r."name", r."email", r."profile", r."detail", now()
FROM json_to_recordset(?::json) AS r("kind" text, "body" text, "name" text, "email" text, "profile" text, "detail" text)`;

// Binding: the photos and biographies as JSON ({id, photo, bio}), by staff
// id. Only a row that changes is written.
export const updateProfilesSql = `UPDATE "staff" s SET "photo" = r."photo", "bio" = r."bio"
FROM json_to_recordset(?::json) AS r("id" integer, "photo" text, "bio" text)
WHERE s."id" = r."id" AND (s."photo" IS DISTINCT FROM r."photo" OR s."bio" IS DISTINCT FROM r."bio")`;

// Binding: the partners as JSON ({name, tier, website, sort}).
export const insertPartnersSql = `INSERT INTO "partners" ("name", "tier", "website", "sort", "imported_at")
SELECT r."name", r."tier", r."website", r."sort", now()
FROM json_to_recordset(?::json) AS r("name" text, "tier" text, "website" text, "sort" integer)`;

// The research projects, emptied (their members with them) before they are
// refilled, only when their site was read.
export const clearProjectsSql = 'DELETE FROM "research_projects"';

// Binding: the projects as JSON, under the numbers their site gives them.
export const insertProjectsSql = `INSERT INTO "research_projects" ("id", "name", "status", "programme", "funder", "call", "keywords", "goals", "results", "publications", "page", "changed", "imported_at")
SELECT r."id", r."name", r."status", r."programme", r."funder", r."call", r."keywords", r."goals", r."results", r."publications", r."page", r."changed", now()
FROM json_to_recordset(?::json) AS r("id" integer, "name" text, "status" text, "programme" text, "funder" text, "call" text, "keywords" text, "goals" text, "results" text, "publications" text, "page" text, "changed" text)`;

// Binding: their members as JSON ({project, staff, name, role}).
export const insertProjectMembersSql = `INSERT INTO "research_project_members" ("project", "staff", "name", "role")
SELECT r."project", r."staff", r."name", r."role"
FROM json_to_recordset(?::json) AS r("project" integer, "staff" integer, "name" text, "role" text)`;

// Binding: the semesters that were read, as JSON. Their subjects go, their
// courses and teachers with them; a semester the site no longer lists stays.
export const clearAllocationsSql = `DELETE FROM "teaching_allocations" a
USING json_to_recordset(?::json) AS r("academic_year" text, "term" text, "page" text)
LEFT JOIN "academic_years" y ON y."label" = r."academic_year"
WHERE a."page" = r."page" OR (a."academic_year" = y."id" AND a."term" = r."term")`;

// Binding: the subjects of those semesters as JSON.
export const insertAllocationsSql = `INSERT INTO "teaching_allocations" ("subject", "code", "academic_year", "term", "first_time", "page", "imported_at")
SELECT r."subject", r."code", y."id", r."term", r."first_time", r."page", now()
FROM json_to_recordset(?::json) AS r("subject" text, "code" text, "academic_year" text, "term" text, "first_time" integer, "page" text)
LEFT JOIN "academic_years" y ON y."label" = r."academic_year"`;

// The courses of every semester, the kept ones too: a course or an alias can
// be newer than they are.
export const clearAllocationCoursesSql =
  'DELETE FROM "teaching_allocation_courses"';

// Every course an allocated subject is, matched as the timetables' subjects
// are.
export const insertAllocationCoursesSql = `WITH ${courseResolvedSql('teaching_allocations')}
INSERT INTO "teaching_allocation_courses" ("allocation", "course")
SELECT DISTINCT a."id", c."course"
FROM "teaching_allocations" a
JOIN subject_courses c ON c."subject" = a."subject" AND c."course" IS NOT NULL`;

// Binding: the teachers as JSON, each with the page and name of the subject.
export const insertAllocationStaffSql = `INSERT INTO "teaching_allocation_staff" ("allocation", "staff", "name", "lectures", "exercises", "labs", "english", "mentoring")
SELECT a."id", r."staff", r."name", r."lectures", r."exercises", r."labs", r."english", r."mentoring"
FROM json_to_recordset(?::json) AS r("page" text, "subject" text, "staff" integer, "name" text, "lectures" real, "exercises" real, "labs" real, "english" boolean, "mentoring" boolean)
JOIN "teaching_allocations" a ON a."page" = r."page" AND a."subject" = r."subject"`;

// Binding: the cycle, then its events as JSON ({name, starts, ends, sort}).
// Replaces the events of that cycle only: a cycle whose feed could not be
// read keeps the ones the last run wrote.
export const replaceCalendarSql: readonly string[] = [
  'DELETE FROM "academic_calendar" WHERE "cycle" = ?',
  `INSERT INTO "academic_calendar" ("cycle", "name", "starts", "ends", "sort", "imported_at")
SELECT ?, r."name", r."starts", r."ends", r."sort", now()
FROM json_to_recordset(?::json) AS r("name" text, "starts" text, "ends" text, "sort" integer)`,
];

// The consultation slots, emptied before they are refilled, only when a
// profile lists any.
export const clearConsultationsSql = 'DELETE FROM "staff_consultations"';

// Binding: the slots as JSON ({staff, day, starts, ends, place, online}).
// The place is matched to a room as a timetable's classroom is. A place that
// names only a building ("АНЕКС ФЕИТ") is the staff member's office there.
export const insertConsultationsSql = `WITH slots AS (
  SELECT * FROM json_to_recordset(?::json) AS r("staff" integer, "day" integer, "starts" text, "ends" text, "place" text, "online" boolean)
),
${roomResolvedSql(`SELECT DISTINCT "place" AS "classroom", ${key('"place"')} AS "key" FROM slots WHERE "place" IS NOT NULL`)}
INSERT INTO "staff_consultations" ("staff", "day", "starts", "ends", "place", "room", "online", "imported_at")
SELECT s."staff", s."day", s."starts", s."ends", s."place",
  coalesce(
    (SELECT min(c."room") FROM classroom_rooms c WHERE c."classroom" = s."place"),
    (SELECT min(r."id") FROM "staff" m JOIN "rooms" r ON ${key('r."name"')} = ${key('m."cabinet"')}
      WHERE m."id" = s."staff" AND replace(${key('r."location"')}, ' на ', ' ') = replace(${key('s."place"')}, ' на ', ' ')
      HAVING count(*) = 1)
  ), s."online", now()
FROM slots s
ORDER BY s."staff", s."day", s."starts"`;

// Binding: the defences as JSON ({candidate, title, mentor, mentor_name,
// date, document}). Adds each defence whose day has passed (in Skopje) and whose
// candidate the table does not have yet, once per candidate: the latest
// announcement, so a defence moved to a later day waits for that day. A row
// of the same title and year is the same defence, its candidate's name
// corrected by hand. The
// rows stay editable by hand and are never changed or removed here.
export const insertDefencesSql = `INSERT INTO "doctoral_dissertations" ("student_name", "title", "mentor", "mentor_name", "presented", "year", "document")
SELECT r."candidate", r."title", r."mentor", r."mentor_name", r."date", left(r."date", 4)::integer, r."document"
FROM (
  SELECT DISTINCT ON (j."key") j.*
  FROM (
    SELECT x.*, lower(trim(regexp_replace(x."candidate", '[[:space:]]+', ' ', 'g'))) AS "key"
    FROM json_to_recordset(?::json) AS x("candidate" text, "title" text, "mentor" integer, "mentor_name" text, "date" text, "document" text)
  ) j
  ORDER BY j."key", j."date" DESC
) r
WHERE r."date" < to_char(now() AT TIME ZONE 'Europe/Skopje', 'YYYY-MM-DD')
  AND NOT EXISTS (
    SELECT 1 FROM "doctoral_dissertations" d
    WHERE lower(trim(regexp_replace(d."student_name", '[[:space:]]+', ' ', 'g'))) = r."key"
      OR (
        d."year" = left(r."date", 4)::integer
        AND lower(trim(regexp_replace(d."title", '[[:space:]]+', ' ', 'g'))) = lower(trim(regexp_replace(r."title", '[[:space:]]+', ' ', 'g')))
      )
  )`;

// Links the dissertations to the staff member who wrote them, where
// exactly one carries the candidate's name; a row that has one keeps it.
export const linkDissertationStaffSql = `UPDATE "doctoral_dissertations" d SET "staff" = s."id"
FROM (
  SELECT lower(trim(regexp_replace("name", '[[:space:]]+', ' ', 'g'))) AS "key", min("id") AS "id"
  FROM "staff"
  GROUP BY 1
  HAVING count(*) = 1
) s
WHERE d."staff" IS NULL
  AND lower(trim(regexp_replace(d."student_name", '[[:space:]]+', ' ', 'g'))) = s."key"`;

// Binding: the body members as JSON ({body, position, staff, sort}).
export const insertBodyMembersSql = `INSERT INTO "faculty_body_members" ("body", "position", "staff", "sort")
SELECT r."body", r."position", r."staff", r."sort"
FROM json_to_recordset(?::json) AS r("body" text, "position" text, "staff" integer, "sort" integer)`;

// The doctoral dissertations the repository's are matched to, read after
// the defences are added.
export const storedDissertationsSql =
  'SELECT "id", "student_name", "title", "year" FROM "doctoral_dissertations"';

// Binding: the repository's dissertations the table does not have, as JSON
// ({candidate, title, title_en, abstract, mentor, mentor_name, repository,
// document, presented, year}).
export const insertDissertationsSql = `INSERT INTO "doctoral_dissertations" ("student_name", "title", "title_en", "abstract", "mentor", "mentor_name", "repository", "document", "presented", "year")
SELECT r."candidate", r."title", r."title_en", r."abstract", r."mentor", r."mentor_name", r."repository", r."document", r."presented", r."year"
FROM json_to_recordset(?::json) AS r("candidate" text, "title" text, "title_en" text, "abstract" text, "mentor" integer, "mentor_name" text, "repository" text, "document" text, "presented" text, "year" integer)`;

// Binding: the repository's values for rows the table has, as JSON ({id,
// title, title_en, abstract, mentor, mentor_name, repository, document}).
// Only an empty field takes one: what a row holds, whether a person or an
// announcement wrote it, is never changed. A mentor name comes only with
// its mentor, so the two never disagree.
export const fillDissertationsSql = `UPDATE "doctoral_dissertations" d SET
  "title" = COALESCE(NULLIF(d."title", ''), r."title"),
  "title_en" = COALESCE(NULLIF(d."title_en", ''), r."title_en"),
  "abstract" = COALESCE(NULLIF(d."abstract", ''), r."abstract"),
  "repository" = COALESCE(NULLIF(d."repository", ''), r."repository"),
  "document" = COALESCE(NULLIF(d."document", ''), r."document"),
  "mentor" = CASE WHEN d."mentor" IS NULL AND NULLIF(d."mentor_name", '') IS NULL THEN r."mentor" ELSE d."mentor" END,
  "mentor_name" = CASE WHEN d."mentor" IS NULL AND NULLIF(d."mentor_name", '') IS NULL THEN r."mentor_name" ELSE d."mentor_name" END
FROM json_to_recordset(?::json) AS r("id" integer, "title" text, "title_en" text, "abstract" text, "mentor" integer, "mentor_name" text, "repository" text, "document" text)
WHERE d."id" = r."id" AND (
  (NULLIF(d."title", '') IS NULL AND r."title" IS NOT NULL)
  OR (NULLIF(d."title_en", '') IS NULL AND r."title_en" IS NOT NULL)
  OR (NULLIF(d."abstract", '') IS NULL AND r."abstract" IS NOT NULL)
  OR (NULLIF(d."repository", '') IS NULL AND r."repository" IS NOT NULL)
  OR (NULLIF(d."document", '') IS NULL AND r."document" IS NOT NULL)
  OR (d."mentor" IS NULL AND NULLIF(d."mentor_name", '') IS NULL AND r."mentor_name" IS NOT NULL)
)`;
