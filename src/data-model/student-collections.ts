import type { CompositeKey } from '../schema-relations.js';
import type { ModelCollection } from '../schema.js';

import { earlierRecordMethods } from '../../directus/extensions/directus-extension-data-operations/src/students/records-vocabulary.js';
import {
  staffLinkMethods,
  studentMatchStates,
} from '../../directus/extensions/directus-extension-data-operations/src/students/vocabulary.js';
import { dissertationStudentStates } from '../../directus/extensions/directus-extension-data-operations/src/theses/dissertation-vocabulary.js';
import { thesisStudentStates } from '../../directus/extensions/directus-extension-data-operations/src/theses/student-vocabulary.js';
import { staffTemplate, studentTemplate } from './content-collections.js';
import { enumField, labelledChoices, m2o, scalar } from './fields.js';

// Each student's account on courses.finki.ukim.mk (a Moodle user), and
// through it their course history. The two share no key, so the student
// link rebuild matches them by name, with the enrollment year of the index
// number against the year the account was made and the year its course
// history starts. Both collections are private, like students and
// moodle_users.

const rebuilt = { readOnly: true } as const;

const stateChoices = labelledChoices(studentMatchStates, {
  ambiguous: 'Shared name',
  earlier_account: 'Name, account of earlier studies (likely)',
  link_lost: 'Lost their account',
  manual: 'Linked by hand',
  manual_conflict: 'Manual link taken',
  manual_missing: 'Manual link not found',
  manual_none: 'No account (by hand)',
  name: 'Name',
  name_and_courses: 'Name, year and courses',
  name_and_year: 'Name and year',
  no_account: 'No account',
  similar_name: 'Similar name and year',
  similar_only: 'Similar names only',
  staff_account: 'Staff account (their thesis)',
  thesis_name: 'Name on the thesis (changed surname)',
  years_disagree: 'Years disagree',
});

const staffLinkChoices = labelledChoices(staffLinkMethods, {
  email: 'Email',
  name: 'Name of a staff account',
  profile: 'Moodle profile link',
});

const thesisStateChoices = labelledChoices(thesisStudentStates, {
  ambiguous: 'Several students',
  index: 'Index number',
  manual: 'Set by hand',
  manual_none: 'No student (by hand)',
  name: 'Name only',
  name_and_courses: "Name, year and master's courses",
  name_and_degree: "Name and degree (a master's index number or not)",
  name_and_mentor: "Name and bachelor's mentor (a hint)",
  name_and_theses: 'Name, the others ruled out by their theses',
  name_and_year: 'Name and year',
  no_student: 'No student',
  similar_name: 'Similar name',
});

const dissertationStateChoices = labelledChoices(dissertationStudentStates, {
  ambiguous: 'Several students',
  doctoral_student: 'Doctoral student of the name',
  master_student: "Master's student of the name",
  no_student: 'No student',
  similar_name: 'Doctoral student of a similar name',
});

const earlierRecordChoices = labelledChoices(earlierRecordMethods, {
  name_and_thesis: 'Name and an earlier thesis (likely)',
  same_account: 'Same Moodle account',
});

export const studentCollections: readonly ModelCollection[] = [
  {
    collection: 'student_moodle_links',
    displayTemplate: '{{student.index_number}} - {{student.name}}',
    fields: [
      m2o('student', 'students', {
        ...rebuilt,
        alias: {
          field: 'moodle_link',
          fields: ['match', 'moodle_user'],
          label: 'Moodle account',
          readOnly: true,
          template: '{{match}}: {{moodle_user.Name}}',
        },
        label: 'Student',
        nullable: false,
        template: studentTemplate,
      }),
      m2o('moodle_user', 'moodle_users', {
        ...rebuilt,
        alias: {
          field: 'student_links',
          fields: ['student', 'match'],
          label: 'Students',
          readOnly: true,
          template: '{{student.index_number}} - {{student.name}}',
        },
        label: 'Moodle user',
        note: 'Empty while the student waits for a person, or has no account.',
        // A new snapshot replaces the accounts: the row stays, with
        // last_profile, until the rebuild links it again.
        onDelete: 'SET NULL',
        template: '{{Name}}',
      }),
      enumField('match', stateChoices, {
        ...rebuilt,
        label: 'Match',
        note: 'How the account was found, or why the student has none yet.',
        nullable: false,
      }),
      scalar('score', 'integer', {
        ...rebuilt,
        label: 'Year fit',
        note: "How well the account's years fit the index number: up to 5 when the year it was made and the year its course history starts both match.",
      }),
      scalar('candidates', 'text', {
        ...rebuilt,
        label: 'Candidates',
        note: "The accounts that could be the student's, best first. Add a manual link to settle it.",
      }),
      scalar('last_profile', 'integer', {
        ...rebuilt,
        label: 'Last profile number',
        note: 'The profile number of the account linked now, or of the last one. A student without an account who had one is listed in Needs attention.',
      }),
      scalar('matched_at', 'timestamp', { ...rebuilt, label: 'Changed' }),
    ],
    hidden: false,
    icon: 'link',
    label: {
      plural: 'Student Moodle links',
      singular: 'Student Moodle link',
    },
    singleton: false,
    sort: 49,
  },
  {
    collection: 'student_moodle_overrides',
    displayTemplate: '{{student.index_number}} - {{student.name}}',
    fields: [
      m2o('student', 'students', {
        label: 'Student',
        nullable: false,
        template: studentTemplate,
      }),
      scalar('moodle_id', 'integer', {
        label: 'Profile number',
        minimum: 1,
        note: 'The number at the end of the profile link on courses.finki.ukim.mk (profile.php?id=…). Empty: the student has no account.',
      }),
      scalar('shared', 'boolean', {
        defaultValue: false,
        label: 'Shared account',
        note: "Tick it when this is one person's second index number: the other one keeps the account. Unticked, the account is taken from whoever the matching gave it to.",
        nullable: false,
      }),
      scalar('note', 'text', {
        label: 'Reason',
        note: 'What shows the account is theirs, so someone else can check it.',
      }),
    ],
    hidden: false,
    icon: 'add_link',
    label: {
      plural: 'Manual Moodle links',
      singular: 'Manual Moodle link',
    },
    singleton: false,
    sort: 50,
  },
  // Each staff member's account on courses.finki.ukim.mk, rebuilt after every
  // snapshot like the students' (a snapshot replaces the Moodle users).
  {
    collection: 'staff_moodle_links',
    displayTemplate: '{{staff.name}}',
    fields: [
      // No alias on the staff member: staff is public, the link private.
      m2o('staff', 'staff', {
        ...rebuilt,
        label: 'Staff member',
        nullable: false,
        onDelete: 'CASCADE',
        template: staffTemplate,
      }),
      m2o('moodle_user', 'moodle_users', {
        ...rebuilt,
        alias: {
          field: 'staff_links',
          fields: ['staff', 'match'],
          label: 'Staff member',
          readOnly: true,
          template: '{{staff.name}}',
        },
        label: 'Moodle user',
        note: "The courses in its history are those the person was in, not proof that they taught them. To fix a wrong or missing account, set the staff member's Moodle profile.",
        nullable: false,
        onDelete: 'CASCADE',
        template: '{{Name}}',
      }),
      enumField('match', staffLinkChoices, {
        ...rebuilt,
        label: 'Match',
        nullable: false,
      }),
    ],
    hidden: false,
    icon: 'link',
    label: {
      plural: 'Staff Moodle links',
      singular: 'Staff Moodle link',
    },
    singleton: false,
    sort: 56,
  },
  // The student of each master's thesis: the one its index number names,
  // or, for the older theses FINKI's sheet gives only by name, the student
  // of the name whose index year fits the defence. Rebuilt with the theses.
  {
    collection: 'master_thesis_students',
    displayTemplate: '{{thesis.student_name}}: {{match}}',
    fields: [
      // No alias on the thesis: master_theses is public, the link private.
      m2o('thesis', 'master_theses', {
        ...rebuilt,
        label: 'Thesis',
        nullable: false,
        onDelete: 'CASCADE',
        template: '{{student_name}} - {{title}}',
      }),
      m2o('student', 'students', {
        ...rebuilt,
        alias: {
          field: 'master_theses',
          fields: ['thesis', 'match'],
          label: "Master's theses",
          readOnly: true,
          template: '{{thesis.title}}',
        },
        label: 'Student',
        note: 'Empty while the thesis waits for a person, or no student record carries the name.',
        template: studentTemplate,
      }),
      enumField('match', thesisStateChoices, {
        ...rebuilt,
        label: 'Match',
        note: "How the student was found: the thesis's index number, or the name with the index number's year 1 to 4 years before the defence; several are told apart by master's courses in Moodle, their own bachelor's theses, or (a hint only) their bachelor's mentor. Name only: the one student of the name who enrolled before the defence, often by their bachelor's index number.",
        nullable: false,
      }),
      scalar('candidates', 'text', {
        ...rebuilt,
        label: 'Candidates',
        note: 'The students that could be the one, with their index number and group. Add a manual thesis student to settle it.',
      }),
    ],
    hidden: false,
    icon: 'school',
    label: {
      plural: 'Master thesis students',
      singular: 'Master thesis student',
    },
    singleton: false,
    sort: 51,
  },
  // The student of each bachelor's thesis: the one its index number names,
  // else the student of the name who enrolled 2 to 10 years before it.
  {
    collection: 'bachelor_thesis_students',
    displayTemplate: '{{thesis.student_name}}: {{match}}',
    fields: [
      // No alias on the thesis: bachelor_theses is public, the link private.
      m2o('thesis', 'bachelor_theses', {
        ...rebuilt,
        label: 'Thesis',
        nullable: false,
        onDelete: 'CASCADE',
        template: '{{student_name}} - {{title}}',
      }),
      m2o('student', 'students', {
        ...rebuilt,
        alias: {
          field: 'bachelor_theses',
          fields: ['thesis', 'match'],
          label: "Bachelor's theses",
          readOnly: true,
          template: '{{thesis.title}}',
        },
        label: 'Student',
        note: 'Empty while several students fit, or no student record carries the name.',
        template: studentTemplate,
      }),
      enumField('match', thesisStateChoices, {
        ...rebuilt,
        label: 'Match',
        note: "How the student was found: the thesis's index number, or the name with the index number's year 2 to 10 years before the submission; a student with another bachelor's thesis of their own is not its student.",
        nullable: false,
      }),
      scalar('candidates', 'text', {
        ...rebuilt,
        label: 'Candidates',
        note: 'The students that could be the one, with their index number and group. Add a manual bachelor thesis student to settle it.',
      }),
    ],
    hidden: false,
    icon: 'school',
    label: {
      plural: 'Bachelor thesis students',
      singular: 'Bachelor thesis student',
    },
    singleton: false,
    sort: 53,
  },
  // The student of each doctoral dissertation: the faculty's lists give
  // only the candidate's name, so the index number's degree tells.
  {
    collection: 'doctoral_dissertation_students',
    displayTemplate: '{{thesis.student_name}}: {{match}}',
    fields: [
      // No alias on the dissertation: doctoral_dissertations is public, the
      // link private.
      m2o('thesis', 'doctoral_dissertations', {
        ...rebuilt,
        label: 'Dissertation',
        nullable: false,
        onDelete: 'CASCADE',
        template: '{{student_name}} - {{title}}',
      }),
      m2o('student', 'students', {
        ...rebuilt,
        alias: {
          field: 'doctoral_dissertations',
          fields: ['thesis', 'match'],
          label: 'Doctoral dissertations',
          readOnly: true,
          template: '{{thesis.title}}',
        },
        label: 'Student',
        note: 'Empty while several students fit, or no doctoral or master student carries the name.',
        template: studentTemplate,
      }),
      enumField('match', dissertationStateChoices, {
        ...rebuilt,
        label: 'Match',
        note: "How the student was found: the doctoral student of the name (0 as the index number's third digit) who enrolled before the defence, the only one with a similar name, or else the master's student of the name who enrolled at least 3 years before it.",
        nullable: false,
      }),
      scalar('candidates', 'text', {
        ...rebuilt,
        label: 'Candidates',
        note: 'The students that could be the one, with their index number and group.',
      }),
    ],
    hidden: false,
    icon: 'workspace_premium',
    label: {
      plural: 'Doctoral dissertation students',
      singular: 'Doctoral dissertation student',
    },
    singleton: false,
    sort: 55,
  },
  // The bachelor's, master's and doctoral index numbers of one person.
  {
    collection: 'student_earlier_records',
    displayTemplate:
      '{{student.index_number}} - {{student.name}}: {{earlier.index_number}}',
    fields: [
      m2o('student', 'students', {
        ...rebuilt,
        alias: {
          field: 'earlier_records',
          fields: ['earlier', 'match'],
          label: 'Earlier index numbers',
          readOnly: true,
          template: '{{earlier.index_number}} - {{earlier.name}}',
        },
        label: 'Student',
        nullable: false,
        onDelete: 'CASCADE',
        template: studentTemplate,
      }),
      m2o('earlier', 'students', {
        ...rebuilt,
        alias: {
          field: 'later_records',
          fields: ['student', 'match'],
          label: 'Later index numbers',
          readOnly: true,
          template: '{{student.index_number}} - {{student.name}}',
        },
        label: 'Earlier record',
        nullable: false,
        onDelete: 'CASCADE',
        template: studentTemplate,
      }),
      enumField('match', earlierRecordChoices, {
        ...rebuilt,
        label: 'Match',
        note: 'The same Moodle account, or the only earlier student of the name, who defended a thesis before the later index number (about 95% are right).',
        nullable: false,
      }),
    ],
    hidden: false,
    icon: 'history_edu',
    label: {
      plural: 'Earlier student records',
      singular: 'Earlier student record',
    },
    singleton: false,
    sort: 58,
  },
  {
    collection: 'master_thesis_student_overrides',
    displayTemplate: '{{student_name}}',
    fields: [
      scalar('student_name', 'string', {
        label: 'Student name',
        note: "As the master's thesis gives it, in any word order; every thesis of the name whose index number finds no student sharing a word of it.",
        nullable: false,
      }),
      m2o('student', 'students', {
        label: 'Student',
        note: 'Empty: no student record is theirs.',
        template: studentTemplate,
      }),
    ],
    hidden: false,
    icon: 'person_add',
    label: {
      plural: 'Manual master thesis students',
      singular: 'Manual master thesis student',
    },
    singleton: false,
    sort: 52,
  },
  // The student of every bachelor's thesis of a name, set by hand: the
  // bachelor's and master's index numbers of a person are two records.
  {
    collection: 'bachelor_thesis_student_overrides',
    displayTemplate: '{{student_name}}',
    fields: [
      scalar('student_name', 'string', {
        label: 'Student name',
        note: "As the bachelor's thesis gives it, in any word order; every thesis of the name whose index number finds no student sharing a word of it.",
        nullable: false,
      }),
      m2o('student', 'students', {
        label: 'Student',
        note: 'Empty: no student record is theirs.',
        template: studentTemplate,
      }),
    ],
    hidden: false,
    icon: 'person_add',
    label: {
      plural: 'Manual bachelor thesis students',
      singular: 'Manual bachelor thesis student',
    },
    singleton: false,
    sort: 54,
  },
];

// One row per student in each, applied by the schema-constraints
// migration; the rebuild upserts its rows by student.
export const studentKeys: readonly CompositeKey[] = [
  {
    collection: 'student_moodle_links',
    columns: ['student'],
    kind: 'unique',
    name: 'student_moodle_links_student_unique',
  },
  {
    collection: 'student_moodle_links',
    columns: ['moodle_user'],
    kind: 'index',
    name: 'student_moodle_links_moodle_user_index',
  },
  {
    collection: 'student_moodle_overrides',
    columns: ['student'],
    kind: 'unique',
    name: 'student_moodle_overrides_student_unique',
  },
  {
    collection: 'staff_moodle_links',
    columns: ['staff'],
    kind: 'unique',
    name: 'staff_moodle_links_staff_unique',
  },
  {
    collection: 'staff_moodle_links',
    columns: ['moodle_user'],
    kind: 'unique',
    name: 'staff_moodle_links_moodle_user_unique',
  },
  {
    collection: 'master_thesis_students',
    columns: ['thesis'],
    kind: 'unique',
    name: 'master_thesis_students_thesis_unique',
  },
  {
    collection: 'master_thesis_students',
    columns: ['student'],
    kind: 'index',
    name: 'master_thesis_students_student_index',
  },
  {
    collection: 'bachelor_thesis_students',
    columns: ['thesis'],
    kind: 'unique',
    name: 'bachelor_thesis_students_thesis_unique',
  },
  {
    collection: 'bachelor_thesis_students',
    columns: ['student'],
    kind: 'index',
    name: 'bachelor_thesis_students_student_index',
  },
  {
    collection: 'doctoral_dissertation_students',
    columns: ['thesis'],
    kind: 'unique',
    name: 'doctoral_dissertation_students_thesis_unique',
  },
  {
    collection: 'doctoral_dissertation_students',
    columns: ['student'],
    kind: 'index',
    name: 'doctoral_dissertation_students_student_index',
  },
  {
    collection: 'student_earlier_records',
    columns: ['student', 'earlier'],
    kind: 'unique',
    name: 'student_earlier_records_student_earlier_unique',
  },
  {
    collection: 'student_earlier_records',
    columns: ['earlier'],
    kind: 'index',
    name: 'student_earlier_records_earlier_index',
  },
  {
    collection: 'bachelor_thesis_student_overrides',
    columns: ['student_name'],
    kind: 'unique',
    name: 'bachelor_thesis_student_overrides_name_unique',
  },
  {
    collection: 'master_thesis_student_overrides',
    columns: ['student_name'],
    kind: 'unique',
    name: 'master_thesis_student_overrides_name_unique',
  },
];
