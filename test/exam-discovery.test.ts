import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import type { ExamRow } from '../directus/extensions/directus-extension-data-operations/src/exams/parse.js';

import {
  discoverSchedules,
  sameExams,
  type ScheduleFeed,
  type ScheduleStore,
  type StoredSession,
} from '../directus/extensions/directus-extension-data-operations/src/exams/discover.js';
import {
  bannerSchedules,
  downloadUrl,
  isScheduleTitle,
  postLinks,
  scheduleCards,
  schedulePosts,
  sessionKey,
  sessionsOf,
} from '../directus/extensions/directus-extension-data-operations/src/exams/discovery.js';
import {
  directusScheduleStore,
  httpScheduleFeed,
} from '../directus/extensions/directus-extension-data-operations/src/exams/schedule-store.js';

// The schedule of the first winter colloquiums of 2026/2027, as FINKI
// published it.
// eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
const fixture = readFileSync(
  new URL('fixtures/exams/zimski-kol-1-2026-2027.xlsx', import.meta.url),
);
const workbook = new Uint8Array(fixture);

const site = 'https://finki.ukim.mk';
const board = `${site}/announcements/`;
const home = `${site}/`;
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
const januarySession = '2026/2027 Јануари';
const januaryFile = 'jan_2026_2027.xlsx';
const unnamed = 'Распоред за испити';

const card = (href: string, heading: string): string =>
  `<a
    class="link-card link-card--url"
    href="${href}"
  ><div class="link-card__text"><span class="link-card__heading">${heading}</span>
  <span class="link-card__subtitle">Додипломски Студии 2026/2027</span></div></a>`;

const post = (href: string, heading: string): string =>
  `<a class="ann-card" href="${href}"><span class="ann-card__accent"></span><h3 class="ann-card__title">${heading}</h3><p class="ann-card__excerpt">Почитувани студенти</p></a>`;

// The home page's banner, as FINKI writes it.
const banner = (href: string, text: string): string =>
  `<div class="hero__content hero__content--below">
  <div class="hero__inner"><p class="hero-subtitle">${text}</p><a href="${href}" class="btn-hero">Погледни повеќе</a></div>
  <div class="hero-stats"></div></div>`;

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
    const html = `<nav><a href="${shareOf('MENU')}">мени</a></nav><article><h1 class="page-content__title">${kolPost}</h1><div class="page-content__body"><p>Во прилог е распоредот (<a class="x_OWAAutoLink" title="Original URL" href="${share}" data-auth="NotApplicable">линк</a>).</p><a href="${board}">Огласна Табла</a></div></article><aside><a href="${shareOf('SIDE')}">x</a></aside>`;

    expect(schedulePosts(posts)).toEqual([
      { href: `${board}raspored/`, title: kolPost },
    ]);
    // Only the post's body: not the menus or the sidebar.
    expect(postLinks(html)).toEqual([share, board]);
    expect(() => postLinks('<p>no post</p>')).toThrow();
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
      named({ filename: januaryFile, name: januarySession }),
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

  test('takes two schedules as the same whatever the order of the exams or of their rooms', () => {
    const at = (rooms: string, date: string): ExamRow => ({
      ...exam(date),
      rooms,
    });

    expect(
      sameExams(
        [at('117, лаб. 138', '2026-11-14'), at('Б1', '2026-11-15')],
        [at('Б1', '2026-11-15'), at('лаб. 138,117', '2026-11-14')],
      ),
    ).toBeTruthy();
    expect(
      sameExams([at('117, лаб. 138', '2026-11-14')], [at('117', '2026-11-14')]),
    ).toBe(false);
    expect(sameExams([exam(null)], [exam(null)])).toBeTruthy();
    expect(sameExams([exam(null)], null)).toBe(false);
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
    // A home page whose banner links no schedule, unless the test has one.
    const html = pages[url] ?? (url === home ? '<main></main>' : undefined);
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
  [board]: post(`${board}upis/`, 'Упис на нови студенти'),
  [page]: card(share, kol),
  ...extra,
});

const nothing = { added: [], failed: [], replaced: [] };

const anchor = (href: string): string => `<a href="${href}">линк</a>`;

// A post of the board linking the addresses.
const postPage = (...links: string[]): string =>
  `<article><div class="page-content__body">${links.map(anchor).join('')}</div></article>`;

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
      [`${board}a/`]: postPage(shareOf('OTHER')),
      [`${board}b/`]: postPage(share),
      [board]: post(`${board}a/`, kol) + post(`${board}b/`, january),
    });
    // The same schedule as another file: which one is stored tells them
    // apart.
    const other = new Uint8Array(workbook);
    const feed = fakeFeed(pages, {
      [download]: workbook,
      [downloadOf('OTHER')]: other,
    });

    // The colloquium comes from the page and the post's other file for it
    // is left; the January post links the page's file, which names its
    // session too.
    await expect(discoverSchedules(feed, store)).resolves.toEqual({
      ...nothing,
      added: [kolSession, januarySession],
    });
    expect(writes).toHaveLength(2);
    expect(writes[0]?.content).toBe(workbook);
  });

  test("takes a schedule only the home page's banner links, after the schedule page's", async () => {
    const { store, writes } = fakeStore([]);
    const second =
      'Распоред за вторите парцијални испити во зимскиот семестар 2026/2027';
    const pages = pagesWith({ [home]: banner(shareOf('SECOND'), second) });
    const feed = fakeFeed(pages, {
      [download]: workbook,
      [downloadOf('SECOND')]: workbook,
    });

    await expect(discoverSchedules(feed, store)).resolves.toEqual({
      ...nothing,
      added: [kolSession, '2026/2027 Зимски - Втор Колоквиум'],
    });
    expect(writes[1]).toMatchObject({
      filename: 'zimski_kol_2_2026_2027.xlsx',
      kind: 'add',
    });
  });

  test('reads no schedule in a banner about something else, or without a button', () => {
    expect(bannerSchedules(banner(share, kol))).toEqual([
      { href: share, title: kol },
    ]);
    expect(bannerSchedules(banner(share, 'Упис на нови студенти'))).toEqual([]);
    expect(
      bannerSchedules(
        `<div class="hero__inner"><p class="hero-subtitle">${kol}</p></div>`,
      ),
    ).toEqual([]);
    expect(bannerSchedules('<main></main>')).toEqual([]);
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
        `${unnamed}: names neither a colloquium week nor an exam session`,
        `${january}: the linked file is not an exam schedule`,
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

  test('replaces a stored file it cannot read', async () => {
    const { store, writes } = fakeStore([
      { file: 'gone', id: 43, name: kolSession },
    ]);

    await expect(
      discoverSchedules(fakeFeed(pagesWith(), { [download]: workbook }), store),
    ).resolves.toEqual({ ...nothing, replaced: [kolSession] });
    expect(writes).toMatchObject([{ kind: 'replace', session: 43 }]);
  });

  test('follows the relative links of the board to its posts, no link elsewhere, and stays quiet about a dead post of a kept session', async () => {
    const { store, writes } = fakeStore([
      { file: 'f43', id: 43, name: kolSession },
    ]);
    const pages = pagesWith({
      [`${board}b/`]: postPage(shareOf('JAN')),
      [board]:
        post('/announcements/b/', january) +
        post('https://example.com/announcements/c/', january) +
        post(`${board}gone/`, kol),
    });
    const feed = fakeFeed(pages, { [downloadOf('JAN')]: workbook });

    await expect(discoverSchedules(feed, store)).resolves.toEqual({
      ...nothing,
      added: [januarySession],
    });
    expect(writes).toMatchObject([{ kind: 'add', name: januarySession }]);
  });

  test('reports a schedule post without a schedule link, not one with a PDF', async () => {
    const { store } = fakeStore([]);
    const pages = pagesWith({
      [`${board}a/`]: postPage(board),
      [`${board}b/`]: postPage(`${sharepoint}/:b:/g/personal/someone/PDF?e=1`),
      [board]: post(`${board}a/`, january) + post(`${board}b/`, january),
    });

    await expect(
      discoverSchedules(fakeFeed(pages, { [download]: workbook }), store),
    ).resolves.toEqual({
      ...nothing,
      added: [kolSession],
      failed: [`${january}: no link to an Excel or PDF schedule`],
    });
  });

  test('stays quiet about a dead link of a session this run gave a file', async () => {
    const { store } = fakeStore([]);
    const pages = pagesWith({
      [`${board}a/`]: postPage(shareOf('GONE')),
      [board]: post(`${board}a/`, kol),
    });

    await expect(
      discoverSchedules(fakeFeed(pages, { [download]: workbook }), store),
    ).resolves.toEqual({ ...nothing, added: [kolSession] });
  });

  test('judges a problem after every schedule is kept: a post for a session the page fills this run, or a title it resolved, stays quiet', async () => {
    const { store } = fakeStore([]);
    const undated = 'Распоред за прв колоквиум';
    const pages = {
      [`${board}a/`]: postPage(board),
      [`${board}b/`]: postPage(shareOf('GONE')),
      [board]: post(`${board}a/`, kol) + post(`${board}b/`, undated),
      [page]: card(share, kol) + card(shareOf('UNDATED'), undated),
    };
    const feed = fakeFeed(pages, {
      [download]: workbook,
      [downloadOf('UNDATED')]: workbook,
    });

    await expect(discoverSchedules(feed, store)).resolves.toEqual({
      ...nothing,
      added: [kolSession],
    });
  });

  test('reports a schedule page or board it does not recognise, and a card linking what it cannot read', async () => {
    const { store } = fakeStore([]);
    const pages = {
      [board]: '<main>Сајтот е во одржување</main>',
      [page]:
        card('https://finki.edupage.org/exams/', january) +
        card(
          `${site}/files/jan.pdf`,
          'Распоред за јунска испитна сесија 2026/2027',
        ),
    };

    await expect(
      discoverSchedules(fakeFeed(pages, {}), store),
    ).resolves.toEqual({
      ...nothing,
      failed: [
        'announcements: no ann-card on the page',
        `${january}: no link to an Excel or PDF schedule`,
      ],
    });
  });

  test('reads a relative link of a post against the post', async () => {
    const { store } = fakeStore([]);
    const pages = pagesWith({
      [`${board}2027/jan/`]: postPage('files/jan.xlsx'),
      [board]: post('2027/jan/', january),
    });
    const feed = fakeFeed(pages, {
      [download]: workbook,
      [`${board}2027/jan/files/jan.xlsx`]: workbook,
    });

    await expect(discoverSchedules(feed, store)).resolves.toEqual({
      ...nothing,
      added: [kolSession, januarySession],
    });
  });

  test('reports a failed write and goes on', async () => {
    const { store, writes } = fakeStore([]);
    const failing: ScheduleStore = {
      ...store,
      add: (name, filename, content) =>
        name === kolSession
          ? Promise.reject(new Error('storage unavailable'))
          : store.add(name, filename, content),
    };
    const pages = {
      [board]: post(`${board}upis/`, 'Упис на нови студенти'),
      [page]: card(share, kol) + card(shareOf('JAN'), january),
    };
    const feed = fakeFeed(pages, {
      [download]: workbook,
      [downloadOf('JAN')]: workbook,
    });

    await expect(discoverSchedules(feed, failing)).resolves.toEqual({
      ...nothing,
      added: [januarySession],
      failed: [`${kolSession}: storage unavailable`],
    });
    expect(writes).toMatchObject([{ kind: 'add', name: januarySession }]);
  });

  test('takes no older schedule for a session whose first schedule failed', async () => {
    const { store, writes } = fakeStore([
      { file: 'f43', id: 43, name: kolSession },
    ]);
    const pages = pagesWith({
      [`${board}old/`]: postPage(shareOf('OLD')),
      [board]: post(`${board}old/`, kol),
    });
    const feed = fakeFeed(pages, { [downloadOf('OLD')]: workbook });

    await expect(discoverSchedules(feed, store)).resolves.toEqual(nothing);
    expect(writes).toEqual([]);
  });
});

// A response of a status, with a body unless it redirects.
const answer = (
  status: number,
  headers: Record<string, string> = {},
  body = '',
): Response =>
  new Response(status >= 300 && status < 400 ? null : body, {
    headers,
    status,
  });

const big = (): Promise<Response> =>
  Promise.resolve(
    answer(200, { 'content-length': String(21 * 1_024 * 1_024) }),
  );

const missing = (): Promise<Response> => Promise.resolve(answer(404));

describe('the schedule feed', () => {
  test('follows a redirect within SharePoint and the site, and refuses one elsewhere', async () => {
    const asked: string[] = [];
    // The feed asks for each address as a string.
    const fetcher = (address: string): Promise<Response> => {
      asked.push(address);
      if (address === download) {
        return Promise.resolve(
          answer(302, { location: '/personal/x/file.xlsx' }),
        );
      }
      if (address === `${sharepoint}/personal/x/file.xlsx`) {
        return Promise.resolve(answer(200, {}, 'xlsx'));
      }
      return Promise.resolve(
        answer(302, { location: 'http://127.0.0.1:8055/' }),
      );
    };
    const feed = httpScheduleFeed(site, fetcher);

    await expect(feed.bytes(download)).resolves.toEqual(
      new TextEncoder().encode('xlsx'),
    );
    await expect(feed.text(`${site}/elsewhere/`)).rejects.toThrow(
      "http://127.0.0.1:8055/: not the faculty's site or SharePoint",
    );
    await expect(feed.text('https://example.com/')).rejects.toThrow(
      "not the faculty's site or SharePoint",
    );
    expect(asked).toEqual([
      download,
      `${sharepoint}/personal/x/file.xlsx`,
      `${site}/elsewhere/`,
    ]);
  });

  test('refuses a body that grows past 20 MB without saying its length', async () => {
    const chunk = new Uint8Array(1_024 * 1_024);
    const stream = (): Promise<Response> =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            pull: (controller) => {
              controller.enqueue(chunk);
            },
          }),
        ),
      );

    await expect(
      httpScheduleFeed(site, stream).bytes(download),
    ).rejects.toThrow('larger than 20 MB');
  });

  test('refuses a file larger than 20 MB and an answer that is not OK', async () => {
    await expect(httpScheduleFeed(site, big).bytes(download)).rejects.toThrow(
      'larger than 20 MB',
    );
    await expect(
      httpScheduleFeed(site, missing).bytes(download),
    ).rejects.toThrow(`${download} answered 404`);
  });
});

// A write that emits no events, as every write of the store must.
const quiet = (options: { emitEvents?: boolean }): string =>
  options.emitEvents === false ? ' quietly' : ' WITH EVENTS';

/* eslint-disable class-methods-use-this -- fakes of Directus's services, recording their calls */
// A Directus of one folder and the sessions, recording what is written.
const fakeDirectus = (
  setup: { createFails?: boolean; folders?: number } = {},
) => {
  const calls: string[] = [];
  const table = (name: string): unknown[] => {
    if (name === 'directus_folders') {
      return Array.from({ length: setup.folders ?? 1 }, (_, index) => ({
        id: `folder-${String(index)}`,
      }));
    }
    return [{ file: 'old', id: 43, name: kolSession }];
  };
  const query = (name: string) => {
    const rows = Promise.resolve(table(name));
    return { orderBy: () => rows, where: () => rows };
  };
  const database = { select: () => ({ from: query }) };
  class FilesService {
    public deleteOne(key: string, written: { emitEvents?: boolean }) {
      calls.push(`delete ${key}${quiet(written)}`);
      return Promise.resolve(key);
    }

    // eslint-disable-next-line @typescript-eslint/max-params -- FilesService.uploadOne's own parameters
    public uploadOne(
      _stream: unknown,
      data: Record<string, unknown>,
      _key: unknown,
      written: { emitEvents?: boolean },
    ) {
      calls.push(
        `upload ${String(data['filename_download'])} to ${String(data['folder'])} on ${String(data['storage'])}${quiet(written)}`,
      );
      return Promise.resolve('new');
    }
  }
  class FoldersService {
    public createOne(
      data: Record<string, unknown>,
      written: { emitEvents?: boolean },
    ) {
      calls.push(`folder ${String(data['name'])}${quiet(written)}`);
      return Promise.resolve('made');
    }
  }
  class ItemsService {
    public createOne(
      data: Record<string, unknown>,
      written: { emitEvents?: boolean },
    ) {
      calls.push(`create ${JSON.stringify(data)}${quiet(written)}`);
      return setup.createFails === true
        ? Promise.reject(new Error('name taken'))
        : Promise.resolve(1);
    }

    public updateOne(
      key: number,
      data: Record<string, unknown>,
      written: { emitEvents?: boolean },
    ) {
      calls.push(
        `update ${String(key)} ${JSON.stringify(data)}${quiet(written)}`,
      );
      return Promise.resolve(key);
    }
  }
  const context = {
    database,
    env: { STORAGE_LOCATIONS: 'r2,local' },
    getSchema: () => Promise.resolve({}),
    services: { FilesService, FoldersService, ItemsService },
  } as unknown as Parameters<typeof directusScheduleStore>[0];
  return { calls, store: directusScheduleStore(context) };
};

/* eslint-enable class-methods-use-this -- the fakes end here */

describe('the schedule store', () => {
  test('adds a session with its file in the schedule folder, on the first storage', async () => {
    const { calls, store } = fakeDirectus();

    await store.add(januarySession, januaryFile, workbook);

    expect(calls).toEqual([
      `upload ${januaryFile} to folder-0 on r2 quietly`,
      'create {"file":"new","name":"2026/2027 Јануари"} quietly',
    ]);
  });

  test('links a replaced schedule as a new file and keeps the old one', async () => {
    const { calls, store } = fakeDirectus();
    const [session] = await store.sessions();

    await store.replace(
      session ?? { file: 'old', id: 43, name: kolSession },
      'zimski_kol_1_2026_2027.xlsx',
      workbook,
    );

    expect(session).toEqual({ file: 'old', id: 43, name: kolSession });
    expect(calls).toEqual([
      'upload zimski_kol_1_2026_2027.xlsx to folder-0 on r2 quietly',
      'update 43 {"file":"new"} quietly',
    ]);
  });

  test('deletes the file it uploaded when the session cannot be written', async () => {
    const failing = fakeDirectus({ createFails: true });

    await expect(
      failing.store.add(januarySession, januaryFile, workbook),
    ).rejects.toThrow('name taken');
    expect(failing.calls.at(-1)).toBe('delete new quietly');
  });

  test('makes the schedule folder a fresh instance lacks, and refuses two', async () => {
    const folderless = fakeDirectus({ folders: 0 });
    const doubled = fakeDirectus({ folders: 2 });

    await folderless.store.add(januarySession, januaryFile, workbook);

    await expect(
      doubled.store.add(januarySession, januaryFile, workbook),
    ).rejects.toThrow('more than one "Exam sessions" folder');
    expect(folderless.calls.slice(0, 2)).toEqual([
      'folder Exam sessions quietly',
      `upload ${januaryFile} to made on r2 quietly`,
    ]);
    expect(doubled.calls).toEqual([]);
  });
});
