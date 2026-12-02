import { describe, expect, test } from 'vitest';

import {
  FacultyImportError,
  readMissingSyllabi,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/import.js';
import { isMissingSyllabus } from '../directus/extensions/directus-extension-data-operations/src/faculty/parse.js';

// The syllabus check of the faculty structure import: which pages are the
// site's empty answer for an unknown code, and how the check reads them.

const site = 'https://finki.ukim.mk';
const subject = (code: string) => `${site}/subject/${code}`;
const syllabusPage = (title: string) =>
  `<html><head><title>${title} &#8211; ФИНКИ</title></head><body></body></html>`;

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

describe('readMissingSyllabi', () => {
  test('reports each unknown code once, naming its entries; a failing page is left unchecked', async () => {
    const failing = subject('F23L1S001');
    const calls: Record<string, number> = {};
    const pages: Record<string, string> = {
      [subject('F18L3S07')]: syllabusPage('F18L3S07'),
      [subject('F18L3S078')]: syllabusPage('Биолошки (F18L3S078)'),
    };
    const text = (url: string): Promise<string> => {
      calls[url] = (calls[url] ?? 0) + 1;
      const page = pages[url];
      return page === undefined
        ? Promise.reject(
            new FacultyImportError(`${url}: HTTP 503`, {
              code: 'FACULTY_SITE_FAILED',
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
      site,
      source: { json: () => Promise.resolve([]), text },
    };

    const result = await readMissingSyllabi(feed, [
      { entries: 'Биолошки (2018)', url: subject('F18L3S07') },
      { entries: 'Биолошки (2023)', url: subject('F18L3S078') },
      { entries: 'Некој (2023)', url: failing },
      { entries: 'Стар (2018)', url: 'https://oldsite.finki.ukim.mk/x' },
    ]);

    expect(result).toEqual({
      checked: 2,
      issues: [
        {
          body: 'Curricula',
          detail: subject('F18L3S07'),
          email: null,
          kind: 'missing_syllabus',
          name: 'Биолошки (2018)',
          profile: null,
        },
      ],
      unchecked: 1,
    });
    // Three tries of the failing page, with pauses between; the page off
    // the site is never read.
    expect(calls[failing]).toBe(3);
    expect(Object.keys(calls)).toHaveLength(3);
    expect(paused.length).toBeGreaterThan(10);
  });

  test('lets an unexpected error through', async () => {
    const feed = {
      pause: () => Promise.resolve(),
      site,
      source: {
        json: () => Promise.resolve([]),
        text: () => Promise.reject(new TypeError('bug')),
      },
    };

    await expect(
      readMissingSyllabi(feed, [{ entries: 'X (2023)', url: subject('F1') }]),
    ).rejects.toThrow('bug');
  });
});
