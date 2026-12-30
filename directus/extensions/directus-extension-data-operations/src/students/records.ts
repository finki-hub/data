import type { EarlierRecordMethod } from './records-vocabulary.js';

import { enrollmentYear } from './match.js';
import { nameKey } from './names.js';

// The earlier records of the same person: a graduate's bachelor's,
// master's and doctoral index numbers are separate students. Two records on
// one Moodle account are one person's. Otherwise a master's or doctoral
// student is the one earlier student of the name, when that one defended a
// thesis before: names alone also find namesakes. Pure.

export type EarlierRecord = {
  readonly earlier: number;
  readonly match: EarlierRecordMethod;
  readonly student: number;
};

export type PersonRecord = {
  readonly account: null | number;
  readonly id: number;
  readonly index: string;
  readonly name: string;
  // The year of the thesis defended with this index number.
  readonly thesisYear: null | number;
};

type Cycle = 'first' | 'second' | 'third';

type Known = PersonRecord & {
  readonly cycle: Cycle | null;
  readonly key: string;
  // An index number of the old numbering has no year and precedes the rest.
  readonly year: null | number;
};

const oldNumber = /^\d+$/u;

// The third digit of an index number tells the degree. An external number
// tells none.
const cycleOf = (index: string): Cycle | null => {
  if (enrollmentYear(index) === null) {
    return oldNumber.test(index) ? 'first' : null;
  }
  switch (index.charAt(2)) {
    case '0':
      return 'third';
    case '9':
      return 'second';
    default:
      return 'first';
  }
};

// The fewest years between the index numbers of two degrees.
const yearsAfter = { first: 3, second: 1 } as const;

const earlierCycles = {
  first: [],
  second: ['first'],
  third: ['first', 'second'],
} as const;

const inOrder = (a: Known, b: Known): number =>
  (a.year ?? 0) - (b.year ?? 0) || a.id - b.id;

const byAccount = (records: readonly Known[]): EarlierRecord[] =>
  Map.groupBy(
    records.filter(({ account }) => account !== null),
    ({ account }) => account,
  )
    .values()
    .flatMap((group) => {
      const sorted = group.toSorted(inOrder);
      return sorted.flatMap((student, position) =>
        sorted.slice(0, position).map((earlier): EarlierRecord => ({
          earlier: earlier.id,
          match: 'same_account',
          student: student.id,
        })),
      );
    })
    .toArray();

const byThesis = (
  student: Known,
  namesakes: readonly Known[],
  cycle: 'first' | 'second',
): EarlierRecord | null => {
  const { year } = student;
  if (year === null) {
    return null;
  }
  const before = namesakes.filter(
    (other) =>
      other.cycle === cycle &&
      (other.year === null || year - other.year >= yearsAfter[cycle]) &&
      // A thesis after the later enrollment is a namesake's. The year after
      // still counts: an index number is given in the autumn.
      (other.thesisYear === null || other.thesisYear <= year + 1),
  );
  const [only] = before;
  return before.length === 1 && only && only.thesisYear !== null
    ? { earlier: only.id, match: 'name_and_thesis', student: student.id }
    : null;
};

export const matchEarlierRecords = (
  people: readonly PersonRecord[],
): EarlierRecord[] => {
  const records = people.map((person): Known => ({
    ...person,
    cycle: cycleOf(person.index),
    key: nameKey(person.name),
    year: enrollmentYear(person.index),
  }));
  const cycles = new Map(records.map(({ cycle, id }) => [id, cycle]));
  const accounts = byAccount(records);
  // The degrees the account already gives a student.
  const settled = new Set(
    accounts.map(
      ({ earlier, student }) =>
        `${String(student)}/${String(cycles.get(earlier))}`,
    ),
  );
  const named = Map.groupBy(records, ({ key }) => key);
  const theses = records.flatMap((student) =>
    (student.cycle === null ? [] : earlierCycles[student.cycle])
      .filter((cycle) => !settled.has(`${String(student.id)}/${cycle}`))
      .map((cycle) => byThesis(student, named.get(student.key) ?? [], cycle))
      .filter((link) => link !== null),
  );
  return [...accounts, ...theses].toSorted(
    (a, b) => a.student - b.student || a.earlier - b.earlier,
  );
};
