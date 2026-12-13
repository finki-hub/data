// The order of the course picker's options: the newest academic year first,
// alphabetical within a year, and a course whose label names no year (a
// standing course such as ФИНКИ) after every dated one.

const macedonianCollator = new Intl.Collator('mk');

// A label names its academic year by the year it starts in: "2025/2026",
// "2025-2026", "20252026", "Fall 2015" or a short "25-26" or "24/25".
const fullYear = /(?:19|20)\d{2}/u;
const shortYears = /(?<!\d)(?<start>\d{2})\s*[/-]\s*(?<end>\d{2})(?!\d)/u;

export const labelYear = (label: string): null | number => {
  const full = fullYear.exec(label);
  if (full) return Number(full[0]);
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
