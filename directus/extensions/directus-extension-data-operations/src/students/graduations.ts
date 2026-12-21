// The bachelor's thesis of a student against the last year of an account's
// course history: most submit it in the year or two after their last
// course, and a student still taking courses has none yet. Learned from the
// students already linked, by enrollment year. Pure: it imports nothing.

export type Graduation = {
  // The last academic year (by its first year) of the course history.
  readonly lastYear: null | number;
  // The year of the bachelor's thesis; null without one.
  readonly thesisYear: null | number;
  readonly year: null | number;
};

// How many students share an enrollment year, a last year and a thesis year,
// and each of the first two alone.
export type Graduations = ReadonlyMap<string, number>;

// How many students' worth the thesis years of the whole enrollment year
// weigh against those of one last year.
const priorStudents = 3;

const keyOf = (...parts: ReadonlyArray<null | number | string>): string =>
  parts.map(String).join('/');

export const learnGraduations = (
  examples: readonly Graduation[],
): Graduations => {
  const counts = new Map<string, number>();
  for (const { lastYear, thesisYear, year } of examples) {
    if (year === null || lastYear === null) {
      continue;
    }
    for (const key of [
      keyOf(year),
      keyOf(year, 'thesis', thesisYear),
      keyOf(year, lastYear),
      keyOf(year, lastYear, thesisYear),
    ]) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
};

// How much likelier the student's thesis year (or having none) is for the
// account's last year than for any student of the enrollment year (a log
// likelihood ratio); 0 when nothing tells.
export const graduationScore = (
  graduations: Graduations,
  { lastYear, thesisYear, year }: Graduation,
): number => {
  if (year === null || lastYear === null) {
    return 0;
  }
  const count = (key: string): number => graduations.get(key) ?? 0;
  const usual =
    (count(keyOf(year, 'thesis', thesisYear)) + 0.5) / (count(keyOf(year)) + 1);
  const here =
    (count(keyOf(year, lastYear, thesisYear)) + priorStudents * usual) /
    (count(keyOf(year, lastYear)) + priorStudents);
  return Math.log(here / usual);
};
