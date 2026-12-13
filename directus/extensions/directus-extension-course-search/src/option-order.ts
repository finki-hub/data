// The order of the course picker's options: the newest academic year first,
// alphabetical within a year, and a course whose label names no year (a
// standing course such as ФИНКИ) after every dated one.

const macedonianCollator = new Intl.Collator('mk');

// A label names its academic year by the year it starts in: "2025/2026",
// "2025-2026", "20252026", "Fall 2015" or a short "25-26" or "24/25". A pair
// of consecutive years wins over a lone year, which may be a version
// ("SQL Server 2014 - 2017/2018/Z").
const yearPairs =
  /(?<!\d)(?<start>(?:19|20)\d{2})(?=\s*(?:[/-]\s*)?(?<end>(?:19|20)\d{2})(?!\d))/gu;
const loneYear = /(?<!\d)(?:19|20)\d{2}(?!\d)/u;
const shortYears = /(?<!\d)(?<start>\d{2})\s*[/-]\s*(?<end>\d{2})(?!\d)/u;

const academicYear = (label: string): null | number => {
  for (const pair of label.matchAll(yearPairs)) {
    const start = Number(pair.groups?.['start']);
    if (Number(pair.groups?.['end']) === start + 1) return start;
  }
  return null;
};

export const labelYear = (label: string): null | number => {
  const pair = academicYear(label);
  if (pair !== null) return pair;
  const lone = loneYear.exec(label);
  if (lone) return Number(lone[0]);
  const short = shortYears.exec(label);
  if (!short) return null;
  const start = Number(short.groups?.['start']);
  return Number(short.groups?.['end']) === (start + 1) % 100
    ? 2_000 + start
    : null;
};

export const newestFirst = (labels: Iterable<string>): string[] =>
  [...labels]
    .map((label) => ({ label, year: labelYear(label) }))
    .sort(
      (left, right) =>
        (right.year ?? -1) - (left.year ?? -1) ||
        macedonianCollator.compare(left.label, right.label),
    )
    .map(({ label }) => label);
