import type { CompositeKey } from '../schema-relations.js';
import type { ModelCollection, ModelField } from '../schema.js';

import {
  bodyNames,
  calendarCycles,
  facultyBodies,
  issueKinds,
  partnerTiers,
  projectRoles,
} from '../../directus/extensions/directus-extension-data-operations/src/faculty/vocabulary.js';
import { staffTemplate } from './content-collections.js';
import { enumField, labelledChoices, m2o, scalar } from './fields.js';

// FINKI's internal structure: the institutes with their heads and members,
// the centers with their heads, the partner companies and institutions by
// tier, the academic calendar of each cycle, the consultation hours of
// staff, the research projects and their teams, and the teaching and research council
// (a flag on staff, declared with staff in content-collections.ts). Data / Import faculty structure reads them from the
// public pages of finki.ukim.mk every day and matches the people to staff
// by their profile page, then email, then name. The photo and the biography
// of a staff member come from the same import.

export const instituteTemplate = '{{name}}';

// What a derived field says about where it comes from.
const imported = { readOnly: true } as const;

const text = (
  field: string,
  label: string,
  kind: 'string' | 'text' = 'string',
): ModelField => scalar(field, kind, { ...imported, label });

// Only the institutes carry the note: every table is replaced at once.
const importedAt = (noted = false) =>
  scalar('imported_at', 'timestamp', {
    ...imported,
    label: 'Imported',
    ...(noted && {
      note: 'Every import replaces the structure; the host alerts when it gets old.',
    }),
  });

export const facultyCollections: readonly ModelCollection[] = [
  {
    collection: 'faculty_body_members',
    displayTemplate: '{{body}}: {{staff.name}}',
    fields: [
      enumField(
        'body',
        labelledChoices(facultyBodies, {
          council: 'Наставно-научен совет',
          management_board: 'Деканатска управа',
        }),
        { ...imported, label: 'Body', nullable: false },
      ),
      scalar('position', 'string', { ...imported, label: 'Position' }),
      m2o('staff', 'staff', {
        ...imported,
        label: 'Staff member',
        nullable: false,
        template: staffTemplate,
      }),
      scalar('sort', 'integer', { ...imported, label: 'Page order' }),
    ],
    hidden: false,
    icon: 'diversity_3',
    label: { plural: 'Faculty bodies', singular: 'Faculty body member' },
    singleton: false,
    sort: 46,
  },
  {
    collection: 'institutes',
    displayTemplate: instituteTemplate,
    fields: [
      text('name', 'Name'),
      text('page', 'Page'),
      m2o('head', 'staff', {
        ...imported,
        alias: {
          field: 'headed_institutes',
          fields: ['name'],
          label: 'Heads institute',
          readOnly: true,
          template: instituteTemplate,
        },
        label: 'Head',
        note: "As the management board (Деканатска управа) page names the head of the institute; the institute's own page can disagree.",
        template: staffTemplate,
      }),
      importedAt(true),
    ],
    hidden: false,
    icon: 'hub',
    label: { plural: 'Institutes', singular: 'Institute' },
    singleton: false,
    sort: 42,
  },
  {
    collection: 'institute_members',
    displayTemplate: '{{institute.name}}: {{staff.name}}',
    fields: [
      m2o('institute', 'institutes', {
        ...imported,
        alias: {
          field: 'members',
          fields: ['staff'],
          label: 'Members',
          readOnly: true,
          template: '{{staff.name}}',
        },
        label: 'Institute',
        nullable: false,
        template: instituteTemplate,
      }),
      m2o('staff', 'staff', {
        ...imported,
        alias: {
          field: 'institutes',
          fields: ['institute'],
          label: 'Institutes',
          readOnly: true,
          template: '{{institute.name}}',
        },
        label: 'Staff member',
        nullable: false,
        template: staffTemplate,
      }),
    ],
    hidden: false,
    icon: 'groups',
    label: { plural: 'Institute members', singular: 'Institute member' },
    singleton: false,
    sort: 43,
  },
  {
    collection: 'faculty_centers',
    displayTemplate: '{{name}}',
    fields: [
      text('name', 'Name'),
      text('page', 'Page'),
      m2o('head', 'staff', {
        ...imported,
        alias: {
          field: 'headed_centers',
          fields: ['name'],
          label: 'Heads center',
          readOnly: true,
          template: '{{name}}',
        },
        label: 'Head',
        template: staffTemplate,
      }),
      importedAt(),
    ],
    hidden: false,
    icon: 'domain',
    label: { plural: 'Centers', singular: 'Center' },
    singleton: false,
    sort: 44,
  },
  {
    collection: 'partners',
    displayTemplate: '{{name}}',
    fields: [
      text('name', 'Name'),
      enumField(
        'tier',
        labelledChoices(partnerTiers, {
          basic: 'Partner (Basic)',
          gold: 'Gold',
          industrial: 'Industry collaborator',
          ngo: 'NGO',
          public_institution: 'Public institution',
          silver: 'Silver',
          startup: 'Startup',
          supported_by: 'Supported by',
        }),
        { ...imported, label: 'Tier', nullable: false },
      ),
      text('website', 'Website'),
      scalar('sort', 'integer', { ...imported, label: 'Page order' }),
      importedAt(),
    ],
    hidden: false,
    icon: 'handshake',
    label: { plural: 'Partners', singular: 'Partner' },
    singleton: false,
    sort: 48,
  },
  {
    collection: 'academic_calendar',
    displayTemplate: '{{name}}: {{starts}} to {{ends}}',
    fields: [
      enumField(
        'cycle',
        labelledChoices(calendarCycles, {
          first: 'First cycle',
          second: 'Second cycle',
        }),
        { ...imported, label: 'Cycle', nullable: false },
      ),
      text('name', 'Name'),
      scalar('starts', 'string', {
        ...imported,
        label: 'Starts',
        note: 'YYYY-MM-DD, the first day.',
      }),
      scalar('ends', 'string', {
        ...imported,
        label: 'Ends',
        note: 'YYYY-MM-DD, the last day (included).',
      }),
      scalar('sort', 'integer', { ...imported, label: 'Order' }),
      importedAt(),
    ],
    hidden: false,
    icon: 'event',
    label: { plural: 'Academic calendar', singular: 'Calendar event' },
    singleton: false,
    sort: 49,
  },
  {
    collection: 'staff_consultations',
    displayTemplate: '{{staff.name}}: {{day}} {{starts}} ({{place}})',
    fields: [
      m2o('staff', 'staff', {
        ...imported,
        alias: {
          field: 'consultation_slots',
          fields: ['day', 'starts', 'ends', 'place', 'online'],
          label: 'Consultation hours',
          readOnly: true,
          template: '{{day}} {{starts}} to {{ends}}: {{place}}',
        },
        label: 'Staff member',
        nullable: false,
        template: staffTemplate,
      }),
      scalar('day', 'integer', {
        ...imported,
        label: 'Day',
        note: '1 Monday to 7 Sunday.',
      }),
      text('starts', 'Starts'),
      text('ends', 'Ends'),
      scalar('place', 'string', {
        ...imported,
        label: 'Place',
        note: 'As the profile page names the room; empty when online only.',
      }),
      m2o('room', 'rooms', {
        ...imported,
        alias: {
          field: 'consultations',
          fields: ['staff', 'day', 'starts', 'ends'],
          label: 'Consultation hours',
          readOnly: true,
          template: '{{staff.name}}: {{day}} {{starts}}',
        },
        label: 'Room',
        template: '{{name}} ({{location}})',
      }),
      scalar('online', 'boolean', {
        ...imported,
        label: 'Online',
        note: 'It can be attended online.',
      }),
      importedAt(),
    ],
    hidden: false,
    icon: 'question_answer',
    label: { plural: 'Consultation hours', singular: 'Consultation slot' },
    singleton: false,
    sort: 47,
  },
  {
    collection: 'research_projects',
    displayTemplate: '{{name}}',
    fields: [
      text('name', 'Name', 'text'),
      text('status', 'Status', 'text'),
      text('programme', 'Programme', 'text'),
      scalar('funder', 'text', {
        ...imported,
        label: 'Funder',
        note: 'Who gives the grant.',
      }),
      text('call', 'Call', 'text'),
      text('keywords', 'Keywords', 'text'),
      text('goals', 'Goals', 'text'),
      text('results', 'Expected results', 'text'),
      text('publications', 'Publications', 'text'),
      text('page', 'Page'),
      scalar('changed', 'string', {
        ...imported,
        label: 'Changed',
        note: 'YYYY-MM-DD, the day the projects site last changed it.',
      }),
      importedAt(),
    ],
    hidden: false,
    icon: 'science',
    label: { plural: 'Research projects', singular: 'Research project' },
    singleton: false,
    sort: 59,
  },
  {
    collection: 'research_project_members',
    displayTemplate: '{{project.name}}: {{name}}',
    fields: [
      m2o('project', 'research_projects', {
        ...imported,
        alias: {
          field: 'members',
          fields: ['name', 'role', 'staff'],
          label: 'Members',
          readOnly: true,
          template: '{{name}} ({{role}})',
        },
        label: 'Project',
        nullable: false,
        template: '{{name}}',
      }),
      m2o('staff', 'staff', {
        ...imported,
        alias: {
          field: 'projects',
          fields: ['project', 'role'],
          label: 'Research projects',
          readOnly: true,
          template: '{{project.name}} ({{role}})',
        },
        label: 'Staff member',
        note: 'Empty for someone who is not in Staff.',
        template: staffTemplate,
      }),
      text('name', 'Name', 'text'),
      enumField(
        'role',
        labelledChoices(projectRoles, {
          coordinator: 'Coordinator',
          member: 'Member',
        }),
        { ...imported, label: 'Role', nullable: false },
      ),
    ],
    hidden: false,
    icon: 'group_work',
    label: {
      plural: 'Research project members',
      singular: 'Research project member',
    },
    singleton: false,
    sort: 60,
  },
  {
    collection: 'faculty_import_issues',
    displayTemplate: '{{body}}: {{name}}',
    fields: [
      enumField(
        'kind',
        labelledChoices(issueKinds, {
          calendar_page: 'Academic calendar',
          consultations: 'Consultation hours',
          deans_office: "Dean's office",
          defences_page: 'Doctoral defences page',
          missing_syllabus: 'Missing syllabus page',
          partners_page: 'Partners page',
          projects_page: 'Research projects',
          repository: 'UKIM repository',
          unmatched_person: 'Unmatched person',
        }),
        { ...imported, label: 'Kind', nullable: false },
      ),
      enumField(
        'body',
        Object.values(bodyNames).map((name) => ({ label: name, value: name })),
        { ...imported, label: 'Body', nullable: false },
      ),
      text('name', 'Name'),
      text('email', 'Email'),
      text('profile', 'Profile page'),
      text('detail', 'Detail', 'text'),
      importedAt(),
    ],
    hidden: true,
    icon: 'rule',
    label: {
      plural: 'Faculty import issues',
      singular: 'Faculty import issue',
    },
    singleton: false,
    sort: 45,
  },
];

// The keys of the faculty structure, applied by the schema-constraints
// migration.
export const facultyKeys: readonly CompositeKey[] = [
  {
    collection: 'institute_members',
    columns: ['institute', 'staff'],
    kind: 'unique',
    name: 'institute_members_institute_staff_unique',
  },
  {
    collection: 'institute_members',
    columns: ['staff'],
    kind: 'index',
    name: 'institute_members_staff_index',
  },
  {
    collection: 'faculty_body_members',
    columns: ['body', 'staff'],
    kind: 'unique',
    name: 'faculty_body_members_body_staff_unique',
  },
  {
    collection: 'research_project_members',
    columns: ['project', 'staff'],
    kind: 'unique',
    name: 'research_project_members_project_staff_unique',
  },
  {
    collection: 'research_project_members',
    columns: ['staff'],
    kind: 'index',
    name: 'research_project_members_staff_index',
  },
];
