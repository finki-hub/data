import { describe, expect, test } from 'vitest';

import { curriculumGuardStatements } from '../directus/extensions/directus-extension-data-operations/src/curriculum-guards.js';
import {
  codeLevel,
  isEntryCode,
} from '../directus/extensions/directus-extension-data-operations/src/exports/curriculum-code.js';
import { findCollection, findField } from './data-model-test-helpers.js';

// The curriculum level is the digit after `F<yy>L` at the start of the
// entry code, declared once in codeLevel; the database guard states the
// same start in SQL, and both are pinned on the same codes here.

const withLevel = [
  ['F18L3W055', 3],
  ['F18L3S07', 3],
  ['F23L1W001', 1],
  ['F18L3S162', 3],
  ['F28L1S001', 1],
  ['F23L2W002 ', 2],
] as const;

const withoutLevel = [
  'f18L3W055',
  'F8L3',
  'XF18L3',
  'F18-L3',
  'SYN23-001',
  ' F18L3W055',
  'F18L',
  'F18LXW055',
  'CSEW505',
] as const;

// 2013 codes: an entry may carry them, but they give no level.
const codes2013 = ['CSEW505', 'CSES813', 'CSES201'] as const;

// 2011 codes: the same, on a 2011 entry.
const codes2011 = ['ETF061Z01', 'ETF091L02', 'ETF183L05'] as const;

const notEntryCodes = [
  'f18L3W055',
  'F8L3',
  'XF18L3',
  'SYN23-001',
  'CSEW50',
  'CSEW5050',
  'CSEX505',
  'cses813',
  ' CSES813',
  'ETF061Z1',
  'ETF061X01',
  'etf061z01',
  'ETF061Z01 ',
  'AIS',
] as const;

const guardSql = curriculumGuardStatements().join('\n');

describe('codeLevel', () => {
  test.each(withLevel)('reads level %j from %s', (code, level) => {
    expect(codeLevel(code)).toBe(level);
  });

  test.each(withoutLevel)('gives no level for %j', (code) => {
    expect(codeLevel(code)).toBeNull();
  });

  test.each([...codes2013, ...codes2011])(
    'gives no level for the old code %s',
    (code) => {
      expect(codeLevel(code)).toBeNull();
    },
  );

  test('gives no level for a missing or empty code', () => {
    expect([codeLevel(null), codeLevel(undefined), codeLevel('')]).toEqual([
      null,
      null,
      null,
    ]);
  });
});

describe('the curriculum entry code guard', () => {
  test('refuses on insert and on an update of the code or the generation, with the place-first message', () => {
    expect(guardSql).toContain(
      'CREATE OR REPLACE TRIGGER "curriculum_entries_code_guard" BEFORE INSERT OR UPDATE OF "code", "generation" ON "curriculum_entries"',
    );
    expect(guardSql).toContain(
      `IF COALESCE(NEW."code", '') <> '' AND NEW."code" !~ '^F[0-9]{2}L[0-9]' THEN`,
    );
    expect(guardSql).toContain(
      'SELECT "code" INTO generation_code FROM "curriculum_generations" WHERE "id" = NEW."generation" FOR SHARE;',
    );
    expect(guardSql).toContain(
      `IF NOT COALESCE(NEW."code" ~ CASE generation_code WHEN '2011' THEN '^ETF[0-9]{3}[ZL][0-9]{2}$' WHEN '2013' THEN '^CSE[SW][0-9]{3}$' END, false) THEN`,
    );
    expect(guardSql).toContain(
      "RAISE EXCEPTION 'curriculum_entries.code is not a subject code of its generation: expected F<yy>L<level>, or a 2011 or 2013 code on an entry of that generation'",
    );
    expect(guardSql).toContain(
      `DETAIL = 'Key (code)=(' || COALESCE(NEW."code"::text, 'NULL') || '): ' || 'entry ' || COALESCE(NEW."id"::text, 'NULL') || ', ' || 'generation ' || COALESCE(generation_code::text, 'NULL');`,
    );
  });

  test.each(['2011', '2013', '2018', '2023'])(
    'admits on a %s entry a code with a level, or an old code of that generation only',
    (generation) => {
      expect(
        withLevel.every(([code]) => isEntryCode(code, generation)),
      ).toBeTruthy();
      expect(codes2013.every((code) => isEntryCode(code, generation))).toBe(
        generation === '2013',
      );
      expect(codes2011.every((code) => isEntryCode(code, generation))).toBe(
        generation === '2011',
      );
      expect(notEntryCodes.some((code) => isEntryCode(code, generation))).toBe(
        false,
      );
    },
  );
});

describe('the curriculum entry model', () => {
  test('keeps the code with its note and has no level field', () => {
    expect(
      findCollection('curriculum_entries').fields.map(({ field }) => field),
    ).not.toContain('level');
    expect(findField('curriculum_entries', 'code')).toMatchObject({
      kind: 'string',
      note: 'The digit after L is the level: F18L3W055 is level 3. 2011 (ETF061Z01) and 2013 (CSEW505) codes have none.',
      nullable: true,
    });
  });
});
