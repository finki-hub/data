import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import { UnrecognizedPageError } from '../directus/extensions/directus-extension-data-operations/src/faculty/html.js';
import {
  parseRepositoryPage,
  planDissertations,
  type RepositoryDissertation,
  repositoryPageUrl,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/repository.js';

// The faculty's doctoral dissertations in the UKIM repository, read by the
// faculty structure import. The fixture is a search answer of the
// repository cut to two of them and one of another faculty, their
// abstracts shortened.
const answer: unknown = JSON.parse(
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
  readFileSync(
    new URL('fixtures/faculty/repository-search.json', import.meta.url),
    'utf8',
  ),
);

const site = 'https://repository.ukim.mk';
const candidate = 'Кире Триводалиев';
const handle = `${site}/handle/20.500.12188/1`;
const contentLink =
  /^https:\/\/repository\.ukim\.mk\/server\/api\/core\/bitstreams\/[\da-f-]+\/content$/u;
const englishAbstract = /^Complex networks/u;

const found = (
  fields: Partial<RepositoryDissertation> = {},
): RepositoryDissertation => ({
  abstract: null,
  candidate,
  document: null,
  mentors: [],
  repository: handle,
  title: 'Наслов',
  titleEn: null,
  year: 2_014,
  ...fields,
});

const noStaff = () => null;

// A search answer of the repository holding one item.
const itemOf = ({
  description = [],
  publisher = 'ФИНКИ, УКИМ, Скопје',
  type = 'Thesis',
}: {
  readonly description?: readonly string[];
  readonly publisher?: string;
  readonly type?: string;
}) => ({
  _embedded: {
    indexableObject: {
      handle: '20.500.12188/1',
      metadata: {
        'dc.contributor.author': [{ value: 'Петрова, Ана' }],
        'dc.date.issued': [{ value: '2016' }],
        'dc.description': description.map((value) => ({ value })),
        'dc.publisher': [{ value: publisher }],
        'dc.title': [{ value: 'Наслов' }],
        'dc.type': [{ value: type }],
      },
    },
  },
});

const answerOf = (objects: ReadonlyArray<ReturnType<typeof itemOf>>) => ({
  _embedded: {
    searchResult: { _embedded: { objects }, page: { totalPages: 1 } },
  },
});

describe('the UKIM repository', () => {
  test('asks for a page of a collection with the files of its items', () => {
    const url = new URL(repositoryPageUrl(site, 'c', 2));

    expect(url.pathname).toBe('/server/api/discover/search/objects');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      dsoType: 'ITEM',
      embed: 'bundles/bitstreams',
      page: '2',
      scope: 'c',
      size: '100',
    });
  });

  test('reads each dissertation: candidate, year, mentor, title and files', () => {
    const page = parseRepositoryPage(site, answer);

    expect(page.pages).toBe(1);
    // The third is a dissertation of the electrical engineering faculty.
    expect(
      page.dissertations.map((dissertation) => dissertation.candidate),
    ).toEqual([candidate, 'Весна Димитриевска']);

    const [trivodaliev] = page.dissertations;

    expect(trivodaliev).toMatchObject({
      candidate,
      mentors: ['Љупчо Коцарев'],
      repository: `${site}/handle/20.500.12188/17566`,
      year: 2_014,
    });
    expect(trivodaliev?.document).toMatch(contentLink);
    expect(trivodaliev?.abstract).toMatch(englishAbstract);
  });

  test('reads the year and mentor the description gives, the Latin j as Cyrillic', () => {
    const [dissertation] = parseRepositoryPage(
      site,
      answerOf([
        itemOf({
          description: [
            'Докторска дисертација одбранета во 2015 година на ФИНКИ, под менторство на проф. д–р Димитар Траjанов.',
          ],
        }),
      ]),
    ).dissertations;

    expect(dissertation).toMatchObject({
      mentors: ['Димитар Трајанов'],
      year: 2_015,
    });
  });

  test('writes the Latin j of a Cyrillic candidate name as the Cyrillic letter', () => {
    const record = itemOf({});
    record._embedded.indexableObject.metadata['dc.contributor.author'] = [
      { value: 'Траjанова, Ана' },
    ];

    expect(
      parseRepositoryPage(site, answerOf([record])).dissertations[0]?.candidate,
    ).toBe('Ана Трајанова');
  });

  test('takes the first PDF of the item as its full text', () => {
    const file = (name: string) => ({
      _links: { content: { href: `${site}/${name}` } },
      name,
    });
    const record = {
      _embedded: {
        indexableObject: {
          ...itemOf({})._embedded.indexableObject,
          _embedded: {
            bundles: {
              _embedded: {
                bundles: [
                  {
                    _embedded: {
                      bitstreams: {
                        _embedded: {
                          bitstreams: [file('license.txt'), file('teza.PDF')],
                        },
                      },
                    },
                    name: 'ORIGINAL',
                  },
                ],
              },
            },
          },
        },
      },
    };

    expect(
      parseRepositoryPage(site, answerOf([record])).dissertations[0]?.document,
    ).toBe(`${site}/teza.PDF`);
  });

  test("keeps only the faculty's theses", () => {
    const page = answerOf([
      itemOf({}),
      itemOf({ publisher: 'Машински факултет, Скопје' }),
      itemOf({ publisher: 'FINKI', type: 'Book' }),
    ]);

    expect(parseRepositoryPage(site, page).dissertations).toEqual([
      {
        abstract: null,
        candidate: 'Ана Петрова',
        document: null,
        mentors: [],
        repository: handle,
        title: 'Наслов',
        titleEn: null,
        year: 2_016,
      },
    ]);
  });

  test('fails on an answer that is not a search answer', () => {
    expect(() => parseRepositoryPage(site, [])).toThrow(UnrecognizedPageError);
  });
});

describe('the dissertations planned from the repository', () => {
  test('adds a dissertation the table does not have, defended in its year', () => {
    const plan = planDissertations(
      [found({ mentors: ['Љупчо Коцарев'] })],
      [],
      (name) => (name === 'Љупчо Коцарев' ? 9 : null),
    );

    expect(plan.fill).toEqual([]);
    expect(plan.insert).toEqual([
      {
        abstract: null,
        candidate,
        document: null,
        mentor: 9,
        mentor_name: 'Љупчо Коцарев',
        presented: '2014',
        repository: handle,
        title: 'Наслов',
        title_en: null,
        year: 2_014,
      },
    ]);
  });

  test('fills a row the table has, matched by name in either order and spelling', () => {
    const stored = [
      {
        id: 3,
        student_name: 'Елена Влаху-Ѓоргиевска',
        title: null,
        year: 2_013,
      },
    ];

    const plan = planDissertations(
      [found({ candidate: 'Елена Влаху Ѓоргиевска', year: 2_013 })],
      stored,
      noStaff,
    );

    expect(plan.insert).toEqual([]);
    expect(plan.fill).toMatchObject([{ id: 3, title: 'Наслов' }]);
  });

  test('matches a candidate who changed surname by the title', () => {
    const stored = [
      {
        id: 14,
        student_name: 'Весна Киранџиска',
        title: 'Моделирање емоции во интеракција човек-робот',
        year: 2_021,
      },
    ];

    const plan = planDissertations(
      [
        found({
          candidate: 'Весна Димитриевска',
          // The repository mixes a Latin j into the Cyrillic title.
          title: 'Моделирање емоции во интеракциjа човек-робот',
          year: 2_021,
        }),
      ],
      stored,
      noStaff,
    );

    expect(plan.insert).toEqual([]);
    expect(plan.fill).toMatchObject([{ id: 14 }]);
  });

  test('tells apart two candidates sharing only a surname or years apart', () => {
    const plan = planDissertations(
      [
        found({ candidate: 'Ана Петрова', year: 2_014 }),
        found({ candidate, title: 'Друг', year: 2_017 }),
      ],
      [
        { id: 1, student_name: 'Марија Петрова', title: null, year: 2_014 },
        { id: 2, student_name: candidate, title: null, year: 2_014 },
      ],
      noStaff,
    );

    expect(plan.fill).toEqual([]);
    expect(plan.insert.map((row) => row.candidate)).toEqual([
      'Ана Петрова',
      candidate,
    ]);
  });

  test('adds a dissertation the repository holds twice once', () => {
    const plan = planDissertations([found(), found()], [], noStaff);

    expect(plan.insert).toHaveLength(1);
  });

  test('leaves a dissertation two rows could both be', () => {
    const plan = planDissertations(
      [found()],
      [
        { id: 1, student_name: candidate, title: null, year: 2_014 },
        { id: 2, student_name: 'Триводалиев Кире', title: null, year: 2_015 },
      ],
      noStaff,
    );

    expect(plan).toEqual({ fill: [], insert: [] });
  });

  test('links no mentor when two mentors match staff', () => {
    const ids: Readonly<Record<string, number>> = { А: 1, Б: 2 };
    const plan = planDissertations(
      [found({ mentors: ['А', 'Б'] })],
      [],
      (name) => ids[name] ?? null,
    );

    expect(plan.insert).toMatchObject([{ mentor: null, mentor_name: 'А, Б' }]);
  });
});
