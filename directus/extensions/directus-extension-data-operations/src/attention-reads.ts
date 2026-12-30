import { z } from 'zod';

import type { SqlClient } from './coordination/sql-port.js';

import { examIssueKinds } from './exams/vocabulary.js';
import { issueKinds } from './faculty/vocabulary.js';
import { itemPage } from './managed-flows.js';
import { type AttentionView, unmatchedKinds } from './status-contract.js';
import { settledReasons } from './students/vocabulary.js';
import { key } from './teaching/sql.js';
import { recentUnmatchedNamesSql } from './theses/sql.js';

// The reads of the Needs attention section: data that is not linked up
// yet, each a bounded statement with bound values only.

// How many rows of each list the panel shows; the counts cover them all.
export const attentionListLimit = 25;

// An import whose last success is older than this has stopped: both run
// daily, so a day and two hours of slack.
export const staleAfterHours = 26;

// The first year of the current accreditations (2018 and 2023): an older
// Moodle course belongs to an earlier curriculum, which is not counted.
export const lookalikesFromYear = 2_018;

// How many years back the unmatched thesis names reach: this year's and
// last year's theses, so a new mentor missing from Staff is noticed while
// an old thesis of a former or outside committee member is not.
export const thesisNamesYearsBack = 1;

// How many days back an exam session counts as recent: a semester, so the
// names of the coming and the last session are noticed.
export const examSessionDays = 180;

// The Latin letters that look like a Cyrillic one, and those Cyrillic
// letters: a Moodle name typed with a Latin K or T ("Компјутерски
// Kомпоненти", "Менаџмент на ИКT") still looks like its course. Both sides
// of a comparison are lowercased and folded, so English names compare as
// before.
export const homoglyphsLatin = 'abcehjkmopstxy';
export const homoglyphsCyrillic = 'авсенјкморѕтху';

// A text lowercased with its Latin look-alike letters folded to Cyrillic.
export const foldSql = (text: string): string =>
  `translate(lower(${text}), '${homoglyphsLatin}', '${homoglyphsCyrillic}')`;

// The uncounted Moodle courses with a year in the name and at least 5
// students, unless listed in Left Uncounted, each with the course whose
// name, English name or Course Name (folded, of 6 letters or more) is the
// longest start of its folded name. A Course Name without a course wins
// like any other and then matches no course, so that name is left out.
// Only the Moodle courses whose year (the first in the name) meets
// `yearCondition` are compared, since comparing names is the costly part.
const lookalikesCte = (yearCondition: string): string => `candidates AS (
  SELECT e.id, e.label, substring(e.label from '(20[0-9]{2})')::integer AS year
  FROM moodle_course_entries e
  WHERE substring(e.label from '(20[0-9]{2})')::integer ${yearCondition}
    AND NOT EXISTS (SELECT 1 FROM moodle_counted_lines l WHERE l.entry = e.id)
    AND NOT EXISTS (SELECT 1 FROM moodle_left_uncounted u WHERE u.entry = e.id)
),
sized AS MATERIALIZED (
  SELECT c.id, c.label, c.year,
    ${foldSql(String.raw`regexp_replace(c.label, '\s+', ' ', 'g')`)} AS folded
  FROM candidates c
  JOIN moodle_history_memberships m ON m.entry = c.id
  GROUP BY c.id, c.label, c.year
  HAVING COUNT(*) >= 5
),
names AS MATERIALIZED (
  SELECT id, ${foldSql('name')} n FROM courses
  UNION SELECT id, ${foldSql('name_en')} FROM courses WHERE name_en IS NOT NULL
  UNION SELECT course, ${foldSql('name')} FROM course_aliases
),
lookalikes AS (
  SELECT s.id, s.label, s.year, best.id AS course
  FROM sized s
  JOIN LATERAL (
    SELECT names.id FROM names
    WHERE length(names.n) >= 6
      AND starts_with(s.folded, names.n)
    ORDER BY length(names.n) DESC LIMIT 1
  ) best ON TRUE
)`;

// Moodle courses of the current accreditations (their first year in the
// name is lookalikesFromYear or later) that look like a course but the
// last count counted for nothing; the most recent first. The alert in
// deploy/alerts.py posts the new ones of every year.
// Bindings: lookalikesFromYear, the list limit.
const lookalikeSql = `WITH ${lookalikesCte('>= ?')}
SELECT l.id, l.label, c.name AS course, COUNT(*) OVER () AS total
FROM lookalikes l
JOIN courses c ON c.id = l.course
ORDER BY l.year DESC, l.label
LIMIT ?`;

// Older look-alike Moodle courses (before lookalikesFromYear, which the
// list above leaves to the earlier curricula) that would fill a gap: their
// course counts nothing in their academic year but at least 5 students in
// the years before and after, so the count most likely misses them (a
// misspelled name, a renamed course). Bindings: lookalikesFromYear, the
// list limit.
// An academic year whose label does not start with its first year
// ("2015/2016") is skipped rather than failing the whole read.
const gapSql = `WITH counts AS MATERIALIZED (
  SELECT x.course, substring(y.label from '^([0-9]{4})/')::integer AS year, x.count
  FROM course_enrollments x
  JOIN academic_years y ON y.id = x.academic_year
  WHERE y.label ~ '^[0-9]{4}/'
),
gaps AS (
  SELECT g.course, g.year FROM counts g
  JOIN counts p ON p.course = g.course AND p.year = g.year - 1 AND p.count >= 5
  JOIN counts n ON n.course = g.course AND n.year = g.year + 1 AND n.count >= 5
  WHERE g.count = 0 AND g.year < ?
),
${lookalikesCte('IN (SELECT year FROM gaps)')}
SELECT l.id, l.label, c.name AS course,
  concat(l.year, '/', l.year + 1) AS academic_year, COUNT(*) OVER () AS total
FROM lookalikes l
JOIN gaps g ON g.course = l.course AND g.year = l.year
JOIN courses c ON c.id = l.course
ORDER BY l.year DESC, l.label
LIMIT ?`;

// The subjects, teachers and rooms of the recent timetables (the ones
// courses.json reads) that match no course, staff member or room, and the
// exam and room names of the recent exam sessions (one with an exam in the
// last examSessionDays days) that match no course or room, each with its
// first lesson, slot or exam. A room name matches when any exam links it in
// exam_rooms; one a room alias ignores (online) is left out. Bindings:
// examSessionDays, the list limit.
const unmatchedSql = `WITH recent_exams AS (
  SELECT x.* FROM exams x
  WHERE x.session IN (SELECT session FROM exams GROUP BY session HAVING max(date)::date >= CURRENT_DATE - ?::integer)
),
exam_room_names AS (
  SELECT x.id, btrim(n.name) AS name
  FROM recent_exams x CROSS JOIN LATERAL unnest(string_to_array(x.rooms, ',')) AS n(name)
  WHERE btrim(n.name) <> ''
)
SELECT kind, name, collection, MIN(id) AS id, COUNT(*) OVER () AS total
FROM (
  SELECT 'subject' AS kind, l.subject AS name, 'timetable_lessons' AS collection, l.id
  FROM timetable_lessons l JOIN timetables t ON t.id = l.timetable
  WHERE t.recent AND l.course_match = 'unmatched'
  UNION ALL
  SELECT 'teacher', l.teacher, 'timetable_lessons', l.id
  FROM timetable_lessons l JOIN timetables t ON t.id = l.timetable
  WHERE t.recent AND l.teacher_match = 'unmatched'
  UNION ALL
  SELECT 'room', s.classroom, 'timetable_slots', s.id
  FROM timetable_slots s JOIN timetables t ON t.id = s.timetable
  WHERE t.recent AND s.room_match = 'unmatched'
  UNION ALL
  SELECT 'exam', x.subject, 'exams', x.id
  FROM recent_exams x
  WHERE x.course_match = 'unmatched'
  UNION ALL
  SELECT 'exam_room', n.name, 'exams', n.id
  FROM exam_room_names n
  WHERE NOT EXISTS (SELECT 1 FROM exam_rooms r WHERE r.name = n.name)
    AND NOT EXISTS (SELECT 1 FROM room_aliases a WHERE a.room IS NULL AND ${key('a.name')} = ${key('n.name')})
) names
WHERE name IS NOT NULL
GROUP BY kind, name, collection
ORDER BY kind, name
LIMIT ?`;

// Accounts in more Moodle courses than this in a year administer them.
const teacherCoursesMost = 30;

// Who the unnamed demonstrators ("Демонстратор 1") of the recent timetables
// most likely are: the only staff member whose Moodle account is in a course
// of that year for every subject the demonstrator teaches (two or more), and
// whom the timetable does not name otherwise. Of the junior staff the
// timetables do name, this finds all 210 it answers for. A subject without a
// Moodle course is left out. Bindings: teacherCoursesMost, the list limit.
const likelyTeachersSql = `WITH unnamed AS (
  SELECT s.id AS slot, s.timetable, s.subject, btrim(n.name) AS teacher
  FROM timetable_slots s
  JOIN timetables t ON t.id = s.timetable AND t.recent
  CROSS JOIN LATERAL unnest(string_to_array(s.teachers, ',')) AS n(name)
  WHERE ${key('n.name')} LIKE 'демонст%'
    AND NOT EXISTS (SELECT 1 FROM timetable_slot_staff o WHERE o.slot = s.id AND o.teacher = btrim(n.name))
),
runs AS (
  SELECT DISTINCT u.timetable, t.academic_year, u.teacher, u.subject, l.entry
  FROM unnamed u
  JOIN timetables t ON t.id = u.timetable
  JOIN timetable_slot_courses c ON c.slot = u.slot
  JOIN moodle_counted_lines l ON l.course = c.course AND l.academic_year = t.academic_year
),
busy AS (
  SELECT k.staff, l.academic_year
  FROM staff_moodle_links k
  JOIN moodle_history_memberships m ON m.moodle_user = k.moodle_user
  JOIN moodle_counted_lines l ON l.entry = m.entry
  GROUP BY k.staff, l.academic_year
  HAVING COUNT(DISTINCT m.entry) > ?
),
fits AS (
  SELECT r.timetable, r.teacher, k.staff, COUNT(DISTINCT r.subject) AS subjects
  FROM runs r
  JOIN moodle_history_memberships m ON m.entry = r.entry
  JOIN staff_moodle_links k ON k.moodle_user = m.moodle_user
  WHERE NOT EXISTS (SELECT 1 FROM busy b WHERE b.staff = k.staff AND b.academic_year = r.academic_year)
    AND NOT EXISTS (
      SELECT 1 FROM timetable_slot_staff o JOIN timetable_slots s ON s.id = o.slot
      WHERE s.timetable = r.timetable AND o.staff = k.staff
    )
  GROUP BY r.timetable, r.teacher, k.staff
),
likely AS (
  SELECT f.timetable, f.teacher, MIN(f.staff) AS staff, MIN(f.subjects) AS subjects
  FROM fits f
  WHERE f.subjects >= 2
    AND f.subjects = (SELECT COUNT(DISTINCT r.subject) FROM runs r WHERE r.timetable = f.timetable AND r.teacher = f.teacher)
  GROUP BY f.timetable, f.teacher
  HAVING COUNT(*) = 1
)
SELECT (SELECT MIN(u.slot) FROM unnamed u WHERE u.timetable = l.timetable AND u.teacher = l.teacher) AS id,
  l.teacher, p.name AS staff, l.subjects, t.title AS timetable, COUNT(*) OVER () AS total
FROM likely l
JOIN staff p ON p.id = l.staff
JOIN timetables t ON t.id = l.timetable
ORDER BY t.date_from DESC, l.teacher
LIMIT ?`;

// The people of the faculty structure pages that match no staff member and
// the dean's office differences the last import recorded, in the order of
// the table. Bindings: the list limit.
const facultySql = `SELECT id, kind, body, name, detail, COUNT(*) OVER () AS total
FROM faculty_import_issues
ORDER BY kind, body, name, id
LIMIT ?`;

// What the last exam import could not read: the announced schedules first,
// then the session files. Bindings: the list limit.
const examIssuesSql = `SELECT id, kind, detail, COUNT(*) OVER () AS total
FROM exam_import_issues
ORDER BY kind, detail, id
LIMIT ?`;

// The students whose account a person has to pick or confirm: several
// accounts with their name, an account whose years disagree, only similar
// names, or a manual link that names no account or a taken one; newest
// students first (the six-digit numbers start with the enrollment year, and
// come before the older and external numberings). Bindings: the reasons as
// JSON, the list limit.
// The theses several students could be the student of, master's first,
// newest first. Binding: the list limit.
const thesisStudentsSql = `SELECT id, kind, student_name, year, COUNT(*) OVER () AS total
FROM (
  SELECT l.id, 'master' AS kind, t.student_name, t.year
  FROM master_thesis_students l
  JOIN master_theses t ON t.id = l.thesis
  WHERE l.match = 'ambiguous'
  UNION ALL
  SELECT l.id, 'bachelor', t.student_name, t.year
  FROM bachelor_thesis_students l
  JOIN bachelor_theses t ON t.id = l.thesis
  WHERE l.match = 'ambiguous'
) a
ORDER BY kind = 'master' DESC, year DESC NULLS LAST, student_name, id
LIMIT ?`;

const studentLinksSql = `SELECT l.id, l.match, s.index_number, s.name, COUNT(*) OVER () AS total
FROM student_moodle_links l
JOIN students s ON s.id = l.student
WHERE l.match IN (SELECT json_array_elements_text(?::json))
ORDER BY length(s.index_number) = 6 DESC, s.index_number DESC, l.id
LIMIT ?`;

const iso = (column: string): string =>
  `to_char(MAX(${column}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// The last success of each daily import and whether it is overdue.
// Bindings: staleAfterHours, four times. Every exam import stamps the
// exams it read, so their newest stamp is its last run.
const staleSql = `SELECT 'Timetables' AS name, 'Data / Import timetables' AS flow,
  ${iso('checked_at')} AS last_at,
  COALESCE(MAX(checked_at) < NOW() - make_interval(hours => ?), TRUE) AS stale
FROM timetables
UNION ALL
SELECT 'Theses', 'Data / Import theses', ${iso('imported_at')},
  COALESCE(MAX(imported_at) < NOW() - make_interval(hours => ?), TRUE)
FROM bachelor_theses
UNION ALL
SELECT 'Faculty structure', 'Data / Import faculty structure', ${iso('imported_at')},
  COALESCE(MAX(imported_at) < NOW() - make_interval(hours => ?), TRUE)
FROM institutes
UNION ALL
SELECT 'Exam schedules', 'Data / Import exam schedules', ${iso('imported_at')},
  COALESCE(MAX(imported_at) < NOW() - make_interval(hours => ?), TRUE)
FROM exams`;

const resultRows = <Row extends z.ZodType>(row: Row) =>
  z.object({ rows: z.array(row) });

const id = z.union([z.number().int(), z.string()]);
const total = z.coerce.number().int().nonnegative();

const lookalikeRow = z.object({
  course: z.string(),
  id,
  label: z.string(),
  total,
});

const gapRow = z.object({
  academic_year: z.string(),
  course: z.string(),
  id,
  label: z.string(),
  total,
});

const unmatchedRow = z.object({
  collection: z.string(),
  id,
  kind: z.enum(unmatchedKinds),
  name: z.string(),
  total,
});

const facultyRow = z.object({
  body: z.string(),
  detail: z.string().nullable(),
  id,
  kind: z.enum(issueKinds),
  name: z.string(),
  total,
});

const examIssueRow = z.object({
  detail: z.string().nullable(),
  id,
  kind: z.enum(examIssueKinds),
  total,
});

const thesisStudentRow = z.object({
  id,
  kind: z.enum(['bachelor', 'master']),
  student_name: z.string().nullable(),
  total,
  year: z.number().int().nullable(),
});

const studentLinkRow = z.object({
  id,
  index_number: z.string(),
  match: z.enum(settledReasons),
  name: z.string(),
  total,
});

const thesisNameRow = z.object({
  collection: z.enum(['bachelor_theses', 'master_theses']),
  id,
  name: z.string(),
  theses: z.coerce.number().int(),
  total,
});

const likelyTeacherRow = z.object({
  id,
  staff: z.string(),
  subjects: z.coerce.number().int(),
  teacher: z.string(),
  timetable: z.string(),
  total,
});

const staleRow = z.object({
  flow: z.string(),
  last_at: z.string().nullable(),
  name: z.string(),
  stale: z.boolean(),
});

export const readAttention = async (
  sql: SqlClient,
  limit: number = attentionListLimit,
): Promise<AttentionView> => {
  const lookalikes = resultRows(lookalikeRow).parse(
    await sql.raw(lookalikeSql, [lookalikesFromYear, limit]),
  ).rows;
  const gaps = resultRows(gapRow).parse(
    await sql.raw(gapSql, [lookalikesFromYear, limit]),
  ).rows;
  const unmatched = resultRows(unmatchedRow).parse(
    await sql.raw(unmatchedSql, [examSessionDays, limit]),
  ).rows;
  const faculty = resultRows(facultyRow).parse(
    await sql.raw(facultySql, [limit]),
  ).rows;
  const examIssues = resultRows(examIssueRow).parse(
    await sql.raw(examIssuesSql, [limit]),
  ).rows;
  const thesisNames = resultRows(thesisNameRow).parse(
    await sql.raw(recentUnmatchedNamesSql, [thesisNamesYearsBack, limit]),
  ).rows;
  const studentLinks = resultRows(studentLinkRow).parse(
    await sql.raw(studentLinksSql, [JSON.stringify(settledReasons), limit]),
  ).rows;
  const thesisStudents = resultRows(thesisStudentRow).parse(
    await sql.raw(thesisStudentsSql, [limit]),
  ).rows;
  const likelyTeachers = resultRows(likelyTeacherRow).parse(
    await sql.raw(likelyTeachersSql, [teacherCoursesMost, limit]),
  ).rows;
  const imports = resultRows(staleRow).parse(
    await sql.raw(staleSql, [
      staleAfterHours,
      staleAfterHours,
      staleAfterHours,
      staleAfterHours,
    ]),
  ).rows;
  return {
    exams: {
      count: examIssues[0]?.total ?? 0,
      items: examIssues.map((row) => ({
        detail: row.detail ?? '',
        kind: row.kind,
        link: itemPage('exam_import_issues', row.id),
      })),
    },
    faculty: {
      count: faculty[0]?.total ?? 0,
      items: faculty.map((row) => ({
        body: row.body,
        detail: row.detail,
        kind: row.kind,
        link: itemPage('faculty_import_issues', row.id),
        name: row.name,
      })),
    },
    gaps: {
      count: gaps[0]?.total ?? 0,
      items: gaps.map((row) => ({
        academicYear: row.academic_year,
        course: row.course,
        label: row.label,
        link: itemPage('moodle_course_entries', row.id),
      })),
    },
    likelyTeachers: {
      count: likelyTeachers[0]?.total ?? 0,
      items: likelyTeachers.map((row) => ({
        link: itemPage('timetable_slots', row.id),
        staff: row.staff,
        subjects: row.subjects,
        teacher: row.teacher,
        timetable: row.timetable,
      })),
    },
    lookalikes: {
      count: lookalikes[0]?.total ?? 0,
      items: lookalikes.map((row) => ({
        course: row.course,
        label: row.label,
        link: itemPage('moodle_course_entries', row.id),
      })),
    },
    stale: imports
      .filter(({ stale }) => stale)
      .map((row) => ({ flow: row.flow, lastAt: row.last_at, name: row.name })),
    students: {
      count: studentLinks[0]?.total ?? 0,
      items: studentLinks.map((row) => ({
        index: row.index_number,
        link: itemPage('student_moodle_links', row.id),
        name: row.name,
        reason: row.match,
      })),
    },
    theses: {
      count: thesisNames[0]?.total ?? 0,
      items: thesisNames.map((row) => ({
        link: itemPage(row.collection, row.id),
        name: row.name,
        theses: row.theses,
      })),
    },
    thesisStudents: {
      count: thesisStudents[0]?.total ?? 0,
      items: thesisStudents.map((row) => ({
        kind: row.kind,
        link: itemPage(`${row.kind}_thesis_students`, row.id),
        name: row.student_name ?? '',
        year: row.year,
      })),
    },
    unmatched: {
      count: unmatched[0]?.total ?? 0,
      items: unmatched.map((row) => ({
        kind: row.kind,
        link: itemPage(row.collection, row.id),
        name: row.name,
      })),
    },
  };
};
