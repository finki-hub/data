import type { Domain } from './domains.js';

// The role of every collection of the relational model, declared once.
// The source-invalidation migration is generated from the sources below;
// the excluded tables, the write guards of the schema-constraints
// migration and their Directus hooks are read from the other roles. It
// stays in code: an editable row could drop a trigger or open a guard.
export const collectionRoleNames = [
  'content',
  'source',
  'derived',
  'candidate',
  'staging',
  'status',
] as const;

export type CollectionDeclaration =
  | BookkeepingDeclaration
  | ContentDeclaration
  | GuardedDeclaration
  | SourceDeclaration;

// An UPDATE that names the column marks these domains on top of the
// table's own, through a statement trigger of this name on the column.
export type ColumnRefinement = {
  readonly domains: DomainList;
  readonly trigger: string;
};

// An editable table nothing is derived from: its statements mark no
// domain, so it carries no trigger.
export type ContentDeclaration = {
  readonly collection: string;
  readonly role: 'content';
};

export type GuardedDeclaration = {
  readonly collection: string;
  readonly guard: WriteGuard;
  readonly role: 'candidate' | 'derived' | 'staging';
};

// An editable source table: every statement on it marks `invalidates`
// inside its own transaction. `onDelete` adds domains for a DELETE or
// TRUNCATE, `columns` for an UPDATE naming a column, and `why` explains
// those refinements in the generated SQL.
// The trigger function lists a table whose domains differ from the
// default in registry order; `caseLast` lists it after the others. The
// arms name one table each, so their order changes nothing but the text.
export type SourceDeclaration = {
  readonly caseLast?: true;
  readonly collection: string;
  readonly columns?: Readonly<Record<string, ColumnRefinement>>;
  readonly invalidates: DomainList;
  readonly onDelete?: DomainList;
  readonly role: 'source';
  readonly why?: string;
};

type BookkeepingDeclaration = {
  readonly collection: string;
  readonly role: 'status';
};

// A list of domains a statement marks, never empty: an empty list would
// generate an untyped ARRAY[], which PostgreSQL cannot plan. The trigger
// function is planned lazily, so the migration would still apply and the
// first statement on the source would fail instead.
type DomainList = readonly [Domain, ...Domain[]];

// A table only its own writer changes. The database guard refuses every
// other statement unless the writer opened it for its transaction with the
// setting finki_hub.<writer>, or a foreign key cascade writes it. A writer
// of several tables opens them all with its one setting. The refusal names
// the writer (`writtenBy`); its HINT states where the rows come from
// (`hint`).
type WriteGuard = {
  readonly hint: string;
  readonly writer: string;
  readonly writtenBy: string;
};

const content = <const Collection extends string>(collection: Collection) =>
  ({ collection, role: 'content' }) as const;

// A table of the timetable import, which opens all six with one setting.
const timetableDerived = <const Collection extends string>(
  collection: Collection,
) =>
  ({
    collection,
    guard: {
      hint: 'Source: timetables-api.finki-hub.com, courses, staff, rooms, course_aliases, staff_aliases, timetable_staff_names, room_aliases; rebuilt by: Data / Import timetables',
      writer: 'timetable_writer',
      writtenBy: 'timetable import',
    },
    role: 'derived',
  }) as const;

const thesisWriter = 'thesis import';

// A table of the thesis import, which opens all five with one setting.
const thesisDerived = <const Collection extends string>(
  collection: Collection,
) =>
  ({
    collection,
    guard: {
      hint: 'Source: bachelors-api and masters-api.finki-hub.com, staff, staff_aliases; rebuilt by: Data / Import theses',
      writer: 'thesis_writer',
      writtenBy: thesisWriter,
    },
    role: 'derived',
  }) as const;

// A table of the faculty structure import, which opens all of them with
// one setting.
const facultyDerived = <const Collection extends string>(
  collection: Collection,
) =>
  ({
    collection,
    guard: {
      hint: 'Source: the structure, academic calendar and staff pages of finki.ukim.mk, the partners portal, the projects and allocation sites, staff, courses, course_aliases; rebuilt by: Data / Import faculty structure',
      writer: 'faculty_writer',
      writtenBy: 'faculty structure import',
    },
    role: 'derived',
  }) as const;

// A table of the exam schedule import, which opens both with one setting.
const examDerived = <const Collection extends string>(collection: Collection) =>
  ({
    collection,
    guard: {
      hint: 'Source: the Excel files of exam_sessions, courses, course_aliases, rooms, room_aliases; rebuilt by: Data / Import exam schedules',
      writer: 'exam_writer',
      writtenBy: 'exam schedule import',
    },
    role: 'derived',
  }) as const;

// Sources in the order their triggers are installed, then the others.
const collectionRoles = [
  // Every course is counted in every academic year.
  {
    collection: 'courses',
    invalidates: ['enrollments'],
    role: 'source',
  },
  content('staff'),
  content('rooms'),
  content('students'),
  content('curriculum_entries'),
  content('course_curricula'),
  content('curriculum_generations'),
  content('study_programs'),
  content('curriculum_entry_program_states'),
  content('teaching_assignments'),
  content('student_council'),
  content('course_equivalencies'),
  content('course_equivalency_members'),
  content('discord_channels'),
  content('discord_channel_courses'),
  content('deans_office'),
  content('exam_sessions'),
  content('anto_quotes'),
  content('course_aliases'),
  content('staff_aliases'),
  content('timetable_staff_names'),
  content('staff_openalex_profiles'),
  content('room_aliases'),
  content('moodle_left_uncounted'),
  content('degree_programs'),
  content('degree_program_courses'),
  content('degree_program_slots'),
  content('course_accreditation_staff'),
  content('doctoral_dissertations'),
  content('student_moodle_overrides'),
  content('master_thesis_student_overrides'),
  content('bachelor_thesis_student_overrides'),
  {
    caseLast: true,
    collection: 'academic_years',
    invalidates: ['enrollments'],
    role: 'source',
  },
  {
    collection: 'moodle_users',
    invalidates: ['history_index', 'enrollments'],
    role: 'source',
  },
  {
    collection: 'moodle_course_entries',
    columns: {
      label: {
        domains: ['history_index'],
        trigger: 'finki_hub_entry_label_invalidation',
      },
    },
    invalidates: ['enrollments'],
    onDelete: ['history_index'],
    role: 'source',
    why: 'Deleting a history entry cascades its memberships away, and a label edited by hand (the label belongs to the index writer, which only inserts entries) no longer names the lines its memberships came from: either way the derived index no longer matches the raw histories until it is rebuilt. The label case arrives through the column trigger below.',
  },
  {
    collection: 'moodle_course_mappings',
    invalidates: ['enrollments'],
    role: 'source',
  },
  {
    collection: 'moodle_pattern_mappings',
    invalidates: ['enrollments'],
    role: 'source',
  },
  {
    collection: 'moodle_history_memberships',
    guard: {
      hint: 'Source: moodle_users.Courses, moodle_course_entries, moodle_course_mappings; rebuilt by: Data / Process pending',
      writer: 'history_writer',
      writtenBy: 'history index run',
    },
    role: 'derived',
  },
  {
    collection: 'course_enrollments',
    guard: {
      hint: 'Source: courses, moodle_pattern_mappings, moodle_course_mappings, moodle_users; rebuilt by: Data / Process pending',
      writer: 'enrollments_writer',
      writtenBy: 'enrollments claim completion',
    },
    role: 'derived',
  },
  // The same completion writes the lines it counts.
  {
    collection: 'moodle_counted_lines',
    guard: {
      hint: 'Source: moodle_course_entries, moodle_pattern_mappings, moodle_course_mappings; rebuilt by: Data / Process pending',
      writer: 'enrollments_writer',
      writtenBy: 'enrollments claim completion',
    },
    role: 'derived',
  },
  // The timetable import writes all three; an edit of a course, a staff
  // member or an alias rebuilds course_teaching (teaching-rebuild.ts).
  timetableDerived('timetables'),
  timetableDerived('timetable_lessons'),
  timetableDerived('course_teaching'),
  timetableDerived('timetable_slots'),
  timetableDerived('timetable_slot_staff'),
  timetableDerived('timetable_slot_courses'),
  // The thesis import writes all five; an edit of a staff member or an
  // alias rebuilds the staff tables (thesis-rebuild.ts).
  thesisDerived('bachelor_theses'),
  thesisDerived('bachelor_thesis_staff'),
  thesisDerived('bachelor_thesis_stages'),
  thesisDerived('master_theses'),
  thesisDerived('master_thesis_staff'),
  // The thesis import writes it with the theses; an edit of a student or a
  // manual thesis student rebuilds it (thesis-student-rebuild.ts).
  {
    collection: 'master_thesis_students',
    guard: {
      hint: 'Source: master_theses, students, master_thesis_student_overrides; rebuilt by Data / Import theses and after an edit of a student or a manual thesis student',
      writer: 'thesis_writer',
      writtenBy: thesisWriter,
    },
    role: 'derived',
  },
  {
    collection: 'bachelor_thesis_students',
    guard: {
      hint: 'Source: bachelor_theses, students, bachelor_thesis_student_overrides; rebuilt by Data / Import theses and after an edit of a student or a manual thesis student',
      writer: 'thesis_writer',
      writtenBy: thesisWriter,
    },
    role: 'derived',
  },
  {
    collection: 'doctoral_dissertation_students',
    guard: {
      hint: 'Source: doctoral_dissertations, students; rebuilt by Data / Import theses and after an edit of a student or a dissertation',
      writer: 'thesis_writer',
      writtenBy: thesisWriter,
    },
    role: 'derived',
  },
  {
    collection: 'student_earlier_records',
    guard: {
      hint: "Source: students, student_moodle_links and the theses' students; rebuilt with them",
      writer: 'thesis_writer',
      writtenBy: thesisWriter,
    },
    role: 'derived',
  },
  // The faculty structure import writes all four, and the photo, biography
  // and council flag of staff (columns of a hand-kept table, which Studio
  // does not offer for editing).
  facultyDerived('institutes'),
  facultyDerived('faculty_body_members'),
  facultyDerived('institute_members'),
  facultyDerived('faculty_centers'),
  facultyDerived('faculty_import_issues'),
  facultyDerived('partners'),
  facultyDerived('academic_calendar'),
  facultyDerived('staff_consultations'),
  facultyDerived('research_projects'),
  facultyDerived('research_project_members'),
  facultyDerived('teaching_allocations'),
  facultyDerived('teaching_allocation_courses'),
  facultyDerived('teaching_allocation_staff'),
  // The exam schedule import writes both; an edit of an exam session, a
  // course or an alias runs it again (exam-rebuild.ts).
  examDerived('exams'),
  examDerived('exam_courses'),
  examDerived('exam_rooms'),
  examDerived('exam_changes'),
  examDerived('exam_change_courses'),
  examDerived('exam_import_issues'),
  // The student link rebuild writes it after a student, a manual link or
  // the counts of a new Moodle snapshot change (student-link-rebuild.ts).
  {
    collection: 'student_moodle_links',
    guard: {
      hint: 'Source: students, student_moodle_overrides, bachelor_theses, staff_moodle_links and the theses of the staff, moodle_users and their counted course history; rebuilt after an edit of a student, a manual link or a staff member and after Data / Process pending',
      writer: 'student_link_writer',
      writtenBy: 'student link rebuild',
    },
    role: 'derived',
  },
  {
    collection: 'staff_moodle_links',
    guard: {
      hint: 'Source: staff (the Moodle profile link, email and name) and moodle_users; rebuilt after an edit of a staff member and after Data / Process pending',
      writer: 'staff_link_writer',
      writtenBy: 'staff link rebuild',
    },
    role: 'derived',
  },
  {
    collection: 'course_past_teaching',
    guard: {
      hint: 'Source: staff_moodle_links and the counted Moodle courses, but not in a year a timetable lists the course; rebuilt after an edit of a staff member and after Data / Process pending',
      writer: 'past_teaching_writer',
      writtenBy: 'past teaching rebuild',
    },
    role: 'derived',
  },
  {
    collection: 'moodle_import_rows',
    guard: {
      hint: 'Written by: Data / Import Moodle snapshot',
      writer: 'snapshot_writer',
      writtenBy: 'snapshot import',
    },
    role: 'staging',
  },
  {
    collection: 'data_operations',
    role: 'status',
  },
  {
    collection: 'data_operation_matches',
    guard: {
      hint: 'Written by: coordinator',
      writer: 'candidate_writer',
      writtenBy: 'coordinator',
    },
    role: 'candidate',
  },
] as const satisfies readonly CollectionDeclaration[];

export type GuardedCollection = Extract<
  (typeof collectionRoles)[number],
  { readonly guard: WriteGuard }
>['collection'];

export type RegisteredCollection =
  (typeof collectionRoles)[number]['collection'];

export const collectionDeclarations: readonly CollectionDeclaration[] =
  collectionRoles;

export const isSource = (
  declaration: CollectionDeclaration,
): declaration is SourceDeclaration => declaration.role === 'source';

export const isGuarded = (
  declaration: CollectionDeclaration,
): declaration is GuardedDeclaration => 'guard' in declaration;

export const sourceDeclarations: readonly SourceDeclaration[] =
  collectionDeclarations.filter(isSource);

export const guardedDeclarations: readonly GuardedDeclaration[] =
  collectionDeclarations.filter(isGuarded);

export const declarationOf = (
  collection: string,
): CollectionDeclaration | undefined =>
  collectionDeclarations.find(
    (declaration) => declaration.collection === collection,
  );
