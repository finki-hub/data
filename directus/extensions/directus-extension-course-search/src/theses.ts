import { z } from 'zod';

import type { ThesisKind } from './students.js';

import { csvFile, kindNames } from './csv.js';
import { nameWords, wordsMatch } from './name-match.js';

// The theses of the Thesis Search: the bachelor's and master's theses and
// the doctoral dissertations read whole and searched in the browser, so
// Directus's own permissions decide what a user finds.

export type Person = {
  readonly id: null | number;
  readonly name: string;
  readonly role: Role;
};

export type Thesis = {
  readonly date: string;
  readonly id: number;
  // From the linked student, else as the source gives it.
  readonly index: string;
  readonly kind: ThesisKind;
  readonly people: readonly Person[];
  readonly status: string;
  readonly student: string;
  // The linked student's id, where it can be read.
  readonly studentId: null | number;
  readonly title: string;
  readonly year: null | number;
};

export type ThesisCriteria = {
  // Any kind when empty.
  readonly kind: '' | ThesisKind;
  readonly oldestFirst: boolean;
  readonly person: string;
  // Any role when empty; `committee` is every role but the mentor's.
  readonly role: '' | 'committee' | 'mentor';
  // Title, student name and index number.
  readonly text: string;
  readonly yearFrom: string;
  readonly yearTo: string;
};

type Role = 'member' | 'mentor' | 'president';

const text = z
  .string()
  .nullish()
  .transform((value) => value ?? '');

const staff = z.object({ id: z.number(), name: z.string() }).nullish();

const committeeThesis = {
  committee: z.array(
    z.object({
      name: text,
      role: z.enum(['member', 'mentor', 'president']),
      staff,
    }),
  ),
  id: z.number(),
  status: text,
  student_index: text,
  student_name: text,
  title: text,
  year: z.number().nullable(),
};

const readSchemas = {
  bachelor: z
    .object({ ...committeeThesis, submitted: text })
    .transform(({ submitted, ...thesis }) => ({ ...thesis, date: submitted })),
  doctoral: z
    .object({
      id: z.number(),
      mentor: staff,
      mentor_name: text,
      presented: text,
      student_name: text,
      title: text,
      title_en: text,
      year: z.number().nullable(),
    })
    .transform((thesis) => ({
      committee: [
        {
          name: thesis.mentor_name,
          role: 'mentor' as const,
          staff: thesis.mentor,
        },
      ],
      date: thesis.presented,
      id: thesis.id,
      status: '',
      student_index: '',
      student_name: thesis.student_name,
      // Some have only the English title.
      title: [thesis.title, thesis.title_en].filter(Boolean).join(' / '),
      year: thesis.year,
    })),
  master: z
    .object({ ...committeeThesis, presented: text })
    .transform(({ presented, ...thesis }) => ({ ...thesis, date: presented })),
};

const committeeFields = [
  'id',
  'title',
  'year',
  'status',
  'student_name',
  'student_index',
  'committee.role',
  'committee.name',
  'committee.staff.id',
  'committee.staff.name',
];

// Where each kind's theses and their students are read, and the fields.
export const sources = {
  bachelor: {
    collection: 'bachelor_theses',
    fields: [...committeeFields, 'submitted'],
    students: 'bachelor_thesis_students',
  },
  doctoral: {
    collection: 'doctoral_dissertations',
    fields: [
      'id',
      'title',
      'title_en',
      'year',
      'presented',
      'student_name',
      'mentor.id',
      'mentor.name',
      'mentor_name',
    ],
    students: 'doctoral_dissertation_students',
  },
  master: {
    collection: 'master_theses',
    fields: [...committeeFields, 'presented'],
    students: 'master_thesis_students',
  },
} as const satisfies Record<ThesisKind, unknown>;

export const kinds: readonly ThesisKind[] = ['bachelor', 'master', 'doctoral'];

export const isThesisCollection = (collection: null | string): boolean =>
  kinds.some((kind) => sources[kind].collection === collection);

const studentRows = z.array(
  z.object({
    student: z.object({ id: z.number(), index_number: z.string() }).nullable(),
    thesis: z.number(),
  }),
);

// One kind's theses as Directus answers them, each with its linked student.
export const readTheses = (
  kind: ThesisKind,
  rows: unknown,
  links: unknown,
): Thesis[] => {
  const students = new Map(
    studentRows.parse(links).map(({ student, thesis }) => [thesis, student]),
  );
  return z
    .array(readSchemas[kind])
    .parse(rows)
    .map((row) => {
      const student = students.get(row.id);
      return {
        date: row.date,
        id: row.id,
        index: student?.index_number ?? row.student_index,
        kind,
        people: row.committee
          .map((person) => ({
            id: person.staff?.id ?? null,
            name: person.staff?.name ?? person.name,
            role: person.role,
          }))
          .filter(({ name }) => name !== ''),
        status: row.status,
        student: row.student_name,
        studentId: student?.id ?? null,
        title: row.title,
        year: row.year,
      };
    });
};

// A thesis with its folded words, so a search folds only what was typed.
export type IndexedThesis = {
  readonly people: ReadonlyArray<{
    readonly role: Role;
    readonly words: readonly string[];
  }>;
  readonly thesis: Thesis;
  readonly words: readonly string[];
};

export const indexThesis = (thesis: Thesis): IndexedThesis => ({
  people: thesis.people.map(({ name, role }) => ({
    role,
    words: nameWords(name),
  })),
  thesis,
  words: nameWords(`${thesis.title} ${thesis.student} ${thesis.index}`),
});

const hasRole = (role: Role, wanted: ThesisCriteria['role']): boolean =>
  wanted === '' || (wanted === 'mentor') === (role === 'mentor');

// Dates are ISO days, so their text sorts as time does.
const byDate = (a: Thesis, b: Thesis): number => {
  if (a.date === b.date) return a.id - b.id;
  return a.date < b.date ? -1 : 1;
};

// The theses that meet every criterion, newest first unless asked. A
// thesis without a year is in no range of years.
export const findTheses = (
  theses: readonly IndexedThesis[],
  criteria: ThesisCriteria,
): Thesis[] => {
  const wanted = nameWords(criteria.text);
  const person = nameWords(criteria.person);
  const from = criteria.yearFrom === '' ? null : Number(criteria.yearFrom);
  const to = criteria.yearTo === '' ? null : Number(criteria.yearTo);
  const found = theses
    .filter(
      ({ people, thesis: { kind, year }, words }) =>
        (criteria.kind === '' || kind === criteria.kind) &&
        (from === null || (year !== null && year >= from)) &&
        (to === null || (year !== null && year <= to)) &&
        wordsMatch(wanted, words) &&
        (person.length === 0 ||
          people.some(
            (one) =>
              hasRole(one.role, criteria.role) && wordsMatch(person, one.words),
          )),
    )
    .map(({ thesis }) => thesis);
  const oldestFirst = found.toSorted(byDate);
  return criteria.oldestFirst ? oldestFirst : oldestFirst.toReversed();
};

// The years the theses are from, latest first.
export const thesisYears = (theses: readonly IndexedThesis[]): string[] =>
  [...new Set(theses.map(({ thesis }) => thesis.year))]
    .filter((year) => year !== null)
    .toSorted((a, b) => b - a)
    .map(String);

const namesOf = (thesis: Thesis, mentors: boolean): string =>
  thesis.people
    .filter(({ role }) => (role === 'mentor') === mentors)
    .map(({ name }) => name)
    .join('\n');

export const thesesCsv = (theses: readonly Thesis[]): string =>
  csvFile([
    [
      'Kind',
      'Title',
      'Student',
      'Index number',
      'Mentor',
      'Committee',
      'Date',
      'Status',
    ],
    ...theses.map((thesis) => [
      kindNames[thesis.kind],
      thesis.title,
      thesis.student,
      thesis.index,
      namesOf(thesis, true),
      namesOf(thesis, false),
      thesis.date,
      thesis.status,
    ]),
  ]);
