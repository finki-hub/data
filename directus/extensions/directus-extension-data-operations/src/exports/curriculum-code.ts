// The curriculum level of a FINKI subject code, declared once: the digit
// after `F`, the two generation digits and `L` at the start of the code
// (F18L3W055 is level 3). Only that start is read: F18L3S07, with a
// two-digit serial, is level 3, and the generation digits are not compared
// with the entry's generation. courses.json publishes `<generation>-level`
// from it, and the database guard of curriculum-guards.ts refuses a
// non-empty code without that start unless it is a 2013 code on an entry of
// the 2013 generation (isEntryCode).

const levelStart = /^F\d{2}L(?<level>\d)/u;

// The level a code gives, or null for a null or empty code and for a code
// without the `F<yy>L<level>` start.
export const codeLevel = (code: null | string | undefined): null | number => {
  const level = levelStart.exec(code ?? '')?.groups?.['level'];
  return level === undefined ? null : Number(level);
};

// A 2013 subject code: CSEW505 (winter) or CSES813 (summer). Levels came
// with the 2018 accreditation, so such a code gives none.
const code2013 = /^CSE[SW]\d{3}$/u;

// Whether an entry of the generation (its code, such as 2023) may carry
// the code: one that gives a level, or a 2013 code on a 2013 entry.
// curriculum-guards.ts states the same in SQL; only its test calls this.
export const isEntryCode = (code: string, generation: string): boolean =>
  codeLevel(code) !== null || (generation === '2013' && code2013.test(code));
