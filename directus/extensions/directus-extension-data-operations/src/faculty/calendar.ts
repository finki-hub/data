import { attribute, elements, UnrecognizedPageError } from './html.js';
import {
  type CalendarCycle,
  calendarFeedPrefix,
  calendarTabs,
} from './vocabulary.js';

// The academic calendar: the calendar page of finki.ukim.mk has a tab per
// cycle of study, each linking the faculty's published Outlook calendar as
// an iCalendar (ICS) feed. Pure: the page or the feed in, plain values out.

// An event of a feed: whole days, both ends included.
export type CalendarEvent = {
  // YYYY-MM-DD, the last day of the event.
  readonly ends: string;
  readonly name: string;
  // YYYY-MM-DD, the first day of the event.
  readonly starts: string;
};

// A cycle's feed, as the calendar page links it.
export type CalendarFeed = {
  readonly cycle: CalendarCycle;
  readonly url: string;
};

const icsLink = /href\s*=\s*"(?<url>[^"]+\.ics)"/iu;

// The feed of each tab of the calendar page that names a cycle. A tab of
// another cycle is left out; a page with no feed of a known cycle is not
// the page the import knows.
export const parseCalendarPage = (html: string): CalendarFeed[] => {
  const feeds: CalendarFeed[] = [];
  for (const panel of elements(html, 'section', 'page-tabs__panel')) {
    const cycle = calendarTabs[attribute(panel.open, 'data-tab-slug') ?? ''];
    if (cycle === undefined) {
      continue;
    }
    const url = icsLink.exec(panel.inner)?.groups?.['url'];
    if (url === undefined) {
      throw new UnrecognizedPageError(`calendar: the ${cycle} tab has no ICS`);
    }
    if (!url.startsWith(calendarFeedPrefix)) {
      throw new UnrecognizedPageError(
        `calendar: the ${cycle} feed ${url} is not an Outlook calendar`,
      );
    }
    feeds.push({ cycle, url });
  }
  if (feeds.length === 0) {
    throw new UnrecognizedPageError('calendar: no calendar feed');
  }
  return feeds;
};

// A content line of an iCalendar: its name, parameters and value.
type Line = {
  readonly name: string;
  readonly params: string;
  readonly value: string;
};

const folded = /\r?\n[ \t]/gu;
const lineBreak = /\r?\n/u;
const contentLine = /^(?<name>[A-Za-z-]+)(?<params>;[^:]*)?:(?<value>.*)$/u;
const escaped = /\\(?<char>[\\;,n])/giu;
const dateValue = /^(?<year>\d{4})(?<month>\d{2})(?<day>\d{2})$/u;
const dateTimeValue =
  /^(?<year>\d{4})(?<month>\d{2})(?<day>\d{2})T(?<hour>\d{2})(?<minute>\d{2})(?<second>\d{2})(?<utc>Z?)$/u;

// The faculty's time zone, for an event given in UTC.
const facultyZone = 'Europe/Skopje';

const unescapeText = (value: string): string =>
  value.replaceAll(escaped, (_match, char: string) =>
    char === 'n' || char === 'N' ? '\n' : char,
  );

const linesOf = (text: string): Line[] =>
  text
    .replaceAll(folded, '')
    .split(lineBreak)
    .flatMap((line) => {
      const groups = contentLine.exec(line)?.groups;
      return groups === undefined
        ? []
        : [
            {
              name: (groups['name'] ?? '').toUpperCase(),
              params: groups['params'] ?? '',
              value: groups['value'] ?? '',
            },
          ];
    });

const isoDate = (year: string, month: string, day: string): string =>
  `${year}-${month}-${day}`;

type Day = { readonly date: string; readonly midnight: boolean };

const dayBefore = (date: string): string =>
  Temporal.PlainDate.from(date).subtract({ days: 1 }).toString();

// The day of a DTSTART or DTEND, and whether it is a midnight (for an end,
// the end of the day before). A date is its own midnight; a local time
// (with or without a TZID) is the faculty's own; a UTC time is read in the
// faculty's time zone.
const dayOf = (line: Line): Day | null => {
  const date = dateValue.exec(line.value)?.groups;
  if (date !== undefined) {
    return {
      date: isoDate(date['year'] ?? '', date['month'] ?? '', date['day'] ?? ''),
      midnight: true,
    };
  }
  const time = dateTimeValue.exec(line.value)?.groups;
  if (time === undefined) {
    return null;
  }
  const part = (name: string): string => time[name] ?? '';
  const local = `${isoDate(part('year'), part('month'), part('day'))}T${part('hour')}:${part('minute')}:${part('second')}`;
  const moment =
    part('utc') === 'Z'
      ? Temporal.Instant.from(`${local}Z`)
          .toZonedDateTimeISO(facultyZone)
          .toPlainDateTime()
      : Temporal.PlainDateTime.from(local);
  return {
    date: moment.toPlainDate().toString(),
    midnight: moment.hour === 0 && moment.minute === 0 && moment.second === 0,
  };
};

// The last day of an event: DTEND is the moment after it, so a whole day
// (or a midnight) ends the day before; a time during a day ends that day.
const lastDay = (start: Day, end: Day | null): string => {
  if (end === null) {
    return start.date;
  }
  return end.midnight && end.date > start.date ? dayBefore(end.date) : end.date;
};

const misspelledExam = /(?<=^|\s)ипитна(?=\s|$)/iu;
const firstMidterms = /^Први парцијални испити$/iu;
const secondMidterms = /^Втори парцијални испити$/iu;

// The name of an event, without the calendar's typo of 2025/26 and its older
// name for the midterm weeks, so that every year's are found by one name.
const eventName = (name: string): string =>
  name
    .replace(misspelledExam, 'испитна')
    .replace(firstMidterms, 'Прва колоквиумска недела')
    .replace(secondMidterms, 'Втора колоквиумска недела');

const failEvent = (name: string, why: string): never => {
  throw new UnrecognizedPageError(`calendar: the event "${name}" ${why}`);
};

const eventOf = (lines: readonly Line[]): CalendarEvent => {
  const field = (name: string): Line | undefined =>
    lines.find((line) => line.name === name);
  const name = unescapeText(field('SUMMARY')?.value ?? '').trim();
  if (name === '') {
    throw new UnrecognizedPageError('calendar: an event without a name');
  }
  if (field('RRULE') !== undefined || field('RDATE') !== undefined) {
    return failEvent(name, 'repeats');
  }
  const startLine = field('DTSTART');
  const start = startLine === undefined ? null : dayOf(startLine);
  if (start === null) {
    return failEvent(name, 'has no start date');
  }
  const endLine = field('DTEND');
  const end = endLine === undefined ? null : dayOf(endLine);
  if (endLine !== undefined && end === null) {
    return failEvent(name, 'has an end that is not a date');
  }
  const last = lastDay(start, end);
  return last < start.date
    ? failEvent(name, 'ends before it starts')
    : { ends: last, name: eventName(name), starts: start.date };
};

const byText = new Intl.Collator('mk');

// The events of a feed, by start, end and name. A feed that is not an
// iCalendar, or with an event the import cannot read as whole days, is not
// the feed the import knows; a calendar with no events is an empty list.
export const parseCalendarFeed = (text: string): CalendarEvent[] => {
  const lines = linesOf(text);
  if (
    lines[0]?.name !== 'BEGIN' ||
    lines[0].value !== 'VCALENDAR' ||
    lines.every((line) => !(line.name === 'END' && line.value === 'VCALENDAR'))
  ) {
    throw new UnrecognizedPageError('calendar: the feed is not an iCalendar');
  }
  const events: CalendarEvent[] = [];
  let current: Line[] | null = null;
  for (const line of lines) {
    if (line.name === 'BEGIN' && line.value === 'VEVENT') {
      current = [];
    } else if (line.name === 'END' && line.value === 'VEVENT') {
      if (current === null) {
        throw new UnrecognizedPageError('calendar: an event that never began');
      }
      events.push(eventOf(current));
      current = null;
    } else if (current !== null) {
      current.push(line);
    }
  }
  return events.toSorted(
    (a, b) =>
      byText.compare(a.starts, b.starts) ||
      byText.compare(a.ends, b.ends) ||
      byText.compare(a.name, b.name),
  );
};
