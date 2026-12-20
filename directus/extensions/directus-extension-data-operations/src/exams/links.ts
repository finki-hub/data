// The canonical link of each exam session: /exam-sessions/<slug>, where
// the slug is the session's name in Latin letters ("2025/2026 Летен - Прв"
// is 2025-2026-leten-prv). The link follows the session, not its file, so
// it keeps working when the schedule file is replaced.

// The folder of the public schedule files: the only files the public
// policy reads (src/data-model/access.ts) and so the only ones linked.
export const examScheduleFolder = 'Exam sessions';

// Macedonian Cyrillic in Latin letters, by the official romanisation
// written in ASCII.
const latin: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  ѓ: 'gj',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  ѕ: 'dz',
  и: 'i',
  й: 'j',
  ј: 'j',
  к: 'k',
  ќ: 'kj',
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
  ч: 'ch',
  џ: 'dzh',
  ш: 'sh',
};

const cyrillic = /\p{Script=Cyrillic}/gu;
const notSlug = /[^a-z0-9]+/u;

// Runs of anything but Latin letters and digits become one dash.
export const sessionSlug = (name: string): string =>
  name
    .normalize('NFC')
    .toLowerCase()
    .replaceAll(cyrillic, (character) => latin[character] ?? '')
    .split(notSlug)
    .filter(Boolean)
    .join('-');

export type SessionLink = {
  readonly asset: string;
  // The schedule file's name, such as jun_2025_2026.xlsx: its extension
  // tells a consumer whether it is a PDF or a spreadsheet.
  readonly filename: string;
  readonly name: string;
  readonly slug: string;
};

export type SessionRow = {
  readonly file: null | {
    readonly filename_download: string;
    readonly id: string;
  };
  readonly id: number;
  readonly name: string;
};

// Every session with a public file, by slug. Rows are taken in id order:
// two names with the same slug keep the first row's slug, and a later one
// gets its id appended (again, while that is taken too), so adding a
// session never moves an existing link. Renaming a session changes its
// slug, and so its link.
export const sessionLinks = (
  rows: readonly SessionRow[],
): ReadonlyMap<string, SessionLink> => {
  const links = new Map<string, SessionLink>();
  const inIdOrder = rows.toSorted((left, right) => left.id - right.id);
  for (const row of inIdOrder) {
    if (row.file === null) {
      continue;
    }
    let slug = sessionSlug(row.name) || String(row.id);
    while (links.has(slug)) {
      slug = `${slug}-${String(row.id)}`;
    }
    links.set(slug, {
      asset: `/assets/${row.file.id}/${encodeURIComponent(row.file.filename_download)}`,
      filename: row.file.filename_download,
      name: row.name,
      slug,
    });
  }
  return links;
};
