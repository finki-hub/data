import { describe, expect, test } from 'vitest';

import { toFieldPayload } from '../src/data-model/field-payloads.js';
import { findCollection, findField } from './data-model-test-helpers.js';

// The columns the public files need on every row: the staff and room
// values a consumer reads on every published row are required.

const requiredOf = (collection: string): readonly string[] =>
  findCollection(collection)
    .fields.filter(({ nullable }) => !nullable)
    .map(({ field }) => field);

describe('required columns of the published rows', () => {
  test('requires the staff and room values a consumer reads on every row', () => {
    expect(requiredOf('staff')).toEqual([
      'name',
      'active',
      // Not published; whether FINKI employs them (true unless set).
      'finki',
      'title',
      'position',
      // Not published on the list pages; off unless the mentor list names them.
      'doctoral_mentor',
    ]);
    expect(requiredOf('rooms')).toEqual(['name', 'type', 'location']);
  });

  test('leaves the staff email optional: an unknown address stays empty', () => {
    expect(toFieldPayload(findField('staff', 'email'), 1)).toMatchObject({
      meta: { required: false },
      schema: { is_nullable: true },
      type: 'string',
    });
  });

  test.each([
    ['staff', 'title'],
    ['staff', 'position'],
    ['rooms', 'type'],
  ] as const)(
    'declares %s.%s required in its field payload',
    (collection, field) => {
      expect(toFieldPayload(findField(collection, field), 1)).toMatchObject({
        meta: { required: true },
        schema: { is_nullable: false },
        type: 'string',
      });
    },
  );
});
