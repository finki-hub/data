import type { StudentOf, ThesisOf } from './students.js';

import { splitHistory } from './history.js';

// The matching users as a CSV file for a spreadsheet: a byte order mark so
// Excel reads the Cyrillic as UTF-8, CRLF rows, every cell quoted.

export type ExportRow = {
  readonly Courses?: null | string | undefined;
  readonly 'Courses Count'?: null | number | undefined;
  readonly Mail?: null | string | undefined;
  readonly matched: readonly string[];
  readonly Name: string;
  readonly Profile_new?: null | string | undefined;
  readonly Profile_old?: null | string | undefined;
  readonly students: readonly StudentOf[];
};

export const kindNames = {
  bachelor: "Bachelor's thesis",
  doctoral: 'Doctoral dissertation',
  master: "Master's thesis",
} as const;

// A thesis as one line: its kind, title and year.
export const thesisLabel = ({ kind, title, year }: ThesisOf): string => {
  const when = year === null ? '' : ` (${String(year)})`;
  return `${kindNames[kind]}: ${title}${when}`;
};

const header = [
  'Name',
  'Mail',
  'Index number',
  'Group',
  'Theses',
  'Moodle profile (new)',
  'Moodle profile (old)',
  'Courses count',
  'Matched courses',
  'Course history',
];

// A cell a spreadsheet would read as a formula starts with one of these.
const formulaStart = /^[\t\r=+\-@]/u;

const cell = (value: null | number | string | undefined): string => {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = formulaStart.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

const byteOrderMark = '\u{FEFF}';

// Rows of cells as such a file, the header first.
export const csvFile = (
  lines: ReadonlyArray<ReadonlyArray<null | number | string | undefined>>,
): string =>
  `${byteOrderMark}${lines
    .map((line) => line.map(cell).join(','))
    .join('\r\n')}\r\n`;

export const toCsv = (rows: readonly ExportRow[]): string =>
  csvFile([
    header,
    ...rows.map((row) => [
      row.Name,
      row.Mail,
      row.students.map(({ index }) => index).join('\n'),
      row.students.map(({ group }) => group).join('\n'),
      row.students
        .flatMap(({ theses = [] }) => theses.map(thesisLabel))
        .join('\n'),
      row.Profile_new,
      row.Profile_old,
      row['Courses Count'],
      row.matched.join('\n'),
      splitHistory(row.Courses).join('\n'),
    ]),
  ]);
