import { describe, expect, test } from 'vitest';

import { completedEnrollments } from '../directus/extensions/directus-extension-data-operations/src/coordinate.js';
import { registerStudentLinkRebuild } from '../directus/extensions/directus-extension-data-operations/src/student-link-rebuild.js';
import {
  enrollmentYear,
  type ManualLink,
  matchStudents,
  type MoodleUserRow,
  type StudentRow,
  yearScore,
} from '../directus/extensions/directus-extension-data-operations/src/students/match.js';
import {
  nameKey,
  similarNames,
} from '../directus/extensions/directus-extension-data-operations/src/students/names.js';
import {
  candidateLine,
  studentLinkRows,
} from '../directus/extensions/directus-extension-data-operations/src/students/rebuild.js';

// Ten students a year whose names are their own, and their accounts:
// Moodle numbers the accounts of each year's students in one block (2020
// from 1000, 2021 from 2000, 2022 from 3000), which the matcher learns.
// Half enrolled in programme 1 and take courses 1 to 3, half in programme
// 3 and take courses 7 to 9.
const programmeCourses = { 1: [1, 2, 3], 3: [7, 8, 9] } as const;
const cohortYears = [2_020, 2_021, 2_022] as const;

const cohort = (): { students: StudentRow[]; users: MoodleUserRow[] } => {
  const students: StudentRow[] = [];
  const users: MoodleUserRow[] = [];
  for (const year of cohortYears) {
    for (let n = 0; n < 10; n += 1) {
      const id = (year - 2_000) * 100 + n;
      const name = `Студент${String(id)} Тестовски`;
      const code = n < 5 ? 1 : 3;
      students.push({
        id,
        index: `${String(year - 2_000)}${String(code)}0${String(n).padStart(2, '0')}`,
        name,
      });
      users.push({
        courses: programmeCourses[code],
        firstCourses: true,
        firstYear: year,
        id: 10_000 + id,
        mail: null,
        moodleId: (year - 2_019) * 1_000 + n,
        name,
      });
    }
  }
  return { students, users };
};

const user = (
  id: number,
  name: string,
  [moodleId, firstYear]: readonly [number, null | number],
): MoodleUserRow => ({
  courses: [],
  firstCourses: firstYear !== null,
  firstYear,
  id,
  mail: null,
  moodleId,
  name,
});

const ana = (index: string, id: number): StudentRow => ({
  id,
  index,
  name: 'Ана Анова',
});

const similar = (a: string, b: string): boolean =>
  similarNames(a.split(' '), b.split(' '));

describe('student names and years', () => {
  test('compares names in any order, in either script, hyphens as spaces', () => {
    expect(nameKey('Davchev Jovan')).toBe(nameKey('Јован Давчев'));
    expect(nameKey('Peshevski Dimitar')).toBe(nameKey('Димитар Пешевски'));
    expect(nameKey('Алп-Тимучин Торос')).toBe(nameKey('Торос Алп Тимучин'));
    expect(nameKey('  ЛИРИМ   Хамити ')).toBe(nameKey('Лирим Хамити'));
  });

  test('reads the enrollment year from a six-digit index only', () => {
    expect(enrollmentYear('221234')).toBe(2_022);
    expect(enrollmentYear('111001')).toBe(2_011);
    expect(enrollmentYear('12345')).toBeNull();
    expect(enrollmentYear('ext123456')).toBeNull();
  });

  test('takes a spelling, a missing word or one typo as a similar name', () => {
    expect(similar('Еди Суљо', 'Еди Суло')).toBeTruthy();
    expect(similar('Ана Ристовска Петрова', 'Ана Ристовска')).toBeTruthy();
    expect(similar('Иван Палитов', 'Иван Пилатов')).toBeTruthy();
    expect(similar('Ана Ристовска', 'Ана Петровска')).toBe(false);
    expect(similar('Евица Лазова', 'Евица Дојовска')).toBe(false);
    expect(similar('Ана', 'Ана Ристовска')).toBe(false);
  });

  test('scores the years an account shows against the enrollment year', () => {
    const account = {
      accountYear: 2_022,
      firstCourses: true,
      firstYear: 2_022,
    };

    expect(yearScore(2_022, account)).toBe(5);
    expect(yearScore(null, account)).toBe(0);
    expect(yearScore(2_021, account)).toBe(1);
    expect(
      yearScore(2_022, {
        accountYear: null,
        firstCourses: null,
        firstYear: null,
      }),
    ).toBe(0);
    // An account made years later, with courses before the enrollment.
    expect(
      yearScore(2_020, {
        accountYear: 2_022,
        firstCourses: false,
        firstYear: 2_016,
      }),
    ).toBe(-4);
  });
});

// Two students of one name, year and programme, and an account of the name
// made ten years before; a hundred others of the year tell that those who
// took their last courses in 2023 submitted a thesis in 2024.
const graduates = (lastYears: readonly [number, number]) => {
  const { students, users } = cohort();
  const others = Array.from({ length: 100 }, (_, n) => ({
    graduated: n % 2 === 0,
    id: 5_000 + n,
    name: `Друг${String(n)} Тестовски`,
  }));
  const twin = 'Ана Анова';
  return matchStudents(
    [
      ...students,
      ...others.map(({ graduated, id, name }) => ({
        id,
        index: `2010${String(id).slice(-2)}`,
        name,
        thesisYear: graduated ? 2_024 : null,
      })),
      { id: 1, index: '201991', name: twin, thesisYear: 2_024 },
      { id: 2, index: '201992', name: twin, thesisYear: null },
    ],
    [
      ...users,
      ...others.map(({ graduated, id, name }) => ({
        ...user(id, name, [1_100 + id - 5_000, 2_020]),
        courses: [1, 2, 3],
        lastYear: graduated ? 2_023 : 2_026,
      })),
      ...lastYears.map((lastYear, n) => ({
        ...user(11 + n, twin, [1_050 + n, 2_020]),
        courses: [1, 2, 3],
        lastYear,
      })),
      user(13, twin, [1, 2_010]),
    ],
  );
};

describe('matching students to Moodle accounts', () => {
  test('links a name only one student and one account carry', () => {
    const { students, users } = cohort();
    const { attention, links } = matchStudents(students, users);

    expect(attention).toEqual([]);
    expect(links).toHaveLength(30);
    expect(links.every(({ method }) => method === 'name')).toBeTruthy();
    expect(links[0]).toEqual({
      method: 'name',
      moodleUser: 12_000,
      score: 5,
      student: 2_000,
    });
  });

  test('tells two students of one name apart by their enrollment year', () => {
    const { students, users } = cohort();
    const { links } = matchStudents(
      [
        ...students,
        { id: 1, index: '211500', name: 'Марко Марковски' },
        { id: 2, index: '221500', name: 'Марковски Марко' },
      ],
      [
        ...users,
        user(91, 'Марко Марковски', [3_050, 2_022]),
        user(92, 'Марко Марковски', [2_050, 2_021]),
      ],
    );

    expect(links.filter(({ student }) => student < 10)).toEqual([
      { method: 'name_and_year', moodleUser: 92, score: 5, student: 1 },
      { method: 'name_and_year', moodleUser: 91, score: 5, student: 2 },
    ]);
  });

  test('leaves two students of one name and year to a person, with the candidates', () => {
    const { students, users } = cohort();
    const { attention, links } = matchStudents(
      [
        ...students,
        { id: 1, index: '221501', name: 'Ана Анова' },
        { id: 2, index: '221502', name: 'Ана Анова' },
      ],
      [
        ...users,
        user(91, 'Ана Анова', [3_060, 2_022]),
        user(92, 'Ана Анова', [3_061, 2_022]),
      ],
    );

    expect(links.filter(({ student }) => student < 10)).toEqual([]);
    expect(attention).toEqual([
      {
        candidates: [
          {
            accountYear: 2_022,
            firstYear: 2_022,
            moodleUser: 91,
            score: 5,
            similar: false,
          },
          {
            accountYear: 2_022,
            firstYear: 2_022,
            moodleUser: 92,
            score: 5,
            similar: false,
          },
        ],
        reason: 'ambiguous',
        student: 1,
      },
      expect.objectContaining({ reason: 'ambiguous', student: 2 }),
    ]);
  });

  test('tells two students of one name and year apart by the courses of their programme', () => {
    const { students, users } = cohort();
    const { attention, links } = matchStudents(
      [
        ...students,
        { id: 1, index: '221501', name: 'Ана Анова' },
        { id: 2, index: '223501', name: 'Ана Анова' },
      ],
      [
        ...users,
        { ...user(91, 'Ана Анова', [3_060, 2_022]), courses: [7, 8, 9] },
        { ...user(92, 'Ана Анова', [3_061, 2_022]), courses: [1, 2, 3] },
      ],
    );

    expect(attention).toEqual([]);
    expect(links.filter(({ student }) => student < 10)).toEqual([
      { method: 'name_and_courses', moodleUser: 92, score: 5, student: 1 },
      { method: 'name_and_courses', moodleUser: 91, score: 5, student: 2 },
    ]);
  });

  test('keeps the one account of a name with the student whose programme it fits', () => {
    const { students, users } = cohort();
    const account = {
      ...user(91, 'Ана Анова', [3_060, 2_022]),
      courses: [7, 8, 9],
    };
    const match = (...added: StudentRow[]) =>
      matchStudents([...students, ...added], [...users, account]);

    const { attention, links } = match(ana('223501', 1), ana('221501', 2));

    expect(links.filter(({ student }) => student < 10)).toEqual([
      { method: 'name_and_courses', moodleUser: 91, score: 5, student: 1 },
    ]);
    // The other one waits for no account that is taken.
    expect(attention).toEqual([
      { candidates: [], reason: 'no_account', student: 2 },
    ]);

    // Nobody learned what the students of programme 6 take, or both are in
    // the same one: a person decides.
    for (const other of ['226501', '223502']) {
      const undecided = match(ana('223501', 1), ana(other, 2));

      expect(
        undecided.attention.map(({ reason, student }) => [student, reason]),
      ).toEqual([
        [1, 'ambiguous'],
        [2, 'ambiguous'],
      ]);
    }
  });

  test("tells two students of one name, year and programme apart by a bachelor's thesis", () => {
    const { links } = graduates([2_026, 2_023]);

    expect(links.filter(({ student }) => student <= 2)).toEqual([
      { method: 'name_and_courses', moodleUser: 12, score: 5, student: 1 },
      { method: 'name_and_courses', moodleUser: 11, score: 5, student: 2 },
    ]);
  });

  test('leaves them to a person when both accounts end the same year', () => {
    const { attention } = graduates([2_023, 2_023]);

    expect(
      attention.map(({ reason, student }) => ({ reason, student })),
    ).toEqual([
      { reason: 'ambiguous', student: 1 },
      { reason: 'ambiguous', student: 2 },
    ]);
  });

  test("links a master's student by second-cycle courses, and the other of the name by elimination", () => {
    const { students, users } = cohort();
    const { links } = matchStudents(
      [
        ...students,
        { id: 1, index: '209001', name: 'Ана Анова' },
        { id: 2, index: '201001', name: 'Ана Анова' },
      ],
      [
        ...users,
        user(11, 'Ана Анова', [1_050, 2_020]),
        {
          ...user(12, 'Ана Анова', [1_051, 2_020]),
          masterYears: [2_021],
        },
      ],
    );

    expect(links.filter(({ student }) => student <= 2)).toEqual([
      { method: 'name_and_courses', moodleUser: 12, score: 5, student: 1 },
      { method: 'name_and_year', moodleUser: 11, score: 5, student: 2 },
    ]);
  });

  test('links the one way the years fit every student of a name', () => {
    const { students, users } = cohort();
    // Each account fits Ана from 2022 as well as the other does, and the
    // older one fits Ана from 2021 as well; no pair leads, but only one way
    // fits both students.
    const { attention, links } = matchStudents(
      [
        ...students,
        { id: 1, index: '211501', name: 'Ана Анова' },
        { id: 2, index: '221502', name: 'Ана Анова' },
      ],
      [
        ...users,
        user(91, 'Ана Анова', [3_060, 2_021]),
        user(92, 'Ана Анова', [3_061, 2_023]),
      ],
    );

    expect(attention).toEqual([]);
    expect(links.filter(({ student }) => student < 10)).toEqual([
      { method: 'name_and_year', moodleUser: 91, score: 3, student: 1 },
      { method: 'name_and_year', moodleUser: 92, score: 3, student: 2 },
    ]);
  });

  test('settles a pair by hand, and the rest of the name by elimination', () => {
    const { students, users } = cohort();
    const { attention, links } = matchStudents(
      [
        ...students,
        { id: 1, index: '221501', name: 'Ана Анова' },
        { id: 2, index: '221502', name: 'Ана Анова' },
      ],
      [
        ...users,
        user(91, 'Ана Анова', [3_060, 2_022]),
        user(92, 'Ана Анова', [3_061, 2_022]),
      ],
      [{ moodleId: 3_061, student: 1 }],
    );

    expect(attention).toEqual([]);
    expect(links.filter(({ student }) => student < 10)).toEqual([
      { method: 'manual', moodleUser: 92, score: 0, student: 1 },
      { method: 'name_and_year', moodleUser: 91, score: 5, student: 2 },
    ]);
  });

  test('does not link a unique name whose years point to someone else', () => {
    const { students, users } = cohort();
    const { attention, links } = matchStudents(
      [...students, { id: 1, index: '201600', name: 'Петар Петров' }],
      [...users, user(91, 'Петар Петров', [3_070, 2_016])],
    );

    expect(links.some(({ student }) => student === 1)).toBe(false);
    expect(attention).toEqual([
      {
        candidates: [
          {
            accountYear: 2_022,
            firstYear: 2_016,
            moodleUser: 91,
            score: -4,
            similar: false,
          },
        ],
        reason: 'years_disagree',
        student: 1,
      },
    ]);
  });

  test('links a similar name only when its years fit and nothing else does', () => {
    const { students, users } = cohort();
    const { attention, links } = matchStudents(
      [
        ...students,
        { id: 1, index: '221700', name: 'Ана Ристовска-Петрова' },
        { id: 2, index: '221701', name: 'Сара Касами' },
      ],
      [
        ...users,
        user(91, 'Ristovska Ana', [3_080, 2_022]),
        user(92, 'Сара Лазуми', [3_081, 2_022]),
      ],
    );

    expect(links.filter(({ student }) => student < 10)).toEqual([
      { method: 'similar_name', moodleUser: 91, score: 5, student: 1 },
    ]);
    expect(attention).toEqual([
      { candidates: [], reason: 'no_account', student: 2 },
    ]);
  });

  test('links a changed surname by the name on the thesis', () => {
    const { students, users } = cohort();
    const { links } = matchStudents(
      [
        ...students,
        {
          id: 1,
          index: '221710',
          name: 'Маја Трајкова',
          thesisNames: ['Маја Петрова'],
        },
        // The thesis has someone else's index number: no word in common.
        {
          id: 2,
          index: '221711',
          name: 'Весна Лазовска',
          thesisNames: ['Зоран Арсов'],
        },
        // The account's years are not the student's.
        {
          id: 3,
          index: '221712',
          name: 'Ива Кочова',
          thesisNames: ['Ива Манева'],
        },
      ],
      [
        ...users,
        user(91, 'Петрова Маја', [3_082, 2_022]),
        user(92, 'Зоран Арсов', [3_083, 2_022]),
        user(93, 'Ива Манева', [1_084, 2_020]),
      ],
    );

    expect(links.filter(({ student }) => student < 10)).toEqual([
      { method: 'thesis_name', moodleUser: 91, score: 5, student: 1 },
    ]);
  });

  test("shares the account of earlier studies with a master's student", () => {
    const { students, users } = cohort();
    const { attention, links } = matchStudents(
      [
        ...students,
        { id: 1, index: '201720', name: 'Јана Белева' },
        { id: 2, index: '249001', name: 'Јана Белева' },
        // Two bachelor's students could hold the one account.
        { id: 3, index: '201721', name: 'Ема Динева' },
        { id: 4, index: '221721', name: 'Ема Динева' },
        { id: 5, index: '249002', name: 'Ема Динева' },
        // A bachelor's student never shares one.
        { id: 6, index: '241001', name: 'Нико Русев' },
      ],
      [
        ...users,
        user(91, 'Јана Белева', [1_090, 2_020]),
        user(92, 'Ема Динева', [1_091, 2_020]),
        user(93, 'Нико Русев', [1_092, 2_020]),
      ],
    );

    expect(
      links
        .filter(({ student }) => student < 10)
        .map(({ method, moodleUser, student }) => [
          student,
          moodleUser,
          method,
        ]),
    ).toEqual([
      [1, 91, 'name_and_year'],
      [2, 91, 'earlier_account'],
      [3, 92, 'name_and_year'],
    ]);
    expect(attention.map(({ student }) => student)).not.toContain(2);
  });

  test('gives a student who is staff the staff account, by their thesis', () => {
    const { students, users } = cohort();
    const staff = { name: 'Јана Блажева', staffUser: 91 };
    const { links } = matchStudents(
      [
        ...students,
        // Two index numbers of one person, both without an account.
        { id: 1, index: '119001', ...staff },
        { id: 2, index: '130001', ...staff },
        // An account of their own comes first.
        { id: 3, index: '201501', name: 'Лила Динева', staffUser: 93 },
        // Marked by hand as having none.
        { id: 4, index: '119002', name: 'Нико Русев', staffUser: 94 },
      ],
      [
        ...users,
        { ...user(91, staff.name, [900, 2_020]), mail: 'j@finki.ukim.mk' },
        user(92, 'Лила Динева', [1_091, 2_020]),
      ],
      [{ moodleId: null, student: 4 }],
    );

    expect(
      links
        .filter(({ student }) => student < 10)
        .map(({ method, moodleUser, student }) => [
          student,
          moodleUser,
          method,
        ]),
    ).toEqual([
      [1, 91, 'staff_account'],
      [2, 91, 'staff_account'],
      [3, 92, 'name'],
    ]);
  });

  test('gives an external number the account the regular one leaves', () => {
    const { students, users } = cohort();
    const { links } = matchStudents(
      [
        ...students,
        { id: 1, index: '221730', name: 'Ерен Кара' },
        { id: 2, index: 'ext220009', name: 'Ерен Кара' },
        { id: 3, index: 'ext220010', name: 'Сила Демир' },
        { id: 4, index: '201730', name: 'Сила Демир' },
      ],
      [
        ...users,
        user(91, 'Ерен Кара', [3_093, 2_022]),
        user(92, 'Сила Демир', [3_094, 2_022]),
        user(93, 'Сила Демир', [1_094, 2_020]),
      ],
    );

    expect(
      links
        .filter(({ student }) => student < 10)
        .map(({ moodleUser, student }) => [student, moodleUser]),
    ).toEqual([
      [1, 91],
      [3, 92],
      [4, 93],
    ]);
  });

  test('lets two index numbers of one name share an account by hand', () => {
    const { students, users } = cohort();
    const { attention, links } = matchStudents(
      [
        ...students,
        { id: 1, index: '201740', name: 'Лука Митов' },
        { id: 2, index: '221740', name: 'Митов Лука' },
        // Another record can spell the name differently.
        { id: 3, index: '231740', name: 'Љука Митов' },
      ],
      [...users, user(91, 'Лука Митов', [1_095, 2_020])],
      [
        { moodleId: 1_095, student: 1 },
        { moodleId: 1_095, student: 2 },
        { moodleId: 1_095, student: 3 },
      ],
    );

    expect(
      links
        .filter(({ student }) => student < 10)
        .map(({ moodleUser, student }) => [student, moodleUser]),
    ).toEqual([
      [1, 91],
      [2, 91],
      [3, 91],
    ]);
    expect(attention).toEqual([]);
  });

  test('leaves a shared account to the other index number too', () => {
    const name = 'Лука Митов';
    const { students, users } = cohort();
    const people = [
      ...students,
      { id: 1, index: '201740', name },
      { id: 2, index: '221740', name },
    ];
    const accounts = [...users, user(91, name, [1_095, 2_020])];
    const linked = (shared: boolean) =>
      matchStudents(people, accounts, [{ moodleId: 1_095, shared, student: 2 }])
        .links.filter(({ student }) => student < 10)
        .map(({ method, moodleUser, student }) => [
          student,
          moodleUser,
          method,
        ]);

    expect(linked(false)).toEqual([[2, 91, 'manual']]);
    expect(linked(true)).toEqual([
      [1, 91, expect.not.stringMatching('manual')],
      [2, 91, 'manual'],
    ]);
  });

  test('shares an account between two index numbers of one year only when told to', () => {
    const name = 'Лука Митов';
    const { students, users } = cohort();
    const linked = (shared: boolean) =>
      matchStudents(
        [
          ...students,
          { id: 1, index: '221740', name },
          { id: 2, index: '225740', name },
        ],
        [...users, user(91, name, [3_095, 2_022])],
        [
          { moodleId: 3_095, student: 1 },
          { moodleId: 3_095, shared, student: 2 },
        ],
      )
        .links.filter(({ student }) => student < 10)
        .map(({ moodleUser, student }) => [student, moodleUser]);

    expect(linked(false)).toEqual([[1, 91]]);
    expect(linked(true)).toEqual([
      [1, 91],
      [2, 91],
    ]);
  });

  test('never links a staff account, and reports a manual link it cannot keep', () => {
    const { students, users } = cohort();
    const { attention, links } = matchStudents(
      [
        ...students,
        { id: 1, index: '221800', name: 'Марија Наставничка' },
        { id: 2, index: '221801', name: 'Ива Ивановска' },
        { id: 3, index: '221802', name: 'Ива Ивановска' },
        { id: 4, index: '221803', name: 'Без Профил' },
      ],
      [
        ...users,
        {
          ...user(91, 'Марија Наставничка', [3_090, 2_022]),
          mail: 'm.n@finki.ukim.mk',
        },
        user(92, 'Ива Ивановска', [3_091, 2_022]),
        user(93, 'Без Профил', [3_092, 2_022]),
      ],
      [
        { moodleId: 3_091, student: 2 },
        { moodleId: 3_091, student: 3 },
        { moodleId: 99_999, student: 1 },
        { moodleId: null, student: 4 },
      ],
    );

    expect(links.filter(({ student }) => student < 10)).toEqual([
      { method: 'manual', moodleUser: 92, score: 0, student: 2 },
    ]);
    expect(attention).toEqual([
      { candidates: [], reason: 'manual_missing', student: 1 },
      { candidates: [], reason: 'manual_conflict', student: 3 },
    ]);
  });
});

describe('the rows of the student link rebuild', () => {
  test('gives every student one row: linked, waiting or without an account', () => {
    const { students, users } = cohort();
    const rows = studentLinkRows(
      [
        ...students,
        { id: 1, index: '221501', name: 'Ана Анова' },
        { id: 2, index: '221502', name: 'Ана Анова' },
        { id: 3, index: '221900', name: 'Нема Никаде' },
        { id: 4, index: '221901', name: 'Рачно Нема' },
      ],
      [
        ...users,
        user(91, 'Ана Анова', [3_060, 2_022]),
        user(92, 'Ана Анова', [3_061, null]),
      ],
      { manual: [{ moodleId: null, student: 4 }], previous: new Map() },
    );

    expect(rows).toHaveLength(34);

    // Both students of the name fit the account with the course history
    // equally well, so neither takes it.
    const candidates = [
      'profile 3060: Ана Анова (account 2022, courses from 2022, fit 5)',
      'profile 3061: Ана Анова (account 2022, no counted courses, fit 2)',
    ].join('\n');

    expect(rows.slice(0, 4)).toEqual([
      {
        candidates,
        last_profile: null,
        match: 'ambiguous',
        moodle_user: null,
        score: null,
        student: 1,
      },
      {
        candidates,
        last_profile: null,
        match: 'ambiguous',
        moodle_user: null,
        score: null,
        student: 2,
      },
      {
        candidates: null,
        last_profile: null,
        match: 'no_account',
        moodle_user: null,
        score: null,
        student: 3,
      },
      {
        candidates: null,
        last_profile: null,
        match: 'manual_none',
        moodle_user: null,
        score: null,
        student: 4,
      },
    ]);
  });

  test('lists a student who lost their account, until a person settles it', () => {
    const { students, users } = cohort();
    const people = [
      ...students,
      { id: 1, index: '221501', name: 'Ана Анова' },
      { id: 2, index: '221900', name: 'Нема Никаде' },
    ];
    const previous = new Map([[1, 3_060]]);
    const rowsOf = (manual: ManualLink[]) =>
      studentLinkRows(people, users, { manual, previous }).filter(
        ({ student }) => student < 10 || student === 2_000,
      );
    const lost = {
      candidates: 'profile 3060: linked before',
      last_profile: 3_060,
      match: 'link_lost',
      moodle_user: null,
      score: null,
      student: 1,
    };

    expect(rowsOf([])).toEqual([
      lost,
      expect.objectContaining({ last_profile: null, match: 'no_account' }),
      expect.objectContaining({ last_profile: 1_000, match: 'name' }),
    ]);
    expect(rowsOf([{ moodleId: null, student: 1 }])[0]).toEqual({
      ...lost,
      candidates: null,
      last_profile: null,
      match: 'manual_none',
    });
  });

  test('writes a candidate with its profile number and years', () => {
    expect(
      candidateLine(
        {
          accountYear: null,
          firstYear: 2_019,
          moodleUser: 5,
          score: 3,
          similar: true,
        },
        { moodleId: 9_876, name: 'Ана Ристовска' },
      ),
    ).toBe(
      'profile 9876: Ана Ристовска (courses from 2019, fit 3, similar name)',
    );
  });
});

describe('when the student links are rebuilt', () => {
  test('after a write to a student or a manual link', () => {
    const events: string[] = [];
    registerStudentLinkRebuild(
      (event) => {
        events.push(event);
      },
      {
        raw: () => Promise.resolve({ rows: [] }),
        transaction: () => Promise.resolve(),
      } as never,
      console,
    );

    expect(events).toEqual([
      'students.items.create',
      'students.items.update',
      'students.items.delete',
      'student_moodle_overrides.items.create',
      'student_moodle_overrides.items.update',
      'student_moodle_overrides.items.delete',
      'staff.items.create',
      'staff.items.update',
      'staff.items.delete',
    ]);
  });

  test('after the enrollment counts of a Moodle snapshot complete', () => {
    expect(
      completedEnrollments({ completed: true, domain: 'enrollments' }),
    ).toBeTruthy();
    expect(
      completedEnrollments({ completed: true, domain: 'history_index' }),
    ).toBe(false);
    expect(completedEnrollments({ busy: true })).toBe(false);
    expect(completedEnrollments(null)).toBe(false);
  });
});
