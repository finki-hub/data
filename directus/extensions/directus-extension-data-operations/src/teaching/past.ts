import type { SqlClient } from '../coordination/sql-port.js';

import { openGuard, run } from '../coordination/sql-run.js';
import { literals } from './sql.js';
import { professorPositions } from './vocabulary.js';

// Who taught a course before the timetables, and the courses no timetable
// lists (the master's): the professors in the course's page on Moodle. Being
// in one year's page is no proof (they may have studied there, or helped), so
// a professor counts for a year when they are in the page in most of the
// years around it. On the years the timetables cover, 97% of those did teach
// the course. Assistants are left out: most were students of the same pages.

// The years before and after a year that are looked at with it.
export const pastYearsAround = 2;
// The years of those a professor must be in the course's page.
export const pastYearsLeast = 4;
// Enough when the course ran in no other year of them.
export const pastRunsLeast = 3;
// An account in more courses than this in a year administers them.
export const pastCoursesMost = 30;
// More professors than this are in the page of a course nobody teaches: the
// team project, the internship, the diploma thesis.
export const pastProfessorsMost = 15;

export const clearPastTeachingSql = 'DELETE FROM "course_past_teaching"';

// Bindings: pastYearsAround, pastCoursesMost, pastYearsLeast,
// pastRunsLeast, pastProfessorsMost.
export const insertPastTeachingSql = `WITH pages AS MATERIALIZED (
  SELECT DISTINCT k."staff", l."course", l."academic_year", left(y."label", 4)::integer AS "year"
  FROM "staff_moodle_links" k
  JOIN "moodle_history_memberships" h ON h."moodle_user" = k."moodle_user"
  JOIN "moodle_counted_lines" l ON l."entry" = h."entry"
  JOIN "academic_years" y ON y."id" = l."academic_year"
  WHERE y."label" ~ '^[0-9]{4}/'
),
runs AS MATERIALIZED (
  SELECT DISTINCT "course", "year" FROM pages
),
loads AS (
  SELECT "staff", "year", COUNT(*) AS "courses" FROM pages GROUP BY "staff", "year"
),
-- How many of the years around each the course ran, and with them in it.
around AS (
  SELECT p."staff", p."course", p."academic_year", p."year", COUNT(*) AS "runs", COUNT(q."staff") AS "years"
  FROM pages p
  JOIN runs r ON r."course" = p."course" AND abs(r."year" - p."year") <= ?::integer
  LEFT JOIN pages q ON q."staff" = p."staff" AND q."course" = p."course" AND q."year" = r."year"
  GROUP BY p."staff", p."course", p."academic_year", p."year"
),
taught AS (
  SELECT a."course", a."staff", a."academic_year", a."year",
    COUNT(*) OVER (PARTITION BY a."course", a."year") AS "professors"
  FROM around a
  JOIN "staff" s ON s."id" = a."staff" AND s."position" IN (${literals(professorPositions)})
  JOIN loads o ON o."staff" = a."staff" AND o."year" = a."year" AND o."courses" <= ?::integer
  WHERE (a."years" >= ?::integer OR (a."years" = a."runs" AND a."runs" = ?::integer))
    AND NOT EXISTS (
      SELECT 1 FROM "bachelor_theses" b WHERE b."staff" = a."staff" AND b."year" >= a."year"
    )
)
INSERT INTO "course_past_teaching" ("course", "staff", "academic_year")
SELECT a."course", a."staff", a."academic_year"
FROM taught a
WHERE a."professors" <= ?::integer
  AND NOT EXISTS (
    SELECT 1 FROM "course_teaching" t JOIN "timetables" tt ON tt."id" = t."timetable"
    WHERE t."course" = a."course" AND tt."academic_year" = a."academic_year"
  )
ORDER BY a."academic_year", a."course", a."staff"`;

// Rebuilds the table inside the caller's transaction, after the staff links.
export const rebuildPastTeaching = async (client: SqlClient): Promise<void> => {
  await openGuard(client, 'course_past_teaching');
  await run(client, clearPastTeachingSql);
  await run(client, insertPastTeachingSql, [
    pastYearsAround,
    pastCoursesMost,
    pastYearsLeast,
    pastRunsLeast,
    pastProfessorsMost,
  ]);
};
