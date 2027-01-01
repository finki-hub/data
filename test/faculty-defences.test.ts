import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import { UnrecognizedPageError } from '../directus/extensions/directus-extension-data-operations/src/faculty/html.js';
import { parseDefences } from '../directus/extensions/directus-extension-data-operations/src/faculty/parse.js';
import {
  buildPlan,
  type Pages,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/plan.js';

// The doctoral studies page's tab of public defences, read by the faculty
// structure import. The fixture is an excerpt of the page: the tabs before
// and after it, and two announcements.
const defencesPage =
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
  readFileSync(
    new URL('fixtures/faculty/javni-odbrani.html', import.meta.url),
    'utf8',
  );

const announcement = (sentence: string) =>
  `<section class="page-tabs__panel" id="tabs-1-panel-javni-odbrani-na-doktorski-disertacii"><div><b>С О О П Ш Т Е Н И Е</b></div><p>${sentence}</p></section>`;

describe('the doctoral defences page', () => {
  test('reads each announced defence: date, candidate, title and mentor', () => {
    expect(parseDefences(defencesPage).defences).toEqual([
      {
        candidate: 'Сијче Печкова',
        date: '2026-12-17',
        document:
          'https://finki.ukim.mk/wp-content/uploads/2026/12/sijce-pechkova.pdf',
        mentors: ['Миле Јованов'],
        title:
          'Тополошки карактеристики на рендгенски снимки на гради и учење со фракциони ортогонални јадра и невронски мрежи',
      },
      {
        candidate: 'Стефан Мирчевски',
        date: '2026-12-18',
        document:
          'https://finki.ukim.mk/wp-content/uploads/2026/11/stefan-mircevski-doktorska.pdf',
        mentors: ['Верица Бакева Смиљкова'],
        title:
          'Моделирање и оптимизација кај едноканални и тандем системи за повеќефазно масовно опслужување',
      },
    ]);
  });

  test('reads a candidate without м-р, two mentors and a defence without a mentor', () => {
    expect(
      parseDefences(
        announcement(
          'На 5.3.2027 година кандидатката Ана Петрова ќе ја брани докторската дисертација со наслов: „Наслов“ под менторство на проф. д-р Марјан Гушев и вонр. проф. д-р Соња Филипоска. Скопје, 20.02.2027 година',
        ),
      ).defences,
    ).toEqual([
      {
        candidate: 'Ана Петрова',
        date: '2027-03-05',
        document: null,
        mentors: ['Марјан Гушев', 'Соња Филипоска'],
        title: 'Наслов',
      },
    ]);
    expect(
      parseDefences(
        announcement(
          'На 05.03.2027 кандидатот м-р Иван Иванов ќе го брани трудот „Наслов“.',
        ),
      ).defences[0]?.mentors,
    ).toEqual([]);
  });

  test('keeps a title whole when it quotes a term inside it', () => {
    expect(
      parseDefences(
        announcement(
          'На 5.3.2027 кандидатка Ана Петрова ќе ја брани дисертацијата „Анализа на „Х“ системи“ под менторство на проф. д-р Марјан Гушев.',
        ),
      ).defences[0],
    ).toMatchObject({
      candidate: 'Ана Петрова',
      title: 'Анализа на „Х“ системи',
    });
  });

  test('keeps a name that begins like a title, and reads an encoded opening quote', () => {
    expect(
      parseDefences(
        announcement(
          'На 5.3.2027 кандидатот Иван Иванов ќе го брани трудот &bdquo;Наслов&ldquo; под менторство на проф. д-р Доце Петров.',
        ),
      ).defences[0],
    ).toMatchObject({ mentors: ['Доце Петров'], title: 'Наслов' });
  });

  test('reads the title after the candidate and the mentor up to a dateline without its comma', () => {
    expect(
      parseDefences(
        announcement(
          'На 5.3.2027 во Универзитетот „Св. Кирил и Методиј“ кандидатот Иван Иванов ќе го брани трудот „Наслов“ под менторство на ред. проф. д-р Марјан Гушев. Скопје 20.02.2027 година',
        ),
      ).defences[0],
    ).toMatchObject({ mentors: ['Марјан Гушев'], title: 'Наслов' });
  });

  test('keeps no document when the title links to a page or another text is linked', () => {
    const documents = [
      '„<a href="https://finki.ukim.mk/odbrana/">Наслов</a>“',
      '„Наслов“ (<a href="https://finki.ukim.mk/pravilnik.pdf">правилник</a>)',
    ].map(
      (title) =>
        parseDefences(
          announcement(
            `На 5.3.2027 кандидатот Иван Иванов ќе го брани трудот ${title}.`,
          ),
        ).defences[0]?.document,
    );

    expect(documents).toEqual([null, null]);
  });

  test('ends the tab at its own closing tag, before the next tab', () => {
    expect(
      parseDefences(
        '<section class="page-tabs__panel" id="tabs-1-panel-javni-odbrani-na-doktorski-disertacii"><p>&nbsp;</p></section><section class="page-tabs__panel" id="tabs-1-panel-dokumenti"><p>Документи</p></section><footer>ФИНКИ</footer>',
      ),
    ).toEqual({ defences: [], unreadable: [] });
  });

  test('reads a tab without announcements as no defences', () => {
    expect(
      parseDefences(
        '<section class="page-tabs__panel" id="tabs-1-panel-javni-odbrani-na-doktorski-disertacii"><p>&nbsp;</p></section>',
      ),
    ).toEqual({ defences: [], unreadable: [] });
  });

  test('sets aside an announcement it cannot read and keeps the others', () => {
    const page = defencesPage.replace(
      '</table>',
      '</table><div><b>С О О П Ш Т Е Н И Е</b></div><p>Одбраната е одложена.</p>',
    );

    expect(parseDefences(page)).toMatchObject({
      defences: [
        { candidate: 'Сијче Печкова' },
        { candidate: 'Стефан Мирчевски' },
      ],
      unreadable: ['Одбраната е одложена.'],
    });
  });

  test('sets aside a date no calendar has, and a tab of text without announcements', () => {
    expect(
      parseDefences(
        announcement(
          'На 31.02.2027 кандидатот Иван Иванов ќе го брани трудот „Наслов“.',
        ),
      ),
    ).toMatchObject({ defences: [], unreadable: [expect.any(String)] });
    expect(
      parseDefences(
        '<section class="page-tabs__panel" id="tabs-1-panel-javni-odbrani-na-doktorski-disertacii"><p>Јавна одбрана: Иван Иванов, 5.3.2027</p></section>',
      ).unreadable,
    ).toEqual(['Јавна одбрана: Иван Иванов, 5.3.2027']);
  });

  test('reads the whole tab when it holds a section of its own', () => {
    const nested = defencesPage.replace(
      '<table',
      '<section class="block"><p>Најава</p></section><table',
    );

    expect(parseDefences(nested).defences).toHaveLength(2);
  });

  test('fails on a page without the defences tab', () => {
    expect(() => parseDefences('<main>no tabs</main>')).toThrow(
      UnrecognizedPageError,
    );
  });
});

// Pages with nothing but the defences.
const pagesWith = (defences: Pages['defences']): Pages => ({
  bios: new Map(),
  calendar: { feeds: [] },
  consultations: new Map(),
  centers: [],
  council: [],
  dean: { heads: [], members: [], officers: [] },
  defences,
  allocations: { read: [], unreadable: [] },
  projects: [],
  repository: [],
  institutes: [],
  kadar: [],
  partners: [],
  photos: new Map(),
});

const staff = [
  { email: null, id: 22, name: 'Верица Бакева Смиљкова', profile: null },
];

describe('the defences of the faculty structure plan', () => {
  test('links a mentor who matches one staff member by name, and keeps the name', () => {
    const plan = buildPlan(pagesWith(parseDefences(defencesPage)), staff, []);

    expect(plan.defences).toEqual([
      expect.objectContaining({
        candidate: 'Сијче Печкова',
        mentor: null,
        mentor_name: 'Миле Јованов',
      }),
      {
        candidate: 'Стефан Мирчевски',
        date: '2026-12-18',
        document:
          'https://finki.ukim.mk/wp-content/uploads/2026/11/stefan-mircevski-doktorska.pdf',
        mentor: 22,
        mentor_name: 'Верица Бакева Смиљкова',
        title:
          'Моделирање и оптимизација кај едноканални и тандем системи за повеќефазно масовно опслужување',
      },
    ]);
  });

  test('links the one co-mentor who is on staff, and keeps both names', () => {
    const plan = buildPlan(
      pagesWith({
        defences: [
          {
            candidate: 'Ана Петрова',
            date: '2026-12-01',
            document: null,
            mentors: ['Верица Бакева Смиљкова', 'Надворешен Ментор'],
            title: 'Наслов',
          },
        ],
        unreadable: [],
      }),
      staff,
      [],
    );

    expect(plan.defences?.[0]).toMatchObject({
      mentor: 22,
      mentor_name: 'Верица Бакева Смиљкова, Надворешен Ментор',
    });
  });

  test('lists each announcement it could not read, and adds the others', () => {
    const plan = buildPlan(
      pagesWith({
        defences: parseDefences(defencesPage).defences,
        unreadable: ['Одбраната е одложена.'],
      }),
      staff,
      [],
    );

    expect(plan.defences).toHaveLength(2);
    expect(plan.issues).toContainEqual(
      expect.objectContaining({
        detail:
          'defences: an announcement that could not be read: Одбраната е одложена.',
        kind: 'defences_page',
      }),
    );
  });

  test('adds no defences and lists the page when the page could not be read', () => {
    const plan = buildPlan(
      pagesWith({ failed: 'defences: no defences tab' }),
      staff,
      [],
    );

    expect(plan.defences).toBeNull();
    expect(plan.issues).toContainEqual({
      body: 'Doctoral defences',
      detail: 'defences: no defences tab',
      email: null,
      kind: 'defences_page',
      name: 'Doctoral defences page',
      profile: null,
    });
  });
});
