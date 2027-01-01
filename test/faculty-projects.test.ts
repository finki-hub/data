import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import type { StaffRef } from '../directus/extensions/directus-extension-data-operations/src/faculty/match.js';

import { UnrecognizedPageError } from '../directus/extensions/directus-extension-data-operations/src/faculty/html.js';
import {
  FacultyImportError,
  readProjects,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/import.js';
import {
  buildPlan,
  type Pages,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/plan.js';
import {
  parseProject,
  parseProjectList,
  type Project,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/projects.js';

// The research projects site, read by the faculty structure import. The
// fixture is the main content of a project's page with the long texts cut.
const projectPage =
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
  readFileSync(
    new URL('fixtures/faculty/proekt.html', import.meta.url),
    'utf8',
  );

const listPage = (total: string, ...ids: readonly number[]): string =>
  `<main><span class="result-count"> <span>${total}</span> <span>резултати</span></span>${ids
    .map((id) => `<a class="stretched-link" href="/project/${id}">Проект</a>`)
    .join('')}<a href="/public/projects?pageNum=2">2</a></main>`;

const unreadable = '4 has unreadable members';
const lastMemberEnd = /<\/li>(?=\s*<\/ul>)/u;
const milasEmail = /<small class="text-muted">mila[^<]*<\/small>/u;
const mile = 'Миле Јованов';

const member = (name: string, email: string) => ({
  person: { email, name, profile: null },
  role: 'member',
});

const project = parseProject(projectPage, 4);

describe('a project page', () => {
  test('reads the fields, an empty value as none, and the coordinator once', () => {
    expect(project).toEqual({
      call: 'Проекти финансирани од ФИНКИ за учебната 2026-2027',
      changed: '2026-11-06',
      funder: 'ФИНКИ',
      goals: 'Прва цел & причина.\nВтора цел.',
      id: 4,
      keywords:
        'гејмификација, персонализирано учење, STEM образование, дигитални образовни алатки, наставна практика',
      name: 'DigiLearn: Дигитални иновации за персонализирано и гејмифицирано учење',
      programme: 'Проекти финансирани од ФИНКИ',
      publications: '1. Прв труд\n2. Втор труд',
      results: null,
      status: 'Активен',
      team: [
        {
          ...member('Емил Станков', 'emil.stankov@finki.ukim.mk'),
          role: 'coordinator',
        },
        member(mile, 'mile.jovanov@finki.ukim.mk'),
        member('Мила Додевска', 'mila.dodevska@finki.ukim.mk'),
      ],
    });
  });

  test('takes no list below the team for members', () => {
    const longer = projectPage.replace(
      '</main>',
      '<ul><li><p>Извештај</p><small>1</small></li></ul></main>',
    );

    expect(parseProject(longer, 4).team).toEqual(project.team);
  });

  test('is not misled by a text that names the headings of the page', () => {
    const misleading = projectPage.replace(
      'Втора цел.',
      'Втора цел. Тим на проектот Членови на тимот: Последна измена:',
    );
    const { changed, team } = parseProject(misleading, 4);

    expect({ changed, team }).toEqual({
      changed: project.changed,
      team: project.team,
    });
  });

  test('takes the first of a label repeated further down', () => {
    const repeated = projectPage.replace(
      '<!-- Status Card -->',
      '<dl><dt>Поврзани публикации</dt><dd>Друго</dd></dl>',
    );

    expect(parseProject(repeated, 4).publications).toBe(project.publications);
  });

  test.each([
    ['4 has no name or status', projectPage.replaceAll('h1>', 'h2>')],
    ['4 has no Цели', projectPage.replace('>Цели<', '>Опис<')],
    ['4 has no team', projectPage.replace('Членови на тимот:', 'Луѓе:')],
    [
      unreadable,
      projectPage.slice(0, projectPage.indexOf('</li>') + '</li>'.length),
    ],
    [
      unreadable,
      projectPage.replace(
        milasEmail,
        '<span>mila.dodevska@finki.ukim.mk</span>',
      ),
    ],
    [unreadable, projectPage.replace('Мила Додевска', 'М'.repeat(256))],
    ...['', 'Контакт', 'mila@finki.ukim.mk (студент)'].map((print) => [
      unreadable,
      projectPage.replace(milasEmail, () => `<small>${print}</small>`),
    ]),
    [unreadable, projectPage.replace(lastMemberEnd, '')],
    [
      '4 has a label without a value',
      projectPage.replace('<dt', '<dt>Ново</dt><dt'),
    ],
  ])('refuses a page that changed shape: %s', (message, html) => {
    expect(() => parseProject(html, 4)).toThrow(
      new UnrecognizedPageError(`projects: ${message}`),
    );
  });
});

describe('the list of projects', () => {
  test('reads the count and each linked project once', () => {
    expect(parseProjectList(listPage('46', 118, 4, 4))).toEqual({
      ids: [118, 4],
      total: 46,
    });
  });

  test('refuses a list without a count', () => {
    expect(() => parseProjectList(listPage('', 4))).toThrow(
      new UnrecognizedPageError('projects: no count of the projects'),
    );
  });
});

// Reads a site with one project on the first page of the list, of two; the
// first `failures` requests fail.
const read = (second: string, failures = 0) => {
  let left = failures;
  const source = {
    json: () => Promise.reject(new Error('not asked')),
    text: (url: string) => {
      if (left > 0) {
        left -= 1;
        return Promise.reject(
          new FacultyImportError('HTTP 503', {
            code: 'FACULTY_SITE_FAILED',
            status: 503,
          }),
        );
      }
      if (url.includes('/project/')) {
        return Promise.resolve(projectPage);
      }
      return Promise.resolve(url.endsWith('=1') ? listPage('2', 4) : second);
    },
  };
  return readProjects(
    { pause: () => Promise.resolve(), repository: '', site: '', source },
    source,
  );
};

describe('reading the site', () => {
  test('reads every page of the list', async () => {
    await expect(read(listPage('2', 5))).resolves.toMatchObject([
      { id: 4 },
      { id: 5 },
    ]);
  });

  test('asks again for a page that fails, and gives up after three tries', async () => {
    await expect(read(listPage('2', 5), 2)).resolves.toHaveLength(2);
    await expect(read(listPage('2', 5), 3)).resolves.toEqual({
      failed:
        'https://proekti.finki.ukim.mk/public/projects?pageNum=1: could not be read',
    });
  });

  test('refuses a count that changes between pages', async () => {
    await expect(read(listPage('3', 5, 6))).resolves.toEqual({
      failed: 'projects: 3 of 3 listed',
    });
  });

  test('refuses a list shorter than its count', async () => {
    await expect(read(listPage('2', 4))).resolves.toEqual({
      failed: 'projects: 1 of 2 listed',
    });
  });
});

const staff: readonly StaffRef[] = [
  {
    email: 'emil.stankov@finki.ukim.mk',
    id: 7,
    name: 'Емил Станков',
    profile: null,
  },
  { email: null, id: 8, name: mile, profile: null },
];

const planOf = (projects: Pages['projects']) =>
  buildPlan(
    {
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
      allocations: { read: [], unreadable: [] },
      projects,
      repository: [],
    },
    staff,
    [],
  );

const withTeam = (...people: ReadonlyArray<readonly [string, string]>) =>
  ({
    ...project,
    team: people.map(([name, email]) => ({
      person: { email, name, profile: null },
      role: 'member',
    })),
  }) satisfies Project;

const unmatched = (projects: Pages['projects']) =>
  planOf(projects)
    .issues.filter(({ kind }) => kind === 'unmatched_person')
    .map(({ body, name }) => ({ body, name }));

describe('the plan of the projects', () => {
  test('matches the team by email, then name, and lists a faculty member who matches no one', () => {
    const plan = planOf([project]);

    expect(plan.projects?.members).toEqual([
      { name: 'Емил Станков', project: 4, role: 'coordinator', staff: 7 },
      { name: mile, project: 4, role: 'member', staff: 8 },
      { name: 'Мила Додевска', project: 4, role: 'member', staff: null },
    ]);
    expect(plan.projects?.rows).toMatchObject([
      { id: 4, page: 'https://proekti.finki.ukim.mk/project/4' },
    ]);
    expect(unmatched([project])).toEqual([
      { body: 'Research projects', name: 'Мила Додевска' },
    ]);
  });

  test('keeps an outside collaborator by name without an issue', () => {
    const outside = withTeam(['Jane Doe', 'jane@example.org']);

    expect(planOf([outside]).projects?.members).toEqual([
      { name: 'Jane Doe', project: 4, role: 'member', staff: null },
    ]);
    expect(unmatched([outside])).toEqual([]);
  });

  test('leaves out a student', () => {
    const student = withTeam(['Student', 'a.b@students.finki.ukim.mk']);

    expect(planOf([student]).projects?.members).toEqual([]);
    expect(unmatched([student])).toEqual([]);
  });

  test('puts a person listed under two addresses on a project once', () => {
    const twice = withTeam(
      [mile, 'mile.jovanov@finki.ukim.mk'],
      [mile, 'mile@example.org'],
    );

    expect(planOf([twice]).projects?.members).toHaveLength(1);
  });

  test('keeps the last projects and lists the site when it could not be read', () => {
    const plan = planOf({ failed: 'projects: 3 of 46 listed' });

    expect(plan.projects).toBeNull();
    expect(
      plan.issues.filter(({ kind }) => kind === 'projects_page'),
    ).toMatchObject([
      { body: 'Research projects', detail: 'projects: 3 of 46 listed' },
    ]);
  });
});
