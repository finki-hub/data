import { flowFamilyCodes, type FlowTemplate } from './flow-template.js';
import { importFlows } from './import-flows.js';

// The exam schedule import family: the button on the Data operations
// dashboard and the schedule, both running the import operation.
// An edit of an exam session runs the import too (exam-rebuild.ts).

// Every three hours at a quarter past (the schedule's six-field cron, seconds
// first), so a schedule the faculty announces in the evening is not left for
// the next morning; the 05:15 run falls between the thesis import and the
// faculty structure import.
export const examImportCron = '0 15 2-23/3 * * *';

const does =
  'Adds the exam sessions the faculty announced and imports the exams from the Excel files of the exam sessions';

export const [examImportFlow, examScheduleFlow] = importFlows({
  answers: ['added', 'replaced', 'sessions', 'exams', 'unmatched', 'failed'],
  confirmation: 'Import the exam schedules now?',
  cron: examImportCron,
  does,
  failure: {
    code: 'EXAM_IMPORT_FAILED',
    message: 'Exam schedule import failed: {{ import.message }}',
  },
  family: flowFamilyCodes.exams,
  fields: [],
  icon: 'event_available',
  manualOptions: {},
  name: 'Data / Import exam schedules',
  note: 'Adds the sessions of the schedules finki.ukim.mk announces (or replaces their file when the exams changed), then replaces every exam from the Excel schedules and matches them to courses in the same transaction; a session whose file cannot be read keeps its exams',
  operation: 'finki-hub-exam-import',
  scheduleDoes: `${does} every three hours`,
  scheduleEvery: 'every three hours',
  scheduleOptions: {},
  stepLabel: 'Import the exam schedules',
});

export const examImportFlows: readonly FlowTemplate[] = [
  examImportFlow,
  examScheduleFlow,
];
