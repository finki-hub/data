import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import type { SqlClient } from '../directus/extensions/directus-extension-data-operations/src/coordination/sql-port.js';
import type { StatusView } from '../directus/extensions/directus-extension-data-operations/src/status-contract.js';

import {
  attentionListLimit,
  examSessionDays,
  foldSql,
  homoglyphsCyrillic,
  homoglyphsLatin,
  lookalikesFromYear,
  readAttention,
  staleAfterHours,
  thesisNamesYearsBack,
} from '../directus/extensions/directus-extension-data-operations/src/attention-reads.js';
import {
  attentionTotal,
  importStoppedText,
  moreText,
} from '../directus/extensions/directus-extension-data-operations/src/status-facts.js';

// A database stand-in that answers each statement by what it reads.
const fakeSql = (answers: {
  readonly exams?: readonly unknown[];
  readonly faculty?: readonly unknown[];
  readonly gaps?: readonly unknown[];
  readonly likelyTeachers?: readonly unknown[];
  readonly lookalikes: readonly unknown[];
  readonly stale: readonly unknown[];
  readonly students?: readonly unknown[];
  readonly theses?: readonly unknown[];
  readonly thesisStudents?: readonly unknown[];
  readonly unmatched: readonly unknown[];
}) => {
  const calls: Array<{ bindings: unknown; sql: string }> = [];
  const sql = {
    raw: (statement: string, bindings?: unknown) => {
      calls.push({ bindings, sql: statement });
      if (statement.includes('likely AS (')) {
        return Promise.resolve({ rows: answers.likelyTeachers ?? [] });
      }
      if (statement.includes('gaps AS (')) {
        return Promise.resolve({ rows: answers.gaps ?? [] });
      }
      if (statement.includes('moodle_left_uncounted')) {
        return Promise.resolve({ rows: answers.lookalikes });
      }
      if (statement.includes('thesis_names')) {
        return Promise.resolve({ rows: answers.theses ?? [] });
      }
      if (statement.includes('master_thesis_students')) {
        return Promise.resolve({ rows: answers.thesisStudents ?? [] });
      }
      if (statement.includes('student_moodle_links')) {
        return Promise.resolve({ rows: answers.students ?? [] });
      }
      if (statement.includes('exam_import_issues')) {
        return Promise.resolve({ rows: answers.exams ?? [] });
      }
      if (statement.includes('faculty_import_issues')) {
        return Promise.resolve({ rows: answers.faculty ?? [] });
      }
      if (statement.includes('room_match')) {
        return Promise.resolve({ rows: answers.unmatched });
      }
      return Promise.resolve({ rows: answers.stale });
    },
  } as unknown as SqlClient;
  return { calls, sql };
};

describe('Needs attention', () => {
  test('reads the look-alike Moodle courses, unmatched names and stopped imports', async () => {
    const { calls, sql } = fakeSql({
      gaps: [
        {
          academic_year: '2015/2016',
          course: 'Компјутерски компоненти',
          id: 1_862,
          label: 'Компјутерски Kомпоненти 2015-2016',
          total: '1',
        },
      ],
      students: [
        {
          id: 11,
          index_number: '221234',
          match: 'ambiguous',
          name: 'Ана Петровска',
          total: '2',
        },
      ],
      exams: [
        {
          detail: 'Распоред за испити: no Excel or PDF link',
          id: 3,
          kind: 'schedule',
          total: '1',
        },
      ],
      faculty: [
        {
          body: 'Teaching and research council',
          detail: null,
          id: 7,
          kind: 'unmatched_person',
          name: 'д-р Ново Лице',
          total: '2',
        },
      ],
      lookalikes: [
        {
          course: 'Применета криптографија',
          id: 9,
          label: 'Applied Cryptography II - 2025/2026/Z',
          total: '3',
        },
      ],
      stale: [
        {
          flow: 'Data / Import timetables',
          last_at: null,
          name: 'Timetables',
          stale: true,
        },
        {
          flow: 'Data / Import theses',
          last_at: '2026-11-19T05:00:00.000Z',
          name: 'Theses',
          stale: false,
        },
      ],
      likelyTeachers: [
        {
          id: 21,
          staff: 'Ана Анова',
          subjects: '3',
          teacher: 'Демонстратор 1',
          timetable: 'raspored-zimski-2026-27',
          total: '1',
        },
      ],
      thesisStudents: [
        {
          id: 12,
          kind: 'master',
          student_name: 'Ана Анова',
          total: '2',
          year: 2_014,
        },
        {
          id: 13,
          kind: 'bachelor',
          student_name: 'Марко Марков',
          total: '2',
          year: null,
        },
      ],
      theses: [
        {
          collection: 'master_theses',
          id: 1_309,
          name: 'Oğuzhan Ceylan',
          theses: '4',
          total: '8',
        },
      ],
      unmatched: [
        {
          collection: 'timetable_slots',
          id: 4,
          kind: 'room',
          name: 'Б 3.2',
          total: 1,
        },
      ],
    });

    await expect(readAttention(sql)).resolves.toEqual({
      gaps: {
        count: 1,
        items: [
          {
            academicYear: '2015/2016',
            course: 'Компјутерски компоненти',
            label: 'Компјутерски Kомпоненти 2015-2016',
            link: '/content/moodle_course_entries/1862',
          },
        ],
      },
      exams: {
        count: 1,
        items: [
          {
            detail: 'Распоред за испити: no Excel or PDF link',
            kind: 'schedule',
            link: '/content/exam_import_issues/3',
          },
        ],
      },
      faculty: {
        count: 2,
        items: [
          {
            body: 'Teaching and research council',
            detail: null,
            kind: 'unmatched_person',
            link: '/content/faculty_import_issues/7',
            name: 'д-р Ново Лице',
          },
        ],
      },
      lookalikes: {
        count: 3,
        items: [
          {
            course: 'Применета криптографија',
            label: 'Applied Cryptography II - 2025/2026/Z',
            link: '/content/moodle_course_entries/9',
          },
        ],
      },
      stale: [
        { flow: 'Data / Import timetables', lastAt: null, name: 'Timetables' },
      ],
      students: {
        count: 2,
        items: [
          {
            index: '221234',
            link: '/content/student_moodle_links/11',
            name: 'Ана Петровска',
            reason: 'ambiguous',
          },
        ],
      },
      theses: {
        count: 8,
        items: [
          {
            link: '/content/master_theses/1309',
            name: 'Oğuzhan Ceylan',
            theses: 4,
          },
        ],
      },
      likelyTeachers: {
        count: 1,
        items: [
          {
            link: '/content/timetable_slots/21',
            staff: 'Ана Анова',
            subjects: 3,
            teacher: 'Демонстратор 1',
            timetable: 'raspored-zimski-2026-27',
          },
        ],
      },
      thesisStudents: {
        count: 2,
        items: [
          {
            kind: 'master',
            link: '/content/master_thesis_students/12',
            name: 'Ана Анова',
            year: 2_014,
          },
          {
            kind: 'bachelor',
            link: '/content/bachelor_thesis_students/13',
            name: 'Марко Марков',
            year: null,
          },
        ],
      },
      unmatched: {
        count: 1,
        items: [
          { kind: 'room', link: '/content/timetable_slots/4', name: 'Б 3.2' },
        ],
      },
    });
    expect(calls.map(({ bindings }) => bindings)).toEqual([
      [lookalikesFromYear, attentionListLimit],
      [lookalikesFromYear, attentionListLimit],
      [examSessionDays, attentionListLimit],
      [attentionListLimit],
      [attentionListLimit],
      [thesisNamesYearsBack, attentionListLimit],
      [
        '["ambiguous","years_disagree","similar_only","manual_missing","manual_conflict","link_lost"]',
        attentionListLimit,
      ],
      [attentionListLimit],
      [30, attentionListLimit],
      [staleAfterHours, staleAfterHours, staleAfterHours, staleAfterHours],
    ]);
    // A course left uncounted on purpose, and an uncounted line of an
    // older curriculum or of few students, stay off the list.
    expect(calls[0]?.sql).toContain(
      'NOT EXISTS (SELECT 1 FROM moodle_left_uncounted u WHERE u.entry = e.id)',
    );
    expect(calls[0]?.sql).toContain(
      "substring(e.label from '(20[0-9]{2})')::integer >= ?",
    );
    expect(calls[0]?.sql).toContain('HAVING COUNT(*) >= 5');
    // Both sides of a name comparison fold the Latin look-alike letters.
    expect(calls[0]?.sql).toContain(foldSql('name'));
    expect(calls[0]?.sql).toContain(
      foldSql(String.raw`regexp_replace(c.label, '\s+', ' ', 'g')`),
    );
    // A gap: nothing counted in the year, at least 5 in the years around it,
    // and only before the current accreditations.
    expect(calls[1]?.sql).toContain('g.count = 0 AND g.year < ?');
    expect(calls[1]?.sql).toContain('p.year = g.year - 1 AND p.count >= 5');
    expect(calls[1]?.sql).toContain('n.year = g.year + 1 AND n.count >= 5');
    expect(calls[1]?.sql).toContain('g.course = l.course AND g.year = l.year');
    // A malformed academic year label is skipped, never cast.
    expect(calls[1]?.sql).toContain("WHERE y.label ~ '^[0-9]{4}/'");
    // Only the recent timetables, which courses.json reads.
    expect(calls[2]?.sql.match(/t\.recent/gu)).toHaveLength(3);
    // Thesis names of the last years that nothing matched; a Staff Name
    // without a staff member keeps its name off the list.
    expect(calls[5]?.sql).toContain(
      'n."year" >= EXTRACT(YEAR FROM now())::integer - ?',
    );
    expect(calls[5]?.sql).toContain(
      'NOT EXISTS (SELECT 1 FROM teacher_staff s WHERE s."teacher" = n."name")',
    );
    expect(calls[5]?.sql).toContain('FROM "bachelor_theses" t');
    expect(calls[5]?.sql).toContain('FROM "master_theses" t');
    // Only the students a person can settle: a student with no account
    // anywhere, or marked so by hand, stays off the list.
    expect(calls[6]?.sql).toContain('FROM student_moodle_links l');
    expect(calls[6]?.sql).toContain(
      'ORDER BY length(s.index_number) = 6 DESC, s.index_number DESC',
    );
    // Only the theses several students could be the student of.
    expect(calls[7]?.sql).toContain("WHERE l.match = 'ambiguous'");
  });
});

describe('Needs attention, empty and totalled', () => {
  test('counts nothing when every list is empty', async () => {
    const { sql } = fakeSql({ lookalikes: [], stale: [], unmatched: [] });

    await expect(readAttention(sql)).resolves.toEqual({
      exams: { count: 0, items: [] },
      faculty: { count: 0, items: [] },
      gaps: { count: 0, items: [] },
      likelyTeachers: { count: 0, items: [] },
      lookalikes: { count: 0, items: [] },
      stale: [],
      students: { count: 0, items: [] },
      theses: { count: 0, items: [] },
      thesisStudents: { count: 0, items: [] },
      unmatched: { count: 0, items: [] },
    });
  });

  test('totals every problem, failed calculations included', () => {
    const status = {
      attention: {
        exams: { count: 1, items: [] },
        faculty: { count: 4, items: [] },
        gaps: { count: 5, items: [] },
        likelyTeachers: { count: 1, items: [] },
        lookalikes: { count: 2, items: [] },
        stale: [{ flow: 'Data / Import theses', lastAt: null, name: 'Theses' }],
        students: { count: 7, items: [] },
        theses: { count: 6, items: [] },
        thesisStudents: { count: 2, items: [] },
        unmatched: { count: 3, items: [] },
      },
      domains: [
        {
          kind: 'calculation',
          label: 'Enrollments',
          name: 'enrollments',
          state: 'failed',
          waitingFor: [],
        },
        {
          kind: 'calculation',
          label: 'History',
          name: 'history_index',
          state: 'current',
          waitingFor: [],
        },
      ],
    } as unknown as StatusView;

    expect(attentionTotal(status)).toBe(33);
  });

  test('says how many rows a list leaves out and when an import last succeeded', () => {
    expect(moreText({ count: 30, items: [1, 2] })).toBe('And 28 more.');
    expect(moreText({ count: 2, items: [1, 2] })).toBeNull();
    expect(
      importStoppedText({
        flow: 'Data / Import theses',
        lastAt: '2026-11-17T05:00:00.813Z',
        name: 'Theses',
      }),
    ).toBe(
      'Theses: last success 2026-11-17 05:00:00 UTC. Run Data / Import theses to see why.',
    );
    expect(
      importStoppedText({
        flow: 'Data / Import timetables',
        lastAt: null,
        name: 'Timetables',
      }),
    ).toBe(
      'Timetables: last success never. Run Data / Import timetables to see why.',
    );
  });
});

describe('the look-alike fold', () => {
  test('folds the same look-alike letters as the Discord alert', () => {
    // deploy/alerts.py repeats the fold in its own query, so the dashboard
    // and the alert agree on which Moodle courses look like a course.
    const alerts = readFileSync('deploy/alerts.py', 'utf8');

    expect(alerts).toContain(
      `FOLD = "'${homoglyphsLatin}', '${homoglyphsCyrillic}'"`,
    );
    expect(homoglyphsLatin).toHaveLength(homoglyphsCyrillic.length);
  });
});
