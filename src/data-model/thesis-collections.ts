import type { CompositeKey } from '../schema-relations.js';
import type { ModelCollection, ModelField } from '../schema.js';

import {
  bachelorRoles,
  masterRoles,
} from '../../directus/extensions/directus-extension-data-operations/src/theses/vocabulary.js';
import { staffTemplate } from './content-collections.js';
import { enumField, m2o, scalar } from './fields.js';

// FCSE's bachelor's and master's theses, each kind in its own tables so
// either can grow fields of its own: Data / Import theses reads them from
// the theses APIs of theses-listing (bachelors-api and
// masters-api.finki-hub.com) and derives the staff tables from their
// mentor and committee names, matched to staff as the timetables' teachers
// are (by name and through staff_aliases).

export const thesisTemplate = '{{title}}';

const roleLabels = {
  member: 'Member',
  mentor: 'Mentor',
  president: 'President',
} as const;

// What a derived field says about where it comes from.
const imported = { readOnly: true } as const;

const text = (field: string, label: string, note?: string): ModelField =>
  scalar(field, 'string', {
    ...imported,
    label,
    ...(note !== undefined && { note }),
  });

// The fields both kinds share, before their own.
const sharedFields = (): ModelField[] => [
  scalar('title', 'text', { ...imported, label: 'Title' }),
  scalar('description', 'text', { ...imported, label: 'Abstract' }),
  text('student_index', 'Index number'),
  text('student_name', 'Student'),
  text(
    'status',
    'Status',
    'The step the thesis is at, as the faculty system names it.',
  ),
];

// The staff member who wrote the thesis, with the thesis on their form.
const authorField = ({
  alias,
  aliasLabel,
  note,
}: {
  readonly alias: string;
  readonly aliasLabel: string;
  readonly note: string;
}) =>
  m2o('staff', 'staff', {
    ...imported,
    alias: {
      field: alias,
      fields: ['title', 'year'],
      label: aliasLabel,
      readOnly: true,
      template: '{{title}} ({{year}})',
    },
    label: 'Staff member',
    note,
    template: staffTemplate,
  });

const documentField = () =>
  text(
    'file_id',
    'Document id',
    'The id theses-listing downloads the document by.',
  );

// The year of the thesis's day, which the statistics group by.
const yearField = (note: string) =>
  scalar('year', 'integer', { ...imported, label: 'Year', note });

const importedAt = () =>
  scalar('imported_at', 'timestamp', {
    ...imported,
    label: 'Imported',
    note: 'Every import replaces every thesis; the host alerts when it gets old.',
  });

type StaffTable = {
  readonly collection: 'bachelor_thesis_staff' | 'master_thesis_staff';
  readonly label: string;
  readonly roles: ReadonlyArray<'member' | 'mentor' | 'president'>;
  readonly sort: number;
  readonly staffAlias: string;
  readonly staffAliasLabel: string;
  readonly thesis: 'bachelor_theses' | 'master_theses';
};

// The staff members' roles on the theses of one kind.
const staffTable = (table: StaffTable): ModelCollection => ({
  collection: table.collection,
  displayTemplate: '{{thesis.title}}: {{staff.name}} ({{role}})',
  fields: [
    m2o('thesis', table.thesis, {
      ...imported,
      alias: {
        field: 'committee',
        fields: ['staff', 'role'],
        label: 'Staff',
        readOnly: true,
        template: '{{staff.name}} ({{role}})',
      },
      label: 'Thesis',
      nullable: false,
      template: thesisTemplate,
    }),
    m2o('staff', 'staff', {
      ...imported,
      alias: {
        field: table.staffAlias,
        fields: ['thesis', 'role'],
        label: table.staffAliasLabel,
        readOnly: true,
        template: '{{thesis.title}} ({{role}})',
      },
      label: 'Staff member',
      nullable: false,
      template: staffTemplate,
    }),
    enumField(
      'role',
      table.roles.map((role) => ({ label: roleLabels[role], value: role })),
      { ...imported, label: 'Role', nullable: false },
    ),
    text(
      'name',
      'Name as written',
      'As the thesis names the staff member; the public thesis files publish the staff name instead.',
    ),
    yearField("The thesis's year, for grouping."),
  ],
  hidden: false,
  icon: 'groups',
  label: { plural: table.label, singular: table.label },
  singleton: false,
  sort: table.sort,
});

export const thesisCollections: readonly ModelCollection[] = [
  {
    collection: 'bachelor_theses',
    displayTemplate: thesisTemplate,
    fields: [
      ...sharedFields(),
      authorField({
        alias: 'own_bachelor_thesis',
        aliasLabel: "Own bachelor's thesis",
        note: 'The student, where they teach or taught at the faculty: matched by name when they graduated shortly before and no namesake is possible.',
      }),
      text('submitted', 'Submitted', 'YYYY-MM-DD.'),
      yearField('The year it was submitted, for grouping.'),
      documentField(),
      text('mentor', 'Mentor'),
      text('member_1', 'Committee member'),
      text('member_2', 'Second committee member'),
      importedAt(),
    ],
    hidden: false,
    icon: 'school',
    label: { plural: 'Bachelor theses', singular: 'Bachelor thesis' },
    singleton: false,
    sort: 38,
  },
  staffTable({
    collection: 'bachelor_thesis_staff',
    label: 'Bachelor thesis staff',
    roles: bachelorRoles,
    sort: 39,
    staffAlias: 'bachelor_theses',
    staffAliasLabel: 'Bachelor theses',
    thesis: 'bachelor_theses',
  }),
  // Not related to the thesis's row: every import replaces those, and the
  // stages outlive them.
  {
    collection: 'bachelor_thesis_stages',
    displayTemplate: '{{student_index}}: {{status}} ({{since}})',
    fields: [
      text('student_index', 'Index number'),
      text('submitted', 'Submitted', 'YYYY-MM-DD.'),
      text(
        'status',
        'Status',
        'The step the thesis was at, as the faculty system names it.',
      ),
      text(
        'since',
        'Since',
        'YYYY-MM-DD, the day an import first saw the thesis at the step; empty for the first step recorded.',
      ),
    ],
    hidden: false,
    icon: 'timeline',
    label: {
      plural: 'Bachelor thesis stages',
      singular: 'Bachelor thesis stage',
    },
    singleton: false,
    sort: 57,
  },
  {
    collection: 'master_theses',
    displayTemplate: thesisTemplate,
    fields: [
      ...sharedFields(),
      authorField({
        alias: 'own_master_thesis',
        aliasLabel: "Own master's thesis",
        note: 'The student, where they teach or taught at the faculty, matched by name.',
      }),
      text(
        'matched_index',
        'Matched index number',
        "The student's index number where the faculty gives only the name, found by matching the name: likely, not confirmed by the faculty.",
      ),
      text('presented', 'Defended', 'YYYY-MM-DD; empty until it is set.'),
      yearField('The year it was defended, for grouping.'),
      documentField(),
      text('mentor', 'Mentor'),
      text('president', 'Committee president'),
      text('member', 'Committee member'),
      importedAt(),
    ],
    hidden: false,
    icon: 'history_edu',
    label: { plural: 'Master theses', singular: 'Master thesis' },
    singleton: false,
    sort: 40,
  },
  staffTable({
    collection: 'master_thesis_staff',
    label: 'Master thesis staff',
    roles: masterRoles,
    sort: 41,
    staffAlias: 'master_theses',
    staffAliasLabel: 'Master theses',
    thesis: 'master_theses',
  }),
  // The doctoral dissertations defended at FCSE, kept by hand from the
  // faculty's list of defended dissertations and its defence
  // announcements, with the ones the UKIM repository holds added by the
  // faculty structure import: no one system lists them all, and the older
  // sources name no mentor, program or day.
  {
    collection: 'doctoral_dissertations',
    displayTemplate: '{{student_name}} ({{year}})',
    fields: [
      scalar('student_name', 'string', { label: 'Candidate', nullable: false }),
      m2o('staff', 'staff', {
        alias: {
          field: 'own_dissertation',
          fields: ['title', 'presented'],
          label: 'Own dissertation',
          template: '{{title}} ({{presented}})',
        },
        label: 'Staff member',
        note: 'The candidate, where they teach or taught at the faculty. The faculty structure import fills it when one staff member has the same name.',
        template: staffTemplate,
      }),
      scalar('title', 'text', {
        label: 'Title',
        note: 'As the defence announcement writes it; empty when none is known.',
      }),
      scalar('title_en', 'text', { label: 'English title' }),
      scalar('program', 'string', {
        label: 'Program',
        note: 'The doctoral program as the faculty names it: Информатика or Компјутерски науки и инженерство.',
      }),
      m2o('mentor', 'staff', {
        alias: {
          field: 'mentored_dissertations',
          fields: ['student_name', 'title', 'presented'],
          label: 'Mentored dissertations',
          template: '{{student_name}} ({{presented}})',
        },
        label: 'Mentor',
        template: staffTemplate,
      }),
      scalar('mentor_name', 'string', {
        label: 'Mentor as written',
        note: 'As the faculty names the mentor.',
      }),
      scalar('presented', 'string', {
        label: 'Defended',
        note: 'YYYY-MM-DD, or YYYY when only the year is known.',
        nullable: false,
      }),
      scalar('year', 'integer', {
        label: 'Year',
        note: 'The year it was defended, for grouping.',
        nullable: false,
      }),
      scalar('abstract', 'text', {
        label: 'Abstract',
        note: 'As the UKIM repository gives it.',
      }),
      scalar('repository', 'string', {
        label: 'Repository page',
        note: "The dissertation's page in the UKIM repository.",
      }),
      scalar('document', 'string', {
        label: 'Document',
        note: 'The full text (PDF), from the UKIM repository or the defence announcement.',
      }),
    ],
    hidden: false,
    icon: 'workspace_premium',
    label: {
      plural: 'Doctoral dissertations',
      singular: 'Doctoral dissertation',
    },
    singleton: false,
    sort: 47,
  },
];

// The keys of the thesis data, applied by the schema-constraints
// migration.
export const thesisKeys: readonly CompositeKey[] = [
  ...(['bachelor_thesis_staff', 'master_thesis_staff'] as const).flatMap(
    (collection): CompositeKey[] => [
      {
        collection,
        columns: ['thesis', 'staff', 'role'],
        kind: 'unique',
        name: `${collection}_thesis_staff_role_unique`,
      },
      {
        collection,
        columns: ['staff'],
        kind: 'index',
        name: `${collection}_staff_index`,
      },
    ],
  ),
  {
    collection: 'bachelor_thesis_stages',
    columns: ['student_index', 'submitted'],
    kind: 'index',
    name: 'bachelor_thesis_stages_student_index_submitted_index',
  },
];
