import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import {
  type ConsultationsRead,
  parseConsultations,
} from '../directus/extensions/directus-extension-data-operations/src/faculty/consultations.js';
import { buildPlan } from '../directus/extensions/directus-extension-data-operations/src/faculty/plan.js';

// The weekly consultation hours of the staff profiles.

// eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file of this repository
const profile = readFileSync(
  new URL('fixtures/faculty/profile-ivan-chorbev.html', import.meta.url),
  'utf8',
);

const item = (day: string, hours: string, place: string): string =>
  `<div class="staff-consultations__item"><p><span>Ден:</span> ${day}</p><p> ${hours} </p><p>Училница: ${place}</p></div>`;

const placeOf = (place: string) => {
  const [read] = parseConsultations(
    item('петок', '12:00 - 14:00', place),
  ).slots;
  return [read?.place, read?.online];
};

const slot = {
  day: 1,
  ends: '12:00',
  online: false,
  place: 'М2',
  starts: '10:00',
};

const entry = (id: number, name: string) => ({
  id,
  link: `https://finki.ukim.mk/kadar/p${String(id)}/`,
  media: null,
  name,
});

const planOf = (
  consultations: ReadonlyMap<number, ConsultationsRead>,
  kadar: ReadonlyArray<ReturnType<typeof entry>>,
) =>
  buildPlan(
    {
      bios: new Map(),
      calendar: { feeds: [] },
      centers: [],
      consultations,
      council: [],
      dean: { heads: [], members: [], officers: [] },
      defences: { defences: [], unreadable: [] },
      institutes: [],
      kadar,
      partners: [],
      photos: new Map(),
      allocations: { read: [], unreadable: [] },
      projects: [],
      repository: [],
    },
    [{ email: null, id: 7, name: 'Прв Професор', profile: null }],
    [],
  );

describe('the consultation hours of a profile page', () => {
  test('reads every slot of the card', () => {
    const hours = {
      ends: '18:30',
      online: false,
      place: 'АНЕКС ФЕИТ',
      starts: '16:30',
    };

    expect(parseConsultations(profile)).toEqual({
      slots: [
        { ...hours, day: 1 },
        { ...hours, day: 3 },
      ],
      unreadable: [],
    });
  });

  test('tells the room from the online note, and writes the offices as the rooms do', () => {
    expect(placeOf('ТМФ 26a, Online')).toEqual(['ТМФ 26a', true]);
    expect(placeOf('Online (Courses - Консултации), Online')).toEqual([
      null,
      true,
    ]);
    expect(placeOf('Online (линк)')).toEqual([null, true]);
    expect(placeOf('M10')).toEqual(['М10', false]);
    expect(placeOf('')).toEqual([null, false]);
  });

  test('lists an item it cannot read and keeps the others', () => {
    expect(
      parseConsultations(
        [
          item('празник', '10:00 - 12:00', 'M2'),
          item('среда', 'по договор', 'M2'),
          item('среда', '12:00 - 10:00', 'M2'),
          item('понеделник', '10:00 – 12:00', 'M2'),
        ].join(''),
      ),
    ).toEqual({
      slots: [slot],
      unreadable: [
        'Ден: празник 10:00 - 12:00 Училница: M2',
        'Ден: среда по договор Училница: M2',
        'Ден: среда 12:00 - 10:00 Училница: M2',
      ],
    });
  });

  test('is empty for a page without the card', () => {
    expect(parseConsultations('<main></main>')).toEqual({
      slots: [],
      unreadable: [],
    });
  });
});

describe('the plan of the consultation hours', () => {
  test('links the slots to staff and records what it could not place', () => {
    const plan = planOf(
      new Map([
        [1, { slots: [slot], unreadable: ['Ден: празник'] }],
        [2, { slots: [slot], unreadable: [] }],
        [3, { slots: [], unreadable: [] }],
      ]),
      [entry(1, 'д-р Прв Професор'), entry(2, 'Непознат'), entry(3, 'Трет')],
    );

    expect(plan.consultations).toEqual([{ ...slot, staff: 7 }]);
    expect(
      plan.issues.map(({ detail, kind, name }) => [kind, name, detail]),
    ).toEqual([
      [
        'consultations',
        'д-р Прв Професор',
        'A slot that could not be read: Ден: празник',
      ],
      ['unmatched_person', 'Непознат', null],
    ]);
  });

  test('keeps the last slots and says so when no profile lists any', () => {
    const plan = planOf(new Map(), [entry(1, 'Прв Професор')]);

    expect(plan.consultations).toBeNull();
    expect(plan.issues).toMatchObject([
      { body: 'Consultation hours', kind: 'consultations' },
    ]);
  });
});
