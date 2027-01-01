import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import {
  allocationSemester,
  parseAllocation,
  parseAllocationList,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/allocations.js';
import { UnrecognizedPageError } from '../directus/extensions/directus-extension-data-operations/src/faculty/html.js';
import { readAllocations } from '../directus/extensions/directus-extension-data-operations/src/faculty/import.js';
import {
  buildPlan,
  type Pages,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/plan.js';
import { allocationListUrl } from '../directus/extensions/directus-extension-data-operations/src/faculty/vocabulary.js';

// The teaching allocation site, read by the faculty structure import. The
// fixture is the main content of a semester's page with three subjects
// kept and the last teacher's account unknown to the site.
const page =
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
  readFileSync(
    new URL('fixtures/faculty/raspredelba.html', import.meta.url),
    'utf8',
  );
const wholeTable = /<table.*?<\/table>/su;
const firstHeading = /<h2[^>]*>Автономна[^<]*/u;
const robotics = 'Автономна роботика';
const semester = '2026-27-W';

const listPage = (...links: ReadonlyArray<readonly [string, string]>): string =>
  `<main>${links
    .map(([id, name]) => `<a href="/allocation/${id}">${name}</a>`)
    .join('')}<a href="/?pageNum=1">1</a></main>`;

const person = (name: string, account: string) => ({
  email: `${account}@finki.ukim.mk`,
  name,
  profile: null,
});

const subjects = parseAllocation(page, semester);

describe('a semester of the allocation', () => {
  test('reads each subject with its teachers and their accounts', () => {
    expect(subjects).toEqual([
      {
        code: 'AR',
        firstTime: 18,
        subject: robotics,
        teachers: [
          {
            english: false,
            exercises: 0,
            labs: 0,
            lectures: 1,
            mentoring: false,
            person: person('Петре Ламески', 'petre.lameski'),
          },
          {
            english: false,
            exercises: 1,
            labs: 1,
            lectures: 0,
            mentoring: false,
            person: person('Индустрија 2', 'industry.2'),
          },
        ],
      },
      expect.objectContaining({
        code: 'ABP',
        teachers: [
          {
            english: false,
            exercises: 0,
            labs: 0,
            lectures: 0,
            mentoring: true,
            person: person('Вангел Ајановски', 'vangel.ajanovski'),
          },
        ],
      }),
      expect.objectContaining({
        code: 'VPG',
        teachers: [
          expect.objectContaining({
            person: person('invalid account', 'aleksandar.stojmenski'),
          }),
        ],
      }),
    ]);
  });

  test('keeps an unknown number of first-time students empty', () => {
    const unknown = page.replace('18 прв пат', 'null прв пат');

    expect(parseAllocation(unknown, semester)[0]?.firstTime).toBeNull();
  });

  test('skips hours without a subject', () => {
    const without = page.replace(firstHeading, '<h2>Без предмет');

    expect(parseAllocation(without, semester)).toHaveLength(2);
  });

  test('gives no account to a name two accounts share', () => {
    const shared = page.replace(
      '<option value="petre.lameski">',
      '<option value="petre.2">Петре Ламески (petre.2)</option><option value="petre.lameski">',
    );

    expect(
      parseAllocation(shared, semester)[0]?.teachers[0]?.person.email,
    ).toBeNull();
  });

  test.each([
    ['the page of another semester', page, '2025-26-W'],
    ['other columns', page.replace('>Предавања<', '>Лабораториски<'), semester],
    ['an unreadable number', page.replace('>1.0<', '>x<'), semester],
    ['an unknown heading', page.replace(' [AR] ', ' '), semester],
    [
      'a subject listed twice',
      page.replace('Вовед во паметни градови', () => robotics),
      semester,
    ],
    ['a page cut short', page.replace('</main>', ''), semester],
    ['a table without its body', page.replaceAll(/<\/?tbody>/gu, ''), semester],
    [
      'a row left open',
      page.replace('</tr>\n                    </tbody>', '</tbody>'),
      semester,
    ],
    ['a subject without its table', page.replace(wholeTable, ''), semester],
    [
      'a number too large for its column',
      page.replace('- 18 прв', '- 2147483648 прв'),
      semester,
    ],
    [
      'a table without a subject',
      page.replace('<h2', '<h3').replace('</h2>', '</h3>'),
      semester,
    ],
    [
      'a table in two bodies',
      page.replace('</tr>', '</tr></tbody><tbody>'),
      semester,
    ],
    [
      'a name too long for its column',
      page.replaceAll('Петре Ламески', 'П'.repeat(256)),
      semester,
    ],
    [
      'an account too long for its column',
      page.replaceAll('petre.lameski', 'p'.repeat(250)),
      semester,
    ],
    ['no teacher filter', page.replace('id="professor"', ''), semester],
    ['no subjects', `${page.slice(0, page.indexOf('<h2'))}</main>`, semester],
    [
      'a row outside the body',
      page.replace('</tbody>', '</tbody><tr><td>П</td></tr>'),
      semester,
    ],
  ])('refuses %s', (_case, html, name) => {
    expect(() => parseAllocation(html, name)).toThrow(UnrecognizedPageError);
  });
});

describe('the list of semesters', () => {
  test('reads the links, and refuses a page without any or cut short', () => {
    expect(parseAllocationList(listPage(['a1', semester]))).toEqual([
      { id: 'a1', semester },
    ]);
    expect(() => parseAllocationList(listPage())).toThrow(
      UnrecognizedPageError,
    );
    expect(() =>
      parseAllocationList(listPage(['a1', semester]).replace('</main>', '')),
    ).toThrow(UnrecognizedPageError);
  });

  test('refuses a semester with an address it does not know', () => {
    const moved = listPage(['a1', semester], ['b2', '2025-26-S']).replace(
      '/allocation/b2',
      '/allocation/b2/',
    );

    expect(() => parseAllocationList(moved)).toThrow(
      'allocations: 2025-26-S has an unknown address',
    );
  });

  test('knows the semester of a name', () => {
    expect(allocationSemester(semester)).toEqual({
      academicYear: '2026/2027',
      term: 'winter',
    });
    expect(allocationSemester('2099-00-S')).toEqual({
      academicYear: '2099/2100',
      term: 'summer',
    });
    expect(allocationSemester('1025-26-W')).toBeNull();
    expect(() => allocationSemester('Зимски')).toThrow(UnrecognizedPageError);
  });
});

const read = async (list: string, second = page) => {
  const source = {
    json: () => Promise.resolve([]),
    text: (url: string) => {
      if (url === allocationListUrl) {
        return Promise.resolve(list);
      }
      return Promise.resolve(url.endsWith('b2') ? second : page);
    },
  };
  return readAllocations(
    { pause: () => Promise.resolve(), repository: '', site: '', source },
    source,
  );
};

const summer = '2025-26-S';

describe('reading the site', () => {
  test('reads each listed semester and skips a mistyped one', async () => {
    await expect(
      read(listPage(['a1', semester], ['b2', '1025-26-W'])),
    ).resolves.toMatchObject({
      read: [
        {
          academicYear: '2026/2027',
          page: 'https://raspredelba.finki.ukim.mk/allocation/a1',
          semester,
          term: 'winter',
        },
      ],
      unreadable: [],
    });
  });

  test('reads the others when a semester cannot be read', async () => {
    const { read: found, unreadable } = await read(
      listPage(['b2', summer], ['a1', semester]),
      '<main></main>',
    );

    expect(found.map((allocation) => allocation.semester)).toEqual([semester]);
    expect(unreadable).toEqual([`allocations: ${summer} is another page`]);
  });

  test('names a semester whose page is cut short', async () => {
    await expect(
      read(listPage(['b2', summer]), '<main>'),
    ).resolves.toMatchObject({
      unreadable: [`allocations: ${summer} is cut short`],
    });
  });

  test('takes neither of a semester listed twice', async () => {
    await expect(
      read(listPage(['a1', semester], ['b2', semester])),
    ).resolves.toEqual({
      read: [],
      unreadable: [`allocations: ${semester} is listed twice`],
    });
  });

  test('says why the list could not be read', async () => {
    await expect(read(listPage())).resolves.toEqual({
      read: [],
      unreadable: ['allocations: no semesters'],
    });
  });
});

const planOf = (allocations: Pages['allocations']) =>
  buildPlan(
    {
      allocations,
      bios: new Map(),
      calendar: { feeds: [] },
      centers: [],
      consultations: new Map(),
      council: [],
      dean: { heads: [], members: [], officers: [] },
      defences: { defences: [], unreadable: [] },
      institutes: [],
      kadar: [],
      partners: [],
      photos: new Map(),
      projects: [],
      repository: [],
    },
    [
      {
        email: 'aleksandar.stojmenski@finki.ukim.mk',
        id: 3,
        name: 'Александар Стојменски',
        profile: null,
      },
      { email: null, id: 7, name: 'Петре Ламески', profile: null },
    ],
    [],
  );

const ofAllocation = (issues: ReturnType<typeof planOf>['issues']) =>
  issues.filter(({ body }) => body === 'Teaching allocation');

describe('the plan of the allocation', () => {
  test('matches the teachers and lists only a person who matches no one', () => {
    const { allocations, issues } = planOf({
      read: [
        {
          academicYear: '2026/2027',
          page: 'p',
          semester,
          subjects,
          term: 'winter',
        },
      ],
      unreadable: [],
    });

    expect(allocations.rows[0]).toEqual({
      academic_year: '2026/2027',
      code: 'AR',
      first_time: 18,
      page: 'p',
      semester,
      subject: robotics,
      term: 'winter',
    });
    expect(allocations.semesters).toEqual([{ semester }]);
    expect(
      allocations.staff.map(({ name, staff, subject }) => [
        subject,
        name,
        staff,
      ]),
    ).toEqual([
      [robotics, 'Петре Ламески', 7],
      [robotics, 'Индустрија 2', null],
      ['Администрација на бази податоци', 'Вангел Ајановски', null],
      ['Вовед во паметни градови', 'Александар Стојменски', 3],
    ]);
    expect(ofAllocation(issues).map(({ body, name }) => [body, name])).toEqual([
      ['Teaching allocation', 'Вангел Ајановски'],
    ]);
  });

  test('keeps the last allocation and lists the site when it could not be read', () => {
    const { allocations, issues } = planOf({ read: [], unreadable: ['no'] });

    expect(allocations).toEqual({ rows: [], semesters: [], staff: [] });
    expect(ofAllocation(issues)).toMatchObject([
      { detail: 'no', kind: 'allocations_page' },
    ]);
  });
});
