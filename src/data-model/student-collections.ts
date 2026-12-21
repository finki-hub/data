import type { CompositeKey } from '../schema-relations.js';
import type { ModelCollection } from '../schema.js';

import { studentMatchStates } from '../../directus/extensions/directus-extension-data-operations/src/students/vocabulary.js';
import { studentTemplate } from './content-collections.js';
import { enumField, labelledChoices, m2o, scalar } from './fields.js';

// Each student's account on courses.finki.ukim.mk (a Moodle user), and
// through it their course history. The two share no key, so the student
// link rebuild matches them by name, with the enrollment year of the index
// number against the year the account was made and the year its course
// history starts. Both collections are private, like students and
// moodle_users.

const rebuilt = { readOnly: true } as const;

const stateChoices = labelledChoices(studentMatchStates, {
  ambiguous: 'Several accounts',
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
  years_disagree: 'Years disagree',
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
        onDelete: 'CASCADE',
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
];
