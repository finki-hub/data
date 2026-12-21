import { z } from 'zod';

import { UnrecognizedPageError } from './html.js';
import { mentorsOf } from './parse.js';

// The doctoral dissertations of the faculty in the UKIM repository (DSpace),
// read by the faculty structure import from the search answers of its
// dissertation collections, and how they join doctoral_dissertations. Pure.

// A dissertation of the faculty as the repository records it.
export type RepositoryDissertation = {
  readonly abstract: null | string;
  // As the faculty writes a name: the given name first.
  readonly candidate: string;
  // The full text the repository serves, or null when it holds none.
  readonly document: null | string;
  readonly mentors: readonly string[];
  // The item's page in the repository.
  readonly repository: string;
  readonly title: string;
  readonly titleEn: null | string;
  readonly year: number;
};

// One page of a collection's search answer: the faculty's dissertations on
// it and how many pages the collection has.
export type RepositoryPage = {
  readonly dissertations: readonly RepositoryDissertation[];
  readonly pages: number;
};

const values = z.array(z.object({ value: z.string() }));

const bitstream = z.object({
  _links: z.object({ content: z.object({ href: z.string() }) }),
  name: z.string().nullable(),
});

const bundle = z.object({
  _embedded: z
    .object({
      bitstreams: z.object({
        _embedded: z.object({ bitstreams: z.array(bitstream) }),
      }),
    })
    .optional(),
  name: z.string(),
});

const item = z.object({
  _embedded: z
    .object({
      bundles: z.object({ _embedded: z.object({ bundles: z.array(bundle) }) }),
    })
    .optional(),
  handle: z.string().nullable(),
  metadata: z.record(z.string(), values),
});

const searchAnswer = z.object({
  _embedded: z.object({
    searchResult: z.object({
      _embedded: z.object({
        objects: z.array(
          z.object({ _embedded: z.object({ indexableObject: item }) }),
        ),
      }),
      page: z.object({ totalPages: z.number().int().nonnegative() }),
    }),
  }),
});

type Item = z.infer<typeof item>;

// How the repository names the faculty as a dissertation's publisher:
// "ФИНКИ, УКИМ, Скопје", "FINKI, UKIM, Skopje" or in full.
const facultyPublisher =
  /финки|finki|факултет за информатички науки|faculty of computer science and engineering/iu;
const thesisType = /thesis/iu;
// "Докторска дисертација одбранета во 2014 година на ..."
const defendedYear = /одбранета во (?<year>\d{4})/u;
const issuedYear = /^(?<year>\d{4})/u;
const mentorStart = /под (?:ко)?менторство на /u;
// The dashes the repository writes in "д–р".
const dashes = /[‐‑‒–—―]/gu;
const spaces = /\s+/gu;
const latinScript = /[a-z]/iu;
const cyrillicScript = /\p{Script=Cyrillic}/u;
const pdfName = /\.pdf$/iu;

// The Latin j the repository types inside Cyrillic names ("Траjанов"), as
// the Cyrillic letter, so the name matches staff and the faculty's spelling.
const cyrillicJ = (name: string): string =>
  cyrillicScript.test(name)
    ? name.replaceAll('j', 'ј').replaceAll('J', 'Ј')
    : name;

const all = (record: Item, key: string): string[] =>
  (record.metadata[key] ?? [])
    .map(({ value }) => value.replaceAll(spaces, ' ').trim())
    .filter((value) => value !== '');

const first = (record: Item, key: string): null | string =>
  all(record, key)[0] ?? null;

// "Ристеска Стојкоска, Билјана" is Билјана Ристеска Стојкоска.
const givenFirst = (author: string): string => {
  const comma = author.indexOf(',');
  return comma === -1
    ? author
    : `${author.slice(comma + 1).trim()} ${author.slice(0, comma).trim()}`.trim();
};

const yearOf = (record: Item): null | number => {
  const described = all(record, 'dc.description')
    .map((text) => defendedYear.exec(text)?.groups?.['year'])
    .find((found) => found !== undefined);
  const issued = issuedYear.exec(first(record, 'dc.date.issued') ?? '')
    ?.groups?.['year'];
  const year = described ?? issued;
  return year === undefined ? null : Number(year);
};

// The mentors the description names: "под менторство на проф. д–р Марјан
// Гушев".
const mentorsIn = (record: Item): string[] => {
  for (const text of all(record, 'dc.description')) {
    const found = mentorStart.exec(text.replaceAll(dashes, '-'));
    if (found !== null) {
      const rest = text
        .replaceAll(dashes, '-')
        .slice(found.index + found[0].length);
      return mentorsOf(rest.trim()).map(cyrillicJ);
    }
  }
  return [];
};

// The full text: the first PDF of the item's ORIGINAL bundle, or its first
// file when none is named as one.
const documentOf = (record: Item): null | string => {
  const files =
    record._embedded?.bundles._embedded.bundles.find(
      ({ name }) => name === 'ORIGINAL',
    )?._embedded?.bitstreams._embedded.bitstreams ?? [];
  const file =
    files.find(({ name }) => name !== null && pdfName.test(name)) ?? files[0];
  return file?._links.content.href ?? null;
};

// The English title: an alternative title in Latin script, when the title
// is not one already.
const englishTitle = (record: Item, title: string): null | string =>
  latinScript.test(title)
    ? null
    : (all(record, 'dc.title.alternative').find((alternative) =>
        latinScript.test(alternative),
      ) ?? null);

const dissertationOf = (
  site: string,
  record: Item,
): null | RepositoryDissertation => {
  const publisher = all(record, 'dc.publisher').join(' ');
  const author = first(record, 'dc.contributor.author');
  const title = first(record, 'dc.title');
  const year = yearOf(record);
  if (
    !facultyPublisher.test(publisher) ||
    all(record, 'dc.type').every((type) => !thesisType.test(type)) ||
    author === null ||
    title === null ||
    year === null ||
    record.handle === null
  ) {
    return null;
  }
  return {
    abstract: first(record, 'dc.description.abstract'),
    candidate: cyrillicJ(givenFirst(author)),
    document: documentOf(record),
    mentors: mentorsIn(record),
    repository: `${site}/handle/${record.handle}`,
    title,
    titleEn: englishTitle(record, title),
    year,
  };
};

// How many items one page of a search answer holds (the repository's
// maximum).
export const repositoryPageSize = 100;

// The address of a page of a collection's search answer, with each item's
// files.
export const repositoryPageUrl = (
  site: string,
  collection: string,
  page: number,
): string =>
  `${site}/server/api/discover/search/objects?${new URLSearchParams({
    dsoType: 'ITEM',
    embed: 'bundles/bitstreams',
    page: String(page),
    scope: collection,
    size: String(repositoryPageSize),
  }).toString()}`;

// A page of a collection's search answer: only the faculty's theses are
// kept, the collections hold every faculty's.
export const parseRepositoryPage = (
  site: string,
  answer: unknown,
): RepositoryPage => {
  const parsed = searchAnswer.safeParse(answer);
  if (!parsed.success) {
    throw new UnrecognizedPageError(
      'repository: not a search answer of the repository',
    );
  }
  const { searchResult } = parsed.data._embedded;
  return {
    dissertations: searchResult._embedded.objects.flatMap(
      ({ _embedded: { indexableObject } }) => {
        const found = dissertationOf(site, indexableObject);
        return found === null ? [] : [found];
      },
    ),
    pages: searchResult.page.totalPages,
  };
};

// Matching a dissertation of the repository to a row of the table.

// A row of doctoral_dissertations as the matching reads it.
export type StoredDissertation = {
  readonly id: number;
  readonly student_name: string;
  readonly title: null | string;
  readonly year: number;
};

// The Macedonian letters as Latin ones, and the lookalike Latin letters the
// repository mixes into Cyrillic words ("интеракциjа") left as they are, so
// one key compares names and titles written in either script.
const latin: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  ѓ: 'g',
  д: 'd',
  е: 'e',
  ж: 'z',
  з: 'z',
  ѕ: 'dz',
  и: 'i',
  ј: 'j',
  к: 'k',
  ќ: 'c',
  л: 'l',
  љ: 'lj',
  м: 'm',
  н: 'n',
  њ: 'nj',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'c',
  џ: 'dz',
  ш: 's',
};
// The spellings of one sound in Latin names: "Kjorveziroski", "Trojachanec".
const latinSpellings: ReadonlyArray<readonly [RegExp, string]> = [
  [/dzh/gu, 'dz'],
  [/gj/gu, 'g'],
  [/kj/gu, 'c'],
  [/ch/gu, 'c'],
  [/zh/gu, 'z'],
  [/sh/gu, 's'],
];
const nonLetters = /[^a-z]+/gu;
const cyrillicLetter = /\p{Script=Cyrillic}/gu;

const keyOf = (text: string): string => {
  let key = text
    .toLowerCase()
    .replaceAll(cyrillicLetter, (letter) => latin[letter] ?? letter);
  for (const [spelling, sound] of latinSpellings) {
    key = key.replaceAll(spelling, () => sound);
  }
  return key.replaceAll(nonLetters, ' ').trim();
};

// The words of a name long enough to tell people apart.
const nameWords = (name: string): Set<string> =>
  new Set(
    keyOf(name)
      .split(' ')
      .filter((word) => word.length > 2),
  );

const titleKey = (title: string): string => keyOf(title).replaceAll(' ', '');

// The same dissertation: defended within a year of each other, by a
// candidate with two name words in common ("Влаху-Ѓоргиевска" and "Влаху
// Ѓоргиевска, Елена") or under the same title (a candidate who changed
// surname).
const sameDissertation = (
  found: RepositoryDissertation,
  stored: StoredDissertation,
): boolean => {
  if (Math.abs(found.year - stored.year) > 1) {
    return false;
  }
  const words = nameWords(stored.student_name);
  const shared = [...nameWords(found.candidate)].filter((word) =>
    words.has(word),
  ).length;
  return (
    shared >= 2 ||
    (stored.title !== null &&
      titleKey(stored.title) !== '' &&
      titleKey(stored.title) === titleKey(found.title))
  );
};

// The fields a repository dissertation gives a row: its mentor linked to
// staff when exactly one of the mentors matches.
export type DissertationFields = {
  readonly abstract: null | string;
  readonly document: null | string;
  readonly mentor: null | number;
  readonly mentor_name: null | string;
  readonly repository: string;
  readonly title: string;
  readonly title_en: null | string;
};

export type DissertationPlan = {
  // The rows to fill: each empty field takes the repository's value.
  readonly fill: ReadonlyArray<DissertationFields & { readonly id: number }>;
  // The dissertations the table does not have, defended in `presented`
  // (the year: the repository gives no day).
  readonly insert: ReadonlyArray<
    DissertationFields & {
      readonly candidate: string;
      readonly presented: string;
      readonly year: number;
    }
  >;
};

// The repository's dissertations joined to the table: one a row already
// holds fills that row's empty fields, any other is added once. A
// dissertation two stored rows could both be is left alone.
export const planDissertations = (
  found: readonly RepositoryDissertation[],
  stored: readonly StoredDissertation[],
  mentorOf: (name: string) => null | number,
): DissertationPlan => {
  const fill: Array<DissertationPlan['fill'][number]> = [];
  const insert: Array<DissertationPlan['insert'][number]> = [];
  const filled = new Set<number>();
  // The dissertations added so far, as rows: one the repository holds twice
  // is added once.
  const added: StoredDissertation[] = [];
  for (const dissertation of found) {
    const linked = new Set(
      dissertation.mentors.flatMap((name) => {
        const id = mentorOf(name);
        return id === null ? [] : [id];
      }),
    );
    const fields: DissertationFields = {
      abstract: dissertation.abstract,
      document: dissertation.document,
      mentor: linked.size === 1 ? ([...linked][0] ?? null) : null,
      mentor_name:
        dissertation.mentors.length === 0
          ? null
          : dissertation.mentors.join(', '),
      repository: dissertation.repository,
      title: dissertation.title,
      title_en: dissertation.titleEn,
    };
    const matches = stored.filter((candidate) =>
      sameDissertation(dissertation, candidate),
    );
    const [match] = matches;
    if (matches.length > 1) {
      continue;
    }
    if (match !== undefined) {
      if (!filled.has(match.id)) {
        filled.add(match.id);
        fill.push({ ...fields, id: match.id });
      }
      continue;
    }
    if (added.some((earlier) => sameDissertation(dissertation, earlier))) {
      continue;
    }
    added.push({
      id: 0,
      student_name: dissertation.candidate,
      title: dissertation.title,
      year: dissertation.year,
    });
    insert.push({
      ...fields,
      candidate: dissertation.candidate,
      presented: String(dissertation.year),
      year: dissertation.year,
    });
  }
  return { fill, insert };
};
