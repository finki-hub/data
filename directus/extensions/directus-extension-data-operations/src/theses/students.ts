import {
  enrollmentYear,
  looseWord,
  nameKey,
  nameWords,
  similarNames,
} from '../students/match.js';
import { type ThesisStudentState } from './student-vocabulary.js';

// The student of each master's thesis. The thesis system gives the index
// number of its own theses, but FINKI's sheet of the older ones gives only
// the name, so those are matched to a student by name, with the index
// number's year against the year of the defence: a master's index number
// is given a year or a few before the defence. Pure.

export type MasterThesisRow = {
  readonly id: number;
  readonly index: null | string;
  readonly name: null | string;
  // The year of the defence; null until it is set.
  readonly year: null | number;
};

export type StudentRecord = {
  readonly group: string;
  readonly id: number;
  readonly index: string;
  readonly name: string;
};

export type ThesisStudentLink = {
  readonly candidates: null | string;
  readonly match: ThesisStudentState;
  readonly student: null | number;
  readonly thesis: number;
};

// A student settled by hand for every thesis of a name; a null student is
// "no student record".
export type ThesisStudentOverride = {
  readonly name: string;
  readonly student: null | number;
};

// The index years a master's index number is given before the defence.
const earliestGap = 1;
const latestGap = 4;

const groupPattern = /^\d{4}$/u;

type Student = StudentRecord & {
  readonly words: readonly string[];
  readonly year: null | number;
};

// The year a student enrolled: the group's, or the index number's.
const yearOf = ({ group, index }: StudentRecord): null | number =>
  groupPattern.test(group) ? Number(group) : enrollmentYear(index);

const fits = (student: Student, year: null | number): boolean =>
  year !== null &&
  student.year !== null &&
  year - student.year >= earliestGap &&
  year - student.year <= latestGap;

// A candidate as the row shows it: index number, name and group.
export const candidateText = (students: readonly Student[]): null | string =>
  students.length === 0
    ? null
    : students
        .map(({ group, index, name }) => `${index} ${name} (${group})`)
        .join('\n');

type Lookup = {
  readonly byIndex: ReadonlyMap<string, Student>;
  readonly byKey: ReadonlyMap<string, readonly Student[]>;
  readonly byWord: ReadonlyMap<string, readonly Student[]>;
  readonly overrides: ReadonlyMap<string, null | number>;
};

const lookupOf = (
  students: readonly StudentRecord[],
  overrides: readonly ThesisStudentOverride[],
): Lookup => {
  const byIndex = new Map<string, Student>();
  const byKey = new Map<string, Student[]>();
  const byWord = new Map<string, Student[]>();
  for (const record of students) {
    const student = {
      ...record,
      words: nameWords(record.name),
      year: yearOf(record),
    };
    byIndex.set(record.index, student);
    byKey.getOrInsertComputed(nameKey(record.name), () => []).push(student);
    const words = new Set(student.words.map(looseWord));
    for (const word of words)
      byWord.getOrInsertComputed(word, () => []).push(student);
  }
  return {
    byIndex,
    byKey,
    byWord,
    overrides: new Map(
      overrides.map(({ name, student }) => [nameKey(name), student]),
    ),
  };
};

// The students with a name like the thesis's (a spelling of a letter, a
// word more or less, one typo), each once: those sharing a word with it,
// letters loosened, then compared whole.
const similarStudents = (lookup: Lookup, name: string): Student[] => {
  const words = nameWords(name);
  const near = new Set(
    words.flatMap((word) => lookup.byWord.get(looseWord(word)) ?? []),
  );
  return [...near].filter((student) => similarNames(words, student.words));
};

const link = (
  thesis: MasterThesisRow,
  match: ThesisStudentState,
  {
    candidates = [],
    student = null,
  }: {
    readonly candidates?: readonly Student[];
    readonly student?: null | Student;
  } = {},
): ThesisStudentLink => ({
  candidates: candidateText(candidates),
  match,
  student: student?.id ?? null,
  thesis: thesis.id,
});

// By name: the one student of the name whose year fits, else the only
// student of the name, else the one with a similar name whose year fits.
const byName = (lookup: Lookup, thesis: MasterThesisRow): ThesisStudentLink => {
  const name = thesis.name ?? '';
  const named = lookup.byKey.get(nameKey(name)) ?? [];
  const fitting = named.filter((student) => fits(student, thesis.year));
  const [only] = fitting;
  if (fitting.length === 1 && only)
    return link(thesis, 'name_and_year', { student: only });
  if (fitting.length > 1)
    return link(thesis, 'ambiguous', { candidates: fitting });
  const [one] = named;
  if (named.length === 1 && one) return link(thesis, 'name', { student: one });
  if (named.length > 1) return link(thesis, 'ambiguous', { candidates: named });
  const similar = similarStudents(lookup, name).filter((student) =>
    fits(student, thesis.year),
  );
  const [like] = similar;
  if (similar.length === 1 && like)
    return link(thesis, 'similar_name', { candidates: similar, student: like });
  return similar.length > 1
    ? link(thesis, 'ambiguous', { candidates: similar })
    : link(thesis, 'no_student');
};

const matchThesis = (
  lookup: Lookup,
  thesis: MasterThesisRow,
): ThesisStudentLink => {
  const key = nameKey(thesis.name ?? '');
  if (key !== '' && lookup.overrides.has(key)) {
    const id = lookup.overrides.get(key) ?? null;
    return {
      candidates: null,
      match: id === null ? 'manual_none' : 'manual',
      student: id,
      thesis: thesis.id,
    };
  }
  const indexed =
    thesis.index === null ? undefined : lookup.byIndex.get(thesis.index);
  if (indexed) return link(thesis, 'index', { student: indexed });
  return key === '' ? link(thesis, 'no_student') : byName(lookup, thesis);
};

// One link for every thesis.
export const matchThesisStudents = (
  theses: readonly MasterThesisRow[],
  students: readonly StudentRecord[],
  overrides: readonly ThesisStudentOverride[] = [],
): ThesisStudentLink[] => {
  const lookup = lookupOf(students, overrides);
  return theses.map((thesis) => matchThesis(lookup, thesis));
};
