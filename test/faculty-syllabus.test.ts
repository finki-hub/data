import { describe, expect, test } from 'vitest';

import {
  FacultyImportError,
  readSyllabi,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/import.js';
import {
  isMissingSyllabus,
  parseLiterature,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/parse.js';

// The syllabus check of the faculty structure import: which pages are the
// site's empty answer for an unknown code, and how the check reads them.

const site = 'https://finki.ukim.mk';
const subject = (code: string) => `${site}/subject/${code}`;
const syllabusPage = (title: string) =>
  `<html><head><title>${title} &#8211; ФИНКИ</title></head><body></body></html>`;

// Section 22 of a subject page as the site writes it: the required books,
// then the additional ones, each list empty but for its column header.
const header = 'Ред.бр. Автор Наслов Издавач Година';
const books = (required: string, additional = header) =>
  `<td class="finki-books-cell"><strong>Задолжителна литература</strong><div class="finki-books-list">${required}</div></td>` +
  `<td class="finki-books-cell"><strong>Дополнителна литература</strong><div class="finki-books-list">${additional}</div></td>`;
const book = {
  authors: 'A. Author',
  publisher: 'Press',
  required: true,
  title: 'Bio Computing',
  year: 2_020,
};

describe('parseLiterature', () => {
  test('reads each book once, without the numbers and the invisible marks', () => {
    const mark = '\u{200E}';
    const page = books(
      [
        `1. H. Song, ${mark} R. Srinivasan | Smart cities | Wiley | 2017`,
        '2. C. Stimmel | Building Smart Cities | CRC Press &amp; Co | 2015',
        `3. H. Song, ${mark} R. Srinivasan | Smart cities | Wiley | 2017`,
      ].join('<br>'),
      '1. Lecture notes',
    );

    expect(parseLiterature(page)).toEqual([
      {
        authors: 'H. Song, R. Srinivasan',
        publisher: 'Wiley',
        required: true,
        title: 'Smart cities',
        year: 2_017,
      },
      {
        authors: 'C. Stimmel',
        publisher: 'CRC Press & Co',
        required: true,
        title: 'Building Smart Cities',
        year: 2_015,
      },
      {
        authors: '',
        publisher: null,
        required: false,
        title: 'Lecture notes',
        year: null,
      },
    ]);
  });

  test('is empty for lists holding only their header, and for a page without the section', () => {
    expect(parseLiterature(books(header))).toEqual([]);
    expect(parseLiterature('<main>no literature</main>')).toEqual([]);
  });

  test('reads three columns ending in a year as a book without a publisher', () => {
    const page = books(
      [
        '1. S. Juba | Learning PostgreSQL | 2015',
        '2. R. Kimball | The ETL Toolkit | Wiley',
      ].join('<br>'),
    );

    expect(parseLiterature(page)).toEqual([
      {
        authors: 'S. Juba',
        publisher: null,
        required: true,
        title: 'Learning PostgreSQL',
        year: 2_015,
      },
      {
        authors: 'R. Kimball',
        publisher: 'Wiley',
        required: true,
        title: 'The ETL Toolkit',
        year: null,
      },
    ]);
  });

  test('does not take the next heading list for a heading without one', () => {
    const page =
      '<strong>Задолжителна литература</strong><p>-</p>' +
      '<strong>Дополнителна литература</strong>' +
      '<div class="finki-books-list">1. Lecture notes</div>';

    expect(parseLiterature(page)).toEqual([
      expect.objectContaining({ required: false, title: 'Lecture notes' }),
    ]);
  });
});

describe('isMissingSyllabus', () => {
  test("flags the site's empty answer for an unknown code", () => {
    expect(
      isMissingSyllabus(syllabusPage('F18L3S07'), 'F18L3S07'),
    ).toBeTruthy();
  });

  test('keeps a page that names its course, and does not judge one without a title', () => {
    expect(
      isMissingSyllabus(
        syllabusPage('Биолошки инспирирано пресметување (F18L3S078)'),
        'F18L3S078',
      ),
    ).toBe(false);
    expect(isMissingSyllabus('<main>no title</main>', 'F18L3S07')).toBe(false);
  });
});

describe('readSyllabi', () => {
  test('reports each unknown or gone code once, naming its entries; a failing page is left unchecked', async () => {
    const failing = subject('F23L1S001');
    const gone = subject('F23L1S002');
    const calls: Record<string, number> = {};
    const pages: Record<string, string> = {
      [subject('F18L3S07')]: syllabusPage('F18L3S07'),
      [subject('F18L3S078')]: `${syllabusPage('Биолошки (F18L3S078)')}${books(
        '1. A. Author | Bio Computing | Press | 2020',
      )}`,
    };
    const text = (url: string): Promise<string> => {
      calls[url] = (calls[url] ?? 0) + 1;
      const page = pages[url];
      const status = url === gone ? 404 : 503;
      return page === undefined
        ? Promise.reject(
            new FacultyImportError(`${url}: HTTP ${String(status)}`, {
              code: 'FACULTY_SITE_FAILED',
              status,
            }),
          )
        : Promise.resolve(page);
    };
    const paused: string[] = [];
    const feed = {
      pause: () => {
        paused.push('pause');
        return Promise.resolve();
      },
      repository: site,
      site,
      source: { json: () => Promise.resolve([]), text },
    };

    const result = await readSyllabi(feed, [
      { entries: 'Биолошки (2018)', url: subject('F18L3S07') },
      { entries: 'Биолошки (2023)', url: subject('F18L3S078') },
      { entries: 'Некој (2023)', url: failing },
      { entries: 'Избришан (2023)', url: gone },
      { entries: 'Стар (2018)', url: 'https://oldsite.finki.ukim.mk/x' },
    ]);

    expect(result).toEqual({
      checked: 3,
      issues: [
        {
          body: 'Curricula',
          detail: subject('F18L3S07'),
          email: null,
          kind: 'missing_syllabus',
          name: 'Биолошки (2018)',
          profile: null,
        },
        {
          body: 'Curricula',
          detail: gone,
          email: null,
          kind: 'missing_syllabus',
          name: 'Избришан (2023)',
          profile: null,
        },
      ],
      // Only pages that list books: the others keep what their entries have.
      literature: [{ books: [book], url: subject('F18L3S078') }],
      unchecked: [{ entries: 'Некој (2023)', url: failing }],
    });
    // Three tries of the failing page, with pauses between; one of the gone
    // page; the page off the site is never read.
    expect(calls[failing]).toBe(3);
    expect(calls[gone]).toBe(1);
    expect(Object.keys(calls)).toHaveLength(4);
    expect(paused.length).toBeGreaterThan(10);
  });

  test('lets an unexpected error through', async () => {
    const feed = {
      pause: () => Promise.resolve(),
      repository: site,
      site,
      source: {
        json: () => Promise.resolve([]),
        text: () => Promise.reject(new TypeError('bug')),
      },
    };

    await expect(
      readSyllabi(feed, [{ entries: 'X (2023)', url: subject('F1') }]),
    ).rejects.toThrow('bug');
  });
});
