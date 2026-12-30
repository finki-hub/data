import { describe, expect, test } from 'vitest';

import {
  matchEarlierRecords,
  type PersonRecord,
} from '../directus/extensions/directus-extension-data-operations/src/students/records.js';

const person = (
  id: number,
  index: string,
  rest: Partial<PersonRecord> = {},
): PersonRecord => ({
  account: null,
  id,
  index,
  name: 'Ана Анова',
  thesisYear: null,
  ...rest,
});

describe('the earlier records of a student', () => {
  test('joins every record on one Moodle account', () => {
    expect(
      matchEarlierRecords([
        person(3, '200001', { account: 7 }),
        person(1, '101001', { account: 7, name: 'Ана Петрова' }),
        person(2, '169001', { account: 7 }),
      ]),
    ).toEqual([
      { earlier: 1, match: 'same_account', student: 2 },
      { earlier: 1, match: 'same_account', student: 3 },
      { earlier: 2, match: 'same_account', student: 3 },
    ]);
  });

  test('joins the only earlier student of the name with a thesis before', () => {
    expect(
      matchEarlierRecords([
        person(1, '101001', { name: 'Анова Ана', thesisYear: 2_015 }),
        person(2, '159001', { thesisYear: 2_017 }),
        person(3, '180001'),
      ]),
    ).toEqual([
      { earlier: 1, match: 'name_and_thesis', student: 2 },
      { earlier: 1, match: 'name_and_thesis', student: 3 },
      { earlier: 2, match: 'name_and_thesis', student: 3 },
    ]);
  });

  test('takes an old index number, never an external one', () => {
    expect(
      matchEarlierRecords([
        person(1, '9994', { thesisYear: 2_009 }),
        person(2, 'ext101001', { thesisYear: 2_009 }),
        person(3, '129001'),
      ]),
    ).toEqual([{ earlier: 1, match: 'name_and_thesis', student: 3 }]);
  });

  test.each([
    ['no thesis', [person(1, '101001')]],
    ['a thesis after', [person(1, '101001', { thesisYear: 2_017 })]],
    ['a later enrollment', [person(1, '131001', { thesisYear: 2_015 })]],
    [
      'several of the name',
      [
        person(1, '101001', { thesisYear: 2_014 }),
        person(2, '111001', { thesisYear: 2_015 }),
      ],
    ],
  ])('leaves out namesakes: %s', (_reason, earlier) => {
    expect(matchEarlierRecords([...earlier, person(9, '159001')])).toEqual([]);
  });

  test('looks for no name match in a degree the account settles', () => {
    expect(
      matchEarlierRecords([
        person(1, '101001', { account: 7 }),
        person(2, '111001', { thesisYear: 2_014 }),
        person(3, '159001', { account: 7 }),
      ]),
    ).toEqual([{ earlier: 1, match: 'same_account', student: 3 }]);
  });
});
