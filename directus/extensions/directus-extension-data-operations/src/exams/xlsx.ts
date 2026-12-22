import { inflateRawSync } from 'node:zlib';

// Just enough of an Excel (.xlsx) reader for the exam schedules: the
// sheets in workbook order, each with its cell values and merged ranges.
// An .xlsx file is a zip archive of XML parts; this reads the stored and
// deflated entries of a plain (not zip64) archive with node:zlib.

export type CellValue = number | string;

export type MergedRange = {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
};

export type Sheet = {
  // Keyed by cellKey(row, column), both counted from 1.
  readonly cells: ReadonlyMap<string, CellValue>;
  readonly merges: readonly MergedRange[];
  readonly name: string;
};

const largestEntry = 64 * 1_024 * 1_024;
const largestWorkbook = 128 * 1_024 * 1_024;

export class XlsxError extends Error {
  public override readonly name = 'XlsxError';
}

export const cellKey = (row: number, column: number): string =>
  `${String(row)}:${String(column)}`;

const endOfDirectory = 0x06_05_4b_50;
const directoryEntry = 0x02_01_4b_50;
const localHeader = 0x04_03_4b_50;

// Where the end-of-directory record starts: the last one in the archive.
const endOf = (archive: Buffer): number => {
  for (let position = archive.length - 22; position >= 0; position -= 1) {
    if (archive.readUInt32LE(position) === endOfDirectory) {
      return position;
    }
  }
  throw new XlsxError('not a zip archive');
};

// The content of the entry whose local header is at `offset`.
const entryContent = (
  archive: Buffer,
  offset: number,
  entry: {
    readonly method: number;
    readonly name: string;
    readonly size: number;
  },
): Buffer => {
  if (archive.readUInt32LE(offset) !== localHeader) {
    throw new XlsxError(`broken zip entry ${entry.name}`);
  }
  const start =
    offset +
    30 +
    archive.readUInt16LE(offset + 26) +
    archive.readUInt16LE(offset + 28);
  const data = archive.subarray(start, start + entry.size);
  if (entry.method === 0) {
    return data;
  }
  if (entry.method === 8) {
    // A schedule's sheet is well under 64 MB inflated; a larger entry is
    // refused rather than read into memory.
    return inflateRawSync(data, { maxOutputLength: largestEntry });
  }
  throw new XlsxError(`zip entry ${entry.name}: unsupported compression`);
};

// The archive's entries by name, read lazily.
const zipEntries = (archive: Buffer): ReadonlyMap<string, () => Buffer> => {
  const end = endOf(archive);
  const count = archive.readUInt16LE(end + 10);
  const entries = new Map<string, () => Buffer>();
  let at = archive.readUInt32LE(end + 16);
  for (let index = 0; index < count; index += 1) {
    if (archive.readUInt32LE(at) !== directoryEntry) {
      throw new XlsxError('broken zip directory');
    }
    const nameLength = archive.readUInt16LE(at + 28);
    const entry = {
      method: archive.readUInt16LE(at + 10),
      name: archive.toString('utf8', at + 46, at + 46 + nameLength),
      size: archive.readUInt32LE(at + 20),
    };
    const offset = archive.readUInt32LE(at + 42);
    entries.set(entry.name, () => entryContent(archive, offset, entry));
    at +=
      46 +
      nameLength +
      archive.readUInt16LE(at + 30) +
      archive.readUInt16LE(at + 32);
  }
  return entries;
};

const entities: Readonly<Record<string, string>> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  quot: '"',
};

const entityPattern = /&(?<name>#x[0-9a-f]+|#\d+|[a-z]+);/giu;

const unescapeXml = (text: string): string =>
  text.replaceAll(entityPattern, (whole, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X')) {
      return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    }
    if (name.startsWith('#')) {
      return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    }
    return entities[name] ?? whole;
  });

const textRunPattern = /<t(?:\s[^>]*)?>(?<text>[\s\S]*?)<\/t>/gu;
const phoneticPattern = /<rPh\b[\s\S]*?<\/rPh>/gu;

// The text of a shared or inline string: its runs joined, phonetic hints
// left out.
const stringText = (xml: string): string =>
  unescapeXml(
    xml
      .replaceAll(phoneticPattern, '')
      .matchAll(textRunPattern)
      .map((match) => match.groups?.['text'] ?? '')
      .toArray()
      .join(''),
  );

const sharedStringPattern = /<si>(?<body>[\s\S]*?)<\/si>/gu;

const sharedStrings = (xml: string | undefined): string[] =>
  xml === undefined
    ? []
    : xml
        .matchAll(sharedStringPattern)
        .map((match) => stringText(match.groups?.['body'] ?? ''))
        .toArray();

const attributePattern = /(?<![\w:])(?<name>[\w:]+)="(?<value>[^"]*)"/gu;

// The attributes of a tag, by name.
const attributesOf = (tag: string): ReadonlyMap<string, string> =>
  new Map(
    tag
      .matchAll(attributePattern)
      .map(
        (match) =>
          [
            match.groups?.['name'] ?? '',
            match.groups?.['value'] ?? '',
          ] as const,
      ),
  );

const referencePattern = /^(?<letters>[A-Z]+)(?<row>\d+)$/u;

// A cell reference ("AB12") as its row and column, both counted from 1.
export const parseReference = (
  reference: string,
): { readonly column: number; readonly row: number } => {
  const groups = referencePattern.exec(reference)?.groups;
  if (groups === undefined) {
    throw new XlsxError(`bad cell reference ${reference}`);
  }
  const letters = groups['letters'] ?? '';
  let column = 0;
  for (const letter of letters) {
    column = column * 26 + (letter.codePointAt(0) ?? 64) - 64;
  }
  const row = Number(groups['row']);
  // Excel's own limits: a reference past them is no workbook's, and its
  // ranges would take the parser that long to walk.
  if (column > 16_384 || row > 1_048_576) {
    throw new XlsxError(`cell reference ${reference} is out of range`);
  }
  return { column, row };
};

const cellPattern =
  /<c\b(?<attributes>[^>]*?)(?:\/>|>(?<body>[\s\S]*?)<\/c>)/gu;
const valuePattern = /<v>(?<value>[\s\S]*?)<\/v>/u;
const mergePattern = /<mergeCell\s+ref="(?<from>[A-Z]+\d+):(?<to>[A-Z]+\d+)"/gu;

// A cell's text: its shared, inline or written string, or its number as
// written. An error ("#N/A") is no text.
const cellText = (
  type: string | undefined,
  body: string,
  strings: readonly string[],
): string | undefined => {
  if (type === 'e') {
    return undefined;
  }
  if (type === 'inlineStr') {
    return stringText(body);
  }
  const raw = valuePattern.exec(body)?.groups?.['value'];
  if (raw === undefined) {
    return undefined;
  }
  if (type === 's') {
    return strings[Number(raw)];
  }
  return unescapeXml(raw);
};

// A cell as a number when Excel stores one, else as its text.
const cellValue = (
  type: string | undefined,
  body: string,
  strings: readonly string[],
): CellValue | undefined => {
  const text = cellText(type, body, strings);
  const numeric = (type === undefined || type === 'n') && text !== undefined;
  const number = numeric ? Number(text) : NaN;
  return Number.isFinite(number) ? number : text;
};

const sheetOf = (
  name: string,
  xml: string,
  strings: readonly string[],
): Sheet => {
  const cells = new Map<string, CellValue>();
  for (const match of xml.matchAll(cellPattern)) {
    const attributes = attributesOf(match.groups?.['attributes'] ?? '');
    const reference = attributes.get('r');
    const value =
      reference === undefined
        ? undefined
        : cellValue(attributes.get('t'), match.groups?.['body'] ?? '', strings);
    if (reference === undefined || value === undefined || value === '') {
      continue;
    }
    const { column, row } = parseReference(reference);
    cells.set(cellKey(row, column), value);
  }
  const merges = xml
    .matchAll(mergePattern)
    .map((match) => {
      const from = parseReference(match.groups?.['from'] ?? '');
      const to = parseReference(match.groups?.['to'] ?? '');
      return {
        bottom: Math.max(from.row, to.row),
        left: Math.min(from.column, to.column),
        right: Math.max(from.column, to.column),
        top: Math.min(from.row, to.row),
      };
    })
    .toArray();
  return { cells, merges, name };
};

const sheetPattern = /<sheet\b(?<attributes>[^>]*)>/gu;
const hiddenStates: ReadonlySet<string> = new Set(['hidden', 'veryHidden']);
const relationshipPattern = /<Relationship\b(?<attributes>[^>]*)>/gu;

// The part a workbook relationship target names, relative to xl/.
const partOf = (target: string): string =>
  target.startsWith('/') ? target.slice(1) : `xl/${target}`;

// The visible sheets of an .xlsx file in workbook order. A hidden one is a
// leftover: a session's file can still hold the days of the session before.
export const readXlsx = (content: Uint8Array): Sheet[] => {
  const entries = zipEntries(Buffer.from(content));
  // The parts read, inflated, stay within a budget: a small archive of many
  // large parts is refused rather than read into memory.
  let inflated = 0;
  const text = (name: string): string | undefined => {
    const part = entries.get(name)?.();
    if (part === undefined) {
      return undefined;
    }
    inflated += part.byteLength;
    if (inflated > largestWorkbook) {
      throw new XlsxError('the workbook is larger than 128 MB inflated');
    }
    return part.toString('utf8');
  };
  const workbook = text('xl/workbook.xml');
  const relationships = text('xl/_rels/workbook.xml.rels');
  if (workbook === undefined || relationships === undefined) {
    throw new XlsxError('not an Excel workbook');
  }
  const targets = new Map(
    relationships.matchAll(relationshipPattern).flatMap((match) => {
      const attributes = attributesOf(match.groups?.['attributes'] ?? '');
      const id = attributes.get('Id');
      const target = attributes.get('Target');
      return id === undefined || target === undefined
        ? []
        : [[id, partOf(target)] as const];
    }),
  );
  const strings = sharedStrings(text('xl/sharedStrings.xml'));
  return workbook
    .matchAll(sheetPattern)
    .flatMap((match) => {
      const attributes = attributesOf(match.groups?.['attributes'] ?? '');
      if (hiddenStates.has(attributes.get('state') ?? '')) {
        return [];
      }
      const name = unescapeXml(attributes.get('name') ?? '');
      const part = targets.get(attributes.get('r:id') ?? '');
      const xml = part === undefined ? undefined : text(part);
      // A sheet the workbook lists but does not hold is a broken file, not
      // one sheet fewer.
      if (xml === undefined) {
        throw new XlsxError(`sheet ${name} is missing`);
      }
      return [sheetOf(name, xml, strings)];
    })
    .toArray();
};
