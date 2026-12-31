// The vocabulary of the master's thesis students, declared once: the data
// model (src/data-model/student-collections.ts), the matcher and Needs
// attention read it from here. Pure: it imports nothing.

// How a thesis's student was found: by the index number the thesis gives,
// set by hand, the only student of the name whose index year fits the
// thesis, the one of several who took master's courses before the
// defence, the one of several left once their own bachelor's theses, or
// a master's thesis they already defended, rule the others out, the one of several whose bachelor's thesis had the
// mentor (a hint), the one of the name who holds the thesis's degree (a
// master's index number, or not one), the only student of the name who enrolled before it,
// or the only student with a similar name whose year fits or who enrolled
// before it.
export const thesisStudentMethods = [
  'index',
  'manual',
  'name_and_year',
  'name_and_courses',
  'name_and_theses',
  'name_and_mentor',
  'name_and_degree',
  'name',
  'similar_name',
] as const;

// Why a thesis has no student: marked by hand, several students fit it
// (Needs attention lists these), or no student carries the name.
export const thesisStudentStates = [
  ...thesisStudentMethods,
  'manual_none',
  'ambiguous',
  'no_student',
] as const;

export type ThesisStudentState = (typeof thesisStudentStates)[number];

// The matches that are only hints: likely, not sure enough to say a student
// has defended, nor to publish their index number.
export const thesisStudentHints = [
  'name_and_mentor',
  'similar_name',
] as const satisfies readonly ThesisStudentState[];
