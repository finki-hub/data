import { enrollmentYear } from '../students/match.js';
import {
  looseWord,
  nameKey,
  nameWords,
  similarNames,
} from '../students/names.js';
import {
  thesisStudentHints,
  type ThesisStudentState,
} from './student-vocabulary.js';

// The student of each thesis. The thesis systems give the index number of
// their own theses, but FINKI's sheet of the older master's theses gives
// only the name (and a few bachelor's index numbers name no student), so
// those are matched to a student by name, with the index number's year
// against the year of the thesis: a master's index number is given a year
// or a few before the defence, a bachelor's a few more before the
// submission. A student who enrolled after the thesis is never its
// student, nor is one whose own bachelor's thesis rules it out, and the
// index number tells the degree: a master's thesis takes a master's
// student of the name over a bachelor's one, and a bachelor's thesis never
// takes a master's student. Pure.

export type OwnThesis = {
  readonly id: number;
  readonly mentor: null | string;
  readonly year: null | number;
};

export type StudentRecord = {
  readonly group: string;
  readonly id: number;
  readonly index: string;
  // The academic years (by their first year) the student's Moodle account
  // took a second-cycle course in; empty without one.
  readonly masterYears?: readonly number[];
  readonly name: string;
  // The bachelor's theses that carry the student's index number.
  readonly theses?: readonly OwnThesis[];
};

// The years an index number of the kind is given before its thesis.
export type ThesisKind = {
  readonly earliest: number;
  readonly latest: number;
  // Whether master's courses in the years before the thesis tell
  // students of one name apart.
  readonly masterCourses: boolean;
  // Whether the thesis is a master's: its student holds a master's index
  // number when one of the name could be theirs.
  readonly masterDegree: boolean;
  // Which of a student's own bachelor's theses rule them out: one
  // submitted after a master's defence (they had not graduated), or any
  // other one for a bachelor's thesis (they have theirs). A master's
  // thesis also takes the student whose bachelor's mentor mentored it.
  readonly ownTheses: 'later' | 'other';
};

export type ThesisRow = {
  readonly id: number;
  readonly index: null | string;
  readonly mentor?: null | string;
  readonly name: null | string;
  // The year of the defence; null until it is set.
  readonly year: null | number;
};

export const masterThesisKind: ThesisKind = {
  earliest: 1,
  latest: 4,
  masterCourses: true,
  masterDegree: true,
  ownTheses: 'later',
};

export const bachelorThesisKind: ThesisKind = {
  earliest: 2,
  latest: 10,
  masterCourses: false,
  masterDegree: false,
  ownTheses: 'other',
};

// The years before a defence the master's courses of its student fall in.
const courseYears = 4;

export type ThesisStudentLink = {
  readonly candidates: null | string;
  readonly match: ThesisStudentState;
  readonly student: null | number;
  readonly thesis: number;
};

// A student settled by hand for every thesis of a name whose index number
// finds no student who shares a word of it; a null student is "no student
// record".
export type ThesisStudentOverride = {
  readonly name: string;
  readonly student: null | number;
};

const groupPattern = /^\d{4}$/u;

// A master's index number: the year, then 9 (a bachelor's never has it).
const masterIndexPattern = /^\d{2}9\d{3}$/u;

// A thesis can pad an index number with zeros (00210); a student's has
// none.
const leadingZeros = /^0+(?=\d)/u;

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

// Ruled out by a bachelor's thesis of their own.
const ruledOut = (kind: ThesisKind, student: Student, thesis: ThesisRow) =>
  (student.theses ?? []).some((own) =>
    kind.ownTheses === 'other'
      ? own.id !== thesis.id
      : own.year !== null && thesis.year !== null && own.year > thesis.year,
  );

// Their bachelor's thesis was submitted in the year of the master's
// defence: it tells several students apart, but rules out no lone one.
const sameYear = (student: Student, thesis: ThesisRow): boolean =>
  (student.theses ?? []).some(
    (own) => own.year !== null && own.year === thesis.year,
  );

// Their bachelor's thesis had the master's thesis's mentor.
const sameMentor = (student: Student, thesis: ThesisRow): boolean => {
  const mentor = nameKey(thesis.mentor ?? '');
  return (
    mentor !== '' &&
    (student.theses ?? []).some((own) => nameKey(own.mentor ?? '') === mentor)
  );
};

// The students of a name (or a similar one) who could hold the thesis's
// degree: for a master's thesis, its master's students who enrolled before
// it when there are any, else all; for a bachelor's thesis, never a
// master's student.
const ofDegree = (
  kind: ThesisKind,
  students: readonly Student[],
  year: null | number,
): readonly Student[] => {
  const master = (student: Student) => masterIndexPattern.test(student.index);
  if (!kind.masterDegree) return students.filter((student) => !master(student));
  const masters = students.filter(
    (student) => master(student) && possible(student, year),
  );
  return masters.length > 0 ? masters : students;
};

// Took a master's course in the years before the defence.
const tookMasterCourses = (student: Student, year: null | number) =>
  year !== null &&
  (student.masterYears ?? []).some(
    (taken) => taken <= year && taken >= year - courseYears,
  );

// A candidate as the row shows it: index number, name and group.
export const candidateText = (
  students: readonly StudentRecord[],
): null | string =>
  students.length === 0
    ? null
    : students
        .map(({ group, index, name }) => `${index} ${name} (${group})`)
        .join('\n');

type Lookup = {
  readonly byIndex: ReadonlyMap<string, Student>;
  readonly byKey: ReadonlyMap<string, readonly Student[]>;
  readonly byWord: ReadonlyMap<string, readonly Student[]>;
  // The students who already defended another thesis of the kind.
  readonly defended: ReadonlySet<number>;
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
    defended: new Set(),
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
// master's courses before the defence, else the only one whose bachelor's
// thesis had its mentor (a master's thesis; a hint, marked as such), else
// the only one who has not defended another thesis, else a person settles
// it.
const settleSeveral = (
  lookup: Lookup,
  thesis: ThesisRow,
  students: readonly Student[],
): ThesisStudentLink => {
  const master = lookup.kind.masterCourses;
  const taking = master
    ? students.filter((student) => tookMasterCourses(student, thesis.year))
    : [];
  const [only] = taking;
  if (taking.length === 1 && only)
    return link(thesis, 'name_and_courses', {
      candidates: students,
      student: only,
    });
  const mentored = master
    ? students.filter((student) => sameMentor(student, thesis))
    : [];
  const [hinted] = mentored;
  if (mentored.length === 1 && hinted)
    return link(thesis, 'name_and_mentor', {
      candidates: students,
      student: hinted,
    });
  const without = students.filter(({ id }) => !lookup.defended.has(id));
  const [last] = without;
  return without.length === 1 && last
    ? link(thesis, 'name_and_theses', { candidates: students, student: last })
    : link(thesis, 'ambiguous', { candidates: students });
};

// One student left of several once their own theses rule the rest out,
// else as settleSeveral settles them; a single one found as `match`.
const settle = (
  lookup: Lookup,
  thesis: ThesisRow,
  {
    match,
    students,
  }: { match: ThesisStudentState; students: readonly Student[] },
): null | ThesisStudentLink => {
  const allowed = students.filter(
    (student) => !ruledOut(lookup.kind, student, thesis),
  );
  const earlier =
    lookup.kind.ownTheses === 'later' && allowed.length > 1
      ? allowed.filter((student) => !sameYear(student, thesis))
      : [];
  const left = earlier.length > 0 ? earlier : allowed;
  const [one] = left;
  if (left.length === 0 || !one) return null;
  if (left.length > 1) return settleSeveral(lookup, thesis, left);
  return students.length > 1
    ? link(thesis, 'name_and_theses', { candidates: students, student: one })
    : link(thesis, match, {
        candidates: match === 'similar_name' ? students : [],
        student: one,
      });
};

// By a similar name: the one whose year fits, else the only one who
// enrolled before the thesis (a typo, a married name).
const bySimilarNameOf = (
  lookup: Lookup,
  thesis: ThesisRow,
  similar: readonly Student[],
): ThesisStudentLink => {
  const fitting = similar.filter((student) =>
    fits(lookup.kind, student, thesis.year),
  );
  const fitted = settle(lookup, thesis, {
    match: 'similar_name',
    students: fitting,
  });
  if (fitted) return fitted;
  const before = similar.filter(
    (student) =>
      possible(student, thesis.year) && !ruledOut(lookup.kind, student, thesis),
  );
  const [like] = before;
  return before.length === 1 && like
    ? link(thesis, 'similar_name', { candidates: before, student: like })
    : link(thesis, 'no_student', { candidates: similar });
};

// By name: the one student of the name whose year fits, else the one who
// enrolled before the thesis at all. Students of the name who all
// enrolled after the thesis are not its student.
const byNameOf = (
  lookup: Lookup,
  thesis: ThesisRow,
  named: readonly Student[],
): ThesisStudentLink => {
  const fitting = named.filter((student) =>
    fits(lookup.kind, student, thesis.year),
  );
  const fitted = settle(lookup, thesis, {
    match: 'name_and_year',
    students: fitting,
  });
  if (fitted) return fitted;
  const before = named.filter((student) => possible(student, thesis.year));
  return (
    settle(lookup, thesis, { match: 'name', students: before }) ??
    link(thesis, 'no_student', { candidates: named })
  );
};

// Found among the students of the thesis's degree. When the degree
// changes the student found among them all, it is marked so; else the
// link is the one found among them all.
const byDegree = (
  lookup: Lookup,
  thesis: ThesisRow,
  {
    find,
    students,
  }: {
    readonly find: (students: readonly Student[]) => ThesisStudentLink;
    readonly students: readonly Student[];
  },
): ThesisStudentLink => {
  const degree = ofDegree(lookup.kind, students, thesis.year);
  if (degree.length === students.length) return find(students);
  if (degree.length === 0)
    return link(thesis, 'no_student', { candidates: students });
  const found = find(degree);
  const plain = find(students);
  if (found.student === null || found.student === plain.student)
    return found.student === null ? found : plain;
  return {
    ...found,
    candidates: candidateText(students),
    match: 'name_and_degree',
  };
};

const bySimilarName = (lookup: Lookup, thesis: ThesisRow) =>
  byDegree(lookup, thesis, {
    find: (similar) => bySimilarNameOf(lookup, thesis, similar),
    students: similarStudents(lookup, thesis.name ?? ''),
  });

const byName = (lookup: Lookup, thesis: ThesisRow): ThesisStudentLink => {
  const named = lookup.byKey.get(nameKey(thesis.name ?? '')) ?? [];
  return named.length === 0
    ? bySimilarName(lookup, thesis)
    : byDegree(lookup, thesis, {
        find: (students) => byNameOf(lookup, thesis, students),
        students: named,
      });
};

// Whether the student shares a word of the thesis's name, letters loosened:
// a changed surname leaves the first name, a wrong index number nothing.
const sharesName = (student: Student, name: null | string): boolean => {
  const words = new Set(student.words.map(looseWord));
  return nameWords(name ?? '').some((word) => words.has(looseWord(word)));
};

// The index number the thesis gives, else the student settled by hand for
// its name, else by name. A manual one never takes a namesake's thesis that
// gives their own index number, but does take one whose index number is of
// a student sharing no word of the name.
const matchThesis = (lookup: Lookup, thesis: ThesisRow): ThesisStudentLink => {
  const key = nameKey(thesis.name ?? '');
  const indexed =
    thesis.index === null
      ? undefined
      : (lookup.byIndex.get(thesis.index) ??
        lookup.byIndex.get(thesis.index.replace(leadingZeros, '')));
  const settled = key !== '' && lookup.overrides.has(key);
  if (indexed && (!settled || sharesName(indexed, thesis.name)))
    return link(thesis, 'index', { student: indexed });
  if (settled) {
    const id = lookup.overrides.get(key) ?? null;
    return {
      candidates: null,
      match: id === null ? 'manual_none' : 'manual',
      student: id,
      thesis: thesis.id,
    };
  }
  return key === '' ? link(thesis, 'no_student') : byName(lookup, thesis);
};

// The matches sure enough to say a student has defended: not a similar name
// or a shared mentor, which are hints.
const hints: ReadonlySet<ThesisStudentState> = new Set(thesisStudentHints);

// The students linked to a master's thesis already defended (one with a
// year): an index number is given for one degree, so it has one thesis.
const defendedStudents = (
  theses: readonly ThesisRow[],
  links: readonly ThesisStudentLink[],
): ReadonlySet<number> => {
  const defended = new Set(
    theses.filter(({ year }) => year !== null).map(({ id }) => id),
  );
  return new Set(
    links.flatMap(({ match, student, thesis }) =>
      student !== null && defended.has(thesis) && !hints.has(match)
        ? [student]
        : [],
    ),
  );
};

// One link for every thesis. A master's thesis several students could have
// written is tried again once the others are linked, without the students
// who defended one of those.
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
  const links = theses.map((thesis) => matchThesis(lookup, thesis));
  if (!kind.masterDegree) return links;
  const again = { ...lookup, defended: defendedStudents(theses, links) };
  return theses.map((thesis, index) => {
    const first = links[index];
    return first && first.match !== 'ambiguous'
      ? first
      : matchThesis(again, thesis);
  });
};
