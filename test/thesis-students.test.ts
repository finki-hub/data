import { describe, expect, test } from 'vitest';

import {
  bachelorThesisKind,
  matchThesisStudents,
  type StudentRecord,
} from '../directus/extensions/directus-extension-data-operations/src/theses/students.js';
import { thesisStudentInputs } from '../directus/extensions/directus-extension-data-operations/src/thesis-student-rebuild.js';

// Two students of one name, enrolled the same year.
const jovana = 'Јована Јовановска';

const students: StudentRecord[] = [
  { group: '2021', id: 1, index: '211001', name: 'Петров Марко' },
  { group: '2016', id: 2, index: '161001', name: 'Ана Анова' },
  { group: '2012', id: 3, index: '121001', name: 'Ана Анова' },
  { group: '2019', id: 4, index: '191001', name: jovana },
  { group: '2019', id: 5, index: '191002', name: jovana },
  { group: 'Стари', id: 6, index: '9994', name: 'Стојан Стојанов' },
  { group: '2020', id: 7, index: '201001', name: 'Ѓорѓи Ѓорѓиевски' },
];

const thesis = (
  id: number,
  name: null | string,
  {
    index = null,
    mentor = null,
    year = null,
  }: { index?: null | string; mentor?: null | string; year?: null | number },
) => ({ id, index, mentor, name, year });

// The two Јованас, the first with a bachelor's thesis of their own.
const withThesis = (own: { mentor: string; year: number }) =>
  students.map((student) =>
    student.id === 4 ? { ...student, theses: [{ id: 50, ...own }] } : student,
  );

// A mentor of a bachelor's thesis.
const mishev = 'Анастас Мишев';

const jovanas =
  '191001 Јована Јовановска (2019)\n191002 Јована Јовановска (2019)';

describe("the student of a master's thesis", () => {
  test('takes the index number the thesis gives', () => {
    expect(
      matchThesisStudents(
        [thesis(1, 'Марко Петров', { index: '211001', year: 2_026 })],
        students,
      ),
    ).toEqual([{ candidates: null, match: 'index', student: 1, thesis: 1 }]);
  });

  test('takes the student of the name whose index year fits the defence', () => {
    // 2016 is two years before the defence; 2012 is six.
    expect(
      matchThesisStudents([thesis(2, 'Анова Ана', { year: 2_018 })], students),
    ).toEqual([
      { candidates: null, match: 'name_and_year', student: 2, thesis: 2 },
    ]);
  });

  test('leaves several fitting students to a person, listing them', () => {
    expect(
      matchThesisStudents([thesis(3, jovana, { year: 2_022 })], students),
    ).toEqual([
      {
        candidates:
          '191001 Јована Јовановска (2019)\n191002 Јована Јовановска (2019)',
        match: 'ambiguous',
        student: null,
        thesis: 3,
      },
    ]);
  });

  test('takes the only student of the name when no year fits', () => {
    expect(
      matchThesisStudents(
        [thesis(4, 'Стојан Стојанов', { year: 2_013 })],
        students,
      ),
    ).toEqual([{ candidates: null, match: 'name', student: 6, thesis: 4 }]);
  });

  test('takes one similar name whose year fits, and nothing without one', () => {
    expect(
      matchThesisStudents(
        [
          thesis(5, 'Горги Горгиевски', { year: 2_023 }),
          thesis(6, 'Никој Никого', { year: 2_023 }),
        ],
        students,
      ),
    ).toEqual([
      {
        candidates: '201001 Ѓорѓи Ѓорѓиевски (2020)',
        match: 'similar_name',
        student: 7,
        thesis: 5,
      },
      { candidates: null, match: 'no_student', student: null, thesis: 6 },
    ]);
  });

  test('lets a manual student settle every thesis of the name', () => {
    expect(
      matchThesisStudents(
        [
          thesis(7, jovana, { year: 2_022 }),
          thesis(8, 'Ана Анова', { year: 2_018 }),
        ],
        students,
        {
          overrides: [
            { name: 'Јовановска Јована', student: 5 },
            { name: 'Ана Анова', student: null },
          ],
        },
      ),
    ).toEqual([
      { candidates: null, match: 'manual', student: 5, thesis: 7 },
      { candidates: null, match: 'manual_none', student: null, thesis: 8 },
    ]);
  });

  test('keeps the student of the index number over a manual one of the name', () => {
    expect(
      matchThesisStudents(
        [
          thesis(24, jovana, { index: '191001', year: 2_022 }),
          thesis(25, jovana, { index: '0191002', year: 2_022 }),
          thesis(26, jovana, { index: '999999', year: 2_022 }),
        ],
        students,
        {
          kind: bachelorThesisKind,
          overrides: [{ name: jovana, student: null }],
        },
      ),
    ).toEqual([
      { candidates: null, match: 'index', student: 4, thesis: 24 },
      { candidates: null, match: 'index', student: 5, thesis: 25 },
      { candidates: null, match: 'manual_none', student: null, thesis: 26 },
    ]);
  });

  test('lets a manual student correct an index number of another name', () => {
    // 211001 is Марко Петров; 191001 shares only the first name.
    const theses = [
      thesis(27, jovana, { index: '211001', year: 2_025 }),
      thesis(28, 'Јована Петрова', { index: '191001', year: 2_025 }),
    ];
    const byIndex = [
      { candidates: null, match: 'index', student: 1, thesis: 27 },
      { candidates: null, match: 'index', student: 4, thesis: 28 },
    ];

    expect(matchThesisStudents(theses, students)).toEqual(byIndex);
    expect(
      matchThesisStudents(theses, students, {
        overrides: [
          { name: jovana, student: 5 },
          { name: 'Јована Петрова', student: null },
        ],
      }),
    ).toEqual([
      { candidates: null, match: 'manual', student: 5, thesis: 27 },
      byIndex[1],
    ]);
  });

  test("takes the one of several who took master's courses before the defence", () => {
    const taking = students.map((student) =>
      student.id === 5 ? { ...student, masterYears: [2_020] } : student,
    );

    expect(
      matchThesisStudents([thesis(9, jovana, { year: 2_022 })], taking),
    ).toEqual([
      {
        candidates:
          '191001 Јована Јовановска (2019)\n191002 Јована Јовановска (2019)',
        match: 'name_and_courses',
        student: 5,
        thesis: 9,
      },
    ]);
  });

  test('never takes a student who enrolled after the thesis', () => {
    // Марко enrolled in 2021: not the student of a 2015 thesis.
    expect(
      matchThesisStudents(
        [thesis(10, 'Марко Петров', { year: 2_015 })],
        students,
      ),
    ).toEqual([
      {
        candidates: '211001 Петров Марко (2021)',
        match: 'no_student',
        student: null,
        thesis: 10,
      },
    ]);
  });

  test("gives a bachelor's thesis its student by index, or by a longer year window", () => {
    expect(
      matchThesisStudents(
        [
          thesis(11, 'Марко Петров', { index: '211001', year: 2_025 }),
          thesis(12, 'Ана Анова', { index: '999999', year: 2_017 }),
        ],
        students,
        { kind: bachelorThesisKind },
      ),
    ).toEqual([
      { candidates: null, match: 'index', student: 1, thesis: 11 },
      // 2016 is a year before: too close for a bachelor's thesis; 2012 fits.
      { candidates: null, match: 'name_and_year', student: 3, thesis: 12 },
    ]);
  });

  test("rules out a student whose own bachelor's thesis came after the defence", () => {
    expect(
      matchThesisStudents(
        [thesis(13, jovana, { year: 2_022 })],
        withThesis({ mentor: mishev, year: 2_023 }),
      ),
    ).toEqual([
      {
        candidates: jovanas,
        match: 'name_and_theses',
        student: 5,
        thesis: 13,
      },
    ]);
  });

  test("takes, as a hint, the one whose bachelor's thesis had the mentor", () => {
    expect(
      matchThesisStudents(
        [thesis(14, jovana, { mentor: 'Мишев Анастас', year: 2_022 })],
        withThesis({ mentor: mishev, year: 2_021 }),
      ),
    ).toEqual([
      {
        candidates: jovanas,
        match: 'name_and_mentor',
        student: 4,
        thesis: 14,
      },
    ]);
  });

  test('takes the one similar name enrolled before the thesis, outside the window', () => {
    // A typo, and 2016 is nine years before.
    expect(
      matchThesisStudents(
        [thesis(15, 'Ана Аннова', { year: 2_025 })],
        students,
      ),
    ).toEqual([
      {
        candidates: '161001 Ана Анова (2016)\n121001 Ана Анова (2012)',
        match: 'no_student',
        student: null,
        thesis: 15,
      },
    ]);
    expect(
      matchThesisStudents(
        [thesis(16, 'Ѓорѓи Ѓорѓиевскии', { year: 2_026 })],
        students,
      ),
    ).toEqual([
      {
        candidates: '201001 Ѓорѓи Ѓорѓиевски (2020)',
        match: 'similar_name',
        student: 7,
        thesis: 16,
      },
    ]);
  });

  test("rules out a student with another bachelor's thesis of their own", () => {
    expect(
      matchThesisStudents(
        [thesis(17, jovana, { index: '999999', year: 2_023 })],
        withThesis({ mentor: mishev, year: 2_023 }),
        { kind: bachelorThesisKind },
      ),
    ).toEqual([
      {
        candidates: jovanas,
        match: 'name_and_theses',
        student: 5,
        thesis: 17,
      },
    ]);
  });

  // One person's bachelor's and master's records, and a later namesake.
  const marija = 'Марија Јанева';
  const degrees: StudentRecord[] = [
    { group: '2013', id: 21, index: '131049', name: marija },
    { group: '2017', id: 22, index: '179009', name: marija },
    { group: '2021', id: 23, index: '215027', name: marija },
  ];
  const marijas =
    '131049 Марија Јанева (2013)\n179009 Марија Јанева (2017)\n215027 Марија Јанева (2021)';

  test("takes the master's student of the name for a master's thesis", () => {
    // 2021 fits the year alone, but a bachelor's student wrote no master's.
    expect(
      matchThesisStudents([thesis(18, marija, { year: 2_022 })], degrees),
    ).toEqual([
      {
        candidates: marijas,
        match: 'name_and_degree',
        student: 22,
        thesis: 18,
      },
    ]);
  });

  test("never takes a master's student for a bachelor's thesis", () => {
    // Both 2013 and 2017 fit 2020; the 2017 one is a master's student.
    expect(
      matchThesisStudents(
        [thesis(19, marija, { index: '999999', year: 2_020 })],
        degrees,
        { kind: bachelorThesisKind },
      ),
    ).toEqual([
      {
        candidates: marijas,
        match: 'name_and_degree',
        student: 21,
        thesis: 19,
      },
    ]);
  });

  test("keeps a master's thesis's bachelor's students when the name has no master's one", () => {
    expect(
      matchThesisStudents(
        [thesis(20, marija, { year: 2_016 })],
        degrees.filter(({ id }) => id !== 22),
      ),
    ).toEqual([
      { candidates: null, match: 'name_and_year', student: 21, thesis: 20 },
    ]);
  });

  test('takes the index number a thesis pads with zeros', () => {
    expect(
      matchThesisStudents(
        [thesis(21, 'Стојан Стојанов', { index: '009994', year: 2_016 })],
        students,
        { kind: bachelorThesisKind },
      ),
    ).toEqual([{ candidates: null, match: 'index', student: 6, thesis: 21 }]);
  });

  test("tells several apart by a bachelor's thesis in the year of the defence", () => {
    expect(
      matchThesisStudents(
        [thesis(22, jovana, { year: 2_023 })],
        withThesis({ mentor: mishev, year: 2_023 }),
      ),
    ).toEqual([
      {
        candidates: jovanas,
        match: 'name_and_theses',
        student: 5,
        thesis: 22,
      },
    ]);
  });

  test("keeps a lone student whose bachelor's thesis is of the defence's year", () => {
    expect(
      matchThesisStudents(
        [thesis(23, jovana, { year: 2_023 })],
        withThesis({ mentor: mishev, year: 2_023 }).filter(
          ({ id }) => id !== 5,
        ),
      ),
    ).toEqual([
      { candidates: null, match: 'name_and_year', student: 4, thesis: 23 },
    ]);
  });

  // Two master's students of one name, and the thesis of the first.
  const dragana = 'Драгана Стојановска';
  const namesakes: StudentRecord[] = [
    { group: '2013', id: 31, index: '139038', name: dragana },
    { group: '2019', id: 32, index: '199026', name: dragana },
  ];
  const draganas =
    '139038 Драгана Стојановска (2013)\n199026 Драгана Стојановска (2019)';

  test('gives an undated thesis to the one who has not defended another', () => {
    expect(
      matchThesisStudents(
        [
          thesis(24, 'Стојановска Драгана', {}),
          thesis(25, dragana, { year: 2_017 }),
        ],
        namesakes,
      ),
    ).toEqual([
      {
        candidates: draganas,
        match: 'name_and_theses',
        student: 32,
        thesis: 24,
      },
      { candidates: null, match: 'name_and_year', student: 31, thesis: 25 },
    ]);
  });

  test('leaves an undated thesis open while the other is not defended or both are', () => {
    const open = {
      candidates: draganas,
      match: 'ambiguous',
      student: null,
      thesis: 26,
    };

    expect(
      matchThesisStudents(
        [thesis(26, dragana, {}), thesis(27, dragana, { index: '139038' })],
        namesakes,
      )[0],
    ).toEqual(open);
    expect(
      matchThesisStudents(
        [
          thesis(26, dragana, {}),
          thesis(28, dragana, { year: 2_017 }),
          thesis(29, dragana, { year: 2_022 }),
        ],
        namesakes,
      )[0],
    ).toEqual(open);
  });

  test('does not count a thesis linked by a similar name as defended', () => {
    expect(
      matchThesisStudents(
        [
          thesis(30, dragana, {}),
          thesis(31, 'Драгана Стојаноска', { year: 2_017 }),
        ],
        namesakes,
      ).map(({ match, student }) => ({ match, student })),
    ).toEqual([
      { match: 'ambiguous', student: null },
      { match: 'similar_name', student: 31 },
    ]);
  });

  test('rebuilds after an edit of a student, a manual thesis student or a dissertation', () => {
    expect(thesisStudentInputs).toEqual([
      'students',
      'master_thesis_student_overrides',
      'bachelor_thesis_student_overrides',
      'doctoral_dissertations',
    ]);
  });
});
