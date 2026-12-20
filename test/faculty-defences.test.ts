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
    expect(parseDefences(defencesPage)).toEqual([
      {
        candidate: 'Сијче Печкова',
        date: '2026-12-17',
        mentor: 'Миле Јованов',
        title:
          'Тополошки карактеристики на рендгенски снимки на гради и учење со фракциони ортогонални јадра и невронски мрежи',
      },
      {
        candidate: 'Стефан Мирчевски',
        date: '2026-12-18',
        mentor: 'Верица Бакева Смиљкова',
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
      ),
    ).toEqual([
      {
        candidate: 'Ана Петрова',
        date: '2027-03-05',
        mentor: 'Марјан Гушев, Соња Филипоска',
        title: 'Наслов',
      },
    ]);
    expect(
      parseDefences(
        announcement(
          'На 05.03.2027 кандидатот м-р Иван Иванов ќе го брани трудот „Наслов“.',
        ),
      )[0]?.mentor,
    ).toBeNull();
  });

  test('reads a tab without announcements as no defences', () => {
    expect(
      parseDefences(
        '<section class="page-tabs__panel" id="tabs-1-panel-javni-odbrani-na-doktorski-disertacii"><p>&nbsp;</p></section>',
      ),
    ).toEqual([]);
  });

  test('fails on a page whose structure it does not know', () => {
    expect(() => parseDefences('<main>no tabs</main>')).toThrow(
      UnrecognizedPageError,
    );
    expect(() => parseDefences(announcement('Одбраната е одложена.'))).toThrow(
      'defences: an announcement without a date, candidate or title',
    );
  });
});

// Pages with nothing but the defences.
const pagesWith = (defences: Pages['defences']): Pages => ({
  bios: new Map(),
  centers: [],
  council: [],
  dean: { heads: [], members: [], officers: [] },
  defences,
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
        mentor: 22,
        mentor_name: 'Верица Бакева Смиљкова',
        title:
          'Моделирање и оптимизација кај едноканални и тандем системи за повеќефазно масовно опслужување',
      },
    ]);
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
