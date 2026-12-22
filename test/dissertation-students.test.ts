import { describe, expect, test } from 'vitest';

import { matchDissertationStudents } from '../directus/extensions/directus-extension-data-operations/src/theses/dissertation-students.js';
import { type StudentRecord } from '../directus/extensions/directus-extension-data-operations/src/theses/students.js';

const student = (id: number, index: string, name: string): StudentRecord => ({
  group: `20${index.slice(0, 2)}`,
  id,
  index,
  name,
});

const ana = 'Ана Анова';

const match = (name: string, year: number, students: StudentRecord[]) =>
  matchDissertationStudents([{ id: 1, name, year }], students);

describe('the student of a doctoral dissertation', () => {
  test("takes the doctoral student over the name's other index numbers", () => {
    expect(
      match('Анова Ана', 2_023, [
        student(1, '161062', ana),
        student(2, '159002', ana),
        student(3, '170007', ana),
      ]),
    ).toEqual([
      { candidates: null, match: 'doctoral_student', student: 3, thesis: 1 },
    ]);
  });

  test("takes a doctoral student of a similar name over a master's one of the name", () => {
    expect(
      match('Аце Димитриевски', 2_023, [
        student(1, '159027', 'Аце Димитриевски'),
        student(2, '180003', 'Аце Димитривски'),
      ]),
    ).toEqual([
      {
        candidates: '180003 Аце Димитривски (2018)',
        match: 'similar_name',
        student: 2,
        thesis: 1,
      },
    ]);
  });

  test("falls back to the master's student who enrolled three years before", () => {
    const masters = [student(1, '129002', ana)];

    expect(match(ana, 2_015, masters)).toEqual([
      { candidates: null, match: 'master_student', student: 1, thesis: 1 },
    ]);
    expect(match(ana, 2_014, masters)).toEqual([
      { candidates: null, match: 'no_student', student: null, thesis: 1 },
    ]);
  });

  test("never takes a bachelor's student or one who enrolled later", () => {
    expect(
      match(ana, 2_017, [student(1, '131119', ana), student(2, '170001', ana)]),
    ).toEqual([
      { candidates: null, match: 'no_student', student: null, thesis: 1 },
    ]);
  });

  test('leaves several doctoral students of a name open, listing them', () => {
    expect(
      match(ana, 2_023, [student(1, '170001', ana), student(2, '180001', ana)]),
    ).toEqual([
      {
        candidates: '170001 Ана Анова (2017)\n180001 Ана Анова (2018)',
        match: 'ambiguous',
        student: null,
        thesis: 1,
      },
    ]);
  });
});
