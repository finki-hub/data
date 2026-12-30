import type { ExamRow } from './parse.js';
import type { ExamChangeKind } from './vocabulary.js';

// What a new schedule of an exam session changed against the exams stored
// from its previous file. Exams are compared by subject, so a new note in a
// title or another order of the rooms is no change, and an exam renamed or
// joined to another is one removed and one added.

export type ExamChange = Slot & {
  readonly date_before: null | string;
  readonly ends_before: null | string;
  readonly kind: ExamChangeKind;
  readonly rooms_before: null | string;
  readonly starts_before: null | string;
  readonly subject: string;
  readonly title: string;
};

type Slot = Pick<ExamRow, 'date' | 'ends' | 'rooms' | 'starts'>;

const collator = new Intl.Collator('mk');

const noSlot: Slot = { date: null, ends: null, rooms: null, starts: null };

const subjectKey = ({ subject }: ExamRow): string =>
  subject.trim().toLowerCase().replaceAll(/\s+/gu, ' ');

const slotKey = ({ date, ends, rooms, starts }: ExamRow): string =>
  JSON.stringify([
    date,
    starts,
    ends,
    (rooms ?? '')
      .split(',')
      .map((room) => room.trim())
      .toSorted(collator.compare),
  ]);

const change = (
  kind: ExamChangeKind,
  exam: ExamRow,
  { after = noSlot, before = noSlot }: { after?: Slot; before?: Slot },
): ExamChange => ({
  date: after.date,
  date_before: before.date,
  ends: after.ends,
  ends_before: before.ends,
  kind,
  rooms: after.rooms,
  rooms_before: before.rooms,
  starts: after.starts,
  starts_before: before.starts,
  subject: exam.subject,
  title: exam.title,
});

// The exams whose slot is not among those of `others`.
const without = (
  exams: readonly ExamRow[],
  others: readonly ExamRow[],
): readonly ExamRow[] => {
  const slots = new Set(others.map(slotKey));
  return exams.filter((exam) => !slots.has(slotKey(exam)));
};

const subjectChanges = (
  before: readonly ExamRow[],
  after: readonly ExamRow[],
): readonly ExamChange[] => {
  const removed = without(before, after);
  const added = without(after, before);
  const [old] = removed;
  const [exam] = added;
  // A slot became another only when it is clear which one did.
  if (
    old !== undefined &&
    exam !== undefined &&
    removed.length === 1 &&
    added.length === 1
  ) {
    return [change('changed', exam, { after: exam, before: old })];
  }
  return [
    ...removed.map((row) => change('removed', row, { before: row })),
    ...added.map((row) => change('added', row, { after: row })),
  ];
};

export const scheduleChanges = (
  before: readonly ExamRow[],
  after: readonly ExamRow[],
): readonly ExamChange[] => {
  const old = Map.groupBy(before, subjectKey);
  const exams = Map.groupBy(after, subjectKey);
  return [...new Set([...old.keys(), ...exams.keys()])].flatMap((subject) =>
    subjectChanges(old.get(subject) ?? [], exams.get(subject) ?? []),
  );
};
