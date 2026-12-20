import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import type { ExamRow } from '../directus/extensions/directus-extension-data-operations/src/exams/parse.js';

import {
  discoverSchedules,
  type ScheduleFeed,
  type ScheduleStore,
  type StoredSession,
} from '../directus/extensions/directus-extension-data-operations/src/exams/discover.js';
import {
  downloadUrl,
  isScheduleTitle,
  postLinks,
  scheduleCards,
  schedulePosts,
  sessionKey,
  sessionsOf,
} from '../directus/extensions/directus-extension-data-operations/src/exams/discovery.js';

// The schedule of the first winter colloquiums of 2026/2027, as FINKI
// published it.
// eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
const fixture = readFileSync(
  new URL('fixtures/exams/zimski-kol-1-2026-2027.xlsx', import.meta.url),
);
const workbook = new Uint8Array(fixture);

const site = 'https://finki.ukim.mk';
const board = `${site}/announcements/`;
const page = `${site}/studii-2/akademski-resursi-i-raspored/raspored-na-ispiti/`;
const sharepoint = 'https://finkiukim-my.sharepoint.com';
const shareOf = (token: string): string =>
  `${sharepoint}/:x:/g/personal/someone_finki_ukim_mk/${token}?e=1`;
const downloadOf = (token: string): string =>
  `${sharepoint}/personal/someone_finki_ukim_mk/_layouts/15/download.aspx?share=${token}`;
const share = shareOf('IQBr3GWJ5mewRrOaLN');
const download = downloadOf('IQBr3GWJ5mewRrOaLN');

const kol = 'Распоред за први парцијални испити зимски семестар 2026/2027';
const kolPost =
  'Распоред за први парцијални испити во зимски семестар 2026/2027';
const kolSession = '2026/2027 Зимски - Прв Колоквиум';
const january = 'Распоред за јануарска испитна сесија 2026/2027';
const unnamed = 'Распоред за испити';

const card = (href: string, heading: string): string =>
  `<a
    class="link-card link-card--url"
    href="${href}"
  ><div class="link-card__text"><span class="link-card__heading">${heading}</span>
  <span class="link-card__subtitle">Додипломски Студии 2026/2027</span></div></a>`;

const post = (href: string, heading: string): string =>
  `<a class="ann-card" href="${href}"><span class="ann-card__accent"></span><h3 class="ann-card__title">${heading}</h3><p class="ann-card__excerpt">Почитувани студенти</p></a>`;

const exam = (date: null | string): ExamRow => ({
  by_arrangement: date === null,
  date,
  ends: null,
  rooms: null,
  starts: null,
  subject: 'Бизнис статистика',
  title: 'Бизнис статистика',
});

const named = (
  ...sessions: Array<{ filename: string; name: string }>
): { problem: null; sessions: typeof sessions } => ({
  problem: null,
  sessions,
});

describe('the announced schedules', () => {
  test('tells an exam schedule from a timetable', () => {
    expect(isScheduleTitle(kol)).toBeTruthy();
    expect(isScheduleTitle(january)).toBeTruthy();
    expect(isScheduleTitle('Распоред на часови за зимски семестар')).toBe(
      false,
    );
    expect(
      isScheduleTitle('Пријавување на испити од јунска испитна сесија'),
    ).toBe(false);
  });

  test('reads the schedule cards of the schedule page', () => {
    const html =
      card('https://finki.edupage.org/timetable/', 'Распоред на часови') +
      card(share, kol) +
      card('https://map.finki.ukim.mk/', 'Мапа на простории на ФИНКИ');

    expect(scheduleCards(html)).toEqual([{ href: share, title: kol }]);
  });

  test('reads the schedule posts of the announcements board and the links of a post', () => {
    const posts =
      post(`${board}upis/`, 'Упис на нови студенти') +
      post(`${board}raspored/`, kolPost);
    const html = `<h1 class="page-content__title">${kolPost}</h1><p>Во прилог е распоредот (<a class="x_OWAAutoLink" title="Original URL" href="${share}" data-auth="NotApplicable">линк</a>).</p><a href="${board}">Огласна Табла</a>`;

    expect(schedulePosts(posts)).toEqual([
      { href: `${board}raspored/`, title: kolPost },
    ]);
    expect(postLinks(html)).toEqual({ links: [share, board], title: kolPost });
  });

  test('downloads a shared Excel file through SharePoint, an .xlsx of the site as it is, nothing else', () => {
    expect(downloadUrl(share, site)).toBe(download);
    expect(
      downloadUrl(`${sharepoint}/:x:/s/studenti/EaBc-12_x?e=1`, site),
    ).toBe(
      `${sharepoint}/sites/studenti/_layouts/15/download.aspx?share=EaBc-12_x`,
    );
    expect(downloadUrl('/wp-content/uploads/2027/01/jan.xlsx', site)).toBe(
      `${site}/wp-content/uploads/2027/01/jan.xlsx`,
    );

    for (const href of [
      `${sharepoint}/:b:/g/personal/someone/IQB?e=1`,
      `${sharepoint}/:x:/r/personal/someone/Documents/jan.xlsx`,
      // eslint-disable-next-line sonarjs/no-clear-text-protocols, unicorn/prefer-https -- a plain-HTTP link is what this case refuses
      'http://finki.ukim.mk/jan.xlsx',
      'https://example.com/jan.xlsx',
      'https://evil.sharepoint.com.example/:x:/g/personal/a/b',
      'https://finki.edupage.org/timetable/',
      'mailto:contact@finki.ukim.mk',
    ]) {
      expect(downloadUrl(href, site)).toBeNull();
    }
  });
});

describe('the sessions a schedule is for', () => {
  test('names a colloquium week by the title', () => {
    expect(sessionsOf(kol, [])).toEqual(
      named({ filename: 'zimski_kol_1_2026_2027.xlsx', name: kolSession }),
    );
    expect(
      sessionsOf(
        'Распоред за втори парцијални испити во летен семестар 2026/2027',
        [],
      ),
    ).toEqual(
      named({
        filename: 'leten_kol_2_2026_2027.xlsx',
        name: '2026/2027 Летен - Втор Колоквиум',
      }),
    );
  });

  test('takes a semester or year the title leaves out from the first exam', () => {
    expect(
      sessionsOf(
        'Распоред за втори парцијални испити во учебната 2022/2023 година',
        [exam(null), exam('2023-06-05'), exam('2023-06-01')],
      ),
    ).toEqual(
      named({
        filename: 'leten_kol_2_2022_2023.xlsx',
        name: '2022/2023 Летен - Втор Колоквиум',
      }),
    );
    expect(
      sessionsOf('Распоред за прв колоквиум', [exam('2027-01-11')]),
    ).toEqual(
      named({ filename: 'zimski_kol_1_2026_2027.xlsx', name: kolSession }),
    );
    expect(
      sessionsOf('Распоред за септемвриска испитна сесија', [
        exam('2027-09-01'),
      ]),
    ).toEqual(
      named({ filename: 'sep_2026_2027.xlsx', name: '2026/2027 Септември' }),
    );
  });

  test('names each exam session the title names', () => {
    expect(sessionsOf(january, [])).toEqual(
      named({ filename: 'jan_2026_2027.xlsx', name: '2026/2027 Јануари' }),
    );
    expect(
      sessionsOf(
        'Распоред за јунска и септемвриска испитна сесија 2022/2023',
        [],
      ),
    ).toEqual(
      named(
        { filename: 'jun_2022_2023.xlsx', name: '2022/2023 Јуни' },
        { filename: 'sep_2022_2023.xlsx', name: '2022/2023 Септември' },
      ),
    );
  });

  test('says why a title names no session', () => {
    expect(sessionsOf(unnamed, [exam('2027-01-20')]).problem).toBe(
      'names neither a colloquium week nor an exam session',
    );
    expect(sessionsOf('Распоред за прв колоквиум', []).problem).toBe(
      'no academic year or semester',
    );
    expect(sessionsOf('Нов распоред за јануарска сесија', []).problem).toBe(
      'no academic year',
    );
  });

  test('compares session names without case or spacing', () => {
    expect(sessionKey(' 2026/2027  Зимски - Прв колоквиум')).toBe(
      sessionKey(kolSession),
    );
  });
});

type Write =
  | {
      content: Uint8Array;
      filename: string;
      kind: 'add';
      name: string;
    }
  | {
      content: Uint8Array;
      filename: string;
      kind: 'replace';
      session: number;
    };

const refuse = (url: string) =>
  Promise.reject(new Error(`${url} answered 404`));

const fakeFeed = (
  pages: Record<string, string>,
  files: Record<string, Uint8Array>,
): ScheduleFeed => ({
  bytes: (url) => {
    const content = files[url];
    return content === undefined ? refuse(url) : Promise.resolve(content);
  },
  pause: () => Promise.resolve(),
  site,
  text: (url) => {
    const html = pages[url];
    return html === undefined ? refuse(url) : Promise.resolve(html);
  },
});

const fakeStore = (
  sessions: StoredSession[],
  stored: Record<string, Uint8Array> = {},
) => {
  const writes: Write[] = [];
  const store: ScheduleStore = {
    add: (name, filename, content) => {
      writes.push({ content, filename, kind: 'add', name });
      return Promise.resolve();
    },
    read: (file) => {
      const content = stored[file];
      return content === undefined ? refuse(file) : Promise.resolve(content);
    },
    replace: (session, filename, content) => {
      writes.push({ content, filename, kind: 'replace', session: session.id });
      return Promise.resolve();
    },
    sessions: () => Promise.resolve(sessions),
  };
  return { store, writes };
};

const pagesWith = (extra: Record<string, string> = {}) => ({
  [board]: '',
  [page]: card(share, kol),
  ...extra,
});

const nothing = { added: [], failed: [], replaced: [] };

describe('the schedule discovery', () => {
  test('adds the session of a new schedule with its file', async () => {
    const { store, writes } = fakeStore([
      { file: 'f1', id: 1, name: '2025/2026 Септември' },
    ]);

    await expect(
      discoverSchedules(fakeFeed(pagesWith(), { [download]: workbook }), store),
    ).resolves.toEqual({ ...nothing, added: [kolSession] });
    expect(writes).toEqual([
      {
        content: workbook,
        filename: 'zimski_kol_1_2026_2027.xlsx',
        kind: 'add',
        name: kolSession,
      },
    ]);
  });

  test('leaves a session whose file has the same exams, replaces one whose exams changed or that has no file', async () => {
    const same = fakeStore(
      [{ file: 'f43', id: 43, name: '2026/2027 Зимски - прв колоквиум' }],
      { f43: workbook },
    );
    const changed = fakeStore([{ file: 'f43', id: 43, name: kolSession }], {
      f43: new Uint8Array([1, 2, 3]),
    });
    const empty = fakeStore([{ file: null, id: 43, name: kolSession }]);
    const feed = fakeFeed(pagesWith(), { [download]: workbook });

    await expect(discoverSchedules(feed, same.store)).resolves.toEqual(nothing);
    await expect(discoverSchedules(feed, changed.store)).resolves.toEqual({
      ...nothing,
      replaced: [kolSession],
    });
    await expect(discoverSchedules(feed, empty.store)).resolves.toEqual({
      ...nothing,
      replaced: [kolSession],
    });
    expect(same.writes).toEqual([]);
    expect(changed.writes).toMatchObject([{ kind: 'replace', session: 43 }]);
    expect(empty.writes).toMatchObject([{ kind: 'replace', session: 43 }]);
  });

  test('reads the schedules the announcements post, the schedule page first', async () => {
    const { store, writes } = fakeStore([]);
    const pages = pagesWith({
      [`${board}a/`]: `<a href="${shareOf('OTHER')}">линк</a>`,
      [`${board}b/`]: `<a href="${share}">линк</a>`,
      [board]: post(`${board}a/`, kol) + post(`${board}b/`, january),
    });
    const feed = fakeFeed(pages, {
      [download]: workbook,
      [downloadOf('OTHER')]: workbook,
    });

    // The colloquium comes from the page and the post's other file for it
    // is left; the January post links the page's file, read once.
    await expect(discoverSchedules(feed, store)).resolves.toEqual({
      ...nothing,
      added: [kolSession],
    });
    expect(writes).toHaveLength(1);
  });

  test('reports what it cannot read and goes on', async () => {
    const { store, writes } = fakeStore([]);
    const pages = {
      [page]: card(shareOf('BROKEN'), january) + card(share, unnamed),
    };
    const feed = fakeFeed(pages, {
      [download]: workbook,
      [downloadOf('BROKEN')]: new TextEncoder().encode('<html>Sign in</html>'),
    });

    await expect(discoverSchedules(feed, store)).resolves.toEqual({
      ...nothing,
      failed: [
        `announcements: ${board} answered 404`,
        `${january}: the linked file is not an exam schedule`,
        `${unnamed}: names neither a colloquium week nor an exam session`,
      ],
    });
    expect(writes).toEqual([]);
  });

  test('stays quiet about a link that stopped working for a session that has its file', async () => {
    const { store } = fakeStore([{ file: 'f43', id: 43, name: kolSession }]);

    await expect(
      discoverSchedules(fakeFeed(pagesWith(), {}), store),
    ).resolves.toEqual(nothing);
  });

  test('reports a failed write and goes on', async () => {
    const { store } = fakeStore([]);
    const failing: ScheduleStore = {
      ...store,
      add: () => Promise.reject(new Error('storage unavailable')),
    };

    await expect(
      discoverSchedules(
        fakeFeed(pagesWith(), { [download]: workbook }),
        failing,
      ),
    ).resolves.toEqual({
      ...nothing,
      failed: [`${kolSession}: storage unavailable`],
    });
  });
});
