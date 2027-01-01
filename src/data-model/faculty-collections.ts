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
import { timetableTerms } from '../../directus/extensions/directus-extension-data-operations/src/teaching/vocabulary.js';
import { courseTemplate, staffTemplate } from './content-collections.js';
import { enumField, labelledChoices, m2o, scalar } from './fields.js';

// FINKI's internal structure: the institutes with their heads and members,
// the centers with their heads, the partner companies and institutions by
// tier, the academic calendar of each cycle, the consultation hours of
// staff, the research projects and their teams, the teaching allocation of
// each semester, and the teaching and research council
// (a flag on staff, declared with staff in content-collections.ts). Data / Import faculty structure reads them from the
// public pages of finki.ukim.mk every day and matches the people to staff
// by their profile page, then email, then name. The photo and the biography
// of a staff member come from the same import.

const staffLabel = 'Staff member';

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

const allocationTemplate = '{{subject}} ({{academic_year.label}} {{term}})';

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
        label: staffLabel,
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
        label: staffLabel,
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
        label: staffLabel,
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
        label: staffLabel,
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
  // Who teaches each subject by the faculty's own allocation, kept apart
  // from course_teaching, which comes from the timetables.
  {
    collection: 'teaching_allocations',
    displayTemplate: allocationTemplate,
    fields: [
      scalar('subject', 'text', {
        ...imported,
        label: 'Subject',
        note: 'As the allocation site names it.',
        nullable: false,
      }),
      text('code', 'Abbreviation'),
      scalar('semester', 'string', {
        ...imported,
        label: 'Semester on the site',
        note: 'As the allocation site names it: 2026-27-W.',
        nullable: false,
      }),
      m2o('academic_year', 'academic_years', {
        ...imported,
        label: 'Academic year',
        template: '{{label}}',
      }),
      enumField(
        'term',
        labelledChoices(timetableTerms, { summer: 'Summer', winter: 'Winter' }),
        { ...imported, label: 'Semester', nullable: false },
      ),
      scalar('first_time', 'integer', {
        ...imported,
        label: 'First-time students',
        note: 'How many take it for the first time, as the site counts them; empty when it does not say.',
      }),
      text('page', 'Page'),
      importedAt(),
    ],
    hidden: false,
    icon: 'assignment_ind',
    label: { plural: 'Teaching allocations', singular: 'Teaching allocation' },
    singleton: false,
    sort: 61,
  },
  {
    collection: 'teaching_allocation_courses',
    displayTemplate: '{{course.name}}',
    fields: [
      m2o('allocation', 'teaching_allocations', {
        ...imported,
        alias: {
          field: 'courses',
          fields: ['course'],
          label: 'Courses',
          readOnly: true,
          template: '{{course.name}}',
        },
        label: 'Allocation',
        nullable: false,
        template: allocationTemplate,
      }),
      m2o('course', 'courses', {
        ...imported,
        alias: {
          field: 'allocations',
          fields: ['allocation'],
          label: 'Teaching allocations',
          readOnly: true,
          template:
            '{{allocation.academic_year.label}} {{allocation.term}}: {{allocation.subject}}',
        },
        label: 'Course',
        nullable: false,
        template: courseTemplate,
      }),
    ],
    hidden: false,
    icon: 'assignment',
    label: {
      plural: 'Teaching allocation courses',
      singular: 'Teaching allocation course',
    },
    singleton: false,
    sort: 62,
  },
  {
    collection: 'teaching_allocation_staff',
    displayTemplate: '{{allocation.subject}}: {{name}}',
    fields: [
      m2o('allocation', 'teaching_allocations', {
        ...imported,
        alias: {
          field: 'teachers',
          fields: ['name', 'lectures', 'exercises', 'labs', 'mentoring'],
          label: 'Teachers',
          readOnly: true,
          template: '{{name}}',
        },
        label: 'Allocation',
        nullable: false,
        template: allocationTemplate,
      }),
      m2o('staff', 'staff', {
        ...imported,
        alias: {
          field: 'allocations',
          fields: ['allocation', 'lectures', 'exercises', 'labs'],
          label: 'Teaching allocations',
          readOnly: true,
          template:
            '{{allocation.academic_year.label}} {{allocation.term}}: {{allocation.subject}}',
        },
        label: staffLabel,
        note: 'Empty while the allocation names no one: Демонстратор 1, Индустрија 1.',
        template: staffTemplate,
      }),
      text('name', 'Name', 'text'),
      ...(
        [
          ['lectures', 'Lectures'],
          ['exercises', 'Exercises'],
          ['labs', 'Labs'],
        ] as const
      ).map(([field, label]) =>
        scalar(field, 'float', {
          ...imported,
          label,
          note: 'Groups, a part of one when it is shared.',
        }),
      ),
      scalar('english', 'boolean', { ...imported, label: 'English group' }),
      scalar('mentoring', 'boolean', {
        ...imported,
        label: 'Mentoring',
      }),
    ],
    hidden: false,
    icon: 'supervisor_account',
    label: {
      plural: 'Teaching allocation teachers',
      singular: 'Teaching allocation teacher',
    },
    singleton: false,
    sort: 63,
  },
  {
    collection: 'faculty_import_issues',
    displayTemplate: '{{body}}: {{name}}',
    fields: [
      enumField(
        'kind',
        labelledChoices(issueKinds, {
          allocations_page: 'Teaching allocation',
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
  {
    collection: 'teaching_allocation_courses',
    columns: ['allocation', 'course'],
    kind: 'unique',
    name: 'teaching_allocation_courses_allocation_course_unique',
  },
  {
    collection: 'teaching_allocation_courses',
    columns: ['course'],
    kind: 'index',
    name: 'teaching_allocation_courses_course_index',
  },
  {
    collection: 'teaching_allocation_staff',
    columns: ['allocation'],
    kind: 'index',
    name: 'teaching_allocation_staff_allocation_index',
  },
  {
    collection: 'teaching_allocation_staff',
    columns: ['staff'],
    kind: 'index',
    name: 'teaching_allocation_staff_staff_index',
  },
];
