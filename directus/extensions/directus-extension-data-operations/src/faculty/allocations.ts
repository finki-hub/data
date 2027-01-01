import type { Person } from './match.js';

import {
  attribute,
  elements,
  innerOf,
  region,
  textOf,
  UnrecognizedPageError,
} from './html.js';

// The teaching allocation of the faculty, from its public site
// (raspredelba.finki.ukim.mk): a list of the latest semesters and a page per
// semester with a table of teachers per subject. Pure: the pages in, plain
// values out.

export type AllocatedSubject = {
  // The site's abbreviation of the subject.
  readonly code: string;
  // How many take the subject for the first time, when the site says.
  readonly firstTime: null | number;
  // As the site names it, a joint one as "A / B".
  readonly subject: string;
  readonly teachers: readonly AllocatedTeacher[];
};

// A row of a subject's table: a teacher of several groups can have several.
export type AllocatedTeacher = {
  readonly english: boolean;
  readonly exercises: number;
  readonly labs: number;
  readonly lectures: number;
  readonly mentoring: boolean;
  readonly person: Person;
};

export type AllocationLink = {
  // The id in the address of its page.
  readonly id: string;
  // "2026-27-W".
  readonly semester: string;
};

export type AllocationSemester = {
  // The label of academic_years: "2026/2027".
  readonly academicYear: string;
  readonly term: 'summer' | 'winter';
};

const allocationLink = /^\/allocation\/(?<id>[\da-f]{1,64})$/u;
const semesterName = /^(?<from>\d{4})-(?<to>\d{2})-(?<term>[SW])$/u;
// The sizes are what the columns take.
const hours = /^\d{1,3}(?:\.\d+)?$/u;
// "Алгоритми и податочни структури [APS] (2+2+2) - 243 прв пат запишани"
const subjectHeading =
  /^(?<subject>.+?) \[(?<code>[^\]]{1,255})\] \([^)]*\) - (?<first>\d{1,9}|null) прв пат запишани$/u;
// Hours without a subject.
const noSubject = 'Без предмет';
const columns =
  'Професор|Предавања|Аудиториски|Лабораториски|Англиска група|Менторски';
// The longest name or email the tables take.
const longest = 255;
const tableTag = /<table[\s>]/gu;
const bodyTag = /<tbody[\s>]/gu;
const rowTag = /<tr[\s>]/gu;
const yesNo: ReadonlyMap<string, boolean> = new Map([
  ['Да', true],
  ['Не', false],
]);

const count = (html: string, tag: RegExp): number =>
  html.matchAll(tag).toArray().length;

// The main content of a page that arrived whole.
const mainOf = (html: string, what: string): string => {
  if (!html.includes('</main>')) {
    throw new UnrecognizedPageError(`allocations: ${what} is cut short`);
  }
  return region(html, '<main', '</main>');
};

// The semesters the front page links: the latest ten, the older ones need an
// account.
export const parseAllocationList = (html: string): AllocationLink[] => {
  const links = elements(mainOf(html, 'the list'), 'a').flatMap(
    ({ inner, open }) => {
      const id = allocationLink.exec(attribute(open, 'href') ?? '')?.groups?.[
        'id'
      ];
      const semester = textOf(inner);
      if (id === undefined && semesterName.test(semester)) {
        throw new UnrecognizedPageError(
          `allocations: ${semester} has an unknown address`,
        );
      }
      return id === undefined ? [] : [{ id, semester }];
    },
  );
  if (links.length === 0) {
    throw new UnrecognizedPageError('allocations: no semesters');
  }
  return links;
};

// The semester a name stands for, or null when its years do not follow
// each other: the site lists a copy of one as "1025-26-W".
export const allocationSemester = (name: string): AllocationSemester | null => {
  const found = semesterName.exec(name)?.groups;
  if (found === undefined) {
    throw new UnrecognizedPageError(`allocations: unknown semester ${name}`);
  }
  const from = Number(found['from']);
  if (from < 2_000 || (from + 1) % 100 !== Number(found['to'])) {
    return null;
  }
  return {
    academicYear: `${String(from)}/${String(from + 1)}`,
    term: found['term'] === 'W' ? 'winter' : 'summer',
  };
};

// The account of each teacher, from the options of the teacher filter: the
// tables only name them. A name two accounts share has none.
const accountsOf = (main: string): Map<string, null | string> => {
  const accounts = new Map<string, null | string>();
  const filter = elements(main, 'select').find(
    ({ open }) => attribute(open, 'id') === 'professor',
  );
  const options = elements(filter?.inner ?? '', 'option');
  for (const { inner, open } of options) {
    const account = attribute(open, 'value') ?? '';
    const suffix = ` (${account})`;
    const text = textOf(inner);
    if (account === '' || !text.endsWith(suffix)) {
      continue;
    }
    const name = text.slice(0, -suffix.length);
    accounts.set(name, accounts.has(name) ? null : account);
  }
  return accounts;
};

const facultyDomain = 'finki.ukim.mk';

export const parseAllocation = (
  html: string,
  semester: string,
): AllocatedSubject[] => {
  const main = mainOf(html, semester);
  const refuse = (reason: string): never => {
    throw new UnrecognizedPageError(`allocations: ${semester} ${reason}`);
  };
  if (!textOf(innerOf(main, 'h1') ?? '').endsWith(` ${semester}`)) {
    refuse('is another page');
  }
  const accounts = accountsOf(main);
  if (accounts.size === 0) {
    refuse('names no teachers');
  }

  const teacherOf = (row: string, heading: string): AllocatedTeacher => {
    const cells = elements(row, 'td').map(({ inner }) => textOf(inner));
    const [name = '', lectures = '', exercises = '', labs = ''] = cells;
    const account = accounts.get(name) ?? null;
    const email = account === null ? null : `${account}@${facultyDomain}`;
    const english = yesNo.get(cells[4] ?? '');
    const mentoring = yesNo.get(cells[5] ?? '');
    if (
      name === '' ||
      name.length > longest ||
      (email?.length ?? 0) > longest ||
      cells.length !== 6 ||
      [lectures, exercises, labs].some((value) => !hours.test(value)) ||
      english === undefined ||
      mentoring === undefined
    ) {
      return refuse(`has an unreadable row under ${heading}`);
    }
    return {
      english,
      exercises: Number(exercises),
      labs: Number(labs),
      lectures: Number(lectures),
      mentoring,
      person: {
        email,
        name,
        profile: null,
      },
    };
  };

  const sections = main.split('<h2').slice(1);
  // A table outside them would be left out.
  if (count(main, tableTag) !== sections.length) {
    refuse('has a table without a subject');
  }
  const subjects = sections.flatMap((section) => {
    const heading = textOf(innerOf(`<h2${section}`, 'h2') ?? '');
    if (heading === noSubject) {
      return [];
    }
    const found = subjectHeading.exec(heading)?.groups;
    const head = elements(section, 'th')
      .map(({ inner }) => textOf(inner))
      .join('|');
    if (found === undefined || head !== columns) {
      return refuse(`has an unknown table: ${heading}`);
    }
    // A table without its body or with a row left open is not one without
    // teachers.
    const body = innerOf(section, 'tbody');
    const rows = elements(body ?? '', 'tr');
    if (
      body === null ||
      count(section, bodyTag) !== 1 ||
      // The head has a row of its own.
      count(section, rowTag) !== rows.length + 1
    ) {
      return refuse(`has an incomplete table: ${heading}`);
    }
    return [
      {
        code: found['code'] ?? '',
        firstTime: found['first'] === 'null' ? null : Number(found['first']),
        subject: found['subject'] ?? '',
        teachers: rows.map(({ inner }) => teacherOf(inner, heading)),
      },
    ];
  });
  // The teachers join their subject by its name.
  if (new Set(subjects.map(({ subject }) => subject)).size < subjects.length) {
    refuse('lists a subject twice');
  }
  return subjects.every(({ teachers }) => teachers.length === 0)
    ? refuse('lists no teachers')
    : subjects;
};
