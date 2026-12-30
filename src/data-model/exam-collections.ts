import type { ModelCollection } from '../schema.js';

import {
  examChangeKinds,
  examIssueKinds,
} from '../../directus/extensions/directus-extension-data-operations/src/exams/vocabulary.js';
import { matchStates } from '../../directus/extensions/directus-extension-data-operations/src/teaching/vocabulary.js';
import { type CompositeKey, linkKeys } from '../schema-relations.js';
import { courseTemplate } from './content-collections.js';
import { enumField, labelledChoices, m2o, required, scalar } from './fields.js';

// FCSE's exam schedules: Data / Import exam schedules reads the Excel file
// of every exam session (one sheet per day, rooms across, half-hours
// down) into one row per exam, and matches each exam's name to courses as
// the timetables' subjects are (by name and through course_aliases). A
// session with a PDF schedule has only the exams loaded for it by hand.

const imported = { readOnly: true } as const;

const examTemplate = '{{subject}}: {{date}} {{starts}}';

const matchChoices = labelledChoices(matchStates, {
  ignored: 'Ignored',
  matched: 'Matched',
  unmatched: 'Unmatched',
});

export const examCollections: readonly ModelCollection[] = [
  {
    collection: 'exams',
    displayTemplate: examTemplate,
    fields: [
      m2o('session', 'exam_sessions', {
        ...imported,
        alias: {
          field: 'exams',
          fields: ['date', 'starts', 'subject', 'rooms'],
          label: 'Exams',
          readOnly: true,
          template: '{{date}} {{starts}}: {{subject}} ({{rooms}})',
        },
        label: 'Exam session',
        nullable: false,
        template: '{{name}}',
      }),
      required('title', 'string', {
        ...imported,
        label: 'Title',
        note: 'As the schedule names the exam.',
      }),
      required('subject', 'string', {
        ...imported,
        label: 'Subject',
        note: 'The title without its notes in parentheses; matched to courses.',
      }),
      m2o('course', 'courses', {
        ...imported,
        alias: {
          field: 'exams',
          fields: ['session', 'date', 'starts', 'rooms'],
          label: 'Exams',
          readOnly: true,
          template: '{{session.name}}: {{date}} {{starts}} ({{rooms}})',
        },
        label: 'Course',
        note: 'Empty when the subject stands for no course or for several.',
        template: courseTemplate,
      }),
      scalar('date', 'string', {
        ...imported,
        label: 'Date',
        note: 'YYYY-MM-DD; empty for an exam by arrangement.',
      }),
      scalar('starts', 'string', { ...imported, label: 'Starts' }),
      scalar('ends', 'string', { ...imported, label: 'Ends' }),
      scalar('rooms', 'text', {
        ...imported,
        label: 'Rooms',
        note: 'As the schedule heads them, joined with commas; matched to rooms in exam_rooms.',
      }),
      required('by_arrangement', 'boolean', {
        ...imported,
        defaultValue: false,
        label: 'By arrangement',
        note: 'Listed under "По договор": no day, time or room.',
      }),
      enumField('course_match', matchChoices, {
        ...imported,
        label: 'Course match',
        nullable: false,
      }),
      scalar('imported_at', 'timestamp', { ...imported, label: 'Imported' }),
    ],
    hidden: false,
    icon: 'event_available',
    label: { plural: 'Exams', singular: 'Exam' },
    singleton: false,
    sort: 6,
  },
  // Every course an exam is for: one, or each part of a joint exam
  // ("Сајбер безбедност / Мрежна безбедност"). The exam's own course is
  // set only when there is exactly one.
  {
    collection: 'exam_courses',
    displayTemplate: '{{course.name}}: {{exam.subject}}',
    fields: [
      m2o('exam', 'exams', {
        ...imported,
        alias: {
          field: 'courses',
          fields: ['course'],
          label: 'Courses',
          readOnly: true,
          template: '{{course.name}}',
        },
        label: 'Exam',
        nullable: false,
        template: examTemplate,
      }),
      m2o('course', 'courses', {
        ...imported,
        alias: {
          field: 'exam_links',
          fields: ['exam'],
          label: 'All exams',
          readOnly: true,
          template:
            '{{exam.session.name}}: {{exam.date}} {{exam.starts}} {{exam.subject}}',
        },
        label: 'Course',
        nullable: false,
        template: courseTemplate,
      }),
    ],
    hidden: false,
    icon: 'event_note',
    label: { plural: 'Exam courses', singular: 'Exam course' },
    singleton: false,
    sort: 6,
  },
  // Every room an exam is held in that stands for a room: its rooms are
  // matched like the timetables' classrooms, through room_aliases too,
  // and "лаб. 138" also as laboratory 138. A name that stands for no room
  // (such as online) has no row.
  {
    collection: 'exam_rooms',
    displayTemplate: '{{room.name}}: {{exam.subject}}',
    fields: [
      m2o('exam', 'exams', {
        ...imported,
        alias: {
          field: 'room_links',
          fields: ['room', 'name'],
          label: 'Room links',
          readOnly: true,
          template: '{{room.name}} ({{room.location}})',
        },
        label: 'Exam',
        nullable: false,
        template: examTemplate,
      }),
      m2o('room', 'rooms', {
        ...imported,
        alias: {
          field: 'exams',
          fields: ['exam'],
          label: 'Exams',
          readOnly: true,
          template:
            '{{exam.session.name}}: {{exam.date}} {{exam.starts}} {{exam.subject}}',
        },
        label: 'Room',
        nullable: false,
        template: '{{name}} ({{location}})',
      }),
      required('name', 'string', {
        ...imported,
        label: 'Name',
        note: 'As the schedule heads the room.',
      }),
    ],
    hidden: false,
    icon: 'meeting_room',
    label: { plural: 'Exam rooms', singular: 'Exam room' },
    singleton: false,
    sort: 6,
  },
  // What each new version of a schedule changed against the one before it:
  // the import adds a row per exam when a session's file is replaced. An
  // exam renamed or joined to another is one removed and one added.
  {
    collection: 'exam_changes',
    displayTemplate: '{{title}}: {{kind}}',
    fields: [
      m2o('session', 'exam_sessions', {
        ...imported,
        alias: {
          field: 'changes',
          fields: ['changed_at', 'kind', 'title', 'date_before', 'date'],
          label: 'Schedule changes',
          readOnly: true,
          template: '{{changed_at}}: {{title}} ({{kind}})',
        },
        label: 'Exam session',
        nullable: false,
        template: '{{name}}',
      }),
      enumField(
        'kind',
        labelledChoices(examChangeKinds, {
          added: 'Added',
          changed: 'Changed',
          removed: 'Removed',
        }),
        { ...imported, label: 'Kind', nullable: false },
      ),
      required('title', 'string', { ...imported, label: 'Title' }),
      required('subject', 'string', {
        ...imported,
        label: 'Subject',
        note: 'The title without its notes in parentheses; matched to courses.',
      }),
      scalar('date_before', 'string', {
        ...imported,
        label: 'Date before',
        note: 'YYYY-MM-DD; empty for an added exam and one by arrangement.',
      }),
      scalar('starts_before', 'string', {
        ...imported,
        label: 'Starts before',
      }),
      scalar('ends_before', 'string', { ...imported, label: 'Ends before' }),
      scalar('rooms_before', 'text', { ...imported, label: 'Rooms before' }),
      scalar('date', 'string', {
        ...imported,
        label: 'Date',
        note: 'YYYY-MM-DD; empty for a removed exam and one by arrangement.',
      }),
      scalar('starts', 'string', { ...imported, label: 'Starts' }),
      scalar('ends', 'string', { ...imported, label: 'Ends' }),
      scalar('rooms', 'text', { ...imported, label: 'Rooms' }),
      scalar('changed_at', 'timestamp', {
        ...imported,
        label: 'Changed',
        note: 'When the new schedule was imported.',
      }),
    ],
    hidden: false,
    icon: 'edit_calendar',
    label: { plural: 'Exam changes', singular: 'Exam change' },
    singleton: false,
    sort: 6,
  },
  {
    collection: 'exam_change_courses',
    displayTemplate: '{{course.name}}: {{change.title}}',
    fields: [
      m2o('change', 'exam_changes', {
        ...imported,
        alias: {
          field: 'courses',
          fields: ['course'],
          label: 'Courses',
          readOnly: true,
          template: '{{course.name}}',
        },
        label: 'Exam change',
        nullable: false,
        template: '{{title}}: {{kind}}',
      }),
      m2o('course', 'courses', {
        ...imported,
        label: 'Course',
        nullable: false,
        template: courseTemplate,
      }),
    ],
    hidden: false,
    icon: 'event_note',
    label: { plural: 'Exam change courses', singular: 'Exam change course' },
    singleton: false,
    sort: 6,
  },
  // What the last exam import could not read: the schedules of
  // finki.ukim.mk it found but could not take, and the sessions whose file
  // it could not read. Needs attention lists them; the alerts post each
  // new one.
  {
    collection: 'exam_import_issues',
    displayTemplate: '{{detail}}',
    fields: [
      enumField(
        'kind',
        labelledChoices(examIssueKinds, {
          schedule: 'Announced schedule',
          session_file: 'Session file',
        }),
        { ...imported, label: 'Kind', nullable: false },
      ),
      scalar('detail', 'text', { ...imported, label: 'Detail' }),
      scalar('imported_at', 'timestamp', { ...imported, label: 'Imported' }),
    ],
    hidden: true,
    icon: 'rule',
    label: { plural: 'Exam import issues', singular: 'Exam import issue' },
    singleton: false,
    sort: 46,
  },
];

// The keys of the exam data, applied by the schema-constraints migration.
export const examKeys: readonly CompositeKey[] = [
  ...(['session', 'course'] as const).map((column): CompositeKey => ({
    collection: 'exams',
    columns: [column],
    kind: 'index',
    name: `exams_${column}_index`,
  })),
  ...linkKeys('exam_courses', 'exam', 'course'),
  ...linkKeys('exam_rooms', 'exam', 'room'),
  {
    collection: 'exam_changes',
    columns: ['session'],
    kind: 'index',
    name: 'exam_changes_session_index',
  },
  ...linkKeys('exam_change_courses', 'change', 'course'),
];
