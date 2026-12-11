// The teaching values of courses.json, declared once: a course's status,
// the roles of its staff links, the texts a status publishes in place of
// names, and the separator between names. The data model
// (src/data-model/content-collections.ts), the workbook import
// (src/import/teaching-cells.ts) and the projection (course-values.ts)
// read them from here. Pure: it imports nothing.

// Active publishes names from the course's staff links. All professors
// publishes its text as professors; assistants still come from the links.
// Whether a course can still be enrolled is not a status: it follows from
// its accreditation and semester (availability.ts).
export const courseStatuses = ['active', 'all_professors'] as const;

export type CourseStatus = (typeof courseStatuses)[number];

export const assignmentRoles = ['professor', 'assistant'] as const;

export type AssignmentRole = (typeof assignmentRoles)[number];

// The published text of the status that replaces professor names.
export const teachingTexts = {
  allProfessors: 'Сите професори',
} as const;

// The names of one role are published one per line.
export const labelSeparator = '\n';

// The names in the order given (drag order), or null without a name.
const namesText = (names: readonly string[]): null | string =>
  names.length === 0 ? null : names.join(labelSeparator);

// professors: the text of All professors whatever the links are, else the
// professor names; null for an Active course without one.
export const professorsText = (
  status: CourseStatus,
  names: readonly string[],
): null | string =>
  status === 'all_professors' ? teachingTexts.allProfessors : namesText(names);

// assistants: the assistant names; null without one, so the key is left
// out.
export const assistantsText = (names: readonly string[]): null | string =>
  namesText(names);
