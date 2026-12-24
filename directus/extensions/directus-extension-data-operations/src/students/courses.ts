// The courses a student took tell their study programme. The third digit of
// a six-digit index number is the programme (or its funding) the student
// enrolled in, and each year's codes take their own courses. Two students of
// one name who enrolled the same year almost always differ in it, so the
// course history of each account tells which of them it is. Pure: it
// imports nothing.

export type CourseExample = {
  readonly code: null | string;
  readonly courses: readonly number[];
  readonly year: null | number;
};

export type CourseProfiles = ReadonlyMap<string, CourseProfile>;

// The course counts of the students of one enrollment year and code.
type CourseProfile = {
  readonly counts: ReadonlyMap<number, number>;
  readonly students: number;
};

const sixDigits = /^\d{6}$/u;

// The programme code of an index number: its third digit when it has the
// six of the current numbering.
export const programmeCode = (index: string): null | string =>
  sixDigits.test(index) ? index.charAt(2) : null;

const profileKey = (year: number, code: string): string =>
  `${String(year)}/${code}`;

// The course counts of every enrollment year and code, from the students
// already linked to an account with a course history.
export const learnProfiles = (
  examples: readonly CourseExample[],
): CourseProfiles => {
  const profiles = new Map<
    string,
    { counts: Map<number, number>; students: number }
  >();
  for (const { code, courses, year } of examples) {
    if (code === null || year === null || courses.length === 0) {
      continue;
    }
    const key = profileKey(year, code);
    const profile = profiles.getOrInsertComputed(key, () => ({
      counts: new Map(),
      students: 0,
    }));
    profile.students += 1;
    const taken = new Set(courses);
    for (const course of taken) {
      profile.counts.set(course, (profile.counts.get(course) ?? 0) + 1);
    }
  }
  return profiles;
};

// How likely the courses are for a student of the year and code (a log
// likelihood, smoothed so an unseen course counts against without ruling
// out). Comparable only between assignments of the same accounts, so 0
// without a course history; null without a profile.
export const programmeScore = (
  profiles: CourseProfiles,
  student: Pick<CourseExample, 'code' | 'year'>,
  courses: readonly number[],
): null | number => {
  if (student.code === null || student.year === null) {
    return null;
  }
  const profile = profiles.get(profileKey(student.year, student.code));
  if (profile === undefined) {
    return null;
  }
  let score = 0;
  const taken = new Set(courses);
  for (const course of taken) {
    score += Math.log(
      ((profile.counts.get(course) ?? 0) + 0.5) / (profile.students + 1),
    );
  }
  return score;
};

// Every ordered choice of `size` of the items, for the few students and
// accounts of one name.
export const arrangements = <T>(items: readonly T[], size: number): T[][] =>
  size === 0
    ? [[]]
    : items.flatMap((item, index) =>
        arrangements(
          items.filter((_, other) => other !== index),
          size - 1,
        ).map((rest) => [item, ...rest]),
      );
