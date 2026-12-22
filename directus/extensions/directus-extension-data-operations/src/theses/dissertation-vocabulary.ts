// The vocabulary of the doctoral dissertation students, declared once: the
// data model (src/data-model/student-collections.ts) and the matcher read
// it from here. Pure: it imports nothing.

// How a dissertation's student was found: the doctoral student of the
// name, the only doctoral student of a similar name, or, without one, the
// master's student of the name.
export const dissertationStudentMethods = [
  'doctoral_student',
  'similar_name',
  'master_student',
] as const;

// Why a dissertation has no student: several students fit it, or none.
export const dissertationStudentStates = [
  ...dissertationStudentMethods,
  'ambiguous',
  'no_student',
] as const;

export type DissertationStudentState =
  (typeof dissertationStudentStates)[number];
