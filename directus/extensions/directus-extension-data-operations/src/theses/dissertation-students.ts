import { enrollmentYear } from '../students/match.js';
import { nameKey, nameWords, similarNames } from '../students/names.js';
import { type DissertationStudentState } from './dissertation-vocabulary.js';
import { candidateText, type StudentRecord } from './students.js';

// The student of each doctoral dissertation. The faculty's lists name the
// candidate only, but the index number tells the degree: a doctoral
// student's has 0 as its third digit, a master's 9. A bachelor's student
// of the name is never taken: most candidates studied before the student
// list, so one who fits is a namesake. Pure.

export type DissertationRow = {
  readonly id: number;
  readonly name: string;
  // The year of the defence.
  readonly year: number;
};

export type DissertationStudentLink = {
  readonly candidates: null | string;
  readonly match: DissertationStudentState;
  readonly student: null | number;
  readonly thesis: number;
};

const doctoralIndexPattern = /^\d{2}0\d{3}$/u;
const masterIndexPattern = /^\d{2}9\d{3}$/u;

// The fewest years from the enrollment to the defence: a doctoral index
// number, and a master's one with the doctoral studies after it.
const doctoralYears = 1;
const masterYears = 3;

type Rule = {
  readonly match: DissertationStudentState;
  readonly students: readonly StudentRecord[];
};

const enrolledBefore = (
  { index }: StudentRecord,
  { year }: DissertationRow,
  years: number,
): boolean => {
  const enrolled = enrollmentYear(index);
  return enrolled !== null && year - enrolled >= years;
};

const matchDissertation = (
  row: DissertationRow,
  doctoral: readonly StudentRecord[],
  masters: readonly StudentRecord[],
): DissertationStudentLink => {
  const key = nameKey(row.name);
  const words = nameWords(row.name);
  const named = (student: StudentRecord) => nameKey(student.name) === key;
  const before = doctoral.filter((student) =>
    enrolledBefore(student, row, doctoralYears),
  );
  const rules: readonly Rule[] = [
    { match: 'doctoral_student', students: before.filter(named) },
    {
      match: 'similar_name',
      students: before.filter(({ name }) =>
        similarNames(words, nameWords(name)),
      ),
    },
    {
      match: 'master_student',
      students: masters.filter(
        (student) =>
          named(student) && enrolledBefore(student, row, masterYears),
      ),
    },
  ];
  const found = rules.find(({ students }) => students.length > 0);
  const [first] = found?.students ?? [];
  if (!found || !first)
    return {
      candidates: null,
      match: 'no_student',
      student: null,
      thesis: row.id,
    };
  const several = found.students.length > 1;
  return {
    candidates:
      several || found.match === 'similar_name'
        ? candidateText(found.students)
        : null,
    match: several ? 'ambiguous' : found.match,
    student: several ? null : first.id,
    thesis: row.id,
  };
};

// One link for every dissertation.
export const matchDissertationStudents = (
  dissertations: readonly DissertationRow[],
  students: readonly StudentRecord[],
): DissertationStudentLink[] => {
  const doctoral = students.filter(({ index }) =>
    doctoralIndexPattern.test(index),
  );
  const masters = students.filter(({ index }) =>
    masterIndexPattern.test(index),
  );
  return dissertations.map((row) => matchDissertation(row, doctoral, masters));
};
