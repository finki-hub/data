// The curriculum level of a FINKI subject code, declared once: the digit
// after `F`, the two generation digits and `L` at the start of the code
// (F18L3W055 is level 3). Only that start is read: F18L3S07, with a
// two-digit serial, is level 3, and the generation digits are not compared
// with the entry's generation. courses.json publishes `<generation>-level`
// from it, and the database guard of curriculum-guards.ts refuses a
// non-empty code without that start unless it is the code of an older
// generation on an entry of that generation (isEntryCode).

const levelStart = /^F\d{2}L(?<level>\d)/u;

// The level a code gives, or null for a null or empty code and for a code
// without the `F<yy>L<level>` start.
export const codeLevel = (code: null | string | undefined): null | number => {
  const level = levelStart.exec(code ?? '')?.groups?.['level'];
  return level === undefined ? null : Number(level);
};

// The subject codes of the generations before levels, which came with the
// 2018 accreditation, so such a code gives none: 2011 (ETF061Z01, from the
// faculty of electrical engineering's numbering) and 2013 (CSEW505 winter,
// CSES813 summer). One text serves both this module and the SQL of
// curriculum-guards.ts, so the two cannot drift.
export const generationCodePatterns: Readonly<Record<string, string>> = {
  '2011': '^ETF[0-9]{3}[ZL][0-9]{2}$',
  '2013': '^CSE[SW][0-9]{3}$',
};

// The start of a code that gives a level, as SQL reads it (levelStart).
export const levelCodePattern = '^F[0-9]{2}L[0-9]';

// Whether an entry of the generation (its code, such as 2023) may carry
// the code: one that gives a level, or the code of an older generation on
// an entry of that generation. curriculum-guards.ts states the same in SQL.
export const isEntryCode = (code: string, generation: string): boolean => {
  const pattern = generationCodePatterns[generation];
  return (
    codeLevel(code) !== null ||
    (pattern !== undefined && new RegExp(pattern, 'u').test(code))
  );
};
