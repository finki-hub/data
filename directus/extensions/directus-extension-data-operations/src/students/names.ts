// Names as the student and thesis matchers compare them. Pure: it imports
// nothing.

// The Latin spelling of Macedonian names, longest first.
const latinDigraphs: ReadonlyArray<readonly [string, string]> = [
  ['dzh', 'џ'],
  ['dž', 'џ'],
  ['gj', 'ѓ'],
  ['kj', 'ќ'],
  ['lj', 'љ'],
  ['nj', 'њ'],
  ['dz', 'ѕ'],
  ['zh', 'ж'],
  ['ch', 'ч'],
  ['sh', 'ш'],
];

const latinLetters: Readonly<Record<string, string>> = {
  a: 'а',
  b: 'б',
  c: 'ц',
  ć: 'ќ',
  č: 'ч',
  d: 'д',
  đ: 'ѓ',
  e: 'е',
  f: 'ф',
  g: 'г',
  h: 'х',
  i: 'и',
  j: 'ј',
  k: 'к',
  l: 'л',
  m: 'м',
  n: 'н',
  o: 'о',
  p: 'п',
  q: 'к',
  r: 'р',
  s: 'с',
  š: 'ш',
  t: 'т',
  u: 'у',
  v: 'в',
  w: 'в',
  x: 'кс',
  y: 'ј',
  z: 'з',
  ž: 'ж',
};

// The letters a typist swaps for their plain neighbour.
const looseLetters: Readonly<Record<string, string>> = {
  ѓ: 'г',
  ѕ: 'з',
  ќ: 'к',
  љ: 'л',
  њ: 'н',
};

const separators = /[-‐–.,\s]+/u;

export const byText = (a: string, b: string): number => a.localeCompare(b);

const letters = (word: string): string[] => Array.from(word);

const transliterate = (word: string): string => {
  let text = word;
  for (const [latin, cyrillic] of latinDigraphs) {
    text = text.split(latin).join(cyrillic);
  }
  return letters(text)
    .map((letter) => latinLetters[letter] ?? letter)
    .join('');
};

// A name's words: lowercased, in Cyrillic, hyphens and dots as spaces.
export const nameWords = (name: string): string[] =>
  name
    .toLowerCase()
    .normalize('NFC')
    .split(separators)
    .filter((word) => word !== '')
    .map(transliterate);

export const keyOf = (words: readonly string[]): string =>
  words.toSorted(byText).join(' ');

// The key two spellings of one name share: its words in any order.
export const nameKey = (name: string): string => keyOf(nameWords(name));

export const looseWord = (word: string): string =>
  letters(word)
    .map((letter) => looseLetters[letter] ?? letter)
    .join('');

// The edit distance of a and b.
const editDistance = (a: string, b: string): number => {
  const left = letters(a);
  const right = letters(b);
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (const [row, letter] of left.entries()) {
    const current = [row + 1];
    for (const [column, other] of right.entries()) {
      current.push(
        Math.min(
          (previous[column + 1] ?? 0) + 1,
          (current[column] ?? 0) + 1,
          (previous[column] ?? 0) + (letter === other ? 0 : 1),
        ),
      );
    }
    previous = current;
  }
  return previous[right.length] ?? 0;
};

// One name holding all of the other's words (a second first name or
// surname), the shorter of at least two words.
const holdsWords = (
  left: readonly string[],
  right: readonly string[],
): boolean => {
  const [shorter, longer] =
    left.length <= right.length ? [left, right] : [right, left];
  return (
    shorter.length >= 2 &&
    shorter.length < longer.length &&
    shorter.every((word) => longer.includes(word))
  );
};

// The same words but one, off by a typo: one letter in a word of four to
// six letters, two in a longer one.
const oneTypo = (
  left: readonly string[],
  right: readonly string[],
): boolean => {
  if (left.length !== right.length || left.length < 2) {
    return false;
  }
  const leftOnly = left.filter((word) => !right.includes(word));
  const rightOnly = right.filter((word) => !left.includes(word));
  const [one] = leftOnly;
  const [other] = rightOnly;
  if (
    leftOnly.length !== 1 ||
    rightOnly.length !== 1 ||
    one === undefined ||
    other === undefined
  ) {
    return false;
  }
  const shortest = Math.min(one.length, other.length);
  return shortest >= 4 && editDistance(one, other) <= (shortest >= 7 ? 2 : 1);
};

// Two different names that may still be one person's: the same words but
// for spelling (ѓ/г, ќ/к, љ/л...), one name holding the other's words,
// or one word off by a typo.
export const similarNames = (
  a: readonly string[],
  b: readonly string[],
): boolean => {
  const left = a.map(looseWord).toSorted(byText);
  const right = b.map(looseWord).toSorted(byText);
  return (
    left.join(' ') === right.join(' ') ||
    holdsWords(left, right) ||
    oneTypo(left, right)
  );
};
