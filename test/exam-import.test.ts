import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';

import type {
  SqlBinding,
  SqlClient,
  SqlDatabase,
} from '../directus/extensions/directus-extension-data-operations/src/coordination/sql-port.js';

import { openGuardSql } from '../directus/extensions/directus-extension-data-operations/src/coordination/write-guards.js';
import {
  checkedExamImport,
  examRunSummary,
} from '../directus/extensions/directus-extension-data-operations/src/exam-import.js';
import {
  examMatchInputs,
  examSources,
  linksExamFile,
  registerExamRebuild,
} from '../directus/extensions/directus-extension-data-operations/src/exam-rebuild.js';
import { scheduleChanges } from '../directus/extensions/directus-extension-data-operations/src/exams/changes.js';
import {
  isExcel,
  runExamImport,
} from '../directus/extensions/directus-extension-data-operations/src/exams/import.js';
import {
  type ExamRow,
  parseSchedule,
} from '../directus/extensions/directus-extension-data-operations/src/exams/parse.js';
import {
  clearExamChangeCoursesSql,
  clearExamCoursesSql,
  clearExamIssuesSql,
  clearExamRoomsSql,
  clearExamsSql,
  examFileUsedSql,
  examLockSql,
  insertExamChangeCoursesSql,
  insertExamChangesSql,
  insertExamCoursesSql,
  insertExamIssuesSql,
  insertExamRoomsSql,
  insertExamsSql,
  matchExamsSql,
  sessionFilesSql,
  storedExamsSql,
  unmatchedExamsSql,
} from '../directus/extensions/directus-extension-data-operations/src/exams/sql.js';
import {
  cellKey,
  type CellValue,
  type MergedRange,
  parseReference,
  readXlsx,
  type Sheet,
  XlsxError,
} from '../directus/extensions/directus-extension-data-operations/src/exams/xlsx.js';
import { examKeys } from '../src/data-model/exam-collections.js';
import {
  examImportCron,
  examImportFlow,
  examScheduleFlow,
} from '../src/flows/exam-import.js';
import { keyText } from './data-model-test-helpers.js';

// The schedule of the first winter colloquiums of 2026/2027, as FINKI
// published it: eight days and the by-arrangement list.
// eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
const fixture = readFileSync(
  new URL('fixtures/exams/zimski-kol-1-2026-2027.xlsx', import.meta.url),
);

const excel =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Statement = { readonly bindings: SqlBinding[]; readonly sql: string };

// A sheet of the given cells ("B3" → value) and merged ranges ("B3:C4").
const sheetOf = (
  name: string,
  values: Readonly<Record<string, CellValue>>,
  merged: readonly string[] = [],
): Sheet => {
  const cells = new Map(
    Object.entries(values).map(([reference, value]) => {
      const { column, row } = parseReference(reference);
      return [cellKey(row, column), value] as const;
    }),
  );
  const merges = merged.map((range): MergedRange => {
    const [from = '', to = ''] = range.split(':', 2);
    const start = parseReference(from);
    const end = parseReference(to);
    return {
      bottom: end.row,
      left: start.column,
      right: end.column,
      top: start.row,
    };
  });
  return { cells, merges, name };
};

// Half-hour rows from 08:00, as Excel stores times: fractions of a day.
const times = (from: number, count: number): Record<string, number> =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      `A${String(from + index)}`,
      (8 * 60 + index * 30) / 1_440,
    ]),
  );

const sessions = [
  {
    file: 'file-pdf',
    filename_download: 'leten.pdf',
    loaded: false,
    name: 'PDF',
    session: 1,
    type: 'application/pdf',
  },
  {
    file: 'file-good',
    filename_download: 'kol.xlsx',
    loaded: true,
    name: 'Good',
    session: 2,
    type: excel,
  },
  {
    file: 'file-broken',
    filename_download: 'broken.xlsx',
    loaded: true,
    name: 'Broken',
    session: 3,
    type: excel,
  },
  {
    file: 'file-pdf-loaded',
    filename_download: 'zimski.pdf',
    loaded: true,
    name: 'Loaded PDF',
    session: 4,
    type: 'application/pdf',
  },
];

// A database that records every statement and lists `sessions`.
// With `stored` exams, the good session's file is newer than them.
const fakeDatabase = (stored?: readonly unknown[]) => {
  const transactions: Statement[][] = [];
  const client = (log: Statement[]): SqlClient => ({
    raw: (sql, bindings = []) => {
      log.push({ bindings, sql });
      if (sql === sessionFilesSql) {
        return Promise.resolve({
          rows: sessions.map((session) =>
            stored !== undefined && session.name === 'Good'
              ? { ...session, loaded: false }
              : session,
          ),
        });
      }
      if (sql === storedExamsSql) {
        return Promise.resolve({ rows: [...(stored ?? [])] });
      }
      if (sql === unmatchedExamsSql) {
        return Promise.resolve({ rows: [{ subjects: '3' }] });
      }
      return Promise.resolve({ rowCount: 7, rows: [] });
    },
  });
  const database: SqlDatabase = {
    ...client([]),
    transaction: async (work) => {
      const log: Statement[] = [];
      transactions.push(log);
      return work(client(log));
    },
  };
  return { database, transactions };
};

// Every item event the rebuild hook listens to, event by event.
const rebuildEvents = ['create', 'update', 'delete'].flatMap((event) =>
  [...examSources, ...examMatchInputs].map(
    (collection) => `${collection}.items.${event}`,
  ),
);

const source = (file: string): Promise<Uint8Array> =>
  file === 'file-good'
    ? Promise.resolve(fixture)
    : Promise.resolve(new Uint8Array([1, 2, 3]));

// A stored (uncompressed) zip archive of the given parts.
const zipOf = (parts: Readonly<Record<string, string>>): Buffer => {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(parts)) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04_03_4b_50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02_01_4b_50, 0);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    directory.push(entry, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06_05_4b_50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
};

describe('the Excel reader', () => {
  test('leaves out the hidden sheets', () => {
    const sheet = '<worksheet><sheetData></sheetData></worksheet>';
    const sheets = readXlsx(
      zipOf({
        'xl/_rels/workbook.xml.rels':
          '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="worksheets/sheet3.xml"/></Relationships>',
        'xl/workbook.xml':
          '<workbook><sheets><sheet name="b-17.06.2026" sheetId="1" state="hidden" r:id="rId1"/><sheet name="24.08.2026" sheetId="2" state="visible" r:id="rId2"/><sheet name="25.08.2026" sheetId="3" state="veryHidden" r:id="rId3"/></sheets></workbook>',
        'xl/worksheets/sheet1.xml': sheet,
        'xl/worksheets/sheet2.xml': sheet,
        'xl/worksheets/sheet3.xml': sheet,
      }),
    );

    expect(sheets.map(({ name }) => name)).toEqual(['24.08.2026']);
  });

  test('leaves out the cells that show an error', () => {
    const [sheet] = readXlsx(
      zipOf({
        'xl/_rels/workbook.xml.rels':
          '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/workbook.xml':
          '<workbook><sheets><sheet name="5.2.2027" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/worksheets/sheet1.xml':
          '<worksheet><sheetData><row r="1"><c r="A1" t="e"><v>#N/A</v></c><c r="B1" t="inlineStr"><is><t>Б1</t></is></c><c r="C1"><v>0.375</v></c></row></sheetData></worksheet>',
      }),
    );

    expect(sheet?.cells).toEqual(
      new Map<string, CellValue>([
        [cellKey(1, 2), 'Б1'],
        [cellKey(1, 3), 0.375],
      ]),
    );
  });

  test('reads the sheets in workbook order with their cells and merges', () => {
    const sheets = readXlsx(fixture);

    expect(sheets.map(({ name }) => name)).toEqual([
      '14.11.2026',
      '16.11.2026',
      '17.11.2026',
      '18.11.2026',
      '19.11.2026',
      '20.11.2026',
      '21.11.2026',
      '28.11.2026',
      'По договор',
    ]);

    const [first] = sheets;

    expect(first?.cells.get(cellKey(1, 1))).toBe('14.11.2026 (Сабота)');
    expect(first?.cells.get(cellKey(2, 2))).toBe('лаб. 2');
    expect(first?.cells.get(cellKey(3, 1))).toBeCloseTo(8 / 24);
    expect(first?.merges).toContainEqual({
      bottom: 18,
      left: 2,
      right: 13,
      top: 3,
    });
  });

  test('refuses what is not a workbook', () => {
    expect(() => readXlsx(new Uint8Array(40))).toThrow(XlsxError);
    expect(() => parseReference('B')).toThrow(XlsxError);
    expect(parseReference('AB12')).toEqual({ column: 28, row: 12 });
  });
});

// A day of one exam in one room.
const daySheet = (name: string, title: string): Sheet =>
  sheetOf(name, { B1: 'Б1', ...times(2, 4), B2: title });

describe('the schedule parser', () => {
  test.each([
    // A typo in the name's year, and one in the heading's.
    ['16.06.2025', '16.06.2026 (Вторник)', '2026-06-16'],
    ['07.09.2026', '07.09.2025 (Понеделник)', '2026-09-07'],
    // No weekday, or a schedule of two sessions: the name's date stays.
    ['16.06.2025', '16.06.2026', '2025-06-16'],
    ['13.6 и 21.8.2023', 'Јунска сесија 13.6.2023 Вторник', '2023-08-21'],
  ])('dates the sheet %s headed %s', (name, heading, date) => {
    const { exams } = parseSchedule([
      sheetOf(name, {
        A1: heading,
        ...times(3, 4),
        B2: 'Б1',
        B3: 'Калкулус',
      }),
    ]);

    expect(exams.map((exam) => exam.date)).toEqual([date]);
  });

  test('reads every exam of the published schedule', () => {
    const { exams, skipped } = parseSchedule(readXlsx(fixture));

    expect(skipped).toEqual([]);
    expect(exams).toHaveLength(74);
    expect(exams.filter(({ by_arrangement }) => by_arrangement)).toHaveLength(
      29,
    );
    expect(exams[0]).toEqual({
      by_arrangement: false,
      date: '2026-11-14',
      ends: '16:00',
      rooms:
        'лаб. 2, лаб. 3, лаб. 12, лаб. 13, лаб. 138, лаб. 215, лаб. 200a, 200ц',
      starts: '08:00',
      subject: 'Структурно програмирање',
      title: 'Структурно програмирање',
    });
    expect(
      exams.find(({ title }) => title.startsWith('Математика 1')),
    ).toMatchObject({
      date: '2026-11-17',
      ends: '19:30',
      rooms: '315, Б1, Б2.2, Б3.2, АМФ ФИНКИ Г, 223, 224, 225, 310, АМФ МФ',
      starts: '16:30',
      subject: 'Математика 1 / Калкулус',
      title: 'Математика 1 / Калкулус (223, 224, 225, 310, АМФ МФ)',
    });
    expect(exams.at(-1)).toEqual({
      by_arrangement: true,
      date: null,
      ends: null,
      rooms: null,
      starts: null,
      subject: 'Основи на теоријата на информации',
      title: 'Основи на теоријата на информации',
    });
  });

  test('joins the blocks of one exam and reads merged room headings', () => {
    const { exams } = parseSchedule([
      sheetOf(
        'Понеделник',
        {
          A1: '16.11.2026 (Понеделник)',
          B2: 'лаб. 138',
          C2: 'лаб. 215',
          E2: '117',
          ...times(3, 6),
          B3: 'Шаблони за дизајн',
          E3: 'Шаблони за дизајн',
          B8: 'Физика',
          C8: '.',
          E4: 'з',
          Y4: '1 година',
        },
        ['B3:C5', 'E3:E5', 'C2:D2'],
      ),
    ]);

    expect(exams).toEqual([
      {
        by_arrangement: false,
        date: '2026-11-16',
        ends: '09:30',
        rooms: 'лаб. 138, лаб. 215, 117',
        starts: '08:00',
        subject: 'Шаблони за дизајн',
        title: 'Шаблони за дизајн',
      },
      {
        by_arrangement: false,
        date: '2026-11-16',
        ends: '11:00',
        rooms: 'лаб. 138',
        starts: '10:30',
        subject: 'Физика',
        title: 'Физика',
      },
    ]);
  });

  test('keeps the day of an exam moved beside the rooms, with no time or room', () => {
    const { exams } = parseSchedule([
      sheetOf(
        '09.01.2027',
        {
          B2: 'лаб. 138',
          C2: '117',
          ...times(3, 8),
          B3: 'Физика',
          F3: '1 година',
          F7: 'Интернационални студенти',
          H3: 'Физика (117)',
          H8: 'Пресметување во облак',
        },
        ['B3:B5', 'H3:H5', 'H8:J10'],
      ),
    ]);

    expect(exams).toEqual([
      expect.objectContaining({ rooms: 'лаб. 138', title: 'Физика' }),
      {
        by_arrangement: false,
        date: '2027-01-09',
        ends: null,
        rooms: null,
        starts: null,
        subject: 'Пресметување во облак',
        title: 'Пресметување во облак',
      },
    ]);
  });

  test("reads the other faculties' rooms from the title, and keeps their heading when it names none", () => {
    const { exams } = parseSchedule([
      sheetOf(
        '16.11.2026',
        {
          B1: '117',
          C1: 'Електро/ Машински',
          D1: 'АМФ Педагошка',
          ...times(2, 4),
          B2: 'Бизнис статистика 117, 223, 310, АМФ педагошка',
          B3: 'Калкулус 1 (112)',
          C4: 'Веројатност/Probability ( 224, АМФ МФ)',
          C5: 'Неструктурирани бази на податоци',
        },
        ['B2:D2'],
      ),
    ]);

    expect(exams.map(({ rooms }) => rooms)).toEqual([
      '117, АМФ Педагошка, 223, 310',
      '117',
      '224, АМФ МФ',
      'Електро/ Машински',
    ]);
  });

  test('reads whole room names from the title, each room once', () => {
    const { exams } = parseSchedule([
      sheetOf(
        '16.11.2026',
        {
          B1: 'АМФ ФИНКИ Г',
          C1: 'Електро/ Машински',
          D1: '117',
          E1: 'АМФ Педагошка',
          ...times(2, 4),
          B2: 'Физика (АМФ ФИНКИ Г, 200аб, Амф. МФ)',
          C3: 'Бизнис статистика (амф педагошка, 223)',
          E3: 'Бизнис статистика (амф педагошка, 223)',
        },
        ['B2:C2'],
      ),
    ]);

    expect(exams.map(({ rooms }) => rooms?.toLowerCase())).toEqual([
      'амф финки г, 200аб, амф. мф',
      'амф педагошка, 223',
    ]);
  });

  test('leaves out reservations and headings, and the dots a name begins with', () => {
    const { exams } = parseSchedule([
      sheetOf('16.11.2026', {
        B1: '117',
        C1: '138',
        D1: '215',
        E1: 'Б1',
        ...times(2, 2),
        B2: 'Резервирано',
        C2: 'МФ - зафaтено АМФ МФ',
        D2: 'Уписи',
        E2: '.Безжични и мобилни системи',
        B3: 'Гости Израел',
        C3: 'нема колоквиум',
      }),
      sheetOf('По договор', {
        A1: 'По договор',
        A2: '1 година',
        A3: 'Веројатност и статистика',
        A4: '29.11.2023 (среда) 12:00-14:00 во Лаб 215',
      }),
    ]);

    expect(exams.map(({ subject, title }) => [title, subject])).toEqual([
      ['.Безжични и мобилни системи', 'Безжични и мобилни системи'],
      ['Веројатност и статистика', 'Веројатност и статистика'],
    ]);
  });

  test('gives each session its own days of a file they share', () => {
    const sheets = [
      daySheet('13.6 и 21.8.2023', 'Прв испит'),
      daySheet('11.9.2023', 'Втор испит'),
      daySheet('4.7.2023', 'Трет испит'),
    ];
    const days = (session?: string) =>
      parseSchedule(sheets, session).exams.map(({ date, title }) => [
        date,
        title,
      ]);

    expect(days('2022/2023 Јуни')).toEqual([
      ['2023-06-13', 'Прв испит'],
      ['2023-07-04', 'Трет испит'],
    ]);
    expect(days('2022/2023 Септември')).toEqual([
      ['2023-08-21', 'Прв испит'],
      ['2023-09-11', 'Втор испит'],
    ]);
    // A file of one session keeps every day, whatever the month.
    expect(parseSchedule(sheets.slice(1), '2022/2023 Јуни').exams).toHaveLength(
      2,
    );
  });

  test('reads written times and skips a sheet that is neither a day nor a list', () => {
    const { exams, skipped } = parseSchedule([
      sheetOf('Легенда', { A1: 'Боите', B2: '1 година' }),
      sheetOf('5.2.2027', {
        B1: 'Б1',
        A2: '09:00',
        A3: '09:30:00',
        B2: 'Бази на податоци',
      }),
      sheetOf('7.2.2027', { B1: 'Б1', B2: 'Без времиња' }),
    ]);

    expect(skipped).toEqual(['Легенда', '7.2.2027']);
    expect(exams).toEqual([
      {
        by_arrangement: false,
        date: '2027-02-05',
        ends: '09:30',
        rooms: 'Б1',
        starts: '09:00',
        subject: 'Бази на податоци',
        title: 'Бази на податоци',
      },
    ]);
  });
});

const examOf = (subject: string, slot: Partial<ExamRow> = {}): ExamRow => ({
  by_arrangement: false,
  date: '2027-01-28',
  ends: '16:00',
  rooms: '117, лаб. 13',
  starts: '15:00',
  subject,
  title: subject,
  ...slot,
});

describe('the changes of a schedule', () => {
  const web = 'Веб програмирање';

  test('leaves out a new note, another case and another order of the rooms', () => {
    expect(
      scheduleChanges(
        [examOf(web)],
        [
          examOf('веб  програмирање', {
            rooms: 'лаб. 13, 117',
            title: 'Веб програмирање (проекти)',
          }),
        ],
      ),
    ).toEqual([]);
  });

  test('gives a moved exam its slot before and after', () => {
    expect(
      scheduleChanges(
        [examOf(web)],
        [examOf(web, { date: '2027-02-01', rooms: '117' })],
      ),
    ).toEqual([
      {
        date: '2027-02-01',
        date_before: '2027-01-28',
        ends: '16:00',
        ends_before: '16:00',
        kind: 'changed',
        rooms: '117',
        rooms_before: '117, лаб. 13',
        starts: '15:00',
        starts_before: '15:00',
        subject: web,
        title: web,
      },
    ]);
  });

  test('pairs no slots when it is unclear which one became which', () => {
    const changes = scheduleChanges(
      [examOf(web), examOf(web, { ends: '18:00', starts: '16:00' })],
      [examOf(web, { ends: '18:00' })],
    );

    expect(changes.map(({ kind }) => kind)).toEqual([
      'removed',
      'removed',
      'added',
    ]);
  });

  test('takes an exam joined to another as one removed and one added', () => {
    expect(
      scheduleChanges([examOf(web)], [examOf(`${web}/Веб дизајн`)]).map(
        ({ kind, subject }) => [kind, subject],
      ),
    ).toEqual([
      ['removed', web],
      ['added', `${web}/Веб дизајн`],
    ]);
  });
});

describe('the exam schedule import', () => {
  test('reads "сите лаб" as the laboratories the session names', () => {
    expect(insertExamRoomsSql).toContain("= 'сите лаб'");
    expect(insertExamRoomsSql).toContain(
      `m."type" = 'Лабораторија' AND lower(`,
    );
  });

  test('reads the Excel sessions, keeps a broken one and a loaded PDF, and rebuilds the matches', async () => {
    const { database, transactions } = fakeDatabase();
    const summary = await runExamImport(database, source);

    expect(summary).toEqual({
      exams: 7,
      failed: ['Broken: not a zip archive'],
      sessions: 1,
      unmatched: 3,
    });

    const [log = []] = transactions;

    expect(log.map(({ sql }) => sql)).toEqual([
      examLockSql,
      openGuardSql('exams'),
      clearExamCoursesSql,
      clearExamRoomsSql,
      clearExamsSql,
      insertExamsSql,
      examLockSql,
      openGuardSql('exams'),
      clearExamCoursesSql,
      clearExamRoomsSql,
      clearExamChangeCoursesSql,
      insertExamCoursesSql,
      insertExamRoomsSql,
      insertExamChangeCoursesSql,
      matchExamsSql,
      unmatchedExamsSql,
      clearExamIssuesSql,
      insertExamIssuesSql,
    ]);
    expect(log[4]?.bindings).toEqual(['["3","4"]']);
    // Without the discovery only the session file issues are read again.
    expect(log[16]?.bindings).toEqual(['["session_file"]']);
    expect(JSON.parse(z.string().parse(log[17]?.bindings[0]))).toEqual([
      { detail: 'Broken: not a zip archive', kind: 'session_file' },
    ]);

    const rows = z
      .array(z.object({ session: z.number(), subject: z.string() }))
      .parse(JSON.parse(z.string().parse(log[5]?.bindings[0])));

    expect(rows).toHaveLength(74);
    expect(new Set(rows.map(({ session }) => session))).toEqual(new Set([2]));
  });

  test('records what a new file changed against the stored exams', async () => {
    const [first, ...others] = parseSchedule(
      readXlsx(fixture),
      '2026/2027 Зимски - Прв Колоквиум',
    ).exams.map((exam) => ({ ...exam, session: 2 }));
    const { database, transactions } = fakeDatabase([
      { ...first, date: '2026-01-01' },
      ...others,
    ]);
    await runExamImport(database, source);
    const inserted = transactions[0]?.find(
      ({ sql }) => sql === insertExamChangesSql,
    );

    expect(JSON.parse(z.string().parse(inserted?.bindings[0]))).toMatchObject([
      {
        date: first?.date,
        date_before: '2026-01-01',
        kind: 'changed',
        session: 2,
        title: first?.title,
      },
    ]);
  });

  test('takes a workbook by its type, or by its name without one', () => {
    expect(isExcel(excel, 'x.pdf')).toBeTruthy();
    expect(isExcel(null, 'Распоред.XLSX')).toBeTruthy();
    expect(isExcel('application/pdf', 'x.xlsx')).toBe(false);
    expect(isExcel(null, null)).toBe(false);
  });

  test('imports again after a session or file changes, rematches after a course or room edit', () => {
    const events: string[] = [];

    registerExamRebuild(
      (event) => {
        events.push(event);
      },
      {
        database: fakeDatabase().database,
        files: source,
        log: { error: vi.fn<() => void>() },
      },
    );

    expect(events).toEqual([...rebuildEvents, 'files.update']);
  });

  test('records what the discovery could not take with the session issues', async () => {
    const { database, transactions } = fakeDatabase();
    await runExamImport(database, source, ['Распоред: no Excel or PDF link']);

    const [log = []] = transactions;

    expect(log[16]?.bindings).toEqual(['["schedule","session_file"]']);
    expect(JSON.parse(z.string().parse(log[17]?.bindings[0]))).toEqual([
      { detail: 'Распоред: no Excel or PDF link', kind: 'schedule' },
      { detail: 'Broken: not a zip archive', kind: 'session_file' },
    ]);
  });

  test('imports again only after the file of an exam session changes', async () => {
    const statements: Statement[] = [];
    const database: SqlDatabase = {
      raw: (sql, bindings = []) => {
        statements.push({ bindings, sql });
        const linked =
          sql === examFileUsedSql && bindings[0] === '["file-good"]';
        return Promise.resolve({ rows: linked ? [{}] : [] });
      },
      transaction: () => Promise.reject(new Error('no transaction expected')),
    };

    await expect(linksExamFile(database, ['file-good'])).resolves.toBeTruthy();
    await expect(linksExamFile(database, ['avatar'])).resolves.toBe(false);
    await expect(linksExamFile(database, [])).resolves.toBe(false);
    expect(statements.map(({ bindings }) => bindings)).toEqual([
      ['["file-good"]'],
      ['["avatar"]'],
    ]);
  });
});

describe('the exam import operation', () => {
  const summary = {
    added: ['2026/2027 Јануари'],
    exams: 7,
    failed: [],
    replaced: [],
    sessions: 1,
    unmatched: 3,
  };

  test('passes a run that read every session', () => {
    expect(checkedExamImport(summary)).toBe(summary);
    expect(examRunSummary(summary).outcome).toBe('success');
  });

  test('fails a run with a session it could not read, naming it', () => {
    const broken = { ...summary, failed: ['Broken: not a zip archive'] };

    expect(() => checkedExamImport(broken)).toThrow(
      'Could not read the exam schedule of Broken: not a zip archive',
    );
    expect(examRunSummary(broken)).toEqual({
      counts: {
        added: 1,
        exams: 7,
        failed: 1,
        replaced: 0,
        sessions: 1,
        unmatched: 3,
      },
      outcome: 'failed',
    });
  });
});

describe('the exam import Flows and keys', () => {
  test('runs the import from the dashboard and every half hour', () => {
    expect(examImportFlow.name).toBe('Data / Import exam schedules');
    expect(examImportFlow.trigger).toBe('manual');
    expect(examScheduleFlow.trigger).toBe('schedule');
    expect(examScheduleFlow.name).toBe(
      'Data / Import exam schedules every half hour',
    );
    expect(examScheduleFlow.options).toMatchObject({ cron: examImportCron });
  });

  test('keys the exams, their courses and their rooms', () => {
    expect(examKeys.map(keyText)).toEqual([
      'index exams (session)',
      'index exams (course)',
      'unique exam_courses (exam, course)',
      'index exam_courses (course)',
      'unique exam_rooms (exam, room)',
      'index exam_rooms (room)',
      'index exam_changes (session)',
      'unique exam_change_courses (change, course)',
      'index exam_change_courses (course)',
    ]);
  });
});
