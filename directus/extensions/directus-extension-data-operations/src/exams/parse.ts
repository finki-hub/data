import {
  cellKey,
  type CellValue,
  type MergedRange,
  type Sheet,
} from './xlsx.js';

// Reads FINKI's exam schedule workbooks: one sheet per day, named or
// headed with its date ("14.11.2026 (Сабота)"), the rooms across the row
// above the first time, a half-hour per row down column A, and every exam
// a block over its rooms and times, merged or a single cell. A sheet
// named "По договор" lists the exams held by arrangement, one per cell.
// An exam the faculty moved beside the rooms (until it finds it a new one)
// is on that day with no time or room.

export type ExamRow = {
  readonly by_arrangement: boolean;
  // YYYY-MM-DD; null for an exam by arrangement.
  readonly date: null | string;
  // HH:MM; null for an exam by arrangement or beside the rooms.
  readonly ends: null | string;
  // The rooms as the schedule heads them, joined with ", "; the rooms the
  // title names in place of the column of other faculties' rooms.
  readonly rooms: null | string;
  readonly starts: null | string;
  // The title without its parenthesised notes: what the courses are
  // matched by.
  readonly subject: string;
  // The block's text with its whitespace collapsed.
  readonly title: string;
};

export type ParsedSchedule = {
  readonly exams: readonly ExamRow[];
  // Sheets that are neither a day nor the by-arrangement list.
  readonly skipped: readonly string[];
};

const whitespace = /(?<!\s)\s+/gu;
const notes = /(?<!\s)\s*\([^()]*\)/gu;
const letters = /\p{Letter}.*\p{Letter}/u;
const datePattern = /(?<day>\d{1,2})\.(?<month>\d{1,2})\.(?<year>\d{4})/u;
// A sheet that schedules one day of each of two sessions, the earlier
// without its year ("13.6 и 21.8.2023").
const twoDaysPattern =
  /(?<day>\d{1,2})\.(?<month>\d{1,2})\s+и\s+\d{1,2}\.\d{1,2}\.(?<year>\d{4})/u;
// The months the sessions that can share a file are held in.
const sharedMonths = [
  { months: [6, 7], session: /јуни/iu },
  { months: [8, 9], session: /септември/iu },
] as const;
// Monday first, as Temporal counts the days of a week.
const weekdays = [
  'понеделник',
  'вторник',
  'среда',
  'четврток',
  'петок',
  'сабота',
  'недела',
] as const;
const clockPattern = /^(?<hours>\d{1,2}):(?<minutes>\d{2})(?::\d{2})?$/u;
const arrangementPattern = /договор/iu;
const leadingDots = /^[\s.]+/u;
// The column of the rooms of the neighbouring faculties: which of them an
// exam is in, only its title says ("... (223, 224, 225, 310, АМФ МФ)").
const otherFaculties = /^електро\s*\/\s*машински$/iu;
const namedRoom =
  /(?<![\p{Letter}\d])(?:\d{3}\p{Letter}{0,2}|амф\.?\s(?:финки\s(?:голем|г)|\p{Letter}+))(?![\p{Letter}\d])/giu;

// What the schedules write in the grid or the list that is no exam: a
// reserved or taken room ("зафатено", at times with a Latin "a"), the
// enrolment days, guests, "no colloquium", the year headings and the
// heading of the by-arrangement list, and a dated note.
const notExams = [
  /резервиран/iu,
  /заф[аa]тен/iu,
  /^(?:припрема\s)?уписи$/iu,
  /^нема\sколоквиум$/iu,
  /^гости(?:\s|$)/iu,
  /^\d\sгодина$/iu,
  /^по\sдоговор$/iu,
  /^\d{1,2}\.\d{1,2}\.\d{4}/u,
];

const clean = (value: CellValue): string =>
  String(value).replaceAll(whitespace, ' ').trim();

// A text names an exam when it holds at least two letters (the schedule
// fills unused cells with "." and stray marks) and is not a reservation
// or a heading.
const namesExam = (text: string): boolean =>
  letters.test(text) && notExams.every((pattern) => !pattern.test(text));

// The title without its parenthesised notes and the dots some begin with.
const subjectOf = (title: string): string =>
  title.replaceAll(notes, '').replace(leadingDots, '').trim();

const pad = (value: number): string => String(value).padStart(2, '0');

// A time cell as minutes after midnight: Excel's fraction of a day (with
// or without a date before it) or a written "08:00".
const minutesOf = (value: CellValue | undefined): null | number => {
  if (typeof value === 'number') {
    const fraction = value - Math.floor(value);
    return value >= 0 && fraction > 0 ? Math.round(fraction * 1_440) : null;
  }
  if (typeof value === 'string') {
    const groups = clockPattern.exec(value.trim())?.groups;
    if (groups !== undefined) {
      return Number(groups['hours']) * 60 + Number(groups['minutes']);
    }
  }
  return null;
};

const clock = (minutes: number): string =>
  `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

type Day = {
  readonly day: number;
  readonly month: number;
  readonly year: number;
};

const dayIn = (text: string, pattern = datePattern): Day | null => {
  const groups = pattern.exec(text)?.groups;
  return groups === undefined
    ? null
    : {
        day: Number(groups['day']),
        month: Number(groups['month']),
        year: Number(groups['year']),
      };
};

const isDay = ({ day, month }: Day): boolean =>
  month >= 1 && month <= 12 && day >= 1 && day <= 31;

// Whether a heading gives the weekday of the date.
const givesWeekday = (heading: string, date: Day): boolean => {
  const weekday = isDay(date)
    ? weekdays[Temporal.PlainDate.from(date).dayOfWeek - 1]
    : undefined;
  return weekday !== undefined && heading.toLowerCase().includes(weekday);
};

// The day a sheet schedules, from its name or else its first cell. When the
// two differ only in the year, a typo in one of them, the weekday the first
// cell gives ("16.06.2026 (Вторник)") tells which is right.
const dayOf = (sheet: Sheet): Day | null => {
  const heading = String(sheet.cells.get(cellKey(1, 1)) ?? '');
  const named = dayIn(sheet.name);
  const headed = dayIn(heading);
  const mistyped =
    named !== null &&
    named.day === headed?.day &&
    named.month === headed.month &&
    !givesWeekday(heading, named) &&
    givesWeekday(heading, headed);
  return mistyped ? headed : (named ?? headed);
};

// The months of the session when its file schedules another one too, or
// undefined when the whole file is the session's.
const monthsIn = (
  sheets: readonly Sheet[],
  session: string,
): readonly number[] | undefined =>
  sheets.some(({ name }) => twoDaysPattern.test(name))
    ? sharedMonths.find((shared) => shared.session.test(session))?.months
    : undefined;

// The day a sheet schedules in the session (YYYY-MM-DD): of a file of two
// sessions, the one in the session's months, if any.
const dateOf = (
  sheet: Sheet,
  months: readonly number[] | undefined,
): null | string => {
  const day = dayOf(sheet);
  const date =
    months === undefined
      ? day
      : [dayIn(sheet.name, twoDaysPattern), day].find(
          (found) => found !== null && months.includes(found.month),
        );
  return date && isDay(date)
    ? `${String(date.year)}-${pad(date.month)}-${pad(date.day)}`
    : null;
};

const rowsOf = (sheet: Sheet): number[] =>
  new Set(
    sheet.cells.keys().map((key) => Number(key.slice(0, key.indexOf(':')))),
  )
    .values()
    .toArray();

// The merged range a cell is in, if any.
const rangeAt = (
  merges: readonly MergedRange[],
  row: number,
  column: number,
): MergedRange | undefined =>
  merges.find(
    (range) =>
      row >= range.top &&
      row <= range.bottom &&
      column >= range.left &&
      column <= range.right,
  );

type Grid = {
  readonly header: number;
  // The room heading each column, a merged heading over all its columns.
  readonly rooms: ReadonlyMap<number, string>;
  readonly step: number;
  readonly times: ReadonlyMap<number, number>;
};

const gridOf = (sheet: Sheet): Grid | null => {
  const times = new Map(
    rowsOf(sheet).flatMap((row) => {
      const minutes = minutesOf(sheet.cells.get(cellKey(row, 1)));
      return minutes === null ? [] : [[row, minutes] as const];
    }),
  );
  const rows = times
    .keys()
    .toArray()
    .toSorted((left, right) => left - right);
  const [first, second] = rows;
  if (first === undefined || second === undefined) {
    return null;
  }
  const steps = rows
    .slice(1)
    .map(
      (row, index) =>
        (times.get(row) ?? 0) - (times.get(rows[index] ?? 0) ?? 0),
    )
    .filter((gap) => gap > 0);
  const step = steps.length === 0 ? 30 : Math.min(...steps);
  const header = first - 1;
  const rooms = new Map<number, string>();
  for (const [key, value] of sheet.cells) {
    const [row, column] = key.split(':').map(Number);
    if (row !== header || column === undefined || column < 2) {
      continue;
    }
    const range = rangeAt(sheet.merges, row, column);
    const label = clean(value);
    if (label === '') {
      continue;
    }
    for (
      let spanned = range?.left ?? column;
      spanned <= (range?.right ?? column);
      spanned += 1
    ) {
      rooms.set(spanned, label);
    }
  }
  return rooms.size === 0 ? null : { header, rooms, step, times };
};

type Block = {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly text: string;
  readonly top: number;
};

// Every block of the grid: each merged range and each lone cell whose top
// row is a time and that names an exam.
const blocksOf = (sheet: Sheet, grid: Grid): Block[] => {
  const merged = sheet.merges.flatMap((range) => {
    const value = sheet.cells.get(cellKey(range.top, range.left));
    return value === undefined ? [] : [{ ...range, text: clean(value) }];
  });
  const lone = sheet.cells
    .entries()
    .flatMap(([key, value]) => {
      const [row = 0, column = 0] = key.split(':').map(Number);
      return rangeAt(sheet.merges, row, column) === undefined
        ? [
            {
              bottom: row,
              left: column,
              right: column,
              text: clean(value),
              top: row,
            },
          ]
        : [];
    })
    .toArray();
  return [...merged, ...lone].filter(
    (block) =>
      block.left >= 2 && grid.times.has(block.top) && namesExam(block.text),
  );
};

// The rooms of an exam, the column of the other faculties replaced by the
// rooms its title names (if any) that none of its other columns heads.
const roomsOf = (headings: readonly string[], title: string): string[] => {
  const others = headings.filter((room) => !otherFaculties.test(room));
  if (others.length === headings.length) {
    return [...headings];
  }
  const headed = new Set(others.map((room) => room.toLowerCase()));
  const named = new Set(
    title
      .matchAll(namedRoom)
      .map(([room]) => room)
      .filter((room) => !headed.has(room.toLowerCase())),
  );
  return named.size === 0 ? [...headings] : [...others, ...named];
};

const examOf = (block: Block, grid: Grid, date: string): ExamRow | null => {
  const rooms: string[] = [];
  for (let column = block.left; column <= block.right; column += 1) {
    const room = grid.rooms.get(column);
    if (room !== undefined && !rooms.includes(room)) {
      rooms.push(room);
    }
  }
  const starts = grid.times.get(block.top);
  if (rooms.length === 0 || starts === undefined) {
    return null;
  }
  const ends =
    grid.times.get(block.bottom + 1) ??
    (grid.times.get(block.bottom) ?? starts) + grid.step;
  return {
    by_arrangement: false,
    date,
    ends: clock(ends),
    rooms: roomsOf(rooms, block.text).join(', '),
    starts: clock(starts),
    subject: subjectOf(block.text),
    title: block.text,
  };
};

// One exam per title and time of a day: blocks of the same exam in rooms
// apart are joined, their rooms in order.
const joined = (exams: readonly ExamRow[]): ExamRow[] => {
  const byKey = new Map<string, ExamRow>();
  for (const exam of exams) {
    const key = [exam.date, exam.starts, exam.ends, exam.title].join('|');
    const known = byKey.get(key);
    if (known === undefined) {
      byKey.set(key, exam);
      continue;
    }
    const rooms = (known.rooms ?? '').split(', ');
    const added = (exam.rooms ?? '').split(', ');
    // A title can write a room in another case than its heading.
    const listed = new Set(rooms.map((room) => room.toLowerCase()));
    for (const room of added) {
      if (!listed.has(room.toLowerCase())) {
        rooms.push(room);
      }
    }
    byKey.set(key, { ...known, rooms: rooms.join(', ') });
  }
  return byKey.values().toArray();
};

// The exams beside the rooms: blocks of several rows under no room. A lone
// cell there is a note of the year legend ("1 година", "Интернационални
// студенти"). The rows it lies beside are where it was dropped, not its time.
const unplacedOf = (
  blocks: readonly Block[],
  grid: Grid,
  date: string,
): ExamRow[] => {
  const last = Math.max(...grid.rooms.keys());
  const titles = new Set(
    blocks
      .filter(({ bottom, left, top }) => left > last && bottom > top)
      .map(({ text }) => text),
  );
  return titles
    .values()
    .map((title) => ({
      by_arrangement: false,
      date,
      ends: null,
      rooms: null,
      starts: null,
      subject: subjectOf(title),
      title,
    }))
    .toArray();
};

const byTime = (left: ExamRow, right: ExamRow): number =>
  (left.starts ?? '').localeCompare(right.starts ?? '') ||
  left.title.localeCompare(right.title);

const daySheet = (sheet: Sheet, date: string): ExamRow[] | null => {
  const grid = gridOf(sheet);
  if (grid === null) {
    return null;
  }
  const blocks = blocksOf(sheet, grid);
  const exams = blocks.flatMap((block) => {
    const exam = examOf(block, grid, date);
    return exam === null ? [] : [exam];
  });
  return [...joined(exams).toSorted(byTime), ...unplacedOf(blocks, grid, date)];
};

const arrangementSheet = (sheet: Sheet): ExamRow[] => {
  const titles = new Set(sheet.cells.values().map(clean).filter(namesExam))
    .values()
    .toArray();
  return titles.map((title) => ({
    by_arrangement: true,
    date: null,
    ends: null,
    rooms: null,
    starts: null,
    subject: subjectOf(title),
    title,
  }));
};

// The exams of a workbook. One file can schedule two sessions: the name of
// the session takes only its days.
export const parseSchedule = (
  sheets: readonly Sheet[],
  session = '',
): ParsedSchedule => {
  const months = monthsIn(sheets, session);
  const exams: ExamRow[] = [];
  const skipped: string[] = [];
  for (const sheet of sheets) {
    if (arrangementPattern.test(sheet.name)) {
      exams.push(...arrangementSheet(sheet));
      continue;
    }
    const date = dateOf(sheet, months);
    const rows = date === null ? null : daySheet(sheet, date);
    if (rows === null) {
      skipped.push(sheet.name);
      continue;
    }
    exams.push(...rows);
  }
  // An exam beside the rooms that is still scheduled elsewhere only lost one
  // of its slots.
  const scheduled = new Set(
    exams.filter(({ rooms }) => rooms !== null).map(({ subject }) => subject),
  );
  return {
    exams: exams.filter(
      ({ by_arrangement: arranged, rooms, subject }) =>
        arranged || rooms !== null || !scheduled.has(subject),
    ),
    skipped,
  };
};
