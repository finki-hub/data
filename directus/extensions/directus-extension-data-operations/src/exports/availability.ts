// When a course of an accreditation can be enrolled and passed, by
// FINKI's rule: a course is activated when the accreditation's first
// generation of students reaches the study year that recommends it, and
// deactivated eight years later. A winter (odd semester) course can be
// passed until the September exam session of its last year, a summer
// (even semester) one until the January session after it. The 2018
// accreditation's first-year courses: winter ones until September 2026,
// summer ones until January 2027. Pure: dates are YYYY-MM-DD texts, which
// compare in date order.

export type StudyWindow = {
  // The first day of the academic year that activates the course.
  readonly from: string;
  // The last day of the exam session that ends it.
  readonly until: string;
};

// The window of a course of the accreditation (its year, 2018) recommended
// in the semester (1 to 8).
export const studyWindow = (
  accreditation: number,
  semester: number,
): StudyWindow => {
  const start = accreditation + Math.ceil(semester / 2) - 1;
  return {
    from: `${String(start)}-10-01`,
    until:
      semester % 2 === 1
        ? `${String(start + 8)}-09-30`
        : `${String(start + 9)}-01-31`,
  };
};

// The window of the whole accreditation, from its first semester's
// activation to its last semester's end: what a course without a
// recommended semester is judged by.
export const accreditationWindow = (accreditation: number): StudyWindow => ({
  from: studyWindow(accreditation, 1).from,
  until: studyWindow(accreditation, 8).until,
});

export const isOpen = (window: StudyWindow, today: string): boolean =>
  window.from <= today && today <= window.until;

const skopjeDate = new Intl.DateTimeFormat('en-CA', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'Europe/Skopje',
  year: 'numeric',
});

// Today in Skopje, YYYY-MM-DD.
export const skopjeToday = (now: number = Date.now()): string =>
  skopjeDate.format(now);
