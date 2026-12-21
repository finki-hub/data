import {
  enrollmentYear,
  looseWord,
  nameKey,
  nameWords,
  similarNames,
} from '../students/match.js';
import { type ThesisStudentState } from './student-vocabulary.js';

// The student of each thesis. The thesis systems give the index number of
// their own theses, but FINKI's sheet of the older master's theses gives
// only the name (and a few bachelor's index numbers name no student), so
// those are matched to a student by name, with the index number's year
// against the year of the thesis: a master's index number is given a year
// or a few before the defence, a bachelor's a few more before the
// submission. A student who enrolled after the thesis is never its
// student. Pure.

export type StudentRecord = {
  readonly group: string;
  readonly id: number;
  readonly index: string;
  // The academic years (by their first year) the student's Moodle account
  // took a second-cycle course in; empty without one.
  readonly masterYears?: readonly number[];
  readonly name: string;
};

// The years an index number of the kind is given before its thesis.
export type ThesisKind = {
  readonly earliest: number;
  readonly latest: number;
  // Whether master's courses in the years before the thesis tell
  // students of one name apart.
  readonly masterCourses: boolean;
};

export type ThesisRow = {
  readonly id: number;
  readonly index: null | string;
  readonly name: null | string;
  // The year of the defence; null until it is set.
  readonly year: null | number;
};

export const masterThesisKind: ThesisKind = {
  earliest: 1,
  latest: 4,
  masterCourses: true,
};

export const bachelorThesisKind: ThesisKind = {
  earliest: 2,
  latest: 10,
  masterCourses: false,
};

// The years before a defence the master's courses of its student fall in.
const courseYears = 4;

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

const groupPattern = /^\d{4}$/u;

type Student = StudentRecord & {
  readonly words: readonly string[];
  readonly year: null | number;
};

// The year a student enrolled: the group's, or the index number's.
const yearOf = ({ group, index }: StudentRecord): null | number =>
  groupPattern.test(group) ? Number(group) : enrollmentYear(index);

// The years from the student's enrollment to the thesis; null when either
// is unknown.
const gapOf = (student: Student, year: null | number): null | number =>
  year === null || student.year === null ? null : year - student.year;

const fits = (kind: ThesisKind, student: Student, year: null | number) => {
  const gap = gapOf(student, year);
  return gap !== null && gap >= kind.earliest && gap <= kind.latest;
};

// A student who could be the one at all: not enrolled after the thesis.
const possible = (student: Student, year: null | number): boolean => {
  const gap = gapOf(student, year);
  return gap === null || gap >= 1;
};

// Took a master's course in the years before the defence.
const tookMasterCourses = (student: Student, year: null | number) =>
  year !== null &&
  (student.masterYears ?? []).some(
    (taken) => taken <= year && taken >= year - courseYears,
  );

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
  readonly kind: ThesisKind;
  readonly overrides: ReadonlyMap<string, null | number>;
};

const lookupOf = (
  kind: ThesisKind,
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
    kind,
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
  thesis: ThesisRow,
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

// Several students who could be the one: the only one of them with
// master's courses before the defence (for a master's thesis), else a
// person settles it.
const settleSeveral = (
  lookup: Lookup,
  thesis: ThesisRow,
  students: readonly Student[],
): ThesisStudentLink => {
  const taking = lookup.kind.masterCourses
    ? students.filter((student) => tookMasterCourses(student, thesis.year))
    : [];
  const [only] = taking;
  return taking.length === 1 && only
    ? link(thesis, 'name_and_courses', { candidates: students, student: only })
    : link(thesis, 'ambiguous', { candidates: students });
};

// By a similar name: the one whose year fits.
const bySimilarName = (
  lookup: Lookup,
  thesis: ThesisRow,
): ThesisStudentLink => {
  const similar = similarStudents(lookup, thesis.name ?? '').filter((student) =>
    fits(lookup.kind, student, thesis.year),
  );
  const [like] = similar;
  if (similar.length === 1 && like)
    return link(thesis, 'similar_name', { candidates: similar, student: like });
  return similar.length > 1
    ? settleSeveral(lookup, thesis, similar)
    : link(thesis, 'no_student');
};

// By name: the one student of the name whose year fits, else the one who
// enrolled before the thesis at all, else the one with a similar name
// whose year fits. Students of the name who all enrolled after the thesis
// are not its student.
const byName = (lookup: Lookup, thesis: ThesisRow): ThesisStudentLink => {
  const named = lookup.byKey.get(nameKey(thesis.name ?? '')) ?? [];
  if (named.length === 0) return bySimilarName(lookup, thesis);
  const fitting = named.filter((student) =>
    fits(lookup.kind, student, thesis.year),
  );
  const [only] = fitting;
  if (fitting.length === 1 && only)
    return link(thesis, 'name_and_year', { student: only });
  if (fitting.length > 1) return settleSeveral(lookup, thesis, fitting);
  const before = named.filter((student) => possible(student, thesis.year));
  const [one] = before;
  if (before.length === 1 && one) return link(thesis, 'name', { student: one });
  return before.length > 1
    ? settleSeveral(lookup, thesis, before)
    : link(thesis, 'no_student', { candidates: named });
};

const matchThesis = (lookup: Lookup, thesis: ThesisRow): ThesisStudentLink => {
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
  theses: readonly ThesisRow[],
  students: readonly StudentRecord[],
  {
    kind = masterThesisKind,
    overrides = [],
  }: {
    readonly kind?: ThesisKind;
    readonly overrides?: readonly ThesisStudentOverride[];
  } = {},
): ThesisStudentLink[] => {
  const lookup = lookupOf(kind, students, overrides);
  return theses.map((thesis) => matchThesis(lookup, thesis));
};
