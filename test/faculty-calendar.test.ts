import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import {
  parseCalendarFeed,
  parseCalendarPage,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/calendar.js';
import { UnrecognizedPageError } from '../directus/extensions/directus-extension-data-operations/src/faculty/html.js';
import {
  buildPlan,
  type Pages,
  type Plan,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/plan.js';

// The academic calendar page of finki.ukim.mk and the first cycle's feed,
// read by the faculty structure import. The fixtures are excerpts: the
// page's two tabs, and five events of the feed (a folded name and a timed
// event among them).
const fixture = (name: string): string =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
  readFileSync(new URL(`fixtures/faculty/${name}`, import.meta.url), 'utf8');

const calendarPage = fixture('akademski-kalendar.html');
const firstCycle = fixture('kalendar-prv-ciklus.ics');
const secondCycle = fixture('kalendar-vtor-ciklus.ics');

const feed = (...events: readonly string[]): string =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR'].join('\r\n');

const event = (...lines: readonly string[]): string =>
  ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');

describe('the academic calendar page', () => {
  test('reads the feed of each cycle tab', () => {
    expect(parseCalendarPage(calendarPage)).toEqual([
      {
        cycle: 'first',
        url: 'https://outlook.office365.com/owa/calendar/id@finki.ukim.mk/first/calendar.ics',
      },
      {
        cycle: 'second',
        url: 'https://outlook.office365.com/owa/calendar/id@finki.ukim.mk/second/calendar.ics',
      },
    ]);
  });

  test('leaves out a tab of another cycle', () => {
    const page = calendarPage.replace(
      'data-tab-slug="vtor-ciklus-studii"\n  hidden',
      'data-tab-slug="tret-ciklus-studii"\n  hidden',
    );

    expect(parseCalendarPage(page).map(({ cycle }) => cycle)).toEqual([
      'first',
    ]);
  });

  test('fails on a feed that is not an Outlook calendar', () => {
    const page = calendarPage.replace(
      'https://outlook.office365.com/owa/calendar/id@finki.ukim.mk/first/calendar.ics',
      'https://example.com/calendar.ics',
    );

    expect(() => parseCalendarPage(page)).toThrow(UnrecognizedPageError);
  });

  test('fails on a page without a calendar tab', () => {
    expect(() => parseCalendarPage('<main>redesigned</main>')).toThrow(
      'calendar: no calendar feed',
    );
  });
});

describe('a calendar feed', () => {
  test('reads each event as whole days, both ends included, by start', () => {
    expect(parseCalendarFeed(firstCycle)).toEqual([
      { ends: '2027-01-12', name: 'Настава', starts: '2026-11-23' },
      { ends: '2027-01-01', name: 'Неработен ден', starts: '2027-01-01' },
      { ends: '2027-01-16', name: 'Колоквиумска недела', starts: '2027-01-09' },
      { ends: '2027-02-12', name: 'Прва испитна сесија', starts: '2027-01-18' },
      { ends: '2027-03-30', name: 'Ден на ФИНКИ', starts: '2027-03-30' },
    ]);
  });

  test('reads a calendar with no events as none', () => {
    expect(parseCalendarFeed(secondCycle)).toEqual([]);
  });

  test('reads CRLF lines, escaped text and a UTC time in Skopje', () => {
    expect(
      parseCalendarFeed(
        feed(
          event(
            'SUMMARY:Упис\\, прв рок',
            'DTSTART:20261231T230000Z',
            'DTEND:20270101T230000Z',
          ),
        ),
      ),
    ).toEqual([
      { ends: '2027-01-01', name: 'Упис, прв рок', starts: '2027-01-01' },
    ]);
  });

  test.each([
    ['Јунска ипитна сесија', 'Јунска испитна сесија'],
    ['Први парцијални испити', 'Прва колоквиумска недела'],
    ['Втори парцијални испити', 'Втора колоквиумска недела'],
    ['Септемвриска испитна сесија', 'Септемвриска испитна сесија'],
    ['Пријавување испити', 'Пријавување испити'],
  ])('names the event "%s" "%s"', (summary, name) => {
    expect(
      parseCalendarFeed(
        feed(event(`SUMMARY:${summary}`, 'DTSTART;VALUE=DATE:20260605')),
      ),
    ).toEqual([{ ends: '2026-06-05', name, starts: '2026-06-05' }]);
  });

  test('fails on a repeating event, which is not a list of days', () => {
    expect(() =>
      parseCalendarFeed(
        feed(
          event(
            'SUMMARY:Настава',
            'DTSTART;VALUE=DATE:20270101',
            'RRULE:FREQ=WEEKLY',
          ),
        ),
      ),
    ).toThrow('calendar: the event "Настава" repeats');
  });

  test('fails on an answer that is not an iCalendar', () => {
    expect(() => parseCalendarFeed('<html>sign in</html>')).toThrow(
      'calendar: the feed is not an iCalendar',
    );
  });
});

// Pages with nothing but the calendar.
const pagesWith = (calendar: Pages['calendar']): Pages => ({
  bios: new Map(),
  calendar,
  centers: [],
  consultations: new Map(),
  council: [],
  dean: { heads: [], members: [], officers: [] },
  defences: { defences: [], unreadable: [] },
  institutes: [],
  kadar: [],
  partners: [],
  photos: new Map(),
  allocations: { read: [], unreadable: [] },
  projects: [],
  repository: [],
});

const calendarIssues = ({ issues }: Plan) =>
  issues.filter(({ kind }) => kind === 'calendar_page');

describe('the plan of the calendar', () => {
  test('replaces each cycle that lists events, numbered by start', () => {
    const plan = buildPlan(
      pagesWith({
        feeds: [
          { cycle: 'first', events: parseCalendarFeed(firstCycle) },
          { cycle: 'second', events: [] },
        ],
      }),
      [],
      [],
    );

    expect(plan.calendar).toHaveLength(1);
    expect(plan.calendar[0]?.cycle).toBe('first');
    expect(plan.calendar[0]?.events.map(({ sort }) => sort)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(calendarIssues(plan)).toEqual([]);
  });

  test('keeps a cycle whose feed could not be read and lists it', () => {
    const plan = buildPlan(
      pagesWith({
        feeds: [
          { cycle: 'first', failed: 'calendar: the feed is not an iCalendar' },
        ],
      }),
      [],
      [],
    );

    expect(plan.calendar).toEqual([]);
    expect(calendarIssues(plan)).toEqual([
      {
        body: 'Academic calendar',
        detail: 'first cycle: calendar: the feed is not an iCalendar',
        email: null,
        kind: 'calendar_page',
        name: 'Academic calendar',
        profile: null,
      },
    ]);
  });

  test('keeps every cycle when the page could not be read', () => {
    const plan = buildPlan(
      pagesWith({ failed: 'calendar: no calendar feed' }),
      [],
      [],
    );

    expect(plan.calendar).toEqual([]);
    expect(calendarIssues(plan).map(({ detail }) => detail)).toEqual([
      'calendar: no calendar feed',
    ]);
  });
});
