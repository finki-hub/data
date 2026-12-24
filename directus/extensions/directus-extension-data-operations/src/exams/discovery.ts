import type { ExamRow } from './parse.js';

import {
  attribute,
  elements,
  innerOf,
  region,
  textOf,
  UnrecognizedPageError,
} from '../faculty/html.js';

// Where the faculty announces its exam schedules, and how a schedule's
// title names the exam sessions it is for. The schedule page lists the
// current schedules as link cards; the home page's banner can link the
// newest one before that page does; the announcements board posts each
// schedule with a link to it. The links point at Excel files shared from
// the faculty's SharePoint, which download without signing in through
// SharePoint's download page.

export const schedulePagePath =
  '/studii-2/akademski-resursi-i-raspored/raspored-na-ispiti/';
export const announcementsPath = '/announcements/';
export const homePath = '/';

// A schedule as the faculty links it: its title and where it points.
export type AnnouncedSchedule = {
  readonly href: string;
  readonly title: string;
};

// An exam session a schedule is for, with the file name it is stored
// under ("2026/2027 Зимски - Прв Колоквиум", zimski_kol_1_2026_2027.xlsx).
export type ScheduledSession = {
  readonly filename: string;
  readonly name: string;
};

const schedule = /распоред/iu;
const ofExams = /испит|колокв|сесиј/iu;

// A title of an exam schedule: "Распоред за први парцијални испити ..."
// or "Распоред за јануарска испитна сесија ...", not a timetable.
export const isScheduleTitle = (title: string): boolean =>
  schedule.test(title) && ofExams.test(title);

// The elements of a page's cards; a page without any is not the page the
// import knows (a redesign or a maintenance page), and is refused.
const cardsOf = (html: string, className: string) => {
  const cards = elements(html, 'a', className);
  if (cards.length === 0) {
    throw new UnrecognizedPageError(`no ${className} on the page`);
  }
  return cards;
};

// Every schedule the schedule page links: its link cards with a schedule
// heading.
export const scheduleCards = (html: string): AnnouncedSchedule[] =>
  cardsOf(html, 'link-card').flatMap(({ inner, open }) => {
    const href = attribute(open, 'href');
    const heading = elements(inner, 'span', 'link-card__heading')[0];
    const title = heading === undefined ? '' : textOf(heading.inner);
    return href !== null && isScheduleTitle(title) ? [{ href, title }] : [];
  });

// The schedules the home page's banner links: its button, under the
// banner's text. The banner is often about something else, or gone, so a
// page without a schedule in it is no error.
export const bannerSchedules = (html: string): AnnouncedSchedule[] =>
  elements(html, 'div', 'hero__inner').flatMap(({ inner }) => {
    const button = elements(inner, 'a', 'btn-hero')[0];
    const href = button === undefined ? null : attribute(button.open, 'href');
    const title = textOf(innerOf(inner, 'p', 'hero-subtitle') ?? '');
    return href !== null && isScheduleTitle(title) ? [{ href, title }] : [];
  });

// The posts of the announcements board whose title is a schedule's.
export const schedulePosts = (html: string): AnnouncedSchedule[] =>
  cardsOf(html, 'ann-card').flatMap(({ inner, open }) => {
    const href = attribute(open, 'href');
    const heading = elements(inner, 'h3', 'ann-card__title')[0];
    const title = heading === undefined ? '' : textOf(heading.inner);
    return href !== null && isScheduleTitle(title) ? [{ href, title }] : [];
  });

// The address of every link in a post's body (its text up to the end of
// the article, not the site's menus and sidebars).
export const postLinks = (html: string): string[] =>
  elements(region(html, 'page-content__body', '</article>'), 'a').flatMap(
    ({ open }) => {
      const href = attribute(open, 'href');
      return href === null ? [] : [href];
    },
  );

// Whether a link is to a PDF: a schedule in a PDF has no exams to read.
export const isPdfLink = (href: string, site: string): boolean => {
  try {
    const url = new URL(href, site);
    return (
      url.pathname.toLowerCase().endsWith('.pdf') ||
      url.pathname.startsWith('/:b:/')
    );
  } catch {
    return false;
  }
};

// A SharePoint share link of an Excel file: /:x:/<kind>/personal/<user>/
// <token> from a OneDrive, /:x:/<kind>/<site>/<token> from a site.
const excelShare =
  /^\/:x:\/[a-z]\/(?:personal\/(?<user>[^/]+)|(?<site>[^/]+))\/(?<token>[\w-]+)\/?$/u;

// A SharePoint host, where the faculty shares its files from.
export const sharepointHost = /^[\w-]+\.sharepoint\.com$/u;

// Where an Excel schedule a link points at downloads from: SharePoint's
// download page for a share link of an Excel file, or the link itself for
// an .xlsx on the faculty's site; null for anything else.
export const downloadUrl = (href: string, site: string): null | string => {
  let url: URL;
  try {
    url = new URL(href, site);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') {
    return null;
  }
  if (sharepointHost.test(url.hostname)) {
    const groups = excelShare.exec(url.pathname)?.groups;
    const owner =
      groups?.['user'] === undefined
        ? `sites/${groups?.['site'] ?? ''}`
        : `personal/${groups['user']}`;
    return groups?.['token'] === undefined
      ? null
      : `https://${url.hostname}/${owner}/_layouts/15/download.aspx?share=${groups['token']}`;
  }
  return url.origin === new URL(site).origin &&
    url.pathname.toLowerCase().endsWith('.xlsx')
    ? url.href
    : null;
};

const academicYear = /(?<from>\d{4})\s*\/\s*(?<to>\d{4})/u;
const colloquium =
  /(?<!\p{Letter})(?<which>прв|втор)\p{Letter}*\s+(?:парцијал|колокв)/iu;
const winter = /зимск/iu;
const summer = /летн|летен/iu;
const months = [
  { file: 'jan', name: 'Јануари', word: /(?<!\p{Letter})јануар/iu },
  { file: 'jun', name: 'Јуни', word: /(?<!\p{Letter})јун(?:ск|и)/iu },
  { file: 'sep', name: 'Септември', word: /(?<!\p{Letter})септемвр/iu },
] as const;

// ISO dates sort as text.
const byText = (left: string, right: string): number =>
  left < right ? -1 : Number(left > right);

// The first day a schedule holds an exam on, as year and month.
const firstDay = (
  exams: readonly ExamRow[],
): null | { month: number; year: number } => {
  const first = exams
    .map((exam) => exam.date)
    .filter((date): date is string => date !== null)
    .toSorted(byText)[0];
  return first === undefined
    ? null
    : { month: Number(first.slice(5, 7)), year: Number(first.slice(0, 4)) };
};

// The academic year of a session: the title's, else the one its first
// exam falls in (from September; a September session closes the year
// before).
const yearOf = (
  title: string,
  first: null | { month: number; year: number },
  september: boolean,
): null | readonly [number, number] => {
  const groups = academicYear.exec(title)?.groups;
  if (groups?.['from'] !== undefined && groups['to'] !== undefined) {
    return [Number(groups['from']), Number(groups['to'])];
  }
  if (first === null) {
    return null;
  }
  const from = first.month >= 9 && !september ? first.year : first.year - 1;
  return [from, from + 1];
};

// The sessions a schedule is for, named as exam_sessions names them, or
// why its title names none.
export type SessionsOf = {
  readonly problem: null | string;
  readonly sessions: readonly ScheduledSession[];
};

const none = (problem: string): SessionsOf => ({ problem, sessions: [] });

// The semester of a colloquium week: the title's, else the one its first
// exam falls in (February to August is the summer semester).
const semesterOf = (
  title: string,
  first: null | { month: number; year: number },
): 'leten' | 'zimski' | null => {
  if (winter.test(title)) {
    return 'zimski';
  }
  if (summer.test(title)) {
    return 'leten';
  }
  if (first === null) {
    return null;
  }
  return first.month >= 2 && first.month <= 8 ? 'leten' : 'zimski';
};

const colloquiumSession = (
  title: string,
  which: string,
  first: null | { month: number; year: number },
): SessionsOf => {
  const year = yearOf(title, first, false);
  const semester = semesterOf(title, first);
  if (year === null || semester === null) {
    return none('no academic year or semester');
  }
  const [from = '', to = ''] = year.map(String);
  const isFirst = which === 'прв';
  const season = semester === 'zimski' ? 'Зимски' : 'Летен';
  const week = isFirst ? 'Прв' : 'Втор';
  return {
    problem: null,
    sessions: [
      {
        filename: `${semester}_kol_${isFirst ? '1' : '2'}_${from}_${to}.xlsx`,
        name: `${from}/${to} ${season} - ${week} Колоквиум`,
      },
    ],
  };
};

// The sessions a schedule is for: a colloquium week of a semester, or the
// exam sessions of the months its title names ("јунска и септемвриска" is
// two).
export const sessionsOf = (
  title: string,
  exams: readonly ExamRow[],
): SessionsOf => {
  const first = firstDay(exams);
  const which = colloquium.exec(title)?.groups?.['which']?.toLowerCase();
  if (which !== undefined) {
    return colloquiumSession(title, which, first);
  }
  const named = months.filter(({ word }) => word.test(title));
  if (named.length === 0) {
    return none('names neither a colloquium week nor an exam session');
  }
  const sessions: ScheduledSession[] = [];
  for (const month of named) {
    const year = yearOf(title, first, month.file === 'sep');
    if (year === null) {
      return none('no academic year');
    }
    const [from = '', to = ''] = year.map(String);
    sessions.push({
      filename: `${month.file}_${from}_${to}.xlsx`,
      name: `${from}/${to} ${month.name}`,
    });
  }
  return { problem: null, sessions };
};

const spaces = /\s+/gu;

// A session name as it is compared: case and spacing ignored.
export const sessionKey = (name: string): string =>
  name.normalize('NFC').replaceAll(spaces, ' ').trim().toLowerCase();
