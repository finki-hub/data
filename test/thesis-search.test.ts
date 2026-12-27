import { describe, expect, test } from 'vitest';

import {
  findTheses,
  indexThesis,
  readTheses,
  thesesCsv,
  type ThesisCriteria,
  thesisYears,
} from '../directus/extensions/directus-extension-course-search/src/theses.js';

const staff = (id: number, name: string) => ({ id, name });

const theses = [
  ...readTheses(
    'bachelor',
    [
      {
        id: 1,
        title: 'Примена на машинско учење',
        year: 2_025,
        status: 'Одбрана',
        student_name: 'Маја Стојчевска',
        student_index: '203003',
        submitted: '2025-06-01',
        committee: [
          { role: 'member', name: 'А. Пример', staff: staff(3, 'Ана Пример') },
          {
            role: 'mentor',
            name: 'Петар Ментор',
            staff: staff(4, 'Петар Ментор'),
          },
        ],
      },
    ],
    [{ thesis: 1, student: { id: 9, index_number: '203003' } }],
  ),
  ...readTheses(
    'master',
    [
      {
        id: 1,
        title: 'Cloud Forensics',
        year: 2_026,
        status: null,
        student_name: 'Горан Горанов',
        student_index: null,
        presented: '2026-01-09',
        committee: [
          { role: 'mentor', name: 'Ана Пример', staff: staff(3, 'Ана Пример') },
          { role: 'president', name: 'Надворешен Член', staff: null },
        ],
      },
    ],
    [{ thesis: 1, student: { id: 10, index_number: '229001' } }],
  ),
  ...readTheses(
    'doctoral',
    [
      {
        id: 1,
        title: 'Нови методи',
        title_en: 'New methods',
        year: 2_012,
        presented: '2012-05-17',
        student_name: 'Ѓорѓи Докторски',
        mentor: null,
        mentor_name: 'Гостин Ментор',
      },
    ],
    [{ thesis: 1, student: null }],
  ),
];
const indexed = theses.map(indexThesis);

const find = (criteria: Partial<ThesisCriteria>) =>
  findTheses(indexed, {
    kind: '',
    oldestFirst: false,
    person: '',
    role: '',
    text: '',
    yearFrom: '',
    yearTo: '',
    ...criteria,
  }).map(({ kind }) => kind);

describe('thesis search', () => {
  test('lists every kind, by date', () => {
    expect(find({})).toEqual(['master', 'bachelor', 'doctoral']);
    expect(find({ oldestFirst: true })).toEqual([
      'doctoral',
      'bachelor',
      'master',
    ]);
    expect(thesisYears(indexed)).toEqual(['2026', '2025', '2012']);
  });

  test('finds words of the title, student and index number in either script', () => {
    expect(find({ text: 'masinsko ucenje' })).toEqual(['bachelor']);
    expect(find({ text: 'stojcevska primena' })).toEqual(['bachelor']);
    expect(find({ text: '2290' })).toEqual(['master']);
    expect(find({ text: 'new methods' })).toEqual(['doctoral']);
    expect(find({ text: 'masinsko cloud' })).toEqual([]);
  });

  test('finds a person by the role they had', () => {
    expect(find({ person: 'ana primer' })).toEqual(['master', 'bachelor']);
    expect(find({ person: 'ana primer', role: 'mentor' })).toEqual(['master']);
    expect(find({ person: 'ana primer', role: 'committee' })).toEqual([
      'bachelor',
    ]);
    expect(find({ person: 'nadvoresen', role: 'committee' })).toEqual([
      'master',
    ]);
    expect(find({ person: 'Гостин' })).toEqual(['doctoral']);
    // One person has to match every word.
    expect(find({ person: 'ana petar' })).toEqual([]);
  });

  test('keeps one kind and the years asked for, both ends included', () => {
    expect(find({ kind: 'doctoral' })).toEqual(['doctoral']);
    expect(find({ yearFrom: '2025' })).toEqual(['master', 'bachelor']);
    expect(find({ yearFrom: '2025', yearTo: '2025' })).toEqual(['bachelor']);
  });

  test('downloads the theses with the index number of the linked student', () => {
    const lines = thesesCsv(theses).split('\r\n');

    expect(lines[2]).toBe(
      '"Master\'s thesis","Cloud Forensics","Горан Горанов","229001","Ана Пример","Надворешен Член","2026-01-09",""',
    );
    expect(lines[3]).toContain('"Нови методи / New methods"');
  });
});
